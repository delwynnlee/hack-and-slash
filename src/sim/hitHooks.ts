/**
 * Hit, cost and ability-parameter hooks: the seams of the Legendary powers (SPEC §3.8, §2.9; M2_PLAN §4.4). OWNER: the
 * A-lead (M2_PLAN §4.5); A1–A3 never edit this file (a new seam is a request to the A-lead).
 *
 * Inc 3 W0 delta (lead). FINAL: every exported signature below, the registry (per-entity lists in a WeakMap, sorted by
 * (order, registration), idempotent handles), `abilityParam` / `setAbilityParam` (fully specified: (base + Σ add) ×
 * Π mul) and `createHookRegistrar`. NOT YET WIRED (the documented W0 "no-op"): nothing in damage.ts, combat.ts,
 * player/slots.ts or the ability files consults the hit / cost hooks or the parameters yet, so registering one changes no
 * hit, cost or ability and the lab stays bit-identical. The A-lead wires them on days 2–3 (lab golden green after each
 * step):
 *  - `computeHitImpl` (damage.ts): outgoing hooks (conversion 100 → more 200 → crit 300) after added damage and BEFORE
 *    the type pools (converted damage scales only as its new type and keeps attack / melee / slam tags), then attacker
 *    scaling, then incoming hooks (reduce 100 → defer 200) before the guard step; `preTotal` is filled before the
 *    incoming hooks; `previewHitTotal` runs them with `preview = true` (Riposte sees Coil and Bastion; nothing changes and
 *    no RNG is drawn — a test pins it).
 *  - `dealDamage` (combat.ts): `lethal` before applying lethal damage (true = survive at 1 life), `commit` after the events.
 *  - cost hooks in `player/slots.ts canAfford / payCost` (and Reaping Gale's drain once the Mantle makes it a cost).
 *  - `abilityParam(e, id, key, base)` reads in reapingGale.ts / earthsplitter.ts / graveCleave.ts.
 * Entities without hooks must keep a fast path of one map lookup per hit (`hitHooksOf` answers an empty list).
 *
 * Purity rules (SPEC §3.8): `outgoing` / `incoming` may read state but must not change it or draw RNG; `commit` and
 * `lethal` never run in a preview. Every power-spawned hit carries the 'proc' tag and `procDepth = depth`
 * (powers/kit.ts `dealPowerDamage`). Module-private per-entity state lives in WeakMaps here, never in `entity.data`.
 */
import type { ProcDef } from './procs';
import { registerProc } from './procs';
import type { AbilityDef, DamageResult, DamageSpec, Entity, GameEvents, WorldLike } from './types';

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
  /** Added to `spec.critBonus` (King's Betrayal). Starts at 0. */
  critBonus: number;
  /** Defender-side multiplier (Bastion, Coil, the Martyrdom deferral). Starts at 1. */
  takenMult: number;
  /** The scaled total before defender mitigation; filled before the incoming hooks run. */
  preTotal: number;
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

/** A hit hook of one owner (SPEC §3.8; FINAL). `id` names it in tests and reports; `order` sorts it (HOOK_ORDER). */
export interface HitHook {
  id: string;
  order: number;
  /** The owner is the hit's SOURCE. Pure: may read state, must not change it or draw RNG. */
  outgoing?(w: WorldLike, owner: Entity, c: HitCtx): void;
  /** The owner is the hit's TARGET. Pure. */
  incoming?(w: WorldLike, owner: Entity, c: HitCtx): void;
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
interface HookList { hit: Entry<HitHook>[]; cost: Entry<CostHook>[]; seq: number }

const EMPTY_HIT: readonly HitHook[] = Object.freeze([]) as readonly HitHook[];
const EMPTY_COST: readonly CostHook[] = Object.freeze([]) as readonly CostHook[];
/** Per world: per owner entity. (A world never shares entities, so the entity key alone would do; the world level keeps
 *  every list collectable with its world.) */
const lists = new WeakMap<WorldLike, WeakMap<Entity, HookList>>();

function listOf(w: WorldLike, owner: Entity, create: boolean): HookList | undefined {
  let byEntity = lists.get(w);
  if (!byEntity) {
    if (!create) return undefined;
    byEntity = new WeakMap();
    lists.set(w, byEntity);
  }
  let l = byEntity.get(owner);
  if (!l && create) { l = { hit: [], cost: [], seq: 0 }; byEntity.set(owner, l); }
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

const onceHandle = (fn: () => void): Handle => {
  let live = true;
  return { remove(): void { if (!live) return; live = false; fn(); } };
};

/** Register a hit hook on `owner` (SPEC §3.8). Sorted by (order, registration). W0: not yet consulted by damage.ts. */
export function addHitHook(w: WorldLike, owner: Entity, h: HitHook): Handle {
  const l = listOf(w, owner, true) as HookList;
  const e: Entry<HitHook> = { hook: h, seq: l.seq++ };
  insertSorted(l.hit, e, (x) => x.order);
  return onceHandle(() => removeEntry(l.hit, e));
}

/** Register a cost hook on `owner` (SPEC §3.8), in registration order. W0: not yet consulted by player/slots.ts. */
export function addCostHook(w: WorldLike, owner: Entity, h: CostHook): Handle {
  const l = listOf(w, owner, true) as HookList;
  const e: Entry<CostHook> = { hook: h, seq: l.seq++ };
  l.cost.push(e);
  return onceHandle(() => removeEntry(l.cost, e));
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
