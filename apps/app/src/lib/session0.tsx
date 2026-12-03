import { useRef, useState } from 'react';
import { View } from 'react-native';
import {
  blankSessionZero,
  FRAMES,
  fromFrame,
  isShown,
  S0_SECTIONS,
  SAFETY_TOOLS,
  sessionZeroForPlayers,
  tableSafety,
  type Character,
  type SessionZero,
  type SessionZeroAnswers,
  type Srd,
} from '@daggerspire/core';
import { api, LOCAL, useFlushOnLeave, type Doc } from './api';
import { Button, C, Card, Chip, Collapsible, Field, H2, Md, P, Row } from './ui';

type Save = (body: { state?: Record<string, unknown>; secret?: Record<string, unknown> }) => void;
const list = (text: string) => text.split(/\n|,/).map((x) => x.trim()).filter(Boolean);
const blankAnswers = (): SessionZeroAnswers => ({ answers: {}, lines: [], veils: [], concept: '', ready: false });

/** Session zero: the GM builds the campaign pitch, safety tools and questions; players answer before play. */
export function SessionZeroPanel(props: {
  campaignId: number;
  campaignName: string;
  isGm: boolean;
  userId?: number | string;
  state: Record<string, any>;
  secret?: Record<string, any>;
  save: Save;
  docs: Doc<any>[];
  characters: Doc<Character>[];
  data: Srd;
}) {
  const { isGm, state } = props;
  const answerDocs = props.docs.filter((d) => d.kind === 'session0') as Doc<SessionZeroAnswers>[];
  const published = state.session0 as SessionZero | undefined;
  if (!isGm && !published) return null;
  return (
    <Collapsible title={isGm ? 'Session 0 maker' : `Session 0${published?.name ? `: ${published.name}` : ''}`} initiallyOpen={!isGm && !answerDocs.some((d) => String(d.ownerId) === String(props.userId))}>
      {isGm ? <GmSessionZero {...props} answerDocs={answerDocs} /> : <PlayerSessionZero {...props} s0={published!} answerDocs={answerDocs} />}
    </Collapsible>
  );
}

function Safety({ s0, answerDocs }: { s0: SessionZero; answerDocs: Doc<SessionZeroAnswers>[] }) {
  const t = tableSafety(s0, answerDocs.map((d) => d.data));
  return (
    <>
      <P style={{ fontWeight: '700', marginTop: 8 }}>Safety tools</P>
      <P dim>{s0.tools.join(' · ') || 'None chosen'}. Anyone can pause or change a scene at any time, out of character, no questions asked.</P>
      <P style={{ fontWeight: '700', marginTop: 6 }}>Lines (never in the game)</P>
      <P dim>{t.lines.join(' · ') || 'None yet'}</P>
      <P style={{ fontWeight: '700', marginTop: 6 }}>Veils (happen off-screen)</P>
      <P dim>{t.veils.join(' · ') || 'None yet'}</P>
    </>
  );
}

