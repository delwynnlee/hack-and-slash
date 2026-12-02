/**
 * M2 audio (SPEC §7.7, §11.3; stream F): loot FX → sounds (drop by rarity, the rising gather cascade, pickup,
 * reveal, the throttled bag-full, currency), the loot haptics (best effort), the dungeon branch of combat
 * intensity (the lab unchanged), the real Inc 1 recipes and the boot-bake budget (≤ M1 + 25 %, baked after
 * every M1 sound), and the bake-time counter that report v3 prints.
 */
import { describe, expect, it } from 'vitest';
import { BakeScheduler } from '../src/audio/engine/BakeScheduler';
import {
  BAG_FULL_SEC, createLootRouteState, dropSound, GATHER_MAX_STEPS, GATHER_RESET_SEC, routeFx, routeLootFx, type FxSink,
} from '../src/audio/engine/fxRouting';
import { Haptics, LOOT_HAPTICS } from '../src/audio/Haptics';
import type { HapticDriver } from '../src/audio/haptics/drivers';
import type { HapticPattern } from '../src/audio/haptics/patterns';
import { combatIntensity, DUNGEON_EXPLORE, DUNGEON_FIGHT_BASE } from '../src/audio/policy/intensity';
import { BAKE_ORDER, BANK_IDS, SOUNDS } from '../src/audio/synth/catalog';
import { M2_SFX_IDS, M2_STUB_IDS, STUB_DURATION } from '../src/audio/synth/recipes/m2stubs';
import { renderSound } from '../src/audio/synth/render';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import type { FxEvent, Rarity } from '../src/sim/types';

type Call = [string, unknown, number, number];
function sink(): FxSink & { calls: Call[] } {
  const calls: Call[] = [];
  return { calls, play: (id, pos, volume, pitch) => { calls.push([id, pos, volume, pitch]); } };
}

const loot = (phase: Extract<FxEvent, { type: 'loot' }>['phase'], rarity: Rarity = 'common', extra: Partial<Extract<FxEvent, { type: 'loot' }>> = {}): FxEvent =>
  ({ type: 'loot', phase, gid: 1, uid: 'u1', rarity, veiled: false, pos: { x: 2, y: 3 }, ...extra });

const REAL_INC1: readonly string[] = [
  'loot_drop_common', 'loot_drop_magic', 'loot_drop_rare', 'loot_drop_legendary', 'loot_drop_mythic', 'loot_pickup', 'loot_gather',
  'loot_reveal', 'currency_pickup', 'ui_bag_full', 'ui_equip', 'chest_open', 'urn_break', 'level_up', 'forge_salvage',
];

describe('routeLootFx: loot FX → sounds', () => {
  it('a drop plays its rarity (veiled = the Legendary bell); pickups, reveals and currency play their sounds', () => {
    const s = sink();
    const st = createLootRouteState();
    routeLootFx([
      loot('drop', 'common'), loot('drop', 'magic'), loot('drop', 'rare'), loot('drop', 'legendary'), loot('drop', 'mythic'),
      loot('drop', 'rare', { veiled: true }), loot('land', 'rare'), loot('pickup', 'magic', { method: 'walk' }), loot('pickup', 'rare', { method: 'tap' }),
      loot('reveal', 'legendary', { veiled: true }), { type: 'currency', phase: 'pickup', gid: 2, id: 'ash', amount: 3, pos: { x: 0, y: 0 } },
      { type: 'currency', phase: 'drop', gid: 3, id: 'ash', amount: 3, pos: { x: 0, y: 0 } },
    ], s, st, 10);
    expect(s.calls.map((c) => c[0])).toEqual([
      'loot_drop_common', 'loot_drop_magic', 'loot_drop_rare', 'loot_drop_legendary', 'loot_drop_mythic', 'loot_drop_legendary',
      'loot_pickup', 'loot_pickup', 'loot_reveal', 'currency_pickup',
    ]);
    expect(s.calls[0][1]).toEqual({ x: 2, y: 3 }); // drops are positioned
    expect(dropSound('set', false)).toBe('loot_drop_legendary');
  });

  it('the gather cascade rises one semitone per item, caps, and resets after a pause; gathered pickups add nothing', () => {
    const s = sink();
    const st = createLootRouteState();
    for (let i = 0; i < GATHER_MAX_STEPS + 3; i++) routeLootFx([loot('gather'), loot('pickup', 'common', { method: 'gather' })], s, st, 1 + i * 0.05);
    const pitches = s.calls.map((c) => c[3]);
    expect(s.calls.every((c) => c[0] === 'loot_gather')).toBe(true);
    expect(pitches[0]).toBe(1);
    expect(pitches[1]).toBeCloseTo(2 ** (1 / 12), 9);
    for (let i = 1; i < GATHER_MAX_STEPS; i++) expect(pitches[i]).toBeGreaterThan(pitches[i - 1]);
    expect(pitches[pitches.length - 1]).toBeCloseTo(2 ** (GATHER_MAX_STEPS / 12), 9);
    s.calls.length = 0;
    routeLootFx([loot('gather')], s, st, 100 + GATHER_RESET_SEC);
    expect(s.calls[0][3]).toBe(1);
  });

  it('"bag full" plays at most once per BAG_FULL_SEC', () => {
    const s = sink();
    const st = createLootRouteState();
    routeLootFx([loot('bagFull'), loot('bagFull')], s, st, 0);
    routeLootFx([loot('bagFull')], s, st, BAG_FULL_SEC - 0.1);
    routeLootFx([loot('bagFull')], s, st, BAG_FULL_SEC + 0.1);
    expect(s.calls.map((c) => c[0])).toEqual(['ui_bag_full', 'ui_bag_full']);
  });

  it('the M1 router ignores loot FX (no double sounds)', () => {
    const s = sink();
    routeFx([loot('drop', 'rare'), loot('pickup', 'rare')], s);
    expect(s.calls).toEqual([]);
  });
});

