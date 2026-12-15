import { useState, type FormEvent } from "react";
import { AlertCircle, Download, FileSpreadsheet, WifiOff, X } from "lucide-react";

import { ApiError, apiClient, type ReportScope } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { getTodayBahiaDate } from "../utils/datetime";

export interface ReportExportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const MONTH_PATTERN = /^\d{4}-\d{2}$/;

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Modal de exportação de relatório mensal em Excel (.xlsx), disponível apenas online. */
export function ReportExportModal({ isOpen, onClose }: ReportExportModalProps) {
  const { user, isOnline } = useAuth();
  const [month, setMonth] = useState(() => getTodayBahiaDate().slice(0, 7));
  const [scope, setScope] = useState<ReportScope>("mine");
  const [isDownloading, setIsDownloading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen || !user) {
    return null;
  }

  const canExportAll = Boolean(user.is_staff || user.is_team_lead);
  const effectiveScope: ReportScope = canExportAll ? scope : "mine";
  const isMonthValid = MONTH_PATTERN.test(month.trim());

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!isOnline) {
      setErrorMessage("É necessária conexão com a internet para exportar o relatório .xlsx.");
      return;
    }
    if (!isMonthValid) {
      setErrorMessage("Informe um mês válido no formato AAAA-MM.");
      return;
    }

    setErrorMessage(null);
    setIsDownloading(true);
    try {
      const { blob, filename } = await apiClient.exportProceduresReport({
        month: month.trim(),
        scope: effectiveScope,
      });
      triggerBrowserDownload(blob, filename);
      onClose();
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.detail);
      } else {
        setErrorMessage("Não foi possível gerar o relatório .xlsx. Tente novamente.");
      }
    } finally {
      setIsDownloading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-export-title"
        className="w-full max-w-md rounded-xl border border-[#E2E8F0] bg-white p-6 shadow-xl dark:border-[#1E293B] dark:bg-[#132026]"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#CCFBF1] text-[#0F766E] dark:bg-[#0D9488]/20 dark:text-[#2DD4BF]">
              <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="report-export-title"
                className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
              >
                Exportar relatório .xlsx
              </h2>
              <p className="mt-1 text-sm text-[#475569] dark:text-[#94A3B8]">
                Gere a planilha mensal para conferência de produção médica.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isDownloading}
            aria-label="Fechar modal de exportação"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#475569] transition hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-60 dark:text-[#94A3B8] dark:hover:bg-[#0B1317] dark:hover:text-[#F1F5F9]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {!isOnline && (
          <div
            role="status"
            className="mb-4 flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#FEF3C7] px-3 py-2.5 text-sm text-[#B45309] dark:border-[#FBBF24]/30 dark:bg-[#451A03] dark:text-[#FBBF24]"
          >
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Exportação indisponível offline. É necessária conexão com a internet para baixar o
              relatório .xlsx.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="report-export-month"
              className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Mês de referência
            </label>
            <input
              id="report-export-month"
              name="month"
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              disabled={isDownloading}
              className="min-h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              Escopo do relatório
            </legend>

            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9]">
              <input
                type="radio"
                name="report-scope"
                value="mine"
                checked={effectiveScope === "mine"}
                onChange={() => setScope("mine")}
                disabled={isDownloading}
                className="h-4 w-4 accent-[#0F766E] dark:accent-[#2DD4BF]"
              />
              <span>Meus procedimentos</span>
            </label>

            {canExportAll && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9]">
                <input
                  type="radio"
                  name="report-scope"
                  value="all"
                  checked={effectiveScope === "all"}
                  onChange={() => setScope("all")}
                  disabled={isDownloading}
                  className="h-4 w-4 accent-[#0F766E] dark:accent-[#2DD4BF]"
                />
                <span>Gerencial (toda a equipe)</span>
              </label>
            )}
          </fieldset>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#B91C1C]/30 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#B91C1C] dark:border-[#F87171]/30 dark:bg-[#450A0A] dark:text-[#F87171]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={isDownloading}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#E2E8F0] px-4 text-sm font-medium text-[#0F172A] transition hover:bg-[#F8FAFC] disabled:opacity-60 dark:border-[#1E293B] dark:text-[#F1F5F9] dark:hover:bg-[#0B1317]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isDownloading || !isOnline || !isMonthValid}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 text-sm font-semibold text-white transition hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#0D9488] dark:hover:bg-[#0F766E]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{isDownloading ? "Gerando .xlsx..." : "Baixar .xlsx"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
