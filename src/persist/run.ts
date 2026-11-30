/**
 * The expedition checkpoint store `hc.run.<heroId>` (SPEC §8.1, §8.2, §8.5, §8.7; RunDoc version 1; Inc 2). Owner: C.
 *
 * A SaveStore (A/B slots, checksum, newer-build protection, cached write path) whose `validate` repairs a stored RunDoc
 * field by field (`sanitizeRunDoc`): ids and counters clamped to whole numbers, lists de-duplicated, the arrival and
 * presentation enums defaulted, the carry clamped, ground items repaired by persist/items.ts (an unidentifiable item is
 * dropped, an unknown base kept raw) and capped at RUN_GROUND_MAX. A value that is not an Ossuary checkpoint (not an
 * object, another `dungeonId`, no run / seed / Descent / floor / current room) is rejected (the other slot is tried).
 * `defaults()` is null: the store never invents a checkpoint.
 *
 * The validator NEVER judges staleness (`run` vs HeroDoc.ledger.run) or the build's dungeon versions: that is
 * `checkRunDoc` (meta/expedition.ts) at resume / start, never at load (SPEC §8.2 r2.6, §2.6 kill switch: a hidden
 * `ossuary` flag keeps the checkpoint untouched).
 *
 * Like the hero and account stores it refuses to overwrite a record another app instance wrote after this one loaded
 * or saved (`refuseExternalWrites`, two tabs). Write order (ProfileService): hero → run → account. An ended or
 * abandoned expedition is removed with `SaveStore.remove()` (a value of null cannot be stored, because a rejected slot
 * falls back to the other one), which keeps both protections of a save: it is refused when another instance wrote the
 * checkpoint since (two tabs: that instance's live expedition survives, this one turns read only) and never deletes a
 * newer build's slot. HeroDoc.lastExpedition.run marks a leftover slot of an ended run.
 * Debug saves (?devSave=1) use the `hc.dev.` prefix: `hc.dev.run.<heroId>`.
 *
 * persist may import only meta/types.ts (types, numeric constants) and sim item / sim types as types
 * (tests/arch-boundaries.test.ts), so this file is self-contained.
 */
import type { ExpeditionStats, HeroCarry, PresentationMode, RoomArrival, RunDoc } from '../meta/types';
import { FULL_CHARGES, RUN_DOC_VERSION, RUN_GROUND_MAX } from '../meta/types';
import type { ProfilePrefix } from './hero';
import { bool, int, num, obj, sanitizeItem, str } from './items';
import { SaveStore } from './save';
import type { KeyValueStorage } from './storage';

/** SaveStore version of the run document (meta/types.ts RUN_DOC_VERSION). */
export const RUN_SAVE_VERSION = RUN_DOC_VERSION;

/** `${prefix}run.${heroId}`: 'hc.run.<id>' (owner), 'hc.dev.run.<id>' (debug saves). */
export function runKey(heroId: string, prefix: ProfilePrefix = 'hc.'): string {
  return `${prefix}run.${heroId}`;
}

const ARRIVALS: readonly RoomArrival[] = ['entry', 'door', 'trapdoor', 'ladder', 'respawn'];
const RARITY_KEYS = ['common', 'magic', 'rare', 'legendary', 'set', 'mythic'] as const;
const COUNTERS = ['kills', 'elites', 'roomsCleared', 'encountersCleared', 'floorsCleared', 'secretsFound', 'chestsOpened',
  'deaths', 'damageDealt', 'damageTaken', 'ash', 'embers', 'tears', 'xp', 'levels'] as const;
/** Room, chest, spawn and edge ids are small non-negative integers (a 5 × 4 grid holds ≤ 20 rooms, SPEC §6.5). */
const ID_MAX = 9_999;
const BIG = 1e12;

/** Whole numbers in [0, ID_MAX], first occurrence kept (a non-list → []). */
function idList(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  for (const x of v) {
    if (typeof x !== 'number' || !Number.isFinite(x)) continue;
    const n = Math.floor(x);
    if (n < 0 || n > ID_MAX || out.includes(n)) continue;
    out.push(n);
  }
  return out;
}

