/**
 * Hand-built preview courtyard (26 × 26): perimeter walls, a ruined interior wall, a chasm (cliff
 * edges), a ritual circle (floor variant 5) ringed by braziers, graves, a statue with candles,
 * sarcophagi, rubble, bones and banners. Preview only — the real arena lives in src/sim/arena.ts.
 */
import { Rng } from '../../core/rng';
import type { LightDef, MapData, PropDef, PropKind } from '../../sim/types';

export function arenaMap(): MapData {
  const W = 26, H = 26;
  const solid = new Uint8Array(W * H);
  const floor = new Uint8Array(W * H);
  const rng = new Rng('preview-arena');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    floor[i] = 1 + rng.int(0, 3);
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) solid[i] = 1;
  }
  for (let x = 4; x <= 7; x++) solid[6 * W + x] = 1;
  for (let y = 14; y <= 17; y++) solid[y * W + 21] = 1;
  solid[13 * W + 21] = 1;
  // Chasm in the south-west corner.
  for (let y = 20; y <= 24; y++) for (let x = 1; x <= 4; x++) if ((x - 1) + (24 - y) < 6) { floor[y * W + x] = 0; solid[y * W + x] = 0; }
  // Ritual circle.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x + 0.5 - 13, y + 0.5 - 12.5) < 3.3 && !solid[y * W + x]) floor[y * W + x] = 5;

  let id = 1;
  const props: PropDef[] = [];
  const prop = (kind: PropKind, x: number, y: number, variant = 0, rot = 0, radius = 0.4, solidProp = true): void => {
    props.push({ id: id++, kind, pos: { x, y }, radius, solid: solidProp, variant, rot });
  };
  prop('pillar', 7.5, 8.5, 0, 0, 0.5);
  prop('pillar', 18.5, 8.5, 1, 0, 0.5);
  prop('pillar', 7.5, 17.5, 1, 0, 0.5);
  prop('pillar', 18.5, 18.5, 0, 0, 0.5);
  for (const [x, y] of [[10, 9.2], [16, 9.2], [9.6, 15.6], [16.4, 15.6]]) prop('brazier', x, y, 0, 0, 0.35);
  prop('gravestone', 3.6, 10.8, 0, 0);
  prop('gravestone', 5.2, 12.2, 1, 0);
  prop('gravestone', 3.4, 13.6, 2, Math.PI);
  prop('gravestone', 5, 15.2, 0, Math.PI);
  prop('gravestone', 2.8, 16.6, 1, 0);
  prop('rubble', 8.6, 7.2, 0, 0, 0.5, false);
  prop('rubble', 22.4, 21.2, 1, 0, 0.5, false);
  prop('rubble', 14.2, 23, 0, 0, 0.5, false);
  prop('statue', 13, 2.2, 0, 0, 0.6);
  prop('candles', 11.6, 3.3, 0, 0, 0.2, false);
  prop('candles', 14.4, 3.1, 1, 0, 0.2, false);
  prop('sarcophagus', 20, 4.4, 0, 0, 0.8);
  prop('sarcophagus', 4.4, 18.6, 0, Math.PI / 2, 0.8);
  prop('bones', 11.2, 19.4, 0, 0, 0.3, false);
  prop('bones', 17.2, 13.2, 1, Math.PI, 0.3, false);
  prop('bones', 6.2, 9.6, 1, 0, 0.3, false);
  prop('banner', 8.6, 1.5, 0, 0, 0.3);
  prop('banner', 17.4, 1.5, 1, 0, 0.3);

  const lights: LightDef[] = [];
  for (const p of props) {
    if (p.kind === 'brazier') lights.push({ pos: { ...p.pos }, z: 1, radius: 6.2, color: 0xff8a3a, intensity: 1, flicker: true });
  }
  lights.push({ pos: { x: 13, y: 3.6 }, z: 0.4, radius: 3.4, color: 0xffb060, intensity: 0.75, flicker: true });
  lights.push({ pos: { x: 13, y: 13 }, z: 6, radius: 10, color: 0x5a6a9a, intensity: 0.3, flicker: false });

  return {
    width: W, height: H, solid, floor, props, lights, theme: 'ashen_crypt', ambientColor: 0x1a1620,
    playerSpawn: { x: 13, y: 16 }, enemySpawns: [{ x: 6, y: 4 }, { x: 20, y: 6 }, { x: 20, y: 22 }],
  };
}
