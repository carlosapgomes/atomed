import { Wifi, WifiOff } from "lucide-react";

export interface SyncStatusPillProps {
  isOnline: boolean;
  totalOutboxCount: number;
  errorCount?: number;
}

/** Pílula viva de conectividade e contagem de pendências no Outbox (sempre ícone + texto). */
export function SyncStatusPill({
  isOnline,
  totalOutboxCount,
  errorCount = 0,
}: SyncStatusPillProps) {
  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-medium ${
        isOnline
          ? "bg-[#DCFCE7] text-[#15803D] dark:bg-[#052E16] dark:text-[#4ADE80]"
          : "bg-[#FEF3C7] text-[#B45309] dark:bg-[#451A03] dark:text-[#FBBF24]"
      }`}
    >
      {isOnline ? (
        <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{isOnline ? "Online" : "Offline"}</span>
      {totalOutboxCount > 0 && (
        <span className="tabular-nums">
          · {totalOutboxCount} {totalOutboxCount === 1 ? "pendente" : "pendentes"}
          {errorCount > 0 ? ` (${errorCount} erro)` : ""}
        </span>
      )}
    </span>
  );
}
