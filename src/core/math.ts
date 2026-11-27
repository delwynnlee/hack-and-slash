/** Small allocation-conscious 2D math helpers. World space: x/y on the ground plane, 1 unit = 1 tile ≈ 1 metre. */
export interface Vec2 { x: number; y: number }

export const v2 = (x = 0, y = 0): Vec2 => ({ x, y });
export const copy = (a: Vec2): Vec2 => ({ x: a.x, y: a.y });
export const set = (out: Vec2, x: number, y: number): Vec2 => { out.x = x; out.y = y; return out; };
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const lenSq = (a: Vec2): number => a.x * a.x + a.y * a.y;
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const distSq = (a: Vec2, b: Vec2): number => { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy; };
export const norm = (a: Vec2): Vec2 => { const l = Math.hypot(a.x, a.y); return l > 1e-9 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 }; };
export const fromAngle = (rad: number, length = 1): Vec2 => ({ x: Math.cos(rad) * length, y: Math.sin(rad) * length });
export const angleOf = (a: Vec2): number => Math.atan2(a.y, a.x);
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number): number => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number): number => (b === a ? 0 : (v - a) / (b - a));
export const smoothstep = (t: number): number => { t = clamp01(t); return t * t * (3 - 2 * t); };
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp01(t), 3);
export const easeInCubic = (t: number): number => Math.pow(clamp01(t), 3);
export const easeInOutQuad = (t: number): number => { t = clamp01(t); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; };

/** Smallest signed difference b - a in radians, in (-PI, PI]. */
export const angleDiff = (a: number, b: number): number => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
};
/** Rotate angle `from` toward `to` by at most `maxStep` radians. */
export const turnToward = (from: number, to: number, maxStep: number): number => {
  const d = angleDiff(from, to);
  return Math.abs(d) <= maxStep ? to : from + Math.sign(d) * maxStep;
};
/** Frame-rate independent exponential approach. `rate` ≈ 1/seconds-to-63%. */
export const damp = (current: number, target: number, rate: number, dt: number): number => lerp(current, target, 1 - Math.exp(-rate * dt));

/** Distance from point p to segment ab, and the closest t along ab (0..1). */
export function pointSegment(p: Vec2, a: Vec2, b: Vec2): { d: number; t: number } {
  const abx = b.x - a.x, aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  let t = l2 > 0 ? ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2 : 0;
  t = clamp01(t);
  const cx = a.x + abx * t, cy = a.y + aby * t;
  return { d: Math.hypot(p.x - cx, p.y - cy), t };
}
