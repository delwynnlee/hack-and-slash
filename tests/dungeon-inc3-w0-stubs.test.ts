/**
 * Inc 3 W0 delta, stream B (M2_PLAN §4.3–4.5; SPEC §2.3, §6.1, §6.2, §6.5, §6.12; docs/M2_INC3_HANDOFF.md). Seeded by the
 * lead; OWNER: stream B. Pins every documented default B works from in Inc 3 — when you replace a stub, edit only this
 * file:
 *  - FINAL: the boss content ids, texts and timings (content/dungeons/ossuary/boss.ts), `OSSUARY_VIGIL_GRID`, the authored
 *    Vigil floor `OSSUARY_VIGIL_FALLBACK_FLOOR` (= tests/fixtures/layouts/floor3-vigil.json, the drift guard), the floor-3
 *    conventions (sim/dungeon/types.ts header: antechamber = exit, arena = role 'boss', not regular), `RoomInstance.vigil`,
 *    `RoomStart.vigil`, `DungeonHudState.boss`, FxEvent 'boss', GameEvents `bossPhase` (participant: the boss);
 *  - DECISION R1: `GEN_VERSION` stays 1 at the W0 tag; B bumps it to `VIGIL_GEN_VERSION` in the commit that lands the
 *    5 × 5 floor-3 generator (and re-baselines dungeon-gen / dungeon-dump / loot-ci and C's persist-chain "resumes exact"
 *    pin, consciously — see that file's header);
 *  - STUBS: `boss_vigil` holds its ground (enemies/behaviours/bossVigil.ts); the director has no Vigil script yet (no boss
 *    spawned, no `boss` HUD state, the antechamber's arena door is an ordinary door);
 *  - TODO for B (lead decisions of 2026-12-01): the trapdoor re-arm rule (item 6) and the gate / arena "Leave it?" exits.
 */
import { describe, expect, it } from 'vitest';
import {
  VIGIL_BELL_TOLLS, VIGIL_BOSS_ID, VIGIL_BRAZIERS, VIGIL_BROKEN_TEXT, VIGIL_DEF_ID, VIGIL_DEFEAT_SEC, VIGIL_ENTER_TEXT, VIGIL_EQUIPMENT,
  VIGIL_GUTTER_STEP_SEC, VIGIL_NAME, VIGIL_PHASE2_AT, VIGIL_PHASES, VIGIL_REKINDLE_TEXT, VIGIL_RIG, VIGIL_TELEGRAPH_DIM, VIGIL_TRANSITION_SEC,
  VIGIL_VIS_SCALE, VIGIL_XP,
} from '../src/content/dungeons/ossuary/boss';
import { OSSUARY_DESCENTS, vigilArea } from '../src/content/dungeons/ossuary/descents';
import { OSSUARY_VIGIL_FALLBACK_FLOOR, vigilFallbackLayout } from '../src/content/dungeons/ossuary/fallback';
import { OSSUARY_GRID, OSSUARY_VIGIL_GRID } from '../src/content/dungeons/ossuary/recipe';
import { NAMED } from '../src/content/items/named';
import { tickBossVigil } from '../src/sim/enemies/behaviours/bossVigil';
import { dungeonHud, interactables } from '../src/sim/dungeon/director';
import { GEN_VERSION, VIGIL_GEN_VERSION, dungeonVersions } from '../src/sim/dungeon/generate';
import { ossuaryVigilKey } from '../src/sim/dungeon/keys';
import { mapDungeonInfo, roomFootprint } from '../src/sim/dungeon/layout';
import { floorMap, roomMap } from '../src/sim/dungeon/stamp';
import type { RoomInstance, RoomStart } from '../src/sim/dungeon/types';
import { registerProc } from '../src/sim/procs';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import type { BossHudState, DungeonHudState, EnemyBehaviour, FxEvent, GameEvents } from '../src/sim/types';
import { antechamberHud, vigilHud, vigilHudPhase1, vigilHudPhase2, vigilHudVictory, VIGIL_FIXTURE_ENTITY_ID } from './fixtures/dungeonHud';
import { VIGIL_FIXTURE_LAYOUT, vigilFixtureLayout } from './fixtures/layouts';
import { makeChamberWorld } from './helpers/dungeonWorld';
import { spawnFighter } from './helpers/combatHarness';

