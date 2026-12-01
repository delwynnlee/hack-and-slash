/**
 * Floor generator guarantees (SPEC §6.5, §6.6; M2_PLAN §3.7 C1, §3.8 B `dungeon-gen`). Named seeds 1–20 × floors 1–3 ×
 * Descents I and V (C1 is read per floor), determinism, golden layout hashes, the layout / encounter version split,
 * validation and generation time. The 1 000 / 10 000-seed sweeps and the role × R histogram are dungeon-gen.sim.
 */
import { describe, expect, it } from 'vitest';
import { ENCOUNTER_VERSION, OSSUARY_BUDGETS, OSSUARY_MOTIFS } from '../src/content/dungeons/ossuary/encounters';
import { OSSUARY_ROOMS } from '../src/content/dungeons/ossuary/rooms';
import { UNLIT_TAG } from '../src/content/dungeons/ossuary/theme';
import { planKnights, roomSeals } from '../src/sim/dungeon/encounters';
import { GEN_VERSION, dungeonVersions, floorSeed, generateFloor, generatorStats, layoutHash, validateLayout } from '../src/sim/dungeon/generate';
import { mapDungeonInfo, roomFootprint } from '../src/sim/dungeon/layout';
import { floorMap, roomMap } from '../src/sim/dungeon/stamp';
import { parsedVariant } from '../src/sim/dungeon/template';
import type { DungeonLayout, RoomInstance } from '../src/sim/dungeon/types';
import type { MapData, Vec2 } from '../src/sim/types';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

/** The encounter tables (ENCOUNTER_VERSION data), writable for a tuning probe; `withEncounterTables` restores them. */
const tables = {
  budgets: OSSUARY_BUDGETS as unknown as Record<keyof typeof OSSUARY_BUDGETS, number>,
  motifs: OSSUARY_MOTIFS as unknown as { weight: number }[],
};
function withEncounterTables<T>(patch: () => void, run: () => T): T {
  const budgets = { ...tables.budgets }, weights = tables.motifs.map((m) => m.weight);
  try { patch(); return run(); } finally {
    Object.assign(tables.budgets, budgets);
    tables.motifs.forEach((m, i) => { m.weight = weights[i]; });
  }
}
/** Every stamped output of a MapData (tiles, masks, variants, props, lights, spawns) as one string. */
const mapSnap = (m: MapData): string => JSON.stringify(m, (_k, v: unknown) => (ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v));
const regular = (l: DungeonLayout): RoomInstance[] => l.rooms.filter((r) => r.role !== 'secret' && r.role !== 'boss');
const byId = (l: DungeonLayout, id: number): RoomInstance => l.rooms.find((r) => r.id === id)!;

/** Walkable tiles reachable from tile (sx, sy) of `m` (4-connected over `solid`). */
function flood(m: MapData, sx: number, sy: number): Uint8Array {
  const seen = new Uint8Array(m.width * m.height);
  const q = [sy * m.width + sx];
  seen[q[0]] = 1;
  while (q.length > 0) {
    const i = q.pop()!;
    const x = i % m.width, y = (i - x) / m.width;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= m.width || ny >= m.height) continue;
      const j = ny * m.width + nx;
      if (!seen[j] && m.solid[j] === 0) { seen[j] = 1; q.push(j); }
    }
  }
  return seen;
}
const hit = (seen: Uint8Array, m: MapData, p: Vec2): boolean => seen[Math.floor(p.y) * m.width + Math.floor(p.x)] === 1;

/** Room ids reachable from the entry over door edges (the trapdoor link closed). */
function graphReach(l: DungeonLayout, withLink = false): Set<number> {
  const seen = new Set([l.entry]);
  const q = [l.entry];
  while (q.length > 0) {
    const id = q.shift()!;
    for (const e of l.edges) {
      if (e.kind === 'secretLink' && !withLink) continue;
      const n = e.a === id ? e.b : e.b === id ? e.a : -1;
      if (n >= 0 && !seen.has(n)) { seen.add(n); q.push(n); }
    }
  }
  return seen;
}

