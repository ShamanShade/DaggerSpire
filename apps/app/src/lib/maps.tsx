import { useState } from 'react';
import { Pressable, Text, View, type GestureResponderEvent } from 'react-native';
import { MAP_MAX, MAP_MIN, TERRAIN, generateDungeon, generateWilderness, newMap, paint, playerView, setFog, type CampaignMap, type MapPin } from '@daggerspire/core';
import type { CampaignState } from './api';
import { Button, C, Card, Chip, Field, H2, Md, P, Row } from './ui';

type Save = (body: { state?: Record<string, unknown>; secret?: Record<string, unknown> }) => void;
type Tool = 'paint' | 'reveal' | 'hide' | 'pin';

/** Draws a map; when `onCell` is given, tapping or dragging across cells calls it (the cells themselves ignore touches so the grid gets coordinates). */
function Grid({ map, gm, onCell, onEnd, selectedPin }: { map: CampaignMap; gm: boolean; onCell?: (x: number, y: number, first: boolean) => void; onEnd?: () => void; selectedPin?: string | null }) {
  const [width, setWidth] = useState(0);
  const cell = Math.max(8, Math.min(28, Math.floor(width / map.cols) || 16));
  const at = (e: GestureResponderEvent, first: boolean) => {
    const x = Math.floor(e.nativeEvent.locationX / cell);
    const y = Math.floor(e.nativeEvent.locationY / cell);
    if (x >= 0 && y >= 0 && x < map.cols && y < map.rows) onCell?.(x, y, first);
  };
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ width: '100%', marginVertical: 8 }}>
      <View
        style={{ width: cell * map.cols, height: cell * map.rows, alignSelf: 'center' }}
        onStartShouldSetResponder={() => !!onCell}
        onMoveShouldSetResponder={() => !!onCell}
        onResponderGrant={(e) => at(e, true)}
        onResponderMove={(e) => at(e, false)}
        onResponderRelease={onEnd}
        accessibilityLabel={`${map.name} map, ${map.cols} by ${map.rows}`}
      >
        <View pointerEvents="none" style={{ flexDirection: 'row', flexWrap: 'wrap', width: cell * map.cols }}>
          {[...map.tiles].map((t, i) => (
            <View key={i} style={{ width: cell, height: cell, backgroundColor: (TERRAIN[t] ?? TERRAIN['?']).color, opacity: gm && map.fog[i] === '1' ? 0.35 : 1 }} />
          ))}
        </View>
        {map.pins.map((p) => (
          <View
            key={p.key}
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: p.x * cell,
              top: p.y * cell,
              width: cell,
              height: cell,
              borderRadius: cell / 2,
              backgroundColor: p.hidden ? C.fear : C.hope,
              borderWidth: selectedPin === p.key ? 2 : 0,
              borderColor: '#fff',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: Math.max(7, cell * 0.5), fontWeight: '800', color: '#14111c' }}>{p.label.slice(0, 2)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function PinList({ pins, onPick }: { pins: MapPin[]; onPick?: (p: MapPin) => void }) {
  if (!pins.length) return null;
  return (
    <View>
      {pins.map((p) => (
        <Pressable key={p.key} disabled={!onPick} onPress={() => onPick?.(p)} accessibilityRole={onPick ? 'button' : undefined}>
          <P dim>
            <P style={{ fontWeight: '700' }}>{p.label}</P>
            {p.note ? `: ${p.note}` : ''}
            {p.hidden ? ' (hidden)' : ''}
          </P>
        </Pressable>
      ))}
    </View>
  );
}

export function MapsPanel({ state, secret, isGm, save }: { state: CampaignState; secret?: Record<string, unknown>; isGm: boolean; save: Save }) {
  const maps = (isGm ? (secret?.maps as CampaignMap[] | undefined) : (state.maps as CampaignMap[] | undefined)) ?? [];
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<CampaignMap | null>(null); // the map being edited, saved on release
  const [tool, setTool] = useState<Tool>('paint');
  const [brush, setBrush] = useState('g');
  const [radius, setRadius] = useState(1);
  const [pinKey, setPinKey] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', cols: '24', rows: '16' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const open = draft ?? maps.find((m) => m.key === openKey) ?? null;

  // GM: the full maps stay private; players get only the fogged copy of the maps that are shown.
  const commit = (next: CampaignMap[]) => save({ secret: { maps: next }, state: { maps: next.filter((m) => m.shown).map(playerView) } });
  const put = (m: CampaignMap) => commit(maps.some((x) => x.key === m.key) ? maps.map((x) => (x.key === m.key ? m : x)) : [...maps, m]);
  const create = (kind: 'blank' | 'wild' | 'dungeon') => {
    const name = form.name.trim() || (kind === 'dungeon' ? 'Dungeon' : kind === 'wild' ? 'Wilds' : 'New map');
    const cols = Number(form.cols), rows = Number(form.rows);
    const m = kind === 'dungeon' ? generateDungeon(name, cols, rows) : kind === 'wild' ? generateWilderness(name, cols, rows) : newMap(name, cols, rows);
    put(m);
    setOpenKey(m.key);
    setForm({ ...form, name: '' });
  };

  const onCell = (x: number, y: number, first: boolean) => {
    if (!open) return;
    if (tool === 'pin') {
      if (!first) return;
      const hit = open.pins.find((p) => p.x === x && p.y === y);
      if (hit) return setPinKey(hit.key);
      const p: MapPin = { key: Math.random().toString(36).slice(2, 10), x, y, label: String(open.pins.length + 1), note: '', hidden: true };
      setPinKey(p.key);
      return put({ ...open, pins: [...open.pins, p] });
    }
    const base = draft ?? open;
    setDraft(tool === 'paint' ? paint(base, x, y, brush) : setFog(base, x, y, tool === 'hide', radius));
  };
  const endStroke = () => {
    if (draft) put(draft);
    setDraft(null);
  };

  if (!isGm) {
    if (!maps.length) return null;
    const m = maps.find((x) => x.key === openKey) ?? maps[0];
    return (
      <Card>
        <H2>Maps</H2>
        <Row style={{ gap: 6, flexWrap: 'wrap' }}>
          {maps.map((x) => (
            <Chip key={x.key} label={x.name} selected={x.key === m.key} onPress={() => setOpenKey(x.key)} />
          ))}
        </Row>
        <Grid map={m} gm={false} />
        <PinList pins={m.pins} />
      </Card>
    );
  }

  const pin = open?.pins.find((p) => p.key === pinKey);
  const setPin = (patch: Partial<MapPin>) => open && pin && put({ ...open, pins: open.pins.map((p) => (p.key === pin.key ? { ...p, ...patch } : p)) });
  return (
    <Card>
      <H2>Maps</H2>
      <Row style={{ gap: 6, flexWrap: 'wrap' }}>
        {maps.map((x) => (
          <Chip key={x.key} label={`${x.name}${x.shown ? ' · shown' : ''}`} selected={x.key === open?.key} onPress={() => (setOpenKey(x.key === openKey ? null : x.key), setPinKey(null))} />
        ))}
      </Row>

      {!open && (
        <View style={{ marginTop: 8 }}>
          <Field label="New map name" value={form.name} onChangeText={(name) => setForm({ ...form, name })} placeholder="Sablewood" />
          <Row style={{ gap: 8 }}>
            <View style={{ width: 90 }}>
              <Field label="Columns" keyboardType="number-pad" value={form.cols} onChangeText={(cols) => setForm({ ...form, cols })} />
            </View>
            <View style={{ width: 90 }}>
              <Field label="Rows" keyboardType="number-pad" value={form.rows} onChangeText={(rows) => setForm({ ...form, rows })} />
            </View>
          </Row>
          <P dim>
            {MAP_MIN}–{MAP_MAX} cells each way.
          </P>
          <Row style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
            <Button small title="Blank map" onPress={() => create('blank')} />
            <Button small kind="ghost" title="Generate wilderness" onPress={() => create('wild')} />
            <Button small kind="ghost" title="Generate dungeon" onPress={() => create('dungeon')} />
          </Row>
        </View>
      )}

      {open && (
        <>
          <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {(['paint', 'reveal', 'hide', 'pin'] as Tool[]).map((t) => (
              <Chip key={t} label={{ paint: 'Paint', reveal: 'Reveal fog', hide: 'Add fog', pin: 'Pins' }[t]} selected={tool === t} onPress={() => setTool(t)} />
            ))}
          </Row>
          {tool === 'paint' && (
            <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {Object.entries(TERRAIN)
                .filter(([k]) => k !== '?')
                .map(([k, t]) => (
                  <Chip key={k} label={t.label} selected={brush === k} onPress={() => setBrush(k)} />
                ))}
            </Row>
          )}
          {(tool === 'reveal' || tool === 'hide') && (
            <Row style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
              {[0, 1, 2].map((r) => (
                <Chip key={r} label={`Brush ${r * 2 + 1}×${r * 2 + 1}`} selected={radius === r} onPress={() => setRadius(r)} />
              ))}
              <Chip label="Reveal all" onPress={() => put({ ...open, fog: '0'.repeat(open.fog.length) })} />
              <Chip label="Fog all" onPress={() => put({ ...open, fog: '1'.repeat(open.fog.length) })} />
            </Row>
          )}
          {tool === 'pin' && <P dim>Tap an empty cell to drop a pin (hidden from players until you un-hide it), or tap a pin to edit it.</P>}
          <P dim>Drag to paint. Dimmed cells are fogged: players see them as black.</P>
          <Grid map={open} gm onCell={onCell} onEnd={endStroke} selectedPin={pinKey} />
          {pin && (
            <Card>
              <Field label="Pin label" value={pin.label} onChangeText={(label) => setPin({ label: label.slice(0, 40) })} />
              <Field label="Note" multiline value={pin.note} onChangeText={(note) => setPin({ note: note.slice(0, 2000) })} />
              <Row style={{ gap: 8, flexWrap: 'wrap' }}>
                <Chip label="Hidden from players" selected={pin.hidden} onPress={() => setPin({ hidden: !pin.hidden })} />
                <Button small kind="danger" title="Delete pin" onPress={() => (put({ ...open, pins: open.pins.filter((p) => p.key !== pin.key) }), setPinKey(null))} />
              </Row>
            </Card>
          )}
          <PinList pins={open.pins} onPick={(p) => (setTool('pin'), setPinKey(p.key))} />
          <Row style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <Button small title={open.shown ? 'Hide from players' : 'Show to players'} onPress={() => put({ ...open, shown: !open.shown })} />
            <Button small kind="ghost" title="Close" onPress={() => (setOpenKey(null), setPinKey(null))} />
            <Button
              small
              kind="danger"
              title={confirmDelete ? 'Tap again to delete this map' : 'Delete map'}
              onPress={() => (confirmDelete ? (commit(maps.filter((m) => m.key !== open.key)), setOpenKey(null), setConfirmDelete(false)) : setConfirmDelete(true))}
            />
          </Row>
          {open.shown && <Md text="_Players see this map live, with fogged cells and hidden pins left out._" />}
        </>
      )}
    </Card>
  );
}
