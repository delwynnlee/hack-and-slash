/**
 * Haptics — tactile feedback for control presses, hits taken, heavy blows and UI (FxConsumer).
 *
 * Two paths with different guarantees:
 *
 *  1. press(kind) — on-screen control touch-down (attack / ability / dodge / potion; pause on release).
 *     The shell calls it SYNCHRONOUSLY from the input layer's pointerdown handler (TouchController →
 *     InputManager.onButton → Game → press), so the haptic is produced inside the user gesture. That is
 *     the only context in which iOS Safari reliably plays the switch-haptic (see haptics/drivers.ts),
 *     and the Vibration API also requires user activation. Presses have their own budget (they never
 *     compete with combat events) and always use single-pulse patterns: a multi-pulse pattern's later
 *     taps run from a timer, i.e. outside the gesture, and would be lost on iOS.
 *     Do not defer this path (no rAF, promise or timer between the touch and press()).
 *
 *  2. handleFx() — `{ type: 'haptic' }` FxEvents from the simulation, plus a medium pulse when a
 *     Riposte arms (`{ type: 'riposte', phase: 'ready' }`), and M2 loot (SPEC §7.7): a Rare drop light, a
 *     veiled (Legendary / Mythic) drop medium, a walk-over reveal medium (a tap reveal already fired its haptic
 *     inside the touch-down through press('loot')), a level-up medium — one pattern per drained frame: the
 *     strongest — played from the frame loop, i.e. OUTSIDE any gesture: BEST-EFFORT. Android
 *     (Vibration API, after the first activation) plays them; iOS may drop any or all of them. Never
 *     carry gameplay information only in haptics.
 *
 * Output goes through the best available driver: the Vibration API where it exists, the hidden-switch
 * technique on iOS Safari 18+, otherwise nothing. iOS haptics through the web are BEST-EFFORT in
 * general: undocumented WebKit behaviour, one fixed strength, silent with System Haptics off or in Low
 * Power Mode, and liable to change in any iOS update.
 *
 * Event pulses are capped at 12 per second (heavy costs two; when only one is left it degrades to
 * medium); presses at PRESS_MAX_PER_SECOND. Everything is off while `settings.haptics` is false.
 */
import type { FxConsumer, Settings } from '../app/contracts';
import type { FxEvent } from '../sim/types';
import { detectHapticDriver, type HapticDriver } from './haptics/drivers';
import { HAPTIC_PATTERNS, MAX_PULSES_PER_SECOND, strongerPattern, type HapticPattern } from './haptics/patterns';
import { RateLimiter } from './policy/rateLimiter';

export type { HapticPattern } from './haptics/patterns';

/**
 * On-screen control kinds (mirrors input/types ButtonKind; audio does not depend on input). M2: 'bag' (the bag
 * control, a UI click) and 'loot' (the reveal of a veiled item: ONE best-effort tap fired inside the touch-down,
 * never a timer-driven second pulse, SPEC §7.7).
 */
export type PressKind = 'attack' | 'ability' | 'dodge' | 'potion' | 'pause' | 'bag' | 'loot';

/** Haptic of a perfect dodge arming a Riposte (D2). */
export const RIPOSTE_HAPTIC: HapticPattern = 'medium';

/** M2 loot haptics (SPEC §7.7; best effort, never the only carrier of the information). */
export const LOOT_HAPTICS = { rareDrop: 'light', veiledDrop: 'medium', walkReveal: 'medium', levelUp: 'medium' } as const satisfies Record<string, HapticPattern>;

/** Press haptics per second (two thumbs mashing stay well below this). */
export const PRESS_MAX_PER_SECOND = 16;

/** Single-pulse pattern per control (iOS plays every one as the same system tick). */
const PRESS_PATTERN: Readonly<Record<PressKind, HapticPattern>> = {
  attack: 'light', ability: 'medium', dodge: 'medium', potion: 'light', pause: 'light',
  // M2: single-pulse patterns only (see press()).
  bag: 'light', loot: 'heavy',
};

const defaultNow = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class Haptics implements FxConsumer {
  private enabled: boolean;
  private readonly limiter = new RateLimiter(MAX_PULSES_PER_SECOND, 1000);
  private readonly pressLimiter = new RateLimiter(PRESS_MAX_PER_SECOND, 1000);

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
      else if (e.type === 'riposte' && e.phase === 'ready') best = strongerPattern(best, RIPOSTE_HAPTIC);
      else if (e.type === 'loot') {
        if (e.phase === 'drop') {
          if (e.veiled || e.rarity === 'legendary' || e.rarity === 'mythic' || e.rarity === 'set') best = strongerPattern(best, LOOT_HAPTICS.veiledDrop);
          else if (e.rarity === 'rare') best = strongerPattern(best, LOOT_HAPTICS.rareDrop);
        } else if (e.phase === 'reveal' && e.method !== 'tap') best = strongerPattern(best, LOOT_HAPTICS.walkReveal);
      } else if (e.type === 'level') best = strongerPattern(best, LOOT_HAPTICS.levelUp);
    }
    if (best) this.trigger(best);
  }

  /**
   * Gesture-bound haptic for an on-screen control. Call synchronously from the pointer / touch event
   * handler of the press (see the class comment); returns true if a pulse was sent to the driver.
   */
  press(kind: PressKind): boolean {
    if (!this.enabled || this.driver.kind === 'none') return false;
    if (!this.pressLimiter.tryAcquire(this.now(), 1)) return false;
    this.driver.play(PRESS_PATTERN[kind], true);
    return true;
  }

  light(): void { this.trigger('light'); }
  medium(): void { this.trigger('medium'); }
  heavy(): void { this.trigger('heavy'); }

  applySettings(s: Settings): void {
    this.enabled = s.haptics;
    if (!this.enabled) { this.limiter.reset(); this.pressLimiter.reset(); }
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
