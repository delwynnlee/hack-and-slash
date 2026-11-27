/**
 * Combat-laboratory director: intro countdown → waves → intermissions → victory, or defeat when
 * the player dies.
 *
 *  - startLab: resets world.director (phase 'intro', countdown 3, 10 waves), spawns the player via
 *    createPlayer and the training dummy in its alcove, honours opts.startWave and opts.seed.
 *  - Waves follow LAB_WAVES, delivered per the player's power tier (TIER_DELIVERY in waves.ts):
 *    Hollow trickles a wave in over ~2.3 s, Risen within 1.2 s, Ascendant in one 0.6 s surge with
 *    husks rising in 0.45 s and twice the husks. Husks rise from the ground, others step out of
 *    portals — at gates and rise points at least 5 u from the player (re-checked at spawning).
 *    Enemy stats are never scaled by tier.
 *  - A wave is cleared when nothing is left to spawn and no enemy lives (summons included); then a
 *    4 s intermission, and after wave 10 victory.
 *  - 'announce' + 'sfx' fx mark wave start, wave clear, victory and defeat.
 *  - enemiesAlive / enemiesRemainingInWave / elapsed are refreshed every step (the dummy is not an
 *    enemy). A world never passed to startLab is left alone (no waves).
 */
import type { Vec2 } from '../../core/math';
import { ENEMIES } from '../../content/enemies';
import { createEnemy } from '../enemies/factory';
import { circleBlocked, hasLineOfSight } from '../physics';
import { createPlayer } from '../player';
import type { Entity, EntityId, PowerTierId, WorldLike } from '../types';
import { arenaLayout } from './map';
import { markLabRunning, setDeliveryRiseSeconds } from './state';
import { LAB_WAVES, TIER_DELIVERY, entryCount, waveSize } from './waves';
import type { TierDelivery, WaveDef } from './waves';

export interface LabOptions { tier: PowerTierId; startWave?: number; seed?: number }

export const INTRO_SECONDS = 3;
export const INTERMISSION_SECONDS = 4;
/** Spawns of one Hollow wave are spread over this many seconds (other tiers: TIER_DELIVERY). */
export const SPAWN_SPREAD_SECONDS = TIER_DELIVERY.hollow.spread;
/** Enemies never appear closer than this to the player. */
export const MIN_SPAWN_DISTANCE = 5;
/** Sandbox spawns land this far from the player. */
const SANDBOX_MIN = 3, SANDBOX_MAX = 5;
const SPAWN_JITTER = 0.9;

interface PendingSpawn { defId: string; elite: boolean; title?: string; visScale?: number; at: number }

interface LabRuntime {
  playerId: EntityId;
  /** Tier the lab started at (fallback when the player entity is gone). */
  tier: PowerTierId;
  /** Delivery of the current wave. */
  delivery: TierDelivery;
  queue: PendingSpawn[];
  /** Index of the next pending spawn in `queue`. */
  next: number;
  /** Rotates through spawn points so a burst spreads over the arena. */
  cursor: number;
}

const runtimes = new WeakMap<WorldLike, LabRuntime>();

function waveDef(n: number): WaveDef | undefined {
  return LAB_WAVES[n - 1];
}

// ───────────────────────────── spawning ─────────────────────────────

/** Living hostile enemies (training dummies excluded). */
function countAlive(w: WorldLike): number {
  let n = 0;
  const ents = w.entities;
  for (let i = 0; i < ents.length; i++) {
    const e = ents[i];
    if (e.kind === 'enemy' && e.team === 'enemy' && e.alive && !e.remove) n++;
  }
  return n;
}

function playerPos(w: WorldLike): Vec2 {
  const p = w.player();
  return p ? p.pos : w.map.playerSpawn;
}

/** A point near `p` (within `jitter`) where a body of radius `r` fits and nothing stands. */
function freeSpotNear(w: WorldLike, p: Vec2, r: number, jitter: number, avoid: Vec2, minAvoid: number): Vec2 | null {
  for (let attempt = 0; attempt < 8; attempt++) {
    const a = w.rng.range(-Math.PI, Math.PI);
    const d = attempt === 0 ? 0 : w.rng.range(0.2, jitter);
    const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
    if (circleBlocked(w, x, y, r + 0.05)) continue;
    if (Math.hypot(x - avoid.x, y - avoid.y) < minAvoid) continue;
    if (w.queryRadius({ x, y }, r).length > 0) continue;
    return { x, y };
  }
  return null;
}

