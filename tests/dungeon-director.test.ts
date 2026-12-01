/**
 * Ossuary room director (SPEC §6.8, §6.9, §5.6; M2_PLAN §3.8 B `dungeon-director`, `dungeon-secret`; R1–R13): activation,
 * seal when the door tiles clear, unseal, `roomCleared` once, the route cache invalidated on every door change, no live
 * foe outside the active room, `enemiesAlive` / `enemiesRemainingInWave` every step, last stand in a room, the opening
 * urn, chests, the font, stairs, the sealed gate, exits and their re-arm, death (killed spawns stay dead), arrivals,
 * and the floor view's room tracking. Every 'interact' FX / `interacted` event carries `roomId` (R2).
 */
import { describe, expect, it } from 'vitest';
import { OSSUARY_ROOM_PACING } from '../src/content/dungeons/ossuary/encounters';
import { UNLIT_TAG } from '../src/content/dungeons/ossuary/theme';
import { killEntity } from '../src/sim/combat';
import { cancelExit, dungeonHud, interactables, roomProgress, takeInWorldExit } from '../src/sim/dungeon/director';
import { planSize } from '../src/sim/dungeon/encounters';
import { generateFloor } from '../src/sim/dungeon/generate';
import { mapDungeonInfo, roomFootprint } from '../src/sim/dungeon/layout';
import { doorArrival } from '../src/sim/dungeon/ossuary';
import type { DungeonLayout, EncounterPlan, InteractableView, PlacedDoor, RoomInstance, RoomStart } from '../src/sim/dungeon/types';
import { createEnemy } from '../src/sim/enemies/factory';
import { inLastStand } from '../src/sim/enemies/kit';
import { routeWaypoint } from '../src/sim/enemies/route';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import type { Entity, FxEvent, GameEvents, InputIntent, Vec2 } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { makeChamberWorld } from './helpers/dungeonWorld';

interface D {
  w: World; hero: Entity; layout: DungeonLayout; room: RoomInstance; fx: FxEvent[];
  entered: number[]; cleared: number[]; used: GameEvents['interacted'][];
}

function world(layout: DungeonLayout, roomId: number, start: Partial<RoomStart> = {}, presentation: 'chamber' | 'floor' = 'chamber'): D {
  const { w, hero, room } = makeChamberWorld({ layout, roomId, start, presentation });
  const d: D = { w, hero: hero!, layout, room, fx: [], entered: [], cleared: [], used: [] };
  w.events.on('roomEntered', (e) => d.entered.push(e.roomId));
  w.events.on('roomCleared', (e) => d.cleared.push(e.roomId));
  w.events.on('interacted', (e) => d.used.push(e));
  for (const f of w.drainFx()) d.fx.push(f);
  return d;
}

function step(d: D, n = 1, intent: InputIntent = emptyIntent(), each?: () => void): void {
  for (let i = 0; i < n; i++) {
    if (d.hero.alive && d.hero.health) d.hero.health.hp = d.hero.health.max;
    stepWorld(d.w, intent, SIM_DT);
    for (const f of d.w.drainFx()) d.fx.push(f);
    d.w.hitstop = 0;
    each?.();
  }
}
const living = (w: World): Entity[] => w.entities.filter((e) => e.kind === 'enemy' && e.team === 'enemy' && e.alive && !e.remove);
const killAll = (d: D): void => { for (const e of living(d.w)) killEntity(d.w, e, d.hero, null); };
const until = (d: D, done: () => boolean, sec = 30, each?: () => void): void => {
  for (let n = 0; n < Math.round(sec / SIM_DT) && !done(); n++) step(d, 1, emptyIntent(), each);
};
const view = (d: D, kind: InteractableView['kind']): InteractableView | undefined => interactables(d.w).find((v) => v.kind === kind);
const interactFx = (d: D): Extract<FxEvent, { type: 'interact' }>[] => d.fx.filter((f): f is Extract<FxEvent, { type: 'interact' }> => f.type === 'interact');
const sfx = (d: D, id: string): number => d.fx.filter((f) => f.type === 'sfx' && f.id === id).length;
const local = (d: D, p: Vec2): Vec2 => { const o = mapDungeonInfo(d.w.map)!.origin; return { x: p.x - o.x, y: p.y - o.y }; };
const doorSolid = (d: D, room: RoomInstance): number[] => room.doors.flatMap((dr) => dr.tiles.map((t) => {
  const p = local(d, t); return d.w.map.solid[p.y * d.w.map.width + p.x];
}));
const INWARD = { n: { x: 0, y: 1 }, s: { x: 0, y: -1 }, w: { x: 1, y: 0 }, e: { x: -1, y: 0 } } as const;
/** Map-frame point `depth` u OUTWARD past the inner face of `door` (negative = inside the room), on the door's axis. */
function atDepth(d: D, door: PlacedDoor, depth: number): Vec2 {
  const a = doorArrival(door.tiles.map((t) => local(d, t)), door.edge);
  const i = INWARD[door.edge];
  const inset = OSSUARY_ROOM_PACING.arrivalInset;
  return { x: a.pos.x - i.x * (inset + depth), y: a.pos.y - i.y * (inset + depth) };
}
/** How far the hero's centre is past `door`'s inner face, outward (negative = inside). */
function depthOf(d: D, door: PlacedDoor): number {
  const a = doorArrival(door.tiles.map((t) => local(d, t)), door.edge);
  const i = INWARD[door.edge];
  return -((d.hero.pos.x - a.pos.x) * i.x + (d.hero.pos.y - a.pos.y) * i.y) - OSSUARY_ROOM_PACING.arrivalInset;
}
/** The hero's centre on the room side of every door's inner face. */
const heroInside = (d: D, room: RoomInstance): boolean => room.doors.every((dr) => depthOf(d, dr) < 0);
const put = (d: D, p: Vec2): void => { d.hero.pos.x = p.x; d.hero.pos.y = p.y; d.hero.prevPos.x = p.x; d.hero.prevPos.y = p.y; d.hero.vel.x = 0; d.hero.vel.y = 0; };
const doorViews = (d: D, roomId: number): InteractableView[] => interactables(d.w).filter((v) => v.kind === 'door' && v.roomId === roomId);
const seals = (d: D): number => interactFx(d).filter((f) => f.phase === 'seal').length;
/** Walk out through `door`: the move intent pointing outward. */
const outward = (door: PlacedDoor): InputIntent => { const i = emptyIntent(); i.move = { x: -INWARD[door.edge].x, y: -INWARD[door.edge].y }; return i; };
/** A Ruinous Leap (slot 0) aimed 5 u outward through `door`. */
const leapOut = (door: PlacedDoor): InputIntent => {
  const i = emptyIntent();
  i.abilityPressed = [true, false, false];
  i.abilityAim = [{ x: -INWARD[door.edge].x * 5 / 7, y: -INWARD[door.edge].y * 5 / 7 }, null, null];
  return i;
};

