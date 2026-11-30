/**
 * Pickup routes (SPEC §4.10; touch-first, no precision taps). Owner: stream A. Runs inside step 6a.
 *
 * | Route | Rule |
 * |---|---|
 * | Walk-over (`autoPickup`) | landed, not hidden, within 0.9 u of the hero's centre |
 * | Gather on clear (`lootGather`) | on `roomCleared` every visible, non-veiled item of that room is queued and transferred 1 per 3 steps (FX 'gather', then 'pickup' method 'gather'); an item that landed less than GATHER_HOLD_SEC (1 s) ago waits on the ground first, state 'ground' (labelled, tappable, walk-over still takes it) |
 * | Currency magnet | always, within 2.5 u of a landed pile |
 * | Label tap (`intent.pickupId`) | exists, landed, not hidden, same room; during an encounter only ≤ 3 u from the hero |
 * | Keyboard G / gamepad (`intent.pickupNearest`) | the nearest visible landed item within 2.5 u (method 'tap') |
 * | Bag full | the item stays; FX 'bagFull' (at most every 5 s) |
 * | Veiled | never gathered; walk-over or tap reveals it (FX 'reveal' before 'pickup'); the bag never holds a veiled item |
 * Every pickup goes through `sink.tryTakeItem`, emits GameEvent `itemPickedUp` and sets the ledger's C2 flags
 * (an interesting Rare → anchors.interestingRare; a Legendary → anchors.firstLegendary; named → namedFound).
 */
import {
  BAG_FULL_FX_SEC, ENCOUNTER_TAP_RADIUS, GATHER_EVERY_STEPS, GATHER_HOLD_SEC, MAGNET_RADIUS, NEAREST_PICKUP_RADIUS, WALK_PICKUP_RADIUS,
} from '../../content/loot/rules';
import { isInterestingRare } from '../items/interesting';
import type { Entity, InputIntent, WorldLike } from '../types';
import { heroEquipped } from './hero';
import { currentRoom, encounterActive } from './state';
import type { LootState } from './state';
import type { GroundCurrency, GroundItem } from './types';

export type PickupMethod = 'walk' | 'gather' | 'tap';

const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** Emit 'land' for items / piles whose landing time has come. */
export function updateLanding(st: LootState): void {
  const w = st.w;
  for (const g of st.view.ground) {
    if (g.state === 'taken' || st.landed.has(g) || w.time < g.landAt) continue;
    st.landed.add(g);
    if (g.hidden) continue; // filtered: no landing feedback (SPEC §4.11)
    w.emitFx({ type: 'loot', phase: 'land', gid: g.gid, uid: g.item.uid, rarity: g.item.rarity, veiled: g.item.veiled, pos: { x: g.pos.x, y: g.pos.y } });
  }
  for (const c of st.view.currency) if (!st.landed.has(c) && w.time >= c.landAt) st.landed.add(c);
}

const isLanded = (st: LootState, g: GroundItem | GroundCurrency): boolean => st.landed.has(g) || st.w.time >= g.landAt;

function bagFullFx(st: LootState, g: GroundItem): void {
  const w = st.w;
  // Report v3 "pickups refused, bag full": each item once per full-bag episode (walk-over retries every step).
  if (!st.bagFullRefused.has(g)) { st.bagFullRefused.add(g); st.stats.bagFull++; }
  if (w.time - st.lastBagFullAt < BAG_FULL_FX_SEC && st.lastBagFullAt > -Infinity) return;
  st.lastBagFullAt = w.time;
  w.emitFx({ type: 'loot', phase: 'bagFull', gid: g.gid, uid: g.item.uid, rarity: g.item.rarity, veiled: g.item.veiled, pos: { x: g.pos.x, y: g.pos.y } });
}

