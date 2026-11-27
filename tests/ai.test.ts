/**
 * Enemy behaviours and fairness rules: swarmer tokens and slots, guardian guard / turn / stagger,
 * caster spacing / line of fire / Ember Bolt / Ash Ring, charger charge / wall stun / hit, summoner
 * raise / interrupt / cap / flee, "every hit is telegraphed", and no attacks while disabled.
 */
import { describe, expect, it } from 'vitest';
import { startAction, updateActions } from '../src/sim/actions';
import { dealDamage, updateVitals } from '../src/sim/combat';
import { updateAI } from '../src/sim/enemies/ai';
import { isAttacking } from '../src/sim/enemies/attack';
import { BOLT_ID, RING_ID } from '../src/sim/enemies/behaviours/caster';
import { CHARGE_ID } from '../src/sim/enemies/behaviours/charger';
import { BASH_ID, CLEAVE_ID } from '../src/sim/enemies/behaviours/guardian';
import { CHANNEL_ID } from '../src/sim/enemies/behaviours/summoner';
import { CLAW_ID } from '../src/sim/enemies/behaviours/swarmer';
import { ENEMIES } from '../src/content/enemies';
import { GRACE_KEY, createEnemy } from '../src/sim/enemies/factory';
import { SUMMONER_KEY, clearShot } from '../src/sim/enemies/kit';
import { tokenHolders } from '../src/sim/enemies/tokens';
import { updatePhysics } from '../src/sim/physics';
import { updateProjectiles } from '../src/sim/projectiles';
import { applyStatus, hasStatus, updateStatuses } from '../src/sim/status';
import type { Entity, FxEvent, Telegraph } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { DT, actionSpec, fxOfType, makeWorld, sfxIds, solidRect, spawnPlayer, spec } from './helpers/combatHarness';

/** Every simulation system except the player controller and the director, in stepWorld order. */
function step(w: World, dt = DT): void {
  for (const e of w.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; }
  updateAI(w, dt);
  updateActions(w, dt);
  updateProjectiles(w, dt);
  updatePhysics(w, dt);
  updateStatuses(w, dt);
  updateVitals(w, dt);
  w.time += dt;
  w.cleanup();
  w.rebuildSpatial();
}

function runFor(w: World, seconds: number, each?: () => void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) { step(w); each?.(); }
}

/** Step until `cond` holds (or fail after `limit` seconds). */
function runUntil(w: World, cond: () => boolean, limit: number): void {
  const n = Math.round(limit / DT);
  for (let i = 0; i < n; i++) {
    if (cond()) return;
    step(w);
  }
  if (!cond()) throw new Error(`condition not reached within ${limit} s`);
}

interface TelegraphLog { ownerId: number; start: number; duration: number; shape: Telegraph['shape']; danger: Telegraph['danger'] }

/** Record every telegraph the world creates. */
function logTelegraphs(w: World): TelegraphLog[] {
  const log: TelegraphLog[] = [];
  const add = w.addTelegraph.bind(w);
  w.addTelegraph = (t) => {
    const tg = add(t);
    log.push({ ownerId: tg.ownerId, start: tg.start, duration: tg.duration, shape: tg.shape, danger: tg.danger });
    return tg;
  };
  return log;
}

/** Collect fx as they are produced (draining every step). */
function collectFx(w: World): FxEvent[] {
  const out: FxEvent[] = [];
  const emit = w.emitFx.bind(w);
  w.emitFx = (fx) => { out.push(fx); emit(fx); };
  return out;
}

function attacks(w: World, who?: Entity): string[] {
  const out: string[] = [];
  w.events.on('attackStarted', (ev) => { if (!who || ev.source === who) out.push(ev.actionId); });
  return out;
}

function sturdyPlayer(w: World, x: number, y: number): Entity {
  return spawnPlayer(w, { pos: { x, y }, life: 100000, poise: 100000 });
}

/**
 * A dormant Grave Knight far away (never acts): keeps a caster / summoner scenario out of the wave's
 * "last stand" (≤ 2 enemies left, all casters / summoners), where they no longer back off or flee.
 */
function bystander(w: World, x: number, y: number): Entity {
  const k = createEnemy(w, 'grave_knight', { x, y });
  k.ai!.mem[GRACE_KEY] = Infinity;
  return k;
}

