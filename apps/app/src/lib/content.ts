import { useEffect, useState } from 'react';
import { SRD, buildContent, type Srd } from '@daggerspire/core';
import { api, type Campaign, type Doc, type Table } from './api';

/** What a homebrew doc stores. */
export type HomebrewData = { collection: string; entry: Record<string, unknown> };

let cache: Srd | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<(d: Srd) => void>();

/** Reloads SRD + your homebrew + homebrew shared into any campaign you're in. Call after saving homebrew. */
export function refreshContent() {
  inflight = (async () => {
    const [mine, camps] = await Promise.all([api<Doc<any>[]>('GET', '/api/docs'), api<Campaign[]>('GET', '/api/campaigns')]);
    const tables = await Promise.all(camps.map((c) => api<Table>('GET', `/api/campaigns/${c.id}`).catch(() => null)));
    const all = new Map<number, Doc<any>>();
    for (const d of [...mine, ...tables.flatMap((t) => t?.docs ?? [])]) if (d.kind === 'homebrew') all.set(d.id, d as Doc<any>);
    cache = buildContent([...all.values()].map((d) => ({ id: d.id, collection: d.data?.collection, entry: d.data?.entry })));
    listeners.forEach((f) => f(cache!));
  })()
    .catch(() => {}) // offline or not signed in yet: keep showing SRD content and retry on the next screen
    .finally(() => (inflight = null));
  return inflight;
}

/** SRD content plus homebrew; starts as plain SRD and updates once homebrew loads. */
export function useContent(): Srd {
  const [data, setData] = useState<Srd>(cache ?? SRD);
  useEffect(() => {
    listeners.add(setData);
    if (cache) setData(cache);
    else if (!inflight) refreshContent();
    return () => void listeners.delete(setData);
  }, []);
  return data;
}
