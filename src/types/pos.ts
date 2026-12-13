export type PaymentMode = 'CB' | 'Espèces';

export type AppTab = 'caisse' | 'rapports' | 'controle' | 'reglages';

export type ThemeMode = 'light' | 'dark';

export interface Product {
  id: string;
  rowIndex: number;
  name: string;
  purchasePrice: number;
  salePrice: number;
  salesCB: number;
  salesCash: number;
}

export interface MarketTab {
  title: string;
  sheetId?: number;
  products: Product[];
  missingHeaders?: boolean;
}

export interface JournalEntry {
  id: string;
  timestamp: string;
  market: string;
  product: string;
  amount: number;
  paymentMode: PaymentMode;
}

export interface SheetConfig {
  spreadsheetId: string;
  spreadsheetName: string;
  lastActiveMarket: string;
}

export type OfflineOperation =
  | {
      id: string;
      type: 'SALE_ADJUSTMENT';
      market: string;
      productId: string;
      productName: string;
      rowIndex: number;
      delta?: 1 | -1;
      newCB: number;
      newCash: number;
      amountDelta: number;
      paymentMode: PaymentMode;
      timestamp: string;
      sheetUpdated?: boolean;
    }
  | {
      id: string;
      type: 'ADD_PRODUCT';
      market: string;
      product: Product;
      timestamp: string;
    }
  | {
      id: string;
      type: 'EDIT_PRODUCT';
      market: string;
      product: Product;
      timestamp: string;
    }
  | {
      id: string;
      type: 'CREATE_MARKET';
      marketTitle: string;
      timestamp: string;
    };

export type SyncConnectionState =
  | 'unconfigured'
  | 'connected'
  | 'needs_auth'
  | 'offline_queued'
  | 'error';
