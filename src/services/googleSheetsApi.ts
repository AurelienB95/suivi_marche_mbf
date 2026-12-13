import type {JournalEntry, MarketTab, PaymentMode, Product} from '../types/pos';
import {
  buildProductRowValues,
  JOURNAL_HEADERS,
  JOURNAL_SHEET_NAME,
  parseJournalRows,
  parseMarketSheetRows,
  REQUIRED_MARKET_HEADERS,
} from '../utils/sheetsLogic';

export type SheetsErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'NETWORK'
  | 'BAD_REQUEST';

export class SheetsApiError extends Error {
  readonly status: number;
  readonly code: SheetsErrorCode;
  readonly sheetUpdated?: boolean;

  constructor(
    status: number,
    code: SheetsErrorCode,
    message: string,
    sheetUpdated = false,
  ) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
    this.code = code;
    this.sheetUpdated = sheetUpdated;
  }
}

function classifyError(status: number, rawMessage?: string): SheetsApiError {
  if (status === 401) {
    return new SheetsApiError(
      401,
      'UNAUTHORIZED',
      'Session Google expirée : cliquez sur « Réactiver la synchro Google » pour continuer.',
    );
  }
  if (status === 403) {
    return new SheetsApiError(
      403,
      'FORBIDDEN',
      "Accès refusé à ce Google Sheet. Vérifiez les droits d'édition ou sélectionnez le fichier via Google Drive.",
    );
  }
  if (status === 404) {
    return new SheetsApiError(
      404,
      'NOT_FOUND',
      'Google Sheet introuvable. Vérifiez que le fichier existe toujours sur votre Drive.',
    );
  }
  return new SheetsApiError(
    status,
    'BAD_REQUEST',
    rawMessage || `Erreur Google Sheets (${status}).`,
  );
}

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  options: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
    });
  } catch {
    throw new SheetsApiError(
      0,
      'NETWORK',
      'Connexion réseau indisponible. Les ventes sont sauvegardées dans la file locale.',
    );
  }

  if (!response.ok) {
    let apiMessage = '';
    try {
      const errBody = (await response.json()) as {error?: {message?: string}};
      apiMessage = errBody?.error?.message ?? '';
    } catch {
      // ignore json parse failure
    }
    throw classifyError(response.status, apiMessage);
  }

  return (await response.json()) as T;
}

interface SpreadsheetMetadata {
  properties: {title: string};
  sheets: Array<{
    properties: {
      sheetId: number;
      title: string;
      hidden?: boolean;
    };
  }>;
}

interface BatchGetResponse {
  valueRanges?: Array<{
    range: string;
    values?: unknown[][];
  }>;
}

