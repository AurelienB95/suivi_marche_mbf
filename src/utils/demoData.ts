import type {JournalEntry, MarketTab} from '../types/pos';

function todayAt(hour: number, minute: number): string {
  const now = new Date();
  now.setHours(hour, minute, 0, 0);
  return now.toISOString();
}

export function createDemoDataset(): {
  markets: MarketTab[];
  journal: JournalEntry[];
} {
  const markets: MarketTab[] = [
    {
      title: 'Saint-Péray 2026',
      products: [
        {
          id: 'sp-vin-chaud',
          rowIndex: 2,
          name: 'Vin chaud aux épices',
          purchasePrice: 0.85,
          salePrice: 4.0,
          salesCB: 14,
          salesCash: 22,
        },
        {
          id: 'sp-pain-epices',
          rowIndex: 3,
          name: "Pain d'épices au miel",
          purchasePrice: 2.1,
          salePrice: 6.5,
          salesCB: 9,
          salesCash: 7,
        },
        {
          id: 'sp-bougie',
          rowIndex: 4,
          name: "Bougie cire d'abeille",
          purchasePrice: 3.4,
          salePrice: 12.0,
          salesCB: 8,
          salesCash: 4,
        },
        {
          id: 'sp-couronne',
          rowIndex: 5,
          name: "Couronne de l'Avent",
          purchasePrice: 7.5,
          salePrice: 24.0,
          salesCB: 4,
          salesCash: 2,
        },
        {
          id: 'sp-sables',
          rowIndex: 6,
          name: 'Sachet sablés cannelle',
          purchasePrice: 1.3,
          salePrice: 5.0,
          salesCB: 6,
          salesCash: 11,
        },
        {
          id: 'sp-confiture',
          rowIndex: 7,
          name: 'Coffret confitures Noël',
          purchasePrice: 5.2,
          salePrice: 15.0,
          salesCB: 5,
          salesCash: 3,
        },
      ],
    },
    {
      title: 'Alixan 2026',
      products: [
        {
          id: 'al-bougie',
          rowIndex: 2,
          name: "Bougie cire d'abeille",
          purchasePrice: 3.4,
          salePrice: 12.0,
          salesCB: 11,
          salesCash: 6,
        },
        {
          id: 'al-sapin',
          rowIndex: 3,
          name: 'Sapin bois tourné',
          purchasePrice: 5.5,
          salePrice: 18.0,
          salesCB: 6,
          salesCash: 3,
        },
        {
          id: 'al-chocolat',
          rowIndex: 4,
          name: 'Chocolat chaud maison',
          purchasePrice: 0.75,
          salePrice: 3.5,
          salesCB: 8,
          salesCash: 16,
        },
        {
          id: 'al-couronne',
          rowIndex: 5,
          name: "Couronne de l'Avent",
          purchasePrice: 7.5,
          salePrice: 24.0,
          salesCB: 3,
          salesCash: 1,
        },
      ],
    },
  ];

  // Hourly logs aligned with Saint-Péray 2026 and Alixan 2026 totals
  const journal: JournalEntry[] = [
    {id: 'd1', timestamp: todayAt(9, 25), market: 'Saint-Péray 2026', product: 'Vin chaud aux épices', amount: 16.0, paymentMode: 'Espèces'},
    {id: 'd2', timestamp: todayAt(10, 10), market: 'Saint-Péray 2026', product: "Pain d'épices au miel", amount: 32.5, paymentMode: 'CB'},
    {id: 'd3', timestamp: todayAt(10, 45), market: 'Saint-Péray 2026', product: 'Vin chaud aux épices', amount: 24.0, paymentMode: 'CB'},
    {id: 'd4', timestamp: todayAt(11, 20), market: 'Saint-Péray 2026', product: "Bougie cire d'abeille", amount: 48.0, paymentMode: 'CB'},
    {id: 'd5', timestamp: todayAt(11, 50), market: 'Saint-Péray 2026', product: 'Sachet sablés cannelle', amount: 35.0, paymentMode: 'Espèces'},
    {id: 'd6', timestamp: todayAt(12, 30), market: 'Saint-Péray 2026', product: 'Vin chaud aux épices', amount: 44.0, paymentMode: 'Espèces'},
    {id: 'd7', timestamp: todayAt(14, 15), market: 'Saint-Péray 2026', product: "Couronne de l'Avent", amount: 72.0, paymentMode: 'CB'},
    {id: 'd8', timestamp: todayAt(15, 5), market: 'Saint-Péray 2026', product: 'Coffret confitures Noël', amount: 75.0, paymentMode: 'CB'},
    {id: 'd9', timestamp: todayAt(15, 40), market: 'Saint-Péray 2026', product: "Bougie cire d'abeille", amount: 48.0, paymentMode: 'Espèces'},
    {id: 'd10', timestamp: todayAt(16, 20), market: 'Saint-Péray 2026', product: "Pain d'épices au miel", amount: 71.5, paymentMode: 'Espèces'},
    {id: 'd11', timestamp: todayAt(17, 10), market: 'Saint-Péray 2026', product: 'Vin chaud aux épices', amount: 60.0, paymentMode: 'CB'},
    {id: 'd12', timestamp: todayAt(17, 45), market: 'Saint-Péray 2026', product: "Couronne de l'Avent", amount: 72.0, paymentMode: 'Espèces'},
    {id: 'd13', timestamp: todayAt(18, 15), market: 'Saint-Péray 2026', product: 'Sachet sablés cannelle', amount: 50.0, paymentMode: 'CB'},
    {id: 'd14', timestamp: todayAt(19, 5), market: 'Saint-Péray 2026', product: 'Coffret confitures Noël', amount: 45.0, paymentMode: 'Espèces'},

    {id: 'a1', timestamp: todayAt(10, 30), market: 'Alixan 2026', product: "Bougie cire d'abeille", amount: 60.0, paymentMode: 'CB'},
    {id: 'a2', timestamp: todayAt(11, 40), market: 'Alixan 2026', product: 'Chocolat chaud maison', amount: 28.0, paymentMode: 'Espèces'},
    {id: 'a3', timestamp: todayAt(14, 50), market: 'Alixan 2026', product: 'Sapin bois tourné', amount: 108.0, paymentMode: 'CB'},
    {id: 'a4', timestamp: todayAt(16, 15), market: 'Alixan 2026', product: "Couronne de l'Avent", amount: 96.0, paymentMode: 'CB'},
    {id: 'a5', timestamp: todayAt(17, 30), market: 'Alixan 2026', product: "Bougie cire d'abeille", amount: 144.0, paymentMode: 'Espèces'},
    {id: 'a6', timestamp: todayAt(18, 25), market: 'Alixan 2026', product: 'Sapin bois tourné', amount: 54.0, paymentMode: 'Espèces'},
    {id: 'a7', timestamp: todayAt(19, 10), market: 'Alixan 2026', product: 'Chocolat chaud maison', amount: 56.0, paymentMode: 'CB'},
  ];

  return {markets, journal};
}