/** The first generated Descent-I floor (seeds 1..) matching `pred`. */
function findLayout(floor: number, pred: (l: DungeonLayout) => boolean): DungeonLayout {
  for (let s = 1; s < 400; s++) { const l = generateFloor(s, 1, floor); if (pred(l)) return l; }
  throw new Error('no layout');
}
const roomWhere = (l: DungeonLayout, pred: (r: RoomInstance) => boolean): RoomInstance => l.rooms.find(pred)!;
const combat1 = (l: DungeonLayout): RoomInstance => roomWhere(l, (r) => r.role === 'combat' && r.cells.w * r.cells.h === 1 && !!r.encounter && r.id !== l.secret.hostId && r.encounter.packs.length === 1);

describe('activation, seal, clear and unseal in a chamber (SPEC §6.8)', () => {
  const l = findLayout(1, (x) => !!combat1(x));
  const room = combat1(l);

  it('arrival + 0.6 s → activation: roomEntered; doors seal at once (FX + door_seal, roomId, solid, routes invalidated) → 0.4 s drop → pack 1 0.6 s later', () => {
    const door = room.doors[0];
    const d = world(l, room.id, { arrival: 'door', fromDoor: door.id });
    step(d);
    expect(d.entered).toEqual([]); // SPEC §6.8: roomEntered marks the activation, not the arrival
    expect(d.w.director.phase).toBe('intermission');
    // A route from the corridor stub outside the door to a corner socket (no line of sight): cached now, dead once sealed.
    const laneEnd = (() => {
      const o = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[door.edge];
      let t = local(d, door.tiles[0]);
      while (t.x + o[0] >= 0 && t.y + o[1] >= 0 && t.x + o[0] < d.w.map.width && t.y + o[1] < d.w.map.height) t = { x: t.x + o[0], y: t.y + o[1] };
      return { x: t.x + 0.5, y: t.y + 0.5 };
    })();
    const corner = local(d, room.spawns.find((s) => s.group === 'a')!.pos);
    expect(routeWaypoint(d.w, laneEnd, corner, { x: 0, y: 0 })).not.toBeNull();
    step(d, Math.round(0.5 / SIM_DT));
    expect(interactFx(d).filter((f) => f.phase === 'seal')).toEqual([]);
    expect(d.entered).toEqual([]);
    let sealedAt = -1;
    until(d, () => seals(d) > 0, 0.5);
    sealedAt = d.w.time;
    expect(d.entered).toEqual([room.id]);
    const sealFx = interactFx(d).filter((f) => f.phase === 'seal');
    expect(sealFx.map((f) => [f.kind, f.id, f.roomId])).toEqual(room.doors.map((dr) => ['door', dr.id, room.id]));
    expect(sfx(d, 'door_seal')).toBe(room.doors.length);
    expect(view(d, 'door')!.state).toBe('locked');
    // The door tiles close to bodies the moment the seal starts (the 0.4 s drop is presentation only).
    expect(doorSolid(d, room).every((v) => v === 1)).toBe(true);
    expect(d.w.map.wallMask!.some((v, i) => v === 0 && d.w.map.solid[i] === 1)).toBe(true);
    expect(routeWaypoint(d.w, laneEnd, corner, { x: 0, y: 0 })).toBeNull(); // invalidateRoutes on the seal
    expect(dungeonHud(d.w)!.sealed).toBe(true);
    expect(d.w.director.phase).toBe('fighting');
    step(d, Math.round(0.45 / SIM_DT));
    expect(doorSolid(d, room).every((v) => v === 1)).toBe(true);
    expect(living(d.w)).toHaveLength(0);
    // Pack 1 is queued 0.4 s drop + 0.6 s rise after the seal started.
    until(d, () => d.w.director.enemiesRemainingInWave > 0, 1.2);
    expect(d.w.time - sealedAt).toBeGreaterThanOrEqual(1.0 - 1e-6);
    expect(d.w.time - sealedAt).toBeLessThan(1.0 + 2 * SIM_DT);
    until(d, () => living(d.w).length > 0, 1.0);
    expect(living(d.w).length).toBeGreaterThan(0);
    expect(d.entered).toEqual([room.id]);
  });

  it('spawns ≥ 4 u from the hero and every door; enemiesAlive / remaining every step; roomCleared once; doors reopen; chests', () => {
    const d = world(l, room.id, { arrival: 'door', fromDoor: room.doors[0].id });
    const doors = room.doors.flatMap((dr) => dr.tiles.map((t) => { const p = local(d, t); return { x: p.x + 0.5, y: p.y + 0.5 }; }));
    const seen = new Set<Entity>();
    until(d, () => living(d.w).length === planSize(room.encounter!), 10, () => {
      for (const e of living(d.w)) {
        if (seen.has(e)) continue;
        seen.add(e);
        expect(Math.hypot(e.pos.x - d.hero.pos.x, e.pos.y - d.hero.pos.y)).toBeGreaterThanOrEqual(3.9);
        for (const q of doors) expect(Math.hypot(e.pos.x - q.x, e.pos.y - q.y)).toBeGreaterThanOrEqual(3.9);
      }
      const dir = d.w.director;
      expect(dir.enemiesAlive).toBe(living(d.w).length);
      expect(dungeonHud(d.w)!.remaining).toBe(dir.enemiesRemainingInWave);
    });
    expect(seen.size).toBe(planSize(room.encounter!));
    expect(d.w.entities.filter((e) => e.kind === 'enemy').every((e) => e.rank === 'normal' || e.rank === 'elite')).toBe(true);
    killAll(d);
    step(d, 2);
    expect(d.cleared).toEqual([room.id]);
    expect(dungeonHud(d.w)).toMatchObject({ sealed: false, checkpointSeq: 1, remaining: 0 });
    expect(doorSolid(d, room).every((v) => v === 0)).toBe(true);
    expect(interactFx(d).filter((f) => f.phase === 'open' && f.kind === 'door').map((f) => f.roomId)).toEqual(room.doors.map(() => room.id));
    expect(sfx(d, 'door_open')).toBe(room.doors.length);
    expect(d.w.director.phase).toBe('intermission');
    step(d, 300);
    expect(d.cleared).toEqual([room.id]);
    expect(roomProgress(d.w)).toMatchObject({ roomId: room.id, cleared: true, arrival: 'door', fromDoor: room.doors[0].id });
    expect(roomProgress(d.w)!.killedSpawns).toEqual(Array.from({ length: planSize(room.encounter!) }, (_, i) => i));
  });

  it('the opening urn breaks on the first sealed clear only (urnPending), with its key, roomId and FX', () => {
    const d = world(l, room.id, { urnPending: true });
    expect(view(d, 'urn')).toMatchObject({ state: 'idle', roomId: room.id });
    until(d, () => d.w.director.phase === 'fighting' && living(d.w).length > 0, 5);
    until(d, () => d.cleared.length > 0, 20, () => killAll(d));
    expect(view(d, 'urn')!.state).toBe('open');
    expect(interactFx(d).filter((f) => f.kind === 'urn')).toEqual([expect.objectContaining({ phase: 'open', id: room.id, roomId: room.id })]);
    expect(sfx(d, 'urn_break')).toBe(1);
    const later = world(l, room.id, { urnPending: false });
    expect(view(later, 'urn')).toBeUndefined();
  });

  it('a cleared room re-entered starts calm: no seal, no spawns, nothing cleared again', () => {
    const d = world(l, room.id, { cleared: true, clearedRooms: [room.id] });
    step(d, Math.round(3 / SIM_DT));
    expect(interactFx(d).filter((f) => f.phase === 'seal')).toEqual([]);
    expect(living(d.w)).toHaveLength(0);
    expect(d.cleared).toEqual([]);
    expect(dungeonHud(d.w)!.checkpointSeq).toBe(0);
  });
});

