import { describe, expect, it } from 'vitest';
import { ARMOR_CAP, armorReduction, computeHit, computeHitDetailed, isGuarded, resistMultiplier, wrathBonus } from '../src/sim/damage';
import type { HitDetail } from '../src/sim/damage';
import { applyStatus } from '../src/sim/status';
import { makeWorld, spawnFighter, spawnPlayer, spec } from './helpers/combatHarness';

const blankDetail = (): HitDetail => ({ guarded: false, blockedAmount: 0, preMitigation: 0 });

describe('armorReduction', () => {
  it('is hit-size dependent: A / (A + 10 × raw)', () => {
    expect(armorReduction(20, 10)).toBeCloseTo(20 / 120, 9);
    expect(armorReduction(20, 2)).toBeCloseTo(0.5, 9);
    expect(armorReduction(700, 100)).toBeCloseTo(700 / 1700, 9);
  });
  it('caps at 0.85 and is 0 without armour', () => {
    expect(armorReduction(10000, 1)).toBe(ARMOR_CAP);
    expect(armorReduction(0, 50)).toBe(0);
    expect(armorReduction(-5, 50)).toBe(0);
  });
  it('bigger hits pierce more armour', () => {
    expect(armorReduction(100, 50)).toBeLessThan(armorReduction(100, 5));
  });
});

describe('resistMultiplier', () => {
  it('1 − (min(res, 0.75) − pen)', () => {
    expect(resistMultiplier(0.5, 0)).toBeCloseTo(0.5, 9);
    expect(resistMultiplier(0.9, 0)).toBeCloseTo(0.25, 9);
    expect(resistMultiplier(0.9, 0.2)).toBeCloseTo(0.45, 9);
    expect(resistMultiplier(0, 0.3)).toBeCloseTo(1.3, 9);
  });
  it('negative resistance floors at -1', () => {
    expect(resistMultiplier(-1, 0)).toBeCloseTo(2, 9);
    expect(resistMultiplier(-5, 0)).toBeCloseTo(2, 9);
  });
});

describe('computeHit basics', () => {
  it('applies raw damage when neither side has modifiers and does not mutate the target', () => {
    const w = makeWorld();
    const a = spawnPlayer(w), t = spawnFighter(w, { life: 50 });
    const r = computeHit(w, a, t, spec({ base: { physical: 10 } }), null);
    expect(r.total).toBe(10);
    expect(r.byType.physical).toBe(10);
    expect(r.evaded).toBe(false);
    expect(r.killed).toBe(false);
    expect(t.health!.hp).toBe(50);
  });

  it('rounds each type to 0.1 and never returns a negative total', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { stats: { resFire: 0.5 } });
    const r = computeHit(w, null, t, spec({ base: { fire: 3.33, poison: 1.234 } }), null);
    expect(r.byType.fire).toBe(1.7);
    expect(r.byType.poison).toBe(1.2);
    expect(r.total).toBe(2.9);
    const zero = computeHit(w, null, t, spec({ base: { fire: -5 } }), null);
    expect(zero.total).toBe(0);
  });

  it('reports mitigated amount (pre-mitigation − final)', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { stats: { armor: 100 } });
    const d = blankDetail();
    const r = computeHitDetailed(w, null, t, spec({ base: { physical: 10 } }), null, d);
    // 100 / (100 + 100) = 50 % reduction
    expect(r.total).toBe(5);
    expect(r.mitigated).toBe(5);
    expect(d.preMitigation).toBe(10);
  });
});

