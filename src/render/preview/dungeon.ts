/**
 * Preview scenes of the Ossuary (dev only; SPEC §11.2, M2_PLAN §3.3 D "room/floor preview scenes"). Owner: stream D.
 *
 *   ?scene=room&floor=1..3&room=<id>   one chamber (`roomMap` of an authored floor, OSSUARY_FALLBACK_FLOORS) through the
 *                                      real Renderer path: rock plan, walls, props, interactables of the W0 / B director
 *   ?scene=floor&floor=1..3&room=<id>  the floor view of a whole floor (`floorMap`), hero in room <id> (default entry)
 * Options: sealed=1 (doors down), revealed=1 (trapdoor revealed), used=1 (trapdoor / font used, chests open),
 * walk=1 (the hero walks a loop round the room: wall fading, camera bounds), tour=1 (floor view: the hero walks the whole
 * floor door by door — room camera bounds, door-lane glides, chunk streaming, walls by view, culling), unlit=1 (tag every room unlit: in the floor view each is a darker patch),
 * props=1 (every Ossuary prop kind along the back wall; the W0 stamp places none).
 * The hero is a scripted Revenant (no combat); `t=<s>` renders deterministically for screenshots.
 */
import { fallbackLayout } from '../../content/dungeons/ossuary/fallback';
import { UNLIT_TAG } from '../../content/dungeons/ossuary/theme';
import { interactables, startDungeonRoom } from '../../sim/dungeon/director';
import { roomFootprint } from '../../sim/dungeon/layout';
import { floorMap, roomMap } from '../../sim/dungeon/stamp';
import type { DungeonLayout, InteractableView, RoomStart } from '../../sim/dungeon/types';
import type { PlayerState } from '../../sim/types';
import type { Renderer } from '../Renderer';
import type { Scene } from './scenes';
import { playAnim, PreviewSim } from './sim';

function player(): PlayerState {
  return {
    classId: 'revenant', level: 5, powerTier: 'hollow', primaryId: 'grave_cleave', slots: [null, null, null], comboStep: 0, comboTimer: 0,
    dodgeCharges: 2, dodgeMax: 2, dodgeRecharge: 0, potionCharges: 3, potionMax: 3, potionFill: 0, targetId: null, explicitTargetUntil: 0,
    buffered: null, stats: { kills: 0, damageDealt: 0, damageTaken: 0, highestHit: 0, potionsUsed: 0, dodges: 0 },
  };
}

