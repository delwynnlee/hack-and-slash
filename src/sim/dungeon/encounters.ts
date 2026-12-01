/**
 * Encounter runtime of the room director v0 (SPEC §6.7–6.8; owner: stream B). One sealed encounter = an
 * `EncounterPlan` of packs: pack 1 triggers on start, later packs on `{ remainingAtMost, orAfterSec }`.
 * Courtyard Spoils (Inc 1) runs six of them in sequence in one room; the Ossuary chambers (Inc 2) run one per
 * combat / elite room with the same code.
 *
 *  - Arrivals of a triggered pack are queued like a Hollow lab wave (first after 0.3 s, spread over 2 s; husks
 *    first, the elite last) and placed with sim/spawn.ts (`arrivalPoint`, ≥ 5 u from the hero, the planned
 *    socket first). Husks rise, everything else steps out of a portal.
 *  - Every arrival is built by `createEnemy` with the world's area level (`areaLevel`, SPEC §5.5) and its rank,
 *    then registered as a loot source (`registerLootSource`, SPEC §4.2 step 1) with its drop key; summons are
 *    never registered (they are created by the Bone Caller, not here).
 *  - `livingHostiles` counts every living enemy of the world (summons included), exactly like the lab
 *    director: a chamber / the courtyard holds one active encounter at a time (SPEC §6.8).
 *  - `encounterPending` = queued arrivals + the defs of packs not yet triggered, so `enemiesRemainingInWave`
 *    blocks last stand while pack 2 is still to come (SPEC §6.8).
 *
 * Deterministic: planning never draws `world.rng` (keyed streams only); spawning draws `world.rng` exactly as
 * the lab does (spot jitter, husk speed variance). No allocation per step besides the spawns themselves.
 */
import type { Vec2 } from '../../core/math';
import type { Rng } from '../../core/rng';
import {
  COURTYARD_PACING, ELITE_THREAT, FILLER_DEF, THREAT_COST,
} from '../../content/dungeons/courtyard';
import type { CourtyardMotif } from '../../content/dungeons/courtyard';
import {
  OSSUARY_BUDGETS, OSSUARY_ELITE_WEIGHTS, OSSUARY_KEEPERS, OSSUARY_KNIGHT_CAP, OSSUARY_MOTIFS, STRAGGLER_MOTIF,
} from '../../content/dungeons/ossuary/encounters';
import type { OssuaryMotif } from '../../content/dungeons/ossuary/encounters';
import { UNLIT_TAG } from '../../content/dungeons/ossuary/theme';
import { rollEliteModifier } from '../enemies/elites';
import type { EliteModifierId } from '../enemies/elites';
import { createEnemy } from '../enemies/factory';
import { TIER_DELIVERY } from '../arena/waves';
import { registerLootSource } from '../loot/runtime';
import { MIN_SPAWN_DISTANCE, arrivalPoint } from '../spawn';
import type { ArrivalCursor } from '../spawn';
import type { Entity, WorldLike } from '../types';
import type { EncounterPlan, RoomInstance, SpawnSocket } from './types';

type PackDef = EncounterPlan['packs'][number]['defs'][number];

/** Arrival delivery of every dungeon pack: the lab's Hollow trickle (SPEC §6.7 "rise styles from TIER_DELIVERY.hollow"). */
const DELIVERY = TIER_DELIVERY.hollow;

/** Threat cost of one def (SPEC §6.7); an elite adds ELITE_THREAT. Unknown defs cost 1. */
export function threatCost(defId: string, elite = false): number {
  return (THREAT_COST[defId] ?? 1) + (elite ? ELITE_THREAT : 0);
}

/** Total threat of a plan (every pack). */
export function planThreat(plan: EncounterPlan): number {
  let n = 0;
  for (const p of plan.packs) for (const d of p.defs) n += threatCost(d.defId, d.elite !== undefined);
  return n;
}