// Compile-time pins of the contract (a signature change fails `tsc`).
const BEHAVIOUR: EnemyBehaviour = 'boss_vigil';
const BOSS_FX: FxEvent = { type: 'boss', event: 'phase', phase: 2, entityId: 1 };
const HUD_BOSS: NonNullable<DungeonHudState['boss']> = { entityId: 1, name: 'x', phase: 1, phases: 2 } satisfies BossHudState;
const START_VIGIL: RoomStart['vigil'] = true;
const ROOM_VIGIL: RoomInstance['vigil'] = { start: { x: 0, y: 0 }, choir: [] };
const PHASE_EV: GameEvents['bossPhase']['phase'] = 2;

const regular = (r: RoomInstance): boolean => r.role !== 'secret' && r.role !== 'boss';

describe('the Vigil content (content/dungeons/ossuary/boss.ts; FINAL, SPEC §6.12, §4.1, §5.2)', () => {
  it('ids, texts, phases, timings, rig look and XP', () => {
    expect([VIGIL_DEF_ID, VIGIL_BOSS_ID, VIGIL_NAME]).toEqual(['ashen_vigil', 'vigil', 'The Ashen Vigil']);
    // The named items' boss source and the drop key use the same id.
    expect(NAMED.find((n) => n.id === 'last_bastion')!.sources).toContainEqual({ kind: 'boss', bossId: VIGIL_BOSS_ID, weight: 4 });
    expect(ossuaryVigilKey(3, 2)).toBe('o:3:d2:f3:vigil');
    expect([VIGIL_PHASES, VIGIL_PHASE2_AT]).toEqual([2, 0.5]);
    expect([VIGIL_ENTER_TEXT, VIGIL_REKINDLE_TEXT, VIGIL_BROKEN_TEXT]).toEqual(['The Ashen Vigil', 'The Vigil rekindles', 'The Ashen Vigil is broken']);
    expect([VIGIL_TRANSITION_SEC, VIGIL_BELL_TOLLS, VIGIL_BRAZIERS, VIGIL_DEFEAT_SEC, VIGIL_GUTTER_STEP_SEC, VIGIL_TELEGRAPH_DIM]).toEqual([1.5, 3, 6, 2.0, 0.25, 0.3]);
    expect([VIGIL_RIG, VIGIL_VIS_SCALE, VIGIL_XP]).toEqual(['grave_knight', 1.6, 150]);
    expect(VIGIL_EQUIPMENT).toEqual({ helm: 'vigil_crest', chest: 'vigil_cape', weapon: 'vigil_ember_blade' });
    expect(OSSUARY_DESCENTS.map((d) => d.vigilArea)).toEqual([5, 8, 11, 14, 16]);
    expect(vigilArea(5)).toBe(16);
  });

  it('compile pins hold their values', () => {
    expect([BEHAVIOUR, BOSS_FX.type, HUD_BOSS.phases, START_VIGIL, ROOM_VIGIL?.choir.length, PHASE_EV]).toEqual(['boss_vigil', 'boss', 2, true, 0, 2]);
  });
});

describe('GEN_VERSION (decision R1) and the floor-3 grid', () => {
  it('GEN_VERSION stays 1 at the W0 tag; B sets it to VIGIL_GEN_VERSION (2) with the 5 × 5 floor-3 generator', () => {
    expect(GEN_VERSION).toBe(1);
    expect(VIGIL_GEN_VERSION).toBe(2);
    expect(dungeonVersions().genVersion).toBe(GEN_VERSION);
    expect([OSSUARY_GRID.cellsW, OSSUARY_GRID.cellsH]).toEqual([5, 4]);
    expect(OSSUARY_VIGIL_GRID).toEqual({ floor: 3, cellsW: 5, cellsH: 5, vigil: { w: 2, h: 2 } });
  });
});

