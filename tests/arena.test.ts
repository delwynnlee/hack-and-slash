/**
 * The courtyard map (layout, reachability, gates, props, lights) and the wave director (intro,
 * exact wave composition, staggered spawning away from the player, intermissions, victory,
 * defeat, startWave, sandbox spawns). The player module is replaced by a fake so these tests do
 * not depend on the player workstream.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Vec2 } from '../src/core/math';
import { updateActions } from '../src/sim/actions';
import {
  INTERMISSION_SECONDS, LAB_WAVES, MIN_SPAWN_DISTANCE, arenaLayout, createArenaMap, spawnNearPlayer, startLab, updateDirector,
} from '../src/sim/arena';
import { killEntity, updateVitals } from '../src/sim/combat';
import { updateAI } from '../src/sim/enemies/ai';
import { createEnemy } from '../src/sim/enemies/factory';
import { circleBlocked, updatePhysics } from '../src/sim/physics';
import { updateProjectiles } from '../src/sim/projectiles';
import { updateStatuses } from '../src/sim/status';
import type { Entity, FxEvent, MapData, WorldLike } from '../src/sim/types';
import { World } from '../src/sim/world';
import { DT, fxOfType, sfxIds } from './helpers/combatHarness';

vi.mock('../src/sim/player', async () => {
  const { makeEntity } = await import('../src/sim/world');
  const { Stats } = await import('../src/sim/stats');
  return {
    POWER_TIERS: [],
    updatePlayer: (): void => undefined,
    /** Fake Revenant: a plain fighter on the player team. Not spawned, so startLab must spawn it. */
    createPlayer: (w: WorldLike, pos: Vec2): Entity => makeEntity(w, {
      kind: 'player', team: 'player', name: 'Revenant', pos, radius: 0.4,
      stats: new Stats({ maxLife: 100000, maxPoise: 100000 }),
      health: { hp: 100000, max: 100000, barrier: 0, lastDamagedAt: -Infinity },
      poise: { current: 100000, max: 100000, staggeredUntil: 0, lastHitAt: -Infinity },
      vis: { rig: 'revenant', anim: 'idle', animStart: 0, animDur: 1, hitFlash: 0, tint: null, scale: 1, elite: false, equipment: {} },
    }),
  };
});

const idx = (m: MapData, x: number, y: number): number => y * m.width + x;
const isFloor = (m: MapData, x: number, y: number): boolean => m.solid[idx(m, x, y)] === 0 && m.floor[idx(m, x, y)] > 0;

/** 4-neighbour flood fill over floor tiles from a world point. */
function floodTiles(m: MapData, from: Vec2): Uint8Array {
  const seen = new Uint8Array(m.width * m.height);
  const queue: number[] = [idx(m, Math.floor(from.x), Math.floor(from.y))];
  seen[queue[0]] = 1;
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % m.width, y = Math.floor(i / m.width);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= m.width || ny >= m.height) continue;
      const j = idx(m, nx, ny);
      if (seen[j] || !isFloor(m, nx, ny)) continue;
      seen[j] = 1;
      queue.push(j);
    }
  }
  return seen;
}

/**
 * Flood fill for a body of radius r: tiles whose centre the body fits on, linked through 8
 * neighbours when the midpoint fits too (walls and solid props both block).
 */
function floodBodies(w: World, r: number, from: Vec2): { open: Uint8Array; reached: Uint8Array } {
  const m = w.map;
  const open = new Uint8Array(m.width * m.height);
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
    if (isFloor(m, x, y) && !circleBlocked(w, x + 0.5, y + 0.5, r)) open[idx(m, x, y)] = 1;
  }
  const reached = new Uint8Array(m.width * m.height);
  const start = idx(m, Math.floor(from.x), Math.floor(from.y));
  const queue = [start];
  reached[start] = 1;
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % m.width, y = Math.floor(i / m.width);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= m.width || ny >= m.height) continue;
      const j = idx(m, nx, ny);
      if (reached[j] || !open[j]) continue;
      if (circleBlocked(w, x + 0.5 + dx * 0.5, y + 0.5 + dy * 0.5, r)) continue;
      reached[j] = 1;
      queue.push(j);
    }
  }
  return { open, reached };
}

