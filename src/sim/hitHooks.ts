/**
 * Hit, cost and ability-parameter hooks: the seams of the Legendary powers (SPEC §3.8, §2.9; M2_PLAN §4.4). OWNER: the
 * A-lead (M2_PLAN §4.5); A1–A3 never edit this file (a new seam is a request to the A-lead).
 *
 * Inc 3 W0 delta (lead): every exported signature, the registry (per-entity lists in a WeakMap, sorted by (order,
 * registration), idempotent handles), `abilityParam` / `setAbilityParam` ((base + Σ add) × Π mul) and
 * `createHookRegistrar`. Inc 3 A-lead: WIRED into the pipeline (the lab stays bit-identical: an entity without hooks
 * takes the fast path, and every hook-only term is skipped, never multiplied by 1):
 *  - damage.ts `computeHitImpl`: the SOURCE's outgoing hooks (conversion 100 → more 200 → crit 300) run on `c.base` after
 *    added damage (strikeOne writes it into the spec) and BEFORE the type pools, so converted damage scales only as its
 *    new type and keeps the attack / melee / slam tags; then attacker scaling × `c.more`, the crit roll with
 *    `spec.critBonus + c.critBonus`; `c.preTotal` = the scaled total (after the crit); then the TARGET's incoming hooks
 *    (reduce 100 → defer 200) before the guard step; defender mitigation × `c.takenMult`. `previewHitTotal` (Riposte) runs
 *    the same hooks with `preview = true` and never draws RNG (a test pins it).
 *  - combat.ts `dealDamage`: the hit's poise damage is `c.stagger` (starts at `spec.stagger`: outgoing hooks may raise it —
 *    Gravewalker's +40 —, incoming ones may zero it — the Bastion); the TARGET's `lethal` hooks run before a lethal hit is
 *    applied (the first that answers true leaves the target at 1 life); `commit` hooks of the source and then the target
 *    run at the end of `dealDamage`, after every event of the hit (death included). Neither runs for an evaded hit or in a
 *    preview.
 *  - cost hooks: `player/slots.ts canAfford / payCost` (via `resolveCost`, for every ability with a cost) and Reaping
 *    Gale's per-step channel drain (abilities/revenant/reapingGale.ts) resolve the cost through them.
 *  - `abilityParam(e, id, key, base)` is read by reapingGale.ts (`lifeDrainWhenEmpty`, `lifeDrainStopAt`, `radiusGrowth`,
 *    `radiusGrowthMax`, `bleedStacks`), earthsplitter.ts (`length`) and graveCleave.ts (`coefficient`, `stagger`).
 * Entities without hooks keep a fast path of one map lookup per hit (`hasHitHooks`).
 *
 * Purity rules (SPEC §3.8): `outgoing` / `incoming` may read state but must not change it or draw RNG (they also run in
 * `previewHitTotal`); `CostHook.resolve` is pure too (the HUD asks `canAfford` every frame). `commit` and `lethal` never
 * run in a preview. Every power-spawned hit carries the 'proc' tag and `procDepth = depth` (powers/kit.ts
 * `dealPowerDamage`). Recursion guard of the pipeline: a hook's `commit` / `lethal` never re-enters itself (a hit dealt
 * from inside a commit does not run that same commit again), and no commit / lethal runs at a `dealDamage` nesting deeper
 * than `HOOK_MAX_NESTING` (the EventBus depth); procs keep their own guard (procs.ts). Module-private per-entity state
 * lives in WeakMaps here, never in `entity.data`.
 */
import type { ProcDef } from './procs';
import { registerProc } from './procs';
import { DAMAGE_TYPES } from './types';
import type { AbilityDef, DamageResult, DamageSpec, Entity, GameEvents, Vec2, WorldLike } from './types';

/** A registration that can be removed. `remove()` is idempotent. (SPEC §2.9; FINAL.) */
export interface Handle { remove(): void }

/**
 * One hit as the hooks see it (SPEC §3.8; FINAL). ONE reused scratch object per world: valid only during the call.
 * `base` is indexed like DAMAGE_TYPES (sim/types.ts); conversion edits it before attacker scaling.
 */
