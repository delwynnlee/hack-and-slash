/**
 * Spatial focus navigation math (pure; unit-tested in tests/ui-nav.test.ts).
 *
 * Given the focused element's box and the boxes of every other focusable element, pick the best
 * candidate in a direction: it must lie ahead along the axis; candidates whose extent overlaps the
 * current one across the axis (same row / column) are strongly preferred; ties go to the nearest.
 */
export interface Box { x: number; y: number; w: number; h: number }
export type NavDir = 'up' | 'down' | 'left' | 'right';

const CROSS_WEIGHT = 2.2;
const OVERLAP_WEIGHT = 0.15;

function overlap(a0: number, a1: number, b0: number, b1: number): boolean {
  return Math.min(a1, b1) - Math.max(a0, b0) > 1;
}

/** Index of the best candidate in `dir`, or -1 when nothing lies that way. */
export function pickInDirection(from: Box, candidates: readonly Box[], dir: NavDir): number {
  const fcx = from.x + from.w / 2;
  const fcy = from.y + from.h / 2;
  const horizontal = dir === 'left' || dir === 'right';
  let best = -1;
  let bestScore = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const ccx = c.x + c.w / 2;
    const ccy = c.y + c.h / 2;
    // Distance along the axis, measured edge to edge so wide neighbours are not penalised.
    let along: number;
    if (dir === 'right') along = c.x - (from.x + from.w);
    else if (dir === 'left') along = from.x - (c.x + c.w);
    else if (dir === 'down') along = c.y - (from.y + from.h);
    else along = from.y - (c.y + c.h);
    const centreAhead = dir === 'right' ? ccx > fcx + 1 : dir === 'left' ? ccx < fcx - 1 : dir === 'down' ? ccy > fcy + 1 : ccy < fcy - 1;
    if (!centreAhead || along < -Math.min(from.w, from.h, c.w, c.h) / 2) continue;
    const aligned = horizontal ? overlap(from.y, from.y + from.h, c.y, c.y + c.h) : overlap(from.x, from.x + from.w, c.x, c.x + c.w);
    const cross = horizontal ? Math.abs(ccy - fcy) : Math.abs(ccx - fcx);
    const score = Math.max(0, along) + cross * (aligned ? OVERLAP_WEIGHT : CROSS_WEIGHT) + (aligned ? 0 : 40);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}
