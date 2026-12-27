/**
 * Campaign records: every piece of campaign content (characters, NPCs, quests, scenes, notes, ...) is a record
 * with a kind, an owner, a visibility and two data blobs: `data` (what readers may see) and `gm` (GM-only).
 *
 * `redact` is the single gate between GM data and everyone else. The server runs it on every response and
 * every live event; the desktop app runs it for "view as player" and for player-facing exports.
 */
import type { Character } from './types.ts';
import type { Encounter } from './rules.ts';

// ------------------------------------------------------------------ roles & permissions

export type Role = 'gm' | 'cogm' | 'player' | 'observer';
export const ROLE_LABELS: Record<Role, string> = { gm: 'Game Master', cogm: 'Co-Game Master', player: 'Player', observer: 'Observer' };

/** What a Co-GM may do; the GM picks these per Co-GM. A Co-GM always sees GM-only content. */
export const COGM_PERMS = {
  content: 'Create and edit NPCs, quests, world, lore and notes',
  encounters: 'Run encounters and adversaries',
  tabletop: 'Edit scenes, tokens and fog',
  members: 'Invite and remove players',
  sessions: 'Start, pause and end sessions',
  handouts: 'Share handouts',
  settings: 'Change campaign settings',
} as const;
export type CoGmPerm = keyof typeof COGM_PERMS;

export type Viewer = { userId: string; role: Role | null; perms?: CoGmPerm[] };
export const isGm = (v: Viewer) => v.role === 'gm' || v.role === 'cogm';
export const hasPerm = (v: Viewer, p: CoGmPerm) => v.role === 'gm' || (v.role === 'cogm' && !!v.perms?.includes(p));

// ------------------------------------------------------------------ record kinds

export type Visibility = 'gm' | 'party' | 'private' | 'users';
export const VISIBILITY_LABELS: Record<Visibility, string> = {
  gm: 'GM only',
  party: 'Whole table',
  private: 'Only me',
  users: 'Me, the GMs and chosen players',
};

export type Link = { kind: RecordKind; id: string };
export type Objective = { id: string; text: string; done: boolean; optional?: boolean; hidden?: boolean; stage?: number };
export type Reward = { id: string; text: string; revealed: boolean };

export type NpcData = {
  name: string; portrait?: string; description: string; personality: string; background: string; occupation: string;
  factionId?: string; locationId?: string; dialogue: string; tags: string[]; custom: { label: string; value: string }[];
  adversaryId?: string; template?: boolean;
};
export type QuestData = {
  name: string; type: 'main' | 'side' | 'personal' | 'party'; status: 'available' | 'active' | 'complete' | 'failed' | 'archived';
  description: string; stages: string[]; objectives: Objective[]; rewards: Reward[]; assignedTo: string[]; giverNpcId?: string; locationId?: string;
};
export type LocationData = {
  name: string; type: 'world' | 'region' | 'kingdom' | 'city' | 'village' | 'dungeon' | 'landmark' | 'other'; parentId?: string;
  description: string; image?: string; mapId?: string; x?: number; y?: number; tags: string[];
};
export type FactionData = { name: string; type: 'faction' | 'organization' | 'religion' | 'culture' | 'guild'; description: string; goals: string; image?: string; tags: string[] };
export type LoreData = { title: string; category: string; body: string; tags: string[] };
/** One part of the campaign's story: an act, chapter or beat, read in `act` then `order` order. */
export type StoryData = { title: string; act: string; order: number; status: 'planned' | 'playing' | 'done'; summary: string; body: string; tags: string[]; /** Names the writer dismissed from the chapter's element list. */ ignoredNames?: string[] };
export type EventData = { title: string; date: string; order: number; era?: string; body: string; tags: string[] };
export type NoteData = {
  title: string; scope: 'personal' | 'character' | 'gm' | 'campaign' | 'session' | 'npc' | 'location' | 'quest' | 'lore';
  folder: string; body: string; tags: string[]; attachedTo?: Link; pinned?: boolean;
};
export type HandoutData = { title: string; body: string; fileId?: string; fileName?: string; mime?: string; downloadable: boolean; folder: string };
export type SessionData = {
  title: string; number: number; plannedAt?: string; description: string; status: 'planned' | 'live' | 'paused' | 'done';
  startedAt?: number; endedAt?: number; pausedMs?: number; pausedAt?: number;
  plannedEvents: { id: string; text: string; done: boolean }[]; encounterIds: string[]; handoutIds: string[]; reminders: string[];
  summary: string; discoveries: string; rewards: string; advancement: string; nextPrep: string; questUpdates: string;
};
export type EncounterData = Encounter & {
  name: string; status: 'prepared' | 'active' | 'done'; difficulty: 'easy' | 'standard' | 'hard' | 'deadly';
  sceneId?: string; notes: string; partyIds: string[]; spotlight?: string | null; log: { at: number; text: string }[];
};
export type GridType = 'square' | 'hex' | 'none';
export type Token = {
  id: string; name: string; image?: string; color: string; x: number; y: number; size: number;
  hidden: boolean; locked: boolean; characterId?: string; adversaryKey?: string; controlledBy: string[]; label?: string;
};
export type Drawing = { id: string; layer: 'gm' | 'player'; tool: 'pen' | 'rect' | 'circle' | 'text'; points: number[]; color: string; width: number; text?: string };
export type Pin = { id: string; x: number; y: number; label: string; note: string; hidden: boolean; link?: Link };
export type SceneData = {
  name: string; background?: string; width: number; height: number;
  grid: { type: GridType; size: number; color: string; opacity: number; offsetX: number; offsetY: number };
  tokens: Token[]; drawings: Drawing[]; pins: Pin[];
  fog: { enabled: boolean; revealed: string[] };
  playersCanMove: 'own' | 'all' | 'none'; playersCanDraw: boolean; encounterId?: string; folder: string;
};
export type HomebrewData = { collection: string; entry: Record<string, unknown>; enabled: boolean; collectionName: string };
export type LinkData = { from: Link; to: Link; label: string };
export type CharacterData = Character & { portrait?: string; personality?: string; motivations?: string; history?: string; tokenImage?: string };