describe('swarmer (husk)', () => {
  it('never lets more than 3 enemies wind up or strike in melee at once', () => {
    const w = makeWorld(24, 24, 7);
    const p = sturdyPlayer(w, 12, 12);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      createEnemy(w, 'husk', { x: 12 + Math.cos(a) * 1.5, y: 12 + Math.sin(a) * 1.5 });
    }
    const started = attacks(w);
    let peak = 0;
    runFor(w, 10, () => {
      const winding = w.entities.filter((e) => e.kind === 'enemy' && isAttacking(e)).length;
      peak = Math.max(peak, winding, tokenHolders(w, 'melee'));
    });
    expect(peak).toBe(3);
    expect(started.filter((id) => id === CLAW_ID).length).toBeGreaterThanOrEqual(10);
    expect(p.player!.stats.damageTaken).toBeGreaterThan(0);
  });

  it('surrounds the player in distinct ring slots instead of stacking', () => {
    const w = makeWorld(30, 30, 11);
    const p = sturdyPlayer(w, 15, 15);
    const husks: Entity[] = [];
    for (let i = 0; i < 6; i++) husks.push(createEnemy(w, 'husk', { x: 4 + i * 0.9, y: 4 }));
    runFor(w, 9);
    const angles = husks.map((h) => Math.atan2(h.pos.y - p.pos.y, h.pos.x - p.pos.x));
    const dists = husks.map((h) => Math.hypot(h.pos.x - p.pos.x, h.pos.y - p.pos.y));
    for (const d of dists) expect(d).toBeLessThan(3.2);
    // Spread around the player: the husks cover more than a half circle.
    const sorted = angles.slice().sort((a, b) => a - b);
    let maxGap = 0;
    for (let i = 0; i < sorted.length; i++) {
      const next = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + Math.PI * 2;
      maxGap = Math.max(maxGap, next - sorted[i]);
    }
    expect(maxGap).toBeLessThan(Math.PI);
    const slots = husks.map((h) => h.ai!.mem.slot);
    expect(new Set(slots).size).toBe(slots.length);
  });

  it('claws with a cone telegraph and lunges; the hit resolves against the current position', () => {
    const w = makeWorld(20, 20, 2);
    const p = sturdyPlayer(w, 10, 10);
    const h = createEnemy(w, 'husk', { x: 11.3, y: 10 });
    const tgs = logTelegraphs(w);
    runUntil(w, () => !!h.action && h.action.spec.id === CLAW_ID, 4);
    expect(tgs.at(-1)).toMatchObject({ ownerId: h.id, shape: 'cone', duration: 0.55, danger: 'normal' });
    // Step out of the cone during the wind-up: the claw whiffs.
    p.pos.x = 6;
    runFor(w, 0.8);
    expect(p.player!.stats.damageTaken).toBe(0);
  });
});

