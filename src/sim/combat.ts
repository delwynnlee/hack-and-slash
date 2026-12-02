/**
 * Hit application, death, healing, resources, hit queries and per-step vitals.
 *
 * dealDamage pipeline (see ARCHITECTURE.md "Damage pipeline"):
 *   computeHit (i-frames, scaling, crit, guard/block, armour, resists, taken multipliers)
 *   → barrier then life (training dummies never drop below 1)
 *   → poise / stagger (× source staggerPower, halved when guarded/blocked, ignored by superArmor)
 *   → light flinch → knockback (halved when blocked, × the target's knockbackTaken) → statuses (the spec's, then
 *     the attacker's item status chances on an attack hit) → hit-flash → run statistics
 *   → fx (hit, text, sfx, hit-stop, shake, haptics) → events → sustain (non-proc hits) → thorns (defender side) → death.
 *
 * M2 hit stats (SPEC §3.6, stream A Inc 2). Each is inert without its stat, so the lab stays bit-identical:
 *  - knockbackTaken (Iron Sabatons #37): the impulse × the target's knockbackTaken (default 1: × 1 is exact).
 *  - bleedChance / poisonChance / burnChance (implicits #2, #8, #13; Kindre Inc 4): after a landed, damaging,
 *    non-proc 'attack' hit that did not kill, each chance > 0 draws world.rng once (none is drawn at 0) and applies
 *    its default magnitude: Bleed 3 s at 20 %/s of the hit, Burn 3 s at 15 %/s, Poison 3 s at 10 %/s per stack.
 *  - thorns (family 45): a 'melee' hit that dealt damage to a surviving target with thorns > 0 deals that much
 *    physical damage back to a living attacker: unscaled, no crit, tags ['proc'], procDepth 1 (never melee, so
 *    thorns never answers thorns). Attacker sustain (lifeOnHit, lifeSteal) skips proc hits (procDepth > 0), the
 *    M1 on-hit Rage rule, so the reflection never heals the thorned defender; thorns is the only proc hit in Inc 2.
 *
 * Hit hooks (M2 Inc 3, SPEC §3.8; sim/hitHooks.ts): a hit with a hook on either side takes a HitCtx for its whole
 * `dealDamage` — the outgoing / incoming hooks run inside computeHit (damage.ts); the poise damage is the ctx's `stagger`
 * (spec.stagger unless a hook changed it); the TARGET's `lethal` hooks run before a lethal hit is applied (true = the
 * target is left at 1 life, the hit is not lethal); the `commit` hooks of the source and the target run at the very end,
 * after every event of the hit (the death included). An evaded hit runs neither. No hook on either side: the M1 path.
 *
 * DoT ticks (tag 'dot') skip everything that belongs to a "hit": crit, poise, flinch, knockback,
 * flash, hit fx/sfx, hit-stop, hitLanded. They still emit a dim 'status' damage number and
 * 'damageTaken', and credit kills to their applier.
 *
 * A broken poise starts a forced, uncancelable stagger action (id STAGGER_ACTION_ID), which
 * interrupts the current action and roots the entity; updateVitals refills poise and resets
 * poise.staggeredUntil to 0 when the stagger ends.
 */
import type { Vec2 } from '../core/math';
import { angleDiff, fromAngle } from '../core/math';
import { interruptAction, setAnim, startAction } from './actions';
import { computeHitDetailed } from './damage';
import type { HitDetail } from './damage';
import { acquireHitCtx, hasHitHooks, releaseHitCtx, runAppliedIncomingHooks, runCommitHooks, runLethalHooks } from './hitHooks';
import type { HitCtx } from './hitHooks';
import { applyKnockback } from './physics';
import { applyStatus, hasStatus } from './status';
import type {
  ActionSpec, DamageResult, DamageSpec, DamageType, Entity, FxEvent, RigId, SfxId, StatusId, Team, WorldLike,
} from './types';

export { isHostile } from './world';

