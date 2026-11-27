/**
 * Model of a bar with a lagging damage trail (pure; unit-tested in tests/ui-hud.test.ts).
 *
 * `value` follows the target immediately. On damage the `trail` holds at the old value for HOLD
 * seconds, then drains toward `value` (exponential, with a minimum speed so small chips finish
 * quickly). Each new hit restarts the hold, so rapid hits accumulate into one readable chunk. Heals
 * move `value` up at once; the trail is never below `value`.
 */
const HOLD = 0.45;
const RATE = 5.5;
const MIN_SPEED = 0.18;
const EPS = 1e-4;

export class LaggingBar {
  value = 1;
  trail = 1;
  private hold = 0;

  /** Jump to `v` with no trail (new target, new run). */
  reset(v: number): void {
    const c = clamp01(v);
    this.value = c;
    this.trail = c;
    this.hold = 0;
  }

  update(target: number, dt: number): void {
    const t = clamp01(target);
    if (t < this.value - EPS) this.hold = HOLD;
    this.value = t;
    if (this.trail <= t) {
      this.trail = t;
      this.hold = 0;
      return;
    }
    if (this.hold > 0) {
      this.hold = Math.max(0, this.hold - dt);
      return;
    }
    const gap = this.trail - t;
    const step = Math.max(MIN_SPEED * dt, gap * (1 - Math.exp(-RATE * dt)));
    this.trail = gap - step <= EPS ? t : this.trail - step;
  }

  /** Width of the visible trail segment (0 when settled). */
  get gap(): number { return this.trail - this.value; }
}

function clamp01(v: number): number {
  return v > 0 ? (v < 1 ? v : 1) : 0;
}
