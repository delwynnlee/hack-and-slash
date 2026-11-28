/**
 * Stepper: [−] value [+] with 44 pt buttons (no drag, no long-press), for small integer settings such as the
 * loot filter's item-level thresholds (SPEC §7.12). Reports every change at once (`onChange`), clamped to
 * [min, max] in `step`s.
 */
import { button, h } from '../dom';

export interface StepperOptions {
  min: number;
  max: number;
  step: number;
  labelledBy: string;
  format: (v: number) => string;
  onChange: (v: number) => void;
}

export class Stepper {
  readonly el: HTMLElement;
  private readonly minus: HTMLButtonElement;
  private readonly plus: HTMLButtonElement;
  private readonly out: HTMLElement;
  private value = 0;

  constructor(private readonly o: StepperOptions) {
    this.minus = button('hc-btn hc-stepper__btn', '−', () => this.nudge(-1), { 'aria-label': 'Decrease' });
    this.plus = button('hc-btn hc-stepper__btn', '+', () => this.nudge(1), { 'aria-label': 'Increase' });
    this.out = h('output', { class: 'hc-stepper__value', 'aria-live': 'polite' });
    this.el = h('div', { class: 'hc-stepper', role: 'group', 'aria-labelledby': o.labelledBy }, [this.minus, this.out, this.plus]);
  }

  get current(): number { return this.value; }

  /** Show `v` (no callback). */
  set(v: number): void {
    this.value = this.clamp(v);
    this.out.textContent = this.o.format(this.value);
    this.minus.disabled = this.value <= this.o.min;
    this.plus.disabled = this.value >= this.o.max;
  }

  /** Set and report (e.g. "Set to my level − 3"). */
  commit(v: number): void {
    const next = this.clamp(v);
    this.set(next);
    this.o.onChange(next);
  }

  private nudge(dir: 1 | -1): void {
    this.commit(this.value + dir * this.o.step);
  }

  private clamp(v: number): number {
    const s = this.o.step > 0 ? this.o.step : 1;
    const q = Math.round((Number.isFinite(v) ? v : this.o.min) / s) * s;
    return Math.max(this.o.min, Math.min(this.o.max, q));
  }
}
