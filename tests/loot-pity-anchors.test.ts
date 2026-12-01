/**
 * Bad-luck protection and played-time anchors (SPEC §4.5, §4.6; §12.3 `pity`, `anchors`): the Legendary pity
 * ramp, the hard pity at 300 rolls with its area wait, resets and counting from the first roll (courtyard
 * included); the anchor draw; the first-Legendary anchor (fires once, weights, Bastion only with a one-hander,
 * Ossuary only, 'firstKill' fallback mode); the first-interesting-Rare anchor (floor ≥ 2, fires once, useful
 * families, fallback reported while C's estimator is a stub).
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { LEGENDARY_ANCHOR_WINDOW_SEC, RARE_ANCHOR_WINDOW_SEC, USEFUL_FAMILIES } from '../src/content/loot/rules';
import { isInterestingRare } from '../src/sim/items/interesting';
import { starterWeapon } from '../src/sim/items/roll';
import { legendaryAnchorDue, pickAnchorLegendary } from '../src/sim/loot/anchors';
import { pityMultiplier } from '../src/sim/loot/cascade';
import { emptyRollReport, rollDrops } from '../src/sim/loot/drops';
import { beginRun, createLedger, nextAttempt } from '../src/sim/loot/ledger';
import type { Drop, DropRef, LootLedger, LootRollCtx } from '../src/sim/loot/types';

const ctx = (o: Partial<LootRollCtx> = {}): LootRollCtx => ({
  areaId: 'ossuary', areaLevel: 5, descent: 1, floor: 2, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false,
  playSec: 600, heroLevel: 5, tf: 0, loadout: { weaponHands: 2, offhand: null, slotsEmpty: [], slotsCommon: [] }, ...o,
});
let keyN = 0;
const ref = (kind: DropRef['kind'], o: Partial<DropRef> = {}): DropRef => ({ kind, key: `o:1:d1:f2:r${keyN}:s${keyN++}`, pos: { x: 0, y: 0 }, roomId: 1, ...o });
const items = (out: Drop[]) => out.flatMap((d) => (d.kind === 'item' ? [d.item] : []));
const noAnchors = (l: LootLedger): LootLedger => { l.rareAnchorAtSec = 1e9; l.legendaryAnchorAtSec = 1e9; return l; };

describe('Legendary pity (SPEC §4.5)', () => {
  it('ramp × (1 + (n − 150) / 50) above 150 rolls', () => {
    expect(pityMultiplier(0)).toBe(1);
    expect(pityMultiplier(150)).toBe(1);
    expect(pityMultiplier(200)).toBe(2);
    expect(pityMultiplier(300)).toBe(4);
  });

  it('every item roll counts, the courtyard included; a Legendary resets the counter', () => {
    const l = noAnchors(createLedger(3));
    const out: Drop[] = [];
    for (let k = 0; k < 30; k++) rollDrops(ref('elite', { key: `cy:1:p${k}:e0` }), ctx({ areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1 }), l, out);
    expect(l.rollsSinceLegendary).toBe(items(out).length);
    l.rollsSinceLegendary = 300;
    const o2: Drop[] = [];
    rollDrops(ref('chest'), ctx({ areaLevel: 6 }), l, o2, { pool: 'inc3' });
    expect(items(o2)[0].rarity).toBe('legendary');
    expect(l.pityForced).toBe(1);
    expect(l.rollsSinceLegendary).toBe(items(o2).length - 1);
    expect(l.legendaries).toBe(1);
  });

  it('hard pity waits for a Legendary-eligible roll: not in the courtyard, not at area < 4, not on a normal kill, not without a named item in the pool', () => {
    const l = noAnchors(createLedger(4));
    l.rollsSinceLegendary = 300;
    const tries: [DropRef, LootRollCtx, 'inc1' | 'inc3'][] = [
      [ref('elite', { key: 'cy:1:p1:e1' }), ctx({ areaId: 'courtyard', areaLevel: 4, descent: 0, floor: 1 }), 'inc3'],
      [ref('chest'), ctx({ areaLevel: 3 }), 'inc3'],
      [ref('elite'), ctx({ areaLevel: 6 }), 'inc1'],
    ];
    for (const [r, c, pool] of tries) {
      const out: Drop[] = [];
      rollDrops(r, c, l, out, { pool });
      expect(items(out).some((i) => i.rarity === 'legendary')).toBe(false);
    }
    expect(l.pityForced).toBe(0);
    const kills: Drop[] = [];
    for (let k = 0; k < 200; k++) rollDrops(ref('kill'), ctx({ areaLevel: 6, playSec: 0 }), l, kills, { pool: 'inc3' });
    expect(l.pityForced).toBe(0);
    const out: Drop[] = [];
    rollDrops(ref('secret'), ctx({ areaLevel: 6 }), l, out, { pool: 'inc3' });
    expect(items(out)[0].rarity).toBe('legendary');
    expect(l.pityForced).toBe(1);
  });
});

describe('ledger and the anchor draw (SPEC §4.6, §2.7)', () => {
  it('anchor times inside U(22, 32) min and U(45, 75) min, deterministic per seed, varied across seeds', () => {
    const seen = new Set<number>();
    for (let s = 1; s <= 500; s++) {
      const l = createLedger(s);
      expect(l.rareAnchorAtSec).toBeGreaterThanOrEqual(RARE_ANCHOR_WINDOW_SEC[0]);
      expect(l.rareAnchorAtSec).toBeLessThanOrEqual(RARE_ANCHOR_WINDOW_SEC[1]);
      expect(l.legendaryAnchorAtSec).toBeGreaterThanOrEqual(LEGENDARY_ANCHOR_WINDOW_SEC[0]);
      expect(l.legendaryAnchorAtSec).toBeLessThanOrEqual(LEGENDARY_ANCHOR_WINDOW_SEC[1]);
      expect(createLedger(s)).toEqual(l);
      seen.add(l.rareAnchorAtSec);
    }
    expect(seen.size).toBeGreaterThan(300);
    expect(JSON.parse(JSON.stringify(createLedger(9)))).toEqual(createLedger(9));
  });

  it('beginRun: run + 1, attempt 0, rolledKeys cleared; nextAttempt: attempt + 1; inputs unchanged', () => {
    const l = createLedger(2);
    l.rolledKeys.push('cy:0:p1:e1');
    l.attempt = 2;
    const b = beginRun(l);
    expect(b).toMatchObject({ run: 1, attempt: 0, rolledKeys: [] });
    expect(l.rolledKeys).toEqual(['cy:0:p1:e1']);
    expect(nextAttempt(b).attempt).toBe(1);
    expect(b.attempt).toBe(0);
  });
});

describe('first-Legendary anchor (playedTime mode)', () => {
  it('fires once on the first Ossuary elite / chest / secret / Vigil roll after the anchor time', () => {
    const l = createLedger(11);
    l.legendaryAnchorAtSec = 1000;
    const before: Drop[] = [];
    rollDrops(ref('elite'), ctx({ playSec: 999 }), l, before, { pool: 'inc3', anchors: true });
    expect(items(before).some((i) => i.rarity === 'legendary')).toBe(false);
    const kill: Drop[] = [];
    rollDrops(ref('kill'), ctx({ playSec: 2000, debugForce: undefined }), l, kill, { pool: 'inc3', anchors: true });
    expect(items(kill).some((i) => i.rarity === 'legendary')).toBe(false);
    const report = emptyRollReport();
    const at: Drop[] = [];
    rollDrops(ref('chest'), ctx({ playSec: 1001, areaLevel: 2 }), l, at, { pool: 'inc3', report, anchors: true });
    const first = items(at)[0];
    expect(first.rarity).toBe('legendary');
    expect(['penitents_coil', 'gravewalkers_treads']).toContain(first.namedId);
    expect(report.anchorLegendary).toBe(1);
    expect(l.anchorFired.legendary).toBe(true);
    const later: Drop[] = [];
    for (let k = 0; k < 50; k++) rollDrops(ref('elite'), ctx({ playSec: 2000, areaLevel: 2 }), l, later, { pool: 'inc3', anchors: true });
    expect(report.anchorLegendary).toBe(1);
  });

  it('never in the courtyard, never once a Legendary exists, and only named items in the pool', () => {
    const l = createLedger(12);
    l.legendaryAnchorAtSec = 0;
    expect(legendaryAnchorDue(ref('elite', { key: 'cy:1:p1:e1' }), ctx({ areaId: 'courtyard', descent: 0 }), l)).toBe(false);
    l.legendaries = 1;
    expect(legendaryAnchorDue(ref('elite'), ctx(), l)).toBe(false);
    l.legendaries = 0;
    expect(legendaryAnchorDue(ref('elite'), ctx(), l)).toBe(true);
    expect(pickAnchorLegendary(new Rng(1), ctx(), 'inc1')).toBeNull();
  });

  it('weights Coil 0.40 / Treads 0.35 / Bastion 0.25; Bastion only with a one-hander', () => {
    const count = (hands: 1 | 2): Record<string, number> => {
      const c: Record<string, number> = {};
      for (let s = 0; s < 20000; s++) {
        const n = pickAnchorLegendary(new Rng(s * 2654435761), ctx({ loadout: { weaponHands: hands, offhand: null, slotsEmpty: [], slotsCommon: [] } }), 'inc3')!;
        c[n.id] = (c[n.id] ?? 0) + 1;
      }
      return c;
    };
    const one = count(1);
    expect(Math.abs(one.penitents_coil / 20000 - 0.4)).toBeLessThan(0.015);
    expect(Math.abs(one.gravewalkers_treads / 20000 - 0.35)).toBeLessThan(0.015);
    expect(Math.abs(one.last_bastion / 20000 - 0.25)).toBeLessThan(0.015);
    const two = count(2);
    expect(two.last_bastion).toBeUndefined();
    expect(Math.abs(two.penitents_coil / 20000 - 0.4 / 0.75)).toBeLessThan(0.015);
  });

  it("'firstKill' mode (the tested fallback until Q2): the first Vigil kill on Descent I", () => {
    const l = createLedger(13);
    expect(legendaryAnchorDue(ref('boss', { descent: 1 }), ctx({ playSec: 0 }), l, 'firstKill')).toBe(true);
    expect(legendaryAnchorDue(ref('boss', { descent: 2 }), ctx({ playSec: 0, descent: 2 }), l, 'firstKill')).toBe(false);
    expect(legendaryAnchorDue(ref('elite'), ctx({ playSec: 1e6 }), l, 'firstKill')).toBe(false);
  });
});

describe('first-interesting-Rare anchor', () => {
  it('fires once, on Ossuary floor ≥ 2 elite / chest / secret rolls after the anchor time, with ≥ 2 useful families', () => {
    const l = createLedger(21);
    l.rareAnchorAtSec = 500; l.legendaryAnchorAtSec = 1e9;
    const report = emptyRollReport();
    const f1: Drop[] = [];
    rollDrops(ref('elite'), ctx({ floor: 1, playSec: 900, areaLevel: 2 }), l, f1, { report, anchors: true });
    expect(report.anchorRare).toBe(0);
    const out: Drop[] = [];
    rollDrops(ref('chest'), ctx({ floor: 2, playSec: 900, areaLevel: 3 }), l, out, { report, anchors: true });
    const it0 = items(out)[0];
    expect(it0.rarity).toBe('rare');
    expect(it0.affixes.filter((a) => USEFUL_FAMILIES.includes(a.family)).length).toBeGreaterThanOrEqual(2);
    expect(it0.affixes).toHaveLength(4);
    expect(report.anchorRare).toBe(1);
    expect(l.anchorFired.rare).toBe(true);
    // A fallback is reported exactly when no construction passed C's isInterestingRare (the W0 stub never passes;
    // the real estimator should pass on attempt k ≤ 7), never hidden.
    const c2 = ctx({ floor: 2, playSec: 900, areaLevel: 3 });
    const passed = isInterestingRare(it0, { level: c2.heroLevel, equipped: c2.equipped ?? {}, areaLevel: c2.areaLevel });
    expect(report.anchorFallbacks).toBe(passed ? 0 : 1);
    const more: Drop[] = [];
    for (let k = 0; k < 20; k++) rollDrops(ref('elite'), ctx({ floor: 3, playSec: 2000, areaLevel: 3 }), l, more, { report, anchors: true });
    expect(report.anchorRare).toBe(1);
  });

  it('not once an interesting Rare was picked up, and never in the courtyard', () => {
    const l = createLedger(22);
    l.rareAnchorAtSec = 0; l.legendaryAnchorAtSec = 1e9;
    l.anchors.interestingRare = true;
    const report = emptyRollReport();
    rollDrops(ref('elite'), ctx({ floor: 2, playSec: 900, areaLevel: 3 }), l, [], { report, anchors: true });
    const l2 = createLedger(23);
    l2.rareAnchorAtSec = 0; l2.legendaryAnchorAtSec = 1e9;
    rollDrops(ref('elite', { key: 'cy:1:p4:e1' }), ctx({ areaId: 'courtyard', descent: 0, floor: 1, playSec: 900, areaLevel: 2 }), l2, [], { report, anchors: true });
    expect(report.anchorRare).toBe(0);
  });
});

describe('the interesting-Rare anchor construction (Inc 3 A-lead: anchors live; harness v2 target 0 fallbacks)', () => {
  it('a source of a Descent above the hero (item level ≫ hero level): the anchor is wearable and interesting, no fallback, across 60 heroes', () => {
    let fallbacks = 0, interesting = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const l = createLedger(seed);
      l.rareAnchorAtSec = 0;
      l.legendaryAnchorAtSec = 1e9;
      const heroLevel = 3 + (seed % 5);
      const equipped = { weapon: starterWeapon(`s${seed}`) };
      const c = ctx({ areaLevel: 10, descent: 3, floor: 2, heroLevel, playSec: 1800, equipped });
      const report = emptyRollReport();
      const out: Drop[] = [];
      rollDrops(ref('elite'), c, l, out, { pool: 'inc3', report, anchors: true });
      expect(report.anchorRare, `seed ${seed}`).toBe(1);
      fallbacks += report.anchorFallbacks;
      const anchor = items(out)[0];
      expect(anchor.rarity).toBe('rare');
      expect(anchor.requiredLevel, `seed ${seed}`).toBeLessThanOrEqual(heroLevel);
      if (isInterestingRare(anchor, { level: heroLevel, equipped, areaLevel: 10 })) interesting++;
    }
    expect(fallbacks).toBe(0);
    expect(interesting).toBe(60);
  });
});
