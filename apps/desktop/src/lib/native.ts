/**
 * Bridge to the Rust side (src-tauri/src/lib.rs). In the desktop app every call goes to the native SQLite
 * store. When the UI runs in a plain browser (`npm run dev` for development and UI tests) the same commands
 * are served by a small localStorage implementation, so every screen works the same way.
 */
import type { CampaignRecord } from '@daggerspire/core';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
/** The iOS/Android app. iPadOS reports itself as a Mac, so touch points tell them apart. */
export const isMobile =
  isTauri && (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

export type LocalCampaign = {
  id: string; name: string; description: string; setting: string; coverFileId?: string | null; houseRules: string;
  settings: Record<string, unknown>; state: Record<string, unknown>; gmState: Record<string, unknown>; archived: boolean; created: number; updated: number;
};
export type FileMeta = { id: string; name: string; mime: string; size: number; created: number };
export type BackupMeta = { name: string; kind: 'database' | 'campaign'; reason: string; size: number; created: number };
export type StoredRoll = { id: string; campaignId: string; userId: string; who: string; label: string; visibility: string; roll: unknown; created: number };

type Commands = {
  store_info: [{}, { dataDir: string; backupsDir: string; version: string; os: string }];
  campaigns_list: [{}, LocalCampaign[]];
  campaign_get: [{ id: string }, LocalCampaign | null];
  campaign_put: [{ campaign: LocalCampaign }, LocalCampaign];
  campaign_delete: [{ id: string; confirmName: string }, BackupMeta];
  records_list: [{ campaignId: string | null; kind: string | null }, CampaignRecord[]];
  record_get: [{ id: string }, CampaignRecord | null];
  record_put: [{ record: CampaignRecord }, CampaignRecord];
  record_delete: [{ id: string }, void];
  record_undelete: [{ id: string }, CampaignRecord];
  record_purge: [{ id: string }, void];
  record_versions: [{ id: string }, { rev: number; data: unknown; gm: unknown; visibility: string; created: number }[]];
  record_restore: [{ id: string; rev: number }, CampaignRecord];
  trash_list: [{ campaignId: string | null }, CampaignRecord[]];
  rolls_list: [{ campaignId: string }, StoredRoll[]];
  roll_add: [{ roll: StoredRoll }, void];
  rolls_clear: [{ campaignId: string }, void];
  file_put: [{ name: string; mime: string; data: string; id?: string | null }, FileMeta];
  file_get: [{ id: string }, string];
  file_meta: [{ id: string }, FileMeta | null];
  files_list: [{}, FileMeta[]];
  file_delete: [{ id: string }, void];
  cache_put: [{ origin: string; key: string; value: unknown }, void];
  cache_get: [{ origin: string; key: string }, unknown];
  outbox_add: [{ origin: string; method: string; path: string; body: unknown }, number];
  outbox_list: [{ origin: string }, { id: number; method: string; path: string; body: unknown; created: number }[]];
  outbox_remove: [{ id: number }, void];
  backup_snapshot: [{ reason: string }, BackupMeta];
  backups_list: [{}, BackupMeta[]];
  backup_write_bundle: [{ reason: string; contents: string }, BackupMeta];
  backup_read: [{ name: string }, string];
  backup_delete: [{ name: string }, void];
  backup_restore_snapshot: [{ name: string }, BackupMeta];
  write_text_file: [{ path: string; contents: string }, void];
  read_text_file: [{ path: string }, string];
  read_binary_file: [{ path: string }, string];
  write_binary_file: [{ path: string; data: string }, void];
};

export async function call<K extends keyof Commands>(cmd: K, args: Commands[K][0] = {} as Commands[K][0]): Promise<Commands[K][1]> {
  if (isTauri) {
    const { invoke } = await import('@tauri-apps/api/core');
    try {
      return (await invoke(cmd, args as Record<string, unknown>)) as Commands[K][1];
    } catch (e) {
      throw new Error(typeof e === 'string' ? e : (e as Error).message ?? String(e));
    }
  }
  return browserStore(cmd, args);
}

// ------------------------------------------------------------------ browser fallback

const KEY = 'daggerspire-browser-store';
type Mem = {
  campaigns: Record<string, LocalCampaign>;
  records: Record<string, CampaignRecord>;
  versions: Record<string, { rev: number; data: unknown; gm: unknown; visibility: string; created: number }[]>;
  rolls: StoredRoll[];
  files: Record<string, FileMeta & { data: string }>;
  cache: Record<string, unknown>;
  outbox: { id: number; origin: string; method: string; path: string; body: unknown; created: number }[];
  backups: Record<string, BackupMeta & { contents: string }>;
};
let mem: Mem | null = null;
const load = (): Mem => {
  if (mem) return mem;
  try {
    mem = JSON.parse(localStorage.getItem(KEY) ?? '') as Mem;
  } catch {
    mem = null;
  }
  mem ??= { campaigns: {}, records: {}, versions: {}, rolls: [], files: {}, cache: {}, outbox: [], backups: {} };
  return mem;
};
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(mem));
  } catch {
    /* quota: keep in memory */
  }
};

