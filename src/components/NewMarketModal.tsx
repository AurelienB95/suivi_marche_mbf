import React, {useEffect, useState} from 'react';
import {X} from 'lucide-react';
import {JOURNAL_SHEET_NAME} from '../utils/sheetsLogic';

interface NewMarketModalProps {
  open: boolean;
  existingMarkets: string[];
  isSheetConnected: boolean;
  onClose: () => void;
  onCreate: (marketTitle: string) => Promise<void>;
}

export const NewMarketModal: React.FC<NewMarketModalProps> = ({
  open,
  existingMarkets,
  isSheetConnected,
  onClose,
  onCreate,
}) => {
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setError(null);
    setSubmitting(false);
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = title.trim();
    if (!cleaned) {
      setError('Veuillez saisir un nom de marché.');
      return;
    }
    if (cleaned.toLowerCase() === JOURNAL_SHEET_NAME.toLowerCase()) {
      setError('Ce nom est réservé au journal technique des ventes.');
      return;
    }
    if (
      existingMarkets.some((m) => m.toLowerCase() === cleaned.toLowerCase())
    ) {
      setError('Un onglet portant ce nom existe déjà.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onCreate(cleaned);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Impossible de créer l'onglet du marché.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-market-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="new-market-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Nouveau marché
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {isSheetConnected
                ? 'Crée un nouvel onglet pré-formaté (9 colonnes et formules) dans votre Google Sheet.'
                : 'Crée un nouvel onglet de marché prêt pour vos produits.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fermer la création de marché"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="new-market-name-input"
              className="block text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              Nom du marché *
            </label>
            <input
              id="new-market-name-input"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex. Valence 2026"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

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
              onClick={onClose}
              disabled={submitting}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
            >
              {submitting ? 'Création...' : 'Créer le marché'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