/** Number of foes a plan spawns (summons not included). */
export function planSize(plan: EncounterPlan): number {
  let n = 0;
  for (const p of plan.packs) n += p.defs.length;
  return n;
}

// ───────────────────────────── planning (pure) ─────────────────────────────

/** Socket candidates of a def, in arrival order: husks rise points then gates; others gates (else every socket). */
export function socketsFor(sockets: readonly SpawnSocket[], defId: string): SpawnSocket[] {
  const rises = defId === FILLER_DEF;
  const out: SpawnSocket[] = [];
  if (rises) for (const s of sockets) if (s.group === 'rise') out.push(s);
  for (const s of sockets) if (s.group === 'gate') out.push(s);
  if (out.length === 0) for (const s of sockets) out.push(s);
  return out;
}

/**
 * The units of one motif at `budget`: every core unit whose `minBudget` ≤ budget (while it fits), then husks
 * up to the budget. Core units first (their order is the split order of `packsOf`).
 */
export function motifUnits(motif: CourtyardMotif, budget: number): string[] {
  const out: string[] = [];
  let left = budget;
  for (const c of motif.core) {
    const cost = threatCost(c.defId);
    if (budget >= c.minBudget && cost <= left) { out.push(c.defId); left -= cost; }
  }
  for (; left > 0; left--) out.push(FILLER_DEF);
  return out;
}

/**
 * Split `units` (core first) into packs: one pack up to `onePackMaxBudget`, else two (SPEC §6.7): pack 1 takes
 * units in order while it stays within ⌈budget / 2⌉ (at least one), pack 2 the rest. Within each pack the
 * delivery order is husks first, then the rest in order (the lab's "fodder first"); the elite comes last.
 */
export function packsOf(units: readonly string[], budget: number): string[][] {
  if (budget <= COURTYARD_PACING.onePackMaxBudget || units.length < 2) return [fodderFirst(units)];
  const target = Math.ceil(budget / 2);
  const a: string[] = [], b: string[] = [];
  let cost = 0;
  for (const u of units) {
    const c = threatCost(u);
    if (b.length === 0 && (a.length === 0 || cost + c <= target)) { a.push(u); cost += c; } else b.push(u);
  }
  return b.length > 0 ? [fodderFirst(a), fodderFirst(b)] : [fodderFirst(a)];
}

function fodderFirst(units: readonly string[]): string[] {
  const out: string[] = [];
  for (const u of units) if (u === FILLER_DEF) out.push(u);
  for (const u of units) if (u !== FILLER_DEF) out.push(u);
  return out;
}

/**
 * Build an EncounterPlan from unit lists: sockets assigned round-robin over each def's candidates from a
 * start drawn from `rng` (the lab's per-wave cursor), the elite (if any) appended to pack 1 with its modifier.
 */
export function buildPlan(
  rng: Rng, motif: string, budget: number, packs: readonly (readonly string[])[], sockets: readonly SpawnSocket[],
  elite: { defId: string; modifier: EliteModifierId } | null,
): EncounterPlan {
  const start = rng.int(0, 7);
  let i = 0;
  const socketOf = (defId: string): number => {
    const c = socketsFor(sockets, defId);
    const s = c.length > 0 ? c[(start + i) % c.length].id : -1;
    i++;
    return s;
  };
  const out: EncounterPlan['packs'] = [];
  packs.forEach((units, k) => {
    const defs: PackDef[] = units.map((defId) => ({ defId, socket: socketOf(defId) }));
    if (k === 0 && elite) defs.push({ defId: elite.defId, socket: socketOf(elite.defId), elite: elite.modifier });
    out.push({
      defs,
      trigger: k === 0 ? 'enter' : { remainingAtMost: COURTYARD_PACING.pack2RemainingAtMost, orAfterSec: COURTYARD_PACING.pack2AfterSec },
    });
  });
  if (out.length === 0 && elite) out.push({ defs: [{ defId: elite.defId, socket: socketOf(elite.defId), elite: elite.modifier }], trigger: 'enter' });
  const total = elite ? budget + threatCost(elite.defId, true) : budget;
  return { budget: total, motif, packs: out };
}

