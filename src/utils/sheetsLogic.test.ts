import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySaleDelta,
  buildProductRowValues,
  computeHourlySeries,
  computeMarketKpis,
  extractSpreadsheetId,
  hasValidMarketHeaders,
  parseFrenchNumber,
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

test('parseMarketSheetRows and parseJournalRows handle valid and incomplete sheets', () => {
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
  ]);
  assert.equal(journal.length, 2);
  assert.equal(journal[1].amount, -4);
  assert.equal(journal[1].paymentMode, 'CB');
});

test('computeHourlySeries builds hourly point-in-time and cumulative curves', () => {
  const mkDate = (h: number) => {
    const d = new Date(2026, 11, 5, h, 15, 0, 0);
    return d.toISOString();
  };
  const entries: JournalEntry[] = [
    {id: '1', timestamp: mkDate(10), market: 'M1', product: 'A', amount: 12, paymentMode: 'CB'},
    {id: '2', timestamp: mkDate(10), market: 'M1', product: 'B', amount: 8, paymentMode: 'Espèces'},
    {id: '3', timestamp: mkDate(12), market: 'M1', product: 'A', amount: 15, paymentMode: 'CB'},
    {id: '4', timestamp: mkDate(12), market: 'M2', product: 'C', amount: 30, paymentMode: 'CB'},
  ];

  const m1Only = computeHourlySeries(entries, 'M1', '2026-12-05');
  const idx10 = m1Only.labels.indexOf('10h');
  const idx12 = m1Only.labels.indexOf('12h');
  assert.equal(m1Only.hourlySales[idx10], 20);
  assert.equal(m1Only.cumulativeSales[idx10], 20);
  assert.equal(m1Only.hourlySales[idx12], 15);
  assert.equal(m1Only.cumulativeSales[idx12], 35);

  const all = computeHourlySeries(entries, 'ALL', '2026-12-05');
  assert.equal(all.hourlySales[all.labels.indexOf('12h')], 45);
  assert.equal(all.cumulativeSales[all.labels.length - 1], 65);
});
