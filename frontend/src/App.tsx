import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { AlertCircle, CheckCircle2, Clock3 } from "lucide-react";

import { AuthProvider, useAuth } from "./auth/AuthContext";
import { AppHeader } from "./components/AppHeader";
import { LoginView } from "./components/LoginView";
import { LogoutConfirmDialog } from "./components/LogoutConfirmDialog";
import { ProcedureForm, type EditingProcedureTarget } from "./components/ProcedureForm";
import { ProcedureList } from "./components/ProcedureList";
import { ReloginModal } from "./components/ReloginModal";
import { ReportExportModal } from "./components/ReportExportModal";
import { atomedDb, type OutboxItem } from "./db/atomedDb";
import type { ProcedureOut } from "./types/api";

function getEditingTargetKey(target: EditingProcedureTarget | null): string | null {
  if (!target) {
    return null;
  }
  return target.kind === "outbox"
    ? `outbox:${target.item.client_uuid}`
    : `synced:${target.procedure.id}`;
}

function AppShell() {
  const { user, isInitializing } = useAuth();
  const outboxItems = useLiveQuery(() => atomedDb.outbox.toArray(), [], []);
  const procedureTypesCount = useLiveQuery(() => atomedDb.procedureTypes.count(), [], 0);
  const proceduresCount = useLiveQuery(() => atomedDb.procedures.count(), [], 0);
  const [editingTarget, setEditingTarget] = useState<EditingProcedureTarget | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  const pendingCount = outboxItems.filter((item) => item.status !== "error").length;
  const errorCount = outboxItems.filter((item) => item.status === "error").length;
  const totalOutboxCount = outboxItems.length;

  function scrollToForm(): void {
    document.getElementById("procedure-form-heading")?.scrollIntoView?.({
      behavior: "smooth",
      block: "start",
    });
  }

  function handleEditOutbox(item: OutboxItem): void {
    setEditingTarget({ kind: "outbox", item });
    scrollToForm();
  }

  function handleEditSynced(procedure: ProcedureOut): void {
    setEditingTarget({ kind: "synced", procedure });
    scrollToForm();
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] transition-colors dark:bg-[#0B1317] dark:text-[#F1F5F9]">
      <AppHeader
        totalOutboxCount={totalOutboxCount}
        errorCount={errorCount}
        onOpenReportExport={() => setIsExportModalOpen(true)}
      />

      <main className="mx-auto max-w-6xl px-4 py-6">
        {isInitializing && !user ? (
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-sm text-[#475569] shadow-xs dark:border-[#1E293B] dark:bg-[#132026] dark:text-[#94A3B8]">
            Verificando sessão institucional...
          </section>
        ) : !user ? (
          <LoginView />
        ) : (
          <div className="space-y-6">
            <section className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-xs dark:border-[#1E293B] dark:bg-[#132026]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    Sessão ativa — {user.display_name}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#475569] dark:text-[#94A3B8]">
                    {user.department || "Corpo clínico"} ·{" "}
                    {user.professional_registration_number || user.username}
                  </p>
                </div>
              </div>

              <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                <div className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm dark:border-[#1E293B] dark:bg-[#0B1317]">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-[#15803D] dark:text-[#4ADE80]"
                    aria-hidden="true"
                  />
                  <span className="tabular-nums">
                    {proceduresCount} sincronizados · {procedureTypesCount} tipos ativos
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm dark:border-[#1E293B] dark:bg-[#0B1317]">
                  <Clock3
                    className="h-4 w-4 shrink-0 text-[#B45309] dark:text-[#FBBF24]"
                    aria-hidden="true"
                  />
                  <span className="tabular-nums">
                    {pendingCount} {pendingCount === 1 ? "pendente" : "pendentes"} offline
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm dark:border-[#1E293B] dark:bg-[#0B1317]">
                  <AlertCircle
                    className="h-4 w-4 shrink-0 text-[#B91C1C] dark:text-[#F87171]"
                    aria-hidden="true"
                  />
                  <span className="tabular-nums">{errorCount} com erro de sync</span>
                </div>
              </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-start">
              <ProcedureForm
                editingTarget={editingTarget}
                onCancelEdit={() => setEditingTarget(null)}
              />

              <ProcedureList
                onEditOutbox={handleEditOutbox}
                onEditSynced={handleEditSynced}
                onDeletedTarget={(deletedKey) => {
                  if (getEditingTargetKey(editingTarget) === deletedKey) {
                    setEditingTarget(null);
                  }
                }}
              />
            </div>
          </div>
        )}
      </main>

      <ReloginModal />
      <LogoutConfirmDialog />
      {user && isExportModalOpen && (
        <ReportExportModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
        />
      )}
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