/**
 * Fixed ring offsets (rings 1.1–3.5 u, ~0.9 u apart along each ring) for a crowded surge: tried in
 * order, so the fallback is deterministic and never draws from world.rng.
 */
const CROWD_OFFSETS: readonly Vec2[] = (() => {
  const out: Vec2[] = [];
  for (const rad of [1.1, 1.7, 2.3, 2.9, 3.5]) {
    const n = Math.max(6, Math.round((2 * Math.PI * rad) / 0.9));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI + rad; // rotate each ring so the spokes do not line up
      out.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad });
    }
  }
  return out;
})();

/** First free ring spot around `c` (reachable from `c`, body fits, nothing stands there, ≥ minAvoid from `avoid`). */
function crowdSpotNear(w: WorldLike, c: Vec2, r: number, avoid: Vec2, minAvoid: number): Vec2 | null {
  for (let i = 0; i < CROWD_OFFSETS.length; i++) {
    const x = c.x + CROWD_OFFSETS[i].x, y = c.y + CROWD_OFFSETS[i].y;
    if (circleBlocked(w, x, y, r + 0.05)) continue;
    if (Math.hypot(x - avoid.x, y - avoid.y) < minAvoid) continue;
    if (w.queryRadius({ x, y }, r).length > 0) continue;
    if (!hasLineOfSight(w, c, { x, y })) continue;
    return { x, y };
  }
  return null;
}

/** Pick an arrival point for `defId`: rise points or gates, ≥ 5 u from the player. */
function arrivalPoint(w: WorldLike, rt: LabRuntime, defId: string): Vec2 {
  const layout = arenaLayout(w.map);
  const rises = defId === 'husk';
  const pool = layout ? (rises ? [...layout.risePoints, ...layout.gates] : layout.gates) : w.map.enemySpawns;
  let candidates = pool.length > 0 ? pool : w.map.enemySpawns;
  const from = playerPos(w);
  const nearestK = rt.delivery.nearest;
  if (nearestK > 0 && candidates.length > nearestK) {
    // Surge delivery: only the k points nearest the player (still ≥ MIN_SPAWN_DISTANCE away).
    const far = candidates.filter((c) => Math.hypot(c.x - from.x, c.y - from.y) >= MIN_SPAWN_DISTANCE);
    if (far.length > 0) {
      far.sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
      candidates = far.slice(0, nearestK);
    }
  }
  const def = ENEMIES[defId];
  const r = def ? def.radius : 0.5;
  if (candidates.length > 0) {
    // A surge (Ascendant) can crowd every point: retry with a wider scatter before giving up.
    for (const jitter of [SPAWN_JITTER, SPAWN_JITTER * 2]) {
      for (let k = 0; k < candidates.length; k++) {
        const c = candidates[(rt.cursor + k) % candidates.length];
        if (Math.hypot(c.x - from.x, c.y - from.y) < MIN_SPAWN_DISTANCE) continue;
        const spot = freeSpotNear(w, c, r, jitter, from, MIN_SPAWN_DISTANCE);
        if (!spot) continue;
        rt.cursor = (rt.cursor + k + 1) % candidates.length;
        return spot;
      }
    }
    // Every point is crowded (an Ascendant surge) or close to the player: a fixed ring of spots around
    // each point, farthest point first, so no two bodies arrive on the same spot.
    const byFar = candidates.slice().sort((a, b) => Math.hypot(b.x - from.x, b.y - from.y) - Math.hypot(a.x - from.x, a.y - from.y));
    for (const c of byFar) {
      const spot = crowdSpotNear(w, c, r, from, MIN_SPAWN_DISTANCE);
      if (spot) return spot;
    }
    // Last resort (nothing fits anywhere): the farthest point; separation pushes the bodies apart.
    const best = byFar[0];
    return { x: best.x, y: best.y };
  }
  return { x: from.x, y: from.y - MIN_SPAWN_DISTANCE };
}

