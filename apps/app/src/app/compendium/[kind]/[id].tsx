import { Stack, useLocalSearchParams } from 'expo-router';
import { type Srd } from '@daggerspire/core';
import { useContent } from '../../../lib/content';
import { Card, H1, Md, P, Screen } from '../../../lib/ui';
import { summary } from '../../../lib/compendium';

/** Markdown for an entry: prefer the original SRD body, else rebuild from fields. */
function toMd(kind: keyof Srd, x: any): string {
  if (x.body) return x.body;
  if (x.text) return x.text;
  if (kind === 'weapons' || kind === 'armor') return x.feature ? `**_${x.feature.name}:_** ${x.feature.text}` : '_No feature._';
  return x.description ?? '';
}

export default function Entry() {
  const data = useContent();
  const { kind, id } = useLocalSearchParams<{ kind: keyof Srd; id: string }>();
  const x = (data[kind] as any[] | undefined)?.find((e) => e.id === id);
  if (!x) return <Screen><P>Not found.</P></Screen>;
  return (
    <Screen>
      <Stack.Screen options={{ title: x.name }} />
      <H1>{x.name}</H1>
      <P dim style={{ marginBottom: 12 }}>{summary(kind, x)}</P>
      <Card>
        <Md text={toMd(kind, x)} />
      </Card>
    </Screen>
  );
}
