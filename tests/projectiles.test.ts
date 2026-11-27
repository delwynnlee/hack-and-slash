import { describe, expect, it } from 'vitest';
import { startAction } from '../src/sim/actions';
import { DEFAULT_PROJECTILE_Z, spawnProjectile, updateProjectiles } from '../src/sim/projectiles';
import type { ProjectileOptions } from '../src/sim/projectiles';
import { hasStatus } from '../src/sim/status';
import type { Entity, GameEvents } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { DT, actionSpec, fxOfType, makeWorld, runFor, sfxIds, solidRect, spawnFighter, spawnPlayer, spec, stepCore } from './helpers/combatHarness';

function bolt(w: World, owner: Entity, over: Partial<ProjectileOptions> = {}): Entity {
  return spawnProjectile(w, owner, {
    pos: { x: owner.pos.x, y: owner.pos.y }, dir: { x: 1, y: 0 }, speed: 10, maxRange: 12,
    spec: spec({ base: { fire: 12 }, tags: ['spell', 'projectile'] }), visual: 'firebolt', ...over,
  });
}

describe('spawnProjectile', () => {
  it('creates a non-solid projectile entity with the visual contract filled in', () => {
    const w = makeWorld(24, 24);
    const caster = spawnFighter(w, { pos: { x: 4, y: 4 } });
    const p = bolt(w, caster, { dir: { x: 0, y: 2 } });
    expect(w.get(p.id)).toBe(p);
    expect(p.kind).toBe('projectile');
    expect(p.team).toBe('enemy');
    expect(p.solid).toBe(false);
    expect(p.z).toBe(DEFAULT_PROJECTILE_Z);
    expect(p.vis.rig).toBe('projectile');
    expect(p.vis.projectile).toBe('firebolt');
    expect(p.vel.x).toBeCloseTo(0, 9);
    expect(p.vel.y).toBeCloseTo(10, 9);
    expect(p.facing).toBeCloseTo(Math.PI / 2, 9);
    expect(p.projectile).toMatchObject({ ownerId: caster.id, team: 'enemy', speed: 10, maxRange: 12, traveled: 0, pierce: 0, hitIds: [] });
  });
});

describe('flight', () => {
  it('moves speed × dt per step and expires at max range', () => {
    const w = makeWorld(40, 40);
    const caster = spawnFighter(w, { pos: { x: 4, y: 20 } });
    const p = bolt(w, caster, { speed: 9, maxRange: 6 });
    updateProjectiles(w, DT);
    expect(p.pos.x).toBeCloseTo(4 + 9 * DT, 9);
    runFor(w, 0.6);
    expect(p.projectile!.traveled).toBeCloseTo(9 * (0.6 + DT), 6);
    runFor(w, 0.2);
    expect(p.remove).toBe(true);
    expect(w.get(p.id)).toBeUndefined();
    expect(p.pos.x).toBeCloseTo(10, 6);
  });

  it('homing turns toward its target at the homing rate', () => {
    const w = makeWorld(40, 40);
    const player = spawnPlayer(w, { pos: { x: 10, y: 20 } });
    const target = spawnFighter(w, { pos: { x: 14, y: 26 } });
    const p = bolt(w, player, { speed: 6, maxRange: 30, homing: 4, targetId: target.id });
    const hits: GameEvents['damageTaken'][] = [];
    w.events.on('damageTaken', (ev) => hits.push(ev));
    runFor(w, 2);
    expect(hits.map((h) => h.target)).toEqual([target]);
    expect(p.remove).toBe(true);
  });
});

