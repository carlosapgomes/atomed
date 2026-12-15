import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  AlertCircle,
  CalendarRange,
  CheckCircle2,
  Clock3,
  Pencil,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { ApiError, apiClient } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { atomedDb, type OutboxItem } from "../db/atomedDb";
import type { DoctorOut, ProcedureOut, ProcedureTypeOut } from "../types/api";
import {
  formatBahiaDate,
  formatBahiaTime,
  getBahiaDateKey,
} from "../utils/datetime";

export interface ProcedureListProps {
  onEditOutbox: (item: OutboxItem) => void;
  onEditSynced: (procedure: ProcedureOut) => void;
  onDeletedTarget?: (targetKey: string) => void;
}

interface UnifiedRow {
  key: string;
  source: "outbox" | "synced";
  status: "pending" | "syncing" | "error" | "synced";
  errorMessage?: string;
  procedureTypeName: string;
  procedureTypeShortName: string;
  procedureTypeCode: string;
  patientName: string;
  patientRegistrationNumber: string;
  surgeonName: string;
  auxiliaryLabel: string;
  startDatetime: string;
  endDatetime: string;
  notes: string;
  canModifySynced: boolean;
  outboxItem?: OutboxItem;
  syncedProcedure?: ProcedureOut;
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Lista unificada via useLiveQuery combinando fila Outbox e procedimentos sincronizados. */
export function ProcedureList({
  onEditOutbox,
  onEditSynced,
  onDeletedTarget,
}: ProcedureListProps) {
  const { user, isOnline } = useAuth();
  const outboxItems = useLiveQuery(
    () => atomedDb.outbox.toArray(),
    [],
    [] as OutboxItem[],
  );
  const syncedProcedures = useLiveQuery(
    () => atomedDb.procedures.toArray(),
    [],
    [] as ProcedureOut[],
  );
  const procedureTypes = useLiveQuery(
    () => atomedDb.procedureTypes.toArray(),
    [],
    [] as ProcedureTypeOut[],
  );
  const doctors = useLiveQuery(
    () => atomedDb.doctors.toArray(),
    [],
    [] as DoctorOut[],
  );

  const [searchTerm, setSearchTerm] = useState("");
  const [startDateFilter, setStartDateFilter] = useState("");
  const [endDateFilter, setEndDateFilter] = useState("");
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const typesById = useMemo(
    () => new Map(procedureTypes.map((pt) => [pt.id, pt])),
    [procedureTypes],
  );
  const doctorsById = useMemo(
    () => new Map(doctors.map((doc) => [doc.id, doc])),
    [doctors],
  );

  const unifiedRows = useMemo(() => {
    const outboxRows: UnifiedRow[] = [...outboxItems]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((item) => {
        const pt = typesById.get(item.payload.procedure_type_id);
        const surgeon =
          item.payload.surgeon_id != null
            ? doctorsById.get(item.payload.surgeon_id)
            : undefined;
        const auxDoctor =
          item.payload.auxiliary_user_id != null
            ? doctorsById.get(item.payload.auxiliary_user_id)
            : undefined;
        const auxiliaryLabel = auxDoctor
          ? auxDoctor.display_name
          : (item.payload.auxiliary_name?.trim() ?? "");

        return {
          key: `outbox:${item.client_uuid}`,
          source: "outbox",
          status: item.status,
          errorMessage: item.errorMessage,
          procedureTypeName: pt?.name ?? `Procedimento #${item.payload.procedure_type_id}`,
          procedureTypeShortName: pt?.short_name ?? "",
          procedureTypeCode: pt?.code ?? "",
          patientName: item.payload.patient_name,
          patientRegistrationNumber: item.payload.patient_registration_number,
          surgeonName: surgeon?.display_name ?? user?.display_name ?? "Médico logado",
          auxiliaryLabel,
          startDatetime: item.payload.procedure_start_datetime,
          endDatetime: item.payload.procedure_end_datetime,
          notes: item.payload.notes ?? "",
          canModifySynced: false,
          outboxItem: item,
        };
      });

    const syncedRows: UnifiedRow[] = [...syncedProcedures]
      .sort((a, b) => b.procedure_start_datetime.localeCompare(a.procedure_start_datetime))
      .map((proc) => ({
        key: `synced:${proc.id}`,
        source: "synced",
        status: "synced",
        procedureTypeName: proc.procedure_type.name,
        procedureTypeShortName: proc.procedure_type.short_name,
        procedureTypeCode: proc.procedure_type.code,
        patientName: proc.patient.name,
        patientRegistrationNumber: proc.patient.registration_number,
        surgeonName: proc.surgeon.display_name,
        auxiliaryLabel: proc.resolved_auxiliary_name,
        startDatetime: proc.procedure_start_datetime,
        endDatetime: proc.procedure_end_datetime,
        notes: proc.notes,
        canModifySynced: Boolean(
          user && (user.is_staff || proc.surgeon.id === user.id || proc.created_by.id === user.id),
        ),
        syncedProcedure: proc,
      }));

    return [...outboxRows, ...syncedRows];
  }, [doctorsById, outboxItems, syncedProcedures, typesById, user]);

  const filteredRows = useMemo(() => {
    const normalizedTerm = normalizeSearch(searchTerm);
    return unifiedRows.filter((row) => {
      if (startDateFilter || endDateFilter) {
        const dateKey = getBahiaDateKey(row.startDatetime);
        if (startDateFilter && dateKey < startDateFilter) {
          return false;
        }
        if (endDateFilter && dateKey > endDateFilter) {
          return false;
        }
      }

      if (!normalizedTerm) {
        return true;
      }

      const haystack = normalizeSearch(
        [
          row.patientName,
          row.patientRegistrationNumber,
          row.procedureTypeName,
          row.procedureTypeShortName,
          row.procedureTypeCode,
          row.surgeonName,
          row.auxiliaryLabel,
        ].join(" "),
      );
      return haystack.includes(normalizedTerm);
    });
  }, [endDateFilter, searchTerm, startDateFilter, unifiedRows]);

  const hasActiveFilters = Boolean(searchTerm.trim() || startDateFilter || endDateFilter);

  async function handleConfirmDelete(row: UnifiedRow): Promise<void> {
    setActionError(null);
    setDeletingKey(row.key);
    try {
      if (row.source === "outbox" && row.outboxItem) {
        await atomedDb.outbox.delete(row.outboxItem.client_uuid);
        setConfirmDeleteKey(null);
        onDeletedTarget?.(row.key);
        return;
      }

      if (row.source === "synced" && row.syncedProcedure) {
        await apiClient.deleteProcedure(row.syncedProcedure.id);
        await atomedDb.procedures.delete(row.syncedProcedure.id);
        setConfirmDeleteKey(null);
        onDeletedTarget?.(row.key);
      }
    } catch (error) {
      if (error instanceof ApiError) {
        setActionError(error.detail);
      } else {
        setActionError("Não foi possível excluir o procedimento.");
      }
    } finally {
      setDeletingKey(null);
    }
  }

  return (
    <section
      aria-labelledby="procedure-list-heading"
      className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs dark:border-[#1E293B] dark:bg-[#132026]"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="procedure-list-heading"
            className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
          >
            Procedimentos registrados
          </h2>
          <p className="mt-0.5 text-xs text-[#475569] tabular-nums dark:text-[#94A3B8]">
            {filteredRows.length}{" "}
            {filteredRows.length === 1 ? "registro exibido" : "registros exibidos"}
          </p>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setSearchTerm("");
              setStartDateFilter("");
              setEndDateFilter("");
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#E2E8F0] px-3 text-xs font-medium text-[#475569] transition hover:bg-[#F8FAFC] dark:border-[#1E293B] dark:text-[#94A3B8] dark:hover:bg-[#0B1317]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Limpar filtros</span>
          </button>
        )}
      </div>

      <div className="mb-4 space-y-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:border-[#1E293B] dark:bg-[#0B1317]">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#475569] dark:text-[#94A3B8]"
            aria-hidden="true"
          />
          <input
            id="list-search"
            type="search"
            aria-label="Buscar na lista de procedimentos"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Buscar paciente, prontuário ou procedimento..."
            className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-white pr-3 pl-9 text-sm text-[#0F172A] placeholder:text-[#475569]/70 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#132026] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60 dark:focus:border-[#2DD4BF]"
          />
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <label
              htmlFor="filter-start-date"
              className="mb-1 flex items-center gap-1 text-xs font-medium text-[#475569] dark:text-[#94A3B8]"
            >
              <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Data inicial</span>
            </label>
            <input
              id="filter-start-date"
              type="date"
              value={startDateFilter}
              onChange={(event) => setStartDateFilter(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] tabular-nums focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#132026] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
            />
          </div>
          <div>
            <label
              htmlFor="filter-end-date"
              className="mb-1 flex items-center gap-1 text-xs font-medium text-[#475569] dark:text-[#94A3B8]"
            >
              <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Data final</span>
            </label>
            <input
              id="filter-end-date"
              type="date"
              value={endDateFilter}
              onChange={(event) => setEndDateFilter(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] tabular-nums focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#132026] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
            />
          </div>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-lg border border-[#B91C1C]/30 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#B91C1C] dark:border-[#B91C1C]/40 dark:bg-[#450A0A] dark:text-[#FCA5A5]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {filteredRows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#E2E8F0] px-4 py-8 text-center text-sm text-[#475569] dark:border-[#1E293B] dark:text-[#94A3B8]">
          {hasActiveFilters
            ? "Nenhum procedimento corresponde aos filtros aplicados."
            : "Nenhum procedimento registrado ainda. Utilize o formulário ao lado para lançar."}
        </div>
      ) : (
        <ul className="space-y-3">
          {filteredRows.map((row) => {
            const startDateStr = formatBahiaDate(row.startDatetime);
            const endDateStr = formatBahiaDate(row.endDatetime);
            const startTimeStr = formatBahiaTime(row.startDatetime);
            const endTimeStr = formatBahiaTime(row.endDatetime);
            const timeSummary =
              startDateStr === endDateStr
                ? `${startDateStr} · ${startTimeStr} – ${endTimeStr}`
                : `${startDateStr} ${startTimeStr} – ${endDateStr} ${endTimeStr}`;

            const canEditOrDelete =
              row.source === "outbox" || (row.source === "synced" && row.canModifySynced);
            const syncedDisabled = row.source === "synced" && !isOnline;
            const isConfirmingDelete = confirmDeleteKey === row.key;
            const isDeleting = deletingKey === row.key;

            return (
              <li
                key={row.key}
                className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 dark:border-[#1E293B] dark:bg-[#0B1317]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      {row.procedureTypeName}
                      {row.procedureTypeCode && (
                        <span className="ml-2 text-xs font-normal text-[#475569] tabular-nums dark:text-[#94A3B8]">
                          {row.procedureTypeCode}
                        </span>
                      )}
                    </h3>
                    <p className="mt-1 text-sm text-[#0F172A] dark:text-[#F1F5F9]">
                      {row.patientName}{" "}
                      <span className="text-xs text-[#475569] tabular-nums dark:text-[#94A3B8]">
                        · Prontuário {row.patientRegistrationNumber}
                      </span>
                    </p>
                  </div>

                  {row.status === "synced" ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#DCFCE7] px-2.5 py-1 text-xs font-medium text-[#15803D] dark:bg-[#052E16] dark:text-[#4ADE80]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sincronizado</span>
                    </span>
                  ) : row.status === "error" ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#FEE2E2] px-2.5 py-1 text-xs font-medium text-[#B91C1C] dark:bg-[#450A0A] dark:text-[#F87171]">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Erro</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#FEF3C7] px-2.5 py-1 text-xs font-medium text-[#B45309] dark:bg-[#451A03] dark:text-[#FBBF24]">
                      <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Pendente offline</span>
                    </span>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#475569] dark:text-[#94A3B8]">
                  <span className="tabular-nums">{timeSummary}</span>
                  <span>Cirurgião: {row.surgeonName}</span>
                  {row.auxiliaryLabel && <span>Auxiliar: {row.auxiliaryLabel}</span>}
                </div>

                {row.notes && (
                  <p className="mt-2 text-xs text-[#475569] dark:text-[#94A3B8]">{row.notes}</p>
                )}

                {row.status === "error" && row.errorMessage && (
                  <div
                    role="alert"
                    className="mt-2.5 flex items-start gap-2 rounded-md border border-[#B91C1C]/30 bg-[#FEE2E2] px-2.5 py-2 text-xs text-[#B91C1C] dark:border-[#B91C1C]/40 dark:bg-[#450A0A] dark:text-[#FCA5A5]"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{row.errorMessage}</span>
                  </div>
                )}

                {canEditOrDelete && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#E2E8F0] pt-3 dark:border-[#1E293B]">
                    {!isConfirmingDelete ? (
                      <>
                        <button
                          type="button"
                          disabled={syncedDisabled}
                          onClick={() => {
                            if (row.source === "outbox" && row.outboxItem) {
                              onEditOutbox(row.outboxItem);
                            } else if (row.source === "synced" && row.syncedProcedure) {
                              onEditSynced(row.syncedProcedure);
                            }
                          }}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#1E293B] dark:bg-[#132026] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Editar</span>
                        </button>
                        <button
                          type="button"
                          disabled={syncedDisabled}
                          onClick={() => {
                            setActionError(null);
                            setConfirmDeleteKey(row.key);
                          }}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#B91C1C]/30 bg-white px-3 text-xs font-medium text-[#B91C1C] transition hover:bg-[#FEE2E2]/60 disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#B91C1C]/40 dark:bg-[#132026] dark:text-[#F87171] dark:hover:bg-[#450A0A]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Excluir</span>
                        </button>
                        {syncedDisabled && (
                          <span className="text-xs text-[#475569] dark:text-[#94A3B8]">
                            Edição e exclusão sincronizada disponíveis online.
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleConfirmDelete(row)}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#B91C1C] px-3 text-xs font-semibold text-white transition hover:bg-[#991B1B] disabled:opacity-60"
                        >
                          <span>{isDeleting ? "Excluindo..." : "Confirmar exclusão"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteKey(null)}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#475569] transition hover:bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#132026] dark:text-[#94A3B8]"
                        >
                          <span>Cancelar</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
