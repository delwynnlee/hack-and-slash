/**
 * Loot runtime (SPEC §4.2). Owner after W0: stream A.
 *
 * W0 STUB: every function is a no-op (or returns null), so step 6a (`updateLoot`) costs one call and the M1
 * laboratory — which never calls `installLoot` — is unchanged. Signatures are final:
 *
 *  - `installLoot(w, init)`: makes `w` a loot world (per-world WeakMap side table; subscribes `killed` via
 *    `w.events.on`). A world without it is a no-op world (the lab).
 *  - `registerLootSource(e, ref)`: B calls it at spawn for every enemy that may drop (never summons / dummies).
 *    Takes no world: the runtime keeps the registration on the entity's side table and finds it from `w`.
 *  - `dropFrom(w, ref)`: chests, urns, the boss script.
 *  - `updateLoot(w, intent)`: step 6a — the dead-source sweep, then pickup, gather, magnet, landing.
 *  - `lootView(w)` / `lootLedger(w)`: read-only accessors (render, UI) / the shell saves the ledger at safe points.
 */
import type { Entity, InputIntent, WorldLike } from '../types';
import type { DropRef, LootInit, LootLedger, LootView } from './types';

/** Make `w` a loot world (W0 stub: no-op). */
export function installLoot(w: WorldLike, init: LootInit): void {
  void w; void init;
}

/** Register a spawned enemy as a drop source (W0 stub: no-op). */
export function registerLootSource(e: Entity, ref: DropRef): void {
  void e; void ref;
}

/** Roll and scatter the drops of a chest / urn / boss (W0 stub: no-op). */
export function dropFrom(w: WorldLike, ref: DropRef): void {
  void w; void ref;
}

/** Step 6a (sim/step.ts). W0 stub: no-op for every world. */
export function updateLoot(w: WorldLike, intent: InputIntent): void {
  void w; void intent;
}

/** Ground loot (items and currency piles) of a loot world, or null (the lab, and every world in the W0 stub). */
export function lootView(w: WorldLike): LootView | null {
  void w;
  return null;
}

/** The ledger of a loot world (advanced by its rolls), or null (the lab, and every world in the W0 stub). */
export function lootLedger(w: WorldLike): LootLedger | null {
  void w;
  return null;
}
