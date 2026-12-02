/**
 * Shared helpers of the named-item powers (SPEC §3.8 "powers/kit.ts"). OWNER: the A-lead (M2_PLAN §4.5); A1–A3 import
 * it and never edit it (a new helper is a request to the A-lead).
 *
 * Inc 3 W0 delta (lead): FINAL signatures. Bodies: `PerTargetCooldown`, `dealPowerDamage`, `fortify`, `addBarrier`,
 * `isBehind` and `weaponAverage` are implemented as SPEC §3.8 states them (small, deterministic, no RNG of their own —
 * `dealPowerDamage` goes through combat's `dealDamage`, which rolls crit / block on world.rng as every hit does).
 * Nothing here is called by the lab.
 *
 * Inc 3 A-lead (replaces the W0 stub of `tempMore`, adds two helpers):
 *  - `tempMore(w, e, value, seconds, source)`: × (1 + value) on `e`'s DIRECT hits (scaled, not 'dot', not 'proc') until
 *    `w.time + seconds` or the handle's removal — one outgoing hook (order HOOK_ORDER.more, id 'kit.tempMore') per entity,
 *    registered while any entry lives; expired entries are ignored at once and dropped by the hook's commit (no per-step
 *    tick). Several entries multiply. Pass `powerSource(ctx.uid)` as `source`: uninstalling the power removes its entries.
 *  - `addPowerModifier(ctx, stat, kind, value)`: a conditional / temporary stat modifier of a power (the Bastion's
 *    blockChance while ready, the Treads' moveSpeed): source `pw:<uid>#<n>`, removed by its handle or when the power is
 *    uninstalled; a player owner's derived pools are refreshed (sim/hero/derive.ts). A power's STATIC stats are item data
 *    (`PowerSpec.stats`, applied by `itemModifiers`), never added here.
 *  - `after(ctx, seconds, fn)` / `every(ctx, seconds, fn)`: a power's sim-time timers (sim/fields.ts `addSimTimer`, run in
 *    step 6), source `pw:<uid>`, cancelled by their handle or when the power is uninstalled.
 *  - `clearPowerState(owner, uid, w?)`: what `installPowers` runs on uninstall (the power's temp-mores, modifiers and, with
 *    `w`, timers).
 */
import { angleDiff } from '../../../core/math';
import { dealDamage } from '../../combat';
import { refreshDerived } from '../../hero/derive';
import { applyStatus } from '../../status';
import { REGISTRY } from '../../loot/state';
import { createPowerClock, powerKey, type PowerClock } from './clock';
import type { DamageResult, DamageSpec, DamageType, Entity, EntityId, ModifierKind, StatId, Tag, Vec2, WorldLike } from '../../types';
import { HOOK_ORDER, addHitHook } from '../../hitHooks';
import type { Handle } from '../../hitHooks';
import { addSimTimer, clearFields, clearSimTimers } from '../../fields';
import type { PowerInstallCtx } from './index';

/** Prune dead targets from a PerTargetCooldown once it holds more than this many. */
const PRUNE_AT = 32;
const EPS = 1e-6;

/**
 * Per-target cooldowns of one power (Toll's 6 s Stun per enemy, Ninefold's 1 s consume): readyAt by target id. Dead or
 * removed targets are pruned lazily (SPEC "pruned on 'killed'": a kill never needs an event here, so a kill by a proc
 * hit, which a depth-guarded proc would miss, still frees its entry).
 */
export class PerTargetCooldown {
  private readonly at = new Map<EntityId, { readyAt: number; target: Entity }>();

  /** True when `target` was never armed or its cooldown has run out at `now`. */
  ready(target: Entity, now: number): boolean {
    const e = this.at.get(target.id);
    return !e || now >= e.readyAt - EPS;
  }

  /** Start `target`'s cooldown: ready again at `now + seconds`. */
  arm(target: Entity, now: number, seconds: number): void {
    this.at.set(target.id, { readyAt: now + Math.max(0, seconds), target });
    if (this.at.size > PRUNE_AT) this.prune();
  }

  /** Drop the entries of dead or removed targets. */
  prune(): void {
    for (const [id, e] of this.at) if (!e.target.alive || e.target.remove) this.at.delete(id);
  }

  clear(): void { this.at.clear(); }

  get size(): number { return this.at.size; }
}

/** Unregistered foes have no identity beyond this world. Their clocks disappear with the entity. */
const transientCooldowns = new WeakMap<Entity, PowerClock>();

