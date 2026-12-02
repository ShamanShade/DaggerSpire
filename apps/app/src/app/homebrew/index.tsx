import { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { HOMEBREW_SCHEMA, type HomebrewCollection } from '@daggerspire/core';
import { api, type Campaign, type Doc } from '../../lib/api';
import type { HomebrewData } from '../../lib/content';
import { C, Card, Chip, H1, H2, P, Row, Screen } from '../../lib/ui';

export default function Homebrew() {
  const [docs, setDocs] = useState<Doc<HomebrewData>[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [error, setError] = useState('');

  useFocusEffect(
    useCallback(() => {
      api<Doc<any>[]>('GET', '/api/docs').then((d) => setDocs(d.filter((x) => x.kind === 'homebrew')), (e) => setError(e.message));
      api<Campaign[]>('GET', '/api/campaigns').then(setCampaigns, () => {});
    }, []),
  );

  return (
    <Screen>
      <H1>Homebrew</H1>
      <P dim>Make your own content. It shows up in the builder, level-up, encounters and compendium. Share an entry into a campaign so your table can use it too.</P>
      {!!error && <P style={{ color: C.danger }}>{error}</P>}

      <H2>Create</H2>
      <Row style={{ gap: 6, flexWrap: 'wrap' }}>
        {(Object.entries(HOMEBREW_SCHEMA) as [HomebrewCollection, { label: string }][]).map(([col, { label }]) => (
          <Chip key={col} label={`+ ${label}`} onPress={() => router.push(`/homebrew/edit?collection=${col}`)} />
        ))}
      </Row>

      <H2>Your homebrew</H2>
      {docs.length === 0 && <P dim>Nothing yet.</P>}
      {docs.map((d) => (
        <Card key={d.id} onPress={() => router.push(`/homebrew/edit?id=${d.id}`)}>
          <P style={{ fontWeight: '700' }}>{String(d.data.entry?.name ?? 'Unnamed')}</P>
          <P dim>
            {HOMEBREW_SCHEMA[d.data.collection as HomebrewCollection]?.label ?? d.data.collection}
            {d.campaignId ? ` · shared with ${campaigns.find((c) => c.id === d.campaignId)?.name ?? 'a campaign'}` : ' · only you'}
          </P>
        </Card>
      ))}
    </Screen>
  );
}
