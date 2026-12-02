import { describe, expect, it } from 'vitest';
import { updateActions } from '../../src/sim/actions';
import { dealDamage } from '../../src/sim/combat';
import { computeHit, previewHitTotal } from '../../src/sim/damage';
import { updateAI } from '../../src/sim/enemies/ai';
import { startEnemyAttack } from '../../src/sim/enemies/attack';
import { createEnemy } from '../../src/sim/enemies/factory';
import { heroCarry } from '../../src/sim/hero/create';
import { hitHooksOf } from '../../src/sim/hitHooks';
import { installPowers } from '../../src/sim/items/powers';
import { isUnseen } from '../../src/sim/stealth';
import type { DamageSpec, Entity, EntityRank } from '../../src/sim/types';
import type { World } from '../../src/sim/world';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { spawnFighter, spec } from '../helpers/combatHarness';
import { makeChamberWorld } from '../helpers/dungeonWorld';
import { powerWorld } from '../helpers/powers';

const sword = sampleNamedItem('kingsBetrayal');
const strike = spec({ canCrit: true, base: { physical: 100 } });

function kill(w: World, hero: Entity, facing = 0, hit: DamageSpec = strike) {
  const victim = spawnFighter(w, { life: 1, pos: { x: hero.pos.x + 1, y: hero.pos.y }, facing });
  dealDamage(w, hero, victim, hit);
  expect(victim.alive).toBe(false);
}

describe("The King's Betrayal", () => {
  it.each(['normal', 'elite', 'boss'] as EntityRank[])('only rear hits crit, with bonus damage against elite and boss ranks (%s)', rank => {
    const { w, hero, foe } = powerWorld();
    hero.stats!.setBase('critChance', 0);
    foe.rank = rank;
    const baseline = computeHit(w, hero, foe, strike, null);
    const rng = w.rng.state;
    installPowers(w, hero, { weapon: sword });
    foe.facing = Math.PI;
    expect(computeHit(w, hero, foe, strike, null)).toEqual(baseline);
    foe.facing = 0;
    const rear = computeHit(w, hero, foe, strike, null);
    expect(rear.crit).toBe(true);
    const multiplier = rank === 'normal' ? 1 : 1.48;
    expect(rear.total).toBeCloseTo(baseline.total * hero.stats!.get('critMulti') * multiplier, 0);
    expect(previewHitTotal(w, hero, foe, strike, null)).toBeCloseTo(baseline.total * multiplier, 0);
    expect(w.rng.state).toBe(rng);
  });

  it.each([[30, 1.3], [50, 1.5]])('scales an elite backstab to the rolled %i%% outside the front 120 degrees', (roll, factor) => {
    const { w, hero, foe } = powerWorld();
    foe.rank = 'elite';
    foe.facing = Math.PI - Math.PI / 3 + 0.001;
    const damage = previewHitTotal(w, hero, foe, strike, null);
    installPowers(w, hero, { weapon: { ...sword, powerRolls: { more: roll } } });
    expect(previewHitTotal(w, hero, foe, strike, null)).toBe(damage);
    foe.facing -= 0.002;
    expect(previewHitTotal(w, hero, foe, strike, null)).toBeCloseTo(damage * factor, 0);
  });

  it('a rear kill cancels ordinary wind-ups even on their strike frame; bosses keep their target', () => {
    const { w, hero } = powerWorld();
    const position = { x: hero.pos.x + 2, y: hero.pos.y };
    const husk = createEnemy(w, 'husk', position);
    const boss = createEnemy(w, 'ashen_vigil', position);
    installPowers(w, hero, { weapon: sword });
    let landed = 0;
    updateAI(w, 1 / 60);
    const attack = startEnemyAttack(w, husk, {
      id: 'husk.claw', tags: ['attack'], targetId: hero.id, windup: 0, strike: 0.1, recovery: 0.1,
      windupAnim: 'attack1', strikeAnim: 'attack1', onStrike() { landed++; },
    });
    expect(attack).toBeTruthy();
    kill(w, hero);
    updateActions(w, 1 / 60);
    expect(landed).toBe(0);
    expect(husk.action).toBeNull();
    updateAI(w, 1 / 60);
    expect(husk.ai!.targetId).toBeNull();
    expect(boss.ai!.targetId).toBe(hero.id);
    w.time += 1.5;
    updateAI(w, 1 / 60);
    expect(husk.ai!.targetId).toBe(hero.id);
  });

  it('ignores front kills and proc kills, and keeps the eight-second cooldown through re-equip and resume', () => {
    const { w, hero } = powerWorld();
    installPowers(w, hero, { weapon: sword });
    kill(w, hero, Math.PI);
    kill(w, hero, 0, spec({ procDepth: 1, tags: ['proc'], base: { fire: 10 } }));
    expect(isUnseen(w, hero)).toBe(false);
    kill(w, hero);
    expect(isUnseen(w, hero)).toBe(true);
    w.time = 1.5;
    installPowers(w, hero, {});
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    installPowers(w, hero, { weapon: sword });
    kill(w, hero);
    expect(isUnseen(w, hero)).toBe(false);
    const carry = JSON.parse(JSON.stringify(heroCarry(w, hero)));
    const next = makeChamberWorld({ heroSpec: { carry } });
    const resumed = next.hero!;
    installPowers(next.w, resumed, { weapon: sword });
    next.w.time = 6.49;
    kill(next.w, resumed);
    expect(isUnseen(next.w, resumed)).toBe(false);
    next.w.time = 6.5;
    kill(next.w, resumed);
    expect(isUnseen(next.w, resumed)).toBe(true);
    next.w.time += 8;
    installPowers(next.w, resumed, {});
    kill(next.w, resumed);
    expect(isUnseen(next.w, resumed)).toBe(false);
  });
});