/** Take one ground item into the bag. Returns false (item stays) when the bag is full. */
export function takeItem(st: LootState, hero: Entity, g: GroundItem, method: PickupMethod, statKey: keyof LootState['stats']['pickups'] = method): boolean {
  const w = st.w;
  if (g.state === 'taken') return false;
  const wasVeiled = g.item.veiled;
  if (st.sink.bagFree() <= 0) { bagFullFx(st, g); return false; }
  const item = wasVeiled ? { ...g.item, veiled: false } : g.item;
  if (!st.sink.tryTakeItem(item)) { bagFullFx(st, g); return false; }
  g.item = item;
  g.state = 'taken';
  const pos = { x: g.pos.x, y: g.pos.y };
  if (wasVeiled) {
    st.stats.reveals++;
    w.emitFx({ type: 'loot', phase: 'reveal', gid: g.gid, uid: item.uid, rarity: item.rarity, veiled: true, pos, method });
  }
  if (method === 'gather') w.emitFx({ type: 'loot', phase: 'gather', gid: g.gid, uid: item.uid, rarity: item.rarity, veiled: false, pos });
  w.emitFx({ type: 'loot', phase: 'pickup', gid: g.gid, uid: item.uid, rarity: item.rarity, veiled: false, pos, method });
  st.stats.pickups[statKey]++;
  const t0 = st.droppedAt.get(g.gid);
  if (t0 !== undefined) {
    st.stats.dropToPickupSec.push(w.time - t0);
    if (st.stats.dropToPickupSec.length > 256) st.stats.dropToPickupSec.shift();
    st.droppedAt.delete(g.gid);
  }
  // C2 metric flags (SPEC §4.6: set at PICKUP).
  const L = st.ledger;
  if (item.rarity === 'rare' && !L.anchors.interestingRare
    && isInterestingRare(item, { level: hero.player?.level ?? 1, equipped: heroEquipped(hero) ?? {}, areaLevel: st.ctx.areaLevel })) {
    L.anchors.interestingRare = true;
  }
  if (item.rarity === 'legendary') { L.anchors.firstLegendary = true; L.anchorFired.legendary = true; }
  if (item.namedId && !L.namedFound.includes(item.namedId)) L.namedFound.push(item.namedId);
  w.events.emit('itemPickedUp', { entity: hero, uid: item.uid, rarity: item.rarity, method });
  st.view.version++;
  return true;
}

/** Drop taken items from the live lists. */
export function compact(st: LootState): void {
  const g = st.view.ground;
  let wi = 0;
  for (let r = 0; r < g.length; r++) if (g[r].state !== 'taken') g[wi++] = g[r];
  if (wi !== g.length) { g.length = wi; st.view.version++; }
}

/**
 * Queue the gather of a cleared room (called from the roomCleared listener's pending list, at step 6a). An item
 * still inside its hold (landed < GATHER_HOLD_SEC ago, or not landed yet) is queued but stays state 'ground', so
 * render keeps its label and tap target and walk-over can still take it; updateGather marks it 'gathering' when
 * the hold ends (QA LOOT-V2-1).
 */
function queueGather(st: LootState, roomId: number): void {
  let marked = 0;
  for (const g of st.view.ground) {
    if (g.roomId !== roomId || g.state !== 'ground' || g.hidden || g.item.veiled) continue;
    if (st.gatherQueue.includes(g)) continue; // already queued by an earlier clear, still in its hold
    if (isLanded(st, g) && st.w.time >= g.landAt + GATHER_HOLD_SEC) { g.state = 'gathering'; marked++; }
    st.gatherQueue.push(g);
  }
  // 'gathering' items lose their label: bump the view so render re-lays labels at once (integration, D request 4).
  if (marked > 0) st.view.version++;
  st.gatherStep = 0;
}

function updateGather(st: LootState, hero: Entity): void {
  while (st.gatherPending.length > 0) queueGather(st, st.gatherPending.shift() as number);
  if (st.gatherQueue.length === 0) return;
  const head = st.gatherQueue[0];
  // Taken meanwhile (walk-over or a tap during its hold): drop it from the queue.
  if (head.state === 'taken') { st.gatherQueue.shift(); return; }
  // Hidden by Settings → Loot after it was queued: filtered items are never gathered (SPEC §4.11).
  if (head.hidden) { head.state = 'ground'; st.gatherQueue.shift(); return; }
  if (!isLanded(st, head)) return;
  // A fresh drop (the urn's item, the last kill's) waits on the ground, state 'ground' (labelled, tappable), for a
  // beat before it flies to the bag; then it turns 'gathering' and loses its label (SPEC §4.10 r2.3).
  if (st.w.time < head.landAt + GATHER_HOLD_SEC) return;
  if (head.state === 'ground') { head.state = 'gathering'; st.view.version++; }
  if (st.gatherStep++ % GATHER_EVERY_STEPS !== 0) return;
  st.gatherQueue.shift();
  if (!takeItem(st, hero, head, 'gather')) {
    // Bag full: the rest stays on the ground.
    head.state = 'ground';
    for (const g of st.gatherQueue) if (g.state === 'gathering') g.state = 'ground';
    st.gatherQueue.length = 0;
  }
}