export function buildDungeon(q: URLSearchParams, presentation: 'chamber' | 'floor'): Scene & { setup(r: Renderer): void } {
  const floorNo = Math.max(1, Math.min(3, Number(q.get('floor') ?? 1)));
  const base = fallbackLayout(7, 1, floorNo);
  const layout: DungeonLayout = q.get('unlit') === '1'
    ? { ...base, rooms: base.rooms.map((r) => ({ ...r, tags: [...r.tags, UNLIT_TAG] })) } : base;
  const roomId = q.has('room') ? Number(q.get('room')) : layout.entry;
  const room = layout.rooms.find((r) => r.id === roomId) ?? layout.rooms[0];
  const map = presentation === 'floor' ? floorMap(layout) : roomMap(layout, room.id);
  if (q.get('props') === '1' && presentation === 'chamber') {
    // The W0 stamp places no props; show every Ossuary prop kind along the back walls (B's templates place them).
    const kinds = ['bonepile', 'coffins', 'niche', 'altar', 'bonepile', 'candles', 'brazier'] as const;
    kinds.forEach((kind, i) => map.props.push({ id: 900 + i, kind, pos: { x: 4.5 + i * 1.6, y: 3.6 }, radius: 0.4, solid: true, variant: i % 2, rot: 0 }));
  }
  const sim = new PreviewSim(map);
  const w = sim.world;
  const fp = roomFootprint(layout, room.id);
  const o = presentation === 'floor' ? { x: 0, y: 0 } : { x: fp.x0 - 1, y: fp.y0 - 1 };
  const cx = (fp.x0 + fp.x1) / 2 - o.x, cy = (fp.y0 + fp.y1) / 2 - o.y;
  const P = sim.spawn('player', 'player', cx, cy + 1.5, { rig: 'revenant', equipment: { weapon: 'rusted_greatsword', chest: 'rags' } },
    { facing: -Math.PI * 0.75, name: 'Revenant', health: { hp: 120, max: 120, barrier: 0, lastDamagedAt: -100 }, player: player() });
  w.playerId = P.id;
  const start: RoomStart = {
    layout, room, run: 1, fromDoor: null, arrival: 'entry', presentation, areaLevel: layout.areaLevel, cleared: q.get('used') === '1',
    killedSpawns: [], chestsOpened: q.get('used') === '1' ? room.chests.map((c) => c.id) : [], fontsUsed: q.get('used') === '1' ? [room.id] : [],
    secretRevealed: q.get('revealed') === '1' || q.get('used') === '1', clearedRooms: q.get('used') === '1' ? [room.id] : [], urnPending: false, visit: 1,
  };
  startDungeonRoom(w, start);
  if (presentation === 'floor' && room.id !== layout.entry) {
    // B's placeHero puts an 'entry' arrival on the floor map's playerSpawn (the floor's entry room) unless the room has an
    // entryPoint: put the hero back in the requested room (QA Q17), so the floor view frames room <id> as titled.
    P.pos.x = P.prevPos.x = cx; P.pos.y = P.prevPos.y = cy + 1.5;
  }
  if (q.get('tour') === '1' && presentation === 'floor') {
    const pts = tourPath(layout, room.id);
    const speed = 4.5;
    sim.add((world) => {
      let d = world.time * speed;
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (d > len) { d -= len; continue; }
        const k = len > 0 ? d / len : 0;
        P.pos.x = a.x + (b.x - a.x) * k; P.pos.y = a.y + (b.y - a.y) * k;
        P.facing = Math.atan2(b.y - a.y, b.x - a.x);
        if (P.vis.anim !== 'run') playAnim(P, 'run', world.time, 1);
        return;
      }
    });
  } else if (q.get('walk') === '1') {
    const r = (Math.min(fp.x1 - fp.x0, fp.y1 - fp.y0) / 2) - 3.2;
    sim.add((world) => {
      const a = world.time * 0.45;
      P.pos.x = cx + Math.cos(a) * r; P.pos.y = cy + Math.sin(a) * r;
      P.facing = a + Math.PI / 2;
      if (P.vis.anim !== 'run') playAnim(P, 'run', world.time, 1);
    });
  }
  const sealed = q.get('sealed') === '1', used = q.get('used') === '1';
  return {
    title: `${presentation === 'floor' ? 'floor view' : 'chamber'} · floor ${floorNo} · room ${room.id} (${room.role}${room.tags.length ? `, ${room.tags.join(' ')}` : ''})`,
    sim,
    setup(rd: Renderer): void {
      if (!sealed && !used) return;
      // Preview-only overrides of the W0 / B director's states (sealed doors; used trapdoor).
      rd.interactableSource = (world): readonly InteractableView[] => interactables(world).map((v) => {
        if (sealed && v.kind === 'door' && v.roomId === room.id) return { ...v, state: 'locked' };
        if (used && v.kind === 'trapdoor') return { ...v, state: 'used' };
        return v;
      });
    },
  };
}

/**
 * The floor-view tour: a depth-first walk over the door graph from `start` and back (room centre → door gap → next room
 * centre, retracing on the way back), in floor-map points (the floor map's origin is floor tile (0, 0)).
 */
function tourPath(layout: DungeonLayout, start: number): { x: number; y: number }[] {
  const centre = (id: number): { x: number; y: number } => {
    const f = roomFootprint(layout, id);
    return { x: (f.x0 + f.x1) / 2, y: (f.y0 + f.y1) / 2 };
  };
  const pts = [centre(start)];
  const seen = new Set([start]);
  const visit = (id: number): void => {
    const r = layout.rooms.find((x) => x.id === id);
    if (!r) return;
    for (const d of r.doors) {
      if (seen.has(d.to)) continue;
      seen.add(d.to);
      const gap = { x: (d.tiles[0].x + d.tiles[1].x) / 2 + 0.5, y: (d.tiles[0].y + d.tiles[1].y) / 2 + 0.5 };
      pts.push(gap, centre(d.to));
      visit(d.to);
      pts.push(gap, centre(id));
    }
  };
  visit(start);
  return pts;
}