// ───────────────────────────── runtime ─────────────────────────────

/** How the runtime spawns for one room. */
export interface EncounterHost {
  /** Area level of every spawn (SPEC §5.5). */
  areaLevel: number;
  roomId: number;
  sockets: readonly SpawnSocket[];
  /** Shared arrival cursor (sim/spawn.ts). */
  cursor: ArrivalCursor;
  /** Drop key of spawn `spawnIndex` (0-based over the plan's defs in pack order), SPEC §2.7. */
  dropKey(spawnIndex: number): string;
  /** Spawn indices that must not spawn (killed before a death, SPEC §5.6; Inc 2). */
  skip?: ReadonlySet<number>;
  /**
   * Inc 2 (Ossuary): place an arrival (≥ 4 u from the hero and every door, SPEC §6.7) instead of the courtyard's
   * `arrivalPoint` rule. Absent = the Inc 1 behaviour (the courtyard is unchanged).
   */
  place?(w: WorldLike, def: PackDef): Vec2;
  /** Inc 2: called with each spawned foe and its plan spawn index (the Ossuary director tracks kills by index). */
  onSpawn?(e: Entity, spawnIndex: number): void;
}

interface QueuedArrival { def: PackDef; spawnIndex: number; at: number }

export interface EncounterRuntime {
  readonly plan: EncounterPlan;
  /** world.time the encounter started. */
  readonly startedAt: number;
  /** Index of the next pack to trigger (plan.packs.length = all triggered). */
  nextPack: number;
  /** world.time the last pack triggered. */
  packAt: number;
  queue: QueuedArrival[];
  /** Index of the next queued arrival to spawn. */
  next: number;
  /** Defs of packs not yet triggered. */
  untriggered: number;
  /** Entities this encounter spawned (in spawn order). */
  readonly spawned: Entity[];
  cleared: boolean;
}

/** Spawn index of the first def of each pack (defs are numbered in pack order). */
function packBase(plan: EncounterPlan, k: number): number {
  let n = 0;
  for (let i = 0; i < k; i++) n += plan.packs[i].defs.length;
  return n;
}

function triggerPack(w: WorldLike, enc: EncounterRuntime, host: EncounterHost): void {
  const k = enc.nextPack;
  const pack = enc.plan.packs[k];
  enc.nextPack++;
  enc.packAt = w.time;
  enc.untriggered -= pack.defs.length;
  const base = packBase(enc.plan, k);
  const n = pack.defs.length;
  for (let i = 0; i < n; i++) {
    const spawnIndex = base + i;
    if (host.skip?.has(spawnIndex)) continue;
    const at = w.time + DELIVERY.firstDelay + (n > 1 ? (i / (n - 1)) * DELIVERY.spread : 0);
    enc.queue.push({ def: pack.defs[i], spawnIndex, at });
  }
}

/** Start an encounter now: pack 1 triggers at once (its arrivals start after the delivery delay). */
export function beginEncounter(w: WorldLike, plan: EncounterPlan, host: EncounterHost): EncounterRuntime {
  const enc: EncounterRuntime = {
    plan, startedAt: w.time, nextPack: 0, packAt: w.time, queue: [], next: 0, untriggered: planSize(plan), spawned: [], cleared: false,
  };
  if (plan.packs.length > 0) triggerPack(w, enc, host);
  return enc;
}

/** Queued arrivals not yet spawned plus the defs of untriggered packs. */
export function encounterPending(enc: EncounterRuntime): number {
  return enc.queue.length - enc.next + enc.untriggered;
}

/** Living hostile enemies of the world (summons included; dummies and the dead excluded). */
export function livingHostiles(w: WorldLike): number {
  let n = 0;
  const ents = w.entities;
  for (let i = 0; i < ents.length; i++) {
    const e = ents[i];
    if (e.kind === 'enemy' && e.team === 'enemy' && e.alive && !e.remove) n++;
  }
  return n;
}