/** Validate and take a tapped item (SPEC §4.10 label tap). */
function tapPickup(st: LootState, hero: Entity, gid: number): void {
  const w = st.w;
  const g = st.view.ground.find((x) => x.gid === gid);
  if (!g || g.state === 'taken' || g.hidden || !isLanded(st, g)) return;
  if (g.roomId !== currentRoom(w)) return;
  if (encounterActive(w) && dist2(g.pos, hero.pos) > ENCOUNTER_TAP_RADIUS * ENCOUNTER_TAP_RADIUS) return;
  takeItem(st, hero, g, 'tap');
}

function nearestPickup(st: LootState, hero: Entity): void {
  let best: GroundItem | null = null, bd = NEAREST_PICKUP_RADIUS * NEAREST_PICKUP_RADIUS;
  for (const g of st.view.ground) {
    if (g.state === 'taken' || g.hidden || !isLanded(st, g)) continue;
    const d = dist2(g.pos, hero.pos);
    if (d <= bd) { bd = d; best = g; }
  }
  if (best) takeItem(st, hero, best, 'tap', 'nearest');
}

function walkPickup(st: LootState, hero: Entity): void {
  const r2 = WALK_PICKUP_RADIUS * WALK_PICKUP_RADIUS;
  for (const g of st.view.ground) {
    if (g.state !== 'ground' || g.hidden || !isLanded(st, g)) continue;
    if (dist2(g.pos, hero.pos) > r2) continue;
    if (st.sink.bagFree() <= 0) { bagFullFx(st, g); continue; }
    takeItem(st, hero, g, 'walk');
  }
}

function magnet(st: LootState, hero: Entity): void {
  const w = st.w;
  const r2 = MAGNET_RADIUS * MAGNET_RADIUS;
  const list = st.view.currency;
  let wi = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (isLanded(st, c) && dist2(c.pos, hero.pos) <= r2) {
      st.sink.addCurrency(c.id, c.amount);
      w.emitFx({ type: 'currency', phase: 'pickup', gid: c.gid, id: c.id, amount: c.amount, pos: { x: c.pos.x, y: c.pos.y } });
      st.view.version++;
      continue;
    }
    list[wi++] = c;
  }
  list.length = wi;
}

/** Step 6a pickup part: gather, tap, nearest, walk-over, magnet, then compaction. */
export function updatePickup(st: LootState, w: WorldLike, intent: InputIntent): void {
  const hero = w.player();
  if (!hero || !hero.alive) return;
  if (st.bagFullRefused.size > 0 && st.sink.bagFree() > 0) st.bagFullRefused.clear();
  updateGather(st, hero);
  if (intent.pickupId !== null && intent.pickupId !== undefined) tapPickup(st, hero, intent.pickupId);
  if (intent.pickupNearest) nearestPickup(st, hero);
  if (st.autoPickup) walkPickup(st, hero);
  magnet(st, hero);
  compact(st);
}

/** How a world's loot is settled (`settleLoot`'s options; all optional, the defaults are the swap settle). */
export interface SettleOptions {
  /**
   * The session leaves the world for good, or may never come back to it (a door / trapdoor / ladder swap, the stairs,
   * the gate, end / abandon; the app hidden, which the OS may kill): EVERY currency pile is banked, those of a room
   * still being fought included. A transit room's stragglers fight unsealed, so the hero can walk out mid-fight; the
   * kills stay checkpointed (the spawns stay dead), and currency is not part of a ground snapshot, so a pile kept on
   * the ground would be lost with the world (QA Q11). Default false: the piles of an active encounter stay.
   */
  leaving?: boolean;
  /**
   * Bank the currency piles only: the gather in progress is left as it is (its items stay 'gathering' / 'ground', and
   * `groundSnapshots` keeps both). A death (SPEC §5.6: nothing is picked up when the hero falls; the room of death
   * keeps its kills and ground). Default false.
   */
  currencyOnly?: boolean;
}

