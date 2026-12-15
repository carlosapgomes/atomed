import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../src/App";
import { atomedDb, clearAllLocalData } from "../src/db/atomedDb";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import type { BootstrapOut, UserMeOut } from "../src/types/api";
import { getTodayBahiaDate } from "../src/utils/datetime";

const doctorUser: UserMeOut = {
  id: 1,
  username: "ana.silva",
  display_name: "Dra. Ana Silva",
  professional_registration_number: "CRM-BA 1234",
  department: "Cirurgia Geral",
  is_staff: false,
  is_team_lead: false,
};

const staffUser: UserMeOut = {
  id: 2,
  username: "carlos.gestor",
  display_name: "Dr. Carlos Gestor",
  professional_registration_number: "CRM-BA 5678",
  department: "Faturamento",
  is_staff: true,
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

function makeBootstrap(user: UserMeOut): BootstrapOut {
  return {
    user,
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
        id: user.id,
        display_name: user.display_name,
        professional_registration_number: user.professional_registration_number,
        department: user.department,
      },
    ],
    recent_patients: [],
  };
}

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

describe("Exportação .xlsx no PWA (ReportExportModal)", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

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
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    await clearAllLocalData(atomedDb);
  });

  it("médico não-staff vê apenas 'Meus procedimentos', usa mês atual em America/Bahia e baixa via endpoint", async () => {
    const user = userEvent.setup();
    const expectedMonth = getTodayBahiaDate().slice(0, 7);

    const createObjectUrlMock = vi.fn(() => "blob:atomed-report-1");
    const revokeObjectUrlMock = vi.fn();
    URL.createObjectURL = createObjectUrlMock;
    URL.revokeObjectURL = revokeObjectUrlMock;

    let clickedDownloadName = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clickedDownloadName = this.download;
    });

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse(doctorUser, 200);
      }
      if (url === "/api/bootstrap") {
        return jsonResponse(makeBootstrap(doctorUser), 200);
      }
      if (url === "/api/procedures") {
        return jsonResponse([], 200);
      }
      if (url.startsWith("/api/reports/procedures.xlsx")) {
        return new Response(new Uint8Array([80, 75, 3, 4]), {
          status: 200,
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="atomed-procedimentos-${expectedMonth}.xlsx"`,
          },
        });
      }
      return jsonResponse({ ok: true }, 200);
    });

    renderApp();

    const openBtn = await screen.findByRole("button", { name: /exportar \.xlsx/i });
    await user.click(openBtn);

    const dialog = await screen.findByRole("dialog", { name: /exportar relatório/i });
    expect(dialog).toBeInTheDocument();

    const monthInput = screen.getByLabelText(/mês de referência/i) as HTMLInputElement;
    expect(monthInput.value).toBe(expectedMonth);

    expect(screen.getByLabelText(/meus procedimentos/i)).toBeChecked();
    expect(screen.queryByText(/gerencial/i)).not.toBeInTheDocument();

    const downloadBtn = screen.getByRole("button", { name: /baixar \.xlsx/i });
    expect(downloadBtn).toBeEnabled();
    await user.click(downloadBtn);

    await waitFor(() => {
      expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
    });

    const reportCall = fetchMock.mock.calls.find(([input]) => {
      const url = typeof input === "string" ? input : input.toString();
      return url.startsWith("/api/reports/procedures.xlsx");
    });
    expect(reportCall).toBeDefined();
    expect(reportCall?.[0]).toBe(
      `/api/reports/procedures.xlsx?month=${expectedMonth}&scope=mine`,
    );
    expect(reportCall?.[1]?.credentials).toBe("include");
    expect(clickedDownloadName).toBe(`atomed-procedimentos-${expectedMonth}.xlsx`);
    expect(revokeObjectUrlMock).toHaveBeenCalledWith("blob:atomed-report-1");
  });

  it("usuário staff pode selecionar escopo 'Gerencial (toda a equipe)' e outro mês", async () => {
    const user = userEvent.setup();
    URL.createObjectURL = vi.fn(() => "blob:atomed-report-2");
    URL.revokeObjectURL = vi.fn();
    let clickedDownloadName = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clickedDownloadName = this.download;
    });

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse(staffUser, 200);
      }
      if (url === "/api/bootstrap") {
        return jsonResponse(makeBootstrap(staffUser), 200);
      }
      if (url === "/api/procedures") {
        return jsonResponse([], 200);
      }
      if (url.startsWith("/api/reports/procedures.xlsx")) {
        return new Response(new Uint8Array([80, 75, 3, 4]), {
          status: 200,
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": 'attachment; filename="atomed-gerencial-2026-11.xlsx"',
          },
        });
      }
      return jsonResponse({ ok: true }, 200);
    });

    renderApp();

    await user.click(await screen.findByRole("button", { name: /exportar \.xlsx/i }));

    const monthInput = await screen.findByLabelText(/mês de referência/i);
    await user.clear(monthInput);
    await user.type(monthInput, "2026-11");

    const allScopeRadio = screen.getByLabelText(/gerencial \(toda a equipe\)/i);
    await user.click(allScopeRadio);
    expect(allScopeRadio).toBeChecked();

    await user.click(screen.getByRole("button", { name: /baixar \.xlsx/i }));

    await waitFor(() => {
      expect(clickedDownloadName).toBe("atomed-gerencial-2026-11.xlsx");
    });

    const reportCall = fetchMock.mock.calls.find(([input]) => {
      const url = typeof input === "string" ? input : input.toString();
      return url.startsWith("/api/reports/procedures.xlsx");
    });
    expect(reportCall?.[0]).toBe("/api/reports/procedures.xlsx?month=2026-11&scope=all");
  });

  it("bloqueia download com aviso explícito quando offline", async () => {
    const user = userEvent.setup();
    await atomedDb.meta.put({ key: "currentUser", value: doctorUser });
    await atomedDb.procedureTypes.bulkPut(makeBootstrap(doctorUser).procedure_types);
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: false,
    });

    const fetchMock = vi.spyOn(globalThis, "fetch");

    renderApp();

    const openBtn = await screen.findByRole("button", { name: /exportar \.xlsx/i });
    await user.click(openBtn);

    expect(
      await screen.findByText(/conexão com a internet/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /baixar \.xlsx/i })).toBeDisabled();
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).includes("/api/reports/")),
    ).toBe(false);
  });

  it("exibe erro amigável se a API retornar falha na exportação", async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse(doctorUser, 200);
      }
      if (url === "/api/bootstrap") {
        return jsonResponse(makeBootstrap(doctorUser), 200);
      }
      if (url === "/api/procedures") {
        return jsonResponse([], 200);
      }
      if (url.startsWith("/api/reports/procedures.xlsx")) {
        return jsonResponse({ detail: "Sem permissão para exportar." }, 403);
      }
      return jsonResponse({ ok: true }, 200);
    });

    renderApp();

    await user.click(await screen.findByRole("button", { name: /exportar \.xlsx/i }));
    await user.click(await screen.findByRole("button", { name: /baixar \.xlsx/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Sem permissão para exportar.",
    );
  });

  it("chefe da equipe (is_team_lead=true, is_staff=false) vê opção 'Gerencial (toda a equipe)' e baixa com scope=all", async () => {
    const user = userEvent.setup();
    const expectedMonth = getTodayBahiaDate().slice(0, 7);
    URL.createObjectURL = vi.fn(() => "blob:atomed-report-lead");
    URL.revokeObjectURL = vi.fn();
    let clickedDownloadName = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clickedDownloadName = this.download;
    });

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse(teamLeadUser, 200);
      }
      if (url === "/api/bootstrap") {
        return jsonResponse(makeBootstrap(teamLeadUser), 200);
      }
      if (url === "/api/procedures") {
        return jsonResponse([], 200);
      }
      if (url.startsWith("/api/reports/procedures.xlsx")) {
        return new Response(new Uint8Array([80, 75, 3, 4]), {
          status: 200,
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="atomed-gerencial-${expectedMonth}.xlsx"`,
          },
        });
      }
      return jsonResponse({ ok: true }, 200);
    });

    renderApp();

    await user.click(await screen.findByRole("button", { name: /exportar \.xlsx/i }));

    const allScopeRadio = await screen.findByLabelText(/gerencial \(toda a equipe\)/i);
    await user.click(allScopeRadio);
    expect(allScopeRadio).toBeChecked();

    await user.click(screen.getByRole("button", { name: /baixar \.xlsx/i }));

    await waitFor(() => {
      expect(clickedDownloadName).toBe(`atomed-gerencial-${expectedMonth}.xlsx`);
    });

    const reportCall = fetchMock.mock.calls.find(([input]) => {
      const url = typeof input === "string" ? input : input.toString();
      return url.startsWith("/api/reports/procedures.xlsx");
    });
    expect(reportCall?.[0]).toBe(
      `/api/reports/procedures.xlsx?month=${expectedMonth}&scope=all`,
    );
  });
});