export const STAGGER_DURATION_ENEMY = 1.2;
export const STAGGER_DURATION_PLAYER = 0.6;
/** Poise refills after this many seconds without being hit. */
export const POISE_REFILL_DELAY = 2.5;
export const HIT_FLASH_SECONDS = 0.08;
export const FLINCH_SECONDS = 0.2;
export const CORPSE_SECONDS = 6;
/** Rage decays at this rate (per second) once out of combat. */
export const RAGE_DECAY_PER_SECOND = 8;
export const RAGE_DECAY_DELAY = 3;
/** Barrier loses this fraction of itself per second. */
export const BARRIER_DECAY_PER_SECOND = 0.1;
/** Extra hit-stop (ms) when the player lands a crit. */
export const PLAYER_CRIT_HITSTOP_MS = 25;
/** Player hits with at least this hit-stop are "heavy" (light haptic tick, heavy hit fx). */
export const HEAVY_HITSTOP_MS = 45;

/** entity.data keys owned by this module. */
export const LAST_COMBAT_KEY = 'combat.lastCombatAt';
export const LAST_HIT_DIR_KEY = 'combat.lastHitDir';
const OVERKILL_KEY = 'combat.overkill';
const HIT_COUNT_KEY = 'combat.hitCount';

export const STAGGER_ACTION_ID = 'combat.stagger';
const staggerSpec = (duration: number): ActionSpec => ({
  id: STAGGER_ACTION_ID, anim: 'stagger', duration, moveMult: 0, turnRate: 0, cancelAfter: 1, dodgeCancelAfter: 1,
});
const STAGGER_ENEMY = staggerSpec(STAGGER_DURATION_ENEMY);
const STAGGER_PLAYER = staggerSpec(STAGGER_DURATION_PLAYER);

const HIT_SFX: Readonly<Partial<Record<RigId, SfxId>>> = {
  husk: 'hit_flesh', gorehound: 'hit_flesh', ash_cultist: 'hit_flesh', bone_caller: 'hit_bone',
  grave_knight: 'hit_armor', dummy: 'hit_armor',
};
const DEATH_SFX: Readonly<Partial<Record<RigId, SfxId>>> = {
  husk: 'death_husk', grave_knight: 'death_heavy', ash_cultist: 'death_cultist', gorehound: 'death_beast', bone_caller: 'death_bone',
};

/**
 * Called when a non-DoT hit on `target` is negated by i-frames (after the hit was computed, before the
 * 'Evaded' text). Return true when the hook showed its own feedback (the 'Evaded' text is then
 * skipped). Registered per world by the Revenant module (Riposte, player/riposte.ts) so combat-core
 * does not import player code.
 */
export type EvadeHook = (w: WorldLike, target: Entity, source: Entity | null, spec: DamageSpec, dir: Vec2 | null, ghost?: boolean) => boolean;
const evadeHooks = new WeakMap<WorldLike, EvadeHook>();

/** Install (or clear with null) the world's evade hook. */
export function setEvadeHook(w: WorldLike, hook: EvadeHook | null): void {
  if (hook) evadeHooks.set(w, hook);
  else evadeHooks.delete(w);
}

/**
 * A non-DoT strike negated by i-frames WITHOUT reaching the target's real body (the Riposte ghost
 * rule: the strike's shape held the spot where the target's dodge began). Runs only the world's evade
 * hook, with `ghost` = true: nothing is applied, no 'Evaded' text is shown (the hit landed where the
 * target no longer is), and the caller must NOT treat the target as hit — the real body stays
 * hittable once the i-frames end. Returns true when the hook acted.
 */
export function notifyGhostEvade(w: WorldLike, source: Entity | null, target: Entity, spec: DamageSpec, dir?: Vec2 | null): boolean {
  if (!target.health || !target.alive || target.remove || !(w.time < target.invulnerableUntil)) return false;
  if (spec.tags.includes('dot')) return false;
  const hook = evadeHooks.get(w);
  return hook ? hook(w, target, source, spec, dir ?? null, true) : false;
}

/** Reused detail scratch; values are copied to locals before any callback can re-enter. */
const detail: HitDetail = { guarded: false, blockedAmount: 0, preMitigation: 0 };

// ───────────────────────────── per-step feedback de-duplication ─────────────────────────────

interface StepFeedback { time: number; shake: number; haptic: number }
const feedback = new WeakMap<WorldLike, StepFeedback>();
const HAPTIC_LEVEL = { light: 1, medium: 2, heavy: 3 } as const;

