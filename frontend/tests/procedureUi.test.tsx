import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
import { getTodayBahiaDate } from "../src/utils/datetime";

const loggedUser: UserMeOut = {
  id: 1,
  username: "ana.silva",
  display_name: "Dra. Ana Silva",
  professional_registration_number: "CRM-BA 1234",
  department: "Cirurgia Geral",
  is_staff: false,
  is_team_lead: false,
};

const teamLeadUser: UserMeOut = {
  id: 3,
  username: "marina.chefe",
  display_name: "Dra. Marina Chefe",
  professional_registration_number: "CRM-BA 9012",
  department: "Cirurgia Geral",
  is_staff: false,
  is_team_lead: true,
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

async function seedLocalAuthenticatedState(user: UserMeOut = loggedUser): Promise<void> {
  await atomedDb.meta.put({ key: "currentUser", value: user });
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

    // Item aparece imediatamente na lista da aba Lançar com badge "Pendente offline"
    const listSection = screen.getByRole("region", { name: /procedimentos/i });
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

    const listSection = await screen.findByRole("region", { name: /procedimentos/i });
    await waitFor(() => {
      expect(within(listSection).getByText("Paciente Com Erro")).toBeInTheDocument();
    });
    // Procedimento retroativo de outubro fica oculto na aba Lançar (somente Outbox + hoje)
    expect(within(listSection).queryByText("Carlos Retroativo")).not.toBeInTheDocument();

    // R4: badges distintos e mensagem de erro visível
    expect(within(listSection).getByText("Erro")).toBeInTheDocument();
    expect(within(listSection).getByText("Tipo de procedimento inativo.")).toBeInTheDocument();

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

    // Navega para aba Histórico para filtrar outubro, editar e excluir procedimento sincronizado
    setOnlineStatus(true);
    fireEvent(window, new Event("online"));

    await user.click(screen.getByRole("tab", { name: /histórico/i }));
    const historySection = await screen.findByRole("region", { name: /histórico/i });

    fireEvent.change(within(historySection).getByLabelText(/data inicial/i), {
      target: { value: "2026-10-01" },
    });
    fireEvent.change(within(historySection).getByLabelText(/data final/i), {
      target: { value: "2026-10-31" },
    });

    expect(within(historySection).getByText("Carlos Retroativo")).toBeInTheDocument();
    expect(within(historySection).getByText("Sincronizado")).toBeInTheDocument();

    const syncedCard = within(historySection).getByText("Carlos Retroativo").closest("li")!;
    await waitFor(() => {
      expect(within(syncedCard).getByRole("button", { name: /editar/i })).toBeEnabled();
    });
    await user.click(within(syncedCard).getByRole("button", { name: /editar/i }));

    // Ao editar a partir do Histórico, abre a aba Lançar com o formulário preenchido
    expect(screen.getByRole("tab", { name: /lançar/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: /editar procedimento sincronizado/i })).toBeInTheDocument();
    const notesInput = screen.getByLabelText(/observações/i);
    await user.clear(notesInput);
    await user.type(notesInput, "Editado retroativamente");
    await user.click(screen.getByRole("button", { name: /atualizar procedimento/i }));

    // Retorna para a aba Histórico após salvar edição iniciada no Histórico
    await waitFor(() => {
      expect(putPayloads).toHaveLength(1);
      expect(screen.getByRole("tab", { name: /histórico/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    const refreshedHistory = await screen.findByRole("region", { name: /histórico/i });
    fireEvent.change(within(refreshedHistory).getByLabelText(/data inicial/i), {
      target: { value: "2026-10-01" },
    });
    fireEvent.change(within(refreshedHistory).getByLabelText(/data final/i), {
      target: { value: "2026-10-31" },
    });
    expect(within(refreshedHistory).getByText("Editado retroativamente")).toBeInTheDocument();

    const updatedSyncedCard = within(refreshedHistory)
      .getByText("Carlos Retroativo")
      .closest("li")!;
    await user.click(within(updatedSyncedCard).getByRole("button", { name: /excluir/i }));
    await user.click(within(updatedSyncedCard).getByRole("button", { name: /confirmar exclusão/i }));

    await waitFor(async () => {
      expect(deletedIds).toEqual([sampleSyncedProcedure.id]);
      expect(await atomedDb.procedures.count()).toBe(0);
    });
  });

  it("R2 & R3: aba Lançar exibe Outbox + procedimentos de hoje, oculta antigos e abre Histórico pelo atalho", async () => {
    const user = userEvent.setup();
    const todayDate = getTodayBahiaDate();
    setOnlineStatus(false);
    await seedLocalAuthenticatedState();

    const todayProcedure: ProcedureOut = {
      ...sampleSyncedProcedure,
      id: 101,
      client_uuid: "10111111-1111-4111-8111-111111111101",
      patient: { id: 101, name: "Paciente De Hoje", registration_number: "PRONT-HOJE" },
      procedure_start_datetime: `${todayDate}T09:00:00-03:00`,
      procedure_end_datetime: `${todayDate}T10:00:00-03:00`,
    };
    const oldProcedure: ProcedureOut = {
      ...sampleSyncedProcedure,
      id: 102,
      client_uuid: "10222222-2222-4222-8222-222222222102",
      patient: { id: 102, name: "Paciente Mês Anterior", registration_number: "PRONT-ANT" },
      procedure_start_datetime: "2026-09-15T09:00:00-03:00",
      procedure_end_datetime: "2026-09-15T10:00:00-03:00",
    };

    await atomedDb.procedures.bulkPut([todayProcedure, oldProcedure]);
    await atomedDb.outbox.put({
      client_uuid: "10333333-3333-4333-8333-333333333103",
      status: "pending",
      createdAt: `${todayDate}T11:00:00-03:00`,
      payload: {
        client_uuid: "10333333-3333-4333-8333-333333333103",
        procedure_type_id: 10,
        patient_name: "Paciente Outbox Pendente",
        patient_registration_number: "PRONT-OUT",
        surgeon_id: loggedUser.id,
        procedure_start_datetime: `${todayDate}T11:00:00-03:00`,
        procedure_end_datetime: `${todayDate}T12:00:00-03:00`,
      },
    });

    renderApp();

    const launchTab = await screen.findByRole("tab", { name: /lançar/i });
    const historyTab = screen.getByRole("tab", { name: /histórico/i });
    expect(launchTab).toHaveAttribute("aria-selected", "true");
    expect(historyTab).toHaveAttribute("aria-selected", "false");

    const launchList = screen.getByRole("region", { name: /procedimentos/i });
    await waitFor(() => {
      expect(within(launchList).getByText("Paciente Outbox Pendente")).toBeInTheDocument();
      expect(within(launchList).getByText("Paciente De Hoje")).toBeInTheDocument();
    });
    expect(within(launchList).queryByText("Paciente Mês Anterior")).not.toBeInTheDocument();

    // Atalho "Ver histórico completo" abre a aba Histórico
    await user.click(within(launchList).getByRole("button", { name: /ver histórico completo/i }));
    expect(screen.getByRole("tab", { name: /histórico/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    const historySection = await screen.findByRole("region", { name: /histórico/i });
    const monthInput = within(historySection).getByLabelText(/mês/i) as HTMLInputElement;
    expect(monthInput.value).toBe(todayDate.slice(0, 7));

    fireEvent.change(monthInput, { target: { value: "2026-09" } });
    expect(within(historySection).getByText("Paciente Mês Anterior")).toBeInTheDocument();
    expect(within(historySection).queryByText("Paciente De Hoje")).not.toBeInTheDocument();
  });

  it("R4: Histórico pagina em blocos de 20 itens e exibe seletor de cirurgião apenas para is_team_lead/is_staff", async () => {
    const user = userEvent.setup();
    const todayDate = getTodayBahiaDate();
    const currentMonth = todayDate.slice(0, 7);
    setOnlineStatus(false);

    // 1) Médico comum não vê seletor de cirurgião no Histórico
    await seedLocalAuthenticatedState(loggedUser);
    renderApp();

    await user.click(await screen.findByRole("tab", { name: /histórico/i }));
    const doctorHistory = await screen.findByRole("region", { name: /histórico/i });
    expect(within(doctorHistory).queryByLabelText(/cirurgião/i)).not.toBeInTheDocument();

    // Limpa primeira montagem antes de testar o perfil de chefe da equipe
    cleanup();
    await clearAllLocalData(atomedDb);
    await seedLocalAuthenticatedState(teamLeadUser);
    await atomedDb.doctors.put({
      id: teamLeadUser.id,
      display_name: teamLeadUser.display_name,
      professional_registration_number: teamLeadUser.professional_registration_number,
      department: teamLeadUser.department,
    });

    const bulkProcedures: ProcedureOut[] = Array.from({ length: 25 }, (_, index) => {
      const seq = index + 1;
      const isBruno = seq <= 3;
      const surgeon = isBruno
        ? doctorBruno
        : {
            id: teamLeadUser.id,
            display_name: teamLeadUser.display_name,
            professional_registration_number: teamLeadUser.professional_registration_number,
            department: teamLeadUser.department,
          };
      const hour = String((seq % 12) + 7).padStart(2, "0");
      return {
        ...sampleSyncedProcedure,
        id: 200 + seq,
        client_uuid: `20000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
        patient: {
          id: 200 + seq,
          name: `Paciente Paginação ${String(seq).padStart(2, "0")}`,
          registration_number: `PRONT-P${seq}`,
        },
        surgeon,
        created_by: surgeon,
        procedure_start_datetime: `${currentMonth}-02T${hour}:00:00-03:00`,
        procedure_end_datetime: `${currentMonth}-02T${hour}:45:00-03:00`,
      };
    });

    await atomedDb.procedures.bulkPut(bulkProcedures);

    renderApp();

    await user.click(await screen.findByRole("tab", { name: /histórico/i }));

    const leadHistory = await screen.findByRole("region", { name: /histórico/i });
    await waitFor(() => {
      expect(within(leadHistory).getAllByRole("listitem")).toHaveLength(20);
    });

    const loadMoreBtn = within(leadHistory).getByRole("button", { name: /carregar mais/i });
    expect(loadMoreBtn).toHaveTextContent("5 restantes");
    await user.click(loadMoreBtn);

    expect(within(leadHistory).getAllByRole("listitem")).toHaveLength(25);
    expect(
      within(leadHistory).queryByRole("button", { name: /carregar mais/i }),
    ).not.toBeInTheDocument();

    const surgeonSelect = within(leadHistory).getByLabelText(/cirurgião/i);
    await user.selectOptions(surgeonSelect, String(doctorBruno.id));
    expect(within(leadHistory).getAllByRole("listitem")).toHaveLength(3);
  });

  it("R5: is_team_lead edita procedimento de outro médico a partir do Histórico e retorna ao Histórico ao cancelar ou salvar", async () => {
    const user = userEvent.setup();
    const todayDate = getTodayBahiaDate();
    const brunoProcedure: ProcedureOut = {
      ...sampleSyncedProcedure,
      id: 305,
      client_uuid: "30500000-0000-4000-8000-000000000305",
      patient: {
        id: 305,
        name: "Paciente do Bruno",
        registration_number: "PRONT-305",
      },
      surgeon: doctorBruno,
      created_by: doctorBruno,
      procedure_start_datetime: `${todayDate}T08:00:00-03:00`,
      procedure_end_datetime: `${todayDate}T09:00:00-03:00`,
      notes: "Nota inicial",
    };

    await seedLocalAuthenticatedState(teamLeadUser);
    await atomedDb.procedures.put(brunoProcedure);

    const putCalls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse(teamLeadUser, 200);
      }
      if (url === "/api/bootstrap") {
        return jsonResponse(
          {
            ...sampleBootstrap,
            user: teamLeadUser,
          },
          200,
        );
      }
      if (url === "/api/procedures") {
        return jsonResponse([brunoProcedure], 200);
      }
      if (url === `/api/procedures/${brunoProcedure.id}` && init?.method === "PUT") {
        putCalls.push(String(init.body ?? ""));
        return jsonResponse(
          {
            ...brunoProcedure,
            notes: "Revisado pelo chefe",
          },
          200,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    renderApp();

    await user.click(await screen.findByRole("tab", { name: /histórico/i }));
    const historySection = await screen.findByRole("region", { name: /histórico/i });
    const card = await within(historySection).findByText("Paciente do Bruno");
    const listItem = card.closest("li")!;

    await user.click(within(listItem).getByRole("button", { name: /editar/i }));
    expect(screen.getByRole("tab", { name: /lançar/i })).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("heading", { name: /editar procedimento sincronizado/i }),
    ).toBeInTheDocument();

    // Cancelar retorna para a aba Histórico
    await user.click(screen.getByRole("button", { name: /cancelar edição/i }));
    expect(screen.getByRole("tab", { name: /histórico/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    // Editar e salvar retorna para a aba Histórico com nota atualizada
    const cardAgain = (await screen.findByText("Paciente do Bruno")).closest("li")!;
    await user.click(within(cardAgain).getByRole("button", { name: /editar/i }));

    const notesInput = screen.getByLabelText(/observações/i);
    await user.clear(notesInput);
    await user.type(notesInput, "Revisado pelo chefe");
    await user.click(screen.getByRole("button", { name: /atualizar procedimento/i }));

    await waitFor(() => {
      expect(putCalls).toHaveLength(1);
      expect(screen.getByRole("tab", { name: /histórico/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(screen.getByText("Revisado pelo chefe")).toBeInTheDocument();
    });
  });
});
