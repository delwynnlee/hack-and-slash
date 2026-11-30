/**
 * Guard pierce, damage vs elites and knockback taken (SPEC §3.6; M2_PLAN §3.8 `guard-pierce`, stream A):
 *  - guardPierce (Chain Flail #10): a frontal guard's reduction × (1 − guardPierce); the random block roll is untouched;
 *  - damageVsElites (family 21 Crownbreaker's): an attacker pool that applies when `target.rank` is elite or boss;
 *  - knockbackTaken (Iron Sabatons #37): the knockback impulse × the target's knockbackTaken (default 1).
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { dealDamage } from '../src/sim/combat';
import { computeHit, isEliteRank } from '../src/sim/damage';
import { rollItem } from '../src/sim/items/roll';
import type { DamageSpec } from '../src/sim/types';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { makeWorld, spawnFighter, spawnPlayer } from './helpers/combatHarness';
import { sampleInc2Item } from './fixtures/items/sampleInc2';

const blow = (over: Partial<DamageSpec> = {}): DamageSpec => ({ base: { physical: 100 }, tags: ['attack', 'melee'], canCrit: false, stagger: 0, knockback: 0, ...over });

describe('guardPierce (SPEC §3.6)', () => {
  it('scales a frontal guard\'s reduction by (1 − guardPierce)', () => {
    const w = makeWorld();
    const plain = spawnPlayer(w, { pos: { x: 5, y: 8 } });
    const piercer = spawnPlayer(w, { pos: { x: 5, y: 8.01 }, stats: { guardPierce: 0.3 } });
    // The shield-bearer faces the attackers (west): its 60 % guard applies.
    const knight = spawnFighter(w, { pos: { x: 6, y: 8 }, facing: Math.PI, guard: { halfAngle: Math.PI / 2, reduction: 0.6, active: true } });
    expect(computeHit(w, plain, knight, blow(), null).total).toBe(40);
    expect(computeHit(w, piercer, knight, blow(), null).total).toBe(58); // 1 − 0.6 × 0.7
    const full = spawnPlayer(w, { pos: { x: 5, y: 7.99 }, stats: { guardPierce: 1 } });
    expect(computeHit(w, full, knight, blow(), null).total).toBe(100);
    expect(computeHit(w, piercer, knight, blow({ ignoreGuard: true }), null).total).toBe(100);
  });

  it('leaves the random block roll alone', () => {
    const w = makeWorld(16, 16, 5);
    const piercer = spawnPlayer(w, { pos: { x: 5, y: 8 }, stats: { guardPierce: 0.9 } });
    const blocker = spawnFighter(w, { pos: { x: 6, y: 8 }, stats: { blockChance: 0.75, blockReduction: 0.5 } });
    const totals = new Set<number>();
    for (let i = 0; i < 40; i++) totals.add(computeHit(w, piercer, blocker, blow(), null).total);
    expect([...totals].sort((a, b) => a - b)).toEqual([50, 100]);
  });

  it('the Chain Flail implicit gives the hero 30 % guard pierce', () => {
    const flail = rollItem(new Rng(2), { uid: 'flailtest00001', rarity: 'common', itemLevel: 3, source: 'kill', areaId: 'ossuary', areaLevel: 2, heroLevel: 3, playSec: 0, baseId: 'flail' });
    const { hero } = makeDungeonWorld({ heroLevel: 3, heroSpec: { equipped: { weapon: flail } } });
    expect(hero!.stats!.get('guardPierce')).toBeCloseTo(0.3, 10);
  });
});

describe('damageVsElites (SPEC §3.6)', () => {
  it('a pool against elite and boss ranks only', () => {
    const w = makeWorld();
    const hero = spawnPlayer(w, { pos: { x: 5, y: 8 }, stats: { damageVsElites: 0.25 } });
    const normal = spawnFighter(w, { pos: { x: 6, y: 8 } });
    const elite = spawnFighter(w, { pos: { x: 6, y: 9 } });
    elite.rank = 'elite';
    const boss = spawnFighter(w, { pos: { x: 6, y: 7 } });
    boss.rank = 'boss';
    expect([isEliteRank(normal), isEliteRank(elite), isEliteRank(boss)]).toEqual([false, true, true]);
    expect(computeHit(w, hero, normal, blow(), null).total).toBe(100);
    expect(computeHit(w, hero, elite, blow(), null).total).toBe(125);
    expect(computeHit(w, hero, boss, blow(), null).total).toBe(125);
    // Unscaled hits (DoT ticks, thorns) never read attacker pools.
    expect(computeHit(w, hero, elite, blow({ unscaled: true }), null).total).toBe(100);
  });

  it('a Crownbreaker\'s line reaches the hero sheet', () => {
    const { hero } = makeDungeonWorld({ heroLevel: 12, heroSpec: { equipped: { weapon: sampleInc2Item('crownbreakerAxe') } } });
    expect(hero!.stats!.get('damageVsElites')).toBeCloseTo(0.12, 10);
  });
});

describe('knockbackTaken (SPEC §3.6)', () => {
  it('the impulse × the target\'s knockbackTaken; default 1', () => {
    const w = makeWorld();
    const src = spawnPlayer(w, { pos: { x: 5, y: 8 } });
    const plain = spawnFighter(w, { pos: { x: 6, y: 8 }, life: 1000 });
    const sabatons = spawnFighter(w, { pos: { x: 6, y: 10 }, life: 1000, stats: {} });
    sabatons.stats!.addModifier({ stat: 'knockbackTaken', kind: 'increased', value: -0.25, source: 'test' });
    expect(plain.stats!.get('knockbackTaken')).toBe(1);
    expect(sabatons.stats!.get('knockbackTaken')).toBe(0.75);
    dealDamage(w, src, plain, blow({ base: { physical: 1 }, knockback: 8 }), { x: 1, y: 0 });
    dealDamage(w, src, sabatons, blow({ base: { physical: 1 }, knockback: 8 }), { x: 1, y: 0 });
    const a = Math.hypot(plain.push.x, plain.push.y), b = Math.hypot(sabatons.push.x, sabatons.push.y);
    expect(a).toBeGreaterThan(0);
    expect(b / a).toBeCloseTo(0.75, 10);
  });

  it('the Iron Sabatons implicit lowers the hero\'s knockback taken by 25 %', () => {
    const boots = rollItem(new Rng(4), { uid: 'sabatontest001', rarity: 'common', itemLevel: 3, source: 'kill', areaId: 'ossuary', areaLevel: 2, heroLevel: 3, playSec: 0, baseId: 'sabatons' });
    const { hero } = makeDungeonWorld({ heroLevel: 3, heroSpec: { equipped: { weapon: sampleInc2Item('enhanced3'), boots } } });
    expect(hero!.stats!.get('knockbackTaken')).toBeCloseTo(0.75, 10);
  });
});
