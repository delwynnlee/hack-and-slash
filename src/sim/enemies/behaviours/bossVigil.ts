/**
 * The Ashen Vigil's behaviour, `EnemyBehaviour 'boss_vigil'` (SPEC §6.12). OWNER: stream B (M2_PLAN §4.5).
 *
 * A Grave-Knight-like duellist with the SPEC §6.12 attack table (content/dungeons/ossuary/boss.ts VIGIL_ATTACKS; absolute
 * area-1 damage multiplied only by createEnemy's area scaling, no elite multiplier):
 *   phase 1 — Shield Bash (light 0.5 s, cone r 2.0 / 45°), Overhead Cleave (heavy 1.0 s, line 3.2 × 1.2), Vigil Sweep
 *             (heavy 0.9 s, cone r 2.6 / 110°);
 *   phase 2 — Shield Bash, the Cleave chain (heavy 1.0 s then 0.8 s, each hit with its own line telegraph), Vigil Sweep,
 *             Ember Brand (heavy 1.1 s: 3 circles r 1.4 where the hero stood 0.0 / 0.4 / 0.8 s before the cast; 32 fire
 *             + Burn 3 s at 6 / s × the area damage factor; a target is hit by at most one circle per cast).
 * Every attack has a ground telegraph whose fill ends no earlier than its strike (sim/enemies/attack.ts). Fairness: every
 * attack takes a melee token; a heavy also takes the single heavy slot (tokens.ts) and starts only while the Vigil is
 * inside the ±9 × 4.5 u view box around the hero (VIGIL_VIEW_BOX, screen axes: no off-screen one-shot). The chain's
 * second hit keeps the Vigil's commitment: it re-takes the heavy slot (only the Vigil has heavies in its arena) and the
 * melee token when one is free.
 *
 * The Vigil ignores "unseen" (King's Betrayal): `isUnseen(w, hero, vigil)` answers false for a 'boss' viewer
 * (sim/stealth.ts holds the rule; ordinary enemies lose their target in enemies/ai.ts).
 *
 * The PHASE SCRIPT (the seal, the boss bar, the choir, the 50 % transition and its kneel, ember lanes, the defeat
 * presentation) is the room director's (sim/dungeon/vigil.ts); it drives this behaviour only through `setVigilPhase` and
 * `setVigilDormant`. A Vigil outside an arena (the sandbox) fights in phase 1 with no script.
 *
 * State (AGENTS.md module-state rule): `entity.data['vigil.phase']` (1 | 2), `['vigil.dormant']` (1 while asleep),
 * `['vigil.trail']` (the hero's recent positions, Ember Brand), guard / cooldown scratch in `ai.mem` / `ai.cooldowns`.
 * Random choices draw `world.rng` only (never Math.random).
 */
import { fromAngle } from '../../../core/math';
import type { Vec2 } from '../../../core/math';
import { VIGIL_ATTACKS, VIGIL_STATS, VIGIL_VIEW_BOX } from '../../../content/dungeons/ossuary/boss';
import type { VigilAttackDef, VigilAttackId } from '../../../content/dungeons/ossuary/boss';
import { bodyInCircle, bodyInCone, bodyInLine, dealDamage, queryCone, queryLine } from '../../combat';
import { isUnseen } from '../../stealth';
import type { DamageSpec, Entity, EnemyDef, Telegraph, WorldLike } from '../../types';
import { startEnemyAttack, WINDUP_END_KEY } from '../attack';
import type { TelegraphInit } from '../attack';
import { areaFactors } from '../elites';
import { enemyAreaLevel } from '../factory';
import {
  cachedSpec, distance, facePoint, facingError, isDisabled, meleeSpec, moveToward, ready, setCooldown, setState, stop,
  strikeDodgeGhost,
} from '../kit';
import { heavyAvailable, tryAcquireHeavy, tryAcquireToken } from '../tokens';

/** `entity.data` keys (module-private state). */
export const VIGIL_PHASE_KEY = 'vigil.phase';
export const VIGIL_DORMANT_KEY = 'vigil.dormant';
const TRAIL_KEY = 'vigil.trail';
const GUARD_DOWN_KEY = 'guardDownUntil';
/** Stat-modifier source of the phase-2 speed. */
export const VIGIL_PHASE2_SOURCE = 'vigil.phase2';

/** Action ids (attack.ts runner). */
export const VIGIL_ACTION_IDS: Readonly<Record<VigilAttackId | 'chain2', string>> = {
  bash: 'vigil.bash', cleave: 'vigil.cleave', chain: 'vigil.chain', chain2: 'vigil.chain2', sweep: 'vigil.sweep', brand: 'vigil.brand',
};

