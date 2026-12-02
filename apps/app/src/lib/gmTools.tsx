import { useState } from 'react';
import { View } from 'react-native';
import { FEAR_SPENDS, SCENE_FEAR, restFear, type Encounter, type RestKind } from '@daggerspire/core';
import type { CampaignState, Doc } from './api';
import { Button, C, Card, Chip, Collapsible, Field, H2, Md, P, Row } from './ui';

type Save = (body: { state?: Record<string, unknown>; secret?: Record<string, unknown> }) => void;
const key = () => Math.random().toString(36).slice(2, 10);

// ---------------------------------------------------------------- Fear

export type FearLogEntry = { what: string; at: number };
export function FearPanel({ state, isGm, save }: { state: CampaignState; isGm: boolean; save: Save }) {
  const fear = state.fear ?? 0;
  const log = (state.fearLog as FearLogEntry[] | undefined) ?? [];
  const spend = (what: string) => save({ state: { fear: Math.max(0, fear - 1), fearLog: [{ what, at: Date.now() }, ...log].slice(0, 20) } });
  if (!isGm) return log.length ? <P dim>Last Fear spent: {log[0].what}</P> : null;
  return (
    <Collapsible title={`Spend Fear (${fear} available)`}>
      <Row style={{ gap: 6, flexWrap: 'wrap' }}>
        {FEAR_SPENDS.map((w) => (
          <Chip key={w} label={w} onPress={() => fear > 0 && spend(w)} />
        ))}
      </Row>
      {fear === 0 && <P dim>No Fear to spend.</P>}
      {log.slice(0, 5).map((l) => (
        <P key={l.at} dim>
          −1 Fear: {l.what}
        </P>
      ))}
      <P dim style={{ marginTop: 8 }}>How much Fear a scene usually spends:</P>
      {SCENE_FEAR.map((s) => (
        <P key={s.label} dim>
          {s.label}: {s.fear}
        </P>
      ))}
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Spotlight (SRD optional Spotlight Tracker)

export type Spotlight = { current: number | 'gm' | null; tokens: Record<string, number>; perRound: number };
export function SpotlightPanel({ state, isGm, save, characters }: { state: CampaignState; isGm: boolean; save: Save; characters: Doc[] }) {
  const sp = (state.spotlight as Spotlight | undefined) ?? { current: null, tokens: {}, perRound: 3 };
  const left = (id: number) => sp.tokens[id] ?? sp.perRound;
  const set = (patch: Partial<Spotlight>) => save({ state: { spotlight: { ...sp, ...patch } } });
  const give = (id: number) => left(id) > 0 && set({ current: id, tokens: { ...sp.tokens, [id]: left(id) - 1 } });
  const allSpent = characters.length > 0 && characters.every((c) => left(c.id) === 0);
  const who = sp.current === 'gm' ? 'the GM' : characters.find((c) => c.id === sp.current)?.data.name;
  return (
    <Card>
      <H2>Spotlight</H2>
      <P>{who ? `Spotlight on ${who}` : 'Nobody has the spotlight yet.'}</P>
      <Row style={{ gap: 6, flexWrap: 'wrap', marginVertical: 6 }}>
        {characters.map((c) => (
          <Chip key={c.id} label={`${c.data.name || 'Unnamed'} · ${'●'.repeat(left(c.id))}${'○'.repeat(Math.max(0, sp.perRound - left(c.id)))}`} selected={sp.current === c.id} onPress={() => isGm && give(c.id)} />
        ))}
        {isGm && <Chip label="GM move" selected={sp.current === 'gm'} onPress={() => set({ current: 'gm' })} />}
      </Row>
      {isGm && (
        <>
          <P dim>Tap a character to give them the spotlight (uses one of their {sp.perRound} tokens). When everyone is out, refill.</P>
          <Row style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
            <Button small kind={allSpent ? 'primary' : 'ghost'} title="Refill tokens" onPress={() => set({ tokens: {} })} />
            {[2, 3, 4].map((n) => (
              <Chip key={n} label={`${n} per round`} selected={sp.perRound === n} onPress={() => set({ perRound: n, tokens: {} })} />
            ))}
          </Row>
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Rests (GM side)

export function GmRestPanel({ state, save, pcs, encounter, onEncounter }: { state: CampaignState; save: Save; pcs: number; encounter: Encounter; onEncounter: (e: Encounter) => void }) {
  const [last, setLast] = useState('');
  const shortInRow = (state.shortRestsInRow as number | undefined) ?? 0;
  const call = (kind: RestKind) => {
    const gain = restFear(kind, pcs);
    const fear = Math.min(12, (state.fear ?? 0) + gain);
    save({ state: { fear, rest: { kind, at: Date.now() }, shortRestsInRow: kind === 'short' ? shortInRow + 1 : 0 } });
    setLast(`${kind === 'short' ? 'Short' : 'Long'} rest called: you gain ${gain} Fear (now ${fear}). Players choose their downtime moves on their sheets.`);
  };
  return (
    <Card>
      <H2>Rest</H2>
      <P dim>Short rest: you gain 1d4 Fear. Long rest: 1d4 + {pcs} (party size) Fear, and you can advance a long-term countdown.</P>
      <Row style={{ gap: 8, flexWrap: 'wrap', marginVertical: 6 }}>
        <Button small title="Call short rest" disabled={shortInRow >= 3} onPress={() => call('short')} />
        <Button small kind="ghost" title="Call long rest" onPress={() => call('long')} />
      </Row>
      {shortInRow >= 3 && <P dim>Three short rests in a row: the next rest must be a long rest.</P>}
      {!!last && <P>{last}</P>}
      {state.rest?.kind === 'long' && encounter.countdowns.length > 0 && (
        <>
          <P dim>Advance a long-term countdown:</P>
          <Row style={{ gap: 6, flexWrap: 'wrap' }}>
            {encounter.countdowns.map((c) => (
              <Chip key={c.key} label={`${c.name} (${c.value})`} onPress={() => onEncounter({ ...encounter, countdowns: encounter.countdowns.map((x) => (x === c ? { ...x, value: Math.max(0, x.value - 1) } : x)) })} />
            ))}
          </Row>
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Campaign wiki & handouts

export type WikiEntry = { key: string; kind: string; name: string; text: string };
const KINDS = ['NPC', 'Location', 'Faction', 'Item', 'Lore'];

/** GM-only entries live in the GM's secret state; revealing one moves it into the shared state players can read. */
export function WikiPanel({ state, secret, isGm, save }: { state: CampaignState; secret?: Record<string, unknown>; isGm: boolean; save: Save }) {
  const shown = (state.wiki as WikiEntry[] | undefined) ?? [];
  const hidden = (secret?.wiki as WikiEntry[] | undefined) ?? [];
  const [draft, setDraft] = useState<WikiEntry | null>(null);
  const [filter, setFilter] = useState<string | null>(null);

  const saveDraft = () => {
    if (!draft) return;
    const e = { ...draft, name: draft.name.trim().slice(0, 100), text: draft.text.slice(0, 8000) };
    const inShown = shown.some((x) => x.key === e.key);
    if (inShown) save({ state: { wiki: shown.map((x) => (x.key === e.key ? e : x)) } });
    else save({ secret: { wiki: [...hidden.filter((x) => x.key !== e.key), e] } });
    setDraft(null);
  };
  const reveal = (e: WikiEntry) => save({ state: { wiki: [...shown, e] }, secret: { wiki: hidden.filter((x) => x.key !== e.key) } });
  const hide = (e: WikiEntry) => save({ state: { wiki: shown.filter((x) => x.key !== e.key) }, secret: { wiki: [...hidden, e] } });
  const remove = (e: WikiEntry) => save({ state: { wiki: shown.filter((x) => x.key !== e.key) }, secret: { wiki: hidden.filter((x) => x.key !== e.key) } });

  const entry = (e: WikiEntry, isShown: boolean) =>
    (!filter || e.kind === filter) && (
      <Collapsible key={e.key} title={`${e.name} · ${e.kind}${isGm ? (isShown ? ' · revealed' : ' · GM only') : ''}`}>
        <Md text={e.text || '_No details yet._'} />
        {isGm && (
          <Row style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <Button small kind="ghost" title="Edit" onPress={() => setDraft(e)} />
            {isShown ? <Button small kind="ghost" title="Hide from players" onPress={() => hide(e)} /> : <Button small title="Reveal to players" onPress={() => reveal(e)} />}
            <Button small kind="danger" title="Delete" onPress={() => remove(e)} />
          </Row>
        )}
      </Collapsible>
    );

  return (
    <View>
      <H2>{isGm ? 'Campaign wiki' : 'Handouts'}</H2>
      <Row style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        {[null, ...KINDS].map((k) => (
          <Chip key={String(k)} label={k ?? 'All'} selected={filter === k} onPress={() => setFilter(k)} />
        ))}
      </Row>
      {shown.length + (isGm ? hidden.length : 0) === 0 && <P dim>{isGm ? 'Add NPCs, places, factions, items and lore. Reveal them when the party finds out.' : 'Nothing revealed yet.'}</P>}
      {shown.map((e) => entry(e, true))}
      {isGm && hidden.map((e) => entry(e, false))}
      {isGm &&
        (draft ? (
          <Card>
            <Row style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              {KINDS.map((k) => (
                <Chip key={k} label={k} selected={draft.kind === k} onPress={() => setDraft({ ...draft, kind: k })} />
              ))}
            </Row>
            <Field label="Name" value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} />
            <Field label="Details (markdown: **bold**, _italic_, - lists)" multiline value={draft.text} onChangeText={(text) => setDraft({ ...draft, text })} />
            <Row style={{ gap: 8 }}>
              <Button small title="Save" disabled={!draft.name.trim()} onPress={saveDraft} />
              <Button small kind="ghost" title="Cancel" onPress={() => setDraft(null)} />
            </Row>
          </Card>
        ) : (
          <View style={{ alignSelf: 'flex-start' }}>
            <Button small title="New entry" onPress={() => setDraft({ key: key(), kind: 'NPC', name: '', text: '' })} />
          </View>
        ))}
    </View>
  );
}

