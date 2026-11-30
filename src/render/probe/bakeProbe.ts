/**
 * Dungeon bake probe, Inc 1 chamber probe (SPEC §9, §6.1 gate input; M2_PLAN §2.2 "never cut"). Owner: stream D.
 * F wires `UiCallbacks.onBakeProbe` → `Renderer.runBakeProbe()`; E shows the rows in Device tests. Menu only.
 *
 * Measures, through TODAY's MapView.bake (a separate MapView with throw-away containers, so the game's baked
 * floor and every live view stay untouched):
 *  1. the synthetic 28 × 28 chamber (probe/chamber.ts) baked at floor res 1.5 / 1.25 / 1.0, 3 runs each;
 *  2. N = 16 single-chunk renders per res (one 512 pt RenderTexture created, rendered, destroyed at once);
 *  3. one cold world swap (a fresh bake while the previous probe bake is torn down);
 *  4. Inc 2 sparse-floor probe (replaces the Inc 1 extrapolation): a real 13-room floor (`opts.layout`, else the authored
 *     fallback floor 1) through the floor view's own baker at res 1.25: the entry bake (MapView.bakeSparse: the entry
 *     room, what the phone view shows and the door neighbours) behind no fade, then a tour through every room over its
 *     real doors (sparseProbe.probeTour, a sample every 0.5 u in the phone view) as the game drives it: each sample
 *     re-ranks and renders at once the on-screen chunks of the room the hero stands in that are not resident yet
 *     (MapView.focusSparse, the door-crossing burst: all its chunks on one frame, timed together), then streams up to
 *     6 chunks, one per frame (MapView.streamSparse), each timed; live chunks never exceed 16. Its numbers fill
 *     `BakeProbeResult.floorGate` (SPEC §6.1: entry ≤ 250 ms; chunk work on any one frame — a streamed chunk or a
 *     burst — ≤ 4 ms; RT ≤ 32 MB).
 * Every bake runs under a hard 32 MB RenderTexture cap: a bake that would exceed it stops creating chunks and the
 * result says `capped` (its row label says so too); the sparse walk stops at the cap. It never bakes a whole floor's
 * bounding rect. Each timing includes gl.finish() so GPU work counts. One frame is yielded between steps so the menu
 * stays responsive.
 */
import type { Renderer as PixiRenderer } from 'pixi.js';
import { Container } from 'pixi.js';
import type { BakeProbeResult, FloorGateResult } from '../../app/contracts';
import { fallbackLayout } from '../../content/dungeons/ossuary/fallback';
import { mapDungeonInfo } from '../../sim/dungeon/layout';
import { floorMap } from '../../sim/dungeon/stamp';
import type { DungeonLayout } from '../../sim/dungeon/types';
import { chunkBytes, MapView } from '../map/MapView';
import { SPARSE_LRU, SPARSE_RES } from '../map/sparsePlan';
import type { TextureBank } from '../paint/bank';
import { CHAMBER_SIZE, median, probeChamberMap } from './chamber';
import { floorGateOf, probeTour, TOUR_STREAM_PER_STEP, tourView } from './sparseProbe';

export interface ProbeOptions {
  runs?: number;
  chunks?: number;
  resolutions?: readonly number[];
  capMB?: number;
  /**
   * The floor the sparse-floor probe bakes (SPEC §9 Inc 2; F may pass `generateFloor(…)` from Game.ts). Default: the
   * authored fallback floor 1 (13 rooms, content/dungeons/ossuary/fallback.ts — the same data as the test fixtures).
   */
  layout?: DungeonLayout;
  /**
   * Chunks the sparse-floor tour streams between two samples (default TOUR_STREAM_PER_STEP, one per frame at the hero's
   * run speed). 0 models a starved stream (every frame ≥ 6 ms, a fight): each door crossing then renders its on-screen
   * chunks at once, the worst burst (tests/render-floorview-node.test.ts).
   */
  streamPerStep?: number;
  /** Wait between steps (default: one animation frame). */
  yieldFrame?: () => Promise<void>;
  now?: () => number;
}

export const PROBE_CAP_MB = 32;
export const PROBE_RESOLUTIONS: readonly number[] = [1.5, 1.25, 1.0];
/** Floor-view (sparse floor) bake resolution, SPEC §6.10 (one source: map/sparsePlan.ts). */
export { SPARSE_RES };
const MB = 1024 * 1024;

function defaultYield(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
}