/** Beyond this distance the Vigil faces its path instead of the hero. */
const FACE_TARGET_RANGE = 4.5;
/** Hero-position history kept for Ember Brand (seconds, sample spacing). */
const TRAIL_SEC = 1.2;
const TRAIL_STEP = 0.05;
/** Ember Brand: cast from this far or farther (up close the Vigil swings instead), within the view box. */
const BRAND_MIN_RANGE = 2.6;
/** The Sweep answers a flanker: it may start with the hero this far off the Vigil's facing (its cone is 220° wide). */
const SWEEP_ARC = (95 * Math.PI) / 180;

interface TrailPoint { t: number; x: number; y: number }

/** The Vigil's current phase (1 unless the arena script moved it to 2). */
export function vigilPhase(e: Entity): 1 | 2 {
  return e.data[VIGIL_PHASE_KEY] === 2 ? 2 : 1;
}

/** Arena script: enter phase `phase` (phase 2: move speed + 15 %, SPEC §6.12). Idempotent. */
export function setVigilPhase(e: Entity, phase: 1 | 2): void {
  if (vigilPhase(e) === phase && e.data[VIGIL_PHASE_KEY] !== undefined) return;
  e.data[VIGIL_PHASE_KEY] = phase;
  e.stats?.removeBySource(VIGIL_PHASE2_SOURCE);
  if (phase === 2) e.stats?.addModifier({ stat: 'moveSpeed', kind: 'more', value: VIGIL_STATS.phase2SpeedMore, source: VIGIL_PHASE2_SOURCE });
}

/** Arena script: asleep (before the seal; also during the transition kneel) the Vigil only turns toward the hero. */
export function setVigilDormant(e: Entity, dormant: boolean): void {
  if (dormant) e.data[VIGIL_DORMANT_KEY] = 1;
  else delete e.data[VIGIL_DORMANT_KEY];
}

export function isVigilDormant(e: Entity): boolean {
  return e.data[VIGIL_DORMANT_KEY] === 1;
}

/**
 * The view-box rule (SPEC §6.12): is `boss` inside ±halfW × ±halfH u around `hero` along the screen axes of the 2:1
 * isometric view (h = (dx − dy) / √2, v = (dx + dy) / √2)?
 */
export function inVigilViewBox(boss: Vec2, hero: Vec2): boolean {
  const dx = boss.x - hero.x, dy = boss.y - hero.y;
  const h = Math.abs(dx - dy) / Math.SQRT2, v = Math.abs(dx + dy) / Math.SQRT2;
  return h <= VIGIL_VIEW_BOX.halfW + 1e-9 && v <= VIGIL_VIEW_BOX.halfH + 1e-9;
}

/** The area damage factor the Vigil was created at (1 + 0.18 (a − 1); 1 outside an area). */
function areaDamage(e: Entity): number {
  return areaFactors(enemyAreaLevel(e) ?? 1).damage;
}

/**
 * Every AI step, even while acting or disabled (enemies/ai.ts): keep the frontal guard in sync (down while attacking,
 * staggered or for a while after a stagger) and record the hero's position for Ember Brand.
 */
export function watchBossVigil(w: WorldLike, e: Entity, target: Entity | null): void {
  const g = e.guard;
  if (g) {
    const downUntil = e.ai?.mem[GUARD_DOWN_KEY] ?? -Infinity;
    const attacking = !!e.action && e.action.data[WINDUP_END_KEY] !== undefined;
    g.active = e.alive && !isDisabled(w, e) && !attacking && !(downUntil > w.time) && !isVigilDormant(e);
  }
  if (!target) return;
  let trail = e.data[TRAIL_KEY] as TrailPoint[] | undefined;
  if (!trail) { trail = []; e.data[TRAIL_KEY] = trail; }
  const last = trail[trail.length - 1];
  if (!last || w.time - last.t >= TRAIL_STEP - 1e-9) trail.push({ t: w.time, x: target.pos.x, y: target.pos.y });
  while (trail.length > 2 && w.time - trail[1].t > TRAIL_SEC) trail.shift();
}

