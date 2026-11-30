/**
 * Sparse-floor probe inputs (pure, DOM-free; tests/render-probe.test.ts). Owner: stream D. SPEC §9 "Inc 2 (sparse-floor
 * probe)", §6.1 device gate. Replaces the Inc 1 extrapolation: bakeProbe.ts bakes a real authored 13-room floor (or the
 * layout F passes) through the floor view's own sparse baker (MapView.bakeSparse / streamSparse) and walks it room by
 * room in door order, timing the entry bake and every streamed chunk under the 32 MB cap.
 */
import type { FloorGateResult } from '../../app/contracts';
import type { MapDungeonInfo } from '../../sim/dungeon/layout';
import { SPARSE_LRU } from '../map/sparsePlan';

/** SPEC §6.1 thresholds the probe can measure (frame p95, draw calls and door frames come from a preview session). */
export const FLOOR_GATE = { entryMs: 250, chunkMs: 4, rtMB: 32 } as const;

/** The probe's walk: the entry room first, then every room in breadth-first door order, the hero at each room's centre. */
export function probeWalk(info: Pick<MapDungeonInfo, 'layout' | 'rooms'>): { roomId: number; hero: { x: number; y: number } }[] {
  const entry = info.layout.rooms.find((r) => r.role === 'entry') ?? info.layout.rooms[0];
  if (!entry) return [];
  const order = [entry.id];
  for (let i = 0; i < order.length; i++) {
    for (const e of info.layout.edges) {
      if (e.kind !== 'door') continue;
      const n = e.a === order[i] ? e.b : e.b === order[i] ? e.a : -1;
      if (n >= 0 && !order.includes(n)) order.push(n);
    }
  }
  const out: { roomId: number; hero: { x: number; y: number } }[] = [];
  for (const id of order) {
    const r = info.rooms.find((q) => q.roomId === id);
    if (r) out.push({ roomId: id, hero: { x: r.x + r.w / 2, y: r.y + r.h / 2 } });
  }
  return out;
}

/** The gate verdict of one sparse-floor probe run (every threshold the probe measures, and no cap hit). */
export function floorGateOf(m: Omit<FloorGateResult, 'source' | 'pass'>): FloorGateResult {
  const pass = !m.capped && m.entryMs <= FLOOR_GATE.entryMs && m.chunkMaxMs <= FLOOR_GATE.chunkMs
    && m.peakRtMB <= FLOOR_GATE.rtMB && m.liveChunksMax <= SPARSE_LRU;
  return { source: 'sparse', ...m, pass };
}