function stepFeedback(w: WorldLike): StepFeedback {
  let f = feedback.get(w);
  if (!f) { f = { time: NaN, shake: 0, haptic: 0 }; feedback.set(w, f); }
  if (f.time !== w.time) { f.time = w.time; f.shake = 0; f.haptic = 0; }
  return f;
}

/** Camera shake, at most once per step per intensity level (a slam hitting 8 enemies shakes once). */
function shake(w: WorldLike, intensity: number): void {
  if (!(intensity > 0)) return;
  const f = stepFeedback(w);
  if (intensity <= f.shake) return;
  f.shake = intensity;
  w.requestShake(intensity, 0.15 + 0.35 * Math.min(1, intensity));
}

function haptic(w: WorldLike, pattern: keyof typeof HAPTIC_LEVEL): void {
  const f = stepFeedback(w);
  if (HAPTIC_LEVEL[pattern] <= f.haptic) return;
  f.haptic = HAPTIC_LEVEL[pattern];
  w.emitFx({ type: 'haptic', pattern });
}

// ───────────────────────────── helpers ─────────────────────────────

const round1 = (v: number): number => Math.round(v * 10) / 10;
/** Tolerance for accumulated floating-point error in world.time when comparing timers. */
const TIME_EPSILON = 1e-6;

/** Unit direction of the hit: explicit dir, else source → target, else backwards from target facing. */
function hitDirection(source: Entity | null, target: Entity, dir: Vec2 | null | undefined): Vec2 {
  if (dir) {
    const l = Math.hypot(dir.x, dir.y);
    if (l > 1e-9) return { x: dir.x / l, y: dir.y / l };
  }
  if (source && source !== target) {
    const dx = target.pos.x - source.pos.x, dy = target.pos.y - source.pos.y;
    const l = Math.hypot(dx, dy);
    if (l > 1e-6) return { x: dx / l, y: dy / l };
    return fromAngle(source.facing);
  }
  return fromAngle(target.facing + Math.PI);
}

function dominantType(byType: Partial<Record<DamageType, number>>, spec: DamageSpec): DamageType {
  let best: DamageType | null = null, bestV = -1;
  for (const k in byType) {
    const v = byType[k as DamageType] ?? 0;
    if (v > bestV) { bestV = v; best = k as DamageType; }
  }
  if (best) return best;
  for (const k in spec.base) return k as DamageType;
  return 'physical';
}

/**
 * Damage-number text: always a whole number (rounded half up); anything that dealt damage but rounds
 * below 1 shows "1", so a landed hit never reads as "0". The exact value stays in the 'hit' fx and
 * the statistics.
 */
export function formatDamage(v: number): string {
  if (!(v > 0)) return '0';
  return String(Math.max(1, Math.round(v)));
}

function rigOf(e: Entity): RigId | 'none' {
  const r = e.vis.rig;
  return r === 'projectile' ? 'none' : r;
}

function hitSfx(target: Entity): SfxId | null {
  const rig = rigOf(target);
  if (rig === 'none') return null;
  if (rig === 'husk') {
    const n = ((target.data[HIT_COUNT_KEY] as number | undefined) ?? 0) + 1;
    target.data[HIT_COUNT_KEY] = n;
    return n % 2 === 0 ? 'hit_bone' : 'hit_flesh';
  }
  return HIT_SFX[rig] ?? null;
}

function breakPoise(w: WorldLike, target: Entity, source: Entity | null): void {
  const p = target.poise!;
  const isPlayer = target.kind === 'player';
  p.current = 0;
  p.staggeredUntil = w.time + (isPlayer ? STAGGER_DURATION_PLAYER : STAGGER_DURATION_ENEMY);
  startAction(w, target, isPlayer ? STAGGER_PLAYER : STAGGER_ENEMY, { force: true });
  w.emitFx({ type: 'sfx', id: 'stagger', pos: { x: target.pos.x, y: target.pos.y } });
  w.events.emit('staggered', { target, source });
}

// ───────────────────────────── damage ─────────────────────────────

