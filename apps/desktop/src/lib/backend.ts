/**
 * One interface, two implementations:
 *  - LocalBackend: campaigns on this computer, in the native SQLite store. Works fully offline; you are the GM.
 *  - RemoteBackend: campaigns on a DaggerSpire server, shared live with your table. Reads are cached in the
 *    local store, and edits made while the server is unreachable wait in an outbox and are sent on reconnect.
 * Screens talk to a Backend and never care which one it is.
 */
import {
  applyRoll, derive, describeAction, makeBundle, parseBundle, rekeyBundle, rollAction, rollDamage, rollFormula, uid,
  type CampaignRecord, type CharacterData, type CoGmPerm, type ExportBundle, type RecordKind, type Role, type RollVisibility,
} from '@daggerspire/core';
import { call, fromBase64, toBase64, type BackupMeta, type LocalCampaign } from './native.ts';
import { httpFetch, openSocket, wsUrl, type Socket } from './net.ts';

export type Origin = 'local' | 'remote';
export type Campaign = {
  key: string; id: string; origin: Origin; name: string; description: string; setting: string; coverFileId: string | null;
  visibility: string; houseRules: string; settings: CampaignSettings; state: CampaignState; gmState?: Record<string, unknown>;
  archived: boolean; ownerId: string; role: Role; perms: CoGmPerm[]; created: number; updated: number; memberCount?: number;
};
export type CampaignSettings = {
  partyInventory?: boolean; observersSeeParty?: boolean; playerRollVisibility?: RollVisibility; lockRollVisibility?: boolean;
  homebrewDisabled?: string[]; frame?: string; tone?: string; safety?: string; optionalRules?: string[];
};
export type CampaignState = {
  fear?: number; activeSceneId?: string | null; activeEncounterId?: string | null; liveSessionId?: string | null; spotlight?: string | null;
  announcement?: { id: string; text: string; by: string; at: number } | null; partyGold?: { handfuls: number; bags: number; chests: number }; partyItems?: string[];
};
export type Member = { id: string; name: string; avatarFileId: string | null; role: Role; perms: CoGmPerm[]; online?: boolean; bio?: string };
export type Roll = { id: string; campaignId: string; userId: string; who: string; label: string; visibility: RollVisibility; roll: any; created: number };
export type RollRequest = {
  type: 'action' | 'formula' | 'damage'; label?: string; visibility?: RollVisibility; characterId?: string; apply?: boolean; who?: string;
  modifier?: number; advantage?: -1 | 0 | 1; reaction?: boolean; difficulty?: number | null; formula?: string; critical?: boolean;
};
export type CampaignEvent =
  | { type: 'record'; record: CampaignRecord }
  | { type: 'recordGone'; id: string; kind?: RecordKind }
  | { type: 'roll'; roll: Roll }
  | { type: 'rollsCleared' }
  | { type: 'campaign'; campaign: Campaign }
  | { type: 'members'; members: Member[] }
  | { type: 'announcement'; announcement: { id: string; text: string; by: string; at: number } }
  | { type: 'presence'; online: string[] }
  | { type: 'voice'; userId: string; joined: boolean; room: string[]; names?: Record<string, string> }
  | { type: 'rtc'; from: string; payload: any }
  | { type: 'removed' | 'campaignDeleted' };
export type GlobalEvent = { type: string; [k: string]: any };
export type Me = { id: string; name: string; email?: string; isAdmin?: boolean; verified?: boolean; avatarFileId?: string | null; bio?: string; prefs?: any; totpEnabled?: boolean };

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(status: number, message: string, data: any = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}
export const isOffline = (e: unknown) => e instanceof ApiError && e.status === 0;

