import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { type Srd } from '@daggerspire/core';
import { useContent } from '../../lib/content';
import { KINDS, summary } from '../../lib/compendium';
import { Card, Chip, Field, P, Row, Screen } from '../../lib/ui';

export default function Compendium() {
  const data = useContent();
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<keyof Srd>((params.kind as keyof Srd) ?? 'classes');
  const [q, setQ] = useState('');
  const [tier, setTier] = useState<number | null>(null);
  const [book, setBook] = useState<string | null>(null);
  const list = (data[kind] as any[]).filter((x) => (!q || JSON.stringify(x).toLowerCase().includes(q.toLowerCase())) && (tier === null || x.tier === tier) && (book === null || (x.homebrew ? 'Homebrew' : (x.source ?? 'Core')) === book));
  const hasTier = 'tier' in (data[kind][0] as object);

  return (
    <Screen>
      <Row style={{ flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        {KINDS.map((k) => (
          <Chip key={k.kind} label={k.label} selected={kind === k.kind} onPress={() => (setKind(k.kind), setTier(null))} />
        ))}
      </Row>
      <Field label="Search" value={q} onChangeText={setQ} placeholder="name or rules text" />
      <Row style={{ gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
        {[null, 'Core', 'Hope & Fear', 'Homebrew'].map((b) => (
          <Chip key={String(b)} label={b ?? 'All books'} selected={book === b} onPress={() => setBook(b)} />
        ))}
      </Row>
      {hasTier && (
        <Row style={{ gap: 6, marginBottom: 10 }}>
          {[null, 1, 2, 3, 4].map((t) => (
            <Chip key={String(t)} label={t ? `Tier ${t}` : 'All tiers'} selected={tier === t} onPress={() => setTier(t)} />
          ))}
        </Row>
      )}
      <P dim style={{ marginBottom: 8 }}>{list.length} entries</P>
      {list.map((x) => (
        <Card key={x.id} onPress={() => router.push(`/compendium/${kind}/${x.id}`)}>
          <P style={{ fontWeight: '700' }}>
            {x.name}
            {x.homebrew ? ' · homebrew' : x.source ? ` · ${x.source}` : ''}
          </P>
          <P dim>{summary(kind, x)}</P>
        </Card>
      ))}
      <P dim style={{ marginTop: 16, fontSize: 12 }}>
        Includes materials from the Daggerheart System Reference Document 1.0 and 2.0 (including Daggerheart: Hope & Fear content), © Critical Role, LLC, under the Darrington Press Community Gaming License.
      </P>
    </Screen>
  );
}