/** Full hit application: computeHit → barrier/life → poise/stagger → knockback → statuses → fx → events → death. Returns null if target can't be hit. */
export function dealDamage(w: WorldLike, source: Entity | null, target: Entity, spec: DamageSpec, dir?: Vec2 | null): DamageResult | null {
  const h = target.health;
  if (!h || !target.alive || target.remove) return null;
  // A target already at 0 life is dying (its death is being processed); further hits are ignored.
  if (h.hp <= 0 && target.kind !== 'dummy') return null;
  if (!hasHitHooks(w, source, target)) return applyHit(w, source, target, spec, dir ?? null, null);
  const ctx = acquireHitCtx(w, source, target, spec, dir ?? null, false);
  try {
    return applyHit(w, source, target, spec, dir ?? null, ctx);
  } finally {
    releaseHitCtx(w, ctx);
  }
}

/** dealDamage's body (`ctx` = the hit's HitCtx, null on the no-hook path). */
function applyHit(w: WorldLike, source: Entity | null, target: Entity, spec: DamageSpec, dir: Vec2 | null, ctx: HitCtx | null): DamageResult {
  const h = target.health!;
  const isDot = spec.tags.includes('dot');
  const result = computeHitDetailed(w, source, target, spec, dir, detail, ctx);
  const blockedAmount = detail.blockedAmount;
  const pos = { x: target.pos.x, y: target.pos.y };

  if (result.evaded) {
    if (!isDot) {
      const hook = evadeHooks.get(w);
      const shown = hook ? hook(w, target, source, spec, dir) : false;
      if (!shown) w.emitFx({ type: 'text', pos, text: 'Evaded', kind: 'info', entityId: target.id });
    }
    return result;
  }

  const now = w.time;
  const total = result.total;
  const hitDir = hitDirection(source, target, dir);

  if (ctx) runAppliedIncomingHooks(w, ctx);

  // ── barrier, then life ──
  let rest = total;
  if (h.barrier > 0 && rest > 0) {
    const absorbed = Math.min(h.barrier, rest);
    h.barrier -= absorbed;
    rest -= absorbed;
  }
  const lifeBefore = h.hp;
  // ── lethal hooks (the Last Martyr's Last Rite): a saved target is left at 1 life ──
  const saved = ctx !== null && lifeBefore - rest <= 0 && target.kind !== 'dummy' && runLethalHooks(w, ctx, result);
  h.hp -= rest;
  if (target.kind === 'dummy' && h.hp < 1) h.hp = Math.min(lifeBefore, 1);
  if (saved && h.hp < 1) h.hp = 1;
  h.lastDamagedAt = now;
  target.data[LAST_COMBAT_KEY] = now;
  if (source) source.data[LAST_COMBAT_KEY] = now;
  target.data[LAST_HIT_DIR_KEY] = hitDir;

  const killed = h.hp <= 0 && target.kind !== 'dummy';
  if (killed) {
    result.killed = true;
    result.overkill = round1(-h.hp);
    target.data[OVERKILL_KEY] = result.overkill;
    h.hp = 0;
  }

  if (!killed && !isDot) {
    const superArmor = !!target.action?.spec.superArmor;
    // ── poise / stagger ──
    const p = target.poise;
    if (p) {
      p.lastHitAt = now;
      const stagger = ctx ? ctx.stagger : spec.stagger;
      if (stagger > 0 && !superArmor && !(p.staggeredUntil > now)) {
        const power = source?.stats ? source.stats.get('staggerPower') : 1;
        p.current -= stagger * power * (result.blocked ? 0.5 : 1);
        if (p.current <= 0) {
          breakPoise(w, target, source);
          result.staggered = true;
        }
      }
    }
    // ── light flinch (animation only; wind-ups are only lost when poise breaks) ──
    if (target.kind === 'enemy' && !target.action && !(p && p.staggeredUntil > now)) setAnim(w, target, 'hit', FLINCH_SECONDS);
    // ── knockback ──
    if (spec.knockback > 0) {
      const mult = source?.stats ? source.stats.get('knockback') : 1;
      const taken = target.stats ? target.stats.get('knockbackTaken') : 1;
      applyKnockback(target, hitDir, spec.knockback * mult * (result.blocked ? 0.5 : 1) * taken);
    }
  }

  // ── statuses ──
  if (!killed && spec.statuses) {
    for (const s of spec.statuses) {
      if (s.chance >= 1 || (s.chance > 0 && w.rng.next() < s.chance)) applyStatus(w, target, source, s.id, s.duration, s.magnitude);
    }
  }
  if (!killed && !isDot && total > 0 && source && source.stats && spec.tags.includes('attack') && !spec.tags.includes('proc')) {
    rollItemStatuses(w, source, target, total);
  }

  if (!isDot) target.vis.hitFlash = HIT_FLASH_SECONDS;

  // ── run statistics ──
  if (source?.player) {
    source.player.stats.damageDealt += total;
    if (!isDot && total > source.player.stats.highestHit) source.player.stats.highestHit = total;
  }
  if (target.player) target.player.stats.damageTaken += total;

  emitHitFeedback(w, source, target, spec, result, isDot, pos, hitDir);

  // ── gameplay events ──
  if (!isDot && source) {
    w.events.emit('hitLanded', { source, target, spec, result });
    if (result.crit) w.events.emit('critHit', { source, target, spec, result });
  }
  w.events.emit('damageTaken', { target, source, spec, result });
  if (result.blocked) w.events.emit('damageBlocked', { target, source, amountBlocked: round1(blockedAmount) });

  // ── attacker sustain (on-hit: never from a proc hit, as on-hit Rage, player/rage.ts) ──
  if (!isDot && (spec.procDepth ?? 0) === 0 && source && source !== target && source.alive && source.stats && source.health) {
    const amount = source.stats.get('lifeOnHit') + (source.stats.get('lifeSteal') + (ctx?.lifeStealBonus ?? 0)) * total;
    if (amount > 0) heal(w, source, amount);
  }

  // ── thorns (defender side, M2) ──
  if (!killed && !isDot && total > 0 && source && source !== target && target.stats && spec.tags.includes('melee')) {
    const thorns = target.stats.get('thorns');
    if (thorns > 0 && source.alive && !source.remove && source.health) dealDamage(w, target, source, thornsSpec(thorns));
  }

  if (killed && target.alive) killEntity(w, target, source, spec);
  // ── commit hooks (after every event of the hit, the death included) ──
  if (ctx) runCommitHooks(w, ctx, result);
  return result;
}