export interface Backend {
  readonly origin: Origin;
  readonly me: Me;
  readonly online: boolean;
  listCampaigns(): Promise<Campaign[]>;
  createCampaign(fields: Partial<Campaign> & { name: string }): Promise<Campaign>;
  getCampaign(id: string): Promise<{ campaign: Campaign; members: Member[]; online: string[]; conversationId?: string | null }>;
  updateCampaign(id: string, patch: Partial<Pick<Campaign, 'name' | 'description' | 'setting' | 'houseRules' | 'visibility' | 'coverFileId' | 'settings' | 'archived'>>): Promise<Campaign>;
  setState(id: string, patch: { state?: Partial<CampaignState>; gmState?: Record<string, unknown> }): Promise<Campaign>;
  announce(id: string, text: string, session?: boolean): Promise<void>;
  deleteCampaign(id: string, confirmName: string): Promise<void>;
  duplicateCampaign(id: string): Promise<Campaign>;
  listRecords(campaignId: string | null, kind?: RecordKind): Promise<CampaignRecord[]>;
  saveRecord(rec: CampaignRecord, opts?: { isNew?: boolean }): Promise<CampaignRecord>;
  deleteRecord(rec: CampaignRecord): Promise<void>;
  versions(id: string): Promise<{ rev: number; data: any; gm?: any; created: number; user_name?: string }[]>;
  restoreVersion(id: string, rev: number): Promise<CampaignRecord>;
  trash(campaignId: string | null): Promise<CampaignRecord[]>;
  undelete(id: string): Promise<CampaignRecord>;
  moveToken(scene: CampaignRecord, tokenId: string, x: number, y: number): Promise<CampaignRecord>;
  addDrawing(scene: CampaignRecord, drawing: object): Promise<CampaignRecord>;
  listRolls(campaignId: string): Promise<Roll[]>;
  roll(campaignId: string, req: RollRequest): Promise<Roll>;
  clearRolls(campaignId: string): Promise<void>;
  upload(file: { name: string; mime: string; bytes: Uint8Array }, opts?: { campaignId?: string; gmOnly?: boolean }): Promise<{ id: string; name: string; mime: string }>;
  fileBytes(id: string): Promise<{ bytes: Uint8Array; mime: string; name: string }>;
  exportCampaign(id: string, playerSafe: boolean): Promise<ExportBundle>;
  importCampaign(bundle: ExportBundle): Promise<Campaign>;
  campaignBackups(id: string): Promise<{ id: string; reason: string; created: number; size: number }[]>;
  createCampaignBackup(id: string): Promise<void>;
  restoreCampaignBackup(id: string, backupId: string): Promise<void>;
  subscribe(campaignId: string, fn: (e: CampaignEvent) => void): () => void;
  onGlobal(fn: (e: GlobalEvent) => void): () => void;
  sendRealtime(msg: object): void;
}

// ------------------------------------------------------------------ shared helpers

class Emitter {
  campaign = new Map<string, Set<(e: CampaignEvent) => void>>();
  global = new Set<(e: GlobalEvent) => void>();
  emit(campaignId: string, e: CampaignEvent) {
    this.campaign.get(campaignId)?.forEach((fn) => fn(e));
  }
  sub(campaignId: string, fn: (e: CampaignEvent) => void) {
    if (!this.campaign.has(campaignId)) this.campaign.set(campaignId, new Set());
    this.campaign.get(campaignId)!.add(fn);
    return () => void this.campaign.get(campaignId)?.delete(fn);
  }
}

/** Builds the roll locally (local campaigns). Remote campaigns roll on the server so nobody can fake it. */
function rollLocally(req: RollRequest) {
  if (req.type === 'action') {
    const r = rollAction({ modifier: req.modifier ?? 0, advantage: req.advantage ?? 0, label: req.label, reaction: req.reaction, difficulty: req.difficulty ?? undefined });
    return { ...r, summary: describeAction(r) };
  }
  if (req.type === 'damage') {
    const r = rollDamage(req.formula ?? '', !!req.critical);
    if (!r) throw new Error('Damage must look like 2d8+3.');
    return r;
  }
  const r = rollFormula(req.formula ?? '');
  if (!r) throw new Error('Dice must look like 2d6+3 or 1d20.');
  return r;
}

// ------------------------------------------------------------------ local

const toCampaign = (c: LocalCampaign, me: Me): Campaign => ({
  key: `local:${c.id}`, id: c.id, origin: 'local', name: c.name, description: c.description, setting: c.setting, coverFileId: c.coverFileId ?? null,
  visibility: 'local', houseRules: c.houseRules, settings: c.settings as CampaignSettings, state: c.state as CampaignState, gmState: c.gmState,
  archived: c.archived, ownerId: me.id, role: 'gm', perms: [], created: c.created, updated: c.updated, memberCount: 1,
});