describe('generateFloor: seeds 1–20 × floors 1–3 × Descents I and V (SPEC §6.6, C1)', () => {
  for (const descent of [1, 5]) {
    for (const floor of [1, 2, 3] as const) {
      it(`Descent ${descent} floor ${floor}: valid, no fallback, quotas, exactly 1 secret behind its trapdoor`, () => {
        for (const seed of SEEDS) {
          const l = generateFloor(seed, descent, floor);
          const tag = `seed ${seed}`;
          expect(l.hash, tag).not.toMatch(/^fallback/);
          expect(validateLayout(l), tag).toEqual([]);
          // Inc 3 (GEN_VERSION 2, R4): floor 3 is 5 x 5 with the Vigil's 2 x 2 arena beside the antechamber.
          expect([l.genVersion, l.floor, l.descent, l.cellsW, l.cellsH], tag).toEqual([GEN_VERSION, floor, descent, 5, floor === 3 ? 5 : 4]);
          const reg = regular(l);
          expect(reg.length, tag).toBeGreaterThanOrEqual(12);
          expect(reg.length, tag).toBeLessThanOrEqual(13);
          expect(l.rooms.filter((r) => r.role === 'secret'), tag).toHaveLength(1);
          const sealed = reg.filter((r) => (r.role === 'combat' || r.role === 'elite') && r.encounter);
          // SPEC §6.6: ≥ 5. The §6.2 allocation gives 7 when R = 13 and neither the font nor the second treasure is drawn
          // (combat 5 − E + 2 spares + E); §1.4's "5–6" is the common case (reported to the lead).
          expect(sealed.length, tag).toBeGreaterThanOrEqual(5);
          expect(sealed.length, tag).toBeLessThanOrEqual(7);
          expect(l.mainPath.filter((id) => byId(l, id).role === 'elite'), tag).toHaveLength(1);
          expect(l.rooms.reduce((k, r) => k + r.chests.length, 0), tag).toBeGreaterThanOrEqual(2); // treasure + the secret
          expect(l.mainPath.length, tag).toBeGreaterThanOrEqual(7);
          expect(l.mainPath.length, tag).toBeLessThanOrEqual(9);
          expect(l.mainPath.slice(0, 2), tag).not.toContain(l.secret.hostId);
          expect(['combat', 'transit', 'treasure'], tag).toContain(byId(l, l.secret.hostId).role);
          const reach = graphReach(l);
          for (const r of reg) expect(reach.has(r.id), `${tag} room ${r.id}`).toBe(true);
          expect(reach.has(l.secret.roomId), tag).toBe(false);
          expect(graphReach(l, true).has(l.secret.roomId), tag).toBe(true);
          const exit = byId(l, l.exit);
          if (floor === 3) {
            // The main path ends at the antechamber (a regular room with a font; the floor's exit) beside the arena.
            expect([exit.role, exit.marker, !!exit.font, exit.stairs, exit.gate, l.antechamber], tag).toEqual(['antechamber', 'font', true, undefined, undefined, l.exit]);
            const arena = byId(l, l.boss!);
            expect([arena.role, arena.marker, arena.cells, arena.critical, arena.encounter, l.mainPath.includes(arena.id)], tag)
              .toEqual(['boss', 'boss', { w: 2, h: 2 }, false, null, false]);
            expect(arena.doors.map((d) => [d.to, d.sealable]), tag).toEqual([[l.exit, true]]);
            expect(exit.doors.find((d) => d.to === arena.id)?.sealable, tag).toBe(false);
            expect(exit.doors, tag).toHaveLength(2);
            expect([arena.vigil?.choir.length, !!arena.gate, arena.depth], tag).toEqual([3, true, exit.depth + 1]);
            expect(l.rooms.filter((r) => r.role === 'boss' || r.role === 'antechamber'), tag).toHaveLength(2);
            expect(graphReach(l).has(arena.id), tag).toBe(true);
          } else {
            expect([exit.marker, !!exit.stairs, exit.gate, l.antechamber, l.boss], tag).toEqual(['stairs', true, undefined, null, null]);
          }
          expect(reg.filter((r) => r.tags.includes(UNLIT_TAG) && r.role === 'combat'), tag).toHaveLength(1);
          // Door ids are edge ids; both sides of a door name each other.
          for (const e of l.edges.filter((x) => x.kind === 'door')) {
            expect(byId(l, e.a).doors.find((d) => d.id === e.id)?.to, tag).toBe(e.b);
            expect(byId(l, e.b).doors.find((d) => d.id === e.id)?.to, tag).toBe(e.a);
          }
        }
      });
    }
  }

  it('floor flood fill from the entry reaches every regular room\'s sockets and exit, never the secret (closed link)', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      for (const floor of [1, 2, 3]) {
        const l = generateFloor(seed, 1, floor);
        const m = floorMap(l);
        const e = byId(l, l.entry).entryPoint!;
        const seen = flood(m, Math.floor(e.x), Math.floor(e.y));
        for (const r of regular(l)) {
          for (const s of r.spawns) expect(hit(seen, m, s.pos), `seed ${seed} room ${r.id} spawn ${s.id}`).toBe(true);
          for (const c of r.chests) expect(hit(seen, m, c.pos)).toBe(true);
          if (r.font) expect(hit(seen, m, r.font)).toBe(true);
          const st = r.stairs ?? r.gate;
          if (st) expect(hit(seen, m, { x: st.x - 0.5, y: st.y - 0.5 })).toBe(true);
        }
        // The arena (floor 3): its boss start, choir alcoves and far gate are reached through the antechamber's door.
        if (l.boss !== null) {
          const arena = byId(l, l.boss);
          for (const p of [arena.vigil!.start, ...arena.vigil!.choir, { x: arena.gate!.x - 0.5, y: arena.gate!.y - 0.5 }]) expect(hit(seen, m, p), `seed ${seed} arena`).toBe(true);
        }
        expect(hit(seen, m, l.secret.trapdoor)).toBe(true);
        const s = roomFootprint(l, l.secret.roomId);
        for (let y = s.y0; y < s.y1; y++) for (let x = s.x0; x < s.x1; x++) expect(seen[y * m.width + x], `seed ${seed} secret`).toBe(0);
        expect(m.solid[Math.floor(l.secret.arrival.y) * m.width + Math.floor(l.secret.arrival.x)]).toBe(0);
        expect(m.solid[Math.floor(l.secret.ladder.y) * m.width + Math.floor(l.secret.ladder.x)]).toBe(0);
      }
    }
  });

  it('roomMap succeeds for every room; in-room flood fill connects every used socket and every door to the map edge', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const floor of [1, 2, 3]) {
        const l = generateFloor(seed, 5, floor);
        for (const r of l.rooms) {
          const m = roomMap(l, r.id);
          const o = mapDungeonInfo(m)!.origin;
          const local = (p: Vec2): Vec2 => ({ x: p.x - o.x, y: p.y - o.y });
          const seen = flood(m, Math.floor(m.playerSpawn.x), Math.floor(m.playerSpawn.y));
          const tag = `seed ${seed} floor ${floor} room ${r.id} ${r.templateId}`;
          for (const s of r.spawns) expect(hit(seen, m, local(s.pos)), tag).toBe(true);
          for (const c of r.chests) expect(hit(seen, m, local(c.pos)), tag).toBe(true);
          for (const d of r.doors) for (const t of d.tiles) expect(hit(seen, m, local({ x: t.x + 0.5, y: t.y + 0.5 })), tag).toBe(true);
          const edge = [...seen.keys()].filter((i) => seen[i] && (i % m.width === 0 || i % m.width === m.width - 1 || i < m.width || i >= m.width * (m.height - 1)));
          expect(edge.length, tag).toBe(2 * r.doors.length);
          if (r.id === l.secret.hostId) expect(hit(seen, m, local(l.secret.trapdoor)), tag).toBe(true);
          if (r.role === 'secret') { expect(hit(seen, m, local(l.secret.arrival))).toBe(true); expect(hit(seen, m, local(l.secret.ladder))).toBe(true); }
          expect([m.width, m.height], tag).toEqual([16 * r.cells.w + 2, 16 * r.cells.h + 2]);
          expect([...m.solid], tag).toEqual([...m.wallMask!]);
        }
      }
    }
  });

  it('templates: every room uses a registry template of its role; trapdoor is an H of the host; ≤ 2 uses; never a neighbour\'s', () => {
    for (const seed of SEEDS) {
      const l = generateFloor(seed, 1, 1 + (seed % 3));
      const uses = new Map<string, number>();
      for (const r of l.rooms) {
        const src = OSSUARY_ROOMS.find((t) => t.id === r.templateId)!;
        expect(src.roles).toContain(r.role);
        uses.set(src.id, (uses.get(src.id) ?? 0) + 1);
        const t = parsedVariant(src, r.rot, r.mirror);
        expect(t.cells).toEqual(r.cells);
      }
      for (const n of uses.values()) expect(n).toBeLessThanOrEqual(2);
      for (const e of l.edges.filter((x) => x.kind === 'door')) expect(byId(l, e.a).templateId).not.toBe(byId(l, e.b).templateId);
      const host = byId(l, l.secret.hostId);
      const t = parsedVariant(OSSUARY_ROOMS.find((x) => x.id === host.templateId)!, host.rot, host.mirror);
      const fp = roomFootprint(l, host.id);
      const ox = fp.x0 + (fp.x1 - fp.x0 - t.w) / 2, oy = fp.y0 + (fp.y1 - fp.y0 - t.h) / 2;
      expect(t.marks.trapdoor.map((p) => ({ x: ox + p.x + 0.5, y: oy + p.y + 0.5 }))).toContainEqual(l.secret.trapdoor);
    }
  });

  it('encounters follow SPEC §6.7: budgets, packs, elite escorts 5 + (f − 1), knight caps, sockets exist', () => {
    for (const seed of SEEDS) {
      for (const floor of [1, 2, 3]) {
        const l = generateFloor(seed, 3, floor);
        for (const r of l.rooms) {
          const p = r.encounter;
          if (!p) { expect(['entry', 'exit', 'font', 'secret', 'treasure', 'transit', 'antechamber', 'boss']).toContain(r.role); continue; }
          const defs = p.packs.flatMap((x) => x.defs);
          for (const d of defs) expect(r.spawns.some((s) => s.id === d.socket), `room ${r.id}`).toBe(true);
          expect(p.packs[0].trigger).toBe('enter');
          expect(p.packs.length).toBe(p.budget > 8 ? 2 : 1);
          expect(planKnights(p)).toBeLessThanOrEqual(floor === 3 ? 2 : 1);
          if (r.role === 'combat') expect(p.budget).toBe((r.cells.w * r.cells.h > 1 ? 8 : 5) + (r.tags.includes(UNLIT_TAG) ? 2 : 0));
          if (r.role === 'elite') {
            const elite = defs.filter((d) => d.elite);
            expect(elite).toHaveLength(1);
            expect(r.spawns.find((s) => s.id === elite[0].socket)?.group).toBe('elite');
          }
          if (r.role === 'treasure') expect(p.budget).toBe(4);
          if (r.role === 'transit') expect(defs.every((d) => d.defId === 'husk') && defs.length <= 2).toBe(true);
          for (const d of r.doors) expect(d.sealable).toBe(r.role !== 'transit');
        }
      }
    }
  });
});

