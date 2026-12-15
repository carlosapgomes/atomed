import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Search,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";

import { ApiError, apiClient } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { atomedDb, type OutboxItem } from "../db/atomedDb";
import { enqueueProcedure } from "../sync/syncEngine";
import type {
  DoctorOut,
  PatientOut,
  ProcedureOut,
  ProcedurePayloadBase,
  ProcedureTypeOut,
} from "../types/api";
import {
  extractBahiaDateAndTime,
  getTodayBahiaDate,
  toBahiaIso,
  validateProcedureDateRange,
} from "../utils/datetime";

export type EditingProcedureTarget =
  | { kind: "outbox"; item: OutboxItem }
  | { kind: "synced"; procedure: ProcedureOut };

export interface ProcedureFormProps {
  editingTarget: EditingProcedureTarget | null;
  onCancelEdit: () => void;
  onSaved?: () => void;
}

type AuxiliaryMode = "registered" | "free";

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function formatProcedureTypeLabel(pt: ProcedureTypeOut): string {
  const shortPart = pt.short_name && pt.short_name !== pt.name ? ` (${pt.short_name})` : "";
  return pt.code ? `${pt.code} · ${pt.name}${shortPart}` : `${pt.name}${shortPart}`;
}

/** Formulário rápido mobile-first para lançamento offline/online e edição retroativa de procedimentos. */
export function ProcedureForm({
  editingTarget,
  onCancelEdit,
  onSaved,
}: ProcedureFormProps) {
  const { user, isOnline, triggerSync } = useAuth();
  const procedureTypes = useLiveQuery(
    () => atomedDb.procedureTypes.orderBy("name").toArray(),
    [],
    [] as ProcedureTypeOut[],
  );
  const doctors = useLiveQuery(
    () => atomedDb.doctors.orderBy("display_name").toArray(),
    [],
    [] as DoctorOut[],
  );
  const recentPatients = useLiveQuery(
    () => atomedDb.recentPatients.toArray(),
    [],
    [] as PatientOut[],
  );

  const [procedureTypeId, setProcedureTypeId] = useState<number | null>(null);
  const [procedureQuery, setProcedureQuery] = useState("");
  const [showProcedureDropdown, setShowProcedureDropdown] = useState(false);

  const [patientName, setPatientName] = useState("");
  const [patientRegistration, setPatientRegistration] = useState("");
  const [activePatientQuery, setActivePatientQuery] = useState("");
  const [showPatientSuggestions, setShowPatientSuggestions] = useState(false);
  const [remotePatients, setRemotePatients] = useState<PatientOut[]>([]);
  const [isSearchingPatients, setIsSearchingPatients] = useState(false);

  const [surgeonId, setSurgeonId] = useState<string>(user ? String(user.id) : "");
  const [auxiliaryMode, setAuxiliaryMode] = useState<AuxiliaryMode>("registered");
  const [auxiliaryUserId, setAuxiliaryUserId] = useState<string>("");
  const [auxiliaryName, setAuxiliaryName] = useState("");

  const [startDate, setStartDate] = useState(() => getTodayBahiaDate());
  const [startTime, setStartTime] = useState("");
  const [endDate, setEndDate] = useState(() => getTodayBahiaDate());
  const [endTime, setEndTime] = useState("");
  const [endDateTouched, setEndDateTouched] = useState(false);

  const [notes, setNotes] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const searchRequestSeq = useRef(0);

  const doctorOptions = useMemo(() => {
    if (!user) {
      return doctors;
    }
    const exists = doctors.some((doc) => doc.id === user.id);
    if (exists) {
      return doctors;
    }
    return [
      {
        id: user.id,
        display_name: user.display_name,
        professional_registration_number: user.professional_registration_number,
        department: user.department,
      },
      ...doctors,
    ];
  }, [doctors, user]);

  function resetToCreateDefaults(): void {
    const today = getTodayBahiaDate();
    setProcedureTypeId(null);
    setProcedureQuery("");
    setShowProcedureDropdown(false);
    setPatientName("");
    setPatientRegistration("");
    setActivePatientQuery("");
    setShowPatientSuggestions(false);
    setRemotePatients([]);
    setSurgeonId(user ? String(user.id) : "");
    setAuxiliaryMode("registered");
    setAuxiliaryUserId("");
    setAuxiliaryName("");
    setStartDate(today);
    setStartTime("");
    setEndDate(today);
    setEndTime("");
    setEndDateTouched(false);
    setNotes("");
    setErrorMessage(null);
  }

  useEffect(() => {
    if (!editingTarget) {
      resetToCreateDefaults();
      return;
    }

    setErrorMessage(null);
    setFeedbackMessage(null);
    setShowProcedureDropdown(false);
    setShowPatientSuggestions(false);

    if (editingTarget.kind === "outbox") {
      const { payload } = editingTarget.item;
      const matchedType = procedureTypes.find((pt) => pt.id === payload.procedure_type_id);
      setProcedureTypeId(payload.procedure_type_id);
      setProcedureQuery(matchedType ? formatProcedureTypeLabel(matchedType) : `#${payload.procedure_type_id}`);
      setPatientName(payload.patient_name);
      setPatientRegistration(payload.patient_registration_number);
      setActivePatientQuery("");
      setSurgeonId(payload.surgeon_id ? String(payload.surgeon_id) : user ? String(user.id) : "");

      if (payload.auxiliary_user_id) {
        setAuxiliaryMode("registered");
        setAuxiliaryUserId(String(payload.auxiliary_user_id));
        setAuxiliaryName("");
      } else if (payload.auxiliary_name?.trim()) {
        setAuxiliaryMode("free");
        setAuxiliaryUserId("");
        setAuxiliaryName(payload.auxiliary_name);
      } else {
        setAuxiliaryMode("registered");
        setAuxiliaryUserId("");
        setAuxiliaryName("");
      }

      const startParts = extractBahiaDateAndTime(payload.procedure_start_datetime);
      const endParts = extractBahiaDateAndTime(payload.procedure_end_datetime);
      setStartDate(startParts.date);
      setStartTime(startParts.time);
      setEndDate(endParts.date);
      setEndTime(endParts.time);
      setEndDateTouched(true);
      setNotes(payload.notes ?? "");
      return;
    }

    const { procedure } = editingTarget;
    setProcedureTypeId(procedure.procedure_type.id);
    setProcedureQuery(formatProcedureTypeLabel(procedure.procedure_type));
    setPatientName(procedure.patient.name);
    setPatientRegistration(procedure.patient.registration_number);
    setActivePatientQuery("");
    setSurgeonId(String(procedure.surgeon.id));

    if (procedure.auxiliary_user) {
      setAuxiliaryMode("registered");
      setAuxiliaryUserId(String(procedure.auxiliary_user.id));
      setAuxiliaryName("");
    } else if (procedure.auxiliary_name.trim()) {
      setAuxiliaryMode("free");
      setAuxiliaryUserId("");
      setAuxiliaryName(procedure.auxiliary_name);
    } else {
      setAuxiliaryMode("registered");
      setAuxiliaryUserId("");
      setAuxiliaryName("");
    }

    const startParts = extractBahiaDateAndTime(procedure.procedure_start_datetime);
    const endParts = extractBahiaDateAndTime(procedure.procedure_end_datetime);
    setStartDate(startParts.date);
    setStartTime(startParts.time);
    setEndDate(endParts.date);
    setEndTime(endParts.time);
    setEndDateTouched(true);
    setNotes(procedure.notes ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingTarget, user?.id]);

  useEffect(() => {
    if (!editingTarget && !surgeonId && user) {
      setSurgeonId(String(user.id));
    }
  }, [editingTarget, surgeonId, user]);

  useEffect(() => {
    if (editingTarget?.kind === "outbox" && procedureTypeId) {
      const matchedType = procedureTypes.find((pt) => pt.id === procedureTypeId);
      if (matchedType && procedureQuery === `#${procedureTypeId}`) {
        setProcedureQuery(formatProcedureTypeLabel(matchedType));
      }
    }
  }, [editingTarget, procedureQuery, procedureTypeId, procedureTypes]);

  const filteredProcedureTypes = useMemo(() => {
    const term = normalizeSearch(procedureQuery);
    if (!term || procedureTypeId !== null) {
      return procedureTypes.slice(0, 25);
    }
    return procedureTypes
      .filter((pt) => {
        const haystack = normalizeSearch(`${pt.code} ${pt.short_name} ${pt.name}`);
        return haystack.includes(term);
      })
      .slice(0, 25);
  }, [procedureQuery, procedureTypeId, procedureTypes]);

  useEffect(() => {
    const trimmed = activePatientQuery.trim();
    if (!showPatientSuggestions || !isOnline || trimmed.length < 2) {
      setRemotePatients([]);
      setIsSearchingPatients(false);
      return;
    }

    const currentSeq = ++searchRequestSeq.current;
    setIsSearchingPatients(true);
    const timer = window.setTimeout(async () => {
      try {
        const results = await apiClient.searchPatients(trimmed);
        if (searchRequestSeq.current === currentSeq) {
          setRemotePatients(results);
        }
      } catch {
        if (searchRequestSeq.current === currentSeq) {
          setRemotePatients([]);
        }
      } finally {
        if (searchRequestSeq.current === currentSeq) {
          setIsSearchingPatients(false);
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
    };
  }, [activePatientQuery, isOnline, showPatientSuggestions]);

  const patientSuggestions = useMemo(() => {
    const term = normalizeSearch(activePatientQuery);
    if (!term) {
      return [] as Array<PatientOut & { source: "local" | "remote" }>;
    }

    const localMatches = recentPatients
      .filter((patient) => {
        const haystack = normalizeSearch(`${patient.name} ${patient.registration_number}`);
        return haystack.includes(term);
      })
      .map((patient) => ({ ...patient, source: "local" as const }));

    const seenRegs = new Set(
      localMatches.map((patient) => patient.registration_number.toLowerCase()),
    );
    const merged: Array<PatientOut & { source: "local" | "remote" }> = [...localMatches];

    for (const remote of remotePatients) {
      const regKey = remote.registration_number.toLowerCase();
      if (!seenRegs.has(regKey)) {
        seenRegs.add(regKey);
        merged.push({ ...remote, source: "remote" });
      }
    }

    return merged.slice(0, 10);
  }, [activePatientQuery, recentPatients, remotePatients]);

  function handleSelectProcedureType(pt: ProcedureTypeOut): void {
    setProcedureTypeId(pt.id);
    setProcedureQuery(formatProcedureTypeLabel(pt));
    setShowProcedureDropdown(false);
    setErrorMessage(null);
  }

  function handleSelectPatient(patient: PatientOut): void {
    setPatientName(patient.name);
    setPatientRegistration(patient.registration_number);
    setActivePatientQuery("");
    setShowPatientSuggestions(false);
    setRemotePatients([]);
    setErrorMessage(null);
  }

  function handleStartDateChange(value: string): void {
    setStartDate(value);
    if (!endDateTouched) {
      setEndDate(value);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setFeedbackMessage(null);

    if (editingTarget?.kind === "synced" && !isOnline) {
      setErrorMessage("Conecte-se à rede para editar um procedimento já sincronizado.");
      return;
    }

    if (!procedureTypeId) {
      setErrorMessage("Selecione um tipo de procedimento da lista.");
      return;
    }

    const trimmedName = patientName.trim();
    const trimmedReg = patientRegistration.trim();
    if (!trimmedName || !trimmedReg) {
      setErrorMessage("Informe o nome e o prontuário do paciente.");
      return;
    }

    let startIso: string;
    let endIso: string;
    try {
      startIso = toBahiaIso(startDate, startTime);
      endIso = toBahiaIso(endDate, endTime);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Informe data e horário de início e término válidos.",
      );
      return;
    }

    const rangeError = validateProcedureDateRange(startIso, endIso);
    if (rangeError) {
      setErrorMessage(rangeError);
      return;
    }

    const parsedSurgeonId = surgeonId ? Number(surgeonId) : (user?.id ?? null);
    const payload: ProcedurePayloadBase = {
      procedure_type_id: procedureTypeId,
      patient_name: trimmedName,
      patient_registration_number: trimmedReg,
      surgeon_id: parsedSurgeonId,
      auxiliary_user_id:
        auxiliaryMode === "registered" && auxiliaryUserId ? Number(auxiliaryUserId) : null,
      auxiliary_name: auxiliaryMode === "free" ? auxiliaryName.trim() : "",
      procedure_start_datetime: startIso,
      procedure_end_datetime: endIso,
      notes: notes.trim(),
    };

    setIsSubmitting(true);
    try {
      if (!editingTarget) {
        await enqueueProcedure(payload);
        resetToCreateDefaults();
        if (isOnline) {
          setFeedbackMessage("Procedimento salvo e enviado para sincronização.");
          void triggerSync(false);
        } else {
          setFeedbackMessage("Procedimento salvo na fila offline.");
        }
        onSaved?.();
        return;
      }

      if (editingTarget.kind === "outbox") {
        await atomedDb.outbox.put({
          ...editingTarget.item,
          status: "pending",
          errorMessage: undefined,
          payload: {
            ...payload,
            client_uuid: editingTarget.item.client_uuid,
          },
        });
        if (isOnline) {
          void triggerSync(false);
        }
        setFeedbackMessage("Item atualizado na fila e marcado para sincronização.");
        onCancelEdit();
        onSaved?.();
        return;
      }

      const updated = await apiClient.updateProcedure(editingTarget.procedure.id, payload);
      await atomedDb.procedures.put(updated);
      setFeedbackMessage("Procedimento atualizado no servidor.");
      onCancelEdit();
      onSaved?.();
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.detail);
      } else {
        setErrorMessage("Não foi possível salvar o procedimento.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const isEditing = editingTarget !== null;
  const isEditingSyncedOffline = editingTarget?.kind === "synced" && !isOnline;

  return (
    <section
      aria-labelledby="procedure-form-heading"
      className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs dark:border-[#1E293B] dark:bg-[#132026]"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="procedure-form-heading"
            className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
          >
            {editingTarget?.kind === "outbox"
              ? "Corrigir lançamento offline"
              : editingTarget?.kind === "synced"
                ? "Editar procedimento sincronizado"
                : "Novo procedimento"}
          </h2>
          <p className="mt-0.5 text-xs text-[#475569] dark:text-[#94A3B8]">
            Horários registrados no fuso de referência America/Bahia (-03:00).
          </p>
        </div>

        {isEditing && (
          <button
            type="button"
            onClick={onCancelEdit}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#E2E8F0] px-3 text-sm font-medium text-[#475569] transition hover:bg-[#F8FAFC] dark:border-[#1E293B] dark:text-[#94A3B8] dark:hover:bg-[#0B1317]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Cancelar edição</span>
          </button>
        )}
      </div>

      {isEditingSyncedOffline && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2 rounded-lg border border-[#B45309]/30 bg-[#FEF3C7] px-3 py-2.5 text-sm text-[#B45309] dark:border-[#B45309]/40 dark:bg-[#451A03] dark:text-[#FBBF24]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Conecte-se à rede para salvar alterações em procedimentos já sincronizados.</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="relative">
          <label
            htmlFor="procedure-type-search"
            className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
          >
            Tipo de procedimento
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#475569] dark:text-[#94A3B8]"
              aria-hidden="true"
            />
            <input
              id="procedure-type-search"
              type="text"
              value={procedureQuery}
              onFocus={() => setShowProcedureDropdown(true)}
              onChange={(event) => {
                setProcedureQuery(event.target.value);
                setProcedureTypeId(null);
                setShowProcedureDropdown(true);
              }}
              placeholder="Buscar por código, nome curto ou nome..."
              autoComplete="off"
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pr-10 pl-9 text-sm text-[#0F172A] placeholder:text-[#475569]/70 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60 dark:focus:border-[#2DD4BF]"
            />
            {procedureTypeId !== null && (
              <button
                type="button"
                aria-label="Limpar tipo de procedimento"
                onClick={() => {
                  setProcedureTypeId(null);
                  setProcedureQuery("");
                  setShowProcedureDropdown(true);
                }}
                className="absolute top-1/2 right-1 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-[#475569] hover:bg-[#E2E8F0]/60 dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {showProcedureDropdown && (
            <div
              role="listbox"
              aria-label="Tipos de procedimento"
              className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-[#E2E8F0] bg-white shadow-lg dark:border-[#1E293B] dark:bg-[#0B1317]"
            >
              {filteredProcedureTypes.length === 0 ? (
                <p className="px-3 py-3 text-sm text-[#475569] dark:text-[#94A3B8]">
                  Nenhum tipo de procedimento encontrado.
                </p>
              ) : (
                filteredProcedureTypes.map((pt) => {
                  const isSelected = pt.id === procedureTypeId;
                  return (
                    <button
                      key={pt.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => handleSelectProcedureType(pt)}
                      className="flex min-h-11 w-full items-center justify-between gap-2 border-b border-[#E2E8F0]/60 px-3 py-2 text-left text-sm transition last:border-b-0 hover:bg-[#F8FAFC] dark:border-[#1E293B]/60 dark:hover:bg-[#132026]"
                    >
                      <span className="min-w-0">
                        <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                          {pt.name}
                        </span>
                        {(pt.code || pt.short_name) && (
                          <span className="mt-0.5 block text-xs text-[#475569] tabular-nums dark:text-[#94A3B8]">
                            {[pt.code, pt.short_name !== pt.name ? pt.short_name : ""]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        )}
                      </span>
                      {isSelected && (
                        <Check className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        <div className="relative grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="patient-name"
              className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Nome do paciente
            </label>
            <input
              id="patient-name"
              type="text"
              value={patientName}
              onChange={(event) => {
                const value = event.target.value;
                setPatientName(value);
                setActivePatientQuery(value);
                setShowPatientSuggestions(value.trim().length > 0);
              }}
              placeholder="Nome completo"
              autoComplete="off"
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] placeholder:text-[#475569]/70 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60 dark:focus:border-[#2DD4BF]"
            />
          </div>

          <div>
            <label
              htmlFor="patient-registration"
              className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Prontuário
            </label>
            <input
              id="patient-registration"
              type="text"
              value={patientRegistration}
              onChange={(event) => {
                const value = event.target.value;
                setPatientRegistration(value);
                setActivePatientQuery(value);
                setShowPatientSuggestions(value.trim().length > 0);
              }}
              placeholder="Ex.: PRONT-1042"
              autoComplete="off"
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] tabular-nums placeholder:text-[#475569]/70 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60 dark:focus:border-[#2DD4BF]"
            />
          </div>

          {showPatientSuggestions &&
            (patientSuggestions.length > 0 || isSearchingPatients) && (
              <div
                role="listbox"
                aria-label="Sugestões de pacientes"
                className="sm:col-span-2 max-h-48 overflow-y-auto rounded-lg border border-[#E2E8F0] bg-white shadow-lg dark:border-[#1E293B] dark:bg-[#0B1317]"
              >
                {patientSuggestions.map((patient) => (
                  <button
                    key={`${patient.registration_number}-${patient.id}`}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onClick={() => handleSelectPatient(patient)}
                    className="flex min-h-11 w-full items-center justify-between gap-2 border-b border-[#E2E8F0]/60 px-3 py-2 text-left text-sm transition last:border-b-0 hover:bg-[#F8FAFC] dark:border-[#1E293B]/60 dark:hover:bg-[#132026]"
                  >
                    <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                      {patient.name}
                    </span>
                    <span className="text-xs text-[#475569] tabular-nums dark:text-[#94A3B8]">
                      {patient.registration_number}
                      {patient.source === "local" ? " · Recente" : ""}
                    </span>
                  </button>
                ))}
                {isSearchingPatients && (
                  <p className="px-3 py-2 text-xs text-[#475569] dark:text-[#94A3B8]">
                    Buscando pacientes no servidor...
                  </p>
                )}
              </div>
            )}
        </div>

        <div>
          <label
            htmlFor="procedure-surgeon"
            className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
          >
            Cirurgião executante
          </label>
          <select
            id="procedure-surgeon"
            value={surgeonId}
            onChange={(event) => setSurgeonId(event.target.value)}
            className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
          >
            {doctorOptions.map((doctor) => (
              <option key={doctor.id} value={doctor.id}>
                {doctor.display_name}
                {doctor.professional_registration_number
                  ? ` (${doctor.professional_registration_number})`
                  : ""}
              </option>
            ))}
          </select>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
            Auxiliar (opcional)
          </legend>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setAuxiliaryMode("registered");
                setAuxiliaryName("");
              }}
              aria-pressed={auxiliaryMode === "registered"}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition ${
                auxiliaryMode === "registered"
                  ? "border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E] dark:border-[#2DD4BF] dark:bg-[#0D9488]/20 dark:text-[#2DD4BF]"
                  : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#94A3B8]"
              }`}
            >
              <UserCheck className="h-4 w-4" aria-hidden="true" />
              <span>Médico cadastrado</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAuxiliaryMode("free");
                setAuxiliaryUserId("");
              }}
              aria-pressed={auxiliaryMode === "free"}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition ${
                auxiliaryMode === "free"
                  ? "border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E] dark:border-[#2DD4BF] dark:bg-[#0D9488]/20 dark:text-[#2DD4BF]"
                  : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#94A3B8]"
              }`}
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>Texto livre</span>
            </button>
          </div>

          {auxiliaryMode === "registered" ? (
            <select
              id="auxiliary-user"
              aria-label="Auxiliar (médico cadastrado)"
              value={auxiliaryUserId}
              onChange={(event) => setAuxiliaryUserId(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
            >
              <option value="">Sem auxiliar</option>
              {doctorOptions.map((doctor) => (
                <option key={doctor.id} value={doctor.id}>
                  {doctor.display_name}
                </option>
              ))}
            </select>
          ) : (
            <input
              id="auxiliary-name"
              type="text"
              aria-label="Auxiliar (texto livre)"
              value={auxiliaryName}
              onChange={(event) => setAuxiliaryName(event.target.value)}
              placeholder="Nome do auxiliar (ex.: residente ou médico convidado)"
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] placeholder:text-[#475569]/70 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60 dark:focus:border-[#2DD4BF]"
            />
          )}
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="start-date"
              className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Data de início
            </label>
            <input
              id="start-date"
              type="date"
              value={startDate}
              onChange={(event) => handleStartDateChange(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] tabular-nums focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
            />
          </div>

          <div>
            <label
              htmlFor="start-time"
              className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Hora de início
            </label>
            <input
              id="start-time"
              type="time"
              value={startTime}
              onChange={(event) => setStartTime(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] tabular-nums focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
            />
          </div>

          <div>
            <label
              htmlFor="end-date"
              className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Data de término
            </label>
            <input
              id="end-date"
              type="date"
              value={endDate}
              onChange={(event) => {
                setEndDate(event.target.value);
                setEndDateTouched(true);
              }}
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] tabular-nums focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
            />
          </div>

          <div>
            <label
              htmlFor="end-time"
              className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Hora de término
            </label>
            <input
              id="end-time"
              type="time"
              value={endTime}
              onChange={(event) => setEndTime(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] tabular-nums focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="procedure-notes"
            className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
          >
            Observações (opcional)
          </label>
          <textarea
            id="procedure-notes"
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Anotações clínicas ou intercorrências relevantes"
            className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#475569]/70 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60 dark:focus:border-[#2DD4BF]"
          />
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[#B91C1C]/30 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#B91C1C] dark:border-[#B91C1C]/40 dark:bg-[#450A0A] dark:text-[#FCA5A5]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        {feedbackMessage && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-[#15803D]/30 bg-[#DCFCE7] px-3 py-2.5 text-sm text-[#15803D] dark:border-[#15803D]/40 dark:bg-[#052E16] dark:text-[#4ADE80]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{feedbackMessage}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={isSubmitting || isEditingSyncedOffline}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 text-sm font-semibold text-white transition hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#0D9488] dark:hover:bg-[#0F766E]"
        >
          {isSubmitting
            ? "Salvando..."
            : editingTarget?.kind === "outbox"
              ? "Salvar alterações"
              : editingTarget?.kind === "synced"
                ? "Atualizar procedimento"
                : "Salvar procedimento"}
        </button>
      </form>
    </section>
  );
}
