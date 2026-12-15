import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../src/App";
import { atomedDb, clearAllLocalData } from "../src/db/atomedDb";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import type {
  BootstrapOut,
  DoctorOut,
  PatientOut,
  ProcedureOut,
  ProcedureTypeOut,
  UserMeOut,
} from "../src/types/api";

const loggedUser: UserMeOut = {
  id: 1,
  username: "ana.silva",
  display_name: "Dra. Ana Silva",
  professional_registration_number: "CRM-BA 1234",
  department: "Cirurgia Geral",
  is_staff: false,
};

const doctorBruno: DoctorOut = {
  id: 2,
  display_name: "Dr. Bruno Costa",
  professional_registration_number: "CRM-BA 5678",
  department: "Cirurgia Geral",
};

const procedureTypes: ProcedureTypeOut[] = [
  {
    id: 10,
    name: "Apendicectomia Videolaparoscópica",
    short_name: "Apendicectomia VLP",
    code: "31003079",
    description: "",
  },
  {
    id: 11,
    name: "Colecistectomia Convencional",
    short_name: "Colecistectomia",
    code: "31005128",
    description: "",
  },
];

const recentPatients: PatientOut[] = [
  {
    id: 20,
    name: "Maria Oliveira",
    registration_number: "PRONT-200",
  },
];

const sampleBootstrap: BootstrapOut = {
  user: loggedUser,
  procedure_types: procedureTypes,
  doctors: [
    {
      id: loggedUser.id,
      display_name: loggedUser.display_name,
      professional_registration_number: loggedUser.professional_registration_number,
      department: loggedUser.department,
    },
    doctorBruno,
  ],
  recent_patients: recentPatients,
};

const sampleSyncedProcedure: ProcedureOut = {
  id: 77,
  client_uuid: "77777777-7777-4777-8777-777777777777",
  procedure_type: procedureTypes[1]!,
  patient: {
    id: 21,
    name: "Carlos Retroativo",
    registration_number: "PRONT-077",
  },
  surgeon: {
    id: loggedUser.id,
    display_name: loggedUser.display_name,
    professional_registration_number: loggedUser.professional_registration_number,
    department: loggedUser.department,
  },
  auxiliary_user: null,
  auxiliary_name: "Dr. Convidado",
  resolved_auxiliary_name: "Dr. Convidado",
  procedure_start_datetime: "2026-10-05T08:00:00-03:00",
  procedure_end_datetime: "2026-10-05T09:30:00-03:00",
  notes: "Sem intercorrências",
  created_by: {
    id: loggedUser.id,
    display_name: loggedUser.display_name,
    professional_registration_number: loggedUser.professional_registration_number,
    department: loggedUser.department,
  },
  created_at: "2026-10-05T10:00:00-03:00",
  updated_at: "2026-10-05T10:00:00-03:00",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function setOnlineStatus(online: boolean): void {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: online,
  });
}

async function seedLocalAuthenticatedState(): Promise<void> {
  await atomedDb.meta.put({ key: "currentUser", value: loggedUser });
  await atomedDb.procedureTypes.bulkPut(procedureTypes);
  await atomedDb.doctors.bulkPut(sampleBootstrap.doctors);
  await atomedDb.recentPatients.bulkPut(recentPatients);
}