async function browserStore(cmd: string, a: any): Promise<any> {
  const m = load();
  const now = Date.now();
  const done = <T,>(v: T) => (save(), v);
  switch (cmd) {
    case 'store_info':
      return { dataDir: '(browser storage)', backupsDir: '(browser storage)', version: 'dev', os: 'browser' };
    case 'campaigns_list':
      return Object.values(m.campaigns).sort((x, y) => Number(x.archived) - Number(y.archived) || y.updated - x.updated);
    case 'campaign_get':
      return m.campaigns[a.id] ?? null;
    case 'campaign_put':
      return done((m.campaigns[a.campaign.id] = { ...a.campaign, created: a.campaign.created || now, updated: now }));
    case 'campaign_delete': {
      const c = m.campaigns[a.id];
      if (!c || c.name !== a.confirmName) throw new Error('Type the campaign name exactly to confirm.');
      delete m.campaigns[a.id];
      for (const r of Object.values(m.records)) if (r.campaignId === a.id) delete m.records[r.id];
      m.rolls = m.rolls.filter((r) => r.campaignId !== a.id);
      return done({ name: 'browser', kind: 'database', reason: 'before-delete', size: 0, created: now });
    }
    case 'records_list':
      return Object.values(m.records)
        .filter((r) => !r.deletedAt && (a.campaignId ? r.campaignId === a.campaignId : !r.campaignId) && (!a.kind || r.kind === a.kind))
        .sort((x, y) => y.updatedAt - x.updatedAt);
    case 'record_get':
      return m.records[a.id] ?? null;
    case 'record_put': {
      const r = a.record as CampaignRecord;
      const prev = m.records[r.id];
      if (prev) (m.versions[r.id] ??= []).unshift({ rev: prev.rev, data: prev.data, gm: prev.gm, visibility: prev.visibility, created: now });
      const saved = { ...r, rev: prev ? prev.rev + 1 : 1, createdAt: prev?.createdAt ?? (r.createdAt || now), updatedAt: now, deletedAt: r.deletedAt ?? null };
      m.records[r.id] = JSON.parse(JSON.stringify(saved));
      if (r.campaignId && m.campaigns[r.campaignId]) m.campaigns[r.campaignId].updated = now;
      return done(m.records[r.id]);
    }
    case 'record_delete':
      if (m.records[a.id]) m.records[a.id].deletedAt = now;
      return done(undefined);
    case 'record_undelete':
      m.records[a.id].deletedAt = null;
      return done(m.records[a.id]);
    case 'record_purge':
      delete m.records[a.id];
      return done(undefined);
    case 'record_versions':
      return m.versions[a.id] ?? [];
    case 'record_restore': {
      const v = (m.versions[a.id] ?? []).find((x) => x.rev === a.rev);
      if (!v) throw new Error('That version is gone.');
      return browserStore('record_put', { record: { ...m.records[a.id], data: v.data, gm: v.gm } });
    }
    case 'trash_list':
      return Object.values(m.records).filter((r) => r.deletedAt && (a.campaignId ? r.campaignId === a.campaignId : !r.campaignId));
    case 'rolls_list':
      return m.rolls.filter((r) => r.campaignId === a.campaignId).sort((x, y) => y.created - x.created).slice(0, 300);
    case 'roll_add':
      m.rolls.push(a.roll);
      return done(undefined);
    case 'rolls_clear':
      m.rolls = m.rolls.filter((r) => r.campaignId !== a.campaignId);
      return done(undefined);
    case 'file_put': {
      const id = a.id || crypto.randomUUID();
      const meta = { id, name: a.name, mime: a.mime, size: Math.round((a.data.length * 3) / 4), created: now };
      m.files[id] = { ...meta, data: a.data };
      return done(meta);
    }
    case 'file_get':
      if (!m.files[a.id]) throw new Error('File not found.');
      return m.files[a.id].data;
    case 'file_meta':
      return m.files[a.id] ? { ...m.files[a.id], data: undefined } : null;
    case 'files_list':
      return Object.values(m.files).map(({ data: _d, ...f }) => f);
    case 'file_delete':
      delete m.files[a.id];
      return done(undefined);
    case 'cache_put':
      m.cache[`${a.origin}|${a.key}`] = a.value;
      return done(undefined);
    case 'cache_get':
      return m.cache[`${a.origin}|${a.key}`] ?? null;
    case 'outbox_add': {
      const id = (m.outbox.at(-1)?.id ?? 0) + 1;
      m.outbox.push({ id, origin: a.origin, method: a.method, path: a.path, body: a.body, created: now });
      return done(id);
    }
    case 'outbox_list':
      return m.outbox.filter((o) => o.origin === a.origin);
    case 'outbox_remove':
      m.outbox = m.outbox.filter((o) => o.id !== a.id);
      return done(undefined);
    case 'backup_snapshot': {
      const name = `db-${now}-${a.reason}.sqlite`;
      const contents = JSON.stringify({ campaigns: m.campaigns, records: m.records, rolls: m.rolls });
      m.backups[name] = { name, kind: 'database', reason: a.reason, size: contents.length, created: now, contents };
      return done({ ...m.backups[name], contents: undefined });
    }
    case 'backups_list':
      return Object.values(m.backups).map(({ contents: _c, ...b }) => b).sort((x, y) => y.created - x.created);
    case 'backup_write_bundle': {
      const name = `campaign-${now}-${a.reason}.dspire`;
      m.backups[name] = { name, kind: 'campaign', reason: a.reason, size: a.contents.length, created: now, contents: a.contents };
      return done({ ...m.backups[name], contents: undefined });
    }
    case 'backup_read':
      return m.backups[a.name]?.contents ?? '';
    case 'backup_delete':
      delete m.backups[a.name];
      return done(undefined);
    case 'backup_restore_snapshot': {
      const b = m.backups[a.name];
      if (!b) throw new Error('Backup not found.');
      const safety = await browserStore('backup_snapshot', { reason: 'before-restore' });
      const snap = JSON.parse(b.contents);
      Object.assign(m, { campaigns: snap.campaigns, records: snap.records, rolls: snap.rolls });
      return done(safety);
    }
    case 'write_text_file':
    case 'write_binary_file':
      throw new Error('Saving to a file needs the desktop app.');
    case 'read_text_file':
    case 'read_binary_file':
      throw new Error('Opening files needs the desktop app.');
  }
  throw new Error(`Unknown command ${cmd}`);
}

