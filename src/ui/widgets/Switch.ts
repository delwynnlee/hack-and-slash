/**
 * On/off switch: a real <button role="switch" aria-checked> with a sliding gold-rimmed knob and an
 * "On" / "Off" word, so the state never depends on colour alone.
 */
import { h } from '../dom';

export class Switch {
  readonly el: HTMLButtonElement;
  private readonly word: HTMLElement;
  private on = false;

  constructor(labelledBy: string, private readonly onChange: (on: boolean) => void, className = '') {
    this.word = h('span', { class: 'hc-switch__word' });
    this.el = h('button', { type: 'button', role: 'switch', class: `hc-switch ${className}`.trim(), 'aria-labelledby': labelledBy }, [
      h('span', { class: 'hc-switch__track', 'aria-hidden': 'true' }, [h('span', { class: 'hc-switch__knob' })]),
      this.word,
    ]);
    this.el.addEventListener('click', () => {
      this.set(!this.on);
      this.onChange(this.on);
    });
    this.set(false);
  }

  get checked(): boolean { return this.on; }

  /** Reflect an external value without firing the callback. */
  set(on: boolean): void {
    this.on = on;
    this.el.setAttribute('aria-checked', on ? 'true' : 'false');
    this.el.classList.toggle('is-on', on);
    this.word.textContent = on ? 'On' : 'Off';
  }
}
