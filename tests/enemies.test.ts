/**
 * Enemy definitions, the factory (stats, elites, rise), attack tokens and the training dummy.
 */
import { describe, expect, it } from 'vitest';
import { ENEMIES } from '../src/content/enemies';
import { updateActions } from '../src/sim/actions';
import { dealDamage, updateVitals } from '../src/sim/combat';
import { computeHit } from '../src/sim/damage';
import { updateAI } from '../src/sim/enemies/ai';
import { ELITE_MODIFIERS } from '../src/sim/enemies/elites';
import { RISE_ACTION_ID, RISE_SECONDS, createEnemy } from '../src/sim/enemies/factory';
import { TOKEN_LIMITS, releaseToken, tokenHolders, tryAcquireToken } from '../src/sim/enemies/tokens';
import { moreMultiplier } from '../src/sim/stats';
import { updatePhysics } from '../src/sim/physics';
import { updateStatuses } from '../src/sim/status';
import type { Entity } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { DT, actionSpec, fxOfType, makeWorld, spawnPlayer, spec } from './helpers/combatHarness';
import { startAction } from '../src/sim/actions';

/** Enemy-side systems only (no player controller, no director). */
function step(w: World, dt = DT): void {
  for (const e of w.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; }
  updateAI(w, dt);
  updateActions(w, dt);
  updatePhysics(w, dt);
  updateStatuses(w, dt);
  updateVitals(w, dt);
  w.time += dt;
  w.cleanup();
  w.rebuildSpatial();
}

function runFor(w: World, seconds: number): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) step(w);
}

describe('enemy definitions', () => {
  it('match the combat spec table', () => {
    const rows: [string, string, number, number, number, number][] = [
      // Husk poise 15 → 35 (balance pass 1): sweeps (15) no longer cancel a husk's wind-up.
      ['husk', 'swarmer', 34, 5, 2.4, 35],
      ['grave_knight', 'guardian', 120, 30, 1.9, 90],
      ['ash_cultist', 'caster', 55, 10, 2.8, 25],
      ['gorehound', 'charger', 80, 20, 3.6, 40],
      ['bone_caller', 'summoner', 70, 8, 2.2, 20],
    ];
    for (const [id, behaviour, life, armor, speed, poise] of rows) {
      const d = ENEMIES[id];
      expect(d, id).toBeDefined();
      expect(d.behaviour).toBe(behaviour);
      expect(d.maxLife).toBe(life);
      expect(d.armor).toBe(armor);
      expect(d.moveSpeed).toBe(speed);
      expect(d.maxPoise).toBe(poise);
      expect(d.lore.length).toBeGreaterThan(20);
    }
    expect(ENEMIES.ash_cultist.resists.resFire).toBe(0.5);
    expect(ENEMIES.grave_knight.guard).toEqual({ halfAngle: (70 * Math.PI) / 180, reduction: 0.8, active: true });
    expect(ENEMIES.training_dummy.behaviour).toBe('dummy');
    expect(ENEMIES.training_dummy.moveSpeed).toBe(0);
  });

  it('carry the balance-pass-1 / polish-2 attack numbers (docs/M1_COMBAT_SPEC.md revision log)', () => {
    const husk = ENEMIES.husk.tuning, knight = ENEMIES.grave_knight.tuning;
    expect(husk.clawDamage).toBe(12);
    expect(husk.clawWindup).toBe(0.55);
    expect(husk.clawCooldown).toBe(1.6);
    expect(knight.bashDamage).toBe(14);
    expect(knight.bashWindup).toBe(0.5);
    expect(knight.bashCooldown).toBe(2.8);
    expect(knight.riposteWindow).toBe(0.8);
    expect(knight.cleaveDamage).toBe(56);
    expect(ENEMIES.gorehound.tuning.chargeDamage).toBe(18);
    expect(ENEMIES.ash_cultist.tuning.ringDamage).toBe(18);
    expect(knight.cleaveWindup).toBe(1.0);
    // A light sweep (stagger 15) must not break a fresh husk's poise; two sweeps + the slam must.
    expect(ENEMIES.husk.maxPoise).toBeGreaterThan(15);
    expect(ENEMIES.husk.maxPoise).toBeLessThanOrEqual(15 + 15 + 45);
  });

  it('every id key matches its definition and rig', () => {
    for (const [key, d] of Object.entries(ENEMIES)) {
      expect(d.id).toBe(key);
      expect(d.name.length).toBeGreaterThan(0);
      expect(d.rig).toBeTruthy();
    }
  });
});

