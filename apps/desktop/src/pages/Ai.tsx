import { useState } from 'react';
import { Sparkles, Save, RotateCcw } from 'lucide-react';
import { derive, type CampaignRecord, type RecordKind } from '@daggerspire/core';
import { navigate } from '../lib/app.tsx';
import { useMaybeCampaign } from '../lib/campaign.tsx';
import { askAi, aiReady, parseJsonReply } from '../lib/ai.ts';
import { Badge, Button, Empty, Field, PageHeader, Panel, Textarea, cx, useAction, useToast } from '../ui/kit.tsx';
import { htmlToText } from '../ui/widgets.tsx';

type Gen = { id: string; label: string; hint: string; saveAs?: RecordKind; json?: string };
const GENERATORS: Gen[] = [
  { id: 'npc', label: 'NPC', hint: 'A memorable person for your world', saveAs: 'npc', json: '{"name","occupation","description","personality","background","dialogue","secrets"}' },
  { id: 'quest', label: 'Quest', hint: 'A quest with objectives and rewards', saveAs: 'quest', json: '{"name","description","objectives":[string],"rewards":[string],"secrets"}' },
  { id: 'location', label: 'Location', hint: 'A place worth visiting', saveAs: 'location', json: '{"name","type":"city|village|dungeon|landmark|region","description","secrets"}' },
  { id: 'hooks', label: 'Plot hooks', hint: 'Five ways to pull the party in', saveAs: 'note' },
  { id: 'encounter', label: 'Encounter idea', hint: 'Stakes, terrain, twist', saveAs: 'note' },
  { id: 'outline', label: 'Session outline', hint: 'Beats for the next session', saveAs: 'note' },
  { id: 'lore', label: 'Organize lore', hint: 'Summarize and group your lore entries', saveAs: 'lore' },
  { id: 'connections', label: 'Character connections', hint: 'Ties between the party', saveAs: 'note' },
  { id: 'dialogue', label: 'Dialogue', hint: 'Lines for an NPC in a scene', saveAs: 'note' },
  { id: 'gmnotes', label: 'Summarize GM notes', hint: 'Condense your GM journal', saveAs: 'note' },
  { id: 'environment', label: 'Environmental storytelling', hint: 'Details that tell a story', saveAs: 'note' },
  { id: 'homebrew', label: 'Homebrew concept', hint: 'An original item, ability or foe (as a suggestion)', saveAs: 'note' },
];