describe('arena map', () => {
  const map = createArenaMap();
  const w = new World(map, 1);

  it('is a ~26×26 ashen crypt with a dark violet-blue ambient', () => {
    expect(map.width).toBe(26);
    expect(map.height).toBe(26);
    expect(map.theme).toBe('ashen_crypt');
    const r = (map.ambientColor >> 16) & 0xff, g = (map.ambientColor >> 8) & 0xff, b = map.ambientColor & 0xff;
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
    expect(Math.max(r, g, b)).toBeLessThan(0x50);
  });

  it('has a one-tile outer wall with exactly three 2-tile gates (north, west, east)', () => {
    const openings: string[] = [];
    for (let i = 0; i < 26; i++) {
      for (const [x, y, side] of [[i, 0, 'N'], [i, 25, 'S'], [0, i, 'W'], [25, i, 'E']] as const) {
        if (!map.solid[idx(map, x, y)]) openings.push(`${side}${i}`);
      }
    }
    expect(openings.sort()).toEqual(['E12', 'E13', 'N12', 'N13', 'W12', 'W13']);
    // One tile thick: the ring just inside is open floor except where the alcove stubs meet the wall.
    for (let i = 2; i < 24; i++) expect(map.solid[idx(map, i, 1)]).toBe(0);
  });

  it('uses floor variants 1..4 with a central ritual circle of variant 5', () => {
    const counts = new Map<number, number>();
    for (let i = 0; i < map.floor.length; i++) counts.set(map.floor[i], (counts.get(map.floor[i]) ?? 0) + 1);
    expect([...counts.keys()].sort()).toEqual([1, 2, 3, 4, 5]);
    expect(map.floor[idx(map, 13, 12)]).toBe(5);
    expect(map.floor[idx(map, 12, 11)]).toBe(5);
    expect(counts.get(5)!).toBeGreaterThan(25);
    expect(counts.get(5)!).toBeLessThan(50);
  });

  it('every floor tile is reachable from the player spawn (flood fill)', () => {
    const seen = floodTiles(map, map.playerSpawn);
    for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
      if (isFloor(map, x, y)) expect(seen[idx(map, x, y)], `tile ${x},${y}`).toBe(1);
    }
  });

  it.each([0.4, 0.55])('every tile a body of radius %s fits on is reachable around props', (r) => {
    const { open, reached } = floodBodies(w, r, map.playerSpawn);
    let openCount = 0;
    for (let i = 0; i < open.length; i++) {
      if (!open[i]) continue;
      openCount++;
      expect(reached[i], `tile ${i % 26},${Math.floor(i / 26)} enclosed for radius ${r}`).toBe(1);
    }
    expect(openCount).toBeGreaterThan(350);
  });

  it('spawns the player centre-south and enemies just inside the gates and at rise points ≥ 5 u away', () => {
    expect(map.playerSpawn.x).toBeCloseTo(13, 0);
    expect(map.playerSpawn.y).toBeGreaterThan(17);
    const layout = arenaLayout(map)!;
    expect(layout.gates).toHaveLength(3);
    expect(layout.risePoints.length).toBeGreaterThanOrEqual(3);
    expect(map.enemySpawns).toEqual([...layout.gates, ...layout.risePoints]);
    const { reached } = floodBodies(w, 0.55, map.playerSpawn);
    for (const s of map.enemySpawns) {
      expect(Math.hypot(s.x - map.playerSpawn.x, s.y - map.playerSpawn.y)).toBeGreaterThanOrEqual(MIN_SPAWN_DISTANCE);
      expect(circleBlocked(w, s.x, s.y, 0.6)).toBe(false);
      expect(reached[idx(map, Math.floor(s.x), Math.floor(s.y))]).toBe(1);
    }
    // Gate spawns sit right behind their openings.
    const [n, west, east] = layout.gates;
    expect(n.y).toBeLessThan(2.5);
    expect(west.x).toBeLessThan(2.5);
    expect(east.x).toBeGreaterThan(23.5);
  });

  it('keeps solid props away from gates and spawn points', () => {
    for (const s of map.enemySpawns) {
      for (const p of map.props) {
        if (!p.solid) continue;
        expect(Math.hypot(p.pos.x - s.x, p.pos.y - s.y) - p.radius, `${p.kind} near spawn ${s.x},${s.y}`).toBeGreaterThanOrEqual(1.5);
      }
    }
    // The straight lane from each gate opening into the courtyard is clear for a knight.
    const lanes: [Vec2, Vec2][] = [[{ x: 13, y: 0.6 }, { x: 13, y: 5 }], [{ x: 0.6, y: 13 }, { x: 5, y: 13 }], [{ x: 25.4, y: 13 }, { x: 21, y: 13 }]];
    for (const [a, b] of lanes) {
      for (let k = 0; k <= 20; k++) {
        const t = k / 20;
        expect(circleBlocked(w, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 0.55)).toBe(false);
      }
    }
  });

  it('dresses the courtyard: 4 large pillars, braziers, candles, graves, rubble, bones, statue, sarcophagus, banners', () => {
    const kinds = new Map<string, number>();
    for (const p of map.props) kinds.set(p.kind, (kinds.get(p.kind) ?? 0) + 1);
    expect(kinds.get('pillar')).toBe(4);
    for (const p of map.props.filter((q) => q.kind === 'pillar')) {
      expect(p.solid).toBe(true);
      expect(p.radius).toBeGreaterThanOrEqual(0.7);
    }
    for (const k of ['brazier', 'candles', 'gravestone', 'rubble', 'bones', 'statue', 'sarcophagus', 'banner']) {
      expect(kinds.get(k) ?? 0, k).toBeGreaterThan(0);
    }
    expect(kinds.get('candles')!).toBeGreaterThanOrEqual(3);
    // Banners hang on walls.
    for (const b of map.props.filter((p) => p.kind === 'banner')) {
      const nearWall = [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => w.isSolidAt(b.pos.x + dx * 0.5, b.pos.y + dy * 0.5));
      expect(nearWall).toBe(true);
    }
    // Unique ids, nothing inside walls.
    expect(new Set(map.props.map((p) => p.id)).size).toBe(map.props.length);
    for (const p of map.props) if (p.kind !== 'banner') expect(w.isSolidAt(p.pos.x, p.pos.y)).toBe(false);
  });

  it('lights every brazier with a warm flickering light', () => {
    const braziers = map.props.filter((p) => p.kind === 'brazier');
    for (const b of braziers) {
      const l = map.lights.find((q) => q.pos.x === b.pos.x && q.pos.y === b.pos.y);
      expect(l).toMatchObject({ color: 0xff8a3d, flicker: true });
    }
    expect(map.lights.length).toBeGreaterThan(braziers.length);
  });

  it('is deterministic and independent per call', () => {
    const a = createArenaMap(), b = createArenaMap();
    expect(Array.from(a.floor)).toEqual(Array.from(b.floor));
    expect(a.props).toEqual(b.props);
    a.props[0].pos.x = 99;
    expect(b.props[0].pos.x).not.toBe(99);
  });
});

