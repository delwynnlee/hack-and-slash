/**
 * Item uids carry the hero's ledger seed (Inc 1 fixer, QA major "item uid uniqueness, silent item loss"; SPEC §2.7
 * r2.3). Before, uid = hashString64(key + ':' + i) with keys like 'cy:<run>:urn': every hero and device got the same
 * uids, so a hero re-created under the account's kept hero id (its document missing or unreadable) re-dropped the
 * uids its predecessor had salvaged, and `account.removedUids` suppressed them silently. Now
 * uid = hashString64(ledger.seed + ':' + key + ':' + i).
 */
import { describe, expect, it } from 'vitest';
import { createProfileService } from '../src/app/profile/ProfileService';
import { MemoryStorage } from '../src/persist/storage';
import { createArenaMap } from '../src/sim/arena';
import { createHero } from '../src/sim/hero/create';
import { itemUid, rollDrops } from '../src/sim/loot/drops';
import { createLedger } from '../src/sim/loot/ledger';
import { dropFrom, installLoot, lootStats, lootView } from '../src/sim/loot/runtime';
import type { Drop, LootRollCtx } from '../src/sim/loot/types';
import { World } from '../src/sim/world';

const ctx = (): LootRollCtx => ({
  areaId: 'courtyard', areaLevel: 3, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false,
  playSec: 100, heroLevel: 3, tf: 0.2, loadout: { weaponHands: 2, offhand: null, slotsEmpty: ['helm'], slotsCommon: ['weapon'] },
});

function uidsOf(seed: number, keys: string[]): string[] {
  const l = createLedger(seed);
  const out: Drop[] = [];
  for (const key of keys) rollDrops({ kind: 'chest', key, pos: { x: 0, y: 0 }, roomId: 0 }, ctx(), l, out);
  return out.flatMap((d) => (d.kind === 'item' ? [d.item.uid] : []));
}

describe('item uids are salted with the ledger seed', () => {
  it('two heroes (different seeds) rolling the same keys get disjoint uids; one hero is deterministic', () => {
    const keys = Array.from({ length: 300 }, (_, k) => `cy:${1 + (k % 7)}:chest${k}`);
    const a = uidsOf(11, keys), b = uidsOf(12, keys);
    expect(a.length).toBeGreaterThan(300);
    expect(a.filter((u) => b.includes(u))).toEqual([]);
    expect(uidsOf(11, keys)).toEqual(a);
    for (const u of a) expect(u).toMatch(/^[0-9a-z]{14}$/);
    expect(itemUid(11, 'cy:1:urn', 0)).not.toBe(itemUid(12, 'cy:1:urn', 0));
  });

  it("a hero re-created under the kept hero id still gets its run-1 urn item (not suppressed by the old hero's salvage)", () => {
    const s = new MemoryStorage();
    const runUrn = (p: ReturnType<typeof createProfileService>) => {
      const info = p.beginRun('courtyard');
      const w = new World(createArenaMap(), 11);
      const sp = w.map.playerSpawn;
      createHero(w, { x: sp.x, y: sp.y }, p.heroSpec(null));
      installLoot(w, {
        ledger: info.ledger, sink: p.lootSink(), filter: { commonBelow: 0, magicBelow: 0 }, gather: false, autoPickup: false,
        ctx: { areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: info.firstRuns },
      });
      dropFrom(w, { kind: 'urn', key: `cy:${info.run}:urn`, pos: { x: sp.x + 6, y: sp.y }, roomId: 0 });
      return { w, info };
    };
    const p = createProfileService({ storage: s, seed: () => 1, now: () => 1 });
    p.load();
    const first = runUrn(p);
    const g = lootView(first.w)!.ground[0];
    expect(p.lootSink().tryTakeItem(g.item)).toBe(true);
    p.savePoint('menu');
    expect(p.actions.salvage([g.item.uid]).ok).toBe(true);
    const heroId = p.view().heroId;
    s.removeItem(`hc.hero.${heroId}.a`);
    s.removeItem(`hc.hero.${heroId}.b`);
    const q = createProfileService({ storage: s, seed: () => 2, now: () => 2 });
    expect(q.load().source).toBe('new');
    expect(q.view().heroId).toBe(heroId);
    const second = runUrn(q);
    expect(second.info.run).toBe(1);
    expect(lootView(second.w)!.ground).toHaveLength(1);
    expect(lootStats(second.w)!.suppressedDuplicates).toBe(0);
    expect(lootView(second.w)!.ground[0].item.uid).not.toBe(g.item.uid);
  });
});
