import { Text, View } from 'react-native';
import { rollDice, rollDuality } from '@daggerspire/core';
import { api, type RollEntry } from './api';
import { C, P, s } from './ui';

/** action: an action roll, so a result with Fear gives the GM a Fear. */
export type RollRequest = { label: string; who?: string; modifier?: number; advantage?: -1 | 0 | 1; expression?: string; action?: boolean };

/** Rolls on the server when in a campaign (everyone sees it), otherwise locally. */
export async function roll(req: RollRequest, campaignId?: number | null): Promise<RollEntry> {
  if (campaignId) return api('POST', `/api/campaigns/${campaignId}/rolls`, req);
  const r = req.expression ? rollDice(req.expression) : rollDuality(req.modifier ?? 0, req.advantage ?? 0);
  if (!r) throw new Error('Dice must look like 2d6+3.');
  return { id: Date.now(), userId: 0, who: req.who ?? 'You', label: req.label, created: Date.now(), roll: r };
}

export function RollView({ entry }: { entry: RollEntry }) {
  const r = entry.roll;
  if (r.kind === 'dice') {
    return (
      <View style={[s.card, { paddingVertical: 10 }]}>
        <P dim>
          {entry.who} · {entry.label || r.expression}
        </P>
        <P>
          <Text style={{ fontSize: 22, fontWeight: '800' }}>{r.total}</Text> ({r.rolls.join(' + ')}
          {r.modifier ? ` ${r.modifier > 0 ? '+' : '−'} ${Math.abs(r.modifier)}` : ''})
        </P>
      </View>
    );
  }
  const color = r.outcome === 'crit' ? C.ok : r.outcome === 'hope' ? C.hope : C.fear;
  const word = r.outcome === 'crit' ? 'Critical success!' : r.outcome === 'hope' ? 'with Hope' : 'with Fear';
  return (
    <View style={[s.card, { paddingVertical: 10, borderColor: color }]} accessibilityLabel={`${entry.who} rolled ${r.total} ${word}`}>
      <P dim>
        {entry.who} · {entry.label || 'Duality roll'}
      </P>
      <P>
        <Text style={{ fontSize: 22, fontWeight: '800', color }}>{r.total}</Text> <Text style={{ color, fontWeight: '700' }}>{word}</Text>
      </P>
      <P dim>
        Hope {r.hope} · Fear {r.fear}
        {r.advantage ? ` · ${r.advantage > 0 ? 'Adv' : 'Dis'} ${Math.abs(r.advantage)}` : ''}
        {r.modifier ? ` · mod ${r.modifier > 0 ? '+' : ''}${r.modifier}` : ''}
      </P>
    </View>
  );
}
