/**
 * Ossuary floor runner for `dungeon.sim` (SPEC §1.4, §6.8; M2_PLAN §3.3 B). Owner: stream B.
 *
 * Plays one generated floor in the CHAMBER presentation the way the shipped flow does (F's ExpeditionSession through C's
 * RunDoc ops; here the same contracts are driven directly): `roomMap` → `new World(…, chamberSeed)` → `createHero`
 * (carry across swaps) → `startDungeonRoom(RoomStart)` → `stepWorld` at 60 Hz → read `dungeon.exit` and `roomProgress`
 * → the next RoomStart (`exitTarget`). A bot (any M1 bot, wrapped in `withDungeonNav`) fights while foes live and walks
 * a full-clear tour of the floor's rooms (a depth-first tour of the door tree, the main path's next room last, so it
 * ends at the stairs / the sealed gate), opening chests and drinking from the font. With `secret` the tour detours
 * through the reliquary: the runner reveals the trapdoor the way a Sundering Slam does (a 'slam' `strikeResolved` at the
 * trapdoor, A's emitter in the shipped build) once the host room is calm.
 *
 * Time: every world's sim seconds + 0.46 s per chamber swap (fade 160 + 220 ms, SPEC §6.1, and the bake inside the black:
 * 80 ms, the chamber bake the owner's iPhone measured on Inc 1, PLAYTEST_LOG build 2066288) + 2 s per death (the rise).
 * A death (SPEC §5.6) rises at the floor entry with full vitals; the dead room keeps its killed spawns.
 * Hit-stop is skipped (a real-time pause in the game loop).
 * NOT modelled (review B-7; the human-pace factor and report v3 must cover them): loot — no loot runtime is installed, so
 * no gather cascade, walk-over / tap pickups, bag management or item decisions —, reading banners and the floor summary,
 * and any hesitation or backtracking beyond the full-clear tour. The bot is an efficient full-clearer, not a human.
 */
import { Rng } from '../../src/core/rng';
import { cancelExit, dungeonHud, interactables, roomProgress, startDungeonRoom } from '../../src/sim/dungeon/director';
import { chamberSeed, exitTarget } from '../../src/sim/dungeon/flow';
import { mapDungeonInfo, roomOf } from '../../src/sim/dungeon/layout';
import { doorArrival } from '../../src/sim/dungeon/ossuary';
import { roomMap } from '../../src/sim/dungeon/stamp';
import type { DungeonLayout, RoomArrival, RoomStart } from '../../src/sim/dungeon/types';
import { createHero, heroCarry } from '../../src/sim/hero/create';
import type { HeroCarry, HeroSpec } from '../../src/sim/hero/types';
import { rollItem, starterWeapon } from '../../src/sim/items/roll';
import type { BaseSlot, EquipSlot, ItemInstance } from '../../src/sim/items/types';
import { SIM_DT, stepWorld } from '../../src/sim/step';
import type { RoomRole, Vec2 } from '../../src/sim/types';
import { World } from '../../src/sim/world';
import { makeBot, withDungeonNav } from './bots';
import type { BotName, DungeonNavGoal } from './bots';

/** The chamber bake inside the black (the owner's iPhone, Inc 1 courtyard chamber: 77 ms; STATUS / PLAYTEST_LOG). */
export const BAKE_SEC = 0.08;
/** Seconds of one chamber swap (fade out 160 ms + the bake + fade in 220 ms, SPEC §6.1). */
export const SWAP_SEC = 0.38 + BAKE_SEC;
/** SPEC §1.4 floor-time targets (human seconds; dungeon.sim asserts them as upper bounds). */
export const TARGET_FLOOR_SEC = { p50: 300, p90: 390 } as const;
/** Below this human P50 dungeon.sim warns: floors far shorter than the 5:00 target (review B-7). */
export const LOW_PACE_WARN_SEC = 210;
/** Seconds a death costs besides the walk back (the rise, SPEC §5.6). */
export const RISE_SEC = 2;