export class LocalBackend implements Backend {
  readonly origin = 'local' as const;
  readonly online = true;
  private ev = new Emitter();
  me: Me;
  constructor(me: Me) {
    this.me = me;
  }
  async listCampaigns() {
    return (await call('campaigns_list')).map((c) => toCampaign(c, this.me));
  }
  private async raw(id: string) {
    const c = await call('campaign_get', { id });
    if (!c) throw new Error('Campaign not found.');
    return c;
  }
  async createCampaign(f: Partial<Campaign> & { name: string }) {
    const c = await call('campaign_put', {
      campaign: {
        id: uid(), name: f.name, description: f.description ?? '', setting: f.setting ?? '', coverFileId: f.coverFileId ?? null, houseRules: f.houseRules ?? '',
        settings: { partyInventory: true, ...(f.settings ?? {}) }, state: { fear: 0 }, gmState: {}, archived: false, created: 0, updated: 0,
      },
    });
    return toCampaign(c, this.me);
  }
  async getCampaign(id: string) {
    const c = toCampaign(await this.raw(id), this.me);
    return { campaign: c, members: [{ id: this.me.id, name: this.me.name, avatarFileId: this.me.avatarFileId ?? null, role: 'gm' as Role, perms: [], online: true }], online: [this.me.id] };
  }
  async updateCampaign(id: string, patch: Partial<Campaign>) {
    const c = await this.raw(id);
    const next = await call('campaign_put', {
      campaign: { ...c, ...Object.fromEntries(Object.entries(patch).filter(([k]) => ['name', 'description', 'setting', 'houseRules', 'coverFileId', 'settings', 'archived'].includes(k))) },
    });
    const out = toCampaign(next, this.me);
    this.ev.emit(id, { type: 'campaign', campaign: out });
    return out;
  }
  async setState(id: string, patch: { state?: Partial<CampaignState>; gmState?: Record<string, unknown> }) {
    const c = await this.raw(id);
    const state = { ...c.state, ...(patch.state ?? {}) } as CampaignState;
    if (state.fear !== undefined) state.fear = Math.max(0, Math.min(12, Math.round(Number(state.fear) || 0)));
    const next = await call('campaign_put', { campaign: { ...c, state, gmState: { ...c.gmState, ...(patch.gmState ?? {}) } } });
    const out = toCampaign(next, this.me);
    this.ev.emit(id, { type: 'campaign', campaign: out });
    return out;
  }
  async announce(id: string, text: string) {
    const a = { id: uid(), text, by: this.me.name, at: Date.now() };
    await this.setState(id, { state: { announcement: a } });
    this.ev.emit(id, { type: 'announcement', announcement: a });
  }
  async deleteCampaign(id: string, confirmName: string) {
    await call('campaign_delete', { id, confirmName });
  }
  async duplicateCampaign(id: string) {
    const bundle = await this.exportCampaign(id, false);
    return this.importCampaign({ ...bundle, campaign: { ...bundle.campaign!, name: `${bundle.campaign!.name} (copy)` } });
  }
  listRecords(campaignId: string | null, kind?: RecordKind) {
    return call('records_list', { campaignId, kind: kind ?? null });
  }
  async saveRecord(rec: CampaignRecord, _opts?: { isNew?: boolean }) {
    const saved = await call('record_put', { record: rec });
    if (saved.campaignId) this.ev.emit(saved.campaignId, { type: 'record', record: saved });
    return saved;
  }
  async deleteRecord(rec: CampaignRecord) {
    await call('record_delete', { id: rec.id });
    if (rec.campaignId) this.ev.emit(rec.campaignId, { type: 'recordGone', id: rec.id, kind: rec.kind });
  }
  versions(id: string) {
    return call('record_versions', { id }) as Promise<{ rev: number; data: any; gm?: any; created: number }[]>;
  }
  async restoreVersion(id: string, rev: number) {
    const r = await call('record_restore', { id, rev });
    if (r.campaignId) this.ev.emit(r.campaignId, { type: 'record', record: r });
    return r;
  }
  trash(campaignId: string | null) {
    return call('trash_list', { campaignId });
  }
  async undelete(id: string) {
    const r = await call('record_undelete', { id });
    if (r.campaignId) this.ev.emit(r.campaignId, { type: 'record', record: r });
    return r;
  }
  async moveToken(scene: CampaignRecord, tokenId: string, x: number, y: number) {
    const data = scene.data as any;
    return this.saveRecord({ ...scene, data: { ...data, tokens: data.tokens.map((t: any) => (t.id === tokenId ? { ...t, x: Math.round(x), y: Math.round(y) } : t)) } });
  }
  async addDrawing(scene: CampaignRecord, drawing: object) {
    const data = scene.data as any;
    return this.saveRecord({ ...scene, data: { ...data, drawings: [...data.drawings, { id: uid(), layer: 'player', ...drawing }] } });
  }
  async listRolls(campaignId: string) {
    return (await call('rolls_list', { campaignId })) as Roll[];
  }
  async roll(campaignId: string, req: RollRequest) {
    const roll = rollLocally(req);
    let who = req.who || this.me.name;
    if (req.characterId) {
      const rec = await call('record_get', { id: req.characterId });
      if (rec && rec.kind === 'character') {
        const cd = rec.data as CharacterData;
        who = cd.name || who;
        if (req.type === 'action' && req.apply !== false && !(roll as any).reaction) {
          const next = applyRoll(cd, roll as any, derive(cd).hopeMax);
          if (next.hope !== cd.hope || next.stressMarked !== cd.stressMarked) await this.saveRecord({ ...rec, data: next as CharacterData });
        }
      }
    }
    if (req.type === 'action' && req.apply !== false && (roll as any).effects?.fear) {
      const c = await this.raw(campaignId);
      await this.setState(campaignId, { state: { fear: Math.min(12, Number((c.state as CampaignState).fear ?? 0) + 1) } });
    }
    const out: Roll = { id: uid(), campaignId, userId: this.me.id, who, label: req.label ?? '', visibility: req.visibility ?? 'public', roll, created: Date.now() };
    await call('roll_add', { roll: out });
    this.ev.emit(campaignId, { type: 'roll', roll: out });
    return out;
  }
  async clearRolls(campaignId: string) {
    await call('rolls_clear', { campaignId });
    this.ev.emit(campaignId, { type: 'rollsCleared' });
  }
  async upload(file: { name: string; mime: string; bytes: Uint8Array }) {
    return call('file_put', { name: file.name, mime: file.mime, data: toBase64(file.bytes) });
  }
  async fileBytes(id: string) {
    const meta = await call('file_meta', { id });
    return { bytes: fromBase64(await call('file_get', { id })), mime: meta?.mime ?? 'application/octet-stream', name: meta?.name ?? 'file' };
  }
  async exportCampaign(id: string, playerSafe: boolean) {
    const c = await this.raw(id);
    const records = await this.listRecords(id);
    const campaign = { id: c.id, name: c.name, description: c.description, setting: c.setting, coverFileId: c.coverFileId, houseRules: c.houseRules, settings: c.settings, state: c.state, gmState: c.gmState };
    const text = JSON.stringify(records) + JSON.stringify(campaign);
    const files = [];
    for (const f of await call('files_list')) {
      if (text.includes(f.id)) files.push({ id: f.id, name: f.name, mime: f.mime, data: await call('file_get', { id: f.id }) });
    }
    return makeBundle('campaign', records, { campaign, files, rolls: await this.listRolls(id), playerViewer: playerSafe ? { userId: '-', role: 'player' } : undefined, app: 'DaggerSpire desktop' });
  }
  async importCampaign(bundle: ExportBundle) {
    const created = await this.createCampaign({ name: bundle.campaign?.name ?? 'Imported campaign', description: bundle.campaign?.description, setting: bundle.campaign?.setting, houseRules: bundle.campaign?.houseRules, settings: bundle.campaign?.settings as CampaignSettings });
    for (const f of bundle.files) await call('file_put', { name: f.name, mime: f.mime, data: f.data, id: f.id });
    const keyed = rekeyBundle(bundle, uid, this.me.id, created.id);
    for (const r of keyed.records) await call('record_put', { record: r });
    if (bundle.campaign) await this.setState(created.id, { state: { ...(bundle.campaign.state as CampaignState), liveSessionId: null }, gmState: bundle.campaign.gmState });
    return (await this.getCampaign(created.id)).campaign;
  }
  async campaignBackups(id: string) {
    const all = await call('backups_list');
    const mine: { id: string; reason: string; created: number; size: number }[] = [];
    for (const b of all.filter((b) => b.kind === 'campaign')) {
      const head = await call('backup_read', { name: b.name });
      if (head.includes(`"id":"${id}"`)) mine.push({ id: b.name, reason: b.reason, created: b.created, size: b.size });
    }
    return mine;
  }
  async createCampaignBackup(id: string, reason = 'manual') {
    await call('backup_write_bundle', { reason, contents: JSON.stringify(await this.exportCampaign(id, false)) });
  }
  async restoreCampaignBackup(id: string, backupId: string) {
    const bundle = parseBundle(await call('backup_read', { name: backupId }));
    await this.createCampaignBackup(id, 'before-restore');
    const keep = new Set(bundle.records.map((r) => r.id));
    for (const r of await this.listRecords(id)) if (!keep.has(r.id)) await call('record_delete', { id: r.id });
    for (const r of bundle.records) await call('record_put', { record: { ...r, campaignId: id, deletedAt: null } });
    if (bundle.campaign) {
      const c = await this.raw(id);
      await call('campaign_put', { campaign: { ...c, name: bundle.campaign.name, description: bundle.campaign.description, houseRules: bundle.campaign.houseRules, settings: bundle.campaign.settings, state: bundle.campaign.state, gmState: bundle.campaign.gmState ?? {} } });
    }
  }
  subscribe(campaignId: string, fn: (e: CampaignEvent) => void) {
    return this.ev.sub(campaignId, fn);
  }
  onGlobal(fn: (e: GlobalEvent) => void) {
    this.ev.global.add(fn);
    return () => void this.ev.global.delete(fn);
  }
  sendRealtime() {}
}

