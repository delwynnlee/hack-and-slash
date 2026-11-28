/**
 * The opening urn's first-runs floor (SPEC §1.3, M2_PLAN §2.7 "a 2-minute run yields a drop and an equippable
 * upgrade"): for a hero's first 5 runs the urn item is a Magic (or better) for an empty-or-Common slot AND its
 * compare shows ▲ — the same rule the ProfileView compare uses (C's `compareDeltas`, the ±3 % verdict). The
 * integration found the plain floored roll compared as ▲ only about a third of the time (stream F request 1).
 */
import { describe, expect, it } from 'vitest';
import { URN_UPGRADE_GAIN } from '../src/content/loot/rules';
import { loadoutSummary } from '../src/sim/items/equip';
import { compareDeltas, compareSlot, compareVerdict } from '../src/sim/items/interesting';
import { rollItem, starterWeapon } from '../src/sim/items/roll';
import { Rng } from '../src/core/rng';
import { emptyRollReport, rollDrops, urnUpgradeScore } from '../src/sim/loot/drops';
import { beginRun, createLedger } from '../src/sim/loot/ledger';
import type { EquipSlot, ItemInstance } from '../src/sim/items/types';
import type { Drop, LootLedger, LootRollCtx } from '../src/sim/loot/types';

type Equipped = Partial<Record<EquipSlot, ItemInstance>>;

function ctxOf(level: number, equipped: Equipped, firstRuns = true): LootRollCtx {
  const area = Math.max(2, Math.min(4, level - 1));
  return {
    areaId: 'courtyard', areaLevel: area, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0,
    knownVerses: [], firstRuns, playSec: 25, heroLevel: level, tf: 0, loadout: loadoutSummary(equipped), equipped,
  };
}

function urnItem(ledger: LootLedger, ctx: LootRollCtx, report = emptyRollReport()): ItemInstance {
  const out: Drop[] = [];
  rollDrops({ kind: 'urn', key: `cy:${ledger.run}:urn`, pos: { x: 13, y: 16.4 }, roomId: 0 }, ctx, ledger, out, { report });
  const d = out.find((x) => x.kind === 'item');
  if (!d || d.kind !== 'item') throw new Error('the urn rolled no item');
  return d.item;
}

function verdict(item: ItemInstance, level: number, equipped: Equipped, areaLevel: number): string {
  const hero = { level, equipped, areaLevel };
  const slot = compareSlot(item, hero);
  if (!slot) return 'none';
  const d = compareDeltas(item, slot, hero);
  return compareVerdict(d.strike, d.toughness);
}

describe('opening urn, first 5 runs (SPEC §1.3)', () => {
  it('the starter hero: every urn item over 300 seeds × Lv 1–3 is Magic+ and compares as ▲ (also one level later)', () => {
    const equipped: Equipped = { weapon: starterWeapon('starter') };
    const report = emptyRollReport();
    let n = 0;
    for (let seed = 1; seed <= 300; seed++) {
      for (const lv of [1, 2, 3]) {
        const ctx = ctxOf(lv, equipped);
        const item = urnItem(beginRun(createLedger(seed * 7919)), ctx, report);
        n++;
        expect(item.rarity).not.toBe('common');
        expect(item.requiredLevel).toBeLessThanOrEqual(lv);
        expect(verdict(item, lv, equipped, ctx.areaLevel)).toBe('upgrade');
        expect(verdict(item, lv + 1, equipped, ctx.areaLevel)).toBe('upgrade');
      }
    }
    expect(n).toBe(900);
    expect(report.urnFallbacks).toBe(0);
    // The rebuild is needed: the plain floored roll alone would miss ▲ often (stream F's smoke saw 4 misses in 5).
    expect(report.urnRebuilt).toBeGreaterThan(0);
  });

  it('a hero wearing Magic gear: the urn targets the remaining empty-or-Common slots and still compares as ▲', () => {
    const r = new Rng(5);
    const mk = (baseId: string, uid: string): ItemInstance => rollItem(r, {
      uid, rarity: 'magic', itemLevel: 3, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 3, playSec: 0, baseId,
    });
    const equipped: Equipped = { weapon: starterWeapon('starter'), helm: mk('kettle_hat', 'h'), chest: mk('studded_jack', 'c'), ring1: mk('band', 'r') };
    const report = emptyRollReport();
    for (let seed = 1; seed <= 150; seed++) {
      const ctx = ctxOf(3, equipped);
      const item = urnItem(beginRun(createLedger(seed)), ctx, report);
      expect(['helm', 'chest']).not.toContain(compareSlot(item, { level: 3, equipped, areaLevel: ctx.areaLevel }));
      expect(verdict(item, 3, equipped, ctx.areaLevel)).toBe('upgrade');
    }
    expect(report.urnFallbacks).toBe(0);
  });

  it('is deterministic and keyed: the same ledger and context give the same item, byte for byte', () => {
    const equipped: Equipped = { weapon: starterWeapon('starter') };
    for (let seed = 1; seed <= 40; seed++) {
      const a = urnItem(beginRun(createLedger(seed)), ctxOf(1, equipped));
      const b = urnItem(beginRun(createLedger(seed)), ctxOf(1, equipped));
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });

  it('after the first 5 runs the urn is an ordinary roll: no rebuild, no floor', () => {
    const equipped: Equipped = { weapon: starterWeapon('starter') };
    const report = emptyRollReport();
    let commons = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const item = urnItem(beginRun(createLedger(seed)), ctxOf(2, equipped, false), report);
      if (item.rarity === 'common') commons++;
    }
    expect(report.urnRebuilt).toBe(0);
    expect(report.urnFallbacks).toBe(0);
    expect(commons).toBeGreaterThan(0);
  });

  it('urnUpgradeScore keeps a margin over the ±3 % verdict', () => {
    expect(URN_UPGRADE_GAIN).toBeGreaterThan(0.03);
    const equipped: Equipped = { weapon: starterWeapon('starter') };
    // The starter weapon itself compared into its own slot is no upgrade.
    const s = urnUpgradeScore(starterWeapon('other'), { heroLevel: 1, areaLevel: 2, equipped });
    expect(s.ok).toBe(false);
  });
});
