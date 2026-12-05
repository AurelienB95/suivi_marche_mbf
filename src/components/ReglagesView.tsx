import React, {useEffect, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  FolderSearch,
  LogOut,
  Moon,
  RefreshCw,
  Sun,
  Unlink,
} from 'lucide-react';
import type {User} from 'firebase/auth';
import type {
  SheetConfig,
  SyncConnectionState,
  ThemeMode,
} from '../types/pos';
import {extractSpreadsheetId} from '../utils/sheetsLogic';
import {GoogleSignInButton} from './GoogleSignInButton';
import {PWAInstallButton} from './PWAInstallButton';

interface ReglagesViewProps {
  user: User | null;
  hasAccessToken: boolean;
  sheetConfig: SheetConfig | null;
  connectionState: SyncConnectionState;
  statusMessage: string | null;
  errorMessage: string | null;
  isSyncing: boolean;
  pendingQueueCount: number;
  theme: ThemeMode;
  onGoogleSignIn: () => Promise<void>;
  onGoogleLogout: () => Promise<void>;
  onLinkSpreadsheetId: (spreadsheetId: string, nameHint?: string) => Promise<void>;
  onOpenPicker: () => void;
  onCreateTemplateSheet: () => void;
  onTestAndSync: () => Promise<void>;
  onFlushQueue: () => void;
  onDisconnectSheet: () => void;
  onToggleTheme: (theme: ThemeMode) => void;
}

