/**
 * Ground loot (SPEC §4.2 step 4, §4.8, §4.11). Owner: stream A. No RNG: scatter is a fixed ring.
 *
 *  - Scatter: 12 deterministic ring offsets 0.6–1.4 u around the origin (phase from the source key), snapped to
 *    walkable tiles; else the origin. Items are fully rolled at drop time (the beam shows the rarity at once);
 *    Legendary-class items are veiled. Landing 0.35 s later (FX 'land'); nothing is picked up before it lands.
 *  - Filter (ITEM_DESIGN §9): Commons below `commonBelow` and Magics below `magicBelow` item level are hidden (no
 *    beam, no label, no 'drop' / 'land' FX, not gathered, not walked over, not tappable, not collected at run end;
 *    GameEvent `itemDropped` still fires for telemetry); a max-socket Common is never hidden
 *    (a base whose maximum is 0 has no "max-socket" Commons).
 *  - Cap: ≤ 24 live items per chamber world; beyond it the oldest Common (not queued for gather) becomes a fixed 2 Grave Ash through
 *    `sink.addCurrency('ash', 2)` with FX `currency/convert` (no RNG: the sim has no Forge stream).
 */
import { hashString } from '../../core/rng';
import {
  GROUND_CONVERT_ASH, GROUND_SAVED_PER_FLOOR, GROUND_SAVED_PER_ROOM, LAND_SEC, SCATTER_MAX, SCATTER_MIN, SCATTER_SLOTS,
} from '../../content/loot/rules';
import { baseDef } from '../items/catalog';
import type { ItemInstance } from '../items/types';
import type { Vec2, WorldLike } from '../types';
import { sourceStats } from './state';
import type { LootState } from './state';
import type { Drop, GroundCurrency, GroundItem, GroundSnapshot, LootFilterRule } from './types';

/** True when the filter hides this item (SPEC §4.11). */
export function isFilteredOut(item: ItemInstance, rule: LootFilterRule): boolean {
  if (item.rarity === 'common') {
    if (!(rule.commonBelow > 0) || item.itemLevel >= rule.commonBelow) return false;
    const b = baseDef(item.baseId);
    const max = b ? b.maxSockets[item.baseTier - 1] : 0;
    return !(max > 0 && item.sockets.max >= max);
  }
  if (item.rarity === 'magic') return rule.magicBelow > 0 && item.itemLevel < rule.magicBelow;
  return false;
}

/** The k-th scatter point around `origin` for a source key (walkable, else the origin). */
export function scatterPoint(w: WorldLike, origin: Vec2, key: string, k: number): Vec2 {
  const phase = ((hashString(key) % 360) * Math.PI) / 180;
  for (let n = 0; n < SCATTER_SLOTS; n++) {
    const s = (k + n) % SCATTER_SLOTS;
    const a = phase + (s * 5 * 2 * Math.PI) / SCATTER_SLOTS;
    const r = SCATTER_MIN + ((SCATTER_MAX - SCATTER_MIN) * ((s * 7) % SCATTER_SLOTS)) / (SCATTER_SLOTS - 1);
    const x = origin.x + Math.cos(a) * r, y = origin.y + Math.sin(a) * r;
    if (!w.isSolidAt(x, y)) return { x, y };
  }
  return { x: origin.x, y: origin.y };
}

const live = (g: GroundItem): boolean => g.state !== 'taken';

/** Enforce the ground cap (`st.groundCap`: GROUND_CAP, or GROUND_CAP_FLOOR in a floor world): convert the oldest Commons (state 'ground') while above it. */
function enforceCap(st: LootState): void {
  const w = st.w;
  let count = 0;
  for (const g of st.view.ground) if (live(g)) count++;
  while (count > st.groundCap) {
    // Never a Common queued for gather-on-clear (a held fresh drop is still 'ground'): it would reach the bag as well.
    const i = st.view.ground.findIndex((g) => g.state === 'ground' && g.item.rarity === 'common' && !st.gatherQueue.includes(g));
    if (i < 0) return;
    const g = st.view.ground[i];
    st.view.ground.splice(i, 1);
    st.sink.addCurrency('ash', GROUND_CONVERT_ASH);
    st.stats.converted++;
    st.stats.currencyDropped.ash += GROUND_CONVERT_ASH;
    w.emitFx({ type: 'currency', phase: 'convert', gid: g.gid, id: 'ash', amount: GROUND_CONVERT_ASH, pos: { x: g.pos.x, y: g.pos.y } });
    count--;
  }
}

