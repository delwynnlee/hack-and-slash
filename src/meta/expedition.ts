/**
 * Pure expedition (RunDoc) operations (SPEC §2.2 `meta/expedition.ts`, §5.6, §8.2, §8.5). Owner: stream C.
 *
 * Inc 2 W0 delta (lead): FINAL signatures with simple, rule-following W0 bodies, so F's ExpeditionSession (transitions,
 * stairs, death, Rest / Continue) and E's fixtures code against real behaviour from day 2. C owns and refines them
 * (statistics, edge cases, the sanitizer side in persist/run.ts) and replaces tests/meta-inc2-w0-stubs.test.ts cases
 * as it does. F's checkpoint at a chamber transition, in this order:
 *   p = roomProgress(world)                       (B, sim/dungeon/director.ts)
 *   settleLoot(world); g = groundSnapshots(world) → FLOOR frame (+ mapDungeonInfo(map).origin)
 *   doc = recordRoom(doc, p, g, heroCarry(world, hero))
 *   doc = enterRoom(doc, target.roomId, target.arrival, target.fromDoor)   (exitTarget, sim/dungeon/flow.ts)
 *   start = roomStartOf(doc, layout, presentation) → new World(roomMap(…), chamberSeed(…)) → startDungeonRoom
 *   profile.checkpoint(doc, 'transition')         (C's ProfileService, Inc 2)
 * `enterRoom` folds the room being left: while it is uncleared its kills move to `rooms.killed` (a transit left with a
 * living straggler, SPEC §5.6), and they come back as `current.killedSpawns` when the hero returns. A room-clear, pause or
 * hidden checkpoint is the first three lines only. FLOOR VIEW (one world per floor; `p.presentation === 'floor'`): the
 * same `g = groundSnapshots(world)` holds the WHOLE floor's ground, so `recordRoom` replaces `RunDoc.ground` with it (a
 * merge would list every other room's items twice), and `current` follows the hero (`p.roomId`, entered as `p.arrival` /
 * `p.fromDoor`; the room left keeps its kills as above). Doors and in-world trapdoor / ladder exits are crossed inside
 * that world: F calls `recordRoom` alone, never `enterRoom` (only `recordDeath` does, for the rise at the entry).
 *
 * PURE: imports core, content, sim types and the pure sim/loot/snapshots.ts (tests/arch-boundaries.test.ts). The
 * build's versions enter as a `DungeonVersions` parameter (meta may not import sim/dungeon/generate.ts). Inputs are
 * never mutated; every op returns a new doc.
 *
 * Inc 2 (C): the W0 bodies are kept as the rules (tests/meta-inc2-w0-stubs.test.ts pins them); C added the profile-side
 * rules ProfileService (app/profile) applies — `fullCarry` (a new expedition's vitals), `isEndedRunDoc` (a leftover slot
 * of an ended run), `regularRoomIds` / `expeditionResumeView` (the Continue line, R12, R21), `completeFloorProgress`
 * (Descent unlocks), `noteDeathHero` (attempt + 1, deaths + 1), `lastExpeditionRecord` (the Chapel footer) and
 * `rescueNotice` (a rescue that lost items). With the service, F's recipe above stands as written: `profile.checkpoint(doc,
 * 'transition')` may come before or after `attachWorld(newWorld)`. The attached world's live checkpoint (`runDoc()`) is
 * pulled at every run write unless it is BEHIND the explicit one (an earlier run, floor or room entry — the old chamber's
 * world still attached; review fix), so attach the new world for its kills and ground to be pulled; a death is
 * `recordDeath` → `noteDeath()` (detaches) → the new world → `checkpoint(doc, 'transition')`; the stairs are
 * `completeFloor` → `checkpoint(nextFloor(…), 'stairs')`.
 */
import { hash32 } from '../core/rng';
import { DESCENT_COUNT, FLOORS_PER_DESCENT, ossuaryArea } from '../content/dungeons/ossuary/descents';
import type { DungeonLayout, DungeonVersions, PresentationMode, RoomArrival, RoomProgress, RoomStart } from '../sim/dungeon/types';
import type { HeroCarry } from '../sim/hero/types';
import { itemTitle } from '../sim/items/describe';
import { isRarePlus, mergeFloorGround } from '../sim/loot/snapshots';
import type { GroundSnapshot } from '../sim/loot/types';
import { locateItem } from './profile';
import { FULL_CHARGES, RECOVERED_MAX } from './types';
import type { ExpeditionResumeView, ExpeditionStats, HeroDoc, ItemInstance, LastExpeditionRecord, Rarity, RunDoc } from './types';

/** Salt of the expedition seed (the courtyard's is 0xc0a7, app/session/CourtyardSession.ts). */
export const EXPEDITION_SEED_SALT = 0x05a7;

/** The `runSeed` of the expedition started as ledger run `run` (SPEC §2.7; one source for C and F). */
export function expeditionSeed(ledgerSeed: number, run: number): number {
  return hash32(ledgerSeed, run, EXPEDITION_SEED_SALT) >>> 0;
}

