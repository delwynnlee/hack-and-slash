/**
 * Touch-friendly slider built on a native <input type="range"> (keyboard, screen readers and gamepad
 * focus for free), with a large thumb, a filled track and a live value readout.
 *
 * Pointer input is handled on the wrapper (the input itself has pointer-events: none), because iOS
 * Safari only drags a range input from its thumb: a tap anywhere on the 44 pt track jumps there, a
 * horizontal drag scrubs, and vertical drags are left to the scrolling settings panel
 * (touch-action: pan-y). Mouse presses scrub immediately.
 */
import { h } from '../dom';

export interface SliderOptions {
  min: number;
  max: number;
  step: number;
  labelledBy: string;
  format: (v: number) => string;
  onInput: (v: number) => void;
  onCommit: (v: number) => void;
}

const DRAG_SLOP = 6;

export class Slider {
  readonly el: HTMLElement;
  readonly input: HTMLInputElement;
  private readonly readout: HTMLOutputElement;
  private touchId: number | null = null;
  private startX = 0;
  private startY = 0;
  private dragging = false;

  constructor(private readonly o: SliderOptions) {
    this.input = h('input', {
      type: 'range',
      class: 'hc-slider__input',
      min: o.min,
      max: o.max,
      step: o.step,
      'aria-labelledby': o.labelledBy,
    });
    this.readout = h('output', { class: 'hc-slider__value', 'aria-hidden': 'true' });
    this.el = h('div', { class: 'hc-slider' }, [this.input, this.readout]);

    this.input.addEventListener('input', () => this.emit(false));
    this.input.addEventListener('change', () => this.emit(true));
    this.el.addEventListener('pointerdown', (e) => this.onDown(e));
    this.el.addEventListener('pointermove', (e) => this.onMove(e));
    this.el.addEventListener('pointerup', (e) => this.onUp(e));
    this.el.addEventListener('pointercancel', () => this.endTouch());
  }

  /** Reflect an external value without firing callbacks. */
  set(value: number): void {
    this.input.value = String(value);
    this.paint();
  }

  private get value(): number {
    return Number(this.input.value);
  }

  private paint(): void {
    const v = this.value;
    const frac = this.o.max > this.o.min ? (v - this.o.min) / (this.o.max - this.o.min) : 0;
    this.input.style.setProperty('--fill', `${(frac * 100).toFixed(2)}%`);
    const text = this.o.format(v);
    this.readout.textContent = text;
    this.input.setAttribute('aria-valuetext', text);
  }

  private emit(commit: boolean): void {
    this.paint();
    if (commit) this.o.onCommit(this.value);
    else this.o.onInput(this.value);
  }

  private setFromClientX(x: number): void {
    const r = this.input.getBoundingClientRect();
    const thumb = 28;
    const usable = Math.max(1, r.width - thumb);
    const frac = Math.min(1, Math.max(0, (x - r.left - thumb / 2) / usable));
    const raw = this.o.min + frac * (this.o.max - this.o.min);
    const snapped = Math.round(raw / this.o.step) * this.o.step;
    const v = Math.min(this.o.max, Math.max(this.o.min, Number(snapped.toFixed(6))));
    if (v === this.value) return;
    this.input.value = String(v);
    this.emit(false);
  }

  private onDown(e: PointerEvent): void {
    if (this.touchId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const track = this.input.getBoundingClientRect();
    if (e.clientX < track.left - 8 || e.clientX > track.right + 8) return;
    this.touchId = e.pointerId;
    this.startX = e.clientX;
    this.startY = e.clientY;
    this.dragging = false;
    if (e.pointerType === 'mouse') {
      e.preventDefault();
      this.beginDrag(e.pointerId);
      this.setFromClientX(e.clientX);
    }
  }

  private beginDrag(pointerId: number): void {
    this.dragging = true;
    try {
      this.el.setPointerCapture(pointerId);
    } catch {
      /* Capture is an optimisation; moves still arrive while the pointer stays on the track. */
    }
  }

  private onMove(e: PointerEvent): void {
    if (e.pointerId !== this.touchId) return;
    if (!this.dragging) {
      const dx = Math.abs(e.clientX - this.startX);
      const dy = Math.abs(e.clientY - this.startY);
      if (dx < DRAG_SLOP || dx < dy) return;
      this.beginDrag(e.pointerId);
    }
    e.preventDefault();
    this.setFromClientX(e.clientX);
  }

  private onUp(e: PointerEvent): void {
    if (e.pointerId !== this.touchId) return;
    const wasDrag = this.dragging;
    this.endTouch();
    if (!wasDrag) this.setFromClientX(e.clientX);
    this.emit(true);
  }

  private endTouch(): void {
    this.touchId = null;
    this.dragging = false;
  }
}