export interface FloorRunOptions {
  /** Hero level (default: the on-curve level for the floor's area). */
  heroLevel?: number;
  /** Equip on-curve Magic gear for the area (default true). */
  gear?: boolean;
  /** Detour through the secret reliquary (default false). */
  secret?: boolean;
  /** Abort the floor after this much bot time (default 1 200 s). */
  maxSeconds?: number;
  /** Abort a single world after this much time (a stuck bot; default 240 s). */
  maxWorldSeconds?: number;
  /** Pin the hero's life (pacing probes). */
  immortal?: boolean;
  /** Debug: called after every step with the world, the room id and the intent the bot gave. */
  trace?(w: World, roomId: number, intent: ReturnType<typeof makeBot>['intent'] extends (w: World) => infer I ? I : never): void;
}

export interface RoomVisit { roomId: number; role: RoomRole; first: boolean; sec: number; kills: number; died: boolean }

export interface FloorRunResult {
  bot: BotName; seed: number; descent: number; floor: number; heroLevel: number;
  /** Bot seconds: worlds + swaps + rises. */
  seconds: number;
  swaps: number; deaths: number; kills: number;
  /** The tour reached the exit and took it. */
  done: boolean; timedOut: boolean; stuck: boolean;
  regularRooms: number; roomsCleared: number;
  visits: RoomVisit[];
  /**
   * Trapdoor exits off the tour (the bot was walking elsewhere and crossed the open hatch). The runner cancels them and
   * walks on, but counts them so dungeon.sim can assert the director never drops the hero back in unasked (QA Q1/Q22; Inc 3 R16: after a ladder the trapdoor stays disarmed for the whole chamber world, so `ladderRefalls` is 0 by construction and stays a guard).
   */
  unplannedTrapdoorExits: number;
  /** Of those, the ones in a world the hero entered by the ladder (the ladder → trapdoor ping-pong; must be 0). */
  ladderRefalls: number;
  /** Why a world did not end (stuck / timed out): the room, the hero, the foes, the HUD and the interactables. */
  note?: string;
}

/** On-curve hero level for an area (Descent I ≈ 3–5, Descent V ≈ 16–18) [est, until curve.sim's Inc 2 numbers]. */
export function onCurveLevel(area: number): number {
  return Math.min(20, Math.max(1, area + 2));
}

const GEAR_SLOTS: readonly [EquipSlot, BaseSlot][] = [
  ['helm', 'helm'], ['chest', 'chest'], ['gloves', 'gloves'], ['boots', 'boots'], ['belt', 'belt'], ['amulet', 'amulet'], ['ring1', 'ring'], ['ring2', 'ring'],
];

/** On-curve gear [est]: a Magic greatsword and a Magic item per armour / jewellery slot at item level = area. */
export function onCurveGear(area: number, heroLevel: number, seed: number): Partial<Record<EquipSlot, ItemInstance>> {
  if (area <= 1) return { weapon: starterWeapon(`curve${seed}:w`) };
  const rng = new Rng(seed * 7919 + area);
  const req = (uid: string): Parameters<typeof rollItem>[1] => ({
    uid, rarity: 'magic', itemLevel: area, source: 'kill', areaId: 'ossuary', areaLevel: area, heroLevel, playSec: 3600,
  });
  const out: Partial<Record<EquipSlot, ItemInstance>> = { weapon: rollItem(rng.fork('weapon'), { ...req(`curve${seed}:weapon`), baseId: 'greatsword' }) };
  for (const [slot, base] of GEAR_SLOTS) out[slot] = rollItem(rng.fork(slot), { ...req(`curve${seed}:${slot}`), slots: [base] });
  for (const [k, it] of Object.entries(out)) if (it && it.requiredLevel > heroLevel) delete out[k as EquipSlot];
  if (!out.weapon) out.weapon = starterWeapon(`curve${seed}:w`);
  return out;
}

interface RoomState { cleared: boolean; killed: number[]; visits: number }

