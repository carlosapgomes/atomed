import Dexie, { type Table } from "dexie";

import type {
  DoctorOut,
  PatientOut,
  ProcedureOut,
  ProcedureTypeOut,
  SyncProcedureItemIn,
  UserMeOut,
} from "../types/api";

export type OutboxStatus = "pending" | "syncing" | "error";

export type OutboxPayload = SyncProcedureItemIn;

export interface OutboxItem {
  client_uuid: string;
  status: OutboxStatus;
  payload: OutboxPayload;
  errorMessage?: string;
  createdAt: string;
}

export type MetaKey = "currentUser" | "lastBootstrapAt" | (string & {});

export interface MetaRecord {
  key: MetaKey;
  value: UserMeOut | string | null | unknown;
}

/** Banco IndexedDB tipado do AtoMed para catálogos, cache de procedimentos e fila Outbox. */
export class AtomedDatabase extends Dexie {
  procedureTypes!: Table<ProcedureTypeOut, number>;
  doctors!: Table<DoctorOut, number>;
  recentPatients!: Table<PatientOut, number>;
  procedures!: Table<ProcedureOut, number>;
  outbox!: Table<OutboxItem, string>;
  meta!: Table<MetaRecord, string>;

  constructor(name = "atomed_db") {
    super(name);
    this.version(1).stores({
      procedureTypes: "&id, code, short_name, name",
      doctors: "&id, display_name",
      recentPatients: "&id, registration_number, name",
      procedures: "&id, client_uuid, procedure_start_datetime",
      outbox: "&client_uuid, status, createdAt",
      meta: "&key",
    });
  }
}

export const atomedDb = new AtomedDatabase();

/** Limpa todas as tabelas locais em transação única (uso no logout confirmado). */
export async function clearAllLocalData(db: AtomedDatabase = atomedDb): Promise<void> {
  await db.transaction(
    "rw",
    [db.procedureTypes, db.doctors, db.recentPatients, db.procedures, db.outbox, db.meta],
    async () => {
      await Promise.all([
        db.procedureTypes.clear(),
        db.doctors.clear(),
        db.recentPatients.clear(),
        db.procedures.clear(),
        db.outbox.clear(),
        db.meta.clear(),
      ]);
    },
  );
}