/** All-zero statistics (also the start of every floor's `floorStats`). */
export function emptyExpeditionStats(): ExpeditionStats {
  return {
    kills: 0, elites: 0, roomsCleared: 0, encountersCleared: 0, floorsCleared: 0, secretsFound: 0, chestsOpened: 0,
    deaths: 0, damageDealt: 0, damageTaken: 0, itemsByRarity: { common: 0, magic: 0, rare: 0, legendary: 0, set: 0, mythic: 0 },
    ash: 0, embers: 0, tears: 0, xp: 0, levels: 0, bestFindUid: null, floorSec: [],
  };
}

const COUNTERS = ['kills', 'elites', 'roomsCleared', 'encountersCleared', 'floorsCleared', 'secretsFound', 'chestsOpened',
  'deaths', 'damageDealt', 'damageTaken', 'ash', 'embers', 'tears', 'xp', 'levels'] as const;

/** `a` plus the deltas `d` (counters added, items by rarity merged, floor seconds added per floor; `bestFindUid` from d when set). */
export function addStats(a: Readonly<ExpeditionStats>, d: Readonly<Partial<ExpeditionStats>>): ExpeditionStats {
  const out: ExpeditionStats = { ...a, itemsByRarity: { ...a.itemsByRarity }, floorSec: [...a.floorSec] };
  for (const k of COUNTERS) out[k] = a[k] + (d[k] ?? 0);
  if (d.itemsByRarity) for (const [r, n] of Object.entries(d.itemsByRarity) as [keyof ExpeditionStats['itemsByRarity'], number][]) out.itemsByRarity[r] += n;
  if (d.floorSec) d.floorSec.forEach((s, i) => { out.floorSec[i] = (out.floorSec[i] ?? 0) + s; });
  if (d.bestFindUid !== undefined && d.bestFindUid !== null) out.bestFindUid = d.bestFindUid;
  return out;
}

export interface NewRunDocInit {
  runSeed: number;
  /** HeroDoc.ledger.run after the expedition's advance (SPEC §8.2: the hero write precedes the first RunDoc write). */
  run: number;
  descent: number;
  /** Usually 1; a debug start (?floor=N) may begin later. */
  floor: number;
  versions: DungeonVersions;
  presentation: PresentationMode;
  /** The floor's entry room (DungeonLayout.entry). */
  entryRoomId: number;
  carry: HeroCarry;
  playSec: number;
  startedAt: number;
  /** Carried over (a later floor); default all zero. */
  stats?: ExpeditionStats;
}

/** A fresh RunDoc at the floor's entry (visit 1 of the entry room). */
export function newRunDoc(i: NewRunDocInit): RunDoc {
  const visits: number[] = [];
  visits[i.entryRoomId] = 1;
  return {
    dungeonId: 'ossuary', genVersion: i.versions.genVersion, contentHash: i.versions.contentHash, encounterVersion: i.versions.encounterVersion,
    presentation: i.presentation, runSeed: i.runSeed >>> 0, run: i.run, descent: i.descent, floor: i.floor,
    areaLevels: Array.from({ length: FLOORS_PER_DESCENT }, (_, k) => ossuaryArea(i.descent, k + 1)),
    rooms: { cleared: [], visited: [i.entryRoomId], chestsOpened: [], fontsUsed: [], secretRevealed: false, killed: [], visits: fill(visits) },
    current: { roomId: i.entryRoomId, fromDoor: null, arrival: 'entry', visit: 1, killedSpawns: [] },
    ground: [], carry: { ...i.carry, slotCooldowns: [...i.carry.slotCooldowns] as HeroCarry['slotCooldowns'], powerCooldowns: { ...i.carry.powerCooldowns } },
    stats: i.stats ? cloneStats(i.stats) : emptyExpeditionStats(), floorStats: emptyExpeditionStats(),
    playSec: i.playSec, startedAt: i.startedAt,
  };
}

/** What a stored RunDoc means for this hero and build (SPEC §8.2, §8.5). */
export type RunDocCheck =
  | { kind: 'none' }
  /** run ≠ ledger.run: a finished or abandoned expedition — discard; its ground goes to `recovered`. */
  | { kind: 'stale'; rescue: GroundSnapshot[] }
  /** genVersion / contentHash differ: regenerate the floor at its entry ("The Ossuary shifted"); ground to `recovered`. */
  | { kind: 'shifted'; rescue: GroundSnapshot[] }
  /** encounterVersion differs only: keep the layout and state; uncleared rooms re-plan (no notice). */
  | { kind: 'replan' }
  | { kind: 'exact' };

