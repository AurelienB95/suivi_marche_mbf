import type {
  JournalEntry,
  MarketTab,
  OfflineOperation,
  SheetConfig,
  ThemeMode,
} from '../types/pos';

const KEYS = {
  SHEET_CONFIG: 'suivi_marche_sheet_config_v1',
  CACHED_DATA: 'suivi_marche_cached_data_v1',
  OFFLINE_QUEUE: 'suivi_marche_offline_queue_v1',
  THEME: 'suivi_marche_theme_v1',
  DEMO_DATA: 'suivi_marche_demo_data_v1',
  CAISSE_LAYOUT: 'suivi_marche_caisse_layout_v1',
} as const;

export type CaisseLayoutMode = 'cards' | 'list';

export interface CachedSheetSnapshot {
  markets: MarketTab[];
  journal: JournalEntry[];
  lastSyncedAt: string | null;
}

export function loadSheetConfig(): SheetConfig | null {
  try {
    const raw = localStorage.getItem(KEYS.SHEET_CONFIG);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SheetConfig>;
    if (!parsed.spreadsheetId) return null;
    return {
      spreadsheetId: parsed.spreadsheetId,
      spreadsheetName: parsed.spreadsheetName ?? 'Google Sheet lié',
      lastActiveMarket: parsed.lastActiveMarket ?? '',
    };
  } catch {
    return null;
  }
}

export function saveSheetConfig(config: SheetConfig | null): void {
  try {
    if (!config) {
      localStorage.removeItem(KEYS.SHEET_CONFIG);
      return;
    }
    localStorage.setItem(KEYS.SHEET_CONFIG, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedSheetData(): CachedSheetSnapshot | null {
  try {
    const raw = localStorage.getItem(KEYS.CACHED_DATA);
    if (!raw) return null;
    return JSON.parse(raw) as CachedSheetSnapshot;
  } catch {
    return null;
  }
}

export function saveCachedSheetData(snapshot: CachedSheetSnapshot | null): void {
  try {
    if (!snapshot) {
      localStorage.removeItem(KEYS.CACHED_DATA);
      return;
    }
    localStorage.setItem(KEYS.CACHED_DATA, JSON.stringify(snapshot));
  } catch {
    // ignore
  }
}

export function loadOfflineQueue(): OfflineOperation[] {
  try {
    const raw = localStorage.getItem(KEYS.OFFLINE_QUEUE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineOperation[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(queue: OfflineOperation[]): void {
  try {
    localStorage.setItem(KEYS.OFFLINE_QUEUE, JSON.stringify(queue));
  } catch {
    // ignore
  }
}

export function loadDemoSnapshot(): CachedSheetSnapshot | null {
  try {
    const raw = localStorage.getItem(KEYS.DEMO_DATA);
    if (!raw) return null;
    return JSON.parse(raw) as CachedSheetSnapshot;
  } catch {
    return null;
  }
}

export function saveDemoSnapshot(snapshot: CachedSheetSnapshot | null): void {
  try {
    if (!snapshot) {
      localStorage.removeItem(KEYS.DEMO_DATA);
      return;
    }
    localStorage.setItem(KEYS.DEMO_DATA, JSON.stringify(snapshot));
  } catch {
    // ignore
  }
}

export function loadThemePreference(): ThemeMode {
  try {
    const stored = localStorage.getItem(KEYS.THEME);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // ignore
  }
  return 'light';
}

export function saveThemePreference(theme: ThemeMode): void {
  try {
    localStorage.setItem(KEYS.THEME, theme);
  } catch {
    // ignore
  }
}

export function loadCaisseLayoutPreference(): CaisseLayoutMode {
  try {
    const stored = localStorage.getItem(KEYS.CAISSE_LAYOUT);
    if (stored === 'list' || stored === 'cards') return stored;
  } catch {
    // ignore
  }
  return 'cards';
}

export function saveCaisseLayoutPreference(mode: CaisseLayoutMode): void {
  try {
    localStorage.setItem(KEYS.CAISSE_LAYOUT, mode);
  } catch {
    // ignore
  }
}