/** A registered spawn keeps its target-specific cooldown through re-equip, room rebuilds and resume. */
export function targetCooldown(ctx: PowerInstallCtx, name: string): Pick<PerTargetCooldown, 'ready' | 'arm'> {
  const key = powerKey(ctx.uid, name);
  const spawnKey = (target: Entity): string | undefined => {
    // The Vigil has a delayed loot burst, so it carries its key without registering for on-kill loot.
    const source = REGISTRY.get(target)?.key ?? target.data['dungeon.vigilKey'];
    return typeof source === 'string' ? key + ':' + source : undefined;
  };
  return {
    ready(target, now) {
      const id = spawnKey(target);
      return id === undefined ? transientCooldowns.get(target)?.ready(key, now) ?? true : ctx.clock.ready(id, now);
    },
    arm(target, now, seconds) {
      const id = spawnKey(target);
      if (id !== undefined) { ctx.clock.arm(id, now, seconds); return; }
      let local = transientCooldowns.get(target);
      if (!local) { local = createPowerClock(); transientCooldowns.set(target, local); }
      local.arm(key, now, seconds);
    },
  };
}

/** Optional parts of a power hit's DamageSpec (defaults: no crit, no stagger, no knockback, scaled). */
export type PowerHitOpts = Partial<Pick<DamageSpec, 'canCrit' | 'critBonus' | 'stagger' | 'knockback' | 'statuses' | 'unscaled' | 'fromStatus' | 'abilityId' | 'ignoreGuard' | 'hitstopMs'>>;

/**
 * A power-spawned hit (SPEC §3.8 "Recursion"): ALWAYS carries the 'proc' tag and `procDepth = depth` (the `depth` a proc
 * effect receives), so the proc depth guard and the hooks see it as a power hit; `tags` must never include the power's
 * own trigger tag. Goes through combat's `dealDamage` (events, i-frames, the hooks once wired). Returns its result
 * (null when nothing was applied).
 */
export function dealPowerDamage(
  w: WorldLike, owner: Entity, target: Entity, base: Partial<Record<DamageType, number>>, tags: readonly Tag[], depth: number,
  opts: PowerHitOpts = {}, dir: Vec2 | null = null,
): DamageResult | null {
  const t: Tag[] = tags.includes('proc') ? [...tags] : [...tags, 'proc'];
  const spec: DamageSpec = {
    base, tags: t, canCrit: opts.canCrit ?? false, stagger: opts.stagger ?? 0, knockback: opts.knockback ?? 0, procDepth: Math.max(1, depth),
  };
  if (opts.critBonus !== undefined) spec.critBonus = opts.critBonus;
  if (opts.statuses) spec.statuses = opts.statuses;
  if (opts.unscaled) spec.unscaled = true;
  if (opts.fromStatus) spec.fromStatus = opts.fromStatus;
  if (opts.abilityId) spec.abilityId = opts.abilityId;
  if (opts.ignoreGuard) spec.ignoreGuard = true;
  if (opts.hitstopMs !== undefined) spec.hitstopMs = opts.hitstopMs;
  return dealDamage(w, owner, target, spec, dir);
}

interface TempMoreEntry { value: number; until: number; source: string }
interface TempMoreState { list: TempMoreEntry[]; hook: Handle | null }
const tempMores = new WeakMap<Entity, TempMoreState>();

function dropTempMore(e: Entity, st: TempMoreState, keep: (x: TempMoreEntry) => boolean): void {
  st.list = st.list.filter(keep);
  if (st.list.length === 0 && st.hook) { st.hook.remove(); st.hook = null; tempMores.delete(e); }
}

/**
 * A temporary `more` damage multiplier on `e` (× (1 + `value`)) for `seconds`, named `source` (see the module doc: direct
 * hits only; ends at `w.time + seconds` or on the handle's removal, whichever comes first).
 */
export function tempMore(w: WorldLike, e: Entity, value: number, seconds: number, source: string): Handle {
  if (!(seconds > 0) || !Number.isFinite(value) || value === 0) return { remove(): void { /* nothing armed */ } };
  let st = tempMores.get(e);
  if (!st) { st = { list: [], hook: null }; tempMores.set(e, st); }
  const entry: TempMoreEntry = { value, until: w.time + seconds, source };
  st.list.push(entry);
  if (!st.hook) {
    const state = st;
    st.hook = addHitHook(w, e, {
      id: 'kit.tempMore', order: HOOK_ORDER.more,
      outgoing(ww, _owner, c): void {
        const spec = c.spec;
        if (spec.unscaled || spec.tags.includes('dot') || spec.tags.includes('proc')) return;
        for (const x of state.list) if (ww.time < x.until - 1e-9) c.more *= 1 + x.value;
      },
      commit(ww, owner): void {
        if (state.list.some((x) => ww.time >= x.until - 1e-9)) dropTempMore(owner, state, (x) => ww.time < x.until - 1e-9);
      },
    });
  }
  const state = st;
  let live = true;
  return {
    remove(): void {
      if (!live) return;
      live = false;
      dropTempMore(e, state, (x) => x !== entry);
    },
  };
}