/** Classify a stored RunDoc (null = none). Never mutates. */
export function checkRunDoc(doc: Readonly<RunDoc> | null, ledgerRun: number, v: DungeonVersions): RunDocCheck {
  if (!doc) return { kind: 'none' };
  if (doc.run !== ledgerRun) return { kind: 'stale', rescue: [...doc.ground] };
  if (doc.genVersion !== v.genVersion || doc.contentHash !== v.contentHash) return { kind: 'shifted', rescue: [...doc.ground] };
  if (doc.encounterVersion !== v.encounterVersion) return { kind: 'replan' };
  return { kind: 'exact' };
}

/**
 * The RoomStart of the doc's current room (F builds every dungeon world from it). `presentation` = the world being
 * built (default the doc's; F passes 'chamber' when `floorView` is off on this device). `urnPending` = no sealed
 * encounter cleared yet this expedition (a resume after a crash may repeat it: the urn key is then in rolledKeys and
 * drops nothing twice). RangeError for a room the layout lacks.
 */
export function roomStartOf(doc: Readonly<RunDoc>, layout: DungeonLayout, presentation: PresentationMode = doc.presentation): RoomStart {
  const roomId = doc.current.roomId;
  const room = layout.rooms.find((r) => r.id === roomId);
  if (!room) throw new RangeError(`RunDoc room ${roomId} is not on this floor`);
  const start: RoomStart = {
    layout, room, run: doc.run, fromDoor: doc.current.fromDoor, arrival: doc.current.arrival, presentation,
    areaLevel: doc.areaLevels[doc.floor - 1] ?? layout.areaLevel, cleared: doc.rooms.cleared.includes(roomId),
    killedSpawns: [...doc.current.killedSpawns], chestsOpened: [...doc.rooms.chestsOpened], fontsUsed: [...doc.rooms.fontsUsed],
    secretRevealed: doc.rooms.secretRevealed, clearedRooms: [...doc.rooms.cleared], urnPending: doc.stats.encountersCleared === 0,
    visit: doc.current.visit,
  };
  if (presentation === 'floor') start.roomKills = doc.rooms.killed.map((k) => ({ roomId: k.roomId, spawns: [...k.spawns] }));
  // Inc 3 (C): a phase only while the Vigil lives — a cleared arena (the boss broken) has no fight to start.
  if (doc.current.bossPhase !== undefined && !start.cleared) start.bossPhase = doc.current.bossPhase;
  return start;
}

/**
 * Move the checkpoint into room `roomId` (after `recordRoom` folded the live state of the room being left). The room
 * being left keeps its kills while it is uncleared: `current.killedSpawns` move to `rooms.killed` (review fix — a transit
 * left with a living straggler, SPEC §5.6: its dead stay dead when the hero comes back). Then the kills saved for
 * `roomId` become `current.killedSpawns`, its visit count advances (the new world's `visit`), it joins `visited`.
 */
export function enterRoom(doc: Readonly<RunDoc>, roomId: number, arrival: RoomArrival, fromDoor: number | null): RunDoc {
  const left = doc.current;
  let killed = doc.rooms.killed.map((k) => ({ roomId: k.roomId, spawns: [...k.spawns] }));
  if (!doc.rooms.cleared.includes(left.roomId) && left.killedSpawns.length > 0) {
    const saved = killed.find((k) => k.roomId === left.roomId)?.spawns ?? [];
    killed = [...killed.filter((k) => k.roomId !== left.roomId), { roomId: left.roomId, spawns: union(saved, left.killedSpawns) }];
  }
  const kept = killed.find((k) => k.roomId === roomId);
  const visits = [...doc.rooms.visits];
  visits[roomId] = (visits[roomId] ?? 0) + 1;
  return {
    ...doc,
    rooms: {
      ...doc.rooms,
      visited: doc.rooms.visited.includes(roomId) ? [...doc.rooms.visited] : [...doc.rooms.visited, roomId],
      killed: killed.filter((k) => k.roomId !== roomId),
      visits: fill(visits),
    },
    current: { roomId, fromDoor: arrival === 'door' ? fromDoor : null, arrival, visit: visits[roomId], killedSpawns: kept ? [...kept.spawns] : [] },
  };
}

/**
 * Fold the live room state (B's `roomProgress(w)`) and the world's ground (FLOOR frame) into the doc at a safe point
 * (room clear, transition, pause, hidden). A cleared room forgets its kills; an uncleared one keeps them (kill lists
 * only accumulate: saved ∪ reported); chests, fonts and the secret accumulate. Statistics and playSec are the caller's
 * (spread them in).
 *  - Chamber world (`p.presentation` absent): `current` stays the doc's room (= `p.roomId` in the recipe; a `p` of
 *    another room is folded like any room left behind); the ground of `p.roomId` is replaced inside the saved floor
 *    (≤ 16 per room, ≤ 40 per floor, Rare+ first: `mergeFloorGround`).
 *  - Floor world (`p.presentation === 'floor'`, review fix): the world holds the whole floor, so `roomGround` (every
 *    room's ground) REPLACES `RunDoc.ground` (`mergeFloorGround([], …)`, same caps), and `current` follows the hero to
 *    `p.roomId` (arrival / door from `p`; the world's `visit` kept); the room left keeps its kills in `rooms.killed`, as
 *    `enterRoom` does. `p.rooms` (every room the world entered or changed) joins `visited` and updates its rooms.
 */