describe('the seal waits for clear door tiles and the hero inside; nobody is shut out (SPEC §6.8)', () => {
  // Review B-1 (soft-lock): Descent I seed 1 floor 1, the first 1 × 1 combat room, arrival through its 's' door.
  const l = generateFloor(1, 1, 1);
  const room = roomWhere(l, (r) => r.role === 'combat' && r.cells.w * r.cells.h === 1 && !!r.encounter && r.id !== l.secret.hostId);
  const door = room.doors.find((x) => x.edge === 's') ?? room.doors[0];
  const at = (start: Partial<RoomStart> = {}): D => world(l, room.id, { arrival: 'door', fromDoor: door.id, ...start });
  /** The invariant: whenever any door tile of the room is solid, the hero's centre is inside every inner face. */
  const neverShutOut = (d: D) => (): void => {
    if (doorSolid(d, room).some((v) => v === 1)) expect(heroInside(d, room), `t ${d.w.time.toFixed(3)} depth ${depthOf(d, door).toFixed(2)}`).toBe(true);
  };

  it('a foe standing on a door tile delays the seal; once it leaves, the doors drop (and close) on the next step', () => {
    const d = at();
    const t = local(d, door.tiles[0]);
    const dummy = createEnemy(d.w, 'training_dummy', { x: t.x + 0.5, y: t.y + 0.5 });
    step(d, Math.round(1.5 / SIM_DT));
    expect(d.entered).toEqual([room.id]); // activated (0.6 s), waiting for the tiles
    expect(seals(d)).toBe(0);
    expect(sfx(d, 'door_seal')).toBe(0);
    expect(doorViews(d, room.id).every((v) => v.state === 'open')).toBe(true);
    expect(doorSolid(d, room).every((v) => v === 0)).toBe(true);
    expect(d.w.director.phase).toBe('intermission');
    dummy.remove = true;
    step(d, 2);
    expect(seals(d)).toBe(room.doors.length);
    expect(doorSolid(d, room).every((v) => v === 1)).toBe(true);
  });

  it('the hero overlapping a door tile, or standing in the lane beyond it, delays the seal', () => {
    const d = at();
    put(d, atDepth(d, door, -0.2)); // centre inside the inner face, body over the door tile
    step(d, Math.round(1.5 / SIM_DT));
    expect(seals(d)).toBe(0);
    put(d, atDepth(d, door, 1 + d.hero.radius + 0.03)); // fully past the door tile, in the lane
    step(d, Math.round(1.0 / SIM_DT));
    expect(seals(d)).toBe(0);
    expect(doorSolid(d, room).every((v) => v === 0)).toBe(true);
    expect(dungeonHud(d.w)!.exit).toBeNull(); // standing still in the lane is not an exit (moving outward is)
    put(d, atDepth(d, door, -1.2));
    step(d, 2);
    expect(seals(d)).toBe(room.doors.length);
    expect(doorSolid(d, room).every((v) => v === 1)).toBe(true);
    expect(heroInside(d, room)).toBe(true);
  });

  it('walking out during the 0.4 s drop: the hero stays inside, pack 1 rises, the room clears and reopens', () => {
    const d = at();
    until(d, () => doorViews(d, room.id).some((v) => v.state === 'locked'), 2);
    expect(seals(d)).toBe(room.doors.length);
    for (let n = 0; n < Math.round(1.0 / SIM_DT); n++) { step(d, 1, outward(door)); neverShutOut(d)(); }
    expect(heroInside(d, room)).toBe(true);
    expect(depthOf(d, door)).toBeLessThan(-d.hero.radius + 0.05); // stopped at the closed gap
    until(d, () => living(d.w).length > 0, 3);
    expect(living(d.w).length).toBeGreaterThan(0);
    until(d, () => d.cleared.length > 0, 20, () => killAll(d));
    expect(d.cleared).toEqual([room.id]);
    expect(doorSolid(d, room).every((v) => v === 0)).toBe(true);
    expect(doorViews(d, room.id).every((v) => v.state === 'open')).toBe(true);
  });

  it('Ruinous Leap aimed out through the door, pressed on any frame around the seal, never lands outside a sealed room', () => {
    for (let k = 0; k < 24; k++) {
      const d = at();
      const pressAt = 0.45 + k * 2 * SIM_DT; // 0.45 s … 1.22 s: before, on and after the seal start (≈ 0.62 s)
      const check = neverShutOut(d);
      let pressed = false;
      for (let n = 0; n < Math.round(3 / SIM_DT); n++) {
        const go = !pressed && d.w.time >= pressAt - 1e-9;
        if (go) pressed = true;
        step(d, 1, go ? leapOut(door) : emptyIntent());
        check();
      }
      expect(pressed).toBe(true);
      // Either the room sealed with the hero inside, or the hero left before it could seal (doors open, room waiting).
      if (seals(d) > 0) expect(heroInside(d, room), `press ${pressAt.toFixed(3)}`).toBe(true);
      else expect(doorSolid(d, room).every((v) => v === 0), `press ${pressAt.toFixed(3)}`).toBe(true);
    }
  });
});

describe('death and killed spawns (SPEC §5.6, R7)', () => {
  const l = findLayout(2, (x) => !!combat1(x));
  const room = combat1(l);

  it('defeat: exit null, the world intact; spawns killed before the death stay dead on the rise', () => {
    const d = world(l, room.id);
    until(d, () => living(d.w).length === planSize(room.encounter!), 10);
    const first = living(d.w).slice(0, 2);
    for (const e of first) killEntity(d.w, e, d.hero, null);
    step(d);
    const killed = roomProgress(d.w)!.killedSpawns;
    expect(killed).toHaveLength(2);
    killEntity(d.w, d.hero, null, null);
    step(d, 5);
    expect(d.w.director.phase).toBe('defeat');
    expect(dungeonHud(d.w)!.exit).toBeNull();
    expect(living(d.w).length).toBe(planSize(room.encounter!) - 2);
    expect(roomProgress(d.w)!.killedSpawns).toEqual(killed);
    // The rise: the same room again with the kills kept (the session builds it from RunDoc).
    const again = world(l, room.id, { killedSpawns: killed });
    until(again, () => living(again.w).length > 0 && again.w.time > 4, 8);
    expect(living(again.w)).toHaveLength(planSize(room.encounter!) - 2);
    until(again, () => again.cleared.length > 0, 10, () => killAll(again));
    expect(roomProgress(again.w)!.killedSpawns).toHaveLength(planSize(room.encounter!));
  });

  it('every spawn killed before: the room clears on activation without sealing', () => {
    const all = Array.from({ length: planSize(room.encounter!) }, (_, i) => i);
    const d = world(l, room.id, { killedSpawns: all });
    step(d, Math.round(1 / SIM_DT));
    expect(d.cleared).toEqual([room.id]);
    expect(interactFx(d).filter((f) => f.phase === 'seal')).toEqual([]);
  });
});

