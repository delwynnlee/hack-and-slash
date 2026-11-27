import { describe, expect, it } from 'vitest';
import { startAction } from '../src/sim/actions';
import {
  CORPSE_SECONDS, LAST_COMBAT_KEY, STAGGER_ACTION_ID, dealDamage, formatDamage, gainResource, heal, killEntity,
  queryCircle, queryCone, queryLine, spendResource, updateVitals,
} from '../src/sim/combat';
import { hasStatus } from '../src/sim/status';
import type { GameEvents } from '../src/sim/types';
import { actionSpec, fxOfType, makeWorld, runFor, runSteps, sfxIds, spawnFighter, spawnPlayer, spec, stepCore } from './helpers/combatHarness';

function record<K extends keyof GameEvents>(w: ReturnType<typeof makeWorld>, type: K): GameEvents[K][] {
  const out: GameEvents[K][] = [];
  w.events.on(type, (ev) => out.push(ev));
  return out;
}

describe('dealDamage: life, barrier, dummies', () => {
  it('reduces life and records lastDamagedAt and combat time for both sides', () => {
    const w = makeWorld();
    const a = spawnPlayer(w), t = spawnFighter(w, { life: 50 });
    w.time = 2;
    const r = dealDamage(w, a, t, spec({ base: { physical: 12 } }))!;
    expect(r.total).toBe(12);
    expect(t.health!.hp).toBe(38);
    expect(t.health!.lastDamagedAt).toBe(2);
    expect(t.data[LAST_COMBAT_KEY]).toBe(2);
    expect(a.data[LAST_COMBAT_KEY]).toBe(2);
  });

  it('barrier absorbs first, then life', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { life: 50 });
    t.health!.barrier = 8;
    dealDamage(w, null, t, spec({ base: { physical: 10 } }));
    expect(t.health!.barrier).toBe(0);
    expect(t.health!.hp).toBe(48);
  });

  it('returns null for dead, removed or health-less targets', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    t.alive = false;
    expect(dealDamage(w, null, t, spec())).toBeNull();
    const u = spawnFighter(w);
    u.health = undefined;
    expect(dealDamage(w, null, u, spec())).toBeNull();
  });

  it('training dummies never drop below 1 life and never die', () => {
    const w = makeWorld();
    const d = spawnFighter(w, { kind: 'dummy', life: 30 });
    const r = dealDamage(w, null, d, spec({ base: { physical: 500 } }))!;
    expect(r.killed).toBe(false);
    expect(d.alive).toBe(true);
    expect(d.health!.hp).toBe(1);
    dealDamage(w, null, d, spec({ base: { physical: 500 } }));
    expect(d.health!.hp).toBe(1);
  });

  it('evaded hits change nothing and show an Evaded text', () => {
    const w = makeWorld();
    const t = spawnPlayer(w);
    t.invulnerableUntil = 1;
    const taken = record(w, 'damageTaken');
    const r = dealDamage(w, null, t, spec({ base: { physical: 50 }, stagger: 100, knockback: 10 }))!;
    expect(r.evaded).toBe(true);
    expect(t.health!.hp).toBe(120);
    expect(t.poise!.current).toBe(60);
    expect(t.push).toEqual({ x: 0, y: 0 });
    expect(taken).toHaveLength(0);
    expect(fxOfType(w.drainFx(), 'text')[0].text).toBe('Evaded');
  });
});

