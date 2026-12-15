export const BAHIA_TIMEZONE = "America/Bahia";
export const BAHIA_OFFSET = "-03:00";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

const bahiaPartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BAHIA_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function getBahiaParts(date: Date): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
} {
  if (Number.isNaN(date.getTime())) {
    throw new Error("Data/hora inválida.");
  }
  const parts = bahiaPartsFormatter.formatToParts(date);
  const map = new Map(parts.map((part) => [part.type, part.value]));
  const rawHour = map.get("hour") ?? "00";
  return {
    year: map.get("year") ?? "1970",
    month: map.get("month") ?? "01",
    day: map.get("day") ?? "01",
    hour: rawHour === "24" ? "00" : rawHour,
    minute: map.get("minute") ?? "00",
    second: map.get("second") ?? "00",
  };
}

/** Converte data (YYYY-MM-DD) e hora (HH:mm[:ss]) para ISO-8601 com offset explícito de America/Bahia (-03:00). */
export function toBahiaIso(dateStr: string, timeStr: string): string {
  const dateMatch = DATE_PATTERN.exec(dateStr.trim());
  const timeMatch = TIME_PATTERN.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) {
    throw new Error("Informe data (AAAA-MM-DD) e horário (HH:MM) válidos.");
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = timeMatch[3] ? Number(timeMatch[3]) : 0;

  if (hour > 23 || minute > 59 || second > 59) {
    throw new Error("Horário inválido.");
  }

  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    throw new Error("Data de calendário inválida.");
  }

  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  const ss = String(second).padStart(2, "0");
  return `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}T${hh}:${mm}:${ss}${BAHIA_OFFSET}`;
}

/** Valida se o término é estritamente posterior ao início; retorna mensagem de erro ou null. */
export function validateProcedureDateRange(startIso: string, endIso: string): string | null {
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return "Informe data e horário de início e término válidos.";
  }
  if (endMs <= startMs) {
    return "O término do procedimento deve ser posterior ao início.";
  }
  return null;
}

/** Extrai data (YYYY-MM-DD) e hora (HH:mm) em America/Bahia a partir de um ISO-8601. */
export function extractBahiaDateAndTime(isoString: string): { date: string; time: string } {
  const parts = getBahiaParts(new Date(isoString));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** Retorna a chave de data YYYY-MM-DD em America/Bahia para ordenação e filtros de período. */
export function getBahiaDateKey(isoString: string): string {
  const parts = getBahiaParts(new Date(isoString));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Retorna a data atual no formato YYYY-MM-DD em America/Bahia. */
export function getTodayBahiaDate(now: Date = new Date()): string {
  const parts = getBahiaParts(now);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Formata data no padrão DD/MM/AAAA em America/Bahia. */
export function formatBahiaDate(isoString: string): string {
  const parts = getBahiaParts(new Date(isoString));
  return `${parts.day}/${parts.month}/${parts.year}`;
}

/** Formata horário no padrão HH:mm em America/Bahia. */
export function formatBahiaTime(isoString: string): string {
  const parts = getBahiaParts(new Date(isoString));
  return `${parts.hour}:${parts.minute}`;
}

/** Formata data e hora legíveis (DD/MM/AAAA · HH:mm) em America/Bahia. */
export function formatBahiaDateTime(isoString: string): string {
  return `${formatBahiaDate(isoString)} · ${formatBahiaTime(isoString)}`;
}
