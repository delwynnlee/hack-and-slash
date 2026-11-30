/**
 * Report v3's Loot section for a session of many worlds (SPEC §9; QA Q9). Owner: stream F.
 *
 * `lootStats(w)` counts ONE world (A's runtime starts every world at zero), and in the chamber presentation every room
 * is a new world, so a report read from the live world alone shows the last room. `LootTotals` folds the counters of
 * every world the session leaves — once per world, before the world is discarded (a swap, the stairs, the gate, the end;
 * a death at the defeat, so nothing of the fall counts) — and the report reads the folded total plus the live world.
 *
 * Every LootStats field is a count or a sum (rolls, rarities, sources, currency, pickups, XP …) or a sample list
 * (`dropToPickupSec`): counts and sums add up key by key (records nested to any depth, keys missing on one side
 * created), sample lists are appended and keep the most recent DROP_SAMPLES_MAX, as one world keeps them.
 */
import { emptyRollReport } from '../../sim/loot/drops';
import { lootStats } from '../../sim/loot/runtime';
import { emptyLootStats, type LootStats } from '../../sim/loot/state';
import type { WorldLike } from '../../sim/types';

/** The drop→pickup samples kept (the most recent), as one world keeps them (sim/loot/pickup.ts). */
export const DROP_SAMPLES_MAX = 256;

type Tree = Record<string, unknown>;

function addTree(into: Tree, from: Readonly<Tree>): void {
  for (const [k, v] of Object.entries(from)) {
    if (typeof v === 'number') into[k] = (typeof into[k] === 'number' ? (into[k] as number) : 0) + v;
    else if (Array.isArray(v)) into[k] = [...(Array.isArray(into[k]) ? (into[k] as unknown[]) : []), ...v];
    else if (v !== null && typeof v === 'object') {
      if (into[k] === null || typeof into[k] !== 'object' || Array.isArray(into[k])) into[k] = {};
      addTree(into[k] as Tree, v as Tree);
    }
  }
}

/** Add `from`'s counters into `into` (in place); the drop→pickup samples keep the most recent DROP_SAMPLES_MAX. */
export function addLootStats(into: LootStats, from: Readonly<LootStats>): void {
  addTree(into as unknown as Tree, from as unknown as Tree);
  if (into.dropToPickupSec.length > DROP_SAMPLES_MAX) into.dropToPickupSec.splice(0, into.dropToPickupSec.length - DROP_SAMPLES_MAX);
}

/** The loot counters of every world a session played: the worlds left (folded once each) and the live one. */
export class LootTotals {
  private readonly total: LootStats = emptyLootStats(emptyRollReport());
  private readonly folded = new WeakSet<WorldLike>();

  /** Fold `w`'s counters into the total (once per world: a second call, or a later change in `w`, adds nothing). */
  fold(w: WorldLike): void {
    if (this.folded.has(w)) return;
    this.folded.add(w);
    const st = lootStats(w);
    if (st) addLootStats(this.total, st);
  }

  /** A fresh LootStats: the folded total plus `live`'s counters (unless `live` was folded already). */
  with(live: WorldLike | null): LootStats {
    const out = emptyLootStats(emptyRollReport());
    addLootStats(out, this.total);
    const st = live && !this.folded.has(live) ? lootStats(live) : null;
    if (st) addLootStats(out, st);
    return out;
  }
}
