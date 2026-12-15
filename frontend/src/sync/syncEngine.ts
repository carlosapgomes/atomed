import { ApiError, apiClient } from "../api/client";
import { atomedDb, type AtomedDatabase, type OutboxItem } from "../db/atomedDb";
import type {
  BootstrapOut,
  ProcedureOut,
  ProcedurePayloadBase,
  SyncProcedureItemIn,
  SyncProcedureResultOut,
} from "../types/api";

export interface SyncApi {
  getBootstrap: () => Promise<BootstrapOut>;
  listProcedures: () => Promise<ProcedureOut[]>;
  syncProcedures: (items: SyncProcedureItemIn[]) => Promise<SyncProcedureResultOut[]>;
}

export interface RefreshBootstrapOptions {
  db?: AtomedDatabase;
  api?: Pick<SyncApi, "getBootstrap" | "listProcedures">;
}

export interface RefreshBootstrapResult {
  bootstrap: BootstrapOut;
  procedures: ProcedureOut[];
}

export interface SyncOutboxOptions {
  db?: AtomedDatabase;
  api?: Pick<SyncApi, "syncProcedures" | "listProcedures">;
  includeErrors?: boolean;
  onSessionExpired?: () => void;
}

export interface SyncSummary {
  syncedCount: number;
  duplicateCount: number;
  errorCount: number;
  skipped: boolean;
  unauthorized: boolean;
  networkError?: boolean;
}

let inFlightSyncPromise: Promise<SyncSummary> | null = null;

/** Gera um UUID v4 válido para identificação idempotente no Outbox. */
export function generateClientUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error("API crypto indisponível para gerar UUID v4.");
}

/** Atualiza catálogos ativos, pacientes recentes (LGPD) e procedimentos sincronizados no IndexedDB. */
export async function refreshBootstrap(
  options: RefreshBootstrapOptions = {},
): Promise<RefreshBootstrapResult> {
  const db = options.db ?? atomedDb;
  const api = options.api ?? apiClient;

  const [bootstrap, procedures] = await Promise.all([api.getBootstrap(), api.listProcedures()]);
  const nowIso = new Date().toISOString();

  await db.transaction(
    "rw",
    [db.procedureTypes, db.doctors, db.recentPatients, db.procedures, db.meta],
    async () => {
      await db.procedureTypes.clear();
      if (bootstrap.procedure_types.length > 0) {
        await db.procedureTypes.bulkPut(bootstrap.procedure_types);
      }

      await db.doctors.clear();
      if (bootstrap.doctors.length > 0) {
        await db.doctors.bulkPut(bootstrap.doctors);
      }

      await db.recentPatients.clear();
      if (bootstrap.recent_patients.length > 0) {
        await db.recentPatients.bulkPut(bootstrap.recent_patients);
      }

      await db.procedures.clear();
      if (procedures.length > 0) {
        await db.procedures.bulkPut(procedures);
      }

      await db.meta.bulkPut([
        { key: "currentUser", value: bootstrap.user },
        { key: "lastBootstrapAt", value: nowIso },
      ]);
    },
  );

  return { bootstrap, procedures };
}

/** Grava um novo procedimento na fila Outbox com client_uuid v4 e status pending. */
export async function enqueueProcedure(
  payload: ProcedurePayloadBase & { client_uuid?: string },
  db: AtomedDatabase = atomedDb,
): Promise<OutboxItem> {
  const clientUuid = payload.client_uuid ?? generateClientUuid();
  const item: OutboxItem = {
    client_uuid: clientUuid,
    status: "pending",
    createdAt: new Date().toISOString(),
    payload: {
      ...payload,
      client_uuid: clientUuid,
    },
  };
  await db.outbox.put(item);
  return item;
}