export interface HitCtx {
  readonly source: Entity | null;
  readonly target: Entity;
  readonly spec: DamageSpec;
  /** `previewHitTotal` (Riposte): hooks must not change state, draw RNG, or arm a cooldown. */
  readonly preview: boolean;
  base: Float64Array;
  /** Extra attacker multiplier (vs Stunned, vs elites, Gravewalker's). Starts at 1. */
  more: number;
  /** Added to attacker lifeSteal for this direct hit only. */
  lifeStealBonus: number;
  /** Added to `spec.critBonus` (King's Betrayal). Starts at 0. */
  critBonus: number;
  /** Defender-side multiplier (Bastion, Coil, the Martyrdom deferral). Starts at 1. */
  takenMult: number;
  /** Requested by an incoming hook. Damage resolution fills amount with the mitigated damage held back. */
  deferral?: { fraction: number; capacity: number; amount: number };
  /** The scaled total before defender mitigation; filled before the incoming hooks run. */
  preTotal: number;
  /**
   * Inc 3 A-lead (additive): the hit's poise damage, starting at `spec.stagger`; outgoing hooks may raise it (Gravewalker's
   * +40), incoming hooks may lower it (the Bastion's "cannot be staggered" sets 0). combat.ts `dealDamage` applies it.
   */
  stagger: number;
  /** Inc 3 A-lead (additive): the hit's direction argument as given to `dealDamage` / `computeHit` (null = none). */
  readonly dir: Vec2 | null;
}

/** Hook order constants (SPEC §3.8; GAME_BALANCE §2 hit-hook order). Lower runs first. */
export const HOOK_ORDER = {
  /** outgoing: damage conversion (Storm-Sworn, Pact, Listening Heart, Pyre-Penitent). */
  conversion: 100,
  /** outgoing: `more` multipliers (Treads, Toll, King's Betrayal vs elites, Martyrdom's next ability). */
  more: 200,
  /** outgoing: crit changes (King's Betrayal from behind). */
  crit: 300,
  /** incoming: reductions (Coil, Bastion). */
  reduce: 100,
  /** incoming: deferral (the Last Martyr's Martyrdom). */
  defer: 200,
} as const;

/** Each conversion acts on the remaining base damage. Fixed slot order makes a loadout identical after re-equip or reload. */
export const CONVERSION_ORDER = {
  weapon: HOOK_ORDER.conversion,
  gloves: HOOK_ORDER.conversion + 1,
  amulet: HOOK_ORDER.conversion + 2,
  ring: HOOK_ORDER.conversion + 3,
} as const;

/** A hit hook of one owner (SPEC §3.8; FINAL). `id` names it in tests and reports; `order` sorts it (HOOK_ORDER). */
export interface HitHook {
  id: string;
  order: number;
  /** The owner is the hit's SOURCE. Pure: may read state, must not change it or draw RNG. */
  outgoing?(w: WorldLike, owner: Entity, c: HitCtx): void;
  /** The owner is the hit's TARGET. Pure. */
  incoming?(w: WorldLike, owner: Entity, c: HitCtx): void;
  /** Reserve defender-side effects for a confirmed hit, before lethal hooks or events can start another hit.
   * Only update this hook’s own state here. Emit effects in commit, after damage has been applied. */
  appliedIncoming?(w: WorldLike, owner: Entity, c: HitCtx): void;
  /** After the hit and its events (either side); never in a preview. */
  commit?(w: WorldLike, owner: Entity, c: HitCtx, r: DamageResult): void;
  /** The owner would die from this hit: true = survive at 1 life (the Last Martyr's Last Rite). Never in a preview. */
  lethal?(w: WorldLike, owner: Entity, c: HitCtx, r: DamageResult): boolean;
}

/** What an ability costs (AbilityDef.costKind). */
export type CostKind = AbilityDef['costKind'];

/**
 * A cost hook (SPEC §3.8; FINAL): `resolve` may rewrite the cost of `def` in place (the Sanguine Pact pays Life at
 * [0.5–0.7] % max life per Rage point; never below 1 life; an unaffordable ability does not start).
 */
export interface CostHook {
  id: string;
  resolve(w: WorldLike, owner: Entity, def: AbilityDef, cost: { kind: CostKind; amount: number }): void;
}

/**
 * Everything one installed power registers, removed together on uninstall (SPEC §2.9; FINAL). `installPowers` gives each
 * equipped named item its own registrar (powers/index.ts `powerInstallCtx`).
 */
export interface HookRegistrar {
  /** `registerProc` (procs.ts) on the owner. Item powers set `icd: 0` and gate on their PowerClock (SPEC §3.8). */
  proc<K extends keyof GameEvents>(def: ProcDef<K>): Handle;
  hit(h: HitHook): Handle;
  cost(h: CostHook): Handle;
  /** `setAbilityParam` on the owner with this registrar's source. */
  param(abilityId: string, key: string, op: { add?: number; mul?: number }): Handle;
  /** Remove every registration made through this registrar (uninstall). Idempotent. */
  removeAll(): void;
}

