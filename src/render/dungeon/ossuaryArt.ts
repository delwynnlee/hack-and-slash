/**
 * Ossuary art (SPEC §11.2 Inc 2, ART_DIRECTION §4.4 Ashen Marches palette: soot / ash / rust / ember). Owner: stream D.
 * Procedural Canvas2D only (SPEC §11.1: no generated art in M2). Same conventions as src/render/art: design points,
 * key light from the upper left, 0.7-pt dark outlines, coursed stone.
 *
 * Permanent atlases (bakeTextures):
 *  - floor atlas: `floor.oss.<0-7>` ash flagstones (4 variants × 2, floor values 1–4), `floor.oss.slate.<0-2>` ritual
 *    slate (value 5), `floor.decal.bonechips<0-1>`, `floor.decal.soot<0-1>`;
 *  - sprite atlas: `wall.oss.full.<0-2>` / `wall.oss.short.<0-1>` (ash stone; variants 1–2 carry a niche row of skulls,
 *    the ossuary's walls of the dead), props `prop.bonepile.<0-1>`, `prop.coffins`, `prop.niche`, `prop.altar`.
 * Bake-time atlas (rock plan, painted once and cached, uploaded per floor bake and destroyed after it like the
 * courtyard's outer art): `outer.rock.<0-3>` stacked dark stone, `outer.vein.<0-2>` (0–1 bone, 2 root),
 * `outer.ember.<0-1>` glowing cracks, `outer.stack.<0-2>` stacked stone blocks (STACK_HEIGHTS).
 */
import type { Rng } from '../../core/rng';
import { blotches, decal, LAYOUTS, tile } from '../art/floor';
import { isoBox, rgbStr, shade, tileXY, TILE_H, TILE_W } from '../art/isoPaint';
import { MAT } from '../art/kit';
import { PAL } from '../art/palette';
import { wall, WALL_FULL, WALL_SHORT } from '../art/walls';
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, ellipsePath, linear, poly, radial, speckle, volume, type Paint } from '../paint/canvas';
import { STACK_HEIGHTS } from './rockPlan';

/** Ash flagstone (#5C5450 lifted toward the warm soot of the Ashen Marches). */
const ASH: [number, number, number] = [78, 72, 68];
const SLATE: [number, number, number] = [46, 42, 44];
const WALL_STONE: [number, number, number] = [72, 66, 63];
const ROCK: [number, number, number] = [64, 58, 55];

/** A bone-white skull, face toward the viewer (cx, cy = cranium centre; r = half width). */
export function skull(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, rng?: Rng): void {
  const head = blob([cx - r, cy, cx - r * 0.8, cy - r * 0.85, cx, cy - r * 1.1, cx + r * 0.8, cy - r * 0.85, cx + r, cy, cx + r * 0.65, cy + r * 0.8, cx + r * 0.35, cy + r * 1.25, cx - r * 0.35, cy + r * 1.25, cx - r * 0.65, cy + r * 0.8]);
  volume(ctx, head, { ...MAT.bone, line: 'rgba(8,6,6,0.75)', lineWidth: Math.max(0.35, r * 0.12) }, [cx - r, cy - r * 1.1, r * 2, r * 2.35], rng);
  ctx.fillStyle = '#120c0a';
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.38, cy + r * 0.15, r * 0.28, r * 0.24, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + r * 0.38, cy + r * 0.15, r * 0.28, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx, cy + r * 0.45); ctx.lineTo(cx - r * 0.12, cy + r * 0.72); ctx.lineTo(cx + r * 0.12, cy + r * 0.72); ctx.fill();
}

/** A long bone lying along (x0, y0) → (x1, y1). */
export function longBone(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, w: number, rng?: Rng, tone = 1): void {
  const a = Math.atan2(y1 - y0, x1 - x0), l = Math.hypot(x1 - x0, y1 - y0);
  ctx.save(); ctx.translate(x0, y0); ctx.rotate(a);
  const k = w * 0.5;
  const b = blob([-k * 0.4, -k * 1.5, k * 0.9, -k * 0.7, l - k * 0.9, -k * 0.7, l + k * 0.4, -k * 1.5, l + k * 1.1, 0, l + k * 0.4, k * 1.5, l - k * 0.9, k * 0.7, k * 0.9, k * 0.7, -k * 0.4, k * 1.5, -k * 1.1, 0]);
  const m = tone === 1 ? MAT.bone : { ...MAT.bone, base: shade([207, 196, 168], tone), hi: shade([240, 232, 212], tone), lo: shade([110, 100, 76], tone) };
  volume(ctx, b, { ...m, line: 'rgba(8,6,6,0.7)', lineWidth: 0.45 }, [-k * 1.1, -k * 1.5, l + k * 2.2, k * 3], rng);
  ctx.restore();
}

