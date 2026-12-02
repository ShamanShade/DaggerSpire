import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { HOMEBREW_SCHEMA, TRAITS, getPath, normalize, setPath, type Feature, type Field as SchemaField, type HomebrewCollection, type Srd } from '@daggerspire/core';
import { api, type Campaign, type Doc } from '../../lib/api';
import { refreshContent, useContent, type HomebrewData } from '../../lib/content';
import { Button, C, Card, Chip, Field, H1, H2, Md, P, Row, Screen } from '../../lib/ui';

const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
const KINDS = ['Passive', 'Action', 'Reaction'];

function options(f: Extract<SchemaField, { type: 'select' }>, data: Srd): { value: string; label: string }[] {
  if (f.options === 'domains') return data.domains.map((d) => ({ value: d.id, label: d.name }));
  if (f.options === 'classes') return data.classes.map((c) => ({ value: c.id, label: c.name }));
  if (f.options === 'traits') return TRAITS.map((t) => ({ value: t, label: cap(t) }));
  return f.options.map((o) => ({ value: o, label: o }));
}

function FeatureEditor({ value, onChange, kinds, label }: { value: Partial<Feature>; onChange: (f: Partial<Feature>) => void; kinds?: boolean; label: string }) {
  return (
    <View>
      <Field label={`${label} name`} value={value.name ?? ''} onChangeText={(name) => onChange({ ...value, name })} />
      {kinds && (
        <Row style={{ gap: 6, marginBottom: 8 }}>
          {KINDS.map((k) => (
            <Chip key={k} label={k} selected={value.kind === k} onPress={() => onChange({ ...value, kind: value.kind === k ? undefined : k })} />
          ))}
        </Row>
      )}
      <Field label={`${label} text`} multiline value={value.text ?? ''} onChangeText={(text) => onChange({ ...value, text })} />
    </View>
  );
}

