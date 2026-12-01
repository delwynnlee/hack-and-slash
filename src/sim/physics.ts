/**
 * Movement and collision for ground entities (projectiles move in projectiles.ts).
 *
 *  - Locomotion: vel × (action ? spec.moveMult : 1) × status moveSpeedFactor; zero while dead,
 *    staggered or stunned. External `push` (knockback, corpse fling) is added and decays at 10/s.
 *    The player's locomotion slides around solid round props it drives into (≥ 80 % speed kept),
 *    on the room side of a prop that stands against a wall (a prop in a corner is a dead end).
 *  - Collision: circle vs solid tiles (closest point on each tile AABB) and vs solid prop circles,
 *    sub-stepped whenever a step's displacement exceeds half the radius, so fast bodies (charges,
 *    knockback, 30 u/s) cannot tunnel through one-tile walls.
 *  - Separation: solid, living entities push apart weighted by inverse mass. Entities inside
 *    action i-frames (dodge rolls) pass through other entities.
 *  - Queries: grid-DDA line of sight, sweepTo for leaps/charges/dodges, steerToward with
 *    wall-avoidance feelers (arena is open with pillars; no global pathfinding).
 *
 * The hot path allocates nothing: candidate lists are module-level arrays reused every step.
 */
import type { Vec2 } from '../core/math';
import { angleDiff } from '../core/math';
import { inActionIframes } from './actions';
import { isStunned, moveSpeedFactor } from './status';
import type { Entity, MapData, WorldLike } from './types';

/** Exponential decay rate of push velocity (1/s). */
export const PUSH_DECAY = 10;
/** Largest push speed an impulse may produce (units/s). */
export const MAX_PUSH = 40;
/** entity.data key: world.time of the last wall/prop contact (e.g. charges that hit a pillar). */
export const WALL_CONTACT_KEY = 'physics.wallContactAt';
const STEER_SIDE_KEY = 'physics.steerSide';
const MAX_SUBSTEPS = 64;
const EPS = 1e-6;

const bodies: Entity[] = [];
const passThrough: boolean[] = [];
const moved: boolean[] = [];
const pos: Vec2 = { x: 0, y: 0 };

// ───────────────────────────── tile / prop helpers ─────────────────────────────

function tileSolid(map: MapData, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return true;
  return map.solid[ty * map.width + tx] === 1;
}

/** True if a circle at (x, y) with radius r overlaps a solid tile (props ignored). */
function circleHitsTiles(map: MapData, x: number, y: number, r: number): boolean {
  const rr = r - EPS;
  const x0 = Math.floor(x - rr), x1 = Math.floor(x + rr), y0 = Math.floor(y - rr), y1 = Math.floor(y + rr);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!tileSolid(map, tx, ty)) continue;
      const cx = x < tx ? tx : x > tx + 1 ? tx + 1 : x;
      const cy = y < ty ? ty : y > ty + 1 ? ty + 1 : y;
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
  }
  return false;
}

/** True if a circle at (x, y) with radius r overlaps a solid tile or solid prop. */
export function circleBlocked(w: WorldLike, x: number, y: number, r: number): boolean {
  const map = w.map;
  const rr = r - EPS;
  if (circleHitsTiles(map, x, y, r)) return true;
  const props = map.props;
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p.solid) continue;
    const dx = x - p.pos.x, dy = y - p.pos.y, rs = rr + p.radius;
    if (dx * dx + dy * dy < rs * rs) return true;
  }
  return false;
}

/**
 * Push the circle at `p` out of solid tiles and solid props (mutates p). Returns true on contact.
 * A few relaxation passes resolve corners where two tiles push in different directions.
 */
