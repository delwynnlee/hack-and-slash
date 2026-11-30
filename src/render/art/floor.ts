/**
 * Floor painters (baked into chunk RenderTextures by MapView, never drawn per frame):
 *  - weathered flagstone diamonds in several slab layouts (`floor.tile.<n>`), dark slate for ritual
 *    ground (`floor.slate.<n>`), mortar base
 *  - decals: moss, ash drifts, blood stains, cracks, pebbles, scattered bones (`floor.decal.*`)
 *  - wall ambient occlusion strips (`floor.ao.ul` / `floor.ao.ur`), void cliff faces (`floor.cliff.l/r`)
 *  - ritual circle (`floor.ritual`)
 */
import type { Rng } from '../../core/rng';
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, crescent, linear, poly, radial, speckle, volume, type Paint } from '../paint/canvas';
import { rgbStr, shade, tileXY, TILE_H, TILE_W } from './isoPaint';
import { MAT } from './kit';

/** Slab layouts of the flagstone tiles (shared with the Ossuary tiles, render/dungeon/ossuaryArt.ts). */
export const LAYOUTS: number[][][] = [
  [[0, 0, 1, 1]],
  [[0, 0, 0.55, 1], [0.55, 0, 1, 1]],
  [[0, 0, 0.5, 0.5], [0.5, 0, 1, 0.5], [0, 0.5, 0.5, 1], [0.5, 0.5, 1, 1]],
  [[0, 0, 1, 0.42], [0, 0.42, 0.6, 1], [0.6, 0.42, 1, 1]],
  [[0, 0, 0.36, 1], [0.36, 0, 1, 0.5], [0.36, 0.5, 1, 1]],
  [[0, 0, 0.5, 1], [0.5, 0, 1, 0.38], [0.5, 0.38, 1, 1]],
];

const STONE: [number, number, number] = [74, 69, 63];
const SLATE: [number, number, number] = [52, 48, 50];

function slab(ctx: CanvasRenderingContext2D, rng: Rng, u0: number, v0: number, u1: number, v1: number, col: [number, number, number], worn: number): void {
  const g = 0.028;
  const j = (): number => rng.range(-0.012, 0.012);
  const pts = [
    ...tileXY(u0 + g + j(), v0 + g + j()), ...tileXY(u1 - g + j(), v0 + g + j()),
    ...tileXY(u1 - g + j(), v1 - g + j()), ...tileXY(u0 + g + j(), v1 - g + j()),
  ];
  const path = poly(pts);
  const k = rng.range(0.86, 1.12);
  const warm = rng.range(-6, 6);
  const c: [number, number, number] = [col[0] * k + warm, col[1] * k, col[2] * k - warm * 0.6];
  const [ax, ay] = tileXY(u0, v0), [bx, by] = tileXY(u1, v1);
  ctx.fillStyle = linear(ctx, ax, ay, bx, by, [[0, shade(c, 1.12)], [0.55, shade(c, 1)], [1, shade(c, 0.84)]]);
  ctx.fill(path);
  // Worn centre and grime at the edges.
  const [mx, my] = tileXY((u0 + u1) / 2, (v0 + v1) / 2);
  ctx.save();
  ctx.clip(path);
  ctx.fillStyle = radial(ctx, mx, my, 0, 18 * (u1 - u0 + v1 - v0) / 2, [[0, `rgba(255,240,220,${0.07 * worn})`], [1, 'rgba(0,0,0,0.12)']]);
  ctx.fillRect(0, 0, TILE_W, TILE_H);
  ctx.restore();
  // Bevel: light on the upper-left edges, shadow on the lower-right edges.
  crescent(ctx, path, 0.9, 0.7, 'rgba(255,238,215,0.22)');
  crescent(ctx, path, -0.9, -0.8, 'rgba(0,0,0,0.38)');
  speckle(ctx, path, rng, 26, 'rgba(0,0,0,0.22)', 0.2, 0.55, [0, 0, TILE_W, TILE_H]);
  speckle(ctx, path, rng, 14, 'rgba(255,240,220,0.08)', 0.2, 0.6, [0, 0, TILE_W, TILE_H]);
  if (rng.chance(0.3)) {
    // Hairline crack across the slab.
    ctx.save(); ctx.clip(path);
    ctx.strokeStyle = 'rgba(10,8,7,0.7)'; ctx.lineWidth = 0.5;
    let [x, y] = tileXY(u0 + (u1 - u0) * rng.range(0.1, 0.4), v0 + (v1 - v0) * rng.range(0.1, 0.9));
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let i = 0; i < 5; i++) { x += rng.range(2, 6); y += rng.range(-3, 3); ctx.lineTo(x, y); }
    ctx.stroke();
    ctx.restore();
  }
  if (rng.chance(0.25)) {
    // Chipped corner.
    const [cx, cy] = tileXY(u1 - g, v1 - g);
    ctx.fillStyle = 'rgba(12,10,9,0.8)';
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx - rng.range(2, 4), cy - 1); ctx.lineTo(cx - 1, cy - rng.range(1.5, 3)); ctx.fill();
  }
}

