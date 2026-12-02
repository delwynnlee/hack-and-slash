/**
 * Ossuary room runtime (SPEC §6.8, §6.9, §5.6; M2_INC2_HANDOFF R1–R13). Owner: stream B. Called by director.ts
 * (`startDungeonRoom`, step 7a `updateDungeon`, `roomProgress`, `cancelExit`, `takeInWorldExit`).
 *
 * One runtime per world, one `RoomRt` per room it holds (chamber: the room; floor view: every room, the hero's room is
 * `current`). Per room:
 *   entering (chamber: the world's first step; floor: crossing into its footprint): `room_bell` if unlit and uncleared
 *     (first entry per world); a room without an encounter clears on its first visit (R12);
 *   idle ─(chamber: arrival + 0.6 s; floor: hero ≥ 1.5 tiles past the doorway)→ activation of an uncleared encounter
 *     room → roomEntered (SPEC §6.8; the same rule in both presentations, so every activation raises it) →
 *     sealed encounter: waitClear (the hero's centre inside every door's inner face AND no living body overlapping a
 *       door tile) → seal: FX interact/seal + door_seal, `solid = 1` on the room's door tiles and `invalidateRoutes` AT
 *       ONCE (nobody can be pushed: the tiles are clear; nobody can leave: the gaps are shut), then the 0.4 s portcullis
 *       drop (presentation only; HUD sealed) → rising 0.6 s → fighting (pack 1; phase 'fighting') → clear;
 *     transit stragglers: fighting at once (unsealed) → clear;
 *     every spawn killed before: clear at once;
 *   clear → (first sealed clear of the expedition: the opening urn breaks) → roomCleared → doors open (FX interact/open,
 *     door_open; `invalidateRoutes`) → chests unlock → `checkpointSeq++` → phase 'intermission' → calm.
 * A cleared room re-entered starts calm. Every 'interact' FX and `interacted` event carries `roomId` (R2).
 * Floor view: a room the hero leaves before its clear stands down (`standDown`: its foes removed, not killed — their
 * kills kept —, the encounter aborted, sealed doors reopened, the stage back to idle), so it re-activates on return and
 * no room is ever left half-sealed. The opening urn (R13) is listed in the room whose sealed encounter activates first.
 *
 * Interactables (`views`, map frame, updated in place): doors 'open' / 'locked'; chests 'locked' → 'idle' → 'open'
 * (opens within 1.2 u once calm: `dropFrom` chest / secret); the urn 'idle' → 'open'; the font 'idle' → 'used' (within
 * 1.0 u with a flask missing: `refillPotions`); stairs / the sealed gate (stepping onto the 2 × 2); the trapdoor 'hidden'
 * (tell) → 'idle' (a `strikeResolved` with 'slam' within 1.6 u) → 'used'; the ladder 'idle'.
 * Exits (chamber): an open door (0.6 u past its inner face, moving outward), stairs, gate (runEnd 'cleared'), trapdoor
 * and ladder set `dungeon.exit`. Floor view: doors move `current` (roomEntered); trapdoor / ladder set the exit and F
 * calls `takeInWorldExit`. Every trigger re-arms only after the hero has left its area (arrival, `cancelExit`).
 *
 * Inc 3 (B; docs/M2_INC3_HANDOFF.md R3–R6, R16): the arena (role 'boss') runs the Vigil script (sim/dungeon/vigil.ts)
 * instead of an EncounterPlan when `RoomStart.vigil` is set — the Vigil spawns asleep on the room's first entry, the door
 * seal starts the fight ('enter'), the rise delay wakes it, its defeat presentation ends in the room's clear and lists the
 * far 'gate' 'open' (its use: runEnd 'victory'); it is never cleared any other way, its area is `vigilArea(d)` (HUD
 * included) and `roomProgress.bossPhase` is the phase REACHED. With the Vigil hidden the antechamber's arena door is the
 * sealed gate ('locked', runEnd 'cleared', tiles solid) and an arena resumed then lists its far gate 'locked' (R3, the
 * kill switch). A trapdoor the hero climbed out of re-arms only once the hero's room is no longer its host (R16; chamber:
 * never in that world) — the Inc 2 `hatchRearmMargin` hysteresis is gone. Reliquaries of floors 2–3 hold the keepers'
 * pack (an unsealed encounter: the chest unlocks at its clear).
 * Death (R7): phase 'defeat', exit null, the world intact (queued arrivals dropped); `roomProgress` reports the kills.
 * No live foe outside the active room: in a floor world, foes of a room the hero leaves are removed (not killed; they
 * re-arm on return, `standDown`). Never draws world.rng outside spawning (as the lab's arrivals); planning is the layout's.
 */
import type { Vec2 } from '../../core/math';
import { OSSUARY_FLOORS, vigilArea } from '../../content/dungeons/ossuary/descents';
import { OSSUARY_BANNERS, OSSUARY_ROOM_PACING as P } from '../../content/dungeons/ossuary/encounters';
import { UNLIT_TAG } from '../../content/dungeons/ossuary/theme';
import { ENEMIES } from '../../content/enemies';
import { invalidateRoutes } from '../enemies/route';
import { dropFrom } from '../loot/runtime';
import { circleBlocked } from '../physics';
import { refillPotions } from '../player/potion';
import { SPAWN_JITTER, crowdSpotNear, freeSpotNear } from '../spawn';
import type { DungeonHudState, Entity, WorldLike } from '../types';
import { abortEncounter, beginEncounter, livingHostiles, roomSeals, stepEncounter, writeEncounterCounts } from './encounters';
import type { EncounterHost, EncounterRuntime } from './encounters';
import { ossuaryChestKey, ossuarySecretKey, ossuarySpawnKey, ossuaryUrnKey } from './keys';
import { mapDungeonInfo, roomFootprint, roomIdAt } from './layout';
import { nearestFreeTile } from './stamp';
import type { DungeonLayout, InteractableView, PlacedDoor, RoomArrival, RoomInstance, RoomProgress, RoomStart } from './types';
import { abortVigil, createVigil, sealVigil, spawnVigil, standDownVigil, stepVigil, vigilViewOf, wakeVigil } from './vigil';
import type { VigilScript, VigilView } from './vigil';

type Stage = 'idle' | 'waitClear' | 'sealing' | 'rising' | 'fighting' | 'calm';

interface Rect { x0: number; y0: number; x1: number; y1: number }

