/**
 * Inc 3 results (SPEC §6.12 "Rewards", §7.11): a Vigil victory (`ExpeditionResultView.end === 'victory'`) is titled
 * "The Ashen Vigil is broken" (VIGIL_BROKEN_TEXT) with the best find; a named best find (the 15 fixtures) shows its name
 * with its rarity's shape; the saved best find (ExpeditionStats, `spoils.bestFindUid`) is shown and offered in the prompt
 * even when it was found before a Rest / Continue (resolved from the profile), never counted twice in "Items found".
 */
import { describe, expect, it } from 'vitest';
import { VIGIL_BROKEN_TEXT } from '../src/content/dungeons/ossuary/boss';
import { itemTitle } from '../src/sim/items/describe';
import type { ItemInstance } from '../src/sim/items/types';
import { bestCandidates } from '../src/ui/results/prompt';
import { expeditionRows, expeditionText, savedBestFind } from '../src/ui/screens/ResultsScreen';
import type { RunSummary } from '../src/ui/types';
import { expeditionRunSummary } from './fixtures/expeditionUi';
import { SAMPLE_NAMED_NAMES, sampleNamedItem } from './fixtures/items/sampleNamed';
import { fs, path, REPO_ROOT } from './helpers/node';

function victory(o: { items?: ItemInstance[]; best?: string | null } = {}): RunSummary {
  const s = expeditionRunSummary('victory');
  const items = (o.items ?? []).map((i) => ({ uid: i.uid, rarity: i.rarity, name: itemTitle(i), upgrade: false }));
  return {
    ...s,
    spoils: { ...s.spoils!, items, bestFindUid: o.best === undefined ? items[0]?.uid ?? null : o.best },
    expedition: { ...s.expedition!, unlockedDescent: 2, itemsByRarity: { common: 9, magic: 4, rare: 1, legendary: 1 } },
  };
}

describe('Vigil victory results', () => {
  it('the title is "The Ashen Vigil is broken"; the sub line keeps the time and the Descent unlocked', () => {
    const t = expeditionText(victory());
    expect(t.heading).toBe(VIGIL_BROKEN_TEXT);
    expect(t.heading).toBe('The Ashen Vigil is broken');
    expect(t.sub).toBe('15:11 below. Descent II unlocked.');
    expect(t.eyebrow).toBe('Descent I · Area 4');
    // The other endings are unchanged.
    expect(expeditionText(expeditionRunSummary('gate')).heading).toBe('Descent I complete');
    expect(expeditionText(expeditionRunSummary('abandoned')).heading).toBe('Expedition abandoned');
  });

  it.each(SAMPLE_NAMED_NAMES.map((n) => [n] as const))('best find %s: its name with its rarity (shape and colour)', (name) => {
    const item = sampleNamedItem(name);
    const rows = expeditionRows(victory({ items: [item] }));
    const best = rows.find((r) => r.label === 'Best find');
    expect(best).toEqual({ label: 'Best find', kind: 'find', parts: [{ text: itemTitle(item), rarity: item.rarity }] });
    expect(rows.length).toBeLessThanOrEqual(8);
  });

  it('the prompt offers the named find first (highest rarity)', () => {
    const named = sampleNamedItem('lastMartyr');
    const s = victory({ items: [sampleNamedItem('lastBastion'), named] });
    expect(bestCandidates(s.spoils).map((c) => c.rarity)).toEqual(['mythic', 'legendary']);
  });
});

describe('the saved best find, found before a Rest / Continue', () => {
  const found = sampleNamedItem('kingsBetrayal');
  const resolve = (uid: string): ItemInstance | null => (uid === found.uid ? found : null);

  it('resolved from the profile when this session\'s spoils lack it', () => {
    const s = victory({ items: [], best: found.uid });
    expect(savedBestFind(s, resolve)).toEqual({ uid: found.uid, rarity: 'legendary', name: "The King's Betrayal", upgrade: false });
    const rows = expeditionRows(s, resolve);
    const at = rows.findIndex((r) => r.label === 'Best find');
    expect(rows[at]).toEqual({ label: 'Best find', kind: 'find', parts: [{ text: "The King's Betrayal", rarity: 'legendary' }] });
    expect(rows[at + 1].label).toBe('Experience');
    // "Items found" stays the expedition's counts (not this session's spoils plus the saved find).
    expect(rows.find((r) => r.label === 'Items found')!.parts.map((p) => p.text)).toEqual(['9 Common', '4 Magic', '1 Rare', '1 Legendary']);
  });

  it('nothing to resolve, already listed, or no saved find: no extra row', () => {
    expect(savedBestFind(victory({ items: [], best: found.uid }), () => null)).toBeNull();
    expect(savedBestFind(victory({ items: [found] }), resolve)).toBeNull();
    expect(savedBestFind(victory({ items: [], best: null }), resolve)).toBeNull();
    expect(expeditionRows(victory({ items: [], best: found.uid })).some((r) => r.label === 'Best find')).toBe(false);
    const throwing = (): ItemInstance | null => { throw new Error('profile gone'); };
    expect(savedBestFind(victory({ items: [], best: found.uid }), throwing)).toBeNull();
  });

  it('the screen passes its resolver and offers the saved find in the prompt (source check: DOM-bound)', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/screens/ResultsScreen.ts'), 'utf8');
    expect(src).toMatch(/expeditionRows\(s, this\.actions\.resolveItem\)/);
    expect(src).toMatch(/const saved = s\.kind === 'expedition' \? savedBestFind\(s, this\.actions\.resolveItem\) : null;\s*if \(saved\) \{\s*if \(choices\.length >= 3\) choices\.pop\(\);\s*choices\.unshift\(saved\);/);
  });
});