describe('attacker scaling', () => {
  it('sums damage + <type>Damage + meleeDamage (melee tag) and multiplies more', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { stats: { damage: 0.5, physicalDamage: 0.25, meleeDamage: 0.25 } });
    const t = spawnFighter(w);
    expect(computeHit(w, a, t, spec({ tags: ['attack', 'melee'] }), null).total).toBe(20);
    expect(computeHit(w, a, t, spec({ tags: ['attack'] }), null).total).toBe(17.5);
    a.stats!.addModifier({ stat: 'damage', kind: 'more', value: 0.2, source: 'x' });
    expect(computeHit(w, a, t, spec({ tags: ['attack', 'melee'] }), null).total).toBe(24);
  });

  it('per-type pools only affect their type', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { stats: { fireDamage: 1 } });
    const t = spawnFighter(w);
    const r = computeHit(w, a, t, spec({ base: { physical: 10, fire: 10 } }), null);
    expect(r.byType.physical).toBe(10);
    expect(r.byType.fire).toBe(20);
    expect(r.total).toBe(30);
  });

  it('aoe, dot and damageVsStaggered pools apply only when relevant', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { stats: { aoeDamage: 0.5, dotDamage: 1, damageVsStaggered: 0.3 } });
    const t = spawnFighter(w);
    expect(computeHit(w, a, t, spec({ tags: ['aoe'] }), null).total).toBe(15);
    expect(computeHit(w, a, t, spec({ tags: ['dot'] }), null).total).toBe(20);
    expect(computeHit(w, a, t, spec(), null).total).toBe(10);
    t.poise!.staggeredUntil = w.time + 1;
    expect(computeHit(w, a, t, spec(), null).total).toBe(13);
  });

  it('unscaled specs skip attacker stats, statuses and Wrath', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { stats: { damage: 2 }, resource: { kind: 'rage', current: 100, max: 100 } });
    applyStatus(w, a, a, 'enrage', 5, 0.5);
    const t = spawnFighter(w);
    expect(computeHit(w, a, t, spec({ unscaled: true }), null).total).toBe(10);
  });

  it('Wrath: +2 % damage per full 10 Rage, max +20 %', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { resource: { kind: 'rage', current: 55, max: 100 } });
    const t = spawnFighter(w);
    expect(wrathBonus(a)).toBeCloseTo(0.1, 9);
    expect(computeHit(w, a, t, spec({ base: { physical: 100 } }), null).total).toBe(110);
    a.resource!.current = 100;
    expect(wrathBonus(a)).toBeCloseTo(0.2, 9);
    a.resource!.max = 200; a.resource!.current = 200;
    expect(wrathBonus(a)).toBeCloseTo(0.2, 9);
    a.resource = { kind: 'mana', current: 100, max: 100, lastGainAt: 0 };
    expect(wrathBonus(a)).toBe(0);
  });

  it('enrage/weaken on the source and vulnerable/fortify/shock on the target multiply', () => {
    const w = makeWorld();
    const a = spawnPlayer(w), t = spawnFighter(w);
    const base = spec({ base: { physical: 100 } });
    applyStatus(w, a, null, 'enrage', 5, 0.25);
    expect(computeHit(w, a, t, base, null).total).toBe(125);
    applyStatus(w, a, null, 'weaken', 5, 0.2);
    expect(computeHit(w, a, t, base, null).total).toBe(100);
    const u = spawnFighter(w);
    applyStatus(w, u, null, 'vulnerable', 5, 0);
    expect(computeHit(w, null, u, base, null).total).toBe(120);
    applyStatus(w, u, null, 'fortify', 5, 0.2);
    expect(computeHit(w, null, u, base, null).total).toBe(96);
    const v = spawnFighter(w);
    applyStatus(w, v, null, 'shock', 5, 0);
    expect(computeHit(w, null, v, base, null).total).toBe(110);
  });

  it('damageTaken stat scales incoming damage', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { stats: { damageTaken: 0.5 } });
    expect(computeHit(w, null, t, spec(), null).total).toBe(5);
  });
});

describe('crit', () => {
  it('crit chance 1 always crits with critMulti', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { stats: { critChance: 1, critMulti: 2 } });
    const t = spawnFighter(w);
    const r = computeHit(w, a, t, spec({ canCrit: true }), null);
    expect(r.crit).toBe(true);
    expect(r.total).toBe(20);
  });

  it('canCrit false and DoTs never crit, even with critBonus', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { stats: { critChance: 1 } });
    const t = spawnFighter(w);
    expect(computeHit(w, a, t, spec({ canCrit: false }), null).crit).toBe(false);
    expect(computeHit(w, a, t, spec({ canCrit: true, critBonus: 1, tags: ['dot'] }), null).crit).toBe(false);
  });

  it('critBonus adds to the attacker crit chance', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { stats: { critChance: 0 } });
    const t = spawnFighter(w);
    expect(computeHit(w, a, t, spec({ canCrit: true }), null).crit).toBe(false);
    expect(computeHit(w, a, t, spec({ canCrit: true, critBonus: 1 }), null).crit).toBe(true);
  });

  it('rolls on world.rng at roughly the configured rate (deterministic per seed)', () => {
    const run = (seed: number): number => {
      const w = makeWorld(16, 16, seed);
      const a = spawnPlayer(w, { stats: { critChance: 0.25 } });
      const t = spawnFighter(w);
      let crits = 0;
      for (let i = 0; i < 4000; i++) if (computeHit(w, a, t, spec({ canCrit: true }), null).crit) crits++;
      return crits;
    };
    const c = run(7);
    expect(c / 4000).toBeGreaterThan(0.22);
    expect(c / 4000).toBeLessThan(0.28);
    expect(run(7)).toBe(c);
  });
});

