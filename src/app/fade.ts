/**
 * The transition fade (SPEC §2.5; stream F): the `#fade .hc-fade` overlay of index.html, animated with a CSS
 * opacity transition only, so the compositor keeps it running through a frame that bakes synchronously
 * (Renderer.setWorld). Inc 1 (Courtyard Spoils, one room) does not use it; Inc 2's ExpeditionSession fades to
 * black, swaps the chamber with `launchWorld(…, { clock: 'transition' })` inside the black frames, then fades in.
 */
export class Fade {
  private readonly el: HTMLElement | null;

  constructor(doc: Document) {
    this.el = doc.querySelector<HTMLElement>('#fade .hc-fade');
  }

  /** True when the overlay exists (absent in tests and older index.html). */
  get available(): boolean { return this.el !== null; }

  /** Fade to black (`on`) or back in over `ms` milliseconds. */
  set(on: boolean, ms = 220): void {
    const el = this.el;
    if (!el) return;
    el.style.setProperty('--hc-fade-ms', `${Math.max(0, Math.round(ms))}ms`);
    el.classList.toggle('is-black', on);
    // An instant cut (ms 0) is committed at once (one style read), so a fade started in the same task — black at once,
    // then `set(false, 220)` after a synchronous swap — animates from black instead of collapsing into no change.
    if (ms <= 0) void el.ownerDocument.defaultView?.getComputedStyle(el).opacity;
  }

  get black(): boolean { return this.el?.classList.contains('is-black') ?? false; }
}