export function recordRoom(doc: Readonly<RunDoc>, p: Readonly<RoomProgress>, roomGround: readonly GroundSnapshot[], carry: HeroCarry): RunDoc {
  const floorWorld = p.presentation === 'floor';
  const cleared = new Set(doc.rooms.cleared);
  if (p.cleared) cleared.add(p.roomId);
  for (const r of p.rooms ?? []) if (r.cleared) cleared.add(r.roomId);
  // Kills per room: saved lists, the doc's current room, this world's other rooms, then p's own room.
  const kills = new Map<number, number[]>();
  const addKills = (roomId: number, spawns: readonly number[]): void => { kills.set(roomId, union(kills.get(roomId) ?? [], spawns)); };
  for (const k of doc.rooms.killed) addKills(k.roomId, k.spawns);
  addKills(doc.current.roomId, doc.current.killedSpawns);
  for (const r of p.rooms ?? []) addKills(r.roomId, r.killedSpawns);
  addKills(p.roomId, p.killedSpawns);
  const roomId = floorWorld ? p.roomId : doc.current.roomId;
  const current: RunDoc['current'] = roomId === doc.current.roomId
    ? { ...doc.current, killedSpawns: [] }
    : { roomId, fromDoor: p.arrival === 'door' ? p.fromDoor : null, arrival: p.arrival, visit: p.visit, killedSpawns: [] };
  if (!cleared.has(roomId)) current.killedSpawns = kills.get(roomId) ?? [];
  if (p.roomId === roomId && p.bossPhase !== undefined) current.bossPhase = maxPhase(current.bossPhase, p.bossPhase);
  // Inc 3 (C): the arena cleared (the Vigil broken) ends its phase checkpoint — a resume or a later death there uses
  // RunDoc.carry like any room, never the carry of a phase start the hero has played past.
  if (cleared.has(roomId)) { delete current.bossPhase; delete current.phaseCarry; }
  const killed: RunDoc['rooms']['killed'] = [];
  for (const [id, spawns] of kills) if (id !== roomId && !cleared.has(id) && spawns.length > 0) killed.push({ roomId: id, spawns });
  return {
    ...doc,
    rooms: {
      ...doc.rooms, cleared: [...cleared], killed,
      visited: union(doc.rooms.visited, [p.roomId, ...(p.rooms ?? []).map((r) => r.roomId)]),
      chestsOpened: union(doc.rooms.chestsOpened, p.chestsOpened), fontsUsed: union(doc.rooms.fontsUsed, p.fontsUsed),
      secretRevealed: doc.rooms.secretRevealed || p.secretRevealed,
    },
    current,
    ground: mergeFloorGround(floorWorld ? [] : doc.ground, p.roomId, roomGround),
    carry: { ...carry, slotCooldowns: [...carry.slotCooldowns] as HeroCarry['slotCooldowns'], powerCooldowns: { ...carry.powerCooldowns } },
  };
}

/**
 * The hero died (SPEC §5.6): fold the room of death (`recordRoom`; its ground stays), move the checkpoint to the floor's
 * entry with arrival 'respawn' and the risen hero's `carry` (full vitals) — `enterRoom` keeps the room of death's kills
 * in `rooms.killed` while it is uncleared, so they stay dead — and count the death. `ledger.attempt + 1` is the
 * profile's (it seeds only world.rng).
 */
export function recordDeath(doc: Readonly<RunDoc>, p: Readonly<RoomProgress>, roomGround: readonly GroundSnapshot[], entryRoomId: number, carry: HeroCarry): RunDoc {
  const moved = enterRoom(recordRoom(doc, p, roomGround, carry), entryRoomId, 'respawn', null);
  return { ...moved, stats: addStats(moved.stats, { deaths: 1 }), floorStats: addStats(moved.floorStats, { deaths: 1 }) };
}

/**
 * The stairs (Descend, or Rest at the Chapel: both checkpoint at the next floor's entry, SPEC §6.1): floor + 1, the new
 * layout's entry room, room state and ground reset (items left on the old floor are lost, SPEC §4.8), `floorStats`
 * reset, `stats.floorsCleared + 1`.
 */
export function nextFloor(doc: Readonly<RunDoc>, layout: DungeonLayout, carry: HeroCarry): RunDoc {
  const visits: number[] = [];
  visits[layout.entry] = 1;
  return {
    ...doc,
    floor: layout.floor,
    rooms: { cleared: [], visited: [layout.entry], chestsOpened: [], fontsUsed: [], secretRevealed: false, killed: [], visits: fill(visits) },
    current: { roomId: layout.entry, fromDoor: null, arrival: 'entry', visit: 1, killedSpawns: [] },
    ground: [],
    carry: { ...carry, slotCooldowns: [...carry.slotCooldowns] as HeroCarry['slotCooldowns'], powerCooldowns: { ...carry.powerCooldowns } },
    stats: addStats(doc.stats, { floorsCleared: 1 }),
    floorStats: emptyExpeditionStats(),
  };
}