describe('guardian (grave knight)', () => {
  it('frontal guard blocks 80 % of frontal damage but not from behind', () => {
    const w = makeWorld(20, 20, 1);
    const p = sturdyPlayer(w, 11.5, 10);
    const k = createEnemy(w, 'grave_knight', { x: 10, y: 10 }, { facing: 0 });
    const front = dealDamage(w, p, k, spec({ base: { physical: 50 } }))!;
    expect(front.blocked).toBe(true);
    expect(front.total).toBeLessThan(11);
    p.pos.x = 8.5;
    const back = dealDamage(w, p, k, spec({ base: { physical: 50 } }))!;
    expect(back.blocked).toBe(false);
    expect(back.total).toBeGreaterThan(40);
  });

  it('a stagger drops the guard at once and it returns 2 s later', () => {
    const w = makeWorld(24, 20, 1);
    const p = sturdyPlayer(w, 17, 10);
    const k = createEnemy(w, 'grave_knight', { x: 10, y: 10 }, { facing: 0 });
    step(w);
    expect(k.guard!.active).toBe(true);
    const r = dealDamage(w, p, k, spec({ base: { physical: 1 }, stagger: 500, ignoreGuard: true }))!;
    expect(r.staggered).toBe(true);
    expect(k.guard!.active).toBe(false);
    // Frontal hits now land in full.
    expect(dealDamage(w, p, k, spec({ base: { physical: 50 } }))!.blocked).toBe(false);
    runFor(w, 1.9);
    expect(k.guard!.active).toBe(false);
    runFor(w, 0.2);
    expect(k.guard!.active).toBe(true);
  });

  it('turns slowly (2.2 rad/s), so flanking denies its attacks', () => {
    const w = makeWorld(20, 20, 1);
    sturdyPlayer(w, 8.6, 10);
    const k = createEnemy(w, 'grave_knight', { x: 10, y: 10 }, { facing: 0, grace: 0 });
    const started = attacks(w, k);
    let last = k.facing;
    let maxTurn = 0;
    runFor(w, 1.2, () => {
      let d = Math.abs(k.facing - last);
      if (d > Math.PI) d = Math.PI * 2 - d;
      maxTurn = Math.max(maxTurn, d);
      last = k.facing;
    });
    expect(maxTurn).toBeLessThanOrEqual(2.2 * DT + 1e-9);
    // Behind it for 1.2 s: it could not finish turning around (π rad needs 1.43 s) — no attack yet.
    expect(started).toEqual([]);
  });

  it('bashes with a cone and cleaves with a heavy line; the guard is down while attacking', () => {
    const w = makeWorld(20, 20, 4);
    const p = sturdyPlayer(w, 11.6, 10);
    const k = createEnemy(w, 'grave_knight', { x: 10, y: 10 }, { facing: 0 });
    const tgs = logTelegraphs(w);
    const started = attacks(w, k);
    let guardDuringAttack = false;
    runFor(w, 12, () => {
      if (isAttacking(k) && k.guard!.active) guardDuringAttack = true;
      // Keep the player in front of the knight.
      p.pos.x = 11.6; p.pos.y = 10;
    });
    expect(started).toContain(BASH_ID);
    expect(started).toContain(CLEAVE_ID);
    expect(guardDuringAttack).toBe(false);
    const own = tgs.filter((t) => t.ownerId === k.id);
    expect(own.some((t) => t.shape === 'cone' && t.danger === 'normal' && t.duration === 0.5)).toBe(true);
    expect(own.some((t) => t.shape === 'line' && t.danger === 'heavy' && t.duration === 1.0)).toBe(true);
  });

  it('shield riposte: a blow on the raised guard is answered at once by a bash (inside the bash cone only)', () => {
    const w = makeWorld(20, 20, 4);
    // 40° off its facing: inside the guard (70°) and the bash cone (50°), outside the 20° attack arc.
    const a = (40 * Math.PI) / 180;
    const p = sturdyPlayer(w, 10 + Math.cos(a) * 1.5, 10 + Math.sin(a) * 1.5);
    const k = createEnemy(w, 'grave_knight', { x: 10, y: 10 }, { facing: 0, grace: 0 });
    k.ai!.cooldowns.cleave = Infinity;
    const started = attacks(w, k);
    // Freeze its turning so only the riposte can start an attack from this angle.
    const turn = ENEMIES.grave_knight.tuning.turnRate;
    ENEMIES.grave_knight.tuning.turnRate = 0;
    try {
      runFor(w, 1);
      expect(started).toEqual([]);
      const r = dealDamage(w, p, k, spec({ base: { physical: 10 } }))!;
      expect(r.blocked).toBe(true);
      step(w);
      expect(started).toEqual([BASH_ID]);
      // A blow from behind (no guard) arms nothing.
      runUntil(w, () => !k.action, 3);
      k.ai!.cooldowns.bash = 0;
      p.pos.x = 8.5; p.pos.y = 10;
      const n = started.length;
      expect(dealDamage(w, p, k, spec({ base: { physical: 10 } }))!.blocked).toBe(false);
      runFor(w, 0.5);
      expect(started.length).toBe(n);
    } finally {
      ENEMIES.grave_knight.tuning.turnRate = turn;
    }
  });

  it('the overhead cleave is followed by a 0.9 s recovery with the guard down', () => {
    const w = makeWorld(20, 20, 4);
    const p = sturdyPlayer(w, 12.4, 10);
    const k = createEnemy(w, 'grave_knight', { x: 10, y: 10 }, { facing: 0 });
    k.ai!.cooldowns.bash = Infinity;
    runUntil(w, () => k.action?.spec.id === CLEAVE_ID, 4);
    const t0 = w.time;
    runUntil(w, () => !k.action, 4);
    // Detected one step after it started.
    expect(w.time - t0).toBeGreaterThanOrEqual(1.0 + 0.25 + 0.9 - DT - 1e-6);
    expect(p.player!.stats.damageTaken).toBeGreaterThan(20);
  });
});