export type KindData = {
  character: CharacterData; npc: NpcData; quest: QuestData; location: LocationData; faction: FactionData; lore: LoreData;
  event: EventData; note: NoteData; handout: HandoutData; session: SessionData; encounter: EncounterData; scene: SceneData;
  homebrew: HomebrewData; link: LinkData; story: StoryData;
};
export type RecordKind = keyof KindData;

export const KIND_INFO: Record<RecordKind, { label: string; plural: string; defaultVisibility: Visibility; playersCreate: boolean; perm: CoGmPerm }> = {
  character: { label: 'Character', plural: 'Characters', defaultVisibility: 'party', playersCreate: true, perm: 'content' },
  npc: { label: 'NPC', plural: 'NPCs', defaultVisibility: 'gm', playersCreate: false, perm: 'content' },
  quest: { label: 'Quest', plural: 'Quests', defaultVisibility: 'gm', playersCreate: false, perm: 'content' },
  location: { label: 'Location', plural: 'Locations', defaultVisibility: 'gm', playersCreate: false, perm: 'content' },
  faction: { label: 'Faction', plural: 'Factions', defaultVisibility: 'gm', playersCreate: false, perm: 'content' },
  lore: { label: 'Lore entry', plural: 'Lore', defaultVisibility: 'gm', playersCreate: false, perm: 'content' },
  event: { label: 'Historical event', plural: 'Timeline', defaultVisibility: 'gm', playersCreate: false, perm: 'content' },
  note: { label: 'Note', plural: 'Notes', defaultVisibility: 'private', playersCreate: true, perm: 'content' },
  handout: { label: 'Handout', plural: 'Handouts', defaultVisibility: 'gm', playersCreate: false, perm: 'handouts' },
  session: { label: 'Session', plural: 'Sessions', defaultVisibility: 'gm', playersCreate: false, perm: 'sessions' },
  encounter: { label: 'Encounter', plural: 'Encounters', defaultVisibility: 'gm', playersCreate: false, perm: 'encounters' },
  scene: { label: 'Scene', plural: 'Scenes', defaultVisibility: 'gm', playersCreate: false, perm: 'tabletop' },
  homebrew: { label: 'Homebrew entry', plural: 'Homebrew', defaultVisibility: 'party', playersCreate: true, perm: 'content' },
  link: { label: 'Relationship', plural: 'Relationships', defaultVisibility: 'gm', playersCreate: false, perm: 'content' },
  story: { label: 'Story chapter', plural: 'Story', defaultVisibility: 'gm', playersCreate: false, perm: 'content' },
};
export const RECORD_KINDS = Object.keys(KIND_INFO) as RecordKind[];

export type CampaignRecord<K extends RecordKind = RecordKind> = {
  id: string;
  /** null for records that live outside a campaign (a player's library characters, personal homebrew). */
  campaignId: string | null;
  kind: K;
  ownerId: string;
  visibility: Visibility;
  /** For visibility 'users': who besides the owner and GMs can read it. */
  sharedWith: string[];
  data: KindData[K];
  /** GM-only fields (secrets, hidden stats). Never leaves `redact` for a non-GM. */
  gm?: Record<string, unknown>;
  rev: number;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
};