interface RoomRt {
  readonly room: RoomInstance;
  /** Footprint in the map frame. */
  readonly rect: Rect;
  readonly seals: boolean;
  cleared: boolean;
  readonly killed: Set<number>;
  stage: Stage;
  timer: number;
  enc: EncounterRuntime | null;
  host: EncounterHost | null;
  readonly spawned: Map<Entity, number>;
  readonly doors: { door: PlacedDoor; view: InteractableView; tiles: Vec2[] }[];
  readonly chests: InteractableView[];
  urn: InteractableView | null;
  entered: boolean;
  /** Entered or changed in this world (floor-view progress). */
  touched: boolean;
  /** Seconds since this room became the hero's (chamber intro). */
  since: number;
  /** Inc 3: the arena's Vigil script (role 'boss' with `RoomStart.vigil` set and not yet cleared; sim/dungeon/vigil.ts). */
  vigil: VigilScript | null;
}

interface OssWorld {
  readonly start: RoomStart;
  readonly layout: DungeonLayout;
  readonly floorView: boolean;
  readonly origin: Vec2;
  readonly hud: DungeonHudState;
  readonly rooms: Map<number, RoomRt>;
  current: RoomRt;
  arrival: RoomArrival;
  fromDoor: number | null;
  readonly views: InteractableView[];
  readonly chestsOpened: number[];
  readonly fontsUsed: number[];
  secretRevealed: boolean;
  urnPending: boolean;
  readonly clearedRooms: Set<number>;
  /** Exit triggers that may fire (re-armed once the hero leaves their area). */
  readonly armed: Map<InteractableView, boolean>;
  lastExit: InteractableView | null;
  hollowAt: number;
  defeated: boolean;
  trap: InteractableView | null;
  pendingEnter: boolean;
  /**
   * Inc 3 (R16, SPEC §6.9 r2.8): the room whose trapdoor the hero climbed out of (ladder arrival) — it stays disarmed
   * until the hero's room is no longer this one (chamber: never again in this world). null = no ladder lock.
   */
  trapLockRoom: number | null;
}

const worlds = new WeakMap<WorldLike, OssWorld>();

/** True if `w` runs an Ossuary room (startDungeonRoom ran on it). */
export function isOssuaryWorld(w: WorldLike): boolean { return worlds.has(w); }

/** Interactable views of an Ossuary world (null for any other world). */
export function ossuaryViews(w: WorldLike): readonly InteractableView[] | null { return worlds.get(w)?.views ?? null; }

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

const INWARD: Readonly<Record<PlacedDoor['edge'], Vec2>> = { n: { x: 0, y: 1 }, s: { x: 0, y: -1 }, w: { x: 1, y: 0 }, e: { x: -1, y: 0 } };

/** Door geometry in the map frame: the midpoint of its inner face and the inward unit step. */
function doorFace(tiles: readonly Vec2[], edge: PlacedDoor['edge']): { face: Vec2; inward: Vec2 } {
  const inward = INWARD[edge];
  const mx = (tiles[0].x + tiles[1].x) / 2 + 0.5, my = (tiles[0].y + tiles[1].y) / 2 + 0.5;
  return { face: { x: mx + inward.x * 0.5, y: my + inward.y * 0.5 }, inward };
}

/** Where the hero stands entering through `door` (R6: 1.2 u inside the inner face, facing inward). */
export function doorArrival(tiles: readonly Vec2[], edge: PlacedDoor['edge']): { pos: Vec2; facing: number } {
  const { face, inward } = doorFace(tiles, edge);
  return { pos: { x: face.x + inward.x * P.arrivalInset, y: face.y + inward.y * P.arrivalInset }, facing: Math.atan2(inward.y, inward.x) };
}

// ───────────────────────────── start ─────────────────────────────