describe('the authored Vigil floor (OSSUARY_VIGIL_FALLBACK_FLOOR = tests/fixtures/layouts/floor3-vigil.json)', () => {
  const l = vigilFixtureLayout();
  const byId = new Map(l.rooms.map((r) => [r.id, r] as const));

  it('the JSON fixture equals the content export (drift guard); copies are fresh', () => {
    expect(vigilFixtureLayout()).toEqual(OSSUARY_VIGIL_FALLBACK_FLOOR);
    expect(VIGIL_FIXTURE_LAYOUT).toEqual(OSSUARY_VIGIL_FALLBACK_FLOOR);
    expect(vigilFallbackLayout(9, 5)).toMatchObject({ runSeed: 9, descent: 5, floor: 3, areaLevel: 16, genVersion: 2 });
    const a = vigilFixtureLayout();
    a.rooms[0].tags = ['x'];
    expect(vigilFixtureLayout().rooms[0].tags).toEqual([]);
  });

  it('5 × 5, GEN_VERSION 2 shape: main path of 8 ending at the antechamber (= exit), the 2 × 2 arena beside it', () => {
    expect([l.cellsW, l.cellsH, l.genVersion, l.floor]).toEqual([5, 5, 2, 3]);
    expect(l.mainPath).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect([l.exit, l.antechamber, l.boss]).toEqual([7, 7, 13]);
    const ante = byId.get(7)!, arena = byId.get(13)!;
    expect([ante.role, ante.marker, ante.critical]).toEqual(['antechamber', 'font', true]);
    expect(ante.font).toBeDefined();
    expect(ante.encounter).toBeNull();
    expect([arena.role, arena.marker, arena.cells]).toEqual(['boss', 'boss', { w: 2, h: 2 }]);
    expect(arena.encounter).toBeNull();
    // One door joins them; the arena side seals (SPEC §6.12), the antechamber side does not.
    const door = l.edges.find((e) => e.kind === 'door' && [e.a, e.b].includes(7) && [e.a, e.b].includes(13))!;
    expect(arena.doors.map((d) => [d.id, d.sealable])).toEqual([[door.id, true]]);
    expect(ante.doors.find((d) => d.id === door.id)!.sealable).toBe(false);
  });

  it('SPEC §6.2 / §6.7 quotas: R = 12 regular rooms, 1 main-path elite at 55–80 %, ≥ 5 sealed encounters, 1 unlit, 1 treasure leaf, 1 secret', () => {
    const reg = l.rooms.filter(regular);
    expect(reg).toHaveLength(12);
    const count = (role: string): number => reg.filter((r) => r.role === role).length;
    expect([count('entry'), count('antechamber'), count('elite'), count('combat'), count('transit'), count('treasure')]).toEqual([1, 1, 1, 5, 3, 1]);
    const elite = l.mainPath.find((id) => byId.get(id)!.role === 'elite')!;
    const depth = l.mainPath.indexOf(elite) / (l.mainPath.length - 1);
    expect(depth).toBeGreaterThanOrEqual(0.55);
    expect(depth).toBeLessThanOrEqual(0.8);
    expect(reg.filter((r) => (r.role === 'combat' || r.role === 'elite') && r.encounter).length).toBeGreaterThanOrEqual(5);
    expect(reg.filter((r) => r.tags.includes('unlit'))).toHaveLength(1);
    const treasure = reg.find((r) => r.role === 'treasure')!;
    expect([treasure.critical, treasure.doors.length, treasure.chests.length]).toEqual([false, 1, 1]);
    const secrets = l.rooms.filter((r) => r.role === 'secret');
    expect(secrets.map((r) => r.id)).toEqual([l.secret.roomId]);
    expect(byId.get(l.secret.roomId)!.doors).toHaveLength(0);
    expect(l.edges.filter((e) => e.kind === 'secretLink')).toEqual([{ id: l.edges.length - 1, a: l.secret.hostId, b: l.secret.roomId, kind: 'secretLink' }]);
    // Budgets (threat cost: husk 1, hound / cultist 2, caller / knight 3, an elite + 6; escorts 5 + (f − 1)).
    const cost: Record<string, number> = { husk: 1, gorehound: 2, ash_cultist: 2, bone_caller: 3, grave_knight: 3 };
    for (const r of reg.filter((x) => x.encounter)) {
      const defs = r.encounter!.packs.flatMap((p) => p.defs);
      const total = defs.reduce((k, d) => k + cost[d.defId] + (d.elite ? 6 : 0), 0);
      expect(total, `room ${r.id}`).toBe(r.encounter!.budget);
      if (r.role === 'elite') expect(defs.filter((d) => !d.elite).reduce((k, d) => k + cost[d.defId], 0)).toBe(5 + (l.floor - 1));
    }
  });

  it('the arena carries its Vigil sockets inside its open interior (boss start south of the centre, three choir alcoves)', () => {
    const arena = byId.get(13)!;
    const fp = roomFootprint(l, 13);
    expect(arena.vigil!.choir).toHaveLength(3);
    for (const p of [arena.vigil!.start, ...arena.vigil!.choir]) {
      expect(p.x).toBeGreaterThan(fp.x0 + 2);
      expect(p.x).toBeLessThan(fp.x1 - 2);
      expect(p.y).toBeGreaterThan(fp.y0 + 2);
      expect(p.y).toBeLessThan(fp.y1 - 2);
    }
    expect(l.rooms.filter((r) => r.vigil)).toHaveLength(1);
  });

  it('stamps: the arena chamber is 34 × 34 (the only chamber above arena size, SPEC §6.10); the floor 82 × 82; flood fill reaches the arena through the antechamber, never the secret', () => {
    const arena = roomMap(l, 13);
    expect([arena.width, arena.height, arena.theme]).toEqual([34, 34, 'ossuary']);
    expect(mapDungeonInfo(arena)).toMatchObject({ presentation: 'chamber', roomId: 13 });
    for (const r of l.rooms) expect(() => roomMap(l, r.id), `room ${r.id}`).not.toThrow();
    const m = floorMap(l);
    expect([m.width, m.height]).toEqual([82, 82]);
    const seen = new Uint8Array(m.width * m.height);
    const start = { x: Math.floor(m.playerSpawn.x), y: Math.floor(m.playerSpawn.y) };
    const q = [start.y * m.width + start.x];
    seen[q[0]] = 1;
    while (q.length > 0) {
      const i = q.pop()!;
      const x = i % m.width, y = (i - x) / m.width;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const j = ny * m.width + nx;
        if (nx < 0 || ny < 0 || nx >= m.width || ny >= m.height || seen[j] || m.solid[j] !== 0) continue;
        seen[j] = 1;
        q.push(j);
      }
    }
    const reached = (p: { x: number; y: number }): boolean => seen[Math.floor(p.y) * m.width + Math.floor(p.x)] === 1;
    for (const r of l.rooms.filter(regular)) for (const d of r.doors) for (const t of d.tiles) expect(reached({ x: t.x + 0.5, y: t.y + 0.5 }), `room ${r.id} door ${d.id}`).toBe(true);
    const arenaRoom = byId.get(13)!;
    expect(reached(arenaRoom.vigil!.start)).toBe(true);
    expect(reached(l.secret.arrival)).toBe(false);
  });
});

