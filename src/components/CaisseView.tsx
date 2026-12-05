import React, {useState} from 'react';
import {
  AlertCircle,
  CreditCard,
  Banknote,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Minus,
  Store,
} from 'lucide-react';
import type {MarketTab, PaymentMode, Product} from '../types/pos';
import {computeMarketKpis, formatEuro} from '../utils/sheetsLogic';
import {
  loadCaisseLayoutPreference,
  saveCaisseLayoutPreference,
  type CaisseLayoutMode,
} from '../utils/persistence';

interface CaisseViewProps {
  markets: MarketTab[];
  activeMarketTitle: string;
  isSheetConnected: boolean;
  onSelectMarket: (title: string) => void;
  onOpenNewMarket: () => void;
  onOpenAddProduct: () => void;
  onOpenEditProduct: (product: Product) => void;
  onSaleDelta: (product: Product, mode: PaymentMode, delta: 1 | -1) => void;
  onInitializeHeaders: (marketTitle: string) => void;
  onGoToSettings: () => void;
}

export const CaisseView: React.FC<CaisseViewProps> = ({
  markets,
  activeMarketTitle,
  isSheetConnected,
  onSelectMarket,
  onOpenNewMarket,
  onOpenAddProduct,
  onOpenEditProduct,
  onSaleDelta,
  onInitializeHeaders,
  onGoToSettings,
}) => {
  const [layoutMode, setLayoutMode] = useState<CaisseLayoutMode>(() =>
    loadCaisseLayoutPreference(),
  );

  const handleChangeLayout = (mode: CaisseLayoutMode) => {
    setLayoutMode(mode);
    saveCaisseLayoutPreference(mode);
  };

  const activeMarket =
    markets.find((m) => m.title === activeMarketTitle) ?? markets[0] ?? null;

  const kpis = computeMarketKpis(activeMarket?.products ?? []);

  return (
    <section aria-label="Caisse enregistreuse" className="space-y-5">
      {/* Market selector & primary actions */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="flex-1">
            <label
              htmlFor="caisse-market-select"
              className="block text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              Marché actif
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                <select
                  id="caisse-market-select"
                  value={activeMarket?.title ?? ''}
                  onChange={(e) => onSelectMarket(e.target.value)}
                  disabled={markets.length === 0}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {markets.length === 0 ? (
                    <option value="">Aucun marché</option>
                  ) : (
                    markets.map((m) => (
                      <option key={m.title} value={m.title}>
                        {m.title}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <button
                type="button"
                onClick={onOpenNewMarket}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Nouveau marché</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div
              role="group"
              aria-label="Mode d'affichage des produits"
              className="inline-flex items-center rounded-xl bg-slate-100 p-1 dark:bg-slate-950"
            >
              <button
                type="button"
                onClick={() => handleChangeLayout('cards')}
                aria-pressed={layoutMode === 'cards'}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  layoutMode === 'cards'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cartes</span>
              </button>
              <button
                type="button"
                onClick={() => handleChangeLayout('list')}
                aria-pressed={layoutMode === 'list'}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  layoutMode === 'list'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <List className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Liste</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenAddProduct}
              disabled={!activeMarket}
              className="inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nouveau Produit</span>
            </button>
          </div>
        </div>

        {/* Compact live market summary */}
        {activeMarket && (
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Chiffre d'affaires
              </p>
              <p className="mt-0.5 font-mono-tabular text-lg font-bold text-slate-900 dark:text-white">
                {formatEuro(kpis.totalRevenue)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Total CB
              </p>
              <p className="mt-0.5 font-mono-tabular text-lg font-bold text-blue-700 dark:text-blue-400">
                {formatEuro(kpis.totalCB)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Total Espèces
              </p>
              <p className="mt-0.5 font-mono-tabular text-lg font-bold text-emerald-700 dark:text-emerald-400">
                {formatEuro(kpis.totalCash)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Articles vendus
              </p>
              <p className="mt-0.5 font-mono-tabular text-lg font-bold text-slate-900 dark:text-white">
                {kpis.totalUnits}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Warning if Sheet tab is missing expected headers */}
      {isSheetConnected && activeMarket?.missingHeaders && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-amber-800 dark:bg-amber-950/60"
        >
          <div className="flex items-start gap-3">
            <AlertCircle
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400"
              aria-hidden="true"
            />
            <div className="text-sm text-amber-950 dark:text-amber-100">
              <p className="font-semibold">
                Colonnes manquantes dans l'onglet « {activeMarket.title} »
              </p>
              <p className="mt-0.5 text-xs text-amber-800 dark:text-amber-200">
                La ligne d'en-tête A1:I1 doit contenir Produit, Prix d'achat, Prix de vente, Ventes CB, Ventes Espèces, Total CB, Total Espèces, Total Ventes, Marge Totale.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onInitializeHeaders(activeMarket.title)}
            className="min-h-[44px] shrink-0 rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 whitespace-nowrap"
          >
            Initialiser les colonnes
          </button>
        </div>
      )}

      {/* Product List */}
      {!activeMarket ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
          <Store
            className="mx-auto h-10 w-10 text-slate-400"
            aria-hidden="true"
          />
          <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
            {isSheetConnected
              ? 'Aucun onglet de marché disponible'
              : 'Aucun Google Sheet associé'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {isSheetConnected
              ? 'Créez votre premier marché pour commencer à encaisser vos ventes.'
              : 'Connectez votre compte Google et sélectionnez votre Google Sheet dans les réglages pour charger vos marchés.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            {!isSheetConnected ? (
              <button
                type="button"
                onClick={onGoToSettings}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                <span>Configurer Google Sheets</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenNewMarket}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Créer un marché</span>
              </button>
            )}
          </div>
        </div>
      ) : activeMarket.products.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Aucun produit dans « {activeMarket.title} »
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Ajoutez vos articles avec leur prix de vente pour démarrer la caisse.
          </p>
          <button
            type="button"
            onClick={onOpenAddProduct}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Ajouter le premier produit</span>
          </button>
        </div>
      ) : layoutMode === 'list' ? (
        <div
          data-testid="product-list"
          className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900"
        >
          {activeMarket.products.map((product) => {
            const productRevenue =
              (product.salesCB + product.salesCash) * product.salePrice;

            return (
              <article
                key={product.id}
                data-testid={`product-row-${product.id}`}
                className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between"
              >
                {/* Product Info & Edit */}
                <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2.5">
                      <h3 className="truncate text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                        {product.name}
                      </h3>
                      <span className="font-mono-tabular text-sm font-bold text-slate-700 dark:text-slate-200 shrink-0">
                        {formatEuro(product.salePrice)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Total {formatEuro(productRevenue)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenEditProduct(product)}
                    aria-label={`Modifier ${product.name}`}
                    className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Compact Tactile CB & Espèces Controls */}
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
                  {/* CB inline group */}
                  <div className="flex flex-1 sm:flex-initial items-center gap-1.5 rounded-xl bg-slate-50 p-1 dark:bg-slate-950">
                    <button
                      type="button"
                      onClick={() => onSaleDelta(product, 'CB', -1)}
                      disabled={product.salesCB <= 0}
                      aria-label={`Retirer 1 vente CB pour ${product.name}`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-transform active:scale-95 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-35 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Minus className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <span
                      data-testid={`cb-count-${product.id}`}
                      className="min-w-[2.25rem] text-center font-mono-tabular text-sm font-bold text-slate-900 dark:text-white"
                    >
                      {product.salesCB}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSaleDelta(product, 'CB', 1)}
                      aria-label={`Ajouter 1 vente CB pour ${product.name}`}
                      className="flex min-h-[44px] flex-1 sm:flex-initial items-center justify-center gap-1 rounded-lg bg-blue-700 px-3 text-xs sm:text-sm font-bold text-white transition-transform active:scale-95 hover:bg-blue-800 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>CB</span>
                    </button>
                  </div>

                  {/* Espèces inline group */}
                  <div className="flex flex-1 sm:flex-initial items-center gap-1.5 rounded-xl bg-slate-50 p-1 dark:bg-slate-950">
                    <button
                      type="button"
                      onClick={() => onSaleDelta(product, 'Espèces', -1)}
                      disabled={product.salesCash <= 0}
                      aria-label={`Retirer 1 vente Espèces pour ${product.name}`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-transform active:scale-95 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-35 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Minus className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <span
                      data-testid={`cash-count-${product.id}`}
                      className="min-w-[2.25rem] text-center font-mono-tabular text-sm font-bold text-slate-900 dark:text-white"
                    >
                      {product.salesCash}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSaleDelta(product, 'Espèces', 1)}
                      aria-label={`Ajouter 1 vente Espèces pour ${product.name}`}
                      className="flex min-h-[44px] flex-1 sm:flex-initial items-center justify-center gap-1 rounded-lg bg-emerald-700 px-3 text-xs sm:text-sm font-bold text-white transition-transform active:scale-95 hover:bg-emerald-800 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Esp.</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div
          data-testid="product-list"
          className="grid grid-cols-1 gap-4 lg:grid-cols-2"
        >
          {activeMarket.products.map((product) => {
            const productRevenue =
              (product.salesCB + product.salesCash) * product.salePrice;
            const unitMargin = product.salePrice - product.purchasePrice;

            return (
              <article
                key={product.id}
                data-testid={`product-card-${product.id}`}
                className="rounded-2xl border border-slate-200 bg-white p-4 transition-colors dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-base font-bold text-slate-900 dark:text-white">
                      {product.name}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span>Achat {formatEuro(product.purchasePrice)}</span>
                      <span aria-hidden="true">·</span>
                      <span>Marge {formatEuro(unitMargin)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Total {formatEuro(productRevenue)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono-tabular text-lg font-bold text-slate-900 dark:text-white">
                      {formatEuro(product.salePrice)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenEditProduct(product)}
                      aria-label={`Modifier ${product.name}`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Tactile CB & Espèces Controls */}
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* CB group */}
                  <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-950">
                    <div className="mb-2 flex items-center justify-between px-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800 dark:text-blue-400">
                        <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Ventes CB</span>
                      </span>
                      <span
                        data-testid={`cb-count-${product.id}`}
                        className="font-mono-tabular text-lg font-bold text-slate-900 dark:text-white"
                      >
                        {product.salesCB}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSaleDelta(product, 'CB', -1)}
                        disabled={product.salesCB <= 0}
                        aria-label={`Retirer 1 vente CB pour ${product.name}`}
                        className="flex min-h-[46px] min-w-[56px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 transition-transform active:scale-95 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-35 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <Minus className="h-4 w-4" aria-hidden="true" />
                        <span>CB</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSaleDelta(product, 'CB', 1)}
                        aria-label={`Ajouter 1 vente CB pour ${product.name}`}
                        className="flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-4 text-sm font-bold text-white transition-transform active:scale-95 hover:bg-blue-800 whitespace-nowrap"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span>CB</span>
                      </button>
                    </div>
                  </div>

                  {/* Espèces group */}
                  <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-950">
                    <div className="mb-2 flex items-center justify-between px-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-400">
                        <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Ventes Espèces</span>
                      </span>
                      <span
                        data-testid={`cash-count-${product.id}`}
                        className="font-mono-tabular text-lg font-bold text-slate-900 dark:text-white"
                      >
                        {product.salesCash}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSaleDelta(product, 'Espèces', -1)}
                        disabled={product.salesCash <= 0}
                        aria-label={`Retirer 1 vente Espèces pour ${product.name}`}
                        className="flex min-h-[46px] min-w-[56px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 transition-transform active:scale-95 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-35 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <Minus className="h-4 w-4" aria-hidden="true" />
                        <span>Esp.</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSaleDelta(product, 'Espèces', 1)}
                        aria-label={`Ajouter 1 vente Espèces pour ${product.name}`}
                        className="flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white transition-transform active:scale-95 hover:bg-emerald-800 whitespace-nowrap"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span>Espèces</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