/** The door tree (generation order: main path, then branches; the loop edge left out) as adjacency lists. */
function doorTree(l: DungeonLayout): Map<number, number[]> {
  const parent = new Map<number, number>();
  const find = (x: number): number => { let r = x; while (parent.has(r)) r = parent.get(r)!; return r; };
  const adj = new Map<number, number[]>(l.rooms.map((r) => [r.id, []]));
  // The Vigil's arena (floor 3, GEN_VERSION 2) is not part of a floor tour: the floor ends at the antechamber's gate
  // (the Vigil hidden: runEnd 'cleared'); the fight itself is boss.sim's (tests/balance/bossRun.ts).
  const arena = new Set(l.rooms.filter((r) => r.role === 'boss').map((r) => r.id));
  for (const e of l.edges) {
    if (e.kind !== 'door' || arena.has(e.a) || arena.has(e.b)) continue;
    const a = find(e.a), b = find(e.b);
    if (a === b) continue;
    parent.set(a, b);
    adj.get(e.a)!.push(e.b);
    adj.get(e.b)!.push(e.a);
  }
  return adj;
}

/** Full-clear tour (room ids in visit order, backtracking included), ending at the exit. */
export function floorTour(l: DungeonLayout, secret: boolean): number[] {
  const adj = doorTree(l);
  const next = new Map<number, number>();
  for (let i = 0; i + 1 < l.mainPath.length; i++) next.set(l.mainPath[i], l.mainPath[i + 1]);
  const seq: number[] = [];
  const seen = new Set<number>();
  const dfs = (u: number): void => {
    seen.add(u);
    seq.push(u);
    if (secret && u === l.secret.hostId) seq.push(l.secret.roomId, u);
    const order = (adj.get(u) ?? []).filter((v) => !seen.has(v)).sort((a, b) => (a === next.get(u) ? 1 : 0) - (b === next.get(u) ? 1 : 0));
    for (const v of order) {
      if (seen.has(v)) continue;
      dfs(v);
      if (v !== next.get(u)) seq.push(u);
    }
  };
  dfs(l.entry);
  return seq;
}

/** Tree path between two rooms (for the walk back after a death). */
function treePath(l: DungeonLayout, from: number, to: number): number[] {
  const adj = doorTree(l);
  const prev = new Map<number, number>([[from, -1]]);
  const q = [from];
  while (q.length > 0) {
    const u = q.shift()!;
    if (u === to) break;
    for (const v of adj.get(u) ?? []) if (!prev.has(v)) { prev.set(v, u); q.push(v); }
  }
  const out: number[] = [];
  for (let u = to; u !== -1 && u !== undefined; u = prev.get(u)!) out.unshift(u);
  return out;
}

/**
 * One floor of `botName` on `layout` (Descent / floor / area from the layout), seeded `seed` (bot, gear). See the
 * module doc. Pure apart from the sim itself; deterministic for the same inputs.
 */
