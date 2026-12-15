import { Moon, Stethoscope, Sun } from "lucide-react";

import { useTheme } from "./theme/ThemeProvider";

export function App() {
  const { isDark, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] transition-colors dark:bg-[#0B1317] dark:text-[#F1F5F9]">
      <header className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#0F766E] text-white shadow-sm dark:border-[#1E293B] dark:bg-[#132026]">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/15 font-bold tracking-tight text-white dark:bg-[#0D9488]/25 dark:text-[#2DD4BF]">
              <Stethoscope className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-lg font-semibold leading-tight tracking-tight">AtoMed</h1>
              <p className="text-xs text-teal-100 dark:text-[#94A3B8]">
                Registro cirúrgico offline-first
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? "Ativar modo claro" : "Ativar modo escuro"}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3 text-sm font-medium text-white transition hover:bg-[#115E59] dark:border-[#1E293B] dark:bg-[#0B1317] dark:text-[#F1F5F9] dark:hover:bg-[#0D9488]"
          >
            {isDark ? (
              <>
                <Sun className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
                <span>Claro</span>
              </>
            ) : (
              <>
                <Moon className="h-4 w-4" aria-hidden="true" />
                <span>Escuro</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6">
        <section className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs dark:border-[#1E293B] dark:bg-[#132026]">
          <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
            Base PWA inicializada
          </h2>
          <p className="mt-1 text-sm text-[#475569] dark:text-[#94A3B8]">
            Tema Verde-Petróleo Clínico, banco local IndexedDB e cliente HTTP com CSRF prontos para os módulos de autenticação e procedimentos.
          </p>
        </section>
      </main>
    </div>
  );
}

export default App;