// ------------------------------------------------------------------ remote

export class RemoteBackend implements Backend {
  readonly origin = 'remote' as const;
  private ev = new Emitter();
  private sock: Socket | null = null;
  private subs = new Set<string>();
  private retry = 0;
  private closed = false;
  online = false;
  statusListeners = new Set<(online: boolean) => void>();
  me: Me;
  server: string;
  token: string;

  constructor(server: string, token: string, me: Me) {
    this.server = server;
    this.token = token;
    this.me = me;
    void this.connect();
  }

  // ---- HTTP
  async req<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    let res: Response;
    try {
      res = await httpFetch(this.server + path, {
        method,
        headers: { authorization: `Bearer ${this.token}`, ...(body instanceof Uint8Array ? {} : { 'content-type': 'application/json' }), ...headers },
        body: body instanceof Uint8Array ? (body as BodyInit) : body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      this.setOnline(false);
      throw new ApiError(0, `Can't reach the server at ${this.server}. You're offline.`);
    }
    const text = await res.text();
    let data: any = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { error: text };
    }
    if (!res.ok) {
      if (res.status === 401) this.ev.global.forEach((fn) => fn({ type: 'signedOut' }));
      throw new ApiError(res.status, data.error ?? `Request failed (${res.status}).`, data);
    }
    return data as T;
  }
  /** GET with an offline fallback to the last cached copy. */
  private async cached<T>(path: string): Promise<T> {
    try {
      const out = await this.req<T>('GET', path);
      void call('cache_put', { origin: this.server, key: path, value: out }).catch(() => {});
      return out;
    } catch (e) {
      if (!isOffline(e)) throw e;
      const c = await call('cache_get', { origin: this.server, key: path });
      if (c == null) throw e;
      return c as T;
    }
  }
  private campaign = (c: any): Campaign => ({ ...c, key: `remote:${c.id}`, origin: 'remote' });

