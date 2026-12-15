import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../src/App";
import { atomedDb, clearAllLocalData } from "../src/db/atomedDb";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import type { BootstrapOut, UserMeOut } from "../src/types/api";

const sampleUser: UserMeOut = {
  id: 1,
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
      name: "Apendicectomia",
      short_name: "Apendicectomia",
      code: "31003079",
      description: "",
    },
  ],
  doctors: [
    {
      id: 1,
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderApp() {
  return render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

describe("AuthContext, LoginView, ReloginModal e LogoutConfirmDialog", () => {
  beforeEach(async () => {
    await clearAllLocalData(atomedDb);
    document.cookie = "csrftoken=csrf-test-token; path=/";
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearAllLocalData(atomedDb);
  });

  it("R1: autentica com 200, salva usuário no meta, dispara refreshBootstrap e não exibe troca de senha", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse({ detail: "Unauthorized" }, 401);
      }
      if (url === "/api/auth/login") {
        return jsonResponse(sampleUser, 200);
      }
      if (url === "/api/bootstrap") {
        return jsonResponse(sampleBootstrap, 200);
      }
      if (url === "/api/procedures") {
        return jsonResponse([], 200);
      }
      return jsonResponse({ ok: true }, 200);
    });

    renderApp();

    const usernameInput = await screen.findByLabelText(/usuário ou cpf/i);
    const passwordInput = screen.getByLabelText(/senha/i);

    expect(screen.queryByText(/esqueci minha senha/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/alterar senha/i)).not.toBeInTheDocument();

    await user.type(usernameInput, "ana.silva");
    await user.type(passwordInput, "SenhaForte123");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

    await waitFor(async () => {
      expect(
        screen.getByRole("heading", { name: /sessão ativa — dra\. ana silva/i }),
      ).toBeInTheDocument();
      expect(screen.getByText(/1 tipos ativos/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /sincronizar agora/i })).toBeEnabled();
    });

    const savedUser = await atomedDb.meta.get("currentUser");
    expect(savedUser?.value).toEqual(sampleUser);
    expect(await atomedDb.procedureTypes.count()).toBe(1);
    expect(await atomedDb.recentPatients.count()).toBe(1);
  });

  it("R1: exibe erro genérico para 401 e aviso específico de AD indisponível para 503", async () => {
    const user = userEvent.setup();
    let nextStatus = 401;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse({ detail: "Unauthorized" }, 401);
      }
      if (url === "/api/auth/login") {
        if (nextStatus === 503) {
          return jsonResponse(
            { detail: "Serviço de autenticação temporariamente indisponível." },
            503,
          );
        }
        return jsonResponse({ detail: "Credenciais inválidas." }, 401);
      }
      return jsonResponse({ ok: true }, 200);
    });

    renderApp();

    await user.type(await screen.findByLabelText(/usuário ou cpf/i), "ana.silva");
    await user.type(screen.getByLabelText(/senha/i), "errada");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/usuário ou senha inválidos/i);
    });
    expect(screen.getByRole("alert")).not.toHaveTextContent(/active directory/i);

    nextStatus = 503;
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/temporariamente indisponível/i);
    });
    expect(screen.getByRole("alert")).not.toHaveTextContent(/senha inválid/i);
  });

  it("R2: mantém médico autenticado offline com currentUser em cache quando /api/auth/me falha por rede", async () => {
    await atomedDb.meta.put({ key: "currentUser", value: sampleUser });
    await atomedDb.outbox.put({
      client_uuid: "22222222-2222-4222-8222-222222222222",
      status: "pending",
      createdAt: "2026-12-14T20:00:00-03:00",
      payload: {
        client_uuid: "22222222-2222-4222-8222-222222222222",
        procedure_type_id: 1,
        patient_name: "Paciente Offline",
        patient_registration_number: "PRONT-OFF",
        procedure_start_datetime: "2026-12-14T19:00:00-03:00",
        procedure_end_datetime: "2026-12-14T20:00:00-03:00",
      },
    });

    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    renderApp();

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /sessão ativa — dra\. ana silva/i }),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /^entrar$/i })).not.toBeInTheDocument();
    expect(screen.getByText(/1 pendente offline/i)).toBeInTheDocument();
    expect(await atomedDb.outbox.count()).toBe(1);
  });

  it("R2: solicita re-login em 401 preservando Outbox e retoma sync automaticamente após reautenticar", async () => {
    const clientUuid = "33333333-3333-4333-8333-333333333333";
    await atomedDb.meta.put({ key: "currentUser", value: sampleUser });
    await atomedDb.outbox.put({
      client_uuid: clientUuid,
      status: "pending",
      createdAt: "2026-12-14T20:00:00-03:00",
      payload: {
        client_uuid: clientUuid,
        procedure_type_id: 1,
        patient_name: "Paciente Preso",
        patient_registration_number: "PRONT-401",
        procedure_start_datetime: "2026-12-14T19:00:00-03:00",
        procedure_end_datetime: "2026-12-14T20:00:00-03:00",
      },
    });

    let authenticated = false;
    const syncCalls: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return authenticated
          ? jsonResponse(sampleUser, 200)
          : jsonResponse({ detail: "Unauthorized" }, 401);
      }
      if (url === "/api/auth/login") {
        authenticated = true;
        return jsonResponse(sampleUser, 200);
      }
      if (url === "/api/bootstrap") {
        return jsonResponse(sampleBootstrap, 200);
      }
      if (url === "/api/procedures") {
        return jsonResponse([], 200);
      }
      if (url === "/api/sync/procedures") {
        syncCalls.push(String(init?.body ?? ""));
        return jsonResponse([{ client_uuid: clientUuid, status: "synced", id: 99 }]);
      }
      return jsonResponse({ ok: true }, 200);
    });

    const user = userEvent.setup();
    renderApp();

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: /sessão expirada/i })).toBeInTheDocument();
    });
    expect(await atomedDb.outbox.count()).toBe(1);

    await user.type(screen.getByLabelText(/senha/i), "MinhaSenha");
    await user.click(screen.getByRole("button", { name: /reautenticar/i }));

    await waitFor(async () => {
      expect(screen.queryByRole("dialog", { name: /sessão expirada/i })).not.toBeInTheDocument();
      expect(await atomedDb.outbox.count()).toBe(0);
    });
    expect(syncCalls).toHaveLength(1);
  });

  it("R3: logout exibe confirmação com quantidade de pendências e limpa todo IndexedDB ao confirmar", async () => {
    const user = userEvent.setup();
    await atomedDb.meta.put({ key: "currentUser", value: sampleUser });
    await atomedDb.procedureTypes.put(sampleBootstrap.procedure_types[0]!);
    await atomedDb.recentPatients.put(sampleBootstrap.recent_patients[0]!);
    await atomedDb.outbox.bulkPut([
      {
        client_uuid: "44444444-4444-4444-8444-444444444444",
        status: "pending",
        createdAt: "2026-12-14T20:00:00-03:00",
        payload: {
          client_uuid: "44444444-4444-4444-8444-444444444444",
          procedure_type_id: 1,
          patient_name: "Pendente 1",
          patient_registration_number: "P-1",
          procedure_start_datetime: "2026-12-14T18:00:00-03:00",
          procedure_end_datetime: "2026-12-14T19:00:00-03:00",
        },
      },
      {
        client_uuid: "55555555-5555-4555-8555-555555555555",
        status: "error",
        errorMessage: "Erro qualquer",
        createdAt: "2026-12-14T20:05:00-03:00",
        payload: {
          client_uuid: "55555555-5555-4555-8555-555555555555",
          procedure_type_id: 1,
          patient_name: "Pendente 2",
          patient_registration_number: "P-2",
          procedure_start_datetime: "2026-12-14T19:10:00-03:00",
          procedure_end_datetime: "2026-12-14T20:00:00-03:00",
        },
      },
    ]);

    const logoutMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse(sampleUser, 200);
      }
      if (url === "/api/bootstrap") {
        return jsonResponse(sampleBootstrap, 200);
      }
      if (url === "/api/procedures") {
        return jsonResponse([], 200);
      }
      if (url === "/api/sync/procedures") {
        return jsonResponse([], 200);
      }
      if (url === "/api/auth/logout") {
        return jsonResponse({ ok: true }, 200);
      }
      return jsonResponse({ ok: true }, 200);
    });

    renderApp();

    const logoutButton = await screen.findByRole("button", { name: /^sair$/i });
    await user.click(logoutButton);

    const dialog = await screen.findByRole("dialog", { name: /confirmar saída/i });
    expect(dialog).toHaveTextContent(/2 lançamentos pendentes não sincronizados/i);

    await user.click(screen.getByRole("button", { name: /cancelar/i }));
    expect(screen.queryByRole("dialog", { name: /confirmar saída/i })).not.toBeInTheDocument();
    expect(await atomedDb.outbox.count()).toBe(2);

    await user.click(screen.getByRole("button", { name: /^sair$/i }));
    await user.click(await screen.findByRole("button", { name: /sair e apagar dados locais/i }));

    await waitFor(async () => {
      expect(await screen.findByRole("button", { name: /^entrar$/i })).toBeInTheDocument();
      expect(await atomedDb.outbox.count()).toBe(0);
      expect(await atomedDb.procedureTypes.count()).toBe(0);
      expect(await atomedDb.recentPatients.count()).toBe(0);
      expect(await atomedDb.meta.count()).toBe(0);
    });

    expect(logoutMock).toHaveBeenCalledWith(
      "/api/auth/logout",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