describe('last stand inside a room (SPEC §6.8)', () => {
  it('engages when the last two foes are a cultist and a caller; queued pack-2 arrivals block it', () => {
    const l = findLayout(2, (x) => !!combat1(x));
    const room = combat1(l);
    const plan = (packs: EncounterPlan['packs']): void => { room.encounter = { budget: 5, motif: 't', packs }; };
    const a = room.spawns.find((s) => s.group === 'a')!.id;
    plan([{ defs: [{ defId: 'ash_cultist', socket: a }, { defId: 'bone_caller', socket: a }], trigger: 'enter' }]);
    const solo = world(l, room.id);
    until(solo, () => living(solo.w).length === 2 && solo.w.time > 3, 6);
    expect(solo.w.director.enemiesRemainingInWave).toBe(2);
    expect(inLastStand(solo.w)).toBe(true);
    plan([
      { defs: [{ defId: 'ash_cultist', socket: a }, { defId: 'bone_caller', socket: a }], trigger: 'enter' },
      { defs: [{ defId: 'husk', socket: a }, { defId: 'husk', socket: a }], trigger: { remainingAtMost: 0, orAfterSec: 99 } },
    ]);
    const queued = world(l, room.id);
    until(queued, () => living(queued.w).length === 2 && queued.w.time > 3, 6);
    expect(queued.w.director.enemiesRemainingInWave).toBe(4);
    expect(inLastStand(queued.w)).toBe(false);
  });
});

describe('exits, re-arm and the shell hooks (SPEC §6.8, R8)', () => {
  const l = findLayout(1, (x) => !!combat1(x) && x.rooms.some((r) => r.role === 'font'));
  const room = combat1(l);

  it('a door exit: 0.6 u past the inner face moving outward; never while sealed', () => {
    const door = room.doors[0];
    const d = world(l, room.id, { arrival: 'door', fromDoor: door.id, cleared: true, clearedRooms: [room.id] });
    const a = doorArrival(door.tiles.map((t) => local(d, t)), door.edge);
    expect(Math.hypot(d.hero.pos.x - a.pos.x, d.hero.pos.y - a.pos.y)).toBeLessThan(1e-9);
    expect(d.hero.facing).toBeCloseTo(a.facing);
    const out = emptyIntent();
    out.move = { x: -Math.cos(a.facing), y: -Math.sin(a.facing) };
    for (let n = 0; n < 120 && !dungeonHud(d.w)!.exit; n++) step(d, 1, out);
    expect(dungeonHud(d.w)!.exit).toEqual({ kind: 'door', doorId: door.id, to: door.to });
    // Sealed: walking out does nothing.
    const s = world(l, room.id, { arrival: 'door', fromDoor: door.id });
    until(s, () => dungeonHud(s.w)!.sealed, 5);
    for (let n = 0; n < 120; n++) step(s, 1, out);
    expect(dungeonHud(s.w)!.exit).toBeNull();
  });

  it('stairs: stepping on the 2 x 2 exits; cancelExit re-arms only after the hero leaves; the floor-3 gate is runEnd', () => {
    const exitRoom = roomWhere(l, (r) => r.id === l.exit);
    const d = world(l, exitRoom.id, { arrival: 'door', fromDoor: exitRoom.doors[0].id });
    const st = view(d, 'stairs')!;
    d.hero.pos.x = st.pos.x; d.hero.pos.y = st.pos.y;
    step(d);
    expect(dungeonHud(d.w)!.exit).toEqual({ kind: 'stairs' });
    expect(d.used.at(-1)).toMatchObject({ kind: 'stairs', id: exitRoom.id, roomId: exitRoom.id });
    cancelExit(d.w);
    step(d, 30);
    expect(dungeonHud(d.w)!.exit).toBeNull();
    d.hero.pos.x = st.pos.x + 3; step(d, 2);
    d.hero.pos.x = st.pos.x; step(d);
    expect(dungeonHud(d.w)!.exit).toEqual({ kind: 'stairs' });
    const l3 = generateFloor(4, 2, 3);
    const gateRoom = roomWhere(l3, (r) => r.id === l3.exit);
    const g = world(l3, gateRoom.id, { arrival: 'door', fromDoor: gateRoom.doors[0].id });
    const gv = view(g, 'gate')!;
    expect(gv.state).toBe('locked');
    g.hero.pos.x = gv.pos.x; g.hero.pos.y = gv.pos.y;
    step(g);
    expect(dungeonHud(g.w)!.exit).toEqual({ kind: 'runEnd', result: 'cleared' });
    expect(takeInWorldExit(g.w)).toBe(false);
  });

  it('the Ichor Font refills the flasks once, within 1.0 u, only with a flask missing', () => {
    const font = roomWhere(l, (r) => r.role === 'font');
    const d = world(l, font.id, { arrival: 'door', fromDoor: font.doors[0].id });
    const fv = view(d, 'font')!;
    d.hero.pos.x = fv.pos.x; d.hero.pos.y = fv.pos.y + 0.5;
    step(d);
    expect(fv.state).toBe('idle'); // full flasks: kept for later
    d.hero.player!.potionCharges = 0;
    step(d);
    expect(fv.state).toBe('used');
    expect(d.hero.player!.potionCharges).toBe(d.hero.player!.potionMax);
    expect(roomProgress(d.w)!.fontsUsed).toEqual([font.id]);
    expect(interactFx(d).filter((f) => f.kind === 'font')).toEqual([expect.objectContaining({ phase: 'use', roomId: font.id })]);
    expect(sfx(d, 'font_drink')).toBe(1);
    d.hero.player!.potionCharges = 0;
    step(d, 10);
    expect(d.hero.player!.potionCharges).toBe(0);
  });

  it('a chest opens within 1.2 u once the room is calm, once, with its roomId', () => {
    const t = roomWhere(l, (r) => r.role === 'treasure');
    const d = world(l, t.id, { arrival: 'door', fromDoor: t.doors[0].id });
    const cv = view(d, 'chest')!;
    expect(cv.state).toBe(t.encounter ? 'locked' : 'idle');
    if (t.encounter) until(d, () => d.cleared.length > 0, 20, () => killAll(d));
    d.hero.pos.x = cv.pos.x + 1.0; d.hero.pos.y = cv.pos.y;
    step(d);
    expect(cv.state).toBe('open');
    expect(d.used.filter((u) => u.kind === 'chest')).toEqual([expect.objectContaining({ id: t.chests[0].id, roomId: t.id })]);
    expect(roomProgress(d.w)!.chestsOpened).toEqual([t.chests[0].id]);
    step(d, 30);
    expect(d.used.filter((u) => u.kind === 'chest')).toHaveLength(1);
  });

  it('no live foe outside the active room (chamber): every foe stands in the room footprint', () => {
    const d = world(l, room.id);
    const fp = roomFootprint(l, room.id);
    const o = mapDungeonInfo(d.w.map)!.origin;
    until(d, () => d.w.time > 6, 7, () => {
      for (const e of living(d.w)) {
        expect(e.pos.x + o.x).toBeGreaterThanOrEqual(fp.x0);
        expect(e.pos.x + o.x).toBeLessThanOrEqual(fp.x1);
        expect(e.pos.y + o.y).toBeGreaterThanOrEqual(fp.y0);
        expect(e.pos.y + o.y).toBeLessThanOrEqual(fp.y1);
      }
    });
  });

  it('room without an encounter: cleared on its first visit (R12: checkpointSeq++, roomsCleared++)', () => {
    const d = world(l, l.entry);
    step(d);
    expect(d.cleared).toEqual([l.entry]);
    expect(dungeonHud(d.w)).toMatchObject({ roomsCleared: 1, checkpointSeq: 1, roomRole: 'entry' });
    expect(roomProgress(d.w)!.cleared).toBe(true);
    // The floor whisper on the first entry of a floor.
    expect(d.fx.some((f) => f.type === 'announce' && f.style === 'floor' && f.text === 'The Charnel Stair')).toBe(true);
    expect(Math.hypot(d.hero.pos.x - local(d, roomWhere(l, (r) => r.id === l.entry).entryPoint!).x, d.hero.pos.y - local(d, roomWhere(l, (r) => r.id === l.entry).entryPoint!).y)).toBeLessThan(0.05);
  });
});