  listCampaigns = async () => (await this.cached<any[]>('/api/campaigns')).map(this.campaign);
  createCampaign = async (f: Partial<Campaign> & { name: string }) => this.campaign(await this.req('POST', '/api/campaigns', f));
  getCampaign = async (id: string) => {
    const r = await this.cached<any>(`/api/campaigns/${id}`);
    return { ...r, campaign: this.campaign(r.campaign) };
  };
  updateCampaign = async (id: string, patch: object) => this.campaign(await this.req('PATCH', `/api/campaigns/${id}`, patch));
  setState = async (id: string, patch: object) => this.campaign(await this.req('PATCH', `/api/campaigns/${id}/state`, patch));
  announce = async (id: string, text: string, session = false) => void (await this.req('POST', `/api/campaigns/${id}/announce`, { text, session }));
  deleteCampaign = async (id: string, confirmName: string) => void (await this.req('DELETE', `/api/campaigns/${id}`, { confirmName }));
  duplicateCampaign = async (id: string) => this.campaign(await this.req('POST', `/api/campaigns/${id}/duplicate`, {}));
  listRecords = async (campaignId: string | null, kind?: RecordKind) =>
    campaignId ? this.cached<CampaignRecord[]>(`/api/campaigns/${campaignId}/records${kind ? `?kind=${kind}` : ''}`) : this.cached<CampaignRecord[]>(`/api/library${kind ? `?kind=${kind}` : ''}`);

