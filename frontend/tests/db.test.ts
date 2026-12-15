import { afterEach, describe, expect, it } from "vitest";

import { AtomedDatabase, clearAllLocalData } from "../src/db/atomedDb";

describe("AtomedDatabase (IndexedDB / Dexie)", () => {
  const databases: AtomedDatabase[] = [];

  function createTestDb(suffix: string): AtomedDatabase {
    const db = new AtomedDatabase(`atomed_test_${suffix}_${Date.now()}`);
    databases.push(db);
    return db;
  }

  afterEach(async () => {
    while (databases.length > 0) {
      const db = databases.pop();
      if (db) {
        await db.delete();
      }
    }
  });

  it("persiste catálogos e fila Outbox entre reaberturas do banco", async () => {
    const dbName = `atomed_persist_${Date.now()}`;
    const db = new AtomedDatabase(dbName);
    databases.push(db);

    const clientUuid = "550e8400-e29b-41d4-a716-446655440000";

    await db.procedureTypes.put({
      id: 1,
      name: "Colecistectomia Videolaparoscópica",
      short_name: "Colecistectomia VLP",
      code: "31005128",
      description: "",
    });
    await db.outbox.put({
      client_uuid: clientUuid,
      status: "pending",
      createdAt: "2026-12-14T21:00:00-03:00",
      payload: {
        client_uuid: clientUuid,
        procedure_type_id: 1,
        patient_name: "Maria Teste",
        patient_registration_number: "PRONT-1001",
        surgeon_id: 10,
        auxiliary_user_id: null,
        auxiliary_name: "Dr. Auxiliar",
        procedure_start_datetime: "2026-12-14T19:00:00-03:00",
        procedure_end_datetime: "2026-12-14T20:15:00-03:00",
        notes: "",
      },
    });
    await db.meta.put({ key: "lastBootstrapAt", value: "2026-12-14T21:00:00-03:00" });

    db.close();

    const reopened = new AtomedDatabase(dbName);
    databases.push(reopened);

    const savedType = await reopened.procedureTypes.get(1);
    const savedOutbox = await reopened.outbox.get(clientUuid);
    const savedMeta = await reopened.meta.get("lastBootstrapAt");

    expect(savedType?.short_name).toBe("Colecistectomia VLP");
    expect(savedOutbox?.client_uuid).toBe(clientUuid);
    expect(savedOutbox?.status).toBe("pending");
    expect(savedMeta?.value).toBe("2026-12-14T21:00:00-03:00");
  });

  it("limpa todas as tabelas em transação única via clearAllLocalData", async () => {
    const db = createTestDb("clear");

    await db.procedureTypes.put({
      id: 1,
      name: "Apendicectomia",
      short_name: "Apendicectomia",
      code: "31003079",
      description: "",
    });
    await db.doctors.put({
      id: 10,
      display_name: "Dra. Ana",
      professional_registration_number: "CRM-BA 1234",
      department: "Cirurgia Geral",
    });
    await db.recentPatients.put({
      id: 20,
      name: "Paciente Teste",
      registration_number: "9001",
    });
    await db.procedures.put({
      id: 30,
      client_uuid: "660e8400-e29b-41d4-a716-446655440001",
      procedure_type: {
        id: 1,
        name: "Apendicectomia",
        short_name: "Apendicectomia",
        code: "31003079",
        description: "",
      },
      patient: { id: 20, name: "Paciente Teste", registration_number: "9001" },
      surgeon: {
        id: 10,
        display_name: "Dra. Ana",
        professional_registration_number: "CRM-BA 1234",
        department: "Cirurgia Geral",
      },
      auxiliary_user: null,
      auxiliary_name: "",
      resolved_auxiliary_name: "",
      procedure_start_datetime: "2026-12-14T18:00:00-03:00",
      procedure_end_datetime: "2026-12-14T19:00:00-03:00",
      notes: "",
      created_by: {
        id: 10,
        display_name: "Dra. Ana",
        professional_registration_number: "CRM-BA 1234",
        department: "Cirurgia Geral",
      },
      created_at: "2026-12-14T19:05:00-03:00",
      updated_at: "2026-12-14T19:05:00-03:00",
    });
    await db.outbox.put({
      client_uuid: "770e8400-e29b-41d4-a716-446655440002",
      status: "pending",
      createdAt: "2026-12-14T19:10:00-03:00",
      payload: {
        client_uuid: "770e8400-e29b-41d4-a716-446655440002",
        procedure_type_id: 1,
        patient_name: "Paciente Fila",
        patient_registration_number: "9002",
        procedure_start_datetime: "2026-12-14T19:00:00-03:00",
        procedure_end_datetime: "2026-12-14T19:30:00-03:00",
      },
    });
    await db.meta.put({
      key: "currentUser",
      value: {
        id: 10,
        username: "ana.silva",
        display_name: "Dra. Ana",
        professional_registration_number: "CRM-BA 1234",
        department: "Cirurgia Geral",
        is_staff: false,
      },
    });

    await clearAllLocalData(db);

    expect(await db.procedureTypes.count()).toBe(0);
    expect(await db.doctors.count()).toBe(0);
    expect(await db.recentPatients.count()).toBe(0);
    expect(await db.procedures.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    expect(await db.meta.count()).toBe(0);
  });
});
