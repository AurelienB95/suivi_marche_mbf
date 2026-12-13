import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  BarChart3,
  Calculator,
  ListChecks,
  Moon,
  RefreshCw,
  Settings,
  Sun,
} from 'lucide-react';
import type {User} from 'firebase/auth';
import type {
  AppTab,
  JournalEntry,
  MarketTab,
  OfflineOperation,
  PaymentMode,
  Product,
  SheetConfig,
  SyncConnectionState,
  ThemeMode,
} from './types/pos';
import {
  applySaleDelta,
  reconcileJournalToMarkets,
  roundCurrency,
} from './utils/sheetsLogic';
import {
  clearLegacyDemoStorage,
  loadCachedSheetData,
  loadOfflineQueue,
  loadSheetConfig,
  loadThemePreference,
  saveCachedSheetData,
  saveOfflineQueue,
  saveSheetConfig,
  saveThemePreference,
} from './utils/persistence';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logoutGoogle,
} from './services/googleAuth';
import {
  createMarketTabInSheet,
  createTemplateSpreadsheetInDrive,
  fetchSpreadsheetData,
  initializeMarketHeadersInSheet,
  openGoogleSheetPicker,
  replaceJournalRowsInSheet,
  SheetsApiError,
  updateSaleAndLogInSheet,
  writeProductRowInSheet,
} from './services/googleSheetsApi';
import {CaisseView} from './components/CaisseView';
import {RapportsView} from './components/RapportsView';
import {ControleView} from './components/ControleView';
import {ReglagesView} from './components/ReglagesView';
import {ProductModal} from './components/ProductModal';
import {NewMarketModal} from './components/NewMarketModal';
import {ConfirmDialog} from './components/ConfirmDialog';
import {OfflineIndicator} from './components/OfflineIndicator';

interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'default' | 'danger';
  action: () => Promise<void> | void;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('caisse');
  const [theme, setTheme] = useState<ThemeMode>(() => loadThemePreference());

  // Persistent Sheet link (survives app restarts & PWA cold opens)
  const [sheetConfig, setSheetConfig] = useState<SheetConfig | null>(() =>
    loadSheetConfig(),
  );

  // Google Auth state (token strictly in-memory)
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    getAccessToken(),
  );

  // Market & Journal state initialized from saved Sheet cache (empty until a Sheet is linked)
  const initialSnapshot = useMemo(() => {
    clearLegacyDemoStorage();
    const savedConfig = loadSheetConfig();
    if (savedConfig) {
      return (
        loadCachedSheetData() ?? {
          markets: [],
          journal: [],
          lastSyncedAt: null,
        }
      );
    }
    return {
      markets: [],
      journal: [],
      lastSyncedAt: null,
    };
  }, []);

  const [markets, setMarkets] = useState<MarketTab[]>(initialSnapshot.markets);
  const marketsRef = useRef<MarketTab[]>(markets);
  useEffect(() => {
    marketsRef.current = markets;
  }, [markets]);
  const [journal, setJournal] = useState<JournalEntry[]>(
    initialSnapshot.journal,
  );
  const journalRef = useRef<JournalEntry[]>(journal);
  useEffect(() => {
    journalRef.current = journal;
  }, [journal]);
  const [activeMarketTitle, setActiveMarketTitle] = useState<string>(() => {
    const savedConfig = loadSheetConfig();
    if (
      savedConfig?.lastActiveMarket &&
      initialSnapshot.markets.some(
        (m) => m.title === savedConfig.lastActiveMarket,
      )
    ) {
      return savedConfig.lastActiveMarket;
    }
    return initialSnapshot.markets[0]?.title ?? '';
  });

  const [offlineQueue, setOfflineQueue] = useState<OfflineOperation[]>(() =>
    loadOfflineQueue(),
  );
  const isFlushingRef = useRef(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    text: string;
    tone: 'info' | 'error';
  } | null>(null);

  // Modals
  const [productModalState, setProductModalState] = useState<{
    open: boolean;
    mode: 'add' | 'edit';
    product: Product | null;
  }>({open: false, mode: 'add', product: null});
  const [newMarketModalOpen, setNewMarketModalOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] =
    useState<PendingConfirmation | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const showToast = useCallback(
    (text: string, tone: 'info' | 'error' = 'info') => {
      setToast({text, tone});
    },
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Apply Tailwind v4 dark class & meta theme-color
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemePreference(theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        theme === 'dark' ? '#0f172a' : '#15803d',
      );
    }
  }, [theme]);

  // Persist markets & journal to local cache when linked to a Google Sheet
  useEffect(() => {
    if (sheetConfig) {
      saveCachedSheetData({
        markets,
        journal,
        lastSyncedAt: new Date().toISOString(),
      });
    }
  }, [markets, journal, sheetConfig]);

  // Persist offline queue
  useEffect(() => {
    saveOfflineQueue(offlineQueue);
  }, [offlineQueue]);

  // Persist active market selection inside saved Sheet config
  useEffect(() => {
    if (sheetConfig && activeMarketTitle) {
      const updated = {...sheetConfig, lastActiveMarket: activeMarketTitle};
      saveSheetConfig(updated);
    }
  }, [activeMarketTitle, sheetConfig]);

  const handleApiError = useCallback(
    (err: unknown): boolean => {
      if (err instanceof SheetsApiError) {
        if (err.code === 'UNAUTHORIZED') {
          clearAccessToken();
          setAccessToken(null);
          setErrorMessage(err.message);
          showToast(err.message, 'error');
          return false;
        }
        if (err.code === 'NETWORK') {
          setStatusMessage(err.message);
          return true; // indicates offline fallback is appropriate
        }
        setErrorMessage(err.message);
        showToast(err.message, 'error');
        return false;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Erreur inattendue lors de la communication avec Google Sheets.';
      setErrorMessage(msg);
      showToast(msg, 'error');
      return false;
    },
    [showToast],
  );

  const syncFromSpreadsheet = useCallback(
    async (config: SheetConfig, token: string) => {
      setIsSyncing(true);
      setErrorMessage(null);
      try {
        const data = await fetchSpreadsheetData(config.spreadsheetId, token);
        const updatedConfig: SheetConfig = {
          ...config,
          spreadsheetName: data.spreadsheetName,
        };
        setSheetConfig(updatedConfig);
        saveSheetConfig(updatedConfig);
        setMarkets(data.markets);
        setJournal(data.journal);

        setActiveMarketTitle((prev) => {
          if (prev && data.markets.some((m) => m.title === prev)) return prev;
          if (
            config.lastActiveMarket &&
            data.markets.some((m) => m.title === config.lastActiveMarket)
          ) {
            return config.lastActiveMarket;
          }
          return data.markets[0]?.title ?? '';
        });

        setStatusMessage(
          `Synchronisé à ${new Date().toLocaleTimeString('fr-FR', {
            hour: '2-digit',
            minute: '2-digit',
          })}`,
        );
      } catch (err) {
        handleApiError(err);
      } finally {
        setIsSyncing(false);
      }
    },
    [handleApiError],
  );

  const flushQueueAndSync = useCallback(
    async (
      config: SheetConfig,
      token: string,
      queueSnapshot: OfflineOperation[],
    ) => {
      if (isFlushingRef.current || queueSnapshot.length === 0) return;
      isFlushingRef.current = true;
      setIsSyncing(true);
      setErrorMessage(null);
      const succeededIds = new Set<string>();
      const updatedOps = new Map<string, OfflineOperation>();
      let failed = false;

      // Read latest remote Sheet counters so queued SALE_ADJUSTMENT ops apply
      // relative deltas (+1/-1) instead of overwriting newer counts backwards.
      const remoteCounters = new Map<string, {cb: number; cash: number}>();
      const hasSaleAdjustments = queueSnapshot.some(
        (op) => op.type === 'SALE_ADJUSTMENT' && !op.sheetUpdated,
      );
      if (hasSaleAdjustments) {
        try {
          const remoteData = await fetchSpreadsheetData(
            config.spreadsheetId,
            token,
          );
          for (const m of remoteData.markets) {
            for (const p of m.products) {
              remoteCounters.set(`${m.title.trim()}:::${p.rowIndex}`, {
                cb: p.salesCB,
                cash: p.salesCash,
              });
            }
          }
        } catch (err) {
          failed = true;
          handleApiError(err);
        }
      }

      for (const op of queueSnapshot) {
        if (failed) break;
        try {
          if (op.type === 'CREATE_MARKET') {
            await createMarketTabInSheet(
              config.spreadsheetId,
              op.marketTitle,
              token,
            );
          } else if (op.type === 'ADD_PRODUCT') {
            await writeProductRowInSheet(
              config.spreadsheetId,
              op.market,
              op.product,
              token,
            );
            remoteCounters.set(
              `${op.market.trim()}:::${op.product.rowIndex}`,
              {cb: op.product.salesCB, cash: op.product.salesCash},
            );
          } else if (op.type === 'EDIT_PRODUCT') {
            const counterKey = `${op.market.trim()}:::${op.product.rowIndex}`;
            const liveCounters = remoteCounters.get(counterKey);
            const productToWrite: Product = liveCounters
              ? {
                  ...op.product,
                  salesCB: liveCounters.cb,
                  salesCash: liveCounters.cash,
                }
              : op.product;
            await writeProductRowInSheet(
              config.spreadsheetId,
              op.market,
              productToWrite,
              token,
            );
          } else if (op.type === 'SALE_ADJUSTMENT') {
            const counterKey = `${op.market.trim()}:::${op.rowIndex}`;
            let targetCB = op.newCB;
            let targetCash = op.newCash;

            if (!op.sheetUpdated) {
              const live = remoteCounters.get(counterKey);
              const opDelta: 1 | -1 =
                op.delta ?? (op.amountDelta >= 0 ? 1 : -1);
              if (live) {
                if (op.paymentMode === 'CB') {
                  targetCB = Math.max(0, live.cb + opDelta);
                  targetCash = live.cash;
                } else {
                  targetCB = live.cb;
                  targetCash = Math.max(0, live.cash + opDelta);
                }
              }
              remoteCounters.set(counterKey, {cb: targetCB, cash: targetCash});
            }

            await updateSaleAndLogInSheet(
              config.spreadsheetId,
              op.market,
              op.productName,
              op.rowIndex,
              targetCB,
              targetCash,
              op.amountDelta,
              op.paymentMode,
              op.timestamp,
              token,
              {skipCounterWrite: !!op.sheetUpdated},
            );
          }
          succeededIds.add(op.id);
        } catch (err) {
          failed = true;
          if (
            op.type === 'SALE_ADJUSTMENT' &&
            err instanceof SheetsApiError &&
            err.sheetUpdated
          ) {
            updatedOps.set(op.id, {...op, sheetUpdated: true});
          }
          handleApiError(err);
        }
      }

      setOfflineQueue((prev) =>
        prev
          .filter((op) => !succeededIds.has(op.id))
          .map((op) => updatedOps.get(op.id) ?? op),
      );
      isFlushingRef.current = false;

      if (!failed) {
        await syncFromSpreadsheet(config, token);
        showToast('Modifications envoyées vers Google Sheets.');
      } else {
        setIsSyncing(false);
      }
    },
    [handleApiError, showToast, syncFromSpreadsheet],
  );

  // Initialize Firebase Auth listener
  useEffect(() => {
    const unsubscribe = initAuth((nextUser, nextToken) => {
      setUser(nextUser);
      setAccessToken(nextToken);
    });
    return () => unsubscribe();
  }, []);

  // Auto-flush queued edits then sync whenever saved sheetConfig & accessToken exist
  useEffect(() => {
    if (!sheetConfig || !accessToken || !navigator.onLine) return;
    if (offlineQueue.length > 0) {
      void flushQueueAndSync(sheetConfig, accessToken, offlineQueue);
    } else {
      void syncFromSpreadsheet(sheetConfig, accessToken);
    }
    // Only trigger when accessToken transitions or spreadsheetId changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, sheetConfig?.spreadsheetId]);

  // Auto-flush queued edits when browser regains internet connectivity
  useEffect(() => {
    const handleOnline = () => {
      if (!sheetConfig || !accessToken || offlineQueue.length === 0) return;
      void flushQueueAndSync(sheetConfig, accessToken, offlineQueue);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [accessToken, flushQueueAndSync, offlineQueue, sheetConfig]);

  const connectionState: SyncConnectionState = useMemo(() => {
    if (!sheetConfig) return 'unconfigured';
    if (errorMessage) return 'error';
    if (!accessToken) return 'needs_auth';
    if (offlineQueue.length > 0) return 'offline_queued';
    return 'connected';
  }, [sheetConfig, errorMessage, accessToken, offlineQueue.length]);

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    try {
      const res = await googleSignIn();
      setUser(res.user);
      setAccessToken(res.accessToken);
      showToast('Compte Google connecté.');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Connexion Google annulée ou impossible.';
      setErrorMessage(msg);
      showToast(msg, 'error');
    }
  };

  const handleGoogleLogout = async () => {
    await logoutGoogle();
    setUser(null);
    setAccessToken(null);
    showToast('Session Google fermée.');
  };

  const handleLinkSpreadsheetId = async (
    spreadsheetId: string,
    nameHint?: string,
    tokenOverride?: string,
  ) => {
    const nextConfig: SheetConfig = {
      spreadsheetId,
      spreadsheetName: nameHint || 'Google Sheet lié',
      lastActiveMarket: '',
    };
    setSheetConfig(nextConfig);
    saveSheetConfig(nextConfig);
    setErrorMessage(null);

    const activeToken = tokenOverride ?? accessToken ?? getAccessToken();
    if (!activeToken) {
      setStatusMessage(
        'Identifiant mémorisé de façon pérenne. Connectez-vous avec Google pour charger les onglets.',
      );
      showToast('Fichier mémorisé. Connectez Google pour synchroniser.');
      return;
    }

    await syncFromSpreadsheet(nextConfig, activeToken);
    showToast('Google Sheet lié et synchronisé.');
  };

  const handleOpenPicker = async () => {
    let token = accessToken;
    if (!token) {
      try {
        const res = await googleSignIn();
        setUser(res.user);
        setAccessToken(res.accessToken);
        token = res.accessToken;
      } catch {
        showToast('Connectez votre compte Google pour ouvrir Drive.', 'error');
        return;
      }
    }

    openGoogleSheetPicker(
      token,
      (file) => {
        void handleLinkSpreadsheetId(file.id, file.name, token);
      },
      (msg) => {
        setErrorMessage(msg);
        showToast(msg, 'error');
      },
    );
  };

  const handleCreateTemplateSheet = () => {
    setConfirmDialog({
      title: 'Créer le Google Sheet modèle dans votre Drive ?',
      description:
        'Un nouveau classeur « Suivi Marché — Caisse 2026 » sera créé dans votre Google Drive avec un onglet « Marché 2026 » (colonnes A:I préformatées) et l’onglet masqué « Journal_Ventes ».',
      confirmLabel: 'Créer dans Google Drive',
      action: async () => {
        setIsSyncing(true);
        try {
          let token = accessToken;
          if (!token) {
            const res = await googleSignIn();
            setUser(res.user);
            setAccessToken(res.accessToken);
            token = res.accessToken;
          }
          const created = await createTemplateSpreadsheetInDrive(
            'Suivi Marché — Caisse 2026',
            'Marché 2026',
            token,
          );
          await handleLinkSpreadsheetId(
            created.spreadsheetId,
            created.spreadsheetName,
            token,
          );
          showToast('Modèle créé dans Google Drive et associé.');
        } catch (err) {
          handleApiError(err);
        } finally {
          setIsSyncing(false);
        }
      },
    });
  };

  const executeFlushOfflineQueue = async () => {
    if (!sheetConfig || !accessToken || offlineQueue.length === 0) return;
    await flushQueueAndSync(sheetConfig, accessToken, offlineQueue);
  };

  const requestFlushOfflineQueue = () => {
    if (offlineQueue.length === 0) return;
    setConfirmDialog({
      title: 'Synchroniser la file locale ?',
      description: `Cette action va envoyer ${offlineQueue.length} opération(s) enregistrée(s) localement vers votre Google Sheet « ${sheetConfig?.spreadsheetName} ».`,
      confirmLabel: 'Synchroniser maintenant',
      action: executeFlushOfflineQueue,
    });
  };

  const handleSaleDelta = async (
    product: Product,
    mode: PaymentMode,
    delta: 1 | -1,
  ) => {
    // Read latest counters synchronously from marketsRef so rapid double-taps
    // never reuse stale counts and cause Sheet vs Journal_Ventes drift.
    const latestProduct =
      marketsRef.current
        .find((m) => m.title === activeMarketTitle)
        ?.products.find((p) => p.id === product.id) ?? product;

    const result = applySaleDelta(latestProduct, mode, delta);
    if (!result) return;

    const timestamp = new Date().toISOString();
    const {updated, amountDelta} = result;

    const nextMarkets = marketsRef.current.map((m) =>
      m.title === activeMarketTitle
        ? {
            ...m,
            products: m.products.map((p) =>
              p.id === latestProduct.id ? updated : p,
            ),
          }
        : m,
    );
    marketsRef.current = nextMarkets;
    setMarkets(nextMarkets);

    const newLog: JournalEntry = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp,
      market: activeMarketTitle,
      product: latestProduct.name,
      amount: amountDelta,
      paymentMode: mode,
    };
    setJournal((prev) => [...prev, newLog]);

    if (!sheetConfig) {
      return;
    }

    const enqueueSale = (sheetUpdated = false) => {
      setOfflineQueue((prev) => [
        ...prev,
        {
          id: `op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'SALE_ADJUSTMENT',
          market: activeMarketTitle,
          productId: latestProduct.id,
          productName: latestProduct.name,
          rowIndex: latestProduct.rowIndex,
          delta,
          newCB: updated.salesCB,
          newCash: updated.salesCash,
          amountDelta,
          paymentMode: mode,
          timestamp,
          sheetUpdated,
        },
      ]);
    };

    if (!accessToken || !navigator.onLine) {
      enqueueSale(false);
      return;
    }

    try {
      await updateSaleAndLogInSheet(
        sheetConfig.spreadsheetId,
        activeMarketTitle,
        latestProduct.name,
        latestProduct.rowIndex,
        updated.salesCB,
        updated.salesCash,
        amountDelta,
        mode,
        timestamp,
        accessToken,
      );
    } catch (err) {
      const shouldQueue = handleApiError(err);
      if (shouldQueue || err instanceof SheetsApiError) {
        enqueueSale(err instanceof SheetsApiError ? !!err.sheetUpdated : false);
      }
    }
  };

  const handleCreateMarket = async (marketTitle: string) => {
    const newMarket: MarketTab = {
      title: marketTitle,
      products: [],
      missingHeaders: false,
    };

    if (sheetConfig) {
      if (!accessToken || !navigator.onLine) {
        setMarkets((prev) => [...prev, newMarket]);
        setActiveMarketTitle(marketTitle);
        setOfflineQueue((prev) => [
          ...prev,
          {
            id: `op-${Date.now()}`,
            type: 'CREATE_MARKET',
            marketTitle,
            timestamp: new Date().toISOString(),
          },
        ]);
        showToast(
          `Marché « ${marketTitle} » créé localement (sera envoyé à Google Sheets lors de la prochaine synchro).`,
        );
        return;
      }

      const {sheetId} = await createMarketTabInSheet(
        sheetConfig.spreadsheetId,
        marketTitle,
        accessToken,
      );
      newMarket.sheetId = sheetId;
    }

    setMarkets((prev) => [...prev, newMarket]);
    setActiveMarketTitle(marketTitle);
    showToast(`Marché « ${marketTitle} » créé.`);
  };

  const handleProductModalSubmit = async (values: {
    name: string;
    salePrice: number;
    purchasePrice: number;
  }) => {
    const currentMarket = markets.find((m) => m.title === activeMarketTitle);
    if (!currentMarket) return;

    if (productModalState.mode === 'add') {
      const maxRow = currentMarket.products.reduce(
        (max, p) => Math.max(max, p.rowIndex),
        1,
      );
      const nextRowIndex = maxRow + 1;
      const newProduct: Product = {
        id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rowIndex: nextRowIndex,
        name: values.name,
        salePrice: roundCurrency(values.salePrice),
        purchasePrice: roundCurrency(values.purchasePrice),
        salesCB: 0,
        salesCash: 0,
      };

      if (sheetConfig) {
        if (!accessToken || !navigator.onLine) {
          setOfflineQueue((prev) => [
            ...prev,
            {
              id: `op-${Date.now()}`,
              type: 'ADD_PRODUCT',
              market: currentMarket.title,
              product: newProduct,
              timestamp: new Date().toISOString(),
            },
          ]);
        } else {
          await writeProductRowInSheet(
            sheetConfig.spreadsheetId,
            currentMarket.title,
            newProduct,
            accessToken,
          );
        }
      }

      setMarkets((prev) =>
        prev.map((m) =>
          m.title === currentMarket.title
            ? {...m, products: [...m.products, newProduct]}
            : m,
        ),
      );
      showToast(`Produit « ${newProduct.name} » ajouté.`);
      return;
    }

    if (productModalState.mode === 'edit' && productModalState.product) {
      const latestMatch = currentMarket.products.find(
        (p) => p.id === productModalState.product?.id,
      );
      const baseProduct = latestMatch ?? productModalState.product;
      const updatedProduct: Product = {
        ...baseProduct,
        name: values.name,
        salePrice: roundCurrency(values.salePrice),
        purchasePrice: roundCurrency(values.purchasePrice),
      };

      if (sheetConfig) {
        if (!accessToken || !navigator.onLine) {
          setOfflineQueue((prev) => [
            ...prev,
            {
              id: `op-${Date.now()}`,
              type: 'EDIT_PRODUCT',
              market: currentMarket.title,
              product: updatedProduct,
              timestamp: new Date().toISOString(),
            },
          ]);
        } else {
          await writeProductRowInSheet(
            sheetConfig.spreadsheetId,
            currentMarket.title,
            updatedProduct,
            accessToken,
          );
        }
      }

      setMarkets((prev) =>
        prev.map((m) =>
          m.title === currentMarket.title
            ? {
                ...m,
                products: m.products.map((p) =>
                  p.id === updatedProduct.id ? updatedProduct : p,
                ),
              }
            : m,
        ),
      );
      showToast(`Produit « ${updatedProduct.name} » mis à jour.`);
    }
  };

  const handleInitializeHeaders = (marketTitle: string) => {
    const targetMarket = markets.find((m) => m.title === marketTitle);
    if (!sheetConfig || !targetMarket) return;

    setConfirmDialog({
      title: `Initialiser les colonnes de « ${marketTitle} » ?`,
      description:
        "Cette action va écrire les 9 en-têtes obligatoires (Produit, Prix d'achat, Prix de vente, Ventes CB, Ventes Espèces, Total CB, Total Espèces, Total Ventes, Marge Totale) sur la ligne 1 de cet onglet Google Sheet.",
      confirmLabel: 'Écrire les en-têtes',
      action: async () => {
        if (!accessToken) {
          showToast('Connectez Google pour modifier le fichier.', 'error');
          return;
        }
        await initializeMarketHeadersInSheet(
          sheetConfig.spreadsheetId,
          marketTitle,
          targetMarket.sheetId,
          accessToken,
        );
        await syncFromSpreadsheet(sheetConfig, accessToken);
        showToast(`Colonnes initialisées pour « ${marketTitle} ».`);
      },
    });
  };

  const handleDeleteJournalEntry = async (entry: JournalEntry) => {
    const previousJournal = journalRef.current;
    const nextJournal = previousJournal.filter((item) => item.id !== entry.id);
    if (nextJournal.length === previousJournal.length) return;

    journalRef.current = nextJournal;
    setJournal(nextJournal);

    if (!sheetConfig) {
      showToast(`Ligne « ${entry.product} » supprimée.`);
      return;
    }

    setIsSyncing(true);
    try {
      let token = accessToken;
      if (!token) {
        const res = await googleSignIn();
        setUser(res.user);
        setAccessToken(res.accessToken);
        token = res.accessToken;
      }
      await replaceJournalRowsInSheet(
        sheetConfig.spreadsheetId,
        nextJournal,
        token,
      );
      await syncFromSpreadsheet(sheetConfig, token);
      showToast(`Ligne « ${entry.product} » supprimée de Journal_Ventes.`);
    } catch (err) {
      journalRef.current = previousJournal;
      setJournal(previousJournal);
      handleApiError(err);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAlignJournalToCaisse = () => {
    setConfirmDialog({
      title: 'Aligner le journal des ventes sur la Caisse ?',
      description:
        'Les chiffres de la Caisse restent intacts. Cette action nettoie les doublons et ajuste Journal_Ventes sur votre Google Sheet en conservant les dates des ventes pour que la somme des jours corresponde exactement à la Caisse.',
      confirmLabel: 'Aligner sur la Caisse',
      action: async () => {
        const aligned = reconcileJournalToMarkets(journal, markets);
        if (!sheetConfig) {
          setJournal(aligned);
          showToast('Historique aligné sur la Caisse.');
          return;
        }
        setIsSyncing(true);
        try {
          let token = accessToken;
          if (!token) {
            const res = await googleSignIn();
            setUser(res.user);
            setAccessToken(res.accessToken);
            token = res.accessToken;
          }
          await replaceJournalRowsInSheet(
            sheetConfig.spreadsheetId,
            aligned,
            token,
          );
          await syncFromSpreadsheet(sheetConfig, token);
          showToast('Journal_Ventes aligné sur la Caisse.');
        } catch (err) {
          handleApiError(err);
        } finally {
          setIsSyncing(false);
        }
      },
    });
  };

  const handleDisconnectSheet = () => {
    setConfirmDialog({
      title: 'Dissocier le Google Sheet ?',
      description:
        "L'application sera déconnectée de ce classeur sans supprimer vos données sur Google Drive.",
      confirmLabel: 'Dissocier ce fichier',
      variant: 'danger',
      action: () => {
        setSheetConfig(null);
        saveSheetConfig(null);
        saveCachedSheetData(null);
        setOfflineQueue([]);
        saveOfflineQueue([]);
        setMarkets([]);
        setJournal([]);
        setActiveMarketTitle('');
        setErrorMessage(null);
        setStatusMessage(null);
        showToast('Google Sheet dissocié.');
      },
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-20 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Compact Sticky Top Bar (52px height, adheres to <=15% mobile sticky cap) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex h-[52px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
              Suivi Marché
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {sheetConfig && !accessToken && (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Réactiver Google</span>
              </button>
            )}

            {sheetConfig && accessToken && (
              <button
                type="button"
                onClick={() => syncFromSpreadsheet(sheetConfig, accessToken)}
                disabled={isSyncing}
                aria-label="Synchroniser avec Google Sheets"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">
                  {sheetConfig.spreadsheetName}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))
              }
              aria-label={
                theme === 'light'
                  ? 'Passer en mode sombre'
                  : 'Passer en mode clair'
              }
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === 'light' ? (
                <Moon className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Sun className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        <OfflineIndicator pendingCount={offlineQueue.length} />
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6">
        {toast && (
          <div
            role="status"
            className={`mb-4 rounded-xl border px-4 py-2.5 text-sm font-medium ${
              toast.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/70 dark:text-red-200'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-100'
            }`}
          >
            {toast.text}
          </div>
        )}

        {activeTab === 'caisse' && (
          <CaisseView
            markets={markets}
            activeMarketTitle={activeMarketTitle}
            isSheetConnected={!!sheetConfig}
            onSelectMarket={setActiveMarketTitle}
            onOpenNewMarket={() => setNewMarketModalOpen(true)}
            onOpenAddProduct={() =>
              setProductModalState({open: true, mode: 'add', product: null})
            }
            onOpenEditProduct={(product) =>
              setProductModalState({open: true, mode: 'edit', product})
            }
            onSaleDelta={handleSaleDelta}
            onInitializeHeaders={handleInitializeHeaders}
            onGoToSettings={() => setActiveTab('reglages')}
          />
        )}

        {activeTab === 'rapports' && (
          <RapportsView
            markets={markets}
            activeMarketTitle={activeMarketTitle}
            journal={journal}
            theme={theme}
          />
        )}

        {activeTab === 'controle' && (
          <ControleView
            markets={markets}
            activeMarketTitle={activeMarketTitle}
            journal={journal}
            isSyncing={isSyncing}
            isSheetConnected={!!sheetConfig}
            onDeleteJournalEntry={handleDeleteJournalEntry}
            onAlignJournalToCaisse={handleAlignJournalToCaisse}
          />
        )}

        {activeTab === 'reglages' && (
          <ReglagesView
            user={user}
            hasAccessToken={!!accessToken}
            sheetConfig={sheetConfig}
            connectionState={connectionState}
            statusMessage={statusMessage}
            errorMessage={errorMessage}
            isSyncing={isSyncing}
            pendingQueueCount={offlineQueue.length}
            theme={theme}
            onGoogleSignIn={handleGoogleSignIn}
            onGoogleLogout={handleGoogleLogout}
            onLinkSpreadsheetId={handleLinkSpreadsheetId}
            onOpenPicker={handleOpenPicker}
            onCreateTemplateSheet={handleCreateTemplateSheet}
            onTestAndSync={async () => {
              if (!sheetConfig) return;
              if (!accessToken) {
                await handleGoogleSignIn();
                return;
              }
              await syncFromSpreadsheet(sheetConfig, accessToken);
              showToast('Synchronisation terminée.');
            }}
            onFlushQueue={requestFlushOfflineQueue}
            onDisconnectSheet={handleDisconnectSheet}
            onToggleTheme={setTheme}
          />
        )}
      </main>

      {/* Fixed Bottom Navigation Bar (4 Tabs, 60px height) */}
      <nav
        aria-label="Navigation principale"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe dark:border-slate-800 dark:bg-slate-900/95"
      >
        <div className="mx-auto grid h-[60px] max-w-6xl grid-cols-4 items-center">
          <button
            type="button"
            onClick={() => setActiveTab('caisse')}
            aria-current={activeTab === 'caisse' ? 'page' : undefined}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors ${
              activeTab === 'caisse'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Calculator className="h-5 w-5" aria-hidden="true" />
            <span>Caisse</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('rapports')}
            aria-current={activeTab === 'rapports' ? 'page' : undefined}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors ${
              activeTab === 'rapports'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
            <span>Rapports</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('controle')}
            aria-current={activeTab === 'controle' ? 'page' : undefined}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors ${
              activeTab === 'controle'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <ListChecks className="h-5 w-5" aria-hidden="true" />
            <span>Contrôle</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('reglages')}
            aria-current={activeTab === 'reglages' ? 'page' : undefined}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors ${
              activeTab === 'reglages'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Settings className="h-5 w-5" aria-hidden="true" />
            <span>Réglages</span>
          </button>
        </div>
      </nav>

      {/* Modals */}
      <ProductModal
        open={productModalState.open}
        mode={productModalState.mode}
        initialProduct={productModalState.product}
        marketName={activeMarketTitle}
        isSheetConnected={!!sheetConfig}
        onClose={() =>
          setProductModalState({open: false, mode: 'add', product: null})
        }
        onSubmit={handleProductModalSubmit}
      />

      <NewMarketModal
        open={newMarketModalOpen}
        existingMarkets={markets.map((m) => m.title)}
        isSheetConnected={!!sheetConfig}
        onClose={() => setNewMarketModalOpen(false)}
        onCreate={handleCreateMarket}
      />

      <ConfirmDialog
        open={!!confirmDialog}
        title={confirmDialog?.title ?? ''}
        description={confirmDialog?.description ?? ''}
        confirmLabel={confirmDialog?.confirmLabel}
        variant={confirmDialog?.variant}
        busy={confirmBusy}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={async () => {
          if (!confirmDialog) return;
          setConfirmBusy(true);
          try {
            await confirmDialog.action();
          } finally {
            setConfirmBusy(false);
            setConfirmDialog(null);
          }
        }}
      />
    </div>
  );
}