describe('caster (ash cultist)', () => {
  it('backs off when the player is closer than 4 u', () => {
    const w = makeWorld(30, 30, 3);
    const p = sturdyPlayer(w, 15, 15);
    bystander(w, 2, 2);
    const c = createEnemy(w, 'ash_cultist', { x: 17, y: 15 });
    runFor(w, 2);
    expect(Math.hypot(c.pos.x - p.pos.x, c.pos.y - p.pos.y)).toBeGreaterThan(4);
  });

  it('keeps 6–9 u while strafing and fires Ember Bolts with a short line telegraph and fire_cast', () => {
    const w = makeWorld(30, 30, 3);
    const p = sturdyPlayer(w, 15, 15);
    const c = createEnemy(w, 'ash_cultist', { x: 22, y: 15 });
    c.ai!.cooldowns.ring = Infinity;
    const tgs = logTelegraphs(w);
    const fx = collectFx(w);
    let bolt: Entity | undefined;
    runUntil(w, () => !!(bolt = w.entities.find((e) => e.kind === 'projectile' && e.vis.projectile === 'firebolt')), 4);
    expect(bolt!.team).toBe('enemy');
    expect(bolt!.projectile!.ownerId).toBe(c.id);
    expect(bolt!.projectile!.speed).toBe(9);
    expect(bolt!.projectile!.spec.base.fire).toBe(12);
    expect(sfxIds(fx)).toContain('fire_cast');
    const line = tgs.find((t) => t.ownerId === c.id && t.shape === 'line')!;
    expect(line.duration).toBeCloseTo(0.7);
    runFor(w, 6, () => {
      const d = Math.hypot(c.pos.x - p.pos.x, c.pos.y - p.pos.y);
      expect(d).toBeGreaterThan(4.5);
      expect(d).toBeLessThan(10.5);
    });
    expect(p.player!.stats.damageTaken).toBeGreaterThan(0);
    expect(hasStatus(p, 'burn') || p.player!.stats.damageTaken >= 12).toBe(true);
  });

  it('only casts Ember Bolts with a clear line of fire (walls and pillars block)', () => {
    const w = makeWorld(30, 30, 8);
    const p = sturdyPlayer(w, 8, 15);
    bystander(w, 2, 2);
    solidRect(w, 12, 10, 12, 20);
    const c = createEnemy(w, 'ash_cultist', { x: 16, y: 15 });
    const bolts: boolean[] = [];
    w.events.on('attackStarted', (ev) => {
      if (ev.source === c && ev.actionId === BOLT_ID) bolts.push(clearShot(w, c.pos, p.pos));
    });
    runFor(w, 10);
    expect(bolts.length).toBeGreaterThan(0);
    expect(bolts.every(Boolean)).toBe(true);
  });

  it('Ash Ring: heavy circle under the player, erupts 1.2 s later where it was placed', () => {
    const w = makeWorld(30, 30, 3);
    const p = sturdyPlayer(w, 15, 15);
    const c = createEnemy(w, 'ash_cultist', { x: 22, y: 15 });
    c.ai!.cooldowns.bolt = Infinity;
    c.ai!.cooldowns.ring = 0;
    step(w);
    c.ai!.cooldowns.ring = 0;
    const tgs = logTelegraphs(w);
    runUntil(w, () => c.action?.spec.id === RING_ID, 3);
    const ring = tgs.find((t) => t.ownerId === c.id && t.shape === 'circle')!;
    expect(ring).toMatchObject({ duration: 1.2, danger: 'heavy' });
    // Stay put: 18 fire lands at the end of the telegraph.
    let hitAt = -1;
    w.events.on('damageTaken', (ev) => { if (ev.target === p && hitAt < 0) hitAt = w.time; });
    runFor(w, 1.5);
    expect(p.player!.stats.damageTaken).toBeCloseTo(ENEMIES.ash_cultist.tuning.ringDamage);
    expect(ENEMIES.ash_cultist.tuning.ringDamage).toBe(18);
    expect(hitAt - ring.start).toBeGreaterThanOrEqual(1.2 - 1e-6);
  });

  it('Ash Ring can be dodged by leaving the circle, and a stagger cancels it', () => {
    const w = makeWorld(30, 30, 3);
    const p = sturdyPlayer(w, 15, 15);
    const c = createEnemy(w, 'ash_cultist', { x: 22, y: 15 });
    c.ai!.cooldowns.bolt = Infinity;
    step(w);
    c.ai!.cooldowns.ring = 0;
    c.ai!.cooldowns.bolt = Infinity;
    runUntil(w, () => c.action?.spec.id === RING_ID, 3);
    p.pos.y = 18;
    runFor(w, 1.5);
    expect(p.player!.stats.damageTaken).toBe(0);
    // Second ring: stagger the cultist mid-cast.
    p.pos.y = 15;
    c.ai!.cooldowns.ring = 0;
    runUntil(w, () => c.action?.spec.id === RING_ID, 3);
    dealDamage(w, p, c, spec({ base: { physical: 1 }, stagger: 100 }));
    expect(w.telegraphs.filter((t) => t.ownerId === c.id)).toHaveLength(0);
    runFor(w, 1.5);
    expect(p.player!.stats.damageTaken).toBe(0);
  });
});

