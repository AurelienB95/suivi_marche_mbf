import React, {useMemo, useState} from 'react';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
  type ChartData,
  type ChartOptions,
} from 'chart.js';
import {Chart} from 'react-chartjs-2';
import type {JournalEntry, MarketTab, ThemeMode} from '../types/pos';
import {AlertTriangle} from 'lucide-react';
import {
  computeDailyKpisFromJournal,
  computeHourlySeries,
  computeJournalVsMarketReconciliation,
  computeMarketKpis,
  formatEuro,
  getAvailableJournalDates,
  parseJournalDate,
  roundCurrency,
  toLocalDateKey,
  type DailyProductBreakdown,
} from '../utils/sheetsLogic';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarController,
  BarElement,
  LineController,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
);

interface RapportsViewProps {
  markets: MarketTab[];
  activeMarketTitle: string;
  journal: JournalEntry[];
  theme: ThemeMode;
  isSyncing?: boolean;
  onAlignJournalToCaisse?: () => void;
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

export const RapportsView: React.FC<RapportsViewProps> = ({
  markets,
  activeMarketTitle,
  journal,
  theme,
  isSyncing = false,
  onAlignJournalToCaisse,
}) => {
  const [scope, setScope] = useState<string>(activeMarketTitle || 'ALL');
  const [dayFilter, setDayFilter] = useState<string>('ALL');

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

  const scopedProducts = useMemo(() => {
    if (effectiveScope === 'ALL') {
      return markets.flatMap((m) => m.products);
    }
    return (
      markets.find((m) => m.title.trim() === effectiveScope.trim())?.products ??
      []
    );
  }, [markets, effectiveScope]);

  const caisseKpis = useMemo(
    () => computeMarketKpis(scopedProducts),
    [scopedProducts],
  );

  const caisseProductBreakdown = useMemo<DailyProductBreakdown[]>(() => {
    const map = new Map<string, DailyProductBreakdown>();
    for (const p of scopedProducts) {
      const units = p.salesCB + p.salesCash;
      if (units === 0) continue;
      const rev = roundCurrency(units * p.salePrice);
      const margin = roundCurrency(rev - units * p.purchasePrice);
      const key = p.name.trim();
      const existing = map.get(key);
      if (existing) {
        existing.unitsCB += p.salesCB;
        existing.unitsCash += p.salesCash;
        existing.revenue = roundCurrency(existing.revenue + rev);
        existing.margin = roundCurrency(existing.margin + margin);
      } else {
        map.set(key, {
          productName: key,
          unitsCB: p.salesCB,
          unitsCash: p.salesCash,
          revenue: rev,
          margin,
        });
      }
    }
    return [...map.values()].sort((a, b) => b.revenue - a.revenue);
  }, [scopedProducts]);

  const dailyReport = useMemo(
    () =>
      computeDailyKpisFromJournal(
        journal,
        scopedProducts,
        effectiveScope,
        effectiveDay,
        markets,
      ),
    [journal, scopedProducts, effectiveScope, effectiveDay, markets],
  );

  // La Caisse est la référence pour « Tout le marché » ; chaque journée lit Journal_Ventes.
  const kpis = effectiveDay === 'ALL' ? caisseKpis : dailyReport.kpis;
  const displayedBreakdown =
    effectiveDay === 'ALL'
      ? caisseProductBreakdown
      : dailyReport.productBreakdown;

  const hourly = useMemo(
    () => computeHourlySeries(journal, effectiveScope, effectiveDay),
    [journal, effectiveScope, effectiveDay],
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

  const hasCoherenceWarning =
    Math.abs(reconciliation.revenueDiff) >= 0.01 ||
    reconciliation.unparsedDateCount > 0 ||
    reconciliation.suspectedDuplicates.length > 0;

  const recentLogs = useMemo(() => {
    const sorted = [...dailyReport.filteredEntries].sort((a, b) => {
      const ta = parseJournalDate(a.timestamp)?.getTime() ?? 0;
      const tb = parseJournalDate(b.timestamp)?.getTime() ?? 0;
      return tb - ta;
    });
    return effectiveDay === 'ALL' ? sorted.slice(0, 20) : sorted;
  }, [dailyReport.filteredEntries, effectiveDay]);

  const recentLogsTotal = useMemo(
    () =>
      roundCurrency(
        dailyReport.filteredEntries.reduce((sum, entry) => sum + entry.amount, 0),
      ),
    [dailyReport.filteredEntries],
  );

  const isDark = theme === 'dark';

  const chartData = useMemo<ChartData<'bar' | 'line', number[], string>>(
    () => ({
      labels: hourly.labels,
      datasets: [
        {
          type: 'line' as const,
          label: 'CA cumulé (€)',
          data: hourly.cumulativeSales,
          borderColor: isDark ? '#34d399' : '#15803d',
          backgroundColor: isDark ? '#34d399' : '#15803d',
          borderWidth: 3,
          pointRadius: 4,
          pointHoverRadius: 6,
          fill: false,
          tension: 0.15,
          yAxisID: 'y1',
          order: 1,
        },
        {
          type: 'bar' as const,
          label: 'Ventes sur 1h (€)',
          data: hourly.hourlySales,
          backgroundColor: isDark
            ? 'rgba(96, 165, 250, 0.72)'
            : 'rgba(29, 78, 216, 0.78)',
          borderColor: isDark ? '#93c5fd' : '#1e40af',
          borderWidth: 1,
          borderRadius: 6,
          maxBarThickness: 36,
          yAxisID: 'y',
          order: 2,
        },
      ],
    }),
    [hourly, isDark],
  );

  const chartOptions = useMemo<ChartOptions<'bar' | 'line'>>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false,
      },
      plugins: {
        legend: {
          position: 'top',
          align: 'start',
          labels: {
            color: isDark ? '#e2e8f0' : '#1e293b',
            usePointStyle: true,
            pointStyle: 'circle',
            boxWidth: 8,
            boxHeight: 8,
            padding: 20,
            font: {
              family: 'DM Sans, system-ui, sans-serif',
              size: 12,
              weight: 600,
            },
          },
        },
        tooltip: {
          backgroundColor: isDark ? '#0f172a' : '#ffffff',
          titleColor: isDark ? '#f8fafc' : '#0f172a',
          bodyColor: isDark ? '#cbd5e1' : '#334155',
          borderColor: isDark ? '#334155' : '#e2e8f0',
          borderWidth: 1,
          padding: 10,
          callbacks: {
            title: (items) => {
              const label = items[0]?.label ?? '';
              const h = Number.parseInt(label, 10);
              if (!Number.isNaN(h)) {
                return `Tranche ${String(h).padStart(2, '0')}h00 – ${String(
                  (h + 1) % 24,
                ).padStart(2, '0')}h00`;
              }
              return label;
            },
            label: (ctx) => {
              const val = Number(ctx.parsed.y ?? 0);
              return `${ctx.dataset.label} : ${formatEuro(val)}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: {
            display: false,
          },
          ticks: {
            color: isDark ? '#94a3b8' : '#64748b',
            font: {family: 'JetBrains Mono, monospace', size: 11},
          },
        },
        y: {
          type: 'linear',
          position: 'left',
          beginAtZero: true,
          grace: '12%',
          title: {
            display: true,
            text: 'Ventes sur 1h (€)',
            color: isDark ? '#60a5fa' : '#1d4ed8',
            font: {size: 11, weight: 600},
          },
          grid: {
            color: isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.07)',
          },
          ticks: {
            color: isDark ? '#94a3b8' : '#475569',
            font: {family: 'JetBrains Mono, monospace', size: 11},
            callback: (value) => `${value} €`,
          },
        },
        y1: {
          type: 'linear',
          position: 'right',
          beginAtZero: true,
          grace: '12%',
          title: {
            display: true,
            text: 'CA cumulé (€)',
            color: isDark ? '#34d399' : '#15803d',
            font: {size: 11, weight: 600},
          },
          grid: {
            drawOnChartArea: false,
          },
          ticks: {
            color: isDark ? '#94a3b8' : '#475569',
            font: {family: 'JetBrains Mono, monospace', size: 11},
            callback: (value) => `${value} €`,
          },
        },
      },
    }),
    [isDark],
  );

  const cbShare =
    kpis.totalRevenue > 0
      ? Math.round((kpis.totalCB / kpis.totalRevenue) * 100)
      : 0;
  const cashShare = kpis.totalRevenue > 0 ? 100 - cbShare : 0;

  return (
    <section aria-label="Rapports et statistiques" className="space-y-5">
      {/* Scope & Day Filter Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Tableau de bord des ventes
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {effectiveDay === 'ALL'
              ? 'Vue globale du marché — alignée sur la Caisse'
              : `Bilan du ${formatFrenchDayOption(effectiveDay, todayKey)} (source : Journal_Ventes)`}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:w-auto">
          <div className="sm:w-56">
            <label
              htmlFor="reports-market-filter"
              className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              Marché
            </label>
            <select
              id="reports-market-filter"
              value={effectiveScope}
              onChange={(e) => setScope(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="ALL">Tous les marchés</option>
              {markets.map((m) => (
                <option key={m.title} value={m.title}>
                  {m.title}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:w-64">
            <label
              htmlFor="reports-day-filter"
              className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              Période / Jour
            </label>
            <select
              id="reports-day-filter"
              value={effectiveDay}
              onChange={(e) => setDayFilter(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="ALL">Tout le marché (tous les jours)</option>
              {availableDates.map((dateKey) => (
                <option key={dateKey} value={dateKey}>
                  {formatFrenchDayOption(dateKey, todayKey)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {effectiveDay === 'ALL'
              ? "Chiffre d'Affaires total"
              : "Chiffre d'Affaires du jour"}
          </p>
          <p
            data-testid="kpi-total-revenue"
            className="mt-1.5 font-mono-tabular text-2xl font-bold text-slate-900 dark:text-white"
          >
            {formatEuro(kpis.totalRevenue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {kpis.totalUnits} articles vendus
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total CB
          </p>
          <p
            data-testid="kpi-total-cb"
            className="mt-1.5 font-mono-tabular text-2xl font-bold text-blue-700 dark:text-blue-400"
          >
            {formatEuro(kpis.totalCB)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {cbShare} % du chiffre d'affaires
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Espèces
          </p>
          <p
            data-testid="kpi-total-cash"
            className="mt-1.5 font-mono-tabular text-2xl font-bold text-emerald-700 dark:text-emerald-400"
          >
            {formatEuro(kpis.totalCash)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {cashShare} % du chiffre d'affaires
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {effectiveDay === 'ALL'
              ? 'Marge globale dégagée'
              : 'Marge dégagée ce jour'}
          </p>
          <p
            data-testid="kpi-total-margin"
            className="mt-1.5 font-mono-tabular text-2xl font-bold text-slate-900 dark:text-white"
          >
            {formatEuro(kpis.totalMargin)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Après déduction des coûts d'achat
          </p>
        </div>
      </div>

      {/* Coherence audit panel if Market Tab != Journal_Ventes */}
      {hasCoherenceWarning && (
        <div
          role="region"
          aria-label="Contrôle de cohérence entre onglet marché et journal"
          data-testid="reconciliation-panel"
          className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 sm:p-5 dark:border-amber-800 dark:bg-amber-950/40"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-sm font-bold text-amber-950 dark:text-amber-100">
                    Écart détecté entre la Caisse et l'historique par jour
                  </h3>
                  <p className="mt-1 text-xs text-amber-900/90 dark:text-amber-200/90">
                    Votre <strong>Caisse</strong> totalise{' '}
                    <span className="font-mono-tabular font-bold">
                      {formatEuro(reconciliation.marketTotalRevenue)}
                    </span>
                    , alors que les lignes de{' '}
                    <code className="font-mono-tabular">Journal_Ventes</code> totalisent{' '}
                    <span className="font-mono-tabular font-semibold">
                      {formatEuro(reconciliation.journalTotalRevenue)}
                    </span>{' '}
                    (écart :{' '}
                    <span className="font-mono-tabular font-bold">
                      {reconciliation.revenueDiff > 0 ? '+' : ''}
                      {formatEuro(reconciliation.revenueDiff)}
                    </span>
                    ). Alignez le journal pour que la somme des jours retrouve exactement votre Caisse.
                  </p>
                </div>

                {onAlignJournalToCaisse && (
                  <button
                    type="button"
                    onClick={onAlignJournalToCaisse}
                    disabled={isSyncing}
                    className="min-h-[40px] shrink-0 rounded-xl bg-amber-700 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    Aligner le journal sur la Caisse
                  </button>
                )}
              </div>

              {reconciliation.dailyTotals.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {reconciliation.dailyTotals.map((day) => (
                    <button
                      key={day.dateKey}
                      type="button"
                      onClick={() => setDayFilter(day.dateKey)}
                      className="rounded-lg border border-amber-300 bg-white/80 px-2.5 py-1 text-xs text-amber-950 hover:bg-white dark:border-amber-700 dark:bg-slate-900/80 dark:text-amber-100"
                    >
                      <span className="font-semibold">
                        {formatFrenchDayOption(day.dateKey, todayKey)}
                      </span>{' '}
                      :{' '}
                      <span className="font-mono-tabular font-bold">
                        {formatEuro(day.revenue)}
                      </span>{' '}
                      <span className="text-amber-700 dark:text-amber-300">
                        ({day.rowCount} lig.)
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {reconciliation.unparsedDateCount > 0 && (
                <p className="text-xs font-semibold text-red-700 dark:text-red-300">
                  {reconciliation.unparsedDateCount} ligne(s) de Journal_Ventes ont une date illisible et sont exclues du filtre par jour.
                </p>
              )}

              {reconciliation.suspectedDuplicates.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-white/80 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-slate-900/70 dark:text-amber-100">
                  <p className="font-semibold">
                    {reconciliation.suspectedDuplicates.length} doublon(s) probable(s) détecté(s) (&lt;= 2 s d’écart dans Journal_Ventes) :
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {reconciliation.suspectedDuplicates.slice(0, 8).map((dup, idx) => {
                      const dt = parseJournalDate(dup.secondTimestamp);
                      const dtStr = dt
                        ? dt.toLocaleString('fr-FR', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })
                        : dup.secondTimestamp;
                      return (
                        <li key={`${dup.secondTimestamp}-${idx}`} className="font-mono-tabular">
                          {dtStr} · {dup.product} ({dup.paymentMode}) +{formatEuro(dup.amount)}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {reconciliation.productDiscrepancies.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-amber-200 bg-white/85 dark:border-amber-800 dark:bg-slate-900/75">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-amber-200 text-amber-900 dark:border-amber-800 dark:text-amber-200">
                        <th className="px-3 py-2 font-semibold">Produit</th>
                        <th className="px-3 py-2 text-right font-semibold">Onglet Marché</th>
                        <th className="px-3 py-2 text-right font-semibold">Journal_Ventes</th>
                        <th className="px-3 py-2 text-right font-semibold">Écart</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-100 dark:divide-amber-900/50">
                      {reconciliation.productDiscrepancies.map((item) => (
                        <tr key={`${item.marketName}-${item.productName}`}>
                          <td className="px-3 py-2 font-medium text-slate-900 dark:text-white">
                            {item.productName}
                            {effectiveScope === 'ALL' && item.marketName ? (
                              <span className="ml-1.5 text-[11px] text-slate-500">
                                ({item.marketName})
                              </span>
                            ) : null}
                            {item.missingInMarket ? (
                              <span className="ml-1.5 text-[11px] text-red-700 dark:text-red-400">
                                absent de l'onglet
                              </span>
                            ) : null}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-tabular text-slate-700 dark:text-slate-300">
                            {item.marketUnitsCB + item.marketUnitsCash} ({formatEuro(item.marketRevenue)})
                          </td>
                          <td className="px-3 py-2 text-right font-mono-tabular text-slate-700 dark:text-slate-300">
                            {item.journalUnitsCB + item.journalUnitsCash} ({formatEuro(item.journalRevenue)})
                          </td>
                          <td className="px-3 py-2 text-right font-mono-tabular font-bold text-amber-800 dark:text-amber-300">
                            {item.unitDiff > 0 ? '+' : ''}
                            {item.unitDiff} ({item.revenueDiff > 0 ? '+' : ''}
                            {formatEuro(item.revenueDiff)})
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mixed Bar (1h spikes) + Cumulative Line Chart.js Graph */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Pics de ventes par heure (1h) & CA cumulé
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {effectiveDay === 'ALL'
              ? 'Source : Journal_Ventes (tous les jours)'
              : `Source : Journal_Ventes (${formatFrenchDayOption(
                  effectiveDay,
                  todayKey,
                )})`}
          </span>
        </div>

        <div
          data-testid="hourly-sales-chart"
          className="relative h-72 w-full sm:h-80"
        >
          <Chart type="bar" data={chartData} options={chartOptions} />
        </div>
      </div>

      {/* Product breakdown (Caisse for ALL, Journal_Ventes for single day) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          {effectiveDay === 'ALL'
            ? 'Ventes par produit (tout le marché — Caisse)'
            : 'Ventes par produit sur la journée'}
        </h3>
        {displayedBreakdown.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            Aucune vente enregistrée pour cette période.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Produit</th>
                  <th className="py-2 pr-3 text-right font-medium">CB</th>
                  <th className="py-2 pr-3 text-right font-medium">Espèces</th>
                  <th className="py-2 pr-3 text-right font-medium">CA</th>
                  <th className="py-2 text-right font-medium">Marge</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {displayedBreakdown.map((item) => (
                  <tr key={item.productName}>
                    <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white">
                      {item.productName}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono-tabular text-xs text-blue-700 dark:text-blue-400">
                      {item.unitsCB}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono-tabular text-xs text-emerald-700 dark:text-emerald-400">
                      {item.unitsCash}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono-tabular font-semibold text-slate-900 dark:text-white">
                      {formatEuro(item.revenue)}
                    </td>
                    <td className="py-2.5 text-right font-mono-tabular text-xs text-slate-600 dark:text-slate-300">
                      {formatEuro(item.margin)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                  <td className="py-2.5 pr-3">
                    {effectiveDay === 'ALL' ? 'Total du marché' : 'Total du jour'}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono-tabular text-xs text-blue-700 dark:text-blue-400">
                    {displayedBreakdown.reduce((s, i) => s + i.unitsCB, 0)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono-tabular text-xs text-emerald-700 dark:text-emerald-400">
                    {displayedBreakdown.reduce((s, i) => s + i.unitsCash, 0)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono-tabular">
                    {formatEuro(kpis.totalRevenue)}
                  </td>
                  <td className="py-2.5 text-right font-mono-tabular text-xs">
                    {formatEuro(kpis.totalMargin)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Journal_Ventes rows */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {effectiveDay === 'ALL'
              ? 'Derniers mouvements enregistrés'
              : `Mouvements de la journée (${dailyReport.filteredEntries.length})`}
          </h3>
          {effectiveDay !== 'ALL' && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {dailyReport.filteredEntries.length} ligne
              {dailyReport.filteredEntries.length > 1 ? 's' : ''} sélectionnée
              {dailyReport.filteredEntries.length > 1 ? 's' : ''}
            </span>
          )}
        </div>
        {recentLogs.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            Aucune vente horodatée enregistrée pour ce périmètre pour le moment.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Date & heure</th>
                  <th className="py-2 pr-3 font-medium">Produit</th>
                  <th className="py-2 pr-3 font-medium">Marché</th>
                  <th className="py-2 pr-3 font-medium">Mode</th>
                  <th className="py-2 text-right font-medium">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentLogs.map((entry) => {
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

                  return (
                    <tr key={entry.id}>
                      <td className="py-2.5 pr-3 font-mono-tabular text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {timeStr}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white">
                        {entry.product}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-600 dark:text-slate-300">
                        {entry.market}
                      </td>
                      <td className="py-2.5 pr-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {entry.paymentMode}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono-tabular font-semibold ${
                          entry.amount < 0
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {entry.amount > 0 ? '+' : ''}
                        {formatEuro(entry.amount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {dailyReport.filteredEntries.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                    <td colSpan={4} className="py-2.5 pr-3 text-xs">
                      {effectiveDay === 'ALL'
                        ? `Somme des ${dailyReport.filteredEntries.length} mouvements du marché`
                        : `Somme des ${dailyReport.filteredEntries.length} lignes sélectionnées`}
                    </td>
                    <td className="py-2.5 text-right font-mono-tabular">
                      {formatEuro(recentLogsTotal)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