// ───────────────────────────── M2 hit stats (SPEC §3.6) ─────────────────────────────

/** Item status chances of an attacker (SPEC §3.6): stat, status, duration (s) and DoT magnitude per second as a fraction of the hit. */
export const ITEM_STATUS_CHANCES: readonly { stat: 'bleedChance' | 'poisonChance' | 'burnChance'; status: StatusId; duration: number; perSecond: number }[] = [
  { stat: 'bleedChance', status: 'bleed', duration: 3, perSecond: 0.2 },
  { stat: 'poisonChance', status: 'poison', duration: 3, perSecond: 0.1 },
  { stat: 'burnChance', status: 'burn', duration: 3, perSecond: 0.15 },
];

/** Roll the attacker's item status chances on a landed attack hit: world.rng is drawn only for a chance > 0. */
function rollItemStatuses(w: WorldLike, source: Entity, target: Entity, total: number): void {
  const stats = source.stats!;
  for (let i = 0; i < ITEM_STATUS_CHANCES.length; i++) {
    const c = ITEM_STATUS_CHANCES[i];
    const chance = stats.get(c.stat);
    if (!(chance > 0)) continue;
    if (chance >= 1 || w.rng.next() < chance) applyStatus(w, target, source, c.status, c.duration, total * c.perSecond);
  }
}

/** The thorns reflection (SPEC §3.6): physical, unscaled, no crit / stagger / knockback, tag 'proc', depth 1. */
export function thornsSpec(amount: number): DamageSpec {
  return { base: { physical: amount }, tags: ['proc'], canCrit: false, stagger: 0, knockback: 0, unscaled: true, procDepth: 1, abilityId: 'thorns' };
}