// ───────────────────────────── registry (FINAL) ─────────────────────────────

interface Entry<T> { hook: T; seq: number }
interface HookList {
  w: WorldLike;
  hit: Entry<HitHook>[]; cost: Entry<CostHook>[]; seq: number;
  /** Copy-on-write run arrays (rebuilt on every add / remove), so a list captured by the pipeline never changes under it. */
  hitRun: readonly HitHook[]; costRun: readonly CostHook[];
}

const EMPTY_HIT: readonly HitHook[] = Object.freeze([]) as readonly HitHook[];
const EMPTY_COST: readonly CostHook[] = Object.freeze([]) as readonly CostHook[];
/** Per world: per owner entity. (A world never shares entities, so the entity key alone would do; the world level keeps
 *  every list collectable with its world.) */
const lists = new WeakMap<WorldLike, WeakMap<Entity, HookList>>();
/** Owner → its cost-hook list (the list carries its world), so `resolveCost` needs no world argument (`canAfford(e, def)`). */
const costLists = new WeakMap<Entity, HookList>();

function listOf(w: WorldLike, owner: Entity, create: boolean): HookList | undefined {
  let byEntity = lists.get(w);
  if (!byEntity) {
    if (!create) return undefined;
    byEntity = new WeakMap();
    lists.set(w, byEntity);
  }
  let l = byEntity.get(owner);
  if (!l && create) { l = { w, hit: [], cost: [], seq: 0, hitRun: EMPTY_HIT, costRun: EMPTY_COST }; byEntity.set(owner, l); }
  return l;
}

function insertSorted<T extends { order?: number }>(arr: Entry<T>[], e: Entry<T>, order: (h: T) => number): void {
  let i = arr.length;
  while (i > 0 && order(arr[i - 1].hook) > order(e.hook)) i--;
  arr.splice(i, 0, e);
}

function removeEntry<T>(arr: Entry<T>[], e: Entry<T>): void {
  const i = arr.indexOf(e);
  if (i >= 0) arr.splice(i, 1);
}

const rebuildHit = (l: HookList): void => { l.hitRun = l.hit.length > 0 ? Object.freeze(l.hit.map((e) => e.hook)) : EMPTY_HIT; };
const rebuildCost = (l: HookList): void => { l.costRun = l.cost.length > 0 ? Object.freeze(l.cost.map((e) => e.hook)) : EMPTY_COST; };

const onceHandle = (fn: () => void): Handle => {
  let live = true;
  return { remove(): void { if (!live) return; live = false; fn(); } };
};

/** Register a hit hook on `owner` (SPEC §3.8). Sorted by (order, registration); live from the next hit. */
export function addHitHook(w: WorldLike, owner: Entity, h: HitHook): Handle {
  const l = listOf(w, owner, true) as HookList;
  const e: Entry<HitHook> = { hook: h, seq: l.seq++ };
  insertSorted(l.hit, e, (x) => x.order);
  rebuildHit(l);
  return onceHandle(() => { removeEntry(l.hit, e); rebuildHit(l); });
}

/** Register a cost hook on `owner` (SPEC §3.8), in registration order; `canAfford` / `payCost` consult it. */
export function addCostHook(w: WorldLike, owner: Entity, h: CostHook): Handle {
  const l = listOf(w, owner, true) as HookList;
  const e: Entry<CostHook> = { hook: h, seq: l.seq++ };
  l.cost.push(e);
  rebuildCost(l);
  costLists.set(owner, l);
  return onceHandle(() => { removeEntry(l.cost, e); rebuildCost(l); });
}

/** The owner's hit hooks in run order (read-only; an empty frozen list when it has none — the fast path). */
export function hitHooksOf(w: WorldLike, owner: Entity): readonly HitHook[] {
  const l = listOf(w, owner, false);
  return l && l.hit.length > 0 ? l.hit.map((e) => e.hook) : EMPTY_HIT;
}

/** The owner's cost hooks in registration order (read-only; empty when none). */
export function costHooksOf(w: WorldLike, owner: Entity): readonly CostHook[] {
  const l = listOf(w, owner, false);
  return l && l.cost.length > 0 ? l.cost.map((e) => e.hook) : EMPTY_COST;
}

// ───────────────────────────── the pipeline (Inc 3 A-lead; used by damage.ts, combat.ts, player/slots.ts) ─────────────────────────────

/**
 * Deepest `dealDamage` nesting at which `commit` / `lethal` hooks still run (the EventBus's own depth, core/events.ts).
 * A deeper hit is still applied; only its commit / lethal hooks are skipped.
 */
