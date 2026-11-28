/**
 * W0 stub expectations of stream A's item stats (M2_PLAN §2.4; SPEC §2.9), plus the shape of the shared sample
 * fixture tests/fixtures/items/sample.ts. Seeded by the lead at W0; OWNER: stream A. When `itemStatLines` /
 * `itemModifiers` become real, replace the stub test with the real suites (`item-stats`, `item-describe`).
 */
import { describe, expect, it } from 'vitest';
import { itemModifiers, itemStatLines } from '../src/sim/items/stats';
import type { StatModifier } from '../src/sim/types';
import { SAMPLE, SAMPLE_NAMES, sampleItem, sampleItems } from './fixtures/items/sample';

describe('sim/items/stats W0 stub (A)', () => {
  it('stat lines are empty and no modifiers are appended', () => {
    const item = sampleItem('magicGreatsword');
    expect(itemStatLines(item)).toEqual({ weapon: null, armour: null, block: null, lines: [] });
    const out: StatModifier[] = [];
    itemModifiers(item, 'weapon', out);
    expect(out).toEqual([]);
  });
});

describe('tests/fixtures/items/sample.ts (A after W0)', () => {
  it('twelve valid items: unique 14-char uids, every M2 rarity, a ring, a two-hander, a veiled Legendary', () => {
    const items = sampleItems();
    expect(items).toHaveLength(12);
    expect(new Set(items.map((i) => i.uid)).size).toBe(12);
    for (const i of items) {
      expect(i.uid).toMatch(/^[0-9a-z]{14}$/);
      expect(i.requiredLevel).toBe(Math.max(1, i.itemLevel - 3));
      expect(i.sockets.glyphs).toHaveLength(i.sockets.max);
    }
    expect(new Set(items.map((i) => i.rarity))).toEqual(new Set(['common', 'magic', 'rare', 'legendary', 'mythic']));
    expect(items.filter((i) => i.baseId === 'band' || i.baseId === 'signet')).toHaveLength(2);
    expect(items.some((i) => i.baseId === 'greatsword' && i.rarity !== 'common')).toBe(true);
    expect(items.filter((i) => i.veiled).map((i) => i.rarity)).toEqual(['legendary']);
    expect(SAMPLE_NAMES[0]).toBe('starter');
    expect(SAMPLE.starter.acquired.source).toBe('start');
  });

  it('SAMPLE is frozen; sampleItem returns a fresh mutable copy', () => {
    expect(Object.isFrozen(SAMPLE.rareMaul.affixes)).toBe(true);
    const a = sampleItem('rareMaul');
    a.flags.junk = true;
    expect(sampleItem('rareMaul').flags.junk).toBe(false);
    expect(SAMPLE.rareMaul.flags.junk).toBe(false);
  });
});
