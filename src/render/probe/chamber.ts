/**
 * Bake-probe inputs (pure, DOM-free; tests/render-probe.test.ts). Owner: stream D. SPEC §9 (Inc 1 chamber probe).
 *
 *  - `probeChamberMap()`: the synthetic 28 × 28 chamber the probe bakes through today's MapView (built here, not by
 *    the generator): perimeter walls, mixed flagstones, a slate ritual patch, pillars, braziers, graves and bones.
 *  [Inc 1's synthetic 13-room extrapolation input is gone: the Inc 2 sparse-floor probe (sparseProbe.ts) bakes a real
 *  authored floor through the floor view's own sparse baker.]
 */
import { Rng } from '../../core/rng';
import type { MapData, PropDef, PropKind } from '../../sim/types';

export const CHAMBER_SIZE = 28;

export function probeChamberMap(): MapData {
  const W = CHAMBER_SIZE, H = CHAMBER_SIZE;
  const solid = new Uint8Array(W * H);
  const floor = new Uint8Array(W * H);
  const rng = new Rng('hc-probe-chamber');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    floor[i] = 1 + rng.int(0, 3);
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) solid[i] = 1;
  }
  for (let y = 11; y <= 16; y++) for (let x = 11; x <= 16; x++) if (Math.hypot(x + 0.5 - 14, y + 0.5 - 14) < 3.2) floor[y * W + x] = 5;
  let id = 1;
  const props: PropDef[] = [];
  const prop = (kind: PropKind, x: number, y: number, variant = 0, radius = 0.4, isSolid = true): void => {
    props.push({ id: id++, kind, pos: { x, y }, radius, solid: isSolid, variant, rot: rng.range(0, Math.PI * 2) });
  };
  for (const [x, y] of [[7, 7], [21, 7], [7, 21], [21, 21]] as const) prop('pillar', x + 0.5, y + 0.5, (x + y) % 2, 0.55);
  for (const [x, y] of [[10, 14], [18, 14], [14, 10], [14, 18]] as const) prop('brazier', x + 0.5, y + 0.5, 0, 0.35);
  for (let i = 0; i < 6; i++) prop('gravestone', 3 + i * 4 + 0.5, 3.5, i);
  for (let i = 0; i < 10; i++) prop('bones', rng.range(2, 26), rng.range(2, 26), i, 0.3, false);
  for (let i = 0; i < 4; i++) prop('rubble', rng.range(3, 25), rng.range(22, 25), i, 0.35);
  return {
    width: W, height: H, solid, floor, props,
    lights: [{ pos: { x: 14, y: 14 }, z: 2, radius: 10, color: 0xffb070, intensity: 0.8, flicker: true }],
    theme: 'ashen_crypt', ambientColor: 0x2a2224, playerSpawn: { x: 14, y: 20 }, enemySpawns: [],
  };
}

/** Median of a list (0 for empty). */
export function median(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