function heroPos(w: WorldLike): Vec2 {
  const p = w.player();
  return p ? p.pos : w.map.playerSpawn;
}

function spawnArrival(w: WorldLike, enc: EncounterRuntime, host: EncounterHost, a: QueuedArrival): Entity {
  const def = a.def;
  let pos: Vec2;
  if (host.place) pos = host.place(w, def);
  else {
    const candidates = socketsFor(host.sockets, def.defId);
    const pool: Vec2[] = candidates.length > 0 ? candidates.map((s) => s.pos) : w.map.enemySpawns;
    const planned = candidates.findIndex((s) => s.id === def.socket);
    if (planned >= 0) host.cursor.cursor = planned;
    pos = arrivalPoint(w, host.cursor, def.defId, heroPos(w), pool, 0, MIN_SPAWN_DISTANCE);
  }
  const elite = def.elite !== undefined;
  const e = createEnemy(w, def.defId, pos, {
    elite, modifier: def.elite, spawnStyle: def.defId === FILLER_DEF ? 'rise' : 'portal',
    areaLevel: host.areaLevel, rank: elite ? 'elite' : 'normal',
  });
  registerLootSource(e, { kind: elite ? 'elite' : 'kill', key: host.dropKey(a.spawnIndex), pos: { x: e.pos.x, y: e.pos.y }, roomId: host.roomId });
  enc.spawned.push(e);
  host.onSpawn?.(e, a.spawnIndex);
  return e;
}

/**
 * One step of an active encounter: trigger due packs, spawn due arrivals. Returns true when the encounter is
 * cleared this step (every pack triggered and spawned, no hostile alive); it then stays cleared.
 */
export function stepEncounter(w: WorldLike, enc: EncounterRuntime, host: EncounterHost): boolean {
  if (enc.cleared) return false;
  const plan = enc.plan;
  // Later packs: once the earlier arrivals are all out, on "≤ N remain" or the timer (SPEC §6.7).
  while (enc.nextPack < plan.packs.length && enc.next >= enc.queue.length) {
    const t = plan.packs[enc.nextPack].trigger;
    if (t === 'enter') { triggerPack(w, enc, host); continue; }
    const remaining = livingHostiles(w) + (enc.queue.length - enc.next);
    if (remaining <= t.remainingAtMost || w.time - enc.packAt >= t.orAfterSec - 1e-9) triggerPack(w, enc, host);
    else break;
  }
  while (enc.next < enc.queue.length && enc.queue[enc.next].at <= w.time + 1e-9) spawnArrival(w, enc, host, enc.queue[enc.next++]);
  if (encounterPending(enc) === 0 && livingHostiles(w) === 0) {
    enc.cleared = true;
    return true;
  }
  return false;
}

/**
 * Write `director.enemiesAlive` (living hostiles) and `director.enemiesRemainingInWave` (alive + pending of the
 * ACTIVE encounter; `enc` null or cleared = none) exactly as the lab director does every step (SPEC §6.8).
 * Returns the remaining count (the HUD's `dungeon.remaining`).
 */
export function writeEncounterCounts(w: WorldLike, enc: EncounterRuntime | null): number {
  const d = w.director;
  const alive = livingHostiles(w);
  d.enemiesAlive = alive;
  d.enemiesRemainingInWave = alive + (enc && !enc.cleared ? encounterPending(enc) : 0);
  return d.enemiesRemainingInWave;
}

/** Drop the queue (defeat): nothing more spawns; untriggered packs are forgotten. */
export function abortEncounter(enc: EncounterRuntime): void {
  enc.queue.length = 0;
  enc.next = 0;
  enc.untriggered = 0;
  enc.nextPack = enc.plan.packs.length;
}

// ───────────────────────────── Ossuary planning (Inc 2, SPEC §6.7; pure, keyed streams) ─────────────────────────────