export const HOOK_MAX_NESTING = 8;

/** The run list of the owner's hit hooks (a shared frozen empty list when none). Pipeline-internal. */
export function liveHitHooks(w: WorldLike, owner: Entity | null): readonly HitHook[] {
  if (!owner) return EMPTY_HIT;
  const l = lists.get(w)?.get(owner);
  return l ? l.hitRun : EMPTY_HIT;
}

/** True when the hit from `source` to `target` has a hook on either side (else the pipeline's fast path). */
export function hasHitHooks(w: WorldLike, source: Entity | null, target: Entity): boolean {
  const byEntity = lists.get(w);
  if (!byEntity) return false;
  const t = byEntity.get(target);
  if (t && t.hitRun.length > 0) return true;
  if (!source) return false;
  const s = byEntity.get(source);
  return !!s && s.hitRun.length > 0;
}

/** The pipeline's HitCtx (mutable inside; hooks see the HitCtx interface). */
class HitScratch implements HitCtx {
  source: Entity | null = null;
  target!: Entity;
  spec!: DamageSpec;
  preview = false;
  dir: Vec2 | null = null;
  readonly base = new Float64Array(DAMAGE_TYPES.length);
  more = 1;
  lifeStealBonus = 0;
  critBonus = 0;
  takenMult = 1;
  deferral?: HitCtx['deferral'];
  preTotal = 0;
  stagger = 0;
}

interface CtxPool { stack: HitScratch[]; depth: number }
const pools = new WeakMap<WorldLike, CtxPool>();

/**
 * Take the HitCtx of one hit (the world's scratch at the current nesting depth; `releaseHitCtx` gives it back, in LIFO
 * order). `base` is filled from `spec.base` (amounts ≤ 0 or absent read 0), the multipliers reset. Pipeline-internal.
 */
export function acquireHitCtx(w: WorldLike, source: Entity | null, target: Entity, spec: DamageSpec, dir: Vec2 | null, preview: boolean): HitCtx {
  let p = pools.get(w);
  if (!p) { p = { stack: [], depth: 0 }; pools.set(w, p); }
  let c = p.stack[p.depth];
  if (!c) { c = new HitScratch(); p.stack[p.depth] = c; }
  p.depth++;
  c.source = source; c.target = target; c.spec = spec; c.preview = preview; c.dir = dir;
  for (let i = 0; i < DAMAGE_TYPES.length; i++) {
    const raw = spec.base[DAMAGE_TYPES[i]];
    c.base[i] = raw !== undefined && raw > 0 ? raw : 0;
  }
  c.deferral = undefined;
  c.more = 1; c.lifeStealBonus = 0; c.critBonus = 0; c.takenMult = 1; c.preTotal = 0; c.stagger = spec.stagger;
  return c;
}

/** Give back the HitCtx taken last (see `acquireHitCtx`). */
export function releaseHitCtx(w: WorldLike, c: HitCtx): void {
  const p = pools.get(w);
  if (!p || p.depth === 0) return;
  p.depth--;
  const s = c as HitScratch;
  s.source = null; s.dir = null;
}

/** Current `dealDamage` nesting depth of `w` (the number of HitCtx taken and not yet given back). */
export function hitNesting(w: WorldLike): number {
  return pools.get(w)?.depth ?? 0;
}

/** The source's outgoing hooks (owner = the source), in order. Pure by contract. */
export function runOutgoingHooks(w: WorldLike, c: HitCtx): void {
  const src = c.source;
  if (!src) return;
  const hooks = liveHitHooks(w, src);
  for (let i = 0; i < hooks.length; i++) { const h = hooks[i]; if (h.outgoing) h.outgoing(w, src, c); }
}

/** The target's incoming hooks (owner = the target), in order. Pure by contract. */
export function runIncomingHooks(w: WorldLike, c: HitCtx): void {
  const hooks = liveHitHooks(w, c.target);
  for (let i = 0; i < hooks.length; i++) { const h = hooks[i]; if (h.incoming) h.incoming(w, c.target, c); }
}

/** Called only by dealDamage on a confirmed hit, after the calculation and before any gameplay event. */
export function runAppliedIncomingHooks(w: WorldLike, c: HitCtx): void {
  const hooks = liveHitHooks(w, c.target);
  for (const h of hooks) h.appliedIncoming?.(w, c.target, c);
}

/** Hooks whose commit / lethal is running (the re-entrancy guard). */
const running = new WeakSet<HitHook>();

/**
 * The target's lethal hooks (the hit would kill it): true when one of them answers true (the first true wins; the rest
 * are not asked). Never in a preview; skipped beyond HOOK_MAX_NESTING; a hook never re-enters its own `lethal`.
 */