/** A stagger (poise broken) holds the Vigil BROKEN for VIGIL_STATS.staggerSec and drops its guard (enemies/hooks.ts). */
export function onVigilStaggered(w: WorldLike, e: Entity): void {
  if (e.ai) e.ai.mem[GUARD_DOWN_KEY] = w.time + VIGIL_STATS.guardDropAfterStagger;
  if (e.guard) e.guard.active = false;
  const p = e.poise;
  if (p && p.staggeredUntil > w.time) {
    p.staggeredUntil = w.time + VIGIL_STATS.staggerSec;
    const a = e.action;
    if (a && a.spec.anim === 'stagger') a.duration = Math.max(a.duration, a.t + VIGIL_STATS.staggerSec);
  }
}

/** Where the hero stood `lag` seconds ago (the oldest sample when the trail is shorter). */
function trailAt(w: WorldLike, e: Entity, target: Entity, lag: number): Vec2 {
  const trail = e.data[TRAIL_KEY] as TrailPoint[] | undefined;
  if (!trail || trail.length === 0 || lag <= 0) return { x: target.pos.x, y: target.pos.y };
  const want = w.time - lag;
  let best = trail[0];
  for (const p of trail) { if (p.t <= want + 1e-9) best = p; else break; }
  return { x: best.x, y: best.y };
}

// ───────────────────────────── specs ─────────────────────────────

/** The hit spec of an attack (physical melee or Ember Brand's fire), cached per area damage factor (its Burn scales). */
export function vigilSpec(a: VigilAttackDef, areaDamageFactor: number): DamageSpec {
  return cachedSpec(`vigil.${a.id}.${areaDamageFactor.toFixed(4)}`, () => {
    const heavy = a.klass === 'heavy';
    if (a.type === 'fire') {
      const spec: DamageSpec = {
        base: { fire: a.damage }, tags: ['spell', 'aoe'], canCrit: false, stagger: a.stagger, knockback: a.knockback,
        abilityId: VIGIL_ACTION_IDS[a.id], procDepth: 0, hitstopMs: heavy ? 45 : 0, shake: heavy ? 0.2 : 0,
      };
      // Burn ticks are unscaled DoT: the area factor is applied to the magnitude here (SPEC §6.12: 6 / s × the factor).
      if (a.burn) spec.statuses = [{ id: 'burn', chance: 1, duration: a.burn.duration, magnitude: a.burn.perSecond * areaDamageFactor }];
      return spec;
    }
    return meleeSpec(a.damage, a.stagger, a.knockback, VIGIL_ACTION_IDS[a.id], heavy ? { hitstopMs: 50, shake: 0.25 } : {});
  });
}

// ───────────────────────────── attacks ─────────────────────────────

const cone = (e: Entity, r: number, halfAngle: number, windup: number, danger: Telegraph['danger']): TelegraphInit => ({
  ownerId: e.id, shape: 'cone', pos: { x: e.pos.x, y: e.pos.y }, dir: e.facing, radius: r, halfAngle, duration: windup, team: e.team, danger,
});
const line = (e: Entity, length: number, width: number, windup: number): TelegraphInit => ({
  ownerId: e.id, shape: 'line', pos: { x: e.pos.x, y: e.pos.y }, dir: e.facing, radius: length, length, width, duration: windup, team: e.team, danger: 'heavy',
});

function startCone(w: WorldLike, e: Entity, a: VigilAttackDef, target: Entity): boolean {
  if (a.shape.kind !== 'cone') return false;
  const { radius, halfAngle } = a.shape;
  const heavy = a.klass === 'heavy';
  const windup = a.windups[0];
  const spec = vigilSpec(a, areaDamage(e));
  const inst = startEnemyAttack(w, e, {
    id: VIGIL_ACTION_IDS[a.id], windup, strike: a.strike, recovery: a.recovery, windupAnim: 'windup',
    strikeAnim: heavy ? 'spin' : 'attack1', recoverAnim: heavy ? 'recover' : undefined, superArmor: heavy,
    tags: spec.tags, targetId: target.id, telegraphs: [cone(e, radius, halfAngle, windup, heavy ? 'heavy' : 'normal')],
    onStrike: (w, self) => {
      w.emitFx({ type: 'swing', ownerId: self.id, pos: { x: self.pos.x, y: self.pos.y }, facing: self.facing, halfAngle, radius, style: heavy ? 'sweep' : 'thrust' });
      const hits = queryCone(w, self.pos, self.facing, radius, halfAngle, self.team);
      for (const h of hits) dealDamage(w, self, h, spec);
      strikeDodgeGhost(w, self, hits, spec, (p, r) => bodyInCone(self.pos, self.facing, radius, halfAngle, p, r));
    },
  });
  return !!inst;
}

