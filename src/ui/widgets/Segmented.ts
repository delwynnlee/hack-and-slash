/**
 * Segmented choice: a role="radiogroup" of real buttons (role="radio"). Arrow keys move focus between
 * options through the menu's spatial navigation; Enter / Space / tap selects.
 */
import { h } from '../dom';

export interface SegmentOption<V> { value: V; label: string }

export class Segmented<V> {
  readonly el: HTMLElement;
  private readonly buttons: HTMLButtonElement[] = [];
  private index = -1;

  constructor(labelledBy: string, private readonly options: readonly SegmentOption<V>[], private readonly onChange: (v: V) => void) {
    this.el = h('div', { class: 'hc-seg', role: 'radiogroup', 'aria-labelledby': labelledBy });
    this.el.style.setProperty('--n', String(options.length));
    options.forEach((o, i) => {
      const b = h('button', { type: 'button', role: 'radio', class: 'hc-seg__opt', 'aria-checked': 'false', text: o.label });
      b.addEventListener('click', () => {
        if (i === this.index) return;
        this.select(i);
        this.onChange(o.value);
      });
      this.buttons.push(b);
      this.el.appendChild(b);
    });
  }

  /** Highlight option `i` (-1 = none) without firing the callback. */
  select(i: number): void {
    this.index = i;
    this.buttons.forEach((b, j) => {
      const on = j === i;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.classList.toggle('is-on', on);
    });
  }
}
