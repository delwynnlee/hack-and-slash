/**
 * Haptics — tactile feedback for hits taken, heavy blows and UI (FxConsumer).
 *
 * Reacts to `{ type: 'haptic' }` FxEvents (one pattern per drained frame: the strongest), and exposes
 * light()/medium()/heavy() plus a bound `click` for on-screen controls (`input.onButton = haptics.click`).
 * Output goes through the best available driver (see haptics/drivers.ts): the Vibration API where it
 * exists, the hidden-switch technique on iOS Safari 18+, otherwise nothing.
 *
 * iOS haptics through the web are BEST-EFFORT: they depend on undocumented WebKit behaviour, have a
 * single fixed strength, may require a recent user gesture and can stop working in any iOS update.
 *
 * Pulses are capped at 12 per second (heavy costs two; when only one is left it degrades to medium)
 * and everything is off while `settings.haptics` is false.
 */
import type { FxConsumer, Settings } from '../app/contracts';
import type { FxEvent } from '../sim/types';
import { detectHapticDriver, type HapticDriver } from './haptics/drivers';
import { HAPTIC_PATTERNS, MAX_PULSES_PER_SECOND, strongerPattern, type HapticPattern } from './haptics/patterns';
import { RateLimiter } from './policy/rateLimiter';

export type { HapticPattern } from './haptics/patterns';

const defaultNow = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class Haptics implements FxConsumer {
  private enabled: boolean;
  private readonly limiter = new RateLimiter(MAX_PULSES_PER_SECOND, 1000);

  /** Light tick for on-screen controls; bound, so it can be passed around as a callback. */
  readonly click = (): void => { this.trigger('light'); };

  /**
   * @param driver output driver (default: feature-detected for this browser)
   * @param now millisecond clock (default: performance.now)
   */
  constructor(
    settings: Settings,
    private readonly driver: HapticDriver = detectHapticDriver(),
    private readonly now: () => number = defaultNow,
  ) {
    this.enabled = settings.haptics;
  }

  /** Whether this device has any haptic output path at all. */
  get supported(): boolean { return this.driver.kind !== 'none'; }

  /** Which output path is in use ('vibrate', 'ios-switch' or 'none'). */
  get driverKind(): HapticDriver['kind'] { return this.driver.kind; }

  handleFx(events: readonly FxEvent[]): void {
    if (!this.enabled || events.length === 0) return;
    let best: HapticPattern | null = null;
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type === 'haptic') best = strongerPattern(best, e.pattern);
    }
    if (best) this.trigger(best);
  }

  light(): void { this.trigger('light'); }
  medium(): void { this.trigger('medium'); }
  heavy(): void { this.trigger('heavy'); }

  applySettings(s: Settings): void {
    this.enabled = s.haptics;
    if (!this.enabled) this.limiter.reset();
  }

  dispose(): void {
    this.enabled = false;
    this.driver.dispose();
  }

  private trigger(pattern: HapticPattern): void {
    if (!this.enabled || this.driver.kind === 'none') return;
    const t = this.now();
    const cost = HAPTIC_PATTERNS[pattern].pulses;
    if (this.limiter.tryAcquire(t, cost)) {
      this.driver.play(pattern);
    } else if (cost > 1 && this.limiter.tryAcquire(t, 1)) {
      this.driver.play('medium');
    }
  }
}
