import type {JournalEntry, PaymentMode, Product} from '../types/pos';

export const JOURNAL_SHEET_NAME = 'Journal_Ventes';

export const REQUIRED_MARKET_HEADERS = [
  'Produit',
  "Prix d'achat",
  'Prix de vente',
  'Ventes CB',
  'Ventes Espèces',
  'Total CB',
  'Total Espèces',
  'Total Ventes',
  'Marge Totale',
] as const;

export const JOURNAL_HEADERS = [
  'Date/Heure',
  'Marché',
  'Produit',
  'Montant',
  'Mode de paiement',
] as const;

/**
 * Extracts a Google Spreadsheet ID from either a full Google Sheets URL
 * or a bare spreadsheet ID string.
 */
export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{15,})/);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  const idMatch = trimmed.match(/^[a-zA-Z0-9-_]{20,100}$/);
  if (idMatch) {
    return trimmed;
  }

  return null;
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseFrenchNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? roundCurrency(value) : 0;
  }
  if (typeof value === 'string') {
    const cleaned = value
      .replace(/\s+/g, '')
      .replace(/€/g, '')
      .replace(',', '.');
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? roundCurrency(parsed) : 0;
  }
  return 0;
}

export function parsePositiveInt(value: unknown): number {
  const num = Math.floor(parseFrenchNumber(value));
  return num > 0 ? num : 0;
}

/**
 * Builds the 9-column row payload (A:I) for a product at 1-based sheet rowIndex,
 * inserting dynamic Google Sheets formulas for totals and margin.
 */
export function buildProductRowValues(
  product: Pick<
    Product,
    'name' | 'purchasePrice' | 'salePrice' | 'salesCB' | 'salesCash'
  >,
  rowIndex: number,
): (string | number)[] {
  return [
    product.name.trim(),
    roundCurrency(Math.max(0, product.purchasePrice)),
    roundCurrency(Math.max(0, product.salePrice)),
    Math.max(0, Math.floor(product.salesCB)),
    Math.max(0, Math.floor(product.salesCash)),
    `=D${rowIndex}*C${rowIndex}`,
    `=E${rowIndex}*C${rowIndex}`,
    `=F${rowIndex}+G${rowIndex}`,
    `=H${rowIndex}-(B${rowIndex}*(D${rowIndex}+E${rowIndex}))`,
  ];
}

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '');
}

export function hasValidMarketHeaders(headerRow: unknown[] | undefined): boolean {
  if (!headerRow || headerRow.length < 5) return false;
  const expectedPrefix = REQUIRED_MARKET_HEADERS.slice(0, 5).map(normalizeHeader);
  const actualPrefix = headerRow.slice(0, 5).map(normalizeHeader);
  return expectedPrefix.every((expected, idx) => actualPrefix[idx] === expected);
}

