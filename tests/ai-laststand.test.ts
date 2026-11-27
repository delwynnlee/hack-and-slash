/**
 * Creative-director decision D5 (M1 polish round 2):
 *  - "Last stand": when ≤ 2 enemies are left in the fight and all are casters / summoners, they stop
 *    backing off / fleeing and press the attack — the cultist keeps 3.5–5 u and casts only within
 *    5 u, the Bone Caller walks in to 4.5 u — so no wave ends in a long chase.
 *  - Stuck fallback: a cultist with no line of fire that has not cast for 2 s casts an Ash Ring if
 *    ready, else walks to a reachable firing spot (wider, closer search) or skirts the obstacle; it
 *    never parks out of sight.
 */
import { describe, expect, it } from 'vitest';
import { updateActions } from '../src/sim/actions';
import { updateVitals } from '../src/sim/combat';
import { ENEMIES } from '../src/content/enemies';
import type { CasterTuning, SummonerTuning } from '../src/content/enemies';
import { updateAI } from '../src/sim/enemies/ai';
import { BOLT_ID, RING_ID } from '../src/sim/enemies/behaviours/caster';
import { GRACE_KEY, createEnemy } from '../src/sim/enemies/factory';
import { LAST_STAND_MAX, clearShot, inLastStand } from '../src/sim/enemies/kit';
import { updatePhysics } from '../src/sim/physics';
import { updateProjectiles } from '../src/sim/projectiles';
import { updateStatuses } from '../src/sim/status';
import type { Entity, PropDef } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { DT, makeWorld, spawnPlayer } from './helpers/combatHarness';

function step(w: World): void {
  for (const e of w.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; }
  updateAI(w, DT);
  updateActions(w, DT);
  updateProjectiles(w, DT);
  updatePhysics(w, DT);
  updateStatuses(w, DT);
  updateVitals(w, DT);
  w.time += DT;
  w.cleanup();
  w.rebuildSpatial();
}

function runFor(w: World, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) { step(w); each?.(); }
}

const sturdy = (w: World, x: number, y: number): Entity => spawnPlayer(w, { pos: { x, y }, life: 100000, poise: 100000 });
const dist = (a: Entity, b: Entity): number => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
const pillar = (x: number, y: number, radius: number): PropDef => ({ id: 1, kind: 'pillar', pos: { x, y }, radius, solid: true, variant: 0, rot: 0 });

/** A dormant knight far away: keeps the scenario out of the last stand. */
function bystander(w: World, x: number, y: number): Entity {
  const k = createEnemy(w, 'grave_knight', { x, y });
  k.ai!.mem[GRACE_KEY] = Infinity;
  return k;
}

const C = ENEMIES.ash_cultist.tuning as CasterTuning;
const S = ENEMIES.bone_caller.tuning as SummonerTuning;

describe('last stand detection', () => {
  it('holds for ≤ 2 enemies that are all casters / summoners, and only then', () => {
    expect(LAST_STAND_MAX).toBe(2);
    const w = makeWorld(30, 30, 1);
    sturdy(w, 15, 15);
    const c = createEnemy(w, 'ash_cultist', { x: 22, y: 15 });
    expect(inLastStand(w)).toBe(true);
    createEnemy(w, 'bone_caller', { x: 8, y: 15 });
    w.time += DT;
    expect(inLastStand(w)).toBe(true);
    const third = createEnemy(w, 'ash_cultist', { x: 15, y: 22 });
    w.time += DT;
    expect(inLastStand(w)).toBe(false);
    third.alive = false;
    const h = createEnemy(w, 'husk', { x: 15, y: 8 });
    w.time += DT;
    expect(inLastStand(w)).toBe(false);
    h.alive = false;
    c.alive = false;
    w.time += DT;
    expect(inLastStand(w)).toBe(true);
  });

  it('counts enemies still due to arrive (director): no last stand while the wave is arriving', () => {
    const w = makeWorld(30, 30, 1);
    sturdy(w, 15, 15);
    createEnemy(w, 'ash_cultist', { x: 22, y: 15 });
    w.director.phase = 'fighting';
    w.director.enemiesAlive = 1;
    w.director.enemiesRemainingInWave = 4;
    w.time += DT;
    expect(inLastStand(w)).toBe(false);
    w.director.enemiesRemainingInWave = 1;
    w.time += DT;
    expect(inLastStand(w)).toBe(true);
  });
});