describe('Haptics: loot (best effort, SPEC §7.7)', () => {
  function haptics(): { h: Haptics; played: HapticPattern[] } {
    const played: HapticPattern[] = [];
    const driver: HapticDriver = { kind: 'vibrate', play: (p) => { played.push(p); }, dispose: () => undefined };
    let t = 0;
    return { h: new Haptics(DEFAULT_SETTINGS, driver, () => (t += 1000)), played };
  }

  it('Rare drop light, veiled drop medium, a walk-over reveal medium, level-up medium; Commons and Magics none', () => {
    const { h, played } = haptics();
    h.handleFx([loot('drop', 'common'), loot('drop', 'magic')]);
    expect(played).toEqual([]);
    h.handleFx([loot('drop', 'rare')]);
    h.handleFx([loot('drop', 'legendary', { veiled: true })]);
    h.handleFx([loot('reveal', 'legendary', { veiled: true })]);
    h.handleFx([{ type: 'level', entityId: 1, level: 3 }]);
    expect(played).toEqual([LOOT_HAPTICS.rareDrop, LOOT_HAPTICS.veiledDrop, LOOT_HAPTICS.walkReveal, LOOT_HAPTICS.levelUp]);
  });

  it("the bag and the reveal tap are single-pulse presses inside the gesture", () => {
    const { h, played } = haptics();
    expect(h.press('bag')).toBe(true);
    expect(h.press('loot')).toBe(true);
    h.handleFx([loot('reveal', 'legendary', { method: 'tap' })]);
    expect(played).toEqual(['light', 'heavy']);
  });
});

describe('combatIntensity: the dungeon branch (SPEC §11.3)', () => {
  it('dungeon worlds: encounters hotter, exploring quieter, run end silent; the lab unchanged', () => {
    const dungeon = { mode: 'dungeon' as const, dungeon: undefined };
    expect(combatIntensity({ ...dungeon, phase: 'fighting', enemiesAlive: 0 })).toBe(DUNGEON_FIGHT_BASE);
    expect(combatIntensity({ ...dungeon, phase: 'fighting', enemiesAlive: 3 })).toBeCloseTo(DUNGEON_FIGHT_BASE + 0.21, 9);
    expect(combatIntensity({ ...dungeon, phase: 'intermission', enemiesAlive: 0 })).toBe(DUNGEON_EXPLORE);
    expect(combatIntensity({ ...dungeon, phase: 'victory', enemiesAlive: 0 })).toBe(0);
    expect(combatIntensity({ ...dungeon, phase: 'defeat', enemiesAlive: 2 })).toBe(0);
    // The lab (mode 'lab' or absent): exactly M1.
    expect(combatIntensity({ phase: 'fighting', enemiesAlive: 3 })).toBeCloseTo(0.45 + 0.21, 9);
    expect(combatIntensity({ mode: 'lab', phase: 'intermission', enemiesAlive: 0 })).toBe(0.15);
    expect(combatIntensity({ mode: 'lab', phase: 'intro', enemiesAlive: 0 })).toBe(0.15);
  });
});

describe('Inc 1 recipes and the boot-bake budget', () => {
  it('the 15 Inc 1 ids have real recipes (not stubs) and render audibly', () => {
    for (const id of REAL_INC1) {
      expect(M2_STUB_IDS as readonly string[]).not.toContain(id);
      const def = SOUNDS[id as keyof typeof SOUNDS];
      expect(def.duration, id).toBeGreaterThan(STUB_DURATION);
      const buf = renderSound(id, def, 0);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
      expect(peak, id).toBeGreaterThan(0.05);
    }
  });

  it('every M2 sound bakes after every M1 sound, and the M2 bake adds ≤ 25 % samples to M1 (SPEC §11.3)', () => {
    const m2 = new Set<string>(M2_SFX_IDS);
    const lastM1 = Math.max(...BAKE_ORDER.map((id, i) => (m2.has(id) ? -1 : i)));
    const firstM2 = Math.min(...BAKE_ORDER.map((id, i) => (m2.has(id) ? i : Infinity)));
    expect(firstM2).toBeGreaterThan(lastM1);
    let m1Samples = 0, m2Samples = 0;
    for (const id of BANK_IDS) {
      const d = SOUNDS[id];
      const n = d.duration * d.rate * d.variations;
      if (m2.has(id)) m2Samples += n; else m1Samples += n;
    }
    expect(m2Samples / m1Samples).toBeLessThanOrEqual(0.25);
  });

  it('BakeScheduler counts the milliseconds of baking work (report v3 "boot bake")', () => {
    let now = 0;
    const deferred: (() => void)[] = [];
    const sch = new BakeScheduler({ budgetMs: 4, gapMs: 1, now: () => now, defer: (fn) => { deferred.push(fn); } });
    let steps = 0;
    sch.enqueue({ key: 'a', step: () => { now += 3; return ++steps >= 3; } });
    sch.enqueue({ key: 'b', step: () => { now += 2; return true; } });
    while (deferred.length > 0) deferred.shift()?.();
    expect(sch.pending).toBe(0);
    expect(sch.busyMs).toBe(11);
    sch.enqueue({ key: 'c', step: () => { now += 5; return true; } });
    sch.flushAll();
    expect(sch.busyMs).toBe(16);
  });
});
