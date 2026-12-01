/**
 * Ground fields as render reads them (SPEC §6.12 ember lanes, §3.8 rifts and motes; Inc 3 hand-off R10). Owner:
 * stream D. Pure (no Pixi): stages, geometry, the hatched-edge stripes, palettes and the rule that hides B's lane
 * Telegraph from the generic telegraph layer (the field layer draws that tell itself, in the lane's own look).
 *
 * Palettes (ART_DIRECTION §4.2, §11 "Ground hazards"): an ember lane is drawn in the gameplay DANGER crimson
 * (`COL.telegraphHeavy` #D4142A) with hatched edges (crimson / char-black stripes) and red-hot motes — never in the warm
 * enemy-tell / brazier hue (#FF5A1F, #FF7A2A, #FF9040; STATUS issue 9). A rift (Faultline, the player's) is a jagged
 * white-gold crack, a mote (The Listening Heart, the player's) a void orb in the void violet the hit sparks use.
 */
import type { FieldShape, FieldView } from '../../sim/fields';
import type { Telegraph } from '../../sim/types';
import { COL } from '../art/palette';

/** Ember lane colours (danger palette). */
export const LANE_PALETTE = {
  /** Fill and hatch stripes: the gameplay danger crimson (heavy telegraph). */
  danger: COL.telegraphHeavy,
  /** The dark hatch stripes and the charred core. */
  char: 0x1a0406,
  /** Thin bright rim (additive edge pass). */
  rim: 0xff3a4c,
  /** Rising red-hot motes and the lane's light. */
  mote: 0xff3a2a,
  light: 0xd01c24,
} as const;

/** Rift and mote colours (the player's powers). */
export const RIFT_PALETTE = { core: 0xffe2a8, edge: 0xffb050, dark: 0x120c0a, light: 0xffb060 } as const;
export const MOTE_PALETTE = { core: 0x140a20, rim: 0xc4a8ff, swirl: 0xa07aff, light: 0x8a6aff } as const;

/** The warm hues an ember lane must never use (enemy tell #FF5A1F, ember #FF7A2A, brazier light #FF9040). */
export const WARM_TELL_HUES: readonly number[] = [COL.telegraph, COL.ember, 0xff9040];

/** Hue of 0xRRGGBB in degrees (0..360). Pure. */
export function hueOf(c: number): number {
  const r = ((c >> 16) & 255) / 255, g = ((c >> 8) & 255) / 255, b = (c & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d === 0) return 0;
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

/** Smallest angle between two hues (degrees). */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(hueOf(a) - hueOf(b)) % 360;
  return d > 180 ? 360 - d : d;
}

export type FieldStage = 'pending' | 'live' | 'ending' | 'gone';
/** Seconds a field fades out before `until`. */
export const FIELD_FADE_SEC = 0.3;

/** Stage of a field at time `t`: pending before `startAt`, live, ending in its last FIELD_FADE_SEC, then gone. Pure. */
export function fieldStage(f: Pick<FieldView, 'startAt' | 'until'>, t: number): FieldStage {
  if (t >= f.until) return 'gone';
  if (t < f.startAt) return 'pending';
  return t >= f.until - Math.min(FIELD_FADE_SEC, (f.until - f.startAt) / 2) ? 'ending' : 'live';
}

/**
 * Progress 0..1 of a pending field's tell: from when render first saw it (`seenAt`) to `startAt` (B's lane tell is
 * 1.2 s, SPEC §6.12; a field first seen at or after its start is fully told).
 */
export function tellProgress(seenAt: number, startAt: number, t: number): number {
  const span = startAt - seenAt;
  if (!(span > 1e-6)) return 1;
  const p = (t - seenAt) / span;
  return p <= 0 ? 0 : p >= 1 ? 1 : p;
}

/** Live opacity 0..1 (1 while live, fading over the last FIELD_FADE_SEC). Pure. */
export function liveAlpha(f: Pick<FieldView, 'startAt' | 'until'>, t: number): number {
  const fade = Math.min(FIELD_FADE_SEC, (f.until - f.startAt) / 2);
  if (t < f.startAt || t >= f.until) return 0;
  return fade > 0 ? Math.min(1, (f.until - t) / fade) : 1;
}

export interface LaneLook {
  /** Whole-lane fill opacity (danger crimson). */
  baseA: number;
  /** Fraction (0..1) of the lane length covered by the growing tell fill (from `from`), 1 once burning. */
  front: number;
  fillA: number;
  /** Hatched-edge opacity and the stripes' scroll phase (u along the lane). */
  hatchA: number;
  hatchPhase: number;
  rimA: number;
  /** Charred core opacity (burning only). */
  charA: number;
  /** 0..1 last-10 % flash of the tell (0 with reducedFlashes). */
  flash: number;
  /** Light intensity along the lane. */
  lightA: number;
}