// ------------------------------------------------------------------ file dialogs

export async function saveFileDialog(defaultName: string, contents: string, filters = [{ name: 'DaggerSpire export', extensions: ['dspire'] }]) {
  if (!isTauri) {
    const blob = new Blob([contents], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: defaultName });
    a.click();
    return defaultName;
  }
  const { save: dlg } = await import('@tauri-apps/plugin-dialog');
  const path = await dlg({ defaultPath: defaultName, filters });
  if (!path) return null;
  if (isMobile) await (await import('@tauri-apps/plugin-fs')).writeTextFile(path, contents);
  else await call('write_text_file', { path, contents });
  return path;
}

export async function openTextFileDialog(extensions = ['dspire', 'json']): Promise<{ name: string; text: string } | null> {
  if (!isTauri || isMobile) {
    const file = await pickBrowserFile(extensions.map((e) => `.${e}`).join(','));
    return file && { name: file.name, text: await file.text() };
  }
  const { open } = await import('@tauri-apps/plugin-dialog');
  const path = await open({ multiple: false, filters: [{ name: 'DaggerSpire export', extensions }] });
  if (!path || Array.isArray(path)) return null;
  return { name: String(path).split(/[\\/]/).pop()!, text: await call('read_text_file', { path: String(path) }) };
}

export const toBase64 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown' };

/** Pick a file (image, PDF, text) to upload. Returns bytes and a guessed MIME type. */
export async function pickUpload(kind: 'image' | 'any' = 'any'): Promise<{ name: string; mime: string; bytes: Uint8Array } | null> {
  const exts = kind === 'image' ? ['png', 'jpg', 'jpeg', 'gif', 'webp'] : Object.keys(MIME);
  if (!isTauri || isMobile) {
    const f = await pickBrowserFile(exts.map((e) => `.${e}`).join(','));
    if (!f) return null;
    return { name: f.name, mime: f.type || MIME[f.name.split('.').pop()!.toLowerCase()] || 'application/octet-stream', bytes: new Uint8Array(await f.arrayBuffer()) };
  }
  const { open } = await import('@tauri-apps/plugin-dialog');
  const path = await open({ multiple: false, filters: [{ name: kind === 'image' ? 'Images' : 'Images, PDFs and text', extensions: exts }] });
  if (!path || Array.isArray(path)) return null;
  const name = String(path).split(/[\\/]/).pop()!;
  const b64 = await call('read_binary_file', { path: String(path) });
  return { name, mime: MIME[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream', bytes: fromBase64(b64) };
}

export async function saveBinaryDialog(defaultName: string, bytes: Uint8Array) {
  if (!isTauri) {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([bytes as BlobPart])), download: defaultName });
    a.click();
    return defaultName;
  }
  const { save: dlg } = await import('@tauri-apps/plugin-dialog');
  const path = await dlg({ defaultPath: defaultName });
  if (!path) return null;
  if (isMobile) await (await import('@tauri-apps/plugin-fs')).writeFile(path, bytes);
  else await call('write_binary_file', { path, data: toBase64(bytes) });
  return path;
}

function pickBrowserFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept });
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function openExternal(url: string) {
  if (isTauri) {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    return openUrl(url);
  }
  window.open(url, '_blank', 'noopener');
}
export async function revealPath(path: string) {
  if (!isTauri || isMobile) return;
  const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
  return revealItemInDir(path);
}