export default function Ai() {
  const c = useMaybeCampaign();
  const toast = useToast();
  const [gen, setGen] = useState<Gen>(GENERATORS[0]);
  const [ask, setAsk] = useState('');
  const [out, setOut] = useState('');
  const { busy, run } = useAction();
  const save = useAction();
  if (!aiReady()) {
    return (
      <>
        <PageHeader title="AI GM Assistant" icon={<Sparkles />} />
        <Empty title="Optional: connect an AI provider" icon={<Sparkles className="size-8" />} action={<Button variant="primary" onClick={() => navigate('/settings/app')}>Set it up</Button>}>
          The assistant uses your own key (Anthropic, Google Gemini, or any OpenAI-compatible service, including a local model). It drafts ideas; nothing is added to your campaign until you approve it.
        </Empty>
      </>
    );
  }
  // Only what this GM can see goes into the prompt (players never reach this page).
  const context = () => {
    if (!c) return '';
    const party = c.list('character').map((p) => { const d = derive(p.data, c.content); return `${p.data.name} (level ${p.data.level} ${d.cls?.name ?? ''} ${d.ancestry?.name ?? ''})`; });
    const recent = (k: RecordKind, n = 8) => c.list(k).slice(0, n).map((r: CampaignRecord) => (r.data as any).name ?? (r.data as any).title).filter(Boolean).join(', ');
    return `Campaign: ${c.campaign.name}. Setting: ${c.campaign.setting}. ${c.campaign.description}\nParty: ${party.join('; ') || 'not created yet'}\nKnown NPCs: ${recent('npc')}\nLocations: ${recent('location')}\nFactions: ${recent('faction')}\nOpen quests: ${recent('quest')}`;
  };
  const extra = () => {
    if (!c) return '';
    if (gen.id === 'lore') return '\nLore entries:\n' + c.list('lore').map((l) => `- ${l.data.title}: ${htmlToText(l.data.body).slice(0, 600)}`).join('\n');
    if (gen.id === 'gmnotes') return '\nGM notes:\n' + c.list('note').filter((n) => n.data.scope === 'gm').map((n) => `- ${n.data.title}: ${htmlToText(n.data.body).slice(0, 1200)}`).join('\n');
    if (gen.id === 'connections') return '\nCharacter details:\n' + c.list('character').map((p) => `- ${p.data.name}: ${p.data.description} ${p.data.connections}`).join('\n');
    return '';
  };
  const generate = () =>
    run(async () => {
      const prompt = `${context()}${extra()}\n\nTask: ${gen.label} — ${gen.hint}.${ask ? ` Request: ${ask}` : ''}${gen.json ? `\nUse the keys ${gen.json}.` : ''}`;
      setOut(await askAi(prompt, { json: !!gen.json }));
    });
  const approve = () =>
    save.run(async () => {
      if (!c || !gen.saveAs) return;
      const tag = ['ai-generated'];
      const esc = (s: string) => `<p>${String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`;
      let rec: CampaignRecord;
      if (gen.json) {
        const j = parseJsonReply<any>(out);
        const gm = j.secrets ? { secrets: esc(j.secrets) } : undefined;
        if (gen.saveAs === 'npc') rec = await c.create('npc', { name: j.name, occupation: j.occupation ?? '', description: esc(j.description), personality: j.personality ?? '', background: j.background ?? '', dialogue: j.dialogue ?? '', tags: tag }, { visibility: 'gm', gm });
        else if (gen.saveAs === 'quest') rec = await c.create('quest', { name: j.name, description: esc(j.description), objectives: (j.objectives ?? []).map((t: string) => ({ id: crypto.randomUUID(), text: t, done: false })), rewards: (j.rewards ?? []).map((t: string) => ({ id: crypto.randomUUID(), text: t, revealed: false })) }, { visibility: 'gm', gm });
        else rec = await c.create('location', { name: j.name, type: ['city', 'village', 'dungeon', 'landmark', 'region'].includes(j.type) ? j.type : 'landmark', description: esc(j.description), tags: tag }, { visibility: 'gm', gm });
      } else if (gen.saveAs === 'lore') rec = await c.create('lore', { title: 'Lore overview (AI draft)', body: esc(out), tags: tag }, { visibility: 'gm' });
      else rec = await c.create('note', { title: `${gen.label} (AI draft)`, scope: 'gm', body: esc(out), tags: tag }, { visibility: 'gm' });
      toast(`Saved as a GM-only ${gen.saveAs}. Review it before revealing anything.`, 'ok');
      setOut('');
      return rec;
    });
  return (
    <>
      <PageHeader title="AI GM Assistant" icon={<Sparkles />} subtitle="Drafts original ideas from your campaign. You approve everything before it's saved, and saved drafts start GM-only." />
      <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
        <div className="space-y-1">
          {GENERATORS.map((g) => (
            <button key={g.id} onClick={() => (setGen(g), setOut(''))} className={cx('block w-full rounded-lg px-3 py-2 text-left', gen.id === g.id ? 'bg-accent/15' : 'hover:bg-panel2')}>
              <div className="text-sm font-medium">{g.label}</div>
              <div className="text-xs text-muted">{g.hint}</div>
            </button>
          ))}
        </div>
        <div className="space-y-4">
          <Panel title={gen.label}>
            <Field label="Anything specific?"><Textarea value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="e.g. a nervous smuggler who owes the Duke money" /></Field>
            <div className="mt-3 flex items-center gap-2">
              <Button variant="primary" icon={<Sparkles className="size-4" />} busy={busy} onClick={generate}>Generate</Button>
              {!c && <span className="text-xs text-muted">Open a campaign to use its details and save results into it.</span>}
            </div>
          </Panel>
          {out && (
            <Panel title={<span className="flex items-center gap-2">Draft <Badge tone="accent">AI-generated · not saved</Badge></span>} actions={<>
              <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={generate}>Again</Button>
              {c && gen.saveAs && <Button size="sm" variant="primary" icon={<Save className="size-3.5" />} busy={save.busy} onClick={approve}>Approve & save</Button>}
            </>}>
              <Textarea className="min-h-72 font-mono text-xs" value={out} onChange={(e) => setOut(e.target.value)} />
              <p className="mt-2 text-xs text-faint">Edit freely before saving. Generated material is your homebrew, not official rules content.</p>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