/**
 * The ember lane's look: pending = the 1.2 s ground tell (outline + hatched edges + a fill growing along the lane, a
 * flash in its last 10 %); live = burning (crimson fill over a charred core, brighter hatch, scrolling stripes, a slow
 * pulse), fading out at the end. `reducedFlashes` removes the pulse and the flash (ART §11). Pure.
 */
export function laneLook(stage: FieldStage, p: number, alpha: number, clock: number, reducedFlashes: boolean): LaneLook {
  if (stage === 'gone') return { baseA: 0, front: 0, fillA: 0, hatchA: 0, hatchPhase: 0, rimA: 0, charA: 0, flash: 0, lightA: 0 };
  if (stage === 'pending') {
    const q = p <= 0 ? 0 : p >= 1 ? 1 : p;
    const flash = reducedFlashes || q <= 0.9 ? 0 : (q - 0.9) / 0.1;
    return {
      baseA: 0.16, front: q, fillA: 0.24 + 0.14 * q, hatchA: 0.6 + 0.3 * q, hatchPhase: clock * 0.6, rimA: 0.85,
      charA: 0, flash, lightA: 0.22 + 0.25 * q,
    };
  }
  const pulse = reducedFlashes ? 0 : 0.5 + 0.5 * Math.sin(clock * 7.5);
  const a = Math.max(0, Math.min(1, alpha));
  return {
    baseA: (0.5 + 0.1 * pulse) * a, front: 1, fillA: (0.34 + 0.14 * pulse) * a, hatchA: 0.95 * a, hatchPhase: clock * 1.8,
    rimA: (0.85 + 0.15 * pulse) * a, charA: 0.62 * a, flash: 0, lightA: (0.62 + 0.15 * pulse) * a,
  };
}

/** Spacing (u) and drift speed (u/s) of the glowing seams that crawl along a BURNING lane (a still lane = a tell). */
export const SEAM_PITCH_U = 0.7;
export const SEAM_SPEED = 1.6;

/**
 * Along-lane positions (u, 0..length) of the burning lane's seams at time `clock`: bright cross-lane cracks that crawl
 * along it, so a burning lane never reads as its (still) tell. With reducedFlashes they hold still. Pure.
 */
export function laneSeams(length: number, clock: number, reducedFlashes: boolean, out: number[] = []): number[] {
  out.length = 0;
  const off = reducedFlashes ? SEAM_PITCH_U / 2 : (clock * SEAM_SPEED) % SEAM_PITCH_U;
  for (let d = off; d < length; d += SEAM_PITCH_U) out.push(d);
  return out;
}

/** The four corners of a lane (world frame), `from` side first, between `a` and `b` (0..1 of its length). Pure. */
export function laneQuad(s: Extract<FieldShape, { kind: 'lane' }>, a = 0, b = 1, widthScale = 1, out: number[] = []): number[] {
  const nx = -s.dir.y, ny = s.dir.x, h = (s.width * widthScale) / 2;
  const x0 = s.from.x + s.dir.x * s.length * a, y0 = s.from.y + s.dir.y * s.length * a;
  const x1 = s.from.x + s.dir.x * s.length * b, y1 = s.from.y + s.dir.y * s.length * b;
  out.length = 0;
  out.push(x0 + nx * h, y0 + ny * h, x1 + nx * h, y1 + ny * h, x1 - nx * h, y1 - ny * h, x0 - nx * h, y0 - ny * h);
  return out;
}

/** Width (u) of each hatched edge band and the stripe pitch along the lane. */
export const HATCH_BAND_U = 0.24;
export const HATCH_PITCH_U = 0.36;

/**
 * Hatched edges: slanted stripes (parallelograms, world frame) in a band of HATCH_BAND_U along both long edges of the
 * lane, every HATCH_PITCH_U, shifted by `phase` (u). Each stripe is 8 numbers (4 corners). Pure; clipped to the lane's
 * length, so every corner lies inside the lane.
 */