// ------------------------------------------------------------------ permission checks

/** Can this viewer see the record at all? Private records are only ever visible to their owner, GMs included. */
export function canRead(r: Pick<CampaignRecord, 'ownerId' | 'visibility' | 'sharedWith' | 'kind'>, v: Viewer): boolean {
  if (r.ownerId === v.userId) return true;
  if (r.visibility === 'private') return false;
  if (isGm(v)) return true;
  if (!v.role) return false;
  if (r.visibility === 'party') return v.role !== 'observer' || r.kind !== 'note';
  if (r.visibility === 'users') return r.sharedWith.includes(v.userId);
  return false;
}

/** Can this viewer create or change a record of this kind (owned by ownerId)? */
export function canWrite(kind: RecordKind, ownerId: string, v: Viewer, existing?: Pick<CampaignRecord, 'visibility' | 'ownerId'>): boolean {
  if (v.role === 'observer' || !v.role) return false;
  if (existing && existing.visibility === 'private' && existing.ownerId !== v.userId) return false;
  if (v.role === 'gm') return true;
  if (v.role === 'cogm' && hasPerm(v, KIND_INFO[kind].perm)) return true;
  // Players (and Co-GMs without the permission) can change what they own, of kinds players may create.
  return ownerId === v.userId && KIND_INFO[kind].playersCreate;
}

/** Players may move tokens on a shared scene even though they don't own it. */
export function canMoveToken(scene: SceneData, token: Token, v: Viewer) {
  if (isGm(v) && hasPerm(v, 'tabletop')) return true;
  if (v.role === 'gm') return true;
  if (token.locked || token.hidden || v.role !== 'player') return false;
  if (scene.playersCanMove === 'all') return true;
  if (scene.playersCanMove === 'own') return token.controlledBy.includes(v.userId);
  return false;
}

// ------------------------------------------------------------------ redaction

export const cellKey = (x: number, y: number) => `${x},${y}`;
/** The fog cell a scene point falls in (fog always uses a square grid of the scene's grid size). */
export const fogCell = (s: SceneData, px: number, py: number) => {
  const size = Math.max(8, s.grid.size || 50);
  return cellKey(Math.floor((px - (s.grid.offsetX || 0)) / size), Math.floor((py - (s.grid.offsetY || 0)) / size));
};
export const isFogged = (s: SceneData, px: number, py: number) => s.fog.enabled && !s.fog.revealed.includes(fogCell(s, px, py));

/** The players' copy of a scene: no hidden or fogged tokens/pins, no GM-layer drawings. */
export function playerScene(s: SceneData): SceneData {
  const revealed = new Set(s.fog.revealed);
  const fogged = (x: number, y: number) => s.fog.enabled && !revealed.has(fogCell(s, x, y));
  return {
    ...s,
    tokens: s.tokens.filter((t) => !t.hidden && !fogged(t.x, t.y)),
    pins: s.pins.filter((p) => !p.hidden && !fogged(p.x, p.y)).map((p) => ({ ...p, note: p.note })),
    drawings: s.drawings.filter((d) => d.layer !== 'gm'),
  };
}

/** What players see of an encounter: who is on the field and how hurt they look, not stats or GM notes. */
export function playerEncounter(e: EncounterData): EncounterData {
  return {
    ...e,
    notes: '',
    adversaries: e.adversaries.map((a) => ({ ...a, notes: '', adversaryId: '' })),
    countdowns: e.countdowns.filter((c) => !c.name.startsWith('(GM)')),
    log: e.log.filter((l) => !l.text.startsWith('(GM)')),
  };
}

export function playerQuest(q: QuestData): QuestData {
  return { ...q, objectives: q.objectives.filter((o) => !o.hidden), rewards: q.rewards.filter((r) => r.revealed) };
}

/** Returns the record as this viewer may see it, or null. Never mutates the input. */
export function redact<K extends RecordKind>(r: CampaignRecord<K>, v: Viewer): CampaignRecord<K> | null {
  if (!canRead(r, v)) return null;
  if (isGm(v) || (r.ownerId === v.userId && r.kind !== 'scene' && r.kind !== 'encounter' && r.kind !== 'quest')) return r;
  const out = { ...r, gm: undefined } as CampaignRecord<K>;
  delete out.gm;
  const d = r.data as unknown;
  if (r.kind === 'scene') out.data = playerScene(d as SceneData) as KindData[K];
  if (r.kind === 'encounter') out.data = playerEncounter(d as EncounterData) as KindData[K];
  if (r.kind === 'quest') out.data = playerQuest(d as QuestData) as KindData[K];
  if (r.kind === 'story') out.data = { ...(d as StoryData), ignoredNames: undefined } as KindData[K];
  return out;
}

