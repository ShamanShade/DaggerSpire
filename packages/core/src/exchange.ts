/**
 * The portable DaggerSpire export format (.dspire). Plain JSON, documented in docs/EXPORT_FORMAT.md.
 * Every export (campaign, character, homebrew collection, session) uses the same envelope so any of them
 * can be imported back, on any device, local or online.
 */
import { RECORD_KINDS, redact, type CampaignRecord, type RecordKind, type Viewer } from './records.ts';

export const EXPORT_FORMAT = 'daggerspire-export';
export const EXPORT_VERSION = 1;

export type ExportCampaign = {
  id: string;
  name: string;
  description: string;
  setting: string;
  coverFileId?: string | null;
  houseRules: string;
  settings: Record<string, unknown>;
  state: Record<string, unknown>;
  gmState?: Record<string, unknown>;
};
export type ExportFile = { id: string; name: string; mime: string; data: string /* base64 */ };
export type ExportBundle = {
  format: typeof EXPORT_FORMAT;
  version: number;
  scope: 'campaign' | 'character' | 'homebrew' | 'session' | 'records';
  exportedAt: string;
  app: string;
  /** true when GM-only content was removed (player-facing export). */
  playerSafe: boolean;
  campaign?: ExportCampaign;
  records: CampaignRecord[];
  rolls?: unknown[];
  files: ExportFile[];
};

export function makeBundle(scope: ExportBundle['scope'], records: CampaignRecord[], opts: { campaign?: ExportCampaign; files?: ExportFile[]; rolls?: unknown[]; playerViewer?: Viewer; app?: string } = {}): ExportBundle {
  const v = opts.playerViewer;
  const recs = v ? records.map((r) => redact(r, v)).filter((r): r is CampaignRecord => !!r) : records;
  const campaign = opts.campaign && v ? { ...opts.campaign, gmState: undefined } : opts.campaign;
  // Player-safe exports only carry files that a remaining record points at.
  const used = JSON.stringify(recs) + JSON.stringify(campaign ?? {});
  const files = (opts.files ?? []).filter((f) => !v || used.includes(f.id));
  return {
    format: EXPORT_FORMAT, version: EXPORT_VERSION, scope, exportedAt: new Date().toISOString(), app: opts.app ?? 'DaggerSpire',
    playerSafe: !!v, campaign, records: recs.filter((r) => !r.deletedAt), rolls: opts.rolls, files,
  };
}

/** Validates an untrusted bundle (from a file someone sent you). Throws a readable error. */
export function parseBundle(text: string): ExportBundle {
  let b: ExportBundle;
  try {
    b = JSON.parse(text);
  } catch {
    throw new Error('That file is not a DaggerSpire export (not JSON).');
  }
  if (!b || b.format !== EXPORT_FORMAT) throw new Error('That file is not a DaggerSpire export.');
  if (typeof b.version !== 'number' || b.version > EXPORT_VERSION) throw new Error(`This export was made by a newer version (format ${b.version}). Update the app to import it.`);
  if (!Array.isArray(b.records)) throw new Error('Export has no records.');
  for (const r of b.records) {
    if (!r || typeof r.id !== 'string' || !RECORD_KINDS.includes(r.kind as RecordKind) || typeof r.data !== 'object' || !r.data)
      throw new Error('Export contains a damaged record.');
  }
  b.files = Array.isArray(b.files) ? b.files.filter((f) => f && typeof f.id === 'string' && typeof f.data === 'string') : [];
  return b;
}

/**
 * Re-keys an import so it never overwrites existing data: new ids for every record (and the campaign),
 * with references inside record and campaign data (ids, homebrew ids, ds:// links) rewritten to match.
 */
export function rekeyBundle(b: ExportBundle, newId: () => string, ownerId: string, campaignId: string | null): ExportBundle {
  const map = new Map<string, string>();
  for (const r of b.records) {
    const id = newId();
    map.set(r.id, id);
    if (r.kind === 'homebrew') map.set(`hb-${r.id}`, `hb-${id}`); // the id buildContent gives the entry
  }
  if (b.campaign) map.set(b.campaign.id, campaignId ?? newId());
  const rewrite = (v: unknown): unknown => {
    if (typeof v === 'string') return map.get(v) ?? v.replace(/(ds:\/\/\w+\/)([\w-]+)/g, (_, link, id) => link + (map.get(id) ?? id));
    if (Array.isArray(v)) return v.map(rewrite);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewrite(x)]));
    return v;
  };
  const now = Date.now();
  return {
    ...b,
    campaign: b.campaign && (rewrite(b.campaign) as ExportCampaign),
    records: b.records.map((r) => ({
      ...r,
      id: map.get(r.id)!,
      campaignId,
      ownerId,
      data: rewrite(r.data) as CampaignRecord['data'],
      gm: r.gm && (rewrite(r.gm) as Record<string, unknown>),
      rev: 1,
      createdAt: r.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
    })),
  };
}