/**
 * Version mismatch on the layout ("shifted", SPEC §8.5): the same floor regenerated fresh at its entry with this
 * build's versions; room state and ground reset (rescue the ground with `rescueGround` first); hero, items, ledger,
 * statistics and played time untouched.
 */
export function shiftRunDoc(doc: Readonly<RunDoc>, layout: DungeonLayout, v: DungeonVersions): RunDoc {
  const visits: number[] = [];
  visits[layout.entry] = 1;
  return {
    ...doc, genVersion: v.genVersion, contentHash: v.contentHash, encounterVersion: v.encounterVersion,
    rooms: { cleared: [], visited: [layout.entry], chestsOpened: [], fontsUsed: [], secretRevealed: false, killed: [], visits: fill(visits) },
    current: { roomId: layout.entry, fromDoor: null, arrival: 'entry', visit: 1, killedSpawns: [] },
    ground: [],
  };
}

/**
 * Version mismatch on encounters only ("replan", SPEC §6.6, §8.5): the layout, cleared rooms, chests, fonts, the
 * secret and the ground stay; the killed-spawn indices of uncleared rooms are dropped (re-planned packs number their
 * spawns afresh, so an old index would name another foe — W0 ruling; re-armed spawns whose keys already rolled drop
 * nothing). No notice.
 */
export function replanRunDoc(doc: Readonly<RunDoc>, v: DungeonVersions): RunDoc {
  return { ...doc, encounterVersion: v.encounterVersion, rooms: { ...doc.rooms, killed: [] }, current: { ...doc.current, killedSpawns: [] } };
}

/**
 * Move rescued ground items into `HeroDoc.recovered` (a stale or shifted RunDoc, SPEC §8.2, §8.5): Rare+ first, up to
 * RECOVERED_MAX in all; the rest are reported lost. A uid the hero already holds, or a repeated one, is skipped.
 */
export function rescueGround(hero: Readonly<HeroDoc>, ground: readonly GroundSnapshot[]): { hero: HeroDoc; rescued: number; lost: number } {
  const held = new Set<string>([...hero.recovered.map((i) => i.uid), ...hero.bag.flatMap((i) => (i ? [i.uid] : [])), ...Object.values(hero.equipped).flatMap((i) => (i ? [i.uid] : []))]);
  const items: ItemInstance[] = [];
  // Inc 3: a veiled Legendary / Mythic left on the ground is revealed as it is rescued — the hero never holds a veiled
  // item (the bag rule of SPEC §4.2 step 5; `recovered` is taken into the bag as it is).
  for (const g of ground) if (!held.has(g.item.uid)) { held.add(g.item.uid); items.push(g.item.veiled ? { ...g.item, veiled: false } : g.item); }
  const ordered = [...items.filter((i) => isRarePlus(i.rarity)), ...items.filter((i) => !isRarePlus(i.rarity))];
  const room = Math.max(0, RECOVERED_MAX - hero.recovered.length);
  const taken: ItemInstance[] = ordered.slice(0, room);
  return { hero: { ...hero, recovered: [...hero.recovered, ...taken] }, rescued: taken.length, lost: ordered.length - taken.length };
}

/**
 * The player-facing line when a rescue could not keep every ground item (`rescueGround` lost > 0: `recovered` holds at
 * most RECOVERED_MAX), or null when nothing was lost. ProfileService appends it to the shifted notice and returns it with
 * a replaced checkpoint (`ExpeditionStartInfo.notice`); F announces it.
 */
export function rescueNotice(lost: number): string | null {
  if (!(lost > 0)) return null;
  const n = Math.floor(lost);
  return `${n} ${n === 1 ? 'item' : 'items'} left in the Ossuary could not be recovered: Recovered is full.`;
}

// ───────────────────────────── Inc 2 (C): profile-side expedition rules ─────────────────────────────

/** Charges a "full" carry asks for (meta/types.ts; re-exported here, where the carry rules live). */
export { FULL_CHARGES };

/**
 * Full vitals as a carry (a new expedition's first RunDoc, SPEC §8.2): life 100 %, Rage 0, every flask and dodge charge
 * (FULL_CHARGES, clamped by `applyCarry` to the hero's maxima, so a deeper flask belt is honoured), nothing on cooldown.
 */
export function fullCarry(): HeroCarry {
  return { lifeFrac: 1, rage: 0, potions: FULL_CHARGES, potionFill: 0, dodgeCharges: FULL_CHARGES, dodgeRecharge: 0, slotCooldowns: [0, 0, 0], powerCooldowns: {} };
}

