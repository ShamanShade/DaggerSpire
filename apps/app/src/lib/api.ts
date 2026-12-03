import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';
import type { Character } from '@daggerspire/core';
import { localApi } from './local';
import { cloudApi, watchCampaign } from './cloud';

/** EXPO_PUBLIC_API_URL=local runs solo, saving to this browser instead of a server. */
export const LOCAL = process.env.EXPO_PUBLIC_API_URL === 'local';
/** EXPO_PUBLIC_API_URL=artifact uses the claude.ai artifact's shared database: the hosted website, live for everyone. */
export const CLOUD = process.env.EXPO_PUBLIC_API_URL === 'artifact';
/** No sign-in screen: solo mode has one user, website mode uses the claude.ai account. */
export const NO_LOGIN = LOCAL || CLOUD;

/** Server URL: EXPO_PUBLIC_API_URL, else the dev machine on port 8787. */
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ??
  (Platform.OS === 'web'
    ? `${location.protocol}//${location.hostname}:8787`
    : `http://${Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost'}:8787`);

const TOKEN_KEY = 'daggerspire.token';
export const tokenStore = {
  get: async () => (Platform.OS === 'web' ? localStorage.getItem(TOKEN_KEY) : SecureStore.getItemAsync(TOKEN_KEY)),
  set: async (t: string | null) => {
    if (Platform.OS === 'web') return t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY);
    return t ? SecureStore.setItemAsync(TOKEN_KEY, t) : SecureStore.deleteItemAsync(TOKEN_KEY);
  },
};

let token: string | null = null;
export const setToken = (t: string | null) => {
  token = t;
  return tokenStore.set(t);
};

/** keepalive: lets a save finish while the page is closing (web). */
export async function api<T = any>(method: string, path: string, body?: unknown, opts?: { keepalive?: boolean }): Promise<T> {
  if (LOCAL) return localApi(method, path, body);
  if (CLOUD) return cloudApi(method, path, body);
  const res = await fetch(API_URL + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    keepalive: opts?.keepalive,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json;
}

export type User = { id: number | string; email: string; name: string };
export type Doc<T = Character> = { id: number; kind: 'character' | 'homebrew' | 'session0'; ownerId: number | string; campaignId: number | null; data: T; updated: number };
export type CampaignState = { fear: number; notes: string; rest?: { kind: "short" | "long"; at: number }; [k: string]: unknown };
export type Campaign = { id: number; name: string; gmId: number | string; joinCode: string; role?: 'gm' | 'player'; state: CampaignState; secret?: { notes?: string; [k: string]: unknown } };
export type Member = { id: number | string; name: string; role: 'gm' | 'player' };
export type RollEntry = { id: number; userId: number | string; who: string; label: string; created: number; roll: import('@daggerspire/core').DualityRoll | import('@daggerspire/core').DiceRoll };
export type Table = { campaign: Campaign; members: Member[]; docs: Doc[]; rolls: RollEntry[] };

/** Runs `flush` when the screen closes or the page is hidden (tab closed, reload, app backgrounded on web). */
export function useFlushOnLeave(flush: () => void) {
  const ref = useRef(flush);
  ref.current = flush;
  useEffect(() => {
    const h = () => ref.current();
    if (Platform.OS === 'web') window.addEventListener('pagehide', h);
    return () => {
      if (Platform.OS === 'web') window.removeEventListener('pagehide', h);
      ref.current();
    };
  }, []);
}

/** Loads a campaign and keeps it live over a websocket. Reconnects with backoff. */
export function useCampaign(id: number | null | undefined) {
  const [table, setTable] = useState<Table | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const closed = useRef(false);

  useEffect(() => {
    if (!id) return;
    closed.current = false;
    let ws: WebSocket | null = null;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout>;

    const load = () => api<Table>('GET', `/api/campaigns/${id}`).then(setTable, (e) => setError(e.message));
    const connect = () => {
      ws = new WebSocket(API_URL.replace(/^http/, 'ws') + '/ws');
      ws.onopen = () => ws?.send(JSON.stringify({ token, campaignId: id }));
      ws.onmessage = (m) => {
        const e = JSON.parse(String(m.data));
        if (e.type === 'ready') {
          retry = 0;
          setLive(true);
          load(); // catch anything missed while disconnected
        }
        setTable((t) => {
          if (!t) return t;
          switch (e.type) {
            case 'campaign':
              return { ...t, campaign: { ...e.campaign, role: t.campaign.role } };
            case 'members':
              return { ...t, members: e.members };
            case 'doc':
              return { ...t, docs: t.docs.some((d) => d.id === e.doc.id) ? t.docs.map((d) => (d.id === e.doc.id ? e.doc : d)) : [...t.docs, e.doc] };
            case 'docRemoved':
              return { ...t, docs: t.docs.filter((d) => d.id !== e.id) };
            case 'roll':
              return { ...t, rolls: [e.roll, ...t.rolls].slice(0, 50) };
            case 'rollsCleared':
              return { ...t, rolls: [] };
            default:
              return t;
          }
        });
        if (e.type === 'deleted') setError('This campaign was deleted.');
      };
      ws.onclose = (ev) => {
        setLive(false);
        if (closed.current || ev.code === 4003) return;
        timer = setTimeout(connect, Math.min(1000 * 2 ** retry++, 15000));
      };
    };
    if (CLOUD) {
      let t: ReturnType<typeof setTimeout>;
      // Bursts of snapshots (a write touches several queries) collapse into one reload.
      const stop = watchCampaign(id, () => (clearTimeout(t), (t = setTimeout(load, 150))), setLive);
      load();
      return () => (clearTimeout(t), stop());
    }
    load();
    if (!LOCAL) connect();
    return () => {
      closed.current = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [id]);

  return { table, setTable, error, live };
}