describe('secrets: the trapdoor and the reliquary (SPEC §6.9; dungeon-secret)', () => {
  const l = findLayout(1, (x) => roomWhere(x, (r) => r.id === x.secret.hostId).encounter === null);
  const host = roomWhere(l, (r) => r.id === l.secret.hostId);

  it('hidden with its tell; the hollow footstep ≤ once per 1.2 s; a slam strike within 1.6 u reveals it (others do not)', () => {
    const d = world(l, host.id, { arrival: 'door', fromDoor: host.doors[0].id });
    const t = view(d, 'trapdoor')!;
    expect(t).toMatchObject({ state: 'hidden', tell: true, to: l.secret.roomId, roomId: host.id });
    d.hero.pos.x = t.pos.x + 1.0; d.hero.pos.y = t.pos.y;
    step(d, Math.round(2.5 / SIM_DT));
    expect(sfx(d, 'trapdoor_hollow')).toBe(3);
    // Standing on a hidden trapdoor does nothing.
    d.hero.pos.x = t.pos.x; step(d, 5);
    expect(dungeonHud(d.w)!.exit).toBeNull();
    const strike = (tags: string[], dx: number): void => {
      d.w.events.emit('strikeResolved', { source: d.hero, abilityId: 'x', tags: tags as never, pos: { x: t.pos.x + dx, y: t.pos.y }, hits: 0 });
    };
    d.hero.pos.x = t.pos.x + 3; step(d, 2);
    strike(['melee'], 0.5);
    strike(['slam'], 1.7);
    expect(t.state).toBe('hidden');
    strike(['slam', 'aoe'], 1.5);
    expect(t.state).toBe('idle');
    expect(t.tell).toBeUndefined();
    step(d);
    expect(interactFx(d).filter((f) => f.kind === 'trapdoor')).toEqual([expect.objectContaining({ phase: 'reveal', roomId: host.id })]);
    expect(d.fx.some((f) => f.type === 'announce' && f.style === 'secret' && f.text === 'A hollow beneath the ash')).toBe(true);
    expect(roomProgress(d.w)!.secretRevealed).toBe(true);
    d.hero.pos.x = t.pos.x; d.hero.pos.y = t.pos.y; step(d);
    expect(dungeonHud(d.w)!.exit).toEqual({ kind: 'trapdoor', to: l.secret.roomId });
  });

  it('the reliquary: trapdoor arrival, a secret chest (kind secret), the ladder back; ladder arrival beside the trapdoor', () => {
    const s = world(l, l.secret.roomId, { arrival: 'trapdoor', secretRevealed: true });
    expect(s.hero.pos).toEqual(local(s, l.secret.arrival));
    expect(living(s.w)).toHaveLength(0);
    const chest = view(s, 'chest')!;
    expect(chest.state).toBe('idle');
    const lad = view(s, 'ladder')!;
    expect(lad).toMatchObject({ to: host.id, roomId: l.secret.roomId });
    s.hero.pos.x = lad.pos.x; s.hero.pos.y = lad.pos.y; step(s);
    expect(dungeonHud(s.w)!.exit).toEqual({ kind: 'ladder', to: host.id });
    const back = world(l, host.id, { arrival: 'ladder', secretRevealed: true, cleared: true, clearedRooms: [host.id] });
    const t = view(back, 'trapdoor')!;
    const dd = Math.hypot(back.hero.pos.x - t.pos.x, back.hero.pos.y - t.pos.y);
    expect(dd).toBeGreaterThan(OSSUARY_ROOM_PACING.hatchRadius);
    expect(dd).toBeLessThan(2);
    step(back, 10);
    expect(dungeonHud(back.w)!.exit).toBeNull();
  });
});

describe('a trapdoor revealed mid-fight stays shut until the room is calm (QA Q29; SPEC §6.8, §6.9)', () => {
  // A secret host with a SEALING encounter (combat / elite / treasure): a slam can reveal the trapdoor during the fight.
  const l = findLayout(1, (x) => { const h = roomWhere(x, (r) => r.id === x.secret.hostId); return !!h.encounter && ['combat', 'elite', 'treasure'].includes(h.role); });
  const host = roomWhere(l, (r) => r.id === l.secret.hostId);

  it('slam reveal mid-fight, the hero on the hatch: no exit, the doors stay sealed; the pack dies → the trapdoor exits', () => {
    const d = world(l, host.id, { arrival: 'door', fromDoor: host.doors[0].id });
    until(d, () => living(d.w).length > 0, 5);
    expect(living(d.w).length).toBeGreaterThan(0);
    expect(dungeonHud(d.w)!.sealed).toBe(true);
    const t = view(d, 'trapdoor')!;
    expect(t.state).toBe('hidden');
    d.w.events.emit('strikeResolved', { source: d.hero, abilityId: 'revenant.sundering_slam', tags: ['slam'], pos: { x: t.pos.x + 1.0, y: t.pos.y }, hits: 0 });
    expect(t.state).toBe('idle'); // revealed during the fight
    const onHatch = (): void => { if (living(d.w).length > 0) put(d, t.pos); };
    put(d, t.pos);
    step(d, 30, emptyIntent(), onHatch);
    expect(living(d.w).length).toBeGreaterThan(0);
    expect(dungeonHud(d.w)!.exit).toBeNull();
    expect(dungeonHud(d.w)!.sealed).toBe(true);
    expect(doorSolid(d, host).every((v) => v === 1)).toBe(true);
    expect(doorViews(d, host.id).every((v) => v.state === 'locked')).toBe(true);
    // Kill every pack (later waves too) with the hero kept on the hatch: it exits only once the room is calm.
    until(d, () => d.cleared.includes(host.id) || dungeonHud(d.w)!.exit !== null, 30, () => { put(d, t.pos); killAll(d); });
    expect(d.cleared).toEqual([host.id]);
    put(d, t.pos);
    step(d);
    expect(dungeonHud(d.w)!.exit).toEqual({ kind: 'trapdoor', to: l.secret.roomId });
  });
});

