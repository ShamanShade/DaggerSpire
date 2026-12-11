import { useMemo, useState, type ReactNode } from 'react';
import { Check, ChevronLeft, ChevronRight, Wand2, UserRound, AlertCircle } from 'lucide-react';
import {
  TRAITS, TRAIT_ARRAY, derive, isComplete, newCharacter, uid, validateCreation, SRD,
  type Character, type CharacterData, type Srd, type TraitId, type CampaignRecord,
} from '@daggerspire/core';
import { useApp, navigate } from '../../lib/app.tsx';
import { useMaybeCampaign } from '../../lib/campaign.tsx';
import type { Origin } from '../../lib/backend.ts';
import { Badge, Button, Field, Input, PageHeader, Panel, Select, Textarea, cx, useAction } from '../../ui/kit.tsx';
import { ImagePicker, Md } from '../../ui/widgets.tsx';

const STEPS = [
  { id: 'class', label: 'Class', errorKey: 'class' },
  { id: 'heritage', label: 'Heritage', errorKey: 'heritage' },
  { id: 'traits', label: 'Traits', errorKey: 'traits' },
  { id: 'equipment', label: 'Equipment', errorKey: 'equipment' },
  { id: 'background', label: 'Background', errorKey: null },
  { id: 'experiences', label: 'Experiences', errorKey: 'experiences' },
  { id: 'domains', label: 'Domain cards', errorKey: 'domains' },
  { id: 'identity', label: 'Identity', errorKey: 'identity' },
  { id: 'review', label: 'Review', errorKey: null },
] as const;
type StepId = (typeof STEPS)[number]['id'];
export const TRAIT_LABEL = (t: string) => t[0].toUpperCase() + t.slice(1);
const TRAIT_HINT: Record<TraitId, string> = {
  agility: 'Sprint, leap, maneuver', strength: 'Lift, smash, grapple', finesse: 'Control, hide, tinker',
  instinct: 'Perceive, sense, navigate', presence: 'Charm, perform, deceive', knowledge: 'Recall, analyze, comprehend',
};

