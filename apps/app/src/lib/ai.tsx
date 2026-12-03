import { useState } from 'react';
import { View } from 'react-native';
import type { Srd } from '@daggerspire/core';
import { api, LOCAL } from './api';
import type { WikiEntry } from './gmTools';
import { Button, C, Card, Chip, Field, H2, Md, P, Row } from './ui';

type Save = (body: { state?: Record<string, unknown>; secret?: Record<string, unknown> }) => void;

/** What the GM can ask for. `wiki` is where a result is filed in the campaign wiki. */
const TEMPLATES = [
  { id: 'npc', label: 'NPC', wiki: 'NPC', ask: 'Create one memorable NPC: name, look, voice and mannerisms, what they want, what they hide, and how they could help or hinder the party.' },
  { id: 'location', label: 'Location', wiki: 'Location', ask: 'Describe one location: first impression (sights, sounds, smells), 3 notable features, who or what is found there, and a secret.' },
  { id: 'faction', label: 'Faction', wiki: 'Faction', ask: 'Create a faction: goal, leader, methods, resources, a rival, and how the party might cross paths with it.' },
  { id: 'hooks', label: 'Plot hooks', wiki: 'Lore', ask: 'Give 5 short plot hooks that pull this party into adventure, each with a twist.' },
  { id: 'session', label: 'Session plan', wiki: 'Lore', ask: 'Plan the next session: a strong opening scene, 3 scenes or locations with goals and complications, one combat built from the adversaries listed, one social scene, and a cliffhanger. Use Daggerheart terms (Hope, Fear, countdowns, spotlight).' },
  { id: 'encounter', label: 'Encounter idea', wiki: 'Lore', ask: 'Design one combat encounter using ONLY adversaries from the list given: which adversaries and how many, the battlefield, what they want, how they fight (when to spend Fear), and a countdown or twist.' },
  { id: 'loot', label: 'Loot', wiki: 'Item', ask: 'Create 3 interesting loot items suitable for the party tier: name, description, and a short Daggerheart-style mechanical effect.' },
  { id: 'names', label: 'Names', wiki: 'Lore', ask: 'Give 10 people names, 5 tavern or shop names, and 5 place names that fit the campaign.' },
] as const;

export function AiHelper({ campaignName, party, partyTier, notes, data, secret, save }: { campaignName: string; party: string; partyTier: number; notes: string; data: Srd; secret?: Record<string, unknown>; save: Save }) {
  const [tpl, setTpl] = useState<(typeof TEMPLATES)[number]>(TEMPLATES[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  if (LOCAL) return null; // solo mode is offline

  const ask = async () => {
    setBusy(true);
    setError('');
    setResult('');
    setSaved(false);
    const adversaries = data.adversaries.filter((a) => a.tier === partyTier).map((a) => `${a.name} (${a.type})`).join(', ');
    const prompt = [
      `You are helping a Game Master prepare a Daggerheart campaign called "${campaignName}".`,
      `Party: ${party || 'not created yet'} (tier ${partyTier}).`,
      notes ? `Campaign notes: ${notes.slice(0, 3000)}` : '',
      tpl.id === 'encounter' || tpl.id === 'session' ? `Adversaries available at this tier: ${adversaries}.` : '',
      `Task: ${tpl.ask}`,
      details.trim() ? `GM's request: ${details.trim().slice(0, 2000)}` : '',
      'Write in Markdown with short headings and bullet points. Be concrete and evocative; keep it under 400 words.',
    ]
      .filter(Boolean)
      .join('\n\n');
    try {
      setResult((await api<{ text: string }>('POST', '/api/ai', { prompt })).text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const toWiki = () => {
    const name = result.match(/^#+\s*(.+)$/m)?.[1]?.replace(/[*_]/g, '').trim() || `${tpl.label}${details ? `: ${details.slice(0, 40)}` : ''}`;
    const entry: WikiEntry = { key: Math.random().toString(36).slice(2, 10), kind: tpl.wiki, name: name.slice(0, 100), text: result.slice(0, 8000) };
    save({ secret: { wiki: [...((secret?.wiki as WikiEntry[] | undefined) ?? []), entry] } });
    setSaved(true);
  };

  return (
    <Card>
      <H2>AI helper</H2>
      <P dim>Ideas for your campaign. Results are GM-only until you save them to the wiki and reveal them.</P>
      <Row style={{ gap: 6, flexWrap: 'wrap', marginVertical: 6 }}>
        {TEMPLATES.map((t) => (
          <Chip key={t.id} label={t.label} selected={tpl.id === t.id} onPress={() => setTpl(t)} />
        ))}
      </Row>
      <Field label="Details (optional)" multiline value={details} onChangeText={setDetails} placeholder="A smuggler who owes the party a favor, swampy port town" />
      <View style={{ alignSelf: 'flex-start' }}>
        <Button small title={busy ? 'Thinking…' : `Generate ${tpl.label.toLowerCase()}`} disabled={busy} onPress={ask} />
      </View>
      {!!error && <P style={{ color: C.danger, marginTop: 8 }}>{error}</P>}
      {!!result && (
        <Card style={{ marginTop: 8 }}>
          <Md text={result} />
          <Row style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <Button small title={saved ? 'Saved to wiki (GM only)' : 'Save to wiki'} disabled={saved} onPress={toWiki} />
            <Button small kind="ghost" title="Try again" disabled={busy} onPress={ask} />
          </Row>
        </Card>
      )}
    </Card>
  );
}
