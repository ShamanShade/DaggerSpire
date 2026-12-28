import { useEffect, useState } from 'react';
import { CalendarClock, Plus, Play, Pause, Square, Trash2, Sparkles, Megaphone, Download } from 'lucide-react';
import { makeBundle, uid, type CampaignRecord, type SessionData } from '@daggerspire/core';
import { useApp, navigate } from '../../lib/app.tsx';
import { useCampaign } from '../../lib/campaign.tsx';
import { saveFileDialog } from '../../lib/native.ts';
import { askAi, aiReady } from '../../lib/ai.ts';
import { Badge, Button, Empty, Field, IconButton, Input, Modal, PageHeader, Panel, Textarea, cx, useAction, useConfirm, useToast } from '../../ui/kit.tsx';
import { RecordChip, RichText, RichView, SaveState, htmlToText, useAutosave } from '../../ui/widgets.tsx';
import { DiceFeed } from '../Dice.tsx';

const fmt = (ms: number) => `${Math.floor(ms / 3600000)}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

export default function Sessions() {
  const c = useCampaign();
  const app = useApp();
  const sessions = c.list('session').sort((a, b) => b.data.number - a.data.number);
  const id = app.route.query.get('id') ?? sessions.find((s) => s.data.status === 'live' || s.data.status === 'paused')?.id;
  const sel = id ? c.get<'session'>(id) : undefined;
  const create = async () => {
    const r = await c.create('session', { number: (sessions[0]?.data.number ?? 0) + 1, title: '' });
    navigate(`/c/${c.key}/sessions?id=${r.id}`);
  };
  return (
    <>
      <PageHeader title="Sessions" icon={<CalendarClock />} subtitle="Plan before, run during, record after." actions={c.can('sessions') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => void create()}>Plan a session</Button>} />
      <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
        <aside className="space-y-1">
          {sessions.length === 0 && <p className="text-sm text-muted">{c.isGm ? 'No sessions yet.' : 'Session summaries your GM shares appear here.'}</p>}
          {sessions.map((s) => (
            <button key={s.id} onClick={() => navigate(`/c/${c.key}/sessions?id=${s.id}`)} className={cx('flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm', s.id === sel?.id ? 'bg-accent/15' : 'hover:bg-panel2')}>
              <span className="truncate">#{s.data.number} {s.data.title}</span>
              <Badge tone={s.data.status === 'live' ? 'danger' : s.data.status === 'done' ? 'neutral' : 'accent'}>{s.data.status}</Badge>
            </button>
          ))}
        </aside>
        {sel ? <SessionView key={sel.id} rec={sel} /> : <Empty title="Pick a session" icon={<CalendarClock className="size-8" />} />}
      </div>
    </>
  );
}

function SessionView({ rec }: { rec: CampaignRecord<'session'> }) {
  const c = useCampaign();
  const ask = useConfirm();
  const toast = useToast();
  const editable = c.canEdit(rec) && c.can('sessions');
  const [d, setD] = useState<SessionData>(rec.data);
  useEffect(() => { if (!editable) setD(rec.data); }, [rec.rev]);
  const state = useAutosave(d, (data) => (editable ? c.save({ ...rec, data }) : undefined));
  const set = (p: Partial<SessionData>) => setD((x) => ({ ...x, ...p }));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const elapsed = d.startedAt ? (d.endedAt ?? (d.status === 'paused' && d.pausedAt ? d.pausedAt : now)) - d.startedAt - (d.pausedMs ?? 0) : 0;
  const [summarizing, setSummarizing] = useState<string | null>(null);
  const { busy, run } = useAction();
  const start = async () => {
    const next = { ...d, status: 'live' as const, startedAt: d.startedAt ?? Date.now(), pausedMs: (d.pausedMs ?? 0) + (d.pausedAt ? Date.now() - d.pausedAt : 0), pausedAt: undefined };
    setD(next);
    await c.save({ ...rec, data: next, visibility: 'party' });
    await c.setState({ liveSessionId: rec.id });
  };
  const pause = () => set({ status: 'paused', pausedAt: Date.now() });
  const end = async () => {
    if (!(await ask({ title: 'End the session?', body: 'You can then write the summary. The campaign is backed up automatically.' }))) return;
    set({ status: 'done', endedAt: Date.now() });
    await c.setState({ liveSessionId: null });
  };
  const sessionRolls = c.rolls.filter((r) => d.startedAt && r.created >= d.startedAt && (!d.endedAt || r.created <= d.endedAt));
  const summarize = () =>
    run(async () => {
      const notes = c.list('note').filter((n) => n.data.scope === 'session' || n.data.attachedTo?.id === rec.id).map((n) => htmlToText(n.data.body)).join('\n');
      const text = await askAi(
        `Summarize this tabletop RPG session for the campaign record in 2-4 short paragraphs, then list key discoveries and quest changes as bullet points. Do not invent events.\n\nPlanned: ${d.plannedEvents.map((e) => `${e.done ? '[done]' : '[not done]'} ${e.text}`).join('; ')}\nGM notes: ${htmlToText(d.description)}\nSession notes: ${notes}\nRolls: ${sessionRolls.slice(0, 40).map((r) => `${r.who} ${r.label} ${r.roll.summary ?? r.roll.total}`).join('; ')}`,
      );
      setSummarizing(text);
    });
  const exportSession = () => saveFileDialog(`Session ${d.number}.dspire`, JSON.stringify(makeBundle('session', [{ ...rec, data: d }], { app: 'DaggerSpire desktop' })));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel p-4">
        <span className="font-display text-2xl text-muted">#{d.number}</span>
        {editable ? <Input value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="Session title" className="w-72 max-w-full font-display text-lg" /> : <h2 className="font-display text-xl">{d.title}</h2>}
        {d.startedAt && <span className={cx('font-mono text-lg', d.status === 'live' ? 'text-danger' : 'text-muted')}>{fmt(elapsed)}</span>}
        {editable && <SaveState state={state} />}
        {editable && (
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            {d.status !== 'live' && d.status !== 'done' && <Button variant="primary" icon={<Play className="size-4" />} onClick={() => void start()}>{d.status === 'paused' ? 'Resume' : 'Start session'}</Button>}
            {d.status === 'live' && <Button icon={<Pause className="size-4" />} onClick={pause}>Pause</Button>}
            {(d.status === 'live' || d.status === 'paused') && <Button variant="danger" icon={<Square className="size-4" />} onClick={() => void end()}>End</Button>}
            {d.status !== 'live' && <Button variant="ghost" icon={<Megaphone className="size-4" />} onClick={() => void c.backend.announce(c.campaign.id, `Next session: #${d.number} ${d.title}${d.plannedAt ? ` on ${new Date(d.plannedAt).toLocaleString()}` : ''}`, true).then(() => toast('Announced.', 'ok'))}>Announce</Button>}
            <IconButton label="Export session" onClick={() => void exportSession()}><Download className="size-4" /></IconButton>
            <IconButton label="Delete" onClick={async () => (await ask({ title: 'Delete this session?', danger: true })) && (await c.remove(rec), navigate(`/c/${c.key}/sessions`))}><Trash2 className="size-4" /></IconButton>
          </div>
        )}
      </div>

      {(d.status === 'planned' || editable) && d.status !== 'done' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Before the session">
            <div className="space-y-3">
              <Field label="Planned date"><Input type="datetime-local" disabled={!editable} value={d.plannedAt ?? ''} onChange={(e) => set({ plannedAt: e.target.value })} /></Field>
              <Field label="Description / prep notes">{editable ? <RichText value={d.description} onChange={(description) => set({ description })} minHeight={120} /> : <RichView html={d.description} />}</Field>
              <Field label="Reminders"><Textarea disabled={!editable} value={d.reminders.join('\n')} onChange={(e) => set({ reminders: e.target.value.split('\n') })} placeholder="One per line" /></Field>
            </div>
          </Panel>
          <Panel title="Plan">
            <div className="space-y-1">
              {d.plannedEvents.map((ev) => (
                <div key={ev.id} className="flex items-center gap-2">
                  <input type="checkbox" checked={ev.done} disabled={!editable} onChange={(e) => set({ plannedEvents: d.plannedEvents.map((x) => (x.id === ev.id ? { ...x, done: e.target.checked } : x)) })} />
                  <Input disabled={!editable} value={ev.text} onChange={(e) => set({ plannedEvents: d.plannedEvents.map((x) => (x.id === ev.id ? { ...x, text: e.target.value } : x)) })} className="h-8" />
                  {editable && <IconButton label="Remove" onClick={() => set({ plannedEvents: d.plannedEvents.filter((x) => x.id !== ev.id) })}><Trash2 className="size-3.5" /></IconButton>}
                </div>
              ))}
              {editable && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => set({ plannedEvents: [...d.plannedEvents, { id: uid(), text: '', done: false }] })}>Planned event</Button>}
            </div>
            <div className="mt-4 space-y-2">
              <div className="text-xs font-semibold uppercase text-muted">Encounters</div>
              <div className="flex flex-wrap gap-1">{d.encounterIds.map((id) => <RecordChip key={id} rec={c.get(id)} />)}</div>
              {editable && <select className="h-8 rounded-lg border border-line bg-bg2 px-2 text-sm" value="" onChange={(e) => e.target.value && set({ encounterIds: [...d.encounterIds, e.target.value] })}><option value="">+ Add encounter…</option>{c.list('encounter').filter((x) => !d.encounterIds.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.data.name}</option>)}</select>}
              <div className="text-xs font-semibold uppercase text-muted">Handouts</div>
              <div className="flex flex-wrap gap-1">{d.handoutIds.map((id) => <RecordChip key={id} rec={c.get(id)} />)}</div>
              {editable && <select className="h-8 rounded-lg border border-line bg-bg2 px-2 text-sm" value="" onChange={(e) => e.target.value && set({ handoutIds: [...d.handoutIds, e.target.value] })}><option value="">+ Add handout…</option>{c.list('handout').filter((x) => !d.handoutIds.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.data.title}</option>)}</select>}
            </div>
          </Panel>
        </div>
      )}

      {(d.status === 'live' || d.status === 'paused') && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Live notes">{editable ? <RichText value={d.summary} onChange={(summary) => set({ summary })} minHeight={260} placeholder="Jot down what happens…" /> : <RichView html={d.summary} />}</Panel>
          <Panel title="Dice this session" bodyClass="max-h-[420px] overflow-y-auto"><DiceFeed rolls={sessionRolls} compact /></Panel>
        </div>
      )}

      {(d.status === 'done' || d.summary) && (
        <Panel title="After the session" actions={editable && aiReady() && <Button size="sm" icon={<Sparkles className="size-3.5" />} busy={busy} onClick={summarize}>Draft summary with AI</Button>}>
          <div className="grid gap-4 lg:grid-cols-2">
            <Field label="Summary" className="lg:col-span-2">{editable ? <RichText value={d.summary} onChange={(summary) => set({ summary })} minHeight={160} /> : <RichView html={d.summary} />}</Field>
            {([['discoveries', 'Important discoveries'], ['questUpdates', 'Quests updated'], ['rewards', 'Rewards'], ['advancement', 'Character advancement'], ['nextPrep', 'Prep for next session']] as const).map(([k, label]) => (
              <Field key={k} label={label}>{editable ? <Textarea value={d[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<SessionData>)} /> : <p className="whitespace-pre-wrap text-sm">{d[k] || '—'}</p>}</Field>
            ))}
            <Field label="Events completed"><ul className="text-sm">{d.plannedEvents.filter((e) => e.done).map((e) => <li key={e.id}>✓ {e.text}</li>)}</ul></Field>
          </div>
        </Panel>
      )}
      <Modal open={!!summarizing} onClose={() => setSummarizing(null)} wide title="AI draft — review before saving" footer={<><Button onClick={() => setSummarizing(null)}>Discard</Button><Button variant="primary" onClick={() => (set({ summary: `<p>${(summarizing ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')}</p>` }), setSummarizing(null))}>Use this summary</Button></>}>
        <p className="mb-2 text-xs text-muted">Nothing is saved until you choose “Use this summary”.</p>
        <div className="selectable whitespace-pre-wrap text-sm">{summarizing}</div>
      </Modal>
    </div>
  );
}