// ───────────────────────────── floor ─────────────────────────────

function ossTile(i: number): Paint {
  const p = tile(`floor.oss.${i}`, LAYOUTS[(i * 3 + 1) % LAYOUTS.length], ASH, 0.8);
  const { ctx } = p;
  const rng = artRng(`floor.oss.extra.${i}`);
  const diamond = poly([...tileXY(0, 0), ...tileXY(1, 0), ...tileXY(1, 1), ...tileXY(0, 1)]);
  ctx.save(); ctx.clip(diamond);
  // Soot settles in the seams and toward one corner; ash dust over the slabs.
  ctx.fillStyle = radial(ctx, ...tileXY(rng.range(0.2, 0.8), rng.range(0.2, 0.8)), 0, 30, [[0, 'rgba(20,16,15,0.28)'], [1, 'rgba(20,16,15,0)']]);
  ctx.fillRect(0, 0, TILE_W, TILE_H);
  speckle(ctx, diamond, rng, 30, 'rgba(150,140,130,0.16)', 0.2, 0.6, [0, 0, TILE_W, TILE_H]);
  // Bone chips pressed into the mortar.
  const chips = i % 3 === 0 ? 2 : i % 3 === 1 ? 1 : 0;
  for (let k = 0; k < chips; k++) {
    const [x, y] = tileXY(rng.range(0.15, 0.85), rng.range(0.15, 0.85));
    const a = rng.range(0, Math.PI), l = rng.range(2.5, 4.5);
    longBone(ctx, x - Math.cos(a) * l / 2, y - Math.sin(a) * l / 4, x + Math.cos(a) * l / 2, y + Math.sin(a) * l / 4, 1.1, rng, 0.78);
  }
  ctx.restore();
  return p;
}

