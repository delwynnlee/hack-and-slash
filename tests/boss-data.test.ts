/**
 * The Ashen Vigil's data against the SPEC §6.12 readability and damage rules (M2_PLAN §4.7 C8; owner: stream B).
 *
 * Recomputes the SPEC §6.12 "share of on-curve life" table from the boss data (content/dungeons/ossuary/boss.ts) and two
 * on-curve heroes at Descents I (area 5) and V (area 16):
 *  - the SPEC's REFERENCE hero (life 210 / armour 95 / fire res 10 % at Descent I; 400 / 210 / 25 % at Descent V) with the
 *    game's own armour and resistance formulas — the table must come out as printed (± 1 point): a drift guard between
 *    the SPEC and the data;
 *  - C's on-curve hero (tests/balance/curveHero.ts: `curveSheet(area)`, level a + 1, best-of-12 real gear, the median over
 *    7 gear seeds) at EVERY Descent's Vigil area (5, 8, 11, 14, 16) with C's shared formulas (`hitTaken`, `lifeShare`);
 *    and one concrete curve hero at Descents I and V through the REAL pipeline: the Vigil built by `createEnemy` at its
 *    area, the hero by `createHero`, every hit by `previewHitTotal` (no RNG, no state).
 * Asserted for all of them: every light ≤ 20 % of life; every heavy (impact + its own DoT) 25–75 %; a full
 * Cleave chain ≤ 75 %; ground damage ≤ 8 % of life per second. And from the data: every attack ≥ 10 damage has a
 * ground telegraph, wind-ups ≥ 0.45 s, heavies ≥ 0.8 s (the behaviour builds its telegraphs from these wind-ups —
 * tests/boss-script.test.ts checks the live telegraphs).
 */
import { describe, expect, it } from 'vitest';
import { VIGIL_ATTACKS, VIGIL_DEF_ID, VIGIL_LANE, VIGIL_STATS, VIGIL_VIEW_BOX } from '../src/content/dungeons/ossuary/boss';
import { vigilArea } from '../src/content/dungeons/ossuary/descents';
import { ENEMIES, HUSK } from '../src/content/enemies';
import { createArenaMap } from '../src/sim/arena';
import { armorReduction, previewHitTotal, resistMultiplier } from '../src/sim/damage';
import { emberLaneSpec } from '../src/sim/dungeon/vigil';
import { inVigilViewBox, vigilSpec } from '../src/sim/enemies/behaviours/bossVigil';
import { areaFactors } from '../src/sim/enemies/elites';
import { createEnemy } from '../src/sim/enemies/factory';
import { MIN_HEAVY_WINDUP, MIN_WINDUP, meleeSpec } from '../src/sim/enemies/kit';
import { createHero } from '../src/sim/hero/create';
import type { DamageSpec, DamageType, Entity } from '../src/sim/types';
import { World } from '../src/sim/world';
import { vigilCurveHero } from './balance/bossRun';
import { CURVE_VIGIL, areaDamage, curveHero, curveSheet, hitTaken, lifeShare } from './balance/curveHero';
import type { CurveStats } from './balance/curveHero';

/** SPEC §6.12 table (% of on-curve life): [Descent I, Descent V]. */
const SPEC_TABLE = {
  bash: [11, 13], cleave: [55, 62], chainHit: [32, 36], chainBoth: [64, 72], sweep: [39, 43], brand: [37, 35], lanePerSec: [6, 6], claw: [7, 8],
} as const;
const REFERENCE = { 1: { life: 210, armour: 95, fire: 0.10 }, 5: { life: 400, armour: 210, fire: 0.25 } } as const;

type Shares = Record<keyof typeof SPEC_TABLE, number>;