describe('caster last stand', () => {
  it('closes to ≤ 5 u and casts there instead of strafing at 6–9 u', () => {
    expect([C.lastStandMin, C.lastStandMax]).toEqual([3.5, 5]);
    const w = makeWorld(30, 30, 3);
    const p = sturdy(w, 15, 15);
    const c = createEnemy(w, 'ash_cultist', { x: 23, y: 15 });
    const castAt: number[] = [];
    w.events.on('attackStarted', (ev) => { if (ev.source === c) castAt.push(dist(c, p)); });
    runFor(w, 8);
    expect(castAt.length).toBeGreaterThan(0);
    for (const d of castAt) expect(d).toBeLessThanOrEqual(C.lastStandMax + 0.05);
    expect(dist(c, p)).toBeLessThanOrEqual(C.lastStandMax + 0.3);
  });

  it('does not back off when the player walks up: it stays and casts', () => {
    const w = makeWorld(30, 30, 4);
    const p = sturdy(w, 15, 15);
    const c = createEnemy(w, 'ash_cultist', { x: 17, y: 15 });
    const casts: string[] = [];
    w.events.on('attackStarted', (ev) => { if (ev.source === c) casts.push(ev.actionId); });
    let far = 0;
    runFor(w, 4, () => { far = Math.max(far, dist(c, p)); });
    expect(far).toBeLessThan(C.backOffRange);
    expect(casts.length).toBeGreaterThan(0);
  });

  it('outside the last stand it still backs off (the normal rule)', () => {
    const w = makeWorld(30, 30, 4);
    const p = sturdy(w, 15, 15);
    bystander(w, 2, 2);
    const c = createEnemy(w, 'ash_cultist', { x: 17, y: 15 });
    runFor(w, 2);
    expect(dist(c, p)).toBeGreaterThan(C.backOffRange);
  });
});

describe('summoner last stand', () => {
  it('a lone Bone Caller walks in to ~4.5 u and does not flee', () => {
    expect(S.lastStandDistance).toBe(4.5);
    const w = makeWorld(30, 30, 5);
    const p = sturdy(w, 15, 15);
    const b = createEnemy(w, 'bone_caller', { x: 24, y: 15 });
    step(w);
    b.ai!.cooldowns.summon = Infinity;
    runFor(w, 5);
    expect(dist(b, p)).toBeLessThanOrEqual(S.lastStandDistance + 0.3);
    // Walk up to it: no flight.
    p.pos.x = b.pos.x - 2;
    p.pos.y = b.pos.y;
    let far = 0;
    runFor(w, 1.5, () => { far = Math.max(far, dist(b, p)); });
    expect(far).toBeLessThan(S.fleeRange);
  });
});

describe('caster stuck fallback', () => {
  it('a cultist behind a pillar with no line of fire (and no firing spot on its usual rings) casts within ~4 s', () => {
    // A 9 × 9 room: every point 6–7.5 u from the player lies in the walls, so the old reposition
    // search found nothing and the cultist parked out of sight.
    const w = makeWorld(9, 9, 11);
    w.map.props.push(pillar(4.5, 6.2, 0.6));
    const p = sturdy(w, 4.5, 4.5);
    bystander(w, 1.2, 1.2);
    const c = createEnemy(w, 'ash_cultist', { x: 4.5, y: 7.9 });
    step(w);
    expect(clearShot(w, c.pos, p.pos, 0.3)).toBe(false);
    const casts: { id: string; t: number }[] = [];
    w.events.on('attackStarted', (ev) => { if (ev.source === c) casts.push({ id: ev.actionId, t: w.time }); });
    runFor(w, 4.2);
    expect(casts.length).toBeGreaterThan(0);
    expect([BOLT_ID, RING_ID]).toContain(casts[0].id);
  });

  it('with the Ash Ring ready, the stuck cultist rings without a line of fire', () => {
    const w = makeWorld(9, 9, 12);
    w.map.props.push(pillar(4.5, 6.2, 0.6));
    const p = sturdy(w, 4.5, 4.5);
    bystander(w, 1.2, 1.2);
    const c = createEnemy(w, 'ash_cultist', { x: 4.5, y: 7.9 });
    let ringAt = -1, sawShot = false;
    w.events.on('attackStarted', (ev) => {
      if (ev.source === c && ev.actionId === RING_ID && ringAt < 0) { ringAt = w.time; sawShot = clearShot(w, c.pos, p.pos, 0.3); }
    });
    runFor(w, 3.5, () => { c.ai!.cooldowns.bolt = Infinity; if (ringAt < 0) c.ai!.cooldowns.ring = 0; });
    expect(ringAt).toBeGreaterThan(0);
    expect(sawShot).toBe(false);
    // Spawn grace (0.5 s) + stuckAfter (2 s): first decision at 0.5 s, stuck from 2.5 s.
    expect(ringAt).toBeLessThan(0.5 + C.stuckAfter + 0.2);
  });
});