function ossSlate(i: number): Paint {
  const p = tile(`floor.oss.slate.${i}`, [[0, 0, 1, 1]], SLATE, 0.4);
  const { ctx } = p;
  const rng = artRng(`floor.oss.slate.extra.${i}`);
  const diamond = poly([...tileXY(0, 0), ...tileXY(1, 0), ...tileXY(1, 1), ...tileXY(0, 1)]);
  ctx.save(); ctx.clip(diamond);
  // Faint rust-red ritual scoring.
  ctx.strokeStyle = 'rgba(120,52,30,0.35)'; ctx.lineWidth = 0.6;
  for (let k = 0; k < 2; k++) {
    const [x0, y0] = tileXY(rng.range(0.1, 0.4), rng.range(0.1, 0.9)), [x1, y1] = tileXY(rng.range(0.6, 0.9), rng.range(0.1, 0.9));
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  ctx.restore();
  return p;
}

export function paintOssuaryFloor(atlas: AtlasBuilder): void {
  for (let i = 0; i < 8; i++) atlas.add(`floor.oss.${i}`, ossTile(i), 0.5, 0.5);
  for (let i = 0; i < 3; i++) atlas.add(`floor.oss.slate.${i}`, ossSlate(i), 0.5, 0.5);
  for (let i = 0; i < 2; i++) {
    atlas.add(`floor.decal.bonechips${i}`, decal(`bonechips${i}`, 34, 18, (ctx, rng) => {
      for (let k = 0; k < 6 + i * 3; k++) {
        const x = rng.range(5, 29), y = rng.range(4, 14), a = rng.range(-0.8, 0.8), l = rng.range(1.5, 4);
        longBone(ctx, x, y, x + Math.cos(a) * l, y + Math.sin(a) * l * 0.5, 0.9, rng, rng.range(0.7, 0.9));
      }
      if (i === 1) skull(ctx, 18, 9, 2.4, rng);
    }), 0.5, 0.5);
    atlas.add(`floor.decal.soot${i}`, decal(`soot${i}`, 48, 24, (ctx, rng) => {
      blotches(ctx, rng, 48, 24, 14, (r) => `rgba(${Math.round(r.range(14, 24))},${Math.round(r.range(12, 20))},${Math.round(r.range(12, 18))},${r.range(0.22, 0.42)})`, 3, 10);
    }), 0.5, 0.5);
  }
}

// ───────────────────────────── walls ─────────────────────────────

/** Variants 1–2 of the full wall: a recessed niche row of skulls along the lit (+y) face. */
function ossWall(i: number, h: number, full: boolean): { p: Paint; ay: number } {
  const w = wall(`wall.oss.${full ? 'full' : 'short'}.${i}`, h, i === 0 ? 0 : 1, WALL_STONE);
  if (!full || i === 0) return w;
  const { ctx } = w.p;
  const rng = artRng(`wall.oss.niche.${i}`);
  const t0 = i === 1 ? 14 : 24, t1 = t0 + 11;
  const band = poly([1, 17 + t0, 33, 33 + t0, 33, 33 + t1, 1, 17 + t1]);
  ctx.fillStyle = linear(ctx, 0, 17 + t0, 0, 33 + t1, [[0, 'rgba(8,6,6,0.92)'], [1, 'rgba(26,20,18,0.85)']]);
  ctx.fill(band);
  ctx.strokeStyle = 'rgba(255,236,210,0.18)'; ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(1, 17 + t1); ctx.lineTo(33, 33 + t1); ctx.stroke();
  for (const s of [0.2, 0.5, 0.8]) skull(ctx, 1 + 32 * s, 17 + 16 * s + (t0 + t1) / 2 - 0.6, 3.4, rng);
  // Stacked long bones on the shadowed face.
  if (i === 2) {
    const right = poly([33, 33, 65, 17, 65, 17 + h * 32, 33, 33 + h * 32]);
    ctx.save(); ctx.clip(right);
    for (let r = 0; r < 4; r++) longBone(ctx, 37, 31 + t0 + r * 2.6, 61, 19 + t0 + r * 2.6, 1.6, rng, 0.55);
    ctx.restore();
  }
  return w;
}

export function paintOssuaryWalls(atlas: AtlasBuilder): void {
  for (let i = 0; i < 3; i++) { const w = ossWall(i, WALL_FULL, true); atlas.add(`wall.oss.full.${i}`, w.p, 0.5, w.ay); }
  for (let i = 0; i < 2; i++) { const w = ossWall(i, WALL_SHORT, false); atlas.add(`wall.oss.short.${i}`, w.p, 0.5, w.ay); }
}

// ───────────────────────────── props ─────────────────────────────

function bonepile(v: number): Paint {
  const p = createPaint(56, 40);
  const { ctx } = p;
  const rng = artRng(`prop.bonepile.${v}`);
  const gx = 28, gy = 30;
  ctx.fillStyle = radial(ctx, gx + 2, gy, 0, 24, [[0, 'rgba(0,0,0,0.5)'], [1, 'rgba(0,0,0,0)']]);
  ctx.beginPath(); ctx.ellipse(gx + 2, gy, 24, 9, 0, 0, Math.PI * 2); ctx.fill();
  const n = v === 0 ? 16 : 22;
  for (let k = 0; k < n; k++) {
    const t = k / n;
    const x = gx + rng.range(-17, 17) * (1 - t * 0.6), y = gy - 2 - t * (v === 0 ? 14 : 18) + rng.range(-2, 2);
    const a = rng.range(-0.7, 0.7), l = rng.range(6, 12);
    longBone(ctx, x - Math.cos(a) * l / 2, y - Math.sin(a) * l / 2, x + Math.cos(a) * l / 2, y + Math.sin(a) * l / 2, rng.range(1.6, 2.4), rng, rng.range(0.75, 1));
  }
  for (let k = 0; k < (v === 0 ? 2 : 3); k++) skull(ctx, gx + rng.range(-10, 10), gy - rng.range(4, v === 0 ? 14 : 18), rng.range(3.4, 4.2), rng);
  return p;
}

function coffins(): Paint {
  const p = createPaint(84, 64);
  const { ctx } = p;
  const rng = artRng('prop.coffins');
  const gx = 42, gy = 44;
  const WOOD: [number, number, number] = [62, 44, 32];
  // A leaning coffin behind, one on the ground in front (lid askew).
  const back = poly([gx - 22, gy - 4, gx - 12, gy - 44, gx - 2, gy - 46, gx + 4, gy - 40, gx - 4, gy - 2, gx - 14, gy + 2]);
  volume(ctx, back, { ...MAT.wood, base: shade(WOOD, 0.9), hi: shade(WOOD, 1.25), lo: shade(WOOD, 0.45) }, [gx - 22, gy - 46, 26, 48], rng);
  ctx.strokeStyle = 'rgba(30,20,14,0.8)'; ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(gx - 15, gy - 30); ctx.lineTo(gx - 5, gy - 32); ctx.stroke();
  isoBox(ctx, gx + 6, gy + 2, 1.5, 0.62, 0.32, WOOD, rng);
  const lid = isoBox(ctx, gx + 9, gy - 9, 1.45, 0.55, 0.07, [WOOD[0] * 1.1, WOOD[1] * 1.1, WOOD[2] * 1.1], rng);
  ctx.strokeStyle = 'rgba(150,120,80,0.35)'; ctx.lineWidth = 0.7; ctx.stroke(lid.top);
  // Iron nails and a bone hand over the lip.
  ctx.fillStyle = PAL.ironHi;
  for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.arc(gx - 6 + k * 7, gy - 4 + k * 3.4, 0.6, 0, Math.PI * 2); ctx.fill(); }
  for (let f = 0; f < 3; f++) longBone(ctx, gx + 16 + f * 2, gy - 7, gx + 18 + f * 2.2, gy - 1, 0.9, rng);
  return p;
}