function GmSessionZero({ campaignName, secret, save, characters, data, answerDocs, docs }: Parameters<typeof SessionZeroPanel>[0] & { answerDocs: Doc<SessionZeroAnswers>[] }) {
  const s0 = (secret?.session0 as SessionZero | undefined) ?? blankSessionZero(campaignName);
  const [confirm, setConfirm] = useState('');
  const [newQ, setNewQ] = useState('');
  const [idea, setIdea] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Text fields for lines/veils keep what's typed (commas included) and are parsed on save.
  const [safetyText, setSafetyText] = useState({ lines: s0.lines.join(', '), veils: s0.veils.join(', ') });

  // Once published, every edit also updates the players' copy (GM-only sections stripped).
  const update = (next: SessionZero) => save({ secret: { session0: next }, ...(next.published ? { state: { session0: sessionZeroForPlayers(next) } } : {}) });
  const start = (key: string) => {
    if (confirm !== key && (s0.name !== campaignName || Object.keys(s0.sections).length)) return setConfirm(key);
    setConfirm('');
    const next = key === 'blank' ? blankSessionZero(campaignName) : fromFrame(key);
    update({ ...next, published: s0.published });
    setSafetyText({ lines: '', veils: '' });
  };
  const connectionQs = () => {
    const qs = characters.flatMap((c) => {
      const cls = data.classes.find((k) => k.id === c.data.classId);
      return cls?.connections[0] ? [`${c.data.name || cls.name} asks: ${cls.connections[0]}`] : [];
    });
    update({ ...s0, questions: [...new Set([...s0.questions, ...qs])] });
  };
  const draft = async () => {
    setBusy(true);
    setError('');
    const keys = ['pitch', 'tone', 'themes', 'touchstones', 'background', 'playerPrinciples', 'distinctions', 'inciting', 'expectations'];
    const prompt = [
      `You are helping a Game Master prepare session zero for a Daggerheart campaign called "${campaignName}".`,
      idea.trim() ? `The GM's idea: ${idea.trim().slice(0, 2000)}` : 'Invent an original fantasy premise.',
      Object.keys(s0.sections).length ? `Already written (keep consistent): ${JSON.stringify(s0.sections).slice(0, 4000)}` : '',
      `Write a campaign frame like the Daggerheart SRD's. Reply with ONLY a JSON object with these string keys: ${keys.join(', ')}, plus "questions": an array of 4 session zero questions for players.`,
      'pitch: 1 paragraph read aloud to players. tone and themes: comma-separated words. touchstones: 3-4 books/films/games. background, playerPrinciples, distinctions: short Markdown with #### headings. inciting: how the first session starts. expectations: table expectations to discuss (schedule, PvP, character death).',
    ]
      .filter(Boolean)
      .join('\n\n');
    try {
      const { text } = await api<{ text: string }>('POST', '/api/ai', { prompt });
      const out = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? 'null');
      if (!out || typeof out !== 'object') throw new Error('The AI reply was not in the expected format. Try again.');
      const sections = { ...s0.sections };
      for (const k of keys) if (!sections[k as keyof typeof sections]?.trim() && typeof out[k] === 'string') (sections as any)[k] = out[k].slice(0, 8000);
      const questions = Array.isArray(out.questions) ? out.questions.filter((q: unknown) => typeof q === 'string').slice(0, 8) : [];
      update({ ...s0, sections, questions: [...new Set([...s0.questions, ...questions])] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const players = answerDocs;
  return (
    <View>
      <P dim>Build the pitch, safety tools and questions for your first session. Publish it and players can read the pitch, answer questions and add lines & veils.</P>
      <P style={{ fontWeight: '700', marginTop: 8 }}>Start from</P>
      <Row style={{ gap: 6, flexWrap: 'wrap' }}>
        <Chip label={confirm === 'blank' ? 'Tap again: start blank' : 'Blank'} onPress={() => start('blank')} />
        {FRAMES.map((f) => (
          <Chip key={f.id} label={confirm === f.id ? `Tap again: replace with ${f.name}` : `${f.name} (SRD frame)`} onPress={() => start(f.id)} />
        ))}
      </Row>
      {!!confirm && <P dim>This replaces what you have written.</P>}

      {!LOCAL && (
        <Card style={{ marginTop: 8 }}>
          <P style={{ fontWeight: '700' }}>Draft with AI</P>
          <Field label="Your idea (optional)" multiline value={idea} onChangeText={setIdea} placeholder="Sky pirates hunting a fallen star; hopeful but dangerous" />
          <View style={{ alignSelf: 'flex-start' }}>
            <Button small title={busy ? 'Writing…' : 'Fill blank sections'} disabled={busy} onPress={draft} />
          </View>
          {!!error && <P style={{ color: C.danger }}>{error}</P>}
        </Card>
      )}

      <Field label="Campaign name" value={s0.name} onChangeText={(name) => update({ ...s0, name })} />
      <Field label="Tagline" value={s0.tagline} onChangeText={(tagline) => update({ ...s0, tagline })} placeholder="One sentence that sells the campaign" />
      {S0_SECTIONS.map((sec) => {
        const shown = isShown(s0, sec.key);
        return (
          <View key={sec.key}>
            <Field label={sec.label} multiline placeholder={sec.help} value={s0.sections[sec.key] ?? ''} onChangeText={(v) => update({ ...s0, sections: { ...s0.sections, [sec.key]: v } })} />
            <View style={{ marginTop: -8, marginBottom: 10, alignSelf: 'flex-start' }}>
              <Chip label={shown ? 'Players see this' : 'GM only'} selected={shown} onPress={() => update({ ...s0, shown: { ...s0.shown, [sec.key]: !shown } })} />
            </View>
          </View>
        );
      })}

      <H2>Questions for players</H2>
      {s0.questions.map((q, i) => (
        <Row key={i} style={{ gap: 8, alignItems: 'center', marginBottom: 4 }}>
          <View style={{ flex: 1 }}>
            <P>{q}</P>
          </View>
          <Button small kind="ghost" title="Remove" onPress={() => update({ ...s0, questions: s0.questions.filter((_, j) => j !== i) })} />
        </Row>
      ))}
      <Field label="Add a question" value={newQ} onChangeText={setNewQ} placeholder="What does your character fear most about the road ahead?" />
      <Row style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <Button small title="Add question" disabled={!newQ.trim()} onPress={() => (update({ ...s0, questions: [...s0.questions, newQ.trim()] }), setNewQ(''))} />
        {characters.length > 0 && <Button small kind="ghost" title="Add class connection questions" onPress={connectionQs} />}
      </Row>

      <H2>Safety</H2>
      <Row style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        {SAFETY_TOOLS.map((t) => (
          <Chip key={t} label={t} selected={s0.tools.includes(t)} onPress={() => update({ ...s0, tools: s0.tools.includes(t) ? s0.tools.filter((x) => x !== t) : [...s0.tools, t] })} />
        ))}
      </Row>
      <Field label="Your lines (never in the game), comma separated" multiline value={safetyText.lines} onChangeText={(v) => (setSafetyText({ ...safetyText, lines: v }), update({ ...s0, lines: list(v) }))} />
      <Field label="Your veils (off-screen only), comma separated" multiline value={safetyText.veils} onChangeText={(v) => (setSafetyText({ ...safetyText, veils: v }), update({ ...s0, veils: list(v) }))} />

      <Row style={{ gap: 8, flexWrap: 'wrap', marginVertical: 8 }}>
        {s0.published ? (
          <Button small kind="ghost" title="Unpublish (hide from players)" onPress={() => save({ secret: { session0: { ...s0, published: false } }, state: { session0: null } })} />
        ) : (
          <Button small title="Publish to players" onPress={() => update({ ...s0, published: true })} />
        )}
      </Row>
      {s0.published && <P dim>Published. Your edits update the players' copy as you type; sections marked GM only stay hidden.</P>}

      <H2>Player answers</H2>
      {players.length === 0 && <P dim>No answers yet.</P>}
      {players.map((d) => (
        <Card key={d.id}>
          <P style={{ fontWeight: '700' }}>
            {d.data.concept || 'No concept yet'} {d.data.ready ? '· ready ✓' : '· still working'}
          </P>
          {s0.questions.map((q) => (d.data.answers?.[q] ? <P key={q} dim>{`${q} — ${d.data.answers[q]}`}</P> : null))}
        </Card>
      ))}
      <Safety s0={s0} answerDocs={answerDocs} />
    </View>
  );
}

function PlayerSessionZero({ campaignId, userId, s0, answerDocs }: Parameters<typeof SessionZeroPanel>[0] & { s0: SessionZero; answerDocs: Doc<SessionZeroAnswers>[] }) {
  const mine = answerDocs.find((d) => String(d.ownerId) === String(userId));
  const [draft, setDraft] = useState<SessionZeroAnswers>(() => ({ ...blankAnswers(), ...mine?.data }));
  const [safetyText, setSafetyText] = useState({ lines: draft.lines.join(', '), veils: draft.veils.join(', ') });
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<SessionZeroAnswers | null>(null);
  const creating = useRef<Promise<Doc<SessionZeroAnswers>> | null>(null);
  const docId = useRef(mine?.id);
  docId.current ??= mine?.id;

  const send = async (data: SessionZeroAnswers, keepalive = false) => {
    try {
      if (docId.current) await api('PUT', `/api/docs/${docId.current}`, { data }, { keepalive });
      else {
        // The first edit creates the doc; edits made meanwhile wait for it, then save.
        creating.current ??= api<Doc<SessionZeroAnswers>>('POST', '/api/docs', { kind: 'session0', campaignId, data });
        const d = await creating.current;
        if (!docId.current) {
          docId.current = d.id;
          if (data !== d.data) await api('PUT', `/api/docs/${d.id}`, { data });
        }
      }
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const flush = (keepalive = false) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (pending.current) send(pending.current, keepalive);
    pending.current = null;
  };
  useFlushOnLeave(() => flush(true));
  const edit = (next: SessionZeroAnswers) => {
    setDraft(next);
    pending.current = next;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), 600);
  };

  return (
    <View>
      {!!s0.tagline && <P style={{ fontStyle: 'italic' }}>{s0.tagline}</P>}
      {S0_SECTIONS.filter((sec) => s0.sections[sec.key]).map((sec) => (
        <View key={sec.key}>
          <P style={{ fontWeight: '700', marginTop: 8, color: C.hope }}>{sec.label}</P>
          <Md text={s0.sections[sec.key]!} />
        </View>
      ))}
      <Safety s0={s0} answerDocs={answerDocs} />

      <H2>Your answers</H2>
      <Field label="Character concept" value={draft.concept} onChangeText={(concept) => edit({ ...draft, concept })} placeholder="A disgraced Haven scholar who stole a cure" />
      {s0.questions.map((q) => (
        <Field key={q} label={q} multiline value={draft.answers[q] ?? ''} onChangeText={(v) => edit({ ...draft, answers: { ...draft.answers, [q]: v } })} />
      ))}
      <Field label="Your lines (never in the game), comma separated" multiline value={safetyText.lines} onChangeText={(v) => (setSafetyText({ ...safetyText, lines: v }), edit({ ...draft, lines: list(v) }))} />
      <Field label="Your veils (off-screen only), comma separated" multiline value={safetyText.veils} onChangeText={(v) => (setSafetyText({ ...safetyText, veils: v }), edit({ ...draft, veils: list(v) }))} />
      <P dim>Lines and veils are shown to the table merged, without your name.</P>
      <View style={{ alignSelf: 'flex-start', marginTop: 6 }}>
        <Chip label={draft.ready ? "I'm ready to play ✓" : "Mark me ready to play"} selected={draft.ready} onPress={() => edit({ ...draft, ready: !draft.ready })} />
      </View>
      {!!error && <P style={{ color: C.danger }}>{error}</P>}
    </View>
  );
}