export function runLethalHooks(w: WorldLike, c: HitCtx, r: DamageResult): boolean {
  if (c.preview || hitNesting(w) > HOOK_MAX_NESTING) return false;
  const hooks = liveHitHooks(w, c.target);
  for (let i = 0; i < hooks.length; i++) {
    const h = hooks[i];
    if (!h.lethal || running.has(h)) continue;
    running.add(h);
    let saved = false;
    try { saved = h.lethal(w, c.target, c, r); } finally { running.delete(h); }
    if (saved) return true;
  }
  return false;
}

/** The commit hooks of the source, then of the target (once when they are the same entity). Same guards as lethal. */
export function runCommitHooks(w: WorldLike, c: HitCtx, r: DamageResult): void {
  if (c.preview || hitNesting(w) > HOOK_MAX_NESTING) return;
  const run = (owner: Entity): void => {
    const hooks = liveHitHooks(w, owner);
    for (let i = 0; i < hooks.length; i++) {
      const h = hooks[i];
      if (!h.commit || running.has(h)) continue;
      running.add(h);
      try { h.commit(w, owner, c, r); } finally { running.delete(h); }
    }
  };
  if (c.source) run(c.source);
  if (c.target !== c.source) run(c.target);
}

/**
 * Resolve the cost of `def` for `owner` through its cost hooks, in place (`cost` starts as the ability's own cost after
 * `resourceCostReduction`, abilities/cost.ts). No hooks → unchanged (the lab). Pure: `canAfford` asks it every frame.
 */
export function resolveCost(owner: Entity, def: AbilityDef, cost: { kind: CostKind; amount: number }): void {
  const l = costLists.get(owner);
  if (!l || l.costRun.length === 0) return;
  const hooks = l.costRun;
  for (let i = 0; i < hooks.length; i++) hooks[i].resolve(l.w, owner, def, cost);
}

// ───────────────────────────── ability parameters (FINAL) ─────────────────────────────

interface ParamOp { add: number; mul: number; source: string }
const params = new WeakMap<Entity, Map<string, ParamOp[]>>();
const paramKey = (abilityId: string, key: string): string => `${abilityId}:${key}`;

/**
 * An ability parameter of `e` after every live `setAbilityParam`: (base + Σ add) × Π mul (SPEC §3.8; e.g. Faultline
 * `abilityParam(e, 'earthsplitter', 'length', 8)` → 12). No op registered → exactly `base` (the lab). Pure.
 */
export function abilityParam(e: Entity, abilityId: string, key: string, base: number): number {
  const ops = params.get(e)?.get(paramKey(abilityId, key));
  if (!ops || ops.length === 0) return base;
  let add = 0, mul = 1;
  for (const o of ops) { add += o.add; mul *= o.mul; }
  return (base + add) * mul;
}

/** Add `op` to ability parameter (abilityId, key) of `e` until the handle is removed (`source` names it in tests). */
export function setAbilityParam(e: Entity, abilityId: string, key: string, op: { add?: number; mul?: number }, source: string): Handle {
  let m = params.get(e);
  if (!m) { m = new Map(); params.set(e, m); }
  const k = paramKey(abilityId, key);
  let ops = m.get(k);
  if (!ops) { ops = []; m.set(k, ops); }
  const entry: ParamOp = { add: op.add ?? 0, mul: op.mul ?? 1, source };
  ops.push(entry);
  const list = ops;
  return onceHandle(() => { const i = list.indexOf(entry); if (i >= 0) list.splice(i, 1); });
}

// ───────────────────────────── registrar (FINAL) ─────────────────────────────

/**
 * A registrar for one installed power of `owner`: every proc, hit / cost hook and parameter it adds is removed by
 * `removeAll()` (uninstall: unequip, a world swap, an equip change). `source` labels its parameter ops (convention
 * 'pw:<item uid>', powers/index.ts).
 */
export function createHookRegistrar(w: WorldLike, owner: Entity, source: string): HookRegistrar {
  const handles: Handle[] = [];
  const keep = (h: Handle): Handle => { handles.push(h); return h; };
  return {
    proc: (def) => keep(registerProc(w, owner, def)),
    hit: (h) => keep(addHitHook(w, owner, h)),
    cost: (h) => keep(addCostHook(w, owner, h)),
    param: (abilityId, key, op) => keep(setAbilityParam(owner, abilityId, key, op, source)),
    removeAll(): void {
      while (handles.length > 0) (handles.pop() as Handle).remove();
    },
  };
}