// ───────────────────────────── director ─────────────────────────────

/** Director-only step (no AI): spawns stay where they arrive, so placement can be checked. */
function stepDirector(w: World, dt = DT): void {
  updateDirector(w, dt);
  w.time += dt;
  w.cleanup();
  w.rebuildSpatial();
}

/** Full enemy-side step: AI, actions, projectiles, physics, statuses, vitals, director. */
function stepAll(w: World, dt = DT): void {
  for (const e of w.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; }
  updateAI(w, dt);
  updateActions(w, dt);
  updateProjectiles(w, dt);
  updatePhysics(w, dt);
  updateStatuses(w, dt);
  updateVitals(w, dt);
  updateDirector(w, dt);
  w.time += dt;
  w.cleanup();
  w.rebuildSpatial();
}

function runUntil(w: World, cond: () => boolean, limit: number, stepFn = stepDirector): void {
  for (let i = 0; i < Math.round(limit / DT) && !cond(); i++) stepFn(w);
  if (!cond()) throw new Error(`condition not reached within ${limit} s (phase ${w.director.phase}, wave ${w.director.wave})`);
}

function collectFx(w: World): FxEvent[] {
  const out: FxEvent[] = [];
  const emit = w.emitFx.bind(w);
  w.emitFx = (fx) => { out.push(fx); emit(fx); };
  return out;
}