/**
 * A stored RunDoc of an expedition this hero already ENDED (`HeroDoc.lastExpedition.run === doc.run`): the hero write of
 * `endExpedition` landed but removing the run slots did not. It is discarded like a stale one, its ground lost as the end
 * already lost it (SPEC §4.8: items left behind are lost).
 */
export function isEndedRunDoc(doc: Readonly<RunDoc>, hero: Readonly<HeroDoc>): boolean {
  return hero.lastExpedition !== undefined && hero.lastExpedition.run === doc.run;
}

/** The floor's REGULAR rooms (R12: every room but the secret reliquary and the Vigil chamber). */
export function regularRoomIds(layout: Readonly<DungeonLayout>): number[] {
  return layout.rooms.filter((r) => r.role !== 'secret' && r.role !== 'boss').map((r) => r.id);
}

/**
 * The title / Chapel "Continue" line of a stored, non-stale RunDoc (SPEC §1.1, §7.2; R12, R21). `layout` = the doc's
 * floor regenerated by this build (null when unknown: rooms counted from the doc alone, R = 12). `shifted` = the build's
 * layout versions differ (Continue regenerates the floor at its entry with SHIFTED_NOTICE).
 */
export function expeditionResumeView(doc: Readonly<RunDoc>, layout: Readonly<DungeonLayout> | null, v: DungeonVersions): ExpeditionResumeView {
  const regular = layout ? new Set(regularRoomIds(layout)) : null;
  const cleared = regular ? doc.rooms.cleared.filter((id) => regular.has(id)).length : doc.rooms.cleared.length;
  const entry = layout ? layout.entry : doc.current.roomId;
  return {
    descent: doc.descent, floor: doc.floor, floors: FLOORS_PER_DESCENT,
    chamber: Math.max(1, doc.rooms.visited.length),
    roomsCleared: cleared,
    roomsTotal: regular ? regular.size : 12,
    areaLevel: doc.areaLevels[doc.floor - 1] ?? ossuaryArea(doc.descent, doc.floor),
    atFloorEntry: doc.current.roomId === entry && doc.current.arrival === 'entry' && doc.rooms.visited.length <= 1,
    shifted: doc.genVersion !== v.genVersion || doc.contentHash !== v.contentHash,
    presentation: doc.presentation,
  };
}

/**
 * Floor `floor` of Descent `descent` cleared (SPEC §5.5): floorsCleared + 1; floor 3 unlocks the next Descent (≤ 5) — the
 * Vigil hidden (with it on, its kill completes floor 3: `vigilKillProgress`). A non-finite Descent counts as Descent I
 * (Inc 3 fix: NaN reached `descentsUnlocked`, which the sanitizer then reset to 1 on load).
 */
export function completeFloorProgress(hero: Readonly<HeroDoc>, descent: number, floor: number): HeroDoc {
  const p = hero.progress;
  const unlock = floor >= FLOORS_PER_DESCENT ? Math.min(DESCENT_COUNT, descentOf(descent) + 1) : 1;
  return { ...hero, progress: { ...p, floorsCleared: p.floorsCleared + 1, descentsUnlocked: Math.max(p.descentsUnlocked, unlock) } };
}

// ───────────────────────────── Inc 3: the Vigil (SPEC §5.5, §5.6, §6.12, §8.2, §8.5) ─────────────────────────────
// Lead W0 signatures, refined by C in Inc 3 (tests/meta-inc3-w0-stubs.test.ts, tests/persist-vigil.test.ts). F's Vigil
// recipe (ExpeditionSession):
//   arena entry (the antechamber door crossed, `vigil` on): the usual chamber transition (recordRoom → enterRoom →
//     roomStartOf → startDungeonRoom), then `recordBossPhase(doc, 1, heroCarry(...))` → checkpoint(doc, 'transition');
//   FxEvent 'boss' 'phase' (the 50 % transition starts): `recordBossPhase(recordRoom(doc, p, g, carry), 2, carry)` →
//     checkpoint(doc, 'bossPhase') (frame-spread);
//   a death in the arena: `recordBossDeath(doc, p, g)` → `noteDeath()` → a new arena world from `roomStartOf(doc, …)`
//     (its `bossPhase`) with the hero built from `startCarryOf(doc)` (= `current.phaseCarry`) → checkpoint(doc, 'transition');
//   a resume into the arena: the same (`roomStartOf` gives `bossPhase`; the hero's carry is `startCarryOf(doc)`); with
//     the `vigil` flag OFF (kill switch, R3) a checkpoint inside the arena is first moved out with `withoutVigil(doc, layout)`;
//   the kill: `ProfileService.recordVigilKill(descent, fightSec)` (HeroDoc side: `vigilKillProgress`) then a safe point,
//     then the open gate → runEnd 'victory' → "Leave it?" (Rare+ left on floor 3) → `endExpedition('victory', stats)`.
// Rules C added: a phase only ever ADVANCES while the hero stays in the arena (a repeated arena-entry call after a retry
// or a resume never puts the Vigil back to full life); the arena once cleared (`p.cleared`, the Vigil broken) drops its
// phase state (`recordRoom`), so `roomStartOf` gives no `bossPhase` and `startCarryOf` the plain `RunDoc.carry`.