function resolveStatic(map: MapData, p: Vec2, r: number): boolean {
  let contact = false;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    const x0 = Math.floor(p.x - r), x1 = Math.floor(p.x + r), y0 = Math.floor(p.y - r), y1 = Math.floor(p.y + r);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!tileSolid(map, tx, ty)) continue;
        const cx = p.x < tx ? tx : p.x > tx + 1 ? tx + 1 : p.x;
        const cy = p.y < ty ? ty : p.y > ty + 1 ? ty + 1 : p.y;
        let dx = p.x - cx, dy = p.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 > 1e-12) {
          const d = Math.sqrt(d2), k = (r - d) / d;
          p.x += dx * k; p.y += dy * k;
        } else {
          // Centre inside the tile: leave through the nearest face that leads to open space.
          let best = Infinity;
          dx = 0; dy = 0;
          const faces = [
            [p.x - tx, -1, 0], [tx + 1 - p.x, 1, 0], [p.y - ty, 0, -1], [ty + 1 - p.y, 0, 1],
          ] as const;
          for (const [depth, fx, fy] of faces) {
            const open = !tileSolid(map, tx + fx, ty + fy);
            const cost = depth + (open ? 0 : 10);
            if (cost < best) { best = cost; dx = fx; dy = fy; }
          }
          const depth = dx < 0 ? p.x - tx : dx > 0 ? tx + 1 - p.x : dy < 0 ? p.y - ty : ty + 1 - p.y;
          p.x += dx * (depth + r); p.y += dy * (depth + r);
        }
        moved = true;
      }
    }
    const props = map.props;
    for (let i = 0; i < props.length; i++) {
      const pr = props[i];
      if (!pr.solid) continue;
      const dx = p.x - pr.pos.x, dy = p.y - pr.pos.y, rs = r + pr.radius;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rs * rs) continue;
      if (d2 > 1e-12) {
        const d = Math.sqrt(d2), k = (rs - d) / d;
        p.x += dx * k; p.y += dy * k;
      } else {
        p.x += rs;
      }
      moved = true;
    }
    if (!moved) break;
    contact = true;
  }
  return contact;
}

/** Move entity by (dx, dy) with sub-stepped static collision. Returns true on wall/prop contact. */
function moveWithCollision(map: MapData, e: Entity, dx: number, dy: number): boolean {
  const r = Math.max(0.05, e.radius);
  const distance = Math.hypot(dx, dy);
  const steps = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(distance / (r * 0.5))));
  const sx = dx / steps, sy = dy / steps;
  pos.x = e.pos.x; pos.y = e.pos.y;
  let contact = false;
  for (let i = 0; i < steps; i++) {
    pos.x += sx; pos.y += sy;
    if (resolveStatic(map, pos, r)) contact = true;
  }
  e.pos.x = pos.x; e.pos.y = pos.y;
  return contact;
}

// ───────────────────────────── integration ─────────────────────────────

// ───────────────────────────── player prop slide ─────────────────────────────

/** Contact tolerance (u) beyond this step's move within which a round prop redirects the player. */
const SLIDE_CONTACT = 0.03;
/** Speed kept while rounding a prop, as a fraction of the intended speed (at least). */
export const PROP_SLIDE_MIN_SPEED = 0.8;
/** Approaches closer than this to dead-centre (|tangent| / speed) use the remembered side. */
const SLIDE_HEAD_ON = 0.05;
const SLIDE_SIDE_KEY = 'physics.slideSide';
/**
 * 1 + the index of the prop the player is rounding on a side a wall forced (QA Q4), else 0: while it holds, the slide
 * keeps that side even where the plain tangent would turn back toward the wall.
 */
const SLIDE_LOCK_KEY = 'physics.slideLock';
/**
 * Extra contact tolerance for the prop a lock is rounding (QA Q4 verifier): each tangent step drifts off a round
 * surface, and a rounding that let go there before it came round left the stick pushing the hero straight back into the
 * corner between the wall and the prop, where it rounded again: a hero pushing diagonally into the wall shuttled ~1 u
 * back and forth at full speed.
 */
const SLIDE_LOCK_SLACK = 0.1;
/**
 * 1 + the index of the prop the player last rounded on a wall-forced side, until the player is no longer near it
 * (gap > reach + SLIDE_LOCK_SLACK), else 0. At most one wall-forced side per approach (QA Q4 verifier): a prop wedged
 * in a room corner has a wall on both ways round, and flipping at each wall sent the hero round and round it.
 */
const SLIDE_FLIP_KEY = 'physics.slideFlip';
const slide: Vec2 = { x: 0, y: 0 };

