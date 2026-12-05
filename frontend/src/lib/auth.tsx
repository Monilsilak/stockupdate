import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from './api';
import type { User } from './types';

interface AuthCtx {
  user: User | null; loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (b: { name: string; email: string; password: string; inviteCode?: string }) => Promise<void>;
  logout: () => void;
}
const Ctx = createContext<AuthCtx>(null as never);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!getToken());

  const logout = useCallback(() => { setToken(null); setUser(null); }, []);
  useEffect(() => { setUnauthorizedHandler(logout); }, [logout]);
  useEffect(() => {
    if (!getToken()) return;
    api<{ user: User }>('GET', '/auth/me').then((r) => setUser(r.user)).catch(() => setToken(null)).finally(() => setLoading(false));
  }, []);

  const accept = (r: { token: string; user: User }) => { setToken(r.token); setUser(r.user); };
  return (
    <Ctx.Provider value={{
      user, loading, logout,
      login: async (email, password) => accept(await api('POST', '/auth/login', { email, password })),
      register: async (b) => accept(await api('POST', '/auth/register', b)),
    }}>{children}</Ctx.Provider>
  );
}
