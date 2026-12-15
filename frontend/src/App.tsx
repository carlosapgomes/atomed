import { useLiveQuery } from "dexie-react-hooks";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  LogOut,
  Moon,
  RefreshCw,
  Stethoscope,
  Sun,
  Wifi,
  WifiOff,
} from "lucide-react";

import { AuthProvider, useAuth } from "./auth/AuthContext";
import { LoginView } from "./components/LoginView";
import { LogoutConfirmDialog } from "./components/LogoutConfirmDialog";
import { ReloginModal } from "./components/ReloginModal";
import { atomedDb } from "./db/atomedDb";
import { useTheme } from "./theme/ThemeProvider";

function AppShell() {
  const { isDark, toggleTheme } = useTheme();
  const { user, isInitializing, isOnline, isSyncing, requestLogout, triggerSync } = useAuth();
  const outboxItems = useLiveQuery(() => atomedDb.outbox.toArray(), [], []);
  const procedureTypesCount = useLiveQuery(() => atomedDb.procedureTypes.count(), [], 0);
  const proceduresCount = useLiveQuery(() => atomedDb.procedures.count(), [], 0);

  const pendingCount = outboxItems.filter((item) => item.status !== "error").length;
  const errorCount = outboxItems.filter((item) => item.status === "error").length;
  const totalOutboxCount = outboxItems.length;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] transition-colors dark:bg-[#0B1317] dark:text-[#F1F5F9]">
      <header className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#0F766E] text-white shadow-sm dark:border-[#1E293B] dark:bg-[#132026]">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/15 font-bold tracking-tight text-white dark:bg-[#0D9488]/25 dark:text-[#2DD4BF]">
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
                <span
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-medium ${
                    isOnline
                      ? "bg-[#DCFCE7] text-[#15803D] dark:bg-[#052E16] dark:text-[#4ADE80]"
                      : "bg-[#FEF3C7] text-[#B45309] dark:bg-[#451A03] dark:text-[#FBBF24]"
                  }`}
                >
                  {isOnline ? (
                    <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isOnline ? "Online" : "Offline"}</span>
                  {totalOutboxCount > 0 && (
                    <span className="tabular-nums">
                      · {totalOutboxCount} {totalOutboxCount === 1 ? "pendente" : "pendentes"}
                    </span>
                  )}
                </span>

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

      <main className="mx-auto max-w-4xl px-4 py-6">
        {isInitializing && !user ? (
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-sm text-[#475569] shadow-xs dark:border-[#1E293B] dark:bg-[#132026] dark:text-[#94A3B8]">
            Verificando sessão institucional...
          </section>
        ) : !user ? (
          <LoginView />
        ) : (
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs dark:border-[#1E293B] dark:bg-[#132026]">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Sessão ativa — {user.display_name}
            </h2>
            <p className="mt-1 text-sm text-[#475569] dark:text-[#94A3B8]">
              {user.department || "Corpo clínico"} · {user.professional_registration_number || user.username}
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-sm dark:border-[#1E293B] dark:bg-[#0B1317]">
                <CheckCircle2 className="h-4 w-4 text-[#15803D] dark:text-[#4ADE80]" aria-hidden="true" />
                <span className="tabular-nums">
                  {proceduresCount} sincronizados · {procedureTypesCount} tipos ativos
                </span>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-sm dark:border-[#1E293B] dark:bg-[#0B1317]">
                <Clock3 className="h-4 w-4 text-[#B45309] dark:text-[#FBBF24]" aria-hidden="true" />
                <span className="tabular-nums">
                  {pendingCount} {pendingCount === 1 ? "pendente" : "pendentes"} offline
                </span>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-sm dark:border-[#1E293B] dark:bg-[#0B1317]">
                <AlertCircle className="h-4 w-4 text-[#B91C1C] dark:text-[#F87171]" aria-hidden="true" />
                <span className="tabular-nums">{errorCount} com erro de sync</span>
              </div>
            </div>
          </section>
        )}
      </main>

      <ReloginModal />
      <LogoutConfirmDialog />
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}

export default App;