describe('the ladder arrival never drops the hero back through the trapdoor (QA Q1/Q22; both presentations)', () => {
  const P = OSSUARY_ROOM_PACING;
  const toward = (from: Vec2, to: Vec2): InputIntent => {
    const i = emptyIntent(), dx = to.x - from.x, dy = to.y - from.y, L = Math.hypot(dx, dy) || 1;
    i.move = { x: dx / L, y: dy / L };
    return i;
  };
  /** Walk straight at `goal` (a fresh intent every step) until within `reach`, an exit, or `sec`. */
  const walk = (d: D, goal: Vec2, reach = 0.3, sec = 6): void => {
    for (let n = 0; n < Math.round(sec / SIM_DT); n++) {
      if (dungeonHud(d.w)!.exit || Math.hypot(goal.x - d.hero.pos.x, goal.y - d.hero.pos.y) <= reach) return;
      step(d, 1, toward(d.hero.pos, goal));
    }
  };
  /** Walk straight away from `from` until farther than `far` (or blocked / `sec`). */
  const walkAway = (d: D, from: Vec2, far: number, sec = 2): void => {
    for (let n = 0; n < Math.round(sec / SIM_DT) && Math.hypot(d.hero.pos.x - from.x, d.hero.pos.y - from.y) <= far; n++) {
      step(d, 1, toward(from, d.hero.pos));
    }
  };
  const segDist = (a: Vec2, b: Vec2, p: Vec2): number => {
    const bx = b.x - a.x, by = b.y - a.y, L2 = bx * bx + by * by;
    const k = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * bx + (p.y - a.y) * by) / L2)) : 0;
    return Math.hypot(a.x + bx * k - p.x, a.y + by * k - p.y);
  };
  const doorGoal = (d: D, dr: PlacedDoor): Vec2 => doorArrival(dr.tiles.map((t) => local(d, t)), dr.edge).pos;
  const trapOf = (d: D): InteractableView => view(d, 'trapdoor')!;
  const awayFacing = (d: D): number => {
    const t = trapOf(d);
    return Math.cos(d.hero.facing - Math.atan2(d.hero.pos.y - t.pos.y, d.hero.pos.x - t.pos.x));
  };
  const cases: DungeonLayout[] = [];
  for (const descent of [1, 5]) for (let s = 1; s <= 12; s++) for (let f = 1; f <= 3; f++) cases.push(generateFloor(s, descent, f));
  /** The host chamber entered by the ladder (calm, the secret revealed). */
  const chamber = (l: DungeonLayout): D => world(l, l.secret.hostId, { arrival: 'ladder', secretRevealed: true, cleared: true, clearedRooms: [l.secret.hostId] });
  /** Floor view: start in the reliquary, step onto the ladder, take it in-world (beside the trapdoor in the host). */
  const floorByLadder = (l: DungeonLayout): D => {
    const d = world(l, l.secret.roomId, { arrival: 'trapdoor', secretRevealed: true, cleared: true, clearedRooms: [l.secret.hostId, l.secret.roomId] }, 'floor');
    put(d, view(d, 'ladder')!.pos);
    step(d);
    expect(dungeonHud(d.w)!.exit).toEqual({ kind: 'ladder', to: l.secret.hostId });
    expect(takeInWorldExit(d.w)).toBe(true);
    return d;
  };

  for (const presentation of ['chamber', 'floor'] as const) {
    it(`${presentation}: from the ladder arrival a straight walk to EVERY door of the host takes no exit (${cases.length} floors, Descents I / V, floors 1-3)`, () => {
      let walks = 0, crossings = 0;
      for (const l of cases.filter((_, i) => presentation === 'chamber' || i % 3 === 0)) {
        const host = roomWhere(l, (r) => r.id === l.secret.hostId);
        for (const dr of host.doors) {
          const d = presentation === 'chamber' ? chamber(l) : floorByLadder(l);
          const t = trapOf(d);
          const gap = Math.hypot(d.hero.pos.x - t.pos.x, d.hero.pos.y - t.pos.y);
          expect(gap).toBeGreaterThan(P.hatchRadius);
          expect(awayFacing(d), `seed floor ${l.descent}/${l.floor} facing`).toBeGreaterThan(0.999);
          const goal = doorGoal(d, dr);
          if (segDist(d.hero.pos, goal, t.pos) <= P.hatchRadius) crossings++;
          walk(d, goal);
          walks++;
          expect(dungeonHud(d.w)!.exit, `D${l.descent} f${l.floor} host ${host.id} door ${dr.id}`).toBeNull();
          expect(dungeonHud(d.w)!.roomId).toBe(host.id);
        }
      }
      expect(walks).toBeGreaterThan(presentation === 'chamber' ? 100 : 30);
      expect(crossings).toBeGreaterThan(presentation === 'chamber' ? 20 : 5); // the straight line crosses the hatch
    });

    // Inc 3 (R16, owner ruling 2026-12-01 item 6; SPEC §6.9 r2.8): replaces the Inc 2 `hatchRearmMargin` hysteresis.
    it(`${presentation}: the trapdoor climbed out of re-arms only once the hero LEAVES THE ROOM (R16)`, () => {
      let checked = 0;
      for (const l of cases) {
        const d = presentation === 'chamber' ? chamber(l) : floorByLadder(l);
        const t = trapOf(d);
        const dist = (): number => Math.hypot(d.hero.pos.x - t.pos.x, d.hero.pos.y - t.pos.y);
        // Back onto the hatch, far away (≥ 3 u: the old hysteresis would have re-armed) and back again: nothing.
        walk(d, t.pos, 0.05, 2);
        expect(dist()).toBeLessThan(0.1);
        expect(dungeonHud(d.w)!.exit).toBeNull();
        walkAway(d, t.pos, 3, 3);
        if (dist() <= 3) continue; // a wall in the way: try the next floor
        walk(d, t.pos, 0.05, 3);
        expect(dist()).toBeLessThan(0.1);
        expect(dungeonHud(d.w)!.exit, `D${l.descent} f${l.floor}`).toBeNull();
        expect(t.state).toBe('idle');
        if (presentation === 'floor') {
          // Out of the host through a door, then back to the hatch: it fires again.
          const host = roomWhere(l, (r) => r.id === l.secret.hostId);
          const dr = host.doors[0];
          walk(d, doorGoal(d, dr));
          for (let n = 0; n < 240 && dungeonHud(d.w)!.roomId === host.id; n++) step(d, 1, outward(dr));
          if (dungeonHud(d.w)!.roomId === host.id) continue;
          for (let n = 0; n < 240 && dungeonHud(d.w)!.roomId !== host.id; n++) step(d, 1, { ...emptyIntent(), move: { x: INWARD[dr.edge].x, y: INWARD[dr.edge].y } });
          walk(d, t.pos, 0.05, 4);
          if (dist() > P.hatchRadius) continue; // blocked on the way back: try the next floor
          expect(dungeonHud(d.w)!.exit, `D${l.descent} f${l.floor} after leaving the room`).toEqual({ kind: 'trapdoor', to: l.secret.roomId });
        }
        if (++checked >= 6) break;
      }
      expect(checked).toBe(6);
    });
  }

  it('chamber: a host entered by a DOOR (not the ladder) drops the hero through the revealed trapdoor as before', () => {
    let checked = 0;
    for (const l of cases) {
      const host = roomWhere(l, (r) => r.id === l.secret.hostId);
      const d = world(l, host.id, { arrival: 'door', fromDoor: host.doors[0].id, secretRevealed: true, cleared: true, clearedRooms: [host.id] });
      const t = trapOf(d);
      walk(d, t.pos, 0.05, 4);
      if (Math.hypot(d.hero.pos.x - t.pos.x, d.hero.pos.y - t.pos.y) > P.hatchRadius) continue;
      expect(dungeonHud(d.w)!.exit).toEqual({ kind: 'trapdoor', to: l.secret.roomId });
      if (++checked >= 4) break;
    }
    expect(checked).toBe(4);
  });
});