function emitHitFeedback(
  w: WorldLike, source: Entity | null, target: Entity, spec: DamageSpec, result: DamageResult, isDot: boolean, pos: Vec2, dir: Vec2,
): void {
  const total = result.total;
  const targetIsPlayer = target.kind === 'player';
  const sourceIsPlayer = !!source && source.kind === 'player';
  const hitstopMs = spec.hitstopMs ?? 0;

  if (total >= 0.05) {
    const kind = isDot ? 'status' : targetIsPlayer ? 'player_damage' : result.crit ? 'crit' : 'damage';
    w.emitFx({ type: 'text', pos, text: formatDamage(total), kind, entityId: target.id });
  } else if (result.blocked && !isDot) {
    w.emitFx({ type: 'text', pos, text: 'Blocked', kind: 'info', entityId: target.id });
  }
  if (isDot) return;

  const heavy = hitstopMs >= HEAVY_HITSTOP_MS || spec.stagger >= 40;
  const fx: FxEvent = {
    type: 'hit', pos, targetId: target.id, sourceId: source ? source.id : null, amount: total,
    damageType: dominantType(result.byType, spec), crit: result.crit, blocked: result.blocked, killed: result.killed, heavy, dir,
  };
  w.emitFx(fx);

  if (targetIsPlayer) w.emitFx({ type: 'sfx', id: 'player_hurt', pos });
  if (result.blocked) w.emitFx({ type: 'sfx', id: 'hit_block', pos });
  else if (!targetIsPlayer) {
    const id = hitSfx(target);
    if (id) w.emitFx({ type: 'sfx', id, pos });
  }
  if (result.crit) w.emitFx({ type: 'sfx', id: 'crit', pos });

  const stop = hitstopMs + (result.crit && sourceIsPlayer ? PLAYER_CRIT_HITSTOP_MS : 0);
  if (stop > 0) w.requestHitstop(stop);
  if (spec.shake) shake(w, spec.shake);

  if (sourceIsPlayer && hitstopMs >= HEAVY_HITSTOP_MS) haptic(w, 'light');
  if (targetIsPlayer && target.health && target.health.max > 0) {
    const frac = total / target.health.max;
    if (frac >= 0.25) haptic(w, 'heavy');
    else if (frac >= 0.1) haptic(w, 'medium');
  }
}

/** Forget `dead` as the player's target (auto or explicit) so the HUD never shows a corpse. */
function clearDeadTarget(w: WorldLike, dead: Entity): void {
  if (dead.player) { dead.player.targetId = null; dead.player.explicitTargetUntil = 0; }
  const st = w.player()?.player;
  if (st && st.targetId === dead.id) { st.targetId = null; st.explicitTargetUntil = 0; }
}

export function killEntity(w: WorldLike, target: Entity, killer: Entity | null, spec: DamageSpec | null): void {
  if (!target.alive) return;
  target.alive = false;
  clearDeadTarget(w, target);
  if (target.health) target.health.hp = Math.min(target.health.hp, 0);
  interruptAction(w, target);
  setAnim(w, target, 'death', 0.9);
  target.removeAt = target.kind === 'player' ? Infinity : w.time + CORPSE_SECONDS;
  const wasBurning = hasStatus(target, 'burn');
  target.statuses.length = 0;
  target.vel.x = 0; target.vel.y = 0;

  // Fling the corpse along the killing blow.
  const stored = target.data[LAST_HIT_DIR_KEY] as Vec2 | undefined;
  const dir = stored ? { x: stored.x, y: stored.y } : fromAngle(target.facing + Math.PI);
  const maxLife = target.health ? target.health.max : 0;
  const overkillAmount = (target.data[OVERKILL_KEY] as number | undefined) ?? 0;
  const overkill = maxLife > 0 && overkillAmount >= 0.5 * maxLife;
  const mass = target.mass > 0 && Number.isFinite(target.mass) ? target.mass : 1;
  const fling = Math.min(14, (3 + 0.5 * (spec?.knockback ?? 0)) * (overkill ? 1.5 : 1)) / Math.max(1, Math.sqrt(mass));
  target.push.x = dir.x * fling;
  target.push.y = dir.y * fling;

  const pos = { x: target.pos.x, y: target.pos.y };
  w.emitFx({ type: 'death', entityId: target.id, pos, rig: rigOf(target), overkill, dir });
  const rig = rigOf(target);
  const sfx = rig === 'none' ? undefined : DEATH_SFX[rig];
  if (sfx) w.emitFx({ type: 'sfx', id: sfx, pos });

  if (killer && killer !== target) {
    if (killer.player && target.kind === 'enemy') killer.player.stats.kills++;
    if (killer.alive && killer.stats && killer.health) {
      const onKill = killer.stats.get('lifeOnKill');
      if (onKill > 0) heal(w, killer, onKill);
    }
  }
  w.events.emit('killed', wasBurning ? { target, killer, spec, wasBurning } : { target, killer, spec });
}

