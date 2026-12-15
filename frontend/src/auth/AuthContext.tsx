import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ApiError, apiClient } from "../api/client";
import { atomedDb, clearAllLocalData } from "../db/atomedDb";
import {
  refreshBootstrap,
  registerSyncListeners,
  syncOutbox,
  type SyncSummary,
} from "../sync/syncEngine";
import type { LoginIn, UserMeOut } from "../types/api";

export interface AuthContextValue {
  user: UserMeOut | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
  needsRelogin: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  logoutConfirmCount: number | null;
  login: (credentials: LoginIn) => Promise<UserMeOut>;
  requestLogout: () => Promise<void>;
  confirmLogout: () => Promise<void>;
  cancelLogout: () => void;
  triggerSync: (includeErrors?: boolean) => Promise<SyncSummary>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isUserMeOut(value: unknown): value is UserMeOut {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<UserMeOut>;
  return (
    typeof candidate.id === "number" &&
    typeof candidate.username === "string" &&
    typeof candidate.display_name === "string"
  );
}

/** Traduz erros de autenticação preservando distinção entre 401 genérico e 503 de AD indisponível. */
export function getAuthErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "Usuário ou senha inválidos.";
    }
    if (error.status === 503) {
      return "Serviço de autenticação (Active Directory) temporariamente indisponível. Tente novamente em instantes.";
    }
    if (error.detail) {
      return error.detail;
    }
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "Sem conexão com a rede. Conecte-se para autenticar.";
  }
  return "Não foi possível conectar ao servidor de autenticação.";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserMeOut | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [needsRelogin, setNeedsRelogin] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [logoutConfirmCount, setLogoutConfirmCount] = useState<number | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const handleSessionExpired = useCallback(() => {
    if (isMountedRef.current) {
      setNeedsRelogin(true);
    }
  }, []);

  const runSync = useCallback(
    async (includeErrors = false): Promise<SyncSummary> => {
      if (isMountedRef.current) {
        setIsSyncing(true);
      }
      try {
        return await syncOutbox({
          includeErrors,
          onSessionExpired: handleSessionExpired,
        });
      } finally {
        if (isMountedRef.current) {
          setIsSyncing(false);
        }
      }
    },
    [handleSessionExpired],
  );

  useEffect(() => {
    let cancelled = false;

    async function initializeSession(): Promise<void> {
      let cachedUser: UserMeOut | null = null;
      try {
        const metaRecord = await atomedDb.meta.get("currentUser");
        if (isUserMeOut(metaRecord?.value)) {
          cachedUser = metaRecord.value;
        }
      } catch {
        cachedUser = null;
      }

      if (cancelled) {
        return;
      }

      if (cachedUser) {
        setUser(cachedUser);
        setIsInitializing(false);
      }

      const canReachNetwork = typeof navigator === "undefined" || navigator.onLine !== false;
      if (!canReachNetwork) {
        setIsInitializing(false);
        return;
      }

      try {
        const freshUser = await apiClient.getMe();
        if (cancelled) {
          return;
        }
        await atomedDb.meta.put({ key: "currentUser", value: freshUser });
        setUser(freshUser);
        setNeedsRelogin(false);
        setIsInitializing(false);

        try {
          await refreshBootstrap();
        } catch (bootstrapError) {
          if (bootstrapError instanceof ApiError && bootstrapError.status === 401) {
            handleSessionExpired();
            return;
          }
        }
        await runSync(false);
      } catch (error) {
        if (cancelled) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          if (cachedUser) {
            // Preserva Outbox e cache local para re-login sem perda de rascunhos.
            setNeedsRelogin(true);
          } else {
            setUser(null);
            setNeedsRelogin(false);
          }
        }
        setIsInitializing(false);
      }
    }

    void initializeSession();
    return () => {
      cancelled = true;
    };
  }, [handleSessionExpired, runSync]);

  useEffect(() => {
    if (!user || needsRelogin) {
      return;
    }
    return registerSyncListeners({
      onSessionExpired: handleSessionExpired,
    });
  }, [handleSessionExpired, needsRelogin, user]);

  const login = useCallback(
    async (credentials: LoginIn): Promise<UserMeOut> => {
      const loggedUser = await apiClient.login({
        username: credentials.username.trim(),
        password: credentials.password,
      });

      await atomedDb.meta.put({ key: "currentUser", value: loggedUser });
      if (isMountedRef.current) {
        setUser(loggedUser);
        setNeedsRelogin(false);
      }

      try {
        await refreshBootstrap();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          handleSessionExpired();
          return loggedUser;
        }
      }

      await runSync(false);
      return loggedUser;
    },
    [handleSessionExpired, runSync],
  );

  const performLogout = useCallback(async () => {
    if (typeof navigator === "undefined" || navigator.onLine !== false) {
      try {
        await apiClient.logout();
      } catch {
        // Garante limpeza local mesmo se sessão já tiver expirado ou rede falhar.
      }
    }
    await clearAllLocalData(atomedDb);
    if (isMountedRef.current) {
      setLogoutConfirmCount(null);
      setNeedsRelogin(false);
      setUser(null);
    }
  }, []);

  const requestLogout = useCallback(async () => {
    const outboxCount = await atomedDb.outbox.count();
    if (outboxCount > 0) {
      if (isMountedRef.current) {
        setLogoutConfirmCount(outboxCount);
      }
      return;
    }
    await performLogout();
  }, [performLogout]);

  const confirmLogout = useCallback(async () => {
    await performLogout();
  }, [performLogout]);

  const cancelLogout = useCallback(() => {
    setLogoutConfirmCount(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isInitializing,
      needsRelogin,
      isOnline,
      isSyncing,
      logoutConfirmCount,
      login,
      requestLogout,
      confirmLogout,
      cancelLogout,
      triggerSync: runSync,
    }),
    [
      cancelLogout,
      confirmLogout,
      isInitializing,
      isOnline,
      isSyncing,
      login,
      logoutConfirmCount,
      needsRelogin,
      requestLogout,
      runSync,
      user,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Retorna o estado e ações de autenticação resiliente offline do AtoMed. */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth deve ser usado dentro de AuthProvider");
  }
  return ctx;
}
