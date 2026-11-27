/**
 * Tier delivery (creative-director decision D4, M1 polish round 2): enemy STATS stay unscaled ("same
 * enemies at all tiers"); the lab only changes how a wave arrives at each power tier.
 *  - Hollow: unchanged — arrivals over 0.3 + 2.0 s, husks rise in 0.9 s, the authored counts.
 *  - Risen: the whole wave is in within 1.2 s.
 *  - Ascendant: one surge within 0.6 s from the arrival points nearest the player, husks rise in
 *    0.45 s, plain husk counts × 2 (elites and other enemies unchanged).
 */
import { describe, expect, it } from 'vitest';
import { ENEMIES } from '../src/content/enemies';
import { createArenaMap, startLab, updateDirector } from '../src/sim/arena';
import { LAB_WAVES, TIER_DELIVERY, waveSize } from '../src/sim/arena/waves';
import { RISE_ACTION_ID, RISE_SECONDS, createEnemy } from '../src/sim/enemies/factory';
import { circleBlocked } from '../src/sim/physics';
import { killEntity } from '../src/sim/combat';
import type { Entity, PowerTierId } from '../src/sim/types';
import { World } from '../src/sim/world';
import { DT } from './helpers/combatHarness';

function stepDirector(w: World): void {
  updateDirector(w, DT);
  w.time += DT;
  w.cleanup();
  w.rebuildSpatial();
}

const enemies = (w: World): Entity[] => w.entities.filter((e) => e.kind === 'enemy' && e.alive);

/** Start a lab at `tier` on wave `wave`, step through the intro; returns arrival times (s after the wave began). */
function arrivals(tier: PowerTierId, wave: number, seed = 3): { w: World; times: number[]; spawned: Entity[] } {
  const w = new World(createArenaMap(), seed);
  startLab(w, { tier, startWave: wave, seed });
  for (let i = 0; i < Math.round(3.2 / DT) && w.director.phase !== 'fighting'; i++) stepDirector(w);
  expect(w.director.phase).toBe('fighting');
  const t0 = w.time - DT;
  const times: number[] = [];
  const seen = new Set<number>();
  const spawned: Entity[] = [];
  for (let i = 0; i < Math.round(3 / DT); i++) {
    stepDirector(w);
    for (const e of enemies(w)) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      spawned.push(e);
      times.push(w.time - t0);
    }
  }
  return { w, times, spawned };
}

const count = (es: readonly Entity[], id: string, elite?: boolean): number =>
  es.filter((e) => e.ai?.defId === id && (elite === undefined || e.vis.elite === elite)).length;