describe('poise and stagger', () => {
  it('breaking poise staggers enemies for 1.2 s, interrupts their action and emits events', () => {
    const w = makeWorld();
    const a = spawnPlayer(w);
    const t = spawnFighter(w, { poise: 15 });
    const ended: boolean[] = [];
    startAction(w, t, actionSpec({ id: 'windup', anim: 'windup', duration: 1 }), { onEnd: (_w, _e, _i, interrupted) => ended.push(interrupted) });
    const staggered = record(w, 'staggered');
    const r = dealDamage(w, a, t, spec({ stagger: 15 }))!;
    expect(r.staggered).toBe(true);
    expect(ended).toEqual([true]);
    expect(t.poise!.current).toBe(0);
    expect(t.poise!.staggeredUntil).toBeCloseTo(1.2, 9);
    expect(t.action?.spec.id).toBe(STAGGER_ACTION_ID);
    expect(t.vis.anim).toBe('stagger');
    expect(staggered).toHaveLength(1);
    expect(staggered[0].source).toBe(a);
    expect(sfxIds(w.drainFx())).toContain('stagger');
  });

  it('players stagger for 0.6 s', () => {
    const w = makeWorld();
    const p = spawnPlayer(w, { poise: 10 });
    dealDamage(w, null, p, spec({ stagger: 10 }));
    expect(p.poise!.staggeredUntil).toBeCloseTo(0.6, 9);
  });

  it('poise damage scales with source staggerPower and is halved when guarded', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { pos: { x: 10, y: 8 }, stats: { staggerPower: 2 } });
    const t = spawnFighter(w, { poise: 100, pos: { x: 8, y: 8 } });
    dealDamage(w, a, t, spec({ stagger: 10 }));
    expect(t.poise!.current).toBe(80);
    const k = spawnFighter(w, { poise: 100, pos: { x: 8, y: 8 }, facing: 0, guard: { halfAngle: 1.2, reduction: 0.8, active: true } });
    dealDamage(w, a, k, spec({ stagger: 10 }));
    expect(k.poise!.current).toBe(90);
  });

  it('superArmor ignores stagger and knockback', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { poise: 10 });
    startAction(w, t, actionSpec({ id: 'spin', anim: 'spin', superArmor: true }));
    const r = dealDamage(w, null, t, spec({ stagger: 50, knockback: 10 }), { x: 1, y: 0 })!;
    expect(r.staggered).toBe(false);
    expect(t.poise!.current).toBe(10);
    expect(t.action?.spec.id).toBe('spin');
    expect(t.push).toEqual({ x: 0, y: 0 });
  });

  it('stagger ends after its duration: poise refills and the entity may act again', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { poise: 15 });
    dealDamage(w, null, t, spec({ stagger: 20 }));
    runFor(w, 1.1);
    expect(t.poise!.staggeredUntil).toBeGreaterThan(w.time);
    expect(startAction(w, t, actionSpec())).toBeNull();
    runFor(w, 0.15);
    expect(t.poise!.staggeredUntil).toBe(0);
    expect(t.poise!.current).toBe(15);
    expect(t.action).toBeNull();
    expect(t.vis.anim).toBe('idle');
    expect(startAction(w, t, actionSpec())).not.toBeNull();
  });

  it('poise refills after 2.5 s without hits', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { poise: 40 });
    dealDamage(w, null, t, spec({ stagger: 25 }));
    expect(t.poise!.current).toBe(15);
    runFor(w, 2.3);
    expect(t.poise!.current).toBe(15);
    runFor(w, 0.3);
    expect(t.poise!.current).toBe(40);
  });

  it('light enemies flinch (hit anim 0.2 s) without losing poise-free wind-ups', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { poise: 100 });
    dealDamage(w, null, t, spec({ stagger: 5 }));
    expect(t.vis.anim).toBe('hit');
    expect(t.vis.animDur).toBeCloseTo(0.2, 9);
    runFor(w, 0.25);
    expect(t.vis.anim).toBe('idle');
    // With an action running the action keeps going and no flinch anim replaces it.
    startAction(w, t, actionSpec({ anim: 'windup' }));
    dealDamage(w, null, t, spec({ stagger: 5 }));
    expect(t.vis.anim).toBe('windup');
    expect(t.action).not.toBeNull();
  });
});