/** % of `life` per attack, from a function giving the damage of a spec. */
function shares(life: number, area: number, hit: (spec: DamageSpec) => number): Shares {
  const f = areaFactors(area).damage;
  const pc = (x: number): number => (100 * x) / life;
  const a = VIGIL_ATTACKS;
  const brand = vigilSpec(a.brand, f);
  const burn = brand.statuses![0];
  // Ember Brand's Burn: unscaled fire DoT ticks, magnitude per second × its duration (resistances apply, armour not).
  const burnTotal = hit({ base: { fire: burn.magnitude * burn.duration }, tags: ['dot'], canCrit: false, stagger: 0, knockback: 0, unscaled: true });
  const lanePerSec = hit(emberLaneSpec(area)) / VIGIL_LANE.tickSec;
  const chain = hit(vigilSpec(a.chain, f));
  return {
    bash: pc(hit(vigilSpec(a.bash, f))), cleave: pc(hit(vigilSpec(a.cleave, f))), chainHit: pc(chain), chainBoth: pc(2 * chain),
    sweep: pc(hit(vigilSpec(a.sweep, f))), brand: pc(hit({ ...brand, statuses: undefined }) + burnTotal), lanePerSec: pc(lanePerSec),
    claw: pc(hit(meleeSpec(HUSK.tuning.clawDamage, HUSK.tuning.clawStagger, HUSK.tuning.clawKnockback, 'husk.claw'))),
  };
}

/**
 * A hit's damage to an on-curve hero by C's shared formulas (curveHero.ts `hitTaken`: armour vs physical hits, the
 * resistance vs fire, × damageTaken). DoT ticks are unscaled (the area factor is already in their base) and take no armour.
 */
function formulaHit(h: CurveStats, area: number): (spec: DamageSpec) => number {
  const f = areaDamage(area);
  return (spec) => {
    let t = 0;
    for (const [type, amount] of Object.entries(spec.base) as [DamageType, number][]) {
      const raw = amount * (spec.unscaled ? 1 : f);
      t += spec.tags.includes('dot') && type === 'physical' ? raw * (h.damageTaken || 1) : hitTaken(h, raw, type);
    }
    return t;
  };
}

/** The bounds of SPEC §6.12 (and M2_PLAN §4.7) on a share table. */
function assertBounds(s: Shares, tag: string): void {
  for (const k of ['bash', 'claw'] as const) expect(s[k], `${tag} light ${k}`).toBeLessThanOrEqual(20);
  for (const k of ['cleave', 'chainHit', 'sweep', 'brand'] as const) {
    expect(s[k], `${tag} heavy ${k}`).toBeGreaterThanOrEqual(25);
    expect(s[k], `${tag} heavy ${k}`).toBeLessThanOrEqual(75);
  }
  expect(s.chainBoth, `${tag} full Cleave chain`).toBeLessThanOrEqual(75);
  expect(s.lanePerSec, `${tag} ground damage per second`).toBeLessThanOrEqual(8);
}

describe('the SPEC §6.12 table against the reference on-curve hero (data = SPEC, ± 1 point)', () => {
  for (const descent of [1, 5] as const) {
    it(`Descent ${descent === 1 ? 'I' : 'V'} (area ${vigilArea(descent)})`, () => {
      const ref = REFERENCE[descent];
      const f = areaFactors(vigilArea(descent)).damage;
      // The game's formulas: the Vigil's damage pool is the area factor only (no elite multiplier); armour vs physical
      // hits (hit-size dependent), resistances vs fire; DoT ticks bypass armour.
      const hit = (spec: DamageSpec): number => {
        const scale = spec.unscaled ? 1 : f;
        let t = 0;
        for (const [type, amount] of Object.entries(spec.base) as [string, number][]) {
          const x = amount * scale;
          if (type === 'physical') t += spec.tags.includes('dot') ? x : x * (1 - armorReduction(ref.armour, x));
          else t += x * resistMultiplier(type === 'fire' ? ref.fire : 0, 0);
        }
        return t;
      };
      const s = shares(ref.life, vigilArea(descent), hit);
      const col = descent === 1 ? 0 : 1;
      for (const k of Object.keys(SPEC_TABLE) as (keyof typeof SPEC_TABLE)[]) {
        expect(Math.abs(s[k] - SPEC_TABLE[k][col]), `${k}: ${s[k].toFixed(1)} % vs the SPEC's ${SPEC_TABLE[k][col]} %`).toBeLessThanOrEqual(1);
      }
      assertBounds(s, `reference D${descent}`);
    });
  }
});

