import { useState } from "react";
import { AlertTriangle } from "lucide-react";

import { useAuth } from "../auth/AuthContext";

/** Diálogo de confirmação explícita ao sair com pendências não sincronizadas no Outbox. */
export function LogoutConfirmDialog() {
  const { logoutConfirmCount, confirmLogout, cancelLogout } = useAuth();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  if (logoutConfirmCount === null) {
    return null;
  }

  const label =
    logoutConfirmCount === 1
      ? "1 lançamento pendente não sincronizado"
      : `${logoutConfirmCount} lançamentos pendentes não sincronizados`;

  async function handleConfirm(): Promise<void> {
    setIsLoggingOut(true);
    try {
      await confirmLogout();
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="logout-confirm-title"
        className="w-full max-w-md rounded-xl border border-[#E2E8F0] bg-white p-6 shadow-xl dark:border-[#1E293B] dark:bg-[#132026]"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FEF3C7] text-[#B45309] dark:bg-[#451A03] dark:text-[#FBBF24]">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2
              id="logout-confirm-title"
              className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Confirmar saída
            </h2>
            <p className="mt-1 text-sm text-[#475569] dark:text-[#94A3B8]">
              Você possui <strong className="tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{label}</strong>{" "}
              na fila offline. Ao confirmar a saída, todos os dados locais e pendências serão apagados deste dispositivo.
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={cancelLogout}
            disabled={isLoggingOut}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#E2E8F0] px-4 text-sm font-medium text-[#0F172A] transition hover:bg-[#F8FAFC] dark:border-[#1E293B] dark:text-[#F1F5F9] dark:hover:bg-[#0B1317]"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={isLoggingOut}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[#B91C1C] px-4 text-sm font-semibold text-white transition hover:bg-[#991B1B] disabled:opacity-60"
          >
            {isLoggingOut ? "Saindo..." : "Sair e apagar dados locais"}
          </button>
        </div>
      </div>
    </div>
  );
}