export const ReglagesView: React.FC<ReglagesViewProps> = ({
  user,
  hasAccessToken,
  sheetConfig,
  connectionState,
  statusMessage,
  errorMessage,
  isSyncing,
  pendingQueueCount,
  theme,
  onGoogleSignIn,
  onGoogleLogout,
  onLinkSpreadsheetId,
  onOpenPicker,
  onCreateTemplateSheet,
  onTestAndSync,
  onFlushQueue,
  onDisconnectSheet,
  onToggleTheme,
}) => {
  const [urlOrIdInput, setUrlOrIdInput] = useState(
    sheetConfig?.spreadsheetId ?? '',
  );
  const [inputError, setInputError] = useState<string | null>(null);

  useEffect(() => {
    if (sheetConfig?.spreadsheetId) {
      setUrlOrIdInput(sheetConfig.spreadsheetId);
    }
  }, [sheetConfig?.spreadsheetId]);

  const handleSubmitUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const extracted = extractSpreadsheetId(urlOrIdInput);
    if (!extracted) {
      setInputError(
        "URL ou ID Google Sheet invalide. Collez l'adresse complète (https://docs.google.com/spreadsheets/d/...) ou l'identifiant du document.",
      );
      return;
    }
    setInputError(null);
    await onLinkSpreadsheetId(extracted);
  };

  return (
    <section aria-label="Réglages et connexion Google Sheets" className="space-y-5">
      {/* 1. Google Account & OAuth Session */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          Compte Google Drive & Sheets
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Connectez votre compte Google une fois pour lier durablement votre classeur de ventes.
        </p>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {!hasAccessToken ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <GoogleSignInButton
                onClick={onGoogleSignIn}
                disabled={isSyncing}
                label={
                  user && sheetConfig
                    ? 'Réactiver la synchro Google'
                    : 'Se connecter avec Google'
                }
              />
              {user?.email && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Compte détecté : {user.email}
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {user?.displayName || user?.email || 'Compte Google connecté'}
                </p>
                {user?.email && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {user.email} · Session active
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onGoogleLogout}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Déconnexion</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 2. Target Google Sheet Configuration */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Fichier Google Sheet associé
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Mémorisé automatiquement dans le navigateur : aucune resélection requise à la réouverture.
            </p>
          </div>
        </div>

        {/* Visual Connection Status */}
        <div
          data-testid="connection-status-box"
          className={`mt-4 rounded-xl border p-3.5 text-sm ${
            connectionState === 'connected'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100'
              : connectionState === 'error'
                ? 'border-red-300 bg-red-50 text-red-950 dark:border-red-900 dark:bg-red-950/60 dark:text-red-100'
                : connectionState === 'needs_auth' ||
                    connectionState === 'offline_queued'
                  ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100'
                  : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {connectionState === 'connected' ? (
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
            ) : (
              <AlertTriangle
                className={`mt-0.5 h-5 w-5 shrink-0 ${
                  connectionState === 'error'
                    ? 'text-red-700 dark:text-red-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
                aria-hidden="true"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                {sheetConfig
                  ? connectionState === 'connected'
                    ? `Connecté au fichier : ${sheetConfig.spreadsheetName}`
                    : connectionState === 'needs_auth'
                      ? `Fichier mémorisé : ${sheetConfig.spreadsheetName}`
                      : connectionState === 'offline_queued'
                        ? `Fichier lié : ${sheetConfig.spreadsheetName} (synchronisation en attente)`
                        : `Erreur sur le fichier : ${sheetConfig.spreadsheetName}`
                  : 'Aucun fichier Google Sheet associé'}
              </p>
              {(statusMessage ||
                connectionState === 'needs_auth' ||
                connectionState === 'unconfigured') && (
                <p className="mt-0.5 text-xs opacity-90">
                  {statusMessage ??
                    (connectionState === 'needs_auth'
                      ? 'Liaison conservée automatiquement. Réactivez votre session Google pour synchroniser en direct sans resélectionner le fichier.'
                      : 'Connectez votre compte Google ci-dessus, puis choisissez votre fichier dans Google Drive ou collez son lien.')}
                </p>
              )}
              {errorMessage && (
                <p className="mt-1 text-xs font-medium text-red-700 dark:text-red-300">
                  {errorMessage}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Input URL / ID Form */}
        <form onSubmit={handleSubmitUrl} noValidate className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="sheet-url-input"
              className="block text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              URL complète ou ID du Google Sheet
            </label>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <input
                id="sheet-url-input"
                type="text"
                value={urlOrIdInput}
                onChange={(e) => setUrlOrIdInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono-tabular text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button
                type="submit"
                disabled={isSyncing}
                className="min-h-[44px] rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 whitespace-nowrap shrink-0"
              >
                Enregistrer ce fichier
              </button>
            </div>
            {inputError && (
              <p
                role="alert"
                className="mt-2 text-xs font-medium text-red-700 dark:text-red-400"
              >
                {inputError}
              </p>
            )}
          </div>
        </form>

        {/* Action buttons: Picker, Create Template, Download XLSX, Sync/Test, Disconnect */}
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenPicker}
            disabled={isSyncing}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            <FolderSearch className="h-4 w-4" aria-hidden="true" />
            <span>Choisir dans Google Drive</span>
          </button>

          <button
            type="button"
            onClick={onCreateTemplateSheet}
            disabled={isSyncing}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-emerald-700 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/60 whitespace-nowrap"
          >
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            <span>Créer un Sheet modèle</span>
          </button>

          <a
            href={`${import.meta.env.BASE_URL}Suivi_Marche_Modele.xlsx`}
            download="Suivi_Marche_Modele.xlsx"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Télécharger modèle (.xlsx)</span>
          </a>

          {sheetConfig && (
            <button
              type="button"
              onClick={onTestAndSync}
              disabled={isSyncing}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isSyncing ? 'Synchronisation...' : 'Tester / Synchroniser'}</span>
            </button>
          )}

          {sheetConfig && (
            <button
              type="button"
              onClick={onDisconnectSheet}
              disabled={isSyncing}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/50 whitespace-nowrap"
            >
              <Unlink className="h-4 w-4" aria-hidden="true" />
              <span>Dissocier ce fichier</span>
            </button>
          )}
        </div>
      </div>

      {/* 3. Offline Queue Management */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              File d'attente hors-ligne
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
              {pendingQueueCount === 0
                ? 'Toutes les opérations sont à jour.'
                : `${pendingQueueCount} opération(s) enregistrée(s) localement en attente d'envoi vers Google Sheets.`}
            </p>
          </div>
          {pendingQueueCount > 0 && sheetConfig && (
            <button
              type="button"
              onClick={onFlushQueue}
              disabled={isSyncing || !hasAccessToken}
              className="min-h-[44px] rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Synchroniser la file ({pendingQueueCount})
            </button>
          )}
        </div>
      </div>

      {/* 4. Theme & PWA Install */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Apparence du stand
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Clair pour la lisibilité en plein jour, Sombre pour les marchés nocturnes.
          </p>
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => onToggleTheme('light')}
              className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors ${
                theme === 'light'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Sun className="h-4 w-4" aria-hidden="true" />
              <span>Mode Clair</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleTheme('dark')}
              className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors ${
                theme === 'dark'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Moon className="h-4 w-4" aria-hidden="true" />
              <span>Mode Sombre</span>
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Installation mobile (PWA)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Installez Suivi Marché sur l'écran d'accueil pour un accès plein écran hors navigateur.
          </p>
          <div className="mt-4">
            <PWAInstallButton />
          </div>
        </div>
      </div>
    </section>
  );
};
