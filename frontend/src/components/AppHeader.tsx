import { FileSpreadsheet, LogOut, Moon, RefreshCw, Stethoscope, Sun } from "lucide-react";

import { useAuth } from "../auth/AuthContext";
import { useTheme } from "../theme/ThemeProvider";
import { SyncStatusPill } from "./SyncStatusPill";

export interface AppHeaderProps {
  totalOutboxCount: number;
  errorCount: number;
  onOpenReportExport?: () => void;
}

/** Cabeçalho institucional compacto com status de sincronização, tema claro/escuro e saída. */
export function AppHeader({
  totalOutboxCount,
  errorCount,
  onOpenReportExport,
}: AppHeaderProps) {
  const { isDark, toggleTheme } = useTheme();
  const { user, isOnline, isSyncing, requestLogout, triggerSync } = useAuth();

  return (
    <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-[#0F766E] text-white shadow-sm dark:border-[#1E293B] dark:bg-[#132026]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/15 font-bold tracking-tight text-white dark:bg-[#0D9488]/25 dark:text-[#2DD4BF]">
            <Stethoscope className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-lg font-semibold leading-tight tracking-tight">AtoMed</h1>
            <p className="text-xs text-teal-100 dark:text-[#94A3B8]">
              {user ? user.display_name : "Registro cirúrgico offline-first"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user && (
            <>
              <SyncStatusPill
                isOnline={isOnline}
                totalOutboxCount={totalOutboxCount}
                errorCount={errorCount}
              />

              <button
                type="button"
                onClick={() => void triggerSync(true)}
                disabled={isSyncing || !isOnline}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3 text-sm font-medium text-white transition hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:hover:bg-[#0D9488]"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isSyncing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>{isSyncing ? "Sincronizando..." : "Sincronizar agora"}</span>
              </button>

              {onOpenReportExport && (
                <button
                  type="button"
                  onClick={onOpenReportExport}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3 text-sm font-medium text-white transition hover:bg-[#115E59] dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:hover:bg-[#0D9488]"
                >
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                  <span>Exportar .xlsx</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? "Ativar modo claro" : "Ativar modo escuro"}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3 text-sm font-medium text-white transition hover:bg-[#115E59] dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:hover:bg-[#0D9488]"
          >
            {isDark ? (
              <>
                <Sun className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
                <span>Claro</span>
              </>
            ) : (
              <>
                <Moon className="h-4 w-4" aria-hidden="true" />
                <span>Escuro</span>
              </>
            )}
          </button>

          {user && (
            <button
              type="button"
              onClick={() => void requestLogout()}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3 text-sm font-medium text-white transition hover:bg-[#115E59] dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:hover:bg-[#0D9488]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sair</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