describe('tier delivery', () => {
  it('Hollow is unchanged: 0.3 + 2.0 s trickle, 0.9 s rise, authored counts', () => {
    expect(TIER_DELIVERY.hollow).toEqual({ firstDelay: 0.3, spread: 2.0, riseSeconds: 0.9, huskMult: 1, nearest: 0 });
    const { times, spawned } = arrivals('hollow', 2);
    expect(spawned.length).toBe(6);
    expect(Math.max(...times)).toBeGreaterThan(2.2);
    expect(Math.max(...times)).toBeLessThanOrEqual(2.3 + 2 * DT);
    const husk = spawned[0];
    expect(husk.action?.spec.id).toBe(RISE_ACTION_ID);
    expect(husk.action!.duration).toBeCloseTo(RISE_SECONDS, 9);
  });

  it('Risen: every enemy of a wave has arrived within 1.2 s', () => {
    for (const wave of [4, 7, 10]) {
      const { times, spawned } = arrivals('risen', wave);
      expect(spawned.length).toBe(waveSize(LAB_WAVES[wave - 1]));
      expect(Math.max(...times)).toBeLessThanOrEqual(1.2 + 2 * DT);
    }
  });

  it('Ascendant: one surge within 0.6 s, husks rise in 0.45 s, plain husks × 2', () => {
    const { times, spawned } = arrivals('ascendant', 7);
    expect(Math.max(...times)).toBeLessThanOrEqual(0.6 + 2 * DT);
    // Wave 7 = 7 husks + 2 cultists + 1 elite husk → 14 + 2 + 1.
    expect(count(spawned, 'husk', false)).toBe(14);
    expect(count(spawned, 'husk', true)).toBe(1);
    expect(count(spawned, 'ash_cultist')).toBe(2);
    const husk = spawned.find((e) => e.ai?.defId === 'husk')!;
    expect(husk.action?.spec.id).toBe(RISE_ACTION_ID);
    expect(husk.action!.duration).toBeLessThanOrEqual(0.45 + 1e-9);
    // Wave 1: 3 → 6 husks; wave 3: 4 → 8 husks, still one cultist.
    expect(arrivals('ascendant', 1).spawned.length).toBe(6);
    const w3 = arrivals('ascendant', 3).spawned;
    expect([count(w3, 'husk'), count(w3, 'ash_cultist')]).toEqual([8, 1]);
  });

  it('Ascendant surges come from the arrival points nearest the player (still ≥ 5 u away)', () => {
    const { w, spawned } = arrivals('ascendant', 2);
    const p = w.player()!;
    const d = spawned.map((e) => Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y));
    expect(Math.min(...d)).toBeGreaterThanOrEqual(5 - 1e-6);
    const far = arrivals('hollow', 2).spawned.map((e) => Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y));
    const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(d)).toBeLessThan(mean(far));
  });

  it('enemy stats are never scaled by tier', () => {
    for (const tier of ['hollow', 'risen', 'ascendant'] as const) {
      const { spawned } = arrivals(tier, 4);
      for (const e of spawned) {
        const def = ENEMIES[e.ai!.defId];
        expect(e.health!.max).toBe(def.maxLife);
        expect(e.stats!.get('armor')).toBe(def.armor);
      }
    }
  });

  it('a summoned husk at Ascendant also rises in 0.45 s; the rise invulnerability scales with it', () => {
    const { w } = arrivals('ascendant', 1);
    const h = createEnemy(w, 'husk', { x: 13, y: 8 }, { spawnStyle: 'rise' });
    expect(h.action!.duration).toBeCloseTo(0.45, 9);
    expect(h.invulnerableUntil - w.time).toBeCloseTo(0.3, 9);
    for (const e of enemies(w)) killEntity(w, e, null, null);
  });

  it('an Ascendant surge never puts two bodies on the same spot (crowded points fall back to a ring of free spots; QA round 2)', () => {
    let overlapping = 0, close = 0, blocked = 0, total = 0;
    const spots: [number, number][] = [];
    for (let x = 3; x <= 23; x += 5) for (let y = 3; y <= 23; y += 5) spots.push([x + 0.5, y + 0.5]);
    for (const wave of [2, 7, 9, 10]) {
      for (const [px, py] of spots) {
        const w = new World(createArenaMap(), 11 + wave);
        startLab(w, { tier: 'ascendant', startWave: wave, seed: 11 + wave });
        const pl = w.player()!;
        if (circleBlocked(w, px, py, pl.radius)) continue;
        pl.pos.x = px; pl.pos.y = py;
        w.rebuildSpatial();
        for (let i = 0; i < Math.round(3.2 / DT) && w.director.phase !== 'fighting'; i++) stepDirector(w);
        const seen = new Map<number, { x: number; y: number; r: number }>();
        for (let i = 0; i < Math.round(1 / DT); i++) {
          stepDirector(w);
          for (const e of w.entities) if (e.kind === 'enemy' && !seen.has(e.id)) seen.set(e.id, { x: e.pos.x, y: e.pos.y, r: e.radius });
        }
        const list = [...seen.values()];
        expect(list.length).toBe(waveSize(LAB_WAVES[wave - 1], TIER_DELIVERY.ascendant));
        for (let i = 0; i < list.length; i++) {
          total++;
          if (Math.hypot(list[i].x - px, list[i].y - py) < 5 - 1e-6) close++;
          if (circleBlocked(w, list[i].x, list[i].y, list[i].r)) blocked++;
          for (let j = i + 1; j < list.length; j++) {
            if (list[i].r + list[j].r - Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y) > 0.05) overlapping++;
          }
        }
      }
    }
    expect(total).toBeGreaterThan(400);
    expect({ overlapping, close, blocked }).toEqual({ overlapping: 0, close: 0, blocked: 0 });
  });
});