export function startOssuaryRoom(w: WorldLike, s: RoomStart): void {
  const l = s.layout as DungeonLayout;
  const floorView = s.presentation === 'floor';
  const origin = mapDungeonInfo(w.map)?.origin ?? { x: 0, y: 0 };
  const local = (p: Vec2): Vec2 => ({ x: p.x - origin.x, y: p.y - origin.y });
  const regular = l.rooms.filter((r) => r.role !== 'secret' && r.role !== 'boss');
  const cleared = new Set(s.clearedRooms);
  if (s.cleared) cleared.add(s.room.id);
  const hud: DungeonHudState = {
    areaId: 'ossuary', descent: l.descent, floor: l.floor, floors: OSSUARY_FLOORS.length, roomId: s.room.id, roomRole: s.room.role,
    roomsCleared: regular.filter((r) => cleared.has(r.id)).length, roomsTotal: regular.length, sealed: false, remaining: 0,
    areaLevel: areaOf(s, s.room), checkpointSeq: 0, exit: null,
  };
  const d = w.director;
  d.mode = 'dungeon';
  d.phase = 'intermission';
  d.countdown = 0;
  d.wave = 0;
  d.totalWaves = 0;
  d.enemiesAlive = 0;
  d.enemiesRemainingInWave = 0;
  d.elapsed = 0;
  d.dungeon = hud;
  const views: InteractableView[] = [];
  const rooms = new Map<number, RoomRt>();
  const st: OssWorld = {
    start: s, layout: l, floorView, origin, hud, rooms, current: null as unknown as RoomRt, arrival: s.arrival, fromDoor: s.fromDoor,
    views, chestsOpened: [...s.chestsOpened], fontsUsed: [...s.fontsUsed], secretRevealed: s.secretRevealed, urnPending: s.urnPending,
    clearedRooms: cleared, armed: new Map(), lastExit: null, hollowAt: -Infinity, defeated: false, trap: null, pendingEnter: false,
    trapLockRoom: null,
  };
  const kills = new Map<number, readonly number[]>((s.roomKills ?? []).map((k) => [k.roomId, k.spawns]));
  kills.set(s.room.id, s.killedSpawns);
  const sealedGateTiles: Vec2[] = [];
  for (const room of floorView ? l.rooms : [s.room]) {
    const fp = roomFootprint(l, room.id);
    const rect = { x0: fp.x0 - origin.x, y0: fp.y0 - origin.y, x1: fp.x1 - origin.x, y1: fp.y1 - origin.y };
    const isCleared = cleared.has(room.id);
    const arena = room.role === 'boss';
    // The arena seals on entry although it has no EncounterPlan (SPEC §6.12); its Vigil script runs only with the flag.
    const seals = roomSeals(room.role, room.encounter);
    const rt: RoomRt = {
      room, rect, seals, cleared: isCleared, killed: new Set(kills.get(room.id) ?? []), stage: isCleared ? 'calm' : 'idle', timer: 0,
      enc: null, host: null, spawned: new Map(), doors: [], chests: [], urn: null, entered: false, touched: false, since: 0, vigil: null,
    };
    if (arena && s.vigil && !isCleared) {
      rt.vigil = createVigil(w, {
        room, origin, rect, area: vigilArea(l.descent), descent: l.descent, run: s.run, startPhase: s.bossPhase === 2 ? 2 : 1,
      });
    }
    const calm = isCleared || room.encounter === null;
    for (const door of room.doors) {
      const tiles = door.tiles.map(local);
      // R3: with the Vigil hidden (`RoomStart.vigil` unset) the antechamber's door into the arena is the SEALED VIGIL GATE
      // (kind 'gate', 'locked'; its use ends the expedition 'cleared', exactly Inc 2's floor-3 ending): no door view, the
      // door tiles solid, the gate just inside the doorway.
      if (!s.vigil && room.id === l.antechamber && door.to === l.boss) {
        const { face, inward } = doorFace(tiles, door.edge);
        views.push({ id: room.id, kind: 'gate', pos: { x: face.x + inward.x * SEALED_GATE_INSET, y: face.y + inward.y * SEALED_GATE_INSET }, state: 'locked', roomId: room.id });
        sealedGateTiles.push(...tiles);
        continue;
      }
      const view: InteractableView = {
        id: door.id, kind: 'door', pos: { x: (tiles[0].x + tiles[1].x) / 2 + 0.5, y: (tiles[0].y + tiles[1].y) / 2 + 0.5 }, state: 'open',
        roomId: room.id, edge: door.edge, to: door.to,
      };
      rt.doors.push({ door, view, tiles });
      views.push(view);
    }
    for (const c of room.chests) {
      const view: InteractableView = { id: c.id, kind: 'chest', pos: local(c.pos), state: st.chestsOpened.includes(c.id) ? 'open' : calm ? 'idle' : 'locked', roomId: room.id };
      rt.chests.push(view);
      views.push(view);
    }
    // Chamber: the one room's urn is listed from the start. Floor view: only the room whose sealed encounter activates
    // first gets one (`activate`), never every candidate room at once.
    if (!floorView && seals && !arena && !isCleared && st.urnPending) placeUrn(w, st, rt);
    if (room.font) views.push({ id: room.id, kind: 'font', pos: local(room.font), state: st.fontsUsed.includes(room.id) ? 'used' : 'idle', roomId: room.id });
    if (room.stairs) views.push({ id: room.id, kind: 'stairs', pos: local(room.stairs), state: 'idle', roomId: room.id });
    if (arena) {
      // The arena's far gate (R5): 'open' once the Vigil is broken (a cleared arena lists it at once); with the Vigil hidden
      // (kill switch, a saved arena resumed with the flag off) it is the sealed gate (runEnd 'cleared'), so no save strands.
      if (isCleared) views.push({ id: room.id, kind: 'gate', pos: arenaGatePos(w, room, rect, origin), state: 'open', roomId: room.id });
      else if (!s.vigil) views.push({ id: room.id, kind: 'gate', pos: arenaGatePos(w, room, rect, origin), state: 'locked', roomId: room.id });
    } else if (room.gate) views.push({ id: room.id, kind: 'gate', pos: local(room.gate), state: 'locked', roomId: room.id });
    if (room.id === l.secret.hostId) {
      st.trap = {
        id: room.id, kind: 'trapdoor', pos: local(l.secret.trapdoor), state: st.secretRevealed ? 'idle' : 'hidden', roomId: room.id, to: l.secret.roomId,
        ...(st.secretRevealed ? {} : { tell: true }),
      };
      views.push(st.trap);
    }
    if (room.id === l.secret.roomId) views.push({ id: room.id, kind: 'ladder', pos: local(l.secret.ladder), state: 'idle', roomId: room.id, to: l.secret.hostId });
    rooms.set(room.id, rt);
  }
  st.current = rooms.get(s.room.id) as RoomRt;
  worlds.set(w, st);
  if (sealedGateTiles.length > 0) {
    const m = w.map;
    for (const t of sealedGateTiles) if (t.x >= 0 && t.y >= 0 && t.x < m.width && t.y < m.height) m.solid[t.y * m.width + t.x] = 1;
    invalidateRoutes(m);
  }
  placeHero(w, st);
  for (const v of views) st.armed.set(v, !inTrigger(w, st, v));
  // R16 (SPEC §6.9 r2.8): a trapdoor the hero climbed out of stays disarmed until the hero leaves the room (chamber: for
  // this whole world, the room never changes).
  if (st.arrival === 'ladder' && st.trap && s.room.id === l.secret.hostId) { st.armed.set(st.trap, false); st.trapLockRoom = l.secret.hostId; }
  w.events.on('killed', (ev) => {
    for (const rt of st.rooms.values()) {
      const i = rt.spawned.get(ev.target);
      if (i !== undefined) { rt.killed.add(i); rt.touched = true; rt.spawned.delete(ev.target); }
    }
  });
  w.events.on('strikeResolved', (ev) => {
    const t = st.trap;
    if (!t || t.state !== 'hidden' || !ev.tags.includes('slam') || dist(ev.pos, t.pos) > P.revealRadius + 1e-9) return;
    reveal(w, st, t);
  });
  if (s.arrival === 'entry' && s.visit === 1) {
    const f = OSSUARY_FLOORS[l.floor - 1];
    if (f) w.emitFx({ type: 'announce', text: f.name, sub: f.whisper, style: 'floor' });
  }
  // roomEntered (and an empty room's first-visit clear) fire on the world's first step, so the session's listeners,
  // subscribed after startDungeonRoom, see them.
  st.pendingEnter = true;
}

/** The sealed Vigil gate (R3) stands this far inside the antechamber's walled-up arena doorway. */
const SEALED_GATE_INSET = 0.6;

/** The area of a room's world: the Vigil's arena fights at `vigilArea(d)` (SPEC §5.5), every other room at the RoomStart's. */
function areaOf(s: RoomStart, room: RoomInstance): number {
  return room.role === 'boss' && s.layout ? vigilArea(s.layout.descent) : s.areaLevel;
}

