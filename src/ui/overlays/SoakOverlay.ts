/**
 * Performance-soak HUD: a small pill at the bottom centre (between the joystick and the button
 * cluster, clear of both) with the played / planned time, the live frame rate and the loop count,
 * plus Stop (two-step). While the soak is paused (app in the background, pause button) it offers
 * Resume instead. Text is written only when it changes; the shell refreshes it a few times a second.
 */
import { button, h } from '../dom';
import { makeArmed, type ArmedButton } from '../widgets/armed';
import '../styles/soak.css';

export interface SoakOverlayActions {
  stop(): void;
  resume(): void;
}

export class SoakOverlay {
  readonly el: HTMLElement;
  private readonly timeEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly loopEl: HTMLElement;
  private readonly stateEl: HTMLElement;
  private readonly resumeBtn: HTMLButtonElement;
  private readonly stopArmed: ArmedButton;
  private shown = false;
  private pausedState = false;
  private lastTime = '';
  private lastFps = '';
  private lastLoop = '';

  constructor(private readonly actions: SoakOverlayActions) {
    this.timeEl = h('span', { class: 'hc-soak__time' });
    this.fpsEl = h('span', { class: 'hc-soak__fps' });
    this.loopEl = h('span', { class: 'hc-soak__loop' });
    this.stateEl = h('span', { class: 'hc-soak__state', text: 'Paused' });
    this.resumeBtn = button('hc-btn hc-soak__btn hc-soak__resume', 'Resume', () => this.actions.resume());
    const stop = h('button', { type: 'button', class: 'hc-btn hc-soak__btn' });
    this.stopArmed = makeArmed(stop, 'Stop', 'Confirm', () => this.actions.stop());
    this.el = h('div', { class: 'hc-soak', role: 'status', 'aria-label': 'Performance soak', hidden: true }, [
      h('span', { class: 'hc-soak__label', text: 'Soak' }),
      this.timeEl, this.fpsEl, this.loopEl, this.stateEl, this.resumeBtn, stop,
    ]);
  }

  get visible(): boolean { return this.shown; }

  show(): void {
    if (this.shown) return;
    this.shown = true;
    this.el.hidden = false;
    this.setPaused(false);
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.el.hidden = true;
    this.stopArmed.disarm();
  }

  setPaused(paused: boolean): void {
    this.pausedState = paused;
    this.el.classList.toggle('is-paused', paused);
    this.resumeBtn.hidden = !paused;
    this.stateEl.hidden = !paused;
    this.fpsEl.hidden = paused;
  }

  get paused(): boolean { return this.pausedState; }

  /** Refresh the readouts (writes only what changed). */
  update(time: string, fps: string, loop: string): void {
    if (time !== this.lastTime) { this.lastTime = time; this.timeEl.textContent = time; }
    if (fps !== this.lastFps) { this.lastFps = fps; this.fpsEl.textContent = fps; }
    if (loop !== this.lastLoop) { this.lastLoop = loop; this.loopEl.textContent = loop; }
  }
}
