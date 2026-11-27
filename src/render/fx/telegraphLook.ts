/**
 * Look of an enemy telegraph at wind-up progress p (pure; unit-tested in tests/render-telegraph.test.ts).
 * Normal attacks: ember orange, single rim. Heavy attacks: blood crimson, thicker double rim, outer
 * halo and a pulse that quickens toward impact. Everything brightens as the wind-up completes and the
 * last 10 % flashes.
 *
 * Polish round 2 (creative direction D3): a normal telegraph must read from its very first frame —
 * its growing fill starts at NORMAL_FILL_START (40 %) of the shape, it gives one bright "half-way"
 * pulse at p = 0.5, and an edge pass (`edgeA`) is drawn above the bodies so the rim stays visible where
 * enemies and the Revenant stand on the decal. Heavy telegraphs keep their look (fill from 0, crimson
 * double rim, halo, quickening pulse) so the two stay distinct at a glance.
 */
import type { Team } from '../../sim/types';
import { COL } from '../art/palette';

/** Visual parameters of a telegraph at wind-up progress p (pure; unit-tested). */
export interface TelegraphLook {
  color: number;
  edge: number;
  baseA: number;
  fillA: number;
  rimA: number;
  /** Rim width in screen points. */
  rimW: number;
  double: boolean;
  halo: number;
  flash: number;
  glowA: number;
  /** 0..1 fraction of the shape the growing fill covers (centre → rim, owner → tip). */
  front: number;
  /** 0..1 strength of the half-way pulse (normal telegraphs; 0 for heavy). */
  pulse: number;
  /** Opacity of the thin edge pass drawn above bodies (additive). */
  edgeA: number;
}

const NORMAL_EDGE = 0xffc27a;
const HEAVY_EDGE = 0xff8a70;
/** Fraction of a normal telegraph that is already filled on its first frame. */
export const NORMAL_FILL_START = 0.4;
/** Progress of the half-way pulse and its half-width (in progress units). */
export const MID_PULSE_AT = 0.5;
const MID_PULSE_WIDTH = 0.07;

/** Fill-front fraction at wind-up progress p. */
export function fillFront(heavy: boolean, p: number): number {
  const q = Math.max(0, Math.min(1, p));
  return heavy ? q : NORMAL_FILL_START + (1 - NORMAL_FILL_START) * q;
}

/** 0..1 bump centred on the half-way mark (normal telegraphs only). */
export function midPulse(heavy: boolean, p: number): number {
  if (heavy) return 0;
  const d = (p - MID_PULSE_AT) / MID_PULSE_WIDTH;
  return Math.abs(d) >= 3 ? 0 : Math.exp(-d * d);
}

export function telegraphLook(heavy: boolean, team: Team, p: number, clock: number): TelegraphLook {
  const color = team === 'player' ? COL.bone : heavy ? COL.telegraphHeavy : COL.telegraph;
  const beat = heavy ? 0.78 + 0.22 * Math.sin(clock * (7 + p * 18)) : 1;
  const flash = p > 0.9 ? (p - 0.9) / 0.1 : 0;
  const pulse = midPulse(heavy, p);
  return {
    color,
    edge: heavy ? HEAVY_EDGE : NORMAL_EDGE,
    baseA: heavy ? 0.2 : 0.2,
    fillA: Math.min(1, (heavy ? 0.22 : 0.3) + p * (heavy ? 0.14 : 0.14) + 0.16 * pulse),
    rimA: Math.min(1, 0.9 * beat + 0.1 * p),
    rimW: (heavy ? 3.2 : 2.4) + 0.7 * pulse,
    double: heavy,
    halo: heavy ? 0.22 * beat : 0,
    flash,
    glowA: Math.min(1, (heavy ? 0.32 : 0.34) + 0.2 * p + 0.18 * flash + 0.14 * pulse),
    front: fillFront(heavy, p),
    pulse,
    edgeA: Math.min(1, heavy ? 0.42 + 0.18 * beat * p + 0.3 * flash : 0.4 + 0.2 * p + 0.3 * pulse + 0.3 * flash),
  };
}
