/**
 * The shared sample fixture tests/fixtures/items/sample.ts (M2_PLAN §1.3; owner A after W0): its shape (12 items,
 * every M2 rarity, rings, two-handers, a veiled Legendary) and that every item is legal under the real content
 * and roll rules (SPEC §3.3–3.4): known base / families / named item, slot codes, groups, tiers unlocked at the
 * item level, values inside their exact range, the socket rule of the rarity, required level and power rolls.
 * (Replaces the W0 stub file item-w0-stubs.test.ts: the stub expectation moved into item-stats.)
 */
import { describe, expect, it } from 'vitest';
import { affixRange, tierDef } from '../src/sim/items/affixes';
import { affixDef, baseDef, namedDef } from '../src/sim/items/catalog';
import { affixProblems } from '../src/sim/items/eligibility';
import { requiredLevelFor } from '../src/sim/items/roll';
import { SAMPLE, SAMPLE_NAMES, sampleItem, sampleItems } from './fixtures/items/sample';

describe('tests/fixtures/items/sample.ts: shape', () => {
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
    expect(items.filter((i) => baseDef(i.baseId)!.slot === 'ring')).toHaveLength(2);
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

describe('tests/fixtures/items/sample.ts: legal under the real content', () => {
  for (const name of SAMPLE_NAMES) {
    it(`${name}`, () => {
      const item = sampleItem(name);
      const base = baseDef(item.baseId);
      expect(base, `base ${item.baseId}`).toBeDefined();
      expect(item.requiredLevel).toBe(requiredLevelFor(base!, item.baseTier, item.itemLevel));
      const named = item.namedId ? namedDef(item.namedId) : undefined;
      if (item.namedId) {
        expect(named, `named ${item.namedId}`).toBeDefined();
        expect(named!.baseId).toBe(item.baseId);
        expect(named!.rarity).toBe(item.rarity);
        expect(Object.keys(item.powerRolls ?? {}).sort()).toEqual(Object.keys(named!.power.rolls).sort());
        for (const [k, v] of Object.entries(item.powerRolls ?? {})) {
          const r = named!.power.rolls[k].range;
          expect(v).toBeGreaterThanOrEqual(Math.min(r[0], r[1]));
          expect(v).toBeLessThanOrEqual(Math.max(r[0], r[1]));
        }
        expect(item.sockets.max).toBe(named!.sockets);
      }
      const caps = item.rarity === 'magic' ? { prefix: 1, suffix: 1 } : item.rarity === 'common' ? { prefix: 0, suffix: 0 } : { prefix: 4, suffix: 4 };
      expect(affixProblems(base!, item.itemLevel, item.affixes, caps)).toEqual([]);
      for (const a of item.affixes) {
        const fam = affixDef(a.family)!;
        const [lo, hi] = affixRange(fam, tierDef(fam, a.tier)!, base!.slotCode, item.rarity === 'magic');
        expect(a.value, `${a.family} ${a.value} in [${lo}, ${hi}]`).toBeGreaterThanOrEqual(lo);
        expect(a.value).toBeLessThanOrEqual(hi);
      }
      const max = base!.maxSockets[0];
      if (!named) {
        if (item.rarity === 'common') expect(item.sockets.max).toBeLessThanOrEqual(max);
        if (item.rarity === 'magic') expect(item.sockets.max).toBeLessThanOrEqual(Math.max(0, max - 1));
        if (item.rarity === 'rare') expect(item.sockets.max).toBeLessThanOrEqual(Math.max(0, max - 2));
      }
    });
  }
});
