import React, {useEffect, useState} from 'react';
import {X} from 'lucide-react';
import type {Product} from '../types/pos';
import {parseFrenchNumber} from '../utils/sheetsLogic';

interface ProductModalProps {
  open: boolean;
  mode: 'add' | 'edit';
  initialProduct?: Product | null;
  marketName: string;
  isSheetConnected: boolean;
  onClose: () => void;
  onSubmit: (values: {
    name: string;
    salePrice: number;
    purchasePrice: number;
  }) => Promise<void>;
}

export const ProductModal: React.FC<ProductModalProps> = ({
  open,
  mode,
  initialProduct,
  marketName,
  isSheetConnected,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [salePriceInput, setSalePriceInput] = useState('');
  const [purchasePriceInput, setPurchasePriceInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && initialProduct) {
      setName(initialProduct.name);
      setSalePriceInput(String(initialProduct.salePrice));
      setPurchasePriceInput(String(initialProduct.purchasePrice));
    } else {
      setName('');
      setSalePriceInput('');
      setPurchasePriceInput('0');
    }
    setError(null);
    setConfirmStep(false);
    setSubmitting(false);
  }, [open, mode, initialProduct]);

  if (!open) return null;

  const validateAndPrepare = () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Le nom du produit est obligatoire.');
      return null;
    }

    const rawSale = salePriceInput.trim();
    if (!rawSale) {
      setError('Le prix de vente est obligatoire.');
      return null;
    }

    const salePrice = parseFrenchNumber(rawSale);
    if (salePrice <= 0) {
      setError('Le prix de vente doit être supérieur à 0 €.');
      return null;
    }

    const purchasePrice = purchasePriceInput.trim()
      ? parseFrenchNumber(purchasePriceInput)
      : 0;
    if (purchasePrice < 0) {
      setError("Le prix d'achat ne peut pas être négatif.");
      return null;
    }

    return {name: trimmedName, salePrice, purchasePrice};
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = validateAndPrepare();
    if (!parsed) return;

    if (mode === 'edit' && !confirmStep) {
      setError(null);
      setConfirmStep(true);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(parsed);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Impossible d'enregistrer le produit.",
      );
      setConfirmStep(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="product-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              {mode === 'add' ? 'Nouveau produit' : 'Modifier le produit'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Marché actif : {marketName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fermer le formulaire produit"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} noValidate className="mt-5 space-y-4">
          {!confirmStep ? (
            <>
              <div>
                <label
                  htmlFor="product-name-input"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  Nom du produit *
                </label>
                <input
                  id="product-name-input"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex. Vin chaud aux épices"
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="product-sale-price-input"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                  >
                    Prix de vente (€) *
                  </label>
                  <input
                    id="product-sale-price-input"
                    type="text"
                    inputMode="decimal"
                    required
                    value={salePriceInput}
                    onChange={(e) => setSalePriceInput(e.target.value)}
                    placeholder="Ex. 4.50"
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono-tabular text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="product-purchase-price-input"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                  >
                    Prix d'achat (€)
                  </label>
                  <input
                    id="product-purchase-price-input"
                    type="text"
                    inputMode="decimal"
                    value={purchasePriceInput}
                    onChange={(e) => setPurchasePriceInput(e.target.value)}
                    placeholder="0"
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono-tabular text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Optionnel (0 € par défaut)
                  </p>
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
              <p className="font-semibold">Confirmer la mise à jour</p>
              <p className="mt-1">
                {isSheetConnected
                  ? `Cette action va modifier la ligne « ${initialProduct?.name} » dans l'onglet « ${marketName} » de votre Google Sheet.`
                  : `Confirmer la modification de « ${name.trim()} » sur le marché « ${marketName} » ?`}
              </p>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
            >
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={
                confirmStep ? () => setConfirmStep(false) : onClose
              }
              disabled={submitting}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              {confirmStep ? 'Retour' : 'Annuler'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
            >
              {submitting
                ? 'Enregistrement...'
                : mode === 'add'
                  ? 'Ajouter le produit'
                  : confirmStep
                    ? 'Confirmer et enregistrer'
                    : 'Enregistrer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
