import { useState } from 'react';
import { View } from 'react-native';
import { BP_ADJUSTMENTS, STANDARD_CONDITIONS, adversaryAttack, battleBudget, suggestEncounter, type BpAdjustment, type Encounter, type Srd } from '@daggerspire/core';
import { Button, C, Card, Chip, Collapsible, Field, H2, Md, P, Row, Slots, Stepper } from './ui';

const key = () => Math.random().toString(36).slice(2, 10);
const byId = <T extends { id: string }>(list: T[], id: string | null) => list.find((x) => x.id === id);

/** Search + tier filter over SRD entries; tapping one calls onPick. */
function Picker<T extends { id: string; name: string; tier: number; type: string }>({ items, onPick, label }: { items: T[]; onPick: (x: T) => void; label: string }) {
  const [q, setQ] = useState('');
  const [tier, setTier] = useState<number | null>(null);
  const shown = items.filter((x) => (tier === null || x.tier === tier) && x.name.toLowerCase().includes(q.toLowerCase())).slice(0, 25);
  return (
    <Card>
      <Field label={label} value={q} onChangeText={setQ} placeholder="Search by name" />
      <Row style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        {[null, 1, 2, 3, 4].map((t) => (
          <Chip key={String(t)} label={t ? `Tier ${t}` : 'All'} selected={tier === t} onPress={() => setTier(t)} />
        ))}
      </Row>
      {shown.map((x) => (
        <Card key={x.id} onPress={() => onPick(x)} style={{ marginBottom: 6, padding: 10 }}>
          <P style={{ fontWeight: '700' }}>{x.name}</P>
          <P dim>
            Tier {x.tier} {x.type}
          </P>
        </Card>
      ))}
    </Card>
  );
}