describe('knockback, statuses, flash, sustain', () => {
  it('knockback pushes along the hit direction / mass, halved when blocked', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { pos: { x: 6, y: 8 } });
    const t = spawnFighter(w, { pos: { x: 8, y: 8 }, mass: 2 });
    dealDamage(w, a, t, spec({ knockback: 8 }));
    expect(t.push.x).toBeCloseTo(4, 9);
    expect(t.push.y).toBeCloseTo(0, 9);
    const g = spawnFighter(w, { pos: { x: 8, y: 9 }, facing: Math.PI, mass: 1, guard: { halfAngle: 1.5, reduction: 0.5, active: true } });
    dealDamage(w, a, g, spec({ knockback: 8 }), { x: 1, y: 0 });
    expect(Math.hypot(g.push.x, g.push.y)).toBeCloseTo(4, 9);
  });

  it('applies spec statuses by chance roll', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    dealDamage(w, null, t, spec({ statuses: [{ id: 'vulnerable', chance: 1, duration: 4, magnitude: 0.2 }, { id: 'burn', chance: 0, duration: 2, magnitude: 3 }] }));
    expect(hasStatus(t, 'vulnerable')).toBe(true);
    expect(hasStatus(t, 'burn')).toBe(false);
  });

  it('sets a 0.08 s hit-flash that decays', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    dealDamage(w, null, t, spec());
    expect(t.vis.hitFlash).toBeCloseTo(0.08, 9);
    runSteps(w, 6);
    expect(t.vis.hitFlash).toBe(0);
  });

  it('heals the source by lifeOnHit + lifeSteal × damage, and lifeOnKill on kills', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { stats: { lifeOnHit: 3, lifeSteal: 0.1, lifeOnKill: 10 } });
    a.health!.hp = 50;
    const t = spawnFighter(w, { life: 100 });
    dealDamage(w, a, t, spec({ base: { physical: 20 } }));
    expect(a.health!.hp).toBeCloseTo(55, 9);
    const weak = spawnFighter(w, { life: 5 });
    dealDamage(w, a, weak, spec({ base: { physical: 20 } }));
    expect(a.health!.hp).toBeCloseTo(55 + 3 + 2 + 10, 9);
  });

  it('tracks run statistics for the player', () => {
    const w = makeWorld();
    const p = spawnPlayer(w);
    const t = spawnFighter(w, { life: 30 });
    dealDamage(w, p, t, spec({ base: { physical: 12 } }));
    dealDamage(w, p, t, spec({ base: { physical: 20 } }));
    dealDamage(w, t, p, spec({ base: { physical: 7 } }));
    expect(p.player!.stats.damageDealt).toBe(32);
    expect(p.player!.stats.highestHit).toBe(20);
    expect(p.player!.stats.kills).toBe(1);
    expect(p.player!.stats.damageTaken).toBe(7);
  });
});

