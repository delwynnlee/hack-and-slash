/**
 * Wall block painters: iso blocks of coursed stone with a lit cap, a mid-tone left (+y) face and a
 * darker right (+x) face, grime at the base, moss and cracks. Full-height blocks (`wall.full.<n>`) for
 * back walls; short stubs (`wall.short.<n>`) for camera-side edges so walls never hide the player.
 */
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, createPaint, linear, poly, radial, speckle } from '../paint/canvas';
import { courses, rgbStr, shade, TILE_H, TILE_W } from './isoPaint';

export const WALL_FULL = 1.6;
export const WALL_SHORT = 0.42;

const STONE: [number, number, number] = [86, 80, 74];

/** One wall block (`h` world units tall) of coursed `stone`; `ay` = its anchor (footprint's bottom vertex). */
export function wall(label: string, h: number, variant: number, stone: [number, number, number] = STONE): { p: ReturnType<typeof createPaint>; ay: number } {
  const H = h * 32;
  const p = createPaint(TILE_W, TILE_H + H);
  const { ctx } = p;
  const rng = artRng(label);
  const T = { t: [33, 1], r: [65, 17], b: [33, 33], l: [1, 17] };
  const left = poly([T.l[0], T.l[1], T.b[0], T.b[1], T.b[0], T.b[1] + H, T.l[0], T.l[1] + H]);
  const right = poly([T.b[0], T.b[1], T.r[0], T.r[1], T.r[0], T.r[1] + H, T.b[0], T.b[1] + H]);
  const top = poly([T.t[0], T.t[1], T.r[0], T.r[1], T.b[0], T.b[1], T.l[0], T.l[1]]);
  const tone = (k: number): [number, number, number] => [stone[0] * k, stone[1] * k, stone[2] * k];
  // Faces.
  ctx.fillStyle = linear(ctx, 0, T.l[1], 0, T.b[1] + H, [[0, shade(tone(1), 0.86)], [0.7, shade(tone(1), 0.62)], [1, shade(tone(1), 0.34)]]);
  ctx.fill(left);
  ctx.fillStyle = linear(ctx, 0, T.r[1], 0, T.b[1] + H, [[0, shade(tone(1), 0.58)], [0.7, shade(tone(1), 0.4)], [1, shade(tone(1), 0.22)]]);
  ctx.fill(right);
  const rowH = h > 1 ? 8.5 : 6.7;
  courses(ctx, left, T.l[0], T.l[1], T.b[0], T.b[1], H, rowH, 2, rng, 1);
  courses(ctx, right, T.b[0], T.b[1], T.r[0], T.r[1], H, rowH, 2, rng, 0.6);
  // Grime at the base, moss and cracks.
  for (const f of [left, right]) {
    ctx.save(); ctx.clip(f);
    ctx.fillStyle = linear(ctx, 0, T.b[1] + H - 14, 0, T.b[1] + H, [[0, 'rgba(10,8,6,0)'], [1, 'rgba(10,8,6,0.6)']]);
    ctx.fillRect(0, 0, TILE_W, TILE_H + H);
    ctx.restore();
  }
  if (variant !== 0) {
    speckle(ctx, left, rng, 40, 'rgba(52,70,36,0.55)', 0.4, 1.6, [1, T.l[1] + H * 0.5, 32, H * 0.6]);
    speckle(ctx, right, rng, 26, 'rgba(46,62,32,0.5)', 0.4, 1.4, [33, T.r[1] + H * 0.5, 32, H * 0.6]);
  }
  if (variant === 2) {
    ctx.save(); ctx.clip(left);
    ctx.strokeStyle = 'rgba(8,6,5,0.85)'; ctx.lineWidth = 0.8;
    let x = 12, y = T.l[1] + 6;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let i = 0; i < 6; i++) { x += rng.range(-2, 3); y += rng.range(4, 7); ctx.lineTo(x, y); }
    ctx.stroke();
    ctx.restore();
  }
  // Cap stone with a bevelled rim.
  ctx.fillStyle = linear(ctx, T.l[0], T.t[1], T.r[0], T.b[1], [[0, shade(tone(1), 1.32)], [1, shade(tone(1), 1.02)]]);
  ctx.fill(top);
  const inner = poly([33, 5, 57, 17, 33, 29, 9, 17]);
  ctx.fillStyle = radial(ctx, 33, 17, 0, 24, [[0, rgbStr(0, 0, 0, 0.05)], [1, rgbStr(0, 0, 0, 0.22)]]);
  ctx.fill(inner);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.5; ctx.stroke(inner);
  speckle(ctx, top, rng, 24, 'rgba(0,0,0,0.25)', 0.3, 0.7, [1, 1, 64, 32]);
  speckle(ctx, top, rng, 10, 'rgba(140,135,130,0.35)', 0.3, 0.9, [1, 1, 64, 32]);
  ctx.strokeStyle = 'rgba(255,240,220,0.35)'; ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.moveTo(T.l[0], T.l[1]); ctx.lineTo(T.t[0], T.t[1]); ctx.lineTo(T.r[0], T.r[1]); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,240,220,0.16)'; ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.moveTo(T.b[0], T.b[1]); ctx.lineTo(T.b[0], T.b[1] + H); ctx.stroke();
  ctx.strokeStyle = 'rgba(6,5,4,0.85)'; ctx.lineWidth = 0.7;
  for (const f of [top, left, right]) ctx.stroke(f);
  return { p, ay: (17 + H) / (TILE_H + H) };
}

export function paintWalls(atlas: AtlasBuilder): void {
  for (let i = 0; i < 3; i++) {
    const w = wall(`wall.full.${i}`, WALL_FULL, i);
    atlas.add(`wall.full.${i}`, w.p, 0.5, w.ay);
  }
  for (let i = 0; i < 2; i++) {
    const w = wall(`wall.short.${i}`, WALL_SHORT, i);
    atlas.add(`wall.short.${i}`, w.p, 0.5, w.ay);
  }
}
