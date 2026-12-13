import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {JournalEntry, MarketTab} from '../types/pos';
import {
  computeJournalVsMarketReconciliation,
  findSuspectedDuplicateEntryIds,
  formatEuro,
  getAvailableJournalDates,
  parseJournalDate,
  roundCurrency,
  toLocalDateKey,
} from '../utils/sheetsLogic';

interface ControleViewProps {
  markets: MarketTab[];
  activeMarketTitle: string;
  journal: JournalEntry[];
  isSyncing: boolean;
  isSheetConnected: boolean;
  onDeleteJournalEntry: (entry: JournalEntry) => Promise<void> | void;
  onAlignJournalToCaisse: () => void;
}

interface ProductMatchRow {
  key: string;
  productName: string;
  marketName: string;
  caisseCB: number;
  caisseCash: number;
  caisseRevenue: number;
  journalCB: number;
  journalCash: number;
  journalRevenue: number;
  unitDiff: number;
  revenueDiff: number;
}

function formatFrenchDayOption(dateKey: string, todayKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(y, m - 1, d);
  const formatted = dt.toLocaleDateString('fr-FR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  return dateKey === todayKey ? `${formatted} (aujourd'hui)` : formatted;
}

export const ControleView: React.FC<ControleViewProps> = ({
  markets,
  activeMarketTitle,
  journal,
  isSyncing,
  isSheetConnected,
  onDeleteJournalEntry,
  onAlignJournalToCaisse,
}) => {
  const [scope, setScope] = useState<string>(activeMarketTitle || 'ALL');
  const [dayFilter, setDayFilter] = useState<string>('ALL');
  const [productFilter, setProductFilter] = useState<string>('ALL');
  const [showOnlyDuplicates, setShowOnlyDuplicates] = useState<boolean>(false);
  const [showOnlyDiscrepancies, setShowOnlyDiscrepancies] =
    useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const matchedMarket = markets.find(
    (m) => m.title.trim() === scope.trim(),
  );
  const effectiveScope =
    scope === 'ALL'
      ? 'ALL'
      : matchedMarket
        ? matchedMarket.title
        : markets[0]?.title ?? 'ALL';

  const availableDates = useMemo(
    () => getAvailableJournalDates(journal, effectiveScope),
    [journal, effectiveScope],
  );

  const effectiveDay =
    dayFilter === 'ALL' || availableDates.includes(dayFilter)
      ? dayFilter
      : 'ALL';

  const todayKey = toLocalDateKey(new Date());

  const scopedMarkets = useMemo(
    () =>
      effectiveScope === 'ALL'
        ? markets
        : markets.filter((m) => m.title.trim() === effectiveScope.trim()),
    [markets, effectiveScope],
  );

  const scopedProducts = useMemo(
    () => scopedMarkets.flatMap((m) => m.products),
    [scopedMarkets],
  );

  const reconciliation = useMemo(
    () =>
      computeJournalVsMarketReconciliation(
        journal,
        scopedProducts,
        effectiveScope,
        markets,
      ),
    [journal, scopedProducts, effectiveScope, markets],
  );

  const suspectedDuplicateIds = useMemo(
    () => findSuspectedDuplicateEntryIds(journal, markets, effectiveScope),
    [journal, markets, effectiveScope],
  );

  // Full per-product matching table (Caisse vs Journal_Ventes)
  const productComparisonRows = useMemo<ProductMatchRow[]>(() => {
    const map = new Map<string, ProductMatchRow>();
    const priceByMarketProduct = new Map<string, number>();
    const priceByProduct = new Map<string, number>();

    const makeKey = (mName: string, pName: string) =>
      effectiveScope === 'ALL'
        ? `${mName.trim()}:::${pName.trim()}`
        : pName.trim();

    for (const m of scopedMarkets) {
      const mTitle = m.title.trim();
      for (const p of m.products) {
        const pName = p.name.trim();
        priceByMarketProduct.set(`${mTitle}:::${pName}`, p.salePrice);
        if (!priceByProduct.has(pName)) {
          priceByProduct.set(pName, p.salePrice);
        }

        const key = makeKey(mTitle, pName);
        const rev = roundCurrency((p.salesCB + p.salesCash) * p.salePrice);
        const existing = map.get(key);
        if (existing) {
          existing.caisseCB += p.salesCB;
          existing.caisseCash += p.salesCash;
          existing.caisseRevenue = roundCurrency(existing.caisseRevenue + rev);
        } else {
          map.set(key, {
            key,
            productName: pName,
            marketName: mTitle,
            caisseCB: p.salesCB,
            caisseCash: p.salesCash,
            caisseRevenue: rev,
            journalCB: 0,
            journalCash: 0,
            journalRevenue: 0,
            unitDiff: 0,
            revenueDiff: 0,
          });
        }
      }
    }

    const normalizedScope = effectiveScope.trim();
    for (const entry of journal) {
      const eMarket = entry.market.trim();
      if (normalizedScope !== 'ALL' && eMarket !== normalizedScope) continue;
      if (!parseJournalDate(entry.timestamp)) continue;

      const eProduct = entry.product.trim();
      const price =
        priceByMarketProduct.get(`${eMarket}:::${eProduct}`) ??
        priceByProduct.get(eProduct) ??
        0;

      let unitsDelta = 0;
      if (entry.amount !== 0) {
        if (price > 0) {
          unitsDelta = Math.round(entry.amount / price);
          if (unitsDelta === 0) unitsDelta = entry.amount > 0 ? 1 : -1;
        } else {
          unitsDelta = entry.amount > 0 ? 1 : -1;
        }
      }

      const key = makeKey(eMarket, eProduct);
      let row = map.get(key);
      if (!row) {
        row = {
          key,
          productName: eProduct,
          marketName: eMarket,
          caisseCB: 0,
          caisseCash: 0,
          caisseRevenue: 0,
          journalCB: 0,
          journalCash: 0,
          journalRevenue: 0,
          unitDiff: 0,
          revenueDiff: 0,
        };
        map.set(key, row);
      }

      if (entry.paymentMode === 'CB') {
        row.journalCB += unitsDelta;
      } else {
        row.journalCash += unitsDelta;
      }
      row.journalRevenue = roundCurrency(row.journalRevenue + entry.amount);
    }

    const rows = [...map.values()].map((item) => ({
      ...item,
      unitDiff:
        item.journalCB + item.journalCash - (item.caisseCB + item.caisseCash),
      revenueDiff: roundCurrency(item.journalRevenue - item.caisseRevenue),
    }));

    return rows
      .filter(
        (r) =>
          r.caisseCB + r.caisseCash > 0 ||
          r.journalCB + r.journalCash !== 0 ||
          Math.abs(r.revenueDiff) >= 0.01,
      )
      .sort((a, b) => {
        const diffDelta = Math.abs(b.revenueDiff) - Math.abs(a.revenueDiff);
        if (Math.abs(diffDelta) >= 0.01) return diffDelta;
        const unitDelta = Math.abs(b.unitDiff) - Math.abs(a.unitDiff);
        if (unitDelta !== 0) return unitDelta;
        return b.caisseRevenue - a.caisseRevenue;
      });
  }, [scopedMarkets, journal, effectiveScope]);

  const displayedComparisonRows = useMemo(
    () =>
      showOnlyDiscrepancies
        ? productComparisonRows.filter(
            (r) => Math.abs(r.revenueDiff) >= 0.01 || r.unitDiff !== 0,
          )
        : productComparisonRows,
    [productComparisonRows, showOnlyDiscrepancies],
  );

  const availableProducts = useMemo(() => {
    const names = new Set<string>();
    for (const p of scopedProducts) {
      if (p.name.trim()) names.add(p.name.trim());
    }
    const normalizedScope = effectiveScope.trim();
    for (const e of journal) {
      if (normalizedScope === 'ALL' || e.market.trim() === normalizedScope) {
        if (e.product.trim()) names.add(e.product.trim());
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b, 'fr'));
  }, [scopedProducts, journal, effectiveScope]);

  const effectiveProduct =
    productFilter === 'ALL' || availableProducts.includes(productFilter)
      ? productFilter
      : 'ALL';

  const scopedDuplicateCount = useMemo(() => {
    const normalizedScope = effectiveScope.trim();
    return journal.filter((e) => {
      if (normalizedScope !== 'ALL' && e.market.trim() !== normalizedScope) {
        return false;
      }
      return suspectedDuplicateIds.has(e.id);
    }).length;
  }, [journal, effectiveScope, suspectedDuplicateIds]);

  const filteredJournalRows = useMemo(() => {
    const normalizedScope = effectiveScope.trim();
    return journal
      .filter((entry) => {
        if (normalizedScope !== 'ALL' && entry.market.trim() !== normalizedScope) {
          return false;
        }
        if (
          effectiveProduct !== 'ALL' &&
          entry.product.trim() !== effectiveProduct
        ) {
          return false;
        }
        if (effectiveDay !== 'ALL') {
          const dt = parseJournalDate(entry.timestamp);
          if (!dt || toLocalDateKey(dt) !== effectiveDay) return false;
        }
        if (showOnlyDuplicates && !suspectedDuplicateIds.has(entry.id)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ta = parseJournalDate(a.timestamp)?.getTime() ?? 0;
        const tb = parseJournalDate(b.timestamp)?.getTime() ?? 0;
        return tb - ta;
      });
  }, [
    journal,
    effectiveScope,
    effectiveProduct,
    effectiveDay,
    showOnlyDuplicates,
    suspectedDuplicateIds,
  ]);

  const filteredJournalTotal = useMemo(
    () =>
      roundCurrency(
        filteredJournalRows.reduce((sum, entry) => sum + entry.amount, 0),
      ),
    [filteredJournalRows],
  );

  const hasDiscrepancy =
    Math.abs(reconciliation.revenueDiff) >= 0.01 ||
    reconciliation.productDiscrepancies.length > 0 ||
    scopedDuplicateCount > 0;

  const handleTrashClick = async (entry: JournalEntry) => {
    setDeletingId(entry.id);
    try {
      await onDeleteJournalEntry(entry);
    } finally {
      setDeletingId((prev) => (prev === entry.id ? null : prev));
    }
  };

  return (
    <section aria-label="Contrôle et nettoyage des ventes" className="space-y-5">
      {/* Header & Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Contrôle des ventes (Caisse ↔ Excel)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Mettez en correspondance la Caisse et{' '}
              <span className="font-mono">Journal_Ventes</span>, puis supprimez
              les doublons en un clic.
            </p>
          </div>

          <button
            type="button"
            onClick={onAlignJournalToCaisse}
            disabled={isSyncing || !hasDiscrepancy}
            data-testid="controle-align-button"
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Aligner tout sur la Caisse</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div>
            <label
              htmlFor="controle-market-filter"
              className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              Marché
            </label>
            <select
              id="controle-market-filter"
              value={effectiveScope}
              onChange={(e) => {
                setScope(e.target.value);
                setProductFilter('ALL');
              }}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="ALL">Tous les marchés</option>
              {markets.map((m) => (
                <option key={m.title} value={m.title}>
                  {m.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="controle-day-filter"
              className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              Jour
            </label>
            <select
              id="controle-day-filter"
              value={effectiveDay}
              onChange={(e) => setDayFilter(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="ALL">Tous les jours</option>
              {availableDates.map((dateKey) => (
                <option key={dateKey} value={dateKey}>
                  {formatFrenchDayOption(dateKey, todayKey)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="controle-product-filter"
              className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              Produit
            </label>
            <select
              id="controle-product-filter"
              value={effectiveProduct}
              onChange={(e) => setProductFilter(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="ALL">Tous les produits</option>
              {availableProducts.map((pName) => (
                <option key={pName} value={pName}>
                  {pName}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 3 Comparison Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Caisse (référence)
          </p>
          <p
            data-testid="controle-caisse-total"
            className="mt-1.5 font-mono-tabular text-2xl font-bold text-slate-900 dark:text-white"
          >
            {formatEuro(reconciliation.marketTotalRevenue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {reconciliation.marketTotalUnits} articles vendus
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Journal_Ventes (Excel)
          </p>
          <p
            data-testid="controle-journal-total"
            className="mt-1.5 font-mono-tabular text-2xl font-bold text-slate-900 dark:text-white"
          >
            {formatEuro(reconciliation.journalTotalRevenue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {reconciliation.journalRowCount} ligne
            {reconciliation.journalRowCount > 1 ? 's' : ''} ({reconciliation.journalTotalUnits}{' '}
            articles)
          </p>
        </div>

        <div
          className={`rounded-2xl border p-4 ${
            Math.abs(reconciliation.revenueDiff) >= 0.01
              ? 'border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30'
              : 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Écart Journal − Caisse
            </p>
            {Math.abs(reconciliation.revenueDiff) >= 0.01 ? (
              <AlertTriangle
                className="h-4 w-4 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2
                className="h-4 w-4 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
            )}
          </div>
          <p
            data-testid="controle-diff-total"
            className={`mt-1.5 font-mono-tabular text-2xl font-bold ${
              Math.abs(reconciliation.revenueDiff) >= 0.01
                ? 'text-amber-800 dark:text-amber-300'
                : 'text-emerald-800 dark:text-emerald-300'
            }`}
          >
            {reconciliation.revenueDiff > 0 ? '+' : ''}
            {formatEuro(reconciliation.revenueDiff)}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            {scopedDuplicateCount > 0
              ? `${scopedDuplicateCount} doublon${scopedDuplicateCount > 1 ? 's' : ''} possible${scopedDuplicateCount > 1 ? 's' : ''}`
              : Math.abs(reconciliation.revenueDiff) >= 0.01
                ? `${reconciliation.productDiscrepancies.length} produit${reconciliation.productDiscrepancies.length > 1 ? 's' : ''} en écart`
                : 'Caisse et Excel parfaitement alignés'}
          </p>
        </div>
      </div>

      {/* Day-by-day totals strip */}
      {reconciliation.dailyTotals.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Récapitulatif par jour dans Journal_Ventes
            </h3>
            {effectiveDay !== 'ALL' && (
              <button
                type="button"
                onClick={() => setDayFilter('ALL')}
                className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
              >
                Afficher tous les jours
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {reconciliation.dailyTotals.map((day) => {
              const selected = effectiveDay === day.dateKey;
              return (
                <button
                  key={day.dateKey}
                  type="button"
                  onClick={() =>
                    setDayFilter((prev) =>
                      prev === day.dateKey ? 'ALL' : day.dateKey,
                    )
                  }
                  className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                    selected
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-100'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <div className="font-semibold">
                    {formatFrenchDayOption(day.dateKey, todayKey)}
                  </div>
                  <div className="mt-0.5 font-mono-tabular font-bold">
                    {formatEuro(day.revenue)}{' '}
                    <span className="font-normal text-slate-500 dark:text-slate-400">
                      ({day.rowCount} lig.)
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Product matching table (Caisse vs Journal_Ventes) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Correspondance par produit
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cliquez sur un produit pour filtrer ses lignes dans le journal
              ci-dessous.
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setShowOnlyDiscrepancies(false)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                !showOnlyDiscrepancies
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              Tous ({productComparisonRows.length})
            </button>
            <button
              type="button"
              onClick={() => setShowOnlyDiscrepancies(true)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                showOnlyDiscrepancies
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              Écarts ({reconciliation.productDiscrepancies.length})
            </button>
          </div>
        </div>

        {displayedComparisonRows.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            {showOnlyDiscrepancies
              ? 'Aucun écart détecté sur les produits.'
              : 'Aucune vente enregistrée sur ce marché.'}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Produit</th>
                  <th className="py-2 pr-3 text-right font-medium">
                    Caisse (CB / Esp.)
                  </th>
                  <th className="py-2 pr-3 text-right font-medium">
                    Journal (CB / Esp.)
                  </th>
                  <th className="py-2 text-right font-medium">Écart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {displayedComparisonRows.map((row) => {
                  const hasRowDiff =
                    Math.abs(row.revenueDiff) >= 0.01 || row.unitDiff !== 0;
                  const isSelected = effectiveProduct === row.productName;
                  return (
                    <tr
                      key={row.key}
                      onClick={() =>
                        setProductFilter((prev) =>
                          prev === row.productName ? 'ALL' : row.productName,
                        )
                      }
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-emerald-50/80 dark:bg-emerald-950/40'
                          : hasRowDiff
                            ? 'bg-amber-50/40 hover:bg-amber-50 dark:bg-amber-950/15 dark:hover:bg-amber-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white">
                        <div>{row.productName}</div>
                        {effectiveScope === 'ALL' && (
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            {row.marketName}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono-tabular text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {formatEuro(row.caisseRevenue)}
                        </span>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {row.caisseCB} CB · {row.caisseCash} Esp.
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono-tabular text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {formatEuro(row.journalRevenue)}
                        </span>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {row.journalCB} CB · {row.journalCash} Esp.
                        </div>
                      </td>
                      <td className="py-2.5 text-right font-mono-tabular text-xs font-bold">
                        {hasRowDiff ? (
                          <div className="text-amber-700 dark:text-amber-400">
                            {row.revenueDiff > 0 ? '+' : ''}
                            {formatEuro(row.revenueDiff)}
                            {row.unitDiff !== 0 && (
                              <div className="text-[11px] font-medium">
                                {row.unitDiff > 0 ? '+' : ''}
                                {row.unitDiff} art.
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            OK
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Journal_Ventes lines with duplicate badges & Trash2 delete buttons */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Lignes Journal_Ventes ({filteredJournalRows.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isSheetConnected
                ? 'Chaque suppression met à jour directement l’onglet Journal_Ventes sur Google Sheets.'
                : 'Mode local : chaque suppression nettoie directement votre historique local.'}
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setShowOnlyDuplicates(false)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                !showOnlyDuplicates
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              Toutes les lignes
            </button>
            <button
              type="button"
              onClick={() => setShowOnlyDuplicates(true)}
              data-testid="filter-duplicates-button"
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                showOnlyDuplicates
                  ? 'bg-white text-amber-800 shadow-xs dark:bg-slate-900 dark:text-amber-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              Doublons possibles ({scopedDuplicateCount})
            </button>
          </div>
        </div>

        {filteredJournalRows.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            {showOnlyDuplicates
              ? 'Aucun doublon probable détecté sur cette sélection.'
              : 'Aucune ligne trouvée pour ces filtres.'}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Date & heure</th>
                  <th className="py-2 pr-3 font-medium">Produit</th>
                  <th className="py-2 pr-3 font-medium hidden sm:table-cell">
                    Marché
                  </th>
                  <th className="py-2 pr-3 font-medium">Mode</th>
                  <th className="py-2 pr-3 text-right font-medium">Montant</th>
                  <th className="py-2 text-right font-medium">Supprimer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredJournalRows.map((entry) => {
                  const dt = parseJournalDate(entry.timestamp);
                  const timeStr = !dt
                    ? entry.timestamp
                    : dt.toLocaleString('fr-FR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      });
                  const isDuplicate = suspectedDuplicateIds.has(entry.id);
                  const isDeleting = deletingId === entry.id;

                  return (
                    <tr
                      key={entry.id}
                      data-duplicate={isDuplicate ? 'true' : 'false'}
                      className={
                        isDuplicate
                          ? 'bg-amber-50/75 dark:bg-amber-950/30'
                          : undefined
                      }
                    >
                      <td className="py-2.5 pr-3 font-mono-tabular text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {timeStr}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-slate-900 dark:text-white">
                            {entry.product}
                          </span>
                          {isDuplicate && (
                            <span className="rounded-md bg-amber-200/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-950 dark:bg-amber-900/80 dark:text-amber-100">
                              Doublon possible
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 sm:hidden">
                          {entry.market}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-600 dark:text-slate-300 hidden sm:table-cell">
                        {entry.market}
                      </td>
                      <td className="py-2.5 pr-3 text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {entry.paymentMode}
                      </td>
                      <td
                        className={`py-2.5 pr-3 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                          entry.amount < 0
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {entry.amount > 0 ? '+' : ''}
                        {formatEuro(entry.amount)}
                      </td>
                      <td className="py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => void handleTrashClick(entry)}
                          disabled={isDeleting || isSyncing}
                          aria-label={
                            isDuplicate
                              ? `Supprimer ce doublon : ${entry.product}`
                              : `Supprimer la ligne : ${entry.product}`
                          }
                          title="Supprimer cette ligne de Journal_Ventes"
                          className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl transition-colors disabled:opacity-50 ${
                            isDuplicate
                              ? 'bg-red-600 text-white hover:bg-red-700 dark:bg-red-700 dark:hover:bg-red-600'
                              : 'border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-red-800 dark:hover:bg-red-950/60 dark:hover:text-red-400'
                          }`}
                        >
                          {isDeleting ? (
                            <Loader2
                              className="h-4 w-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                  <td colSpan={4} className="py-2.5 pr-3 text-xs">
                    Somme des {filteredJournalRows.length} ligne
                    {filteredJournalRows.length > 1 ? 's' : ''} affichée
                    {filteredJournalRows.length > 1 ? 's' : ''}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono-tabular">
                    {formatEuro(filteredJournalTotal)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