/**
 * Player locomotion only: when the intended move drives into a solid round prop (pillar, brazier,
 * gravestone…) the into-the-prop component is turned along its surface, keeping at least
 * PROP_SLIDE_MIN_SPEED of the speed, so pushing into a pillar off-centre (or even head-on) rounds it
 * instead of stopping dead. A prop against a wall (QA Q4): when the tangent step would run into the wall
 * and the other way round is open, the player rounds the room side, and keeps that side while in contact
 * with the prop; at most once per approach, so a prop wedged in a corner is a dead end the player rests
 * against. Writes the new velocity to `slide`; false when nothing applies.
 */
function slideAroundProps(map: MapData, e: Entity, vx: number, vy: number, dt: number): boolean {
  const speed = Math.hypot(vx, vy);
  if (speed < 1e-6) return false;
  const r = Math.max(0.05, e.radius);
  const reach = speed * dt + SLIDE_CONTACT;
  const props = map.props;
  const lockWas = e.data[SLIDE_LOCK_KEY] ?? 0;
  let best = -1, bestGap = Infinity;
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p.solid) continue;
    const dx = e.pos.x - p.pos.x, dy = e.pos.y - p.pos.y;
    const gap = Math.hypot(dx, dy) - r - p.radius;
    if (gap > (lockWas === i + 1 ? reach + SLIDE_LOCK_SLACK : reach) || gap >= bestGap) continue;
    // Only props the move drives into.
    if (dx * vx + dy * vy >= 0) continue;
    best = i; bestGap = gap;
  }
  let flipWas = (e.data[SLIDE_FLIP_KEY] as number | undefined) ?? 0;
  if (flipWas !== 0) {
    const q = props[flipWas - 1];
    if (!q || Math.hypot(e.pos.x - q.pos.x, e.pos.y - q.pos.y) - r - q.radius > reach + SLIDE_LOCK_SLACK) { flipWas = 0; e.data[SLIDE_FLIP_KEY] = 0; }
  }
  if (best < 0) {
    if (lockWas !== 0) e.data[SLIDE_LOCK_KEY] = 0;
    return false;
  }
  const p = props[best];
  let nx = e.pos.x - p.pos.x, ny = e.pos.y - p.pos.y;
  const d = Math.hypot(nx, ny);
  if (d < 1e-9) return false;
  nx /= d; ny /= d;
  const vn = vx * nx + vy * ny;
  const tx = vx - vn * nx, ty = vy - vn * ny;
  const tl = Math.hypot(tx, ty);
  // Sides are signs relative to the left-hand perpendicular of n: the tangent is (-ny, nx) × side.
  const stored = e.data[SLIDE_SIDE_KEY];
  const hasStored = stored === 1 || stored === -1;
  const headOn = tl < SLIDE_HEAD_ON * speed;
  const natural = tx * -ny + ty * nx >= 0 ? 1 : -1;
  let lock = lockWas === best + 1 && hasStored && (headOn || natural !== stored);
  // (Nearly) dead-centre: keep rounding on the side chosen last time (default: by body id).
  let side: number = lock ? stored as number : headOn ? (hasStored ? stored as number : e.id % 2 === 0 ? 1 : -1) : natural;
  // QA Q4: the step along that side runs into a wall (a prop flush to a wall, approached along it) and the other way
  // round is open: round the other side, and hold it while this prop is in contact.
  // Once per approach: a second wall on the way round (a prop in a corner) is a dead end, not a reason to turn back.
  if (flipWas !== best + 1 && circleHitsTiles(map, e.pos.x - ny * side * reach, e.pos.y + nx * side * reach, r)
    && !circleHitsTiles(map, e.pos.x + ny * side * reach, e.pos.y - nx * side * reach, r)) {
    side = -side;
    lock = true;
    e.data[SLIDE_FLIP_KEY] = best + 1;
  }
  const lockNow = lock ? best + 1 : 0;
  if (lockNow !== lockWas) e.data[SLIDE_LOCK_KEY] = lockNow;
  e.data[SLIDE_SIDE_KEY] = side;
  const keep = Math.max(PROP_SLIDE_MIN_SPEED * speed, tl);
  if (side === natural && !headOn) {
    // The plain tangent (bit-identical to the M1 slide: the Laboratory golden hashes depend on it).
    slide.x = (tx / tl) * keep;
    slide.y = (ty / tl) * keep;
  } else {
    slide.x = -ny * side * keep;
    slide.y = nx * side * keep;
  }
  return true;
}

