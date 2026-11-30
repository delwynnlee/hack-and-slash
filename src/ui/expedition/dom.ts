/**
 * Small DOM helpers shared by the Inc 2 thumb-column screens (Chapel, Forge, stairs, floor map): px placement from the
 * pure layouts, the safe-area probe, tap metrics (report v3, SPEC §9: a pointer-down on a control is a `tap` with its
 * `data-m` id; one inside the thumb column that hits no control is a dead tap; the far side is never counted), and an
 * armed two-press for buttons whose label has several parts (the `widgets/armed.ts` one rewrites textContent).
 */
import type { Insets, Rect } from './layout';
import type { ScreenId, UiMetric } from '../types';
import { contains } from '../items/layout';
import { ARM_MS, armClock, inArmGuard } from '../widgets/armed';

export function place(el: HTMLElement, r: Rect): void {
  el.style.left = `${r.x}px`;
  el.style.top = `${r.y}px`;
  el.style.width = `${r.w}px`;
  el.style.height = `${r.h}px`;
}

/** The resolved safe-area insets from a probe element padded with `var(--hc-safe-*)`. */
export function readSafe(win: Window | null, probe: HTMLElement): Insets {
  const cs = win?.getComputedStyle?.(probe);
  const px = (v: string | undefined): number => (v ? parseFloat(v) || 0 : 0);
  return { top: px(cs?.paddingTop), right: px(cs?.paddingRight), bottom: px(cs?.paddingBottom), left: px(cs?.paddingLeft) };
}

export const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Report v3 tap metrics for a screen root (see module doc). Returns the listener to remove. */
export function tapMetrics(root: HTMLElement, screen: ScreenId, thumb: () => Rect | null, metric: (ev: UiMetric) => void): (e: PointerEvent) => void {
  const on = (e: PointerEvent): void => {
    const target = e.target as Element | null;
    const ctl = target?.closest?.('[data-m]') as HTMLElement | null;
    const at = nowMs();
    if (ctl && root.contains(ctl)) {
      const id = ctl.dataset.m ?? 'control';
      metric({ kind: 'tap', screen, target: (ctl as HTMLButtonElement).disabled ? `${id}:disabled` : id, at });
      return;
    }
    const t = thumb();
    if (t && contains(t, e.clientX, e.clientY)) metric({ kind: 'tap', screen, target: null, at });
  };
  root.addEventListener('pointerdown', on);
  return on;
}

/**
 * A two-press confirmation that keeps the button's children: the first press (while `needed()`) arms it and calls
 * `onArm(true)`; a second press within 3 s confirms; blur or the timer disarms (`onArm(false)`). When `needed()` is
 * false a single press confirms. A press while armed less than `ARM_GUARD_MS` (400 ms, `widgets/armed.ts`) after arming
 * does nothing and the button stays armed, so a quick double tap cannot confirm before the armed label was read (QA Q19).
 */
export class ArmedPress {
  private armed = false;
  private armedAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly btn: HTMLButtonElement, private readonly needed: () => boolean, private readonly onArm: (on: boolean) => void, private readonly confirm: () => void) {
    btn.addEventListener('click', () => this.press());
    btn.addEventListener('blur', () => this.disarm());
  }

  get isArmed(): boolean { return this.armed; }

  press(): void {
    if (!this.needed()) { this.disarm(); this.confirm(); return; }
    if (!this.armed) {
      this.armed = true;
      this.armedAt = armClock();
      this.btn.classList.add('hc-btn--armed');
      this.onArm(true);
      this.timer = setTimeout(() => this.disarm(), ARM_MS);
      return;
    }
    if (inArmGuard(this.armedAt)) return; // the second click of a double tap: stay armed
    this.disarm();
    this.confirm();
  }

  disarm(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (!this.armed) return;
    this.armed = false;
    this.btn.classList.remove('hc-btn--armed');
    this.onArm(false);
  }
}