  async saveRecord(rec: CampaignRecord, opts: { isNew?: boolean } = {}) {
    const isNew = opts.isNew ?? rec.rev === 0;
    const path = isNew ? (rec.campaignId ? `/api/campaigns/${rec.campaignId}/records` : '/api/library') : `/api/records/${rec.id}`;
    const body = isNew
      ? { id: rec.id, kind: rec.kind, data: rec.data, gm: rec.gm, visibility: rec.visibility, sharedWith: rec.sharedWith }
      : { data: rec.data, gm: rec.gm ?? null, visibility: rec.visibility, sharedWith: rec.sharedWith, campaignId: rec.campaignId };
    try {
      return await this.req<CampaignRecord>(isNew ? 'POST' : 'PUT', path, body);
    } catch (e) {
      if (!isOffline(e)) throw e;
      // Offline: queue it and carry on with the local copy; sent when the connection returns.
      await call('outbox_add', { origin: this.server, method: isNew ? 'POST' : 'PUT', path, body });
      const optimistic = { ...rec, rev: rec.rev || 1, updatedAt: Date.now() };
      if (rec.campaignId) this.ev.emit(rec.campaignId, { type: 'record', record: optimistic });
      return optimistic;
    }
  }
  deleteRecord = async (rec: CampaignRecord) => void (await this.req('DELETE', `/api/records/${rec.id}`, { confirm: true }));
  versions = (id: string) => this.req<any[]>('GET', `/api/records/${id}/versions`);
  restoreVersion = (id: string, rev: number) => this.req<CampaignRecord>('POST', `/api/records/${id}/restore`, { rev });
  trash = (campaignId: string | null) => (campaignId ? this.req<CampaignRecord[]>('GET', `/api/campaigns/${campaignId}/trash`) : Promise.resolve([]));
  undelete = (id: string) => this.req<CampaignRecord>('POST', `/api/records/${id}/undelete`, {});
  moveToken = (scene: CampaignRecord, tokenId: string, x: number, y: number) => this.req<CampaignRecord>('POST', `/api/records/${scene.id}/move-token`, { tokenId, x, y });
  addDrawing = (scene: CampaignRecord, drawing: object) => this.req<CampaignRecord>('POST', `/api/records/${scene.id}/drawings`, { drawing });
  listRolls = (campaignId: string) => this.cached<Roll[]>(`/api/campaigns/${campaignId}/rolls`);
  roll = (campaignId: string, req: RollRequest) => this.req<Roll>('POST', `/api/campaigns/${campaignId}/rolls`, req);
  clearRolls = async (campaignId: string) => void (await this.req('DELETE', `/api/campaigns/${campaignId}/rolls`));
  upload = (file: { name: string; mime: string; bytes: Uint8Array }, opts: { campaignId?: string; gmOnly?: boolean } = {}) =>
    this.req('POST', '/api/files', file.bytes, {
      'content-type': file.mime, 'x-filename': encodeURIComponent(file.name),
      ...(opts.campaignId ? { 'x-campaign-id': opts.campaignId } : {}), ...(opts.gmOnly ? { 'x-gm-only': 'true' } : {}),
    });
  async fileBytes(id: string) {
    const res = await httpFetch(`${this.server}/api/files/${id}`, { headers: { authorization: `Bearer ${this.token}` } }).catch(() => null);
    if (!res?.ok) throw new Error('File not available.');
    const name = decodeURIComponent(res.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'file');
    return { bytes: new Uint8Array(await res.arrayBuffer()), mime: res.headers.get('content-type') ?? 'application/octet-stream', name };
  }
  exportCampaign = (id: string, playerSafe: boolean) => this.req<ExportBundle>('GET', `/api/campaigns/${id}/export?playerSafe=${playerSafe}`);
  importCampaign = async (bundle: ExportBundle) => this.campaign(await this.req('POST', '/api/campaigns/import', { bundle }));
  campaignBackups = (id: string) => this.req<any[]>('GET', `/api/campaigns/${id}/backups`);
  createCampaignBackup = async (id: string) => void (await this.req('POST', `/api/campaigns/${id}/backups`, {}));
  restoreCampaignBackup = async (id: string, backupId: string) => void (await this.req('POST', `/api/campaigns/${id}/backups/${backupId}/restore`, {}));

