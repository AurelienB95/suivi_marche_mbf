import React, {useMemo, useState} from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler,
  type ChartOptions,
} from 'chart.js';
import {Line} from 'react-chartjs-2';
import type {JournalEntry, MarketTab, ThemeMode} from '../types/pos';
import {
  computeHourlySeries,
  computeMarketKpis,
  formatEuro,
} from '../utils/sheetsLogic';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler,
);

interface RapportsViewProps {
  markets: MarketTab[];
  activeMarketTitle: string;
  journal: JournalEntry[];
  theme: ThemeMode;
}

export const RapportsView: React.FC<RapportsViewProps> = ({
  markets,
  activeMarketTitle,
  journal,
  theme,
}) => {
  const [scope, setScope] = useState<string>(activeMarketTitle || 'ALL');

  const effectiveScope =
    scope === 'ALL' || markets.some((m) => m.title === scope)
      ? scope
      : markets[0]?.title ?? 'ALL';

  const scopedProducts = useMemo(() => {
    if (effectiveScope === 'ALL') {
      return markets.flatMap((m) => m.products);
    }
    return markets.find((m) => m.title === effectiveScope)?.products ?? [];
  }, [markets, effectiveScope]);

  const kpis = useMemo(
    () => computeMarketKpis(scopedProducts),
    [scopedProducts],
  );

  const hourly = useMemo(
    () => computeHourlySeries(journal, effectiveScope),
    [journal, effectiveScope],
  );

  const recentLogs = useMemo(() => {
    const filtered =
      effectiveScope === 'ALL'
        ? journal
        : journal.filter((e) => e.market === effectiveScope);
    return [...filtered]
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      )
      .slice(0, 12);
  }, [journal, effectiveScope]);

  const isDark = theme === 'dark';

  const chartData = useMemo(
    () => ({
      labels: hourly.labels,
      datasets: [
        {
          label: 'Ventes par tranche horaire (€)',
          data: hourly.hourlySales,
          borderColor: isDark ? '#60a5fa' : '#1d4ed8',
          backgroundColor: isDark
            ? 'rgba(96, 165, 250, 0.16)'
            : 'rgba(29, 78, 216, 0.12)',
          borderWidth: 2.5,
          pointRadius: 3.5,
          pointHoverRadius: 6,
          fill: true,
          tension: 0.35,
          yAxisID: 'y',
        },
        {
          label: 'Chiffre d’affaires cumulé (€)',
          data: hourly.cumulativeSales,
          borderColor: isDark ? '#34d399' : '#15803d',
          backgroundColor: isDark
            ? 'rgba(52, 211, 153, 0.08)'
            : 'rgba(21, 128, 61, 0.06)',
          borderWidth: 3,
          pointRadius: 3,
          pointHoverRadius: 6,
          fill: false,
          tension: 0.3,
          yAxisID: 'y1',
        },
      ],
    }),
    [hourly, isDark],
  );

  const chartOptions = useMemo<ChartOptions<'line'>>(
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
            label: (ctx) => {
              const val = Number(ctx.parsed.y ?? 0);
              return `${ctx.dataset.label}: ${formatEuro(val)}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: {
            color: isDark ? 'rgba(148, 163, 184, 0.1)' : 'rgba(15, 23, 42, 0.06)',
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
          title: {
            display: true,
            text: 'Ventes / heure (€)',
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
          title: {
            display: true,
            text: 'Cumul journée (€)',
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
  const cashShare =
    kpis.totalRevenue > 0 ? 100 - cbShare : 0;

  return (
    <section aria-label="Rapports et statistiques" className="space-y-5">
      {/* Scope Filter Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Tableau de bord des ventes
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Indicateurs financiers et courbe d'affluence horaire ({hourly.activeDateLabel})
          </p>
        </div>

        <div className="w-full sm:w-64">
          <label
            htmlFor="reports-market-filter"
            className="sr-only"
          >
            Périmètre du rapport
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
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Chiffre d'Affaires total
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
            Marge globale dégagée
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

      {/* Dual-Curve Chart.js Graph */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Évolution horaire & cumul journalier
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Source : onglet Journal_Ventes
          </span>
        </div>

        <div
          data-testid="hourly-sales-chart"
          className="relative h-72 w-full sm:h-80"
        >
          <Line data={chartData} options={chartOptions} />
        </div>
      </div>

      {/* Latest Journal_Ventes rows */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Derniers mouvements enregistrés
        </h3>
        {recentLogs.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            Aucune vente horodatée enregistrée pour ce périmètre pour le moment.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Heure</th>
                  <th className="py-2 pr-3 font-medium">Produit</th>
                  <th className="py-2 pr-3 font-medium">Marché</th>
                  <th className="py-2 pr-3 font-medium">Mode</th>
                  <th className="py-2 text-right font-medium">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentLogs.map((entry) => {
                  const dt = new Date(entry.timestamp);
                  const timeStr = Number.isNaN(dt.getTime())
                    ? entry.timestamp
                    : dt.toLocaleTimeString('fr-FR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      });

                  return (
                    <tr key={entry.id}>
                      <td className="py-2.5 pr-3 font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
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
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