function quoteSheetName(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

// Per-spreadsheet sequential write queue so rapid taps never overwrite newer
// Sheet counters with slower earlier requests or interleave Journal rows.
const sheetWriteQueues = new Map<string, Promise<void>>();

function enqueueSheetWrite<T>(
  spreadsheetId: string,
  task: () => Promise<T>,
): Promise<T> {
  const prev = sheetWriteQueues.get(spreadsheetId) ?? Promise.resolve();
  const next = prev.then(task, task);
  const cleanup = next.then(
    () => undefined,
    () => undefined,
  );
  sheetWriteQueues.set(spreadsheetId, cleanup);
  return next;
}

export async function ensureJournalSheet(
  spreadsheetId: string,
  metadata: SpreadsheetMetadata,
  accessToken: string,
): Promise<void> {
  const exists = metadata.sheets.some(
    (s) => s.properties.title === JOURNAL_SHEET_NAME,
  );
  if (exists) return;

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: JOURNAL_SHEET_NAME,
                hidden: true,
              },
            },
          },
        ],
      }),
    },
  );

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${quoteSheetName(JOURNAL_SHEET_NAME)}!A1:E1`,
    )}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [[...JOURNAL_HEADERS]],
      }),
    },
  );
}

export async function fetchSpreadsheetData(
  spreadsheetId: string,
  accessToken: string,
): Promise<{
  spreadsheetName: string;
  markets: MarketTab[];
  journal: JournalEntry[];
}> {
  const metadata = await sheetsFetch<SpreadsheetMetadata>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=properties.title,sheets.properties(sheetId,title,hidden)`,
    accessToken,
  );

  await ensureJournalSheet(spreadsheetId, metadata, accessToken);

  const marketSheets = metadata.sheets.filter(
    (s) => s.properties.title !== JOURNAL_SHEET_NAME,
  );

  const ranges = [
    ...marketSheets.map(
      (s) => `${quoteSheetName(s.properties.title)}!A:I`,
    ),
    `${quoteSheetName(JOURNAL_SHEET_NAME)}!A:E`,
  ];

  const queryParams = ranges
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&');

  const batchData = await sheetsFetch<BatchGetResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${queryParams}&valueRenderOption=UNFORMATTED_VALUE`,
    accessToken,
  );

  const valueRanges = batchData.valueRanges ?? [];
  const markets: MarketTab[] = marketSheets.map((sheet, index) => {
    const rows = valueRanges[index]?.values ?? [];
    const parsed = parseMarketSheetRows(rows);
    return {
      title: sheet.properties.title,
      sheetId: sheet.properties.sheetId,
      products: parsed.products,
      missingHeaders: parsed.missingHeaders,
    };
  });

  const journalRows = valueRanges[marketSheets.length]?.values ?? [];
  const journal = parseJournalRows(journalRows);

  return {
    spreadsheetName: metadata.properties.title,
    markets,
    journal,
  };
}

export async function createMarketTabInSheet(
  spreadsheetId: string,
  marketTitle: string,
  accessToken: string,
): Promise<{sheetId: number}> {
  const res = await sheetsFetch<{
    replies: Array<{addSheet?: {properties?: {sheetId: number}}}>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: marketTitle,
                gridProperties: {frozenRowCount: 1},
              },
            },
          },
        ],
      }),
    },
  );

  const sheetId = res.replies?.[0]?.addSheet?.properties?.sheetId ?? 0;

  await initializeMarketHeadersInSheet(
    spreadsheetId,
    marketTitle,
    sheetId,
    accessToken,
  );

  return {sheetId};
}

export async function createTemplateSpreadsheetInDrive(
  spreadsheetTitle: string,
  firstMarketTitle: string,
  accessToken: string,
): Promise<{spreadsheetId: string; spreadsheetName: string}> {
  const created = await sheetsFetch<{
    spreadsheetId: string;
    properties?: {title?: string};
    sheets?: Array<{properties?: {sheetId?: number; title?: string}}>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: spreadsheetTitle,
        locale: 'fr_FR',
      },
      sheets: [
        {
          properties: {
            title: firstMarketTitle,
            gridProperties: {frozenRowCount: 1},
          },
        },
        {
          properties: {
            title: JOURNAL_SHEET_NAME,
            hidden: true,
            gridProperties: {frozenRowCount: 1},
          },
        },
      ],
    }),
  });

  const spreadsheetId = created.spreadsheetId;
  const spreadsheetName = created.properties?.title || spreadsheetTitle;
  const marketSheetId = created.sheets?.[0]?.properties?.sheetId;
  const journalSheetId = created.sheets?.[1]?.properties?.sheetId;

  await initializeMarketHeadersInSheet(
    spreadsheetId,
    firstMarketTitle,
    marketSheetId,
    accessToken,
  );

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${quoteSheetName(JOURNAL_SHEET_NAME)}!A1:E1`,
    )}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [[...JOURNAL_HEADERS]],
      }),
    },
  );

  const formatRequests: unknown[] = [];
  if (typeof marketSheetId === 'number') {
    const currencyRanges = [
      {startColumnIndex: 1, endColumnIndex: 3},
      {startColumnIndex: 5, endColumnIndex: 9},
    ];
    for (const colRange of currencyRanges) {
      formatRequests.push({
        repeatCell: {
          range: {
            sheetId: marketSheetId,
            startRowIndex: 1,
            endRowIndex: 500,
            ...colRange,
          },
          cell: {
            userEnteredFormat: {
              numberFormat: {type: 'CURRENCY', pattern: '#,##0.00 "€"'},
            },
          },
          fields: 'userEnteredFormat.numberFormat',
        },
      });
    }
  }
  if (typeof journalSheetId === 'number') {
    formatRequests.push({
      repeatCell: {
        range: {
          sheetId: journalSheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: 5,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: {red: 0.08, green: 0.5, blue: 0.24},
            textFormat: {bold: true, foregroundColor: {red: 1, green: 1, blue: 1}},
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    });
  }

  if (formatRequests.length > 0) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({requests: formatRequests}),
      },
    );
  }

  return {spreadsheetId, spreadsheetName};
}

export async function initializeMarketHeadersInSheet(
  spreadsheetId: string,
  marketTitle: string,
  sheetId: number | undefined,
  accessToken: string,
): Promise<void> {
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${quoteSheetName(marketTitle)}!A1:I1`,
    )}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [[...REQUIRED_MARKET_HEADERS]],
      }),
    },
  );

  if (typeof sheetId === 'number') {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              repeatCell: {
                range: {
                  sheetId,
                  startRowIndex: 0,
                  endRowIndex: 1,
                  startColumnIndex: 0,
                  endColumnIndex: 9,
                },
                cell: {
                  userEnteredFormat: {
                    backgroundColor: {red: 0.08, green: 0.5, blue: 0.24},
                    textFormat: {
                      bold: true,
                      foregroundColor: {red: 1, green: 1, blue: 1},
                    },
                  },
                },
                fields: 'userEnteredFormat(backgroundColor,textFormat)',
              },
            },
          ],
        }),
      },
    );
  }
}

export async function writeProductRowInSheet(
  spreadsheetId: string,
  marketTitle: string,
  product: Product,
  accessToken: string,
): Promise<void> {
  return enqueueSheetWrite(spreadsheetId, async () => {
    const rowValues = buildProductRowValues(product, product.rowIndex);
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        `${quoteSheetName(marketTitle)}!A${product.rowIndex}:I${product.rowIndex}`,
      )}?valueInputOption=USER_ENTERED`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({
          values: [rowValues],
        }),
      },
    );
  });
}

