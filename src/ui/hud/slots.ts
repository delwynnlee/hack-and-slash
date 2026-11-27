/**
 * Write-through caches for per-frame HUD updates: each slot remembers what it last wrote and touches
 * the DOM only when the value actually changes, so an unchanged HUD costs no style or layout work.
 * Bars animate with transform: scaleX (compositor-only on iOS WebKit).
 */

/** textContent writer. */
export class TextSlot {
  private last: string | null = null;
  constructor(readonly el: HTMLElement) {}
  set(text: string): void {
    if (text === this.last) return;
    this.last = text;
    this.el.textContent = text;
  }
  reset(): void { this.last = null; }
}

/** Integer textContent writer that skips the string build when the number is unchanged. */
export class IntSlot {
  private last = NaN;
  constructor(readonly el: HTMLElement, private readonly format: (n: number) => string = String) {}
  set(n: number): void {
    const v = Math.round(n);
    if (v === this.last) return;
    this.last = v;
    this.el.textContent = this.format(v);
  }
  reset(): void { this.last = NaN; }
}

/** transform: scaleX(v) writer with a change threshold (exact at 0 and 1). */
export class ScaleSlot {
  private last = -1;
  constructor(readonly el: HTMLElement, private readonly eps = 0.0015) {}
  set(v: number): void {
    const c = v > 0 ? (v < 1 ? v : 1) : 0;
    if (c === this.last) return;
    const snap = c === 0 || c === 1;
    if (!snap && Math.abs(c - this.last) < this.eps) return;
    this.last = c;
    this.el.style.transform = `scaleX(${c.toFixed(4)})`;
  }
  reset(): void { this.last = -1; }
}

/** classList toggle writer. */
export class ClassSlot {
  private last: boolean | null = null;
  constructor(readonly el: Element, private readonly cls: string) {}
  set(on: boolean): void {
    if (on === this.last) return;
    this.last = on;
    this.el.classList.toggle(this.cls, on);
  }
  reset(): void { this.last = null; }
}

/** Inline style property writer for quantised numbers (e.g. opacity in 0.05 steps). */
export class StyleNumberSlot {
  private last = NaN;
  constructor(readonly el: HTMLElement, private readonly prop: string, private readonly step = 0.05) {}
  set(v: number): void {
    const q = Math.round(v / this.step) * this.step;
    if (q === this.last) return;
    this.last = q;
    this.el.style.setProperty(this.prop, q.toFixed(3));
  }
  reset(): void { this.last = NaN; }
}