describe('W0 stubs B replaces', () => {
  it("the director has no Vigil script yet: an arena world starts with no boss, no boss bar; the antechamber's arena door is a plain door", () => {
    const arena = makeChamberWorld({ layout: vigilFixtureLayout(), roomId: 13, start: { arrival: 'door', fromDoor: 11, vigil: true } });
    for (let i = 0; i < 30; i++) stepWorld(arena.w, emptyIntent(), SIM_DT);
    expect(dungeonHud(arena.w)).toMatchObject({ roomId: 13, roomRole: 'boss', floor: 3 });
    expect(dungeonHud(arena.w)!.boss).toBeUndefined();
    expect(arena.w.entities.filter((e) => e.ai)).toHaveLength(0);
    const ante = makeChamberWorld({ layout: vigilFixtureLayout(), roomId: 7, start: { vigil: false } });
    expect(dungeonHud(ante.w)).toMatchObject({ roomId: 7, roomRole: 'antechamber' });
    expect(interactables(ante.w).filter((v) => v.kind === 'gate')).toHaveLength(0);
    expect(interactables(ante.w).filter((v) => v.kind === 'font')).toHaveLength(1);
  });

  it("'boss_vigil' (enemies/behaviours/bossVigil.ts) holds its ground and turns toward the hero; it draws no RNG", () => {
    const { w, hero } = makeChamberWorld();
    const boss = spawnFighter(w, { pos: { x: hero!.pos.x + 3, y: hero!.pos.y } });
    boss.vel.x = 2;
    boss.facing = Math.PI / 2;
    const rng = w.rng.state;
    tickBossVigil(w, boss, { tuning: {} } as never, hero, SIM_DT);
    expect([boss.vel.x, boss.vel.y]).toEqual([0, 0]);
    expect(Math.abs(boss.facing - Math.PI)).toBeLessThan(Math.PI / 2);
    expect(w.rng.state).toBe(rng);
  });

  it.todo('owner ruling 2026-12-01 item 6 (B): a trapdoor the hero climbed out of re-arms only after the hero leaves the room');
  it.todo("B: with RoomStart.vigil unset the antechamber's arena door is the sealed gate (runEnd 'cleared'); after the defeat an open arena 'gate' sets runEnd 'victory'");
});

