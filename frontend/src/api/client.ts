import type {
  BootstrapOut,
  LoginIn,
  OkOut,
  PatientOut,
  ProcedureOut,
  ProcedureUpdateIn,
  SyncProcedureItemIn,
  SyncProcedureResultOut,
  UserMeOut,
} from "../types/api";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly data?: unknown;

  constructor(status: number, detail: string, data?: unknown) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.data = data;
  }
}

export function getCsrfTokenFromCookie(cookieString?: string): string | null {
  const source = cookieString ?? (typeof document !== "undefined" ? document.cookie : "");
  if (!source) {
    return null;
  }
  const cookies = source.split(";");
  for (const cookie of cookies) {
    const trimmed = cookie.trim();
    if (trimmed.startsWith("csrftoken=")) {
      return decodeURIComponent(trimmed.slice("csrftoken=".length));
    }
  }
  return null;
}

export async function ensureCsrfToken(): Promise<string | null> {
  const existing = getCsrfTokenFromCookie();
  if (existing) {
    return existing;
  }
  const response = await fetch("/api/auth/csrf", {
    method: "GET",
    credentials: "include",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new ApiError(response.status, "Não foi possível obter o token CSRF.");
  }
  return getCsrfTokenFromCookie();
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  skipCsrf?: boolean;
}

async function parseResponseBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return response.json();
  }
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function extractErrorDetail(data: unknown, fallback: string): string {
  if (typeof data === "object" && data !== null && "detail" in data) {
    const detail = (data as { detail?: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
  }
  if (typeof data === "string" && data.trim()) {
    return data;
  }
  return fallback;
}

/** Executa chamada HTTP autenticada por sessão com envio automático de CSRF. */
export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { body, headers: customHeaders, method = "GET", skipCsrf = false, ...rest } = options;
  const upperMethod = method.toUpperCase();
  const headers = new Headers(customHeaders);

  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  let serializedBody: BodyInit | undefined;
  if (body !== undefined) {
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    serializedBody = typeof body === "string" ? body : JSON.stringify(body);
  }

  if (MUTATING_METHODS.has(upperMethod) && !skipCsrf) {
    const csrfToken = await ensureCsrfToken();
    if (csrfToken && !headers.has("X-CSRFToken")) {
      headers.set("X-CSRFToken", csrfToken);
    }
  }

  const response = await fetch(path, {
    ...rest,
    method: upperMethod,
    credentials: "include",
    headers,
    body: serializedBody,
  });

  const data = await parseResponseBody(response);
  if (!response.ok) {
    const detail = extractErrorDetail(data, response.statusText || `Erro HTTP ${response.status}`);
    throw new ApiError(response.status, detail, data);
  }

  return data as T;
}

export interface ListProceduresParams {
  start_date?: string;
  end_date?: string;
}

export type ReportScope = "mine" | "all";

export interface ExportProceduresReportParams {
  month: string;
  scope: ReportScope;
}

export interface ExportedFileResult {
  blob: Blob;
  filename: string;
}

function extractFilenameFromDisposition(
  headerValue: string | null,
  fallback: string,
): string {
  if (!headerValue) {
    return fallback;
  }
  const utf8Match = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(headerValue);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ""));
    } catch {
      return utf8Match[1].trim().replace(/^["']|["']$/g, "");
    }
  }
  const basicMatch = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\s]+)/i.exec(headerValue);
  const candidate = (basicMatch?.[1] ?? basicMatch?.[2] ?? "").trim();
  return candidate || fallback;
}

export const apiClient = {
  getCsrf(): Promise<OkOut> {
    return apiRequest<OkOut>("/api/auth/csrf", { method: "GET", skipCsrf: true });
  },

  login(payload: LoginIn): Promise<UserMeOut> {
    return apiRequest<UserMeOut>("/api/auth/login", { method: "POST", body: payload });
  },

  logout(): Promise<OkOut> {
    return apiRequest<OkOut>("/api/auth/logout", { method: "POST" });
  },

  getMe(): Promise<UserMeOut> {
    return apiRequest<UserMeOut>("/api/auth/me", { method: "GET" });
  },

  getBootstrap(): Promise<BootstrapOut> {
    return apiRequest<BootstrapOut>("/api/bootstrap", { method: "GET" });
  },

  searchPatients(q: string): Promise<PatientOut[]> {
    const params = new URLSearchParams({ q });
    return apiRequest<PatientOut[]>(`/api/patients/search?${params.toString()}`, { method: "GET" });
  },

  listProcedures(params?: ListProceduresParams): Promise<ProcedureOut[]> {
    const query = new URLSearchParams();
    if (params?.start_date) {
      query.set("start_date", params.start_date);
    }
    if (params?.end_date) {
      query.set("end_date", params.end_date);
    }
    const suffix = query.toString();
    const path = suffix ? `/api/procedures?${suffix}` : "/api/procedures";
    return apiRequest<ProcedureOut[]>(path, { method: "GET" });
  },

  syncProcedures(items: SyncProcedureItemIn[]): Promise<SyncProcedureResultOut[]> {
    return apiRequest<SyncProcedureResultOut[]>("/api/sync/procedures", {
      method: "POST",
      body: items,
    });
  },

  updateProcedure(procedureId: number, payload: ProcedureUpdateIn): Promise<ProcedureOut> {
    return apiRequest<ProcedureOut>(`/api/procedures/${procedureId}`, {
      method: "PUT",
      body: payload,
    });
  },

  deleteProcedure(procedureId: number): Promise<OkOut> {
    return apiRequest<OkOut>(`/api/procedures/${procedureId}`, {
      method: "DELETE",
    });
  },

  async exportProceduresReport(
    params: ExportProceduresReportParams,
  ): Promise<ExportedFileResult> {
    const query = new URLSearchParams({
      month: params.month,
      scope: params.scope,
    });
    const response = await fetch(`/api/reports/procedures.xlsx?${query.toString()}`, {
      method: "GET",
      credentials: "include",
      headers: {
        Accept:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/json",
      },
    });

    if (!response.ok) {
      const data = await parseResponseBody(response);
      const detail = extractErrorDetail(
        data,
        response.statusText || `Erro HTTP ${response.status}`,
      );
      throw new ApiError(response.status, detail, data);
    }

    const fallbackName = `atomed-${
      params.scope === "all" ? "gerencial" : "procedimentos"
    }-${params.month}.xlsx`;
    const filename = extractFilenameFromDisposition(
      response.headers.get("Content-Disposition"),
      fallbackName,
    );
    const blob = await response.blob();
    return { blob, filename };
  },
};
