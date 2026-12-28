import { useEffect, useState } from 'react';
import { UserRound, Plus, Upload, ArrowLeft, Trash2, Download, ArrowRightLeft, NotebookPen } from 'lucide-react';
import { derive, parseBundle, rekeyBundle, uid, SRD, type CampaignRecord, type CharacterData } from '@daggerspire/core';
import { useApp, navigate } from '../../lib/app.tsx';
import { useMaybeCampaign, useCampaign } from '../../lib/campaign.tsx';
import type { Origin } from '../../lib/backend.ts';
import { openTextFileDialog } from '../../lib/native.ts';
import { Avatar, Badge, Button, Empty, PageHeader, Pips, SearchBox, useAction, useConfirm } from '../../ui/kit.tsx';
import { VisibilityBadge } from '../../ui/widgets.tsx';
import { CharacterSheet } from './Sheet.tsx';
import { useCharacterRecord, exportCharacter, VersionHistory } from './useCharacter.tsx';
import { MoveDialog } from './CharacterPage.tsx';

export function CharacterTile({ r, origin, onClick }: { r: CampaignRecord; origin: Origin; onClick: () => void }) {
  const app = useApp();
  const ch = r.data as CharacterData;
  const d = derive(ch, SRD);
  return (
    <button onClick={onClick} className="group flex w-full gap-4 rounded-xl border border-line bg-panel p-4 text-left shadow-[var(--shadow)] transition hover:border-accent">
      <Avatar name={ch.name || '?'} url={app.fileUrl(origin, ch.portrait)} size={56} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2"><span className="truncate font-display text-lg font-semibold group-hover:text-accent">{ch.name || 'Unnamed'}</span>{ch.dead && <Badge tone="danger">Dead</Badge>}</div>
        <div className="text-sm text-muted">Level {ch.level} {d.cls?.name ?? ch.classId} · {d.ancestry?.name}</div>
        <div className="mt-2 space-y-1">
          <Pips total={d.hpMax} marked={ch.hpMarked} tone="danger" label="HP" disabled />
          <Pips total={d.stressMax} marked={ch.stressMarked} tone="fear" label="Stress" disabled />
        </div>
      </div>
    </button>
  );
}

export default function Characters({ campaign }: { campaign?: boolean }) {
  return campaign ? <CampaignCharacters /> : <Library />;
}

function Library() {
  const app = useApp();
  const [list, setList] = useState<{ r: CampaignRecord; origin: Origin; where: string }[]>([]);
  const [q, setQ] = useState('');
  const { run } = useAction();
  const load = async () => {
    const out: typeof list = [];
    const localCampaigns = await app.local.listCampaigns();
    for (const r of await app.local.listRecords(null, 'character')) out.push({ r, origin: 'local', where: 'This computer' });
    for (const c of localCampaigns) for (const r of await app.local.listRecords(c.id, 'character')) out.push({ r, origin: 'local', where: c.name });
    if (app.remote) {
      const remoteCampaigns = await app.remote.listCampaigns().catch(() => []);
      for (const r of await app.remote.listRecords(null, 'character').catch(() => [])) {
        if (r.ownerId !== app.remote.me.id) continue;
        out.push({ r, origin: 'remote', where: r.campaignId ? remoteCampaigns.find((c) => c.id === r.campaignId)?.name ?? 'Online campaign' : 'Server library' });
      }
    }
    setList(out);
  };
  useEffect(() => void load(), [app.remote]);
  const importChar = () =>
    run(async () => {
      const f = await openTextFileDialog();
      if (!f) return;
      const b = parseBundle(f.text);
      const recs = b.records.filter((r) => r.kind === 'character');
      if (!recs.length) throw new Error('No characters in that file.');
      const keyed = rekeyBundle({ ...b, records: recs }, uid, app.local.me.id, null);
      for (const r of keyed.records) await app.local.saveRecord({ ...r, rev: 0, visibility: 'private' }, { isNew: true });
      await load();
    }, 'Character imported to this computer.');
  const shown = list.filter(({ r }) => (r.data as CharacterData).name.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <PageHeader title="My Characters" icon={<UserRound />} subtitle="Every character you own, on this computer and on your server." actions={<><Button icon={<Upload className="size-4" />} onClick={importChar}>Import</Button><Button variant="primary" icon={<Plus className="size-4" />} onClick={() => navigate('/create')}>New character</Button></>} />
      <SearchBox value={q} onChange={setQ} className="mb-4 max-w-sm" />
      {shown.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map(({ r, origin, where }) => (
            <div key={r.id} className="relative">
              <CharacterTile r={r} origin={origin} onClick={() => navigate(r.campaignId ? `/c/${origin}:${r.campaignId}/characters?id=${r.id}` : `/character/${origin}/${r.id}`)} />
              <Badge className="absolute right-3 top-3">{where}</Badge>
            </div>
          ))}
        </div>
      ) : (
        <Empty title="No characters yet" icon={<UserRound className="size-8" />} action={<Button variant="primary" onClick={() => navigate('/create')}>Create a character</Button>}>The guided creator walks you through class, heritage, traits, equipment, experiences and domain cards.</Empty>
      )}
    </>
  );
}

