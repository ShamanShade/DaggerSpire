import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../src/app.ts';
import { totp } from '../src/security.ts';
import { newCharacter, BLANKS } from '@daggerspire/core';

const dir = mkdtempSync(join(tmpdir(), 'ds-test-'));
const mails: { to: string; subject: string; text: string }[] = [];
process.env.RATE_LIMIT_PER_MIN = '100000';
const app = createApp({ dbPath: ':memory:', dataDir: dir, mailLog: (m) => mails.push(m) });
await new Promise<void>((r) => app.server.listen(0, r));
const port = (app.server.address() as { port: number }).port;
const base = `http://127.0.0.1:${port}`;
after(() => app.close());

async function api(path: string, opts: { method?: string; token?: string; body?: unknown; raw?: Buffer; headers?: Record<string, string> } = {}) {
  const res = await fetch(base + path, {
    method: opts.method ?? (opts.body || opts.raw ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...opts.headers },
    body: opts.raw ?? (opts.body ? JSON.stringify(opts.body) : undefined),
  });
  const text = await res.text();
  let data: any;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
const ok = async (path: string, opts: Parameters<typeof api>[1] = {}) => {
  const r = await api(path, opts);
  assert.equal(r.status, 200, `${path}: ${JSON.stringify(r.data)}`);
  return r.data;
};
const register = async (name: string) => {
  const r = await ok('/api/auth/register', { body: { email: `${name}@example.com`, password: 'correct horse', name, remember: true } });
  return { token: r.token as string, id: r.user.id as string, user: r.user };
};
const codeFrom = (to: string) => mails.filter((m) => m.to === to).at(-1)!.text.match(/code is: (\w+)/)![1];

function socket(token: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const msgs: any[] = [];
  const waiters: { pred: (m: any) => boolean; resolve: (m: any) => void }[] = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    msgs.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  });
  const next = (pred: (m: any) => boolean, ms = 3000) =>
    new Promise<any>((resolve, reject) => {
      const found = msgs.find(pred);
      if (found) return resolve(found);
      waiters.push({ pred, resolve });
      setTimeout(() => reject(new Error('timed out waiting for message')), ms);
    });
  const ready = new Promise<void>((r) => ws.on('open', () => { ws.send(JSON.stringify({ type: 'hello', token })); r(); }));
  return { ws, msgs, next, ready, send: (m: unknown) => ws.send(JSON.stringify(m)) };
}

let gm: Awaited<ReturnType<typeof register>>, p1: Awaited<ReturnType<typeof register>>, p2: Awaited<ReturnType<typeof register>>;
let campaignId = '';

test('registration, login, email verification, password reset', async () => {
  gm = await register('gm');
  assert.equal(gm.user.isAdmin, true, 'first account is the server admin');
  p1 = await register('p1');
  assert.equal(p1.user.isAdmin, false);
  p2 = await register('p2');
  assert.equal((await api('/api/auth/register', { body: { email: 'gm@example.com', password: 'correct horse', name: 'x' } })).status, 409);
  assert.equal((await api('/api/auth/register', { body: { email: 'bad', password: 'correct horse', name: 'x' } })).status, 400);
  assert.equal((await api('/api/auth/register', { body: { email: 'z@example.com', password: 'short', name: 'x' } })).status, 400);
  assert.equal((await api('/api/auth/login', { body: { email: 'gm@example.com', password: 'wrong password' } })).status, 401);

  await ok('/api/auth/verify', { body: { code: codeFrom('gm@example.com') } });
  assert.equal((await ok('/api/me', { token: gm.token })).user.verified, true);
  assert.equal((await api('/api/auth/verify', { body: { code: 'AAAAAAAA' } })).status, 400);

  await ok('/api/auth/forgot', { body: { email: 'p2@example.com' } });
  await ok('/api/auth/forgot', { body: { email: 'nobody@example.com' } }); // same answer for unknown emails
  await ok('/api/auth/reset', { body: { code: codeFrom('p2@example.com'), password: 'new password!' } });
  assert.equal((await api('/api/me', { token: p2.token })).status, 401, 'reset signs out old sessions');
  p2.token = (await ok('/api/auth/login', { body: { email: 'p2@example.com', password: 'new password!' } })).token;
  assert.equal((await api('/api/me')).status, 401);
});