/** Put rolled drops on the ground around `origin` (SPEC §4.2 step 4). Returns the items placed. */
export function spawnDrops(st: LootState, drops: readonly Drop[], origin: Vec2, roomId: number, key: string, kind: string): GroundItem[] {
  const w = st.w;
  const placed: GroundItem[] = [];
  const ss = sourceStats(st, kind);
  ss.sources++;
  let k = 0;
  for (const d of drops) {
    if (d.kind === 'item') {
      ss.items[d.item.rarity]++;
      if (st.sink.knownUid(d.item.uid)) { st.stats.suppressedDuplicates++; continue; }
      const pos = scatterPoint(w, origin, key, k++);
      const g: GroundItem = {
        gid: st.nextGid++, item: d.item, pos, from: { x: origin.x, y: origin.y }, landAt: w.time + LAND_SEC, roomId,
        hidden: isFilteredOut(d.item, st.filter), state: 'ground',
      };
      if (g.hidden) st.stats.filtered++;
      st.view.ground.push(g);
      st.droppedAt.set(g.gid, w.time);
      placed.push(g);
      // A filtered item has no beam, no label and no drop feedback (SPEC §4.11): no FX; the event still counts it.
      if (!g.hidden) w.emitFx({ type: 'loot', phase: 'drop', gid: g.gid, uid: g.item.uid, rarity: g.item.rarity, veiled: g.item.veiled, pos: { x: pos.x, y: pos.y } });
      w.events.emit('itemDropped', { gid: g.gid, uid: g.item.uid, rarity: g.item.rarity, pos: { x: pos.x, y: pos.y } });
    } else if (d.kind === 'currency') {
      if (d.id === 'ash') ss.ash += d.amount; else if (d.id === 'embers') ss.embers += d.amount; else ss.tears += d.amount;
      st.stats.currencyDropped[d.id] += d.amount;
      const pos = scatterPoint(w, origin, key, k++);
      const c: GroundCurrency = { gid: st.nextGid++, id: d.id, amount: d.amount, pos, from: { x: origin.x, y: origin.y }, landAt: w.time + LAND_SEC, roomId };
      st.view.currency.push(c);
      w.emitFx({ type: 'currency', phase: 'drop', gid: c.gid, id: c.id, amount: c.amount, pos: { x: pos.x, y: pos.y } });
    } else {
      st.sink.addGlyph(d.id); // Inc 4: glyphs go straight to the pouch
    }
  }
  enforceCap(st);
  st.view.version++;
  return placed;
}

/** Restore saved ground items (resume, re-entry of a cleared room): already landed, no drop FX. */
export function restoreGround(st: LootState, snaps: readonly GroundSnapshot[]): void {
  for (const s of snaps) {
    const g: GroundItem = {
      gid: st.nextGid++, item: s.item, pos: { x: s.x, y: s.y }, from: { x: s.x, y: s.y }, landAt: st.w.time, roomId: s.roomId,
      hidden: isFilteredOut(s.item, st.filter), state: 'ground',
    };
    st.view.ground.push(g);
    st.landed.add(g);
  }
  st.view.version++;
}

/** Re-apply the filter to every live item (the Settings steppers changed mid-run). */
export function refilter(st: LootState): void {
  let changed = false;
  for (const g of st.view.ground) {
    const h = isFilteredOut(g.item, st.filter);
    if (h !== g.hidden) { g.hidden = h; changed = true; }
    // Queued for gather-on-clear but now filtered: back on the ground, never gathered (SPEC §4.11) — also when it
    // is shown again later. A held item (still 'ground' through its gather hold) leaves the queue the same way.
    if (h && g.state === 'gathering') g.state = 'ground';
    if (h) { const i = st.gatherQueue.indexOf(g); if (i >= 0) st.gatherQueue.splice(i, 1); }
  }
  if (changed) st.view.version++;
}

const RARITY_RANK: Record<string, number> = { mythic: 5, legendary: 4, set: 3, rare: 2, magic: 1, common: 0 };

/**
 * Live ground items as RunDoc snapshots: Rare+ first, ≤ perRoom per room, ≤ total overall (SPEC §4.8).
 * Items in flight ('gathering') are included at their current position: a run write can be pulled mid-gather, and a
 * crash before the item reaches the bag (and the hero write) would otherwise lose it. If the hero write lands too,
 * reconcileProfile drops the ground copy of a uid the hero holds (meta/reconcile.ts rule 3), so it is never doubled.
 */
export function snapshotGround(st: LootState, perRoom = GROUND_SAVED_PER_ROOM, total = GROUND_SAVED_PER_FLOOR): GroundSnapshot[] {
  const items = st.view.ground.filter((g) => g.state === 'ground' || g.state === 'gathering')
    .sort((a, b) => (RARITY_RANK[b.item.rarity] - RARITY_RANK[a.item.rarity]) || (a.gid - b.gid));
  const perRoomCount = new Map<number, number>();
  const out: GroundSnapshot[] = [];
  for (const g of items) {
    const n = perRoomCount.get(g.roomId) ?? 0;
    if (n >= perRoom || out.length >= total) continue;
    perRoomCount.set(g.roomId, n + 1);
    out.push({ item: g.item, x: g.pos.x, y: g.pos.y, roomId: g.roomId });
  }
  return out;
}
