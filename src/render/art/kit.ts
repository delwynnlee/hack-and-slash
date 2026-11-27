/**
 * Rig-part painting kit: canvas layouts that match the rig conventions (bone textures run from the
 * anchor joint at the top to the end joint at `len` points below; billboards are anchored at their
 * joint), plus reusable limb, plate, boot and gauntlet painters shared by every humanoid.
 */
import type { Rng } from '../../core/rng';
import type { AtlasBuilder } from '../paint/atlas';
import { createPaint, crescent, ellipsePath, linear, metal, outline, radial, volume, type Material, type Paint } from '../paint/canvas';
import { PAL } from './palette';

/** Points per world unit along z at zoom 1 (rig textures are painted at this scale). */
export const PX = 32;

export interface BonePaint {
  p: Paint;
  cx: number;
  /** y of the anchor joint. */
  y0: number;
  /** y of the end joint. */
  y1: number;
}

/** Canvas for a bone of nominal length `lenUnits`, `w` points wide, with padding above/below the joints. */
export function bonePaint(lenUnits: number, w: number, padTop: number, padBot: number): BonePaint {
  const L = lenUnits * PX;
  const p = createPaint(w, padTop + L + padBot);
  return { p, cx: w / 2, y0: padTop, y1: padTop + L };
}

export function addBone(atlas: AtlasBuilder, key: string, b: BonePaint): void {
  atlas.add(key, b.p, 0.5, b.y0 / b.p.h, true);
}

export function addBillboard(atlas: AtlasBuilder, key: string, p: Paint, ax: number, ay: number): void {
  atlas.add(key, p, ax / p.w, ay / p.h, true);
}

export const MAT: Record<string, Material> = {
  rag: { base: PAL.rag, hi: PAL.ragHi, lo: PAL.ragLo, rim: PAL.rimCool, rimAlpha: 0.35, grain: 4 },
  soot: { base: PAL.soot, hi: PAL.sootHi, lo: PAL.sootLo, rim: PAL.rimCool, rimAlpha: 0.45, grain: 3 },
  leather: { base: PAL.leather, hi: PAL.leatherHi, lo: PAL.leatherLo, rim: PAL.rimCool, rimAlpha: 0.35, grain: 3 },
  iron: { base: PAL.iron, hi: PAL.ironHi, lo: PAL.ironLo, rim: PAL.rimCool, rimAlpha: 0.6, grain: 2 },
  steel: { base: PAL.steel, hi: PAL.steelHi, lo: PAL.steelLo, rim: PAL.rimCool, rimAlpha: 0.7, grain: 1 },
  black: { base: PAL.black, hi: PAL.blackHi, lo: PAL.blackLo, rim: PAL.rimCool, rimAlpha: 0.6, grain: 1 },
  gold: { base: PAL.gold, hi: PAL.goldHi, lo: PAL.goldLo, rim: PAL.rimWarm, rimAlpha: 0.5 },
  rust: { base: PAL.rust, hi: PAL.rustHi, lo: PAL.rustLo, rim: PAL.rimCool, rimAlpha: 0.3, grain: 7, grainColor: 'rgba(30,12,4,0.45)' },
  crimson: { base: PAL.crimson, hi: PAL.crimsonHi, lo: PAL.crimsonLo, rim: PAL.rimCool, rimAlpha: 0.3, grain: 2 },
  robe: { base: PAL.robe, hi: PAL.robeHi, lo: PAL.robeLo, rim: PAL.rimCool, rimAlpha: 0.35, grain: 3 },
  ashRobe: { base: PAL.ashRobe, hi: PAL.ashRobeHi, lo: PAL.ashRobeLo, rim: PAL.rimCool, rimAlpha: 0.4, grain: 4 },
  pallid: { base: PAL.pallid, hi: PAL.pallidHi, lo: PAL.pallidLo, rim: PAL.rimCool, rimAlpha: 0.45, grain: 5, grainColor: 'rgba(40,46,30,0.35)' },
  bone: { base: PAL.bone, hi: PAL.boneHi, lo: PAL.boneLo, rim: PAL.rimCool, rimAlpha: 0.4, grain: 3, grainColor: 'rgba(80,70,50,0.35)' },
  hide: { base: PAL.hide, hi: PAL.hideHi, lo: PAL.hideLo, rim: PAL.rimCool, rimAlpha: 0.35, grain: 6 },
  gore: { base: PAL.gore, hi: PAL.goreHi, lo: PAL.goreLo, rim: PAL.rimWarm, rimAlpha: 0.25, grain: 4 },
  wood: { base: PAL.wood, hi: PAL.woodHi, lo: PAL.woodLo, rim: PAL.rimCool, rimAlpha: 0.3, grain: 5 },
  straw: { base: PAL.straw, hi: PAL.strawHi, lo: PAL.strawLo, rim: PAL.rimCool, rimAlpha: 0.25, grain: 8, grainColor: 'rgba(60,40,10,0.4)' },
};

