/**
 * Announcement banner (top-centre, under the wave counter): wave starts, elites, victory / defeat.
 * Brief and high on the screen so it never covers the centre of combat. Timing lives in
 * AnnounceQueue; the element only switches classes, and CSS transitions do the motion.
 */
import { AnnounceQueue, type Announcement } from './announceQueue';

export class Banner {
  readonly el: HTMLElement;
  private readonly text: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly queue = new AnnounceQueue();

  constructor(doc: Document) {
    const el = doc.createElement('div');
    el.className = 'hc-banner';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `<div class="hc-banner__text"></div><div class="hc-banner__rule" aria-hidden="true"><span></span></div><div class="hc-banner__sub"></div>`;
    this.el = el;
    this.text = el.querySelector('.hc-banner__text') as HTMLElement;
    this.sub = el.querySelector('.hc-banner__sub') as HTMLElement;
  }

  push(a: Announcement): void {
    this.queue.push(a);
  }

  update(dt: number): void {
    const change = this.queue.update(dt);
    if (!change) return;
    if (change.kind === 'hide') {
      this.el.classList.remove('is-on');
      return;
    }
    const a = change.item;
    this.text.textContent = a.text;
    this.sub.textContent = a.sub ?? '';
    // The previous banner finished leaving (AnnounceQueue waits LEAVE_SEC), so the element's computed
    // style is already the hidden state and adding is-on runs the enter transition without a reflow.
    this.el.className = `hc-banner hc-banner--${a.style}${a.sub ? '' : ' no-sub'} is-on`;
  }

  clear(): void {
    this.queue.clear();
    this.el.classList.remove('is-on');
  }
}