test('two-factor sign-in with an authenticator code', async () => {
  const u = await register('twofa');
  const { secret } = await ok('/api/auth/2fa/setup', { token: u.token, body: {} });
  assert.equal((await api('/api/auth/2fa/enable', { token: u.token, body: { code: '000000' } })).status, 400);
  await ok('/api/auth/2fa/enable', { token: u.token, body: { code: totp(secret) } });
  const noCode = await api('/api/auth/login', { body: { email: 'twofa@example.com', password: 'correct horse' } });
  assert.equal(noCode.status, 401);
  assert.equal(noCode.data.needsTotp, true);
  await ok('/api/auth/login', { body: { email: 'twofa@example.com', password: 'correct horse', totp: totp(secret) } });
  const sessions = await ok('/api/auth/sessions', { token: u.token });
  assert.ok(sessions.length >= 2);
  await ok(`/api/auth/sessions/${sessions.find((s: any) => !s.current).id}`, { method: 'DELETE', token: u.token });
});

test('campaign creation, invitation codes, direct invitations and roles', async () => {
  const c = await ok('/api/campaigns', { token: gm.token, body: { name: 'The Witherwild', description: 'A test' } });
  campaignId = c.id;
  assert.equal(c.role, 'gm');
  const inv = await ok(`/api/campaigns/${campaignId}/invites`, { token: gm.token, body: { role: 'player' } });
  assert.match(inv.code, /^[A-Z2-9]{6}$/);
  assert.equal((await api(`/api/campaigns/${campaignId}/invites`, { token: p1.token, body: {} })).status, 404, 'non-members cannot make invites');
  await ok('/api/join', { token: p1.token, body: { code: inv.link } });
  assert.equal((await api('/api/join', { token: p2.token, body: { code: 'ZZZZZZ' } })).status, 404);

  await ok(`/api/campaigns/${campaignId}/invite-user`, { token: gm.token, body: { email: 'p2@example.com' } });
  const pending = await ok('/api/invitations', { token: p2.token });
  assert.equal(pending.length, 1);
  await ok(`/api/invitations/${pending[0].id}/accept`, { token: p2.token, body: {} });
  const detail = await ok(`/api/campaigns/${campaignId}`, { token: p2.token });
  assert.equal(detail.members.length, 3);
  assert.equal(detail.campaign.gmState, undefined, 'players never get gmState');

  assert.equal((await api(`/api/campaigns/${campaignId}/members/${p2.id}`, { method: 'PATCH', token: p1.token, body: { role: 'gm' } })).status, 403);
  await ok(`/api/campaigns/${campaignId}/members/${p2.id}`, { method: 'PATCH', token: gm.token, body: { role: 'observer' } });
  assert.equal((await api(`/api/campaigns/${campaignId}/rolls`, { token: p2.token, body: { type: 'formula', formula: '1d6' } })).status, 403, 'observers cannot roll');
  await ok(`/api/campaigns/${campaignId}/members/${p2.id}`, { method: 'PATCH', token: gm.token, body: { role: 'player' } });
  const notes = await ok('/api/notifications', { token: p1.token });
  assert.ok(notes.some((n: any) => n.title.includes('joined')), 'members hear about new players');
});

test('GM-only content never reaches players over HTTP', async () => {
  const npc = await ok(`/api/campaigns/${campaignId}/records`, { token: gm.token, body: { kind: 'npc', data: { ...BLANKS.npc(), name: 'Duke' }, gm: { secret: 'is the lich' }, visibility: 'party' } });
  const hidden = await ok(`/api/campaigns/${campaignId}/records`, { token: gm.token, body: { kind: 'npc', data: { ...BLANKS.npc(), name: 'Lich' } } });
  const list = await ok(`/api/campaigns/${campaignId}/records?kind=npc`, { token: p1.token });
  assert.deepEqual(list.map((r: any) => r.data.name), ['Duke']);
  assert.equal(list[0].gm, undefined);
  assert.equal((await api(`/api/records/${hidden.id}`, { token: p1.token })).status, 404);
  assert.equal((await ok(`/api/records/${npc.id}`, { token: gm.token })).gm.secret, 'is the lich');
  assert.equal((await api(`/api/campaigns/${campaignId}/records`, { token: p1.token, body: { kind: 'npc', data: {} } })).status, 403);
  const exp = await ok(`/api/campaigns/${campaignId}/export`, { token: p1.token });
  assert.equal(exp.playerSafe, true);
  assert.ok(!JSON.stringify(exp).includes('is the lich'));
  assert.ok(!JSON.stringify(exp).includes('Lich'));
  // A player saving a record they can see can't wipe the GM's secrets.
  assert.equal((await api(`/api/records/${npc.id}`, { method: 'PUT', token: p1.token, body: { data: {} } })).status, 403);
});

