/**
 * Ossuary room director (SPEC §6.8, §6.9, §5.6; M2_PLAN §3.8 B `dungeon-director`, `dungeon-secret`; R1–R13): activation,
 * seal when the door tiles clear, unseal, `roomCleared` once, the route cache invalidated on every door change, no live
 * foe outside the active room, `enemiesAlive` / `enemiesRemainingInWave` every step, last stand in a room, the opening
 * urn, chests, the font, stairs, the sealed gate, exits and their re-arm, death (killed spawns stay dead), arrivals,
 * and the floor view's room tracking. Every 'interact' FX / `interacted` event carries `roomId` (R2).
 */
import { describe, expect, it } from 'vitest';
import { OSSUARY_ROOM_PACING } from '../src/content/dungeons/ossuary/encounters';
import { killEntity } from '../src/sim/combat';
import { cancelExit, dungeonHud, interactables, roomProgress, takeInWorldExit } from '../src/sim/dungeon/director';
import { planSize } from '../src/sim/dungeon/encounters';
import { generateFloor } from '../src/sim/dungeon/generate';
import { mapDungeonInfo, roomFootprint } from '../src/sim/dungeon/layout';
import { doorArrival } from '../src/sim/dungeon/ossuary';
import type { DungeonLayout, EncounterPlan, InteractableView, RoomInstance, RoomStart } from '../src/sim/dungeon/types';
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

  it('arrival + 0.6 s → roomEntered; doors seal (FX + door_seal, roomId) → 0.4 s → solid + routes invalidated → pack 1 0.6 s later', () => {
    const door = room.doors[0];
    const d = world(l, room.id, { arrival: 'door', fromDoor: door.id });
    expect(d.entered).toEqual([]); // raised on the world's first step (listeners subscribe after startDungeonRoom)
    step(d);
    expect(d.entered).toEqual([room.id]);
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
    step(d, Math.round(0.2 / SIM_DT));
    const seals = interactFx(d).filter((f) => f.phase === 'seal');
    expect(seals.map((f) => [f.kind, f.id, f.roomId])).toEqual(room.doors.map((dr) => ['door', dr.id, room.id]));
    expect(sfx(d, 'door_seal')).toBe(room.doors.length);
    expect(view(d, 'door')!.state).toBe('locked');
    expect(doorSolid(d, room).every((v) => v === 0)).toBe(true);
    expect(d.w.director.phase).toBe('fighting');
    step(d, Math.round(0.45 / SIM_DT));
    expect(doorSolid(d, room).every((v) => v === 1)).toBe(true);
    expect(dungeonHud(d.w)!.sealed).toBe(true);
    expect(d.w.map.wallMask!.some((v, i) => v === 0 && d.w.map.solid[i] === 1)).toBe(true);
    expect(routeWaypoint(d.w, laneEnd, corner, { x: 0, y: 0 })).toBeNull(); // invalidateRoutes on the seal
    expect(living(d.w)).toHaveLength(0);
    step(d, Math.round(1.2 / SIM_DT));
    expect(living(d.w).length).toBeGreaterThan(0);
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

describe('floor view: one world, the room follows the hero (R8, RoomProgress)', () => {
  const l = findLayout(1, () => true);

  it('crossing a door moves roomId and raises roomEntered; doors never exit; roomProgress lists the rooms entered', () => {
    const entry = roomWhere(l, (r) => r.id === l.entry);
    const d = world(l, l.entry, {}, 'floor');
    expect(new Set(interactables(d.w).map((v) => v.roomId)).size).toBeGreaterThan(5);
    const door = entry.doors[0];
    const a = doorArrival(door.tiles, door.edge);
    const out = emptyIntent();
    out.move = { x: -Math.cos(a.facing), y: -Math.sin(a.facing) };
    for (let n = 0; n < 240 && dungeonHud(d.w)!.roomId === entry.id; n++) step(d, 1, out);
    expect(dungeonHud(d.w)!.roomId).toBe(door.to);
    expect(dungeonHud(d.w)!.exit).toBeNull();
    expect(d.entered).toEqual([entry.id, door.to]);
    const p = roomProgress(d.w)!;
    expect(p).toMatchObject({ presentation: 'floor', roomId: door.to, arrival: 'door', fromDoor: door.id });
    expect(p.rooms!.map((r) => r.roomId).sort()).toEqual([entry.id, door.to].sort());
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