function renderApp() {
  return render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

describe("UI Clínica Mobile-First (R1, R3, R4, R5)", () => {
  beforeEach(async () => {
    await clearAllLocalData(atomedDb);
    document.cookie = "csrftoken=csrf-test-token; path=/";
    setOnlineStatus(true);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearAllLocalData(atomedDb);
  });

  it("R1 & R3: lança procedimento offline com busca de tipo, autocomplete local de paciente, auxiliar híbrido, validação end > start e zero campos monetários", async () => {
    const user = userEvent.setup();
    setOnlineStatus(false);
    await seedLocalAuthenticatedState();

    renderApp();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /novo procedimento/i })).toBeInTheDocument();
    });

    // R1: status offline, toggle de tema e botão manual desabilitado offline
    expect(screen.getByRole("status")).toHaveTextContent(/offline/i);
    expect(screen.getByRole("button", { name: /sincronizar agora/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /ativar modo escuro/i })).toBeInTheDocument();

    // Zero campos monetários
    expect(screen.queryByText(/r\$/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/valor|reembolso|honorário/i)).not.toBeInTheDocument();

    // R3: busca local em procedureTypes por code / short_name
    const typeInput = screen.getByLabelText(/tipo de procedimento/i);
    await user.click(typeInput);
    await user.type(typeInput, "31003079");
    const typeListbox = screen.getByRole("listbox", { name: /tipos de procedimento/i });
    await user.click(within(typeListbox).getByRole("option", { name: /apendicectomia/i }));

    // R3: autocomplete local em recentPatients
    const patientNameInput = screen.getByLabelText(/nome do paciente/i);
    await user.type(patientNameInput, "Maria");
    const patientListbox = await screen.findByRole("listbox", {
      name: /sugestões de pacientes/i,
    });
    await user.click(within(patientListbox).getByRole("option", { name: /maria oliveira/i }));

    expect(patientNameInput).toHaveValue("Maria Oliveira");
    expect(screen.getByLabelText(/prontuário/i)).toHaveValue("PRONT-200");

    // R3: cirurgião default = usuário logado, alterando para outro médico e usando auxiliar texto livre
    const surgeonSelect = screen.getByLabelText(/cirurgião executante/i);
    expect(surgeonSelect).toHaveValue(String(loggedUser.id));
    await user.selectOptions(surgeonSelect, String(doctorBruno.id));

    await user.click(screen.getByRole("button", { name: /texto livre/i }));
    await user.type(screen.getByLabelText(/auxiliar \(texto livre\)/i), "Dr. Residente Plantão");

    // R2/R3: validação end <= start bloqueia envio
    fireEvent.change(screen.getByLabelText(/data de início/i), {
      target: { value: "2026-12-14" },
    });
    fireEvent.change(screen.getByLabelText(/hora de início/i), {
      target: { value: "14:00" },
    });
    fireEvent.change(screen.getByLabelText(/data de término/i), {
      target: { value: "2026-12-14" },
    });
    fireEvent.change(screen.getByLabelText(/hora de término/i), {
      target: { value: "13:30" },
    });

    await user.click(screen.getByRole("button", { name: /salvar procedimento/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/posterior ao início/i);
    expect(await atomedDb.outbox.count()).toBe(0);

    // Corrige horário e salva no Outbox
    fireEvent.change(screen.getByLabelText(/hora de término/i), {
      target: { value: "15:15" },
    });
    await user.type(screen.getByLabelText(/observações/i), "Via videolaparoscópica");
    await user.click(screen.getByRole("button", { name: /salvar procedimento/i }));

    await waitFor(async () => {
      expect(await atomedDb.outbox.count()).toBe(1);
    });

    const outboxItems = await atomedDb.outbox.toArray();
    expect(outboxItems[0]?.client_uuid).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(outboxItems[0]?.payload).toMatchObject({
      procedure_type_id: 10,
      patient_name: "Maria Oliveira",
      patient_registration_number: "PRONT-200",
      surgeon_id: doctorBruno.id,
      auxiliary_user_id: null,
      auxiliary_name: "Dr. Residente Plantão",
      procedure_start_datetime: "2026-12-14T14:00:00-03:00",
      procedure_end_datetime: "2026-12-14T15:15:00-03:00",
      notes: "Via videolaparoscópica",
    });

    // Item aparece imediatamente na lista unificada com badge "Pendente offline"
    const listSection = screen.getByRole("region", { name: /procedimentos registrados/i });
    expect(within(listSection).getByText("Maria Oliveira")).toBeInTheDocument();
    expect(within(listSection).getByText("Pendente offline")).toBeInTheDocument();
  });

  it("R3: complementa autocomplete de pacientes com GET /api/patients/search quando online", async () => {
    const user = userEvent.setup();
    await seedLocalAuthenticatedState();

    const searchSpy = vi.fn();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse(loggedUser, 200);
      }
      if (url === "/api/bootstrap") {
        return jsonResponse(sampleBootstrap, 200);
      }
      if (url === "/api/procedures") {
        return jsonResponse([], 200);
      }
      if (url.startsWith("/api/patients/search")) {
        searchSpy(url);
        return jsonResponse(
          [{ id: 90, name: "João Remoto", registration_number: "PRONT-990" }],
          200,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    renderApp();
    const patientInput = await screen.findByLabelText(/nome do paciente/i);
    await user.type(patientInput, "João");

    const suggestionOption = await screen.findByRole("option", { name: /joão remoto/i });
    expect(searchSpy).toHaveBeenCalledWith("/api/patients/search?q=Jo%C3%A3o");
    await user.click(suggestionOption);

    expect(patientInput).toHaveValue("João Remoto");
    expect(screen.getByLabelText(/prontuário/i)).toHaveValue("PRONT-990");
  });

  it("R4 & R5: exibe lista unificada (pendente, erro e sincronizado), filtra por período e corrige/exclui no Outbox e online via PUT/DELETE", async () => {
    const user = userEvent.setup();
    const errorUuid = "88888888-8888-4888-8888-888888888888";

    await seedLocalAuthenticatedState();
    await atomedDb.procedures.put(sampleSyncedProcedure);
    await atomedDb.outbox.put({
      client_uuid: errorUuid,
      status: "error",
      errorMessage: "Tipo de procedimento inativo.",
      createdAt: "2026-12-14T18:00:00-03:00",
      payload: {
        client_uuid: errorUuid,
        procedure_type_id: 10,
        patient_name: "Paciente Com Erro",
        patient_registration_number: "PRONT-ERR",
        surgeon_id: loggedUser.id,
        auxiliary_user_id: doctorBruno.id,
        auxiliary_name: "",
        procedure_start_datetime: "2026-12-14T16:00:00-03:00",
        procedure_end_datetime: "2026-12-14T17:00:00-03:00",
        notes: "",
      },
    });

    const putPayloads: string[] = [];
    const deletedIds: number[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse(loggedUser, 200);
      }
      if (url === "/api/bootstrap") {
        return jsonResponse(sampleBootstrap, 200);
      }
      if (url === "/api/procedures") {
        return jsonResponse([sampleSyncedProcedure], 200);
      }
      if (url === "/api/sync/procedures") {
        const body = init?.body ? (JSON.parse(String(init.body)) as Array<{ client_uuid: string }>) : [];
        return jsonResponse(
          body.map((item, index) => ({
            client_uuid: item.client_uuid,
            status: "synced",
            id: 88 + index,
          })),
        );
      }
      if (url === `/api/procedures/${sampleSyncedProcedure.id}` && init?.method === "PUT") {
        putPayloads.push(String(init.body ?? ""));
        return jsonResponse({
          ...sampleSyncedProcedure,
          notes: "Editado retroativamente",
          updated_at: "2026-12-14T21:00:00-03:00",
        });
      }
      if (url === `/api/procedures/${sampleSyncedProcedure.id}` && init?.method === "DELETE") {
        deletedIds.push(sampleSyncedProcedure.id);
        return jsonResponse({ ok: true });
      }
      return jsonResponse({ ok: true }, 200);
    });

    renderApp();

    const listSection = await screen.findByRole("region", { name: /procedimentos registrados/i });
    await waitFor(() => {
      expect(within(listSection).getByText("Paciente Com Erro")).toBeInTheDocument();
      expect(within(listSection).getByText("Carlos Retroativo")).toBeInTheDocument();
    });

    // R4: badges distintos e mensagem de erro visível
    expect(within(listSection).getByText("Erro")).toBeInTheDocument();
    expect(within(listSection).getByText("Tipo de procedimento inativo.")).toBeInTheDocument();
    expect(within(listSection).getByText("Sincronizado")).toBeInTheDocument();

    // R4: filtro de período isola procedimento retroativo de outubro
    fireEvent.change(within(listSection).getByLabelText(/data inicial/i), {
      target: { value: "2026-10-01" },
    });
    fireEvent.change(within(listSection).getByLabelText(/data final/i), {
      target: { value: "2026-10-31" },
    });

    expect(within(listSection).getByText("Carlos Retroativo")).toBeInTheDocument();
    expect(within(listSection).queryByText("Paciente Com Erro")).not.toBeInTheDocument();

    // Limpa filtros
    await user.click(within(listSection).getByRole("button", { name: /limpar filtros/i }));
    expect(within(listSection).getByText("Paciente Com Erro")).toBeInTheDocument();

    // R5: corrigir item com erro no Outbox offline retorna status para pending e permite exclusão local
    setOnlineStatus(false);
    fireEvent(window, new Event("offline"));

    const errorCard = within(listSection).getByText("Paciente Com Erro").closest("li")!;
    await user.click(within(errorCard).getByRole("button", { name: /editar/i }));

    expect(screen.getByRole("heading", { name: /corrigir lançamento offline/i })).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/nome do paciente/i));
    await user.type(screen.getByLabelText(/nome do paciente/i), "Paciente Corrigido");
    await user.click(screen.getByRole("button", { name: /salvar alterações/i }));

    await waitFor(async () => {
      const updatedOutbox = await atomedDb.outbox.get(errorUuid);
      expect(updatedOutbox?.status).toBe("pending");
      expect(updatedOutbox?.errorMessage).toBeUndefined();
      expect(updatedOutbox?.payload.patient_name).toBe("Paciente Corrigido");
    });
    expect(within(listSection).getByText("Pendente offline")).toBeInTheDocument();

    // R5: excluir item do Outbox localmente
    const correctedCard = within(listSection).getByText("Paciente Corrigido").closest("li")!;
    await user.click(within(correctedCard).getByRole("button", { name: /excluir/i }));
    await user.click(within(correctedCard).getByRole("button", { name: /confirmar exclusão/i }));

    await waitFor(async () => {
      expect(await atomedDb.outbox.count()).toBe(0);
    });

    // R5: editar e excluir procedimento sincronizado retroativamente quando online (PUT/DELETE /api/procedures/77)
    setOnlineStatus(true);
    fireEvent(window, new Event("online"));

    const syncedCard = within(listSection).getByText("Carlos Retroativo").closest("li")!;
    await waitFor(() => {
      expect(within(syncedCard).getByRole("button", { name: /editar/i })).toBeEnabled();
    });
    await user.click(within(syncedCard).getByRole("button", { name: /editar/i }));

    expect(screen.getByRole("heading", { name: /editar procedimento sincronizado/i })).toBeInTheDocument();
    const notesInput = screen.getByLabelText(/observações/i);
    await user.clear(notesInput);
    await user.type(notesInput, "Editado retroativamente");
    await user.click(screen.getByRole("button", { name: /atualizar procedimento/i }));

    await waitFor(() => {
      expect(putPayloads).toHaveLength(1);
      expect(within(listSection).getByText("Editado retroativamente")).toBeInTheDocument();
    });

    const updatedSyncedCard = within(listSection).getByText("Carlos Retroativo").closest("li")!;
    await user.click(within(updatedSyncedCard).getByRole("button", { name: /excluir/i }));
    await user.click(within(updatedSyncedCard).getByRole("button", { name: /confirmar exclusão/i }));

    await waitFor(async () => {
      expect(deletedIds).toEqual([sampleSyncedProcedure.id]);
      expect(await atomedDb.procedures.count()).toBe(0);
    });
  });
});