test('private notes are invisible to the GM; characters are editable by owner and GM', async () => {
  const note = await ok(`/api/campaigns/${campaignId}/records`, { token: p1.token, body: { kind: 'note', data: { ...BLANKS.note(), title: 'my secret plan' }, visibility: 'private' } });
  assert.equal((await api(`/api/records/${note.id}`, { token: gm.token })).status, 404);
  const gmList = await ok(`/api/campaigns/${campaignId}/records?kind=note`, { token: gm.token });
  assert.equal(gmList.length, 0);
  assert.equal((await api(`/api/campaigns/${campaignId}/records`, { token: p1.token, body: { kind: 'note', data: {}, visibility: 'gm' } })).status, 400);

  const ch = await ok(`/api/campaigns/${campaignId}/records`, { token: p1.token, body: { kind: 'character', data: { ...newCharacter(), name: 'Ash', classId: 'bard' } } });
  await ok(`/api/records/${ch.id}`, { method: 'PUT', token: gm.token, body: { data: { ...ch.data, hpMarked: 2 } } });
  assert.equal((await api(`/api/records/${ch.id}`, { method: 'PUT', token: p2.token, body: { data: ch.data } })).status, 403);
  const versions = await ok(`/api/records/${ch.id}/versions`, { token: p1.token });
  assert.equal(versions[0].rev, 1);
  const stale = await api(`/api/records/${ch.id}`, { method: 'PUT', token: p1.token, body: { data: ch.data, baseRev: 1 } });
  assert.equal(stale.status, 409, 'stale edits are refused unless forced');
  assert.ok((await api('/api/notifications', { token: p1.token })).data.some((n: any) => n.type === 'character'));
  assert.equal((await api(`/api/records/${ch.id}`, { method: 'DELETE', token: p1.token, body: {} })).status, 400, 'deletes need confirmation');
});