describe('presentation feedback', () => {
  it('emits hit, white damage text and rig sfx; crits add gold text and crit sfx', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { stats: { critChance: 1, critMulti: 2 } });
    const t = spawnFighter(w, { rig: 'grave_knight', life: 500 });
    dealDamage(w, a, t, spec());
    let fx = w.drainFx();
    expect(fxOfType(fx, 'hit')).toHaveLength(1);
    expect(fxOfType(fx, 'text')[0]).toMatchObject({ kind: 'damage', text: '10' });
    expect(sfxIds(fx)).toEqual(['hit_armor']);
    dealDamage(w, a, t, spec({ canCrit: true }));
    fx = w.drainFx();
    expect(fxOfType(fx, 'text')[0]).toMatchObject({ kind: 'crit', text: '20' });
    expect(fxOfType(fx, 'hit')[0].crit).toBe(true);
    expect(sfxIds(fx)).toEqual(['hit_armor', 'crit']);
  });

  it('husks alternate flesh/bone, blocks play hit_block, player hits are red with player_hurt', () => {
    const w = makeWorld();
    const h = spawnFighter(w, { rig: 'husk', life: 500 });
    dealDamage(w, null, h, spec());
    dealDamage(w, null, h, spec());
    expect(sfxIds(w.drainFx())).toEqual(['hit_flesh', 'hit_bone']);
    const k = spawnFighter(w, { rig: 'grave_knight', facing: 0, guard: { halfAngle: 1.2, reduction: 0.8, active: true } });
    dealDamage(w, null, k, spec(), { x: -1, y: 0 });
    expect(sfxIds(w.drainFx())).toEqual(['hit_block']);
    const p = spawnPlayer(w);
    dealDamage(w, null, p, spec({ base: { physical: 5 } }));
    const fx = w.drainFx();
    expect(fxOfType(fx, 'text')[0].kind).toBe('player_damage');
    expect(sfxIds(fx)).toEqual(['player_hurt']);
  });

  it('requests hit-stop (+25 ms on player crits) and one shake per step for multi-target hits', () => {
    const w = makeWorld();
    const p = spawnPlayer(w, { stats: { critChance: 1 } });
    const t1 = spawnFighter(w, { life: 500 }), t2 = spawnFighter(w, { life: 500 });
    dealDamage(w, p, t1, spec({ hitstopMs: 70, shake: 0.35 }));
    dealDamage(w, p, t2, spec({ hitstopMs: 70, shake: 0.35 }));
    expect(w.hitstop).toBeCloseTo(0.07, 9);
    expect(fxOfType(w.drainFx(), 'shake')).toHaveLength(1);
    w.hitstop = 0;
    dealDamage(w, p, t1, spec({ hitstopMs: 0, canCrit: true }));
    expect(w.hitstop).toBeCloseTo(0.025, 9);
  });

  it('haptics: heavy player hits tick light; player damage ≥ 10 % medium, ≥ 25 % heavy', () => {
    const w = makeWorld();
    const p = spawnPlayer(w);
    const t = spawnFighter(w, { life: 500 });
    dealDamage(w, p, t, spec({ hitstopMs: 45 }));
    expect(fxOfType(w.drainFx(), 'haptic').map((h) => h.pattern)).toEqual(['light']);
    dealDamage(w, t, p, spec({ base: { physical: 12 } }));
    expect(fxOfType(w.drainFx(), 'haptic').map((h) => h.pattern)).toEqual(['medium']);
    dealDamage(w, t, p, spec({ base: { physical: 30 } }));
    expect(fxOfType(w.drainFx(), 'haptic').map((h) => h.pattern)).toEqual(['heavy']);
    dealDamage(w, t, p, spec({ base: { physical: 5 } }));
    expect(fxOfType(w.drainFx(), 'haptic')).toHaveLength(0);
  });

  it('formats damage numbers', () => {
    expect(formatDamage(12.4)).toBe('12');
    expect(formatDamage(7)).toBe('7');
    expect(formatDamage(2.5)).toBe('3');
    expect(formatDamage(5.4)).toBe('5');
    expect(formatDamage(1.3)).toBe('1');
    expect(formatDamage(0.3)).toBe('1');
    expect(formatDamage(0)).toBe('0');
  });
});

describe('gameplay events', () => {
  it('emits hitLanded, critHit, damageTaken and damageBlocked', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { pos: { x: 10, y: 8 }, stats: { critChance: 1 } });
    const t = spawnFighter(w, { pos: { x: 8, y: 8 }, facing: 0, life: 500, guard: { halfAngle: 1.2, reduction: 0.8, active: true } });
    const landed = record(w, 'hitLanded'), crits = record(w, 'critHit'), taken = record(w, 'damageTaken'), blocked = record(w, 'damageBlocked');
    dealDamage(w, a, t, spec({ base: { physical: 100 }, canCrit: true }));
    expect(landed).toHaveLength(1);
    expect(crits).toHaveLength(1);
    expect(taken).toHaveLength(1);
    expect(blocked).toHaveLength(1);
    expect(blocked[0].amountBlocked).toBe(120);
    // DoT: damageTaken only
    dealDamage(w, a, t, spec({ tags: ['dot'], unscaled: true }));
    expect(landed).toHaveLength(1);
    expect(taken).toHaveLength(2);
  });
});