/** One flagstone tile diamond (TILE_W × TILE_H) of slabs in `layout`. */
export function tile(label: string, layout: number[][], col: [number, number, number], worn: number): Paint {
  const p = createPaint(TILE_W, TILE_H);
  const { ctx } = p;
  const rng = artRng(label);
  // Mortar base, slightly larger than the diamond so neighbouring tiles overlap without seams.
  const corners = [...tileXY(0, 0), ...tileXY(1, 0), ...tileXY(1, 1), ...tileXY(0, 1)];
  const diamond = poly(corners.map((v, i) => (i % 2 === 0 ? 33 + (v - 33) * 1.03 : 17 + (v - 17) * 1.06)));
  ctx.fillStyle = rgbStr(20, 17, 15);
  ctx.fill(diamond);
  for (const [u0, v0, u1, v1] of layout) slab(ctx, rng, u0, v0, u1, v1, col, worn);
  return p;
}

export function decal(label: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, rng: Rng) => void): Paint {
  const p = createPaint(w, h);
  draw(p.ctx, artRng(label));
  return p;
}

export function blotches(ctx: CanvasRenderingContext2D, rng: Rng, w: number, h: number, n: number, color: (rng: Rng) => string, rMin: number, rMax: number): void {
  for (let i = 0; i < n; i++) {
    const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * 0.38;
    const x = w / 2 + Math.cos(a) * d * w, y = h / 2 + Math.sin(a) * d * h;
    const r = rng.range(rMin, rMax);
    ctx.fillStyle = radial(ctx, x, y, 0, r, [[0, color(rng)], [1, 'rgba(0,0,0,0)']]);
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function ritual(): Paint {
  const p = createPaint(256, 256, 2);
  const { ctx } = p;
  const rng = artRng('floor.ritual');
  const c = 128;
  ctx.fillStyle = radial(ctx, c, c, 40, 128, [[0, 'rgba(30,6,6,0.35)'], [0.85, 'rgba(30,6,6,0.25)'], [1, 'rgba(0,0,0,0)']]);
  ctx.fillRect(0, 0, 256, 256);
  const ink = (a: number): string => `rgba(120,18,16,${a})`;
  const gold = (a: number): string => `rgba(176,132,58,${a})`;
  ctx.lineCap = 'round';
  for (const [r, w, col] of [[118, 3, ink(0.85)], [108, 1.4, gold(0.6)], [70, 2, ink(0.8)], [62, 1, gold(0.5)]] as const) {
    ctx.strokeStyle = col; ctx.lineWidth = w;
    ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.stroke();
  }
  // Runes between the outer rings.
  ctx.strokeStyle = ink(0.85); ctx.lineWidth = 1.6;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.save();
    ctx.translate(c + Math.cos(a) * 89, c + Math.sin(a) * 89);
    ctx.rotate(a + Math.PI / 2);
    ctx.beginPath();
    const g = rng.int(0, 4);
    if (g === 0) { ctx.moveTo(-4, -5); ctx.lineTo(0, 5); ctx.lineTo(4, -5); }
    else if (g === 1) { ctx.moveTo(0, -6); ctx.lineTo(0, 6); ctx.moveTo(-4, -1); ctx.lineTo(4, -4); }
    else if (g === 2) { ctx.arc(0, 0, 4, 0.4, Math.PI * 1.6); }
    else if (g === 3) { ctx.moveTo(-4, 5); ctx.lineTo(0, -5); ctx.lineTo(4, 5); ctx.moveTo(-2.4, 1); ctx.lineTo(2.4, 1); }
    else { ctx.moveTo(-4, -4); ctx.lineTo(4, 4); ctx.moveTo(4, -4); ctx.lineTo(-4, 4); }
    ctx.stroke();
    ctx.restore();
  }
  // Seven-pointed star and inner sigil.
  ctx.strokeStyle = ink(0.75); ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= 7; i++) {
    const a = -Math.PI / 2 + (i * 3 * Math.PI * 2) / 7;
    const x = c + Math.cos(a) * 108, y = c + Math.sin(a) * 108;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.strokeStyle = gold(0.55); ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(c, c, 26, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(c, c - 40); ctx.lineTo(c, c + 40); ctx.moveTo(c - 18, c - 14); ctx.lineTo(c + 18, c - 14); ctx.stroke();
  // Dried drips and wear.
  for (let i = 0; i < 40; i++) {
    const a = rng.next() * Math.PI * 2, d = rng.range(20, 120);
    ctx.fillStyle = ink(rng.range(0.15, 0.5));
    ctx.beginPath(); ctx.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, rng.range(0.8, 2.6), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(0,0,0,${rng.range(0.2, 0.7)})`;
    ctx.beginPath(); ctx.arc(rng.range(0, 256), rng.range(0, 256), rng.range(2, 9), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  return p;
}

function bones(label: string): Paint {
  return decal(label, 30, 16, (ctx, rng) => {
    for (let i = 0; i < 4; i++) {
      const x = rng.range(6, 24), y = rng.range(5, 11), a = rng.range(-0.6, 0.6), l = rng.range(4, 8);
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      const b = blob([-l / 2 - 1, -1, -l / 2 + 0.6, -0.5, l / 2 - 0.6, -0.5, l / 2 + 1, -1, l / 2 + 1, 1, l / 2 - 0.6, 0.5, -l / 2 + 0.6, 0.5, -l / 2 - 1, 1]);
      volume(ctx, b, { ...MAT.bone, line: 'rgba(8,6,6,0.6)', lineWidth: 0.5 }, [-l / 2 - 1, -1, l + 2, 2], rng);
      ctx.restore();
    }
    if (label.endsWith('0')) {
      const skull = blob([14, 4.5, 17.6, 5, 18.4, 8, 16.6, 10.6, 12.4, 10.6, 10.8, 8, 11.6, 5]);
      volume(ctx, skull, MAT.bone, [10.8, 4.5, 7.6, 6.1], rng);
      ctx.fillStyle = '#100c0a';
      ctx.beginPath(); ctx.ellipse(13.4, 7.4, 1, 0.8, 0, 0, Math.PI * 2); ctx.ellipse(16, 7.4, 1, 0.8, 0, 0, Math.PI * 2); ctx.fill();
    }
  });
}

/** Register floor textures into a dedicated atlas (used only while baking chunks). */
export function paintFloor(atlas: AtlasBuilder): void {
  for (let i = 0; i < 8; i++) atlas.add(`floor.tile.${i}`, tile(`floor.tile.${i}`, LAYOUTS[i % LAYOUTS.length], STONE, 1), 0.5, 0.5);
  for (let i = 0; i < 3; i++) atlas.add(`floor.slate.${i}`, tile(`floor.slate.${i}`, [[0, 0, 1, 1]], SLATE, 0.5), 0.5, 0.5);
  for (let i = 0; i < 3; i++) {
    atlas.add(`floor.decal.moss${i}`, decal(`moss${i}`, 40, 22, (ctx, rng) => blotches(ctx, rng, 40, 22, 14, (r) => `rgba(${Math.round(r.range(40, 60))},${Math.round(r.range(62, 80))},${Math.round(r.range(30, 40))},${r.range(0.35, 0.6)})`, 2, 6)), 0.5, 0.5);
    atlas.add(`floor.decal.blood${i}`, decal(`blood${i}`, 36, 18, (ctx, rng) => {
      blotches(ctx, rng, 36, 18, 6, () => 'rgba(70,10,10,0.65)', 3, 7);
      for (let k = 0; k < 10; k++) { ctx.fillStyle = 'rgba(80,12,12,0.7)'; ctx.beginPath(); ctx.ellipse(rng.range(4, 32), rng.range(3, 15), rng.range(0.4, 1.2), rng.range(0.3, 0.6), 0, 0, Math.PI * 2); ctx.fill(); }
    }), 0.5, 0.5);
  }
  for (let i = 0; i < 2; i++) {
    atlas.add(`floor.decal.ash${i}`, decal(`ash${i}`, 48, 24, (ctx, rng) => {
      blotches(ctx, rng, 48, 24, 16, (r) => `rgba(${Math.round(r.range(110, 140))},${Math.round(r.range(104, 130))},${Math.round(r.range(98, 120))},${r.range(0.12, 0.25)})`, 3, 9);
      for (let k = 0; k < 30; k++) { ctx.fillStyle = `rgba(150,145,140,${rng.range(0.2, 0.5)})`; ctx.fillRect(rng.range(4, 44), rng.range(4, 20), 0.6, 0.6); }
    }), 0.5, 0.5);
    atlas.add(`floor.decal.pebbles${i}`, decal(`pebbles${i}`, 30, 16, (ctx, rng) => {
      for (let k = 0; k < 9; k++) {
        const x = rng.range(4, 26), y = rng.range(4, 12), r = rng.range(0.8, 2);
        const s = blob([x - r, y, x - r * 0.3, y - r * 0.6, x + r, y - r * 0.2, x + r * 0.6, y + r * 0.5, x - r * 0.4, y + r * 0.6]);
        volume(ctx, s, { base: '#4c4640', hi: '#7a7068', lo: '#221e1b', line: 'rgba(8,6,6,0.6)', lineWidth: 0.4 }, [x - r, y - r, r * 2, r * 2], rng);
      }
    }), 0.5, 0.5);
    atlas.add(`floor.decal.crack${i}`, decal(`crackd${i}`, 44, 22, (ctx, rng) => {
      ctx.strokeStyle = 'rgba(10,8,7,0.8)'; ctx.lineWidth = 0.8;
      for (let b = 0; b < 3; b++) {
        let x = 22, y = 11;
        ctx.beginPath(); ctx.moveTo(x, y);
        const a = rng.range(0, Math.PI * 2);
        for (let k = 0; k < 6; k++) { x += Math.cos(a + rng.range(-0.6, 0.6)) * 3.4; y += Math.sin(a + rng.range(-0.6, 0.6)) * 1.7; ctx.lineTo(x, y); }
        ctx.stroke();
      }
    }), 0.5, 0.5);
    atlas.add(`floor.bones.${i}`, bones(`floor.bones${i}`), 0.5, 0.5);
  }
  // Wall ambient occlusion: darkness hugging the upper-left / upper-right edge of a tile.
  for (const side of ['ul', 'ur'] as const) {
    const p = createPaint(TILE_W, TILE_H);
    const { ctx } = p;
    const diamond = poly([...tileXY(0, 0), ...tileXY(1, 0), ...tileXY(1, 1), ...tileXY(0, 1)]);
    ctx.save(); ctx.clip(diamond);
    const [ax, ay] = side === 'ul' ? tileXY(0, 0.5) : tileXY(0.5, 0);
    const [bx, by] = side === 'ul' ? tileXY(0.75, 0.5) : tileXY(0.5, 0.75);
    ctx.fillStyle = linear(ctx, ax, ay, bx, by, [[0, 'rgba(0,0,0,0.62)'], [0.45, 'rgba(0,0,0,0.25)'], [1, 'rgba(0,0,0,0)']]);
    ctx.fillRect(0, 0, TILE_W, TILE_H);
    ctx.restore();
    atlas.add(`floor.ao.${side}`, p, 0.5, 0.5);
  }
  // Cliff faces below edges that border the void (towards the camera).
  for (const side of ['l', 'r'] as const) {
    const depth = 46;
    const p = createPaint(TILE_W, TILE_H + depth);
    const { ctx } = p;
    const rng = artRng(`floor.cliff.${side}`);
    const [ax, ay] = side === 'r' ? tileXY(1, 0) : tileXY(1, 1);
    const [bx, by] = side === 'r' ? tileXY(1, 1) : tileXY(0, 1);
    const face = poly([ax, ay, bx, by, bx, by + depth, ax, ay + depth]);
    const lit = side === 'l' ? 0.8 : 0.55;
    ctx.fillStyle = linear(ctx, 0, Math.min(ay, by), 0, Math.max(ay, by) + depth, [[0, shade(STONE, lit)], [0.35, shade(STONE, lit * 0.6)], [1, 'rgba(0,0,0,0)']]);
    ctx.fill(face);
    ctx.save(); ctx.clip(face);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 0.6;
    for (let r = 0; r < 4; r++) { ctx.beginPath(); ctx.moveTo(ax, ay + 8 + r * 9); ctx.lineTo(bx, by + 8 + r * 9); ctx.stroke(); }
    speckle(ctx, face, rng, 30, 'rgba(0,0,0,0.3)', 0.3, 0.8, [0, 0, TILE_W, TILE_H + depth]);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,235,210,0.18)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(ax, ay + 0.4); ctx.lineTo(bx, by + 0.4); ctx.stroke();
    atlas.add(`floor.cliff.${side}`, p, 0.5, (TILE_H / 2) / (TILE_H + depth));
  }
  atlas.add('floor.ritual', ritual(), 0.5, 0.5);
}