export function runFloor(botName: BotName, layout: DungeonLayout, seed: number, opts: FloorRunOptions = {}): FloorRunResult {
  const area = layout.areaLevel;
  const heroLevel = opts.heroLevel ?? onCurveLevel(area);
  const equipped = opts.gear === false ? { weapon: starterWeapon(`curve${seed}:w`) } : onCurveGear(area, heroLevel, seed);
  const maxSec = opts.maxSeconds ?? 1200, maxWorld = opts.maxWorldSeconds ?? 240;
  let tour = floorTour(layout, !!opts.secret);
  let at = 0;
  const rooms = new Map<number, RoomState>(layout.rooms.map((r) => [r.id, { cleared: false, killed: [], visits: 0 }]));
  const chestsOpened: number[] = [], fontsUsed: number[] = [];
  let secretRevealed = false, urnPending = layout.floor === 1;
  let carry: HeroCarry | null = null;
  let arrival: RoomArrival = 'entry', fromDoor: number | null = null, attempt = 0;
  const res: FloorRunResult = {
    bot: botName, seed, descent: layout.descent, floor: layout.floor, heroLevel, seconds: 0, swaps: 0, deaths: 0, kills: 0,
    done: false, timedOut: false, stuck: false, regularRooms: layout.rooms.filter((r) => r.role !== 'secret' && r.role !== 'boss').length, roomsCleared: 0, visits: [],
    unplannedTrapdoorExits: 0, ladderRefalls: 0,
  };
  const firstSeen = new Set<number>();
  for (let guard = 0; guard < 400; guard++) {
    const roomId = tour[at];
    const room = roomOf(layout, roomId);
    const rs = rooms.get(roomId)!;
    rs.visits++;
    const map = roomMap(layout, roomId);
    const w = new World(map, chamberSeed(layout, roomId, rs.visits, attempt));
    const spec: HeroSpec = { heroId: 'bot-hero', level: heroLevel, xp: 0, equipped, carry };
    const hero = createHero(w, { x: map.playerSpawn.x, y: map.playerSpawn.y }, spec);
    const start: RoomStart = {
      layout, room, run: 1, fromDoor, arrival, presentation: 'chamber', areaLevel: area, cleared: rs.cleared, killedSpawns: rs.killed,
      chestsOpened: [...chestsOpened], fontsUsed: [...fontsUsed], secretRevealed, clearedRooms: [...rooms].filter(([, s]) => s.cleared).map(([id]) => id),
      urnPending, visit: rs.visits,
    };
    startDungeonRoom(w, start);
    const target = tour[at + 1];
    const goal = (ww: World): DungeonNavGoal | null => navGoal(ww, layout, roomId, target);
    const calm = (ww: World): boolean => roomProgress(ww)?.cleared ?? true;
    const bot = withDungeonNav(makeBot(botName, seed * 31 + guard), goal, calm);
    const t0 = res.seconds;
    let kills = 0;
    w.events.on('killed', (ev) => { if (ev.target.team === 'enemy') kills++; });
    let revealSent = false;
    let exited = false;
    for (let n = 0; n < Math.round(maxWorld / SIM_DT); n++) {
      if (opts.immortal && hero.health) hero.health.hp = hero.health.max;
      const intent = bot.intent(w);
      stepWorld(w, intent, SIM_DT);
      w.drainFx();
      w.hitstop = 0;
      opts.trace?.(w, roomId, intent);
      if (opts.secret && !revealSent && roomId === layout.secret.hostId && target === layout.secret.roomId && calm(w)) {
        const t = interactables(w).find((v) => v.kind === 'trapdoor');
        if (t && t.state === 'hidden' && Math.hypot(hero.pos.x - t.pos.x, hero.pos.y - t.pos.y) < 2.5) {
          w.events.emit('strikeResolved', { source: hero, abilityId: 'revenant.sundering_slam', tags: ['slam'], pos: { ...t.pos }, hits: 0 });
          revealSent = true;
        }
      }
      const exit = dungeonHud(w)?.exit;
      if (exit) {
        const tgt = exitTarget(exit);
        if (tgt.kind === 'room' && tgt.roomId !== target) {
          // A door or the trapdoor off the tour: walk on. Trapdoor exits are counted (never silently cancelled).
          if (exit.kind === 'trapdoor') { res.unplannedTrapdoorExits++; if (arrival === 'ladder') res.ladderRefalls++; }
          cancelExit(w);
          continue;
        }
        exited = true;
        break;
      }
      if (w.director.phase === 'defeat') break;
      if (res.seconds + w.time > maxSec) break;
    }
    res.seconds += w.time;
    res.kills += kills;
    const p = roomProgress(w);
    if (p) {
      rs.cleared = p.cleared;
      rs.killed = [...p.killedSpawns];
      for (const c of p.chestsOpened) if (!chestsOpened.includes(c)) chestsOpened.push(c);
      for (const f of p.fontsUsed) if (!fontsUsed.includes(f)) fontsUsed.push(f);
      secretRevealed = p.secretRevealed;
      if (p.cleared && room.encounter && (room.role === 'combat' || room.role === 'elite' || room.role === 'treasure')) urnPending = false;
    }
    const died = w.director.phase === 'defeat';
    res.visits.push({ roomId, role: room.role, first: !firstSeen.has(roomId), sec: res.seconds - t0, kills, died });
    firstSeen.add(roomId);
    if (died) {
      res.deaths++;
      res.seconds += RISE_SEC;
      attempt++;
      carry = null;
      tour = [...treePath(layout, layout.entry, roomId), ...tour.slice(at + 1)];
      at = 0;
      arrival = 'respawn';
      fromDoor = null;
      res.swaps++;
      res.seconds += SWAP_SEC;
      if (res.seconds > maxSec) { res.timedOut = true; break; }
      // The rise lands at the entry: the tour's first room.
      tour[0] = layout.entry;
      continue;
    }
    if (!exited) {
      res.stuck = res.seconds <= maxSec;
      res.timedOut = !res.stuck;
      const foes = w.entities.filter((e) => e.kind === 'enemy' && e.alive && !e.remove).map((e) => `${e.ai?.defId}@${e.pos.x.toFixed(1)},${e.pos.y.toFixed(1)}`);
      res.note = `room ${roomId} ${room.role} ${room.templateId} -> ${target}; phase ${w.director.phase}; hero ${hero.pos.x.toFixed(1)},${hero.pos.y.toFixed(1)}; `
        + `cleared ${roomProgress(w)?.cleared}; foes [${foes.join(' ')}]; hud ${JSON.stringify(dungeonHud(w))}; `
        + `views ${interactables(w).map((v) => `${v.kind}${v.id}:${v.state}@${v.pos.x.toFixed(1)},${v.pos.y.toFixed(1)}`).join(' ')}`;
      break;
    }
    const exit = dungeonHud(w)!.exit!;
    const tgt = exitTarget(exit);
    if (tgt.kind !== 'room') { res.done = true; break; }
    carry = heroCarry(w, hero);
    arrival = tgt.arrival;
    fromDoor = tgt.fromDoor;
    at++;
    res.swaps++;
    res.seconds += SWAP_SEC;
  }
  res.roomsCleared = [...rooms].filter(([id, s]) => s.cleared && roomOf(layout, id).role !== 'secret').length;
  return res;
}