function spawnPending(w: WorldLike, rt: LabRuntime, s: PendingSpawn): Entity {
  const pos = arrivalPoint(w, rt, s.defId);
  return createEnemy(w, s.defId, pos, {
    elite: s.elite, title: s.title, visScale: s.visScale, spawnStyle: s.defId === 'husk' ? 'rise' : 'portal',
  });
}

// ───────────────────────────── phases ─────────────────────────────

/** Tier delivery for the current player tier (the lab tier picker may change it between waves). */
export function currentDelivery(w: WorldLike): TierDelivery {
  const rt = runtimes.get(w);
  const p = rt ? w.get(rt.playerId) : w.player();
  const tier = p?.player?.powerTier ?? rt?.tier ?? 'hollow';
  return TIER_DELIVERY[tier];
}

function startWave(w: WorldLike, rt: LabRuntime, n: number): void {
  const d = w.director;
  const def = waveDef(n);
  if (!def) { victory(w); return; }
  d.wave = n;
  d.phase = 'fighting';
  d.countdown = 0;
  rt.queue.length = 0;
  rt.next = 0;
  rt.cursor = w.rng.int(0, 7);
  const delivery = currentDelivery(w);
  rt.delivery = delivery;
  setDeliveryRiseSeconds(w, delivery.riseSeconds);
  const total = waveSize(def, delivery);
  let i = 0;
  for (const entry of def.entries) {
    const count = entryCount(entry, delivery);
    for (let k = 0; k < count; k++, i++) {
      const at = w.time + delivery.firstDelay + (total > 1 ? (i / (total - 1)) * delivery.spread : 0);
      rt.queue.push({ defId: entry.defId, elite: !!entry.elite, title: entry.title, visScale: entry.visScale, at });
    }
  }
  w.emitFx({ type: 'announce', text: def.title, sub: def.flavour, style: 'wave' });
  w.emitFx({ type: 'sfx', id: 'wave_start' });
}

function waveCleared(w: WorldLike): void {
  const d = w.director;
  if (d.wave >= d.totalWaves) { victory(w); return; }
  d.phase = 'intermission';
  d.countdown = INTERMISSION_SECONDS;
  w.emitFx({ type: 'announce', text: `Wave ${d.wave} cleared`, sub: `Wave ${d.wave + 1} in ${INTERMISSION_SECONDS} seconds`, style: 'wave' });
  w.emitFx({ type: 'sfx', id: 'wave_clear' });
}

function victory(w: WorldLike): void {
  const d = w.director;
  d.phase = 'victory';
  d.countdown = 0;
  w.emitFx({ type: 'announce', text: 'Victory', sub: 'The Ashen Vigil is broken.', style: 'victory' });
  w.emitFx({ type: 'sfx', id: 'wave_clear' });
}

function defeat(w: WorldLike, rt: LabRuntime): void {
  const d = w.director;
  d.phase = 'defeat';
  d.countdown = 0;
  rt.queue.length = 0;
  rt.next = 0;
  w.emitFx({ type: 'announce', text: 'You have fallen', sub: `The courtyard claims you on wave ${Math.max(1, d.wave)}.`, style: 'defeat' });
  w.emitFx({ type: 'sfx', id: 'defeat' });
}

// ───────────────────────────── public API ─────────────────────────────

/** Where the training dummy goes: the arena alcove, else a free spot 4 u beside the player spawn. */
function dummySpot(w: WorldLike): Vec2 {
  const layout = arenaLayout(w.map);
  if (layout && !circleBlocked(w, layout.dummySpot.x, layout.dummySpot.y, 0.5)) return { ...layout.dummySpot };
  const s = w.map.playerSpawn;
  for (const [dx, dy] of [[4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, 3], [3, -3], [-3, -3]] as const) {
    if (!circleBlocked(w, s.x + dx, s.y + dy, 0.5)) return { x: s.x + dx, y: s.y + dy };
  }
  return { x: s.x + 2, y: s.y };
}

