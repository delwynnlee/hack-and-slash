/**
 * Portrait-orientation overlay ("Turn your iPhone sideways"). Visibility is pure CSS (a media query
 * on phone-sized touch screens), so it is correct from the first paint and during rotation; a
 * matchMedia listener only reports changes to the shell (e.g. to pause the run).
 */
import { h } from '../dom';
import '../styles/overlays.css';

/** Must match the media query in styles/overlays.css. */
export const ROTATE_QUERY = '(orientation: portrait) and (pointer: coarse) and (max-width: 600px)';

export class RotateOverlay {
  readonly el: HTMLElement;
  private readonly mql: MediaQueryList | null;
  private readonly listener = (): void => this.onChange?.(this.visible);

  constructor(win: Window, private readonly onChange?: (visible: boolean) => void) {
    this.el = h('div', { class: 'hc-rotate', role: 'alert', 'aria-live': 'assertive' }, [
      h('div', {
        class: 'hc-rotate__phone',
        'aria-hidden': 'true',
        html: `<svg viewBox="-60 -60 120 120"><g class="hc-rotate__device"><rect x="-22" y="-40" width="44" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="3"/><rect x="-7" y="-35" width="14" height="4" rx="2" fill="currentColor"/></g><path class="hc-rotate__arrow" d="M30 -42 A48 48 0 0 1 46 -14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path class="hc-rotate__arrow" d="M40 -18 L46 -13 L49 -21" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      }),
      h('p', { class: 'hc-rotate__title', text: 'Turn your iPhone sideways' }),
      h('p', { class: 'hc-rotate__sub', text: 'Hollow Covenant is fought in landscape.' }),
    ]);
    this.mql = typeof win.matchMedia === 'function' ? win.matchMedia(ROTATE_QUERY) : null;
    this.mql?.addEventListener?.('change', this.listener);
  }

  get visible(): boolean { return this.mql?.matches ?? false; }

  destroy(): void {
    this.mql?.removeEventListener?.('change', this.listener);
    this.el.remove();
  }
}
