/**
 * Dungeon bake probe, Inc 1 chamber probe (SPEC §9, §6.1 gate input; M2_PLAN §2.2 "never cut"). Owner: stream D.
 * F wires `UiCallbacks.onBakeProbe` → `Renderer.runBakeProbe()`; E shows the rows in Device tests. Menu only.
 *
 * Measures, through TODAY's MapView.bake (a separate MapView with throw-away containers, so the game's baked
 * floor and every live view stay untouched):
 *  1. the synthetic 28 × 28 chamber (probe/chamber.ts) baked at floor res 1.5 / 1.25 / 1.0, 3 runs each;
 *  2. N = 16 single-chunk renders per res (one 512 pt RenderTexture created, rendered, destroyed at once);
 *  3. one cold world swap (a fresh bake while the previous probe bake is torn down);
 *  4. extrapolated sparse-floor costs at res 1.25 (the floor-view resolution): the entry room + neighbours and
 *     the whole 13-room floor = the measured floor-composition build scaled by tile count (dilated room tiles /
 *     the chamber's 784) + chunk count × the measured single-chunk median / max, with their RT MB.
 * Every bake runs under a hard 32 MB RenderTexture cap: a bake that would exceed it stops creating chunks and the
 * result says `capped` (its row label says so too). It never bakes a whole floor's bounding rect. Each timing
 * includes gl.finish() so GPU work counts. One frame is yielded between steps so the menu stays responsive.
 */
import type { Renderer as PixiRenderer } from 'pixi.js';
import { Container } from 'pixi.js';
import type { BakeProbeResult } from '../../app/contracts';
import type { DungeonLayout } from '../../sim/dungeon/types';
import { chunkBytes, MapView } from '../map/MapView';
import type { TextureBank } from '../paint/bank';
import { CHAMBER_SIZE, median, probeChamberMap, sparseFloorChunks } from './chamber';

export interface ProbeOptions {
  runs?: number;
  chunks?: number;
  resolutions?: readonly number[];
  capMB?: number;
  /**
   * Inc 2 W0 delta: the floor to probe with the real sparse bake (SPEC §9 Inc 2 sparse-floor probe; F passes
   * `generateFloor(…)` from Game.ts, since render may not import tests). W0: ignored — the Inc 1 chamber probe keeps its
   * synthetic layout; D's sparse probe uses it and reports `BakeProbeResult.floorGate`.
   */
  layout?: DungeonLayout;
  /** Wait between steps (default: one animation frame). */
  yieldFrame?: () => Promise<void>;
  now?: () => number;
}

export const PROBE_CAP_MB = 32;
export const PROBE_RESOLUTIONS: readonly number[] = [1.5, 1.25, 1.0];
/** Floor-view (sparse floor) bake resolution, SPEC §6.10. */
export const SPARSE_RES = 1.25;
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
    // 4. Extrapolated sparse floor (floor view, Inc 2): composition build scaled by tile count + chunk count ×
    //    the measured single-chunk cost at res 1.25.
    {
      const sf = sparseFloorChunks();
      const ms = chunkMs.get(SPARSE_RES) ?? chunkMs.get(resolutions[resolutions.length - 1]) ?? [];
      const med = median(ms), max = ms.length ? Math.max(...ms) : 0;
      const per = chunkBytes(SPARSE_RES) / MB;
      const k = (tiles: number): number => tiles / (CHAMBER_SIZE * CHAMBER_SIZE);
      rows.push({ label: `sparse floor entry, extrapolated (${sf.entryRooms} rooms, ${sf.entry} chunks, ${fmt(sf.entry * per)} MB)`, res: SPARSE_RES,
        medianMs: build.med * k(sf.entryTiles) + sf.entry * med, maxMs: build.max * k(sf.entryTiles) + sf.entry * max });
      rows.push({ label: `sparse floor all ${sf.rooms} rooms, extrapolated (${sf.all} chunks, ${fmt(sf.all * per)} MB)`, res: SPARSE_RES,
        medianMs: build.med * k(sf.allTiles) + sf.all * med, maxMs: build.max * k(sf.allTiles) + sf.all * max });
    }
  } finally {
    sorted.destroy({ children: true });
    emissive.destroy({ children: true });
  }
  return { rows, peakRtMB: Math.round((peak / MB) * 10) / 10, capped };
}
