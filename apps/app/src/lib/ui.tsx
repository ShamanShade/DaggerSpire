import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const C = {
  bg: '#14111c',
  card: '#1f1a2b',
  cardHi: '#2a2339',
  border: '#3a3150',
  text: '#ece6f5',
  dim: '#a59cb8',
  hope: '#e0b54a',
  fear: '#a855f7',
  danger: '#e05a5a',
  ok: '#5ac08a',
};

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['bottom', 'left', 'right']}>
      {scroll ? (
        <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[s.screen, { flex: 1 }]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export const H1 = ({ children }: { children: ReactNode }) => <Text style={s.h1} accessibilityRole="header">{children}</Text>;
export const H2 = ({ children }: { children: ReactNode }) => <Text style={s.h2} accessibilityRole="header">{children}</Text>;
export const P = ({ children, dim, style }: { children: ReactNode; dim?: boolean; style?: object }) => (
  <Text style={[s.p, dim && { color: C.dim }, style]}>{children}</Text>
);
export const Row = ({ children, style }: { children: ReactNode; style?: ViewStyle }) => <View style={[s.row, style]}>{children}</View>;

export function Card({ children, onPress, selected, style }: { children: ReactNode; onPress?: () => void; selected?: boolean; style?: ViewStyle }) {
  const body = <View style={[s.card, selected && { borderColor: C.hope }, style]}>{children}</View>;
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

export function Button({ title, onPress, kind = 'primary', disabled, small }: { title: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger'; disabled?: boolean; small?: boolean }) {
  const bg = kind === 'primary' ? C.hope : kind === 'danger' ? C.danger : 'transparent';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [s.btn, small && s.btnSmall, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }, kind === 'ghost' && { borderWidth: 1, borderColor: C.border }]}
    >
      <Text style={[s.btnText, kind === 'ghost' && { color: C.text }]}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor={C.dim} style={[s.input, props.multiline && { minHeight: 80, textAlignVertical: 'top' }]} accessibilityLabel={label} {...props} />
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} style={[s.chip, selected && { backgroundColor: C.hope, borderColor: C.hope }]}>
      <Text style={{ color: selected ? '#1a1406' : C.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** A row of tappable slots, e.g. Hit Points. Tapping slot i marks i+1 (or unmarks back to i). */
export function Slots({ label, max, marked, color, onChange }: { label: string; max: number; marked: number; color: string; onChange?: (n: number) => void }) {
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={s.label}>
        {label} {marked}/{max}
      </Text>
      <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
        {Array.from({ length: max }, (_, i) => (
          <Pressable
            key={i}
            disabled={!onChange}
            onPress={() => onChange?.(marked === i + 1 ? i : i + 1)}
            accessibilityRole="button"
            accessibilityLabel={`${label} slot ${i + 1}, ${i < marked ? 'marked' : 'empty'}`}
            style={[s.slot, { borderColor: color }, i < marked && { backgroundColor: color }]}
          />
        ))}
      </View>
    </View>
  );
}

export function Stepper({ label, value, onChange, min = 0, max = 99 }: { label: string; value: number; onChange?: (n: number) => void; min?: number; max?: number }) {
  return (
    <Row style={{ alignItems: 'center', gap: 8 }}>
      <Text style={[s.label, { marginBottom: 0 }]}>{label}</Text>
      {onChange && <Button small kind="ghost" title="−" onPress={() => onChange(Math.max(min, value - 1))} />}
      <Text style={[s.h2, { marginVertical: 0, minWidth: 24, textAlign: 'center' }]}>{value}</Text>
      {onChange && <Button small kind="ghost" title="+" onPress={() => onChange(Math.min(max, value + 1))} />}
    </Row>
  );
}

export function Collapsible({ title, children, initiallyOpen = false }: { title: string; children: ReactNode; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <View style={s.card}>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={[s.h2, { marginVertical: 0 }]}>
          {open ? '▾' : '▸'} {title}
        </Text>
      </Pressable>
      {open && <View style={{ marginTop: 8 }}>{children}</View>}
    </View>
  );
}

// ---------- tiny markdown renderer for SRD text: headings, bullets, quotes, **bold**, _italic_, [links](x) ----------
function inline(text: string, key: string | number): ReactNode {
  const parts = text.split(/(\*\*_[^*]+?_\*\*|\*\*[^*]+?\*\*|_[^_]+?_|\[[^\]]+\]\([^)]+\))/g);
  return (
    <Text key={key}>
      {parts.map((p, i) => {
        if (/^\*\*_.+_\*\*$/.test(p)) return <Text key={i} style={{ fontWeight: '700', fontStyle: 'italic' }}>{p.slice(3, -3)}</Text>;
        if (/^\*\*.+\*\*$/.test(p)) return <Text key={i} style={{ fontWeight: '700' }}>{p.slice(2, -2)}</Text>;
        if (/^_.+_$/.test(p)) return <Text key={i} style={{ fontStyle: 'italic' }}>{p.slice(1, -1)}</Text>;
        const link = p.match(/^\[([^\]]+)\]\(/);
        return link ? <Text key={i} style={{ color: C.hope }}>{link[1]}</Text> : p;
      })}
    </Text>
  );
}

export function Md({ text }: { text: string }) {
  return (
    <View>
      {text.split('\n').map((line, i) => {
        if (!line.trim() || line.trim() === '---') return <View key={i} style={{ height: 6 }} />;
        const h = line.match(/^#{2,6} (.+)/);
        if (h) return <Text key={i} style={[s.h2, { fontSize: 15, color: C.hope }]}>{h[1].replace(/\*\*|_/g, '')}</Text>;
        const b = line.match(/^\s*[-*] (.+)/);
        if (b) return <Text key={i} style={[s.p, { paddingLeft: 12 }]}>• {inline(b[1], i)}</Text>;
        const q = line.match(/^> ?(.*)/);
        if (q) return <Text key={i} style={[s.p, { borderLeftWidth: 2, borderColor: C.border, paddingLeft: 8, color: C.dim }]}>{inline(q[1], i)}</Text>;
        if (line.startsWith('|')) {
          if (/^\|[\s:|-]+\|$/.test(line)) return null;
          return <Text key={i} style={[s.p, { fontFamily: 'monospace', fontSize: 12 }]}>{inline(line.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'), i)}</Text>;
        }
        return <Text key={i} style={s.p}>{inline(line, i)}</Text>;
      })}
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { padding: 16, paddingBottom: 48, maxWidth: 900, width: '100%', alignSelf: 'center' },
  h1: { color: C.text, fontSize: 26, fontWeight: '800', marginBottom: 8 },
  h2: { color: C.text, fontSize: 18, fontWeight: '700', marginVertical: 8 },
  p: { color: C.text, fontSize: 15, lineHeight: 21 },
  label: { color: C.dim, fontSize: 13, fontWeight: '600', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { flexDirection: 'row' },
  card: { backgroundColor: C.card, borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: C.border },
  btn: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 10, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  btnSmall: { paddingVertical: 4, paddingHorizontal: 12, minHeight: 36 },
  btnText: { color: '#1a1406', fontWeight: '700', fontSize: 15 },
  input: { backgroundColor: C.cardHi, color: C.text, borderRadius: 8, padding: 12, fontSize: 16, borderWidth: 1, borderColor: C.border },
  chip: { borderWidth: 1, borderColor: C.border, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center' },
  slot: { width: 26, height: 26, borderRadius: 6, borderWidth: 2 },
});
