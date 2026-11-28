/**
 * Pickup toasts (SPEC §7.3): DOM for ToastQueue, `pointer-events: none`, three pooled rows under the room label.
 * Each row: the rarity frame shape (colour is never alone), the name in the rarity colour, ▲ / ▲▼. Rows are
 * rewritten only when the queue's version changes.
 */
import { TOAST_MAX, ToastQueue, type Toast } from './toastQueue';

interface Row { el: HTMLElement; shape: HTMLElement; text: HTMLElement; mark: HTMLElement; id: number; rev: number }

export class LootToasts {
  readonly el: HTMLElement;
  readonly queue = new ToastQueue();
  private readonly rows: Row[] = [];
  private version = -1;

  constructor(doc: Document) {
    const el = doc.createElement('div');
    el.className = 'hc-toasts';
    el.setAttribute('aria-live', 'polite');
    for (let i = 0; i < TOAST_MAX; i++) {
      const r = doc.createElement('div');
      r.className = 'hc-toast';
      r.innerHTML = '<i class="hc-shape" aria-hidden="true"></i><span class="hc-toast__text"></span><span class="hc-toast__mark"></span>';
      el.appendChild(r);
      this.rows.push({
        el: r, shape: r.querySelector('.hc-shape') as HTMLElement, text: r.querySelector('.hc-toast__text') as HTMLElement,
        mark: r.querySelector('.hc-toast__mark') as HTMLElement, id: 0, rev: -1,
      });
    }
    this.el = el;
  }

  update(dt: number): void {
    this.queue.update(dt);
    if (this.queue.version === this.version) return;
    this.version = this.queue.version;
    const list = this.queue.visible;
    for (let i = 0; i < this.rows.length; i++) {
      const row = this.rows[i];
      const t: Toast | undefined = list[i];
      if (!t) {
        if (row.id !== 0) { row.id = 0; row.el.classList.remove('is-on'); }
        continue;
      }
      if (row.id === t.id && row.rev === t.rev) continue;
      row.id = t.id;
      row.rev = t.rev;
      row.el.className = `hc-toast is-on hc-toast--${t.kind}${t.mark === '▲' ? ' is-up' : t.mark === '▲▼' ? ' is-mixed' : ''}`;
      if (t.rarity) row.el.dataset.r = t.rarity; else delete row.el.dataset.r;
      row.shape.hidden = !t.rarity;
      row.text.textContent = t.text;
      row.mark.textContent = t.mark;
    }
  }

  /** Visible texts (tests, preview). */
  get texts(): string[] { return this.queue.visible.map((t) => `${t.text}${t.mark ? ` ${t.mark}` : ''}`); }

  clear(): void {
    this.queue.clear();
    this.update(0);
  }
}
