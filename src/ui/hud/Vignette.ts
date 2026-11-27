/**
 * Full-screen crimson edge effects: the low-life vignette (strength grows as life falls below 30 %,
 * with a slow heartbeat pulse unless flashes are reduced) and a brief edge flash on heavy hits.
 * Both animate opacity only. Outer element opacity = strength; the inner layer carries the pulse.
 */
import { ClassSlot, StyleNumberSlot } from './slots';

const LOW_LIFE = 0.3;
/** Minimum time between hurt flashes (seconds). */
const HURT_COOLDOWN = 0.3;

export class Vignette {
  readonly el: HTMLElement;
  private readonly hurt: HTMLElement;
  private readonly strength: StyleNumberSlot;
  private readonly pulsing: ClassSlot;
  private reducedFlashes = false;
  private lastHurt = -Infinity;

  constructor(doc: Document) {
    const el = doc.createElement('div');
    el.className = 'hc-fx';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<div class="hc-vignette"><div class="hc-vignette__pulse"></div></div><div class="hc-hurt"></div>';
    this.el = el;
    const vignette = el.querySelector('.hc-vignette') as HTMLElement;
    this.hurt = el.querySelector('.hc-hurt') as HTMLElement;
    this.strength = new StyleNumberSlot(vignette, 'opacity', 0.05);
    this.pulsing = new ClassSlot(vignette, 'is-pulsing');
  }

  setReducedFlashes(on: boolean): void {
    this.reducedFlashes = on;
    this.pulsing.reset();
  }

  update(lifeFrac: number, alive: boolean): void {
    let s = 0;
    if (!alive) s = 0.85;
    else if (lifeFrac < LOW_LIFE) s = 0.4 + 0.6 * (1 - lifeFrac / LOW_LIFE);
    this.strength.set(s);
    this.pulsing.set(alive && s > 0 && !this.reducedFlashes);
  }

  /** Brief crimson edge flash; `weight` 0..1 scales its peak opacity. */
  flash(weight: number, clock: number): void {
    if (this.reducedFlashes || clock - this.lastHurt < HURT_COOLDOWN) return;
    this.lastHurt = clock;
    const peak = 0.25 + 0.5 * Math.max(0, Math.min(1, weight));
    if (typeof this.hurt.animate === 'function') {
      this.hurt.animate([{ opacity: peak }, { opacity: 0 }], { duration: 420, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
    }
  }

  reset(): void {
    this.strength.set(0);
    this.pulsing.set(false);
  }
}