const enemies = (w: World): Entity[] => w.entities.filter((e) => e.kind === 'enemy' && e.alive);

function killAll(w: World): void {
  for (const e of enemies(w)) killEntity(w, e, w.player() ?? null, null);
}

function newLab(startWave?: number, seed = 5): { w: World; fx: FxEvent[] } {
  const w = new World(createArenaMap(), seed);
  const fx = collectFx(w);
  startLab(w, { tier: 'hollow', startWave });
  return { w, fx };
}

/** Composition per docs/M1_COMBAT_SPEC.md "Waves" (elites listed separately). */
const SPEC_WAVES: Record<number, { counts: Record<string, number>; elites: Record<string, number> }> = {
  1: { counts: { husk: 3 }, elites: {} },
  2: { counts: { husk: 6 }, elites: {} },
  3: { counts: { husk: 4, ash_cultist: 1 }, elites: {} },
  4: { counts: { grave_knight: 1, husk: 3 }, elites: {} },
  5: { counts: { gorehound: 2, husk: 2 }, elites: {} },
  6: { counts: { bone_caller: 1, grave_knight: 2, ash_cultist: 1 }, elites: {} },
  7: { counts: { husk: 8, ash_cultist: 2 }, elites: { husk: 1 } },
  8: { counts: { gorehound: 2, ash_cultist: 2, grave_knight: 1 }, elites: { grave_knight: 1 } },
  9: { counts: { bone_caller: 2, grave_knight: 2, husk: 6 }, elites: {} },
  10: { counts: { grave_knight: 1, gorehound: 2, ash_cultist: 2, bone_caller: 1, husk: 4 }, elites: { grave_knight: 1 } },
};

