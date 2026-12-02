import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, NO_LOGIN, setToken, tokenStore, type User } from './api';

type Auth = {
  user: User | null;
  ready: boolean;
  signIn: (mode: 'login' | 'register', form: { email: string; password: string; name?: string }) => Promise<void>;
  signOut: () => Promise<void>;
};
const Ctx = createContext<Auth>(null as never);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      const t = NO_LOGIN ? 'none' : await tokenStore.get().catch(() => null);
      if (t) {
        if (!NO_LOGIN) await setToken(t);
        try {
          setUser((await api('GET', '/api/me')).user);
        } catch {
          if (!NO_LOGIN) await setToken(null).catch(() => {});
        }
      }
      setReady(true);
    })();
  }, []);

  const value: Auth = {
    user,
    ready,
    signIn: async (mode, form) => {
      const res = await api('POST', `/api/${mode}`, form);
      if (!NO_LOGIN) await setToken(res.token);
      setUser(res.user);
    },
    signOut: async () => {
      await setToken(null);
      setUser(null);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