describe('createEnemy', () => {
  it('spawns a fully initialised enemy with the definition stats', () => {
    const w = makeWorld(20, 20, 1);
    spawnPlayer(w, { pos: { x: 10, y: 4 } });
    const k = createEnemy(w, 'grave_knight', { x: 10, y: 10 });
    expect(w.get(k.id)).toBe(k);
    expect(k.kind).toBe('enemy');
    expect(k.team).toBe('enemy');
    expect(k.name).toBe('Grave Knight');
    expect(k.health).toMatchObject({ hp: 120, max: 120 });
    expect(k.poise).toMatchObject({ current: 90, max: 90 });
    expect(k.stats!.get('armor')).toBe(30);
    expect(k.stats!.get('moveSpeed')).toBeCloseTo(1.9);
    expect(k.stats!.get('critChance')).toBe(0);
    expect(k.guard).toMatchObject({ reduction: 0.8, active: true });
    expect(k.guard).not.toBe(ENEMIES.grave_knight.guard);
    expect(k.vis).toMatchObject({ rig: 'grave_knight', elite: false, tint: null, scale: 1 });
    expect(k.ai).toMatchObject({ defId: 'grave_knight' });
    // Faces the player on arrival.
    expect(k.facing).toBeCloseTo(-Math.PI / 2);
    const c = createEnemy(w, 'ash_cultist', { x: 4, y: 4 });
    expect(c.stats!.get('resFire')).toBe(0.5);
  });

  it('gives husks an individual speed within ±15 %', () => {
    const w = makeWorld(20, 20, 9);
    const speeds = new Set<number>();
    for (let i = 0; i < 30; i++) {
      const h = createEnemy(w, 'husk', { x: 2 + (i % 10), y: 2 + Math.floor(i / 10) });
      const s = h.stats!.get('moveSpeed');
      expect(s).toBeGreaterThanOrEqual(2.4 * 0.85 - 1e-9);
      expect(s).toBeLessThanOrEqual(2.4 * 1.15 + 1e-9);
      speeds.add(Math.round(s * 1000));
    }
    expect(speeds.size).toBeGreaterThan(10);
  });

  it('throws on unknown definitions', () => {
    const w = makeWorld();
    expect(() => createEnemy(w, 'nope', { x: 1, y: 1 })).toThrow(/unknown enemy/);
  });

  it('elites: +150 % life, +60 % damage via an elite damage modifier, +20 % speed, tint, prefix, xp', () => {
    const w = makeWorld(20, 20, 3);
    const k = createEnemy(w, 'grave_knight', { x: 10, y: 10 }, { elite: true, modifier: 'ironclad' });
    expect(k.health!.max).toBeCloseTo(300);
    expect(k.health!.hp).toBeCloseTo(300);
    expect(moreMultiplier(k.stats!, 'damage')).toBeCloseTo(1.6);
    expect(k.stats!.breakdown('damage').more).toEqual([0.6]);
    expect(k.stats!.get('moveSpeed')).toBeCloseTo(1.9 * 1.2);
    // Ironclad: +100 % armour and poise.
    expect(k.stats!.get('armor')).toBeCloseTo(60);
    expect(k.poise!.max).toBeCloseTo(180);
    expect(k.name).toBe('Ironclad Grave Knight');
    expect(k.vis.elite).toBe(true);
    expect(k.vis.tint).toBe(ELITE_MODIFIERS.ironclad.tint);
    expect(k.vis.scale).toBeGreaterThan(1);
    expect(k.xp).toBe(ENEMIES.grave_knight.xp * 4);
    const announce = fxOfType(w.drainFx(), 'announce');
    expect(announce).toEqual([{ type: 'announce', text: 'Ironclad Grave Knight', sub: ELITE_MODIFIERS.ironclad.description, style: 'elite' }]);
  });

  it('frenzied elites gain attack, cast and move speed', () => {
    const w = makeWorld(20, 20, 3);
    const h = createEnemy(w, 'ash_cultist', { x: 10, y: 10 }, { elite: true, modifier: 'frenzied' });
    expect(h.name).toBe('Frenzied Ash Cultist');
    expect(h.stats!.get('attackSpeed')).toBeCloseTo(1.35);
    expect(h.stats!.get('castSpeed')).toBeCloseTo(1.35);
    expect(h.stats!.get('moveSpeed')).toBeCloseTo(2.8 * 1.2 * 1.35);
    expect(h.stats!.get('armor')).toBe(10);
    expect(h.health!.max).toBeCloseTo(55 * 2.5);
  });

  it('elite damage reaches the player: a 7-damage claw from an elite husk deals 11.2', () => {
    const w = makeWorld(20, 20, 3);
    const p = spawnPlayer(w, { pos: { x: 10, y: 11 } });
    const normal = createEnemy(w, 'husk', { x: 10, y: 10 });
    const elite = createEnemy(w, 'husk', { x: 11, y: 10 }, { elite: true });
    const claw = spec({ base: { physical: 7 }, tags: ['attack', 'melee'] });
    expect(computeHit(w, normal, p, claw, null).total).toBeCloseTo(7);
    expect(computeHit(w, elite, p, claw, null).total).toBeCloseTo(11.2);
  });

  it('rolls the elite modifier with world.rng (deterministic per seed, both occur)', () => {
    const roll = (seed: number): string => {
      const w = makeWorld(20, 20, seed);
      return createEnemy(w, 'husk', { x: 5, y: 5 }, { elite: true }).name;
    };
    expect(roll(42)).toBe(roll(42));
    const names = new Set<string>();
    for (let s = 1; s <= 20; s++) names.add(roll(s));
    expect(names).toEqual(new Set(['Ironclad Husk', 'Frenzied Husk']));
  });

  it('applies endless-wave scale to life and damage', () => {
    const w = makeWorld();
    const h = createEnemy(w, 'husk', { x: 5, y: 5 }, { scale: 2 });
    expect(h.health!.max).toBeCloseTo(68);
    expect(moreMultiplier(h.stats!, 'damage')).toBeCloseTo(2);
  });

  it('titles keep the elite prefix (the Watch Captain)', () => {
    const w = makeWorld();
    const c = createEnemy(w, 'grave_knight', { x: 5, y: 5 }, { elite: true, modifier: 'frenzied', title: 'Watch Captain', visScale: 1.12 });
    expect(c.name).toBe('Frenzied Watch Captain');
    expect(c.vis.scale).toBeCloseTo(1.15 * 1.12);
  });

  it('rise spawns play the 0.9 s rise, are briefly invulnerable and cannot act', () => {
    const w = makeWorld(20, 20, 5);
    const p = spawnPlayer(w, { pos: { x: 10, y: 10 }, life: 1000 });
    const h = createEnemy(w, 'husk', { x: 11, y: 10 }, { spawnStyle: 'rise' });
    const spawnFx = fxOfType(w.drainFx(), 'spawn');
    expect(spawnFx).toEqual([{ type: 'spawn', entityId: h.id, pos: { x: 11, y: 10 }, style: 'rise' }]);
    expect(h.action?.spec.id).toBe(RISE_ACTION_ID);
    expect(h.vis.anim).toBe('rise');
    expect(dealDamage(w, p, h, spec({ base: { physical: 5 } }))!.evaded).toBe(true);
    const started: string[] = [];
    w.events.on('attackStarted', (ev) => { if (ev.source === h) started.push(ev.actionId); });
    runFor(w, RISE_SECONDS - 0.05);
    expect(started).toEqual([]);
    expect(h.pos.x).toBeCloseTo(11, 1);
    expect(dealDamage(w, p, h, spec({ base: { physical: 5 } }))!.evaded).toBe(false);
    runFor(w, 3);
    expect(started.length).toBeGreaterThan(0);
  });

  it('portal and summon styles emit only the spawn fx', () => {
    const w = makeWorld();
    const k = createEnemy(w, 'grave_knight', { x: 5, y: 5 }, { spawnStyle: 'portal' });
    expect(k.action).toBeNull();
    expect(fxOfType(w.drainFx(), 'spawn')[0]).toMatchObject({ entityId: k.id, style: 'portal' });
  });
});

