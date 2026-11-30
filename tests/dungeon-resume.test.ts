/**
 * Resume, B part (SPEC §6.6, §8.5; M2_PLAN §3.8 `dungeon-resume`): a chamber rebuilt from the RoomProgress a world
 * reported (the checkpoint) keeps its kills, clear, chests, font and secret, and reproduces itself bit for bit from the
 * same RoomStart and seed; an ENCOUNTER_VERSION change (re-planned packs) keeps the layout (hash, rooms, doors) — only
 * `contentHash` / `genVersion` changes take the "shifted" path. C's RunDoc ops and persist-run cover the save itself.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { killEntity } from '../src/sim/combat';
import { dungeonHud, interactables, roomProgress } from '../src/sim/dungeon/director';
import { planOssuaryRoom } from '../src/sim/dungeon/encounters';
import { generateFloor, layoutHash, validateLayout } from '../src/sim/dungeon/generate';
import type { DungeonLayout, RoomProgress, RoomStart } from '../src/sim/dungeon/types';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import type { Entity } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { makeChamberWorld } from './helpers/dungeonWorld';
import { worldHash } from './helpers/simHash';

const living = (w: World): Entity[] => w.entities.filter((e) => e.kind === 'enemy' && e.alive && !e.remove);
function run(w: World, hero: Entity, sec: number, each?: () => void): void {
  for (let n = 0; n < Math.round(sec / SIM_DT); n++) {
    if (hero.health) hero.health.hp = hero.health.max;
    stepWorld(w, emptyIntent(), SIM_DT);
    w.drainFx();
    w.hitstop = 0;
    each?.();
  }
}
/** The next RoomStart of the same room from a checkpoint (what C's roomStartOf builds from the RunDoc). */
const resumeFrom = (p: RoomProgress): Partial<RoomStart> => ({
  arrival: p.arrival, fromDoor: p.fromDoor, cleared: p.cleared, killedSpawns: p.killedSpawns, chestsOpened: p.chestsOpened,
  fontsUsed: p.fontsUsed, secretRevealed: p.secretRevealed, visit: p.visit + 1, clearedRooms: p.cleared ? [p.roomId] : [], urnPending: !p.cleared,
});

describe('resume from a checkpoint (B part)', () => {
  const l = generateFloor(21, 1, 2);
  const room = l.rooms.find((r) => r.role === 'combat' && r.encounter && r.encounter.packs.length === 1 && r.id !== l.secret.hostId)!;

  it('the same RoomStart and seed reproduce the world bit for bit', () => {
    const a = makeChamberWorld({ layout: l, roomId: room.id, start: { arrival: 'door', fromDoor: room.doors[0].id } });
    const b = makeChamberWorld({ layout: l, roomId: room.id, start: { arrival: 'door', fromDoor: room.doors[0].id } });
    run(a.w, a.hero!, 6);
    run(b.w, b.hero!, 6);
    expect(worldHash(a.w)).toBe(worldHash(b.w));
  });

  it('mid-fight checkpoint: the killed spawns stay dead, the living re-arm; a cleared room resumes calm', () => {
    const a = makeChamberWorld({ layout: l, roomId: room.id, start: { arrival: 'door', fromDoor: room.doors[0].id } });
    run(a.w, a.hero!, 4);
    const n = living(a.w).length;
    expect(n).toBeGreaterThan(1);
    killEntity(a.w, living(a.w)[0], a.hero!, null);
    run(a.w, a.hero!, 0.1);
    const p = roomProgress(a.w)!;
    expect(p.killedSpawns).toHaveLength(1);
    const b = makeChamberWorld({ layout: l, roomId: room.id, start: resumeFrom(p) });
    expect(b.hero!.pos).toEqual(a.w.player() ? makeChamberWorld({ layout: l, roomId: room.id, start: { arrival: 'door', fromDoor: room.doors[0].id } }).hero!.pos : null);
    run(b.w, b.hero!, 4);
    expect(living(b.w)).toHaveLength(n - 1);
    run(b.w, b.hero!, 10, () => { for (const e of living(b.w)) killEntity(b.w, e, b.hero!, null); });
    const q = roomProgress(b.w)!;
    expect(q.cleared).toBe(true);
    const c = makeChamberWorld({ layout: l, roomId: room.id, start: resumeFrom(q) });
    run(c.w, c.hero!, 4);
    expect(living(c.w)).toHaveLength(0);
    expect(dungeonHud(c.w)!.sealed).toBe(false);
  });

  it('opened chests, a used font and a revealed secret persist through the checkpoint', () => {
    const host = l.rooms.find((r) => r.id === l.secret.hostId)!;
    const p: RoomProgress = {
      roomId: host.id, arrival: 'ladder', fromDoor: null, cleared: true, killedSpawns: [], chestsOpened: [0], fontsUsed: [99],
      secretRevealed: true, visit: 2,
    };
    const w = makeChamberWorld({ layout: l, roomId: host.id, start: resumeFrom(p) }).w;
    expect(interactables(w).find((v) => v.kind === 'trapdoor')?.state).toBe('idle');
    expect(roomProgress(w)).toMatchObject({ chestsOpened: [0], fontsUsed: [99], secretRevealed: true, arrival: 'ladder', fromDoor: null });
  });
});

describe('ENCOUNTER_VERSION vs the layout (SPEC §6.6)', () => {
  it('re-planned packs (another encounter table) keep the layout hash, rooms, doors and validity', () => {
    const l = generateFloor(33, 4, 3);
    const replanned: DungeonLayout = JSON.parse(JSON.stringify(l));
    for (const r of replanned.rooms) r.encounter = planOssuaryRoom(new Rng(999).fork(`enc:${r.id}`), r, replanned.floor);
    expect(replanned.rooms.some((r, i) => JSON.stringify(r.encounter) !== JSON.stringify(l.rooms[i].encounter))).toBe(true);
    expect(layoutHash(replanned)).toBe(l.hash);
    expect(replanned.rooms.map((r) => r.doors)).toEqual(l.rooms.map((r) => r.doors));
    expect(validateLayout(replanned)).toEqual([]);
    // A changed template or recipe moves the layout (the "shifted" path): any room geometry change moves the hash.
    const moved: DungeonLayout = { ...l, rooms: l.rooms.map((r, i) => (i === 1 ? { ...r, templateId: `${r.templateId}x` } : r)) };
    expect(layoutHash(moved)).not.toBe(l.hash);
  });
});