/**
 * The arena's far gate (map frame): its template's 2 × 2 `S` block (`RoomInstance.gate`), else — the authored fallback arena
 * of the rectangle stamp — the point opposite its door through the room centre, 3 u inside the far wall (hand-off §5 Q1).
 */
function arenaGatePos(w: WorldLike, room: RoomInstance, rect: { x0: number; y0: number; x1: number; y1: number }, o: Vec2): Vec2 {
  if (room.gate) return { x: room.gate.x - o.x, y: room.gate.y - o.y };
  const c = { x: (rect.x0 + rect.x1) / 2, y: (rect.y0 + rect.y1) / 2 };
  const d = room.doors[0];
  if (!d) return nearestFreeTile(w.map, c);
  const door = { x: (d.tiles[0].x + d.tiles[1].x) / 2 + 0.5 - o.x, y: (d.tiles[0].y + d.tiles[1].y) / 2 + 0.5 - o.y };
  const dx = c.x - door.x, dy = c.y - door.y, len = Math.hypot(dx, dy) || 1;
  const reach = Math.abs(dx) > Math.abs(dy) ? (rect.x1 - rect.x0) / 2 - 3 : (rect.y1 - rect.y0) / 2 - 3;
  return nearestFreeTile(w.map, { x: c.x + (dx / len) * reach, y: c.y + (dy / len) * reach });
}

/** Place the hero from the RoomStart (R6). */
function placeHero(w: WorldLike, st: OssWorld): void {
  const hero = w.player();
  if (!hero) return;
  const s = st.start, l = st.layout, o = st.origin;
  const room = st.current.room;
  let pos: Vec2 = { x: w.map.playerSpawn.x, y: w.map.playerSpawn.y };
  let facing = hero.facing;
  // Arrival uses the layout socket, including the arena doorway now presented as the hidden Vigil's sealed gate.
  const door = s.arrival === 'door' ? room.doors.find(d => d.id === s.fromDoor) : undefined;
  if (door) ({ pos, facing } = doorArrival(door.tiles.map(t => ({ x: t.x - o.x, y: t.y - o.y })), door.edge));
  else if ((s.arrival === 'entry' || s.arrival === 'respawn') && room.entryPoint) pos = { x: room.entryPoint.x - o.x, y: room.entryPoint.y - o.y };
  else if (s.arrival === 'trapdoor' && room.id === l.secret.roomId) pos = { x: l.secret.arrival.x - o.x, y: l.secret.arrival.y - o.y };
  else if (s.arrival === 'ladder' && room.id === l.secret.hostId) pos = besideTrapdoor(w, { x: l.secret.trapdoor.x - o.x, y: l.secret.trapdoor.y - o.y }, hero.radius);
  if (s.arrival === 'ladder' && room.id === l.secret.hostId) facing = awayFromTrapdoor(st, pos);
  else if (!door && st.current.doors.length > 0) {
    const t = st.current.doors[0].view.pos;
    facing = Math.atan2(t.y - pos.y, t.x - pos.x);
  }
  hero.pos.x = pos.x; hero.pos.y = pos.y;
  hero.prevPos.x = pos.x; hero.prevPos.y = pos.y;
  hero.vel.x = 0; hero.vel.y = 0;
  hero.facing = facing;
}

/** Ladder arrival: face away from the trapdoor (not through it at a door behind it; QA Q1). */
function awayFromTrapdoor(st: OssWorld, pos: Vec2): number {
  const t = st.layout.secret.trapdoor, o = st.origin;
  return Math.atan2(pos.y - (t.y - o.y), pos.x - (t.x - o.x));
}

/** A free spot beside the trapdoor (ladder arrival): E, W, S, N at `ladderOffset`, else the nearest free tile. */
function besideTrapdoor(w: WorldLike, t: Vec2, r: number): Vec2 {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const p = { x: t.x + dx * P.ladderOffset, y: t.y + dy * P.ladderOffset };
    if (!circleBlocked(w, p.x, p.y, r + 0.05)) return p;
  }
  return nearestFreeTile(w.map, { x: t.x + P.ladderOffset, y: t.y });
}

// ───────────────────────────── per step ─────────────────────────────

export function updateOssuary(w: WorldLike, dt: number): void {
  const st = worlds.get(w);
  if (!st) return;
  const d = w.director;
  const hero = w.player();
  if (!st.defeated && (!hero || !hero.alive)) defeat(w, st);
  if (!st.defeated && hero) {
    if (st.pendingEnter) { st.pendingEnter = false; enterRoom(w, st, st.current); }
    if (st.floorView) trackRoom(w, st, hero);
    stepRoom(w, st, st.current, hero, dt);
    if (st.hud.exit === null) interact(w, st, hero);
    rearmTriggers(w, st, hero);
  }
  if (d.phase === 'fighting' || d.phase === 'intermission') d.elapsed += dt;
  const enc = st.current.stage === 'fighting' ? st.current.enc : null;
  st.hud.remaining = writeEncounterCounts(w, enc);
  const stage = st.current.stage;
  st.hud.sealed = stage === 'fighting' && st.current.seals || stage === 'sealing' || stage === 'rising';
  st.hud.roomId = st.current.room.id;
  st.hud.roomRole = st.current.room.role;
  st.hud.areaLevel = areaOf(st.start, st.current.room);
  d.dungeon = st.hud;
}

/**
 * Re-arm the exit triggers the hero has left (each one once the hero is out of its area). The trapdoor the hero climbed
 * out of is the exception (R16, SPEC §6.9 r2.8, replacing the Inc 2 `hatchRearmMargin` hysteresis): it re-arms only once
 * the hero's room is no longer its host — in a chamber world never (the room never changes), in the floor view once the
 * hero walked into another room — so walking off the ladder spot, or back across the open hatch, never drops the hero in.
 */
function rearmTriggers(w: WorldLike, st: OssWorld, hero: Entity): void {
  void hero;
  if (st.trapLockRoom !== null && st.current.room.id !== st.trapLockRoom) st.trapLockRoom = null;
  for (const [v, armed] of st.armed) {
    if (armed || inTrigger(w, st, v)) continue;
    if (v.kind === 'trapdoor' && st.trapLockRoom === v.roomId) continue;
    st.armed.set(v, true);
  }
}

function defeat(w: WorldLike, st: OssWorld): void {
  st.defeated = true;
  for (const rt of st.rooms.values()) if (rt.vigil) abortVigil(w, rt.vigil);
  for (const rt of st.rooms.values()) if (rt.enc) abortEncounter(rt.enc);
  w.director.phase = 'defeat';
  w.director.countdown = 0;
  w.emitFx({ type: 'sfx', id: 'defeat' });
}