async function restoreItemsToPending(db: AtomedDatabase, items: OutboxItem[]): Promise<void> {
  if (items.length === 0) {
    return;
  }
  await db.outbox.bulkPut(
    items.map((item) => ({
      ...item,
      status: "pending" as const,
      errorMessage: undefined,
    })),
  );
}

async function runSyncOutbox(options: SyncOutboxOptions): Promise<SyncSummary> {
  const db = options.db ?? atomedDb;
  const api = options.api ?? apiClient;
  const includeErrors = options.includeErrors ?? false;

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      syncedCount: 0,
      duplicateCount: 0,
      errorCount: 0,
      skipped: true,
      unauthorized: false,
    };
  }

  const statuses = includeErrors ? ["pending", "error"] : ["pending"];
  const itemsToSync = await db.outbox
    .where("status")
    .anyOf(statuses)
    .sortBy("createdAt");

  if (itemsToSync.length === 0) {
    return {
      syncedCount: 0,
      duplicateCount: 0,
      errorCount: 0,
      skipped: false,
      unauthorized: false,
    };
  }

  await db.outbox.bulkPut(
    itemsToSync.map((item) => ({
      ...item,
      status: "syncing" as const,
      errorMessage: undefined,
    })),
  );

  let results: SyncProcedureResultOut[];
  try {
    results = await api.syncProcedures(itemsToSync.map((item) => item.payload));
  } catch (error) {
    await restoreItemsToPending(db, itemsToSync);
    if (error instanceof ApiError && error.status === 401) {
      options.onSessionExpired?.();
      return {
        syncedCount: 0,
        duplicateCount: 0,
        errorCount: 0,
        skipped: false,
        unauthorized: true,
      };
    }
    return {
      syncedCount: 0,
      duplicateCount: 0,
      errorCount: 0,
      skipped: false,
      unauthorized: false,
      networkError: true,
    };
  }

  const itemsByUuid = new Map(itemsToSync.map((item) => [item.client_uuid, item]));
  let syncedCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;

  await db.transaction("rw", [db.outbox], async () => {
    for (const result of results) {
      if (result.status === "synced" || result.status === "duplicate") {
        await db.outbox.delete(result.client_uuid);
        if (result.status === "synced") {
          syncedCount += 1;
        } else {
          duplicateCount += 1;
        }
        continue;
      }

      if (result.status === "error") {
        const existing = itemsByUuid.get(result.client_uuid);
        if (existing) {
          await db.outbox.put({
            ...existing,
            status: "error",
            errorMessage: result.error ?? "Erro ao sincronizar procedimento.",
          });
        }
        errorCount += 1;
      }
    }
  });

  if (syncedCount + duplicateCount > 0) {
    try {
      const latestProcedures = await api.listProcedures();
      if (Array.isArray(latestProcedures)) {
        await db.transaction("rw", [db.procedures], async () => {
          await db.procedures.clear();
          if (latestProcedures.length > 0) {
            await db.procedures.bulkPut(latestProcedures);
          }
        });
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        options.onSessionExpired?.();
      }
    }
  }

  return {
    syncedCount,
    duplicateCount,
    errorCount,
    skipped: false,
    unauthorized: false,
  };
}

/**
 * Sincroniza itens pendentes do Outbox usando mutex em memória para evitar lotes concorrentes.
 */
export function syncOutbox(options: SyncOutboxOptions = {}): Promise<SyncSummary> {
  if (inFlightSyncPromise) {
    return inFlightSyncPromise;
  }

  inFlightSyncPromise = runSyncOutbox(options).finally(() => {
    inFlightSyncPromise = null;
  });
  return inFlightSyncPromise;
}

/** Registra gatilhos automáticos de sincronização em eventos online e visibilitychange. */
export function registerSyncListeners(options: SyncOutboxOptions = {}): () => void {
  const handleOnline = () => {
    void syncOutbox(options);
  };

  const handleVisibilityChange = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      void syncOutbox(options);
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("online", handleOnline);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener("online", handleOnline);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
  };
}