/** Non-negative finite numbers (a non-list → []); `whole` floors them. Length kept ≤ max. */
function numList(v: unknown, whole: boolean, max = 64): number[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, max).map((x) => {
    const n = Math.max(0, num(x, 0));
    return whole ? Math.floor(n) : n;
  });
}

/**
 * A repaired carry. Missing fields mean full vitals: life 100 %, every flask and dodge charge (FULL_CHARGES, clamped by
 * `applyCarry` to the hero's maxima, as `fullCarry`), Rage 0, nothing on cooldown. A present value is clamped.
 */
export function sanitizeCarry(raw: unknown): HeroCarry {
  const o = obj(raw) ?? {};
  const cds = Array.isArray(o.slotCooldowns) ? o.slotCooldowns : [];
  const powers: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(o.powerCooldowns) ?? {})) if (typeof v === 'number' && Number.isFinite(v) && v > 0) powers[k] = v;
  const cd = (i: number): number => Math.max(0, num(cds[i], 0));
  return {
    lifeFrac: Math.max(0, Math.min(1, num(o.lifeFrac, 1))),
    rage: Math.max(0, num(o.rage, 0)),
    potions: int(o.potions, FULL_CHARGES, 0, FULL_CHARGES),
    potionFill: Math.max(0, Math.min(1, num(o.potionFill, 0))),
    dodgeCharges: int(o.dodgeCharges, FULL_CHARGES, 0, FULL_CHARGES),
    dodgeRecharge: Math.max(0, num(o.dodgeRecharge, 0)),
    slotCooldowns: [cd(0), cd(1), cd(2)],
    powerCooldowns: powers,
  };
}

/** Repaired ExpeditionStats (every counter ≥ 0; unknown rarities dropped). */
export function sanitizeExpeditionStats(raw: unknown): ExpeditionStats {
  const o = obj(raw) ?? {};
  const ir = obj(o.itemsByRarity) ?? {};
  const items = {} as ExpeditionStats['itemsByRarity'];
  for (const r of RARITY_KEYS) items[r] = int(ir[r], 0, 0, BIG);
  const out = { itemsByRarity: items, bestFindUid: str(o.bestFindUid), floorSec: numList(o.floorSec, false, 16) } as ExpeditionStats;
  for (const k of COUNTERS) out[k] = Math.max(0, num(o[k], 0));
  return out;
}

/**
 * A repaired RunDoc, or null when the value is not an Ossuary checkpoint (see module doc). `dropped` counts ground items
 * that could not be identified.
 */