/** The hero's room enters / activates / fights / clears. */
function stepRoom(w: WorldLike, st: OssWorld, rt: RoomRt, hero: Entity, dt: number): void {
  rt.since += dt;
  switch (rt.stage) {
    case 'idle':
      if (!st.floorView ? rt.since >= P.introSec - 1e-9 : pastDoorway(rt, hero)) activate(w, st, rt);
      break;
    case 'waitClear':
      if (heroInside(rt, hero) && doorsClear(w, rt)) seal(w, st, rt);
      break;
    case 'sealing':
      rt.timer -= dt;
      if (rt.timer <= 1e-9) {
        rt.stage = 'rising';
        rt.timer = P.riseDelaySec;
      }
      break;
    case 'rising':
      rt.timer -= dt;
      if (rt.timer <= 1e-9) begin(w, st, rt);
      break;
    case 'fighting':
      if (rt.vigil) { if (stepVigil(w, rt.vigil, st.hud)) clear(w, st, rt); break; }
      if (rt.enc && rt.host && stepEncounter(w, rt.enc, rt.host)) clear(w, st, rt);
      break;
    default:
      break;
  }
}

/** Floor view: the hero inside the footprint and ≥ 1.5 tiles past the inner face of the nearest doorway. */
function pastDoorway(rt: RoomRt, hero: Entity): boolean {
  const r = rt.rect, p = hero.pos;
  if (p.x < r.x0 || p.y < r.y0 || p.x >= r.x1 || p.y >= r.y1) return false;
  let near: RoomRt['doors'][number] | null = null, bd = Infinity;
  for (const dr of rt.doors) { const dd = dist(dr.view.pos, p); if (dd < bd) { bd = dd; near = dr; } }
  return !near || doorDepth(near.tiles, near.door.edge, p) <= -P.activationDepth + 1e-9;
}

/** Activation (SPEC §6.8): an uncleared encounter room raises `roomEntered`, then seals, fights or clears. */
function activate(w: WorldLike, st: OssWorld, rt: RoomRt): void {
  const plan = rt.room.encounter;
  if (rt.cleared) { rt.stage = 'calm'; return; }
  if (rt.room.role === 'boss') {
    // The arena (SPEC §6.12): only the Vigil's script fights here; a hidden Vigil leaves it calm (never cleared: only the
    // kill clears it, so a flag turned on later still finds its Vigil).
    if (!rt.vigil) { rt.stage = 'calm'; return; }
    const h = w.player();
    if (h) w.events.emit('roomEntered', { entity: h, roomId: rt.room.id });
    rt.stage = 'waitClear';
    return;
  }
  if (!plan) { clear(w, st, rt); return; }
  const hero = w.player();
  if (hero) w.events.emit('roomEntered', { entity: hero, roomId: rt.room.id });
  if (planSpawns(plan) <= rt.killed.size && allKilled(plan, rt.killed)) { clear(w, st, rt); return; }
  if (rt.seals) {
    if (st.urnPending && !rt.urn && ![...st.rooms.values()].some((o) => o.urn)) placeUrn(w, st, rt);
    rt.stage = 'waitClear';
    return;
  }
  begin(w, st, rt);
}

/** The opening urn's view in `rt` (R13; idle until the expedition's first sealed clear breaks it). */
function placeUrn(w: WorldLike, st: OssWorld, rt: RoomRt): void {
  const r = rt.rect;
  rt.urn = { id: rt.room.id, kind: 'urn', pos: nearestFreeTile(w.map, { x: (r.x0 + r.x1) / 2 + 1.5, y: (r.y0 + r.y1) / 2 + 1.5 }), state: 'idle', roomId: rt.room.id };
  st.views.push(rt.urn);
}

/** The hero's centre on the room side of every door's inner face (never in a door gap or the lane beyond). */
function heroInside(rt: RoomRt, hero: Entity): boolean {
  for (const dr of rt.doors) if (doorDepth(dr.tiles, dr.door.edge, hero.pos) >= -1e-9) return false;
  return true;
}

/**
 * Seal the room: portcullises down (FX + door_seal) and the door tiles solid at once (they are clear of bodies, so nobody
 * is pushed through; nobody can step or leap out during the 0.4 s drop), routes invalidated; pack 1 rises 1.0 s later.
 */
function seal(w: WorldLike, st: OssWorld, rt: RoomRt): void {
  for (const dr of rt.doors) {
    dr.view.state = 'locked';
    fx(w, 'door', 'seal', dr.view);
    w.emitFx({ type: 'sfx', id: 'door_seal', pos: { ...dr.view.pos } });
  }
  setDoorsSolid(w, rt, 1);
  rt.stage = 'sealing';
  rt.timer = P.sealSec;
  w.director.phase = 'fighting';
  // The arena: the fight begins as its door drops ('enter' FX, the banner, the boss bar; SPEC §6.12, R12, R14).
  if (rt.vigil) sealVigil(w, rt.vigil, st.hud);
}

/**
 * Floor view: the hero left `rt` before its clear (on foot during `waitClear`, or by any other move). Its foes are
 * removed (not killed: their kills stay in `rt.killed`), the encounter aborted, sealed doors reopened (solid 0, views
 * 'open', routes invalidated) and the stage set back to idle, so the room re-activates on return. Its urn view, if the
 * first sealed clear is still pending, goes with it (the next sealed room to activate lists it).
 */
function standDown(w: WorldLike, st: OssWorld, rt: RoomRt): void {
  if (rt.vigil) standDownVigil(w, rt.vigil);
  if (rt.stage === 'idle' || rt.stage === 'calm') return;
  for (const [e] of rt.spawned) if (e.alive && !e.remove) e.remove = true;
  if (rt.enc) abortEncounter(rt.enc);
  rt.spawned.clear();
  rt.enc = null;
  rt.host = null;
  if (rt.doors.some((dr) => dr.view.state === 'locked')) {
    setDoorsSolid(w, rt, 0);
    for (const dr of rt.doors) { dr.view.state = 'open'; fx(w, 'door', 'open', dr.view); }
  }
  if (rt.urn && rt.urn.state === 'idle') removeView(st, rt);
  rt.stage = 'idle';
  rt.since = 0;
  w.director.phase = 'intermission';
}