describe('floor view: one world, the room follows the hero (R8, RoomProgress)', () => {
  const l = findLayout(1, () => true);

  it('crossing a door moves roomId; roomEntered only at the activation (≥ 1.5 tiles in); doors never exit; roomProgress lists the rooms entered', () => {
    const entry = roomWhere(l, (r) => r.id === l.entry);
    const d = world(l, l.entry, {}, 'floor');
    expect(new Set(interactables(d.w).map((v) => v.roomId)).size).toBeGreaterThan(5);
    const door = entry.doors.find((dr) => roomWhere(l, (r) => r.id === dr.to).encounter !== null)!;
    expect(door).toBeDefined();
    const a = doorArrival(door.tiles, door.edge);
    const out = emptyIntent();
    out.move = { x: -Math.cos(a.facing), y: -Math.sin(a.facing) };
    for (let n = 0; n < 240 && dungeonHud(d.w)!.roomId === entry.id; n++) step(d, 1, out);
    expect(dungeonHud(d.w)!.roomId).toBe(door.to);
    expect(dungeonHud(d.w)!.exit).toBeNull();
    expect(d.entered).toEqual([]); // the entry has no encounter; the next room is not activated on the crossing
    const p = roomProgress(d.w)!;
    expect(p).toMatchObject({ presentation: 'floor', roomId: door.to, arrival: 'door', fromDoor: door.id });
    expect(p.rooms!.map((r) => r.roomId).sort()).toEqual([entry.id, door.to].sort());
    for (let n = 0; n < 120 && d.entered.length === 0; n++) step(d, 1, out);
    expect(d.entered).toEqual([door.to]);
  });

  it('takeInWorldExit: the trapdoor teleports into the reliquary inside the same world', () => {
    const host = roomWhere(l, (r) => r.id === l.secret.hostId);
    const d = world(l, host.id, { arrival: 'door', fromDoor: host.doors[0].id, secretRevealed: true, cleared: true, clearedRooms: [host.id] }, 'floor');
    const t = interactables(d.w).find((v) => v.kind === 'trapdoor')!;
    d.hero.pos.x = t.pos.x + 3; step(d, 2);
    d.hero.pos.x = t.pos.x; d.hero.pos.y = t.pos.y; step(d);
    expect(dungeonHud(d.w)!.exit).toEqual({ kind: 'trapdoor', to: l.secret.roomId });
    expect(takeInWorldExit(d.w)).toBe(true);
    expect(dungeonHud(d.w)!.exit).toBeNull();
    expect(d.hero.pos).toEqual(l.secret.arrival);
    step(d);
    expect(roomProgress(d.w)).toMatchObject({ roomId: l.secret.roomId, arrival: 'trapdoor', fromDoor: null });
  });
});

