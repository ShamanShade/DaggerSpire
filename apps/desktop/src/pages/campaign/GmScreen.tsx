import { useState } from 'react';
import { Monitor, Minus, Plus, Shuffle, Star } from 'lucide-react';
import { derive, activeConditions } from '@daggerspire/core';
import { navigate } from '../../lib/app.tsx';
import { useCampaign } from '../../lib/campaign.tsx';
import { Badge, Button, IconButton, PageHeader, Panel, Pips, Textarea } from '../../ui/kit.tsx';
import { DiceFeed } from '../Dice.tsx';
import { QuickReference } from '../Rules.tsx';

const NAMES = ['Aldric', 'Brynja', 'Caelum', 'Dessa', 'Eamon', 'Fennick', 'Galia', 'Hesper', 'Isolde', 'Jorvan', 'Kestrel', 'Liora', 'Marek', 'Nyssa', 'Orrin', 'Perrin', 'Quill', 'Rowan', 'Sabine', 'Tamsin', 'Ulric', 'Vesna', 'Wren', 'Xander', 'Yara', 'Zephyr'];
const SURNAMES = ['Ashdown', 'Blackbriar', 'Coldwater', 'Duskmantle', 'Emberly', 'Fairwind', 'Greymoor', 'Hollowell', 'Ironvale', 'Kettleburn', 'Larkspur', 'Mossgrave', 'Nettlefield', 'Oakhart', 'Pennywhistle', 'Quarry', 'Ravensworth', 'Stonebrook', 'Thistledown', 'Underhill'];
const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)];

/** Everything a GM glances at mid-session, on one screen. */
export default function GmScreen() {
  const c = useCampaign();
  const fear = c.campaign.state.fear ?? 0;
  const [notes, setNotes] = useState(String(c.campaign.gmState?.screenNotes ?? ''));
  const [names, setNames] = useState<string[]>([]);
  const enc = c.campaign.state.activeEncounterId ? c.get<'encounter'>(c.campaign.state.activeEncounterId) : undefined;
  return (
    <>
      <PageHeader title="GM Screen" icon={<Monitor />} actions={<Button onClick={() => navigate(`/c/${c.key}/tabletop`)}>Open tabletop</Button>} />
      <div className="grid gap-4 xl:grid-cols-4">
        <div className="space-y-4 xl:col-span-3">
          <div className="grid gap-4 md:grid-cols-3">
            <Panel title="Fear">
              <div className="flex items-center gap-2">
                <IconButton label="Spend" onClick={() => void c.setState({ fear: Math.max(0, fear - 1) })}><Minus className="size-4" /></IconButton>
                <div className="flex-1 text-center font-display text-5xl font-bold text-fear">{fear}</div>
                <IconButton label="Gain" onClick={() => void c.setState({ fear: Math.min(12, fear + 1) })}><Plus className="size-4" /></IconButton>
              </div>
              <div className="mt-2"><Pips total={12} marked={fear} tone="fear" onChange={(n) => void c.setState({ fear: n })} /></div>
            </Panel>
            <Panel title="Spotlight">
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant={c.campaign.state.spotlight === 'gm' ? 'fear' : 'subtle'} onClick={() => void c.setState({ spotlight: 'gm' })}>GM</Button>
                {c.list('character').map((p) => <Button key={p.id} size="sm" variant={c.campaign.state.spotlight === p.id ? 'hope' : 'subtle'} icon={<Star className="size-3" />} onClick={() => void c.setState({ spotlight: p.id })}>{p.data.name}</Button>)}
              </div>
            </Panel>
            <Panel title="Quick names" actions={<IconButton label="More names" onClick={() => setNames(Array.from({ length: 6 }, () => `${pick(NAMES)} ${pick(SURNAMES)}`))}><Shuffle className="size-4" /></IconButton>}>
              <div className="selectable grid grid-cols-2 gap-1 text-sm">{(names.length ? names : ['Press shuffle']).map((n, i) => <span key={i}>{n}</span>)}</div>
            </Panel>
          </div>
          <Panel title="Party at a glance">
            <div className="overflow-x-auto">
              <table className="w-full text-sm max-md:min-w-[860px] [&_th]:pr-3 [&_td]:pr-3">
                <thead className="text-left text-xs uppercase text-muted"><tr><th className="py-1">Character</th><th>Evasion</th><th>Thresholds</th><th>HP</th><th>Stress</th><th>Hope</th><th>Armor</th><th>Conditions</th></tr></thead>
                <tbody>
                  {c.list('character').map((p) => {
                    const d = derive(p.data, c.content);
                    return (
                      <tr key={p.id} className="border-t border-line/50">
                        <td className="py-1.5"><button className="font-semibold hover:text-accent" onClick={() => navigate(`/c/${c.key}/characters?id=${p.id}`)}>{p.data.name}</button><div className="text-xs text-muted">L{p.data.level} {d.cls?.name}</div></td>
                        <td className="font-display text-lg">{d.evasion}</td>
                        <td>{d.thresholds.major}/{d.thresholds.severe}</td>
                        <td><Pips total={d.hpMax} marked={p.data.hpMarked} tone="danger" onChange={(n) => void c.update(p, { hpMarked: n })} /></td>
                        <td><Pips total={d.stressMax} marked={p.data.stressMarked} tone="fear" onChange={(n) => void c.update(p, { stressMarked: n })} /></td>
                        <td className="text-hope">{p.data.hope}/{d.hopeMax}</td>
                        <td>{p.data.armorMarked}/{d.armorScore}</td>
                        <td>{activeConditions(p.data, d.stressMax).map((k) => <Badge key={k} tone="danger">{k}</Badge>)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
          {enc && (
            <Panel title={`Encounter: ${enc.data.name}`} actions={<Button size="sm" onClick={() => navigate(`/c/${c.key}/encounters?id=${enc.id}`)}>Run it</Button>}>
              <div className="flex flex-wrap gap-2">
                {enc.data.adversaries.map((a) => { const def = c.content.adversaries.find((x) => x.id === a.adversaryId); return <Badge key={a.key} tone={def && a.hpMarked >= def.hp ? 'neutral' : 'fear'}>{a.label} · {a.hpMarked}/{def?.hp ?? '?'} HP · Diff {def?.difficulty}</Badge>; })}
              </div>
            </Panel>
          )}
          <QuickReference compact />
        </div>
        <div className="space-y-4">
          <Panel title="Screen notes"><Textarea className="min-h-40" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => void c.backend.setState(c.campaign.id, { gmState: { screenNotes: notes } })} placeholder="Names, numbers, reminders (GM only)" /></Panel>
          <Panel title="Dice" bodyClass="max-h-[60vh] overflow-y-auto"><DiceFeed rolls={c.rolls} compact max={40} /></Panel>
        </div>
      </div>
    </>
  );
}
