/**
 * Prop painters (sprite atlas, anchored at the prop's ground point): pillars (intact / broken), iron
 * braziers, gravestones, rubble, candle clusters, a carved sarcophagus, a hooded praying statue and a
 * standing crimson banner. Flames are animated at runtime; their anchor offsets are exported here.
 */
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, ellipsePath, folds, linear, poly, radial, raggedEdge, speckle, volume, type Paint } from '../paint/canvas';
import { isoBox, shade } from './isoPaint';
import { MAT } from './kit';
import { PAL } from './palette';

const STONE: [number, number, number] = [92, 86, 80];

/** Flame anchor offsets (design points from the prop's ground point). */
export const BRAZIER_FLAME = { x: 0, y: -27 };
export const CANDLE_FLAMES: { x: number; y: number }[][] = [
  [{ x: -4.5, y: -9.4 }, { x: 0.6, y: -13.2 }, { x: 4.6, y: -8 }],
  [{ x: -5, y: -7.4 }, { x: -1.4, y: -11.6 }, { x: 2.6, y: -9.6 }, { x: 5.8, y: -6.4 }],
];

function pillar(broken: boolean): Paint {
  const p = createPaint(64, 118);
  const { ctx } = p;
  const rng = artRng(`prop.pillar.${broken ? 1 : 0}`);
  const gx = 32, gy = 102;
  isoBox(ctx, gx, gy, 0.85, 0.85, 0.32, STONE, rng);
  const z0 = 0.32, z1 = broken ? 1.45 : 2.28;
  const r = 10.5;
  const y0 = gy - z0 * 32, y1 = gy - z1 * 32;
  const shaft = new Path2D();
  shaft.moveTo(gx - r, y1);
  if (broken) {
    const pts = [[-r, 0], [-6, -4], [-2, 1], [2, -6], [6, -1], [r, -3]];
    for (const [dx, dy] of pts) shaft.lineTo(gx + dx, y1 + dy);
  } else shaft.ellipse(gx, y1, r, r * 0.5, 0, Math.PI, 0, false);
  shaft.lineTo(gx + r, y0);
  shaft.ellipse(gx, y0, r, r * 0.5, 0, 0, Math.PI, false);
  shaft.closePath();
  ctx.fillStyle = linear(ctx, gx - r, 0, gx + r, 0, [[0, shade(STONE, 0.95)], [0.3, shade(STONE, 1.18)], [0.62, shade(STONE, 0.72)], [1, shade(STONE, 0.42)]]);
  ctx.fill(shaft);
  // Fluting.
  ctx.save(); ctx.clip(shaft);
  for (let i = -3; i <= 3; i++) {
    const x = gx + i * 3;
    ctx.strokeStyle = `rgba(0,0,0,${0.18 + Math.max(0, i) * 0.04})`; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(x, y1 - 8); ctx.lineTo(x, y0 + 6); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,220,0.1)'; ctx.lineWidth = 0.4;
    ctx.beginPath(); ctx.moveTo(x - 0.8, y1 - 8); ctx.lineTo(x - 0.8, y0 + 6); ctx.stroke();
  }
  ctx.fillStyle = linear(ctx, 0, y0 - 18, 0, y0 + 4, [[0, 'rgba(10,8,6,0)'], [1, 'rgba(10,8,6,0.55)']]);
  ctx.fillRect(0, y0 - 18, 64, 24);
  ctx.restore();
  speckle(ctx, shaft, rng, 50, 'rgba(0,0,0,0.25)', 0.3, 0.8, [gx - r, y1 - 6, r * 2, y0 - y1 + 6]);
  speckle(ctx, shaft, rng, 30, 'rgba(52,70,36,0.5)', 0.4, 1.4, [gx - r, y0 - 20, r * 2, 20]);
  ctx.strokeStyle = PAL.outline; ctx.lineWidth = 0.7; ctx.stroke(shaft);
  if (!broken) {
    isoBox(ctx, gx, gy - z1 * 32 + 2, 0.78, 0.78, 0.3, [STONE[0] * 1.05, STONE[1] * 1.05, STONE[2] * 1.05], rng);
  } else {
    const top = ellipsePath(gx, y1 - 1, r * 0.92, r * 0.45);
    ctx.fillStyle = shade(STONE, 1.1); ctx.fill(top);
    for (const [dx, dy, s] of [[-14, 2, 0.28], [13, -1, 0.22]]) isoBox(ctx, gx + dx, gy + dy, s, s, s * 0.7, STONE, rng);
  }
  return p;
}

