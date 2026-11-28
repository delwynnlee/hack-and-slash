/**
 * Off-screen enemy arrows (DOM, pointer-events: none). Placement is pure (offscreen.ts); this element
 * only moves up to OFFSCREEN_MAX_REMAINING arrow nodes, writing transforms when they change by more
 * than half a point or two degrees. Elites get a gold arrow.
 */
import type { EdgeArrow } from './offscreen';
import { OFFSCREEN_MAX_REMAINING } from './offscreen';

const SVG = '<svg viewBox="-10 -10 20 20" aria-hidden="true"><path d="M-6 -7 L8 0 L-6 7 L-2.5 0 Z"/></svg>';

interface Slot { el: HTMLElement; on: boolean; x: number; y: number; a: number; elite: boolean; rarity: string }

export class EdgeArrows {
  readonly el: HTMLElement;
  private readonly slots: Slot[] = [];
  private shown = 0;

  constructor(doc: Document) {
    const el = doc.createElement('div');
    el.className = 'hc-edge';
    el.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < OFFSCREEN_MAX_REMAINING; i++) {
      const a = doc.createElement('div');
      a.className = 'hc-edge__arrow';
      a.innerHTML = SVG;
      el.appendChild(a);
      this.slots.push({ el: a, on: false, x: NaN, y: NaN, a: NaN, elite: false, rarity: '' });
    }
    this.el = el;
  }

  /**
   * Show these arrows (extra slots hide). `isElite(id)` colours elite arrows gold; `rarityOf(id)` (M2: ground loot
   * arrows after a clear) colours an arrow in its item's rarity colour.
   */
  update(arrows: readonly EdgeArrow[], isElite: (id: number) => boolean, rarityOf?: (id: number) => string | null): void {
    const n = Math.min(arrows.length, this.slots.length);
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (i >= n) {
        if (s.on) { s.on = false; s.el.classList.remove('is-on'); }
        continue;
      }
      const a = arrows[i];
      if (!s.on) { s.on = true; s.el.classList.add('is-on'); }
      const deg = a.angle * 180 / Math.PI;
      // Negated comparisons so the first placement (NaN) always writes.
      if (!(Math.abs(a.x - s.x) <= 0.5 && Math.abs(a.y - s.y) <= 0.5 && Math.abs(deg - s.a) <= 2)) {
        s.x = a.x; s.y = a.y; s.a = deg;
        s.el.style.transform = `translate3d(${a.x.toFixed(1)}px, ${a.y.toFixed(1)}px, 0) rotate(${deg.toFixed(1)}deg)`;
      }
      const elite = isElite(a.id);
      if (elite !== s.elite) { s.elite = elite; s.el.classList.toggle('is-elite', elite); }
      const rarity = rarityOf ? rarityOf(a.id) ?? '' : '';
      if (rarity !== s.rarity) {
        s.rarity = rarity;
        if (rarity) s.el.dataset.r = rarity; else delete s.el.dataset.r;
        s.el.classList.toggle('is-loot', rarity !== '');
      }
    }
    this.shown = n;
  }

  get count(): number { return this.shown; }

  hide(): void {
    if (this.shown === 0) return;
    for (const s of this.slots) if (s.on) { s.on = false; s.el.classList.remove('is-on'); }
    this.shown = 0;
  }
}
