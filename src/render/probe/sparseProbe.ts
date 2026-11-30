/**
 * Sparse-floor probe inputs (pure, DOM-free; tests/render-probe.test.ts). Owner: stream D. SPEC §9 "Inc 2 (sparse-floor
 * probe)", §6.1 device gate. Replaces the Inc 1 extrapolation: bakeProbe.ts bakes a real authored 13-room floor (or the
 * layout F passes) through the floor view's own sparse baker (MapView.bakeSparse / focusSparse / streamSparse) and walks
 * it through its real doors (`probeTour`: room centre → door gap → next room centre, depth first, back the same way),
 * timing the entry bake, every streamed chunk and every frame on which a door crossing renders chunks at once (the burst)
 * under the 32 MB cap.
 */
import type { FloorGateResult } from '../../app/contracts';
import type { MapDungeonInfo } from '../../sim/dungeon/layout';
import { ISO_X, ISO_Y } from '../constants';
import { type IsoRect, SPARSE_LRU } from '../map/sparsePlan';

/** SPEC §6.1 thresholds the probe can measure (frame p95, draw calls and door frames come from a preview session). */
export const FLOOR_GATE = { entryMs: 250, chunkMs: 4, rtMB: 32 } as const;

/** Distance (u) between two samples of the probe tour: the hero's 4.5 u/s run at 60 fps covers it in ≈ 7 frames. */
export const TOUR_STEP_U = 0.5;
/** Streamed chunks the probe allows between two tour samples (one per frame, SPEC §6.10: ≈ 7 frames per sample). */
export const TOUR_STREAM_PER_STEP = 6;
/** The phone camera's view in iso points (fitZoom: 16 tiles across, 852 × 393 pt) with MapView's 90-point margin. */
export const TOUR_VIEW = { w: 1024, h: 473, anchorY: 0.5, margin: 90 } as const;

/** The phone view (TOUR_VIEW) centred on `hero` (iso rect, MapView.viewRect's shape). */
export function tourView(hero: { x: number; y: number }): IsoRect {
  const ix = (hero.x - hero.y) * ISO_X, iy = (hero.x + hero.y) * ISO_Y, v = TOUR_VIEW;
  return { x0: ix - v.w / 2 - v.margin, x1: ix + v.w / 2 + v.margin, y0: iy - v.h * v.anchorY - v.margin, y1: iy + v.h * (1 - v.anchorY) + v.margin };
}

/** One sample of the probe tour: the room whose rect holds the hero (the floor view's current room) and the hero. */
export interface TourStep { roomId: number; hero: { x: number; y: number }; crossing: boolean }

/**
 * A walk through every room of the floor over its real doors (map frame): depth first from the entry, each move from a
 * room centre to the shared door's gap centre and on to the next room's centre, and back the same way, sampled every
 * TOUR_STEP_U. `roomId` is the room whose rect holds the sample (the floor view's current room: it changes inside the
 * door lane); `crossing` marks the first sample in a new room. The secret link is not a door (the trapdoor jump is not a
 * walk).
 */
export function probeTour(info: Pick<MapDungeonInfo, 'layout' | 'rooms' | 'origin'>): TourStep[] {
  const entry = info.layout.rooms.find((r) => r.role === 'entry') ?? info.layout.rooms[0];
  const rect = (id: number): { x: number; y: number; w: number; h: number; roomId: number } | undefined => info.rooms.find((q) => q.roomId === id);
  const centre = (id: number): { x: number; y: number } | null => { const r = rect(id); return r ? { x: r.x + r.w / 2, y: r.y + r.h / 2 } : null; };
  const roomAt = (p: { x: number; y: number }, fallback: number): number => {
    for (const r of info.rooms) if (p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h) return r.roomId;
    return fallback;
  };
  const out: TourStep[] = [];
  if (!entry || !centre(entry.id)) return out;
  let room = entry.id;
  const push = (p: { x: number; y: number }): void => {
    const id = roomAt(p, room);
    out.push({ roomId: id, hero: { x: p.x, y: p.y }, crossing: id !== room });
    room = id;
  };
  const line = (a: { x: number; y: number }, b: { x: number; y: number }): void => {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / TOUR_STEP_U));
    for (let i = 1; i <= n; i++) push({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n });
  };
  push(centre(entry.id) as { x: number; y: number });
  const seen = new Set<number>([entry.id]);
  const visit = (id: number): void => {
    const here = info.layout.rooms.find((r) => r.id === id);
    if (!here) return;
    for (const d of here.doors) {
      const next = d.to;
      if (seen.has(next) || !centre(next) || !info.layout.edges.some((e) => e.kind === 'door' && e.id === d.id)) continue;
      seen.add(next);
      const gap = { x: (d.tiles[0].x + d.tiles[1].x) / 2 + 0.5 - info.origin.x, y: (d.tiles[0].y + d.tiles[1].y) / 2 + 0.5 - info.origin.y };
      const c0 = centre(id) as { x: number; y: number }, c1 = centre(next) as { x: number; y: number };
      line(c0, gap); line(gap, c1);
      visit(next);
      line(c1, gap); line(gap, c0);
    }
  };
  visit(entry.id);
  return out;
}

/** The gate verdict of one sparse-floor probe run (every threshold the probe measures, and no cap hit). */
export function floorGateOf(m: Omit<FloorGateResult, 'source' | 'pass'>): FloorGateResult {
  const pass = !m.capped && m.entryMs <= FLOOR_GATE.entryMs && m.chunkMaxMs <= FLOOR_GATE.chunkMs
    && m.peakRtMB <= FLOOR_GATE.rtMB && m.liveChunksMax <= SPARSE_LRU;
  return { source: 'sparse', ...m, pass };
}
