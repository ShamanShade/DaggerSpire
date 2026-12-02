import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { TRAITS, applyRoll, derive, type Character, type RestKind } from '@daggerspire/core';
import { BeastformPanel, CompanionPanel, ConditionsPanel, DeathPanel, LoadoutPanel, RestPanel } from '../../lib/playerTools';
import { useContent } from '../../lib/content';
import { api, useCampaign, useFlushOnLeave, type Campaign, type Doc, type RollEntry } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { roll, RollView, type RollRequest } from '../../lib/roll';
import { Button, C, Card, Chip, Collapsible, Field, H1, H2, Md, P, Row, Screen, Slots, Stepper, s } from '../../lib/ui';

const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
const fmt = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

export default function Sheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const data = useContent();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState('');
  const [lastRoll, setLastRoll] = useState<RollEntry | null>(null);
  const [useExp, setUseExp] = useState<string[]>([]);
  const [resting, setResting] = useState<RestKind | null>(null);
  const [adv, setAdv] = useState<-1 | 0 | 1>(0);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [newItem, setNewItem] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSave = useRef<{ id: number; data: Character } | null>(null);
  // A change still waiting in the 400 ms save delay is sent right away if you leave.
  useFlushOnLeave(() => {
    if (!pending.current || !pendingSave.current) return;
    clearTimeout(pending.current);
    pending.current = null;
    api('PUT', `/api/docs/${pendingSave.current.id}`, { data: pendingSave.current.data }, { keepalive: true }).catch(() => {});
  });
  const { table } = useCampaign(doc?.campaignId);

  useFocusEffect(
    useCallback(() => {
      api<Doc>('GET', `/api/docs/${id}`).then(setDoc, (e) => setError(e.message));
      api<Campaign[]>('GET', '/api/campaigns').then(setCampaigns, () => {});
    }, [id]),
  );

  // Live: take GM edits (e.g. damage) unless we have an unsaved local change.
  const live = table?.docs.find((d) => d.id === Number(id));
  useEffect(() => {
    if (live && !pending.current && live.updated !== doc?.updated) setDoc(live);
  }, [live?.updated]);

  if (error) return <Screen><P style={{ color: C.danger }}>{error}</P></Screen>;
  if (!doc) return <ActivityIndicator style={{ flex: 1, backgroundColor: C.bg }} color={C.hope} />;

  const c = doc.data;
  const d = derive(c, data);
  const canEdit = doc.ownerId === user?.id || table?.campaign.role === 'gm';

  const update = (patch: Partial<Character>) => {
    // An ally clearing a Hit Point wakes an unconscious character.
    const wake = c.unconscious && patch.hpMarked !== undefined && patch.hpMarked < c.hpMarked ? { unconscious: false } : {};
    const next = { ...doc, data: { ...c, ...patch, ...wake } };
    setDoc(next);
    pendingSave.current = { id: doc.id, data: next.data };
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(async () => {
      try {
        const saved = await api<Doc>('PUT', `/api/docs/${doc.id}`, { data: next.data });
        pending.current = null;
        setDoc((cur) => (cur && cur.data === next.data ? saved : cur));
      } catch (e) {
        pending.current = null;
        setError(`Couldn't save: ${(e as Error).message}`);
      }
    }, 400);
  };

  const rollAt = (req: RollRequest) =>
    roll({ who: c.name, advantage: adv, ...req }, doc.campaignId).then(
      (e) => (setLastRoll(e), e),
      (e) => (setError(e.message), undefined),
    );
  const doRoll = rollAt;
  /** An action roll: spends a Hope per Experience used, then applies the result (Hope gained, crit clears a Stress; Fear goes to the GM). */
  const actionRoll = async (label: string, modifier: number, hopeCost = 0) => {
    const exps = d.experiences.filter((e) => useExp.includes(e.name));
    const cost = hopeCost + exps.length;
    if (cost > c.hope) return setError(`That needs ${cost} Hope; you have ${c.hope}.`);
    setError('');
    const e = await rollAt({ label: label + (exps.length ? ` + ${exps.map((x) => x.name).join(', ')}` : ''), modifier: modifier + exps.reduce((n, x) => n + x.bonus, 0), action: true });
    setUseExp([]);
    if (!e || e.roll.kind !== 'duality' || !canEdit) return;
    const after = applyRoll({ ...c, hope: c.hope - cost }, e.roll, d.hopeMax);
    update({ hope: after.hope, stressMarked: after.stressMarked });
  };
  /** "2d8+1" on a critical hit: add the dice's maximum (2d8+17). */
  const critExpr = (expr: string) => {
    const m = expr.match(/^(\d*)d(\d+)([+-]\d+)?$/);
    return m ? `${m[1] || 1}d${m[2]}+${Number(m[3] ?? 0) + Number(m[1] || 1) * Number(m[2])}` : expr;
  };
  const lastCrit = lastRoll?.roll.kind === 'duality' && lastRoll.roll.outcome === 'crit';
  const tools = { c, d, update, rollAt, canEdit };
  const moveTo = (campaignId: number | null) => api<Doc>('PUT', `/api/docs/${doc.id}`, { campaignId }).then(setDoc, (e) => setError(e.message));

  return (
    <Screen>
      <Stack.Screen options={{ title: c.name || 'Character' }} />
      <H1>{c.name}</H1>
      <P dim>
        Level {c.level} · {d.ancestry?.name}
        {d.mixedAncestry ? `/${d.mixedAncestry.name}` : ''} {d.community?.name} · {d.cls?.name} ({d.subclass?.name}){c.pronouns ? ` · ${c.pronouns}` : ''}
      </P>
      {doc.ownerId === user?.id && c.level < 10 && (
        <View style={{ marginTop: 8, alignSelf: 'flex-start' }}>
          <Button small title={`Level up to ${c.level + 1}`} onPress={() => router.push(`/character/level/${doc.id}`)} />
        </View>
      )}

      <Row style={{ gap: 8, flexWrap: 'wrap', marginVertical: 12 }}>
        {[
          ['Evasion', d.evasion],
          ['Armor', d.armorScore],
          ['Major', d.thresholds.major],
          ['Severe', d.thresholds.severe],
          ['Proficiency', d.proficiency],
        ].map(([label, v]) => (
          <View key={label} style={[s.card, { alignItems: 'center', minWidth: 80, marginBottom: 0 }]}>
            <Text style={s.label}>{label}</Text>
            <Text style={[s.h1, { marginBottom: 0 }]}>{v}</Text>
          </View>
        ))}
      </Row>

      <Card>
        <Slots label="Hit Points" max={d.hpMax} marked={c.hpMarked} color={C.danger} onChange={canEdit ? (hpMarked) => update({ hpMarked }) : undefined} />
        <Slots label="Stress" max={d.stressMax} marked={c.stressMarked} color={C.fear} onChange={canEdit ? (stressMarked) => update({ stressMarked }) : undefined} />
        <Slots label="Armor slots" max={d.armorScore} marked={c.armorMarked} color={C.dim} onChange={canEdit ? (armorMarked) => update({ armorMarked }) : undefined} />
        <Slots label="Hope" max={d.hopeMax} marked={c.hope} color={C.hope} onChange={canEdit ? (hope) => update({ hope }) : undefined} />
        <P dim>
          Damage: below {d.thresholds.major} mark 1 HP · {d.thresholds.major}+ mark 2 · {d.thresholds.severe}+ mark 3
        </P>
        {(c.scars ?? 0) > 0 && <P dim>Scars: {c.scars} Hope slot{c.scars === 1 ? '' : 's'} crossed out.</P>}
      </Card>
      <DeathPanel {...tools} />
      <ConditionsPanel {...tools} />

      <H2>Roll</H2>
      <Row style={{ gap: 6, marginBottom: 8 }}>
        <Chip label="Disadvantage" selected={adv === -1} onPress={() => setAdv(adv === -1 ? 0 : -1)} />
        <Chip label="Advantage" selected={adv === 1} onPress={() => setAdv(adv === 1 ? 0 : 1)} />
      </Row>
      <Row style={{ gap: 8, flexWrap: 'wrap' }}>
        {TRAITS.map((t) => (
          <Pressable key={t} onPress={() => actionRoll(cap(t), d.traits[t])} accessibilityRole="button" accessibilityLabel={`Roll ${t}`} style={[s.card, { alignItems: 'center', minWidth: 96, marginBottom: 0 }]}>
            <Text style={s.label}>{cap(t)}</Text>
            <Text style={[s.h2, { marginVertical: 0 }]}>{fmt(d.traits[t])}</Text>
          </Pressable>
        ))}
      </Row>
      <P dim style={{ marginTop: 8 }}>Add Experiences to your next roll (1 Hope each):</P>
      <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
        {d.experiences.map((e) => (
          <Chip key={e.name} label={`${e.name} ${fmt(e.bonus)}`} selected={useExp.includes(e.name)} onPress={() => setUseExp(useExp.includes(e.name) ? useExp.filter((x) => x !== e.name) : [...useExp, e.name])} />
        ))}
      </Row>
      {canEdit && (
        <Row style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <Button small kind="ghost" title="Help an Ally (1 Hope)" disabled={c.hope < 1} onPress={() => (update({ hope: c.hope - 1 }), rollAt({ label: 'Help an Ally: advantage die', expression: '1d6' }))} />
          <Button small kind="ghost" title="Tag Team roll (3 Hope)" disabled={c.hope < 3} onPress={() => actionRoll('Tag Team roll', 0, 3)} />
        </Row>
      )}
      <P dim style={{ marginTop: 6 }}>Rolls apply themselves: with Hope you gain a Hope, a crit also clears a Stress, and with Fear the GM gains a Fear.</P>
      {lastRoll && <View style={{ marginTop: 10 }}><RollView entry={lastRoll} /></View>}

      {!d.form && <H2>Weapons</H2>}
      {(d.form ? [] : [d.primary, d.secondary]).filter((w) => !!w).map((w) => (
        <Card key={w.id}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <P style={{ fontWeight: '700' }}>
                {w.name} · {w.trait} {fmt(d.traits[w.trait.toLowerCase() as keyof typeof d.traits] ?? 0)} · {w.range}
              </P>
              <P dim>
                {d.damage(w)} {w.damageType}
                {w.feature ? ` · ${w.feature.name}: ${w.feature.text}` : ''}
              </P>
            </View>
            <View style={{ gap: 6 }}>
              <Button small title="Attack" onPress={() => actionRoll(`${w.name} attack`, d.traits[w.trait.toLowerCase() as keyof typeof d.traits] ?? 0)} />
              <Button small kind="ghost" title="Damage" onPress={() => doRoll({ label: `${w.name} damage`, expression: d.damage(w) })} />
              {lastCrit && <Button small kind="ghost" title="Crit damage" onPress={() => doRoll({ label: `${w.name} critical damage`, expression: critExpr(d.damage(w)) })} />}
            </View>
          </Row>
        </Card>
      ))}
      {d.armor && (
        <P dim>
          Armor: {d.armor.name}
          {d.armor.feature ? ` · ${d.armor.feature.name}: ${d.armor.feature.text}` : ''}
        </P>
      )}

      {(d.cls?.classFeatures.some((f) => f.name === 'Beastform') || d.multiclass?.cls?.classFeatures.some((f) => f.name === 'Beastform')) && <BeastformPanel {...tools} data={data} />}
      {(d.subclass?.id === 'beastbound' || d.multiclass?.subclass?.id === 'beastbound') && <CompanionPanel {...tools} />}
      {canEdit && <RestPanel {...tools} calledRest={(() => { const r = table?.campaign.state.rest; return r && Date.now() - r.at < 3 * 3600_000 ? r.kind : undefined; })()} resting={resting} setResting={setResting} />}

      <H2>Features & cards</H2>
      {d.cls && (
        <Collapsible title={`${d.cls.name} features`}>
          {d.cls.hopeFeature && <Md text={`**_Hope feature — ${d.cls.hopeFeature.name}:_** ${d.cls.hopeFeature.text}`} />}
          <Md text={d.cls.classFeaturesText ?? ''} />
        </Collapsible>
      )}
      {d.subclass && (
        <Collapsible title={`${d.subclass.name} (${['foundation', 'specialization', 'mastery'][d.subclassRank]})`}>
          {d.subclass.spellcastTrait && <P dim>Spellcast trait: {cap(d.subclass.spellcastTrait)}</P>}
          {d.subclassFeatures.map((f) => <Md key={f.name} text={`**_${f.name}:_** ${f.text}`} />)}
        </Collapsible>
      )}
      {d.multiclass?.cls && (
        <Collapsible title={`Multiclass: ${d.multiclass.cls.name} (${cap(d.multiclass.domain)})`}>
          <Md text={d.multiclass.cls.classFeaturesText ?? ''} />
          {d.multiclass.subclass && <P style={{ fontWeight: '700', marginTop: 6 }}>{d.multiclass.subclass.name} foundation</P>}
          {d.multiclass.subclass?.foundation.map((f) => <Md key={f.name} text={`**_${f.name}:_** ${f.text}`} />)}
        </Collapsible>
      )}
      <Collapsible title="Heritage">
        {d.ancestry && <Md text={`**_${d.ancestry.features[0].name}:_** ${d.ancestry.features[0].text}`} />}
        {(d.mixedAncestry ?? d.ancestry) && <Md text={`**_${(d.mixedAncestry ?? d.ancestry)!.features[1].name}:_** ${(d.mixedAncestry ?? d.ancestry)!.features[1].text}`} />}
        {d.community?.features.map((f) => <Md key={f.name} text={`**_${f.name}:_** ${f.text}`} />)}
      </Collapsible>
      {(d.transformation || doc.ownerId === user?.id) && (
        <Collapsible title={d.transformation ? `Transformation: ${d.transformation.name}` : 'Transformation'}>
          {d.transformation ? (
            <Md text={[d.transformation.description, ...d.transformation.features.map((f) => `**_${f.name}:_** ${f.text}`)].join('\n\n')} />
          ) : (
            <P dim>None. Hope & Fear transformations can happen during a campaign.</P>
          )}
          {doc.ownerId === user?.id && (
            <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              <Chip label="None" selected={!c.transformationId} onPress={() => update({ transformationId: undefined })} />
              {data.transformations.map((t) => (
                <Chip key={t.id} label={t.name} selected={c.transformationId === t.id} onPress={() => update({ transformationId: t.id })} />
              ))}
            </Row>
          )}
        </Collapsible>
      )}
      <LoadoutPanel {...tools} resting={!!resting} />

      <H2>Inventory</H2>
      <Card>
        <Row style={{ gap: 16, flexWrap: 'wrap', marginBottom: 8 }}>
          {(['handfuls', 'bags', 'chests'] as const).map((k) => (
            <Stepper key={k} label={cap(k)} value={c.gold[k]} max={k === 'chests' ? 1 : 9} onChange={canEdit ? (v) => update({ gold: { ...c.gold, [k]: v } }) : undefined} />
          ))}
        </Row>
        {c.inventory.map((item, i) => (
          <Row key={`${item}-${i}`} style={{ justifyContent: 'space-between', alignItems: 'center', paddingVertical: 2 }}>
            <P>• {item}</P>
            {canEdit && <Button small kind="ghost" title="Remove" onPress={() => update({ inventory: c.inventory.filter((_, j) => j !== i) })} />}
          </Row>
        ))}
        {canEdit && (
          <Row style={{ gap: 8, alignItems: 'flex-end', marginTop: 8 }}>
            <View style={{ flex: 1 }}>
              <Field label="Add item" value={newItem} onChangeText={setNewItem} onSubmitEditing={() => newItem.trim() && (update({ inventory: [...c.inventory, newItem.trim()] }), setNewItem(''))} />
            </View>
          </Row>
        )}
      </Card>

      <H2>Story</H2>
      {canEdit ? (
        <>
          <Field label="Description" multiline value={c.description} onChangeText={(description) => update({ description })} />
          <Field label="Connections" multiline value={c.connections} onChangeText={(connections) => update({ connections })} />
          <Field label="Notes" multiline value={c.notes} onChangeText={(notes) => update({ notes })} />
        </>
      ) : (
        <Md text={[c.description, c.connections, c.notes].filter(Boolean).join('\n\n')} />
      )}
      {c.background.filter((b) => b.answer).map((b) => (
        <Md key={b.question} text={`**${b.question}**\n${b.answer}`} />
      ))}

      {doc.ownerId === user?.id && (
        <>
          <H2>Campaign</H2>
          <Row style={{ gap: 6, flexWrap: 'wrap' }}>
            <Chip label="None" selected={!doc.campaignId} onPress={() => moveTo(null)} />
            {campaigns.map((k) => (
              <Chip key={k.id} label={k.name} selected={doc.campaignId === k.id} onPress={() => moveTo(k.id)} />
            ))}
          </Row>
          <View style={{ marginTop: 24 }}>
            <Button
              kind="danger"
              title={confirmDelete ? 'Tap again to delete forever' : 'Delete character'}
              onPress={() => (confirmDelete ? api('DELETE', `/api/docs/${doc.id}`).then(() => router.replace('/'), (e) => setError(e.message)) : setConfirmDelete(true))}
            />
          </View>
        </>
      )}
    </Screen>
  );
}
