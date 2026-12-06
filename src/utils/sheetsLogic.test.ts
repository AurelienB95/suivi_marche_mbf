import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySaleDelta,
  buildProductRowValues,
  computeDailyKpisFromJournal,
  computeHourlySeries,
  computeMarketKpis,
  extractSpreadsheetId,
  getAvailableJournalDates,
  hasValidMarketHeaders,
  parseFrenchNumber,
  parseJournalDate,
  parseJournalRows,
  parseMarketSheetRows,
  REQUIRED_MARKET_HEADERS,
} from './sheetsLogic';
import type {JournalEntry, Product} from '../types/pos';

test('extractSpreadsheetId parses full URLs and bare IDs accurately', () => {
  assert.equal(
    extractSpreadsheetId(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
    ),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
  );
  assert.equal(
    extractSpreadsheetId('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
  );
  assert.equal(extractSpreadsheetId('https://example.com/not-a-sheet'), null);
  assert.equal(extractSpreadsheetId('   '), null);
});

test('parseFrenchNumber handles commas, euro signs, and invalid values', () => {
  assert.equal(parseFrenchNumber('12,50 €'), 12.5);
  assert.equal(parseFrenchNumber('4.25'), 4.25);
  assert.equal(parseFrenchNumber(''), 0);
  assert.equal(parseFrenchNumber(null), 0);
});

test('buildProductRowValues generates exact Google Sheets formulas for totals and margin', () => {
  const row = buildProductRowValues(
    {
      name: 'Vin chaud',
      purchasePrice: 1.2,
      salePrice: 4.5,
      salesCB: 3,
      salesCash: 2,
    },
    2,
  );
  assert.deepEqual(row, [
    'Vin chaud',
    1.2,
    4.5,
    3,
    2,
    '=D2*C2',
    '=E2*C2',
    '=F2+G2',
    '=H2-(B2*(D2+E2))',
  ]);
});

test('applySaleDelta increments counters and prevents going below 0', () => {
  const product: Product = {
    id: 'p1',
    rowIndex: 2,
    name: 'Bougie',
    purchasePrice: 3,
    salePrice: 10,
    salesCB: 0,
    salesCash: 1,
  };

  assert.equal(applySaleDelta(product, 'CB', -1), null);

  const incCB = applySaleDelta(product, 'CB', 1);
  assert.ok(incCB);
  assert.equal(incCB.updated.salesCB, 1);
  assert.equal(incCB.amountDelta, 10);

  const decCash = applySaleDelta(product, 'Espèces', -1);
  assert.ok(decCash);
  assert.equal(decCash.updated.salesCash, 0);
  assert.equal(decCash.amountDelta, -10);
});

test('computeMarketKpis computes total revenue, CB, cash, and margin', () => {
  const products: Product[] = [
    {
      id: 'p1',
      rowIndex: 2,
      name: 'Vin chaud',
      purchasePrice: 1.0,
      salePrice: 4.0,
      salesCB: 5,
      salesCash: 3,
    },
    {
      id: 'p2',
      rowIndex: 3,
      name: 'Bougie',
      purchasePrice: 3.5,
      salePrice: 12.0,
      salesCB: 2,
      salesCash: 1,
    },
  ];
  const kpis = computeMarketKpis(products);
  // CB: 5*4 + 2*12 = 44; Cash: 3*4 + 1*12 = 24; Rev: 68; Cost: 8*1 + 3*3.5 = 18.5; Margin: 49.5
  assert.equal(kpis.totalCB, 44);
  assert.equal(kpis.totalCash, 24);
  assert.equal(kpis.totalRevenue, 68);
  assert.equal(kpis.totalMargin, 49.5);
  assert.equal(kpis.totalUnits, 11);
});

test('parseMarketSheetRows and parseJournalRows handle valid, French, and serial dates', () => {
  assert.equal(hasValidMarketHeaders([...REQUIRED_MARKET_HEADERS]), true);
  assert.equal(hasValidMarketHeaders(['Autre', 'Colonne']), false);

  const parsed = parseMarketSheetRows([
    [...REQUIRED_MARKET_HEADERS],
    ['Pain épices', '2,50', '6,00', '4', '5', '24', '30', '54', '31,5'],
    ['', '', ''],
  ]);
  assert.equal(parsed.missingHeaders, false);
  assert.equal(parsed.products.length, 1);
  assert.equal(parsed.products[0].rowIndex, 2);
  assert.equal(parsed.products[0].salePrice, 6);
  assert.equal(parsed.products[0].salesCB, 4);
  assert.equal(parsed.products[0].salesCash, 5);

  const journal = parseJournalRows([
    ['Date/Heure', 'Marché', 'Produit', 'Montant', 'Mode de paiement'],
    ['2026-12-05T10:15:00.000Z', 'Saint-Péray 2026', 'Vin chaud', '4,00', 'CB'],
    ['2026-12-05T10:30:00.000Z', 'Saint-Péray 2026', 'Vin chaud', '-4,00', 'CB'],
    ['06/12/2026 14:20:00', 'Saint-Péray 2026', 'Bougie', '12,00', 'Espèces'],
  ]);
  assert.equal(journal.length, 3);
  assert.equal(journal[1].amount, -4);
  assert.equal(journal[1].paymentMode, 'CB');
  assert.equal(journal[2].paymentMode, 'Espèces');

  const serialDt = parseJournalDate(46362.5);
  assert.ok(serialDt instanceof Date);
});

test('getAvailableJournalDates, computeDailyKpisFromJournal, and computeHourlySeries filter by market and day', () => {
  const mkDate = (day: number, h: number) => {
    const d = new Date(2026, 11, day, h, 15, 0, 0);
    return d.toISOString();
  };
  const products: Product[] = [
    {
      id: 'p1',
      rowIndex: 2,
      name: 'Vin chaud',
      purchasePrice: 1,
      salePrice: 4,
      salesCB: 4,
      salesCash: 2,
    },
    {
      id: 'p2',
      rowIndex: 3,
      name: 'Bougie',
      purchasePrice: 4,
      salePrice: 12,
      salesCB: 2,
      salesCash: 1,
    },
  ];
  const entries: JournalEntry[] = [
    {id: '1', timestamp: mkDate(5, 10), market: 'M1', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: '2', timestamp: mkDate(5, 10), market: 'M1', product: 'Bougie', amount: 12, paymentMode: 'Espèces'},
    {id: '3', timestamp: mkDate(6, 14), market: 'M1', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: '4', timestamp: mkDate(6, 14), market: 'M1', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: '5', timestamp: mkDate(6, 14), market: 'M1', product: 'Vin chaud', amount: -4, paymentMode: 'CB'},
    {id: '6', timestamp: mkDate(6, 16), market: 'M2', product: 'Bougie', amount: 12, paymentMode: 'CB'},
  ];

  const datesM1 = getAvailableJournalDates(entries, 'M1');
  assert.deepEqual(datesM1, ['2026-12-06', '2026-12-05']);

  const day5M1 = computeDailyKpisFromJournal(entries, products, 'M1', '2026-12-05');
  assert.equal(day5M1.kpis.totalCB, 4);
  assert.equal(day5M1.kpis.totalCash, 12);
  assert.equal(day5M1.kpis.totalRevenue, 16);
  assert.equal(day5M1.kpis.totalUnits, 2);
  // Margin: (4-1) + (12-4) = 11
  assert.equal(day5M1.kpis.totalMargin, 11);

  const day6M1 = computeDailyKpisFromJournal(entries, products, 'M1', '2026-12-06');
  assert.equal(day6M1.kpis.totalCB, 4);
  assert.equal(day6M1.kpis.totalUnits, 1);
  assert.equal(day6M1.kpis.totalMargin, 3);

  const hourlyDay5 = computeHourlySeries(entries, 'M1', '2026-12-05');
  assert.equal(hourlyDay5.hourlySales[hourlyDay5.labels.indexOf('10h')], 16);
  assert.equal(hourlyDay5.cumulativeSales[hourlyDay5.labels.length - 1], 16);

  const hourlyAllM1 = computeHourlySeries(entries, 'M1', 'ALL');
  assert.equal(hourlyAllM1.hourlySales[hourlyAllM1.labels.indexOf('10h')], 16);
  assert.equal(hourlyAllM1.hourlySales[hourlyAllM1.labels.indexOf('14h')], 4);
  assert.equal(hourlyAllM1.cumulativeSales[hourlyAllM1.labels.length - 1], 20);
});
