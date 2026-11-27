/**
 * Variation selection and per-play jitter (pure).
 *
 * Frequently repeated sounds are baked in several variations; picking never repeats the previous one
 * back-to-back (the "machine-gun" effect), and each play adds a little pitch and volume jitter.
 */

/**
 * Pick a variation in [0, count) that differs from `last` whenever count > 1.
 * @param r01 uniform random number in [0, 1)
 */
export function pickVariation(count: number, last: number, r01: number): number {
  if (count <= 1) return 0;
  const r = r01 >= 1 ? 0.999999 : r01 < 0 ? 0 : r01;
  if (last < 0 || last >= count) return Math.floor(r * count);
  const i = Math.floor(r * (count - 1));
  return i >= last ? i + 1 : i;
}

/** Symmetric jitter: maps r01 ∈ [0, 1) to [−amount, amount). */
export function jitter(amount: number, r01: number): number {
  return (r01 * 2 - 1) * amount;
}
