import { useEffect, useState } from 'react';
import { Crown, Plus, Mail, Upload, Archive, HardDrive, Globe2, Users, Compass } from 'lucide-react';
import { parseBundle } from '@daggerspire/core';
import { useApp, navigate } from '../lib/app.tsx';
import type { Campaign, Origin } from '../lib/backend.ts';
import { openTextFileDialog } from '../lib/native.ts';
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, timeAgo, useAction, useToast } from '../ui/kit.tsx';
import { FRAMES } from '@daggerspire/core';

export function CampaignCard({ c }: { c: Campaign }) {
  const app = useApp();
  const cover = app.fileUrl(c.origin, c.coverFileId);
  return (
    <button onClick={() => navigate(`/c/${c.key}/overview`)} className="group overflow-hidden rounded-xl border border-line bg-panel text-left shadow-[var(--shadow)] transition hover:-translate-y-0.5 hover:border-accent">
      <div className="relative h-28 bg-gradient-to-br from-accent/30 via-fear/20 to-bg2">
        {cover && <img src={cover} alt="" className="absolute inset-0 size-full object-cover opacity-80" />}
        <div className="absolute left-3 top-3 flex gap-1">
          <Badge tone={c.role === 'gm' || c.role === 'cogm' ? 'gm' : 'neutral'}>{c.role === 'gm' ? 'GM' : c.role === 'cogm' ? 'Co-GM' : c.role}</Badge>
          <Badge>{c.origin === 'local' ? <><HardDrive className="size-3" /> This computer</> : <><Globe2 className="size-3" /> Online</>}</Badge>
          {c.archived && <Badge tone="danger">Archived</Badge>}
        </div>
      </div>
      <div className="p-4">
        <div className="font-display text-lg font-semibold group-hover:text-accent">{c.name}</div>
        <div className="mt-1 line-clamp-2 min-h-[2.5em] text-sm text-muted">{c.description || c.setting || 'No description yet.'}</div>
        <div className="mt-2 flex items-center justify-between text-xs text-faint">
          <span>{c.memberCount ? `${c.memberCount} member${c.memberCount === 1 ? '' : 's'}` : ''}</span>
          <span>Updated {timeAgo(c.updated)}</span>
        </div>
      </div>
    </button>
  );
}