const fmt = (n: number): string => (Math.round(n * 10) / 10).toFixed(1);

export async function runChamberProbe(renderer: PixiRenderer, bank: TextureBank, opts: ProbeOptions = {}): Promise<BakeProbeResult> {
  const runs = opts.runs ?? 3, nChunks = opts.chunks ?? 16;
  const resolutions = opts.resolutions ?? PROBE_RESOLUTIONS;
  const capBytes = (opts.capMB ?? PROBE_CAP_MB) * MB;
  const wait = opts.yieldFrame ?? defaultYield;
  const now = opts.now ?? (() => performance.now());
  const gl = (renderer as unknown as { gl?: { finish?: () => void } }).gl;
  const finish = (): void => { gl?.finish?.(); };
  const map = probeChamberMap();
  const rows: BakeProbeResult['rows'] = [];
  let peak = 0, capped = false;
  let floorGate: FloorGateResult | null = null;
  const sorted = new Container(), emissive = new Container();
  const view = (): MapView => {
    const mv = new MapView(bank, sorted, emissive);
    mv.rtBudgetBytes = capBytes;
    mv.now = now;
    return mv;
  };
  try {
    // 1. Whole-chamber bakes.
    for (const res of resolutions) {
      const ms: number[] = [];
      let rowCapped = false, mb = 0;
      for (let i = 0; i < runs; i++) {
        await wait();
        const mv = view();
        const t0 = now();
        mv.bake(map, renderer, res);
        finish();
        ms.push(now() - t0);
        const b = mv.residentBytes();
        mb = b / MB;
        peak = Math.max(peak, b);
        if (mv.lastBakeCapped) { rowCapped = true; capped = true; }
        mv.clear();
      }
      rows.push({ label: `chamber 28x28 bake (${fmt(mb)} MB${rowCapped ? `, capped at ${fmt(capBytes / MB)} MB` : ''})`, res, medianMs: median(ms), maxMs: Math.max(...ms) });
    }
    // 2. Single-chunk renders.
    const chunkMs = new Map<number, number[]>();
    const buildMs: number[] = [];
    for (const res of resolutions) {
      await wait();
      const mv = view();
      const r = mv.probeChunkRenders(map, renderer, res, nChunks, finish);
      const ms = r.renders;
      buildMs.push(r.buildMs);
      peak = Math.max(peak, chunkBytes(res));
      chunkMs.set(res, ms);
      rows.push({ label: `single 512 pt chunk x${ms.length} (${fmt(chunkBytes(res) / MB)} MB)`, res, medianMs: median(ms), maxMs: ms.length ? Math.max(...ms) : 0 });
      mv.clear();
    }
    // The floor composition (thousands of tile, decal and outer-zone sprites) is built once per bake, before any
    // chunk renders: a cost the per-chunk rows do not contain.
    const build = { med: median(buildMs), max: buildMs.length ? Math.max(...buildMs) : 0 };
    rows.push({ label: `chamber floor composition build (once per bake, ${CHAMBER_SIZE * CHAMBER_SIZE} tiles)`, res: 0, medianMs: build.med, maxMs: build.max });
    // 3. One cold world swap at the phone's floor res: the old probe bake is torn down, a fresh one baked.
    {
      await wait();
      const res = resolutions[0];
      const old = view();
      old.bake(map, renderer, res);
      finish();
      await wait();
      const t0 = now();
      old.clear();
      const fresh = view();
      fresh.bake(map, renderer, res);
      finish();
      const ms = now() - t0;
      peak = Math.max(peak, fresh.residentBytes());
      if (fresh.lastBakeCapped) capped = true;
      fresh.clear();
      rows.push({ label: 'world swap (teardown + cold bake)', res, medianMs: ms, maxMs: ms });
    }
    // 4. Sparse floor (floor view, Inc 2): the real sparse baker on a real floor.
    floorGate = await sparseFloorProbe(
      renderer, bank, opts.layout ?? fallbackLayout(0, 1, 1), capBytes, wait, now, finish, sorted, emissive, rows, opts.streamPerStep ?? TOUR_STREAM_PER_STEP,
    );
    if (floorGate.capped) capped = true;
    peak = Math.max(peak, floorGate.peakRtMB * MB);
  } finally {
    sorted.destroy({ children: true });
    emissive.destroy({ children: true });
  }
  return { rows, peakRtMB: Math.round((peak / MB) * 10) / 10, capped, floorGate };
}

