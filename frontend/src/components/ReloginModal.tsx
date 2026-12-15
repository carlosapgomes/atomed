import { useEffect, useState, type FormEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { AlertCircle, KeyRound, LogOut } from "lucide-react";

import { getAuthErrorMessage, useAuth } from "../auth/AuthContext";
import { atomedDb } from "../db/atomedDb";

/** Modal de reautenticação exibido quando a sessão expira (401), preservando a fila Outbox. */
export function ReloginModal() {
  const { user, needsRelogin, login, requestLogout } = useAuth();
  const pendingCount = useLiveQuery(() => atomedDb.outbox.count(), [], 0);
  const [username, setUsername] = useState(user?.username ?? "");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (user?.username) {
      setUsername(user.username);
    }
  }, [user?.username]);

  if (!needsRelogin) {
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmedUsername = username.trim();
    if (!trimmedUsername || !password) {
      setErrorMessage("Informe seu usuário e senha para continuar.");
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      await login({ username: trimmedUsername, password });
      setPassword("");
    } catch (error) {
      setErrorMessage(getAuthErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="relogin-modal-title"
        className="w-full max-w-md rounded-xl border border-[#E2E8F0] bg-white p-6 shadow-xl dark:border-[#1E293B] dark:bg-[#132026]"
      >
        <div className="mb-4 flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FEF3C7] text-[#B45309] dark:bg-[#451A03] dark:text-[#FBBF24]">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2
              id="relogin-modal-title"
              className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Sessão expirada
            </h2>
            <p className="mt-1 text-sm text-[#475569] dark:text-[#94A3B8]">
              Faça login novamente para retomar a sincronização.{" "}
              {pendingCount > 0
                ? `${pendingCount} ${
                    pendingCount === 1
                      ? "lançamento pendente está preservado"
                      : "lançamentos pendentes estão preservados"
                  } no aparelho.`
                : "Seus dados locais estão preservados."}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="relogin-username"
              className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Usuário ou CPF
            </label>
            <input
              id="relogin-username"
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
              required
            />
          </div>

          <div>
            <label
              htmlFor="relogin-password"
              className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Senha
            </label>
            <input
              id="relogin-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Digite sua senha"
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
              required
            />
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#B91C1C]/30 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#B91C1C] dark:border-[#B91C1C]/40 dark:bg-[#450A0A] dark:text-[#FCA5A5]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 text-sm font-semibold text-white transition hover:bg-[#115E59] disabled:opacity-60 dark:bg-[#0D9488] dark:hover:bg-[#0F766E]"
            >
              {isSubmitting ? "Autenticando..." : "Reautenticar"}
            </button>
            <button
              type="button"
              onClick={() => void requestLogout()}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#E2E8F0] bg-transparent px-4 text-sm font-medium text-[#475569] transition hover:bg-[#F8FAFC] dark:border-[#1E293B] dark:text-[#94A3B8] dark:hover:bg-[#0B1317]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sair da conta</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
