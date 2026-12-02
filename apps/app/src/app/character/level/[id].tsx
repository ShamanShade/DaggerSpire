import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ADVANCEMENT_LABELS,
  DOUBLE_PICKS,
  TRAITS,
  advancementChoices,
  applyLevelUp,
  derive,
  progression,
  validateLevelUp,
  type Advancement,
  type TraitId,
} from '@daggerspire/core';
import { useContent } from '../../../lib/content';
import { api, type Doc } from '../../../lib/api';
import { Button, C, Card, Chip, Field, H1, H2, Md, P, Row, Screen } from '../../../lib/ui';

const cap = (x: string) => x[0].toUpperCase() + x.slice(1);

/** A fresh pick of each kind, before its sub-choices are made. */
const blank = (kind: Advancement['kind']): Advancement =>
  kind === 'traits' ? { kind, traits: ['' as TraitId, '' as TraitId] }
  : kind === 'experiences' ? { kind, names: ['', ''] }
  : kind === 'domainCard' ? { kind, cardId: '' }
  : kind === 'multiclass' ? { kind, classId: '', domain: '', subclassId: '' }
  : ({ kind } as Advancement);

/** Toggle a value in a two-slot pair. */
const pickTwo = <T extends string>(pair: [T, T], v: T): [T, T] => {
  if (pair.includes(v)) return pair.map((x) => (x === v ? '' : x)) as [T, T];
  const i = pair.indexOf('' as T);
  return (i >= 0 ? pair.map((x, j) => (j === i ? v : x)) : [pair[1], v]) as [T, T];
};

