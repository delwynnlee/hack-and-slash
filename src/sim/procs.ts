/**
 * Procs: data-driven triggers on GameEvents, the foundation for item powers and passives.
 *
 * Resolution for each event, in order:
 *   1. participant — the owner must be the relevant participant of the event (source of a hit,
 *      target of damageTaken, killer of killed …) unless `participant: 'any'`;
 *   2. depth guard — events whose DamageSpec.procDepth ≥ maxDepth (default 1) are ignored
 *      (events without a spec count as depth 0); a registration never re-enters itself;
 *   3. per-step safety budget — at most PROC_BUDGET_PER_STEP firings per world.time value;
 *   4. internal cooldown (icd) → condition → chance roll (world.rng) → effect(…, depth + 1).
 * The ICD and condition are checked before the roll, so rng is only consumed by events that could
 * actually fire; the firing probability is identical to rolling first.
 *
 * Effects that deal damage must put the `depth` they receive into their DamageSpec.procDepth.
 */
import type { DamageSpec, Entity, GameEvents, WorldLike } from './types';

/** Hard cap on proc firings per simulation step (per world.time value), across all procs. */
export const PROC_BUDGET_PER_STEP = 64;
/** Tolerance for accumulated floating-point error in world.time when checking cooldowns. */
const ICD_EPSILON = 1e-6;

/**
 * Data-driven trigger ("proc") definition — the foundation for item powers and passives.
 * A proc fires when the chance roll succeeds, its internal cooldown (icd) has elapsed and its
 * condition holds (see the module doc for evaluation order). It never fires for an event whose
 * DamageSpec.procDepth >= maxDepth (default 1), preventing proc→proc loops.
 */
export interface ProcDef<K extends keyof GameEvents = keyof GameEvents> {
  id: string;
  event: K;
  chance?: number;
  /** Internal cooldown in seconds. */
  icd?: number;
  maxDepth?: number;
  /**
   * 'auto' (default): fire only when the owner is the event's relevant participant (see
   * PARTICIPANT). 'any': fire for every event of this type (e.g. "when any enemy dies nearby").
   */
  participant?: 'auto' | 'any';
  /** Fires only when the owner is the relevant participant (source for hits, target for damageTaken …). */
  condition?: (w: WorldLike, owner: Entity, ev: GameEvents[K]) => boolean;
  effect: (w: WorldLike, owner: Entity, ev: GameEvents[K], depth: number) => void;
}
export interface ProcHandle { remove(): void }

/** Who "owns" each event for participant filtering. */
const PARTICIPANT: { [K in keyof GameEvents]: (ev: GameEvents[K]) => Entity | null } = {
  fissureOpened: (ev) => ev.source,
  attackStarted: (ev) => ev.source,
  hitLanded: (ev) => ev.source,
  critHit: (ev) => ev.source,
  damageTaken: (ev) => ev.target,
  damageBlocked: (ev) => ev.target,
  killed: (ev) => ev.killer,
  staggered: (ev) => ev.source,
  resourceSpent: (ev) => ev.entity,
  resourceGained: (ev) => ev.entity,
  abilityCast: (ev) => ev.caster,
  statusApplied: (ev) => ev.source,
  cooldownCompleted: (ev) => ev.entity,
  dodged: (ev) => ev.entity,
  healed: (ev) => ev.target,
  // M2 (SPEC §2.3). `null` = no participant: only `participant: 'any'` procs see these events.
  strikeResolved: (ev) => ev.source,
  potionDrunk: (ev) => ev.entity,
  xpGained: (ev) => ev.entity,
  levelUp: (ev) => ev.entity,
  itemDropped: () => null,
  itemPickedUp: (ev) => ev.entity,
  roomEntered: (ev) => ev.entity,
  roomCleared: () => null,
  interacted: (ev) => ev.entity,
  // Inc 3 W0 (SPEC §2.3): the boss owns its phase changes.
  bossPhase: (ev) => ev.boss,
};

interface Budget { time: number; count: number }
const budgets = new WeakMap<WorldLike, Budget>();

function budgetFor(w: WorldLike): Budget {
  let b = budgets.get(w);
  if (!b) { b = { time: NaN, count: 0 }; budgets.set(w, b); }
  if (b.time !== w.time) { b.time = w.time; b.count = 0; }
  return b;
}

/** Proc firings already spent in the current step (for diagnostics and tests). */
export function procFiringsThisStep(w: WorldLike): number {
  return budgetFor(w).count;
}

function eventDepth(ev: unknown): number {
  const spec = (ev as { spec?: DamageSpec | null }).spec;
  return spec && typeof spec.procDepth === 'number' ? spec.procDepth : 0;
}

/** Register a proc owned by `owner`. Returns a handle to unregister (e.g. on unequip). */
export function registerProc<K extends keyof GameEvents>(w: WorldLike, owner: Entity, def: ProcDef<K>): ProcHandle {
  const maxDepth = def.maxDepth ?? 1;
  const icd = def.icd ?? 0;
  const chance = def.chance ?? 1;
  const participant = PARTICIPANT[def.event] as (ev: GameEvents[K]) => Entity | null;
  let readyAt = -Infinity;
  let firing = false;
  let active = true;

  const handler = (ev: GameEvents[K]): void => {
    if (!active || firing || owner.remove) return;
    if (def.participant !== 'any' && participant(ev) !== owner) return;
    const depth = eventDepth(ev);
    if (depth >= maxDepth) return;
    const budget = budgetFor(w);
    if (budget.count >= PROC_BUDGET_PER_STEP) return;
    if (w.time < readyAt - ICD_EPSILON) return;
    if (def.condition && !def.condition(w, owner, ev)) return;
    if (chance < 1 && !(chance > 0 && w.rng.next() < chance)) return;

    budget.count++;
    readyAt = w.time + icd;
    firing = true;
    try {
      def.effect(w, owner, ev, depth + 1);
    } finally {
      firing = false;
    }
  };

  const off = w.events.on(def.event, handler);
  return {
    remove(): void {
      if (!active) return;
      active = false;
      off();
    },
  };
}