export function parseMarketSheetRows(rows: unknown[][]): {
  products: Product[];
  missingHeaders: boolean;
} {
  if (!rows || rows.length === 0) {
    return {products: [], missingHeaders: true};
  }

  const missingHeaders = !hasValidMarketHeaders(rows[0]);
  const products: Product[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;
    const rawName = String(row[0] ?? '').trim();
    if (!rawName) continue;

    products.push({
      id: `row-${i + 1}-${rawName.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
      rowIndex: i + 1,
      name: rawName,
      purchasePrice: Math.max(0, parseFrenchNumber(row[1])),
      salePrice: Math.max(0, parseFrenchNumber(row[2])),
      salesCB: parsePositiveInt(row[3]),
      salesCash: parsePositiveInt(row[4]),
    });
  }

  return {products, missingHeaders};
}

export function parseJournalDate(raw: unknown): Date | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000) {
    // Google Sheets serial dates represent spreadsheet wall-clock time without TZ.
    // Extract UTC components from serial epoch and construct a local Date so
    // late-evening sales never shift across midnight due to local UTC offset.
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const utcDt = new Date(utcMs);
    if (Number.isNaN(utcDt.getTime())) return null;
    return new Date(
      utcDt.getUTCFullYear(),
      utcDt.getUTCMonth(),
      utcDt.getUTCDate(),
      utcDt.getUTCHours(),
      utcDt.getUTCMinutes(),
      utcDt.getUTCSeconds(),
    );
  }

  const str = String(raw ?? '').trim();
  if (!str) return null;

  // Numeric serial date stored as text (e.g. "46368.5")
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const serial = Number(str);
    if (Number.isFinite(serial) && serial > 20000) {
      return parseJournalDate(serial);
    }
  }

  // Date-only YYYY-MM-DD (avoid JS UTC-midnight shift in negative UTC offsets)
  const isoDateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    const [, yyyy, mm, dd] = isoDateOnly;
    const dt = new Date(Number(yyyy), Number(mm) - 1, Number(dd), 0, 0, 0);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  // Local YYYY-MM-DD HH:mm(:ss) without timezone designator
  const isoLocalDateTime = str.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/,
  );
  if (isoLocalDateTime) {
    const [, yyyy, mm, dd, hh, min, ss = '0'] = isoLocalDateTime;
    const dt = new Date(
      Number(yyyy),
      Number(mm) - 1,
      Number(dd),
      Number(hh),
      Number(min),
      Number(ss),
    );
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  // French D/M/YY(YY) [à] H[:h]mm(:ss) (must match 1-2 digit day/month before JS Date US MM/DD fallback)
  const frMatch = str.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:(?:\s+à\s+|\s+|T)(\d{1,2})[:h](\d{2})(?::(\d{2}))?)?$/i,
  );
  if (frMatch) {
    const [, dd, mm, rawYear, hh = '0', min = '0', ss = '0'] = frMatch;
    const yyyy = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear);
    const dt = new Date(
      yyyy,
      Number(mm) - 1,
      Number(dd),
      Number(hh),
      Number(min),
      Number(ss),
    );
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  const dt = new Date(str);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseJournalRows(rows: unknown[][]): JournalEntry[] {
  if (!rows || rows.length === 0) return [];
  const entries: JournalEntry[] = [];

  // Only skip row 0 if it is a header row (i.e. column A is not a valid date)
  const startIndex = parseJournalDate(rows[0]?.[0]) ? 0 : 1;

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length < 4) continue;
    const parsedDate = parseJournalDate(row[0]);
    const timestamp = parsedDate ? parsedDate.toISOString() : String(row[0] ?? '').trim();
    const market = String(row[1] ?? '').trim();
    const product = String(row[2] ?? '').trim();
    const amount = parseFrenchNumber(row[3]);
    const rawMode = String(row[4] ?? '').trim();
    if (!timestamp || !market || !product) continue;

    const lowerMode = rawMode.toLowerCase();
    const paymentMode: PaymentMode =
      lowerMode.includes('cb') || lowerMode.includes('carte')
        ? 'CB'
        : 'Espèces';

    entries.push({
      id: `journal-${i + 1}`,
      timestamp,
      market,
      product,
      amount,
      paymentMode,
    });
  }

  return entries;
}

/**
 * Applies a +1 or -1 sale increment/decrement for CB or Espèces,
 * preventing counters from ever dropping below 0.
 */
export function applySaleDelta(
  product: Product,
  mode: PaymentMode,
  delta: 1 | -1,
): {updated: Product; amountDelta: number} | null {
  if (mode === 'CB') {
    const nextCB = product.salesCB + delta;
    if (nextCB < 0) return null;
    return {
      updated: {...product, salesCB: nextCB},
      amountDelta: roundCurrency(delta * product.salePrice),
    };
  }

  const nextCash = product.salesCash + delta;
  if (nextCash < 0) return null;
  return {
    updated: {...product, salesCash: nextCash},
    amountDelta: roundCurrency(delta * product.salePrice),
  };
}

export interface MarketKpis {
  totalRevenue: number;
  totalCB: number;
  totalCash: number;
  totalMargin: number;
  totalUnits: number;
}

export function computeMarketKpis(products: Product[]): MarketKpis {
  let totalCB = 0;
  let totalCash = 0;
  let totalMargin = 0;
  let totalUnits = 0;

  for (const p of products) {
    const cb = p.salesCB * p.salePrice;
    const cash = p.salesCash * p.salePrice;
    const units = p.salesCB + p.salesCash;
    const cost = units * p.purchasePrice;
    totalCB += cb;
    totalCash += cash;
    totalMargin += cb + cash - cost;
    totalUnits += units;
  }

  return {
    totalCB: roundCurrency(totalCB),
    totalCash: roundCurrency(totalCash),
    totalRevenue: roundCurrency(totalCB + totalCash),
    totalMargin: roundCurrency(totalMargin),
    totalUnits,
  };
}

export interface DailyProductBreakdown {
  productName: string;
  unitsCB: number;
  unitsCash: number;
  revenue: number;
  margin: number;
}

export interface DailyReportResult {
  kpis: MarketKpis;
  productBreakdown: DailyProductBreakdown[];
  filteredEntries: JournalEntry[];
}

export function getAvailableJournalDates(
  entries: JournalEntry[],
  marketFilter: string,
): string[] {
  const normalizedMarket = marketFilter.trim();
  const filtered =
    normalizedMarket === 'ALL'
      ? entries
      : entries.filter((e) => e.market.trim() === normalizedMarket);

  const dateSet = new Set<string>();
  for (const entry of filtered) {
    const dt = parseJournalDate(entry.timestamp);
    if (!dt) continue;
    dateSet.add(toLocalDateKey(dt));
  }

  return [...dateSet].sort((a, b) => b.localeCompare(a));
}

export function computeDailyKpisFromJournal(
  entries: JournalEntry[],
  referenceProducts: Product[],
  marketFilter: string,
  dayFilter: string,
  marketsList?: Array<{title: string; products: Product[]}>,
): DailyReportResult {
  const scopedLookup = new Map<string, Product>();
  const nameFallbackLookup = new Map<string, Product>();

  if (marketsList && marketsList.length > 0) {
    for (const m of marketsList) {
      const mKey = m.title.trim();
      for (const p of m.products) {
        const pKey = p.name.trim();
        scopedLookup.set(`${mKey}:::${pKey}`, p);
        if (!nameFallbackLookup.has(pKey)) {
          nameFallbackLookup.set(pKey, p);
        }
      }
    }
  } else {
    for (const p of referenceProducts) {
      const pKey = p.name.trim();
      if (!nameFallbackLookup.has(pKey)) {
        nameFallbackLookup.set(pKey, p);
      }
    }
  }

  const normalizedMarket = marketFilter.trim();
  const filteredEntries = entries.filter((entry) => {
    if (normalizedMarket !== 'ALL' && entry.market.trim() !== normalizedMarket) {
      return false;
    }
    const dt = parseJournalDate(entry.timestamp);
    if (!dt) return false;
    if (dayFilter === 'ALL') return true;
    return toLocalDateKey(dt) === dayFilter;
  });

  let totalCB = 0;
  let totalCash = 0;
  let totalMargin = 0;
  let totalUnits = 0;

  const breakdownMap = new Map<string, DailyProductBreakdown>();

  for (const entry of filteredEntries) {
    const entryMarket = entry.market.trim();
    const entryProduct = entry.product.trim();
    const matched =
      scopedLookup.get(`${entryMarket}:::${entryProduct}`) ??
      nameFallbackLookup.get(entryProduct);
    let unitsDelta = 0;
    let costDelta = 0;

    if (entry.amount !== 0) {
      if (matched && matched.salePrice > 0) {
        unitsDelta = Math.round(entry.amount / matched.salePrice);
        if (unitsDelta === 0) {
          unitsDelta = entry.amount > 0 ? 1 : -1;
        }
        costDelta = unitsDelta * matched.purchasePrice;
      } else {
        unitsDelta = entry.amount > 0 ? 1 : -1;
      }
    }

    const marginDelta = entry.amount - costDelta;
    if (entry.paymentMode === 'CB') {
      totalCB += entry.amount;
    } else {
      totalCash += entry.amount;
    }
    totalMargin += marginDelta;
    totalUnits += unitsDelta;

    const current = breakdownMap.get(entryProduct) ?? {
      productName: entryProduct,
      unitsCB: 0,
      unitsCash: 0,
      revenue: 0,
      margin: 0,
    };
    if (entry.paymentMode === 'CB') {
      current.unitsCB += unitsDelta;
    } else {
      current.unitsCash += unitsDelta;
    }
    current.revenue = roundCurrency(current.revenue + entry.amount);
    current.margin = roundCurrency(current.margin + marginDelta);
    breakdownMap.set(entryProduct, current);
  }

  const productBreakdown = [...breakdownMap.values()]
    .filter((item) => item.unitsCB !== 0 || item.unitsCash !== 0 || item.revenue !== 0)
    .sort((a, b) => b.revenue - a.revenue);

  return {
    kpis: {
      totalCB: roundCurrency(totalCB),
      totalCash: roundCurrency(totalCash),
      totalRevenue: roundCurrency(totalCB + totalCash),
      totalMargin: roundCurrency(totalMargin),
      totalUnits,
    },
    productBreakdown,
    filteredEntries,
  };
}

export interface HourlySeriesResult {
  labels: string[];
  hourlySales: number[];
  cumulativeSales: number[];
  activeDateLabel: string;
}

/**
 * Aggregates Journal_Ventes entries into 1-hour buckets (sales per 1h) and
 * cumulative revenue curve for Chart.js.
 */
export function computeHourlySeries(
  entries: JournalEntry[],
  marketFilter: string,
  dayFilter: string = 'ALL',
): HourlySeriesResult {
  const normalizedMarket = marketFilter.trim();
  const filteredByMarket =
    normalizedMarket === 'ALL'
      ? entries
      : entries.filter((e) => e.market.trim() === normalizedMarket);

  const parsedEntries: Array<{hour: number; dateKey: string; amount: number}> = [];
  for (const entry of filteredByMarket) {
    const dt = parseJournalDate(entry.timestamp);
    if (!dt) continue;
    const dateKey = toLocalDateKey(dt);
    if (dayFilter !== 'ALL' && dateKey !== dayFilter) continue;
    parsedEntries.push({
      hour: dt.getHours(),
      dateKey,
      amount: entry.amount,
    });
  }

  let minHour = 9;
  let maxHour = 21;
  for (const item of parsedEntries) {
    if (item.hour < minHour) minHour = item.hour;
    if (item.hour > maxHour) maxHour = item.hour;
  }

  const hourlyMap = new Map<number, number>();
  for (let h = minHour; h <= maxHour; h++) {
    hourlyMap.set(h, 0);
  }

  for (const item of parsedEntries) {
    hourlyMap.set(
      item.hour,
      roundCurrency((hourlyMap.get(item.hour) ?? 0) + item.amount),
    );
  }

  const labels: string[] = [];
  const hourlySales: number[] = [];
  const cumulativeSales: number[] = [];

  let runningTotal = 0;
  for (let h = minHour; h <= maxHour; h++) {
    const rawBucket = hourlyMap.get(h) ?? 0;
    const displayBucket = roundCurrency(Math.max(0, rawBucket));
    runningTotal = roundCurrency(runningTotal + rawBucket);
    labels.push(`${String(h).padStart(2, '0')}h`);
    hourlySales.push(displayBucket);
    cumulativeSales.push(roundCurrency(Math.max(0, runningTotal)));
  }

  return {
    labels,
    hourlySales,
    cumulativeSales,
    activeDateLabel: dayFilter === 'ALL' ? 'Tous les jours' : dayFilter,
  };
}

export interface ReconciliationDaySummary {
  dateKey: string;
  revenue: number;
  cb: number;
  cash: number;
  rowCount: number;
}

export interface ReconciliationProductDiff {
  marketName: string;
  productName: string;
  marketUnitsCB: number;
  marketUnitsCash: number;
  marketRevenue: number;
  journalUnitsCB: number;
  journalUnitsCash: number;
  journalRevenue: number;
  unitDiff: number;
  revenueDiff: number;
  missingInMarket: boolean;
}

export interface SuspectedDuplicatePair {
  product: string;
  market: string;
  paymentMode: PaymentMode;
  amount: number;
  firstTimestamp: string;
  secondTimestamp: string;
  deltaMs: number;
}

export interface JournalReconciliationResult {
  marketTotalRevenue: number;
  marketTotalUnits: number;
  journalTotalRevenue: number;
  journalTotalUnits: number;
  journalRowCount: number;
  revenueDiff: number;
  dailyTotals: ReconciliationDaySummary[];
  unparsedDateCount: number;
  productDiscrepancies: ReconciliationProductDiff[];
  suspectedDuplicates: SuspectedDuplicatePair[];
}

export function computeJournalVsMarketReconciliation(
  entries: JournalEntry[],
  referenceProducts: Product[],
  marketFilter: string,
  marketsList?: Array<{title: string; products: Product[]}>,
): JournalReconciliationResult {
  const normalizedMarket = marketFilter.trim();

  const scopedMarkets: Array<{title: string; products: Product[]}> =
    marketsList && marketsList.length > 0
      ? normalizedMarket === 'ALL'
        ? marketsList
        : marketsList.filter((m) => m.title.trim() === normalizedMarket)
      : [{title: normalizedMarket === 'ALL' ? '' : normalizedMarket, products: referenceProducts}];

  const flatProducts = scopedMarkets.flatMap((m) => m.products);
  const marketKpis = computeMarketKpis(flatProducts);

  const journalAllReport = computeDailyKpisFromJournal(
    entries,
    flatProducts,
    normalizedMarket,
    'ALL',
    marketsList,
  );

  // Per-day breakdown + unparsed count across all market-scoped entries
  const marketScopedEntries =
    normalizedMarket === 'ALL'
      ? entries
      : entries.filter((e) => e.market.trim() === normalizedMarket);

  const dayMap = new Map<string, ReconciliationDaySummary>();
  let unparsedDateCount = 0;

  for (const entry of marketScopedEntries) {
    const dt = parseJournalDate(entry.timestamp);
    if (!dt) {
      unparsedDateCount += 1;
      continue;
    }
    const key = toLocalDateKey(dt);
    const current = dayMap.get(key) ?? {
      dateKey: key,
      revenue: 0,
      cb: 0,
      cash: 0,
      rowCount: 0,
    };
    current.rowCount += 1;
    if (entry.paymentMode === 'CB') {
      current.cb = roundCurrency(current.cb + entry.amount);
    } else {
      current.cash = roundCurrency(current.cash + entry.amount);
    }
    current.revenue = roundCurrency(current.cb + current.cash);
    dayMap.set(key, current);
  }

  const dailyTotals = [...dayMap.values()].sort((a, b) =>
    b.dateKey.localeCompare(a.dateKey),
  );

  // Per-product comparison (Market Tab vs Journal_Ventes)
  const productComparisonMap = new Map<string, ReconciliationProductDiff>();
  const getKey = (mTitle: string, pName: string) =>
    `${mTitle.trim()}:::${pName.trim()}`;

  for (const m of scopedMarkets) {
    for (const p of m.products) {
      const key = getKey(m.title, p.name);
      const existing = productComparisonMap.get(key);
      const rev = roundCurrency((p.salesCB + p.salesCash) * p.salePrice);
      if (existing) {
        existing.marketUnitsCB += p.salesCB;
        existing.marketUnitsCash += p.salesCash;
        existing.marketRevenue = roundCurrency(existing.marketRevenue + rev);
      } else {
        productComparisonMap.set(key, {
          marketName: m.title.trim(),
          productName: p.name.trim(),
          marketUnitsCB: p.salesCB,
          marketUnitsCash: p.salesCash,
          marketRevenue: rev,
          journalUnitsCB: 0,
          journalUnitsCash: 0,
          journalRevenue: 0,
          unitDiff: 0,
          revenueDiff: 0,
          missingInMarket: false,
        });
      }
    }
  }

  // Also index by product name alone if scoped to 1 market or missing market title
  const productLookupByKey = new Map<string, Product>();
  const productLookupByName = new Map<string, Product>();
  for (const m of scopedMarkets) {
    for (const p of m.products) {
      productLookupByKey.set(getKey(m.title, p.name), p);
      if (!productLookupByName.has(p.name.trim())) {
        productLookupByName.set(p.name.trim(), p);
      }
    }
  }

  for (const entry of journalAllReport.filteredEntries) {
    const eMarket = entry.market.trim();
    const eProduct = entry.product.trim();
    const key = getKey(eMarket, eProduct);
    const matchedProd =
      productLookupByKey.get(key) ?? productLookupByName.get(eProduct);

    let unitsDelta = 0;
    if (entry.amount !== 0) {
      if (matchedProd && matchedProd.salePrice > 0) {
        unitsDelta = Math.round(entry.amount / matchedProd.salePrice);
        if (unitsDelta === 0) unitsDelta = entry.amount > 0 ? 1 : -1;
      } else {
        unitsDelta = entry.amount > 0 ? 1 : -1;
      }
    }

    let row = productComparisonMap.get(key);
    if (!row && normalizedMarket !== 'ALL') {
      row = productComparisonMap.get(getKey(normalizedMarket, eProduct));
    }
    if (!row) {
      row = {
        marketName: eMarket,
        productName: eProduct,
        marketUnitsCB: 0,
        marketUnitsCash: 0,
        marketRevenue: 0,
        journalUnitsCB: 0,
        journalUnitsCash: 0,
        journalRevenue: 0,
        unitDiff: 0,
        revenueDiff: 0,
        missingInMarket: true,
      };
      productComparisonMap.set(key, row);
    }

    if (entry.paymentMode === 'CB') {
      row.journalUnitsCB += unitsDelta;
    } else {
      row.journalUnitsCash += unitsDelta;
    }
    row.journalRevenue = roundCurrency(row.journalRevenue + entry.amount);
  }

  const productDiscrepancies: ReconciliationProductDiff[] = [];
  for (const item of productComparisonMap.values()) {
    item.unitDiff =
      item.journalUnitsCB +
      item.journalUnitsCash -
      (item.marketUnitsCB + item.marketUnitsCash);
    item.revenueDiff = roundCurrency(item.journalRevenue - item.marketRevenue);
    if (Math.abs(item.revenueDiff) >= 0.01 || item.unitDiff !== 0) {
      productDiscrepancies.push(item);
    }
  }
  productDiscrepancies.sort(
    (a, b) => Math.abs(b.revenueDiff) - Math.abs(a.revenueDiff),
  );

  // Detect suspected rapid duplicate entries (same market+product+mode+positive amount within <= 2s)
  const datedEntries = journalAllReport.filteredEntries
    .map((e) => ({entry: e, ms: parseJournalDate(e.timestamp)?.getTime() ?? null}))
    .filter((item): item is {entry: JournalEntry; ms: number} => item.ms !== null && item.entry.amount > 0)
    .sort((a, b) => a.ms - b.ms);

  const suspectedDuplicates: SuspectedDuplicatePair[] = [];
  const lastSeenBySignature = new Map<string, {ms: number; timestamp: string}>();
  for (const {entry, ms} of datedEntries) {
    const sig = `${entry.market.trim()}:::${entry.product.trim()}:::${entry.paymentMode}:::${entry.amount}`;
    const prev = lastSeenBySignature.get(sig);
    if (prev && ms - prev.ms <= 2000) {
      suspectedDuplicates.push({
        product: entry.product.trim(),
        market: entry.market.trim(),
        paymentMode: entry.paymentMode,
        amount: entry.amount,
        firstTimestamp: prev.timestamp,
        secondTimestamp: entry.timestamp,
        deltaMs: ms - prev.ms,
      });
    }
    lastSeenBySignature.set(sig, {ms, timestamp: entry.timestamp});
  }

  return {
    marketTotalRevenue: marketKpis.totalRevenue,
    marketTotalUnits: marketKpis.totalUnits,
    journalTotalRevenue: journalAllReport.kpis.totalRevenue,
    journalTotalUnits: journalAllReport.kpis.totalUnits,
    journalRowCount: journalAllReport.filteredEntries.length,
    revenueDiff: roundCurrency(
      journalAllReport.kpis.totalRevenue - marketKpis.totalRevenue,
    ),
    dailyTotals,
    unparsedDateCount,
    productDiscrepancies,
    suspectedDuplicates,
  };
}

export function formatEuro(amount: number): string {
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