describe('killEntity', () => {
  it('kills on lethal damage: events, death fx/sfx, corpse fling, interrupt, removal timing', () => {
    const w = makeWorld();
    const a = spawnPlayer(w, { pos: { x: 6, y: 8 } });
    const t = spawnFighter(w, { pos: { x: 8, y: 8 }, life: 20, rig: 'gorehound' });
    const ended: boolean[] = [];
    startAction(w, t, actionSpec(), { onEnd: (_w, _e, _i, interrupted) => ended.push(interrupted) });
    t.statuses.push({ id: 'burn', sourceId: null, stacks: 1, remaining: 3, duration: 3, magnitude: 2, tickTimer: 0.5 });
    const killed = record(w, 'killed');
    w.time = 1;
    const r = dealDamage(w, a, t, spec({ base: { physical: 50 }, knockback: 4 }))!;
    expect(r.killed).toBe(true);
    expect(r.overkill).toBe(30);
    expect(t.alive).toBe(false);
    expect(t.health!.hp).toBe(0);
    expect(ended).toEqual([true]);
    expect(t.action).toBeNull();
    expect(t.vis.anim).toBe('death');
    expect(t.statuses).toHaveLength(0);
    expect(t.removeAt).toBeCloseTo(1 + CORPSE_SECONDS, 9);
    expect(t.push.x).toBeGreaterThan(0);
    expect(Math.abs(t.push.y)).toBeLessThan(1e-9);
    expect(killed).toHaveLength(1);
    expect(killed[0]).toMatchObject({ target: t, killer: a });
    const fx = w.drainFx();
    const death = fxOfType(fx, 'death')[0];
    expect(death).toMatchObject({ entityId: t.id, rig: 'gorehound', overkill: true });
    expect(death.dir.x).toBeCloseTo(1, 9);
    expect(sfxIds(fx)).toContain('death_beast');
    // The corpse slides, then is removed after 6 s.
    stepCore(w);
    expect(t.pos.x).toBeGreaterThan(8);
    runFor(w, CORPSE_SECONDS - 0.1);
    expect(w.get(t.id)).toBe(t);
    runFor(w, 0.2);
    expect(w.get(t.id)).toBeUndefined();
  });

  it('overkill flag only when overkill ≥ 50 % of max life; death sfx by rig', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { life: 100, rig: 'grave_knight' });
    t.health!.hp = 10;
    dealDamage(w, null, t, spec({ base: { physical: 40 } }));
    const fx = w.drainFx();
    expect(fxOfType(fx, 'death')[0].overkill).toBe(false);
    expect(sfxIds(fx)).toContain('death_heavy');
  });

  it('a dead player stays (removeAt Infinity); killEntity is idempotent', () => {
    const w = makeWorld();
    const p = spawnPlayer(w);
    const killed = record(w, 'killed');
    killEntity(w, p, null, null);
    killEntity(w, p, null, null);
    expect(p.alive).toBe(false);
    expect(p.removeAt).toBe(Infinity);
    expect(killed).toHaveLength(1);
    runFor(w, 10);
    expect(w.get(p.id)).toBe(p);
  });
});

describe('heal and resources', () => {
  it('heal returns the applied amount and reports overheal', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { life: 100 });
    t.health!.hp = 90;
    const healed = record(w, 'healed');
    expect(heal(w, t, 25)).toBe(10);
    expect(t.health!.hp).toBe(100);
    expect(healed[0]).toMatchObject({ amount: 10, overheal: 15 });
    expect(fxOfType(w.drainFx(), 'heal')[0].amount).toBe(10);
    t.alive = false;
    expect(heal(w, t, 10)).toBe(0);
  });

  it('spendResource fails when unaffordable and emits resourceSpent', () => {
    const w = makeWorld();
    const p = spawnPlayer(w, { resource: { kind: 'rage', current: 30, max: 100 } });
    const spent = record(w, 'resourceSpent');
    expect(spendResource(w, p, 35)).toBe(false);
    expect(p.resource!.current).toBe(30);
    expect(spendResource(w, p, 15)).toBe(true);
    expect(p.resource!.current).toBe(15);
    expect(spent).toEqual([{ entity: p, amount: 15 }]);
  });

  it('gainResource clamps, scales with resourceGen, updates lastGainAt, signals full rage', () => {
    const w = makeWorld();
    const p = spawnPlayer(w, { resource: { kind: 'rage', current: 90, max: 100 }, stats: { resourceGen: 0.5 } });
    const gained = record(w, 'resourceGained');
    w.time = 3;
    gainResource(w, p, 4);
    expect(p.resource!.current).toBe(96);
    expect(p.resource!.lastGainAt).toBe(3);
    gainResource(w, p, 10);
    expect(p.resource!.current).toBe(100);
    expect(gained.map((g) => g.amount)).toEqual([6, 4]);
    expect(sfxIds(w.drainFx())).toEqual(['rage_full']);
  });
});

