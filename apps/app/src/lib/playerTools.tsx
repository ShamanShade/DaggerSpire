import { useState } from 'react';
import { View } from 'react-native';
import {
  COMPANION_UPGRADES,
  CONDITION_TEXT,
  REST_MOVES,
  STANDARD_CONDITIONS,
  activeConditions,
  applyRestMove,
  availableBeastforms,
  avoidDeath,
  beastformStats,
  companionStats,
  fixedDice,
  newCompanion,
  recallCard,
  riskItAll,
  tierFor,
  type Character,
  type CompanionUpgrade,
  type DualityRoll,
  type RestKind,
  type RestMoveId,
  type Srd,
  type derive,
} from '@daggerspire/core';
import type { RollEntry } from './api';
import type { RollRequest } from './roll';
import { Button, C, Card, Chip, Collapsible, Field, H2, Md, P, Row, Slots } from './ui';

type Derived = ReturnType<typeof derive>;
export type ToolProps = {
  c: Character;
  d: Derived;
  update: (patch: Partial<Character>) => void;
  /** Rolls at the table (shared log in a campaign) and returns the result. */
  rollAt: (req: RollRequest) => Promise<RollEntry | undefined>;
  canEdit: boolean;
};
const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
/** "2d8+1" → the bonus a critical hit adds: the dice's maximum. */
export const critBonus = (expr: string) => {
  const m = expr.match(/^(\d*)d(\d+)/);
  return m ? Number(m[1] || 1) * Number(m[2]) : 0;
};

// ---------------------------------------------------------------- Rests & downtime moves