describe('attack tokens', () => {
  function attacker(w: World, x: number): Entity {
    const e = createEnemy(w, 'husk', { x, y: 2 });
    return e;
  }
  function busy(w: World, e: Entity): void {
    startAction(w, e, actionSpec({ id: 'busy', duration: 5 }), { force: true });
  }

  it('caps melee at 3 and casts at 2, and frees tokens on release', () => {
    const w = makeWorld(20, 20);
    const es = [1, 3, 5, 7, 9].map((x) => attacker(w, x));
    for (const e of es) busy(w, e);
    expect(es.map((e) => tryAcquireToken(w, e, 'melee'))).toEqual([true, true, true, false, false]);
    expect(tokenHolders(w, 'melee')).toBe(TOKEN_LIMITS.melee);
    releaseToken(w, es[0]);
    expect(tryAcquireToken(w, es[3], 'melee')).toBe(true);
    const cs = [11, 13, 15].map((x) => attacker(w, x));
    for (const e of cs) busy(w, e);
    expect(cs.map((e) => tryAcquireToken(w, e, 'cast'))).toEqual([true, true, false]);
  });

  it('prunes holders that died or stopped acting', () => {
    const w = makeWorld(20, 20);
    const es = [1, 3, 5].map((x) => attacker(w, x));
    for (const e of es) { busy(w, e); tryAcquireToken(w, e, 'melee'); }
    es[0].alive = false;
    es[1].action = null;
    const late = attacker(w, 9);
    busy(w, late);
    expect(tryAcquireToken(w, late, 'melee')).toBe(true);
    expect(tokenHolders(w, 'melee')).toBe(2);
  });
});