/** The live temp-more multiplier of `e` at `w.time` (Π (1 + value) over unexpired entries; 1 without any). Tests, HUD. */
export function tempMoreOf(w: WorldLike, e: Entity): number {
  const st = tempMores.get(e);
  let m = 1;
  if (st) for (const x of st.list) if (w.time < x.until - 1e-9) m *= 1 + x.value;
  return m;
}

/** Per owner, per power uid: the modifier sources a power added through `addPowerModifier`. */
const powerMods = new WeakMap<Entity, Map<string, Set<string>>>();
let modSeq = 0;

/**
 * A conditional / temporary stat modifier of the power installed through `ctx` (see the module doc). Returns its handle
 * (idempotent removal).
 */
export function addPowerModifier(ctx: Pick<PowerInstallCtx, 'owner' | 'uid'>, stat: StatId, kind: ModifierKind, value: number): Handle {
  const e = ctx.owner;
  const stats = e.stats;
  if (!stats || !Number.isFinite(value)) return { remove(): void { /* nothing added */ } };
  const source = `pw:${ctx.uid}#${++modSeq}`;
  stats.addModifier({ stat, kind, value, source });
  let byUid = powerMods.get(e);
  if (!byUid) { byUid = new Map(); powerMods.set(e, byUid); }
  let set = byUid.get(ctx.uid);
  if (!set) { set = new Set(); byUid.set(ctx.uid, set); }
  set.add(source);
  if (e.player) refreshDerived(e);
  const mine = set;
  let live = true;
  return {
    remove(): void {
      if (!live) return;
      live = false;
      mine.delete(source);
      stats.removeBySource(source);
      if (e.player) refreshDerived(e);
    },
  };
}

/** Run `fn` once, `seconds` of sim time from now (a power's timer; see the module doc). */
export function after(ctx: Pick<PowerInstallCtx, 'w' | 'uid'>, seconds: number, fn: (w: WorldLike) => void): Handle {
  return addSimTimer(ctx.w, seconds, fn, { source: `pw:${ctx.uid}` });
}

/** Run `fn` every `seconds` of sim time, the first time `seconds` from now (a power's ticker; see the module doc). */
export function every(ctx: Pick<PowerInstallCtx, 'w' | 'uid'>, seconds: number, fn: (w: WorldLike) => void): Handle {
  return addSimTimer(ctx.w, seconds, fn, { source: `pw:${ctx.uid}`, every: Math.max(1e-3, seconds) });
}

/**
 * Remove everything power `uid` left on `owner` outside its registrar: its temp-mores, its modifiers and (given the world)
 * its timers (uninstall).
 */
export function clearPowerState(owner: Entity, uid: string, w?: WorldLike): void {
  const src = `pw:${uid}`;
  if (w) {
    clearSimTimers(w, src);
    clearFields(w, src);
  }
  const st = tempMores.get(owner);
  if (st) dropTempMore(owner, st, (x) => x.source !== src);
  const set = powerMods.get(owner)?.get(uid);
  if (set && set.size > 0 && owner.stats) {
    for (const s of set) owner.stats.removeBySource(s);
    set.clear();
    if (owner.player) refreshDerived(owner);
  }
  powerMods.get(owner)?.delete(uid);
}

/** Fortify `e` for `seconds` (the 'fortify' status: −magnitude damage taken; default 0.2, status.ts). */
export function fortify(w: WorldLike, e: Entity, seconds: number, magnitude = 0): void {
  applyStatus(w, e, e, 'fortify', seconds, magnitude);
}

/** Add `amount` Barrier to `e` (normal decay, combat.ts BARRIER_DECAY_PER_SECOND). Returns the barrier added (≥ 0). */
export function addBarrier(w: WorldLike, e: Entity, amount: number): number {
  void w;
  if (!e.health || !(amount > 0)) return 0;
  e.health.barrier += amount;
  return amount;
}

/** Front half-angle of "behind" (King's Betrayal: outside the target's front 120°, i.e. ±60°). */
export const BEHIND_FRONT_HALF_ANGLE = Math.PI / 3;

/** True when `attacker` stands outside `target`'s front ±`frontHalfAngle` (from the target's facing). */
export function isBehind(attacker: Entity, target: Entity, frontHalfAngle = BEHIND_FRONT_HALF_ANGLE): boolean {
  const dx = attacker.pos.x - target.pos.x, dy = attacker.pos.y - target.pos.y;
  if (Math.hypot(dx, dy) < 1e-9) return false;
  return Math.abs(angleDiff(target.facing, Math.atan2(dy, dx))) > frontHalfAngle;
}

/** The hero's weapon average ((weaponMin + weaponMax) / 2 from its stat sheet; 0 without one). */
export function weaponAverage(e: Entity): number {
  const s = e.stats;
  return s ? (s.get('weaponMin') + s.get('weaponMax')) / 2 : 0;
}
