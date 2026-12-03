import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { activeConditions, derive, emptyEncounter, tierFor, type Encounter } from '@daggerspire/core';
import { FearPanel, GmRestPanel, SpotlightPanel, WikiPanel } from '../../lib/gmTools';
import { MapsPanel } from '../../lib/maps';
import { AiHelper } from '../../lib/ai';
import { SessionZeroPanel } from '../../lib/session0';
import { useContent } from '../../lib/content';
import { api, LOCAL, useCampaign, useFlushOnLeave, type Campaign } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { EncounterPanel } from '../../lib/encounter';
import { roll, RollView } from '../../lib/roll';
import { SessionLog, type Session } from '../../lib/sessions';
import { Button, C, Card, Chip, Field, H1, H2, Md, P, Row, Screen, Slots, Stepper } from '../../lib/ui';

export default function Table() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const data = useContent();
  const { table, setTable, error, live } = useCampaign(Number(id));
  const [mod, setMod] = useState('0');
  const [adv, setAdv] = useState<-1 | 0 | 1>(0);
  const [expr, setExpr] = useState('');
  const [rollError, setRollError] = useState('');
  const [showAllRolls, setShowAllRolls] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [notes, setNotes] = useState<{ notes: string; secret: string } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(table);
  const pending = useRef<{ state?: object; secret?: object }>({});
  // GM edits still waiting in the save delay are sent right away if the GM leaves.
  useFlushOnLeave(() => {
    if (!saveTimer.current || !Object.keys(pending.current).length) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const body = pending.current;
    pending.current = {};
    api('PATCH', `/api/campaigns/${id}`, body, { keepalive: true }).catch(() => {});
  });

  useEffect(() => {
    if (table && notes === null) setNotes({ notes: table.campaign.state.notes ?? '', secret: table.campaign.secret?.notes ?? '' });
  }, [table]);

  if (error) return <Screen><P style={{ color: C.danger }}>{error}</P></Screen>;
  if (!table) return <ActivityIndicator style={{ flex: 1, backgroundColor: C.bg }} color={C.hope} />;

  const { campaign, members, docs, rolls } = table;
  const isGm = campaign.role === 'gm';
  const characters = docs.filter((d) => d.kind === 'character');

  // Every state edit updates the screen now and saves the newest whole state after a short pause,
  // so quick taps and typing become one write and never overwrite each other with stale copies.
  latest.current = table;
  const flush = () => {
    saveTimer.current = null;
    const body = pending.current;
    pending.current = {};
    api<Campaign>('PATCH', `/api/campaigns/${campaign.id}`, body).catch((e) => setRollError(e.message));
  };
  const save = (body: { state?: Record<string, unknown>; secret?: Record<string, unknown> }) => {
    const t = latest.current!;
    const next = {
      ...t.campaign,
      state: body.state ? { ...t.campaign.state, ...body.state } : t.campaign.state,
      secret: body.secret ? { ...t.campaign.secret, ...body.secret } : t.campaign.secret,
    };
    latest.current = { ...t, campaign: next };
    setTable(latest.current);
    if (body.state) pending.current.state = next.state;
    if (body.secret) pending.current.secret = next.secret;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, 400);
  };
  const setFear = (fear: number) => save({ state: { fear } });
  const editNotes = (next: { notes: string; secret: string }) => {
    setNotes(next);
    save({ state: { notes: next.notes }, secret: { notes: next.secret } });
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

      <SessionZeroPanel campaignId={campaign.id} campaignName={campaign.name} isGm={isGm} userId={user?.id} state={campaign.state} secret={campaign.secret} save={save} docs={docs} characters={characters} data={data} />

      <Card style={{ marginTop: 12, borderColor: C.fear }}>
        <Slots label="Fear" max={12} marked={campaign.state.fear ?? 0} color={C.fear} onChange={isGm ? setFear : undefined} />
        {isGm && <Stepper label="Fear" value={campaign.state.fear ?? 0} max={12} onChange={setFear} />}
        <FearPanel state={campaign.state} isGm={isGm} save={save} />
      </Card>

      <H2>Party</H2>
      {characters.length === 0 && <P dim>No characters yet. Open a character and add it to this campaign.</P>}
      {characters.map((doc) => {
        const d = derive(doc.data, data);
        return (
          <Card key={doc.id} onPress={() => router.push(`/character/${doc.id}`)}>
            <P style={{ fontWeight: '700' }}>
              {doc.data.name} · {d.cls?.name} {doc.data.level}
            </P>
            <P dim>
              Evasion {d.evasion} · Thresholds {d.thresholds.major}/{d.thresholds.severe} · HP {doc.data.hpMarked}/{d.hpMax} · Stress {doc.data.stressMarked}/{d.stressMax} · Hope {doc.data.hope} · Armor{' '}
              {doc.data.armorMarked}/{d.armorScore}
            </P>
            {(() => {
              const flags = [...(doc.data.dead ? ['Dead'] : doc.data.unconscious ? ['Unconscious'] : []), ...activeConditions(doc.data, d.stressMax), ...(d.beastform ? [`Beastform: ${d.beastform.name}`] : [])];
              return flags.length ? <P style={{ color: C.hope }}>{flags.join(' · ')}</P> : null;
            })()}
          </Card>
        );
      })}
      {characters.length > 0 && <SpotlightPanel state={campaign.state} isGm={isGm} save={save} characters={characters} />}

      <EncounterPanel
        encounter={(campaign.state.encounter as Encounter | undefined) ?? emptyEncounter()}
        isGm={isGm}
        data={data}
        pcs={characters.length}
        partyTier={Math.max(1, ...characters.map((c) => tierFor(c.data.level)))}
        onChange={(encounter) => save({ state: { encounter } })}
        onRoll={(req) => doRoll(req)}
      />
      {isGm && (
        <GmRestPanel
          state={campaign.state}
          save={save}
          pcs={characters.length}
          encounter={(campaign.state.encounter as Encounter | undefined) ?? emptyEncounter()}
          onEncounter={(encounter) => save({ state: { encounter } })}
        />
      )}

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
      {rolls.slice(0, showAllRolls ? 50 : 3).map((r) => (
        <RollView key={r.id} entry={r} />
      ))}
      {rolls.length > 0 && (
        <Row style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          {rolls.length > 3 && <Button small kind="ghost" title={showAllRolls ? 'Show only the last 3' : `Show all (${rolls.length})`} onPress={() => setShowAllRolls(!showAllRolls)} />}
          {isGm && (
            <Button
              small
              kind={confirmClear ? 'danger' : 'ghost'}
              title={confirmClear ? 'Tap again to clear every roll' : 'Clear rolls'}
              onPress={() =>
                confirmClear
                  ? api('DELETE', `/api/campaigns/${campaign.id}/rolls`).then(() => (setTable({ ...table, rolls: [] }), setConfirmClear(false)), (e) => setRollError(e.message))
                  : setConfirmClear(true)
              }
            />
          )}
        </Row>
      )}

      <MapsPanel state={campaign.state} secret={campaign.secret} isGm={isGm} save={save} />
      {isGm && (
        <AiHelper
          campaignName={campaign.name}
          party={characters.map((c) => `${c.data.name}, level ${c.data.level} ${data.ancestries.find((a) => a.id === c.data.ancestryId)?.name ?? ''} ${data.classes.find((k) => k.id === c.data.classId)?.name ?? ''}`).join('; ')}
          partyTier={Math.max(1, ...characters.map((c) => tierFor(c.data.level)))}
          notes={[campaign.state.notes, campaign.secret?.notes].filter(Boolean).join('\n')}
          data={data}
          secret={campaign.secret}
          save={save}
        />
      )}
      <WikiPanel state={campaign.state} secret={campaign.secret} isGm={isGm} save={save} />

      <SessionLog sessions={(campaign.state.sessions as Session[] | undefined) ?? []} isGm={isGm} onChange={(sessions) => save({ state: { sessions } })} />

      <H2>Notes</H2>
      {isGm && notes ? (
        <>
          <Field label="Table notes (everyone sees)" multiline value={notes.notes} onChangeText={(v) => editNotes({ ...notes, notes: v })} />
          <Field label="GM-only notes" multiline value={notes.secret} onChangeText={(v) => editNotes({ ...notes, secret: v })} />
        </>
      ) : (
        <Md text={campaign.state.notes || '_No notes yet._'} />
      )}
    </Screen>
  );
}