describe('training dummy', () => {
  it('is an immortal, immovable enemy-team target', () => {
    const w = makeWorld(20, 20);
    const p = spawnPlayer(w, { pos: { x: 5, y: 5 } });
    const d = createEnemy(w, 'training_dummy', { x: 8, y: 5 });
    expect(d.kind).toBe('dummy');
    expect(d.team).toBe('enemy');
    expect(d.poise).toBeUndefined();
    const r = dealDamage(w, p, d, spec({ base: { physical: 50000 }, knockback: 20, stagger: 500 }))!;
    expect(r.killed).toBe(false);
    expect(d.alive).toBe(true);
    expect(d.health!.hp).toBeGreaterThanOrEqual(1);
    runFor(w, 1);
    expect(d.pos).toEqual({ x: 8, y: 5 });
  });

  it('heals to full 3 s after the last damage', () => {
    const w = makeWorld(20, 20);
    const p = spawnPlayer(w, { pos: { x: 5, y: 5 } });
    const d = createEnemy(w, 'training_dummy', { x: 8, y: 5 });
    dealDamage(w, p, d, spec({ base: { physical: 400 } }));
    const hurt = d.health!.hp;
    expect(hurt).toBeLessThan(d.health!.max);
    runFor(w, 2.8);
    expect(d.health!.hp).toBe(hurt);
    runFor(w, 0.4);
    expect(d.health!.hp).toBe(d.health!.max);
  });

  it('feeds a rolling 5 s DPS meter into world.director.dummyDps from damageTaken events', () => {
    const w = makeWorld(20, 20);
    const p = spawnPlayer(w, { pos: { x: 5, y: 5 } });
    const d = createEnemy(w, 'training_dummy', { x: 8, y: 5 });
    // 10 damage every 0.5 s for 8 s = 20 DPS.
    let next = 0;
    for (let i = 0; i < Math.round(8 / DT); i++) {
      if (w.time >= next - 1e-9) { dealDamage(w, p, d, spec({ base: { physical: 10 } })); next += 0.5; }
      step(w);
    }
    expect(w.director.dummyDps).toBeGreaterThan(18);
    expect(w.director.dummyDps).toBeLessThan(22);
    // A fresh burst is not diluted by the empty part of the window: 30 damage in ~1.5 s.
    runFor(w, 6);
    expect(w.director.dummyDps).toBe(0);
    for (let k = 0; k < 3; k++) { dealDamage(w, p, d, spec({ base: { physical: 10 } })); runFor(w, 0.5); }
    expect(w.director.dummyDps).toBeGreaterThan(15);
    // Big hits count fully even when the dummy is pinned at 1 life.
    runFor(w, 6);
    dealDamage(w, p, d, spec({ base: { physical: 50000 } }));
    dealDamage(w, p, d, spec({ base: { physical: 50000 } }));
    step(w);
    expect(w.director.dummyDps).toBeCloseTo(100000, -2);
  });

  it('is not counted or affected by enemy projectiles of its own team', () => {
    const w = makeWorld(20, 20);
    const d = createEnemy(w, 'training_dummy', { x: 8, y: 5 });
    const husk = createEnemy(w, 'husk', { x: 7, y: 5 });
    expect(w.queryRadius(d.pos, 1, husk.team)).toHaveLength(0);
  });
});
