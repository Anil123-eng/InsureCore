'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { LoginInput, RegisterInput, Role, User } from '@insurecore/shared';
import { api, setAccessToken } from './api';

interface SessionPayload {
  accessToken: string;
  expiresIn: number;
  user: User;
}

interface AuthState {
  user: User | null;
  loading: boolean;
  error: string | null;
  login: (input: LoginInput) => Promise<User>;
  register: (input: RegisterInput) => Promise<User>;
  logout: () => Promise<void>;
  hasRole: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const refreshed = await api.refresh();
        if (!refreshed) return;
        const me = await api.get<User>('/auth/me');
        if (!cancelled) setUser(me.data);
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (input: LoginInput) => {
    setError(null);
    const result = await api.post<SessionPayload>('/auth/login', input);
    setAccessToken(result.data.accessToken);
    setUser(result.data.user);
    return result.data.user;
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    setError(null);
    const result = await api.post<SessionPayload>('/auth/register', input);
    setAccessToken(result.data.accessToken);
    setUser(result.data.user);
    return result.data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setAccessToken(null);
      setUser(null);
      if (typeof window !== 'undefined') window.location.assign('/login');
    }
  }, []);

  const hasRole = useCallback(
    (...roles: Role[]) => Boolean(user && roles.includes(user.role)),
    [user],
  );

  const value = useMemo<AuthState>(
    () => ({ user, loading, error, login, register, logout, hasRole }),
    [user, loading, error, login, register, logout, hasRole],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