function brazier(): Paint {
  const p = createPaint(36, 44);
  const { ctx } = p;
  const rng = artRng('prop.brazier');
  const gx = 18, gy = 39;
  const bowlY = gy - 0.72 * 32;
  ctx.strokeStyle = PAL.ironLo; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
  for (const [dx, dy] of [[-9, 2], [9, 2], [0, 5]]) { ctx.beginPath(); ctx.moveTo(gx + dx * 0.4, bowlY + 2); ctx.lineTo(gx + dx, gy + dy - 2); ctx.stroke(); }
  ctx.strokeStyle = PAL.iron; ctx.lineWidth = 0.7;
  for (const [dx, dy] of [[-9, 2], [9, 2]]) { ctx.beginPath(); ctx.moveTo(gx + dx * 0.4 - 0.5, bowlY + 2); ctx.lineTo(gx + dx - 0.5, gy + dy - 2); ctx.stroke(); }
  const bowl = new Path2D();
  bowl.ellipse(gx, bowlY, 12, 5.4, 0, 0, Math.PI, false);
  bowl.quadraticCurveTo(gx - 10, bowlY + 9, gx, bowlY + 9.5);
  bowl.quadraticCurveTo(gx + 10, bowlY + 9, gx + 12, bowlY);
  bowl.closePath();
  volume(ctx, bowl, MAT.iron, [gx - 12, bowlY, 24, 10], rng);
  const rim = ellipsePath(gx, bowlY, 12, 5.4);
  ctx.fillStyle = radial(ctx, gx, bowlY, 0, 12, [[0, '#fff0b0'], [0.25, '#ffa040'], [0.6, '#b0301a'], [1, '#2a0c06']]);
  ctx.fill(rim);
  speckle(ctx, rim, rng, 16, 'rgba(20,8,4,0.7)', 0.6, 1.6, [gx - 12, bowlY - 6, 24, 12]);
  ctx.strokeStyle = PAL.ironHi; ctx.lineWidth = 0.8; ctx.stroke(rim);
  ctx.strokeStyle = PAL.outline; ctx.lineWidth = 0.6; ctx.stroke(bowl);
  return p;
}

function gravestone(v: number): Paint {
  const p = createPaint(30, 38);
  const { ctx } = p;
  const rng = artRng(`prop.grave.${v}`);
  const gx = 15, gy = 32;
  const mound = ellipsePath(gx + 1, gy + 1, 12, 4.6);
  ctx.fillStyle = radial(ctx, gx + 1, gy, 0, 12, [[0, '#3a2c20'], [0.8, '#241a12'], [1, 'rgba(20,14,10,0)']]);
  ctx.fill(mound);
  speckle(ctx, mound, rng, 20, 'rgba(90,70,50,0.6)', 0.3, 0.8, [gx - 11, gy - 4, 24, 9]);
  let stone: Path2D;
  if (v === 0) stone = blob([gx - 6.5, gy, gx - 6.5, gy - 14, gx - 5, gy - 20, gx, gy - 22.5, gx + 5, gy - 20, gx + 6.5, gy - 14, gx + 6.5, gy]);
  else if (v === 1) stone = poly([gx - 1.8, gy, gx - 1.8, gy - 15, gx - 6.5, gy - 15, gx - 6.5, gy - 18.6, gx - 1.8, gy - 18.6, gx - 1.8, gy - 24, gx + 1.8, gy - 24, gx + 1.8, gy - 18.6, gx + 6.5, gy - 18.6, gx + 6.5, gy - 15, gx + 1.8, gy - 15, gx + 1.8, gy]);
  else stone = poly([gx - 5.5, gy, gx - 3, gy - 19, gx + 1, gy - 16, gx + 2.2, gy - 21, gx + 6.8, gy - 18, gx + 6.4, gy]);
  // Thickness: a darker offset copy to the right reads as the stone's side.
  ctx.save(); ctx.translate(1.8, 0.9);
  ctx.fillStyle = shade(STONE, 0.42); ctx.fill(stone);
  ctx.restore();
  volume(ctx, stone, { base: shade(STONE, 0.92), hi: shade(STONE, 1.25), lo: shade(STONE, 0.55), rim: 'rgba(190,200,215,0.8)', rimAlpha: 0.3, grain: 6 }, [gx - 7, gy - 24, 14, 24], rng);
  ctx.strokeStyle = 'rgba(10,8,6,0.55)'; ctx.lineWidth = 0.5;
  if (v !== 1) for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(gx - 3.5, gy - 15 + i * 2.6); ctx.lineTo(gx + 3.5, gy - 15 + i * 2.6); ctx.stroke(); }
  speckle(ctx, stone, rng, 16, 'rgba(52,70,36,0.6)', 0.4, 1.3, [gx - 7, gy - 8, 14, 8]);
  return p;
}

