import { useState } from 'react';
import { Users, Gift, ArrowRightLeft, Trash2, Plus, Swords, Star } from 'lucide-react';
import { derive } from '@daggerspire/core';
import { navigate } from '../../lib/app.tsx';
import { useCampaign } from '../../lib/campaign.tsx';
import { Badge, Button, Empty, Field, IconButton, Input, Modal, NumberInput, PageHeader, Panel, Pips, Select, Stat, cx, useToast } from '../../ui/kit.tsx';
import { RelationshipGraph } from '../../ui/Relations.tsx';
import { CharacterTile } from '../characters/Characters.tsx';

export default function Party() {
  const c = useCampaign();
  const toast = useToast();
  const party = c.list('character');
  const [loot, setLoot] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const st = c.campaign.state;
  const gold = st.partyGold ?? { handfuls: 0, bags: 0, chests: 0 };
  const items = st.partyItems ?? [];
  const enc = st.activeEncounterId ? c.get<'encounter'>(st.activeEncounterId) : undefined;
  const [item, setItem] = useState('');
  return (
    <>
      <PageHeader title="Party" icon={<Users />} actions={c.isGm && <><Button icon={<Gift className="size-4" />} onClick={() => setLoot(true)}>Give loot</Button><Button icon={<ArrowRightLeft className="size-4" />} onClick={() => setTransfer(true)}>Transfer items</Button></>} />
      {enc && enc.data.status === 'active' && (
        <Panel className="mb-5" title={<span className="flex items-center gap-2 text-danger"><Swords className="size-4" /> {enc.data.name || 'Encounter'} in progress</span>}>
          <div className="flex flex-wrap gap-2">
            {enc.data.adversaries.map((a) => <Badge key={a.key} tone={a.hpMarked ? 'danger' : 'neutral'}>{a.label}{a.hpMarked ? ` · ${a.hpMarked} HP marked` : ''}</Badge>)}
          </div>
          {st.spotlight && <div className="mt-2 flex items-center gap-1 text-sm text-hope"><Star className="size-4" /> Spotlight: {st.spotlight === 'gm' ? 'the GM' : c.get<'character'>(st.spotlight)?.data.name}</div>}
        </Panel>
      )}
      {party.length === 0 ? <Empty title="No one in the party yet" action={<Button onClick={() => navigate(`/c/${c.key}/characters`)}>Characters</Button>} /> : (
        <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {party.map((r) => {
            const d = derive(r.data, c.content);
            return (
              <div key={r.id} className="space-y-2">
                <CharacterTile r={r} origin={c.origin} onClick={() => navigate(`/c/${c.key}/characters?id=${r.id}`)} />
                <div className="grid grid-cols-4 gap-1">
                  <Stat label="Evasion" value={d.evasion} /><Stat label="Armor" value={`${r.data.armorMarked}/${d.armorScore}`} /><Stat label="Hope" value={r.data.hope} tone="hope" /><Stat label="Level" value={r.data.level} />
                </div>
                <div className="flex items-center gap-2 text-xs text-muted">Hope <Pips total={d.hopeMax} marked={r.data.hope} tone="hope" disabled /></div>
              </div>
            );
          })}
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        {c.campaign.settings.partyInventory !== false && (
          <Panel title="Party inventory">
            <div className="mb-3 grid grid-cols-3 gap-2">
              {(['handfuls', 'bags', 'chests'] as const).map((k) => (
                <Field key={k} label={k}>{c.isGm ? <NumberInput value={gold[k]} min={0} onChange={(n) => void c.setState({ partyGold: { ...gold, [k]: n } })} /> : <div className="font-display text-xl">{gold[k]}</div>}</Field>
              ))}
            </div>
            {items.map((it, i) => (
              <div key={i} className="flex items-center gap-2 py-1 text-sm">
                <span className="flex-1">{it}</span>
                {c.isGm && <IconButton label="Remove" onClick={() => void c.setState({ partyItems: items.filter((_, j) => j !== i) })}><Trash2 className="size-3.5" /></IconButton>}
              </div>
            ))}
            {items.length === 0 && <p className="text-sm text-muted">Nothing shared yet.</p>}
            {c.isGm && (
              <form className="mt-2 flex gap-2" onSubmit={(e) => (e.preventDefault(), item.trim() && (void c.setState({ partyItems: [...items, item.trim()] }), setItem('')))}>
                <Input value={item} onChange={(e) => setItem(e.target.value)} placeholder="Add to the party stash…" />
                <Button type="submit" icon={<Plus className="size-4" />}>Add</Button>
              </form>
            )}
            {!c.isGm && <p className="mt-2 text-xs text-faint">Only GMs change the party stash; ask yours.</p>}
          </Panel>
        )}
        <Panel title="Party relationships"><RelationshipGraph height={380} kinds={['character', 'npc', 'faction']} /></Panel>
      </div>
      {loot && <LootDialog onClose={() => setLoot(false)} onDone={(m) => toast(m, 'ok')} />}
      {transfer && <TransferDialog onClose={() => setTransfer(false)} onDone={(m) => toast(m, 'ok')} />}
    </>
  );
}

function LootDialog({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const c = useCampaign();
  const [to, setTo] = useState<string>('party');
  const [what, setWhat] = useState('');
  const [gold, setGold] = useState(0);
  const all = [...c.content.items, ...c.content.consumables, ...c.content.weapons, ...c.content.armor].map((x) => x.name);
  const give = async () => {
    if (to === 'party') {
      const st = c.campaign.state;
      const g = st.partyGold ?? { handfuls: 0, bags: 0, chests: 0 };
      await c.setState({ partyItems: what ? [...(st.partyItems ?? []), what] : st.partyItems, partyGold: { ...g, handfuls: g.handfuls + gold } });
    } else {
      const ch = c.get<'character'>(to)!;
      await c.update(ch, { inventory: what ? [...ch.data.inventory, what] : ch.data.inventory, gold: { ...ch.data.gold, handfuls: ch.data.gold.handfuls + gold } });
    }
    onDone(`Loot given${what ? `: ${what}` : ''}${gold ? ` and ${gold} handful${gold === 1 ? '' : 's'} of gold` : ''}.`);
    onClose();
  };
  return (
    <Modal open onClose={onClose} title="Give loot" footer={<Button variant="primary" disabled={!what && !gold} onClick={() => void give()}>Give</Button>}>
      <div className="space-y-3">
        <Field label="To"><Select value={to} onChange={(e) => setTo(e.target.value)}><option value="party">Party stash</option>{c.list('character').map((p) => <option key={p.id} value={p.id}>{p.data.name}</option>)}</Select></Field>
        <Field label="Item" hint="Pick from the rules or type anything (custom equipment lives in Homebrew)."><Input list="loot-items" value={what} onChange={(e) => setWhat(e.target.value)} /><datalist id="loot-items">{all.map((n) => <option key={n} value={n} />)}</datalist></Field>
        <Field label="Gold (handfuls)"><NumberInput value={gold} min={0} max={999} onChange={setGold} /></Field>
      </div>
    </Modal>
  );
}

function TransferDialog({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const c = useCampaign();
  const chars = c.list('character');
  const [from, setFrom] = useState(chars[0]?.id ?? '');
  const [to, setTo] = useState(chars[1]?.id ?? 'party');
  const [idx, setIdx] = useState(-1);
  const src = c.get<'character'>(from);
  const move = async () => {
    if (!src || idx < 0) return;
    const it = src.data.inventory[idx];
    await c.update(src, { inventory: src.data.inventory.filter((_, i) => i !== idx) });
    if (to === 'party') await c.setState({ partyItems: [...(c.campaign.state.partyItems ?? []), it] });
    else {
      const dst = c.get<'character'>(to)!;
      await c.update(dst, { inventory: [...dst.data.inventory, it] });
    }
    onDone(`Moved ${it}.`);
    onClose();
  };
  return (
    <Modal open onClose={onClose} title="Transfer an item" footer={<Button variant="primary" disabled={idx < 0 || from === to} onClick={() => void move()}>Transfer</Button>}>
      <div className="space-y-3">
        <Field label="From"><Select value={from} onChange={(e) => (setFrom(e.target.value), setIdx(-1))}>{chars.map((p) => <option key={p.id} value={p.id}>{p.data.name}</option>)}</Select></Field>
        <div className="flex flex-wrap gap-1">{src?.data.inventory.map((it, i) => <button key={i} onClick={() => setIdx(i)} className={cx('rounded-full border px-2.5 py-0.5 text-xs', idx === i ? 'border-accent bg-accent/15' : 'border-line text-muted')}>{it}</button>)}</div>
        <Field label="To"><Select value={to} onChange={(e) => setTo(e.target.value)}><option value="party">Party stash</option>{chars.filter((p) => p.id !== from).map((p) => <option key={p.id} value={p.id}>{p.data.name}</option>)}</Select></Field>
      </div>
    </Modal>
  );
}