/** Picks a card from a grid of options. */
function Choice<T extends { id: string; name: string }>({ items, value, onPick, render, cols = 3 }: { items: T[]; value?: string; onPick: (id: string) => void; render: (x: T) => ReactNode; cols?: number }) {
  return (
    <div className={cx('grid gap-3', cols === 2 ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-3')}>
      {items.map((x) => (
        <button key={x.id} onClick={() => onPick(x.id)} className={cx('relative rounded-xl border p-4 text-left transition', value === x.id ? 'border-accent bg-accent/10 shadow-[0_0_0_1px_var(--accent)]' : 'border-line bg-panel hover:border-accent/50')}>
          {value === x.id && <Check className="absolute right-3 top-3 size-4 text-accent" />}
          <div className="font-display text-base font-semibold">{x.name}</div>
          {render(x)}
        </button>
      ))}
    </div>
  );
}

export default function Creator() {
  const app = useApp();
  const c = useMaybeCampaign();
  const query = app.route.query;
  const content: Srd = c?.content ?? SRD;
  const [ch, setCh] = useState<CharacterData>(() => newCharacter() as CharacterData);
  const [step, setStep] = useState<StepId>('class');
  const [mixed, setMixed] = useState(false);
  const [where, setWhere] = useState<string>(c ? `${c.origin}|${c.campaign.id}` : query.get('campaign') ?? 'local|');
  const { busy, run } = useAction();
  const set = (patch: Partial<CharacterData>) => setCh((x) => ({ ...x, ...patch }));
  const errors = validateCreation(ch, content);
  const cls = content.classes.find((x) => x.id === ch.classId);
  const idx = STEPS.findIndex((s) => s.id === step);
  const stepDone = (id: StepId) => {
    const key = STEPS.find((s) => s.id === id)!.errorKey;
    return key ? errors[key].length === 0 : id === 'background' ? true : isComplete(errors);
  };

  const save = () =>
    run(async () => {
      const [origin, campaignId] = where.split('|') as [Origin, string];
      const backend = app.backend(origin);
      const rec: CampaignRecord = {
        id: uid(), campaignId: campaignId || null, kind: 'character', ownerId: backend.me.id, visibility: campaignId ? 'party' : 'private', sharedWith: [],
        data: { ...ch, hope: 2 }, rev: 0, createdAt: Date.now(), updatedAt: Date.now(),
      };
      const saved = c && campaignId === c.campaign.id ? await c.create('character', rec.data as CharacterData, { id: rec.id, visibility: 'party' }) : await backend.saveRecord(rec, { isNew: true });
      navigate(c ? `/c/${c.key}/characters?id=${saved.id}` : `/character/${origin}/${saved.id}`);
    }, 'Character created.');

  return (
    <>
      <PageHeader title="Create a character" icon={<UserRound />} subtitle="Follow the steps; each one is checked against the rules as you go." />
      <div className="mb-5 flex flex-wrap gap-1">
        {STEPS.map((s, i) => (
          <button key={s.id} onClick={() => setStep(s.id)} className={cx('flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs', step === s.id ? 'border-accent bg-accent text-accent-ink' : stepDone(s.id) ? 'border-ok/50 text-ok' : 'border-line text-muted')}>
            {stepDone(s.id) && step !== s.id ? <Check className="size-3" /> : <span>{i + 1}</span>} {s.label}
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0 space-y-4">
          {step === 'class' && (
            <>
              <Choice items={content.classes} value={ch.classId} onPick={(id) => set({ classId: id, subclassId: '', domainCardIds: [], background: (content.classes.find((x) => x.id === id)?.backgroundQuestions ?? []).map((q) => ({ question: q, answer: '' })) })}
                render={(x) => (
                  <>
                    <div className="mt-1 flex flex-wrap gap-1">{x.domains.map((d) => <Badge key={d} tone="accent">{d}</Badge>)}<Badge>Evasion {x.evasion}</Badge><Badge>HP {x.hp}</Badge>{x.homebrew && <Badge tone="fear">Homebrew</Badge>}{x.source && <Badge>{x.source}</Badge>}</div>
                    <p className="mt-2 line-clamp-3 text-xs text-muted">{x.description}</p>
                  </>
                )}
              />
              {cls && (
                <Panel title={`${cls.name} subclass`}>
                  <Choice cols={2} items={content.subclasses.filter((s) => s.classId === cls.id)} value={ch.subclassId} onPick={(id) => set({ subclassId: id })}
                    render={(s) => (
                      <>
                        <p className="mt-1 text-xs text-muted">{s.description}</p>
                        {s.spellcastTrait && <Badge className="mt-2" tone="accent">Spellcast: {TRAIT_LABEL(s.spellcastTrait)}</Badge>}
                        <div className="mt-2 space-y-1">{s.foundation.map((f) => <Md key={f.name} className="text-xs" text={`**${f.name}:** ${f.text}`} />)}</div>
                      </>
                    )}
                  />
                </Panel>
              )}
            </>
          )}

          {step === 'heritage' && (
            <>
              <Panel title="Ancestry" actions={<label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={mixed} onChange={(e) => (setMixed(e.target.checked), !e.target.checked && set({ mixedAncestryId: undefined }))} /> Mixed ancestry</label>}>
                <Choice items={content.ancestries} value={ch.ancestryId} onPick={(id) => set({ ancestryId: id })} render={(a) => <p className="mt-1 line-clamp-2 text-xs text-muted">{a.description}</p>} />
                {mixed && (
                  <div className="mt-4">
                    <Field label="Second ancestry" hint="Mixed ancestry: take the first feature from your first ancestry and the second feature from this one.">
                      <Select value={ch.mixedAncestryId ?? ''} onChange={(e) => set({ mixedAncestryId: e.target.value || undefined })}>
                        <option value="">Choose…</option>
                        {content.ancestries.filter((a) => a.id !== ch.ancestryId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </Select>
                    </Field>
                  </div>
                )}
              </Panel>
              <Panel title="Community">
                <Choice items={content.communities} value={ch.communityId} onPick={(id) => set({ communityId: id })} render={(a) => <p className="mt-1 line-clamp-2 text-xs text-muted">{a.description}</p>} />
              </Panel>
              {content.transformations.length > 0 && (
                <Panel title="Transformation (optional)">
                  <Select value={ch.transformationId ?? ''} onChange={(e) => set({ transformationId: e.target.value || undefined })}>
                    <option value="">None</option>
                    {content.transformations.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </Select>
                  {ch.transformationId && <Md className="mt-3" text={content.transformations.find((t) => t.id === ch.transformationId)?.description ?? ''} />}
                </Panel>
              )}
            </>
          )}

          {step === 'traits' && (
            <Panel title="Assign your traits" actions={cls?.suggestedTraits && <Button size="sm" icon={<Wand2 className="size-3.5" />} onClick={() => set({ traits: Object.fromEntries(TRAITS.map((t, i) => [t, cls.suggestedTraits![i]])) as Character['traits'] })}>Use {cls.name} suggestion</Button>}>
              <p className="mb-4 text-sm text-muted">Give your six traits the values +2, +1, +1, +0, +0 and −1.</p>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {TRAITS.map((t) => (
                  <div key={t} className="rounded-xl border border-line bg-bg2 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-display font-semibold">{TRAIT_LABEL(t)}</span>
                      <Select value={String(ch.traits[t])} onChange={(e) => set({ traits: { ...ch.traits, [t]: Number(e.target.value) } })} className="w-20">
                        {[2, 1, 0, -1].map((v) => <option key={v} value={v}>{v > 0 ? `+${v}` : v}</option>)}
                      </Select>
                    </div>
                    <div className="mt-1 text-xs text-faint">{TRAIT_HINT[t]}</div>
                  </div>
                ))}
              </div>
              <div className="mt-3 text-xs text-muted">Using: {TRAITS.map((t) => ch.traits[t]).sort((a, b) => b - a).join(', ')} · Needed: {TRAIT_ARRAY.join(', ')}</div>
            </Panel>
          )}

          {step === 'equipment' && <EquipmentStep ch={ch} set={set} content={content} />}

          {step === 'background' && (
            <Panel title="Background questions" actions={<Badge>Optional</Badge>}>
              <div className="space-y-3">
                {(ch.background.length ? ch.background : (cls?.backgroundQuestions ?? []).map((q) => ({ question: q, answer: '' }))).map((b, i, all) => (
                  <Field key={i} label={b.question}>
                    <Textarea value={b.answer} onChange={(e) => set({ background: all.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)) })} />
                  </Field>
                ))}
                {!cls && <p className="text-sm text-muted">Choose a class first.</p>}
              </div>
            </Panel>
          )}

          {step === 'experiences' && (
            <Panel title="Two Experiences">
              <p className="mb-3 text-sm text-muted">Experiences are words or phrases describing your character's skills, background or personality, each +2. Examples: Bodyguard, Silver Tongue, Survivalist, I Won't Let You Down.</p>
              {ch.experiences.map((e, i) => (
                <Field key={i} label={`Experience ${i + 1} (+2)`} className="mb-3">
                  <Input value={e.name} onChange={(ev) => set({ experiences: ch.experiences.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)) })} />
                </Field>
              ))}
            </Panel>
          )}

          {step === 'domains' && (
            <Panel title={cls ? `Two level-1 cards from ${cls.domains.join(' and ')}` : 'Domain cards'}>
              {!cls && <p className="text-sm text-muted">Choose a class first.</p>}
              <div className="grid gap-3 md:grid-cols-2">
                {content.abilities.filter((a) => a.level === 1 && cls?.domains.includes(a.domain)).map((a) => {
                  const on = ch.domainCardIds.includes(a.id);
                  return (
                    <button key={a.id} onClick={() => set({ domainCardIds: on ? ch.domainCardIds.filter((x) => x !== a.id) : [...ch.domainCardIds, a.id].slice(-2) })} className={cx('rounded-xl border p-3 text-left', on ? 'border-accent bg-accent/10' : 'border-line bg-panel hover:border-accent/50')}>
                      <div className="flex items-center justify-between"><span className="font-display font-semibold">{a.name}</span><span className="flex gap-1"><Badge tone="accent">{a.domain}</Badge><Badge>{a.type}</Badge><Badge>Recall {a.recallCost}</Badge></span></div>
                      <Md className="mt-1 text-xs" text={a.text} />
                    </button>
                  );
                })}
              </div>
            </Panel>
          )}

          {step === 'identity' && (
            <Panel title="Who are they?">
              <div className="flex gap-5">
                <ImagePicker value={ch.portrait} onChange={(id) => set({ portrait: id })} label="Portrait" className="size-36" />
                <div className="grid flex-1 gap-3 sm:grid-cols-2">
                  <Field label="Name"><Input value={ch.name} onChange={(e) => set({ name: e.target.value })} /></Field>
                  <Field label="Pronouns"><Input value={ch.pronouns} onChange={(e) => set({ pronouns: e.target.value })} /></Field>
                  <Field label="Description" className="sm:col-span-2"><Textarea value={ch.description} onChange={(e) => set({ description: e.target.value })} placeholder="Clothes, eyes, body, skin, attitude…" /></Field>
                </div>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Personality"><Textarea value={ch.personality ?? ''} onChange={(e) => set({ personality: e.target.value })} /></Field>
                <Field label="Motivations"><Textarea value={ch.motivations ?? ''} onChange={(e) => set({ motivations: e.target.value })} /></Field>
                <Field label="History" className="sm:col-span-2"><Textarea value={ch.history ?? ''} onChange={(e) => set({ history: e.target.value })} /></Field>
                <Field label="Connections to the party" className="sm:col-span-2" hint={cls ? `Ask the table: ${cls.connections.join(' · ')}` : undefined}>
                  <Textarea value={ch.connections} onChange={(e) => set({ connections: e.target.value })} />
                </Field>
              </div>
            </Panel>
          )}

          {step === 'review' && (
            <Panel title="Review">
              {isComplete(errors) ? <p className="mb-3 flex items-center gap-2 text-ok"><Check className="size-4" /> Everything checks out.</p> : (
                <div className="mb-3 space-y-1">{Object.values(errors).flat().map((e) => <p key={e} className="flex items-center gap-2 text-sm text-danger"><AlertCircle className="size-4" />{e}</p>)}</div>
              )}
              <Summary ch={ch} content={content} />
              <Field label="Save to" className="mt-4">
                <SaveTarget value={where} onChange={setWhere} />
              </Field>
              <Button variant="primary" size="lg" className="mt-4" busy={busy} disabled={!isComplete(errors)} onClick={save}>Create {ch.name || 'character'}</Button>
            </Panel>
          )}

          <div className="flex justify-between">
            <Button disabled={idx === 0} icon={<ChevronLeft className="size-4" />} onClick={() => setStep(STEPS[idx - 1].id)}>Back</Button>
            {idx < STEPS.length - 1 && <Button variant="primary" onClick={() => setStep(STEPS[idx + 1].id)}>Next <ChevronRight className="size-4" /></Button>}
          </div>
        </div>
        <aside className="space-y-4">
          <Panel title="So far"><Summary ch={ch} content={content} /></Panel>
          {(() => {
            const key = STEPS[idx].errorKey;
            const list = key ? errors[key] : [];
            return list.length ? <Panel title="To finish this step">{list.map((e) => <p key={e} className="text-sm text-danger">{e}</p>)}</Panel> : null;
          })()}
        </aside>
      </div>
    </>
  );
}

function EquipmentStep({ ch, set, content }: { ch: CharacterData; set: (p: Partial<CharacterData>) => void; content: Srd }) {
  const cls = content.classes.find((x) => x.id === ch.classId);
  const prim = content.weapons.filter((w) => w.tier === 1 && w.category === 'Primary');
  const sec = content.weapons.filter((w) => w.tier === 1 && w.category === 'Secondary');
  const primary = prim.find((w) => w.id === ch.primaryWeaponId);
  const potion = ch.inventory.find((i) => /Minor (Health|Stamina) Potion/.test(i));
  const classItem = ch.inventory.find((i) => cls?.classItems.includes(i));
  const setInv = (remove: (i: string) => boolean, add?: string) => set({ inventory: [...ch.inventory.filter((i) => !remove(i)), ...(add ? [add] : [])] });
  const weaponRow = (w: (typeof prim)[number]) => `${w.name} — ${TRAIT_LABEL(w.trait)}, ${w.range}, ${w.damage}, ${w.burden}${w.feature ? ` · ${w.feature.name}` : ''}`;
  return (
    <>
      <Panel title="Weapons" actions={cls?.suggested.primary && <Button size="sm" icon={<Wand2 className="size-3.5" />} onClick={() => {
        const p = prim.find((w) => w.name === cls.suggested.primary);
        const s = sec.find((w) => w.name === cls.suggested.secondary);
        const a = content.armor.find((x) => x.name === cls.suggested.armor && x.tier === 1);
        set({ primaryWeaponId: p?.id ?? ch.primaryWeaponId, secondaryWeaponId: s?.id, armorId: a?.id ?? ch.armorId });
      }}>Use {cls.name} suggestion</Button>}>
        <div className="space-y-3">
          <Field label="Primary weapon">
            <Select value={ch.primaryWeaponId} onChange={(e) => set({ primaryWeaponId: e.target.value, ...(prim.find((w) => w.id === e.target.value)?.burden === 'Two-Handed' ? { secondaryWeaponId: undefined } : {}) })}>
              <option value="">Choose…</option>
              {['phy', 'mag'].map((t) => (
                <optgroup key={t} label={t === 'phy' ? 'Physical' : 'Magic (needs a spellcast trait)'}>
                  {prim.filter((w) => w.damageType === t).map((w) => <option key={w.id} value={w.id}>{weaponRow(w)}</option>)}
                </optgroup>
              ))}
            </Select>
          </Field>
          <Field label="Secondary weapon" hint={primary?.burden === 'Two-Handed' ? 'Your primary weapon is two-handed.' : 'Optional.'}>
            <Select disabled={primary?.burden === 'Two-Handed'} value={ch.secondaryWeaponId ?? ''} onChange={(e) => set({ secondaryWeaponId: e.target.value || undefined })}>
              <option value="">None</option>
              {sec.map((w) => <option key={w.id} value={w.id}>{weaponRow(w)}</option>)}
            </Select>
          </Field>
          {primary?.feature && <Md className="text-xs" text={`**${primary.feature.name}:** ${primary.feature.text}`} />}
        </div>
      </Panel>
      <Panel title="Armor">
        <Select value={ch.armorId} onChange={(e) => set({ armorId: e.target.value })}>
          <option value="">Choose…</option>
          {content.armor.filter((a) => a.tier === 1).map((a) => <option key={a.id} value={a.id}>{a.name} — thresholds {a.thresholds.join('/')}, score {a.score}{a.feature ? ` · ${a.feature.name}: ${a.feature.text}` : ''}</option>)}
        </Select>
      </Panel>
      <Panel title="Starting items">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Potion">
            <Select value={potion ?? ''} onChange={(e) => setInv((i) => /Minor (Health|Stamina) Potion/.test(i), e.target.value || undefined)}>
              <option value="">Choose…</option>
              <option>Minor Health Potion</option>
              <option>Minor Stamina Potion</option>
            </Select>
          </Field>
          {cls && (
            <Field label="Class item">
              <Select value={classItem ?? ''} onChange={(e) => setInv((i) => cls.classItems.includes(i), e.target.value || undefined)}>
                <option value="">Choose…</option>
                {cls.classItems.map((i) => <option key={i}>{i}</option>)}
              </Select>
            </Field>
          )}
        </div>
        <p className="mt-3 text-xs text-muted">Everyone also starts with a torch, 50 feet of rope, basic supplies and a handful of gold.</p>
      </Panel>
    </>
  );
}

export function Summary({ ch, content }: { ch: CharacterData; content: Srd }) {
  const d = useMemo(() => derive(ch, content), [ch, content]);
  const row = (k: string, v: ReactNode) => (
    <div className="flex justify-between gap-2 border-b border-line/40 py-1 text-sm"><span className="text-muted">{k}</span><span className="text-right">{v || <span className="text-faint">—</span>}</span></div>
  );
  return (
    <div>
      {row('Class', [d.cls?.name, d.subclass?.name].filter(Boolean).join(' · '))}
      {row('Heritage', [d.ancestry?.name, d.mixedAncestry?.name, d.community?.name].filter(Boolean).join(' · '))}
      {row('Evasion', d.cls ? d.evasion : '')}
      {row('Hit Points', d.cls ? d.hpMax : '')}
      {row('Armor', d.armor ? `${d.armorScore} (thresholds ${d.thresholds.major}/${d.thresholds.severe})` : '')}
      {row('Weapons', [d.primary?.name, d.secondary?.name].filter(Boolean).join(', '))}
      {row('Cards', d.cards.map((k) => k.name).join(', '))}
      {row('Traits', TRAITS.map((t) => `${t.slice(0, 3)} ${d.traits[t] >= 0 ? '+' : ''}${d.traits[t]}`).join(' '))}
    </div>
  );
}

/** Where to save a character: your library on this computer / on the server, or straight into a campaign. */
export function SaveTarget({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const app = useApp();
  const [opts, setOpts] = useState<{ v: string; label: string }[]>([]);
  useMemo(() => {
    void (async () => {
      const out = [{ v: 'local|', label: 'My characters on this computer' }];
      if (app.remote) out.push({ v: 'remote|', label: 'My characters on the server' });
      for (const c of await app.local.listCampaigns()) out.push({ v: `local|${c.id}`, label: `Campaign: ${c.name} (this computer)` });
      if (app.remote) for (const c of await app.remote.listCampaigns().catch(() => [])) if (c.role !== 'observer') out.push({ v: `remote|${c.id}`, label: `Campaign: ${c.name} (online)` });
      setOpts(out);
    })();
  }, [app.remote]);
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      {opts.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
      {!opts.some((o) => o.v === value) && <option value={value}>Current campaign</option>}
    </Select>
  );
}