function startLine(w: WorldLike, e: Entity, a: VigilAttackDef, target: Entity, hit: 0 | 1): boolean {
  if (a.shape.kind !== 'line') return false;
  const { length, width } = a.shape;
  const windup = a.windups[hit];
  const chain = a.id === 'chain';
  const last = !chain || hit === a.windups.length - 1;
  const spec = vigilSpec(a, areaDamage(e));
  const inst = startEnemyAttack(w, e, {
    id: chain && hit === 1 ? VIGIL_ACTION_IDS.chain2 : VIGIL_ACTION_IDS[a.id], windup, strike: a.strike,
    // A chain's first hit flows straight into the second wind-up (its own telegraph, SPEC §6.12).
    recovery: last ? a.recovery : 0, windupAnim: 'windup', strikeAnim: hit === 0 ? 'attack2' : 'attack3', recoverAnim: last ? 'recover' : undefined,
    superArmor: true, tags: spec.tags, targetId: target.id, telegraphs: [line(e, length, width, windup)],
    onStrike: (w, self) => {
      const dir = fromAngle(self.facing);
      w.emitFx({ type: 'swing', ownerId: self.id, pos: { x: self.pos.x, y: self.pos.y }, facing: self.facing, halfAngle: 0.3, radius: length, style: 'overhead' });
      const hits = queryLine(w, self.pos, dir, length, width / 2, self.team);
      for (const h of hits) dealDamage(w, self, h, spec);
      strikeDodgeGhost(w, self, hits, spec, (p, r) => bodyInLine(self.pos, dir, length, width / 2, p, r), dir);
      const land = length * 0.75;
      w.emitFx({ type: 'impact', pos: { x: self.pos.x + dir.x * land, y: self.pos.y + dir.y * land }, radius: 1, style: 'dust', dir: self.facing });
    },
    onFinish: (w, self, _inst, interrupted, struck) => {
      if (!chain || last || interrupted || !struck || !self.alive) return;
      // The second hit: turn toward the hero first (it re-aims, as the SPEC's "its own telegraph" reads).
      const t = w.get(self.ai?.targetId ?? null) ?? target;
      if (t && t.alive) self.facing = Math.atan2(t.pos.y - self.pos.y, t.pos.x - self.pos.x);
      tryAcquireToken(w, self, 'melee');
      tryAcquireHeavy(w, self);
      startLine(w, self, a, t, 1);
    },
  });
  return !!inst;
}

function startBrand(w: WorldLike, e: Entity, a: VigilAttackDef, target: Entity): boolean {
  if (a.shape.kind !== 'circles') return false;
  const { radius } = a.shape;
  const windup = a.windups[0];
  const lags = a.lags ?? [0];
  const centres = lags.map((lag) => trailAt(w, e, target, lag));
  const spec = vigilSpec(a, areaDamage(e));
  const inst = startEnemyAttack(w, e, {
    id: VIGIL_ACTION_IDS.brand, windup, strike: a.strike, recovery: a.recovery, windupAnim: 'cast', strikeAnim: 'slam',
    superArmor: true, tags: spec.tags, targetId: target.id, windupSfx: 'fire_cast', strikeSfx: 'fire_impact',
    telegraphs: centres.map((c) => ({ ownerId: e.id, shape: 'circle' as const, pos: c, dir: 0, radius, duration: windup, team: e.team, danger: 'heavy' as const })),
    onStrike: (w, self) => {
      const hit = new Set<Entity>();
      for (const c of centres) {
        w.emitFx({ type: 'impact', pos: { x: c.x, y: c.y }, radius, style: 'fire' });
        for (const h of w.queryRadius(c, radius, self.team)) {
          if (hit.has(h)) continue; // at most one circle per target per cast (SPEC §6.12)
          hit.add(h);
          dealDamage(w, self, h, spec);
        }
      }
      const hits = [...hit];
      strikeDodgeGhost(w, self, hits, spec, (p, r) => centres.some((c) => bodyInCircle(c, radius, p, r)));
    },
  });
  return !!inst;
}