describe('events and HUD state of the boss (SPEC §2.3)', () => {
  it('bossPhase belongs to the boss (procs PARTICIPANT): a boss-owned proc sees it, a hero-owned one does not', () => {
    const { w, hero } = makeChamberWorld();
    const boss = spawnFighter(w, { pos: { x: hero!.pos.x + 3, y: hero!.pos.y } });
    boss.rank = 'boss';
    const seen: string[] = [];
    registerProc(w, boss, { id: 'b', event: 'bossPhase', effect: (_w, _o, ev) => { seen.push(`boss:${ev.phase}`); } });
    registerProc(w, hero!, { id: 'h', event: 'bossPhase', effect: () => { seen.push('hero'); } });
    w.events.emit('bossPhase', { boss, phase: 2 });
    expect(seen).toEqual(['boss:2']);
  });

  it('tests/fixtures/dungeonHud.ts Vigil samples: the boss bar only in the arena, 2 phases, regular rooms only in the counts', () => {
    expect(vigilHudPhase1().boss).toEqual({ entityId: VIGIL_FIXTURE_ENTITY_ID, name: VIGIL_NAME, phase: 1, phases: 2 });
    expect(vigilHudPhase1()).toMatchObject({ roomRole: 'boss', floor: 3, sealed: true, remaining: 4, areaLevel: 5, roomsCleared: 12, roomsTotal: 12 });
    expect(vigilHudPhase2()).toMatchObject({ descent: 5, areaLevel: 16, boss: { phase: 2 } });
    expect(vigilHud({ descent: 2 }).areaLevel).toBe(vigilArea(2));
    expect(antechamberHud()).toMatchObject({ roomRole: 'antechamber', roomId: 7, areaLevel: 4, sealed: false });
    expect(antechamberHud().boss).toBeUndefined();
    expect(vigilHudVictory()).toMatchObject({ exit: { kind: 'runEnd', result: 'victory' }, sealed: false });
    expect(vigilHudVictory().boss).toBeUndefined();
  });
});
