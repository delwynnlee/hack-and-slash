/**
 * Canvas 2D painting toolkit used to bake every procedural texture once at start-up.
 *
 * All painters work in "design points" (logical points at zoom 1); the backing canvas is
 * PAINT_SCALE times larger so textures stay crisp on Retina screens. Key light comes from the
 * upper left, a cool rim light from the right/back — keep that convention so parts read as one scene.
 */
import { Rng } from '../../core/rng';
import { PAINT_SCALE } from '../constants';

export interface Paint {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  /** Size in design points. */
  w: number;
  h: number;
}

export type Stops = readonly (readonly [number, string])[];

export function createPaint(w: number, h: number, scale = PAINT_SCALE): Paint {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w * scale));
  canvas.height = Math.max(1, Math.ceil(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return { canvas, ctx, w, h };
}

/** Deterministic RNG for art so textures are identical every launch. */
export const artRng = (label: string): Rng => new Rng(`hc-art:${label}`);

export function linear(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, stops: Stops): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

export function radial(ctx: CanvasRenderingContext2D, cx: number, cy: number, r0: number, r1: number, stops: Stops, fx = cx, fy = cy): CanvasGradient {
  const g = ctx.createRadialGradient(fx, fy, r0, cx, cy, r1);
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

/** rgba() string from 0xRRGGBB and alpha. */
export function rgba(hex: number, a = 1): string {
  return `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${a})`;
}

/** Build a Path2D from a flat list of points (closed polygon). */
export function poly(points: readonly number[]): Path2D {
  const p = new Path2D();
  p.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) p.lineTo(points[i], points[i + 1]);
  p.closePath();
  return p;
}

/**
 * Smooth closed shape through points using quadratic midpoint curves (organic silhouettes: cloth,
 * hoods, flesh). Sharp corners can be forced by repeating a point.
 */
export function blob(points: readonly number[]): Path2D {
  const n = points.length / 2;
  const p = new Path2D();
  const mx = (i: number): number => (points[(i % n) * 2] + points[((i + 1) % n) * 2]) / 2;
  const my = (i: number): number => (points[(i % n) * 2 + 1] + points[((i + 1) % n) * 2 + 1]) / 2;
  p.moveTo(mx(n - 1), my(n - 1));
  for (let i = 0; i < n; i++) p.quadraticCurveTo(points[i * 2], points[i * 2 + 1], mx(i), my(i));
  p.closePath();
  return p;
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number, rot = 0): Path2D {
  const p = new Path2D();
  p.ellipse(cx, cy, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, Math.PI * 2);
  return p;
}

const BIG = 4000;

/**
 * Fill the part of `path` NOT covered by `path` shifted by (dx, dy): a crescent hugging the edge on the
 * side opposite to the shift. Used for form shading, highlights and rim light.
 */
export function crescent(ctx: CanvasRenderingContext2D, path: Path2D, dx: number, dy: number, style: string | CanvasGradient, alpha = 1): void {
  ctx.save();
  ctx.clip(path);
  const hole = new Path2D();
  hole.rect(-BIG, -BIG, BIG * 2, BIG * 2);
  hole.addPath(path, new DOMMatrix([1, 0, 0, 1, dx, dy]));
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = style;
  ctx.fill(hole, 'evenodd');
  ctx.restore();
}

/** Soft crescent built from several passes of growing offset and falling alpha. */
export function softCrescent(ctx: CanvasRenderingContext2D, path: Path2D, dx: number, dy: number, color: string, alpha: number, passes = 3): void {
  for (let i = 1; i <= passes; i++) {
    const k = i / passes;
    crescent(ctx, path, dx * k, dy * k, color, alpha / passes * 1.6 * (1.15 - k * 0.5));
  }
}

export interface Material {
  base: string;
  hi: string;
  lo: string;
  /** Back/rim light colour (cool). */
  rim?: string;
  rimAlpha?: number;
  /** Outline colour; null disables. */
  line?: string | null;
  lineWidth?: number;
  /** Speckle count per 100 square points. */
  grain?: number;
  grainColor?: string;
}

/**
 * Paint a lit volume: gradient body, shadow crescent (bottom-right), highlight crescent (top-left),
 * rim light (right edge), grain and outline. `box` is the shape's bounding box in design points.
 */
export function volume(ctx: CanvasRenderingContext2D, path: Path2D, m: Material, box: readonly [number, number, number, number], rng?: Rng, rimSide = 1): void {
  const [x, y, w, h] = box;
  ctx.fillStyle = linear(ctx, x, y, x + w * 0.7, y + h, [[0, m.hi], [0.45, m.base], [1, m.lo]]);
  ctx.fill(path);
  const s = Math.max(0.8, Math.min(w, h) * 0.16);
  softCrescent(ctx, path, -s * 0.8 * rimSide, -s, m.lo, 0.75);
  softCrescent(ctx, path, s * 0.6 * rimSide, s * 0.7, m.hi, 0.45, 2);
  if (m.rim) crescent(ctx, path, -0.9 * rimSide, 0.25, m.rim, m.rimAlpha ?? 0.55);
  if (rng && m.grain) speckle(ctx, path, rng, Math.round((w * h) / 100 * m.grain), m.grainColor ?? 'rgba(0,0,0,0.25)', 0.25, 0.7, box);
  if (m.line !== null) outline(ctx, path, m.lineWidth ?? 0.9, m.line ?? 'rgba(8,6,6,0.9)');
}

export function outline(ctx: CanvasRenderingContext2D, path: Path2D, width: number, color: string): void {
  ctx.save();
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke(path);
  ctx.restore();
}

/** Random dots clipped to `path` (grain, rust pits, ash). */
export function speckle(ctx: CanvasRenderingContext2D, path: Path2D, rng: Rng, count: number, color: string, rMin: number, rMax: number, box: readonly [number, number, number, number]): void {
  ctx.save();
  ctx.clip(path);
  ctx.fillStyle = color;
  const [x, y, w, h] = box;
  for (let i = 0; i < count; i++) {
    const r = rng.range(rMin, rMax);
    ctx.beginPath();
    ctx.arc(x + rng.next() * w, y + rng.next() * h, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Cloth folds: dark crease with a light ridge beside it, clipped to the garment. */
export function folds(ctx: CanvasRenderingContext2D, path: Path2D, lines: readonly (readonly number[])[], dark: string, light: string, width = 0.8): void {
  ctx.save();
  ctx.clip(path);
  ctx.lineWidth = width;
  for (const l of lines) {
    ctx.strokeStyle = dark;
    ctx.beginPath();
    ctx.moveTo(l[0], l[1]);
    if (l.length >= 6) ctx.quadraticCurveTo(l[2], l[3], l[4], l[5]); else ctx.lineTo(l[2], l[3]);
    ctx.stroke();
    ctx.strokeStyle = light;
    ctx.beginPath();
    ctx.moveTo(l[0] - 0.7, l[1]);
    if (l.length >= 6) ctx.quadraticCurveTo(l[2] - 0.7, l[3], l[4] - 0.7, l[5]); else ctx.lineTo(l[2] - 0.7, l[3]);
    ctx.stroke();
  }
  ctx.restore();
}

/** Metallic sheen: banded gradient with a thin specular line, clipped to `path`. */
export function metal(ctx: CanvasRenderingContext2D, path: Path2D, box: readonly [number, number, number, number], dark: string, mid: string, bright: string, angle = 0.35): void {
  const [x, y, w, h] = box;
  const cx = x + w / 2, cy = y + h / 2;
  const r = Math.hypot(w, h) / 2;
  const dx = Math.cos(angle) * r, dy = Math.sin(angle) * r;
  ctx.save();
  ctx.clip(path);
  ctx.fillStyle = linear(ctx, cx - dx, cy - dy, cx + dx, cy + dy, [
    [0, mid], [0.3, bright], [0.36, mid], [0.62, dark], [0.8, mid], [1, dark],
  ]);
  ctx.fill(path);
  ctx.restore();
}

/** Paint a glowing dot (eyes, embers) — bright core, soft halo. */
export function glowDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, core: string, halo: string): void {
  ctx.fillStyle = radial(ctx, x, y, 0, r * 2.6, [[0, halo], [1, 'rgba(0,0,0,0)']]);
  ctx.beginPath();
  ctx.arc(x, y, r * 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Ragged bottom edge points between x0 and x1 at baseline y (for tattered cloth). */
export function raggedEdge(rng: Rng, x0: number, x1: number, y: number, teeth: number, depth: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= teeth; i++) {
    const t = i / teeth;
    const px = x0 + (x1 - x0) * t;
    const d = i % 2 === 0 ? rng.range(0.4, 1) * depth : rng.range(-0.2, 0.25) * depth;
    pts.push(px, y + d);
  }
  return pts;
}
