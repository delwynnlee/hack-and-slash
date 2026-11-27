/**
 * Look of an enemy telegraph at wind-up progress p (pure; unit-tested in tests/render-telegraph.test.ts).
 * Normal attacks: ember orange, single rim. Heavy attacks: blood crimson, thicker double rim, outer
 * halo and a pulse that quickens toward impact. Everything brightens as the wind-up completes and the
 * last 10 % flashes.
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
}

const NORMAL_EDGE = 0xffc27a;
const HEAVY_EDGE = 0xff8a70;

export function telegraphLook(heavy: boolean, team: Team, p: number, clock: number): TelegraphLook {
  const color = team === 'player' ? COL.bone : heavy ? COL.telegraphHeavy : COL.telegraph;
  const pulse = heavy ? 0.78 + 0.22 * Math.sin(clock * (7 + p * 18)) : 1;
  const flash = p > 0.9 ? (p - 0.9) / 0.1 : 0;
  return {
    color,
    edge: heavy ? HEAVY_EDGE : NORMAL_EDGE,
    baseA: heavy ? 0.2 : 0.17,
    fillA: (heavy ? 0.22 : 0.24) + p * (heavy ? 0.14 : 0.16),
    rimA: Math.min(1, 0.9 * pulse + 0.1 * p),
    rimW: heavy ? 3.2 : 2.2,
    double: heavy,
    halo: heavy ? 0.22 * pulse : 0,
    flash,
    glowA: (heavy ? 0.32 : 0.3) + 0.2 * p + 0.18 * flash,
  };
}

