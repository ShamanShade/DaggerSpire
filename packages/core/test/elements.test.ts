import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLANKS, findStoryElements, redact } from '../src/index.ts';

const kinds = (text: string, known = []) => Object.fromEntries(findStoryElements(text, known).found.map((e) => [e.name, e.kind]));

test('names in a story land in the right categories', () => {
  assert.deepEqual(kinds(
    'Luna smiled at the gates of Silverkeep. Later, the party met Queen Mara in the Kingdom of Wisteria. ' +
    'Mara said the Repentance Guild had stolen the Crown of Ash before the Battle of Three Rivers. "Find it," said Luna. They left Silverkeep at dawn.',
  ), {
    Luna: 'npc', Silverkeep: 'location', 'Queen Mara': 'npc', 'Kingdom of Wisteria': 'location',
    'Repentance Guild': 'faction', 'Crown of Ash': 'item', 'Battle of Three Rivers': 'event',
  });
});

test('ordinary words that start sentences are not names', () => {
  assert.deepEqual(kinds('Suddenly the door opened. Rain fell on the roof. "Help me!" Nobody moved.\nDarkness came. The darkness grew. Darkness won.'), {});
});

test('names already in the campaign are reported as mentioned, not found again', () => {
  const known = [{ name: 'Queen Mara Vale', kind: 'npc' }, { name: 'Luna', kind: 'character' }, { name: 'Oakhurst', kind: 'location' }, { name: 'Mor(ath', kind: 'npc' }];
  const r = findStoryElements("Mara said hello. Luna's sword broke. Brannock laughed.", known);
  assert.deepEqual(r.mentioned.map((k) => k.name), ['Queen Mara Vale', 'Luna']);
  assert.deepEqual(r.found.map((e) => [e.name, e.context]), [['Brannock', 'Brannock laughed.']]);
});

test('names the GM dismissed never reach players', () => {
  const rec = { id: 's', campaignId: 'c', kind: 'story' as const, ownerId: 'gm', visibility: 'party' as const, sharedWith: [], data: { ...BLANKS.story(), title: 'One', ignoredNames: ['Secret Name'] }, rev: 1, createdAt: 0, updatedAt: 0 };
  assert.ok(!JSON.stringify(redact(rec, { userId: 'p', role: 'player' })).includes('Secret Name'));
  assert.deepEqual(redact(rec, { userId: 'gm', role: 'gm' })?.data.ignoredNames, ['Secret Name']);
});
