/**
 * Haptic patterns shared by every driver.
 *
 *  - `vibrate`: Vibration API pattern (ms on / off / on…) for Android and other supporting browsers.
 *  - `pulses`: discrete taps for drivers that can only fire one fixed system tick (iOS switch
 *    technique); heavy is two taps `gapMs` apart. Pulses are also the rate limiter's cost.
 */
export type HapticPattern = 'light' | 'medium' | 'heavy';

export interface HapticSpec {
  vibrate: number | number[];
  pulses: number;
}

export const HAPTIC_PATTERNS: Readonly<Record<HapticPattern, HapticSpec>> = {
  light: { vibrate: 8, pulses: 1 },
  medium: { vibrate: 18, pulses: 1 },
  heavy: { vibrate: [28, 45, 28], pulses: 2 },
};

/** Gap between the taps of a multi-pulse pattern (ms). */
export const PULSE_GAP_MS = 90;

/** Global cap on haptic pulses per second. */
export const MAX_PULSES_PER_SECOND = 12;

const STRENGTH: Readonly<Record<HapticPattern, number>> = { light: 1, medium: 2, heavy: 3 };

/** The stronger of two patterns (null-safe). */
export function strongerPattern(a: HapticPattern | null, b: HapticPattern): HapticPattern {
  return a === null || STRENGTH[b] > STRENGTH[a] ? b : a;
}
