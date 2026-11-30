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
import { OSSUARY_BUDGETS, OSSUARY_MOTIFS } from '../src/content/dungeons/ossuary/encounters';
import { planOssuaryRoom, sealsDoors } from '../src/sim/dungeon/encounters';
import { generateFloor, layoutHash, validateLayout } from '../src/sim/dungeon/generate';
import { floorMap, roomMap } from '../src/sim/dungeon/stamp';
import type { DungeonLayout, RoomProgress, RoomStart } from '../src/sim/dungeon/types';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import type { Entity, MapData } from '../src/sim/types';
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
  /** The encounter tables (ENCOUNTER_VERSION data), patched for one regeneration and restored. */
  const budgets = OSSUARY_BUDGETS as unknown as Record<keyof typeof OSSUARY_BUDGETS, number>;
  const motifs = OSSUARY_MOTIFS as unknown as { weight: number }[];
  function retuned<T>(patch: () => void, run: () => T): T {
    const b0 = { ...budgets }, w0 = motifs.map((m) => m.weight);
    try { patch(); return run(); } finally { Object.assign(budgets, b0); motifs.forEach((m, i) => { m.weight = w0[i]; }); }
  }
  const geometry = (l: DungeonLayout): unknown => ({
    ...l, hash: '', rooms: l.rooms.map((r) => ({ ...r, encounter: null, doors: r.doors.map(({ sealable: _s, ...d }) => d) })),
  });
  const snap = (m: MapData): string => JSON.stringify(m, (_k, v: unknown) => (ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v));

  it('a resume after an encounter-table change regenerates the same floor: hash, rooms, door tiles, stamp, validity; only the plans (and sealable) move', () => {
    // What a RunDoc resume does (SPEC §8.5): generateFloor(runSeed, descent, floor) again under this build's tables.
    for (const [seed, descent, floor] of [[33, 4, 3], [2, 1, 1], [21, 1, 2]] as const) {
      const saved = generateFloor(seed, descent, floor);
      for (const patch of [
        () => { budgets.treasureGuardChance = 0; }, () => { budgets.treasureGuardChance = 1; },
        () => { budgets.transitStragglersMax = 0; motifs.forEach((m, i) => { m.weight = 1 + ((i * 3) % 4); }); },
      ]) {
        const resumed = retuned(patch, () => generateFloor(seed, descent, floor));
        expect(resumed.hash).toBe(saved.hash);
        expect(geometry(resumed)).toEqual(geometry(saved));
        expect(validateLayout(resumed)).toEqual([]);
        for (const r of resumed.rooms) for (const d of r.doors) expect(d.sealable).toBe(sealsDoors(r.role, r.encounter));
        // The look of a saved floor never changes on resume: the stamp is seeded from the hash only.
        expect(snap(floorMap(resumed))).toBe(snap(floorMap(saved)));
        for (const r of resumed.rooms.slice(0, 3)) expect(snap(roomMap(resumed, r.id))).toBe(snap(roomMap(saved, r.id)));
      }
      // The tuning took effect: guard chance 0 or 1 re-plans (and re-seals) at least one treasure room of every floor.
      const plans = (l: DungeonLayout): string => JSON.stringify(l.rooms.map((r) => [r.encounter, r.doors.map((d) => d.sealable)]));
      const g0 = retuned(() => { budgets.treasureGuardChance = 0; }, () => generateFloor(seed, descent, floor));
      const g1 = retuned(() => { budgets.treasureGuardChance = 1; }, () => generateFloor(seed, descent, floor));
      expect(saved.rooms.some((r) => r.role === 'treasure')).toBe(true);
      expect(plans(g0) !== plans(saved) || plans(g1) !== plans(saved)).toBe(true);
    }
  });

  it('re-planned packs on a kept layout keep its hash and validity; a geometry change moves the hash ("shifted")', () => {
    const l = generateFloor(33, 4, 3);
    const replanned: DungeonLayout = JSON.parse(JSON.stringify(l));
    for (const r of replanned.rooms) {
      r.encounter = planOssuaryRoom(new Rng(999).fork(`enc:${r.id}`), r, replanned.floor);
      for (const d of r.doors) d.sealable = sealsDoors(r.role, r.encounter);
    }
    expect(replanned.rooms.some((r, i) => JSON.stringify(r.encounter) !== JSON.stringify(l.rooms[i].encounter))).toBe(true);
    expect(layoutHash(replanned)).toBe(l.hash);
    expect(validateLayout(replanned)).toEqual([]);
    // A changed template or recipe moves the layout (the "shifted" path): any room geometry change moves the hash.
    const moved: DungeonLayout = { ...l, rooms: l.rooms.map((r, i) => (i === 1 ? { ...r, templateId: `${r.templateId}x` } : r)) };
    expect(layoutHash(moved)).not.toBe(l.hash);
  });
});
