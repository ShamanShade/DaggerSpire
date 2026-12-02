import { useCallback, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useContent } from '../lib/content';
import { api, LOCAL, NO_LOGIN, type Campaign, type Doc } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, C, Card, Field, H1, H2, P, Row, Screen } from '../lib/ui';

const nameOf = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? '';

export default function Home() {
  const { user, ready, signOut } = useAuth();
  const data = useContent();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [newName, setNewName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    if (!user) return;
    api<Campaign[]>('GET', '/api/campaigns').then(setCampaigns, (e) => setError(e.message));
    api<Doc[]>('GET', '/api/docs').then((d) => setDocs(d.filter((x) => x.kind === 'character')), (e) => setError(e.message));
  }, [user]);
  useFocusEffect(load);

  if (!ready) return <ActivityIndicator style={{ flex: 1, backgroundColor: C.bg }} color={C.hope} />;
  if (!user) return <Redirect href="/login" />;

  const act = (p: Promise<Campaign>) =>
    p.then((c) => router.push(`/campaign/${c.id}`), (e) => setError(e.message)).finally(() => (setNewName(''), setCode('')));

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <H1>Hi, {user.name}</H1>
        {!NO_LOGIN && <Button small kind="ghost" title="Sign out" onPress={signOut} />}
      </Row>
      {!!error && <P style={{ color: C.danger }}>{error}</P>}

      <H2>Campaigns</H2>
      {campaigns.map((c) => (
        <Card key={c.id} onPress={() => router.push(`/campaign/${c.id}`)}>
          <P style={{ fontWeight: '700' }}>{c.name}</P>
          <P dim>{c.role !== 'gm' ? 'Player' : LOCAL ? "You're the GM" : `You're the GM · code ${c.joinCode}`}</P>
        </Card>
      ))}
      <Card>
        <Field label="New campaign" placeholder="The Witherwild" value={newName} onChangeText={setNewName} />
        <Button title="Create campaign (you GM)" disabled={!newName.trim()} onPress={() => act(api('POST', '/api/campaigns', { name: newName }))} />
        {LOCAL ? (
          <P dim style={{ marginTop: 10 }}>Solo mode: everything is saved in this browser. Joining friends' tables needs the online server.</P>
        ) : (
          <>
            <P dim style={{ marginVertical: 10, textAlign: 'center' }}>or</P>
            <Field label="Join with a code" placeholder="ABC234" value={code} onChangeText={setCode} autoCapitalize="characters" />
            <Button kind="ghost" title="Join campaign" disabled={!code.trim()} onPress={() => act(api('POST', '/api/campaigns/join', { code }))} />
          </>
        )}
      </Card>

      <H2>Characters</H2>
      {docs.map((d) => (
        <Card key={d.id} onPress={() => router.push(`/character/${d.id}`)}>
          <P style={{ fontWeight: '700' }}>{d.data.name || 'Unnamed'}</P>
          <P dim>
            Level {d.data.level} {nameOf(data.ancestries, d.data.ancestryId)} {nameOf(data.classes, d.data.classId)}
            {d.campaignId ? ` · ${campaigns.find((c) => c.id === d.campaignId)?.name ?? 'in a campaign'}` : ''}
          </P>
        </Card>
      ))}
      <Row style={{ gap: 10, flexWrap: 'wrap' }}>
        <Button title="Build a character" onPress={() => router.push('/character/new')} />
        <Button kind="ghost" title="Compendium" onPress={() => router.push('/compendium')} />
        <Button kind="ghost" title="Homebrew" onPress={() => router.push('/homebrew')} />
      </Row>
    </Screen>
  );
}
