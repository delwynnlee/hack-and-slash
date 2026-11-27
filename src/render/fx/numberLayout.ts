/**
 * Floating-number text and layout rules (pure; unit-tested in tests/render-numbers.test.ts).
 *
 * - Amounts are shown as integers: rounded, and anything above 0 but below 1 shows "1" so a landed
 *   hit never reads "0". Words ("Evaded", "Blocked", "Stunned") pass through.
 * - Stacking: numbers are placed newest first at their natural spot; each older number that would
 *   overlap one already placed is lifted just above it, so a burst reads as a column, not a smear.
 */

/** Parse a numeric damage text ("12", "5.4", "1,204"); null for words. */
export function parseAmount(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** Integer display of an amount (> 0 and < 1 → "1"). */
export function formatAmount(v: number): string {
  if (!(v > 0)) return '0';
  return String(Math.max(1, Math.round(v)));
}

/** Text to show for a floating text event. */
export function displayText(text: string): string {
  const v = parseAmount(text);
  return v === null ? text : formatAmount(v);
}

export interface StackItem {
  /** Horizontal centre (points). */
  cx: number;
  /** Bottom edge before lifting (points). */
  bottom: number;
  w: number;
  h: number;
}

/** Horizontal gap (points) two numbers need to sit side by side without stacking. */
const GAP_X = 2;
/** Vertical gap kept between stacked numbers. */
const GAP_Y = 1;

/**
 * For items ordered newest first, the upward lift (points, ≥ 0) each needs so no two overlap.
 * Writes into `out` (length ≥ items.length) and returns it.
 */
export function stackLifts(items: readonly StackItem[], out: number[]): number[] {
  const n = items.length;
  for (let i = 0; i < n; i++) {
    const it = items[i];
    let bottom = it.bottom;
    // Repeatedly move above any placed item it overlaps (placed items never move again).
    for (let guard = 0; guard < n; guard++) {
      let moved = false;
      for (let j = 0; j < i; j++) {
        const p = items[j];
        const pb = p.bottom - out[j];
        const pt = pb - p.h;
        if (Math.abs(it.cx - p.cx) >= (it.w + p.w) * 0.5 + GAP_X) continue;
        const top = bottom - it.h;
        if (top < pb && bottom > pt) {
          bottom = pt - GAP_Y;
          moved = true;
        }
      }
      if (!moved) break;
    }
    out[i] = it.bottom - bottom;
  }
  return out;
}

/** Points the Revenant's own damage numbers start left of their anchor (enemy numbers lean right). */
export const PLAYER_NUMBER_SHIFT = 14;

/**
 * Sideways start offset and drift (points) of a new number: damage taken by the Revenant starts left
 * of his head and drifts left, every other number scatters around its anchor leaning slightly right,
 * so an exchange's outgoing and incoming numbers do not touch (critic round 2). `jitter` ∈ [0, 1).
 */
export function numberSide(playerDamage: boolean, jitter: number, out: { ox: number; drift: number }): { ox: number; drift: number } {
  if (playerDamage) {
    out.ox = -PLAYER_NUMBER_SHIFT + (jitter - 0.5) * 6;
    out.drift = -8 + (jitter - 0.5) * 6;
  } else {
    out.ox = 3 + (jitter - 0.5) * 14;
    out.drift = 2 + (jitter - 0.5) * 16;
  }
  return out;
}