export function EncounterPanel({
  encounter: enc,
  isGm,
  data,
  pcs,
  partyTier,
  onChange,
  onRoll,
}: {
  encounter: Encounter;
  isGm: boolean;
  data: Srd;
  /** Characters in the campaign, and their highest tier, for the Battle Point budget. */
  pcs: number;
  partyTier: number;
  onChange: (e: Encounter) => void;
  onRoll: (req: { label: string; expression: string }) => void;
}) {
  const [adding, setAdding] = useState<'adversary' | 'environment' | null>(null);
  const [cd, setCd] = useState({ name: '', max: '6' });
  const env = byId(data.environments, enc.environmentId);
  const set = (patch: Partial<Encounter>) => onChange({ ...enc, ...patch });
  const setAdv = (k: string, patch: Partial<Encounter['adversaries'][number]>) => set({ adversaries: enc.adversaries.map((a) => (a.key === k ? { ...a, ...patch } : a)) });

  const onField = enc.adversaries.map((a) => byId(data.adversaries, a.adversaryId)).filter((x) => !!x);
  const bp = battleBudget(Math.max(1, pcs), partyTier, onField, enc.bp ?? []);
  const toggleBp = (k: BpAdjustment) => set({ bp: (enc.bp ?? []).includes(k) ? (enc.bp ?? []).filter((x) => x !== k) : [...(enc.bp ?? []), k] });

  return (
    <View>
      <H2>Encounter</H2>
      {isGm && (
        <Card style={{ borderColor: bp.left < 0 ? C.danger : C.border }}>
          <P style={{ fontWeight: '700' }}>
            Battle Points: {bp.spent} / {bp.budget} spent ({bp.left >= 0 ? `${bp.left} left` : `${-bp.left} over`})
          </P>
          <P dim>
            Budget 3 × {Math.max(1, pcs)} PCs + 2 = {3 * Math.max(1, pcs) + 2}. Costs: Minions 1 per group of {Math.max(1, pcs)}, Social/Support 1, Horde/Ranged/Skulk/Standard 2, Leader 3, Bruiser 4, Solo 5.
          </P>
          <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
            {(Object.keys(BP_ADJUSTMENTS) as BpAdjustment[]).map((k) => {
              const a = BP_ADJUSTMENTS[k];
              return (
                <Chip
                  key={k}
                  label={`${a.label} (${a.bp > 0 ? '+' : ''}${a.bp})${a.auto ? ' · auto' : ''}`}
                  selected={bp.applied.includes(k)}
                  onPress={() => !a.auto && toggleBp(k)}
                />
              );
            })}
          </Row>
        </Card>
      )}

      {/* Environment */}
      {env ? (
        <Card style={{ borderColor: C.ok }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <P style={{ fontWeight: '700', flex: 1 }}>
              {env.name} · Tier {env.tier} {env.type}
            </P>
            {isGm && <Button small kind="ghost" title="Clear" onPress={() => set({ environmentId: null })} />}
          </Row>
          <P dim>{env.description}</P>
          {isGm && (
            <>
              <P dim>
                Difficulty {env.difficulty}
                {env.impulses ? ` · Impulses: ${env.impulses}` : ''}
              </P>
              {env.potentialAdversaries && <P dim>Potential adversaries: {env.potentialAdversaries}</P>}
              <Collapsible title="Environment features">
                {env.features.map((f) => (
                  <Md key={f.name} text={`**_${f.name}${f.kind ? ` - ${f.kind}` : ''}:_** ${f.text}`} />
                ))}
              </Collapsible>
            </>
          )}
        </Card>
      ) : (
        !isGm && enc.adversaries.length === 0 && enc.countdowns.length === 0 && <P dim>Nothing on the field yet.</P>
      )}

      {/* Adversaries */}
      {enc.adversaries.map((a) => {
        const def = byId(data.adversaries, a.adversaryId);
        if (!def) return null;
        const dice = adversaryAttack(def);
        const down = a.hpMarked >= def.hp;
        return (
          <Card key={a.key} style={down ? { opacity: 0.55 } : undefined}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <P style={{ fontWeight: '700', flex: 1 }}>
                {a.label}
                {down ? ' · defeated' : ''}
                {isGm && (a.conditions ?? []).length ? ` · ${a.conditions!.join(', ')}` : ''}
              </P>
              {isGm && <Button small kind="ghost" title="Remove" onPress={() => set({ adversaries: enc.adversaries.filter((x) => x.key !== a.key) })} />}
            </Row>
            {isGm ? (
              <>
                <P dim>
                  Tier {def.tier} {def.type} · Difficulty {def.difficulty} · Thresholds {def.thresholds}
                  {def.experience ? ` · ${def.experience}` : ''}
                </P>
                <Slots label="HP" max={def.hp} marked={a.hpMarked} color={C.danger} onChange={(hpMarked) => setAdv(a.key, { hpMarked })} />
                <Slots label="Stress" max={def.stress} marked={a.stressMarked} color={C.fear} onChange={(stressMarked) => setAdv(a.key, { stressMarked })} />
                <Row style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
                  <P style={{ flex: 1, minWidth: 180 }}>
                    {def.attack.name}: ATK {def.attack.bonus} · {def.attack.range} · {def.attack.damage}
                  </P>
                  <Button small title="Attack" onPress={() => onRoll({ label: `${a.label}: ${def.attack.name}${dice.bonusNote ? ` (add ${dice.bonusNote})` : ''}`, expression: dice.toHit })} />
                  {dice.damage && <Button small kind="ghost" title="Damage" onPress={() => onRoll({ label: `${a.label} damage`, expression: dice.damage! })} />}
                </Row>
                {def.motives && <P dim>Motives & tactics: {def.motives}</P>}
                <Collapsible title="Features">
                  {def.features.map((f) => (
                    <Md key={f.name} text={`**_${f.name}${f.kind ? ` - ${f.kind}` : ''}:_** ${f.text}`} />
                  ))}
                </Collapsible>
                <Row style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                  {STANDARD_CONDITIONS.map((k) => (
                    <Chip
                      key={k}
                      label={k}
                      selected={(a.conditions ?? []).includes(k)}
                      onPress={() => setAdv(a.key, { conditions: (a.conditions ?? []).includes(k) ? (a.conditions ?? []).filter((x) => x !== k) : [...(a.conditions ?? []), k] })}
                    />
                  ))}
                </Row>
                <Field label="Notes" value={a.notes} onChangeText={(notes) => setAdv(a.key, { notes })} />
              </>
            ) : (
              <P dim>
                HP {a.hpMarked}/{def.hp} marked{(a.conditions ?? []).length ? ` · ${a.conditions!.join(', ')}` : ''}{a.notes ? ` · ${a.notes}` : ''}
              </P>
            )}
          </Card>
        );
      })}

      {/* Countdowns */}
      {enc.countdowns.map((c) => (
        <Card key={c.key} style={{ borderColor: C.hope }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <P style={{ fontWeight: '700', flex: 1 }}>
              ⏳ {c.name}: {c.value}
              {c.value === 0 ? ' · triggered!' : ''}
            </P>
            {isGm && <Button small kind="ghost" title="Remove" onPress={() => set({ countdowns: enc.countdowns.filter((x) => x.key !== c.key) })} />}
          </Row>
          <Stepper
            label="Countdown"
            value={c.value}
            max={c.max}
            onChange={isGm ? (value) => set({ countdowns: enc.countdowns.map((x) => (x.key === c.key ? { ...x, value } : x)) }) : undefined}
          />
        </Card>
      ))}

      {isGm && (
        <>
          <Row style={{ gap: 8, flexWrap: 'wrap', marginVertical: 8 }}>
            <Button title={adding === 'adversary' ? 'Done adding' : 'Add adversary'} onPress={() => setAdding(adding === 'adversary' ? null : 'adversary')} />
            <Button
              kind="ghost"
              title="Auto-build to budget"
              onPress={() => {
                // Adds SRD/homebrew adversaries of the party's tier that fill what's left of the Battle Point budget.
                const added = suggestEncounter(data.adversaries, Math.max(1, pcs), partyTier);
                const list = [...enc.adversaries];
                for (const d of added) {
                  const n = list.filter((a) => a.adversaryId === d.id).length + 1;
                  list.push({ key: key(), adversaryId: d.id, label: n > 1 ? `${d.name} ${n}` : d.name, hpMarked: 0, stressMarked: 0, notes: '' });
                }
                set({ adversaries: list });
              }}
            />
            <Button kind="ghost" title={env ? 'Change environment' : 'Set environment'} onPress={() => setAdding(adding === 'environment' ? null : 'environment')} />
            {(enc.adversaries.length > 0 || env || enc.countdowns.length > 0) && (
              <Button kind="danger" title="End encounter" onPress={() => onChange({ adversaries: [], environmentId: null, countdowns: [] })} />
            )}
          </Row>
          {adding === 'adversary' && (
            <Picker
              label="Add adversary"
              items={data.adversaries}
              onPick={(d) => {
                const n = enc.adversaries.filter((a) => a.adversaryId === d.id).length + 1;
                set({ adversaries: [...enc.adversaries, { key: key(), adversaryId: d.id, label: n > 1 ? `${d.name} ${n}` : d.name, hpMarked: 0, stressMarked: 0, notes: '' }] });
              }}
            />
          )}
          {adding === 'environment' && (
            <Picker
              label="Environment"
              items={data.environments}
              onPick={(e) => {
                set({ environmentId: e.id });
                setAdding(null);
              }}
            />
          )}
          <Card>
            <Row style={{ gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 160 }}>
                <Field label="New countdown" placeholder="Reinforcements arrive" value={cd.name} onChangeText={(name) => setCd({ ...cd, name })} />
              </View>
              <View style={{ width: 80 }}>
                <Field label="Start" value={cd.max} onChangeText={(max) => setCd({ ...cd, max })} keyboardType="number-pad" />
              </View>
              <View style={{ marginBottom: 12 }}>
                <Button
                  kind="ghost"
                  title="Add"
                  disabled={!cd.name.trim() || !(Number(cd.max) > 0)}
                  onPress={() => {
                    const max = Math.min(99, Math.floor(Number(cd.max)));
                    set({ countdowns: [...enc.countdowns, { key: key(), name: cd.name.trim().slice(0, 80), value: max, max }] });
                    setCd({ name: '', max: '6' });
                  }}
                />
              </View>
            </Row>
          </Card>
        </>
      )}
    </View>
  );
}