/**
 * Settle a world's loot before the session leaves it (a chamber / floor swap, SPEC §4.8, §4.10, §6.8 exits; F calls it
 * right before `groundSnapshots` and `launchWorld`). Draws no RNG.
 *  - The gather in progress completes at once: every item queued by a room clear (state 'gathering', or still 'ground'
 *    inside its 1 s hold) goes to the sink (FX 'gather' + 'pickup', method 'gather'); with the bag full it goes back
 *    to state 'ground', so `groundSnapshots` keeps it for the RunDoc. A queued item the filter hid meanwhile is
 *    never gathered (SPEC §4.11): it stays on the ground, hidden, and counts as returned. Skipped with
 *    `currencyOnly` (a death).
 *  - Every currency pile outside an active encounter is banked (FX 'currency' 'pickup', as the magnet; currency is not
 *    part of a ground snapshot, so an unbanked pile would be lost at the swap). Without `leaving`, the piles of the
 *    room still being fought stay (the world goes on: the stairs summary, which Go back returns from); with `leaving`
 *    every pile is banked (`SettleOptions.leaving`).
 * Returns the items taken, the items put back on the ground and the currency banked.
 */
export function settleAll(st: LootState, opts: SettleOptions = {}): { taken: number; returned: number; currency: number } {
  const w = st.w;
  const hero = w.player();
  let taken = 0, returned = 0, currency = 0;
  if (!opts.currencyOnly) {
    while (st.gatherPending.length > 0) queueGather(st, st.gatherPending.shift() as number);
    for (const g of st.gatherQueue) {
      if (g.state === 'taken') continue;
      if (!g.hidden && !g.item.veiled && hero && hero.alive && takeItem(st, hero, g, 'gather')) { taken++; continue; }
      g.state = 'ground';
      returned++;
    }
    st.gatherQueue.length = 0;
  }
  const fighting = !opts.leaving && encounterActive(w);
  const room = currentRoom(w);
  const list = st.view.currency;
  let wi = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (fighting && c.roomId === room) { list[wi++] = c; continue; }
    st.sink.addCurrency(c.id, c.amount);
    w.emitFx({ type: 'currency', phase: 'pickup', gid: c.gid, id: c.id, amount: c.amount, pos: { x: c.pos.x, y: c.pos.y } });
    currency += c.amount;
  }
  list.length = wi;
  compact(st);
  st.view.version++;
  return { taken, returned, currency };
}

const RANK: Record<string, number> = { mythic: 5, legendary: 4, set: 3, rare: 2, magic: 1, common: 0 };

/**
 * Courtyard run end (SPEC §4.8): every live item goes into the bag while space remains (veiled ones revealed,
 * filtered ones left), then the rest is lost; every pile goes to the wallet (FX 'currency' 'pickup', as the magnet
 * emits). Returns counts. With few free cells the best items win: highest rarity first, then the newest drop (the
 * reliquary's, which no clear gathers), never simply the oldest leftovers.
 */
export function collectAll(st: LootState): { taken: number; lost: number; currency: number } {
  const hero = st.w.player();
  let taken = 0, lost = 0, currency = 0;
  const order = st.view.ground.filter((g) => g.state !== 'taken' && !g.hidden)
    .sort((a, b) => (RANK[b.item.rarity] ?? 0) - (RANK[a.item.rarity] ?? 0) || b.gid - a.gid);
  for (const g of order) {
    if (g.state === 'taken' || g.hidden) continue;
    if (hero && st.sink.bagFree() > 0 && takeItem(st, hero, g, 'gather', 'runEnd')) taken++;
    else lost++;
  }
  // The same FX as the magnet path: report v3 counts currency pickups from it (QA LIFE-2), and the toast shows it.
  for (const c of st.view.currency) {
    st.sink.addCurrency(c.id, c.amount);
    st.w.emitFx({ type: 'currency', phase: 'pickup', gid: c.gid, id: c.id, amount: c.amount, pos: { x: c.pos.x, y: c.pos.y } });
    currency += c.amount;
  }
  st.view.currency.length = 0;
  st.gatherQueue.length = 0;
  compact(st);
  st.view.version++;
  return { taken, lost, currency };
}
