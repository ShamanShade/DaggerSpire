/**
 * App-wide state: the local profile, the optional server connection, navigation and appearance settings.
 * The local backend always exists (offline play on this computer); the remote one exists while signed in.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { uid } from '@daggerspire/core';
import { LocalBackend, RemoteBackend, type Backend, type Me, type Origin, ApiError } from './backend.ts';
import { httpFetch, normalizeServerUrl } from './net.ts';
import { isTauri } from './native.ts';

// ------------------------------------------------------------------ persisted settings

export type Settings = {
  theme: 'dark' | 'light';
  accent: string;
  reduceMotion: boolean;
  diceSound: boolean;
  volume: number;
  desktopNotifications: boolean;
  localNotifications: Record<string, boolean>;
  aiProvider: 'anthropic' | 'gemini' | 'openai' | 'none';
  aiModel: string;
  aiKey: string;
  aiBaseUrl: string;
  pushToTalk: boolean;
  pttKey: string;
  micId: string;
  sidebarCollapsed: Record<string, boolean>;
  rulesBookmarks: string[];
  rulesRecent: string[];
};
const DEFAULTS: Settings = {
  theme: 'dark', accent: '#d4a446', reduceMotion: false, diceSound: true, volume: 0.6, desktopNotifications: true, localNotifications: {},
  aiProvider: 'none', aiModel: '', aiKey: '', aiBaseUrl: '', pushToTalk: false, pttKey: 'Space', micId: '', sidebarCollapsed: {}, rulesBookmarks: [], rulesRecent: [],
};
const read = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k) ?? sessionStorage.getItem(k);
    return v ? { ...d, ...JSON.parse(v) } : d;
  } catch {
    return d;
  }
};

// ------------------------------------------------------------------ router (hash based, so reloads keep your place)

export type Route = { path: string; parts: string[]; query: URLSearchParams };
const parse = (): Route => {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { path, parts: path.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(qs ?? '') };
};
export function navigate(to: string) {
  if (location.hash.replace(/^#/, '') !== to) location.hash = to;
}

// ------------------------------------------------------------------ context

type Connection = { server: string; token: string; user: Me; remember: boolean };
type AppCtx = {
  route: Route;
  settings: Settings;
  setSettings: (patch: Partial<Settings>) => void;
  profile: Me;
  setProfileName: (name: string) => void;
  local: LocalBackend;
  remote: RemoteBackend | null;
  connection: Connection | null;
  online: boolean;
  backend: (origin: Origin) => Backend;
  signIn: (server: string, email: string, password: string, opts: { remember: boolean; totp?: string; register?: string }) => Promise<void>;
  signOut: () => Promise<void>;
  updateUser: (u: Partial<Me>) => void;
  fileUrl: (origin: Origin, id: string | null | undefined) => string | undefined;
};
const Ctx = createContext<AppCtx>(null as never);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState(parse);
  const [settings, setSettingsState] = useState<Settings>(() => read('ds-settings', DEFAULTS));
  const [profile, setProfile] = useState<Me>(() => read('ds-profile', { id: '', name: '' }));
  const [connection, setConnection] = useState<Connection | null>(() => {
    const c = read<Connection | null>('ds-connection', null as never);
    return c && c.token ? c : null;
  });
  const [online, setOnline] = useState(false);
  const [, bump] = useState(0);

  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // Make sure there is a local profile id (the GM identity for campaigns on this computer).
  useEffect(() => {
    if (!profile.id) {
      const p = { id: `local-${uid()}`, name: profile.name };
      setProfile(p);
      localStorage.setItem('ds-profile', JSON.stringify(p));
    }
  }, [profile]);

  const setSettings = useCallback((patch: Partial<Settings>) => {
    setSettingsState((s) => {
      const next = { ...s, ...patch };
      localStorage.setItem('ds-settings', JSON.stringify(next));
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.style.setProperty('--accent', settings.accent);
    const lum = parseInt(settings.accent.slice(1, 3), 16) * 0.299 + parseInt(settings.accent.slice(3, 5), 16) * 0.587 + parseInt(settings.accent.slice(5, 7), 16) * 0.114;
    document.documentElement.style.setProperty('--accent-text', lum > 150 ? '#1a1206' : '#fffaf0');
    document.documentElement.classList.toggle('reduce-motion', settings.reduceMotion);
  }, [settings.theme, settings.accent, settings.reduceMotion]);

  const local = useMemo(() => new LocalBackend({ id: profile.id || 'local', name: profile.name || 'Game Master' }), [profile.id, profile.name]);
  const remote = useMemo(() => (connection ? new RemoteBackend(connection.server, connection.token, connection.user) : null), [connection?.server, connection?.token]);
  useEffect(() => {
    if (!remote) return setOnline(false);
    const fn = (on: boolean) => setOnline(on);
    remote.statusListeners.add(fn);
    const off = remote.onGlobal((e) => {
      if (e.type === 'signedOut') void doSignOut(false);
    });
    return () => {
      remote.statusListeners.delete(fn);
      off();
      remote.close();
    };
  }, [remote]);

  const persistConnection = (c: Connection | null) => {
    localStorage.removeItem('ds-connection');
    sessionStorage.removeItem('ds-connection');
    if (c) (c.remember ? localStorage : sessionStorage).setItem('ds-connection', JSON.stringify(c));
    setConnection(c);
  };

  const signIn: AppCtx['signIn'] = async (rawServer, email, password, opts) => {
    const server = normalizeServerUrl(rawServer);
    if (!server) throw new Error('Enter your server address.');
    let res: Response;
    try {
      res = await httpFetch(`${server}/api/auth/${opts.register ? 'register' : 'login'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password, name: opts.register, totp: opts.totp, remember: opts.remember, device: `DaggerSpire desktop (${navigator.platform})` }),
      });
    } catch {
      throw new ApiError(0, `Can't reach ${server}. Check the address and that the server is running.`);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, data.error ?? 'Sign-in failed.', data);
    localStorage.setItem('ds-last-server', server);
    persistConnection({ server, token: data.token, user: data.user, remember: opts.remember });
  };
  const doSignOut = async (callServer = true) => {
    if (callServer && remote) await remote.req('POST', '/api/auth/logout', {}).catch(() => {});
    persistConnection(null);
  };

  // Files: resolve a stored file id to an object URL, cached per origin+id.
  const fileUrl = useCallback(
    (origin: Origin, id: string | null | undefined) => {
      if (!id) return undefined;
      const key = `${origin}:${id}`;
      const hit = fileCache.get(key);
      if (hit && hit !== 'loading') return hit;
      if (!hit) {
        fileCache.set(key, 'loading');
        const b = origin === 'local' ? local : remote;
        b?.fileBytes(id)
          .then(({ bytes, mime }) => {
            fileCache.set(key, URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime })));
            bump((n) => n + 1);
          })
          .catch(() => fileCache.delete(key));
      }
      return undefined;
    },
    [local, remote],
  );

  const value: AppCtx = {
    route,
    settings,
    setSettings,
    profile,
    setProfileName: (name) => {
      const p = { ...profile, name };
      setProfile(p);
      localStorage.setItem('ds-profile', JSON.stringify(p));
    },
    local,
    remote,
    connection,
    online,
    backend: (origin) => {
      if (origin === 'local') return local;
      if (!remote) throw new Error('Sign in to your server to open online campaigns.');
      return remote;
    },
    signIn,
    signOut: () => doSignOut(true),
    updateUser: (u) => {
      if (!connection) return;
      const next = { ...connection, user: { ...connection.user, ...u } };
      persistConnection(next);
      if (remote) remote.me = next.user;
    },
    fileUrl,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
const fileCache = new Map<string, string>();

/** Desktop notification for things that happen while the window isn't focused. */
export async function desktopNotify(title: string, body: string) {
  if (document.hasFocus()) return;
  if (isTauri || !('Notification' in window)) return; // shortcut: in-app notification center only on desktop builds; no OS toast plugin bundled.
  if (Notification.permission === 'granted') new Notification(title, { body });
}