/** Add an impulse (units/s) scaled by 1/mass; ignored during superArmor. */
export function applyKnockback(e: Entity, dir: Vec2, strength: number): void {
  if (!(strength > 0)) return;
  if (e.action && e.action.spec.superArmor) return;
  const l = Math.hypot(dir.x, dir.y);
  if (l < 1e-9) return;
  const mass = e.mass > 0 ? e.mass : 1;
  if (!Number.isFinite(mass)) return;
  const k = strength / mass / l;
  e.push.x += dir.x * k;
  e.push.y += dir.y * k;
  const p = Math.hypot(e.push.x, e.push.y);
  if (p > MAX_PUSH) { e.push.x *= MAX_PUSH / p; e.push.y *= MAX_PUSH / p; }
}

function canLocomote(w: WorldLike, e: Entity): boolean {
  if (!e.alive) return false;
  if (e.poise && e.poise.staggeredUntil > w.time) return false;
  return !isStunned(e);
}

/** Integrate vel (× action moveMult × status factor) + push (decays), resolve circle-vs-tile/prop collision and entity separation (by mass). Does NOT change facing (controllers/AI own facing). Projectiles move in projectiles.ts, not here. */
export function updatePhysics(w: WorldLike, dt: number): void {
  const map = w.map;
  const decay = Math.exp(-PUSH_DECAY * dt);
  bodies.length = 0;
  const ents = w.entities;
  for (let i = 0; i < ents.length; i++) {
    const e = ents[i];
    if (e.remove || e.kind === 'projectile' || e.kind === 'prop') continue;

    let vx = 0, vy = 0;
    if (canLocomote(w, e)) {
      const f = (e.action ? e.action.spec.moveMult : 1) * moveSpeedFactor(e);
      vx = e.vel.x * f; vy = e.vel.y * f;
      if (e.kind === 'player' && (vx !== 0 || vy !== 0) && slideAroundProps(map, e, vx, vy, dt)) { vx = slide.x; vy = slide.y; }
    }
    vx += e.push.x; vy += e.push.y;
    e.push.x *= decay; e.push.y *= decay;
    if (e.push.x * e.push.x + e.push.y * e.push.y < 1e-4) { e.push.x = 0; e.push.y = 0; }

    if (vx !== 0 || vy !== 0) {
      const ix = vx * dt, iy = vy * dt, ox = e.pos.x, oy = e.pos.y;
      if (moveWithCollision(map, e, ix, iy)) {
        e.data[WALL_CONTACT_KEY] = w.time;
        // The correction (actual − intended) points out of the obstacle: drop the push component
        // driving into it so knocked-back bodies slide along walls instead of grinding into them.
        const cx = e.pos.x - ox - ix, cy = e.pos.y - oy - iy;
        const cl = Math.hypot(cx, cy);
        if (cl > 1e-9) {
          const nx = cx / cl, ny = cy / cl;
          const pn = e.push.x * nx + e.push.y * ny;
          if (pn < 0) { e.push.x -= nx * pn; e.push.y -= ny * pn; }
        }
      }
    }
    if (e.alive && e.solid) bodies.push(e);
  }
  separate(w);
  bodies.length = 0;
}

/** Pairwise separation of solid living bodies, weighted by inverse mass; i-framed bodies pass through. */
function separate(w: WorldLike): void {
  const n = bodies.length;
  if (n < 2) return;
  passThrough.length = n;
  moved.length = n;
  for (let i = 0; i < n; i++) { passThrough[i] = inActionIframes(bodies[i].action); moved[i] = false; }
  for (let i = 0; i < n; i++) {
    if (passThrough[i]) continue;
    const a = bodies[i];
    const invA = inverseMass(a);
    for (let j = i + 1; j < n; j++) {
      if (passThrough[j]) continue;
      const b = bodies[j];
      let dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y;
      const rr = a.radius + b.radius;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      const invB = inverseMass(b);
      const sum = invA + invB;
      if (sum <= 0) continue;
      let d = Math.sqrt(d2);
      let overlap: number;
      if (d < 1e-6) {
        // Exactly coincident: separate along a deterministic id-based direction.
        const ang = ((a.id * 7919 + b.id * 104729) % 360) * (Math.PI / 180);
        dx = Math.cos(ang); dy = Math.sin(ang); d = 1;
        overlap = rr;
      } else {
        overlap = (rr - d) / d;
      }
      const ka = overlap * (invA / sum), kb = overlap * (invB / sum);
      a.pos.x -= dx * ka; a.pos.y -= dy * ka;
      b.pos.x += dx * kb; b.pos.y += dy * kb;
      moved[i] = true;
      moved[j] = true;
    }
  }
  // Separation must never push a body into a wall.
  const map = w.map;
  for (let i = 0; i < n; i++) {
    if (!moved[i]) continue;
    const e = bodies[i];
    pos.x = e.pos.x; pos.y = e.pos.y;
    if (resolveStatic(map, pos, Math.max(0.05, e.radius))) { e.pos.x = pos.x; e.pos.y = pos.y; }
  }
}