describe('hit queries', () => {
  it('queryCone includes targets whose radius pokes into the cone and excludes allies/behind', () => {
    const w = makeWorld();
    const origin = { x: 8, y: 8 };
    const ahead = spawnFighter(w, { pos: { x: 10, y: 8 } });
    // Centre at 60° off-axis, distance 1.5: outside a 45° half-angle by centre, inside by radius.
    const edge = spawnFighter(w, { pos: { x: 8 + 1.5 * Math.cos(Math.PI / 3), y: 8 + 1.5 * Math.sin(Math.PI / 3) }, radius: 0.5 });
    const behind = spawnFighter(w, { pos: { x: 6.5, y: 8 } });
    const far = spawnFighter(w, { pos: { x: 11, y: 8 } });
    const ally = spawnPlayer(w, { pos: { x: 9, y: 8 } });
    const hits = queryCone(w, origin, 0, 2.3, Math.PI / 4, 'player');
    expect(hits).toContain(ahead);
    expect(hits).toContain(edge);
    expect(hits).not.toContain(behind);
    expect(hits).not.toContain(far);
    expect(hits).not.toContain(ally);
  });

  it('queryCircle accounts for target radius and skips the dead', () => {
    const w = makeWorld();
    const a = spawnFighter(w, { pos: { x: 10.3, y: 8 }, radius: 0.4 });
    const b = spawnFighter(w, { pos: { x: 10.5, y: 8 }, radius: 0.4 });
    const dead = spawnFighter(w, { pos: { x: 9, y: 8 } });
    dead.alive = false;
    const hits = queryCircle(w, { x: 8, y: 8 }, 2, 'player');
    expect(hits).toEqual([a]);
    expect(hits).not.toContain(b);
  });

  it('queryLine hits a capsule including target radius', () => {
    const w = makeWorld(20, 20);
    const on = spawnFighter(w, { pos: { x: 12, y: 8.9 }, radius: 0.4 });
    const off = spawnFighter(w, { pos: { x: 12, y: 9.5 }, radius: 0.4 });
    const beyond = spawnFighter(w, { pos: { x: 17.5, y: 8 } });
    const before = spawnFighter(w, { pos: { x: 7.2, y: 8 }, radius: 0.4 });
    const hits = queryLine(w, { x: 8, y: 8 }, { x: 1, y: 0 }, 8, 0.6, 'player');
    expect(hits).toContain(on);
    expect(hits).not.toContain(off);
    expect(hits).not.toContain(beyond);
    expect(hits).toContain(before);
  });
});

describe('updateVitals', () => {
  it('regenerates life and mana', () => {
    const w = makeWorld();
    const p = spawnPlayer(w, { stats: { lifeRegen: 2, resourceRegen: 5 }, resource: { kind: 'mana', current: 0, max: 100 } });
    p.health!.hp = 100;
    updateVitals(w, 1);
    expect(p.health!.hp).toBe(102);
    expect(p.resource!.current).toBe(5);
  });

  it('rage decays 8/s only after 3 s without dealing or taking damage', () => {
    const w = makeWorld();
    const p = spawnPlayer(w, { resource: { kind: 'rage', current: 50, max: 100 } });
    const t = spawnFighter(w, { life: 1000 });
    dealDamage(w, p, t, spec());
    runFor(w, 2.9);
    expect(p.resource!.current).toBe(50);
    runFor(w, 1.1);
    expect(p.resource!.current).toBeGreaterThan(50 - 8 * 1.0 - 0.01);
    expect(p.resource!.current).toBeLessThan(50 - 8 * 0.9);
    // Taking damage also counts as combat.
    dealDamage(w, t, p, spec({ base: { physical: 1 } }));
    const now = p.resource!.current;
    runFor(w, 2);
    expect(p.resource!.current).toBe(now);
  });

  it('barrier decays 10 %/s', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    t.health!.barrier = 100;
    runFor(w, 1);
    expect(t.health!.barrier).toBeGreaterThan(89.5);
    expect(t.health!.barrier).toBeLessThan(90.5);
  });
});