/** Fields a non-GM may never change on a record they don't own but can interact with. */
export function mergeTokenMove(scene: SceneData, tokenId: string, x: number, y: number, v: Viewer): SceneData {
  const t = scene.tokens.find((k) => k.id === tokenId);
  if (!t) throw new Error('No such token.');
  if (!canMoveToken(scene, t, v)) throw new Error('You cannot move that token.');
  return { ...scene, tokens: scene.tokens.map((k) => (k.id === tokenId ? { ...k, x: Math.round(x), y: Math.round(y) } : k)) };
}

// ------------------------------------------------------------------ rolls

export type RollVisibility = 'public' | 'private' | 'gm';
export const ROLL_VISIBILITY_LABELS: Record<RollVisibility, string> = { public: 'Everyone', private: 'Me and the GMs', gm: 'GMs only (secret)' };
export const canSeeRoll = (r: { userId: string; visibility: RollVisibility }, v: Viewer) =>
  r.visibility === 'public' || isGm(v) || (r.visibility === 'private' && r.userId === v.userId);

// ------------------------------------------------------------------ blanks

export const uid = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

export const BLANKS: { [K in RecordKind]: () => KindData[K] } = {
  character: () => ({}) as CharacterData, // use newCharacter() from rules.ts
  npc: () => ({ name: '', description: '', personality: '', background: '', occupation: '', dialogue: '', tags: [], custom: [] }),
  quest: () => ({ name: '', type: 'side', status: 'available', description: '', stages: [], objectives: [], rewards: [], assignedTo: [] }),
  location: () => ({ name: '', type: 'city', description: '', tags: [] }),
  faction: () => ({ name: '', type: 'faction', description: '', goals: '', tags: [] }),
  lore: () => ({ title: '', category: 'General', body: '', tags: [] }),
  event: () => ({ title: '', date: '', order: 0, body: '', tags: [] }),
  note: () => ({ title: '', scope: 'personal', folder: '', body: '', tags: [] }),
  handout: () => ({ title: '', body: '', downloadable: true, folder: '' }),
  session: () => ({
    title: '', number: 1, description: '', status: 'planned', plannedEvents: [], encounterIds: [], handoutIds: [], reminders: [],
    summary: '', discoveries: '', rewards: '', advancement: '', nextPrep: '', questUpdates: '',
  }),
  encounter: () => ({ name: '', status: 'prepared', difficulty: 'standard', notes: '', partyIds: [], adversaries: [], environmentId: null, countdowns: [], log: [] }),
  scene: () => ({
    name: '', width: 2000, height: 1400, grid: { type: 'square', size: 70, color: '#000000', opacity: 0.25, offsetX: 0, offsetY: 0 },
    tokens: [], drawings: [], pins: [], fog: { enabled: false, revealed: [] }, playersCanMove: 'own', playersCanDraw: false, folder: '',
  }),
  homebrew: () => ({ collection: 'items', entry: {}, enabled: true, collectionName: 'My homebrew' }),
  link: () => ({ from: { kind: 'npc', id: '' }, to: { kind: 'npc', id: '' }, label: '' }),
  story: () => ({ title: '', act: 'Act 1', order: 0, status: 'planned', summary: '', body: '', tags: [] }),
};

export function recordTitle(r: Pick<CampaignRecord, 'kind' | 'data'>): string {
  const d = r.data as Record<string, unknown>;
  if (r.kind === 'homebrew') return String((d.entry as Record<string, unknown>)?.name ?? 'Untitled');
  if (r.kind === 'link') return String(d.label || 'Relationship');
  return String(d.name ?? d.title ?? '') || `Untitled ${KIND_INFO[r.kind].label.toLowerCase()}`;
}

/** Plain-text for search indexes: titles, bodies and tags (rich-text HTML stripped). */
export function searchText(r: Pick<CampaignRecord, 'kind' | 'data'>): string {
  const parts: string[] = [];
  const walk = (v: unknown, depth: number) => {
    if (depth > 3 || v == null) return;
    if (typeof v === 'string') parts.push(v.replace(/<[^>]+>/g, ' '));
    else if (Array.isArray(v)) v.slice(0, 50).forEach((x) => walk(x, depth + 1));
    else if (typeof v === 'object') Object.values(v).forEach((x) => walk(x, depth + 1));
  };
  walk(r.data, 0);
  return parts.join(' ').toLowerCase();
}