describe('charger (gorehound)', () => {
  function chargeSetup(seed: number): { w: World; p: Entity; g: Entity } {
    const w = makeWorld(30, 20, seed);
    const p = sturdyPlayer(w, 9, 10);
    solidRect(w, 13, 0, 13, 19);
    const g = createEnemy(w, 'gorehound', { x: 4.5, y: 10 }, { facing: 0 });
    step(w);
    g.ai!.cooldowns.charge = 0;
    g.ai!.cooldowns.bite = Infinity;
    return { w, p, g };
  }

  it('telegraphs the charge with a heavy line sized to the reachable run, then dashes at 14 u/s', () => {
    const { w, g } = chargeSetup(5);
    const tgs = logTelegraphs(w);
    const fx = collectFx(w);
    runUntil(w, () => g.action?.spec.id === CHARGE_ID, 3);
    const line = tgs.find((t) => t.ownerId === g.id)!;
    expect(line).toMatchObject({ shape: 'line', danger: 'heavy', duration: 0.8 });
    const tg = w.telegraphs.find((t) => t.ownerId === g.id)!;
    // Wall face at x = 13: the run stops ~8 u out instead of the full 9.
    expect(tg.length!).toBeGreaterThan(7.5);
    expect(tg.length!).toBeLessThan(9.2);
    runFor(w, 0.85);
    expect(sfxIds(fx)).toContain('enemy_charge');
    expect(fxOfType(fx, 'trail').some((t) => t.entityId === g.id && t.on)).toBe(true);
    const speed = Math.hypot(g.pos.x - g.prevPos.x, g.pos.y - g.prevPos.y) / DT;
    expect(speed).toBeGreaterThan(12);
  });

  it('slams into a wall when the player dodges: stunned 1.5 s, dust impact, no attacks meanwhile', () => {
    const { w, p, g } = chargeSetup(5);
    const fx = collectFx(w);
    const started = attacks(w, g);
    runUntil(w, () => g.action?.spec.id === CHARGE_ID, 3);
    runFor(w, 0.5);
    p.pos.y = 15; // sidestep out of the line
    runUntil(w, () => hasStatus(g, 'stun'), 1.5);
    const stunnedAt = w.time;
    expect(g.pos.x).toBeGreaterThan(11.5);
    expect(fxOfType(fx, 'impact').some((f) => f.style === 'dust')).toBe(true);
    expect(fxOfType(fx, 'trail').filter((t) => t.entityId === g.id).map((t) => t.on)).toEqual([true, false]);
    expect(p.player!.stats.damageTaken).toBe(0);
    const before = started.length;
    runUntil(w, () => !hasStatus(g, 'stun'), 2);
    expect(w.time - stunnedAt).toBeGreaterThanOrEqual(1.5 - DT - 1e-6);
    expect(started.length).toBe(before);
  });

  it('hits the player standing in the lane for 18 + knockback along the charge', () => {
    const { w, p, g } = chargeSetup(6);
    let dir = 0;
    w.events.on('damageTaken', (ev) => { if (ev.target === p) dir = p.push.x; });
    runUntil(w, () => g.action?.spec.id === CHARGE_ID, 3);
    runFor(w, 1.4);
    expect(p.player!.stats.damageTaken).toBeCloseTo(18);
    expect(dir).toBeGreaterThan(4);
    expect(hasStatus(g, 'stun')).toBe(false);
  });

  it('dodge i-frames make the charge pass through harmlessly (into the wall behind)', () => {
    const { w, p, g } = chargeSetup(6);
    const fx = collectFx(w);
    runUntil(w, () => g.action?.spec.id === CHARGE_ID, 3);
    runFor(w, 0.75);
    // A dodge roll: i-frames for its whole length (bodies pass through each other meanwhile).
    startAction(w, p, actionSpec({ id: 'dodge', anim: 'dodge', duration: 1.2, iframes: [0, 1] }), { force: true });
    runFor(w, 1.2);
    expect(p.player!.stats.damageTaken).toBe(0);
    expect(fxOfType(fx, 'text').filter((t) => t.text === 'Evaded')).toHaveLength(1);
    expect(g.pos.x).toBeGreaterThan(p.pos.x);
    expect(hasStatus(g, 'stun')).toBe(true);
  });

  it('circles at 5–7 u while the charge is on cooldown', () => {
    const w = makeWorld(40, 40, 12);
    const p = sturdyPlayer(w, 20, 20);
    const g = createEnemy(w, 'gorehound', { x: 26, y: 20 });
    step(w);
    g.ai!.cooldowns.charge = Infinity;
    const angles: number[] = [];
    runFor(w, 6, () => angles.push(Math.atan2(g.pos.y - p.pos.y, g.pos.x - p.pos.x)));
    const d = Math.hypot(g.pos.x - p.pos.x, g.pos.y - p.pos.y);
    expect(d).toBeGreaterThan(4.5);
    expect(d).toBeLessThan(7.5);
    let travelled = 0;
    for (let i = 1; i < angles.length; i++) {
      let a = angles[i] - angles[i - 1];
      if (a > Math.PI) a -= Math.PI * 2;
      if (a < -Math.PI) a += Math.PI * 2;
      travelled += Math.abs(a);
    }
    expect(travelled).toBeGreaterThan(1.5);
  });

  it('bites in melee', () => {
    const w = makeWorld(20, 20, 2);
    const p = sturdyPlayer(w, 10, 10);
    const g = createEnemy(w, 'gorehound', { x: 11.2, y: 10 });
    step(w);
    g.ai!.cooldowns.charge = Infinity;
    runFor(w, 3);
    expect(p.player!.stats.damageTaken).toBeGreaterThan(0);
  });
});