function niche(): Paint {
  const p = createPaint(48, 78);
  const { ctx } = p;
  const rng = artRng('prop.niche');
  const gx = 24, gy = 66;
  isoBox(ctx, gx, gy, 0.95, 0.5, 1.75, WALL_STONE, rng);
  // The carved recess on the lit face, a skull and candle stubs on its shelf.
  const rec = new Path2D();
  rec.moveTo(gx - 12, gy - 12); rec.lineTo(gx - 12, gy - 34);
  rec.quadraticCurveTo(gx - 4, gy - 48, gx + 4, gy - 30);
  rec.lineTo(gx + 4, gy - 8); rec.closePath();
  ctx.fillStyle = linear(ctx, 0, gy - 44, 0, gy - 8, [[0, '#0b0808'], [1, '#2a201c']]);
  ctx.fill(rec);
  ctx.strokeStyle = 'rgba(255,236,210,0.22)'; ctx.lineWidth = 0.6; ctx.stroke(rec);
  skull(ctx, gx - 4, gy - 22, 4.2, rng);
  ctx.fillStyle = '#d8c89a';
  ctx.fillRect(gx - 10, gy - 19, 1.6, 4); ctx.fillRect(gx + 1, gy - 15, 1.6, 3);
  ctx.fillStyle = 'rgba(255,180,90,0.85)';
  ctx.beginPath(); ctx.ellipse(gx - 9.2, gy - 20.5, 0.8, 1.4, 0, 0, Math.PI * 2); ctx.ellipse(gx + 1.8, gy - 16.5, 0.8, 1.4, 0, 0, Math.PI * 2); ctx.fill();
  return p;
}