/** Tapered capsule along the y axis (limbs, staves). */
export function capsule(cx: number, y0: number, y1: number, w0: number, w1: number): Path2D {
  const p = new Path2D();
  p.moveTo(cx - w0 / 2, y0);
  p.lineTo(cx - w1 / 2, y1);
  p.arc(cx, y1, w1 / 2, Math.PI, 0, true);
  p.lineTo(cx + w0 / 2, y0);
  p.arc(cx, y0, w0 / 2, 0, Math.PI, true);
  p.closePath();
  return p;
}

export const box = (cx: number, y0: number, y1: number, w: number): [number, number, number, number] => [cx - w / 2, y0 - w / 2, w, y1 - y0 + w];

/** Paint a limb segment with a material; returns its path. */
export function limb(ctx: CanvasRenderingContext2D, b: BonePaint, w0: number, w1: number, mat: Material, rng?: Rng): Path2D {
  const path = capsule(b.cx, b.y0, b.y1, w0, w1);
  volume(ctx, path, mat, box(b.cx, b.y0, b.y1, Math.max(w0, w1)), rng);
  return path;
}

/** Metal plate segment with sheen, rivet dots and edge highlight. */
export function plate(ctx: CanvasRenderingContext2D, path: Path2D, bx: readonly [number, number, number, number], tone: 'steel' | 'iron' | 'black' | 'gold' | 'rust', rng?: Rng): void {
  const m = MAT[tone];
  volume(ctx, path, { ...m, line: null }, bx, rng);
  const sheen = tone === 'black' ? [PAL.blackLo, PAL.black, PAL.blackHi] : tone === 'gold' ? [PAL.goldLo, PAL.gold, PAL.goldHi] : tone === 'rust' ? [PAL.rustLo, PAL.rust, PAL.rustHi] : tone === 'iron' ? [PAL.ironLo, PAL.iron, PAL.ironHi] : [PAL.steelLo, PAL.steel, PAL.steelHi];
  ctx.save();
  ctx.globalAlpha = 0.55;
  metal(ctx, path, bx, sheen[0], sheen[1], sheen[2]);
  ctx.restore();
  crescent(ctx, path, 0.7, 0.8, tone === 'gold' ? 'rgba(255,240,190,0.8)' : 'rgba(235,240,250,0.55)', 0.6);
  outline(ctx, path, 0.8, PAL.outline);
}

/** Horizontal trim band across a part (belts, gold rims). */
export function band(ctx: CanvasRenderingContext2D, clip: Path2D, x0: number, x1: number, y: number, h: number, color: string, hi: string): void {
  ctx.save();
  ctx.clip(clip);
  ctx.fillStyle = linear(ctx, 0, y - h / 2, 0, y + h / 2, [[0, hi], [0.5, color], [1, PAL.outline]]);
  ctx.fillRect(x0, y - h / 2, x1 - x0, h);
  ctx.restore();
}

/** Boot / foot at the bottom of a shin bone. */
export function boot(ctx: CanvasRenderingContext2D, cx: number, y: number, w: number, mat: Material, rng?: Rng): void {
  const path = new Path2D();
  path.moveTo(cx - w * 0.5, y - w * 0.6);
  path.lineTo(cx + w * 0.5, y - w * 0.6);
  path.quadraticCurveTo(cx + w * 0.62, y + w * 0.1, cx + w * 0.45, y + w * 0.42);
  path.lineTo(cx - w * 0.45, y + w * 0.42);
  path.quadraticCurveTo(cx - w * 0.62, y + w * 0.1, cx - w * 0.5, y - w * 0.6);
  path.closePath();
  volume(ctx, path, mat, [cx - w / 2, y - w * 0.6, w, w], rng);
}

/** Clenched fist / gauntlet at the end of a forearm. */
export function fist(ctx: CanvasRenderingContext2D, cx: number, y: number, r: number, mat: Material, rng?: Rng): void {
  const path = ellipsePath(cx, y, r, r * 1.05);
  volume(ctx, path, mat, [cx - r, y - r, r * 2, r * 2], rng);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 0.4;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.6, y + r * 0.1);
  ctx.lineTo(cx + r * 0.6, y + r * 0.1);
  ctx.stroke();
}

/** Two glowing ember eyes in a dark face. */
export function emberEyes(ctx: CanvasRenderingContext2D, cx: number, y: number, spread: number, r: number, color = PAL.eyeEmber): void {
  for (const dx of [-spread / 2, spread / 2]) {
    ctx.fillStyle = radial(ctx, cx + dx, y, 0, r * 3, [[0, 'rgba(255,140,40,0.55)'], [1, 'rgba(255,90,20,0)']]);
    ctx.beginPath();
    ctx.arc(cx + dx, y, r * 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(cx + dx, y, r, r * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PAL.emberCore;
    ctx.beginPath();
    ctx.arc(cx + dx - r * 0.2, y - r * 0.15, r * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Dark hollow face opening (hood interior) with depth gradient. */
export function voidFace(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number): Path2D {
  const path = ellipsePath(cx, cy, rx, ry);
  ctx.fillStyle = radial(ctx, cx, cy + ry * 0.2, 0, Math.max(rx, ry) * 1.2, [[0, '#050304'], [0.7, '#0b0809'], [1, '#1a1517']]);
  ctx.fill(path);
  return path;
}
