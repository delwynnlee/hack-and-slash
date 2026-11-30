/**
 * Per-world loot state (side table) shared by runtime.ts, ground.ts and pickup.ts. Owner: stream A.
 * A world without an entry is a no-op world (the M1 laboratory never calls installLoot).
 */
import type { CurrencyId, Rarity } from '../items/types';
import type { Entity, WorldLike } from '../types';
import type { RollReport } from './drops';
import type { DropRef, GroundCurrency, GroundItem, LootContext, LootFilterRule, LootLedger, LootSink, LootView } from './types';

/** Counters for report v3's Loot section (SPEC §9), read through `lootStats(w)`. */
export interface LootStats {
  /** Item rolls, rarities, anchors, pity, debug forces (rollDrops' report). */
  roll: RollReport;
  /** Per source kind: sources rolled, items by rarity, currency dropped. */
  bySource: Record<string, { sources: number; items: Record<Rarity, number>; ash: number; embers: number; tears: number }>;
  /** Currency dropped on the ground (and converted by the ground cap). */
  currencyDropped: Record<CurrencyId, number>;
  /** Items whose uid the sink already knew (expected 0). */
  suppressedDuplicates: number;
  /** Sources whose key was already in ledger.rolledKeys (re-killed / resumed: no drop, no XP). */
  skippedKeys: number;
  /** Commons turned into Grave Ash by the ground cap. */
  converted: number;
  /** Items hidden by the loot filter when they dropped. */
  filtered: number;
  /** Pickups refused because the bag was full. */
  bagFull: number;
  pickups: { walk: number; gather: number; tap: number; nearest: number; runEnd: number };
  reveals: number;
  /** Seconds from drop to pickup (most recent 256). */
  dropToPickupSec: number[];
  /** XP granted by kills (sum of the amounts passed to grantXp). */
  xp: number;
}

export interface LootState {
  w: WorldLike;
  ledger: LootLedger;
  ctx: LootContext;
  sink: LootSink;
  filter: LootFilterRule;
  gather: boolean;
  autoPickup: boolean;
  /** Live ground items before the cap converts the oldest Common (LootInit.groundCap, default GROUND_CAP). */
  groundCap: number;
  /** ?forceDrop rarity for the next rolled source, then cleared. */
  debugForce: Rarity | undefined;
  /** Registered, not yet rolled sources of this world. */
  sources: Set<Entity>;
  rolled: WeakSet<Entity>;
  /** The view render / UI read (`ground` and `currency` hold live entries only). */
  view: { ground: GroundItem[]; currency: GroundCurrency[]; version: number } & LootView;
  nextGid: number;
  landed: WeakSet<GroundItem | GroundCurrency>;
  /** Drop time per gid (drop→pickup timing). */
  droppedAt: Map<number, number>;
  gatherPending: number[];
  gatherQueue: GroundItem[];
  gatherStep: number;
  lastBagFullAt: number;
  /** Items refused while the bag stays full (each counts once in `stats.bagFull`; cleared once a cell frees). */
  bagFullRefused: Set<GroundItem>;
  stats: LootStats;
  unsubscribe: (() => void)[];
}

export const WORLDS = new WeakMap<WorldLike, LootState>();
/** Registrations (B calls registerLootSource at spawn, before the entity's world is known to the runtime). */
export const REGISTRY = new WeakMap<Entity, DropRef>();

const zeroRarity = (): Record<Rarity, number> => ({ common: 0, magic: 0, rare: 0, legendary: 0, set: 0, mythic: 0 });

export function emptyLootStats(roll: RollReport): LootStats {
  return {
    roll, bySource: {}, currencyDropped: { ash: 0, embers: 0, tears: 0 }, suppressedDuplicates: 0, skippedKeys: 0,
    converted: 0, filtered: 0, bagFull: 0, pickups: { walk: 0, gather: 0, tap: 0, nearest: 0, runEnd: 0 }, reveals: 0,
    dropToPickupSec: [], xp: 0,
  };
}

export function sourceStats(st: LootState, kind: string): LootStats['bySource'][string] {
  let s = st.stats.bySource[kind];
  if (!s) { s = { sources: 0, items: zeroRarity(), ash: 0, embers: 0, tears: 0 }; st.stats.bySource[kind] = s; }
  return s;
}

/** The hero's current room (chamber worlds: the room of the world; courtyard: 0). */
export function currentRoom(w: WorldLike): number {
  return w.director.dungeon?.roomId ?? 0;
}

/** An encounter is active (sealed room / courtyard pack): only items ≤ 3 u away are tappable. */
export function encounterActive(w: WorldLike): boolean {
  return w.director.mode === 'dungeon' && (w.director.phase === 'fighting' || !!w.director.dungeon?.sealed);
}