function altar(): Paint {
  const p = createPaint(76, 60);
  const { ctx } = p;
  const rng = artRng('prop.altar');
  const gx = 38, gy = 42;
  isoBox(ctx, gx, gy + 2, 1.7, 0.95, 0.12, [WALL_STONE[0] * 0.8, WALL_STONE[1] * 0.8, WALL_STONE[2] * 0.8], rng);
  const slab = isoBox(ctx, gx, gy - 2, 1.5, 0.8, 0.62, WALL_STONE, rng);
  // A rust-red cloth over the top, a skull, a bowl of ash and candles.
  ctx.save(); ctx.clip(slab.top);
  ctx.fillStyle = 'rgba(107,58,34,0.85)';
  ctx.fillRect(gx - 8, gy - 40, 16, 30);
  ctx.restore();
  const cloth = poly([gx - 8, gy - 30, gx + 8, gy - 22, gx + 8, gy - 8, gx - 8, gy - 16]);
  ctx.fillStyle = linear(ctx, 0, gy - 30, 0, gy - 8, [[0, 'rgba(107,58,34,0.9)'], [1, 'rgba(58,28,16,0.9)']]);
  ctx.fill(cloth);
  skull(ctx, gx - 10, gy - 28, 4, rng);
  const bowl = ellipsePath(gx + 11, gy - 26, 5, 2.2);
  ctx.fillStyle = shade([92, 86, 80], 0.9); ctx.fill(bowl);
  ctx.fillStyle = 'rgba(150,140,130,0.9)'; ctx.beginPath(); ctx.ellipse(gx + 11, gy - 26.4, 3.6, 1.4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e6d8b0';
  for (const [dx, dy] of [[2, -32], [5, -31]]) ctx.fillRect(gx + dx, gy + dy - 5, 1.6, 5);
  return p;
}

export function paintOssuaryProps(atlas: AtlasBuilder): void {
  const add = (k: string, p: Paint, gx: number, gy: number): void => atlas.add(`prop.${k}`, p, gx / p.w, gy / p.h);
  for (let i = 0; i < 2; i++) add(`bonepile.${i}`, bonepile(i), 28, 30);
  add('coffins', coffins(), 42, 44);
  add('niche', niche(), 24, 66);
  add('altar', altar(), 38, 42);
}

// ───────────────────────────── rock (bake-time atlas) ─────────────────────────────

function rockTile(v: number): Paint {
  const p = createPaint(TILE_W, TILE_H);
  const { ctx } = p;
  const rng = artRng(`outer.rock.${v}`);
  const corners = [...tileXY(0, 0), ...tileXY(1, 0), ...tileXY(1, 1), ...tileXY(0, 1)];
  const diamond = poly(corners.map((c, i) => (i % 2 === 0 ? 33 + (c - 33) * 1.04 : 17 + (c - 17) * 1.08)));
  ctx.fillStyle = rgbStr(16, 13, 12);
  ctx.fill(diamond);
  ctx.save(); ctx.clip(diamond);
  // Stacked stone: irregular blocks seen from above, each lit from the upper left.
  const n = 5 + (v % 2) * 2;
  for (let k = 0; k < n; k++) {
    const u = rng.range(-0.05, 1.05), w = rng.range(0.05, 1.05);
    const [cx, cy] = tileXY(u, w);
    const rx = rng.range(7, 14), ry = rx * rng.range(0.42, 0.55);
    const pts: number[] = [];
    for (let j = 0; j < 7; j++) { const a = (j / 7) * Math.PI * 2, r = rng.range(0.75, 1); pts.push(cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r); }
    const stone = blob(pts);
    const k2 = rng.range(0.75, 1.15);
    ctx.fillStyle = linear(ctx, cx - rx, cy - ry, cx + rx, cy + ry, [[0, shade(ROCK, 1.2 * k2)], [0.6, shade(ROCK, 0.9 * k2)], [1, shade(ROCK, 0.55 * k2)]]);
    ctx.fill(stone);
    ctx.strokeStyle = 'rgba(8,6,6,0.8)'; ctx.lineWidth = 0.6; ctx.stroke(stone);
    speckle(ctx, stone, rng, 6, 'rgba(0,0,0,0.3)', 0.3, 0.7, [cx - rx, cy - ry, rx * 2, ry * 2]);
  }
  if (v === 3) { ctx.strokeStyle = 'rgba(6,4,4,0.85)'; ctx.lineWidth = 0.8; let [x, y] = tileXY(0.1, 0.5); ctx.beginPath(); ctx.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rng.range(6, 10); y += rng.range(-3, 3); ctx.lineTo(x, y); } ctx.stroke(); }
  ctx.restore();
  return p;
}