const planSpawns = (plan: NonNullable<RoomInstance['encounter']>): number => plan.packs.reduce((k, p) => k + p.defs.length, 0);
function allKilled(plan: NonNullable<RoomInstance['encounter']>, killed: ReadonlySet<number>): boolean {
  for (let i = 0; i < planSpawns(plan); i++) if (!killed.has(i)) return false;
  return true;
}

/** Start the room's encounter (pack 1 rises; transit stragglers at once). */
function begin(w: WorldLike, st: OssWorld, rt: RoomRt): void {
  if (rt.vigil) {
    // The arena: no packs; the Vigil wakes (sim/dungeon/vigil.ts).
    wakeVigil(w, rt.vigil);
    rt.stage = 'fighting';
    rt.touched = true;
    w.director.phase = 'fighting';
    return;
  }
  const l = st.layout, run = st.start.run, room = rt.room;
  const host: EncounterHost = {
    areaLevel: st.start.areaLevel, roomId: room.id, sockets: room.spawns, cursor: { cursor: 0 },
    dropKey: (spawn) => ossuarySpawnKey(run, l.descent, l.floor, room.id, spawn),
    skip: rt.killed,
    place: (world, def) => placeArrival(world, st, rt, def.socket, def.defId),
    onSpawn: (e, i) => { rt.spawned.set(e, i); },
  };
  rt.host = host;
  rt.enc = beginEncounter(w, room.encounter as NonNullable<RoomInstance['encounter']>, host);
  rt.stage = 'fighting';
  rt.touched = true;
  w.director.phase = 'fighting';
  w.emitFx({ type: 'sfx', id: 'wave_start' });
}

/** An arrival ≥ 4 u from the hero and every door of the room (SPEC §6.7): the planned socket first, then the others. */
function placeArrival(w: WorldLike, st: OssWorld, rt: RoomRt, socket: number, defId: string): Vec2 {
  const o = st.origin;
  const hero = w.player();
  const from = hero ? hero.pos : w.map.playerSpawn;
  const r = ENEMIES[defId]?.radius ?? 0.5;
  const sockets = rt.room.spawns.slice().sort((a, b) => (a.id === socket ? -1 : b.id === socket ? 1 : a.id - b.id)).map((s) => ({ x: s.pos.x - o.x, y: s.pos.y - o.y }));
  const doorPts = rt.doors.flatMap((dr) => dr.tiles.map((t) => ({ x: t.x + 0.5, y: t.y + 0.5 })));
  const farFromDoors = (p: Vec2): boolean => doorPts.every((q) => dist(p, q) >= P.spawnFromDoor - 1e-9);
  for (const jitter of [SPAWN_JITTER, SPAWN_JITTER * 2]) {
    for (const c of sockets) {
      if (dist(c, from) < P.spawnFromHero) continue;
      const spot = freeSpotNear(w, c, r, jitter, from, P.spawnFromHero);
      if (spot && farFromDoors(spot)) return spot;
    }
  }
  const byFar = sockets.slice().sort((a, b) => dist(b, from) - dist(a, from));
  for (const c of byFar) {
    const spot = crowdSpotNear(w, c, r, from, P.spawnFromHero);
    if (spot && farFromDoors(spot)) return spot;
  }
  return { x: byFar[0]?.x ?? from.x, y: byFar[0]?.y ?? from.y - P.spawnFromHero };
}

/** A room's encounter cleared (or a room without one visited): SPEC §6.8 "Clear". */
function clear(w: WorldLike, st: OssWorld, rt: RoomRt): void {
  const wasSealed = rt.stage === 'fighting' && rt.seals;
  const encounter = rt.room.encounter !== null;
  rt.cleared = true;
  rt.touched = true;
  rt.enc = null;
  rt.host = null;
  rt.stage = 'calm';
  if (!st.clearedRooms.has(rt.room.id)) {
    st.clearedRooms.add(rt.room.id);
    if (rt.room.role !== 'secret' && rt.room.role !== 'boss') st.hud.roomsCleared++;
  }
  if (rt.urn && st.urnPending && rt.seals) {
    st.urnPending = false;
    rt.urn.state = 'open';
    fx(w, 'urn', 'open', rt.urn);
    w.emitFx({ type: 'sfx', id: 'urn_break', pos: { ...rt.urn.pos } });
    dropFrom(w, { kind: 'urn', key: ossuaryUrnKey(st.start.run, st.layout.descent), pos: { ...rt.urn.pos }, roomId: rt.room.id });
  }
  if (!st.urnPending) for (const other of st.rooms.values()) if (other.urn && other.urn.state === 'idle') removeView(st, other);
  w.events.emit('roomCleared', { roomId: rt.room.id });
  if (wasSealed) {
    setDoorsSolid(w, rt, 0);
    for (const dr of rt.doors) {
      dr.view.state = 'open';
      fx(w, 'door', 'open', dr.view);
      w.emitFx({ type: 'sfx', id: 'door_open', pos: { ...dr.view.pos } });
    }
  }
  if (encounter) w.emitFx({ type: 'sfx', id: 'wave_clear' });
  for (const c of rt.chests) if (c.state === 'locked') c.state = 'idle';
  if (rt.vigil) {
    // The Vigil is broken (R5): its far gate opens; its use ends the expedition in victory.
    const gate: InteractableView = { id: rt.room.id, kind: 'gate', pos: arenaGatePos(w, rt.room, rt.rect, st.origin), state: 'open', roomId: rt.room.id };
    st.views.push(gate);
    st.armed.set(gate, !inTrigger(w, st, gate));
    fx(w, 'gate', 'open', gate);
  }
  st.hud.checkpointSeq++;
  w.director.phase = 'intermission';
}

function removeView(st: OssWorld, rt: RoomRt): void {
  const u = rt.urn;
  if (!u) return;
  const i = st.views.indexOf(u);
  if (i >= 0) st.views.splice(i, 1);
  rt.urn = null;
}

function setDoorsSolid(w: WorldLike, rt: RoomRt, v: 0 | 1): void {
  const m = w.map;
  for (const dr of rt.doors) for (const t of dr.tiles) if (t.x >= 0 && t.y >= 0 && t.x < m.width && t.y < m.height) m.solid[t.y * m.width + t.x] = v;
  invalidateRoutes(m);
}