/** Heal up to max life. Returns the amount applied; emits 'heal' fx and a 'healed' event (with overheal). */
export function heal(w: WorldLike, target: Entity, amount: number): number {
  const h = target.health;
  if (!h || !target.alive || target.remove || !(amount > 0)) return 0;
  const applied = Math.max(0, Math.min(amount, h.max - h.hp));
  h.hp += applied;
  if (applied > 0) w.emitFx({ type: 'heal', entityId: target.id, amount: applied });
  w.events.emit('healed', { target, amount: applied, overheal: amount - applied });
  return applied;
}

// ───────────────────────────── resources ─────────────────────────────

/** Spend if affordable (true) — emits 'resourceSpent'. Non-positive amounts always succeed. */
export function spendResource(w: WorldLike, e: Entity, amount: number): boolean {
  if (!(amount > 0)) return true;
  const r = e.resource;
  if (!r || r.current + 1e-9 < amount) return false;
  r.current = Math.max(0, r.current - amount);
  w.events.emit('resourceSpent', { entity: e, amount });
  return true;
}

/** Gain resource (× (1 + resourceGen)), clamped to max; updates lastGainAt; emits 'resourceGained'. */
export function gainResource(w: WorldLike, e: Entity, amount: number): void {
  const r = e.resource;
  if (!r || !(amount > 0)) return;
  const gen = e.stats ? e.stats.get('resourceGen') : 0;
  const before = r.current;
  r.current = Math.min(r.max, r.current + amount * Math.max(0, 1 + gen));
  r.lastGainAt = w.time;
  const gained = r.current - before;
  if (gained <= 0) return;
  w.events.emit('resourceGained', { entity: e, amount: gained });
  if (r.kind === 'rage' && before < r.max && r.current >= r.max) w.emitFx({ type: 'sfx', id: 'rage_full' });
}

// ───────────────────────────── hit queries ─────────────────────────────

/** Living entities hostile to `team` within a cone (origin, facing rad, radius, halfAngle rad). Includes target radius. */
export function queryCone(w: WorldLike, origin: Vec2, facing: number, radius: number, halfAngle: number, team: Team): Entity[] {
  const list = w.queryRadius(origin, radius, team);
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    const dx = e.pos.x - origin.x, dy = e.pos.y - origin.y;
    const d = Math.hypot(dx, dy);
    let inside = d <= e.radius;
    if (!inside) {
      // Angular tolerance: the target's radius subtends asin(r/d) around its centre.
      const tol = Math.asin(Math.min(1, e.radius / d));
      inside = Math.abs(angleDiff(facing, Math.atan2(dy, dx))) <= halfAngle + tol;
    }
    if (inside) list[n++] = e;
  }
  list.length = n;
  return list;
}

/** Would a body of radius `r` at `p` be caught by queryCone(origin, facing, radius, halfAngle)? */
export function bodyInCone(origin: Vec2, facing: number, radius: number, halfAngle: number, p: Vec2, r: number): boolean {
  const dx = p.x - origin.x, dy = p.y - origin.y;
  const d = Math.hypot(dx, dy);
  if (d > radius + r) return false;
  if (d <= r) return true;
  const tol = Math.asin(Math.min(1, r / d));
  return Math.abs(angleDiff(facing, Math.atan2(dy, dx))) <= halfAngle + tol;
}

/** Would a body of radius `r` at `p` be caught by queryCircle(center, radius)? */
export function bodyInCircle(center: Vec2, radius: number, p: Vec2, r: number): boolean {
  const rr = radius + r;
  const dx = p.x - center.x, dy = p.y - center.y;
  return dx * dx + dy * dy <= rr * rr;
}

