/**
 * Training Dummy: immortal target for testing damage. dealDamage never drops a 'dummy' below 1 life;
 * this behaviour heals it to full `healDelay` (3 s) after the last damage and maintains a rolling
 * DPS meter fed by `damageTaken` events (see hooks.ts), published to `world.director.dummyDps`.
 *
 * The meter sums damage into 0.1 s buckets over the window (5 s) — constant memory, no per-hit
 * allocation. DPS = damage in the window / the engaged time (clamped to 1..window seconds), so a
 * fresh burst reads correctly instead of being diluted by the empty part of the window.
 */
import type { DummyTuning } from '../../../content/enemies';
import type { Entity, EnemyDef, WorldLike } from '../../types';
import { stop, tuningOf } from '../kit';

const BUCKET = 0.1;
const METER_KEY = 'enemies.dpsMeter';

interface DpsMeter {
  window: number;
  ids: Int32Array;
  sums: Float64Array;
  engagedAt: number;
  lastHitAt: number;
}

function meterOf(e: Entity, window: number): DpsMeter {
  let m = e.data[METER_KEY] as DpsMeter | undefined;
  if (!m || m.window !== window) {
    const n = Math.max(1, Math.ceil(window / BUCKET));
    m = { window, ids: new Int32Array(n).fill(-1), sums: new Float64Array(n), engagedAt: -Infinity, lastHitAt: -Infinity };
    e.data[METER_KEY] = m;
  }
  return m;
}

function windowOf(def: EnemyDef | undefined): number {
  return def ? tuningOf<DummyTuning>(def).dpsWindow : 5;
}

/** Record damage taken by a dummy at world.time (called from the damageTaken hook). */
export function recordDummyDamage(w: WorldLike, e: Entity, def: EnemyDef | undefined, amount: number): void {
  if (!(amount > 0)) return;
  const window = windowOf(def);
  const m = meterOf(e, window);
  const now = w.time;
  if (now - m.lastHitAt > window) m.engagedAt = now;
  m.lastHitAt = now;
  const id = Math.floor(now / BUCKET + 1e-6);
  const slot = id % m.ids.length;
  if (m.ids[slot] !== id) { m.ids[slot] = id; m.sums[slot] = 0; }
  m.sums[slot] += amount;
}

/** Current rolling DPS of a dummy (0 when it has not been hit within the window). */
export function dummyDps(w: WorldLike, e: Entity, def: EnemyDef | undefined): number {
  const m = e.data[METER_KEY] as DpsMeter | undefined;
  if (!m) return 0;
  const now = w.time;
  if (now - m.lastHitAt > m.window) return 0;
  const current = Math.floor(now / BUCKET + 1e-6);
  const oldest = current - m.ids.length + 1;
  let sum = 0;
  for (let i = 0; i < m.ids.length; i++) if (m.ids[i] >= oldest && m.ids[i] <= current) sum += m.sums[i];
  const span = Math.min(windowOf(def), Math.max(1, now - m.engagedAt));
  return sum / span;
}

/** Per-step dummy upkeep: never moves, heals to full when left alone. Returns its DPS reading. */
export function tickDummy(w: WorldLike, e: Entity, def: EnemyDef, _dt: number): number {
  stop(e);
  const h = e.health;
  const t = tuningOf<DummyTuning>(def);
  if (h && h.hp < h.max && w.time - h.lastDamagedAt >= t.healDelay) h.hp = h.max;
  return dummyDps(w, e, def);
}
