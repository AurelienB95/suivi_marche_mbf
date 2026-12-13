import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySaleDelta,
  buildProductRowValues,
  computeDailyKpisFromJournal,
  computeHourlySeries,
  computeJournalVsMarketReconciliation,
  computeMarketKpis,
  extractSpreadsheetId,
  findSuspectedDuplicateEntryIds,
  getAvailableJournalDates,
  hasValidMarketHeaders,
  parseFrenchNumber,
  parseJournalDate,
  parseJournalRows,
  parseMarketSheetRows,
  reconcileJournalToMarkets,
  REQUIRED_MARKET_HEADERS,
  toLocalDateKey,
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

test('parseJournalDate preserves local calendar day for serial dates near midnight and French single-digit dates', () => {
  // 2026-12-06 23:30:00 in Google Sheets serial epoch (1899-12-30 + days)
  const dec6UtcMs = Date.UTC(2026, 11, 6, 23, 30, 0);
  const serial2330 = dec6UtcMs / 86400000 + 25569;
  const parsed2330 = parseJournalDate(serial2330);
  assert.ok(parsed2330);
  assert.equal(toLocalDateKey(parsed2330), '2026-12-06');
  assert.equal(parsed2330.getHours(), 23);
  assert.equal(parsed2330.getMinutes(), 30);

  // 2026-12-07 00:30:00 serial date must stay 2026-12-07
  const dec7UtcMs = Date.UTC(2026, 11, 7, 0, 30, 0);
  const serial0030 = dec7UtcMs / 86400000 + 25569;
  const parsed0030 = parseJournalDate(serial0030);
  assert.ok(parsed0030);
  assert.equal(toLocalDateKey(parsed0030), '2026-12-07');
  assert.equal(parsed0030.getHours(), 0);

  // Date-only YYYY-MM-DD must never shift backwards in negative UTC offsets
  const dateOnly = parseJournalDate('2026-12-06');
  assert.ok(dateOnly);
  assert.equal(toLocalDateKey(dateOnly), '2026-12-06');

  // Single-digit French day/month must parse as Dec 6, NOT June 12
  const frSingleDigit = parseJournalDate('6/12/2026 à 14h05');
  assert.ok(frSingleDigit);
  assert.equal(toLocalDateKey(frSingleDigit), '2026-12-06');
  assert.equal(frSingleDigit.getHours(), 14);
  assert.equal(frSingleDigit.getMinutes(), 5);
});

test('parseJournalRows does not drop row 0 data without header or 4-column rows', () => {
  const rowsWithoutHeader = parseJournalRows([
    ['2026-12-06T11:00:00.000Z', 'Marché A', 'Vin chaud', '4,50'],
    ['2026-12-06T11:15:00.000Z', 'Marché A', 'Bougie', '10,00', 'CB'],
  ]);
  assert.equal(rowsWithoutHeader.length, 2);
  assert.equal(rowsWithoutHeader[0].product, 'Vin chaud');
  assert.equal(rowsWithoutHeader[0].amount, 4.5);
  assert.equal(rowsWithoutHeader[0].paymentMode, 'Espèces');
  assert.equal(rowsWithoutHeader[1].paymentMode, 'CB');
});

