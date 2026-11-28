/**
 * Hero XP (SPEC §5.2, §5.3; GAME_BALANCE §7; M2_PLAN §2.8 C xp-curve): the curve table to Lv 20 (cumulative
 * 15 610, XP stops at the cap), `grantXp` level-ups (several in one grant, fractional kill XP kept), growth +12
 * life / +2 armour / +1 poise per level (Lv 20: 348 base life), full life and no flask refill on level-up, the
 * events and FX, and the lab Revenant gaining nothing.
 */
import { describe, expect, it } from 'vitest';
import { HERO_LEVEL_CAP, LEVEL_GROWTH, cumulativeXp, xpToNextLevel } from '../src/content/classes/revenant';
import { starterKitWeapon } from '../src/meta/profile';
import { createArenaMap } from '../src/sim/arena';
import { createHero } from '../src/sim/hero/create';
import { clampHeroXp, grantXp, xpToNext } from '../src/sim/hero/xp';
import { killXp } from '../src/sim/loot/hero';
import { createPlayer } from '../src/sim/player/create';
import type { FxEvent } from '../src/sim/types';
import { World } from '../src/sim/world';

const TABLE = [200, 230, 260, 300, 340, 390, 450, 520, 590, 670, 760, 870, 980, 1110, 1250, 1400, 1570, 1760, 1960];
const CUMULATIVE = [0, 200, 430, 690, 990, 1330, 1720, 2170, 2690, 3280, 3950, 4710, 5580, 6560, 7670, 8920, 10320, 11890, 13650, 15610];

function hero(level = 1, xp = 0) {
  const w = new World(createArenaMap(), 11);
  const fx: FxEvent[] = [];
  const origEmit = w.emitFx.bind(w);
  w.emitFx = (e: FxEvent) => { fx.push(e); origEmit(e); };
  const e = createHero(w, { x: 13, y: 13 }, { heroId: 'x', level, xp, equipped: { weapon: starterKitWeapon('x', 0) }, carry: null });
  return { w, e, fx };
}

describe('XP curve (SPEC §5.2)', () => {
  it('matches the table to Lv 20, cumulative 15 610, 0 at the cap', () => {
    expect(TABLE.map((_, i) => xpToNext(i + 1))).toEqual(TABLE);
    expect(TABLE.map((_, i) => xpToNextLevel(i + 1))).toEqual(TABLE);
    expect(CUMULATIVE.map((_, i) => cumulativeXp(i + 1))).toEqual(CUMULATIVE);
    expect(HERO_LEVEL_CAP).toBe(20);
    expect(xpToNext(20)).toBe(0);
    expect(xpToNext(25)).toBe(0);
    expect(xpToNext(0)).toBe(200);
    expect(clampHeroXp(3, 999)).toBeLessThan(260);
    expect(clampHeroXp(20, 50)).toBe(0);
    expect(clampHeroXp(2, -5)).toBe(0);
  });

  it('monster XP formula: area factor × level gap (A computes it, C grants it)', () => {
    expect(killXp(10, 5, 5)).toBeCloseTo(10 * 1.48, 9);
    expect(killXp(10, 1, 4)).toBeCloseTo(10 * 1.36, 9);          // |L − a| = 3: no gap penalty
    expect(killXp(10, 1, 8)).toBeCloseTo(10 * 1.84 * 0.68, 9);   // gap 1 − 0.08 × (7 − 3)
    expect(killXp(10, 20, 2)).toBeCloseTo(10 * 1.12 * 0.25, 9);  // floor 0.25
  });
});

describe('grantXp and level growth (SPEC §5.3)', () => {
  it('levels up with full life, growth, events, FX and no flask refill', () => {
    const { w, e, fx } = hero();
    const ups: number[] = [];
    const gains: number[] = [];
    w.events.on('levelUp', ({ level }) => ups.push(level));
    w.events.on('xpGained', ({ amount }) => gains.push(amount));
    e.health!.hp = 30;
    e.player!.potionCharges = 1;
    expect(grantXp(w, e, 150)).toBe(0);
    expect(e.player!.xp).toBe(150);
    expect(e.player!.level).toBe(1);
    expect(grantXp(w, e, 60.5)).toBe(1);
    expect(e.player!.level).toBe(2);
    expect(e.player!.xp).toBeCloseTo(10.5, 9);
    expect(e.player!.xpToNext).toBe(230);
    expect(e.health!.max).toBe(132);
    expect(e.health!.hp).toBe(132);
    expect(e.stats!.get('armor')).toBe(22);
    expect(e.poise!.max).toBe(61);
    expect(e.player!.potionCharges).toBe(1);
    expect(ups).toEqual([2]);
    expect(gains).toEqual([150, 60.5]);
    expect(fx.some((f) => f.type === 'level' && f.level === 2)).toBe(true);
    expect(fx.some((f) => f.type === 'sfx' && f.id === 'level_up')).toBe(true);
    expect(fx.some((f) => f.type === 'announce' && f.style === 'level' && f.text === 'Level 2')).toBe(true);
  });

  it('several levels in one grant; XP stops at Lv 20 with 348 base life', () => {
    const { w, e } = hero();
    const ups: number[] = [];
    w.events.on('levelUp', ({ level }) => ups.push(level));
    expect(grantXp(w, e, 700)).toBe(3);          // 200 + 230 + 260 = 690
    expect(ups).toEqual([2, 3, 4]);
    expect(e.player!.xp).toBeCloseTo(10, 9);
    expect(grantXp(w, e, 1e6)).toBe(16);
    expect(e.player!.level).toBe(20);
    expect(e.player!.xp).toBe(0);
    expect(e.player!.xpToNext).toBe(0);
    expect(e.health!.max).toBe(120 + 19 * (LEVEL_GROWTH.maxLife ?? 0));
    expect(e.health!.max).toBe(348);
    expect(grantXp(w, e, 500)).toBe(0);
    expect(e.player!.xp).toBe(0);
  });

  it('fractional kill XP adds up exactly (3 decimals) and survives a rebuild', () => {
    const { w, e } = hero();
    for (let i = 0; i < 59; i++) grantXp(w, e, 3.36);        // husk at area 2
    expect(e.player!.level).toBe(1);
    expect(e.player!.xp).toBeCloseTo(198.24, 9);
    const { e: e2 } = hero(1, e.player!.xp ?? 0);
    expect(e2.player!.xp).toBeCloseTo(198.24, 9);
  });

  it('ignores the lab Revenant, bad amounts and a dead hero keeps its life', () => {
    const w = new World(createArenaMap(), 2);
    const lab = createPlayer(w, { x: 13, y: 13 }, 'hollow');
    expect(grantXp(w, lab, 500)).toBe(0);
    expect(lab.player!.xp).toBeUndefined();
    const { w: w2, e } = hero();
    expect(grantXp(w2, e, Number.NaN)).toBe(0);
    expect(grantXp(w2, e, -5)).toBe(0);
    expect(grantXp(w2, e, Infinity)).toBe(0);
    e.alive = false;
    e.health!.hp = 0;
    expect(grantXp(w2, e, 250)).toBe(1);
    expect(e.health!.hp).toBe(0);
  });

  it('a hero created at a level carries the growth of that level', () => {
    const { e } = hero(10, 37);
    expect(e.player!.level).toBe(10);
    expect(e.player!.xp).toBe(37);
    expect(e.player!.xpToNext).toBe(670);
    expect(e.health!.max).toBe(120 + 9 * 12);
    expect(e.health!.hp).toBe(e.health!.max);
    expect(e.stats!.get('armor')).toBe(20 + 9 * 2);
  });
});