function inverseMass(e: Entity): number {
  return e.mass > 0 && Number.isFinite(e.mass) ? 1 / e.mass : 0;
}

// ───────────────────────────── queries ─────────────────────────────

/** Grid DDA line-of-sight between two points (walls only). */
export function hasLineOfSight(w: WorldLike, a: Vec2, b: Vec2): boolean {
  const map = w.map;
  let tx = Math.floor(a.x), ty = Math.floor(a.y);
  const ex = Math.floor(b.x), ey = Math.floor(b.y);
  if (tileSolid(map, tx, ty) || tileSolid(map, ex, ey)) return false;
  const dx = b.x - a.x, dy = b.y - a.y;
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = stepX > 0 ? (tx + 1 - a.x) / dx : stepX < 0 ? (a.x - tx) / -dx : Infinity;
  let tMaxY = stepY > 0 ? (ty + 1 - a.y) / dy : stepY < 0 ? (a.y - ty) / -dy : Infinity;
  let guard = Math.abs(ex - tx) + Math.abs(ey - ty) + 2;
  while ((tx !== ex || ty !== ey) && guard-- > 0) {
    if (Math.abs(tMaxX - tMaxY) < 1e-9) {
      // Passing exactly through a tile corner: blocked if either side is solid (no diagonal leaks).
      if (tileSolid(map, tx + stepX, ty) || tileSolid(map, tx, ty + stepY)) return false;
      tx += stepX; ty += stepY; tMaxX += tDeltaX; tMaxY += tDeltaY;
    } else if (tMaxX < tMaxY) {
      tx += stepX; tMaxX += tDeltaX;
    } else {
      ty += stepY; tMaxY += tDeltaY;
    }
    if (tileSolid(map, tx, ty)) return false;
  }
  return true;
}

/** Furthest reachable point from `from` toward `to` without entering walls (for leaps/charges/dodges), keeping `radius` clearance. */
export function sweepTo(w: WorldLike, from: Vec2, to: Vec2, radius: number): Vec2 {
  const dx = to.x - from.x, dy = to.y - from.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9 || circleBlocked(w, from.x, from.y, radius)) return { x: from.x, y: from.y };
  const step = Math.min(0.25, Math.max(0.05, radius * 0.5));
  const n = Math.max(1, Math.ceil(L / step));
  let free = 0;
  for (let i = 1; i <= n; i++) {
    const s = i / n;
    if (!circleBlocked(w, from.x + dx * s, from.y + dy * s, radius)) { free = s; continue; }
    // Refine the contact point between the last free and the first blocked sample.
    let lo = free, hi = s;
    for (let k = 0; k < 8; k++) {
      const mid = (lo + hi) / 2;
      if (circleBlocked(w, from.x + dx * mid, from.y + dy * mid, radius)) hi = mid; else lo = mid;
    }
    return { x: from.x + dx * lo, y: from.y + dy * lo };
  }
  return { x: to.x, y: to.y };
}

/** Free distance (≤ maxDist) a circle can travel from (x, y) along unit (ux, uy). */
function freeDistance(w: WorldLike, x: number, y: number, ux: number, uy: number, r: number, maxDist: number): number {
  const step = Math.max(0.2, r * 0.75);
  for (let d = step; d < maxDist + step; d += step) {
    const s = Math.min(d, maxDist);
    if (circleBlocked(w, x + ux * s, y + uy * s, r)) return Math.max(0, s - step);
    if (s >= maxDist) break;
  }
  return maxDist;
}

