/**
 * Haptic output drivers, chosen by feature detection:
 *
 *  1. VibrateDriver — `navigator.vibrate` (Android Chrome/Firefox and other supporting browsers).
 *  2. IosSwitchDriver — iOS / iPadOS Safari 18+, which has no Vibration API. Activating an
 *     `<input type="checkbox" switch>` plays the system "selection" haptic, so a hidden switch inside a
 *     hidden `<label>` is clicked programmatically to produce one tap (heavy = two taps).
 *     BEST-EFFORT ONLY: this relies on undocumented WebKit behaviour, gives one fixed tap strength,
 *     may only fire while handling (or shortly after) a user gesture, is silent when the system
 *     "System Haptics" setting is off or in Low Power Mode, and could change in any iOS update.
 *     Never rely on it for gameplay information. The reliable use is Haptics.press(), called
 *     synchronously from the touch-down handler; the second tap of 'heavy' runs from a timer and
 *     events from the frame loop run outside any gesture, so both may be dropped on iOS.
 *  3. NullDriver — nothing supported.
 *
 * The hidden switch never takes focus or affects layout: it lives in <head> with display:none,
 * tabIndex −1 and aria-hidden, its click events are stopped at the label, and focus is restored if a
 * browser moves it anyway.
 */
import { HAPTIC_PATTERNS, PULSE_GAP_MS, type HapticPattern } from './patterns';

export interface HapticDriver {
  readonly kind: 'vibrate' | 'ios-switch' | 'none';
  play(pattern: HapticPattern, singlePulse?: boolean): void;
  dispose(): void;
}

export class NullDriver implements HapticDriver {
  readonly kind = 'none' as const;
  play(): void { /* no haptics on this device */ }
  dispose(): void { /* nothing to release */ }
}

export class VibrateDriver implements HapticDriver {
  readonly kind = 'vibrate' as const;

  constructor(private readonly nav: Navigator) {}

  play(pattern: HapticPattern, singlePulse = false): void {
    try {
      const pulse = HAPTIC_PATTERNS[pattern].vibrate;
      this.nav.vibrate(singlePulse && Array.isArray(pulse) ? pulse[0] : pulse);
    } catch {
      // Blocked without user activation or by permissions policy: haptics are optional.
    }
  }

  dispose(): void {
    try { this.nav.vibrate(0); } catch { /* nothing to cancel */ }
  }
}

/** Most taps that may wait for their turn (heavy second pulses); extra ones are dropped. */
const MAX_PENDING = 2;

const stopPropagation = (e: Event): void => { e.stopPropagation(); };

export class IosSwitchDriver implements HapticDriver {
  readonly kind = 'ios-switch' as const;
  private label: HTMLLabelElement | null = null;
  private pending = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly doc: Document) {}

  play(pattern: HapticPattern, singlePulse = false): void {
    this.tick();
    if (singlePulse) return;
    const extra = HAPTIC_PATTERNS[pattern].pulses - 1;
    if (extra > 0) {
      this.pending = Math.min(MAX_PENDING, this.pending + extra);
      this.arm();
    }
  }

  dispose(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pending = 0;
    if (this.label) {
      this.label.removeEventListener('click', stopPropagation);
      this.label.remove();
      this.label = null;
    }
  }

  private arm(): void {
    if (this.timer === null && this.pending > 0) this.timer = setTimeout(this.onTimer, PULSE_GAP_MS);
  }

  private readonly onTimer = (): void => {
    this.timer = null;
    if (this.pending > 0) {
      this.pending--;
      this.tick();
    }
    this.arm();
  };

  private tick(): void {
    const label = this.ensureLabel();
    if (!label) return;
    const active = this.doc.activeElement;
    try {
      label.click();
    } catch {
      return;
    }
    if (active && active !== this.doc.activeElement && typeof (active as HTMLElement).focus === 'function') {
      (active as HTMLElement).focus({ preventScroll: true });
    }
  }

  private ensureLabel(): HTMLLabelElement | null {
    if (this.label) return this.label;
    const parent = this.doc.head ?? this.doc.documentElement;
    if (!parent) return null;
    const label = this.doc.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.display = 'none';
    const input = this.doc.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    label.addEventListener('click', stopPropagation);
    parent.appendChild(label);
    this.label = label;
    return label;
  }
}

/** iPhone / iPod, or iPadOS (which reports itself as a touch-capable Mac). */
export function isAppleTouchDevice(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & { platform?: string }): boolean {
  if (/iPhone|iPad|iPod/.test(nav.userAgent)) return true;
  return nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1;
}

/** WebKit 17.4+ exposes the `switch` attribute as a property of checkbox inputs. */
export function supportsSwitchControl(doc: Document): boolean {
  try {
    const input = doc.createElement('input');
    input.type = 'checkbox';
    return 'switch' in input;
  } catch {
    return false;
  }
}

/** Pick the best available driver for this browser. */
export function detectHapticDriver(): HapticDriver {
  if (typeof navigator === 'undefined' || typeof document === 'undefined') return new NullDriver();
  if (typeof navigator.vibrate === 'function') return new VibrateDriver(navigator);
  if (isAppleTouchDevice(navigator) && supportsSwitchControl(document)) return new IosSwitchDriver(document);
  return new NullDriver();
}