describe('director', () => {
  it('startLab sets the intro state and spawns the player and a training dummy in its alcove', () => {
    const { w, fx } = newLab();
    expect(w.director).toMatchObject({ mode: 'lab', phase: 'intro', countdown: 3, wave: 0, totalWaves: 10, enemiesAlive: 0, elapsed: 0 });
    const p = w.player()!;
    expect(p).toBeDefined();
    expect(p.pos).toEqual(w.map.playerSpawn);
    const dummy = w.entities.find((e) => e.kind === 'dummy')!;
    expect(dummy.ai!.defId).toBe('training_dummy');
    expect(dummy.pos).toEqual(arenaLayout(w.map)!.dummySpot);
    expect(dummy.pos.x).toBeLessThan(5);
    expect(dummy.pos.y).toBeGreaterThan(19);
    expect(fxOfType(fx, 'announce')[0].style).toBe('info');
  });

  it('runs all 10 waves exactly per spec with staggered spawns ≥ 5 u from the player, then victory', () => {
    const { w, fx } = newLab(undefined, 11);
    runUntil(w, () => w.director.phase === 'fighting', 3.2);
    expect(w.time).toBeGreaterThanOrEqual(3 - 1e-6);
    for (let wave = 1; wave <= 10; wave++) {
      expect(w.director.wave).toBe(wave);
      const startedAt = w.time;
      const announce = fxOfType(fx, 'announce').at(-1)!;
      expect(announce.style).toBe('wave');
      expect(announce.text).toBe(LAB_WAVES[wave - 1].title);
      expect(announce.sub!.length).toBeGreaterThan(10);
      expect(sfxIds(fx).at(-1)).toBe('wave_start');
      // Spawns arrive one by one over ~2 s, never next to the player.
      const firstSeen = new Map<number, number>();
      runUntil(w, () => {
        for (const e of enemies(w)) {
          if (firstSeen.has(e.id)) continue;
          firstSeen.set(e.id, w.time);
          expect(Math.hypot(e.pos.x - w.player()!.pos.x, e.pos.y - w.player()!.pos.y)).toBeGreaterThanOrEqual(MIN_SPAWN_DISTANCE);
        }
        return w.director.enemiesAlive === w.director.enemiesRemainingInWave && w.director.enemiesAlive > 0 && w.time - startedAt > 2.4;
      }, 3);
      const times = [...firstSeen.values()];
      const spread = Math.max(...times) - Math.min(...times);
      if (times.length > 1) expect(spread).toBeGreaterThan(1.2);
      expect(spread).toBeLessThanOrEqual(2.2);
      // Exact composition.
      const counts: Record<string, number> = {}, elites: Record<string, number> = {};
      for (const e of enemies(w)) {
        counts[e.ai!.defId] = (counts[e.ai!.defId] ?? 0) + 1;
        if (e.vis.elite) elites[e.ai!.defId] = (elites[e.ai!.defId] ?? 0) + 1;
      }
      expect(counts, `wave ${wave}`).toEqual(SPEC_WAVES[wave].counts);
      expect(elites, `wave ${wave} elites`).toEqual(SPEC_WAVES[wave].elites);
      expect(w.director.enemiesAlive).toBe(enemies(w).length);
      // Clear it.
      killAll(w);
      stepDirector(w);
      if (wave < 10) {
        expect(w.director.phase).toBe('intermission');
        expect(w.director.countdown).toBeCloseTo(INTERMISSION_SECONDS, 1);
        expect(fxOfType(fx, 'announce').at(-1)!.text).toBe(`Wave ${wave} cleared`);
        expect(sfxIds(fx)).toContain('wave_clear');
        const clearedAt = w.time;
        runUntil(w, () => w.director.phase === 'fighting', 4.5);
        expect(w.time - clearedAt).toBeGreaterThanOrEqual(INTERMISSION_SECONDS - 2 * DT);
      }
    }
    expect(w.director.phase).toBe('victory');
    expect(fxOfType(fx, 'announce').at(-1)).toMatchObject({ style: 'victory' });
    const elapsed = w.director.elapsed;
    expect(elapsed).toBeGreaterThan(10 * 2 + 9 * INTERMISSION_SECONDS - 1);
    // Nothing more happens after victory.
    for (let i = 0; i < 120; i++) stepDirector(w);
    expect(w.director.phase).toBe('victory');
    expect(w.director.elapsed).toBe(elapsed);
    expect(enemies(w)).toHaveLength(0);
  });

  it('husks rise from the ground, others arrive through portals', () => {
    const { w, fx } = newLab(4);
    runUntil(w, () => w.director.phase === 'fighting', 3.2);
    runUntil(w, () => w.director.enemiesRemainingInWave === w.director.enemiesAlive && w.director.enemiesAlive === 4, 3);
    const spawns = fxOfType(fx, 'spawn');
    for (const e of enemies(w)) {
      const s = spawns.find((f) => f.entityId === e.id)!;
      expect(s.style).toBe(e.ai!.defId === 'husk' ? 'rise' : 'portal');
    }
  });

  it('counts summoned enemies toward the wave and only clears when they are dead too', () => {
    const { w } = newLab(6);
    runUntil(w, () => w.director.phase === 'fighting', 3.2);
    runUntil(w, () => w.director.enemiesAlive === 4 && w.director.enemiesRemainingInWave === 4, 3);
    // Kill the wave but leave a summoned husk standing.
    const caller = enemies(w).find((e) => e.ai!.defId === 'bone_caller')!;
    killAll(w);
    stepDirector(w);
    w.director.phase = 'fighting';
    const summonedPos = { x: 13, y: 6 };
    createEnemy(w, 'husk', summonedPos, { summonerId: caller.id });
    stepDirector(w);
    expect(w.director.phase).toBe('fighting');
    expect(w.director.enemiesAlive).toBe(1);
    expect(w.director.enemiesRemainingInWave).toBe(1);
    killAll(w);
    stepDirector(w);
    expect(w.director.phase).toBe('intermission');
  });

  it('honours startWave (wave 10: The Ashen Vigil with an elite captain)', () => {
    const { w, fx } = newLab(10);
    expect(w.director.wave).toBe(9);
    runUntil(w, () => w.director.phase === 'fighting', 3.2);
    expect(w.director.wave).toBe(10);
    expect(fxOfType(fx, 'announce').at(-1)!.text).toBe('The Ashen Vigil');
    runUntil(w, () => enemies(w).length === 10, 3);
    const captain = enemies(w).find((e) => e.vis.elite)!;
    expect(captain.ai!.defId).toBe('grave_knight');
    expect(captain.name).toMatch(/^(Ironclad|Frenzied) Vigil Captain$/);
    expect(fxOfType(fx, 'announce').some((a) => a.style === 'elite' && a.text === captain.name)).toBe(true);
  });

  it('declares defeat when the player dies and stops spawning', () => {
    const { w, fx } = newLab(2);
    runUntil(w, () => w.director.phase === 'fighting', 3.2);
    stepDirector(w);
    const before = enemies(w).length;
    killEntity(w, w.player()!, null, null);
    stepDirector(w);
    expect(w.director.phase).toBe('defeat');
    expect(sfxIds(fx)).toContain('defeat');
    expect(fxOfType(fx, 'announce').at(-1)).toMatchObject({ style: 'defeat' });
    for (let i = 0; i < 240; i++) stepDirector(w);
    expect(enemies(w).length).toBe(before);
    expect(w.director.phase).toBe('defeat');
  });

  it('keeps the dummy out of the enemy counts', () => {
    const { w } = newLab();
    stepDirector(w);
    expect(w.entities.some((e) => e.kind === 'dummy')).toBe(true);
    expect(w.director.enemiesAlive).toBe(0);
  });

  it('a seed makes runs reproducible', () => {
    const run = (): string => {
      const w = new World(createArenaMap(), 1);
      startLab(w, { tier: 'hollow', startWave: 9, seed: 77 });
      runUntil(w, () => enemies(w).length === 10, 6);
      return enemies(w).map((e) => `${e.ai!.defId}@${e.pos.x.toFixed(3)},${e.pos.y.toFixed(3)}`).join('|');
    };
    expect(run()).toBe(run());
  });

  it('plays a full wave with every system running (AI fights a sturdy idle player)', () => {
    const { w } = newLab(10, 21);
    const p = w.player()!;
    runUntil(w, () => w.director.phase === 'fighting', 3.2, stepAll);
    for (let i = 0; i < 20 * 60; i++) stepAll(w);
    expect(p.health!.hp).toBeLessThan(p.health!.max);
    expect(w.director.phase).toBe('fighting');
    expect(w.director.enemiesAlive).toBeGreaterThanOrEqual(10);
    // Everyone stayed inside the courtyard.
    for (const e of w.entities) if (e.kind !== 'projectile') expect(w.isSolidAt(e.pos.x, e.pos.y), e.name).toBe(false);
  });
});

describe('spawnNearPlayer', () => {
  it('spawns the requested enemy 3–5 u from the player on open ground', () => {
    const { w } = newLab();
    const p = w.player()!;
    for (let i = 0; i < 12; i++) spawnNearPlayer(w, i % 2 ? 'grave_knight' : 'husk', i === 3);
    const list = enemies(w);
    expect(list).toHaveLength(12);
    for (const e of list) {
      const d = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y);
      expect(d).toBeGreaterThanOrEqual(3 - 1e-6);
      expect(d).toBeLessThanOrEqual(5 + 1e-6);
      expect(circleBlocked(w, e.pos.x, e.pos.y, e.radius)).toBe(false);
    }
    expect(list.filter((e) => e.vis.elite)).toHaveLength(1);
  });

  it('ignores unknown ids and works next to walls', () => {
    const { w } = newLab();
    expect(() => spawnNearPlayer(w, 'nope')).not.toThrow();
    const p = w.player()!;
    p.pos.x = 1.6; p.pos.y = 1.6;
    spawnNearPlayer(w, 'gorehound');
    const g = enemies(w)[0];
    expect(g).toBeDefined();
    expect(circleBlocked(w, g.pos.x, g.pos.y, g.radius)).toBe(false);
  });
});
