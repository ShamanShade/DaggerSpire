import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Collapsible, Field, H2, Md, P } from './ui';

export type Session = { key: string; title: string; date: string; notes: string };

/** Session recaps kept in campaign state. GM writes, everyone reads; newest first. */
export function SessionLog({ sessions, isGm, onChange }: { sessions: Session[]; isGm: boolean; onChange: (s: Session[]) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  // shortcut: all recaps live in one campaign document (fine for hundreds of sessions); split them out if a campaign outgrows it.
  const add = () => {
    const s = { key: Math.random().toString(36).slice(2, 10), title: `Session ${sessions.length + 1}`, date: new Date().toISOString().slice(0, 10), notes: '' };
    onChange([s, ...sessions]);
    setEditing(s.key);
  };
  const edit = (key: string, patch: Partial<Session>) => onChange(sessions.map((s) => (s.key === key ? { ...s, ...patch } : s)));

  return (
    <View>
      <H2>Session log</H2>
      {isGm && (
        <View style={{ alignSelf: 'flex-start', marginBottom: 8 }}>
          <Button small title="New session" onPress={add} />
        </View>
      )}
      {sessions.length === 0 && <P dim>No sessions logged yet.</P>}
      {sessions.map((s) =>
        isGm && editing === s.key ? (
          <Card key={s.key}>
            <Field label="Title" value={s.title} onChangeText={(title) => edit(s.key, { title: title.slice(0, 120) })} />
            <Field label="Date" value={s.date} onChangeText={(date) => edit(s.key, { date: date.slice(0, 20) })} />
            <Field label="What happened" multiline value={s.notes} onChangeText={(notes) => edit(s.key, { notes: notes.slice(0, 8000) })} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button small title="Done" onPress={() => setEditing(null)} />
              <Button small kind="danger" title="Delete" onPress={() => onChange(sessions.filter((x) => x.key !== s.key))} />
            </View>
          </Card>
        ) : (
          <Collapsible key={s.key} title={`${s.title} · ${s.date}`}>
            <Md text={s.notes || '_No recap yet._'} />
            {isGm && (
              <View style={{ alignSelf: 'flex-start', marginTop: 8 }}>
                <Button small kind="ghost" title="Edit" onPress={() => setEditing(s.key)} />
              </View>
            )}
          </Collapsible>
        ),
      )}
    </View>
  );
}
