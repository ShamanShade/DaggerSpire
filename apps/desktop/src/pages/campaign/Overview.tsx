import { useEffect, useState } from 'react';
import { Home, Users, Settings, DatabaseBackup, Scroll, Skull, MapPin, CalendarClock, Activity, Megaphone, Copy, Trash2, Plus, Download, RotateCcw, Archive, CopyPlus, MessageSquare, Minus, Mail, Undo2 } from 'lucide-react';
import { COGM_PERMS, KIND_INFO, ROLE_LABELS, recordTitle, type CampaignRecord, type CoGmPerm, type Role } from '@daggerspire/core';
import { useApp, navigate } from '../../lib/app.tsx';
import { useCampaign } from '../../lib/campaign.tsx';
import type { RemoteBackend } from '../../lib/backend.ts';
import { saveFileDialog } from '../../lib/native.ts';
import { Avatar, Badge, Button, Empty, Field, IconButton, Input, Panel, Select, Tabs, Textarea, Toggle, bytes, timeAgo, useAction, useConfirm, useToast } from '../../ui/kit.tsx';
import { ImagePicker, RichText, RichView, VisibilityBadge } from '../../ui/widgets.tsx';
import { CharacterTile } from '../characters/Characters.tsx';

type Tab = 'overview' | 'members' | 'settings' | 'backups';

export default function Overview() {
  const c = useCampaign();
  const app = useApp();
  const tab = ((app.route.query.get('tab') as Tab) ?? 'overview') as Tab;
  const setTab = (t: Tab) => navigate(`/c/${c.key}/overview${t === 'overview' ? '' : `?tab=${t}`}`);
  const cover = app.fileUrl(c.origin, c.campaign.coverFileId);
  return (
    <>
      <div className="relative mb-5 overflow-hidden rounded-2xl border border-line bg-panel shadow-[var(--shadow)]">
        <div className="relative h-40 bg-gradient-to-br from-accent/30 via-fear/25 to-bg2">
          {cover && <img src={cover} alt="" className="absolute inset-0 size-full object-cover" />}
          <div className="absolute inset-0 bg-gradient-to-t from-panel via-panel/30 to-transparent" />
        </div>
        <div className="relative -mt-14 px-6 pb-5">
          <h1 className="font-display text-3xl font-bold">{c.campaign.name}</h1>
          <p className="text-muted">{c.campaign.setting}</p>
          {c.campaign.description && <p className="mt-2 max-w-3xl text-sm text-ink/90">{c.campaign.description}</p>}
        </div>
      </div>
      <Tabs className="mb-5" value={tab} onChange={setTab} tabs={[
        { id: 'overview', label: <span className="flex items-center gap-1.5"><Home className="size-3.5" />Overview</span> },
        { id: 'members', label: <span className="flex items-center gap-1.5"><Users className="size-3.5" />Members</span> },
        { id: 'settings', label: <span className="flex items-center gap-1.5"><Settings className="size-3.5" />Settings</span>, hidden: !c.can('settings') },
        { id: 'backups', label: <span className="flex items-center gap-1.5"><DatabaseBackup className="size-3.5" />Backups & export</span> },
      ]} />
      {tab === 'overview' && <Dashboard />}
      {tab === 'members' && <Members />}
      {tab === 'settings' && <CampaignSettingsForm />}
      {tab === 'backups' && <Backups />}
    </>
  );
}

