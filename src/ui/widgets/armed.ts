/**
 * Two-step confirmation for destructive buttons (restart run, quit, restore defaults): the first
 * press arms the button and changes its label; a second press within ARM_MS confirms. Leaving the
 * button (blur) or waiting disarms it. No modal dialog, so it stays fast on touch.
 *
 * A press while armed that comes less than ARM_GUARD_MS after arming does nothing (the button stays
 * armed): iOS delivers a quick double tap as two clicks ~90 ms apart under `touch-action: manipulation`,
 * and the armed label cannot have been read by then (QA Q19; SPEC §7.1 "no double-tap"). The same
 * guard applies to `expedition/dom.ts ArmedPress`.
 */
export const ARM_MS = 3000;
/** Minimum time from arming to a confirming press (ms). */
export const ARM_GUARD_MS = 400;

/** The clock the armed presses read (monotonic where available; faked by `vi.useFakeTimers()`). */
export const armClock = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** True while a press at `now` is still inside the double-tap guard of a button armed at `armedAt`. */
export function inArmGuard(armedAt: number, now: number = armClock()): boolean {
  return now - armedAt < ARM_GUARD_MS;
}

export interface ArmedButton {
  /** Return to the unarmed state (e.g. when the menu closes). */
  disarm(): void;
}

export function makeArmed(btn: HTMLButtonElement, label: string, armedLabel: string, onConfirm: () => void): ArmedButton {
  let armed = false;
  let armedAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const disarm = (): void => {
    armed = false;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    btn.textContent = label;
    btn.classList.remove('hc-btn--armed');
  };
  btn.textContent = label;
  btn.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      armedAt = armClock();
      btn.textContent = armedLabel;
      btn.classList.add('hc-btn--armed');
      timer = setTimeout(disarm, ARM_MS);
      return;
    }
    if (inArmGuard(armedAt)) return; // the second click of a double tap: stay armed
    disarm();
    onConfirm();
  });
  btn.addEventListener('blur', disarm);
  return { disarm };
}