describe('summoner (bone caller)', () => {
  it('channels 1.2 s with two circle telegraphs, then raises two rising husks', () => {
    const w = makeWorld(30, 20, 4);
    sturdyPlayer(w, 6, 10);
    const b = createEnemy(w, 'bone_caller', { x: 14, y: 10 });
    const tgs = logTelegraphs(w);
    const fx = collectFx(w);
    runUntil(w, () => b.action?.spec.id === CHANNEL_ID, 5);
    const circles = tgs.filter((t) => t.ownerId === b.id && t.shape === 'circle');
    expect(circles).toHaveLength(2);
    for (const c of circles) expect(c.duration).toBeCloseTo(1.2);
    runFor(w, 1.25);
    const raised = w.entities.filter((e) => e.data[SUMMONER_KEY] === b.id);
    expect(raised).toHaveLength(2);
    for (const h of raised) {
      expect(h.ai!.defId).toBe('husk');
      expect(h.vis.anim).toBe('rise');
      expect(h.action?.spec.id).toBe('enemy.rise');
    }
    const spawns = fxOfType(fx, 'spawn').filter((s) => raised.some((h) => h.id === s.entityId));
    expect(spawns.map((s) => s.style)).toEqual(['rise', 'rise']);
    expect(sfxIds(fx)).toContain('bone_raise');
  });

  it('staggering it cancels the channel: no husks, telegraphs removed', () => {
    const w = makeWorld(30, 20, 4);
    const p = sturdyPlayer(w, 6, 10);
    const b = createEnemy(w, 'bone_caller', { x: 14, y: 10 });
    runUntil(w, () => b.action?.spec.id === CHANNEL_ID, 5);
    runFor(w, 0.6);
    dealDamage(w, p, b, spec({ base: { physical: 1 }, stagger: 100 }));
    expect(w.telegraphs.filter((t) => t.ownerId === b.id)).toHaveLength(0);
    runFor(w, 2);
    expect(w.entities.filter((e) => e.data[SUMMONER_KEY] === b.id)).toHaveLength(0);
  });

  it('never keeps more than 6 summons alive', () => {
    const w = makeWorld(30, 20, 4);
    sturdyPlayer(w, 4, 10);
    const b = createEnemy(w, 'bone_caller', { x: 16, y: 10 });
    for (let i = 0; i < 6; i++) createEnemy(w, 'husk', { x: 24 + (i % 3), y: 3 + Math.floor(i / 3) * 14 }, { summonerId: b.id });
    const started = attacks(w, b);
    // Pin the husks far away so they do not die or interfere.
    runFor(w, 9, () => {
      for (const e of w.entities) if (e.data[SUMMONER_KEY] === b.id) { e.vel.x = 0; e.vel.y = 0; }
    });
    expect(started).not.toContain(CHANNEL_ID);
  });

  it('flees when the player comes within 4 u and keeps behind its allies', () => {
    const w = makeWorld(30, 30, 4);
    const p = sturdyPlayer(w, 15, 15);
    bystander(w, 2, 2);
    const b = createEnemy(w, 'bone_caller', { x: 17.5, y: 15 });
    step(w);
    b.ai!.cooldowns.summon = Infinity;
    runFor(w, 1.5);
    expect(Math.hypot(b.pos.x - p.pos.x, b.pos.y - p.pos.y)).toBeGreaterThan(4);

    const w2 = makeWorld(30, 30, 4);
    const p2 = sturdyPlayer(w2, 15, 15);
    const knight = createEnemy(w2, 'grave_knight', { x: 15, y: 10 });
    const b2 = createEnemy(w2, 'bone_caller', { x: 20, y: 18 });
    step(w2);
    b2.ai!.cooldowns.summon = Infinity;
    knight.ai!.cooldowns.bash = Infinity;
    knight.ai!.cooldowns.cleave = Infinity;
    runFor(w2, 9, () => { knight.pos.x = 15; knight.pos.y = 10; });
    // The caller ends up beyond the knight, on the far side from the player.
    expect(b2.pos.y).toBeLessThan(knight.pos.y);
    expect(Math.hypot(b2.pos.x - p2.pos.x, b2.pos.y - p2.pos.y)).toBeGreaterThan(6.5);
  });
});