/**
 * The Vigil's phase `phase` starts (the arena entry: 1; the 50 % transition: 2): RunDoc.current.bossPhase = `phase` and
 * `current.phaseCarry` = the hero's carry at that phase start (SPEC §6.12 "Checkpoint"; separate from `RunDoc.carry`, the
 * carry at the last room transition, which is left as it is). The doc's current room must be the arena. Phases only
 * advance: a `phase` BELOW the saved one returns the doc unchanged (F's arena-entry call repeated after a death retry or
 * a resume at phase 2 must not restart the fight at full life); the same phase again replaces the carry.
 */
export function recordBossPhase(doc: Readonly<RunDoc>, phase: 1 | 2, carry: HeroCarry): RunDoc {
  if (doc.current.bossPhase !== undefined && phase < doc.current.bossPhase) return doc as RunDoc;
  return { ...doc, current: { ...doc.current, bossPhase: phase, phaseCarry: copyCarry(carry) } };
}

/**
 * The hero died in the Vigil's arena (SPEC §5.6 "At the Vigil: resume at the start of the current phase with its phase
 * carry"): fold the arena (`recordRoom`; its ground and kills stay), then a NEW world of the same room — `enterRoom` into
 * the room the folded checkpoint is in, by the arrival it was entered with (its visit + 1) — at the phase reached (the
 * higher of `p.bossPhase` and the saved one, else 1) with `phaseCarry` kept (the doc's carry when no phase start was
 * recorded); deaths + 1. The hero does NOT rise at the floor entry. The Vigil's single source key rolls only on the kill,
 * so a retry never re-rolls anything. `ledger.attempt + 1` is the profile's (`noteDeath`). A floor world's `p` moves the
 * checkpoint to the hero's room first (`recordRoom`), so the retry is always in the room of death. A death after the
 * kill (the arena cleared) re-enters the cleared arena without a phase: the hero starts with `RunDoc.carry`.
 */
export function recordBossDeath(doc: Readonly<RunDoc>, p: Readonly<RoomProgress>, roomGround: readonly GroundSnapshot[]): RunDoc {
  const folded = recordRoom(doc, p, roomGround, doc.carry);
  const here = folded.current;
  const moved = enterRoom(folded, here.roomId, here.arrival, here.fromDoor);
  const counted = { ...moved, stats: addStats(moved.stats, { deaths: 1 }), floorStats: addStats(moved.floorStats, { deaths: 1 }) };
  if (folded.rooms.cleared.includes(here.roomId)) return counted;
  const phase = maxPhase(p.roomId === here.roomId ? p.bossPhase : undefined, doc.current.roomId === here.roomId ? doc.current.bossPhase : undefined) ?? 1;
  const saved = doc.current.roomId === here.roomId ? doc.current.phaseCarry : undefined;
  return { ...counted, current: { ...moved.current, bossPhase: phase, phaseCarry: copyCarry(saved ?? doc.carry) } };
}

/**
 * The carry of the hero of the world built from `roomStartOf(doc, …)` (a resume, a death retry, a swap): the phase carry
 * while the checkpoint stands at a Vigil phase start (SPEC §5.6, §6.12 "App kill or death resumes at the phase start with
 * `phaseCarry`"), else `RunDoc.carry`. A fresh copy.
 */
export function startCarryOf(doc: Readonly<RunDoc>): HeroCarry {
  const c = doc.current.bossPhase !== undefined && doc.current.phaseCarry ? doc.current.phaseCarry : doc.carry;
  return copyCarry(c);
}

/**
 * The Vigil hidden (`vigil` flag off, the kill switch of R3) while the checkpoint stands INSIDE its arena (a save from a
 * build or device where it was on): the checkpoint moves to the room beyond the arena's door — the antechamber, entered
 * through that door, which is now the sealed Vigil gate — with the phase state dropped and the hero's carry the phase
 * carry (what a retry would have had). Kills, ground and statistics are kept. Unchanged when the checkpoint is not in
 * the layout's arena (or the layout has none). F calls it on a resume before `roomStartOf` when `vigil` is off.
 */
export function withoutVigil(doc: Readonly<RunDoc>, layout: Readonly<DungeonLayout>): RunDoc {
  const arena = layout.boss;
  if (arena === null || doc.current.roomId !== arena) return doc as RunDoc;
  const edge = layout.edges.find((e) => e.kind === 'door' && (e.a === arena || e.b === arena));
  const to = edge ? (edge.a === arena ? edge.b : edge.a) : (layout.antechamber ?? layout.entry);
  const carry = startCarryOf(doc);
  const moved = enterRoom({ ...doc, current: { ...doc.current } }, to, edge ? 'door' : 'entry', edge ? edge.id : null);
  return { ...moved, carry };
}

