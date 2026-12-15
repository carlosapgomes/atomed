import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiClient, getCsrfTokenFromCookie } from "../src/api/client";

function clearCookies(): void {
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0]?.trim();
    if (name) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
  }
}

describe("apiClient", () => {
  beforeEach(() => {
    clearCookies();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("obtém /api/auth/csrf antes de POST quando csrftoken está ausente e envia X-CSRFToken", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/csrf") {
        document.cookie = "csrftoken=csrf-token-123; path=/";
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          id: 1,
          username: "ana.silva",
          display_name: "Dra. Ana Silva",
          professional_registration_number: "CRM-BA 1234",
          department: "Cirurgia",
          is_staff: false,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const user = await apiClient.login({ username: "ana.silva", password: "secret" });

    expect(user.username).toBe("ana.silva");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const [csrfUrl, csrfInit] = fetchMock.mock.calls[0]!;
    expect(csrfUrl).toBe("/api/auth/csrf");
    expect(csrfInit?.credentials).toBe("include");

    const [loginUrl, loginInit] = fetchMock.mock.calls[1]!;
    expect(loginUrl).toBe("/api/auth/login");
    expect(loginInit?.method).toBe("POST");
    expect(loginInit?.credentials).toBe("include");
    const headers = new Headers(loginInit?.headers);
    expect(headers.get("X-CSRFToken")).toBe("csrf-token-123");
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("reaproveita csrftoken existente em syncProcedures e listProcedures com credentials include", async () => {
    document.cookie = "csrftoken=existing-token; path=/";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    await apiClient.syncProcedures([]);
    await apiClient.listProcedures({ start_date: "2026-12-01", end_date: "2026-12-14" });

    expect(getCsrfTokenFromCookie()).toBe("existing-token");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const [syncUrl, syncInit] = fetchMock.mock.calls[0]!;
    expect(syncUrl).toBe("/api/sync/procedures");
    expect(syncInit?.credentials).toBe("include");
    expect(new Headers(syncInit?.headers).get("X-CSRFToken")).toBe("existing-token");

    const [listUrl, listInit] = fetchMock.mock.calls[1]!;
    expect(listUrl).toBe("/api/procedures?start_date=2026-12-01&end_date=2026-12-14");
    expect(listInit?.credentials).toBe("include");
    expect(new Headers(listInit?.headers).get("X-CSRFToken")).toBeNull();
  });

  it("envia X-CSRFToken e credentials include em PUT e DELETE e codifica busca de pacientes", async () => {
    document.cookie = "csrftoken=mut-token; path=/";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/patients/search")) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/42") && input === "/api/procedures/42") {
        return new Response(JSON.stringify({ ok: true, id: 42 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    await apiClient.updateProcedure(42, {
      procedure_type_id: 1,
      patient_name: "João Teste",
      patient_registration_number: "P-42",
      procedure_start_datetime: "2026-12-14T10:00:00-03:00",
      procedure_end_datetime: "2026-12-14T11:00:00-03:00",
    });
    await apiClient.deleteProcedure(42);
    await apiClient.searchPatients("Maria Silva");

    expect(fetchMock).toHaveBeenCalledTimes(3);

    const [putUrl, putInit] = fetchMock.mock.calls[0]!;
    expect(putUrl).toBe("/api/procedures/42");
    expect(putInit?.method).toBe("PUT");
    expect(putInit?.credentials).toBe("include");
    expect(new Headers(putInit?.headers).get("X-CSRFToken")).toBe("mut-token");

    const [delUrl, delInit] = fetchMock.mock.calls[1]!;
    expect(delUrl).toBe("/api/procedures/42");
    expect(delInit?.method).toBe("DELETE");
    expect(delInit?.credentials).toBe("include");
    expect(new Headers(delInit?.headers).get("X-CSRFToken")).toBe("mut-token");

    const [searchUrl, searchInit] = fetchMock.mock.calls[2]!;
    expect(searchUrl).toBe("/api/patients/search?q=Maria+Silva");
    expect(searchInit?.credentials).toBe("include");
  });

  it("lança ApiError com status e detail quando API retorna erro JSON", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify({ detail: "Credenciais inválidas." }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
    );

    let caught: unknown;
    try {
      await apiClient.getMe();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect(caught).toMatchObject({
      name: "ApiError",
      status: 401,
      detail: "Credenciais inválidas.",
    });
  });
});