describe('fairness', () => {
  const cases: [string, number][] = [['husk', 1.4], ['grave_knight', 1.6], ['ash_cultist', 7], ['gorehound', 6], ['husk', 1.4]];

  it.each(cases)('every %s hit on the player is preceded by a telegraph that finished filling (≥ 0.45 s)', (defId, dist) => {
    const w = makeWorld(30, 30, defId.length * 7 + dist * 10);
    const p = sturdyPlayer(w, 15, 15);
    const e = createEnemy(w, defId, { x: 15 + dist, y: 15 }, { elite: defId === 'husk' && dist > 1 });
    const tgs = logTelegraphs(w);
    const hits: { t: number; sourceId: number; raw: number }[] = [];
    w.events.on('damageTaken', (ev) => {
      if (ev.target !== p || ev.spec.tags.includes('dot') || !ev.source) return;
      let raw = 0;
      for (const v of Object.values(ev.spec.base)) raw += v ?? 0;
      hits.push({ t: w.time, sourceId: ev.source.id, raw });
    });
    runFor(w, 14, () => {
      // Keep the player in reach of melee enemies.
      if (defId === 'husk' || defId === 'grave_knight') { p.pos.x = e.pos.x - 1.3; p.pos.y = e.pos.y; }
    });
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) {
      const before = tgs.filter((t) => t.ownerId === h.sourceId && t.start <= h.t - 0.45 + 1e-6 && t.start + t.duration <= h.t + 1e-6 && h.t - t.start < 4);
      expect(before.length, `${defId} hit at ${h.t.toFixed(3)} (${h.raw} raw) without a telegraph`).toBeGreaterThan(0);
      if (h.raw >= 18) expect(before.some((t) => t.danger === 'heavy'), `${defId} heavy hit without a heavy telegraph`).toBe(true);
    }
  });

  it('frenzied elites still respect the 0.45 s / 0.8 s wind-up floors', () => {
    const w = makeWorld(30, 30, 1);
    sturdyPlayer(w, 15, 15);
    const tgs = logTelegraphs(w);
    const h = createEnemy(w, 'husk', { x: 16.3, y: 15 }, { elite: true, modifier: 'frenzied' });
    const k = createEnemy(w, 'grave_knight', { x: 15, y: 16.4 }, { elite: true, modifier: 'frenzied' });
    runFor(w, 10);
    const own = (e: Entity): TelegraphLog[] => tgs.filter((t) => t.ownerId === e.id);
    expect(own(h).length).toBeGreaterThan(0);
    for (const t of own(h)) expect(t.duration).toBeGreaterThanOrEqual(0.45 - 1e-9);
    expect(own(k).length).toBeGreaterThan(0);
    for (const t of own(k)) expect(t.duration).toBeGreaterThanOrEqual(t.danger === 'heavy' ? 0.8 - 1e-9 : 0.45 - 1e-9);
  });

  it('no attacks start while staggered or stunned, and a stagger cancels the wind-up', () => {
    const w = makeWorld(20, 20, 2);
    const p = sturdyPlayer(w, 10, 10);
    const h = createEnemy(w, 'husk', { x: 11.3, y: 10 });
    const started = attacks(w, h);
    runUntil(w, () => h.action?.spec.id === CLAW_ID, 4);
    dealDamage(w, p, h, spec({ base: { physical: 1 }, stagger: 50 }));
    expect(h.action?.spec.id).toBe('combat.stagger');
    expect(w.telegraphs.filter((t) => t.ownerId === h.id)).toHaveLength(0);
    const n = started.length;
    runFor(w, 1.1);
    expect(started.length).toBe(n);
    expect(p.player!.stats.damageTaken).toBe(0);
    runUntil(w, () => !h.action, 1);
    applyStatus(w, h, null, 'stun', 1.5, 0);
    const m = started.length;
    runFor(w, 1.4);
    expect(started.length).toBe(m);
    expect(Math.hypot(h.pos.x - h.prevPos.x, h.pos.y - h.prevPos.y)).toBe(0);
  });

  it('enemies steer around pillars toward the player', () => {
    const w = makeWorld(24, 24, 3);
    const p = sturdyPlayer(w, 12, 18);
    w.map.props.push({ id: 1, kind: 'pillar', pos: { x: 12, y: 12 }, radius: 0.8, solid: true, variant: 0, rot: 0 });
    const k = createEnemy(w, 'grave_knight', { x: 12, y: 6 });
    runFor(w, 8);
    expect(Math.hypot(k.pos.x - p.pos.x, k.pos.y - p.pos.y)).toBeLessThan(3);
  });

  it('enemies idle when the player is dead', () => {
    const w = makeWorld(20, 20, 2);
    const p = sturdyPlayer(w, 10, 10);
    const h = createEnemy(w, 'husk', { x: 14, y: 10 });
    p.alive = false;
    const started = attacks(w, h);
    runFor(w, 2);
    expect(started).toEqual([]);
    expect(Math.hypot(h.vel.x, h.vel.y)).toBe(0);
  });
});

describe('ember bolt projectile', () => {
  it('flies at the position the player had at release (dodgeable) and applies burn', () => {
    const w = makeWorld(30, 30, 3);
    const p = sturdyPlayer(w, 15, 15);
    const c = createEnemy(w, 'ash_cultist', { x: 22, y: 15 });
    c.ai!.cooldowns.ring = Infinity;
    const started = attacks(w, c);
    runUntil(w, () => w.entities.some((e) => e.kind === 'projectile'), 4);
    expect(started).toEqual([BOLT_ID]);
    const bolt = w.entities.find((e) => e.kind === 'projectile')!;
    expect(Math.abs(Math.atan2(p.pos.y - bolt.pos.y, p.pos.x - bolt.pos.x) - bolt.facing)).toBeLessThan(0.05);
    runFor(w, 1.2);
    expect(p.player!.stats.damageTaken).toBeGreaterThanOrEqual(12);
    expect(hasStatus(p, 'burn')).toBe(true);
  });
});