/** Initialise director state, spawn the player at map.playerSpawn and a training dummy. */
export function startLab(w: WorldLike, opts: LabOptions): void {
  if (opts.seed !== undefined) w.rng.state = opts.seed >>> 0;
  const d = w.director;
  const total = LAB_WAVES.length;
  const first = Math.min(total, Math.max(1, Math.floor(opts.startWave ?? 1)));
  d.mode = 'lab';
  d.phase = 'intro';
  d.countdown = INTRO_SECONDS;
  d.totalWaves = total;
  d.wave = first - 1;
  d.enemiesAlive = 0;
  d.enemiesRemainingInWave = 0;
  d.elapsed = 0;
  d.dummyDps = 0;

  const sp = w.map.playerSpawn;
  const player = createPlayer(w, { x: sp.x, y: sp.y }, opts.tier);
  if (w.get(player.id) !== player) w.spawn(player);
  const spot = dummySpot(w);
  createEnemy(w, 'training_dummy', spot, { facing: Math.atan2(sp.y - spot.y, sp.x - spot.x) });

  runtimes.set(w, { playerId: player.id, tier: opts.tier, delivery: TIER_DELIVERY[opts.tier], queue: [], next: 0, cursor: 0 });
  setDeliveryRiseSeconds(w, TIER_DELIVERY[opts.tier].riseSeconds);
  markLabRunning(w);
  w.emitFx({ type: 'announce', text: 'The Ashen Courtyard', sub: `Wave ${first} begins in ${INTRO_SECONDS} seconds`, style: 'info' });
}

/** Wave flow: intro countdown → fighting → intermission → … → victory; defeat when player dies. */
export function updateDirector(w: WorldLike, dt: number): void {
  const rt = runtimes.get(w);
  if (!rt) return;
  const d = w.director;
  const over = d.phase === 'victory' || d.phase === 'defeat';

  if (!over) {
    const player = w.get(rt.playerId);
    if (player && !player.alive) defeat(w, rt);
  }

  switch (d.phase) {
    case 'intro':
    case 'intermission':
      d.countdown = Math.max(0, d.countdown - dt);
      if (d.countdown <= 1e-9) startWave(w, rt, d.wave + 1);
      break;
    case 'fighting':
      while (rt.next < rt.queue.length && rt.queue[rt.next].at <= w.time + 1e-9) spawnPending(w, rt, rt.queue[rt.next++]);
      break;
    default:
      break;
  }

  if (d.phase === 'fighting' || d.phase === 'intermission') d.elapsed += dt;
  d.enemiesAlive = countAlive(w);
  const pending = d.phase === 'fighting' ? rt.queue.length - rt.next : 0;
  d.enemiesRemainingInWave = pending + d.enemiesAlive;
  if (d.phase === 'fighting' && pending === 0 && d.enemiesAlive === 0) waveCleared(w);
}

/** Debug/sandbox: spawn a specific enemy near the player. */
export function spawnNearPlayer(w: WorldLike, defId: string, elite?: boolean): void {
  const def = ENEMIES[defId];
  if (!def) return;
  const from = playerPos(w);
  const r = def.radius + 0.05;
  let pos: Vec2 | null = null;
  for (let attempt = 0; attempt < 24 && !pos; attempt++) {
    const a = w.rng.range(-Math.PI, Math.PI);
    const dist = w.rng.range(SANDBOX_MIN, SANDBOX_MAX);
    const x = from.x + Math.cos(a) * dist, y = from.y + Math.sin(a) * dist;
    if (circleBlocked(w, x, y, r) || !hasLineOfSight(w, from, { x, y })) continue;
    if (w.queryRadius({ x, y }, def.radius).length > 0) continue;
    pos = { x, y };
  }
  for (let k = 0; k < 16 && !pos; k++) {
    // Deterministic sweep fallback for cramped spots.
    const a = (k / 16) * Math.PI * 2;
    for (const dist of [SANDBOX_MIN, (SANDBOX_MIN + SANDBOX_MAX) / 2, SANDBOX_MAX]) {
      const x = from.x + Math.cos(a) * dist, y = from.y + Math.sin(a) * dist;
      if (!circleBlocked(w, x, y, r)) { pos = { x, y }; break; }
    }
  }
  if (!pos) return;
  createEnemy(w, defId, pos, { elite: !!elite, spawnStyle: defId === 'husk' ? 'rise' : 'portal' });
}