export function hatchStripes(s: Extract<FieldShape, { kind: 'lane' }>, phase: number, out: number[][] = []): number[][] {
  out.length = 0;
  const nx = -s.dir.y, ny = s.dir.x, h = s.width / 2;
  const band = Math.min(HATCH_BAND_U, h * 0.5);
  const w = HATCH_PITCH_U * 0.5, slant = band * 0.8;
  const off = ((phase % HATCH_PITCH_U) + HATCH_PITCH_U) % HATCH_PITCH_U;
  for (const side of [1, -1]) {
    const outer = h * side, inner = (h - band) * side;
    for (let d = -HATCH_PITCH_U + off; d < s.length; d += HATCH_PITCH_U) {
      // Stripe from along-distance d (outer edge) slanting to d + slant (inner edge), w wide.
      const a0 = Math.max(0, d), a1 = Math.min(s.length, d + w);
      const b0 = Math.max(0, d + slant), b1 = Math.min(s.length, d + w + slant);
      if (a1 <= a0 || b1 <= b0) continue;
      const P = (along: number, across: number): [number, number] => [s.from.x + s.dir.x * along + nx * across, s.from.y + s.dir.y * along + ny * across];
      out.push([...P(a0, outer), ...P(a1, outer), ...P(b1, inner), ...P(b0, inner)]);
    }
  }
  return out;
}

/**
 * True when `t` is B's ground tell for the ember lane `f`: a 'line' telegraph of the lane's owner whose centre line lies
 * along the lane (both ends within 0.6 u of it, parallel within 10°, width within 0.6 u). The field layer draws that
 * tell in the lane's danger look; the generic telegraph layer skips it (it would draw the warm tell hue). Pure.
 */
export function isLaneTell(t: Telegraph, f: FieldView): boolean {
  if (f.kind !== 'emberLane' || f.shape.kind !== 'lane' || t.shape !== 'line') return false;
  if (f.ownerId !== null && t.ownerId !== f.ownerId) return false;
  const s = f.shape;
  const len = t.length ?? t.radius;
  const dx = Math.cos(t.dir), dy = Math.sin(t.dir);
  const par = Math.abs(dx * s.dir.x + dy * s.dir.y);
  if (par < Math.cos((10 * Math.PI) / 180)) return false;
  if (Math.abs((t.width ?? 1) - s.width) > 0.6) return false;
  const near = (x: number, y: number): boolean => {
    const px = x - s.from.x, py = y - s.from.y;
    const along = px * s.dir.x + py * s.dir.y;
    const across = Math.abs(px * -s.dir.y + py * s.dir.x);
    return along >= -0.6 && along <= s.length + 0.6 && across <= 0.6;
  };
  return near(t.pos.x, t.pos.y) && near(t.pos.x + dx * len, t.pos.y + dy * len);
}

/** Ids of the telegraphs that are ember-lane tells of a pending or live lane (written into `out`). Pure. */
export function laneTellIds(telegraphs: readonly Telegraph[], fields: readonly FieldView[], t: number, out: Set<number>): Set<number> {
  out.clear();
  if (fields.length === 0 || telegraphs.length === 0) return out;
  for (const f of fields) {
    if (f.kind !== 'emberLane' || t >= f.until) continue;
    for (const tg of telegraphs) if (!out.has(tg.id) && isLaneTell(tg, f)) out.add(tg.id);
  }
  return out;
}

/** A deterministic jagged centre line for a rift (world frame): `n` + 1 points from the lane's start to its end. Pure. */
export function riftPath(s: Extract<FieldShape, { kind: 'lane' }>, seed: number, out: number[] = []): number[] {
  out.length = 0;
  const n = Math.max(3, Math.round(s.length / 0.45));
  const nx = -s.dir.y, ny = s.dir.x;
  const amp = Math.min(0.32, s.width * 0.3);
  let h = (seed * 2654435761) >>> 0;
  for (let i = 0; i <= n; i++) {
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    const j = i === 0 || i === n ? 0 : ((h & 1023) / 1023 - 0.5) * 2 * amp;
    const along = (s.length * i) / n;
    out.push(s.from.x + s.dir.x * along + nx * j, s.from.y + s.dir.y * along + ny * j);
  }
  return out;
}

/**
 * The void mote's look: pending fades in with its tell progress `p`; live it is full and its pull ring (radius ×
 * `ringK`) tightens from the shape's radius toward the orb as the live time `remaining` (1 → 0) runs out. Pure.
 */
export function moteLook(stage: FieldStage, alpha: number, p: number, remaining: number): { orbA: number; ringA: number; ringK: number } {
  if (stage === 'gone') return { orbA: 0, ringA: 0, ringK: 1 };
  if (stage === 'pending') return { orbA: 0.5 * p, ringA: 0.2 * p, ringK: 1 };
  const a = Math.max(0, Math.min(1, alpha));
  const r = Math.max(0, Math.min(1, remaining));
  return { orbA: a, ringA: 0.45 * a, ringK: 0.25 + 0.75 * r };
}