test('live multiplayer: redacted fan-out, dice, token moves', async () => {
  const sg = socket(gm.token);
  const sp = socket(p1.token);
  await Promise.all([sg.ready, sp.ready]);
  await Promise.all([sg.next((m) => m.type === 'ready'), sp.next((m) => m.type === 'ready')]);
  sg.send({ type: 'subscribe', campaignId });
  sp.send({ type: 'subscribe', campaignId });
  await Promise.all([sg.next((m) => m.type === 'subscribed'), sp.next((m) => m.type === 'subscribed')]);

  // A scene with a hidden token and fog: the GM sees all, the player only what's revealed.
  const scene = { ...BLANKS.scene(), name: 'Crypt', playersCanMove: 'own' as const };
  scene.grid.size = 100;
  scene.fog = { enabled: true, revealed: ['0,0', '1,0'] };
  scene.tokens = [
    { id: 'hero', name: 'Ash', color: '#0f0', x: 50, y: 50, size: 1, hidden: false, locked: false, controlledBy: [p1.id] },
    { id: 'ghoul', name: 'Ghoul', color: '#f00', x: 50, y: 50, size: 1, hidden: true, locked: false, controlledBy: [] },
    { id: 'lurker', name: 'Lurker', color: '#f00', x: 550, y: 50, size: 1, hidden: false, locked: false, controlledBy: [] },
  ];
  const created = await ok(`/api/campaigns/${campaignId}/records`, { token: gm.token, body: { kind: 'scene', data: scene, visibility: 'party' } });
  const gmEvt = await sg.next((m) => m.type === 'record' && m.record.id === created.id);
  const pEvt = await sp.next((m) => m.type === 'record' && m.record.id === created.id);
  assert.equal(gmEvt.record.data.tokens.length, 3);
  assert.deepEqual(pEvt.record.data.tokens.map((t: any) => t.id), ['hero']);
  assert.ok(!sp.msgs.some((m) => JSON.stringify(m).includes('Ghoul') || JSON.stringify(m).includes('Lurker')), 'secrets never on the player socket');

  // Player moves their own token; can't move the GM's.
  const moved = await ok(`/api/records/${created.id}/move-token`, { token: p1.token, body: { tokenId: 'hero', x: 150, y: 60 } });
  assert.equal(moved.data.tokens.find((t: any) => t.id === 'hero').x, 150);
  await sg.next((m) => m.type === 'record' && m.record.data.tokens?.find((t: any) => t.id === 'hero')?.x === 150);
  assert.equal((await api(`/api/records/${created.id}/move-token`, { token: p1.token, body: { tokenId: 'lurker', x: 0, y: 0 } })).status, 403);

  // Revealing fog brings the lurker into the player's view.
  await ok(`/api/records/${created.id}`, { method: 'PUT', token: gm.token, body: { data: { ...gmEvt.record.data, tokens: moved.data.tokens.concat(gmEvt.record.data.tokens.filter((t: any) => t.id !== 'hero')), fog: { enabled: true, revealed: ['0,0', '1,0', '5,0'] } } } });
  await sp.next((m) => m.type === 'record' && m.record.data.tokens?.some((t: any) => t.id === 'lurker'));

  // Making the scene GM-only removes it from the player.
  await ok(`/api/records/${created.id}`, { method: 'PUT', token: gm.token, body: { visibility: 'gm' } });
  await sp.next((m) => m.type === 'recordGone' && m.id === created.id);

  // Dice: public rolls reach everyone; secret GM rolls only GMs. Fear goes to the GM.
  const ch = (await ok(`/api/campaigns/${campaignId}/records?kind=character`, { token: p1.token }))[0];
  for (let i = 0; i < 30; i++) await ok(`/api/campaigns/${campaignId}/rolls`, { token: p1.token, body: { type: 'action', modifier: 1, characterId: ch.id, label: 'Agility' } });
  await sp.next((m) => m.type === 'roll' && m.roll.label === 'Agility');
  const secret = await ok(`/api/campaigns/${campaignId}/rolls`, { token: gm.token, body: { type: 'formula', formula: '1d20+5', visibility: 'gm', label: 'Ambush' } });
  await sg.next((m) => m.type === 'roll' && m.roll.id === secret.id);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!sp.msgs.some((m) => m.type === 'roll' && m.roll.id === secret.id));
  const pRolls = await ok(`/api/campaigns/${campaignId}/rolls`, { token: p1.token });
  assert.ok(!pRolls.some((r: any) => r.id === secret.id));
  const state = (await ok(`/api/campaigns/${campaignId}`, { token: gm.token })).campaign.state;
  const sheet = await ok(`/api/records/${ch.id}`, { token: p1.token });
  assert.ok(state.fear > 0 || sheet.data.hope > 2, 'rolls update Fear or Hope');
  assert.ok(state.fear <= 12);

  // Announcements reach the table live.
  await ok(`/api/campaigns/${campaignId}/announce`, { token: gm.token, body: { text: 'Break for 5' } });
  await sp.next((m) => m.type === 'announcement' && m.announcement.text === 'Break for 5');

  // Voice signalling is relayed only between people in the room.
  sg.send({ type: 'voice', campaignId, join: true });
  sp.send({ type: 'voice', campaignId, join: true });
  await sg.next((m) => m.type === 'voice' && m.room.length === 2);
  sg.send({ type: 'rtc', campaignId, to: p1.id, payload: { sdp: 'offer' } });
  const rtc = await sp.next((m) => m.type === 'rtc');
  assert.equal(rtc.from, gm.id);

  sg.ws.close();
  sp.ws.close();
});

test('uploads are type-checked and permission-checked', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a2d8b1d40000000049454e44ae426082', 'hex');
  const f = await ok('/api/files', { token: gm.token, raw: png, headers: { 'content-type': 'image/png', 'x-filename': 'map.png', 'x-campaign-id': campaignId, 'x-gm-only': 'true' } });
  assert.equal((await api('/api/files', { token: gm.token, raw: Buffer.from('not a png'), headers: { 'content-type': 'image/png' } })).status, 415);
  assert.equal((await fetch(`${base}/api/files/${f.id}`, { headers: { authorization: `Bearer ${gm.token}` } })).status, 200);
  assert.equal((await fetch(`${base}/api/files/${f.id}`, { headers: { authorization: `Bearer ${p1.token}` } })).status, 404, 'GM-only file hidden from players');
  assert.equal((await fetch(`${base}/api/files/${f.id}`)).status, 404);
});