describe('determinism, versions and golden layout hashes (SPEC §6.6)', () => {
  it('two calls give identical JSON; different seeds / Descents / floors differ', () => {
    for (const [s, d, f] of [[1, 1, 1], [7, 3, 2], [99, 5, 3]] as const) {
      expect(JSON.stringify(generateFloor(s, d, f))).toBe(JSON.stringify(generateFloor(s, d, f)));
    }
    expect(generateFloor(1, 1, 1).hash).not.toBe(generateFloor(2, 1, 1).hash);
    expect(generateFloor(1, 1, 1).hash).not.toBe(generateFloor(1, 2, 1).hash);
    expect(floorSeed(1, 1, 1)).not.toBe(floorSeed(1, 1, 2));
  });

  it('golden layout hashes for seeds 1, 2, 3 × floors 1–3 (change only with GEN_VERSION)', () => {
    const got = [1, 2, 3].map((s) => [1, 2, 3].map((f) => generateFloor(s, 1, f).hash));
    expect(got).toEqual(GOLDEN);
  });

  it('the layout hash excludes encounter plans (ENCOUNTER_VERSION is versioned apart); contentHash is stable', () => {
    const l = generateFloor(5, 2, 2);
    const changed: DungeonLayout = { ...l, rooms: l.rooms.map((r) => ({ ...r, encounter: r.encounter ? { ...r.encounter, budget: 99 } : null })) };
    expect(layoutHash(changed)).toBe(l.hash);
    const moved: DungeonLayout = { ...l, rooms: l.rooms.map((r, i) => (i === 3 ? { ...r, rot: ((r.rot + 1) % 4) as 0 | 1 | 2 | 3 } : r)) };
    expect(layoutHash(moved)).not.toBe(l.hash);
    expect(dungeonVersions()).toEqual({ genVersion: GEN_VERSION, contentHash: l.contentHash, encounterVersion: ENCOUNTER_VERSION });
    expect(l.contentHash).toMatch(/^[0-9a-z]{14}$/);
  });

  it('an encounter-only tuning change (guard chance 0 / 1, motif weights) keeps every golden hash, door and stamp; sealable follows the new plans', () => {
    // Review B-2: PlacedDoor.sealable follows the plans, so it must stay out of the hash (and the stamp seed it feeds).
    const base = [1, 2, 3].flatMap((s) => [1, 2, 3].map((f) => generateFloor(s, 1, f)));
    const geometry = (l: DungeonLayout): unknown => l.rooms.map((r) => ({ id: r.id, t: r.templateId, rot: r.rot, mirror: r.mirror, cells: r.cells, doors: r.doors.map((d) => [d.id, d.edge, d.to, d.tiles]) }));
    const stamps = (l: DungeonLayout): string => [floorMap(l), ...l.rooms.slice(0, 4).map((r) => roomMap(l, r.id))].map(mapSnap).join('|');
    const variants: [string, () => void][] = [
      ['guard 0', () => { tables.budgets.treasureGuardChance = 0; }],
      ['guard 1', () => { tables.budgets.treasureGuardChance = 1; }],
      ['motif weights', () => { tables.motifs.forEach((m, i) => { m.weight = 1 + ((i * 3) % 4); }); }],
    ];
    for (const [name, patch] of variants) {
      const got = withEncounterTables(patch, () => [1, 2, 3].flatMap((s) => [1, 2, 3].map((f) => generateFloor(s, 1, f))));
      expect(got.map((l) => l.hash), name).toEqual(GOLDEN.flat());
      expect(got.some((l, k) => JSON.stringify(l.rooms.map((r) => r.encounter)) !== JSON.stringify(base[k].rooms.map((r) => r.encounter))), `${name} took effect`).toBe(true);
      got.forEach((l, k) => {
        expect(geometry(l), `${name} #${k}`).toEqual(geometry(base[k]));
        for (const r of l.rooms) for (const d of r.doors) expect(d.sealable, `${name} #${k} room ${r.id}`).toBe(roomSeals(r.role, r.encounter));
      });
      // The stamp (floor variants, props, lights) of every map is seeded from the hash only: identical.
      expect(stamps(got[1]), name).toBe(stamps(base[1]));
      expect(stamps(got[5]), name).toBe(stamps(base[5]));
    }
    // Guard chance 0 / 1 really flip treasure sealing somewhere (the old leak: sealable inside the hash).
    const flips = withEncounterTables(() => { tables.budgets.treasureGuardChance = 0; }, () => generateFloor(2, 1, 1));
    expect(flips.rooms.filter((r) => r.role === 'treasure').every((r) => r.encounter === null && r.doors.every((d) => !d.sealable))).toBe(true);
  });

  it('validateLayout reports broken layouts (regression guard for the retry path)', () => {
    const l = generateFloor(3, 1, 2);
    expect(validateLayout({ ...l, edges: l.edges.filter((e) => e.kind !== 'secretLink') })).toContain('secret link');
    expect(validateLayout({ ...l, mainPath: l.mainPath.slice(0, 5) }).length).toBeGreaterThan(0);
    const noElite = { ...l, rooms: l.rooms.map((r) => (r.role === 'elite' ? { ...r, role: 'combat' as const } : r)) };
    expect(validateLayout(noElite).join()).toMatch(/main-path elites 0/);
    // A door walled off: the stamp leaves an unused slot shut, so a door that no slot holds breaks the flood fill.
    const room = l.rooms.find((r) => r.role === 'combat' && r.doors.length >= 2)!;
    const shut = { ...l, rooms: l.rooms.map((r) => (r === room ? { ...r, doors: r.doors.slice(1) } : r)) };
    expect(validateLayout(shut).length).toBeGreaterThan(0);
  });

  it('generation < 30 ms per floor in node (SPEC §6.6)', () => {
    const t0 = performance.now();
    for (let s = 500; s < 560; s++) generateFloor(s, 1 + (s % 5), 1 + (s % 3));
    expect((performance.now() - t0) / 60).toBeLessThan(30);
    expect(generatorStats().fallbacks).toBe(0);
  });
});