const STEER_STEP = Math.PI / 8; // 16 feelers, 22.5° apart
const STEER_LOOKAHEAD = 3;
/** A detour turning further than this from the heading at first contact means a dead end. */
const STEER_DEAD_END = (100 * Math.PI) / 180;
const STEER_REF_KEY = 'physics.steerRef';
const STEER_FLIPPED_KEY = 'physics.steerFlipped';
/** Free distance of the last feeler found by firstClear. */
let feelerFree = 0;

/**
 * Smallest k (1..8) such that the feeler at base + side·k·22.5° has at least `minFree` free
 * distance; 0 if none. Sets `feelerFree`.
 */
function firstClear(w: WorldLike, e: Entity, base: number, side: number, r: number, minFree: number): number {
  for (let k = 1; k <= 8; k++) {
    const a = base + side * k * STEER_STEP;
    const free = freeDistance(w, e.pos.x, e.pos.y, Math.cos(a), Math.sin(a), r, STEER_LOOKAHEAD);
    if (free >= minFree) { feelerFree = free; return k; }
  }
  feelerFree = 0;
  return 0;
}

/**
 * Simple steering velocity toward a goal with wall-avoidance feelers; returns unit-ish direction.
 * Goes straight while the next few units toward the goal are clear. When blocked it commits to one
 * side (the one needing the smaller turn, then the one with more room, then by entity id so crowds
 * split) and follows the first clear feeler on that side — i.e. it slides along walls and around
 * pillars. If the detour turns back on itself (> 100° from the heading at first contact: a dead
 * end such as a corner pocket) it flips side once. The commitment resets when the way is clear.
 */
export function steerToward(w: WorldLike, e: Entity, goal: Vec2): Vec2 {
  const dx = goal.x - e.pos.x, dy = goal.y - e.pos.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-4) return { x: 0, y: 0 };
  const ux = dx / d, uy = dy / d;
  const r = Math.max(0.05, e.radius);
  const need = Math.min(d, STEER_LOOKAHEAD);
  const data = e.data;
  if (freeDistance(w, e.pos.x, e.pos.y, ux, uy, r, need) >= need - 1e-6) {
    if (data[STEER_SIDE_KEY]) data[STEER_SIDE_KEY] = 0;
    return { x: ux, y: uy };
  }

  const base = Math.atan2(uy, ux);
  const minFree = Math.min(need, Math.max(2 * r, 0.9));
  let side = typeof data[STEER_SIDE_KEY] === 'number' ? (data[STEER_SIDE_KEY] as number) : 0;
  if (side === 0) {
    const kl = firstClear(w, e, base, -1, r, minFree), fl = feelerFree;
    const kr = firstClear(w, e, base, 1, r, minFree), fr = feelerFree;
    if (kl === 0 && kr === 0) return { x: ux, y: uy };
    if (kl === 0) side = 1;
    else if (kr === 0) side = -1;
    else if (kl !== kr) side = kl < kr ? -1 : 1;
    else if (Math.abs(fl - fr) > 0.3) side = fl > fr ? -1 : 1;
    else side = e.id % 2 === 0 ? -1 : 1;
    data[STEER_SIDE_KEY] = side;
    data[STEER_REF_KEY] = base;
    data[STEER_FLIPPED_KEY] = 0;
  }

  const ref = typeof data[STEER_REF_KEY] === 'number' ? (data[STEER_REF_KEY] as number) : base;
  let k = firstClear(w, e, base, side, r, minFree);
  const deadEnd = k === 0 || Math.abs(angleDiff(ref, base + side * k * STEER_STEP)) > STEER_DEAD_END;
  if (deadEnd && !data[STEER_FLIPPED_KEY]) {
    const other = firstClear(w, e, base, -side, r, minFree);
    if (other !== 0) {
      side = -side;
      k = other;
      data[STEER_SIDE_KEY] = side;
      data[STEER_FLIPPED_KEY] = 1;
    }
  }
  if (k === 0) return { x: ux, y: uy };
  const a = base + side * k * STEER_STEP;
  return { x: Math.cos(a), y: Math.sin(a) };
}
