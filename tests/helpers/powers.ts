/**
 * Power test helpers (Inc 3 W0, lead; tests/helpers/** stay the lead's): a hero world and a counting install context, so
 * A1–A3's `tests/powers/<id>.test.ts` start from the same harness. `powerWorld` = an Ossuary chamber (B's real director)
 * with the hero (starter greatsword) and one foe 1.5 u east of it; `countingCtx` wraps `powerInstallCtx` and counts every
 * registration the power makes (procs, hit / cost hooks, params), forwarding each to the real registrar.
 */
import { powerInstallCtx, type PowerInstallCtx } from '../../src/sim/items/powers';
import type { ItemInstance } from '../../src/sim/items/types';
import type { Entity } from '../../src/sim/types';
import type { World } from '../../src/sim/world';
import { spawnFighter } from './combatHarness';
import { makeChamberWorld } from './dungeonWorld';

export interface PowerWorld { w: World; hero: Entity; foe: Entity }

/** A chamber world with the hero and one 500-life foe 1.5 u east of it. */
export function powerWorld(): PowerWorld {
  const c = makeChamberWorld();
  const hero = c.hero as Entity;
  const foe = spawnFighter(c.w, { pos: { x: hero.pos.x + 1.5, y: hero.pos.y }, life: 500 });
  return { w: c.w, hero, foe };
}

export interface Registrations { procs: number; hits: number; costs: number; params: number }

/** `powerInstallCtx(w, hero, item)` whose registrar counts what the power registers (`counts`). */
export function countingCtx(w: World, hero: Entity, item: ItemInstance): { ctx: PowerInstallCtx; counts: Registrations } {
  const base = powerInstallCtx(w, hero, item);
  const counts: Registrations = { procs: 0, hits: 0, costs: 0, params: 0 };
  const ctx: PowerInstallCtx = {
    ...base,
    hooks: {
      proc: (def) => { counts.procs++; return base.hooks.proc(def); },
      hit: (h) => { counts.hits++; return base.hooks.hit(h); },
      cost: (h) => { counts.costs++; return base.hooks.cost(h); },
      param: (a, k, op) => { counts.params++; return base.hooks.param(a, k, op); },
      removeAll: () => base.hooks.removeAll(),
    },
  };
  return { ctx, counts };
}