describe('defender mitigation', () => {
  it('armour reduces physical only, using the raw (scaled) hit size', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { stats: { armor: 20 } });
    const r = computeHit(w, null, t, spec({ base: { physical: 10, fire: 10 } }), null);
    expect(r.byType.physical).toBeCloseTo(10 * (1 - 20 / 120), 1);
    expect(r.byType.fire).toBe(10);
  });

  it('physical penetration lowers armour reduction', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { stats: { penPhysical: 0.2 } });
    const t = spawnFighter(w, { stats: { armor: 100 } });
    // reduction 0.5 − 0.2 = 0.3
    expect(computeHit(w, a, t, spec(), null).total).toBe(7);
  });

  it('DoT ticks bypass armour but not resistances', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { stats: { armor: 500, resFire: 0.5 } });
    expect(computeHit(w, null, t, spec({ base: { physical: 2 }, tags: ['dot'], unscaled: true }), null).total).toBe(2);
    expect(computeHit(w, null, t, spec({ base: { fire: 2 }, tags: ['dot'], unscaled: true }), null).total).toBe(1);
  });

  it('resistances cap at 75 % and elemental penetration applies after the cap', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { stats: { resFire: 0.9, resVoid: 0.5 } });
    expect(computeHit(w, null, t, spec({ base: { fire: 100 } }), null).total).toBe(25);
    const a = spawnPlayer(w, { stats: { penElemental: 0.25 } });
    expect(computeHit(w, a, t, spec({ base: { fire: 100 } }), null).total).toBe(50);
    // penElemental does not apply to void
    expect(computeHit(w, a, t, spec({ base: { void: 100 } }), null).total).toBe(50);
  });
});

describe('frontal guard and block', () => {
  const knightGuard = { halfAngle: (70 * Math.PI) / 180, reduction: 0.8, active: true };

  it('reduces hits from the front by guard.reduction, not from behind', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { pos: { x: 8, y: 8 }, facing: 0, guard: { ...knightGuard } });
    const front = spawnPlayer(w, { pos: { x: 10, y: 8.5 } });
    const back = spawnPlayer(w, { pos: { x: 6, y: 8 } });
    const d = blankDetail();
    const rf = computeHitDetailed(w, front, t, spec({ base: { physical: 100 } }), null, d);
    expect(rf.blocked).toBe(true);
    expect(d.guarded).toBe(true);
    expect(rf.total).toBe(20);
    expect(d.blockedAmount).toBe(80);
    const rb = computeHit(w, back, t, spec({ base: { physical: 100 } }), null);
    expect(rb.blocked).toBe(false);
    expect(rb.total).toBe(100);
  });

  it('flank just outside the half-angle is not guarded', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { pos: { x: 8, y: 8 }, facing: 0, guard: { ...knightGuard } });
    const ang = (75 * Math.PI) / 180;
    const flank = spawnPlayer(w, { pos: { x: 8 + Math.cos(ang) * 2, y: 8 + Math.sin(ang) * 2 } });
    expect(isGuarded(flank, t, spec(), null)).toBe(false);
  });

  it('ignoreGuard, DoTs and inactive guards bypass the guard', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { pos: { x: 8, y: 8 }, facing: 0, guard: { ...knightGuard } });
    const a = spawnPlayer(w, { pos: { x: 10, y: 8 } });
    expect(computeHit(w, a, t, spec({ ignoreGuard: true }), null).blocked).toBe(false);
    expect(computeHit(w, a, t, spec({ tags: ['dot'] }), null).blocked).toBe(false);
    t.guard!.active = false;
    expect(computeHit(w, a, t, spec(), null).blocked).toBe(false);
  });

  it('uses the hit direction when there is no source, and for projectiles', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { pos: { x: 8, y: 8 }, facing: 0, guard: { ...knightGuard } });
    // Travelling toward −x means it comes from +x: the front.
    expect(computeHit(w, null, t, spec(), { x: -1, y: 0 }).blocked).toBe(true);
    expect(computeHit(w, null, t, spec(), { x: 1, y: 0 }).blocked).toBe(false);
    // A homing projectile from an owner standing in front that curved around to hit the back.
    const owner = spawnPlayer(w, { pos: { x: 12, y: 8 } });
    expect(computeHit(w, owner, t, spec({ tags: ['projectile'] }), { x: 1, y: 0 }).blocked).toBe(false);
  });

  it('random block uses blockChance / blockReduction', () => {
    const w = makeWorld(16, 16, 3);
    const t = spawnFighter(w, { stats: { blockChance: 0.5, blockReduction: 0.6 } });
    let blocked = 0;
    for (let i = 0; i < 2000; i++) {
      const r = computeHit(w, null, t, spec({ base: { physical: 10 } }), null);
      if (r.blocked) { blocked++; expect(r.total).toBe(4); } else expect(r.total).toBe(10);
    }
    expect(blocked / 2000).toBeGreaterThan(0.45);
    expect(blocked / 2000).toBeLessThan(0.55);
  });
});

describe('i-frames', () => {
  it('evades every hit while world.time < invulnerableUntil', () => {
    const w = makeWorld();
    const t = spawnPlayer(w);
    t.invulnerableUntil = 0.5;
    w.time = 0.49;
    const r = computeHit(w, null, t, spec({ base: { physical: 999 } }), null);
    expect(r.evaded).toBe(true);
    expect(r.total).toBe(0);
    w.time = 0.5;
    expect(computeHit(w, null, t, spec(), null).evaded).toBe(false);
  });
});