/** A Descent number as the progress rules read it: whole, 1..DESCENT_COUNT (a non-finite value reads as Descent I). */
function descentOf(descent: number): number {
  return Number.isFinite(descent) ? Math.min(DESCENT_COUNT, Math.max(1, Math.floor(descent))) : 1;
}

/** The later of two phases (undefined = none). */
function maxPhase(a: 1 | 2 | undefined, b: 1 | 2 | undefined): 1 | 2 | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return a >= b ? a : b;
}

/**
 * The hero broke the Vigil of Descent `descent` (SPEC §5.5, §6.12 "Rewards"): `progress.vigilKills[descent − 1] + 1`
 * (index = Descent − 1, zero-filled), floor 3 counts as cleared (`floorsCleared + 1`), the next Descent unlocks (≤ 5).
 * With the Vigil enabled F never calls `completeFloor(d, 3)` (the kill is floor 3's completion); with it hidden the Inc 2
 * rule stands (the sealed gate completes floor 3 and unlocks). Pure; the journal's `bosses` entry is the service's
 * (meta/journal.ts `recordBossKill`). A non-finite Descent counts as Descent I (never NaN into the saved progress).
 */
export function vigilKillProgress(hero: Readonly<HeroDoc>, descent: number): HeroDoc {
  const d = descentOf(descent);
  const p = hero.progress;
  const kills = Array.from({ length: Math.max(p.vigilKills.length, d) }, (_, i) => wholeCount(p.vigilKills[i]));
  kills[d - 1] += 1;
  return {
    ...hero,
    progress: { ...p, vigilKills: kills, floorsCleared: p.floorsCleared + 1, descentsUnlocked: Math.max(p.descentsUnlocked, Math.min(DESCENT_COUNT, d + 1)) },
  };
}

/** Vigil kills of Descent `descent` (0 when none; index = Descent − 1). */
export function vigilKillsOn(hero: Readonly<HeroDoc>, descent: number): number {
  return wholeCount(hero.progress.vigilKills[descentOf(descent) - 1]);
}

const wholeCount = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

function copyCarry(c: Readonly<HeroCarry>): HeroCarry {
  return { ...c, slotCooldowns: [...c.slotCooldowns] as HeroCarry['slotCooldowns'], powerCooldowns: { ...c.powerCooldowns } };
}

/** The hero died in the Ossuary (SPEC §5.6): `ledger.attempt + 1` (it seeds world.rng only) and `progress.deaths + 1`. */
export function noteDeathHero(hero: Readonly<HeroDoc>): HeroDoc {
  return { ...hero, ledger: { ...hero.ledger, attempt: hero.ledger.attempt + 1 }, progress: { ...hero.progress, deaths: hero.progress.deaths + 1 } };
}

/**
 * HeroDoc.lastExpedition of an expedition that ended `end` (the Chapel footer, SPEC §7.2). `doc` = the last checkpoint
 * (null when none was written), `stats` = the expedition's final statistics (F's), `run` = its ledger run. The best find
 * is named from the hero's items (null when it is no longer held: left behind or salvaged).
 */
export function lastExpeditionRecord(o: {
  doc: Readonly<RunDoc> | null; stats: Readonly<ExpeditionStats>; run: number; hero: Readonly<HeroDoc>;
  end: LastExpeditionRecord['end']; endedAt: number; descent?: number;
}): LastExpeditionRecord {
  const s = o.stats;
  const items: Partial<Record<Rarity, number>> = {};
  for (const [r, n] of Object.entries(s.itemsByRarity) as [Rarity, number][]) if (n > 0) items[r] = n;
  const best = s.bestFindUid ? locateItem(o.hero, s.bestFindUid) : null;
  const floorTime = s.floorSec.reduce((a, b) => a + b, 0);
  return {
    run: o.run, descent: o.doc?.descent ?? o.descent ?? 1, floorReached: o.doc?.floor ?? 1, roomsCleared: s.roomsCleared,
    timeSec: o.doc ? Math.max(o.doc.playSec, floorTime) : floorTime, deaths: s.deaths, itemsByRarity: items,
    bestFind: best ? { name: itemTitle(best.item), rarity: best.item.rarity } : null,
    end: o.end, endedAt: o.endedAt,
  };
}

function union(a: readonly number[], b: readonly number[]): number[] {
  const out = [...a];
  for (const x of b) if (!out.includes(x)) out.push(x);
  return out;
}

/** Dense copy of a sparse visits array (absent = 0), so JSON never writes `null` holes. */
function fill(v: readonly number[]): number[] {
  return Array.from({ length: v.length }, (_, i) => v[i] ?? 0);
}

function cloneStats(s: Readonly<ExpeditionStats>): ExpeditionStats {
  return { ...s, itemsByRarity: { ...s.itemsByRarity }, floorSec: [...s.floorSec] };
}
