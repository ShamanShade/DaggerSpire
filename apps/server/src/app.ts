import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  KIND_INFO, RECORD_KINDS, canRead, canSeeRoll, canWrite, isGm, hasPerm, mergeTokenMove, redact, rekeyBundle, makeBundle, parseBundle,
  rollAction, rollDamage, rollFormula, describeAction, applyRoll, derive, COGM_PERMS,
  type CampaignRecord, type CoGmPerm, type RecordKind, type Role, type Viewer, type Visibility, type SceneData, type CharacterData, type ExportBundle,
} from '@daggerspire/core';
import { openDb, type Row } from './db.ts';
import { checkPassword, checkTotp, emailCode, hashPassword, joinCode, newId, newTotpSecret, rateLimiter, sha, token } from './security.ts';
import { createMailer, type Mail } from './mail.ts';
import { createRealtime } from './realtime.ts';

export const VERSION = '2.0.0';
const MAX_JSON = 4 * 1024 * 1024;
const MAX_UPLOAD = 25 * 1024 * 1024;
const SESSION_DAYS = 30;
const SHORT_SESSION_HOURS = 24;
const VISIBILITIES: Visibility[] = ['gm', 'party', 'private', 'users'];
const ROLES: Role[] = ['gm', 'cogm', 'player', 'observer'];
const FILE_TYPES: Record<string, (b: Buffer) => boolean> = {
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/gif': (b) => b.subarray(0, 4).toString() === 'GIF8',
  'image/webp': (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
  'application/pdf': (b) => b.subarray(0, 5).toString() === '%PDF-',
  'text/plain': (b) => !b.includes(0),
  'text/markdown': (b) => !b.includes(0),
};
export const NOTIFICATION_TYPES = {
  invite: 'Campaign invitations',
  friend: 'Friend requests',
  session: 'Session reminders and announcements',
  message: 'New messages',
  announcement: 'GM announcements',
  quest: 'Quest updates',
  handout: 'New handouts',
  campaign: 'Campaign updates',
  character: 'Character changes',
} as const;
type NotificationType = keyof typeof NOTIFICATION_TYPES;

export class HttpError extends Error {
  status: number;
  extra?: Row;
  constructor(status: number, message: string, extra?: Row) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

type User = { id: string; email: string; name: string; verified: boolean; isAdmin: boolean; avatarFileId: string | null; bio: string; prefs: Row; totpEnabled: boolean };
type Ctx = { user?: User; sessionId?: string; ip: string; body: Row; query: URLSearchParams; raw?: Buffer; headers: IncomingMessage['headers'] };

export type AppOptions = { dbPath?: string; dataDir?: string; requireVerification?: boolean; mailLog?: (m: Mail) => void };

export function createApp(opts: AppOptions = {}) {
  const dataDir = opts.dataDir ?? process.env.DATA_DIR ?? './data';
  const filesDir = join(dataDir, 'files');
  const backupsDir = join(dataDir, 'backups');
  mkdirSync(filesDir, { recursive: true });
  mkdirSync(backupsDir, { recursive: true });
  const { db, q, one, run, tx } = openDb(opts.dbPath ?? join(dataDir, 'daggerspire.db'));
  const requireVerification = opts.requireVerification ?? process.env.REQUIRE_EMAIL_VERIFICATION === 'true';
  const adminEmails = new Set((process.env.ADMIN_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  const started = Date.now();
  const audit = (userId: string | null, action: string, detail = '') => run('INSERT INTO audit_log (user_id, action, detail, created) VALUES (?, ?, ?, ?)', userId, action, detail.slice(0, 2000), Date.now());
  const mail = createMailer((m) => {
    audit(null, 'mail', `${m.to}: ${m.subject}\n${m.text}`);
    opts.mailLog?.(m);
  });
  const rng = () => randomInt(0, 2 ** 32) / 2 ** 32; // server-side dice so nobody can fake a roll

  // ---------------------------------------------------------------- validation helpers
  const str = (v: unknown, name: string, max = 200, required = true) => {
    if (v == null || v === '') {
      if (required) throw new HttpError(400, `${name} is required.`);
      return '';
    }
    if (typeof v !== 'string' || v.length > max) throw new HttpError(400, `${name} must be text (max ${max} characters).`);
    if (required && !v.trim()) throw new HttpError(400, `${name} is required.`);
    return v.trim();
  };
  const obj = (v: unknown, name: string) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, `${name} must be an object.`);
    return v as Row;
  };
  const email = (v: unknown) => {
    const e = str(v, 'Email', 254).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new HttpError(400, 'Enter a valid email address.');
    return e;
  };
  const password = (v: unknown) => {
    const p = str(v, 'Password', 200);
    if (p.length < 8) throw new HttpError(400, 'Password must be at least 8 characters.');
    return p;
  };
  const json = (s: unknown, fallback: unknown = {}) => {
    try {
      return s == null ? fallback : JSON.parse(String(s));
    } catch {
      return fallback;
    }
  };

  // ---------------------------------------------------------------- shapes
  const userOut = (r: Row): User => ({
    id: r.id as string, email: r.email as string, name: r.name as string, verified: !!r.verified, isAdmin: !!r.is_admin,
    avatarFileId: (r.avatar_file as string) ?? null, bio: r.bio as string, prefs: json(r.prefs), totpEnabled: !!r.totp_enabled,
  });
  const publicUser = (r: Row) => ({ id: r.id as string, name: r.name as string, avatarFileId: (r.avatar_file as string) ?? null, bio: (r.bio as string) ?? '', online: rt.isOnline(r.id as string) });
  const recordOut = (r: Row): CampaignRecord => ({
    id: r.id as string, campaignId: (r.campaign_id as string) ?? null, kind: r.kind as RecordKind, ownerId: r.owner_id as string,
    visibility: r.visibility as Visibility, sharedWith: json(r.shared_with, []), data: json(r.data), gm: r.gm ? json(r.gm) : undefined,
    rev: r.rev as number, createdAt: r.created as number, updatedAt: r.updated as number, deletedAt: (r.deleted as number) ?? null,
  });
  const campaignOut = (r: Row, v: Viewer) => ({
    id: r.id as string, name: r.name as string, description: r.description as string, setting: r.setting as string,
    coverFileId: (r.cover_file as string) ?? null, visibility: r.visibility as string, houseRules: r.house_rules as string,
    settings: json(r.settings), state: json(r.state), ...(isGm(v) ? { gmState: json(r.gm_state) } : {}),
    archived: !!r.archived, ownerId: r.owner_id as string, created: r.created as number, updated: r.updated as number,
    role: v.role, perms: v.perms ?? [],
  });
  const rollOut = (r: Row) => ({ id: r.id, campaignId: r.campaign_id, userId: r.user_id, who: r.who, label: r.label, visibility: r.visibility, roll: json(r.data), created: r.created });
  const membersOf = (campaignId: string) =>
    q('SELECT u.*, m.role, m.perms, m.joined FROM members m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? ORDER BY m.joined', campaignId).map((r) => ({
      ...publicUser(r), role: r.role as Role, perms: json(r.perms, []) as CoGmPerm[], joined: r.joined as number,
    }));

  // ---------------------------------------------------------------- access
  const viewer = (campaignId: string, userId: string): Viewer => {
    const m = one('SELECT role, perms FROM members WHERE campaign_id = ? AND user_id = ?', campaignId, userId);
    return { userId, role: (m?.role as Role) ?? null, perms: json(m?.perms, []) };
  };
  const campaignFor = (id: string, u: User, need?: 'member' | 'gm' | CoGmPerm) => {
    const c = one('SELECT * FROM campaigns WHERE id = ?', id);
    const v = viewer(id, u.id);
    if (!c || !v.role) throw new HttpError(404, 'Campaign not found.');
    if (need === 'gm' && v.role !== 'gm') throw new HttpError(403, 'Only the Game Master can do that.');
    if (need && need !== 'member' && need !== 'gm' && !hasPerm(v, need)) throw new HttpError(403, 'You do not have permission to do that in this campaign.');
    return { c, v };
  };
  const recordFor = (id: string, u: User) => {
    const r = one('SELECT * FROM records WHERE id = ? AND deleted IS NULL', id);
    if (!r) throw new HttpError(404, 'Not found.');
    const rec = recordOut(r);
    const v: Viewer = rec.campaignId ? viewer(rec.campaignId, u.id) : { userId: u.id, role: rec.ownerId === u.id ? 'gm' : null };
    if (!canRead(rec, v)) throw new HttpError(404, 'Not found.');
    return { rec, v };
  };

  // ---------------------------------------------------------------- notifications
  const notify = (userId: string, type: NotificationType, title: string, body = '', link: Row | null = null) => {
    const u = one('SELECT prefs FROM users WHERE id = ?', userId);
    if (!u) return;
    const prefs = json(u.prefs) as { notifications?: Record<string, boolean> };
    if (prefs.notifications?.[type] === false) return;
    const n = { id: newId(), type, title: title.slice(0, 200), body: body.slice(0, 1000), link, read: false, created: Date.now() };
    run('INSERT INTO notifications (id, user_id, type, title, body, link, read, created) VALUES (?, ?, ?, ?, ?, ?, 0, ?)', n.id, userId, type, n.title, n.body, link && JSON.stringify(link), n.created);
    rt.toUser(userId, { type: 'notification', notification: n });
  };
  const notifyCampaign = (campaignId: string, except: string | null, type: NotificationType, title: string, body = '', link: Row | null = null, onlyIds?: string[]) => {
    for (const m of q('SELECT user_id FROM members WHERE campaign_id = ?', campaignId)) {
      const id = m.user_id as string;
      if (id !== except && (!onlyIds || onlyIds.includes(id))) notify(id, type, title, body, { campaignId, ...(link ?? {}) });
    }
  };

  // ---------------------------------------------------------------- realtime fan-out
  const rt = createRealtime({
    userFor: (t) => userForToken(t)?.user,
    canSubscribe: (campaignId, userId) => !!viewer(campaignId, userId).role,
    friendsOf: (userId) => q("SELECT friend_id FROM friends WHERE user_id = ? AND status = 'accepted'", userId).map((r) => r.friend_id as string),
    campaignsOf: (userId) => q('SELECT campaign_id FROM members WHERE user_id = ?', userId).map((r) => r.campaign_id as string),
    onSeen: (userId) => run('UPDATE users SET last_seen = ? WHERE id = ?', Date.now(), userId),
  });
  const pushRecord = (rec: CampaignRecord, previous?: CampaignRecord) => {
    if (!rec.campaignId) return rt.toUser(rec.ownerId, { type: 'record', record: rec });
    rt.toCampaign(rec.campaignId, (userId) => {
      const v = viewer(rec.campaignId!, userId);
      const out = rec.deletedAt ? null : redact(rec, v);
      if (out) return { type: 'record', record: out };
      // Tell anyone who could see it before that it's gone (deleted, or made secret).
      if (!previous || redact(previous, v)) return { type: 'recordGone', id: rec.id, kind: rec.kind };
      return null;
    });
  };
  const pushCampaign = (campaignId: string) => {
    const c = one('SELECT * FROM campaigns WHERE id = ?', campaignId);
    if (c) rt.toCampaign(campaignId, (userId) => ({ type: 'campaign', campaign: campaignOut(c, viewer(campaignId, userId)) }));
  };
  const pushMembers = (campaignId: string) => rt.toCampaign(campaignId, () => ({ type: 'members', campaignId, members: membersOf(campaignId) }));

  // ---------------------------------------------------------------- sessions & auth
  const userForToken = (t?: string) => {
    if (!t) return undefined;
    const s = one('SELECT s.id AS sid, s.expires, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?', sha(t));
    if (!s || (s.expires as number) < Date.now() || s.banned) return undefined;
    return { user: userOut(s), sessionId: s.sid as string };
  };
  const newSession = (userId: string, remember: boolean, device: string) => {
    const t = token();
    const now = Date.now();
    const expires = now + (remember ? SESSION_DAYS * 86400_000 : SHORT_SESSION_HOURS * 3600_000);
    run('INSERT INTO sessions (id, token_hash, user_id, device, created, last_used, expires) VALUES (?, ?, ?, ?, ?, ?, ?)', newId(), sha(t), userId, device.slice(0, 120), now, now, expires);
    return { token: t, expires };
  };
  const sendCode = async (u: { id: string; email: string; name: string }, purpose: 'verify' | 'reset') => {
    const code = emailCode();
    run('DELETE FROM email_codes WHERE user_id = ? AND purpose = ?', u.id, purpose);
    run('INSERT INTO email_codes VALUES (?, ?, ?, ?)', sha(code), u.id, purpose, Date.now() + (purpose === 'reset' ? 3600_000 : 7 * 86400_000));
    await mail({
      to: u.email,
      subject: purpose === 'verify' ? 'Verify your DaggerSpire email' : 'Reset your DaggerSpire password',
      text:
        purpose === 'verify'
          ? `Hi ${u.name},\n\nYour verification code is: ${code}\n\nEnter it in DaggerSpire under Settings → Account. It expires in 7 days.`
          : `Hi ${u.name},\n\nYour password reset code is: ${code}\n\nEnter it in DaggerSpire on the "Forgot password" screen. It expires in 1 hour. If you didn't ask for this, ignore this email.`,
    }).catch((e) => console.error('mail failed', e));
  };
  const useCode = (code: string, purpose: 'verify' | 'reset') => {
    const r = one('SELECT * FROM email_codes WHERE code_hash = ? AND purpose = ?', sha(code.trim().toUpperCase()), purpose);
    if (!r || (r.expires as number) < Date.now()) throw new HttpError(400, 'That code is wrong or has expired.');
    run('DELETE FROM email_codes WHERE code_hash = ?', r.code_hash);
    return r.user_id as string;
  };

  // ---------------------------------------------------------------- records
  const writeRecord = (rec: CampaignRecord, userId: string, previous?: CampaignRecord) => {
    const now = Date.now();
    if (previous) {
      run('INSERT INTO record_versions (record_id, rev, data, gm, visibility, user_id, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
        previous.id, previous.rev, JSON.stringify(previous.data), previous.gm ? JSON.stringify(previous.gm) : null, previous.visibility, userId, now);
      // Keep the last 100 versions per record.
      run('DELETE FROM record_versions WHERE record_id = ? AND id NOT IN (SELECT id FROM record_versions WHERE record_id = ? ORDER BY id DESC LIMIT 100)', rec.id, rec.id);
      run('UPDATE records SET visibility = ?, shared_with = ?, data = ?, gm = ?, rev = ?, updated = ?, deleted = ? WHERE id = ?',
        rec.visibility, JSON.stringify(rec.sharedWith), JSON.stringify(rec.data), rec.gm ? JSON.stringify(rec.gm) : null, previous.rev + 1, now, rec.deletedAt ?? null, rec.id);
    } else {
      run('INSERT INTO records (id, campaign_id, kind, owner_id, visibility, shared_with, data, gm, rev, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
        rec.id, rec.campaignId, rec.kind, rec.ownerId, rec.visibility, JSON.stringify(rec.sharedWith), JSON.stringify(rec.data), rec.gm ? JSON.stringify(rec.gm) : null, rec.createdAt || now, now);
    }
    if (rec.campaignId) run('UPDATE campaigns SET updated = ? WHERE id = ?', now, rec.campaignId);
    const saved = recordOut(one('SELECT * FROM records WHERE id = ?', rec.id)!);
    pushRecord(saved, previous);
    return saved;
  };
  const checkRecordInput = (body: Row) => {
    const visibility = (body.visibility ?? undefined) as Visibility | undefined;
    if (visibility !== undefined && !VISIBILITIES.includes(visibility)) throw new HttpError(400, 'Unknown visibility.');
    const sharedWith = body.sharedWith === undefined ? undefined : Array.isArray(body.sharedWith) ? body.sharedWith.filter((x) => typeof x === 'string').slice(0, 50) : [];
    const data = body.data === undefined ? undefined : obj(body.data, 'data');
    const gm = body.gm === undefined ? undefined : body.gm === null ? null : obj(body.gm, 'gm');
    if (JSON.stringify(body).length > 3_000_000) throw new HttpError(413, 'That record is too large.');
    return { visibility, sharedWith: sharedWith as string[] | undefined, data, gm };
  };

  // ---------------------------------------------------------------- files & backups
  const filePath = (id: string) => join(filesDir, id.replace(/[^a-zA-Z0-9-]/g, ''));
  const fileCanRead = (f: Row, u?: User) => {
    if (f.public) return true;
    if (!u) return false;
    if (f.owner_id === u.id || u.isAdmin) return true;
    if (!f.campaign_id) return false;
    const v = viewer(f.campaign_id as string, u.id);
    return !!v.role && (!f.gm_only || isGm(v));
  };
  const referencedFiles = (text: string) => q('SELECT * FROM files').filter((f) => text.includes(f.id as string));
  const campaignBundle = (campaignId: string, playerViewer?: Viewer): ExportBundle => {
    const c = one('SELECT * FROM campaigns WHERE id = ?', campaignId)!;
    const records = q('SELECT * FROM records WHERE campaign_id = ? AND deleted IS NULL', campaignId).map(recordOut);
    const campaign = {
      id: c.id as string, name: c.name as string, description: c.description as string, setting: c.setting as string, coverFileId: c.cover_file as string | null,
      houseRules: c.house_rules as string, settings: json(c.settings), state: json(c.state), gmState: json(c.gm_state),
    };
    const text = JSON.stringify(records) + JSON.stringify(campaign);
    const files = referencedFiles(text)
      .filter((f) => existsSync(filePath(f.id as string)))
      .map((f) => ({ id: f.id as string, name: f.name as string, mime: f.mime as string, data: readFileSync(filePath(f.id as string)).toString('base64') }));
    const rolls = q('SELECT * FROM rolls WHERE campaign_id = ? ORDER BY created DESC LIMIT 500', campaignId).map(rollOut);
    return makeBundle('campaign', records, { campaign, files, rolls: playerViewer ? rolls.filter((r) => r.visibility === 'public') : rolls, playerViewer, app: `DaggerSpire server ${VERSION}` });
  };
  const saveBackup = (campaignId: string, reason: string, userId: string | null) => {
    const bundle = campaignBundle(campaignId);
    const id = newId();
    const dir = join(backupsDir, campaignId);
    mkdirSync(dir, { recursive: true });
    const text = JSON.stringify(bundle);
    writeFileSync(join(dir, `${id}.dspire`), text);
    run('INSERT INTO backups (id, campaign_id, created_by, reason, size, created) VALUES (?, ?, ?, ?, ?, ?)', id, campaignId, userId, reason, text.length, Date.now());
    // Keep the 30 newest automatic backups; manual and safety backups are kept until deleted.
    const old = q("SELECT id FROM backups WHERE campaign_id = ? AND reason = 'automatic' ORDER BY created DESC LIMIT -1 OFFSET 30", campaignId);
    for (const b of old) {
      rmSync(join(dir, `${b.id}.dspire`), { force: true });
      run('DELETE FROM backups WHERE id = ?', b.id);
    }
    return id;
  };
  const importFiles = (bundle: ExportBundle, ownerId: string, campaignId: string | null) => {
    for (const f of bundle.files) {
      if (one('SELECT 1 FROM files WHERE id = ?', f.id)) continue;
      const buf = Buffer.from(f.data, 'base64');
      if (!FILE_TYPES[f.mime]?.(buf) || buf.length > MAX_UPLOAD) continue;
      writeFileSync(filePath(f.id), buf);
      run('INSERT INTO files (id, owner_id, campaign_id, name, mime, size, sha256, gm_only, public, created) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)',
        f.id, ownerId, campaignId, f.name.slice(0, 200), f.mime, buf.length, sha(buf.toString('base64')), Date.now());
    }
  };
  const insertCampaign = (ownerId: string, fields: { name: string; description?: string; setting?: string; visibility?: string; houseRules?: string; settings?: Row; state?: Row; gmState?: Row; coverFileId?: string | null }) => {
    const id = newId();
    const now = Date.now();
    run('INSERT INTO campaigns (id, name, description, setting, cover_file, visibility, house_rules, settings, state, gm_state, owner_id, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, fields.name, fields.description ?? '', fields.setting ?? '', fields.coverFileId ?? null, fields.visibility ?? 'invite', fields.houseRules ?? '',
      JSON.stringify(fields.settings ?? { partyInventory: true, observersSeeParty: true, playerRollVisibility: 'public' }),
      JSON.stringify(fields.state ?? { fear: 0 }), JSON.stringify(fields.gmState ?? {}), ownerId, now, now);
    run("INSERT INTO members (campaign_id, user_id, role, perms, joined) VALUES (?, ?, 'gm', '[]', ?)", id, ownerId, now);
    const conv = newId();
    run("INSERT INTO conversations (id, kind, name, campaign_id, created, updated) VALUES (?, 'campaign', ?, ?, ?, ?)", conv, fields.name, id, now, now);
    run('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)', conv, ownerId);
    return id;
  };
  const addMember = (campaignId: string, userId: string, role: Role) => {
    run('INSERT OR IGNORE INTO members (campaign_id, user_id, role, perms, joined) VALUES (?, ?, ?, ?, ?)', campaignId, userId, role, '[]', Date.now());
    const conv = one("SELECT id FROM conversations WHERE campaign_id = ? AND kind = 'campaign'", campaignId);
    if (conv) run('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)', conv.id, userId);
    run("UPDATE direct_invites SET status = 'accepted' WHERE campaign_id = ? AND user_id = ?", campaignId, userId);
    pushMembers(campaignId);
    rt.refreshSubscriptions(userId);
  };
  const removeMember = (campaignId: string, userId: string) => {
    run('DELETE FROM members WHERE campaign_id = ? AND user_id = ?', campaignId, userId);
    const conv = one("SELECT id FROM conversations WHERE campaign_id = ? AND kind = 'campaign'", campaignId);
    if (conv) run('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?', conv.id, userId);
    rt.unsubscribe(userId, campaignId);
    pushMembers(campaignId);
  };

  // ---------------------------------------------------------------- limits
  const limitAll = rateLimiter(Number(process.env.RATE_LIMIT_PER_MIN ?? 600));
  const limitAuth = rateLimiter(20);
  const limitRolls = rateLimiter(120);

  // ================================================================ routes
  type Handler = (ctx: Ctx, params: string[]) => unknown | Promise<unknown>;
  const routes: { method: string; re: RegExp; auth: boolean; fn: Handler }[] = [];
  const route = (method: string, path: string, fn: Handler, auth = true) =>
    routes.push({ method, re: new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`), auth, fn });
  const me = (ctx: Ctx) => ctx.user!;

  // ---------- health & announcements
  route('GET', '/api/health', () => ({ ok: true, version: VERSION, time: Date.now() }), false);
  route('GET', '/api/announcements', () => q('SELECT * FROM announcements WHERE active = 1 ORDER BY created DESC LIMIT 5'), false);

  // ---------- auth
  route('POST', '/api/auth/register', async (ctx) => {
    if (!limitAuth(ctx.ip)) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
    const e = email(ctx.body.email);
    const pw = password(ctx.body.password);
    const name = str(ctx.body.name, 'Display name', 60);
    if (one('SELECT 1 FROM users WHERE email = ?', e)) throw new HttpError(409, 'That email is already registered.');
    const { salt, hash } = hashPassword(pw);
    const id = newId();
    const first = !one('SELECT 1 FROM users LIMIT 1');
    run('INSERT INTO users (id, email, name, salt, hash, is_admin, created) VALUES (?, ?, ?, ?, ?, ?, ?)', id, e, name, salt, hash, first || adminEmails.has(e) ? 1 : 0, Date.now());
    audit(id, 'register', e);
    await sendCode({ id, email: e, name }, 'verify');
    const s = newSession(id, !!ctx.body.remember, String(ctx.body.device ?? ''));
    return { ...s, user: userOut(one('SELECT * FROM users WHERE id = ?', id)!) };
  }, false);

  route('POST', '/api/auth/login', (ctx) => {
    if (!limitAuth(ctx.ip)) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
    const e = email(ctx.body.email);
    const u = one('SELECT * FROM users WHERE email = ?', e);
    if (!u || !checkPassword(String(ctx.body.password ?? ''), u.salt as string, u.hash as string)) {
      audit(u ? (u.id as string) : null, 'login-failed', e);
      throw new HttpError(401, 'Wrong email or password.');
    }
    if (u.banned) throw new HttpError(403, 'This account has been suspended. Contact the server administrator.');
    if (requireVerification && !u.verified) throw new HttpError(403, 'Verify your email first: enter the code we sent you.', { needsVerification: true });
    if (u.totp_enabled) {
      const code = String(ctx.body.totp ?? '');
      if (!code) throw new HttpError(401, 'Enter the 6-digit code from your authenticator app.', { needsTotp: true });
      if (!checkTotp(u.totp_secret as string, code)) throw new HttpError(401, 'That authenticator code is wrong.', { needsTotp: true });
    }
    audit(u.id as string, 'login', String(ctx.body.device ?? ''));
    return { ...newSession(u.id as string, !!ctx.body.remember, String(ctx.body.device ?? '')), user: userOut(u) };
  }, false);

  route('POST', '/api/auth/logout', (ctx) => {
    run('DELETE FROM sessions WHERE id = ?', ctx.sessionId);
    return { ok: true };
  });
  route('GET', '/api/auth/sessions', (ctx) =>
    q('SELECT id, device, created, last_used, expires FROM sessions WHERE user_id = ? AND expires > ? ORDER BY last_used DESC', me(ctx).id, Date.now()).map((s) => ({ ...s, current: s.id === ctx.sessionId })));
  route('DELETE', '/api/auth/sessions/:id', (ctx, [id]) => {
    run('DELETE FROM sessions WHERE id = ? AND user_id = ?', id, me(ctx).id);
    return { ok: true };
  });
  route('POST', '/api/auth/verify', (ctx) => {
    const userId = useCode(str(ctx.body.code, 'Code', 20), 'verify');
    run('UPDATE users SET verified = 1 WHERE id = ?', userId);
    return { ok: true };
  }, false);
  route('POST', '/api/auth/resend-verification', async (ctx) => {
    if (!limitAuth(ctx.ip)) throw new HttpError(429, 'Too many attempts.');
    await sendCode(me(ctx), 'verify');
    return { ok: true };
  });
  route('POST', '/api/auth/forgot', async (ctx) => {
    if (!limitAuth(ctx.ip)) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
    const u = one('SELECT * FROM users WHERE email = ?', email(ctx.body.email));
    if (u) await sendCode({ id: u.id as string, email: u.email as string, name: u.name as string }, 'reset');
    return { ok: true }; // same answer either way, so emails can't be probed
  }, false);
  route('POST', '/api/auth/reset', (ctx) => {
    if (!limitAuth(ctx.ip)) throw new HttpError(429, 'Too many attempts.');
    const userId = useCode(str(ctx.body.code, 'Code', 20), 'reset');
    const { salt, hash } = hashPassword(password(ctx.body.password));
    run('UPDATE users SET salt = ?, hash = ?, verified = 1 WHERE id = ?', salt, hash, userId);
    run('DELETE FROM sessions WHERE user_id = ?', userId);
    audit(userId, 'password-reset');
    return { ok: true };
  }, false);
  route('POST', '/api/auth/password', (ctx) => {
    const u = one('SELECT * FROM users WHERE id = ?', me(ctx).id)!;
    if (!checkPassword(String(ctx.body.current ?? ''), u.salt as string, u.hash as string)) throw new HttpError(401, 'Your current password is wrong.');
    const { salt, hash } = hashPassword(password(ctx.body.next));
    run('UPDATE users SET salt = ?, hash = ? WHERE id = ?', salt, hash, u.id);
    run('DELETE FROM sessions WHERE user_id = ? AND id != ?', u.id, ctx.sessionId);
    return { ok: true };
  });
  route('POST', '/api/auth/2fa/setup', (ctx) => {
    const u = me(ctx);
    if (u.totpEnabled) throw new HttpError(400, 'Two-factor sign-in is already on.');
    const secret = newTotpSecret();
    run('UPDATE users SET totp_secret = ? WHERE id = ?', secret, u.id);
    return { secret, otpauth: `otpauth://totp/DaggerSpire:${encodeURIComponent(u.email)}?secret=${secret}&issuer=DaggerSpire` };
  });
  route('POST', '/api/auth/2fa/enable', (ctx) => {
    const u = one('SELECT * FROM users WHERE id = ?', me(ctx).id)!;
    if (!u.totp_secret || !checkTotp(u.totp_secret as string, String(ctx.body.code ?? ''))) throw new HttpError(400, 'That code is wrong. Check the time on your phone and try again.');
    run('UPDATE users SET totp_enabled = 1 WHERE id = ?', u.id);
    audit(u.id as string, '2fa-on');
    return { ok: true };
  });
  route('POST', '/api/auth/2fa/disable', (ctx) => {
    const u = one('SELECT * FROM users WHERE id = ?', me(ctx).id)!;
    if (!checkPassword(String(ctx.body.password ?? ''), u.salt as string, u.hash as string)) throw new HttpError(401, 'Your password is wrong.');
    run('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?', u.id);
    audit(u.id as string, '2fa-off');
    return { ok: true };
  });

  // ---------- profile & dashboard
  route('GET', '/api/me', (ctx) => ({ user: me(ctx), notificationTypes: NOTIFICATION_TYPES }));
  route('PATCH', '/api/me', (ctx) => {
    const u = me(ctx);
    const b = ctx.body;
    if (b.name !== undefined) run('UPDATE users SET name = ? WHERE id = ?', str(b.name, 'Display name', 60), u.id);
    if (b.bio !== undefined) run('UPDATE users SET bio = ? WHERE id = ?', str(b.bio, 'Bio', 1000, false), u.id);
    if (b.avatarFileId !== undefined) {
      const f = b.avatarFileId ? one('SELECT * FROM files WHERE id = ? AND owner_id = ?', b.avatarFileId, u.id) : null;
      if (b.avatarFileId && !f) throw new HttpError(400, 'Upload the picture first.');
      if (f) run('UPDATE files SET public = 1 WHERE id = ?', f.id);
      run('UPDATE users SET avatar_file = ? WHERE id = ?', b.avatarFileId || null, u.id);
    }
    if (b.prefs !== undefined) run('UPDATE users SET prefs = ? WHERE id = ?', JSON.stringify({ ...u.prefs, ...obj(b.prefs, 'prefs') }), u.id);
    return { user: userOut(one('SELECT * FROM users WHERE id = ?', u.id)!) };
  });
  route('DELETE', '/api/me', (ctx) => {
    const u = one('SELECT * FROM users WHERE id = ?', me(ctx).id)!;
    if (!checkPassword(String(ctx.body.password ?? ''), u.salt as string, u.hash as string)) throw new HttpError(401, 'Your password is wrong.');
    if (one("SELECT 1 FROM campaigns c WHERE c.owner_id = ? AND EXISTS (SELECT 1 FROM members m WHERE m.campaign_id = c.id AND m.user_id != ?)", u.id, u.id))
      throw new HttpError(400, 'You still own campaigns with other members. Hand them to another GM or delete them first.');
    for (const c of q('SELECT id FROM campaigns WHERE owner_id = ?', u.id)) run('DELETE FROM campaigns WHERE id = ?', c.id);
    run('DELETE FROM users WHERE id = ?', u.id);
    return { ok: true };
  });
  route('GET', '/api/me/dashboard', (ctx) => {
    const u = me(ctx);
    const campaigns = q('SELECT c.*, m.role, m.perms FROM campaigns c JOIN members m ON m.campaign_id = c.id WHERE m.user_id = ? ORDER BY c.updated DESC', u.id)
      .map((c) => ({ ...campaignOut(c, { userId: u.id, role: c.role as Role, perms: json(c.perms, []) }), memberCount: (one('SELECT COUNT(*) AS n FROM members WHERE campaign_id = ?', c.id)!.n as number) }));
    const ids = campaigns.map((c) => c.id);
    const inCampaigns = (sql: string, extra: unknown[] = []) => (ids.length ? q(sql.replace('$IDS', ids.map(() => '?').join(',')), ...ids, ...extra) : []);
    const visible = (rows: Row[]) => rows.map(recordOut).map((r) => redact(r, viewer(r.campaignId!, u.id))).filter((r): r is CampaignRecord => !!r);
    return {
      campaigns,
      characters: q("SELECT * FROM records WHERE owner_id = ? AND kind = 'character' AND deleted IS NULL ORDER BY updated DESC", u.id).map(recordOut),
      invitations: q("SELECT d.*, c.name AS campaign_name, u.name AS from_name FROM direct_invites d JOIN campaigns c ON c.id = d.campaign_id JOIN users u ON u.id = d.from_id WHERE d.user_id = ? AND d.status = 'pending'", u.id),
      sessions: visible(inCampaigns("SELECT * FROM records WHERE campaign_id IN ($IDS) AND kind = 'session' AND deleted IS NULL ORDER BY updated DESC LIMIT 30")).slice(0, 8),
      activity: visible(inCampaigns('SELECT * FROM records WHERE campaign_id IN ($IDS) AND deleted IS NULL ORDER BY updated DESC LIMIT 60')).slice(0, 15)
        .map((r) => ({ id: r.id, kind: r.kind, campaignId: r.campaignId, updatedAt: r.updatedAt, title: (r.data as Row).name ?? (r.data as Row).title ?? '' })),
      homebrew: q("SELECT * FROM records WHERE owner_id = ? AND kind = 'homebrew' AND deleted IS NULL ORDER BY updated DESC", u.id).map(recordOut),
      friends: q("SELECT u.* FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? AND f.status = 'accepted'", u.id).map(publicUser),
      unread: one('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0', u.id)!.n,
    };
  });
  route('GET', '/api/users/search', (ctx) => {
    const term = str(ctx.query.get('q'), 'Search', 100);
    return q('SELECT * FROM users WHERE (email = ? OR name LIKE ?) AND banned = 0 AND id != ? LIMIT 20', term.toLowerCase(), `%${term}%`, me(ctx).id).map(publicUser);
  });
  route('GET', '/api/users/:id', (ctx, [id]) => {
    const u = one('SELECT * FROM users WHERE id = ?', id);
    if (!u) throw new HttpError(404, 'No such user.');
    return publicUser(u);
  });

  // ---------- friends
  route('GET', '/api/friends', (ctx) => {
    const u = me(ctx);
    return {
      friends: q("SELECT u.* FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? AND f.status = 'accepted' ORDER BY u.name", u.id).map(publicUser),
      incoming: q("SELECT u.* FROM friends f JOIN users u ON u.id = f.user_id WHERE f.friend_id = ? AND f.status = 'pending'", u.id).map(publicUser),
      outgoing: q("SELECT u.* FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? AND f.status = 'pending'", u.id).map(publicUser),
    };
  });
  route('POST', '/api/friends/request', (ctx) => {
    const u = me(ctx);
    const target = ctx.body.userId ? one('SELECT * FROM users WHERE id = ?', ctx.body.userId) : one('SELECT * FROM users WHERE email = ?', email(ctx.body.email));
    if (!target || target.banned) throw new HttpError(404, 'No account with that email.');
    if (target.id === u.id) throw new HttpError(400, "You can't add yourself.");
    const back = one('SELECT status FROM friends WHERE user_id = ? AND friend_id = ?', target.id, u.id);
    if (back) {
      // They already asked us: accept.
      tx(() => {
        run("UPDATE friends SET status = 'accepted' WHERE user_id = ? AND friend_id = ?", target.id, u.id);
        run("INSERT OR REPLACE INTO friends VALUES (?, ?, 'accepted', ?)", u.id, target.id, Date.now());
      });
      notify(target.id as string, 'friend', `${u.name} accepted your friend request`);
      return { status: 'accepted' };
    }
    run("INSERT OR IGNORE INTO friends VALUES (?, ?, 'pending', ?)", u.id, target.id, Date.now());
    notify(target.id as string, 'friend', `${u.name} sent you a friend request`, '', { page: 'friends' });
    return { status: 'pending' };
  });
  route('POST', '/api/friends/:id/accept', (ctx, [id]) => {
    const u = me(ctx);
    if (!one("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'pending'", id, u.id)) throw new HttpError(404, 'No such request.');
    tx(() => {
      run("UPDATE friends SET status = 'accepted' WHERE user_id = ? AND friend_id = ?", id, u.id);
      run("INSERT OR REPLACE INTO friends VALUES (?, ?, 'accepted', ?)", u.id, id, Date.now());
    });
    notify(id, 'friend', `${u.name} accepted your friend request`);
    rt.presenceChanged(u.id);
    return { ok: true };
  });
  route('DELETE', '/api/friends/:id', (ctx, [id]) => {
    const u = me(ctx);
    run('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)', u.id, id, id, u.id);
    return { ok: true };
  });

  // ---------- messages
  const conversationFor = (id: string, u: User) => {
    const c = one('SELECT c.* FROM conversations c JOIN conversation_members m ON m.conversation_id = c.id WHERE c.id = ? AND m.user_id = ?', id, u.id);
    if (!c) throw new HttpError(404, 'Conversation not found.');
    return c;
  };
  const conversationOut = (c: Row, u: User) => {
    const members = q('SELECT u.* FROM conversation_members m JOIN users u ON u.id = m.user_id WHERE m.conversation_id = ?', c.id).map(publicUser);
    const last = one('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created DESC LIMIT 1', c.id);
    const lastRead = (one('SELECT last_read FROM conversation_members WHERE conversation_id = ? AND user_id = ?', c.id, u.id)?.last_read as number) ?? 0;
    const name = c.kind === 'dm' ? members.find((m) => m.id !== u.id)?.name ?? 'Direct message' : (c.name as string);
    return {
      id: c.id, kind: c.kind, name, campaignId: c.campaign_id, members, updated: c.updated, last: last ?? null,
      unread: one('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND created > ? AND user_id != ?', c.id, lastRead, u.id)!.n,
    };
  };
  route('GET', '/api/conversations', (ctx) => {
    const u = me(ctx);
    return q('SELECT c.* FROM conversations c JOIN conversation_members m ON m.conversation_id = c.id WHERE m.user_id = ? ORDER BY c.updated DESC', u.id).map((c) => conversationOut(c, u));
  });
  route('POST', '/api/conversations', (ctx) => {
    const u = me(ctx);
    const ids = [...new Set((Array.isArray(ctx.body.userIds) ? ctx.body.userIds : []).filter((x): x is string => typeof x === 'string'))].filter((x) => x !== u.id).slice(0, 30);
    if (!ids.length) throw new HttpError(400, 'Pick who to message.');
    const friends = new Set(q("SELECT friend_id FROM friends WHERE user_id = ? AND status = 'accepted'", u.id).map((r) => r.friend_id));
    const sharesCampaign = (id: string) => !!one('SELECT 1 FROM members a JOIN members b ON a.campaign_id = b.campaign_id WHERE a.user_id = ? AND b.user_id = ?', u.id, id);
    for (const id of ids) if (!friends.has(id) && !sharesCampaign(id)) throw new HttpError(403, 'You can message friends and people in your campaigns.');
    if (ids.length === 1) {
      const existing = one("SELECT c.* FROM conversations c WHERE c.kind = 'dm' AND (SELECT COUNT(*) FROM conversation_members m WHERE m.conversation_id = c.id AND m.user_id IN (?, ?)) = 2", u.id, ids[0]);
      if (existing) return conversationOut(existing, u);
    }
    const id = newId();
    const now = Date.now();
    tx(() => {
      run('INSERT INTO conversations (id, kind, name, created, updated) VALUES (?, ?, ?, ?, ?)', id, ids.length === 1 ? 'dm' : 'group', str(ctx.body.name, 'Name', 80, false), now, now);
      for (const m of [u.id, ...ids]) run('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)', id, m);
    });
    return conversationOut(one('SELECT * FROM conversations WHERE id = ?', id)!, u);
  });
  route('GET', '/api/conversations/:id/messages', (ctx, [id]) => {
    conversationFor(id, me(ctx));
    const before = Number(ctx.query.get('before') ?? Date.now() + 1);
    return q('SELECT m.*, u.name AS user_name FROM messages m JOIN users u ON u.id = m.user_id WHERE m.conversation_id = ? AND m.created < ? ORDER BY m.created DESC LIMIT 100', id, before).reverse();
  });
  route('POST', '/api/conversations/:id/messages', (ctx, [id]) => {
    const u = me(ctx);
    const c = conversationFor(id, u);
    const body = str(ctx.body.body, 'Message', 4000);
    const m = { id: newId(), conversation_id: id, user_id: u.id, user_name: u.name, body, created: Date.now() };
    run('INSERT INTO messages (id, conversation_id, user_id, body, created) VALUES (?, ?, ?, ?, ?)', m.id, id, u.id, body, m.created);
    run('UPDATE conversations SET updated = ? WHERE id = ?', m.created, id);
    run('UPDATE conversation_members SET last_read = ? WHERE conversation_id = ? AND user_id = ?', m.created, id, u.id);
    for (const r of q('SELECT user_id FROM conversation_members WHERE conversation_id = ?', id)) {
      rt.toUser(r.user_id as string, { type: 'message', message: m });
      if (r.user_id !== u.id && !rt.isOnline(r.user_id as string)) notify(r.user_id as string, 'message', `New message from ${u.name}`, body.slice(0, 120), { page: 'messages', conversationId: id });
    }
    void c;
    return m;
  });
  route('POST', '/api/conversations/:id/read', (ctx, [id]) => {
    conversationFor(id, me(ctx));
    run('UPDATE conversation_members SET last_read = ? WHERE conversation_id = ? AND user_id = ?', Date.now(), id, me(ctx).id);
    return { ok: true };
  });

  // ---------- notifications
  route('GET', '/api/notifications', (ctx) =>
    q('SELECT * FROM notifications WHERE user_id = ? ORDER BY created DESC LIMIT 100', me(ctx).id).map((n) => ({ ...n, read: !!n.read, link: json(n.link, null) })));
  route('POST', '/api/notifications/read', (ctx) => {
    const ids = Array.isArray(ctx.body.ids) ? ctx.body.ids : null;
    if (ids) for (const id of ids) run('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?', id, me(ctx).id);
    else run('UPDATE notifications SET read = 1 WHERE user_id = ?', me(ctx).id);
    return { ok: true };
  });
  route('DELETE', '/api/notifications', (ctx) => {
    run('DELETE FROM notifications WHERE user_id = ? AND read = 1', me(ctx).id);
    return { ok: true };
  });

  // ---------- campaigns
  route('GET', '/api/campaigns', (ctx) => {
    const u = me(ctx);
    return q('SELECT c.*, m.role, m.perms FROM campaigns c JOIN members m ON m.campaign_id = c.id WHERE m.user_id = ? ORDER BY c.archived, c.updated DESC', u.id)
      .map((c) => campaignOut(c, { userId: u.id, role: c.role as Role, perms: json(c.perms, []) }));
  });
  route('POST', '/api/campaigns', (ctx) => {
    const u = me(ctx);
    const b = ctx.body;
    const id = tx(() => insertCampaign(u.id, {
      name: str(b.name, 'Campaign name', 100), description: str(b.description, 'Description', 20000, false), setting: str(b.setting, 'Setting', 200, false),
      visibility: b.visibility === 'friends' ? 'friends' : 'invite', houseRules: str(b.houseRules, 'House rules', 20000, false),
    }));
    audit(u.id, 'campaign-create', id);
    return campaignOut(one('SELECT * FROM campaigns WHERE id = ?', id)!, viewer(id, u.id));
  });
  route('GET', '/api/campaigns/discover', (ctx) => {
    const u = me(ctx);
    return q("SELECT c.* FROM campaigns c JOIN friends f ON f.friend_id = c.owner_id WHERE f.user_id = ? AND f.status = 'accepted' AND c.visibility = 'friends' AND c.archived = 0 AND NOT EXISTS (SELECT 1 FROM members m WHERE m.campaign_id = c.id AND m.user_id = ?)", u.id, u.id)
      .map((c) => ({ id: c.id, name: c.name, description: c.description, setting: c.setting, coverFileId: c.cover_file, ownerId: c.owner_id }));
  });
  route('POST', '/api/campaigns/:id/request-join', (ctx, [id]) => {
    const u = me(ctx);
    const c = one('SELECT * FROM campaigns WHERE id = ?', id);
    if (!c || c.visibility !== 'friends' || !one("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'accepted'", u.id, c.owner_id))
      throw new HttpError(404, 'Campaign not found.');
    addMember(id, u.id, 'player');
    notifyCampaign(id, u.id, 'campaign', `${u.name} joined ${c.name}`, '', null, q("SELECT user_id FROM members WHERE campaign_id = ? AND role IN ('gm','cogm')", id).map((r) => r.user_id as string));
    return { ok: true };
  });
  route('GET', '/api/campaigns/:id', (ctx, [id]) => {
    const u = me(ctx);
    const { c, v } = campaignFor(id, u, 'member');
    return { campaign: campaignOut(c, v), members: membersOf(id), conversationId: one("SELECT id FROM conversations WHERE campaign_id = ? AND kind = 'campaign'", id)?.id ?? null, online: rt.onlineIn(id) };
  });
  route('PATCH', '/api/campaigns/:id', (ctx, [id]) => {
    const u = me(ctx);
    const { v } = campaignFor(id, u, 'settings');
    const b = ctx.body;
    const set = (col: string, val: unknown) => run(`UPDATE campaigns SET ${col} = ?, updated = ? WHERE id = ?`, val, Date.now(), id);
    if (b.name !== undefined) set('name', str(b.name, 'Campaign name', 100));
    if (b.description !== undefined) set('description', str(b.description, 'Description', 20000, false));
    if (b.setting !== undefined) set('setting', str(b.setting, 'Setting', 200, false));
    if (b.houseRules !== undefined) set('house_rules', str(b.houseRules, 'House rules', 20000, false));
    if (b.visibility !== undefined) set('visibility', b.visibility === 'friends' ? 'friends' : 'invite');
    if (b.coverFileId !== undefined) set('cover_file', b.coverFileId || null);
    if (b.settings !== undefined) set('settings', JSON.stringify(obj(b.settings, 'settings')));
    if (b.archived !== undefined) {
      if (v.role !== 'gm') throw new HttpError(403, 'Only the Game Master can archive the campaign.');
      if (b.archived) saveBackup(id, 'before archive', u.id);
      set('archived', b.archived ? 1 : 0);
    }
    pushCampaign(id);
    if (b.name !== undefined) run("UPDATE conversations SET name = ? WHERE campaign_id = ? AND kind = 'campaign'", b.name, id);
    return campaignOut(one('SELECT * FROM campaigns WHERE id = ?', id)!, v);
  });
  route('PATCH', '/api/campaigns/:id/state', (ctx, [id]) => {
    const u = me(ctx);
    const { c, v } = campaignFor(id, u, 'member');
    if (!isGm(v)) throw new HttpError(403, 'Only GMs can change the table state.');
    if (ctx.body.state !== undefined) {
      const next = { ...json(c.state), ...obj(ctx.body.state, 'state') };
      if (next.fear !== undefined) next.fear = Math.max(0, Math.min(12, Math.round(Number(next.fear) || 0)));
      run('UPDATE campaigns SET state = ?, updated = ? WHERE id = ?', JSON.stringify(next), Date.now(), id);
    }
    if (ctx.body.gmState !== undefined) run('UPDATE campaigns SET gm_state = ? WHERE id = ?', JSON.stringify({ ...json(c.gm_state), ...obj(ctx.body.gmState, 'gmState') }), id);
    pushCampaign(id);
    return campaignOut(one('SELECT * FROM campaigns WHERE id = ?', id)!, v);
  });
  route('POST', '/api/campaigns/:id/announce', (ctx, [id]) => {
    const u = me(ctx);
    const { c, v } = campaignFor(id, u, 'member');
    if (!isGm(v)) throw new HttpError(403, 'Only GMs can make announcements.');
    const text = str(ctx.body.text, 'Announcement', 1000);
    const a = { id: newId(), text, by: u.name, at: Date.now() };
    run('UPDATE campaigns SET state = ? WHERE id = ?', JSON.stringify({ ...json(c.state), announcement: a }), id);
    pushCampaign(id);
    rt.toCampaign(id, () => ({ type: 'announcement', campaignId: id, announcement: a }));
    notifyCampaign(id, u.id, ctx.body.session ? 'session' : 'announcement', `${c.name}: ${ctx.body.session ? 'session announcement' : 'GM announcement'}`, text);
    return a;
  });
  route('DELETE', '/api/campaigns/:id', (ctx, [id]) => {
    const u = me(ctx);
    const { c } = campaignFor(id, u, 'gm');
    if (ctx.body.confirmName !== c.name) throw new HttpError(400, 'Type the campaign name exactly to confirm deletion.');
    const backupId = saveBackup(id, 'before delete', u.id);
    rt.toCampaign(id, () => ({ type: 'campaignDeleted', campaignId: id }));
    run('DELETE FROM campaigns WHERE id = ?', id);
    audit(u.id, 'campaign-delete', `${id} ${c.name} (backup ${backupId})`);
    return { ok: true, backupId };
  });
  route('POST', '/api/campaigns/:id/duplicate', (ctx, [id]) => {
    const u = me(ctx);
    campaignFor(id, u, 'gm');
    const bundle = rekeyBundle(campaignBundle(id), newId, u.id, null);
    const newIdC = importCampaign(bundle, u.id, `${bundle.campaign!.name} (copy)`);
    return campaignOut(one('SELECT * FROM campaigns WHERE id = ?', newIdC)!, viewer(newIdC, u.id));
  });
  const importCampaign = (bundle: ExportBundle, ownerId: string, name?: string) =>
    tx(() => {
      const c = bundle.campaign;
      const cid = insertCampaign(ownerId, {
        name: (name ?? c?.name ?? 'Imported campaign').slice(0, 100), description: c?.description, setting: c?.setting, houseRules: c?.houseRules,
        settings: c?.settings as Row, state: { ...(c?.state ?? {}), fear: Number((c?.state as Row)?.fear ?? 0), liveSessionId: null }, gmState: c?.gmState as Row, coverFileId: c?.coverFileId,
      });
      importFiles(bundle, ownerId, cid);
      const keyed = rekeyBundle(bundle, newId, ownerId, cid);
      for (const r of keyed.records) writeRecord({ ...r, campaignId: cid, ownerId }, ownerId);
      return cid;
    });
  route('GET', '/api/campaigns/:id/export', (ctx, [id]) => {
    const u = me(ctx);
    const { v } = campaignFor(id, u, 'member');
    const playerSafe = ctx.query.get('playerSafe') === 'true' || !isGm(v);
    return campaignBundle(id, playerSafe ? { userId: u.id, role: isGm(v) ? 'player' : v.role } : undefined);
  });
  route('POST', '/api/campaigns/import', (ctx) => {
    const u = me(ctx);
    const bundle = parseBundle(JSON.stringify(obj(ctx.body.bundle, 'bundle')));
    if (bundle.scope !== 'campaign') throw new HttpError(400, 'That file is not a campaign export.');
    const cid = importCampaign(bundle, u.id);
    return campaignOut(one('SELECT * FROM campaigns WHERE id = ?', cid)!, viewer(cid, u.id));
  });
  route('GET', '/api/campaigns/:id/backups', (ctx, [id]) => {
    campaignFor(id, me(ctx), 'gm');
    return q('SELECT * FROM backups WHERE campaign_id = ? ORDER BY created DESC', id);
  });
  route('POST', '/api/campaigns/:id/backups', (ctx, [id]) => {
    campaignFor(id, me(ctx), 'gm');
    return one('SELECT * FROM backups WHERE id = ?', saveBackup(id, 'manual', me(ctx).id));
  });
  route('GET', '/api/campaigns/:id/backups/:bid', (ctx, [id, bid]) => {
    campaignFor(id, me(ctx), 'gm');
    const p = join(backupsDir, id, `${bid.replace(/[^a-zA-Z0-9-]/g, '')}.dspire`);
    if (!existsSync(p)) throw new HttpError(404, 'Backup not found.');
    return JSON.parse(readFileSync(p, 'utf8'));
  });
  route('POST', '/api/campaigns/:id/backups/:bid/restore', (ctx, [id, bid]) => {
    const u = me(ctx);
    campaignFor(id, u, 'gm');
    const p = join(backupsDir, id, `${bid.replace(/[^a-zA-Z0-9-]/g, '')}.dspire`);
    if (!existsSync(p)) throw new HttpError(404, 'Backup not found.');
    const bundle = parseBundle(readFileSync(p, 'utf8'));
    const safety = saveBackup(id, 'before restore', u.id);
    tx(() => {
      const keep = new Set(bundle.records.map((r) => r.id));
      // Records created after the backup are soft-deleted (still in the safety backup).
      for (const r of q('SELECT * FROM records WHERE campaign_id = ? AND deleted IS NULL', id).map(recordOut))
        if (!keep.has(r.id)) writeRecord({ ...r, deletedAt: Date.now() }, u.id, r);
      for (const r of bundle.records) {
        const existing = one('SELECT * FROM records WHERE id = ?', r.id);
        const owner = one('SELECT 1 FROM users WHERE id = ?', r.ownerId) ? r.ownerId : u.id;
        writeRecord({ ...r, campaignId: id, ownerId: owner, deletedAt: null }, u.id, existing ? recordOut(existing) : undefined);
      }
      const c = bundle.campaign;
      if (c) run('UPDATE campaigns SET name = ?, description = ?, setting = ?, house_rules = ?, settings = ?, state = ?, gm_state = ?, updated = ? WHERE id = ?',
        c.name, c.description, c.setting, c.houseRules, JSON.stringify(c.settings ?? {}), JSON.stringify(c.state ?? {}), JSON.stringify(c.gmState ?? {}), Date.now(), id);
    });
    pushCampaign(id);
    audit(u.id, 'campaign-restore', `${id} from ${bid}`);
    return { ok: true, safetyBackupId: safety };
  });

  // ---------- members & invitations
  route('PATCH', '/api/campaigns/:id/members/:uid', (ctx, [id, uid]) => {
    const u = me(ctx);
    const { c } = campaignFor(id, u, 'gm');
    const role = ctx.body.role as Role | undefined;
    if (role !== undefined && !ROLES.includes(role)) throw new HttpError(400, 'Unknown role.');
    const target = viewer(id, uid);
    if (!target.role) throw new HttpError(404, 'Not a member.');
    if (uid === c.owner_id && role && role !== 'gm') throw new HttpError(400, 'The campaign owner stays a Game Master. Transfer ownership first.');
    if (role) run('UPDATE members SET role = ? WHERE campaign_id = ? AND user_id = ?', role, id, uid);
    if (ctx.body.perms !== undefined) {
      const perms = (Array.isArray(ctx.body.perms) ? ctx.body.perms : []).filter((p): p is CoGmPerm => typeof p === 'string' && p in COGM_PERMS);
      run('UPDATE members SET perms = ? WHERE campaign_id = ? AND user_id = ?', JSON.stringify(perms), id, uid);
    }
    if (ctx.body.transferOwnership === true) {
      run("UPDATE members SET role = 'gm' WHERE campaign_id = ? AND user_id = ?", id, uid);
      run('UPDATE campaigns SET owner_id = ? WHERE id = ?', uid, id);
    }
    pushMembers(id);
    pushCampaign(id);
    rt.refreshSubscriptions(uid);
    if (role) notify(uid, 'campaign', `Your role in ${c.name} is now ${role === 'cogm' ? 'Co-Game Master' : role === 'gm' ? 'Game Master' : role}`, '', { campaignId: id });
    return { members: membersOf(id) };
  });
  route('DELETE', '/api/campaigns/:id/members/:uid', (ctx, [id, uid]) => {
    const u = me(ctx);
    const { c, v } = campaignFor(id, u, 'member');
    if (uid === c.owner_id) throw new HttpError(400, 'The campaign owner cannot leave. Transfer ownership or delete the campaign.');
    if (uid !== u.id && !hasPerm(v, 'members')) throw new HttpError(403, 'You cannot remove members.');
    if (uid !== u.id && viewer(id, uid).role === 'gm' && v.role !== 'gm') throw new HttpError(403, 'Only a Game Master can remove a Game Master.');
    removeMember(id, uid);
    if (uid !== u.id) notify(uid, 'campaign', `You were removed from ${c.name}`);
    return { ok: true };
  });
  route('GET', '/api/campaigns/:id/invites', (ctx, [id]) => {
    campaignFor(id, me(ctx), 'members');
    return {
      codes: q('SELECT * FROM invites WHERE campaign_id = ? ORDER BY created DESC', id),
      direct: q('SELECT d.*, u.name AS user_name FROM direct_invites d JOIN users u ON u.id = d.user_id WHERE d.campaign_id = ? ORDER BY d.created DESC', id),
    };
  });
  route('POST', '/api/campaigns/:id/invites', (ctx, [id]) => {
    const u = me(ctx);
    campaignFor(id, u, 'members');
    const role = ctx.body.role === 'observer' ? 'observer' : 'player';
    const days = Number(ctx.body.expiresDays ?? 7);
    const code = joinCode();
    const inv = { id: newId(), code, role, expires: days > 0 ? Date.now() + days * 86400_000 : null, max_uses: Number(ctx.body.maxUses) || null };
    run('INSERT INTO invites (id, campaign_id, code, role, created_by, created, expires, max_uses) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', inv.id, id, code, role, u.id, Date.now(), inv.expires, inv.max_uses);
    return { ...inv, link: `daggerspire://join/${code}` };
  });
  route('DELETE', '/api/campaigns/:id/invites/:iid', (ctx, [id, iid]) => {
    campaignFor(id, me(ctx), 'members');
    run('DELETE FROM invites WHERE id = ? AND campaign_id = ?', iid, id);
    return { ok: true };
  });
  route('POST', '/api/join', (ctx) => {
    const u = me(ctx);
    const raw = str(ctx.body.code, 'Invitation code', 200);
    const code = (raw.match(/([A-Z2-9]{6})\/?$/i)?.[1] ?? raw).toUpperCase();
    const inv = one('SELECT * FROM invites WHERE code = ?', code);
    if (!inv || (inv.expires && (inv.expires as number) < Date.now()) || (inv.max_uses && (inv.uses as number) >= (inv.max_uses as number)))
      throw new HttpError(404, 'That invitation is wrong or has expired. Ask your GM for a new one.');
    const cid = inv.campaign_id as string;
    if (!viewer(cid, u.id).role) {
      addMember(cid, u.id, inv.role as Role);
      run('UPDATE invites SET uses = uses + 1 WHERE id = ?', inv.id);
      const c = one('SELECT name FROM campaigns WHERE id = ?', cid)!;
      notifyCampaign(cid, u.id, 'campaign', `${u.name} joined ${c.name}`);
    }
    return campaignOut(one('SELECT * FROM campaigns WHERE id = ?', cid)!, viewer(cid, u.id));
  });
  route('POST', '/api/campaigns/:id/invite-user', (ctx, [id]) => {
    const u = me(ctx);
    const { c } = campaignFor(id, u, 'members');
    const target = ctx.body.userId ? one('SELECT * FROM users WHERE id = ?', ctx.body.userId) : one('SELECT * FROM users WHERE email = ?', email(ctx.body.email));
    if (!target) throw new HttpError(404, 'No account with that email. Send them an invitation code instead.');
    if (viewer(id, target.id as string).role) throw new HttpError(409, 'They are already in this campaign.');
    const role = ['player', 'observer', 'cogm'].includes(ctx.body.role as string) ? (ctx.body.role as string) : 'player';
    run("INSERT INTO direct_invites (id, campaign_id, user_id, from_id, role, status, created) VALUES (?, ?, ?, ?, ?, 'pending', ?) ON CONFLICT (campaign_id, user_id) DO UPDATE SET status = 'pending', role = excluded.role, from_id = excluded.from_id",
      newId(), id, target.id, u.id, role, Date.now());
    notify(target.id as string, 'invite', `${u.name} invited you to ${c.name}`, '', { page: 'dashboard' });
    return { ok: true };
  });
  route('GET', '/api/invitations', (ctx) =>
    q("SELECT d.*, c.name AS campaign_name, u.name AS from_name FROM direct_invites d JOIN campaigns c ON c.id = d.campaign_id JOIN users u ON u.id = d.from_id WHERE d.user_id = ? AND d.status = 'pending'", me(ctx).id));
  route('POST', '/api/invitations/:id/:answer', (ctx, [id, answer]) => {
    const u = me(ctx);
    const inv = one("SELECT * FROM direct_invites WHERE id = ? AND user_id = ? AND status = 'pending'", id, u.id);
    if (!inv) throw new HttpError(404, 'Invitation not found.');
    if (answer === 'accept') {
      addMember(inv.campaign_id as string, u.id, inv.role as Role);
      const c = one('SELECT name FROM campaigns WHERE id = ?', inv.campaign_id)!;
      notifyCampaign(inv.campaign_id as string, u.id, 'campaign', `${u.name} joined ${c.name}`);
    }
    else run("UPDATE direct_invites SET status = 'declined' WHERE id = ?", id);
    return { ok: true, campaignId: inv.campaign_id };
  });

  // ---------- records
  route('GET', '/api/campaigns/:id/records', (ctx, [id]) => {
    const u = me(ctx);
    const { v } = campaignFor(id, u, 'member');
    const kind = ctx.query.get('kind');
    const since = Number(ctx.query.get('since') ?? 0);
    const rows = kind
      ? q('SELECT * FROM records WHERE campaign_id = ? AND kind = ? AND updated > ? AND deleted IS NULL ORDER BY updated DESC', id, kind, since)
      : q('SELECT * FROM records WHERE campaign_id = ? AND updated > ? AND deleted IS NULL ORDER BY updated DESC', id, since);
    return rows.map(recordOut).map((r) => redact(r, v)).filter(Boolean);
  });
  route('POST', '/api/campaigns/:id/records', (ctx, [id]) => {
    const u = me(ctx);
    const { v } = campaignFor(id, u, 'member');
    const kind = ctx.body.kind as RecordKind;
    if (!RECORD_KINDS.includes(kind)) throw new HttpError(400, 'Unknown record kind.');
    if (!canWrite(kind, u.id, v)) throw new HttpError(403, `You cannot create ${KIND_INFO[kind].plural.toLowerCase()} in this campaign.`);
    const input = checkRecordInput(ctx.body);
    // Players can't hide things from GMs except their own private notes; secrets belong to GMs.
    const visibility = input.visibility ?? KIND_INFO[kind].defaultVisibility;
    if (!isGm(v) && visibility === 'gm') throw new HttpError(400, 'Only GMs can make GM-only records.');
    const reqId = typeof ctx.body.id === 'string' && /^[\w-]{8,64}$/.test(ctx.body.id) && !one('SELECT 1 FROM records WHERE id = ?', ctx.body.id) ? ctx.body.id : newId();
    const rec = writeRecord({
      id: reqId, campaignId: id, kind, ownerId: u.id, visibility, sharedWith: input.sharedWith ?? [], data: (input.data ?? {}) as never,
      gm: isGm(v) ? (input.gm ?? undefined) : undefined, rev: 1, createdAt: Date.now(), updatedAt: Date.now(),
    }, u.id);
    afterRecordChange(rec, undefined, u);
    return rec;
  });
  route('GET', '/api/library', (ctx) => {
    const kind = ctx.query.get('kind');
    const rows = kind
      ? q('SELECT * FROM records WHERE owner_id = ? AND kind = ? AND deleted IS NULL ORDER BY updated DESC', me(ctx).id, kind)
      : q('SELECT * FROM records WHERE owner_id = ? AND campaign_id IS NULL AND deleted IS NULL ORDER BY updated DESC', me(ctx).id);
    return rows.map(recordOut);
  });
  route('POST', '/api/library', (ctx) => {
    const u = me(ctx);
    const kind = ctx.body.kind as RecordKind;
    if (!['character', 'homebrew', 'note'].includes(kind)) throw new HttpError(400, 'Only characters, homebrew and notes live outside campaigns.');
    const input = checkRecordInput(ctx.body);
    return writeRecord({
      id: newId(), campaignId: null, kind, ownerId: u.id, visibility: input.visibility ?? 'private', sharedWith: [], data: (input.data ?? {}) as never,
      rev: 1, createdAt: Date.now(), updatedAt: Date.now(),
    }, u.id);
  });
  route('GET', '/api/records/:id', (ctx, [id]) => {
    const { rec, v } = recordFor(id, me(ctx));
    return redact(rec, v);
  });
  route('PUT', '/api/records/:id', (ctx, [id]) => {
    const u = me(ctx);
    const { rec, v } = recordFor(id, u);
    if (!canWrite(rec.kind, rec.ownerId, v, rec) && !(rec.kind === 'character' && isGm(v))) throw new HttpError(403, 'You cannot change this.');
    const input = checkRecordInput(ctx.body);
    if (typeof ctx.body.baseRev === 'number' && ctx.body.baseRev !== rec.rev && ctx.body.force !== true)
      throw new HttpError(409, 'Someone else changed this while you were editing.', { current: redact(rec, v) });
    if (input.visibility === 'gm' && !isGm(v)) throw new HttpError(400, 'Only GMs can make GM-only records.');
    // Non-GMs can't see the gm blob, so they can't send one either: keep what's there.
    const next: CampaignRecord = {
      ...rec,
      visibility: input.visibility ?? rec.visibility,
      sharedWith: input.sharedWith ?? rec.sharedWith,
      data: (input.data ?? rec.data) as never,
      gm: isGm(v) ? (input.gm === null ? undefined : (input.gm ?? rec.gm)) : rec.gm,
    };
    // Moving a library character into a campaign (or back out).
    if (ctx.body.campaignId !== undefined && rec.ownerId === u.id && ['character', 'homebrew'].includes(rec.kind)) {
      const target = ctx.body.campaignId ? String(ctx.body.campaignId) : null;
      if (target && !viewer(target, u.id).role) throw new HttpError(403, 'You are not in that campaign.');
      if (target !== rec.campaignId) {
        const old = rec.campaignId;
        run('UPDATE records SET campaign_id = ? WHERE id = ?', target, rec.id);
        next.campaignId = target;
        if (old) rt.toCampaign(old, () => ({ type: 'recordGone', id: rec.id, kind: rec.kind }));
        if (target && rec.kind === 'character') notifyCampaign(target, u.id, 'character', `${u.name} brought ${(rec.data as CharacterData).name || 'a character'} to the table`);
      }
    }
    const saved = writeRecord(next, u.id, rec);
    afterRecordChange(saved, rec, u);
    return redact(saved, v.role ? v : { userId: u.id, role: 'gm' });
  });
  route('DELETE', '/api/records/:id', (ctx, [id]) => {
    const u = me(ctx);
    const { rec, v } = recordFor(id, u);
    if (!canWrite(rec.kind, rec.ownerId, v, rec)) throw new HttpError(403, 'You cannot delete this.');
    if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm the deletion.');
    // Soft delete: the record and its history stay in the database and in backups; restore from history.
    writeRecord({ ...rec, deletedAt: Date.now() }, u.id, rec);
    return { ok: true };
  });
  route('GET', '/api/records/:id/versions', (ctx, [id]) => {
    const { rec, v } = recordFor(id, me(ctx));
    if (!canWrite(rec.kind, rec.ownerId, v, rec)) throw new HttpError(403, 'Only people who can edit this can see its history.');
    return q('SELECT v.id, v.rev, v.created, v.user_id, u.name AS user_name, v.data, v.gm FROM record_versions v LEFT JOIN users u ON u.id = v.user_id WHERE v.record_id = ? ORDER BY v.rev DESC LIMIT 100', id)
      .map((r) => ({ ...r, data: json(r.data), gm: isGm(v) ? json(r.gm, null) : null }));
  });
  route('POST', '/api/records/:id/restore', (ctx, [id]) => {
    const u = me(ctx);
    const { rec, v } = recordFor(id, u);
    if (!canWrite(rec.kind, rec.ownerId, v, rec)) throw new HttpError(403, 'You cannot change this.');
    const ver = one('SELECT * FROM record_versions WHERE record_id = ? AND rev = ?', id, Number(ctx.body.rev));
    if (!ver) throw new HttpError(404, 'That version is gone.');
    return writeRecord({ ...rec, data: json(ver.data), gm: isGm(v) ? json(ver.gm, undefined) : rec.gm }, u.id, rec);
  });
  route('GET', '/api/campaigns/:id/trash', (ctx, [id]) => {
    const u = me(ctx);
    const { v } = campaignFor(id, u, 'member');
    return q('SELECT * FROM records WHERE campaign_id = ? AND deleted IS NOT NULL ORDER BY deleted DESC LIMIT 200', id).map(recordOut)
      .filter((r) => canWrite(r.kind, r.ownerId, v, r) && canRead(r, v));
  });
  route('POST', '/api/records/:id/undelete', (ctx, [id]) => {
    const u = me(ctx);
    const r = one('SELECT * FROM records WHERE id = ? AND deleted IS NOT NULL', id);
    if (!r) throw new HttpError(404, 'Not in the trash.');
    const rec = recordOut(r);
    const v = rec.campaignId ? viewer(rec.campaignId, u.id) : { userId: u.id, role: rec.ownerId === u.id ? ('gm' as Role) : null };
    if (!canWrite(rec.kind, rec.ownerId, v, rec)) throw new HttpError(403, 'You cannot restore this.');
    return writeRecord({ ...rec, deletedAt: null }, u.id, rec);
  });
  // Players interacting with shared scenes: move tokens and draw (when the GM allows it).
  route('POST', '/api/records/:id/move-token', (ctx, [id]) => {
    const u = me(ctx);
    const { rec, v } = recordFor(id, u);
    if (rec.kind !== 'scene') throw new HttpError(400, 'Not a scene.');
    try {
      const data = mergeTokenMove(rec.data as SceneData, String(ctx.body.tokenId), Number(ctx.body.x), Number(ctx.body.y), v);
      return redact(writeRecord({ ...rec, data }, u.id, rec), v);
    } catch (e) {
      throw new HttpError(403, (e as Error).message);
    }
  });
  route('POST', '/api/records/:id/drawings', (ctx, [id]) => {
    const u = me(ctx);
    const { rec, v } = recordFor(id, u);
    const scene = rec.data as SceneData;
    if (rec.kind !== 'scene' || (!isGm(v) && !scene.playersCanDraw) || v.role === 'observer') throw new HttpError(403, 'Drawing is off for this scene.');
    const d = obj(ctx.body.drawing, 'drawing');
    const drawing = {
      id: newId(), layer: 'player' as const, tool: (['pen', 'rect', 'circle', 'text'].includes(d.tool as string) ? d.tool : 'pen') as 'pen',
      points: (Array.isArray(d.points) ? d.points : []).slice(0, 4000).map(Number).filter(Number.isFinite), color: String(d.color ?? '#ffffff').slice(0, 20),
      width: Math.max(1, Math.min(40, Number(d.width) || 3)), text: d.text ? String(d.text).slice(0, 200) : undefined,
    };
    // clearMine removes this person's own drawings; GMs clear everything else from the scene editor.
    const drawings = ctx.body.clearMine === true
      ? scene.drawings.filter((x) => (x as { owner?: string }).owner !== u.id)
      : [...scene.drawings, { ...drawing, owner: u.id }].slice(-500);
    return redact(writeRecord({ ...rec, data: { ...scene, drawings } }, u.id, rec), v);
  });

  /** Side effects of record changes: notifications for quests, handouts, sessions. */
  const afterRecordChange = (rec: CampaignRecord, prev: CampaignRecord | undefined, u: User) => {
    if (!rec.campaignId) return;
    const visibleTo = (r: CampaignRecord) => q('SELECT user_id FROM members WHERE campaign_id = ?', rec.campaignId).map((m) => m.user_id as string).filter((id) => id !== u.id && !!redact(r, viewer(rec.campaignId!, id)));
    const newlyVisible = visibleTo(rec).filter((id) => !prev || !redact(prev, viewer(rec.campaignId!, id)));
    const title = String((rec.data as Row).name ?? (rec.data as Row).title ?? '');
    if (rec.kind === 'quest' && newlyVisible.length) notifyCampaign(rec.campaignId, u.id, 'quest', `New quest: ${title}`, '', { kind: 'quest', id: rec.id }, newlyVisible);
    else if (rec.kind === 'quest' && prev && JSON.stringify(prev.data) !== JSON.stringify(rec.data) && (rec.data as Row).status !== (prev.data as Row).status)
      notifyCampaign(rec.campaignId, u.id, 'quest', `Quest updated: ${title}`, `Now ${(rec.data as Row).status}`, { kind: 'quest', id: rec.id }, visibleTo(rec));
    if (rec.kind === 'handout' && newlyVisible.length) notifyCampaign(rec.campaignId, u.id, 'handout', `New handout: ${title}`, '', { kind: 'handout', id: rec.id }, newlyVisible);
    if (rec.kind === 'session' && prev && (prev.data as Row).status !== 'live' && (rec.data as Row).status === 'live') {
      notifyCampaign(rec.campaignId, u.id, 'session', `Session started: ${title}`, '', { kind: 'session', id: rec.id });
      saveBackup(rec.campaignId, 'automatic', null);
    }
    if (rec.kind === 'session' && prev && (prev.data as Row).status !== 'done' && (rec.data as Row).status === 'done') saveBackup(rec.campaignId, 'automatic', null);
    if (rec.kind === 'character' && rec.ownerId !== u.id && prev) notify(rec.ownerId, 'character', `${u.name} changed ${(rec.data as CharacterData).name || 'your character'}`, '', { campaignId: rec.campaignId, kind: 'character', id: rec.id });
  };

  // ---------- dice
  route('GET', '/api/campaigns/:id/rolls', (ctx, [id]) => {
    const u = me(ctx);
    const { v } = campaignFor(id, u, 'member');
    return q('SELECT * FROM rolls WHERE campaign_id = ? ORDER BY created DESC LIMIT 200', id).map(rollOut)
      .filter((r) => canSeeRoll({ userId: r.userId as string, visibility: r.visibility as 'public' }, v));
  });
  route('POST', '/api/campaigns/:id/rolls', (ctx, [id]) => {
    const u = me(ctx);
    const { c, v } = campaignFor(id, u, 'member');
    if (v.role === 'observer') throw new HttpError(403, 'Observers cannot roll.');
    if (!limitRolls(u.id)) throw new HttpError(429, 'Slow down a little.');
    const b = ctx.body;
    const settings = json(c.settings) as { playerRollVisibility?: string; lockRollVisibility?: boolean };
    let visibility = (['public', 'private', 'gm'].includes(b.visibility as string) ? b.visibility : 'public') as 'public' | 'private' | 'gm';
    if (!isGm(v) && visibility === 'gm') visibility = 'private';
    if (!isGm(v) && settings.lockRollVisibility) visibility = (settings.playerRollVisibility as 'public') ?? 'public';
    const label = str(b.label, 'Label', 120, false);
    let roll: unknown;
    let character: CampaignRecord | undefined;
    if (b.characterId) {
      const r = one("SELECT * FROM records WHERE id = ? AND campaign_id = ? AND kind = 'character' AND deleted IS NULL", b.characterId, id);
      if (!r) throw new HttpError(404, 'Character not in this campaign.');
      character = recordOut(r);
      if (character.ownerId !== u.id && !isGm(v)) throw new HttpError(403, 'You can only roll for your own character.');
    }
    if (b.type === 'action') {
      const mod = Number(b.modifier ?? 0);
      const adv = Number(b.advantage ?? 0);
      const difficulty = b.difficulty == null || b.difficulty === '' ? undefined : Number(b.difficulty);
      if (!Number.isInteger(mod) || Math.abs(mod) > 50 || ![-1, 0, 1].includes(adv) || (difficulty !== undefined && !Number.isInteger(difficulty)))
        throw new HttpError(400, 'Bad modifier, advantage or difficulty.');
      const r = rollAction({ modifier: mod, advantage: adv as 0, label, reaction: !!b.reaction, difficulty }, rng);
      roll = { ...r, summary: describeAction(r) };
      // Apply Hope/Stress to the roller's sheet and Fear to the GM (SRD "Hope & Fear").
      if (b.apply !== false && !r.reaction) {
        if (character) {
          const cd = character.data as CharacterData;
          const next = applyRoll(cd, r, derive(cd).hopeMax);
          if (next.hope !== cd.hope || next.stressMarked !== cd.stressMarked) {
            afterRecordChange(writeRecord({ ...character, data: next as CharacterData }, u.id, character), character, { ...u, id: character.ownerId });
          }
        }
        if (r.effects.fear) {
          const st = json(one('SELECT state FROM campaigns WHERE id = ?', id)!.state);
          run('UPDATE campaigns SET state = ? WHERE id = ?', JSON.stringify({ ...st, fear: Math.min(12, (Number(st.fear) || 0) + 1) }), id);
          pushCampaign(id);
        }
      }
    } else if (b.type === 'damage') {
      roll = rollDamage(str(b.formula, 'Damage', 80), !!b.critical, rng);
      if (!roll) throw new HttpError(400, 'Damage must look like 2d8+3.');
    } else {
      roll = rollFormula(str(b.formula, 'Dice', 80), rng);
      if (!roll) throw new HttpError(400, 'Dice must look like 2d6+3 or 1d20.');
    }
    const who = character ? String((character.data as CharacterData).name || u.name) : isGm(v) && b.who ? str(b.who, 'Name', 80) : u.name;
    const row = { id: newId(), campaign_id: id, user_id: u.id, who, label, visibility, data: JSON.stringify(roll), created: Date.now() };
    run('INSERT INTO rolls (id, campaign_id, user_id, who, label, visibility, data, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', row.id, id, u.id, who, label, visibility, row.data, row.created);
    const out = rollOut(row);
    rt.toCampaign(id, (userId) => (canSeeRoll({ userId: u.id, visibility }, viewer(id, userId)) ? { type: 'roll', roll: out } : null));
    return out;
  });
  route('DELETE', '/api/campaigns/:id/rolls', (ctx, [id]) => {
    const { v } = campaignFor(id, me(ctx), 'member');
    if (!isGm(v)) throw new HttpError(403, 'Only GMs can clear the dice log.');
    run('DELETE FROM rolls WHERE campaign_id = ?', id);
    rt.toCampaign(id, () => ({ type: 'rollsCleared', campaignId: id }));
    return { ok: true };
  });

  // ---------- files
  route('POST', '/api/files', (ctx) => {
    const u = me(ctx);
    const buf = ctx.raw;
    if (!buf?.length) throw new HttpError(400, 'Empty upload.');
    const mime = String(ctx.headers['content-type'] ?? '').split(';')[0].trim();
    if (!FILE_TYPES[mime]) throw new HttpError(415, 'Upload PNG, JPEG, GIF, WebP, PDF, text or Markdown files.');
    if (!FILE_TYPES[mime](buf)) throw new HttpError(415, "That file's contents don't match its type.");
    const campaignId = ctx.headers['x-campaign-id'] ? String(ctx.headers['x-campaign-id']) : null;
    if (campaignId) campaignFor(campaignId, u, 'member');
    const used = (one('SELECT COALESCE(SUM(size), 0) AS n FROM files WHERE owner_id = ?', u.id)!.n as number) + buf.length;
    const quota = Number(process.env.USER_QUOTA_MB ?? 1024) * 1024 * 1024;
    if (used > quota) throw new HttpError(413, 'You are out of storage on this server. Delete some files or ask the admin for more space.');
    const id = newId();
    writeFileSync(filePath(id), buf);
    const name = decodeURIComponent(String(ctx.headers['x-filename'] ?? 'file')).replace(/[\\/\0]/g, '_').slice(0, 200);
    run('INSERT INTO files (id, owner_id, campaign_id, name, mime, size, sha256, gm_only, public, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)',
      id, u.id, campaignId, name, mime, buf.length, sha(buf.toString('base64')), ctx.headers['x-gm-only'] === 'true' ? 1 : 0, Date.now());
    return { id, name, mime, size: buf.length };
  });
  route('GET', '/api/campaigns/:id/files', (ctx, [id]) => {
    const { v } = campaignFor(id, me(ctx), 'member');
    return q('SELECT id, owner_id, name, mime, size, gm_only, created FROM files WHERE campaign_id = ? ORDER BY created DESC', id).filter((f) => !f.gm_only || isGm(v));
  });
  route('DELETE', '/api/files/:id', (ctx, [id]) => {
    const u = me(ctx);
    const f = one('SELECT * FROM files WHERE id = ?', id);
    if (!f) throw new HttpError(404, 'Not found.');
    const gmOfCampaign = f.campaign_id && viewer(f.campaign_id as string, u.id).role === 'gm';
    if (f.owner_id !== u.id && !gmOfCampaign) throw new HttpError(403, 'Not your file.');
    if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm the deletion.');
    rmSync(filePath(id), { force: true });
    run('DELETE FROM files WHERE id = ?', id);
    return { ok: true };
  });

  // ---------- reports & admin
  route('POST', '/api/reports', (ctx) => {
    const u = me(ctx);
    run('INSERT INTO reports (id, reporter_id, target_user_id, reason, created) VALUES (?, ?, ?, ?, ?)', newId(), u.id, ctx.body.userId ?? null, str(ctx.body.reason, 'Reason', 2000), Date.now());
    return { ok: true };
  });
  const admin = (ctx: Ctx) => {
    if (!me(ctx).isAdmin) throw new HttpError(403, 'Administrators only.');
    return me(ctx);
  };
  route('GET', '/api/admin/users', (ctx) => {
    admin(ctx);
    const term = ctx.query.get('q') ?? '';
    return q('SELECT id, email, name, verified, is_admin, banned, totp_enabled, created, last_seen, (SELECT COALESCE(SUM(size),0) FROM files f WHERE f.owner_id = users.id) AS storage FROM users WHERE email LIKE ? OR name LIKE ? ORDER BY created DESC LIMIT 200', `%${term}%`, `%${term}%`);
  });
  route('PATCH', '/api/admin/users/:id', (ctx, [id]) => {
    const a = admin(ctx);
    if (id === a.id && ctx.body.isAdmin === false) throw new HttpError(400, "You can't remove your own admin rights.");
    if (ctx.body.banned !== undefined) {
      run('UPDATE users SET banned = ? WHERE id = ?', ctx.body.banned ? 1 : 0, id);
      if (ctx.body.banned) run('DELETE FROM sessions WHERE user_id = ?', id);
    }
    if (ctx.body.isAdmin !== undefined) run('UPDATE users SET is_admin = ? WHERE id = ?', ctx.body.isAdmin ? 1 : 0, id);
    if (ctx.body.verified !== undefined) run('UPDATE users SET verified = ? WHERE id = ?', ctx.body.verified ? 1 : 0, id);
    audit(a.id, 'admin-user', `${id} ${JSON.stringify(ctx.body)}`);
    return { ok: true };
  });
  route('POST', '/api/admin/users/:id/password', (ctx, [id]) => {
    const a = admin(ctx);
    if (!one('SELECT id FROM users WHERE id = ?', id)) throw new HttpError(404, 'No such user.');
    const temp = token(9); // 12 characters, shown once to the admin to pass on
    const { salt, hash } = hashPassword(temp);
    run('UPDATE users SET salt = ?, hash = ? WHERE id = ?', salt, hash, id);
    run('DELETE FROM sessions WHERE user_id = ?', id);
    audit(a.id, 'admin-password-reset', id);
    return { password: temp };
  });
  route('GET', '/api/admin/reports', (ctx) => {
    admin(ctx);
    return q('SELECT r.*, a.name AS reporter_name, t.name AS target_name FROM reports r LEFT JOIN users a ON a.id = r.reporter_id LEFT JOIN users t ON t.id = r.target_user_id ORDER BY r.status = \'open\' DESC, r.created DESC LIMIT 200');
  });
  route('PATCH', '/api/admin/reports/:id', (ctx, [id]) => {
    const a = admin(ctx);
    run('UPDATE reports SET status = ?, resolution = ? WHERE id = ?', ctx.body.status === 'closed' ? 'closed' : 'open', str(ctx.body.resolution, 'Resolution', 2000, false), id);
    audit(a.id, 'admin-report', id);
    return { ok: true };
  });
  route('GET', '/api/admin/health', (ctx) => {
    admin(ctx);
    const dir = (p: string): number => (existsSync(p) ? readdirSync(p, { withFileTypes: true }).reduce((s, e) => s + (e.isDirectory() ? dir(join(p, e.name)) : statSync(join(p, e.name)).size), 0) : 0);
    return {
      version: VERSION, uptimeSeconds: Math.round((Date.now() - started) / 1000), node: process.version, memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      users: one('SELECT COUNT(*) AS n FROM users')!.n, campaigns: one('SELECT COUNT(*) AS n FROM campaigns')!.n, records: one('SELECT COUNT(*) AS n FROM records')!.n,
      online: rt.onlineCount(), storage: { filesBytes: dir(filesDir), backupsBytes: dir(backupsDir), databaseBytes: existsSync(opts.dbPath ?? join(dataDir, 'daggerspire.db')) ? statSync(opts.dbPath ?? join(dataDir, 'daggerspire.db')).size : 0 },
      mail: process.env.SMTP_URL ? 'smtp' : 'console', requireVerification,
    };
  });
  route('GET', '/api/admin/logs', (ctx) => {
    admin(ctx);
    return q('SELECT l.*, u.name AS user_name FROM audit_log l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 300');
  });
  route('POST', '/api/admin/announcements', (ctx) => {
    const a = admin(ctx);
    const ann = { id: newId(), title: str(ctx.body.title, 'Title', 120), body: str(ctx.body.body, 'Message', 2000), active: 1, created: Date.now() };
    run('INSERT INTO announcements VALUES (?, ?, ?, ?, ?)', ann.id, ann.title, ann.body, 1, ann.created);
    rt.toAll({ type: 'maintenance', announcement: ann });
    audit(a.id, 'announcement', ann.title);
    return ann;
  });
  route('DELETE', '/api/admin/announcements/:id', (ctx, [id]) => {
    admin(ctx);
    run('UPDATE announcements SET active = 0 WHERE id = ?', id);
    return { ok: true };
  });

  // ================================================================ HTTP plumbing
  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
  };
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    // Token auth in headers, no cookies, so open CORS is safe; the desktop app calls from its own origin.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Filename, X-Campaign-Id, X-Gm-Only');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
    try {
      if (!limitAll(ip)) throw new HttpError(429, 'Too many requests. Slow down a little.');
      const url = new URL(req.url ?? '/', 'http://x');
      const auth = userForToken(req.headers.authorization?.replace(/^Bearer /, ''));
      if (auth) run('UPDATE sessions SET last_used = ? WHERE id = ?', Date.now(), auth.sessionId);

      // File downloads stream bytes rather than JSON.
      const fm = req.method === 'GET' && url.pathname.match(/^\/api\/files\/([\w-]+)$/);
      if (fm) {
        const f = one('SELECT * FROM files WHERE id = ?', fm[1]);
        if (!f || !fileCanRead(f, auth?.user) || !existsSync(filePath(f.id as string))) throw new HttpError(404, 'File not found.');
        res.writeHead(200, {
          'Content-Type': f.mime as string, 'Content-Length': String(f.size), 'Cache-Control': 'private, max-age=86400',
          'Content-Disposition': `inline; filename="${encodeURIComponent(f.name as string)}"`, 'Content-Security-Policy': "default-src 'none'",
        });
        return res.end(readFileSync(filePath(f.id as string)));
      }

      const isUpload = req.method === 'POST' && url.pathname === '/api/files';
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > (isUpload ? MAX_UPLOAD : MAX_JSON)) throw new HttpError(413, isUpload ? 'Files can be up to 25 MB.' : 'Request too large.');
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks);
      let body: Row = {};
      if (!isUpload && raw.length) {
        try {
          body = obj(JSON.parse(raw.toString('utf8')), 'body');
        } catch {
          throw new HttpError(400, 'Body must be a JSON object.');
        }
      }
      const method = req.method ?? 'GET';
      for (const r of routes) {
        if (r.method !== method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        if (r.auth && !auth) throw new HttpError(401, 'Sign in required.');
        const out = await r.fn({ user: auth?.user, sessionId: auth?.sessionId, ip, body, query: url.searchParams, raw: isUpload ? raw : undefined, headers: req.headers }, m.slice(1).map(decodeURIComponent));
        return send(res, 200, out ?? { ok: true });
      }
      throw new HttpError(404, 'No such route.');
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      send(res, status, { error: status === 500 ? 'Server error.' : (e as Error).message, ...(e instanceof HttpError ? e.extra : {}) });
    }
  });
  rt.attach(server);

  // Daily automatic backups of campaigns that changed since their last backup.
  const backupTimer = setInterval(() => {
    for (const c of q('SELECT id, updated FROM campaigns WHERE archived = 0')) {
      const last = one('SELECT MAX(created) AS t FROM backups WHERE campaign_id = ?', c.id)?.t as number | null;
      if (!last || (c.updated as number) > last) saveBackup(c.id as string, 'automatic', null);
    }
    run('DELETE FROM sessions WHERE expires < ?', Date.now());
  }, 24 * 3600_000);
  backupTimer.unref();

  return { server, db, close: () => { clearInterval(backupTimer); rt.close(); server.close(); db.close(); } };
}
