import { useState, type FormEvent } from "react";
import { AlertCircle, Lock, LogIn, User } from "lucide-react";

import { getAuthErrorMessage, useAuth } from "../auth/AuthContext";

/** Tela de login institucional (Kerberos/AD ou admin local), sem links de troca de senha. */
export function LoginView() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmedUsername = username.trim();
    if (!trimmedUsername || !password) {
      setErrorMessage("Informe seu usuário (ou CPF) e senha.");
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      await login({ username: trimmedUsername, password });
    } catch (error) {
      setErrorMessage(getAuthErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="login-heading"
      className="mx-auto mt-4 max-w-md rounded-xl border border-[#E2E8F0] bg-white p-6 shadow-xs dark:border-[#1E293B] dark:bg-[#132026]"
    >
      <div className="mb-5">
        <h2
          id="login-heading"
          className="text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
        >
          Acesso institucional
        </h2>
        <p className="mt-1 text-sm text-[#475569] dark:text-[#94A3B8]">
          Entre com sua conta da rede hospitalar para carregar catálogos e sincronizar procedimentos.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <label
            htmlFor="login-username"
            className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
          >
            Usuário ou CPF
          </label>
          <div className="relative">
            <User
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#475569] dark:text-[#94A3B8]"
              aria-hidden="true"
            />
            <input
              id="login-username"
              name="username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="nome.sobrenome ou CPF"
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pr-3 pl-9 text-sm text-[#0F172A] placeholder:text-[#475569]/70 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60 dark:focus:border-[#2DD4BF] dark:focus:ring-[#2DD4BF]/25"
              required
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="mb-1.5 block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]"
          >
            Senha
          </label>
          <div className="relative">
            <Lock
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#475569] dark:text-[#94A3B8]"
              aria-hidden="true"
            />
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Sua senha institucional"
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pr-3 pl-9 text-sm text-[#0F172A] placeholder:text-[#475569]/70 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/25 focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60 dark:focus:border-[#2DD4BF] dark:focus:ring-[#2DD4BF]/25"
              required
            />
          </div>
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

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 text-sm font-semibold text-white transition hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#0D9488] dark:hover:bg-[#0F766E]"
        >
          <LogIn className="h-4 w-4" aria-hidden="true" />
          <span>{isSubmitting ? "Entrando..." : "Entrar"}</span>
        </button>
      </form>
    </section>
  );
}