test('backups, restore, duplicate, import and guarded deletion', async () => {
  const q1 = await ok(`/api/campaigns/${campaignId}/records`, { token: gm.token, body: { kind: 'quest', data: { ...BLANKS.quest(), name: 'Find the relic' } } });
  const b = await ok(`/api/campaigns/${campaignId}/backups`, { token: gm.token, body: {} });
  await ok(`/api/records/${q1.id}`, { method: 'PUT', token: gm.token, body: { data: { ...q1.data, name: 'Changed' } } });
  await ok(`/api/campaigns/${campaignId}/records`, { token: gm.token, body: { kind: 'quest', data: { ...BLANKS.quest(), name: 'Later quest' } } });
  const restored = await ok(`/api/campaigns/${campaignId}/backups/${b.id}/restore`, { token: gm.token, body: {} });
  assert.ok(restored.safetyBackupId);
  const quests = await ok(`/api/campaigns/${campaignId}/records?kind=quest`, { token: gm.token });
  assert.deepEqual(quests.map((x: any) => x.data.name), ['Find the relic']);
  assert.equal((await api(`/api/campaigns/${campaignId}/backups`, { token: p1.token })).status, 403);

  const dup = await ok(`/api/campaigns/${campaignId}/duplicate`, { token: gm.token, body: {} });
  assert.match(dup.name, /copy/);
  const exported = await ok(`/api/campaigns/${campaignId}/export`, { token: gm.token });
  const imported = await ok('/api/campaigns/import', { token: p2.token, body: { bundle: exported } });
  assert.equal(imported.role, 'gm');
  const impQuests = await ok(`/api/campaigns/${imported.id}/records?kind=quest`, { token: p2.token });
  assert.equal(impQuests.length, 1);
  assert.notEqual(impQuests[0].id, q1.id, 'imports get new ids');

  assert.equal((await api(`/api/campaigns/${dup.id}`, { method: 'DELETE', token: gm.token, body: {} })).status, 400);
  const del = await ok(`/api/campaigns/${dup.id}`, { method: 'DELETE', token: gm.token, body: { confirmName: dup.name } });
  assert.ok(del.backupId, 'a backup is made before deleting');
});

test('friends, messages and admin are separate from GM powers', async () => {
  await ok('/api/friends/request', { token: p1.token, body: { email: 'p2@example.com' } });
  const inc = await ok('/api/friends', { token: p2.token });
  assert.equal(inc.incoming.length, 1);
  await ok(`/api/friends/${p1.id}/accept`, { token: p2.token, body: {} });
  const conv = await ok('/api/conversations', { token: p1.token, body: { userIds: [p2.id] } });
  await ok(`/api/conversations/${conv.id}/messages`, { token: p1.token, body: { body: 'hello!' } });
  const msgs = await ok(`/api/conversations/${conv.id}/messages`, { token: p2.token });
  assert.equal(msgs[0].body, 'hello!');
  assert.equal((await api(`/api/conversations/${conv.id}/messages`, { token: gm.token })).status, 404);
  const outsider = await register('outsider');
  assert.equal((await api('/api/conversations', { token: outsider.token, body: { userIds: [p1.id] } })).status, 403);

  // p1 is GM of their own campaign but not an admin.
  await ok('/api/campaigns', { token: p1.token, body: { name: 'Mine' } });
  assert.equal((await api('/api/admin/users', { token: p1.token })).status, 403);
  const users = await ok('/api/admin/users', { token: gm.token });
  assert.ok(users.length >= 4);
  await ok(`/api/admin/users/${outsider.id}`, { method: 'PATCH', token: gm.token, body: { banned: true } });
  assert.equal((await api('/api/me', { token: outsider.token })).status, 401);
  assert.equal((await api('/api/auth/login', { body: { email: 'outsider@example.com', password: 'correct horse' } })).status, 403);
  // admin password reset: old password and sessions stop working, the temporary one signs in
  const forgetful = await register('forgetful');
  assert.equal((await api(`/api/admin/users/${forgetful.id}/password`, { token: p1.token, body: {} })).status, 403);
  const { password: temp } = await ok(`/api/admin/users/${forgetful.id}/password`, { token: gm.token, body: {} });
  assert.equal((await api('/api/me', { token: forgetful.token })).status, 401);
  assert.equal((await api('/api/auth/login', { body: { email: 'forgetful@example.com', password: 'correct horse' } })).status, 401);
  await ok('/api/auth/login', { body: { email: 'forgetful@example.com', password: temp } });
  const health = await ok('/api/admin/health', { token: gm.token });
  assert.ok(health.users >= 4);
  const dash = await ok('/api/me/dashboard', { token: p1.token });
  assert.ok(dash.campaigns.length >= 2);
  assert.ok(dash.characters.length >= 1);
});