  // ---- realtime
  private setOnline(on: boolean) {
    if (this.online === on) return;
    this.online = on;
    this.statusListeners.forEach((fn) => fn(on));
  }
  private async connect() {
    if (this.closed) return;
    try {
      this.sock = await openSocket(wsUrl(this.server), (t) => this.onMessage(t), () => this.onClose());
      this.sock.send(JSON.stringify({ type: 'hello', token: this.token }));
    } catch {
      this.onClose();
    }
  }
  private onClose() {
    this.sock = null;
    this.setOnline(false);
    if (this.closed) return;
    const wait = Math.min(30_000, 1000 * 2 ** this.retry++);
    setTimeout(() => void this.connect(), wait);
  }
  private onMessage(text: string) {
    let m: any;
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    if (m.type === 'ready') {
      this.retry = 0;
      this.setOnline(true);
      for (const cid of this.subs) this.sock?.send(JSON.stringify({ type: 'subscribe', campaignId: cid }));
      void this.flushOutbox();
      return;
    }
    const cid = m.campaignId ?? m.record?.campaignId ?? m.roll?.campaignId ?? m.campaign?.id;
    if (m.type === 'campaign') m.campaign = this.campaign(m.campaign);
    if (m.type === 'presence' && Array.isArray(m.online) && cid) return this.ev.emit(cid, { type: 'presence', online: m.online });
    if (m.type === 'subscribed') return this.ev.emit(cid, { type: 'presence', online: m.online });
    if (['record', 'recordGone', 'roll', 'rollsCleared', 'campaign', 'members', 'announcement', 'voice', 'rtc', 'removed', 'campaignDeleted'].includes(m.type)) {
      if (m.type === 'recordGone') {
        // recordGone has no campaign id: deliver to every subscribed campaign (ids are unique).
        for (const c of this.subs) this.ev.emit(c, m);
      } else if (cid) this.ev.emit(cid, m);
    }
    this.ev.global.forEach((fn) => fn(m));
  }
  /** Sends edits made while offline. Edits the server refuses (e.g. permissions changed) are dropped and reported. */
  async flushOutbox() {
    const items = await call('outbox_list', { origin: this.server }).catch(() => []);
    for (const it of items) {
      try {
        await this.req(it.method, it.path, it.body);
        await call('outbox_remove', { id: it.id });
      } catch (e) {
        if (isOffline(e)) return;
        await call('outbox_remove', { id: it.id });
        this.ev.global.forEach((fn) => fn({ type: 'outboxRejected', error: (e as Error).message }));
      }
    }
    if (items.length) this.ev.global.forEach((fn) => fn({ type: 'outboxFlushed', count: items.length }));
  }
  subscribe(campaignId: string, fn: (e: CampaignEvent) => void) {
    this.subs.add(campaignId);
    this.sock?.send(JSON.stringify({ type: 'subscribe', campaignId }));
    const off = this.ev.sub(campaignId, fn);
    return () => {
      off();
      if (!this.ev.campaign.get(campaignId)?.size) {
        this.subs.delete(campaignId);
        this.sock?.send(JSON.stringify({ type: 'unsubscribe', campaignId }));
      }
    };
  }
  onGlobal(fn: (e: GlobalEvent) => void) {
    this.ev.global.add(fn);
    return () => void this.ev.global.delete(fn);
  }
  sendRealtime(msg: object) {
    this.sock?.send(JSON.stringify(msg));
  }
  close() {
    this.closed = true;
    this.sock?.close();
  }
}

export type BackupInfo = BackupMeta;
export { parseBundle };