/** Would a body of radius `r` at `p` be caught by queryLine(from, dir, length, halfWidth)? */
export function bodyInLine(from: Vec2, dir: Vec2, length: number, halfWidth: number, p: Vec2, r: number): boolean {
  const l = Math.hypot(dir.x, dir.y);
  const ux = l > 1e-9 ? dir.x / l : 1, uy = l > 1e-9 ? dir.y / l : 0;
  const len = Math.max(0, length);
  const px = p.x - from.x, py = p.y - from.y;
  let t = px * ux + py * uy;
  t = t < 0 ? 0 : t > len ? len : t;
  const dx = px - ux * t, dy = py - uy * t;
  const reach = halfWidth + r;
  return dx * dx + dy * dy <= reach * reach;
}

export function queryCircle(w: WorldLike, center: Vec2, radius: number, team: Team): Entity[] {
  return w.queryRadius(center, radius, team);
}

const lineMid: Vec2 = { x: 0, y: 0 };

/** Hostiles intersecting a capsule from `from` along unit `dir` for `length` with half-width `halfWidth`. */
export function queryLine(w: WorldLike, from: Vec2, dir: Vec2, length: number, halfWidth: number, team: Team): Entity[] {
  const l = Math.hypot(dir.x, dir.y);
  const ux = l > 1e-9 ? dir.x / l : 1, uy = l > 1e-9 ? dir.y / l : 0;
  const len = Math.max(0, length);
  lineMid.x = from.x + ux * len * 0.5;
  lineMid.y = from.y + uy * len * 0.5;
  const list = w.queryRadius(lineMid, len * 0.5 + halfWidth, team);
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    const px = e.pos.x - from.x, py = e.pos.y - from.y;
    let t = px * ux + py * uy;
    t = t < 0 ? 0 : t > len ? len : t;
    const dx = px - ux * t, dy = py - uy * t;
    const reach = halfWidth + e.radius;
    if (dx * dx + dy * dy <= reach * reach) list[n++] = e;
  }
  list.length = n;
  return list;
}

// ───────────────────────────── vitals ─────────────────────────────

/** Per-step regen/decay: life & resource regen, rage decay out of combat, poise recovery, hit-flash decay. */
export function updateVitals(w: WorldLike, dt: number): void {
  const now = w.time;
  const ents = w.entities;
  for (let i = 0; i < ents.length; i++) {
    const e = ents[i];
    const vis = e.vis;
    if (vis.hitFlash > 0) vis.hitFlash = Math.max(0, vis.hitFlash - dt);
    if (!e.alive || e.remove) continue;

    const h = e.health;
    if (h) {
      const regen = e.stats ? e.stats.get('lifeRegen') : 0;
      if (regen > 0 && h.hp < h.max) h.hp = Math.min(h.max, h.hp + regen * dt);
      else if (regen < 0 && h.hp > 1) h.hp = Math.max(1, h.hp + regen * dt);
      if (h.hp > h.max) h.hp = h.max;
      if (h.barrier > 0) {
        h.barrier -= h.barrier * BARRIER_DECAY_PER_SECOND * dt;
        if (h.barrier < 0.05) h.barrier = 0;
      }
    }

    const r = e.resource;
    if (r) {
      const regen = e.stats ? e.stats.get('resourceRegen') : 0;
      if (regen > 0 && r.current < r.max) r.current = Math.min(r.max, r.current + regen * dt);
      if (r.kind === 'rage' && r.current > 0) {
        const last = (e.data[LAST_COMBAT_KEY] as number | undefined) ?? -Infinity;
        if (now - last >= RAGE_DECAY_DELAY - TIME_EPSILON) r.current = Math.max(0, r.current - RAGE_DECAY_PER_SECOND * dt);
      }
    }

    const p = e.poise;
    if (p) {
      if (p.staggeredUntil > 0) {
        // Ends at the start of the next step if that step's time reaches staggeredUntil.
        if (now + dt >= p.staggeredUntil - TIME_EPSILON) {
          p.staggeredUntil = 0;
          p.current = p.max;
          p.lastHitAt = now;
          if (vis.anim === 'stagger' && !e.action) setAnim(w, e, 'idle');
        }
      } else if (p.current < p.max && now - p.lastHitAt >= POISE_REFILL_DELAY - TIME_EPSILON) {
        p.current = p.max;
      }
    }

    if (vis.anim === 'hit' && !e.action && now >= vis.animStart + vis.animDur - TIME_EPSILON) setAnim(w, e, 'idle');
  }
}