function Dashboard() {
  const c = useCampaign();
  const go = (p: string) => navigate(`/c/${c.key}/${p}`);
  const quests = c.list('quest').filter((q) => q.data.status === 'active' || q.data.status === 'available');
  const sessions = c.list('session').sort((a, b) => b.data.number - a.data.number);
  const live = sessions.find((s) => s.data.status === 'live' || s.data.status === 'paused');
  const upcoming = sessions.filter((s) => s.data.status === 'planned').sort((a, b) => a.data.number - b.data.number);
  const npcs = c.list('npc').slice(0, 8);
  const locations = c.list('location').slice(0, 8);
  const notes = c.list('note').filter((n) => n.data.scope === 'campaign' || n.visibility === 'party').slice(0, 5);
  const recent = [...c.list('npc'), ...c.list('quest'), ...c.list('location'), ...c.list('lore'), ...c.list('handout'), ...c.list('note'), ...c.list('character'), ...c.list('session')]
    .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10);
  const [announce, setAnnounce] = useState('');
  const { run } = useAction();
  return (
    <div className="grid gap-5 xl:grid-cols-3">
      <div className="space-y-5 xl:col-span-2">
        <Panel title="Party" actions={<Button size="sm" variant="ghost" onClick={() => go('party')}>Open</Button>}>
          {c.list('character').length ? (
            <div className="grid gap-3 md:grid-cols-2">{c.list('character').map((r) => <CharacterTile key={r.id} r={r} origin={c.origin} onClick={() => navigate(`/c/${c.key}/characters?id=${r.id}`)} />)}</div>
          ) : <Empty title="No characters yet" action={<Button onClick={() => go('characters')}>Characters</Button>}>Players add their characters from the Characters page.</Empty>}
        </Panel>
        <div className="grid gap-5 md:grid-cols-2">
          <Panel title={<span className="flex items-center gap-2"><Scroll className="size-4 text-accent" />Quests</span>} actions={<Button size="sm" variant="ghost" onClick={() => go('quests')}>All</Button>}>
            {quests.length === 0 && <p className="text-sm text-muted">No open quests.</p>}
            {quests.slice(0, 6).map((q) => {
              const done = q.data.objectives.filter((o) => o.done).length;
              return (
                <button key={q.id} onClick={() => navigate(`/c/${c.key}/quests?id=${q.id}`)} className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-panel2">
                  <div className="flex items-center justify-between text-sm"><span>{q.data.name || 'Untitled quest'}</span><span className="flex gap-1"><VisibilityBadge v={q.visibility} /><Badge>{q.data.type}</Badge></span></div>
                  {q.data.objectives.length > 0 && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full bg-accent" style={{ width: `${(done / q.data.objectives.length) * 100}%` }} /></div>}
                </button>
              );
            })}
          </Panel>
          <Panel title={<span className="flex items-center gap-2"><Skull className="size-4 text-accent" />Important NPCs</span>} actions={<Button size="sm" variant="ghost" onClick={() => go('npcs')}>All</Button>}>
            {npcs.length === 0 && <p className="text-sm text-muted">No NPCs yet.</p>}
            {npcs.map((n) => <button key={n.id} onClick={() => navigate(`/c/${c.key}/npcs?id=${n.id}`)} className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-sm hover:bg-panel2"><span>{n.data.name || 'Unnamed'} <span className="text-muted">{n.data.occupation}</span></span><VisibilityBadge v={n.visibility} /></button>)}
          </Panel>
          <Panel title={<span className="flex items-center gap-2"><MapPin className="size-4 text-accent" />Locations</span>} actions={<Button size="sm" variant="ghost" onClick={() => go('world')}>World</Button>}>
            {locations.length === 0 && <p className="text-sm text-muted">No locations yet.</p>}
            {locations.map((l) => <button key={l.id} onClick={() => navigate(`/c/${c.key}/world?tab=location&id=${l.id}`)} className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-sm hover:bg-panel2"><span>{l.data.name || 'Unnamed'}</span><Badge>{l.data.type}</Badge></button>)}
          </Panel>
          <Panel title="Campaign journal" actions={<Button size="sm" variant="ghost" onClick={() => go('journal')}>Journal</Button>}>
            {notes.length === 0 && <p className="text-sm text-muted">Shared notes show up here.</p>}
            {notes.map((n) => <button key={n.id} onClick={() => navigate(`/c/${c.key}/journal?id=${n.id}`)} className="block w-full truncate rounded-lg px-2 py-1 text-left text-sm hover:bg-panel2">{n.data.title || 'Untitled'}</button>)}
          </Panel>
        </div>
      </div>
      <div className="space-y-5">
        <Panel title={<span className="flex items-center gap-2"><CalendarClock className="size-4 text-accent" />Sessions</span>} actions={<Button size="sm" variant="ghost" onClick={() => go('sessions')}>Planner</Button>}>
          {live ? (
            <button onClick={() => navigate(`/c/${c.key}/sessions?id=${live.id}`)} className="mb-3 w-full rounded-xl border border-danger/40 bg-danger/5 p-3 text-left">
              <div className="text-xs font-semibold uppercase text-danger">{live.data.status === 'live' ? 'Live now' : 'Paused'}</div>
              <div className="font-display">{live.data.title || `Session ${live.data.number}`}</div>
            </button>
          ) : null}
          <div className="text-xs font-semibold uppercase text-muted">Upcoming</div>
          {upcoming.length === 0 && <p className="text-sm text-muted">Nothing planned.</p>}
          {upcoming.slice(0, 3).map((s) => <div key={s.id} className="flex justify-between py-1 text-sm"><span>#{s.data.number} {s.data.title}</span><span className="text-muted">{s.data.plannedAt ? new Date(s.data.plannedAt).toLocaleDateString() : ''}</span></div>)}
          <div className="mt-2 text-xs font-semibold uppercase text-muted">History</div>
          {sessions.filter((s) => s.data.status === 'done').slice(0, 4).map((s) => <button key={s.id} onClick={() => navigate(`/c/${c.key}/sessions?id=${s.id}`)} className="block w-full truncate py-1 text-left text-sm hover:text-accent">#{s.data.number} {s.data.title}</button>)}
        </Panel>
        {c.isGm && (
          <Panel title={<span className="flex items-center gap-2"><Skull className="size-4 text-fear" />Fear</span>}>
            <div className="flex items-center gap-3">
              <IconButton label="Spend Fear" onClick={() => void c.setState({ fear: Math.max(0, (c.campaign.state.fear ?? 0) - 1) })}><Minus className="size-4" /></IconButton>
              <div className="flex flex-1 flex-wrap gap-1">{Array.from({ length: 12 }, (_, i) => <span key={i} className={`size-4 rounded-full border ${i < (c.campaign.state.fear ?? 0) ? 'border-fear bg-fear' : 'border-line'}`} />)}</div>
              <IconButton label="Gain Fear" onClick={() => void c.setState({ fear: Math.min(12, (c.campaign.state.fear ?? 0) + 1) })}><Plus className="size-4" /></IconButton>
            </div>
          </Panel>
        )}
        {c.isGm && (
          <Panel title={<span className="flex items-center gap-2"><Megaphone className="size-4 text-accent" />Announce to the table</span>}>
            <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), announce.trim() && void run(async () => { await c.backend.announce(c.campaign.id, announce); setAnnounce(''); }, 'Announced.'))}>
              <Input value={announce} onChange={(e) => setAnnounce(e.target.value)} placeholder="Session starts in 10 minutes!" />
              <Button type="submit">Send</Button>
            </form>
          </Panel>
        )}
        {c.origin === 'remote' && c.conversationId && <Button className="w-full" icon={<MessageSquare className="size-4" />} onClick={() => navigate(`/messages/${c.conversationId}`)}>Campaign chat</Button>}
        <Panel title={<span className="flex items-center gap-2"><Activity className="size-4 text-accent" />Recent activity</span>}>
          {recent.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-2 py-1 text-sm">
              <span className="truncate"><span className="text-muted">{KIND_INFO[r.kind].label}:</span> {recordTitle(r)}</span>
              <span className="shrink-0 text-xs text-faint">{timeAgo(r.updatedAt)}</span>
            </div>
          ))}
        </Panel>
      </div>
    </div>
  );
}

function Members() {
  const c = useCampaign();
  const app = useApp();
  const toast = useToast();
  const ask = useConfirm();
  const remote = c.origin === 'remote' ? (c.backend as RemoteBackend) : null;
  const [invites, setInvites] = useState<{ codes: any[]; direct: any[] }>({ codes: [], direct: [] });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('player');
  const { busy, run } = useAction();
  const canManage = c.can('members');
  const load = async () => {
    if (remote && canManage) await remote.req('GET', `/api/campaigns/${c.campaign.id}/invites`).then(setInvites).catch(() => {});
  };
  useEffect(() => void load(), []);
  if (!remote) {
    return (
      <Empty title="This campaign lives on this computer" icon={<Users className="size-8" />} action={app.remote ? <Button variant="primary" onClick={() => run(async () => { const b = await c.backend.exportCampaign(c.campaign.id, false); const n = await app.remote!.importCampaign(b); navigate(`/c/${n.key}/overview?tab=members`); }, 'Copied to your server. Invite players there.')}>Copy it to my server</Button> : <Button onClick={() => navigate('/settings/app')}>Sign in to a server</Button>}>
        To play with people on other computers, put the campaign on a DaggerSpire server. Your local copy stays here.
      </Empty>
    );
  }
  const setMember = (uid: string, patch: { role?: Role; perms?: CoGmPerm[]; transferOwnership?: boolean }) =>
    run(() => remote.req('PATCH', `/api/campaigns/${c.campaign.id}/members/${uid}`, patch).then(() => c.reload()));
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Panel title={`Members (${c.members.length})`} className="lg:col-span-2" bodyClass="p-0">
        {c.members.map((m) => (
          <div key={m.id} className="border-b border-line/50 px-4 py-3">
            <div className="flex items-center gap-3">
              <Avatar name={m.name} url={app.fileUrl('remote', m.avatarFileId)} online={c.onlineIds.includes(m.id)} />
              <div className="flex-1">
                <div className="font-medium">{m.name}{m.id === c.me.id && <span className="text-muted"> (you)</span>}{m.id === c.campaign.ownerId && <Badge className="ml-2" tone="accent">Owner</Badge>}</div>
                <div className="text-xs text-muted">{c.onlineIds.includes(m.id) ? 'Online' : 'Offline'}</div>
              </div>
              {c.campaign.role === 'gm' && m.id !== c.campaign.ownerId ? (
                <Select className="w-44" value={m.role} onChange={(e) => void setMember(m.id, { role: e.target.value as Role })}>
                  {(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                </Select>
              ) : <Badge tone={m.role === 'gm' || m.role === 'cogm' ? 'gm' : 'neutral'}>{ROLE_LABELS[m.role]}</Badge>}
              {(m.id === c.me.id || canManage) && m.id !== c.campaign.ownerId && (
                <IconButton label={m.id === c.me.id ? 'Leave campaign' : 'Remove'} onClick={async () => {
                  if (!(await ask({ title: m.id === c.me.id ? 'Leave this campaign?' : `Remove ${m.name}?`, body: 'Their characters stay in the campaign.', danger: true }))) return;
                  await run(() => remote.req('DELETE', `/api/campaigns/${c.campaign.id}/members/${m.id}`, {}));
                  if (m.id === c.me.id) navigate('/campaigns');
                  else void c.reload();
                }}><Trash2 className="size-4" /></IconButton>
              )}
            </div>
            {m.role === 'cogm' && c.campaign.role === 'gm' && (
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 pl-12">
                {(Object.keys(COGM_PERMS) as CoGmPerm[]).map((p) => (
                  <label key={p} className="flex items-center gap-1.5 text-xs text-muted">
                    <input type="checkbox" checked={m.perms.includes(p)} onChange={(e) => void setMember(m.id, { perms: e.target.checked ? [...m.perms, p] : m.perms.filter((x) => x !== p) })} />
                    {COGM_PERMS[p]}
                  </label>
                ))}
              </div>
            )}
            {c.campaign.role === 'gm' && c.campaign.ownerId === c.me.id && m.role === 'gm' && m.id !== c.me.id && (
              <button className="mt-1 pl-12 text-xs text-accent" onClick={async () => (await ask({ title: `Make ${m.name} the campaign owner?`, body: 'They will be able to delete the campaign and manage all GMs.' })) && void setMember(m.id, { transferOwnership: true })}>Transfer ownership</button>
            )}
          </div>
        ))}
      </Panel>
      {canManage && (
        <div className="space-y-5">
          <Panel title="Invitation codes" actions={<Button size="sm" icon={<Plus className="size-3.5" />} busy={busy} onClick={() => run(() => remote.req('POST', `/api/campaigns/${c.campaign.id}/invites`, { role: 'player', expiresDays: 7 }).then(load))}>New code</Button>}>
            {invites.codes.length === 0 && <p className="text-sm text-muted">Create a code and send it (or its link) to your players.</p>}
            {invites.codes.map((i) => {
              const expired = i.expires && i.expires < Date.now();
              return (
                <div key={i.id} className="mb-2 flex items-center gap-2 rounded-lg bg-panel2 px-3 py-2">
                  <code className="font-mono text-lg tracking-widest text-accent">{i.code}</code>
                  <div className="flex-1 text-xs text-muted">{i.role} · {expired ? 'expired' : i.expires ? `until ${new Date(i.expires).toLocaleDateString()}` : 'no expiry'} · used {i.uses}</div>
                  <IconButton label="Copy link" onClick={() => (navigator.clipboard.writeText(`daggerspire://join/${i.code}`), toast('Invitation link copied.', 'ok'))}><Copy className="size-4" /></IconButton>
                  <IconButton label="Revoke" onClick={() => run(() => remote.req('DELETE', `/api/campaigns/${c.campaign.id}/invites/${i.id}`).then(load))}><Trash2 className="size-4" /></IconButton>
                </div>
              );
            })}
          </Panel>
          <Panel title="Invite someone with an account">
            <form className="space-y-2" onSubmit={(e) => (e.preventDefault(), void run(async () => { await remote.req('POST', `/api/campaigns/${c.campaign.id}/invite-user`, { email, role }); setEmail(''); await load(); }, 'Invitation sent.'))}>
              <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="player@email.com" />
              <div className="flex gap-2">
                <Select value={role} onChange={(e) => setRole(e.target.value)} className="flex-1">
                  <option value="player">Player</option>
                  <option value="observer">Observer</option>
                  {c.campaign.role === 'gm' && <option value="cogm">Co-Game Master</option>}
                </Select>
                <Button type="submit" variant="primary" icon={<Mail className="size-4" />}>Invite</Button>
              </div>
            </form>
            {invites.direct.filter((d) => d.status === 'pending').map((d) => <div key={d.id} className="mt-2 text-xs text-muted">{d.user_name}: waiting</div>)}
          </Panel>
        </div>
      )}
    </div>
  );
}

function CampaignSettingsForm() {
  const c = useCampaign();
  const ask = useConfirm();
  const { busy, run } = useAction();
  const s = c.campaign.settings;
  const [f, setF] = useState({ name: c.campaign.name, description: c.campaign.description, setting: c.campaign.setting, houseRules: c.campaign.houseRules, visibility: c.campaign.visibility, coverFileId: c.campaign.coverFileId });
  const save = (patch: object = f) => run(() => c.backend.updateCampaign(c.campaign.id, patch).then(() => c.reload()), 'Saved.');
  const setSetting = (patch: object) => void run(() => c.backend.updateCampaign(c.campaign.id, { settings: { ...s, ...patch } }).then(() => c.reload()));
  const collections = [...new Set(c.list('homebrew').map((h) => h.data.collectionName || 'My homebrew'))];
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-5 lg:col-span-2">
        <Panel title="Campaign details" actions={<Button variant="primary" size="sm" busy={busy} onClick={() => void save()}>Save</Button>}>
          <div className="flex gap-4">
            <ImagePicker value={f.coverFileId} onChange={(id) => setF({ ...f, coverFileId: id ?? null })} label="Cover art" className="h-32 w-56" />
            <div className="grid flex-1 gap-3">
              <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="Setting"><Input value={f.setting} onChange={(e) => setF({ ...f, setting: e.target.value })} /></Field>
            </div>
          </div>
          <Field label="Description" className="mt-3"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          {c.origin === 'remote' && (
            <Field label="Who can find it" className="mt-3">
              <Select value={f.visibility} onChange={(e) => setF({ ...f, visibility: e.target.value })}>
                <option value="invite">Invitation only</option>
                <option value="friends">My friends can see and join it</option>
              </Select>
            </Field>
          )}
        </Panel>
        <Panel title="House rules" actions={<Button size="sm" variant="primary" busy={busy} onClick={() => void save({ houseRules: f.houseRules })}>Save</Button>}>
          <RichText value={f.houseRules} onChange={(houseRules) => setF((x) => ({ ...x, houseRules }))} placeholder="Optional rules and table agreements everyone should know…" />
        </Panel>
      </div>
      <div className="space-y-5">
        <Panel title="Table rules">
          <div className="space-y-4">
            <Toggle checked={s.partyInventory !== false} onChange={(v) => setSetting({ partyInventory: v })} label="Shared party inventory" />
            <Toggle checked={s.observersSeeParty !== false} onChange={(v) => setSetting({ observersSeeParty: v })} label="Observers see party information" />
            <Field label="Default visibility of player rolls">
              <Select value={s.playerRollVisibility ?? 'public'} onChange={(e) => setSetting({ playerRollVisibility: e.target.value })}>
                <option value="public">Everyone</option>
                <option value="private">Player and GMs</option>
              </Select>
            </Field>
            <Toggle checked={!!s.lockRollVisibility} onChange={(v) => setSetting({ lockRollVisibility: v })} label="Players can't change roll visibility" />
            <Field label="Optional rules" hint="Comma-separated, e.g. Massive Damage, Gold Coins">
              <Input defaultValue={(s.optionalRules ?? []).join(', ')} onBlur={(e) => setSetting({ optionalRules: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
            </Field>
          </div>
        </Panel>
        <Panel title="Homebrew collections">
          {collections.length === 0 && <p className="text-sm text-muted">Add homebrew from the Homebrew Library.</p>}
          {collections.map((name) => (
            <Toggle key={name} checked={!(s.homebrewDisabled ?? []).includes(name)} onChange={(v) => setSetting({ homebrewDisabled: v ? (s.homebrewDisabled ?? []).filter((x) => x !== name) : [...(s.homebrewDisabled ?? []), name] })} label={name} />
          ))}
        </Panel>
        <Panel title="Campaign">
          <div className="space-y-2">
            <Button className="w-full" icon={<CopyPlus className="size-4" />} onClick={() => run(async () => { const n = await c.backend.duplicateCampaign(c.campaign.id); navigate(`/c/${n.key}/overview`); }, 'Duplicated.')}>Duplicate campaign</Button>
            {c.campaign.role === 'gm' && <Button className="w-full" icon={<Archive className="size-4" />} onClick={() => run(() => c.backend.updateCampaign(c.campaign.id, { archived: !c.campaign.archived }).then(() => c.reload()), c.campaign.archived ? 'Restored from archive.' : 'Archived (a backup was made first).')}>{c.campaign.archived ? 'Unarchive' : 'Archive'}</Button>}
            {c.campaign.role === 'gm' && (
              <Button className="w-full" variant="danger" icon={<Trash2 className="size-4" />} onClick={async () => {
                if (!(await ask({ title: 'Delete this campaign?', body: 'Everything in it is removed for everyone. A full backup is made first so it can be recovered.', danger: true, confirm: 'Delete forever', typeToConfirm: c.campaign.name }))) return;
                await run(() => c.backend.deleteCampaign(c.campaign.id, c.campaign.name));
                navigate('/campaigns');
              }}>Delete campaign</Button>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Backups() {
  const c = useCampaign();
  const ask = useConfirm();
  const [list, setList] = useState<{ id: string; reason: string; created: number; size: number }[]>([]);
  const [trash, setTrash] = useState<CampaignRecord[]>([]);
  const { busy, run } = useAction();
  const load = async () => {
    if (c.campaign.role === 'gm') setList(await c.backend.campaignBackups(c.campaign.id).catch(() => []));
    setTrash(await c.backend.trash(c.campaign.id).catch(() => []));
  };
  useEffect(() => void load(), []);
  const exp = (playerSafe: boolean) =>
    run(async () => {
      const b = await c.backend.exportCampaign(c.campaign.id, playerSafe);
      const path = await saveFileDialog(`${c.campaign.name.replace(/[^\w -]/g, '')}${playerSafe ? ' (players)' : ''}.dspire`, JSON.stringify(b));
      return path;
    }, 'Exported.');
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Export">
        <p className="mb-3 text-sm text-muted">Exports are .dspire files (documented JSON) that any DaggerSpire install can import, on this computer or a server.</p>
        <div className="flex flex-wrap gap-2">
          {c.isGm && <Button variant="primary" icon={<Download className="size-4" />} busy={busy} onClick={() => void exp(false)}>Full campaign (GM)</Button>}
          <Button icon={<Download className="size-4" />} busy={busy} onClick={() => void exp(true)}>Player-safe copy</Button>
        </div>
        <p className="mt-2 text-xs text-faint">The player-safe copy leaves out every GM-only record, secret, hidden token and secret roll.</p>
      </Panel>
      {c.campaign.role === 'gm' && (
        <Panel title="Backups" actions={<Button size="sm" variant="primary" busy={busy} onClick={() => run(() => c.backend.createCampaignBackup(c.campaign.id).then(load), 'Backup saved.')}>Back up now</Button>}>
          <p className="mb-2 text-xs text-muted">{c.origin === 'remote' ? 'The server backs up automatically each day it changes, when sessions start and end, and before archiving, restoring or deleting.' : 'This computer snapshots all your local data every 15 minutes when something changed (Settings → Application). Campaign backups below are extra copies you make.'}</p>
          {list.length === 0 && <p className="text-sm text-muted">No campaign backups yet.</p>}
          {list.map((b) => (
            <div key={b.id} className="flex items-center gap-2 border-b border-line/50 py-2 text-sm">
              <span className="flex-1">{new Date(b.created).toLocaleString()} <Badge>{b.reason}</Badge></span>
              <span className="text-xs text-faint">{bytes(b.size)}</span>
              <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={async () => {
                if (!(await ask({ title: 'Restore this backup?', body: 'The campaign goes back to how it was then. A safety backup of the current state is made first.', confirm: 'Restore' }))) return;
                await run(() => c.backend.restoreCampaignBackup(c.campaign.id, b.id).then(() => (c.reload(), load())), 'Restored.');
              }}>Restore</Button>
            </div>
          ))}
        </Panel>
      )}
      <Panel title="Trash" className="lg:col-span-2">
        {trash.length === 0 && <p className="text-sm text-muted">Deleted records you can restore show up here.</p>}
        {trash.map((r) => (
          <div key={r.id} className="flex items-center gap-2 border-b border-line/50 py-2 text-sm">
            <Badge>{KIND_INFO[r.kind].label}</Badge>
            <span className="flex-1">{recordTitle(r)}</span>
            <span className="text-xs text-faint">deleted {timeAgo(r.deletedAt ?? r.updatedAt)}</span>
            <Button size="sm" variant="ghost" icon={<Undo2 className="size-3.5" />} onClick={() => run(() => c.backend.undelete(r.id).then(() => (load(), c.reload())), 'Restored.')}>Restore</Button>
          </div>
        ))}
      </Panel>
    </div>
  );
}

export { RichView };