export function RestPanel({ c, d, update, rollAt, calledRest, resting, setResting }: ToolProps & { calledRest?: RestKind; resting: RestKind | null; setResting: (k: RestKind | null) => void }) {
  const [used, setUsed] = useState<string[]>([]);
  const [withParty, setWithParty] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const kind = resting;

  const start = (k: RestKind) => {
    setResting(k);
    setUsed([]);
    setLog([]);
  };
  const doMove = async (move: RestMoveId, label: string) => {
    let amount: number | undefined;
    if (kind === 'short' && ['tend', 'stress', 'armor'].includes(move)) {
      const r = await rollAt({ label, expression: `1d4+${tierFor(c.level)}` });
      if (r?.roll.kind === 'dice') amount = r.roll.total;
    }
    const res = applyRestMove(c, kind!, move, { withParty, hopeMax: d.hopeMax, amount });
    update(res.character);
    setUsed([...used, move]);
    setLog([...log, `${label}: ${res.summary}`]);
  };

  return (
    <Card style={calledRest && !kind ? { borderColor: C.hope } : undefined}>
      <H2>Rest</H2>
      {calledRest && !kind && <P style={{ color: C.hope, marginBottom: 6 }}>The GM called a {calledRest} rest. Choose two downtime moves.</P>}
      {!kind ? (
        <Row style={{ gap: 8 }}>
          <Button small title="Short rest" onPress={() => start('short')} />
          <Button small kind="ghost" title="Long rest" onPress={() => start('long')} />
        </Row>
      ) : (
        <>
          <P dim>
            {cap(kind)} rest: choose two moves ({used.length}/2). Moving domain cards between loadout and vault is free while resting.
          </P>
          <Row style={{ gap: 6, marginVertical: 6 }}>
            <Chip label="Preparing with party members" selected={withParty} onPress={() => setWithParty(!withParty)} />
          </Row>
          {REST_MOVES[kind].map((m) => (
            <Card key={m.id} onPress={used.length < 2 ? () => doMove(m.id, m.label) : undefined} style={{ opacity: used.length < 2 ? 1 : 0.5, padding: 10 }}>
              <P style={{ fontWeight: '700' }}>{m.label}</P>
              <P dim>{m.text}</P>
            </Card>
          ))}
          {log.map((l, i) => (
            <P key={i}>✓ {l}</P>
          ))}
          <View style={{ alignSelf: 'flex-start', marginTop: 6 }}>
            <Button small kind="ghost" title="Finish rest" onPress={() => setResting(null)} />
          </View>
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Conditions

export function ConditionsPanel({ c, d, update, canEdit }: ToolProps) {
  const [custom, setCustom] = useState('');
  const active = activeConditions(c, d.stressMax);
  const own = c.conditions ?? [];
  const toggle = (k: string) => update({ conditions: own.includes(k) ? own.filter((x) => x !== k) : [...own, k] });
  return (
    <Card>
      <H2>Conditions</H2>
      {active.length === 0 && <P dim>None.</P>}
      {active.map((k) => (
        <P key={k}>
          <P style={{ fontWeight: '700' }}>{k}</P>
          {CONDITION_TEXT[k] ? `: ${CONDITION_TEXT[k]}` : ''}
          {k === 'Vulnerable' && !own.includes(k) ? ' (all your Stress is marked)' : ''}
        </P>
      ))}
      {canEdit && (
        <>
          <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {[...new Set([...STANDARD_CONDITIONS, ...own])].map((k) => (
              <Chip key={k} label={k} selected={own.includes(k)} onPress={() => toggle(k)} />
            ))}
          </Row>
          <Row style={{ gap: 8, alignItems: 'flex-end', marginTop: 8 }}>
            <View style={{ flex: 1 }}>
              <Field label="Custom condition" value={custom} onChangeText={setCustom} placeholder="Hexed" />
            </View>
            <View style={{ marginBottom: 12 }}>
              <Button small kind="ghost" title="Add" disabled={!custom.trim()} onPress={() => (toggle(custom.trim().slice(0, 40)), setCustom(''))} />
            </View>
          </Row>
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Death moves

export function DeathPanel({ c, d, update, rollAt, canEdit }: ToolProps) {
  const [result, setResult] = useState('');
  const [hpShare, setHpShare] = useState<number | null>(null);
  if (c.dead)
    return (
      <Card style={{ borderColor: C.danger }}>
        <H2>Crossed through the veil</H2>
        <P dim>Work with the GM to make a new character at the party's level.</P>
        {canEdit && <Button small kind="ghost" title="Undo (GM approval)" onPress={() => update({ dead: false })} />}
      </Card>
    );
  if (c.unconscious)
    return (
      <Card style={{ borderColor: C.fear }}>
        <H2>Unconscious</H2>
        <P dim>You can't move or act, and can't be targeted. You wake when an ally clears a Hit Point or after a long rest.</P>
        {!!result && <P>{result}</P>}
      </Card>
    );
  if (c.hpMarked < d.hpMax || !canEdit) return null;

  const blaze = () => {
    rollAt({ label: 'Blaze of Glory: final action (critical success)' });
    update({ dead: true });
  };
  const avoid = async () => {
    const r = await rollAt({ label: 'Avoid Death: Hope Die', expression: '1d12' });
    const value = r?.roll.kind === 'dice' ? r.roll.total : undefined;
    const res = avoidDeath(c, value ? fixedDice([value], 12) : Math.random);
    update(res.character);
    setResult(`Hope Die ${res.hopeDie}: ${res.scar ? `you gain a scar (a Hope slot is crossed out${res.character.dead ? ', and it was your last: your journey ends' : ''}).` : 'no scar.'}`);
  };
  const risk = async () => {
    const r = await rollAt({ label: 'Risk It All' });
    const roll = r?.roll.kind === 'duality' ? (r.roll as DualityRoll) : null;
    const res = riskItAll(c, roll ? fixedDice([roll.hope, roll.fear], 12) : Math.random, hpShare ?? undefined);
    update(res.character);
    setResult(
      res.outcome === 'death' ? `Fear ${res.fear} beats Hope ${res.hope}: your character crosses through the veil.`
      : res.outcome === 'saved-all' ? `Matching dice (${res.hope}): you stay up and clear all Hit Points and Stress.`
      : `Hope ${res.hope} beats Fear ${res.fear}: you stay up and clear ${res.hope} between Hit Points and Stress.`,
    );
  };
  return (
    <Card style={{ borderColor: C.danger }}>
      <H2>Death move</H2>
      <P dim>You marked your last Hit Point. Choose one:</P>
      <Card onPress={blaze} style={{ padding: 10 }}>
        <P style={{ fontWeight: '700' }}>Blaze of Glory</P>
        <P dim>Take one final action. It critically succeeds (with GM approval), then you cross through the veil.</P>
      </Card>
      <Card onPress={avoid} style={{ padding: 10 }}>
        <P style={{ fontWeight: '700' }}>Avoid Death</P>
        <P dim>Drop unconscious; roll your Hope Die. At or below your level ({c.level}), gain a scar.</P>
      </Card>
      <Card onPress={risk} style={{ padding: 10 }}>
        <P style={{ fontWeight: '700' }}>Risk It All</P>
        <P dim>Roll Duality Dice. Hope higher: clear that many HP/Stress. Fear higher: death. Matching: clear everything.</P>
        <Row style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
          <P dim>If you survive, put toward HP first:</P>
          {[null, 0, 2, 4, 6].map((n) => (
            <Chip key={String(n)} label={n === null ? 'All' : String(n)} selected={hpShare === n} onPress={() => setHpShare(n)} />
          ))}
        </Row>
      </Card>
      {!!result && <P>{result}</P>}
    </Card>
  );
}

// ---------------------------------------------------------------- Loadout & vault

export function LoadoutPanel({ c, d, update, canEdit, resting }: ToolProps & { resting: boolean }) {
  const [error, setError] = useState('');
  const owned = d.cards.map((k) => k.id);
  const toVault = (id: string) => update({ loadoutIds: d.loadout.map((k) => k.id).filter((x) => x !== id) });
  const recall = (id: string, cost: number) => {
    try {
      update(recallCard(c, owned, id, cost, resting, d.stressMax));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const card = (k: Derived['cards'][number], inLoadout: boolean) => (
    <Collapsible key={k.id} title={`${k.name} · ${cap(k.domain)} ${k.type} · Lv ${k.level}`}>
      <Md text={k.text} />
      {canEdit && (
        <View style={{ alignSelf: 'flex-start', marginTop: 8 }}>
          {inLoadout ? (
            <Button small kind="ghost" title="Move to vault" onPress={() => toVault(k.id)} />
          ) : (
            <Button small kind="ghost" title={resting ? 'Recall (free while resting)' : `Recall (mark ${k.recallCost} Stress)`} disabled={d.loadout.length >= 5} onPress={() => recall(k.id, k.recallCost)} />
          )}
        </View>
      )}
    </Collapsible>
  );
  return (
    <View>
      <H2>Loadout ({d.loadout.length}/5)</H2>
      {d.loadout.map((k) => card(k, true))}
      {d.vault.length > 0 && (
        <>
          <H2>Vault</H2>
          <P dim>Inactive. {d.loadout.length >= 5 ? 'Your loadout is full: move a card to the vault (free) before recalling one.' : ''}</P>
          {d.vault.map((k) => card(k, false))}
        </>
      )}
      {!!error && <P style={{ color: C.danger }}>{error}</P>}
    </View>
  );
}

// ---------------------------------------------------------------- Druid beastform

export function BeastformPanel({ c, d, update, rollAt, canEdit, data }: ToolProps & { data: Srd }) {
  const [pick, setPick] = useState<string | null>(null);
  const evolution = d.cls?.hopeFeature?.name === 'Evolution';
  if (d.beastform && d.form) {
    const f = d.form;
    const atk = f.attack;
    const traitMod = atk ? d.traits[atk.trait as keyof typeof d.traits] : 0;
    return (
      <Card style={{ borderColor: C.ok }}>
        <H2>Beastform: {d.beastform.name}</H2>
        <P dim>
          {f.examples} · {f.trait ? `${cap(f.trait.trait)} ${f.trait.bonus >= 0 ? '+' : ''}${f.trait.bonus}` : ''} · Evasion +{f.evasion} (applied above)
        </P>
        {f.advantages && <P dim>Advantage on: {f.advantages}</P>}
        {atk && (
          <Row style={{ gap: 8, marginVertical: 6 }}>
            <Button small title={`Attack (${cap(atk.trait)})`} onPress={() => rollAt({ label: `${d.beastform!.name} attack`, modifier: traitMod, action: true })} />
            <Button small kind="ghost" title={`Damage ${d.proficiency}${atk.die}`} onPress={() => rollAt({ label: `${d.beastform!.name} damage`, expression: `${d.proficiency}${atk.die}` })} />
          </Row>
        )}
        <Collapsible title="Form features">
          <Md text={d.beastform.body.split('### FEATURES')[1] ?? ''} />
        </Collapsible>
        <P dim>You can't use weapons or cast domain spells while transformed. Marking your last Hit Point drops you out.</P>
        {canEdit && <Button small kind="ghost" title="Drop out of Beastform" onPress={() => update({ beastformId: null })} />}
      </Card>
    );
  }
  if (!canEdit) return null;
  const options = availableBeastforms(c, data);
  const chosen = options.find((b) => b.id === pick);
  return (
    <Card>
      <H2>Beastform</H2>
      <P dim>Mark a Stress to transform into a creature of your tier or lower.</P>
      <Row style={{ gap: 6, flexWrap: 'wrap', marginVertical: 6 }}>
        {options.map((b) => (
          <Chip key={b.id} label={`${b.name} (T${b.tier})`} selected={pick === b.id} onPress={() => setPick(b.id)} />
        ))}
      </Row>
      {chosen && (
        <>
          <Md text={chosen.body.split('### FEATURES')[0]} />
          <Row style={{ gap: 8, flexWrap: 'wrap' }}>
            <Button small title="Transform (mark a Stress)" disabled={c.stressMarked >= d.stressMax} onPress={() => update({ beastformId: chosen.id, stressMarked: c.stressMarked + 1 })} />
            {evolution && <Button small kind="ghost" title="Evolution (spend 3 Hope)" disabled={c.hope < 3} onPress={() => update({ beastformId: chosen.id, hope: c.hope - 3 })} />}
          </Row>
          {!beastformStats(chosen).attack && <P dim>Evolved forms upgrade a lower-tier form: use that form's attack with these bonuses.</P>}
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Beastbound Ranger companion

export function CompanionPanel({ c, d, update, rollAt, canEdit }: ToolProps) {
  const comp = c.companion;
  if (!comp) return canEdit ? <Button title="Create your companion" onPress={() => update({ companion: newCompanion() })} /> : null;
  const st = companionStats(comp, c, d.subclassRank);
  const set = (patch: Partial<typeof comp>) => update({ companion: { ...comp, ...patch } });
  const away = comp.away || comp.stressMarked >= st.stressMax;
  const spellTrait = d.subclass?.spellcastTrait;
  // A new Experience for you means a new one for your companion too.
  const expSlots = 2 + (c.levelUps ?? []).filter((u) => u.newExperience).length;
  const exps = [...comp.experiences, ...Array.from({ length: Math.max(0, expSlots - comp.experiences.length) }, () => ({ name: '', bonus: 2 }))];
  return (
    <Card style={{ borderColor: away ? C.dim : C.ok }}>
      <H2>Companion{comp.name ? `: ${comp.name}` : ''}</H2>
      {canEdit && (
        <Row style={{ gap: 8, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 140 }}>
            <Field label="Name" value={comp.name} onChangeText={(name) => set({ name: name.slice(0, 60) })} />
          </View>
          <View style={{ flex: 1, minWidth: 140 }}>
            <Field label="Animal" value={comp.kind} onChangeText={(kind) => set({ kind: kind.slice(0, 60) })} placeholder="Wolf" />
          </View>
        </Row>
      )}
      <P>
        Evasion {st.evasion} · Attack {comp.attackName}: {st.range}, {d.proficiency}
        {st.die} {comp.damageType}
      </P>
      {away && <P style={{ color: C.dim }}>Out of the scene until your next long rest (all Stress marked).</P>}
      <Slots label="Companion Stress" max={st.stressMax} marked={comp.stressMarked} color={C.fear} onChange={canEdit ? (stressMarked) => set({ stressMarked, away: stressMarked >= st.stressMax }) : undefined} />
      {exps.map((e, i) =>
        canEdit ? (
          <Field
            key={i}
            label={`Companion Experience ${i + 1} (+${e.bonus})`}
            value={e.name}
            onChangeText={(name) => set({ experiences: exps.map((x, j) => (j === i ? { ...x, name: name.slice(0, 60) } : x)) })}
          />
        ) : (
          <P key={i} dim>
            {e.name} +{e.bonus}
          </P>
        ),
      )}
      <Row style={{ gap: 8, flexWrap: 'wrap', marginVertical: 6 }}>
        {spellTrait && <Button small title={`Command (${cap(spellTrait)})`} disabled={away} onPress={() => rollAt({ label: `Command ${comp.name || 'companion'}`, modifier: d.traits[spellTrait], action: true })} />}
        <Button small kind="ghost" title={`Damage ${d.proficiency}${st.die}`} disabled={away} onPress={() => rollAt({ label: `${comp.name || 'Companion'} damage`, expression: `${d.proficiency}${st.die}` })} />
      </Row>
      {canEdit && (
        <>
          <Row style={{ gap: 6, marginBottom: 6 }}>
            {(['phy', 'mag'] as const).map((t) => (
              <Chip key={t} label={t === 'phy' ? 'Physical' : 'Magic'} selected={comp.damageType === t} onPress={() => set({ damageType: t })} />
            ))}
          </Row>
          <Field label="Attack name" value={comp.attackName} onChangeText={(attackName) => set({ attackName: attackName.slice(0, 40) })} />
        </>
      )}
      <Collapsible title={`Companion upgrades (${comp.upgrades.length}/${st.upgradesAllowed})`}>
        {comp.upgrades.map((u, i) => (
          <Row key={i} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <P style={{ flex: 1 }}>
              <P style={{ fontWeight: '700' }}>{COMPANION_UPGRADES[u].label}</P>: {COMPANION_UPGRADES[u].text}
            </P>
            {canEdit && (
              <Button
                small
                kind="ghost"
                title="Remove"
                onPress={() => {
                  // Undoing Intelligent takes the +1 back from the most-raised Experience.
                  const top = u === 'intelligent' ? exps.reduce((a, b) => (b.bonus > a.bonus ? b : a), exps[0]) : null;
                  set({ upgrades: comp.upgrades.filter((_, j) => j !== i), ...(top ? { experiences: exps.map((x) => (x === top ? { ...x, bonus: Math.max(2, x.bonus - 1) } : x)) } : {}) });
                }}
              />
            )}
          </Row>
        ))}
        {canEdit && comp.upgrades.length < st.upgradesAllowed && (
          <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
            {(Object.keys(COMPANION_UPGRADES) as CompanionUpgrade[])
              .filter((u) => u !== 'intelligent' && (COMPANION_UPGRADES[u].repeat || !comp.upgrades.includes(u)))
              .map((u) => (
                <Chip key={u} label={`+ ${COMPANION_UPGRADES[u].label}`} onPress={() => set({ upgrades: [...comp.upgrades, u] })} />
              ))}
            {/* Intelligent: +1 to the Companion Experience you pick */}
            {exps.filter((e) => e.name).map((e) => (
              <Chip
                key={`int-${e.name}`}
                label={`+ Intelligent (${e.name})`}
                onPress={() => set({ upgrades: [...comp.upgrades, 'intelligent'], experiences: exps.map((x) => (x === e ? { ...x, bonus: x.bonus + 1 } : x)) })}
              />
            ))}
          </Row>
        )}
        {canEdit && comp.upgrades.includes('vicious') && (
          <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
            <P dim>Vicious steps spent on range:</P>
            {Array.from({ length: comp.upgrades.filter((u) => u === 'vicious').length + 1 }, (_, n) => (
              <Chip key={n} label={String(n)} selected={(comp.viciousRange ?? 0) === n} onPress={() => set({ viciousRange: n })} />
            ))}
          </Row>
        )}
        <P dim style={{ marginTop: 6 }}>You get one per level gained, plus one at Expert Training and two at Advanced Training.</P>
      </Collapsible>
    </Card>
  );
}
