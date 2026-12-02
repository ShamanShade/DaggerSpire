import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { TRAITS, derive, isComplete, newCharacter, validateCreation, type Character, type TraitId } from '@daggerspire/core';
import { useContent } from '../../lib/content';
import { api, type Campaign } from '../../lib/api';
import { Button, C, Card, Chip, Field, H1, H2, Md, P, Row, Screen } from '../../lib/ui';

const STEPS = [
  { key: 'class', title: '1 · Class & subclass' },
  { key: 'heritage', title: '2 · Heritage' },
  { key: 'traits', title: '3 · Traits' },
  { key: 'equipment', title: '4 · Equipment' },
  { key: 'background', title: '5 · Background' },
  { key: 'experiences', title: '6 · Experiences' },
  { key: 'domains', title: '7 · Domain cards' },
  { key: 'identity', title: '8 · Name & connections' },
] as const;

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const fmt = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

export default function Builder() {
  const data = useContent();
  const [c, setC] = useState<Character>(newCharacter);
  const [step, setStep] = useState(0);
  const [potion, setPotion] = useState('Minor Health Potion');
  const [classItem, setClassItem] = useState('');
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [campaignId, setCampaignId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const set = (patch: Partial<Character>) => setC((prev) => ({ ...prev, ...patch }));

  useEffect(() => {
    api<Campaign[]>('GET', '/api/campaigns').then(setCampaigns, () => {});
  }, []);

  const errors = validateCreation(c, data);
  const d = derive(c, data);
  const cls = d.cls;
  const stepErrors = (errors as Record<string, string[]>)[STEPS[step].key] ?? [];

  const save = async () => {
    try {
      const data: Character = { ...c, inventory: [...c.inventory, potion, ...(classItem ? [classItem] : [])] };
      const doc = await api('POST', '/api/docs', { kind: 'character', data, campaignId });
      router.replace(`/character/${doc.id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <Row style={{ flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        {STEPS.map((st, i) => (
          <Chip key={st.key} label={`${i + 1}${(errors as Record<string, string[]>)[st.key]?.length ? '' : ' ✓'}`} selected={i === step} onPress={() => setStep(i)} />
        ))}
      </Row>
      <H1>{STEPS[step].title}</H1>

      {step === 0 && (
        <>
          {data.classes.map((k) => (
            <Card key={k.id} selected={c.classId === k.id} onPress={() => set({ classId: k.id, subclassId: '', domainCardIds: [] })}>
              <P style={{ fontWeight: '700' }}>{k.name}</P>
              <P dim>
                {k.domains.map(cap).join(' & ')} · Evasion {k.evasion} · HP {k.hp}
              </P>
            </Card>
          ))}
          {cls && (
            <>
              <H2>{cls.name}</H2>
              <Md text={cls.description} />
              {cls.hopeFeature && <Md text={`**_Hope feature — ${cls.hopeFeature.name}:_** ${cls.hopeFeature.text}`} />}
              {cls.classFeaturesText && <Md text={cls.classFeaturesText} />}
              <H2>Subclass</H2>
              {data.subclasses
                .filter((sc) => sc.classId === cls.id)
                .map((sc) => (
                  <Card key={sc.id} selected={c.subclassId === sc.id} onPress={() => set({ subclassId: sc.id })}>
                    <P style={{ fontWeight: '700' }}>
                      {sc.name}
                      {sc.spellcastTrait ? ` · Spellcast: ${cap(sc.spellcastTrait)}` : ''}
                    </P>
                    <P dim>{sc.description}</P>
                    {c.subclassId === sc.id && sc.foundation.map((f) => <Md key={f.name} text={`**_${f.name}:_** ${f.text}`} />)}
                  </Card>
                ))}
            </>
          )}
        </>
      )}

      {step === 1 && (
        <>
          <H2>Ancestry</H2>
          <Row style={{ flexWrap: 'wrap', gap: 6 }}>
            {data.ancestries.map((a) => (
              <Chip key={a.id} label={a.name} selected={c.ancestryId === a.id} onPress={() => set({ ancestryId: a.id, mixedAncestryId: undefined })} />
            ))}
          </Row>
          {d.ancestry && (
            <Card style={{ marginTop: 10 }}>
              <Md text={d.ancestry.description} />
              {d.ancestry.features.map((f) => (
                <Md key={f.name} text={`**_${f.name}:_** ${f.text}`} />
              ))}
            </Card>
          )}
          <P dim>Mixed ancestry (optional): keep the first feature above and take the second feature from:</P>
          <Row style={{ flexWrap: 'wrap', gap: 6, marginVertical: 6 }}>
            {data.ancestries
              .filter((a) => a.id !== c.ancestryId)
              .map((a) => (
                <Chip key={a.id} label={a.name} selected={c.mixedAncestryId === a.id} onPress={() => set({ mixedAncestryId: c.mixedAncestryId === a.id ? undefined : a.id })} />
              ))}
          </Row>
          {d.mixedAncestry && <Md text={`Replaces ${d.ancestry?.features[1]?.name ?? 'the second feature'} with **_${d.mixedAncestry.features[1].name}:_** ${d.mixedAncestry.features[1].text}`} />}
          <H2>Transformation (optional)</H2>
          <P dim>Hope & Fear: start the campaign already changed, e.g. as a vampire or ghost. You can also take one later from your sheet.</P>
          <Row style={{ flexWrap: 'wrap', gap: 6, marginVertical: 6 }}>
            <Chip label="None" selected={!c.transformationId} onPress={() => set({ transformationId: undefined })} />
            {data.transformations.map((t) => (
              <Chip key={t.id} label={t.name} selected={c.transformationId === t.id} onPress={() => set({ transformationId: t.id })} />
            ))}
          </Row>
          {d.transformation && (
            <Card>
              <Md text={d.transformation.body} />
            </Card>
          )}
          <H2>Community</H2>
          <Row style={{ flexWrap: 'wrap', gap: 6 }}>
            {data.communities.map((a) => (
              <Chip key={a.id} label={a.name} selected={c.communityId === a.id} onPress={() => set({ communityId: a.id })} />
            ))}
          </Row>
          {d.community && (
            <Card style={{ marginTop: 10 }}>
              <Md text={d.community.body} />
            </Card>
          )}
        </>
      )}

      {step === 2 && (
        <>
          <P dim>Assign +2, +1, +1, +0, +0 and −1 across your six traits.</P>
          {cls?.suggestedTraits && (
            <Button small kind="ghost" title={`Use ${cls.name} suggestion`} onPress={() => set({ traits: Object.fromEntries(TRAITS.map((t, i) => [t, cls.suggestedTraits![i]])) as Record<TraitId, number> })} />
          )}
          {TRAITS.map((t) => (
            <Row key={t} style={{ alignItems: 'center', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
              <P style={{ width: 100, fontWeight: '700' }}>{cap(t)}</P>
              {[2, 1, 0, -1].map((v) => (
                <Chip key={v} label={fmt(v)} selected={c.traits[t] === v} onPress={() => set({ traits: { ...c.traits, [t]: v } })} />
              ))}
            </Row>
          ))}
        </>
      )}

      {step === 3 && (
        <>
          <P dim>
            A two-handed primary weapon, or a one-handed primary plus an optional one-handed secondary. Proficiency at level 1 is 1.
            {cls?.suggested.primary ? ` Suggested: ${cls.suggested.primary}${cls.suggested.secondary ? ` + ${cls.suggested.secondary}` : ''}, ${cls.suggested.armor}.` : ''}
          </P>
          <H2>Primary weapon</H2>
          {data.weapons
            .filter((w) => w.tier === 1 && w.category === 'Primary')
            .map((w) => (
              <Card key={w.id} selected={c.primaryWeaponId === w.id} onPress={() => set({ primaryWeaponId: w.id, ...(w.burden === 'Two-Handed' ? { secondaryWeaponId: undefined } : {}) })}>
                <P style={{ fontWeight: '700' }}>{w.name}</P>
                <P dim>
                  {w.trait} · {w.range} · {w.damage} · {w.burden}
                  {w.feature ? ` · ${w.feature.name}: ${w.feature.text}` : ''}
                </P>
              </Card>
            ))}
          {d.primary?.burden !== 'Two-Handed' && (
            <>
              <H2>Secondary weapon (optional)</H2>
              {data.weapons
                .filter((w) => w.tier === 1 && w.category === 'Secondary')
                .map((w) => (
                  <Card key={w.id} selected={c.secondaryWeaponId === w.id} onPress={() => set({ secondaryWeaponId: c.secondaryWeaponId === w.id ? undefined : w.id })}>
                    <P style={{ fontWeight: '700' }}>{w.name}</P>
                    <P dim>
                      {w.trait} · {w.range} · {w.damage}
                      {w.feature ? ` · ${w.feature.name}: ${w.feature.text}` : ''}
                    </P>
                  </Card>
                ))}
            </>
          )}
          <H2>Armor</H2>
          {data.armor
            .filter((a) => a.tier === 1)
            .map((a) => (
              <Card key={a.id} selected={c.armorId === a.id} onPress={() => set({ armorId: a.id })}>
                <P style={{ fontWeight: '700' }}>{a.name}</P>
                <P dim>
                  Thresholds {a.thresholds[0]}/{a.thresholds[1]} · Score {a.score}
                  {a.feature ? ` · ${a.feature.name}: ${a.feature.text}` : ''}
                </P>
              </Card>
            ))}
          <H2>Starting items</H2>
          <P dim>Torch, 50 feet of rope, basic supplies and a handful of gold, plus:</P>
          <Row style={{ gap: 6, flexWrap: 'wrap', marginVertical: 6 }}>
            {['Minor Health Potion', 'Minor Stamina Potion'].map((p) => (
              <Chip key={p} label={p} selected={potion === p} onPress={() => setPotion(p)} />
            ))}
          </Row>
          {cls && (
            <Row style={{ gap: 6, flexWrap: 'wrap' }}>
              {cls.classItems.map((p) => (
                <Chip key={p} label={p} selected={classItem === p} onPress={() => setClassItem(p)} />
              ))}
            </Row>
          )}
        </>
      )}

      {step === 4 && (
        <>
          <P dim>Answer any of these, change them, or leave your past a mystery for now.</P>
          {(cls?.backgroundQuestions ?? []).map((q) => {
            const answer = c.background.find((b) => b.question === q)?.answer ?? '';
            return (
              <Field
                key={q}
                label={q}
                multiline
                value={answer}
                onChangeText={(a) => set({ background: [...c.background.filter((b) => b.question !== q), { question: q, answer: a }] })}
              />
            );
          })}
          {!cls && <P dim>Choose a class first to see its background questions.</P>}
          <Field label="Description (appearance, demeanor)" multiline value={c.description} onChangeText={(description) => set({ description })} />
        </>
      )}

      {step === 5 && (
        <>
          <P dim>Two Experiences at +2: a background, a trait of character, a specialty, a skill or a phrase. Not too broad, no superpowers.</P>
          {c.experiences.map((e, i) => (
            <Field
              key={i}
              label={`Experience ${i + 1} (+2)`}
              placeholder={['Silver Tongue', 'Field Medic'][i]}
              value={e.name}
              onChangeText={(name) => set({ experiences: c.experiences.map((x, j) => (j === i ? { ...x, name } : x)) })}
            />
          ))}
        </>
      )}

      {step === 6 && (
        <>
          <P dim>Choose two level 1 cards from {cls ? cls.domains.map(cap).join(' and ') : 'your class domains'}.</P>
          {data.abilities
            .filter((a) => a.level === 1 && cls?.domains.includes(a.domain))
            .map((a) => {
              const selected = c.domainCardIds.includes(a.id);
              return (
                <Card
                  key={a.id}
                  selected={selected}
                  onPress={() => set({ domainCardIds: selected ? c.domainCardIds.filter((x) => x !== a.id) : [...c.domainCardIds, a.id].slice(-2) })}
                >
                  <P style={{ fontWeight: '700' }}>
                    {a.name} · {cap(a.domain)} {a.type} · Recall {a.recallCost}
                  </P>
                  <Md text={a.text} />
                </Card>
              );
            })}
        </>
      )}

      {step === 7 && (
        <>
          <Field label="Name" value={c.name} onChangeText={(name) => set({ name })} />
          <Field label="Pronouns" value={c.pronouns} onChangeText={(pronouns) => set({ pronouns })} />
          {cls && <Md text={`**Connection prompts for your table:**\n${cls.connections.map((q) => `- ${q}`).join('\n')}`} />}
          <Field label="Connections" multiline value={c.connections} onChangeText={(connections) => set({ connections })} />
          {campaigns.length > 0 && (
            <>
              <H2>Add to campaign</H2>
              <Row style={{ gap: 6, flexWrap: 'wrap' }}>
                <Chip label="None" selected={campaignId === null} onPress={() => setCampaignId(null)} />
                {campaigns.map((k) => (
                  <Chip key={k.id} label={k.name} selected={campaignId === k.id} onPress={() => setCampaignId(k.id)} />
                ))}
              </Row>
            </>
          )}
          <Card style={{ marginTop: 12 }}>
            <P>
              Evasion {d.evasion} · HP {d.hpMax} · Stress {d.stressMax} · Hope 2 · Armor {d.armorScore} · Thresholds {d.thresholds.major}/{d.thresholds.severe}
            </P>
          </Card>
          {!isComplete(errors) && (
            <P style={{ color: C.danger }}>
              Still needed: {Object.values(errors).flat().join(' ')}
            </P>
          )}
          {!!error && <P style={{ color: C.danger }}>{error}</P>}
          <Button title="Save character" disabled={!isComplete(errors)} onPress={save} />
        </>
      )}

      {stepErrors.map((e) => (
        <P key={e} style={{ color: C.dim, marginTop: 8 }}>
          • {e}
        </P>
      ))}
      <Row style={{ justifyContent: 'space-between', marginTop: 16 }}>
        <Button kind="ghost" title="Back" disabled={step === 0} onPress={() => setStep(step - 1)} />
        {step < STEPS.length - 1 && <Button title="Next" onPress={() => setStep(step + 1)} />}
      </Row>
    </Screen>
  );
}