/**
 * Golden layout hashes (Descent I): [seed 1, 2, 3] × [floor 1, 2, 3]. Re-capture only with a GEN_VERSION bump.
 * [Re-captured before any release (Inc 2 review fixes): B-2 — `layoutHash` stopped covering `PlacedDoor.sealable`
 * (encounter data; layouts unchanged, 2 400 floors compared without `hash`); B-6 — R is drawn once per floor and kept by
 * the retries (seed 2 floor 3 needed a retry with another R; 174 of 2 400 sweep floors and none of the loot-ci set move).]
 */
const GOLDEN: string[][] = [
  ['08n3o5p1k1xqvy', '06ffnbj0f17wml', '1g0hleu1ultwr9'],
  ['1tx34du1ebw061', '0flcu8q04u2e5q', '13kpy6b0xf668a'],
  ['0git2s40zjkkqz', '04kp8l21ctmqww', '09s88mo0l2w2wr'],
];
// [Re-captured with GEN_VERSION 2 (Inc 3, B, R1): every floor's seed hashes GEN_VERSION, floor 3 is the 5 x 5 Vigil
// floor (antechamber + arena), and the three reliquary templates gained the keepers' spawn sockets (SPEC §6.9). GEN_VERSION
// 1 values: 091a3pu1t86o0q 0tjs8l40an7cgr 1fwc46y13td1k6 / 1me7fne1hnifwn 05yzt4q0acfat2 13xpz86145so1u / 1c5zvnt12hv9oq
// 1mzp7yr1akqw8k 11cdq2w1hblcfl.]