export default function EditHomebrew() {
  const params = useLocalSearchParams<{ id?: string; collection?: string }>();
  const data = useContent();
  const [doc, setDoc] = useState<Doc<HomebrewData> | null>(null);
  const [collection, setCollection] = useState<HomebrewCollection | null>((params.collection as HomebrewCollection) ?? null);
  const [entry, setEntry] = useState<Record<string, any>>({});
  const [campaignId, setCampaignId] = useState<number | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    api<Campaign[]>('GET', '/api/campaigns').then(setCampaigns, () => {});
    if (params.id)
      api<Doc<HomebrewData>>('GET', `/api/docs/${params.id}`).then((d) => {
        setDoc(d);
        setCollection(d.data.collection as HomebrewCollection);
        setEntry(d.data.entry ?? {});
        setCampaignId((d.campaignId as number) ?? null);
      }, (e) => setError(e.message));
  }, [params.id]);

  const schema = collection ? HOMEBREW_SCHEMA[collection] : null;
  if (!schema) return error ? <Screen><P style={{ color: C.danger }}>{error}</P></Screen> : <ActivityIndicator style={{ flex: 1, backgroundColor: C.bg }} color={C.hope} />;

  const set = (key: string, v: unknown) => setEntry((e) => setPath(e, key, v));
  const missing = schema.fields.filter((f) => (f.type === 'text' || f.type === 'multiline') && f.required && !String(getPath(entry, f.key) ?? '').trim()).map((f) => f.label);
  const preview = normalize(collection!, entry, 'preview', data);

  const save = async () => {
    try {
      const { id: _, homebrew: __, ...clean } = normalize(collection!, entry, 'x', data);
      const body = { kind: 'homebrew', data: { collection, entry: clean }, campaignId };
      if (doc) await api('PUT', `/api/docs/${doc.id}`, body);
      else await api('POST', '/api/docs', body);
      await refreshContent();
      router.back();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: `${doc ? 'Edit' : 'New'} ${schema.label.toLowerCase()}` }} />
      <H1>
        {doc ? 'Edit' : 'New'} {schema.label.toLowerCase()}
      </H1>

      {schema.fields.map((f) => {
        const v = getPath(entry, f.key);
        if (f.type === 'text' || f.type === 'multiline')
          return <Field key={f.key} label={f.label + (f.required ? ' *' : '')} multiline={f.type === 'multiline'} placeholder={'placeholder' in f ? f.placeholder : undefined} value={v ?? ''} onChangeText={(t) => set(f.key, t)} />;
        if (f.type === 'number')
          return <Field key={f.key} label={`${f.label} (${f.min}–${f.max})`} keyboardType="number-pad" placeholder={String(f.default)} value={v == null ? '' : String(v)} onChangeText={(t) => set(f.key, t)} />;
        if (f.type === 'lines')
          return <Field key={f.key} label={f.label} multiline value={Array.isArray(v) ? v.join('\n') : (v ?? '')} onChangeText={(t) => set(f.key, t)} />;
        if (f.type === 'select')
          return (
            <View key={f.key} style={{ marginBottom: 12 }}>
              <P dim>{f.label}</P>
              <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {f.optional && <Chip label="None" selected={!v} onPress={() => set(f.key, null)} />}
                {options(f, data).map((o) => (
                  <Chip key={o.value} label={o.label} selected={(v ?? getPath(preview, f.key)) === o.value} onPress={() => set(f.key, o.value)} />
                ))}
              </Row>
            </View>
          );
        if (f.type === 'feature')
          return (
            <Card key={f.key}>
              <H2>{f.label}</H2>
              <FeatureEditor label="Feature" value={v ?? {}} onChange={(x) => set(f.key, x)} />
            </Card>
          );
        if (f.type !== 'features') return null;
        const list: Partial<Feature>[] = Array.isArray(v) ? v : [];
        const shown = list.length >= f.min ? list : [...list, ...Array.from({ length: f.min - list.length }, () => ({}))];
        return (
          <Card key={f.key}>
            <H2>{f.label}</H2>
            {shown.map((x, i) => (
              <View key={i} style={{ marginBottom: 8 }}>
                <FeatureEditor label={`Feature ${i + 1}`} kinds={f.kinds} value={x} onChange={(nx) => set(f.key, shown.map((y, j) => (j === i ? nx : y)))} />
                {shown.length > f.min && <Button small kind="ghost" title="Remove feature" onPress={() => set(f.key, shown.filter((_, j) => j !== i))} />}
              </View>
            ))}
            {shown.length < f.max && <Button small kind="ghost" title="Add feature" onPress={() => set(f.key, [...shown, {}])} />}
          </Card>
        );
      })}

      <H2>Share</H2>
      <P dim>Shared entries can be used by everyone in that campaign.</P>
      <Row style={{ gap: 6, flexWrap: 'wrap', marginVertical: 6 }}>
        <Chip label="Only me" selected={!campaignId} onPress={() => setCampaignId(null)} />
        {campaigns.map((c) => (
          <Chip key={c.id} label={c.name} selected={campaignId === c.id} onPress={() => setCampaignId(c.id)} />
        ))}
      </Row>

      <H2>Preview</H2>
      <Card>
        <P style={{ fontWeight: '700' }}>{preview.name}</P>
        <Md text={preview.body ?? preview.text ?? (preview.feature ? `**_${preview.feature.name}:_** ${preview.feature.text}` : preview.description ?? '')} />
      </Card>

      {missing.length > 0 && <P style={{ color: C.dim }}>Still needed: {missing.join(', ')}</P>}
      {!!error && <P style={{ color: C.danger }}>{error}</P>}
      <Row style={{ gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        <Button title="Save" disabled={missing.length > 0} onPress={save} />
        {doc && (
          <Button
            kind="danger"
            title={confirmDelete ? 'Tap again to delete' : 'Delete'}
            onPress={() =>
              confirmDelete
                ? api('DELETE', `/api/docs/${doc.id}`).then(() => (refreshContent(), router.back()), (e) => setError(e.message))
                : setConfirmDelete(true)
            }
          />
        )}
      </Row>
    </Screen>
  );
}
