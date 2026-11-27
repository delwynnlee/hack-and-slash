/**
 * Small numeric readouts: the training-dummy DPS meter (shown while the dummy has been hit recently,
 * refreshed 4 times a second) and the optional FPS counter (refreshed twice a second).
 */
import { formatInt } from '../format';
import { ClassSlot, IntSlot } from './slots';

/** Seconds the DPS meter stays up after the last hit on the dummy (the sim window is 5 s). */
const DPS_LINGER = 6;
const DPS_REFRESH = 0.25;
const FPS_REFRESH = 0.5;

export class DpsMeter {
  readonly el: HTMLElement;
  private readonly value: IntSlot;
  private readonly shown: ClassSlot;
  private lastHitAt = -Infinity;
  private refresh = 0;

  constructor(doc: Document) {
    const el = doc.createElement('div');
    el.className = 'hc-dps';
    el.innerHTML = '<span class="hc-dps__label">Dummy DPS</span><span class="hc-dps__value">0</span>';
    this.el = el;
    this.value = new IntSlot(el.querySelector('.hc-dps__value') as HTMLElement, formatInt);
    this.shown = new ClassSlot(el, 'is-on');
  }

  /** The dummy was hit at HUD time `clock`. */
  noteHit(clock: number): void {
    this.lastHitAt = clock;
  }

  update(dps: number, clock: number, dt: number): void {
    const active = clock - this.lastHitAt < DPS_LINGER;
    this.shown.set(active);
    if (!active) return;
    this.refresh -= dt;
    if (this.refresh > 0) return;
    this.refresh = DPS_REFRESH;
    this.value.set(Number.isFinite(dps) ? Math.max(0, dps) : 0);
  }

  reset(): void {
    this.lastHitAt = -Infinity;
    this.shown.set(false);
  }
}

export class FpsCounter {
  readonly el: HTMLElement;
  private readonly value: IntSlot;
  private readonly shown: ClassSlot;
  private fps = 0;
  private refresh = 0;
  private enabled = false;

  constructor(doc: Document) {
    const el = doc.createElement('div');
    el.className = 'hc-fps';
    el.innerHTML = '<span class="hc-fps__value">0</span> fps';
    this.el = el;
    this.value = new IntSlot(el.querySelector('.hc-fps__value') as HTMLElement);
    this.shown = new ClassSlot(el, 'is-on');
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.shown.set(on);
    this.refresh = 0;
  }

  setFps(fps: number): void {
    if (Number.isFinite(fps)) this.fps = fps;
  }

  update(dt: number): void {
    if (!this.enabled) return;
    this.refresh -= dt;
    if (this.refresh > 0) return;
    this.refresh = FPS_REFRESH;
    this.value.set(this.fps);
  }
}
