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
    // Google Sheets serial date (days since 1899-12-30)
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  const str = String(raw ?? '').trim();
  if (!str) return null;

  // Handle French DD/MM/YYYY HH:mm(:ss) format if edited manually in Sheets
  const frMatch = str.match(
    /^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (frMatch) {
    const [, dd, mm, yyyy, hh = '0', min = '0', ss = '0'] = frMatch;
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
  if (!rows || rows.length <= 1) return [];
  const entries: JournalEntry[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length < 5) continue;
    const parsedDate = parseJournalDate(row[0]);
    const timestamp = parsedDate ? parsedDate.toISOString() : String(row[0] ?? '').trim();
    const market = String(row[1] ?? '').trim();
    const product = String(row[2] ?? '').trim();
    const amount = parseFrenchNumber(row[3]);
    const rawMode = String(row[4] ?? '').trim();
    if (!timestamp || !market || !product) continue;

    const paymentMode: PaymentMode =
      rawMode.toLowerCase().includes('cb') ? 'CB' : 'Espèces';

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
  const filtered =
    marketFilter === 'ALL'
      ? entries
      : entries.filter((e) => e.market === marketFilter);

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
): DailyReportResult {
  const productLookup = new Map<string, Product>();
  for (const p of referenceProducts) {
    if (!productLookup.has(p.name)) {
      productLookup.set(p.name, p);
    }
  }

  const filteredEntries = entries.filter((entry) => {
    if (marketFilter !== 'ALL' && entry.market !== marketFilter) return false;
    if (dayFilter === 'ALL') return true;
    const dt = parseJournalDate(entry.timestamp);
    return dt ? toLocalDateKey(dt) === dayFilter : false;
  });

  let totalCB = 0;
  let totalCash = 0;
  let totalMargin = 0;
  let totalUnits = 0;

  const breakdownMap = new Map<string, DailyProductBreakdown>();

  for (const entry of filteredEntries) {
    const matched = productLookup.get(entry.product);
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

    const current = breakdownMap.get(entry.product) ?? {
      productName: entry.product,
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
    breakdownMap.set(entry.product, current);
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
  const filteredByMarket =
    marketFilter === 'ALL'
      ? entries
      : entries.filter((e) => e.market === marketFilter);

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
    const bucket = roundCurrency(Math.max(0, hourlyMap.get(h) ?? 0));
    runningTotal = roundCurrency(runningTotal + bucket);
    labels.push(`${String(h).padStart(2, '0')}h`);
    hourlySales.push(bucket);
    cumulativeSales.push(runningTotal);
  }

  return {
    labels,
    hourlySales,
    cumulativeSales,
    activeDateLabel: dayFilter === 'ALL' ? 'Tous les jours' : dayFilter,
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
