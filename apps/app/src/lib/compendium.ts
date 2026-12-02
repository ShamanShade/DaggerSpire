import type { Srd } from '@daggerspire/core';

export const KINDS: { kind: keyof Srd; label: string }[] = [
  { kind: 'classes', label: 'Classes' },
  { kind: 'subclasses', label: 'Subclasses' },
  { kind: 'ancestries', label: 'Ancestries' },
  { kind: 'communities', label: 'Communities' },
  { kind: 'domains', label: 'Domains' },
  { kind: 'abilities', label: 'Domain cards' },
  { kind: 'weapons', label: 'Weapons' },
  { kind: 'armor', label: 'Armor' },
  { kind: 'items', label: 'Items' },
  { kind: 'consumables', label: 'Consumables' },
  { kind: 'adversaries', label: 'Adversaries' },
  { kind: 'environments', label: 'Environments' },
  { kind: 'beastforms', label: 'Beastforms' },
  { kind: 'transformations', label: 'Transformations' },
];

/** One-line summary for list rows. */
export function summary(kind: keyof Srd, x: any): string {
  switch (kind) {
    case 'abilities':
      return `Level ${x.level} ${x.domain} ${x.type}`;
    case 'weapons':
      return `Tier ${x.tier} ${x.category} · ${x.trait} · ${x.range} · ${x.damage} · ${x.burden}`;
    case 'armor':
      return `Tier ${x.tier} · ${x.thresholds.join('/')} · Score ${x.score}`;
    case 'adversaries':
    case 'environments':
      return `Tier ${x.tier} ${x.type} · ${x.description}`;
    case 'beastforms':
      return `Tier ${x.tier}`;
    case 'classes':
      return `${x.domains.join(' & ')} · Evasion ${x.evasion} · HP ${x.hp}`;
    case 'subclasses':
      return x.classId;
    default:
      return (x.description ?? x.text ?? '').slice(0, 90);
  }
}
