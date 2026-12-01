/**
 * The reveal ceremony of a veiled Legendary / Mythic (SPEC §7.7 "Reveal ceremony (1.2 s)"). Owner: stream D. Pure.
 *
 * FxEvent 'loot' 'reveal' arrives on the step the item is taken (its ground view goes with it), so LootLayer plays the
 * ceremony in its place: the beam collapses into the ground (0 → REVEAL_COLLAPSE_SEC, the "Veiled relic" label fading
 * with it) → a bloom of REVEAL_BLOOM_U radius for REVEAL_BLOOM_SEC (`reducedFlashes` caps its opacity) → the label unveils
 * the item's real name in its rarity colour (to REVEAL_SEC, rising a little and fading out under E's banner, which
 * carries the name for 2 s). No hit-stop, no shake; the sim never waits.
 */

export const REVEAL_SEC = 1.2;
export const REVEAL_COLLAPSE_SEC = 0.25;
export const REVEAL_BLOOM_SEC = 0.4;
/** Bloom radius (world units) at its widest. */
export const REVEAL_BLOOM_U = 4;
/** Bloom peak opacity, normal and with reducedFlashes (capped, never a full-screen flash). */
export const REVEAL_BLOOM_A = 0.7;
export const REVEAL_BLOOM_A_REDUCED = 0.22;
/** The unveiled label: fade-in and fade-out seconds and its rise (points). */
const LABEL_IN = 0.15, LABEL_OUT = 0.2, LABEL_RISE_PT = 8;

export interface RevealLook {
  /** Beam height and width factors (1 = the veiled beam). */
  beamK: number;
  beamW: number;
  /** Bloom radius (u) and opacity. */
  bloomR: number;
  bloomA: number;
  /** "Veiled relic" label opacity (fading with the collapse). */
  veiledA: number;
  /** Unveiled-name label opacity and rise (points). */
  labelA: number;
  labelRise: number;
  done: boolean;
}

const easeOut = (x: number): number => 1 - (1 - x) * (1 - x);
const easeIn = (x: number): number => x * x;

/** The ceremony `t` seconds after the reveal event. Pure. */
export function revealLook(t: number, reducedFlashes: boolean): RevealLook {
  const out: RevealLook = { beamK: 0, beamW: 0, bloomR: 0, bloomA: 0, veiledA: 0, labelA: 0, labelRise: 0, done: t >= REVEAL_SEC };
  if (t < 0 || out.done) return out;
  if (t < REVEAL_COLLAPSE_SEC) {
    const u = easeIn(t / REVEAL_COLLAPSE_SEC);
    out.beamK = 1 - u;
    out.beamW = 1 - 0.65 * u;
    out.veiledA = 1 - t / REVEAL_COLLAPSE_SEC;
    return out;
  }
  const b = t - REVEAL_COLLAPSE_SEC;
  if (b < REVEAL_BLOOM_SEC) {
    const u = b / REVEAL_BLOOM_SEC;
    const peak = reducedFlashes ? REVEAL_BLOOM_A_REDUCED : REVEAL_BLOOM_A;
    out.bloomR = REVEAL_BLOOM_U * (0.3 + 0.7 * easeOut(u));
    out.bloomA = peak * (u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8);
    return out;
  }
  const l = t - REVEAL_COLLAPSE_SEC - REVEAL_BLOOM_SEC;
  const span = REVEAL_SEC - REVEAL_COLLAPSE_SEC - REVEAL_BLOOM_SEC;
  out.labelA = Math.min(1, l / LABEL_IN, (span - l) / LABEL_OUT);
  out.labelRise = LABEL_RISE_PT * easeOut(Math.min(1, l / span));
  return out;
}