/**
 * The units of an Ossuary motif at `budget` on `floor`: every core unit whose `minBudget` (and `minFloor`) allows it
 * while it fits and the room's knight cap holds (`knightsLeft`, the elite counted by the caller), then husks.
 */
export function ossuaryMotifUnits(motif: OssuaryMotif, budget: number, floor: number, knightsLeft: number): string[] {
  const out: string[] = [];
  let left = budget, kn = knightsLeft;
  for (const c of motif.core) {
    if (c.minFloor !== undefined && floor < c.minFloor) continue;
    const cost = threatCost(c.defId);
    if (budget < c.minBudget || cost > left) continue;
    if (c.defId === 'grave_knight') { if (kn <= 0) continue; kn--; }
    out.push(c.defId);
    left -= cost;
  }
  for (; left > 0; left--) out.push(FILLER_DEF);
  return out;
}

/** Socket candidates of an Ossuary def: the elite at its `E` anchor; pack 1 at groups a / b, pack 2 at c / d; else any. */
export function ossuarySocketsFor(sockets: readonly SpawnSocket[], pack: number, elite: boolean): SpawnSocket[] {
  if (elite) {
    const anchors = sockets.filter((s) => s.group === 'elite');
    if (anchors.length > 0) return anchors;
  }
  const want = pack === 0 ? ['a', 'b'] : ['c', 'd'];
  let out = sockets.filter((s) => want.includes(s.group));
  if (out.length === 0) out = sockets.filter((s) => s.group !== 'elite');
  if (out.length === 0) out = sockets.slice();
  return out;
}

function ossuaryPlan(
  rng: Rng, motif: string, budget: number, packs: readonly (readonly string[])[], sockets: readonly SpawnSocket[],
  elite: { defId: string; modifier: EliteModifierId } | null,
): EncounterPlan {
  const start = rng.int(0, 7);
  let i = 0;
  const socketOf = (pack: number, isElite: boolean): number => {
    const c = ossuarySocketsFor(sockets, pack, isElite);
    const s = c.length > 0 ? c[(start + i) % c.length].id : -1;
    i++;
    return s;
  };
  const out: EncounterPlan['packs'] = packs.map((units, k) => {
    const defs: PackDef[] = units.map((defId) => ({ defId, socket: socketOf(k, false) }));
    if (k === 0 && elite) defs.push({ defId: elite.defId, socket: socketOf(0, true), elite: elite.modifier });
    return {
      defs,
      trigger: k === 0 ? 'enter' as const : { remainingAtMost: OSSUARY_BUDGETS.pack2RemainingAtMost, orAfterSec: OSSUARY_BUDGETS.pack2AfterSec },
    };
  });
  return { budget, motif, packs: out };
}

/** The motifs a room may draw on `floor`. */
function motifsFor(floor: number): readonly OssuaryMotif[] {
  return OSSUARY_MOTIFS.filter((m) => floor >= m.minFloor);
}

/** One pack up to the one-pack budget, else two (SPEC §6.7), split like `packsOf`. */
function splitPacks(units: readonly string[], budget: number): string[][] {
  if (budget <= OSSUARY_BUDGETS.onePackMaxBudget || units.length < 2) return [fodderFirst(units)];
  return packsOf(units, budget);
}

/**
 * The EncounterPlan of one Ossuary room (SPEC §6.7), or null (entry, exit, antechamber, arena, font, a floor-1 secret — floors 2–3 hold the keepers —, an unguarded treasure room, a
 * transit room without stragglers). `rng` is the floor stream's `fork('enc:' + roomId)` (SPEC §2.7); the draws are, in
 * order: (treasure) the guard chance, (transit) the straggler count, (elite) the elite and its modifier, then the motif,
 * then the socket start. Pure.
 */
