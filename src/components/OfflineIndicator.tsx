import React from 'react';
import {WifiOff} from 'lucide-react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';

interface OfflineIndicatorProps {
  pendingCount: number;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  pendingCount,
}) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/80 dark:text-amber-200"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        Mode hors ligne — Les ventes restent enregistrées localement
        {pendingCount > 0 ? ` (${pendingCount} en attente)` : ''}.
      </span>
    </div>
  );
};
