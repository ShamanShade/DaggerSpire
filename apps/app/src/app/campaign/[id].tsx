import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { derive } from '@daggerspire/core';
import { api, LOCAL, useCampaign, type Campaign } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { roll, RollView } from '../../lib/roll';
import { Button, C, Card, Chip, Field, H1, H2, Md, P, Row, Screen, Slots, Stepper } from '../../lib/ui';

export default function Table() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const { table, setTable, error, live } = useCampaign(Number(id));
  const [mod, setMod] = useState('0');
  const [adv, setAdv] = useState<-1 | 0 | 1>(0);
  const [expr, setExpr] = useState('');
  const [rollError, setRollError] = useState('');
  const [notes, setNotes] = useState<{ notes: string; secret: string } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (table && notes === null) setNotes({ notes: table.campaign.state.notes ?? '', secret: table.campaign.secret?.notes ?? '' });
  }, [table]);

  if (error) return <Screen><P style={{ color: C.danger }}>{error}</P></Screen>;
  if (!table) return <ActivityIndicator style={{ flex: 1, backgroundColor: C.bg }} color={C.hope} />;

  const { campaign, members, docs, rolls } = table;
  const isGm = campaign.role === 'gm';
  const characters = docs.filter((d) => d.kind === 'character');

  const patch = (body: { state?: object; secret?: object }) =>
    api<Campaign>('PATCH', `/api/campaigns/${campaign.id}`, body).then((c) => setTable({ ...table, campaign: { ...c, role: campaign.role } }), (e) => setRollError(e.message));
  const setFear = (fear: number) => {
    setTable({ ...table, campaign: { ...campaign, state: { ...campaign.state, fear } } });
    patch({ state: { ...campaign.state, fear } });
  };
  const editNotes = (next: { notes: string; secret: string }) => {
    setNotes(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => patch({ state: { ...campaign.state, notes: next.notes }, secret: { ...campaign.secret, notes: next.secret } }), 600);
  };
  const doRoll = (req: { label: string; modifier?: number; expression?: string }) =>
    roll({ who: isGm ? 'GM' : user?.name, advantage: adv, ...req }, campaign.id).then(() => setRollError(''), (e) => setRollError(e.message));

  return (
    <Screen>
      <Stack.Screen options={{ title: campaign.name }} />
      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <H1>{campaign.name}</H1>
        <P dim>{LOCAL ? 'solo · saved in this browser' : live ? '● live' : '○ reconnecting…'}</P>
      </Row>
      {isGm && !LOCAL && <P dim>Players join with code <P style={{ color: C.hope, fontWeight: '800' }}>{campaign.joinCode}</P></P>}
      <P dim>Table: {members.map((m) => `${m.name}${m.role === 'gm' ? ' (GM)' : ''}`).join(', ')}</P>

      <Card style={{ marginTop: 12, borderColor: C.fear }}>
        <Slots label="Fear" max={12} marked={campaign.state.fear ?? 0} color={C.fear} onChange={isGm ? setFear : undefined} />
        {isGm && <Stepper label="Fear" value={campaign.state.fear ?? 0} max={12} onChange={setFear} />}
      </Card>

      <H2>Party</H2>
      {characters.length === 0 && <P dim>No characters yet. Open a character and add it to this campaign.</P>}
      {characters.map((doc) => {
        const d = derive(doc.data);
        return (
          <Card key={doc.id} onPress={() => router.push(`/character/${doc.id}`)}>
            <P style={{ fontWeight: '700' }}>
              {doc.data.name} · {d.cls?.name} {doc.data.level}
            </P>
            <P dim>
              Evasion {d.evasion} · Thresholds {d.thresholds.major}/{d.thresholds.severe} · HP {doc.data.hpMarked}/{d.hpMax} · Stress {doc.data.stressMarked}/{d.stressMax} · Hope {doc.data.hope} · Armor{' '}
              {doc.data.armorMarked}/{d.armorScore}
            </P>
          </Card>
        );
      })}

      <H2>Roll for the table</H2>
      <Card>
        <Row style={{ gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
          <Chip label="Disadvantage" selected={adv === -1} onPress={() => setAdv(adv === -1 ? 0 : -1)} />
          <Chip label="Advantage" selected={adv === 1} onPress={() => setAdv(adv === 1 ? 0 : 1)} />
        </Row>
        <Row style={{ gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <View style={{ width: 110 }}>
            <Field label="Modifier" value={mod} onChangeText={setMod} keyboardType="numbers-and-punctuation" />
          </View>
          <View style={{ marginBottom: 12 }}>
            <Button title="Duality dice" onPress={() => doRoll({ label: 'Duality roll', modifier: Number(mod) || 0 })} />
          </View>
          <View style={{ width: 130 }}>
            <Field label="Other dice" placeholder="1d20+3" value={expr} onChangeText={setExpr} autoCapitalize="none" />
          </View>
          <View style={{ marginBottom: 12 }}>
            <Button kind="ghost" title="Roll" disabled={!expr.trim()} onPress={() => doRoll({ label: expr, expression: expr })} />
          </View>
        </Row>
        {!!rollError && <P style={{ color: C.danger }}>{rollError}</P>}
      </Card>
      {rolls.slice(0, 15).map((r) => (
        <RollView key={r.id} entry={r} />
      ))}

      <H2>Notes</H2>
      {isGm && notes ? (
        <>
          <Field label="Table notes (everyone sees)" multiline value={notes.notes} onChangeText={(v) => editNotes({ ...notes, notes: v })} />
          <Field label="GM-only notes" multiline value={notes.secret} onChangeText={(v) => editNotes({ ...notes, secret: v })} />
        </>
      ) : (
        <Md text={campaign.state.notes || '_No notes yet._'} />
      )}
      {isGm && (
        <Card style={{ marginTop: 16 }}>
          <P dim>Coming next: encounter builder with SRD adversaries, environments, countdowns and session log.</P>
          <Button kind="ghost" title="Browse adversaries" onPress={() => router.push('/compendium?kind=adversaries')} />
        </Card>
      )}
    </Screen>
  );
}
