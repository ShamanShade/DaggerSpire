import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BLANKS, KIND_INFO, buildContent, canWrite, hasPerm, isGm as isGmViewer, redact, uid, SRD,
  type CampaignRecord, type CoGmPerm, type KindData, type RecordKind, type Srd, type Viewer, type Visibility, type HomebrewData,
} from '@daggerspire/core';
import type { Backend, Campaign, CampaignEvent, CampaignState, Member, Origin, Roll, RollRequest } from './backend.ts';
import { useApp } from './app.tsx';
import { useToast } from '../ui/kit.tsx';

type Ctx = {
  key: string;
  origin: Origin;
  backend: Backend;
  campaign: Campaign;
  members: Member[];
  onlineIds: string[];
  conversationId?: string | null;
  me: { id: string; name: string };
  viewer: Viewer;
  isGm: boolean;
  /** GM previewing what players see. */
  playerPreview: boolean;
  setPlayerPreview: (on: boolean) => void;
  can: (perm: CoGmPerm) => boolean;
  canEdit: (r: CampaignRecord) => boolean;
  list: <K extends RecordKind>(kind: K) => CampaignRecord<K>[];
  get: <K extends RecordKind = RecordKind>(id: string | undefined | null) => CampaignRecord<K> | undefined;
  create: <K extends RecordKind>(kind: K, data: Partial<KindData[K]>, opts?: { visibility?: Visibility; gm?: Record<string, unknown>; id?: string }) => Promise<CampaignRecord<K>>;
  save: <K extends RecordKind>(r: CampaignRecord<K>) => Promise<CampaignRecord<K>>;
  update: <K extends RecordKind>(r: CampaignRecord<K>, patch: Partial<KindData[K]>) => Promise<CampaignRecord<K>>;
  remove: (r: CampaignRecord) => Promise<void>;
  rolls: Roll[];
  roll: (req: RollRequest) => Promise<Roll | undefined>;
  setState: (patch: Partial<CampaignState>) => Promise<void>;
  content: Srd;
  reload: () => Promise<void>;
  lastRoll: Roll | null;
  voice: { room: string[]; names: Record<string, string>; signal: { from: string; payload: any } | null };
};
const CampaignCtx = createContext<Ctx | null>(null);
export const useCampaign = () => {
  const c = useContext(CampaignCtx);
  if (!c) throw new Error('useCampaign outside a campaign');
  return c;
};
export const useMaybeCampaign = () => useContext(CampaignCtx);