test('computeDailyKpisFromJournal isolates same-named products across markets and computeHourlySeries handles cancellations accurately', () => {
  const mkLocal = (day: number, h: number) =>
    new Date(2026, 11, day, h, 10, 0, 0).toISOString();

  const marketsList = [
    {
      title: 'Marché Nord',
      products: [
        {
          id: 'n1',
          rowIndex: 2,
          name: 'Bougie',
          purchasePrice: 2,
          salePrice: 10,
          salesCB: 1,
          salesCash: 0,
        },
      ],
    },
    {
      title: 'Marché Sud',
      products: [
        {
          id: 's1',
          rowIndex: 2,
          name: 'Bougie',
          purchasePrice: 6,
          salePrice: 15,
          salesCB: 1,
          salesCash: 0,
        },
      ],
    },
  ];

  const entries: JournalEntry[] = [
    {id: '1', timestamp: mkLocal(6, 10), market: 'Marché Nord ', product: 'Bougie', amount: 10, paymentMode: 'CB'},
    {id: '2', timestamp: mkLocal(6, 11), market: ' Marché Sud', product: 'Bougie', amount: 15, paymentMode: 'Espèces'},
    {id: '3', timestamp: mkLocal(6, 15), market: 'Marché Nord', product: 'Bougie', amount: -10, paymentMode: 'CB'},
    {id: '4', timestamp: mkLocal(6, 16), market: 'Marché Nord', product: 'Bougie', amount: 10, paymentMode: 'CB'},
  ];

  const allReport = computeDailyKpisFromJournal(
    entries,
    marketsList.flatMap((m) => m.products),
    'ALL',
    '2026-12-06',
    marketsList,
  );
  // Net units: Nord (1 - 1 + 1 = 1 @ cost 2), Sud (1 @ cost 6) => total revenue 25, cost 8, margin 17
  assert.equal(allReport.filteredEntries.length, 4);
  assert.equal(allReport.kpis.totalRevenue, 25);
  assert.equal(allReport.kpis.totalMargin, 17);
  assert.equal(allReport.kpis.totalUnits, 2);

  // Hourly cumulative series for Marché Nord: 10h (+10 => 10), 15h (-10 => 0), 16h (+10 => 10)
  const nordHourly = computeHourlySeries(entries, 'Marché Nord', '2026-12-06');
  assert.equal(nordHourly.hourlySales[nordHourly.labels.indexOf('10h')], 10);
  assert.equal(nordHourly.hourlySales[nordHourly.labels.indexOf('15h')], 0);
  assert.equal(nordHourly.hourlySales[nordHourly.labels.indexOf('16h')], 10);
  assert.equal(nordHourly.cumulativeSales[nordHourly.labels.indexOf('15h')], 0);
  assert.equal(nordHourly.cumulativeSales[nordHourly.labels.indexOf('16h')], 10);
});