export function sanitizeRunDoc(raw: unknown, dropped?: { items: number }): RunDoc | null {
  const o = obj(raw);
  if (!o || o.dungeonId !== 'ossuary') return null;
  const cur = obj(o.current);
  const rs = o.runSeed;
  if (!cur || typeof rs !== 'number' || !Number.isFinite(rs) || typeof o.run !== 'number' || !Number.isFinite(o.run)) return null;
  if (typeof cur.roomId !== 'number' || !Number.isFinite(cur.roomId) || cur.roomId < 0) return null;
  if (typeof o.descent !== 'number' || typeof o.floor !== 'number') return null;
  const rooms = obj(o.rooms) ?? {};
  const killed: RunDoc['rooms']['killed'] = [];
  for (const k of Array.isArray(rooms.killed) ? rooms.killed : []) {
    const ko = obj(k);
    if (!ko || typeof ko.roomId !== 'number' || !Number.isFinite(ko.roomId)) continue;
    const roomId = int(ko.roomId, 0, 0, ID_MAX);
    const spawns = idList(ko.spawns);
    if (spawns.length === 0) continue;
    const prev = killed.find((x) => x.roomId === roomId);
    if (prev) { for (const s of spawns) if (!prev.spawns.includes(s)) prev.spawns.push(s); } else killed.push({ roomId, spawns });
  }
  const roomId = int(cur.roomId, 0, 0, ID_MAX);
  // The current room's kills live in current.killedSpawns only (a listed copy is folded into it below).
  const ownSaved = killed.find((k) => k.roomId === roomId)?.spawns ?? [];
  const visits = numList(rooms.visits, true);
  const fromDoor = typeof cur.fromDoor === 'number' && Number.isFinite(cur.fromDoor) && cur.fromDoor >= 0 ? int(cur.fromDoor, 0, 0, ID_MAX) : null;
  const arrivalRaw = cur.arrival as RoomArrival;
  const arrival: RoomArrival = ARRIVALS.includes(arrivalRaw) ? arrivalRaw : fromDoor !== null ? 'door' : 'entry';
  const current: RunDoc['current'] = {
    roomId,
    fromDoor: arrival === 'door' ? fromDoor : null,
    arrival,
    visit: int(cur.visit, visits[roomId] ?? 1, 0, BIG),
    killedSpawns: idList([...idList(cur.killedSpawns), ...ownSaved]),
  };
  if (cur.bossPhase === 1 || cur.bossPhase === 2) current.bossPhase = cur.bossPhase;
  if (obj(cur.phaseCarry)) current.phaseCarry = sanitizeCarry(cur.phaseCarry);
  const ground: RunDoc['ground'] = [];
  const seen = new Set<string>();
  let lost = 0;
  for (const g of Array.isArray(o.ground) ? o.ground : []) {
    const go = obj(g);
    const item = go ? sanitizeItem(go.item) : null;
    if (!go || !item) { lost++; continue; }
    if (seen.has(item.uid) || ground.length >= RUN_GROUND_MAX) continue;
    seen.add(item.uid);
    ground.push({ item, x: num(go.x, 0), y: num(go.y, 0), roomId: int(go.roomId, 0, 0, ID_MAX) });
  }
  if (dropped) dropped.items += lost;
  const presentation: PresentationMode = o.presentation === 'floor' ? 'floor' : 'chamber';
  return {
    dungeonId: 'ossuary',
    genVersion: int(o.genVersion, 0, 0, BIG),
    contentHash: typeof o.contentHash === 'string' ? o.contentHash : '',
    encounterVersion: int(o.encounterVersion, 0, 0, BIG),
    presentation,
    runSeed: Math.floor(rs) >>> 0,
    run: int(o.run, 0, 0, BIG),
    descent: int(o.descent, 1, 1, 5),
    floor: int(o.floor, 1, 1, 9),
    areaLevels: numList(o.areaLevels, true, 9).map((a) => Math.max(1, Math.min(100, a))),
    rooms: {
      cleared: idList(rooms.cleared), visited: idList(rooms.visited), chestsOpened: idList(rooms.chestsOpened),
      fontsUsed: idList(rooms.fontsUsed), secretRevealed: bool(rooms.secretRevealed, false),
      killed: killed.filter((k) => k.roomId !== roomId),
      visits,
    },
    current,
    ground,
    carry: sanitizeCarry(o.carry),
    stats: sanitizeExpeditionStats(o.stats),
    floorStats: sanitizeExpeditionStats(o.floorStats),
    playSec: Math.max(0, num(o.playSec, 0)),
    startedAt: Math.max(0, num(o.startedAt, 0)),
  };
}

/** `SaveStore` of one hero's expedition checkpoint. `defaults()` is null (no expedition stored). */
export function createRunStore(heroId: string, opts: { storage?: KeyValueStorage; prefix?: ProfilePrefix } = {}): SaveStore<RunDoc | null> {
  return new SaveStore<RunDoc | null>({
    key: runKey(heroId, opts.prefix),
    version: RUN_SAVE_VERSION,
    defaults: () => null,
    validate: (data) => sanitizeRunDoc(data),
    legacyKey: null,
    storage: opts.storage,
    // Two app instances (tabs) on one storage: the stale one is refused instead of overwriting (save.ts).
    refuseExternalWrites: true,
  });
}