export async function updateSaleAndLogInSheet(
  spreadsheetId: string,
  marketTitle: string,
  productName: string,
  rowIndex: number,
  newCB: number,
  newCash: number,
  amountDelta: number,
  paymentMode: PaymentMode,
  timestamp: string,
  accessToken: string,
  options?: {skipCounterWrite?: boolean},
): Promise<void> {
  return enqueueSheetWrite(spreadsheetId, async () => {
    // 1. Update CB and Espèces counters on the market tab (unless already written)
    if (!options?.skipCounterWrite) {
      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `${quoteSheetName(marketTitle)}!D${rowIndex}:E${rowIndex}`,
        )}?valueInputOption=USER_ENTERED`,
        accessToken,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[newCB, newCash]],
          }),
        },
      );
    }

    // 2. Append verbatim ISO timestamp and numeric amount to Journal_Ventes
    try {
      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `${quoteSheetName(JOURNAL_SHEET_NAME)}!A:E`,
        )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[timestamp, marketTitle, productName, amountDelta, paymentMode]],
          }),
        },
      );
    } catch (err) {
      if (err instanceof SheetsApiError) {
        throw new SheetsApiError(err.status, err.code, err.message, true);
      }
      throw err;
    }
  });
}

export async function replaceJournalRowsInSheet(
  spreadsheetId: string,
  entries: JournalEntry[],
  accessToken: string,
): Promise<void> {
  return enqueueSheetWrite(spreadsheetId, async () => {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        `${quoteSheetName(JOURNAL_SHEET_NAME)}!A2:E`,
      )}:clear`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );

    const values: (string | number)[][] = [
      [...JOURNAL_HEADERS],
      ...entries.map((entry) => [
        entry.timestamp,
        entry.market,
        entry.product,
        entry.amount,
        entry.paymentMode,
      ]),
    ];

    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        `${quoteSheetName(JOURNAL_SHEET_NAME)}!A1:E${values.length}`,
      )}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({values}),
      },
    );
  });
}

interface GooglePickerGlobal {
  load: (api: string, callback: () => void) => void;
}

interface PickerNamespace {
  PickerBuilder: new () => {
    addView: (view: unknown) => unknown;
    setOAuthToken: (token: string) => unknown;
    setCallback: (cb: (data: PickerCallbackData) => void) => unknown;
    setOrigin: (origin: string) => unknown;
    build: () => {setVisible: (visible: boolean) => void};
  };
  DocsView: new (viewId: unknown) => {
    setMimeTypes: (mimeTypes: string) => unknown;
  };
  ViewId: {
    SPREADSHEETS: unknown;
    DOCS: unknown;
  };
  Action: {
    PICKED: string;
    CANCEL: string;
  };
}

interface PickerCallbackData {
  action: string;
  docs?: Array<{id: string; name: string; url?: string}>;
}

export function openGoogleSheetPicker(
  accessToken: string,
  onPicked: (file: {id: string; name: string}) => void,
  onError: (message: string) => void,
): void {
  const gapi = (window as unknown as {gapi?: GooglePickerGlobal}).gapi;
  if (!gapi) {
    onError(
      'Le sélecteur Google Drive est encore en cours de chargement. Réessayez dans un instant ou collez directement l’URL du Google Sheet.',
    );
    return;
  }

  gapi.load('picker', () => {
    try {
      const googlePicker = (
        window as unknown as {google?: {picker?: PickerNamespace}}
      ).google?.picker;
      if (!googlePicker) {
        onError(
          'Google Picker indisponible. Vous pouvez coller directement le lien du Google Sheet.',
        );
        return;
      }

      const pickerOrigin =
        window.location.ancestorOrigins &&
        window.location.ancestorOrigins.length > 0
          ? window.location.ancestorOrigins[
              window.location.ancestorOrigins.length - 1
            ]
          : window.location.origin;

      const view = new googlePicker.DocsView(googlePicker.ViewId.SPREADSHEETS);
      view.setMimeTypes('application/vnd.google-apps.spreadsheet');

      const builder = new googlePicker.PickerBuilder() as unknown as {
        addView: (v: unknown) => typeof builder;
        setOAuthToken: (t: string) => typeof builder;
        setCallback: (
          cb: (data: PickerCallbackData) => void,
        ) => typeof builder;
        setOrigin: (o: string) => typeof builder;
        build: () => {setVisible: (v: boolean) => void};
      };

      const picker = builder
        .addView(view)
        .setOAuthToken(accessToken)
        .setOrigin(pickerOrigin)
        .setCallback((data: PickerCallbackData) => {
          if (data.action === googlePicker.Action.PICKED && data.docs?.[0]) {
            const doc = data.docs[0];
            onPicked({id: doc.id, name: doc.name});
          }
        })
        .build();

      picker.setVisible(true);
    } catch {
      onError(
        "Impossible d'ouvrir Google Drive Picker. Collez l'URL ou l'ID du Google Sheet ci-dessus.",
      );
    }
  });
}
