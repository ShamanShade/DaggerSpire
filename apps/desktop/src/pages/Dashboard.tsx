import { useEffect, useState } from 'react';
import { Crown, UserRound, Mail, CalendarClock, Activity, FlaskConical, Users, Plus, Dices, Check, X } from 'lucide-react';
import { KIND_INFO, recordTitle, type CampaignRecord, type RecordKind } from '@daggerspire/core';
import { useApp, navigate } from '../lib/app.tsx';
import type { Campaign } from '../lib/backend.ts';
import { Avatar, Badge, Button, Empty, Panel, timeAgo, useAction } from '../ui/kit.tsx';
import { CampaignCard } from './Campaigns.tsx';

type Dash = {
  campaigns: Campaign[]; characters: CampaignRecord[]; invitations: any[]; sessions: CampaignRecord[];
  activity: { id: string; kind: RecordKind; campaignId: string; updatedAt: number; title: string }[]; homebrew: CampaignRecord[]; friends: any[];
};

export default function Dashboard() {
  const app = useApp();
  const [local, setLocal] = useState<{ campaigns: Campaign[]; characters: CampaignRecord[]; homebrew: CampaignRecord[]; sessions: CampaignRecord[] }>({ campaigns: [], characters: [], homebrew: [], sessions: [] });
  const [remote, setRemote] = useState<Dash | null>(null);
  const [remoteError, setRemoteError] = useState('');
  const { run } = useAction();
  const load = async () => {
    const campaigns = await app.local.listCampaigns();
    const lib = await app.local.listRecords(null);
    const inCampaigns = (await Promise.all(campaigns.map((c) => app.local.listRecords(c.id)))).flat();
    setLocal({
      campaigns,
      characters: [...lib, ...inCampaigns].filter((r) => r.kind === 'character'),
      homebrew: [...lib, ...inCampaigns].filter((r) => r.kind === 'homebrew'),
      sessions: inCampaigns.filter((r) => r.kind === 'session').sort((a, b) => b.updatedAt - a.updatedAt),
    });
    if (app.remote) {
      try {
        const d = await app.remote.req<Dash>('GET', '/api/me/dashboard');
        setRemote({ ...d, campaigns: d.campaigns.map((c) => ({ ...c, key: `remote:${c.id}`, origin: 'remote' as const })) });
        setRemoteError('');
      } catch (e) {
        setRemoteError((e as Error).message);
      }
    }
  };
  useEffect(() => void load(), [app.remote]);
  const campaigns = [...(remote?.campaigns ?? []), ...local.campaigns].filter((c) => !c.archived).sort((a, b) => b.updated - a.updated);
  const characters = [...(remote?.characters ?? []).map((r) => ({ r, origin: 'remote' as const })), ...local.characters.map((r) => ({ r, origin: 'local' as const }))];
  const sessions = [...(remote?.sessions ?? []).map((r) => ({ r, origin: 'remote' as const })), ...local.sessions.slice(0, 5).map((r) => ({ r, origin: 'local' as const }))];
  const name = app.connection?.user.name ?? app.profile.name;
  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl border border-line bg-panel p-6 shadow-[var(--shadow)]">
        <div className="absolute -right-10 -top-10 size-56 rounded-full bg-accent/10 blur-3xl" />
        <h1 className="font-display text-3xl font-bold">Welcome back{name ? `, ${name}` : ''}</h1>
        <p className="mt-1 text-muted">{campaigns.length ? `You're in ${campaigns.length} campaign${campaigns.length === 1 ? '' : 's'}.` : 'Start by creating a campaign or a character.'}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => navigate('/campaigns?new=1')}>New campaign</Button>
          <Button icon={<UserRound className="size-4" />} onClick={() => navigate('/create')}>New character</Button>
          <Button icon={<Mail className="size-4" />} onClick={() => navigate('/campaigns?join=1')}>Join with a code</Button>
          <Button variant="ghost" icon={<Dices className="size-4" />} onClick={() => navigate('/dice')}>Roll dice</Button>
        </div>
        {remoteError && <p className="mt-3 text-sm text-danger">Online server: {remoteError} Showing your local campaigns and the last copy of online ones.</p>}
      </div>

      {!!remote?.invitations.length && (
        <Panel title={<span className="flex items-center gap-2"><Mail className="size-4 text-accent" /> Campaign invitations</span>}>
          <div className="space-y-2">
            {remote.invitations.map((i) => (
              <div key={i.id} className="flex items-center gap-3 rounded-lg bg-panel2 px-3 py-2">
                <div className="flex-1"><b>{i.from_name}</b> invited you to <b>{i.campaign_name}</b> as {i.role === 'cogm' ? 'Co-GM' : i.role}</div>
                <Button size="sm" variant="primary" icon={<Check className="size-3.5" />} onClick={() => run(async () => { const r = await app.remote!.req('POST', `/api/invitations/${i.id}/accept`, {}); navigate(`/c/remote:${r.campaignId}/overview`); })}>Accept</Button>
                <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => run(() => app.remote!.req('POST', `/api/invitations/${i.id}/decline`, {}).then(load))}>Decline</Button>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <section>
        <h2 className="mb-3 flex items-center gap-2 font-display text-lg"><Crown className="size-5 text-accent" /> Your campaigns</h2>
        {campaigns.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{campaigns.slice(0, 6).map((c) => <CampaignCard key={c.key} c={c} />)}</div>
        ) : (
          <Empty title="No campaigns yet" action={<Button variant="primary" onClick={() => navigate('/campaigns?new=1')}>Create one</Button>}>Create a campaign on this computer, or join your GM's with an invitation code.</Empty>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title={<span className="flex items-center gap-2"><UserRound className="size-4 text-accent" /> Characters</span>} actions={<Button size="sm" variant="ghost" onClick={() => navigate('/characters')}>All</Button>}>
          {characters.length === 0 && <p className="text-sm text-muted">No characters yet.</p>}
          <div className="space-y-1">
            {characters.slice(0, 6).map(({ r, origin }) => (
              <button key={r.id} onClick={() => navigate(`/character/${origin}/${r.id}`)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-panel2">
                <Avatar name={(r.data as any).name || '?'} url={app.fileUrl(origin, (r.data as any).portrait)} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{(r.data as any).name || 'Unnamed'}</div>
                  <div className="text-xs text-muted">Level {(r.data as any).level} {(r.data as any).classId}</div>
                </div>
                <Badge>{origin === 'local' ? 'local' : 'online'}</Badge>
              </button>
            ))}
          </div>
        </Panel>
        <Panel title={<span className="flex items-center gap-2"><CalendarClock className="size-4 text-accent" /> Recent sessions</span>}>
          {sessions.length === 0 && <p className="text-sm text-muted">Sessions you plan or play show up here.</p>}
          {sessions.slice(0, 6).map(({ r, origin }) => (
            <button key={r.id} onClick={() => navigate(`/c/${origin}:${r.campaignId}/sessions?id=${r.id}`)} className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm hover:bg-panel2">
              <span className="truncate">{recordTitle(r) || `Session ${(r.data as any).number}`}</span>
              <Badge tone={(r.data as any).status === 'live' ? 'danger' : 'neutral'}>{(r.data as any).status}</Badge>
            </button>
          ))}
        </Panel>
        <Panel title={<span className="flex items-center gap-2"><Activity className="size-4 text-accent" /> Recent activity</span>}>
          {!remote?.activity.length && <p className="text-sm text-muted">Changes in your online campaigns appear here.</p>}
          {remote?.activity.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-2 py-1 text-sm">
              <span className="truncate"><span className="text-muted">{KIND_INFO[a.kind]?.label}:</span> {a.title || 'Untitled'}</span>
              <span className="shrink-0 text-xs text-faint">{timeAgo(a.updatedAt)}</span>
            </div>
          ))}
        </Panel>
        <Panel title={<span className="flex items-center gap-2"><FlaskConical className="size-4 text-accent" /> Saved homebrew</span>} actions={<Button size="sm" variant="ghost" onClick={() => navigate('/homebrew')}>Library</Button>}>
          {[...(remote?.homebrew ?? []), ...local.homebrew].length === 0 && <p className="text-sm text-muted">Homebrew you create is listed here.</p>}
          {[...(remote?.homebrew ?? []), ...local.homebrew].slice(0, 6).map((h) => (
            <div key={h.id} className="flex items-center justify-between py-1 text-sm"><span className="truncate">{recordTitle(h)}</span><Badge tone="accent">{(h.data as any).collection}</Badge></div>
          ))}
        </Panel>
        <Panel title={<span className="flex items-center gap-2"><Users className="size-4 text-accent" /> Friends</span>} actions={<Button size="sm" variant="ghost" onClick={() => navigate('/friends')}>Manage</Button>}>
          {!app.connection && <p className="text-sm text-muted">Sign in to a server to add friends.</p>}
          {remote?.friends.length === 0 && <p className="text-sm text-muted">No friends added yet.</p>}
          {remote?.friends.map((f: any) => (
            <div key={f.id} className="flex items-center gap-2 py-1 text-sm"><Avatar name={f.name} size={24} online={f.online} />{f.name}</div>
          ))}
        </Panel>
      </div>
    </div>
  );
}
