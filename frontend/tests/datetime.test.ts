import { describe, expect, it } from "vitest";

import {
  BAHIA_OFFSET,
  extractBahiaDateAndTime,
  formatBahiaDate,
  formatBahiaDateTime,
  formatBahiaTime,
  getBahiaDateKey,
  getTodayBahiaDate,
  toBahiaIso,
  validateProcedureDateRange,
} from "../src/utils/datetime";

describe("utils/datetime (America/Bahia -03:00)", () => {
  it("converte data e hora locais para ISO-8601 com offset explícito -03:00", () => {
    expect(BAHIA_OFFSET).toBe("-03:00");
    expect(toBahiaIso("2026-12-14", "22:30")).toBe("2026-12-14T22:30:00-03:00");
    expect(toBahiaIso("2026-12-15", "01:05:30")).toBe("2026-12-15T01:05:30-03:00");
  });

  it("rejeita datas inválidas de calendário ou formatos malformados", () => {
    expect(() => toBahiaIso("2026-02-30", "10:00")).toThrow();
    expect(() => toBahiaIso("14/12/2026", "10:00")).toThrow();
    expect(() => toBahiaIso("2026-12-14", "25:00")).toThrow();
  });

  it("valida término estritamente posterior ao início (rejeita end <= start)", () => {
    expect(
      validateProcedureDateRange("2026-12-14T10:00:00-03:00", "2026-12-14T10:00:00-03:00"),
    ).toMatch(/posterior ao início/i);

    expect(
      validateProcedureDateRange("2026-12-14T12:00:00-03:00", "2026-12-14T11:30:00-03:00"),
    ).toMatch(/posterior ao início/i);

    expect(
      validateProcedureDateRange("2026-12-14T23:30:00-03:00", "2026-12-15T01:15:00-03:00"),
    ).toBeNull();
  });

  it("extrai data e hora e formata exibição no fuso America/Bahia mesmo a partir de UTC", () => {
    // 2026-12-15T01:30:00Z corresponde a 2026-12-14 22:30 em America/Bahia (-03:00)
    const utcIso = "2026-12-15T01:30:00Z";
    expect(extractBahiaDateAndTime(utcIso)).toEqual({
      date: "2026-12-14",
      time: "22:30",
    });
    expect(getBahiaDateKey(utcIso)).toBe("2026-12-14");
    expect(formatBahiaDate(utcIso)).toBe("14/12/2026");
    expect(formatBahiaTime(utcIso)).toBe("22:30");
    expect(formatBahiaDateTime(utcIso)).toBe("14/12/2026 · 22:30");
  });

  it("calcula data atual em America/Bahia independente do fuso UTC", () => {
    const sampleUtc = new Date("2026-12-15T01:00:00Z");
    expect(getTodayBahiaDate(sampleUtc)).toBe("2026-12-14");
  });
});