/** The nav goal in room `roomId` toward the tour's next room `target` (door / trapdoor / ladder), or the exit. */
export function navGoal(w: World, l: DungeonLayout, roomId: number, target: number | undefined): DungeonNavGoal | null {
  const views = interactables(w);
  if (target === undefined) {
    const st = views.find((v) => v.kind === 'stairs' || v.kind === 'gate');
    return st ? { pos: st.pos, reach: 0 } : null;
  }
  if (target === l.secret.roomId) {
    const t = views.find((v) => v.kind === 'trapdoor');
    if (!t) return null;
    return { pos: t.pos, reach: t.state === 'hidden' ? 2 : 0 };
  }
  if (roomId === l.secret.roomId) {
    const lad = views.find((v) => v.kind === 'ladder');
    return lad ? { pos: lad.pos, reach: 0 } : null;
  }
  const room = roomOf(l, roomId);
  const door = room.doors.find((d) => d.to === target);
  if (!door) return null;
  const v = views.find((x) => x.kind === 'door' && x.id === door.id);
  if (!v) return null;
  const o = mapDungeonInfo(w.map)?.origin ?? { x: 0, y: 0 };
  const a = doorArrival(door.tiles.map((t) => ({ x: t.x - o.x, y: t.y - o.y })), door.edge);
  const inX = Math.cos(a.facing), inY = Math.sin(a.facing);
  // Line up on the lane first (the arrival point, 1.2 u inside the door), then walk straight out through it.
  const hero = w.player();
  if (hero) {
    const rx = hero.pos.x - a.pos.x, ry = hero.pos.y - a.pos.y;
    const along = rx * -inX + ry * -inY;           // > 0: past the arrival point toward the door
    const lateral = Math.abs(rx * -inY + ry * inX);
    // The lane is 2 tiles wide: only a hero well off its axis, still short of the doorway, lines up first.
    if (along < 0.3 && (lateral > 0.55 || along < -0.4)) return { pos: a.pos, reach: 0.3 };
  }
  // 1.0 u past the inner face (the exit needs 0.6): inside the lane for every template width, clear of the map edge.
  return { pos: { x: a.pos.x - inX * 2.2, y: a.pos.y - inY * 2.2 }, reach: 0 };
}
