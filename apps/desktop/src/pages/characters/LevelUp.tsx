import { useMemo, useState } from 'react';
import {
  ADVANCEMENT_LABELS, DOUBLE_PICKS, TRAITS, advancementChoices, applyLevelUp, progression, validateLevelUp,
  type Advancement, type CharacterData, type LevelUp, type Srd, type TraitId,
} from '@daggerspire/core';
import { Badge, Button, Field, Input, Modal, Select, cx } from '../../ui/kit.tsx';
import { Md } from '../../ui/widgets.tsx';
import { TRAIT_LABEL } from './Creator.tsx';

/** Level-up: the next level's tier achievement, two advancements from the open slots, and a new domain card. */
export function LevelUpDialog({ ch, content, onClose, onApply }: { ch: CharacterData; content: Srd; onClose: () => void; onApply: (next: CharacterData) => void }) {
  const ch0 = useMemo(() => advancementChoices(ch), [ch]);
  const prog = useMemo(() => progression(ch), [ch]);
  const cls = content.classes.find((x) => x.id === ch.classId);
  const [picks, setPicks] = useState<Advancement[]>([]);
  const [newExperience, setNewExperience] = useState('');
  const [domainCardId, setDomainCardId] = useState('');
  const up: LevelUp = { level: ch0.level, advancements: picks, domainCardId, ...(ch0.achievement ? { newExperience } : {}) };
  const errors = validateLevelUp(ch, up, content);
  const cost = picks.reduce((n, a) => n + (DOUBLE_PICKS.includes(a.kind) ? 2 : 1), 0);
  const owned = new Set(prog.cardIds);
  const eligibleCards = content.abilities.filter((a) => cls?.domains.includes(a.domain) && a.level <= ch0.level && !owned.has(a.id)).sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
  const add = (a: Advancement) => setPicks([...picks, a]);
  const blank = (kind: Advancement['kind']): Advancement => {
    switch (kind) {
      case 'traits': return { kind, traits: TRAITS.filter((t) => !ch0.markedTraits.has(t)).slice(0, 2) as [TraitId, TraitId] };
      case 'experiences': return { kind, names: [prog.experiences[0]?.name ?? '', prog.experiences[1]?.name ?? ''] };
      case 'domainCard': return { kind, cardId: '' };
      case 'multiclass': return { kind, classId: '', domain: '', subclassId: '' };
      default: return { kind } as Advancement;
    }
  };
  const edit = (i: number, a: Advancement) => setPicks(picks.map((p, j) => (j === i ? a : p)));
  return (
    <Modal open onClose={onClose} wide title={`Level up to ${ch0.level} (Tier ${ch0.tier})`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={errors.length > 0} onClick={() => onApply(applyLevelUp(ch, up, content) as CharacterData)}>Level up</Button></>}>
      <div className="space-y-5">
        {ch0.achievement && (
          <div className="rounded-xl border border-accent/40 bg-accent/5 p-4">
            <div className="font-display font-semibold">Tier achievement</div>
            <p className="text-sm text-muted">You gain a new Experience at +2 and +1 Proficiency. Any trait marks from earlier tiers are cleared.</p>
            <Field label="New Experience" className="mt-2"><Input value={newExperience} onChange={(e) => setNewExperience(e.target.value)} /></Field>
          </div>
        )}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <div className="font-display font-semibold">Advancements ({cost}/2)</div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(ADVANCEMENT_LABELS) as Advancement['kind'][]).map((k) => {
              const left = (ch0.open[k] ?? 0) - picks.filter((p) => p.kind === k).length;
              const need = DOUBLE_PICKS.includes(k) ? 2 : 1;
              return (
                <button key={k} disabled={left <= 0 || cost + need > 2} onClick={() => add(blank(k))} className="rounded-lg border border-line px-2.5 py-1.5 text-left text-xs hover:border-accent disabled:opacity-35">
                  {ADVANCEMENT_LABELS[k]} <span className="text-faint">({Math.max(0, left)} left)</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 space-y-2">
            {picks.map((p, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-bg2 p-3">
                <Badge tone="accent">{ADVANCEMENT_LABELS[p.kind]}</Badge>
                {p.kind === 'traits' && [0, 1].map((n) => (
                  <Select key={n} className="w-36" value={p.traits[n]} onChange={(e) => edit(i, { ...p, traits: (n === 0 ? [e.target.value, p.traits[1]] : [p.traits[0], e.target.value]) as [TraitId, TraitId] })}>
                    {TRAITS.map((t) => <option key={t} value={t} disabled={ch0.markedTraits.has(t)}>{TRAIT_LABEL(t)}{ch0.markedTraits.has(t) ? ' (marked)' : ''}</option>)}
                  </Select>
                ))}
                {p.kind === 'experiences' && [0, 1].map((n) => (
                  <Select key={n} className="w-44" value={p.names[n]} onChange={(e) => edit(i, { ...p, names: (n === 0 ? [e.target.value, p.names[1]] : [p.names[0], e.target.value]) as [string, string] })}>
                    {prog.experiences.map((x) => <option key={x.name} value={x.name}>{x.name} (+{x.bonus})</option>)}
                  </Select>
                ))}
                {p.kind === 'domainCard' && (
                  <Select className="flex-1" value={p.cardId} onChange={(e) => edit(i, { ...p, cardId: e.target.value })}>
                    <option value="">Choose a card…</option>
                    {eligibleCards.map((a) => <option key={a.id} value={a.id}>Lv {a.level} {a.name} ({a.domain})</option>)}
                  </Select>
                )}
                {p.kind === 'multiclass' && (() => {
                  const other = content.classes.find((x) => x.id === p.classId);
                  return (
                    <>
                      <Select className="w-36" value={p.classId} onChange={(e) => edit(i, { ...p, classId: e.target.value, domain: '', subclassId: '' })}>
                        <option value="">Class…</option>
                        {content.classes.filter((x) => x.id !== ch.classId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </Select>
                      <Select className="w-32" value={p.domain} onChange={(e) => edit(i, { ...p, domain: e.target.value })}>
                        <option value="">Domain…</option>
                        {other?.domains.map((dm) => <option key={dm}>{dm}</option>)}
                      </Select>
                      <Select className="w-40" value={p.subclassId} onChange={(e) => edit(i, { ...p, subclassId: e.target.value })}>
                        <option value="">Subclass…</option>
                        {content.subclasses.filter((s) => s.classId === p.classId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </Select>
                    </>
                  );
                })()}
                <button className="ml-auto text-xs text-muted hover:text-danger" onClick={() => setPicks(picks.filter((_, j) => j !== i))}>Remove</button>
              </div>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 font-display font-semibold">New domain card</div>
          <div className="grid max-h-72 gap-2 overflow-y-auto md:grid-cols-2">
            {eligibleCards.map((a) => (
              <button key={a.id} onClick={() => setDomainCardId(a.id)} className={cx('rounded-xl border p-3 text-left', domainCardId === a.id ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50')}>
                <div className="flex justify-between"><b>{a.name}</b><span className="flex gap-1"><Badge tone="accent">{a.domain}</Badge><Badge>Lv {a.level}</Badge></span></div>
                <Md className="mt-1 line-clamp-3 text-xs" text={a.text} />
              </button>
            ))}
          </div>
        </div>
        {errors.length > 0 && <div className="space-y-1 rounded-xl border border-danger/30 bg-danger/5 p-3">{errors.map((e) => <p key={e} className="text-sm text-danger">{e}</p>)}</div>}
      </div>
    </Modal>
  );
}
