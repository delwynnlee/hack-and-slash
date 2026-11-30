/**
 * Floor-level ground snapshots (SPEC §4.8 "≤ 16 per room, Rare+ first, ≤ 40 per floor", §8.2 RunDoc.ground). Owner:
 * stream A. Inc 2 W0 (lead): FINAL pure helpers — the floor-level twin of `snapshotGround` (one world), so F (chamber
 * swaps, the stairs "Leave it?") and C (the RunDoc checkpoint, `recordRoom`) share one rule.
 *
 * PURE: imports only content constants and type files, so `src/meta` may import it (tests/arch-boundaries.test.ts lists
 * it beside sim/loot/ledger.ts; ARCHITECTURE.md "M2 import rules"). Positions are whatever frame the caller stores
 * (RunDoc.ground is FLOOR-frame, sim/dungeon/types.ts header). Never draws RNG.
 */
import { GROUND_SAVED_PER_FLOOR, GROUND_SAVED_PER_ROOM } from '../../content/loot/rules';
import type { Rarity } from '../types';
import type { GroundSnapshot } from './types';

const RANK: Readonly<Record<Rarity, number>> = { common: 0, magic: 1, rare: 2, set: 3, legendary: 4, mythic: 5 };

/** Rare or better (the "Leave it?" and floor-map dot rule, SPEC §4.8, §7.2). */
export function isRarePlus(r: Rarity): boolean {
  return RANK[r] >= RANK.rare;
}

/** How many Rare+ items a snapshot list holds. */
export function rarePlusCount(snaps: readonly GroundSnapshot[]): number {
  let n = 0;
  for (const s of snaps) if (isRarePlus(s.item.rarity)) n++;
  return n;
}

/** The snapshots of one room (a fresh array, saved order kept). */
export function groundOfRoom(floor: readonly GroundSnapshot[], roomId: number): GroundSnapshot[] {
  return floor.filter((s) => s.roomId === roomId);
}

/**
 * The floor's ground after room `roomId` was left or checkpointed: the floor list without that room's old entries,
 * plus `room` (the current world's snapshots, each keeping its own `roomId`), capped to ≤ `perRoom` per room and
 * ≤ `total` per floor, Rare+ first (rarity rank descending; otherwise stable: other rooms in their saved order, then
 * the new ones). Dropped items are lost with the floor, as SPEC §4.8 says for anything beyond the caps. A floor-view
 * world holds the whole floor's ground: pass `floor = []` (and any `roomId`) — C's `recordRoom` does so when
 * `RoomProgress.presentation` is 'floor'.
 */
export function mergeFloorGround(
  floor: readonly GroundSnapshot[], roomId: number, room: readonly GroundSnapshot[],
  perRoom = GROUND_SAVED_PER_ROOM, total = GROUND_SAVED_PER_FLOOR,
): GroundSnapshot[] {
  const all = [...floor.filter((s) => s.roomId !== roomId), ...room];
  const sorted = all.map((s, i) => ({ s, i })).sort((a, b) => (RANK[b.s.item.rarity] - RANK[a.s.item.rarity]) || (a.i - b.i));
  const perRoomCount = new Map<number, number>();
  const out: GroundSnapshot[] = [];
  for (const { s } of sorted) {
    const n = perRoomCount.get(s.roomId) ?? 0;
    if (n >= perRoom || out.length >= total) continue;
    perRoomCount.set(s.roomId, n + 1);
    out.push(s);
  }
  return out;
}