function rubble(v: number): Paint {
  const p = createPaint(48, 30);
  const { ctx } = p;
  const rng = artRng(`prop.rubble.${v}`);
  const gx = 24, gy = 19;
  const pieces = v === 0 ? [[-8, 2, 0.4, 0.3], [6, 3, 0.34, 0.26], [-1, -2, 0.46, 0.36], [10, -3, 0.26, 0.2], [-12, -3, 0.22, 0.16], [2, 6, 0.22, 0.14]] : [[-6, 0, 0.5, 0.22], [7, 2, 0.3, 0.3], [0, 5, 0.26, 0.18], [-12, 4, 0.2, 0.14], [12, -2, 0.24, 0.2]];
  pieces.sort((a, b) => a[1] - b[1]);
  for (const [dx, dy, s, h] of pieces) isoBox(ctx, gx + dx, gy + dy, s * rng.range(0.9, 1.2), s * rng.range(0.8, 1.1), h, [STONE[0] * rng.range(0.85, 1.05), STONE[1] * rng.range(0.85, 1.05), STONE[2] * rng.range(0.85, 1.05)], rng);
  return p;
}

function candles(v: number): Paint {
  const p = createPaint(24, 22);
  const { ctx } = p;
  const rng = artRng(`prop.candles.${v}`);
  const gx = 12, gy = 16;
  const pool = ellipsePath(gx, gy, 9.5, 4);
  ctx.fillStyle = radial(ctx, gx, gy, 0, 9.5, [[0, 'rgba(230,215,170,0.9)'], [1, 'rgba(170,150,110,0.5)']]);
  ctx.fill(pool);
  const flames = CANDLE_FLAMES[v];
  const sorted = flames.slice().sort((a, b) => a.y - b.y);
  for (const f of sorted) {
    const top = gy + f.y + 1.4;
    const base = gy + (f.x * 0.25) + 1;
    const w = rng.range(1.6, 2.2);
    const body = poly([gx + f.x - w, base, gx + f.x - w, top, gx + f.x + w, top, gx + f.x + w, base]);
    ctx.fillStyle = linear(ctx, gx + f.x - w, 0, gx + f.x + w, 0, [[0, '#f0e4c0'], [0.6, '#d8c89a'], [1, '#9a8860']]);
    ctx.fill(body);
    ctx.fillStyle = '#f6ecd0';
    ctx.beginPath(); ctx.ellipse(gx + f.x, top, w, w * 0.45, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(240,230,200,0.9)';
    ctx.fillRect(gx + f.x + w * 0.2, top, 0.7, rng.range(1.5, 3.5));
    ctx.strokeStyle = 'rgba(20,14,8,0.8)'; ctx.lineWidth = 0.4;
    ctx.beginPath(); ctx.moveTo(gx + f.x, top); ctx.lineTo(gx + f.x, top - 1.2); ctx.stroke();
    ctx.strokeStyle = 'rgba(8,6,4,0.5)'; ctx.lineWidth = 0.4; ctx.stroke(body);
  }
  return p;
}

function sarcophagus(): Paint {
  const p = createPaint(104, 74);
  const { ctx } = p;
  const rng = artRng('prop.sarcophagus');
  const gx = 52, gy = 44;
  isoBox(ctx, gx, gy, 2, 0.9, 0.55, [STONE[0] * 0.92, STONE[1] * 0.92, STONE[2] * 0.92], rng);
  const lid = isoBox(ctx, gx, gy - 0.55 * 32, 2.12, 1.02, 0.16, STONE, rng);
  // Carved cross on the lid.
  ctx.save(); ctx.clip(lid.top);
  const cy = gy - 0.71 * 32;
  const P = (dx: number, dy: number): [number, number] => [gx + (dx - dy) * 32, cy + (dx + dy) * 16];
  ctx.strokeStyle = 'rgba(10,8,6,0.6)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(...P(-0.8, 0)); ctx.lineTo(...P(0.8, 0)); ctx.moveTo(...P(-0.4, -0.3)); ctx.lineTo(...P(-0.4, 0.3)); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,240,220,0.25)'; ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(...P(-0.8, -0.04)); ctx.lineTo(...P(0.8, -0.04)); ctx.stroke();
  ctx.restore();
  speckle(ctx, lid.top, rng, 24, 'rgba(52,70,36,0.45)', 0.4, 1.2, [gx - 50, gy - 50, 100, 40]);
  return p;
}

function statue(): Paint {
  const p = createPaint(64, 112);
  const { ctx } = p;
  const rng = artRng('prop.statue');
  const gx = 32, gy = 98;
  isoBox(ctx, gx, gy, 0.95, 0.95, 0.62, [STONE[0] * 0.9, STONE[1] * 0.9, STONE[2] * 0.9], rng);
  const base = gy - 0.62 * 32;
  const robe = blob([gx - 11, base - 2, gx - 9, base - 30, gx - 7, base - 46, gx, base - 52, gx + 7, base - 46, gx + 9.5, base - 30, gx + 12, base - 2, gx, base + 1.5]);
  const stoneMat = { base: shade(STONE, 0.98), hi: shade(STONE, 1.3), lo: shade(STONE, 0.5), rim: 'rgba(190,205,225,0.9)', rimAlpha: 0.35, grain: 6 };
  volume(ctx, robe, stoneMat, [gx - 12, base - 52, 24, 54], rng);
  folds(ctx, robe, [[gx - 4, base - 36, gx - 6, base - 18, gx - 7, base], [gx + 2, base - 36, gx + 3, base - 18, gx + 4, base], [gx + 6, base - 30, gx + 8, base - 14, gx + 9, base]], 'rgba(0,0,0,0.4)', 'rgba(255,240,220,0.15)', 0.9);
  const hood = blob([gx - 6.5, base - 40, gx - 6, base - 52, gx, base - 58, gx + 6.4, base - 52, gx + 7, base - 40, gx, base - 37]);
  volume(ctx, hood, stoneMat, [gx - 7, base - 58, 14, 21], rng);
  const face = ellipsePath(gx + 1, base - 46, 3.6, 4.4);
  ctx.fillStyle = radial(ctx, gx + 1, base - 45, 0, 4.4, [[0, '#0b0908'], [1, '#2c2826']]);
  ctx.fill(face);
  const hands = blob([gx - 3.6, base - 33, gx + 3.6, base - 33, gx + 2.6, base - 26, gx - 2.6, base - 26]);
  volume(ctx, hands, stoneMat, [gx - 3.6, base - 33, 7.2, 7], rng);
  speckle(ctx, robe, rng, 40, 'rgba(52,70,36,0.5)', 0.4, 1.5, [gx - 12, base - 14, 24, 14]);
  speckle(ctx, hood, rng, 12, 'rgba(52,70,36,0.45)', 0.4, 1.2, [gx - 7, base - 58, 14, 8]);
  ctx.strokeStyle = 'rgba(10,8,6,0.7)'; ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(gx + 4, base - 20); ctx.lineTo(gx + 6, base - 12); ctx.lineTo(gx + 5, base - 4); ctx.stroke();
  return p;
}

function banner(v: number): Paint {
  const p = createPaint(46, 104);
  const { ctx } = p;
  const rng = artRng(`prop.banner.${v}`);
  const gx = 23, gy = 96;
  isoBox(ctx, gx, gy, 0.42, 0.42, 0.14, [70, 64, 60], rng);
  const top = gy - 2.6 * 32;
  const pole = poly([gx - 1.1, gy - 4, gx - 1.1, top, gx + 1.1, top, gx + 1.1, gy - 4]);
  volume(ctx, pole, MAT.iron, [gx - 1.1, top, 2.2, gy - top], rng);
  const barY = top + 5;
  const bar = poly([gx - 14, barY - 1, gx + 14, barY - 1, gx + 14, barY + 1.2, gx - 14, barY + 1.2]);
  volume(ctx, bar, MAT.iron, [gx - 14, barY - 1, 28, 2.2], rng);
  for (const x of [gx - 14, gx + 14]) volume(ctx, ellipsePath(x, barY, 1.6, 1.6), MAT.gold, [x - 1.6, barY - 1.6, 3.2, 3.2]);
  const bottom = barY + 44;
  const edge = raggedEdge(rng, gx + 12, gx - 12, bottom, 5, v === 0 ? 7 : 4);
  const cloth = poly([gx - 12, barY + 1, gx + 12, barY + 1, gx + 12.4, bottom - 8, ...edge, gx - 12.4, bottom - 8]);
  volume(ctx, cloth, { base: '#6a1416', hi: '#9a2a24', lo: '#2a0607', rim: PAL.rimCool, rimAlpha: 0.25, grain: 3 }, [gx - 12.4, barY, 24.8, bottom - barY], rng);
  folds(ctx, cloth, [[gx - 6, barY + 3, gx - 7, bottom - 4], [gx + 1, barY + 3, gx + 2, bottom - 4], [gx + 7, barY + 3, gx + 8, bottom - 6]], 'rgba(0,0,0,0.45)', 'rgba(255,200,180,0.15)', 1);
  // Gold border and sigil.
  ctx.save(); ctx.clip(cloth);
  ctx.strokeStyle = PAL.gold; ctx.lineWidth = 1;
  ctx.strokeRect(gx - 10.5, barY + 2.5, 21, 34);
  ctx.restore();
  ctx.save();
  ctx.translate(gx, barY + 17);
  ctx.strokeStyle = PAL.goldHi; ctx.lineWidth = 0.9;
  if (v === 0) {
    ctx.beginPath(); ctx.arc(0, 0, 4.4, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, 8); ctx.moveTo(-6, -2); ctx.lineTo(6, -2); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.quadraticCurveTo(5, -1, 0, 6); ctx.quadraticCurveTo(-5, -1, 0, -7); ctx.stroke();
    ctx.fillStyle = PAL.gold; ctx.beginPath(); ctx.arc(0, 0, 1.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  return p;
}

/** Register every prop texture. Anchors are the props' ground points. */
export function paintProps(atlas: AtlasBuilder): void {
  const add = (k: string, p: Paint, gx: number, gy: number): void => atlas.add(`prop.${k}`, p, gx / p.w, gy / p.h);
  add('pillar.0', pillar(false), 32, 102);
  add('pillar.1', pillar(true), 32, 102);
  add('brazier', brazier(), 18, 39);
  for (let i = 0; i < 3; i++) add(`gravestone.${i}`, gravestone(i), 15, 32);
  for (let i = 0; i < 2; i++) add(`rubble.${i}`, rubble(i), 24, 19);
  for (let i = 0; i < 2; i++) add(`candles.${i}`, candles(i), 12, 16);
  add('sarcophagus', sarcophagus(), 52, 44);
  add('statue', statue(), 32, 98);
  for (let i = 0; i < 2; i++) add(`banner.${i}`, banner(i), 23, 96);
}