describe("the bounds against C's on-curve hero (tests/balance/curveHero.ts curveSheet: the median over 7 gear seeds), every Descent", () => {
  for (const { descent, area } of CURVE_VIGIL) {
    it(`Descent ${descent} (area ${area}): lights <= 20 %, heavies 25-75 %, the chain <= 75 %, ground <= 8 % / s`, () => {
      const h = curveSheet(area);
      const f = areaDamage(area);
      const s = shares(h.life, area, formulaHit(h, area));
      console.log(`D${descent} curveSheet Lv ${h.level} life ${h.life.toFixed(0)} armour ${h.armour.toFixed(0)} fire res ${(100 * h.resFire).toFixed(0)} %: `
        + Object.entries(s).map(([k, v]) => `${k} ${v.toFixed(1)} %`).join(', '));
      expect(h.level).toBe(area + 1);
      // C's own share helper agrees with this table for a plain physical hit.
      expect(s.cleave).toBeCloseTo(100 * lifeShare(h, VIGIL_ATTACKS.cleave.damage * f, 'physical'), 6);
      assertBounds(s, `curve D${descent}`);
    });
  }

  for (const descent of [1, 5] as const) {
    it(`Descent ${descent === 1 ? 'I' : 'V'}: one concrete curve hero through the REAL pipeline (createEnemy at the area, createHero, previewHitTotal)`, () => {
      const w = new World(createArenaMap(), 7);
      const spec = vigilCurveHero(descent);
      const hero = createHero(w, { x: 8, y: 8 }, spec);
      const area = vigilArea(descent);
      const boss: Entity = createEnemy(w, VIGIL_DEF_ID, { x: 9.5, y: 8 }, { areaLevel: area, rank: 'boss' });
      const rng = w.rng.state;
      const s = shares(hero.health!.max, area, (sp) => previewHitTotal(w, boss, hero, sp, { x: -1, y: 0 }));
      expect(w.rng.state).toBe(rng); // preview purity: no RNG
      // The pipeline equals C's formulas for this hero on every row (the area factor is the Vigil's only damage
      // multiplier; the pipeline rounds each hit to 0.1), so the median-sheet bounds above hold for the live game.
      const c = curveHero(area, 1);
      expect(hero.health!.max).toBeCloseTo(c.life, 6);
      const formula = shares(c.life, area, formulaHit(c, area));
      for (const k of Object.keys(formula) as (keyof Shares)[]) expect(s[k], `${k} D${descent}`).toBeCloseTo(formula[k], 0);
      expect(s.cleave).toBeCloseTo(100 * lifeShare(c, VIGIL_ATTACKS.cleave.damage * areaDamage(area), 'physical'), 1);
    });
  }
});