describe('hits', () => {
  it('damages the first hostile once (owner credited, travel direction), ignores allies and owner', () => {
    const w = makeWorld(24, 24);
    const caster = spawnFighter(w, { pos: { x: 4, y: 10 } });
    const ally = spawnFighter(w, { pos: { x: 6, y: 10 } });
    const player = spawnPlayer(w, { pos: { x: 9, y: 10 } });
    const taken: GameEvents['damageTaken'][] = [];
    w.events.on('damageTaken', (ev) => { if (!ev.spec.tags.includes('dot')) taken.push(ev); });
    const p = bolt(w, caster, { spec: spec({ base: { fire: 12 }, tags: ['spell', 'projectile'], statuses: [{ id: 'burn', chance: 1, duration: 2, magnitude: 3 }] }) });
    runFor(w, 1);
    expect(taken).toHaveLength(1);
    expect(taken[0].target).toBe(player);
    expect(taken[0].source).toBe(caster);
    expect(player.health!.hp).toBeLessThan(120);
    expect(hasStatus(player, 'burn')).toBe(true);
    expect(ally.health!.hp).toBe(100);
    expect(p.remove).toBe(true);
    expect(fxOfType(w.drainFx(), 'hit')[0].dir).toEqual({ x: 1, y: 0 });
  });

  it('pierce lets it pass through N targets, each hit once', () => {
    const w = makeWorld(30, 30);
    const player = spawnPlayer(w, { pos: { x: 3, y: 10 } });
    const a = spawnFighter(w, { pos: { x: 6, y: 10 } });
    const b = spawnFighter(w, { pos: { x: 9, y: 10 } });
    const c = spawnFighter(w, { pos: { x: 12, y: 10 } });
    const p = bolt(w, player, { pierce: 1, speed: 12, maxRange: 20, spec: spec({ base: { physical: 10 } }), visual: 'bone_shard' });
    runFor(w, 1.5);
    expect(a.health!.hp).toBe(90);
    expect(b.health!.hp).toBe(90);
    expect(c.health!.hp).toBe(100);
    expect(p.remove).toBe(true);
  });

  it('passes through targets inside i-frames without consuming pierce', () => {
    const w = makeWorld(30, 30);
    const caster = spawnFighter(w, { pos: { x: 3, y: 10 } });
    const player = spawnPlayer(w, { pos: { x: 6, y: 10 } });
    const behind = spawnPlayer(w, { pos: { x: 9, y: 10 } });
    startAction(w, player, actionSpec({ id: 'dodge', anim: 'dodge', duration: 2, iframes: [0, 1] }));
    bolt(w, caster, { speed: 12 });
    runFor(w, 1);
    expect(player.health!.hp).toBe(120);
    expect(behind.health!.hp).toBeLessThan(120);
    expect(fxOfType(w.drainFx(), 'text').some((t) => t.text === 'Evaded')).toBe(true);
  });

  it('explodes on contact: area damage to every hostile in radius once, impact fx', () => {
    const w = makeWorld(30, 30);
    const player = spawnPlayer(w, { pos: { x: 3, y: 10 } });
    const a = spawnFighter(w, { pos: { x: 8, y: 10 } });
    const b = spawnFighter(w, { pos: { x: 8.5, y: 11.2 } });
    const far = spawnFighter(w, { pos: { x: 8, y: 14 } });
    const p = bolt(w, player, { explodeRadius: 1.5, speed: 15, spec: spec({ base: { physical: 20 } }), visual: 'blood_orb' });
    runFor(w, 1);
    expect(a.health!.hp).toBe(80);
    expect(b.health!.hp).toBe(80);
    expect(far.health!.hp).toBe(100);
    expect(p.remove).toBe(true);
    const impacts = fxOfType(w.drainFx(), 'impact');
    expect(impacts).toHaveLength(1);
    expect(impacts[0]).toMatchObject({ radius: 1.5, style: 'explosion' });
  });

  it('kills are credited to the owner', () => {
    const w = makeWorld(30, 30);
    const player = spawnPlayer(w, { pos: { x: 3, y: 10 } });
    const t = spawnFighter(w, { pos: { x: 7, y: 10 }, life: 5 });
    const killed: GameEvents['killed'][] = [];
    w.events.on('killed', (ev) => killed.push(ev));
    bolt(w, player, { spec: spec({ base: { physical: 50 } }) });
    runFor(w, 1);
    expect(t.alive).toBe(false);
    expect(killed[0].killer).toBe(player);
    expect(player.player!.stats.kills).toBe(1);
  });
});

describe('walls', () => {
  it('stops at walls with a visual impact and does not hit targets behind them', () => {
    const w = makeWorld(30, 30);
    solidRect(w, 10, 0, 10, 29);
    const caster = spawnFighter(w, { pos: { x: 4, y: 10 } });
    const player = spawnPlayer(w, { pos: { x: 12, y: 10 } });
    const p = bolt(w, caster, { speed: 40, maxRange: 20 });
    runFor(w, 1);
    expect(p.remove).toBe(true);
    expect(player.health!.hp).toBe(120);
    expect(p.pos.x).toBeGreaterThanOrEqual(10);
    expect(p.pos.x).toBeLessThan(10.3);
    const fx = w.drainFx();
    expect(fxOfType(fx, 'impact')[0].style).toBe('fire');
    expect(sfxIds(fx)).toContain('fire_impact');
  });

  it('explodes on walls and on expiry when explosive', () => {
    const w = makeWorld(30, 30);
    solidRect(w, 10, 0, 10, 29);
    const player = spawnPlayer(w, { pos: { x: 4, y: 10 } });
    const nearWall = spawnFighter(w, { pos: { x: 9, y: 11.5 } });
    bolt(w, player, { explodeRadius: 2, speed: 20, spec: spec({ base: { physical: 10 } }), visual: 'spectral_blade' });
    runFor(w, 1);
    expect(nearWall.health!.hp).toBe(90);

    const w2 = makeWorld(30, 30);
    const p2 = spawnPlayer(w2, { pos: { x: 4, y: 10 } });
    const atEnd = spawnFighter(w2, { pos: { x: 9, y: 12 } });
    bolt(w2, p2, { explodeRadius: 2.5, speed: 10, maxRange: 5, spec: spec({ base: { physical: 10 } }) });
    runFor(w2, 1);
    expect(atEnd.health!.hp).toBe(90);
  });

  it('stops at solid props', () => {
    const w = makeWorld(30, 30);
    w.map.props.push({ id: 1, kind: 'pillar', pos: { x: 8, y: 10 }, radius: 0.7, solid: true, variant: 0, rot: 0 });
    const caster = spawnFighter(w, { pos: { x: 3, y: 10 } });
    const player = spawnPlayer(w, { pos: { x: 12, y: 10 } });
    const p = bolt(w, caster);
    runFor(w, 1.5);
    expect(p.remove).toBe(true);
    expect(player.health!.hp).toBe(120);
  });

  it('never tunnels through a one-tile wall even at very high speed', () => {
    const w = makeWorld(60, 20);
    solidRect(w, 30, 0, 30, 19);
    const caster = spawnFighter(w, { pos: { x: 5, y: 10 } });
    const player = spawnPlayer(w, { pos: { x: 32, y: 10 } });
    const p = bolt(w, caster, { speed: 120, maxRange: 50 });
    for (let i = 0; i < 30 && !p.remove; i++) stepCore(w);
    expect(p.remove).toBe(true);
    expect(p.pos.x).toBeLessThan(30.3);
    expect(player.health!.hp).toBe(120);
  });
});