export default function Campaigns() {
  const app = useApp();
  const toast = useToast();
  const [list, setList] = useState<Campaign[]>([]);
  const [tab, setTab] = useState<'active' | 'archived' | 'discover'>('active');
  const [creating, setCreating] = useState(app.route.query.get('new') === '1');
  const joinParam = app.route.query.get('join');
  const [joining, setJoining] = useState(!!joinParam);
  const [discover, setDiscover] = useState<any[]>([]);
  const { run } = useAction();
  // Links like daggerspire://join/CODE can arrive while this page is already open.
  useEffect(() => {
    if (joinParam) setJoining(true);
    if (app.route.query.get('new') === '1') setCreating(true);
  }, [joinParam, app.route.query.get('new')]);
  const load = async () => {
    const out = await app.local.listCampaigns();
    if (app.remote) out.push(...(await app.remote.listCampaigns().catch(() => [])));
    setList(out.sort((a, b) => b.updated - a.updated));
    if (app.remote) setDiscover(await app.remote.req<any[]>('GET', '/api/campaigns/discover').catch(() => []));
  };
  useEffect(() => void load(), [app.remote]);
  const importFile = () =>
    run(async () => {
      const f = await openTextFileDialog();
      if (!f) return;
      const bundle = parseBundle(f.text);
      if (bundle.scope !== 'campaign') throw new Error('That file is a ' + bundle.scope + ' export, not a campaign. Import it from the matching page.');
      const where: Origin = app.remote && confirm('Import to your online server? (Cancel imports it to this computer.)') ? 'remote' : 'local';
      const c = await app.backend(where).importCampaign(bundle);
      toast(`Imported ${c.name}.`, 'ok');
      navigate(`/c/${c.key}/overview`);
    });
  const shown = list.filter((c) => (tab === 'archived' ? c.archived : !c.archived));
  return (
    <>
      <PageHeader
        title="My Campaigns"
        icon={<Crown />}
        actions={
          <>
            <Button icon={<Upload className="size-4" />} onClick={importFile}>Import</Button>
            <Button icon={<Mail className="size-4" />} onClick={() => setJoining(true)}>Join with code</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New campaign</Button>
          </>
        }
      />
      <Tabs className="mb-5" value={tab} onChange={setTab} tabs={[{ id: 'active', label: 'Active' }, { id: 'archived', label: <span className="flex items-center gap-1"><Archive className="size-3.5" /> Archived</span> }, { id: 'discover', label: <span className="flex items-center gap-1"><Compass className="size-3.5" /> Friends' campaigns</span>, hidden: !app.remote }]} />
      {tab === 'discover' ? (
        discover.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {discover.map((d) => (
              <div key={d.id} className="rounded-xl border border-line bg-panel p-4">
                <div className="font-display text-lg">{d.name}</div>
                <p className="mb-3 text-sm text-muted">{d.description || d.setting}</p>
                <Button variant="primary" size="sm" icon={<Users className="size-3.5" />} onClick={() => run(async () => { await app.remote!.req('POST', `/api/campaigns/${d.id}/request-join`, {}); navigate(`/c/remote:${d.id}/overview`); })}>Join</Button>
              </div>
            ))}
          </div>
        ) : (
          <Empty title="Nothing to discover">Campaigns your friends set to "friends can join" appear here.</Empty>
        )
      ) : shown.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{shown.map((c) => <CampaignCard key={c.key} c={c} />)}</div>
      ) : (
        <Empty title={tab === 'archived' ? 'No archived campaigns' : 'No campaigns yet'} icon={<Crown className="size-8" />} action={tab === 'active' && <Button variant="primary" onClick={() => setCreating(true)}>Create a campaign</Button>}>
          {tab === 'active' && 'Run it on this computer, or on your server so players can join from their own computers.'}
        </Empty>
      )}
      <CreateCampaign open={creating} onClose={() => setCreating(false)} />
      <JoinCampaign open={joining} initial={joinParam && joinParam !== '1' ? joinParam : ''} onClose={() => setJoining(false)} />
    </>
  );
}

function CreateCampaign({ open, onClose }: { open: boolean; onClose: () => void }) {
  const app = useApp();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [setting, setSetting] = useState('');
  const [frame, setFrame] = useState('');
  const [where, setWhere] = useState<Origin>(app.remote ? 'remote' : 'local');
  const [visibility, setVisibility] = useState('invite');
  const { busy, run } = useAction();
  const create = () =>
    run(async () => {
      const f = FRAMES.find((x: any) => x.id === frame) as any;
      const c = await app.backend(where).createCampaign({ name, description: description || f?.tagline || '', setting: setting || f?.name || '', visibility, settings: { frame } as any });
      onClose();
      navigate(`/c/${c.key}/overview`);
    });
  return (
    <Modal open={open} onClose={onClose} title="New campaign" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!name.trim()} onClick={create}>Create campaign</Button></>}>
      <div className="space-y-4">
        <Field label="Campaign name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="The Witherwild" /></Field>
        <Field label="Where it lives">
          <div className="grid grid-cols-2 gap-2">
            {(['local', 'remote'] as Origin[]).map((o) => (
              <button key={o} disabled={o === 'remote' && !app.remote} onClick={() => setWhere(o)} className={`rounded-lg border p-3 text-left text-sm disabled:opacity-40 ${where === o ? 'border-accent bg-accent/10' : 'border-line'}`}>
                <div className="flex items-center gap-1.5 font-medium">{o === 'local' ? <HardDrive className="size-4" /> : <Globe2 className="size-4" />}{o === 'local' ? 'This computer' : 'Online server'}</div>
                <div className="text-xs text-muted">{o === 'local' ? 'Offline, just you as GM.' : app.remote ? 'Invite players to join live.' : 'Sign in to a server first.'}</div>
              </button>
            ))}
          </div>
        </Field>
        <Field label="Campaign frame (optional)" hint="Start from an SRD campaign frame, or leave blank.">
          <Select value={frame} onChange={(e) => setFrame(e.target.value)}>
            <option value="">Blank campaign</option>
            {FRAMES.map((f: any) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </Select>
        </Field>
        <Field label="Setting"><Input value={setting} onChange={(e) => setSetting(e.target.value)} placeholder="Homebrew world, SRD frame, …" /></Field>
        <Field label="Description"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        {where === 'remote' && (
          <Field label="Who can find it">
            <Select value={visibility} onChange={(e) => setVisibility(e.target.value)}>
              <option value="invite">Invitation only</option>
              <option value="friends">My friends can see and join it</option>
            </Select>
          </Field>
        )}
      </div>
    </Modal>
  );
}

function JoinCampaign({ open, onClose, initial }: { open: boolean; onClose: () => void; initial: string }) {
  const app = useApp();
  const [code, setCode] = useState(initial);
  const { busy, run } = useAction();
  useEffect(() => setCode(initial), [initial]);
  return (
    <Modal open={open} onClose={onClose} title="Join a campaign" footer={<Button variant="primary" busy={busy} disabled={!code.trim() || !app.remote} onClick={() => run(async () => { const c = await app.remote!.req('POST', '/api/join', { code }); onClose(); navigate(`/c/remote:${c.id}/overview`); })}>Join</Button>}>
      {app.remote ? (
        <Field label="Invitation code or link" hint="Your GM gives you a 6-letter code or a daggerspire://join/… link.">
          <Input autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABC234" />
        </Field>
      ) : (
        <p className="text-sm text-muted">Joining someone else's campaign needs their server. <button className="text-accent" onClick={() => (onClose(), navigate('/settings/app'))}>Sign in to a server</button> first.</p>
      )}
    </Modal>
  );
}