export function CampaignProvider({ campaignKey, children, fallback }: { campaignKey: string; children: ReactNode; fallback: (state: { error?: string; loading: boolean }) => ReactNode }) {
  const app = useApp();
  const toast = useToast();
  const [origin, id] = campaignKey.split(/:(.*)/s) as [Origin, string];
  let backend: Backend | null = null;
  let backendError = '';
  try {
    backend = app.backend(origin);
  } catch (e) {
    backendError = (e as Error).message;
  }
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [onlineIds, setOnline] = useState<string[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [records, setRecords] = useState<Map<string, CampaignRecord>>(new Map());
  const [rolls, setRolls] = useState<Roll[]>([]);
  const [lastRoll, setLastRoll] = useState<Roll | null>(null);
  const [error, setError] = useState('');
  const [playerPreview, setPlayerPreview] = useState(false);
  const [voice, setVoice] = useState<Ctx['voice']>({ room: [], names: {}, signal: null });
  const ownerOf = useRef(new Map<string, string>());

  const load = useCallback(async () => {
    if (!backend) return;
    try {
      const [c, recs, rl] = await Promise.all([backend.getCampaign(id), backend.listRecords(id), backend.listRolls(id)]);
      setCampaign(c.campaign);
      setMembers(c.members);
      setOnline(c.online ?? []);
      setConversationId(c.conversationId ?? null);
      setRecords(new Map(recs.map((r) => [r.id, r])));
      setRolls(rl);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [backend, id]);

  useEffect(() => {
    setCampaign(null);
    void load();
  }, [load]);

  useEffect(() => {
    if (!backend) return;
    return backend.subscribe(id, (e: CampaignEvent) => {
      switch (e.type) {
        case 'record':
          setRecords((m) => new Map(m).set(e.record.id, e.record));
          break;
        case 'recordGone':
          setRecords((m) => {
            const n = new Map(m);
            n.delete(e.id);
            return n;
          });
          break;
        case 'roll':
          setRolls((r) => (r.some((x) => x.id === e.roll.id) ? r : [e.roll, ...r].slice(0, 300)));
          setLastRoll(e.roll);
          break;
        case 'rollsCleared':
          setRolls([]);
          break;
        case 'campaign':
          setCampaign(e.campaign);
          break;
        case 'members':
          setMembers(e.members);
          break;
        case 'presence':
          setOnline(e.online);
          break;
        case 'announcement':
          toast(`📣 ${e.announcement.by}: ${e.announcement.text}`);
          break;
        case 'voice':
          setVoice((v) => ({ ...v, room: e.room, names: { ...v.names, ...(e.names ?? {}) } }));
          break;
        case 'rtc':
          setVoice((v) => ({ ...v, signal: { from: e.from, payload: e.payload } }));
          break;
        case 'removed':
        case 'campaignDeleted':
          setError('You are no longer in this campaign.');
          break;
      }
    });
  }, [backend, id, toast]);

  const me = backend?.me ?? { id: '', name: '' };
  const realViewer: Viewer = useMemo(() => ({ userId: me.id, role: campaign?.role ?? null, perms: campaign?.perms ?? [] }), [me.id, campaign?.role, campaign?.perms]);
  const preview = playerPreview && isGmViewer(realViewer);
  const viewer: Viewer = preview ? { userId: '__preview__', role: 'player' } : realViewer;

  const visible = useMemo(() => {
    if (!preview) return records;
    const out = new Map<string, CampaignRecord>();
    for (const r of records.values()) {
      const v = redact(r, viewer);
      if (v) out.set(v.id, v);
    }
    return out;
  }, [records, preview]);

  const homebrewEntries = useMemo(() => {
    const disabled = new Set(campaign?.settings.homebrewDisabled ?? []);
    return [...visible.values()]
      .filter((r): r is CampaignRecord<'homebrew'> => r.kind === 'homebrew')
      .filter((r) => (r.data as HomebrewData).enabled !== false && !disabled.has((r.data as HomebrewData).collectionName))
      .map((r) => ({ id: r.id, collection: r.data.collection, entry: r.data.entry }));
  }, [visible, campaign?.settings.homebrewDisabled]);
  const content = useMemo(() => (homebrewEntries.length ? buildContent(homebrewEntries, SRD) : SRD), [homebrewEntries]);

  if (!backend || !campaign) return <>{fallback({ error: backendError || error, loading: !error && !backendError })}</>;

  const ctx: Ctx = {
    key: campaignKey,
    origin,
    backend,
    campaign,
    members,
    onlineIds,
    conversationId,
    me,
    viewer,
    isGm: isGmViewer(viewer),
    playerPreview: preview,
    setPlayerPreview,
    can: (perm) => hasPerm(viewer, perm),
    canEdit: (r) => !preview && (canWrite(r.kind, r.ownerId, realViewer, r) || (r.kind === 'character' && isGmViewer(realViewer))),
    list: <K extends RecordKind>(kind: K) => [...visible.values()].filter((r) => r.kind === kind) as CampaignRecord<K>[],
    get: (rid) => (rid ? (visible.get(rid) as never) : undefined),
    create: async (kind, data, opts = {}) => {
      const blank = BLANKS[kind]() as object;
      const rec = {
        id: opts.id ?? uid(), campaignId: id, kind, ownerId: me.id, visibility: opts.visibility ?? KIND_INFO[kind].defaultVisibility, sharedWith: [],
        data: { ...blank, ...data }, gm: opts.gm, rev: 0, createdAt: Date.now(), updatedAt: Date.now(),
      } as unknown as CampaignRecord;
      ownerOf.current.set(rec.id, me.id);
      const saved = await backend.saveRecord(rec, { isNew: true });
      setRecords((m) => new Map(m).set(saved.id, saved));
      return saved as never;
    },
    save: async (r) => {
      const saved = await backend.saveRecord(r, { isNew: false });
      setRecords((m) => new Map(m).set(saved.id, saved));
      return saved as never;
    },
    update: async (r, patch) => {
      const next = { ...r, data: { ...r.data, ...patch } };
      setRecords((m) => new Map(m).set(r.id, next)); // optimistic
      const saved = await backend.saveRecord(next, { isNew: false });
      setRecords((m) => new Map(m).set(saved.id, saved));
      return saved as never;
    },
    remove: async (r) => {
      await backend.deleteRecord(r);
      setRecords((m) => {
        const n = new Map(m);
        n.delete(r.id);
        return n;
      });
    },
    rolls,
    roll: async (req) => {
      try {
        const r = await backend.roll(id, req);
        setRolls((x) => (x.some((y) => y.id === r.id) ? x : [r, ...x]));
        setLastRoll(r);
        return r;
      } catch (e) {
        toast((e as Error).message, 'error');
      }
    },
    setState: async (patch) => {
      setCampaign((c) => c && { ...c, state: { ...c.state, ...patch } });
      const c = await backend.setState(id, { state: patch });
      setCampaign(c);
    },
    content,
    reload: load,
    lastRoll,
    voice,
  };
  return <CampaignCtx.Provider value={ctx}>{children}</CampaignCtx.Provider>;
}
