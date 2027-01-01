import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { router } from "expo-router";
import { api, clearSession, readStoredSession, saveSession } from "@/api/client";
import type { AuthSession, User } from "@/types/api";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  signIn: (session: AuthSession) => Promise<void>;
  updateUser: (user: User) => Promise<void>;
  signOut: () => Promise<void>;
  notifyActivity: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: React.PropsWithChildren) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityAt = useRef(Date.now());
  const signOutRef = useRef<() => Promise<void>>(async () => {});

  const notifyActivity = useCallback(() => {
    lastActivityAt.current = Date.now();
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => { void signOutRef.current(); }, 5 * 60 * 1000);
  }, []);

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
      router.replace("/auth");
    }
  }, []);

  useEffect(() => { signOutRef.current = signOut; }, [signOut]);
  useEffect(() => {
    notifyActivity();
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        if (Date.now() - lastActivityAt.current >= 5 * 60 * 1000) void signOutRef.current();
        else notifyActivity();
      }
    });
    if (Platform.OS !== "web" || typeof document === "undefined") return () => { appState.remove(); if (idleTimer.current) clearTimeout(idleTimer.current); };
    const activity = () => notifyActivity();
    const events = ["pointerdown", "keydown", "touchstart", "scroll"];
    events.forEach((event) => document.addEventListener(event, activity, { passive: true }));
    return () => {
      appState.remove();
      events.forEach((event) => document.removeEventListener(event, activity));
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [notifyActivity]);

  const value = useMemo(() => ({ user, loading, signIn, updateUser, signOut, notifyActivity }), [user, loading, signIn, updateUser, signOut, notifyActivity]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function IdleActivityCapture({ children }: React.PropsWithChildren) {
  const { notifyActivity } = useAuth();
  return <View style={{ flex: 1 }} onTouchStartCapture={notifyActivity}>{children}</View>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