describe('telegraphs and wind-ups from the data (SPEC §6.12 readability; M1 combat rules)', () => {
  it('every Vigil attack >= 10 damage has a ground telegraph; wind-ups >= 0.45 s; heavies >= 0.8 s (each hit of the chain)', () => {
    for (const a of Object.values(VIGIL_ATTACKS)) {
      expect(a.windups.length, a.id).toBeGreaterThan(0);
      for (const t of a.windups) {
        expect(t, `${a.id} wind-up`).toBeGreaterThanOrEqual(MIN_WINDUP);
        if (a.klass === 'heavy') expect(t, `${a.id} heavy wind-up`).toBeGreaterThanOrEqual(MIN_HEAVY_WINDUP);
      }
      // Every one of them deals >= 10 at area 1 and is telegraphed by its shape (cone / line / circles) for its wind-up.
      expect(a.damage, a.id).toBeGreaterThanOrEqual(10);
      expect(['cone', 'line', 'circles']).toContain(a.shape.kind);
    }
    // The table's classes and wind-ups as written in SPEC §6.12.
    expect(Object.values(VIGIL_ATTACKS).map((a) => [a.id, a.klass, a.windups, a.damage, a.type, a.phases])).toEqual([
      ['bash', 'light', [0.5], 18, 'physical', [1, 2]], ['cleave', 'heavy', [1.0], 72, 'physical', [1]],
      ['chain', 'heavy', [1.0, 0.8], 44, 'physical', [2]], ['sweep', 'heavy', [0.9], 52, 'physical', [1, 2]],
      ['brand', 'heavy', [1.1], 32, 'fire', [2]],
    ]);
    expect(VIGIL_ATTACKS.bash.shape).toEqual({ kind: 'cone', radius: 2.0, halfAngle: Math.PI / 4 });
    expect(VIGIL_ATTACKS.cleave.shape).toEqual({ kind: 'line', length: 3.2, width: 1.2 });
    expect(VIGIL_ATTACKS.sweep.shape).toMatchObject({ kind: 'cone', radius: 2.6 });
    expect(VIGIL_ATTACKS.sweep.shape.kind === 'cone' && Math.round((VIGIL_ATTACKS.sweep.shape.halfAngle * 180) / Math.PI)).toBe(110);
    expect(VIGIL_ATTACKS.brand).toMatchObject({ shape: { kind: 'circles', radius: 1.4, count: 3 }, burn: { duration: 3, perSecond: 6 }, lags: [0, 0.4, 0.8] });
    // Ground hazard: a 1.2 s line telegraph, 1.4 wide, burning 3 s at 8 / s in 0.5 s ticks (ticks of 4 at area 1 < 10).
    expect(VIGIL_LANE).toMatchObject({ telegraphSec: 1.2, width: 1.4, burnSec: 3, perSecond: 8, tickSec: 0.5, everySec: 8 });
    expect(VIGIL_LANE.telegraphSec).toBeGreaterThanOrEqual(MIN_HEAVY_WINDUP);
    // The choir's husk claw (M1): 12 damage, 0.55 s wind-up, telegraphed by the swarmer.
    expect([HUSK.tuning.clawDamage, HUSK.tuning.clawWindup]).toEqual([12, 0.55]);
  });

  it('the def: Grave Knight rig, boss behaviour, life / poise / armour from VIGIL_STATS, guard 60° / 50 %, XP 150', () => {
    const d = ENEMIES[VIGIL_DEF_ID];
    expect(d).toMatchObject({ rig: 'grave_knight', behaviour: 'boss_vigil', maxLife: VIGIL_STATS.maxLife, maxPoise: 270, armor: 45, xp: 150 });
    expect(Math.round((d.guard!.halfAngle * 180) / Math.PI)).toBe(60);
    expect(d.guard!.reduction).toBe(0.5);
    // SPEC §6.12 "[est, tuned by the curve harness to TTK 80 ± 20 s]": life is the tuned knob (boss.sim).
    expect(VIGIL_STATS.maxLife).toBe(3400);
  });

  it('the view box (±9 × 4.5 u along the screen axes) holds a heavy in reach and excludes a far Vigil', () => {
    expect(VIGIL_VIEW_BOX).toEqual({ halfW: 9, halfH: 4.5 });
    const hero = { x: 10, y: 10 };
    // Screen-horizontal (dx = −dy): 9 u along that axis is inside, 10 is not.
    const along = (h: number, v: number): { x: number; y: number } => ({ x: hero.x + (h + v) / Math.SQRT2, y: hero.y + (v - h) / Math.SQRT2 });
    expect(inVigilViewBox(along(9, 0), hero)).toBe(true);
    expect(inVigilViewBox(along(9.2, 0), hero)).toBe(false);
    expect(inVigilViewBox(along(0, 4.5), hero)).toBe(true);
    expect(inVigilViewBox(along(0, 4.7), hero)).toBe(false);
    // Every melee heavy's reach (≤ 3.2 u + a body) lies inside the box in every direction.
    for (let a = 0; a < 2 * Math.PI; a += Math.PI / 16) expect(inVigilViewBox({ x: hero.x + Math.cos(a) * 4, y: hero.y + Math.sin(a) * 4 }, hero)).toBe(true);
  });
});