export default function LevelUpScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useContent();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [newExperience, setNewExperience] = useState('');
  const [picks, setPicks] = useState<Advancement[]>([]);
  const [domainCardId, setDomainCardId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<Doc>('GET', `/api/docs/${id}`).then(setDoc, (e) => setError(e.message));
  }, [id]);
  if (!doc) return error ? <Screen><P style={{ color: C.danger }}>{error}</P></Screen> : <ActivityIndicator style={{ flex: 1, backgroundColor: C.bg }} color={C.hope} />;

  const c = doc.data;
  const d = derive(c, data);
  const ch = advancementChoices(c);
  const prog = progression(c);
  const owned = new Set(prog.cardIds);
  const lu = { level: ch.level, newExperience: ch.achievement ? newExperience.trim() : undefined, advancements: picks, domainCardId };
  const errors = c.level >= 10 ? ['Already at level 10.'] : validateLevelUp(c, lu, data);
  const cost = picks.reduce((n, a) => n + (DOUBLE_PICKS.includes(a.kind) ? 2 : 1), 0);
  const multi = picks.find((a) => a.kind === 'multiclass') ?? prog.multiclass;
  const setPick = (i: number, a: Advancement) => setPicks(picks.map((x, j) => (j === i ? a : x)));
  const classCards = data.abilities.filter((a) => d.cls?.domains.includes(a.domain) && a.level <= ch.level && !owned.has(a.id));

  const save = async () => {
    try {
      await api('PUT', `/api/docs/${doc.id}`, { data: applyLevelUp(c, lu, data) });
      router.back();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <H1>
        {c.name}: level {c.level} → {ch.level}
      </H1>
      <P dim>Tier {ch.tier}. Your damage thresholds go up by 1 automatically.</P>

      {ch.achievement && (
        <>
          <H2>Tier achievement</H2>
          <P>
            +1 Proficiency, a new Experience at +2{ch.level > 2 ? ', and your marked traits are cleared' : ''}.
          </P>
          <Field label="New Experience (+2)" value={newExperience} onChangeText={setNewExperience} placeholder="Battle-Hardened" />
        </>
      )}

      <H2>Advancements ({cost}/2)</H2>
      {picks.map((a, i) => (
        <Card key={i} style={{ borderColor: C.hope }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <P style={{ fontWeight: '700', flex: 1 }}>{ADVANCEMENT_LABELS[a.kind]}</P>
            <Button small kind="ghost" title="Remove" onPress={() => setPicks(picks.filter((_, j) => j !== i))} />
          </Row>
          {a.kind === 'traits' && (
            <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {TRAITS.filter((t) => !ch.markedTraits.has(t)).map((t) => (
                <Chip key={t} label={`${cap(t)} ${d.traits[t] >= 0 ? '+' : ''}${d.traits[t]}`} selected={a.traits.includes(t)} onPress={() => setPick(i, { ...a, traits: pickTwo(a.traits, t) })} />
              ))}
            </Row>
          )}
          {a.kind === 'experiences' && (
            <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {d.experiences.map((e) => (
                <Chip key={e.name} label={`${e.name} +${e.bonus}`} selected={a.names.includes(e.name)} onPress={() => setPick(i, { ...a, names: pickTwo(a.names, e.name) })} />
              ))}
            </Row>
          )}
          {a.kind === 'domainCard' &&
            [...classCards, ...(multi ? data.abilities.filter((k) => k.domain === multi.domain && k.level <= Math.floor(ch.level / 2) && !owned.has(k.id)) : [])]
              .filter((k) => k.id !== domainCardId)
              .map((k) => (
                <Card key={k.id} selected={a.cardId === k.id} onPress={() => setPick(i, { ...a, cardId: k.id })} style={{ marginTop: 6 }}>
                  <P style={{ fontWeight: '700' }}>
                    {k.name} · {cap(k.domain)} {k.type} · Level {k.level}
                  </P>
                  {a.cardId === k.id && <Md text={k.text} />}
                </Card>
              ))}
          {a.kind === 'subclass' && d.subclass && (
            <Md
              text={(prog.subclassRank === 0 ? d.subclass.specialization : d.subclass.mastery).map((f) => `**_${f.name}:_** ${f.text}`).join('\n\n') || '_No features listed._'}
            />
          )}
          {a.kind === 'multiclass' && (
            <>
              <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                {data.classes
                  .filter((k) => k.id !== c.classId)
                  .map((k) => (
                    <Chip key={k.id} label={k.name} selected={a.classId === k.id} onPress={() => setPick(i, { ...a, classId: k.id, domain: '', subclassId: '' })} />
                  ))}
              </Row>
              {a.classId && (
                <>
                  <P dim style={{ marginTop: 8 }}>Domain</P>
                  <Row style={{ gap: 6, flexWrap: 'wrap' }}>
                    {data.classes.find((k) => k.id === a.classId)!.domains.map((dm) => (
                      <Chip key={dm} label={cap(dm)} selected={a.domain === dm} onPress={() => setPick(i, { ...a, domain: dm })} />
                    ))}
                  </Row>
                  <P dim style={{ marginTop: 8 }}>Subclass foundation</P>
                  <Row style={{ gap: 6, flexWrap: 'wrap' }}>
                    {data.subclasses
                      .filter((sc) => sc.classId === a.classId)
                      .map((sc) => (
                        <Chip key={sc.id} label={sc.name} selected={a.subclassId === sc.id} onPress={() => setPick(i, { ...a, subclassId: sc.id })} />
                      ))}
                  </Row>
                  <Md text={data.classes.find((k) => k.id === a.classId)!.classFeaturesText ?? ''} />
                </>
              )}
            </>
          )}
        </Card>
      ))}
      {cost < 2 && (
        <View>
          {(Object.entries(ch.open) as [Advancement['kind'], number][])
            .filter(([kind]) => cost + (DOUBLE_PICKS.includes(kind) ? 2 : 1) <= 2)
            .map(([kind, left]) => (
              <Card key={kind} onPress={() => setPicks([...picks, blank(kind)])}>
                <P style={{ fontWeight: '700' }}>{ADVANCEMENT_LABELS[kind]}</P>
                <P dim>{left} slot{left === 1 ? '' : 's'} open</P>
              </Card>
            ))}
        </View>
      )}

      <H2>New domain card</H2>
      <P dim>Every level-up: a card at level {ch.level} or lower from {d.cls?.domains.map(cap).join(' or ')}.</P>
      {classCards
        .filter((k) => !picks.some((a) => a.kind === 'domainCard' && a.cardId === k.id))
        .map((k) => (
          <Card key={k.id} selected={domainCardId === k.id} onPress={() => setDomainCardId(k.id)}>
            <P style={{ fontWeight: '700' }}>
              {k.name} · {cap(k.domain)} {k.type} · Level {k.level} · Recall {k.recallCost}
            </P>
            {domainCardId === k.id && <Md text={k.text} />}
          </Card>
        ))}

      {errors.map((e) => (
        <P key={e} style={{ color: C.dim, marginTop: 6 }}>
          • {e}
        </P>
      ))}
      {!!error && <P style={{ color: C.danger }}>{error}</P>}
      <View style={{ marginTop: 16 }}>
        <Button title={`Level up to ${ch.level}`} disabled={errors.length > 0} onPress={save} />
      </View>
    </Screen>
  );
}