test('computeJournalVsMarketReconciliation detects discrepancies, daily sums, duplicates, and serial strings', () => {
  const serialAsStr = String((Date.UTC(2026, 11, 12, 16, 0, 0) / 86400000) + 25569);
  const parsedStrSerial = parseJournalDate(serialAsStr);
  assert.ok(parsedStrSerial);
  assert.equal(toLocalDateKey(parsedStrSerial), '2026-12-12');

  const marketsList = [
    {
      title: 'Marché Noël',
      products: [
        {
          id: 'p1',
          rowIndex: 2,
          name: 'Vin chaud',
          purchasePrice: 1,
          salePrice: 4,
          salesCB: 2,
          salesCash: 0,
        },
        {
          id: 'p2',
          rowIndex: 3,
          name: 'Bougie',
          purchasePrice: 3,
          salePrice: 10,
          salesCB: 1,
          salesCash: 0,
        },
      ],
    },
  ];

  const entries: JournalEntry[] = [
    // Saturday: 2 Vin chaud (1s apart => duplicate suspected!) + 1 Bougie = 18
    {id: '1', timestamp: '2026-12-12T10:00:00.000Z', market: 'Marché Noël', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: '2', timestamp: '2026-12-12T10:00:01.000Z', market: 'Marché Noël', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: '3', timestamp: '2026-12-12T11:00:00.000Z', market: 'Marché Noël', product: 'Bougie', amount: 10, paymentMode: 'CB'},
    // Sunday: 1 extra Vin chaud = 4
    {id: '4', timestamp: '2026-12-13T11:00:00.000Z', market: 'Marché Noël', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
  ];

  const recon = computeJournalVsMarketReconciliation(
    entries,
    marketsList[0].products,
    'Marché Noël',
    marketsList,
  );
  assert.equal(recon.marketTotalRevenue, 18); // 2*4 + 1*10
  assert.equal(recon.journalTotalRevenue, 22); // 18 + 4
  assert.equal(recon.revenueDiff, 4);
  assert.equal(recon.dailyTotals.length, 2);
  assert.equal(recon.dailyTotals[0].dateKey, '2026-12-13');
  assert.equal(recon.dailyTotals[0].revenue, 4);
  assert.equal(recon.dailyTotals[1].dateKey, '2026-12-12');
  assert.equal(recon.dailyTotals[1].revenue, 18);
  assert.equal(recon.productDiscrepancies.length, 1);
  assert.equal(recon.productDiscrepancies[0].productName, 'Vin chaud');
  assert.equal(recon.productDiscrepancies[0].unitDiff, 1);
  assert.equal(recon.productDiscrepancies[0].revenueDiff, 4);
  assert.equal(recon.suspectedDuplicates.length, 1);
  assert.equal(recon.suspectedDuplicates[0].product, 'Vin chaud');
});

test('Tout le marché from Journal_Ventes strictly equals the sum of all individual days', () => {
  const products: Product[] = [
    {id: 'p1', rowIndex: 2, name: 'Vin chaud', purchasePrice: 1, salePrice: 4, salesCB: 0, salesCash: 0},
    {id: 'p2', rowIndex: 3, name: 'Bougie', purchasePrice: 3, salePrice: 10, salesCB: 0, salesCash: 0},
  ];
  const entries: JournalEntry[] = [
    {id: '1', timestamp: '2026-12-12T10:15:00', market: 'M1', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: '2', timestamp: '2026-12-12T14:20:00', market: 'M1', product: 'Bougie', amount: 10, paymentMode: 'Espèces'},
    {id: '3', timestamp: '2026-12-13T11:00:00', market: 'M1', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: '4', timestamp: '2026-12-13T15:30:00', market: 'M1', product: 'Vin chaud', amount: -4, paymentMode: 'CB'},
    {id: '5', timestamp: '2026-12-13T16:00:00', market: 'M1', product: 'Bougie', amount: 10, paymentMode: 'CB'},
    // Corrupt/unparseable date row must be excluded from both ALL and per-day
    {id: '6', timestamp: 'not-a-date', market: 'M1', product: 'Bougie', amount: 99, paymentMode: 'CB'},
  ];

  const allReport = computeDailyKpisFromJournal(entries, products, 'M1', 'ALL');
  const dates = getAvailableJournalDates(entries, 'M1');
  assert.deepEqual(dates, ['2026-12-13', '2026-12-12']);

  let sumRev = 0;
  let sumCB = 0;
  let sumCash = 0;
  let sumMargin = 0;
  let sumUnits = 0;
  for (const d of dates) {
    const dayReport = computeDailyKpisFromJournal(entries, products, 'M1', d);
    sumRev += dayReport.kpis.totalRevenue;
    sumCB += dayReport.kpis.totalCB;
    sumCash += dayReport.kpis.totalCash;
    sumMargin += dayReport.kpis.totalMargin;
    sumUnits += dayReport.kpis.totalUnits;
  }

  assert.equal(allReport.kpis.totalRevenue, sumRev);
  assert.equal(allReport.kpis.totalCB, sumCB);
  assert.equal(allReport.kpis.totalCash, sumCash);
  assert.equal(allReport.kpis.totalMargin, sumMargin);
  assert.equal(allReport.kpis.totalUnits, sumUnits);
  assert.equal(allReport.kpis.totalRevenue, 24);
});

test('reconcileJournalToMarkets aligns Journal_Ventes strictly to Caisse so Samedi + Dimanche === Caisse', () => {
  const markets = [
    {
      title: 'Marché Noël',
      products: [
        {id: 'p1', rowIndex: 2, name: 'Vin chaud', purchasePrice: 1, salePrice: 4, salesCB: 2, salesCash: 1},
        {id: 'p2', rowIndex: 3, name: 'Bougie', purchasePrice: 3, salePrice: 10, salesCB: 2, salesCash: 0},
      ],
    },
  ];

  // Caisse total = 3*4 + 2*10 = 32€ (CB: 2*4 + 2*10 = 28€, Espèces: 4€)
  // Journal has:
  // - Saturday: duplicate Vin chaud CB (+4€ at 10:00:00 and +4€ at 10:00:01) + 1 Vin chaud CB (+4€ at 11:00) + 1 Vin chaud Cash (+4€ at 12:00) + 1 Bougie CB (+10€ at 14:00)
  // - Sunday: only 0 Bougie (1 missing CB in Journal, added manually on Caisse!)
  const dirtyEntries: JournalEntry[] = [
    {id: '1', timestamp: '2026-12-12T10:00:00.000Z', market: 'Marché Noël', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: '2', timestamp: '2026-12-12T10:00:01.000Z', market: 'Marché Noël', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: '3', timestamp: '2026-12-12T11:00:00.000Z', market: 'Marché Noël', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: '4', timestamp: '2026-12-12T12:00:00.000Z', market: 'Marché Noël', product: 'Vin chaud', amount: 4, paymentMode: 'Espèces'},
    {id: '5', timestamp: '2026-12-12T14:00:00.000Z', market: 'Marché Noël', product: 'Bougie', amount: 10, paymentMode: 'CB'},
    {id: '6', timestamp: '2026-12-13T15:00:00.000Z', market: 'Marché Noël', product: 'Vin chaud', amount: 0, paymentMode: 'CB'},
  ];

  const aligned = reconcileJournalToMarkets(
    dirtyEntries,
    markets,
    '2026-12-13T16:00:00.000Z',
  );

  const caisseKpis = computeMarketKpis(markets[0].products);
  const reconAfter = computeJournalVsMarketReconciliation(
    aligned,
    markets[0].products,
    'Marché Noël',
    markets,
  );

  assert.equal(reconAfter.revenueDiff, 0);
  assert.equal(reconAfter.productDiscrepancies.length, 0);
  assert.equal(reconAfter.journalTotalRevenue, caisseKpis.totalRevenue);

  const dates = getAvailableJournalDates(aligned, 'Marché Noël');
  const summedDaysRev = dates.reduce(
    (sum, d) =>
      sum + computeDailyKpisFromJournal(aligned, markets[0].products, 'Marché Noël', d, markets).kpis.totalRevenue,
    0,
  );
  assert.equal(summedDaysRev, caisseKpis.totalRevenue);
});

test('findSuspectedDuplicateEntryIds flags 10s repeats and 60s excess repeats while leaving aligned sales clean', () => {
  const markets = [
    {
      title: 'Marché Noël',
      products: [
        {id: 'p1', rowIndex: 2, name: 'Vin chaud', purchasePrice: 1, salePrice: 4, salesCB: 1, salesCash: 0},
        {id: 'p2', rowIndex: 3, name: 'Bougie', purchasePrice: 3, salePrice: 10, salesCB: 2, salesCash: 0},
      ],
    },
  ];

  const entries: JournalEntry[] = [
    // Vin chaud CB: Caisse = 1, Journal = 3 (excess!).
    // d1 at 10:00:00, d2 at 10:00:08 (<=10s), d3 at 10:00:45 (<=60s while bucket has excess)
    {id: 'd1', timestamp: '2026-12-12T10:00:00.000Z', market: 'Marché Noël', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: 'd2', timestamp: '2026-12-12T10:00:08.000Z', market: 'Marché Noël', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    {id: 'd3', timestamp: '2026-12-12T10:00:45.000Z', market: 'Marché Noël', product: 'Vin chaud', amount: 4, paymentMode: 'CB'},
    // Bougie CB: Caisse = 2, Journal = 2 (aligned, 30s apart => must NOT be flagged)
    {id: 'b1', timestamp: '2026-12-12T11:00:00.000Z', market: 'Marché Noël', product: 'Bougie', amount: 10, paymentMode: 'CB'},
    {id: 'b2', timestamp: '2026-12-12T11:00:30.000Z', market: 'Marché Noël', product: 'Bougie', amount: 10, paymentMode: 'CB'},
  ];

  const suspected = findSuspectedDuplicateEntryIds(entries, markets, 'Marché Noël');
  assert.equal(suspected.has('d1'), false);
  assert.equal(suspected.has('d2'), true);
  assert.equal(suspected.has('d3'), true);
  assert.equal(suspected.has('b1'), false);
  assert.equal(suspected.has('b2'), false);
});