/** No living body (hero, foe) overlaps a door tile of the room. */
function doorsClear(w: WorldLike, rt: RoomRt): boolean {
  for (const e of w.entities) {
    if (!e.alive || e.remove || e.kind === 'projectile' || e.kind === 'prop') continue;
    for (const dr of rt.doors) {
      for (const t of dr.tiles) {
        const cx = Math.max(t.x, Math.min(e.pos.x, t.x + 1)), cy = Math.max(t.y, Math.min(e.pos.y, t.y + 1));
        if (Math.hypot(e.pos.x - cx, e.pos.y - cy) < e.radius) return false;
      }
    }
  }
  return true;
}

function fx(w: WorldLike, kind: InteractableView['kind'], phase: 'seal' | 'open' | 'reveal' | 'use', v: InteractableView): void {
  w.emitFx({ type: 'interact', kind, phase, id: v.id, pos: { x: v.pos.x, y: v.pos.y }, roomId: v.roomId });
}

function reveal(w: WorldLike, st: OssWorld, t: InteractableView): void {
  t.state = 'idle';
  delete t.tell;
  st.secretRevealed = true;
  const rt = st.rooms.get(t.roomId);
  if (rt) rt.touched = true;
  fx(w, 'trapdoor', 'reveal', t);
  w.emitFx({ type: 'sfx', id: 'trapdoor_reveal', pos: { ...t.pos } });
  w.emitFx({ type: 'announce', text: OSSUARY_BANNERS.reveal, style: 'secret' });
}

/** Floor view: the room under the hero; crossing into another room moves `current` (R8). */
function trackRoom(w: WorldLike, st: OssWorld, hero: Entity): void {
  const id = roomIdAt(w.map, hero.pos.x, hero.pos.y);
  if (id < 0 || id === st.current.room.id) return;
  const next = st.rooms.get(id);
  if (!next) return;
  const prev = st.current;
  // No live foe outside the active room, and no room left half-sealed: the room left behind stands down (it re-arms on
  // return with its kills kept).
  standDown(w, st, prev);
  let best: PlacedDoor | null = null, bd = Infinity;
  for (const dr of next.doors) {
    const dd = dist(dr.view.pos, hero.pos);
    if (dd < bd) { bd = dd; best = dr.door; }
  }
  st.current = next;
  st.arrival = 'door';
  st.fromDoor = best ? best.id : null;
  next.since = 0;
  enterRoom(w, st, next);
}

/**
 * The hero enters a room (the world's first step, a door crossing, a trapdoor / ladder move): the bell of an uncleared
 * unlit room (R9; first entry per world), and an empty room's first-visit clear (R12). `roomEntered` is NOT raised here:
 * it marks the activation of an uncleared encounter room (`activate`, SPEC §6.8).
 */
function enterRoom(w: WorldLike, st: OssWorld, rt: RoomRt): void {
  rt.touched = true;
  // The arena: the Vigil kneels at its `K` from the hero's first step in (floor view: again after a stand-down).
  if (rt.vigil) spawnVigil(w, rt.vigil);
  if (rt.entered) return;
  rt.entered = true;
  if (rt.room.tags.includes(UNLIT_TAG) && !rt.cleared) w.emitFx({ type: 'sfx', id: 'room_bell' });
  // A room without an encounter counts as cleared on its first visit (R12) — never the arena (only the Vigil's kill clears it).
  if (!rt.cleared && rt.room.encounter === null && rt.room.role !== 'boss') clear(w, st, rt);
}

/** True while the hero stands in an exit trigger's area. */
function inTrigger(w: WorldLike, st: OssWorld, v: InteractableView): boolean {
  const hero = w.player();
  if (!hero) return false;
  const p = hero.pos;
  switch (v.kind) {
    case 'stairs': case 'gate': return Math.abs(p.x - v.pos.x) < 1 && Math.abs(p.y - v.pos.y) < 1;
    case 'trapdoor': case 'ladder': return dist(p, v.pos) <= P.hatchRadius + 1e-9;
    case 'door': {
      const rt = st.rooms.get(v.roomId);
      const dr = rt?.doors.find((x) => x.view === v);
      return !!dr && doorDepth(dr.tiles, dr.door.edge, p) >= P.exitDepth - 1e-9 && inDoorSpan(dr.tiles, dr.door.edge, p);
    }
    default: return false;
  }
}

/** How far `p` is past the door's inner face, outward (negative = inside the room). */
function doorDepth(tiles: readonly Vec2[], edge: PlacedDoor['edge'], p: Vec2): number {
  const { face, inward } = doorFace(tiles, edge);
  return -((p.x - face.x) * inward.x + (p.y - face.y) * inward.y);
}

function inDoorSpan(tiles: readonly Vec2[], edge: PlacedDoor['edge'], p: Vec2): boolean {
  if (edge === 'n' || edge === 's') return p.x >= Math.min(tiles[0].x, tiles[1].x) && p.x <= Math.max(tiles[0].x, tiles[1].x) + 1;
  return p.y >= Math.min(tiles[0].y, tiles[1].y) && p.y <= Math.max(tiles[0].y, tiles[1].y) + 1;
}