function CampaignCharacters() {
  const c = useCampaign();
  const app = useApp();
  const id = app.route.query.get('id');
  const list = c.list('character');
  const [q, setQ] = useState('');
  if (id) {
    const rec = c.get<'character'>(id);
    if (!rec) return <Empty title="Character not found" action={<Button onClick={() => navigate(`/c/${c.key}/characters`)}>All characters</Button>} />;
    return <CampaignSheet rec={rec} />;
  }
  const mine = list.filter((r) => r.ownerId === c.me.id);
  const others = list.filter((r) => r.ownerId !== c.me.id);
  const filter = (rs: typeof list) => rs.filter((r) => r.data.name.toLowerCase().includes(q.toLowerCase()));
  const ownerName = (id: string) => c.members.find((m) => m.id === id)?.name ?? '';
  return (
    <>
      <PageHeader title="Characters" icon={<UserRound />} actions={c.campaign.role !== 'observer' && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => navigate(`/c/${c.key}/create`)}>New character</Button>} />
      <SearchBox value={q} onChange={setQ} className="mb-4 max-w-sm" />
      {list.length === 0 && <Empty title="No characters in this campaign yet" action={c.campaign.role !== 'observer' && <Button variant="primary" onClick={() => navigate('/create?campaign=' + encodeURIComponent(`${c.origin}|${c.campaign.id}`))}>Create one</Button>}>Players create characters here, or bring one from their library.</Empty>}
      {mine.length > 0 && <h2 className="mb-2 font-display text-lg">Yours</h2>}
      <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{filter(mine).map((r) => <CharacterTile key={r.id} r={r} origin={c.origin} onClick={() => navigate(`/c/${c.key}/characters?id=${r.id}`)} />)}</div>
      {others.length > 0 && <h2 className="mb-2 font-display text-lg">The table</h2>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filter(others).map((r) => (
          <div key={r.id} className="relative">
            <CharacterTile r={r} origin={c.origin} onClick={() => navigate(`/c/${c.key}/characters?id=${r.id}`)} />
            <div className="absolute right-3 top-3 flex gap-1"><VisibilityBadge v={r.visibility} /><Badge>{ownerName(r.ownerId)}</Badge></div>
          </div>
        ))}
      </div>
    </>
  );
}

function CampaignSheet({ rec: live }: { rec: CampaignRecord<'character'> }) {
  const c = useCampaign();
  const { rec, change } = useCharacterRecord(c.backend, live);
  const ask = useConfirm();
  const [moving, setMoving] = useState(false);
  const editable = c.canEdit(live);
  const journal = c.list('note').filter((n) => n.data.attachedTo?.id === live.id);
  if (!rec) return null;
  return (
    <>
      <button onClick={() => navigate(`/c/${c.key}/characters`)} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" /> All characters</button>
      <CharacterSheet
        ch={rec.data}
        onChange={change}
        content={c.content}
        readOnly={!editable}
        characterId={rec.id}
        header={
          <>
            {rec.ownerId === c.me.id && (
              <Button variant="ghost" icon={<NotebookPen className="size-4" />} onClick={async () => {
                const existing = journal[0];
                const note = existing ?? (await c.create('note', { title: `${rec.data.name}'s journal`, scope: 'character', attachedTo: { kind: 'character', id: rec.id } }, { visibility: 'private' }));
                navigate(`/c/${c.key}/journal?id=${note.id}`);
              }}>Journal</Button>
            )}
            <Button variant="ghost" icon={<Download className="size-4" />} onClick={() => void exportCharacter(rec)}>Export</Button>
            {rec.ownerId === c.me.id && <Button variant="ghost" icon={<ArrowRightLeft className="size-4" />} onClick={() => setMoving(true)}>Move</Button>}
            {editable && (
              <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={async () => {
                if (!(await ask({ title: `Delete ${rec.data.name || 'this character'}?`, body: 'It moves to the campaign trash and can be restored.', danger: true, confirm: 'Delete' }))) return;
                await c.remove(rec);
                navigate(`/c/${c.key}/characters`);
              }} />
            )}
          </>
        }
        history={editable ? <VersionHistory backend={c.backend} id={rec.id} onRestored={(r) => change(r.data as CharacterData)} /> : undefined}
      />
      <MoveDialog open={moving} onClose={() => setMoving(false)} rec={rec} origin={c.origin} />
    </>
  );
}

export { useMaybeCampaign };
