import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AtomedDatabase, clearAllLocalData } from "../src/db/atomedDb";
import {
  enqueueProcedure,
  refreshBootstrap,
  registerSyncListeners,
  syncOutbox,
} from "../src/sync/syncEngine";
import type {
  BootstrapOut,
  ProcedureOut,
  SyncProcedureResultOut,
  UserMeOut,
} from "../src/types/api";

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const sampleUser: UserMeOut = {
  id: 10,
  username: "ana.silva",
  display_name: "Dra. Ana Silva",
  professional_registration_number: "CRM-BA 1234",
  department: "Cirurgia Geral",
  is_staff: false,
  is_team_lead: false,
};

const sampleBootstrap: BootstrapOut = {
  user: sampleUser,
  procedure_types: [
    {
      id: 1,
      name: "Colecistectomia Videolaparoscópica",
      short_name: "Colecistectomia VLP",
      code: "31005128",
      description: "",
    },
  ],
  doctors: [
    {
      id: 10,
      display_name: "Dra. Ana Silva",
      professional_registration_number: "CRM-BA 1234",
      department: "Cirurgia Geral",
    },
  ],
  recent_patients: [
    {
      id: 20,
      name: "Maria Teste",
      registration_number: "PRONT-20",
    },
  ],
};

const sampleProcedure: ProcedureOut = {
  id: 50,
  client_uuid: "11111111-1111-4111-8111-111111111111",
  procedure_type: sampleBootstrap.procedure_types[0]!,
  patient: sampleBootstrap.recent_patients[0]!,
  surgeon: sampleBootstrap.doctors[0]!,
  auxiliary_user: null,
  auxiliary_name: "",
  resolved_auxiliary_name: "",
  procedure_start_datetime: "2026-12-14T10:00:00-03:00",
  procedure_end_datetime: "2026-12-14T11:30:00-03:00",
  notes: "Sem intercorrências",
  created_by: sampleBootstrap.doctors[0]!,
  created_at: "2026-12-14T11:35:00-03:00",
  updated_at: "2026-12-14T11:35:00-03:00",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("syncEngine", () => {
  let db: AtomedDatabase;

  beforeEach(() => {
    db = new AtomedDatabase(`atomed_sync_test_${Date.now()}_${Math.random()}`);
    document.cookie = "csrftoken=test-csrf-token; path=/";
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearAllLocalData(db);
    await db.delete();
  });

  it("refreshBootstrap persiste catálogos, apenas recent_patients do bootstrap e procedimentos no IndexedDB", async () => {
    await db.recentPatients.put({
      id: 999,
      name: "Paciente Antigo",
      registration_number: "OLD-999",
    });

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/bootstrap") {
        return jsonResponse(sampleBootstrap);
      }
      if (url === "/api/procedures") {
        return jsonResponse([sampleProcedure]);
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    await refreshBootstrap({ db });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await db.procedureTypes.toArray()).toEqual(sampleBootstrap.procedure_types);
    expect(await db.doctors.toArray()).toEqual(sampleBootstrap.doctors);
    expect(await db.recentPatients.toArray()).toEqual(sampleBootstrap.recent_patients);
    expect(await db.procedures.toArray()).toEqual([sampleProcedure]);
    const currentUserMeta = await db.meta.get("currentUser");
    expect(currentUserMeta?.value).toEqual(sampleUser);
    const lastBootstrapMeta = await db.meta.get("lastBootstrapAt");
    expect(typeof lastBootstrapMeta?.value).toBe("string");
  });

  it("enqueueProcedure grava item no outbox com client_uuid UUID v4 e status pending", async () => {
    const item = await enqueueProcedure(
      {
        procedure_type_id: 1,
        patient_name: "João Silva",
        patient_registration_number: "PRONT-500",
        surgeon_id: 10,
        auxiliary_user_id: null,
        auxiliary_name: "Dr. Aux",
        procedure_start_datetime: "2026-12-14T14:00:00-03:00",
        procedure_end_datetime: "2026-12-14T15:00:00-03:00",
        notes: "",
      },
      db,
    );

    expect(item.client_uuid).toMatch(UUID_V4_REGEX);
    expect(item.status).toBe("pending");
    expect(item.payload.client_uuid).toBe(item.client_uuid);

    const stored = await db.outbox.get(item.client_uuid);
    expect(stored).toMatchObject({
      client_uuid: item.client_uuid,
      status: "pending",
      payload: {
        client_uuid: item.client_uuid,
        patient_name: "João Silva",
        patient_registration_number: "PRONT-500",
      },
    });
  });

  it("syncOutbox remove itens synced/duplicate, mantém erro visível e atualiza procedimentos", async () => {
    const syncedItem = await enqueueProcedure(
      {
        procedure_type_id: 1,
        patient_name: "Paciente Um",
        patient_registration_number: "P-1",
        procedure_start_datetime: "2026-12-14T08:00:00-03:00",
        procedure_end_datetime: "2026-12-14T09:00:00-03:00",
      },
      db,
    );
    const duplicateItem = await enqueueProcedure(
      {
        procedure_type_id: 1,
        patient_name: "Paciente Dois",
        patient_registration_number: "P-2",
        procedure_start_datetime: "2026-12-14T09:30:00-03:00",
        procedure_end_datetime: "2026-12-14T10:30:00-03:00",
      },
      db,
    );
    const errorItem = await enqueueProcedure(
      {
        procedure_type_id: 1,
        patient_name: "Paciente Três",
        patient_registration_number: "P-3",
        procedure_start_datetime: "2026-12-14T12:00:00-03:00",
        procedure_end_datetime: "2026-12-14T11:00:00-03:00",
      },
      db,
    );

    const results: SyncProcedureResultOut[] = [
      { client_uuid: syncedItem.client_uuid, status: "synced", id: 101 },
      { client_uuid: duplicateItem.client_uuid, status: "duplicate", id: 102 },
      {
        client_uuid: errorItem.client_uuid,
        status: "error",
        error: "Horário de término deve ser posterior ao início.",
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/sync/procedures") {
        return jsonResponse(results);
      }
      if (url === "/api/procedures") {
        return jsonResponse([sampleProcedure]);
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    const summary = await syncOutbox({ db });

    expect(summary).toMatchObject({
      syncedCount: 1,
      duplicateCount: 1,
      errorCount: 1,
      unauthorized: false,
    });
    expect(await db.outbox.get(syncedItem.client_uuid)).toBeUndefined();
    expect(await db.outbox.get(duplicateItem.client_uuid)).toBeUndefined();

    const remainingError = await db.outbox.get(errorItem.client_uuid);
    expect(remainingError?.status).toBe("error");
    expect(remainingError?.errorMessage).toBe("Horário de término deve ser posterior ao início.");
    expect(await db.procedures.count()).toBe(1);
  });

  it("syncOutbox reverte itens para pending e aciona onSessionExpired ao receber 401", async () => {
    const item = await enqueueProcedure(
      {
        procedure_type_id: 1,
        patient_name: "Paciente Sessão",
        patient_registration_number: "P-401",
        procedure_start_datetime: "2026-12-14T13:00:00-03:00",
        procedure_end_datetime: "2026-12-14T14:00:00-03:00",
      },
      db,
    );

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ detail: "Unauthorized" }, 401),
    );
    const onSessionExpired = vi.fn();

    const summary = await syncOutbox({ db, onSessionExpired });

    expect(summary.unauthorized).toBe(true);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    const stored = await db.outbox.get(item.client_uuid);
    expect(stored?.status).toBe("pending");
  });

  it("syncOutbox usa mutex em memória contra execuções concorrentes", async () => {
    const item = await enqueueProcedure(
      {
        procedure_type_id: 1,
        patient_name: "Paciente Mutex",
        patient_registration_number: "P-MUT",
        procedure_start_datetime: "2026-12-14T15:00:00-03:00",
        procedure_end_datetime: "2026-12-14T16:00:00-03:00",
      },
      db,
    );

    let resolveFetch!: (value: Response) => void;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/sync/procedures") {
        return new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        });
      }
      return Promise.resolve(jsonResponse([]));
    });

    const p1 = syncOutbox({ db });
    const p2 = syncOutbox({ db });

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    resolveFetch(jsonResponse([{ client_uuid: item.client_uuid, status: "synced", id: 201 }]));
    const [r1, r2] = await Promise.all([p1, p2]);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sync/procedures",
      expect.objectContaining({ method: "POST" }),
    );
    expect(r1.syncedCount).toBe(1);
    expect(r2.syncedCount).toBe(1);
  });

  it("registerSyncListeners dispara syncOutbox nos eventos window online e document visibilitychange visible", async () => {
    const item1 = await enqueueProcedure(
      {
        procedure_type_id: 1,
        patient_name: "Paciente Online",
        patient_registration_number: "P-ON",
        procedure_start_datetime: "2026-12-14T16:00:00-03:00",
        procedure_end_datetime: "2026-12-14T17:00:00-03:00",
      },
      db,
    );

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/sync/procedures") {
        const body = JSON.parse(String(init?.body ?? "[]")) as Array<{ client_uuid: string }>;
        return jsonResponse(
          body.map((entry) => ({
            client_uuid: entry.client_uuid,
            status: "synced",
            id: 300,
          })),
        );
      }
      return jsonResponse([]);
    });

    const cleanup = registerSyncListeners({ db });

    window.dispatchEvent(new Event("online"));
    await vi.waitFor(async () => {
      expect(await db.outbox.get(item1.client_uuid)).toBeUndefined();
    });

    const item2 = await enqueueProcedure(
      {
        procedure_type_id: 1,
        patient_name: "Paciente Visibility",
        patient_registration_number: "P-VIS",
        procedure_start_datetime: "2026-12-14T17:00:00-03:00",
        procedure_end_datetime: "2026-12-14T18:00:00-03:00",
      },
      db,
    );

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await db.outbox.get(item2.client_uuid)).toBeDefined();

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(async () => {
      expect(await db.outbox.get(item2.client_uuid)).toBeUndefined();
    });

    cleanup();
    expect(fetchMock).toHaveBeenCalled();
  });
});