/** Start attack `a` against `target` (tokens, the heavy slot and the view box checked here). */
function tryAttack(w: WorldLike, e: Entity, a: VigilAttackDef, target: Entity): boolean {
  const heavy = a.klass === 'heavy';
  if (heavy && (!inVigilViewBox(e.pos, target.pos) || !heavyAvailable(w, e))) return false;
  if (!tryAcquireToken(w, e, 'melee')) return false;
  if (heavy && !tryAcquireHeavy(w, e)) return false;
  let ok: boolean;
  switch (a.shape.kind) {
    case 'cone': ok = startCone(w, e, a, target); break;
    case 'line': ok = startLine(w, e, a, target, 0); break;
    default: ok = startBrand(w, e, a, target); break;
  }
  if (!ok) return false;
  const total = a.windups.reduce((k, x) => k + x, 0) + a.strike * a.windups.length + a.recovery;
  setCooldown(w, e, a.id, total + a.cooldown);
  // A short shared breather after any attack, so the table reads one move at a time.
  setCooldown(w, e, 'any', total + 0.35);
  setState(e, a.id);
  return true;
}

/** Reach of an attack against `target` (centre distance at which it may start). */
function reachOf(a: VigilAttackDef, target: Entity): number {
  const s = a.shape;
  if (s.kind === 'cone') return s.radius + target.radius * 0.5;
  if (s.kind === 'line') return s.length + target.radius * 0.5;
  return Infinity;
}

// ───────────────────────────── per step ─────────────────────────────

/** Per-step decision of the Vigil (free to act: not disabled, no action running; see enemies/ai.ts). */
export function tickBossVigil(w: WorldLike, e: Entity, def: EnemyDef, target: Entity | null, dt: number): void {
  void def;
  const ai = e.ai!;
  // Bosses never lose sight of an unseen hero (SPEC §6.12; the rule lives in stealth.ts — this reads false for 'boss').
  const seen = target && !isUnseen(w, target, e) ? target : null;
  if (!seen) { stop(e); setState(e, 'idle'); return; }
  const d = distance(e.pos, seen.pos);
  if (isVigilDormant(e)) {
    stop(e);
    setState(e, 'dormant');
    facePoint(e, seen.pos, VIGIL_STATS.turnRate, dt);
    return;
  }
  if (d <= FACE_TARGET_RANGE) facePoint(e, seen.pos, VIGIL_STATS.turnRate, dt);

  if (w.time >= ai.nextThinkAt && ready(w, e, 'any')) {
    const phase = vigilPhase(e);
    const err = facingError(e, seen.pos);
    const options: VigilAttackDef[] = [];
    for (const a of Object.values(VIGIL_ATTACKS)) {
      if (!a.phases.includes(phase) || !ready(w, e, a.id)) continue;
      if (a.shape.kind === 'circles') {
        if (d >= BRAND_MIN_RANGE && inVigilViewBox(e.pos, seen.pos)) options.push(a);
        continue;
      }
      const arc = a.id === 'sweep' ? SWEEP_ARC : VIGIL_STATS.attackArc;
      if (d <= reachOf(a, seen) && err <= arc) options.push(a);
    }
    // Heavies first when ready (they are the fight), a light one otherwise; one draw of world.rng picks among equals.
    const heavies = options.filter((a) => a.klass === 'heavy');
    const pool = heavies.length > 0 && (options.length === heavies.length || w.rng.chance(0.65)) ? heavies : options.filter((a) => a.klass === 'light');
    let started = false;
    if (pool.length > 0) {
      const first = pool.length === 1 ? 0 : w.rng.int(0, pool.length - 1);
      for (let k = 0; k < pool.length && !started; k++) started = tryAttack(w, e, pool[(first + k) % pool.length], seen);
    }
    if (started) { stop(e); return; }
    ai.nextThinkAt = w.time + 0.1;
  }

  if (d > VIGIL_STATS.holdRange) {
    setState(e, 'advance');
    moveToward(w, e, seen.pos.x, seen.pos.y, 1, d > FACE_TARGET_RANGE ? VIGIL_STATS.turnRate : 0, dt, VIGIL_STATS.holdRange);
    // It walks where it looks (as the knight): sideways motion is slow, so circling it works.
    const vl = Math.hypot(e.vel.x, e.vel.y);
    if (vl > 1e-6) {
      const along = (e.vel.x * Math.cos(e.facing) + e.vel.y * Math.sin(e.facing)) / vl;
      const k = Math.max(0.25, along);
      e.vel.x *= k; e.vel.y *= k;
    }
  } else {
    setState(e, 'hold');
    stop(e);
  }
}

/** One-time setup when the Vigil first acts: phase 1 unless the arena script already set one. */
export function initBossVigil(w: WorldLike, e: Entity, def: EnemyDef): void {
  void w; void def;
  if (e.data[VIGIL_PHASE_KEY] === undefined) setVigilPhase(e, 1);
}