function vein(v: number): Paint {
  const p = createPaint(52, 26);
  const { ctx } = p;
  const rng = artRng(`outer.vein.${v}`);
  if (v < 2) {
    // Bone vein: long bones and a skull half sunk in the rock.
    for (let k = 0; k < 4; k++) { const x = 8 + k * 9 + rng.range(-2, 2), y = 13 + rng.range(-4, 4); longBone(ctx, x, y, x + rng.range(6, 10), y + rng.range(-3, 3), 1.5, rng, 0.62); }
    if (v === 0) skull(ctx, 30, 11, 3.2, rng);
  } else {
    // Root vein: dark twisting roots.
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      let x = rng.range(2, 10), y = rng.range(8, 18);
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let j = 0; j < 7; j++) { x += rng.range(4, 7); y += rng.range(-3, 3); ctx.lineTo(x, y); }
      ctx.strokeStyle = 'rgba(14,10,8,0.95)'; ctx.lineWidth = 2.4 - k * 0.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(92,66,46,0.55)'; ctx.lineWidth = 0.7; ctx.stroke();
    }
  }
  return p;
}

function emberCrack(v: number): Paint {
  const p = createPaint(48, 24);
  const { ctx } = p;
  const rng = artRng(`outer.ember.${v}`);
  ctx.fillStyle = radial(ctx, 24, 12, 0, 20, [[0, 'rgba(255,122,42,0.3)'], [1, 'rgba(255,122,42,0)']]);
  ctx.fillRect(0, 0, 48, 24);
  for (let b = 0; b < 2 + v; b++) {
    let x = 24, y = 12;
    const pts: [number, number][] = [[x, y]];
    const a = rng.range(0, Math.PI * 2);
    for (let k = 0; k < 6; k++) { x += Math.cos(a + rng.range(-0.7, 0.7)) * 3.2; y += Math.sin(a + rng.range(-0.7, 0.7)) * 1.6; pts.push([x, y]); }
    for (const [w, c] of [[2.6, 'rgba(10,6,4,0.95)'], [1.2, '#ff7a2a'], [0.5, '#ffd08a']] as const) {
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(...pts[0]); for (const q of pts.slice(1)) ctx.lineTo(...q); ctx.stroke();
    }
  }
  return p;
}

function stack(v: number): Paint {
  const h = STACK_HEIGHTS[v];
  const p = createPaint(70, 36 + h * 32 + 12);
  const { ctx } = p;
  const rng = artRng(`outer.stack.${v}`);
  const gx = 35, gy = 24 + h * 32;
  // Stacked dark stone blocks, slightly offset course by course.
  const rows = Math.max(2, Math.round(h / 0.45));
  const rh = h / rows;
  for (let r = 0; r < rows; r++) {
    const w = 1.05 - r * 0.12 + rng.range(-0.06, 0.06);
    isoBox(ctx, gx + rng.range(-3, 3), gy - r * rh * 32, w, w * rng.range(0.8, 1), rh, [ROCK[0] * rng.range(0.85, 1.1), ROCK[1] * rng.range(0.85, 1.1), ROCK[2] * rng.range(0.85, 1.1)], rng);
  }
  return p;
}

let rockPaints: { key: string; p: Paint; ax: number; ay: number }[] | null = null;

/** Paint (once, cached) and register the rock-plan textures into a bake-time atlas. */
export function paintRockArt(atlas: AtlasBuilder): void {
  if (!rockPaints) {
    rockPaints = [];
    for (let i = 0; i < 4; i++) rockPaints.push({ key: `outer.rock.${i}`, p: rockTile(i), ax: 0.5, ay: 0.5 });
    for (let i = 0; i < 3; i++) rockPaints.push({ key: `outer.vein.${i}`, p: vein(i), ax: 0.5, ay: 0.5 });
    for (let i = 0; i < 2; i++) rockPaints.push({ key: `outer.ember.${i}`, p: emberCrack(i), ax: 0.5, ay: 0.5 });
    for (let i = 0; i < 3; i++) { const p = stack(i); rockPaints.push({ key: `outer.stack.${i}`, p, ax: 0.5, ay: (24 + STACK_HEIGHTS[i] * 32) / p.h }); }
  }
  for (const r of rockPaints) atlas.add(r.key, r.p, r.ax, r.ay);
}