/** Chests, the font, and the exits of the hero's room. */
function interact(w: WorldLike, st: OssWorld, hero: Entity): void {
  const rt = st.current;
  const calm = rt.stage === 'calm' || (rt.room.encounter === null && rt.stage !== 'fighting');
  for (const c of rt.chests) {
    if (c.state !== 'idle' || !calm || dist(hero.pos, c.pos) > P.chestRadius + 1e-9 || livingHostiles(w) > 0) continue;
    c.state = 'open';
    st.chestsOpened.push(c.id);
    rt.touched = true;
    fx(w, 'chest', 'open', c);
    w.emitFx({ type: 'sfx', id: 'chest_open', pos: { ...c.pos } });
    w.events.emit('interacted', { entity: hero, kind: 'chest', id: c.id, roomId: rt.room.id });
    const l = st.layout;
    const secret = rt.room.role === 'secret';
    dropFrom(w, {
      kind: secret ? 'secret' : 'chest', pos: { ...c.pos }, roomId: rt.room.id,
      key: secret ? ossuarySecretKey(st.start.run, l.descent, l.floor) : ossuaryChestKey(st.start.run, l.descent, l.floor, rt.room.id, c.id),
    });
  }
  for (const v of st.views) {
    if (v.roomId !== rt.room.id) continue;
    if (v.kind === 'font' && v.state === 'idle' && calm && dist(hero.pos, v.pos) <= P.fontRadius + 1e-9) {
      const ps = hero.player;
      if (!ps || ps.potionCharges >= ps.potionMax) continue;
      refillPotions(w, hero, 'full');
      v.state = 'used';
      st.fontsUsed.push(rt.room.id);
      rt.touched = true;
      fx(w, 'font', 'use', v);
      w.emitFx({ type: 'sfx', id: 'font_drink', pos: { ...v.pos } });
      w.events.emit('interacted', { entity: hero, kind: 'font', id: v.id, roomId: rt.room.id });
      continue;
    }
    if (v.kind === 'trapdoor' && v.state === 'hidden' && dist(hero.pos, v.pos) <= P.hollowRadius + 1e-9 && w.time - st.hollowAt >= P.hollowEverySec - 1e-9) {
      st.hollowAt = w.time;
      w.emitFx({ type: 'sfx', id: 'trapdoor_hollow', pos: { ...v.pos } });
    }
    if (!st.armed.get(v) || !inTrigger(w, st, v)) continue;
    switch (v.kind) {
      case 'stairs': exit(w, st, v, hero, { kind: 'stairs' }); return;
      // The sealed Vigil gate ('locked': Inc 2's ending, R3) or the arena's open far gate after the kill ('victory', R5).
      case 'gate': exit(w, st, v, hero, { kind: 'runEnd', result: v.state === 'open' ? 'victory' : 'cleared' }); return;
      case 'trapdoor':
        if (v.state !== 'idle' || !calm) break;
        v.state = 'used';
        exit(w, st, v, hero, { kind: 'trapdoor', to: st.layout.secret.roomId });
        return;
      case 'ladder': exit(w, st, v, hero, { kind: 'ladder', to: st.layout.secret.hostId }); return;
      case 'door': {
        if (st.floorView || v.state !== 'open') break;
        const dr = rt.doors.find((x) => x.view === v);
        if (!dr) break;
        const out = INWARD[dr.door.edge];
        if (hero.vel.x * -out.x + hero.vel.y * -out.y <= 0) break;
        exit(w, st, v, hero, { kind: 'door', doorId: dr.door.id, to: dr.door.to });
        return;
      }
      default: break;
    }
  }
}

function exit(w: WorldLike, st: OssWorld, v: InteractableView, hero: Entity, e: NonNullable<DungeonHudState['exit']>): void {
  st.hud.exit = e;
  st.lastExit = v;
  if (v.kind !== 'door') {
    fx(w, v.kind, 'use', v);
    w.events.emit('interacted', { entity: hero, kind: v.kind, id: v.id, roomId: v.roomId });
  }
}

// ───────────────────────────── read-back and shell hooks ─────────────────────────────

export function ossuaryProgress(w: WorldLike): RoomProgress | null {
  const st = worlds.get(w);
  if (!st || w.director.mode !== 'dungeon') return null;
  const cur = st.current;
  const sorted = (s: ReadonlySet<number>): number[] => [...s].sort((a, b) => a - b);
  // The arena reports the phase REACHED (2 from the moment the 50 % transition starts), for C's recordBossDeath (R6).
  const bossPhase = cur.vigil?.phase;
  const out: RoomProgress = {
    roomId: cur.room.id, arrival: st.arrival, fromDoor: st.arrival === 'door' ? st.fromDoor : null, cleared: cur.cleared,
    killedSpawns: sorted(cur.killed), chestsOpened: [...st.chestsOpened], fontsUsed: [...st.fontsUsed], secretRevealed: st.secretRevealed,
    visit: st.start.visit, ...(bossPhase !== undefined ? { bossPhase } : {}),
  };
  if (st.floorView) {
    out.presentation = 'floor';
    out.rooms = [...st.rooms.values()].filter((r) => r.touched || r === cur).map((r) => ({ roomId: r.room.id, cleared: r.cleared, killedSpawns: sorted(r.killed) }));
  }
  return out;
}

export function ossuaryCancelExit(w: WorldLike): boolean {
  const st = worlds.get(w);
  if (!st) return false;
  st.hud.exit = null;
  if (st.lastExit) {
    if (st.lastExit.kind === 'trapdoor' && st.lastExit.state === 'used') st.lastExit.state = 'idle';
    st.armed.set(st.lastExit, false);
  }
  st.lastExit = null;
  return true;
}

/** Floor view: perform a trapdoor / ladder exit inside the world (R8). */
export function ossuaryInWorldExit(w: WorldLike): boolean {
  const st = worlds.get(w);
  const e = st?.hud.exit;
  const hero = w.player();
  if (!st || !st.floorView || !e || !hero || (e.kind !== 'trapdoor' && e.kind !== 'ladder')) return false;
  const l = st.layout, o = st.origin;
  const pos = e.kind === 'trapdoor'
    ? { x: l.secret.arrival.x - o.x, y: l.secret.arrival.y - o.y }
    : besideTrapdoor(w, { x: l.secret.trapdoor.x - o.x, y: l.secret.trapdoor.y - o.y }, hero.radius);
  hero.pos.x = pos.x; hero.pos.y = pos.y; hero.prevPos.x = pos.x; hero.prevPos.y = pos.y; hero.vel.x = 0; hero.vel.y = 0;
  if (st.lastExit) st.armed.set(st.lastExit, false);
  if (e.kind === 'trapdoor' && st.trap) st.trap.state = 'idle';
  st.hud.exit = null;
  st.lastExit = null;
  const next = st.rooms.get(e.to);
  if (next) {
    if (next !== st.current) standDown(w, st, st.current);
    st.current = next;
    st.arrival = e.kind;
    st.fromDoor = null;
    next.since = 0;
    enterRoom(w, st, next);
    for (const v of st.views) if (v.kind === 'ladder' || v.kind === 'trapdoor') st.armed.set(v, !inTrigger(w, st, v));
    // R16: the ladder lands 1.2 u beside the trapdoor, which stays disarmed until the hero's room is no longer its host.
    if (e.kind === 'ladder' && st.trap) { st.armed.set(st.trap, false); st.trapLockRoom = st.trap.roomId; hero.facing = awayFromTrapdoor(st, pos); }
  }
  return true;
}

/** The Vigil script of an Ossuary world's arena (its state for F's telemetry / kill booking, D, tests), or null. */
export function ossuaryVigil(w: WorldLike): VigilView | null {
  const st = worlds.get(w);
  if (!st) return null;
  for (const rt of st.rooms.values()) if (rt.vigil) return vigilViewOf(rt.vigil);
  return null;
}