export function planOssuaryRoom(
  rng: Rng, room: Pick<RoomInstance, 'role' | 'cells' | 'tags' | 'spawns'>, floor: number,
): EncounterPlan | null {
  const B = OSSUARY_BUDGETS;
  const f = Math.min(3, Math.max(1, Math.floor(floor)));
  const cap = OSSUARY_KNIGHT_CAP[f - 1];
  switch (room.role) {
    case 'combat': {
      const wide = room.cells.w * room.cells.h > 1;
      const budget = (wide ? B.combat2x1 : B.combat1x1) + (room.tags.includes(UNLIT_TAG) ? B.unlitBonus : 0);
      const motif = rng.weighted(motifsFor(f), (m) => m.weight);
      const units = ossuaryMotifUnits(motif, budget, f, cap);
      return ossuaryPlan(rng, motif.id, budget, splitPacks(units, budget), room.spawns, null);
    }
    case 'elite': {
      const defId = rng.weighted(OSSUARY_ELITE_WEIGHTS, (e) => e.weight).defId;
      const modifier = rollEliteModifier(rng);
      const escorts = B.eliteEscortBase + B.eliteEscortPerFloor * (f - 1);
      const motif = rng.weighted(motifsFor(f), (m) => m.weight);
      const units = ossuaryMotifUnits(motif, escorts, f, cap - (defId === 'grave_knight' ? 1 : 0));
      const total = escorts + threatCost(defId, true);
      let packs: string[][];
      if (total <= B.onePackMaxBudget || units.length < 2) packs = [fodderFirst(units)];
      else {
        const k = Math.floor(units.length / 2);
        packs = [fodderFirst(units.slice(0, k)), fodderFirst(units.slice(k))];
      }
      return ossuaryPlan(rng, motif.id, total, packs, room.spawns, { defId, modifier });
    }
    case 'treasure': {
      if (!rng.chance(B.treasureGuardChance)) return null;
      const motif = rng.weighted(motifsFor(f), (m) => m.weight);
      const units = ossuaryMotifUnits(motif, B.treasureGuard, f, cap);
      return ossuaryPlan(rng, motif.id, B.treasureGuard, [fodderFirst(units)], room.spawns, null);
    }
    case 'transit': {
      const n = rng.int(B.transitStragglersMin, B.transitStragglersMax);
      if (n <= 0) return null;
      return ossuaryPlan(rng, STRAGGLER_MOTIF, n, [Array.from({ length: n }, () => FILLER_DEF)], room.spawns, null);
    }
    case 'secret': {
      // Inc 3: the ossuary keepers (floors 2–3; ENCOUNTER_VERSION 2).
      if (f < OSSUARY_KEEPERS.minFloor || room.spawns.length === 0) return null;
      const n = OSSUARY_KEEPERS.count;
      return ossuaryPlan(rng, OSSUARY_KEEPERS.motif, n, [Array.from({ length: n }, () => FILLER_DEF)], room.spawns, null);
    }
    default:
      return null;
  }
}

/** True if a room with this plan seals its doors (combat, elite, a guarded treasure room); transit stragglers never seal. */
export function sealsDoors(role: RoomInstance['role'], plan: EncounterPlan | null): boolean {
  return plan !== null && (role === 'combat' || role === 'elite' || role === 'treasure');
}

/**
 * `PlacedDoor.sealable` of a room (Inc 3): its doors seal when its encounter does (`sealsDoors`) or when it is the Vigil's
 * arena (role 'boss': "doors seal on entry", SPEC §6.12 — the fight is the director's, not an EncounterPlan, so it never
 * counts as a sealed encounter in `ExpeditionStats.encountersCleared`).
 */
export function roomSeals(role: RoomInstance['role'], plan: EncounterPlan | null): boolean {
  return role === 'boss' || sealsDoors(role, plan);
}

/** Knights in a plan (tests: the per-floor cap). */
export function planKnights(plan: EncounterPlan): number {
  let n = 0;
  for (const p of plan.packs) for (const d of p.defs) if (d.defId === 'grave_knight') n++;
  return n;
}