describe('floor view: rooms left behind stand down (no live foe outside the active room, no half-sealed room)', () => {
  /** The other side of `door` (the same edge id in room `door.to`), 1.2 u inside that room (floor frame = map frame). */
  const beyond = (l: DungeonLayout, door: PlacedDoor): Vec2 => {
    const nb = roomWhere(l, (r) => r.id === door.to).doors.find((x) => x.id === door.id)!;
    return doorArrival(nb.tiles, nb.edge).pos;
  };
  const urns = (d: D): InteractableView[] => interactables(d.w).filter((v) => v.kind === 'urn');
  const inRoom = (l: DungeonLayout, roomId: number, p: Vec2): boolean => {
    const fp = roomFootprint(l, roomId);
    return p.x >= fp.x0 && p.x < fp.x1 && p.y >= fp.y0 && p.y < fp.y1;
  };

  it('transit stragglers: the hero crosses on → they are removed (not killed), their kills kept; on return the rest re-arm', () => {
    const two = (r: RoomInstance): boolean => r.role === 'transit' && !!r.encounter && planSize(r.encounter) === 2;
    const l = findLayout(1, (x) => x.rooms.some(two));
    const tr = roomWhere(l, two);
    const door = tr.doors[0];
    const d = world(l, tr.id, { arrival: 'door', fromDoor: door.id }, 'floor');
    let kills = 0;
    d.w.events.on('killed', () => { kills++; });
    put(d, atDepth(d, door, -3));
    until(d, () => living(d.w).length === 2, 5);
    expect(d.entered).toEqual([tr.id]);
    expect(dungeonHud(d.w)!.sealed).toBe(false); // transit stragglers never seal
    const [first, second] = living(d.w);
    killEntity(d.w, first, d.hero, null);
    step(d);
    expect(kills).toBe(1);
    const killed = roomProgress(d.w)!.killedSpawns;
    expect(killed).toHaveLength(1);
    put(d, beyond(l, door));
    step(d);
    expect(dungeonHud(d.w)!.roomId).toBe(door.to);
    expect(second.remove || !d.w.entities.includes(second)).toBe(true);
    step(d, 2);
    expect(d.w.entities.filter((e) => e.kind === 'enemy' && e.alive && !e.remove && inRoom(l, tr.id, e.pos))).toEqual([]);
    expect(kills).toBe(1); // removed, never killed
    expect(roomProgress(d.w)!.rooms!.find((r) => r.roomId === tr.id)).toEqual({ roomId: tr.id, cleared: false, killedSpawns: killed });
    // Back in: only the straggler not killed rises again.
    put(d, atDepth(d, door, -3));
    until(d, () => living(d.w).length > 0 && d.w.director.enemiesRemainingInWave === living(d.w).length, 5);
    expect(living(d.w)).toHaveLength(1);
    expect(d.entered).toEqual([tr.id, tr.id]); // every activation raises roomEntered (as a chamber revisit does)
    until(d, () => d.cleared.includes(tr.id), 10, () => killAll(d));
    expect(roomProgress(d.w)!.rooms!.find((r) => r.roomId === tr.id)).toEqual({ roomId: tr.id, cleared: true, killedSpawns: [0, 1] });
  });

  const l = findLayout(1, (x) => x.rooms.some((r) => r.role === 'combat' && r.doors.length >= 2 && !!r.encounter && r.id !== x.secret.hostId));
  const cr = roomWhere(l, (r) => r.role === 'combat' && r.doors.length >= 2 && !!r.encounter && r.id !== l.secret.hostId);
  const [A, B] = cr.doors;

  it('no urn listed at the start; the first sealed room to activate lists exactly one; it goes when the hero leaves before the seal', () => {
    const d = world(l, cr.id, { arrival: 'door', fromDoor: A.id }, 'floor');
    expect(urns(d)).toEqual([]); // review B-5: not one per candidate room
    const dummy = createEnemy(d.w, 'training_dummy', { x: B.tiles[0].x + 0.5, y: B.tiles[0].y + 0.5 });
    put(d, atDepth(d, A, -2.5));
    step(d, Math.round(1.0 / SIM_DT));
    expect(d.entered).toEqual([cr.id]);
    expect(urns(d)).toEqual([expect.objectContaining({ roomId: cr.id, state: 'idle' })]);
    // A body on door B holds the seal: no FX, no solid tiles.
    expect(seals(d)).toBe(0);
    expect(doorSolid(d, cr).every((v) => v === 0)).toBe(true);
    // Walk out through A while the room waits: it stands down (idle, doors open, the urn view gone).
    for (let n = 0; n < 240 && dungeonHud(d.w)!.roomId === cr.id; n++) step(d, 1, outward(A));
    expect(dungeonHud(d.w)!.roomId).toBe(A.to);
    expect(urns(d)).toEqual([]);
    dummy.remove = true;
    step(d, Math.round(1.0 / SIM_DT));
    expect(seals(d)).toBe(0); // never sealed behind the hero's back
    expect(doorSolid(d, cr).every((v) => v === 0)).toBe(true);
    expect(doorViews(d, cr.id).every((v) => v.state === 'open')).toBe(true);
    // Back in: it re-activates and seals with the hero inside.
    put(d, atDepth(d, A, -2.5));
    step(d, 3);
    expect(d.entered).toEqual([cr.id, cr.id]);
    expect(seals(d)).toBe(cr.doors.length);
    expect(doorSolid(d, cr).every((v) => v === 1)).toBe(true);
    expect(heroInside(d, cr)).toBe(true);
    expect(urns(d)).toEqual([expect.objectContaining({ roomId: cr.id })]);
  });

  it('a fast move out of a sealing or sealed room (simulated teleport) reopens its doors, removes its foes, keeps their kills; it re-arms on return', () => {
    // During the 0.4 s drop.
    const s = world(l, cr.id, { arrival: 'door', fromDoor: A.id }, 'floor');
    put(s, atDepth(s, A, -2.5));
    until(s, () => seals(s) > 0, 2);
    expect(doorSolid(s, cr).every((v) => v === 1)).toBe(true);
    put(s, beyond(l, A));
    step(s);
    expect(dungeonHud(s.w)!.roomId).toBe(A.to);
    expect(doorSolid(s, cr).every((v) => v === 0)).toBe(true);
    expect(doorViews(s, cr.id).every((v) => v.state === 'open')).toBe(true);
    expect(interactFx(s).filter((f) => f.phase === 'open' && f.kind === 'door' && f.roomId === cr.id)).toHaveLength(cr.doors.length);
    expect(dungeonHud(s.w)!.sealed).toBe(false);
    step(s, Math.round(2 / SIM_DT));
    expect(living(s.w)).toEqual([]); // pack 1 never rises in a room the hero left
    // During the fight.
    const d = world(l, cr.id, { arrival: 'door', fromDoor: A.id }, 'floor');
    // A route from beyond door A to a socket out of sight: cached now, dead while sealed, alive again once reopened.
    const goal = cr.spawns.map((x) => x.pos).find((p) => routeWaypoint(d.w, beyond(l, A), p, { x: 0, y: 0 }) !== null)!;
    expect(goal).toBeDefined();
    put(d, atDepth(d, A, -2.5));
    until(d, () => living(d.w).length === planSize(cr.encounter!), 6);
    expect(routeWaypoint(d.w, beyond(l, A), goal, { x: 0, y: 0 })).toBeNull();
    killEntity(d.w, living(d.w)[0], d.hero, null);
    step(d);
    const killed = roomProgress(d.w)!.killedSpawns;
    expect(killed).toHaveLength(1);
    put(d, beyond(l, A));
    step(d);
    expect(dungeonHud(d.w)!.roomId).toBe(A.to);
    expect(doorSolid(d, cr).every((v) => v === 0)).toBe(true);
    expect(doorViews(d, cr.id).every((v) => v.state === 'open')).toBe(true);
    expect(routeWaypoint(d.w, beyond(l, A), goal, { x: 0, y: 0 })).not.toBeNull(); // routes invalidated on the reopen
    step(d, 2);
    expect(living(d.w)).toEqual([]);
    expect(d.w.director.phase).toBe('intermission');
    expect(roomProgress(d.w)!.rooms!.find((r) => r.roomId === cr.id)).toEqual({ roomId: cr.id, cleared: false, killedSpawns: killed });
    put(d, atDepth(d, A, -2.5));
    until(d, () => living(d.w).length === planSize(cr.encounter!) - 1 && d.w.director.enemiesRemainingInWave === living(d.w).length, 6);
    expect(living(d.w)).toHaveLength(planSize(cr.encounter!) - 1);
    expect(doorSolid(d, cr).every((v) => v === 1)).toBe(true);
    expect(heroInside(d, cr)).toBe(true);
  });
});

describe('room_bell and roomEntered (R9, SPEC §6.8)', () => {
  const l = findLayout(1, (x) => x.rooms.some((r) => r.tags.includes(UNLIT_TAG) && !!r.encounter));
  const unlit = roomWhere(l, (r) => r.tags.includes(UNLIT_TAG));
  const lit = roomWhere(l, (r) => r.role === 'combat' && !r.tags.includes(UNLIT_TAG));

  it('entering an uncleared unlit room rings the bell once; a cleared one, or a lit one, does not', () => {
    const d = world(l, unlit.id, { arrival: 'door', fromDoor: unlit.doors[0].id });
    step(d);
    expect(sfx(d, 'room_bell')).toBe(1);
    step(d, Math.round(2 / SIM_DT));
    expect(sfx(d, 'room_bell')).toBe(1);
    const c = world(l, unlit.id, { arrival: 'door', fromDoor: unlit.doors[0].id, cleared: true, clearedRooms: [unlit.id] });
    step(c, 30);
    expect(sfx(c, 'room_bell')).toBe(0);
    const k = world(l, lit.id, { arrival: 'door', fromDoor: lit.doors[0].id });
    step(k, 30);
    expect(sfx(k, 'room_bell')).toBe(0);
  });

  it('roomEntered: never for the entry, an empty room or a cleared room; once per activation of an uncleared encounter room', () => {
    const e = world(l, l.entry);
    step(e, Math.round(2 / SIM_DT));
    expect(e.entered).toEqual([]);
    const empty = roomWhere(l, (r) => r.encounter === null && r.role !== 'entry' && r.role !== 'secret');
    const m = world(l, empty.id, { arrival: 'door', fromDoor: empty.doors[0].id });
    step(m, Math.round(2 / SIM_DT));
    expect(m.entered).toEqual([]);
    expect(m.cleared).toEqual([empty.id]);
    const c = world(l, unlit.id, { cleared: true, clearedRooms: [unlit.id] });
    step(c, Math.round(2 / SIM_DT));
    expect(c.entered).toEqual([]);
    const u = world(l, unlit.id);
    step(u, Math.round(0.5 / SIM_DT));
    expect(u.entered).toEqual([]);
    step(u, Math.round(0.2 / SIM_DT));
    expect(u.entered).toEqual([unlit.id]);
    step(u, Math.round(3 / SIM_DT));
    expect(u.entered).toEqual([unlit.id]);
    expect(u.entered.every((id) => id === unlit.id)).toBe(true);
  });
});
