import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, clearSession, readStoredSession, saveSession } from "@/api/client";
import type { AuthSession, User } from "@/types/api";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  signIn: (session: AuthSession) => Promise<void>;
  updateUser: (user: User) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: React.PropsWithChildren) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    readStoredSession()
      .then(async (session) => {
        if (!session) return null;
        try {
          return await api.auth.me();
        } catch {
          return session.user;
        }
      })
      .then((currentUser) => setUser(currentUser))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const signIn = useCallback(async (session: AuthSession) => {
    await saveSession(session);
    setUser(session.user);
  }, []);

  const updateUser = useCallback(async (updated: User) => {
    const session = await readStoredSession();
    if (session) await saveSession({ ...session, user: updated });
    setUser(updated);
  }, []);

  const signOut = useCallback(async () => {
    try {
      const session = await readStoredSession();
      if (session) await api.auth.logout(session.refreshToken);
    } catch {
      // Always clear local credentials, including when the device is offline.
    } finally {
      await clearSession();
      setUser(null);
    }
  }, []);

  const value = useMemo(() => ({ user, loading, signIn, updateUser, signOut }), [user, loading, signIn, updateUser, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