/**
 * The Inc 2 sparse-floor probe (SPEC §9): entry bake of `layout`'s floor map at res 1.25, then the door tour (probeTour):
 * per sample the door-crossing burst (focusSparse, immediate) and ≤ `streamPerStep` streamed chunks, each frame's
 * chunk work timed with gl.finish (a frame is yielded at every room change). Stops creating chunks at the cap. Adds its
 * rows and returns the floor gate numbers; `chunkMaxMs` is the worst chunk work of one frame (a streamed chunk or a
 * burst).
 */
async function sparseFloorProbe(
  renderer: PixiRenderer, bank: TextureBank, layout: DungeonLayout, capBytes: number, wait: () => Promise<void>, now: () => number,
  finish: () => void, sorted: Container, emissive: Container, rows: BakeProbeResult['rows'], streamPerStep: number,
): Promise<FloorGateResult> {
  await wait();
  const map = floorMap(layout);
  const info = mapDungeonInfo(map);
  const tour = info ? probeTour(info) : [];
  const rooms = new Set(tour.map((s) => s.roomId)).size;
  const mv = new MapView(bank, sorted, emissive);
  mv.now = now;
  const per = chunkBytes(SPARSE_RES);
  let capped = false, peak = 0, liveMax = 0;
  const chunkMs: number[] = [];
  const burstMs: number[] = [];
  let burstMaxChunks = 0, crossings = 0;
  try {
    const first = tour[0];
    const t0 = now();
    mv.bakeSparse(map, renderer, SPARSE_RES, first ? first.roomId : -1, first ? first.hero : null, first ? tourView(first.hero) : null);
    finish();
    const entryMs = now() - t0;
    const entryChunks = mv.liveSparseChunks;
    peak = mv.residentBytes();
    liveMax = entryChunks;
    rows.push({ label: `sparse floor entry bake (${rooms} rooms, ${entryChunks} chunks, ${fmt((entryChunks * per) / MB)} MB)`, res: SPARSE_RES, medianMs: entryMs, maxMs: entryMs });
    // A burst fills at most up to SPARSE_LRU live chunks (then it evicts): stop before one could pass the cap.
    const burstFits = (): boolean => mv.residentBytes() + Math.max(0, SPARSE_LRU - mv.liveSparseChunks) * per <= capBytes;
    for (const step of tour.slice(1)) {
      if (step.crossing) { crossings++; await wait(); }
      if (!burstFits()) { capped = true; break; }
      const tb = now();
      const n = mv.focusSparse(renderer, step.roomId, step.hero, tourView(step.hero), true);
      if (n > 0) {
        finish();
        burstMs.push(now() - tb);
        burstMaxChunks = Math.max(burstMaxChunks, n);
        peak = Math.max(peak, mv.residentBytes());
        liveMax = Math.max(liveMax, mv.liveSparseChunks);
      }
      for (let k = 0; k < streamPerStep; k++) {
        // A step evicts once SPARSE_LRU chunks are live; below that it adds one: stop before that would pass the cap.
        if (mv.liveSparseChunks < SPARSE_LRU && mv.residentBytes() + per > capBytes) { capped = true; break; }
        const ts = now();
        const ms = mv.streamSparse(renderer);
        if (ms < 0) break;
        finish();
        chunkMs.push(now() - ts);
        peak = Math.max(peak, mv.residentBytes());
        liveMax = Math.max(liveMax, mv.liveSparseChunks);
      }
      if (capped) break;
    }
    const med = median(chunkMs), max = chunkMs.length ? Math.max(...chunkMs) : 0;
    const bMax = burstMs.length ? Math.max(...burstMs) : 0;
    rows.push({ label: `sparse floor streamed chunk x${chunkMs.length} (tour of ${rooms} rooms, ${crossings} door crossings, ${liveMax} live max)`, res: SPARSE_RES, medianMs: med, maxMs: max });
    rows.push({ label: `sparse floor door burst x${burstMs.length} frames (chunks rendered at once, worst ${burstMaxChunks} on one frame)`, res: SPARSE_RES, medianMs: median(burstMs), maxMs: bMax });
    return floorGateOf({
      entryMs, entryChunks, chunkMedianMs: med, chunkMaxMs: Math.max(max, bMax), peakRtMB: Math.round((peak / MB) * 10) / 10, liveChunksMax: liveMax, capped,
    });
  } finally {
    mv.clear();
  }
}
