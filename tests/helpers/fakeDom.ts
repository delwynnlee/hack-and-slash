/**
 * A minimal fake document for screen tests (the suite runs in Node without a DOM library): only what the screens and
 * the `ui/dom.ts` helpers touch. Same shape as the one in tests/ui-first-open.test.ts; `install()` swaps it in as
 * `globalThis.document` and returns the restore function.
 */
type Listener = (ev: Record<string, unknown>) => void;
const camel = (s: string): string => s.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());

class FakeClassList {
  private readonly set = new Set<string>();
  constructor(private readonly owner: FakeEl) {}
  reset(v: string): void { this.set.clear(); for (const c of v.split(/\s+/)) if (c) this.set.add(c); }
  add(...c: string[]): void { for (const x of c) this.set.add(x); this.owner.syncClass(); }
  remove(...c: string[]): void { for (const x of c) this.set.delete(x); this.owner.syncClass(); }
  toggle(c: string, force?: boolean): boolean {
    const on = force ?? !this.set.has(c);
    if (on) this.set.add(c); else this.set.delete(c);
    this.owner.syncClass();
    return on;
  }
  contains(c: string): boolean { return this.set.has(c); }
  toString(): string { return [...this.set].join(' '); }
}

export class FakeEl {
  readonly children: FakeEl[] = [];
  parent: FakeEl | null = null;
  private readonly attrs = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> & { setProperty(k: string, v: string): void } = Object.assign(Object.create(null) as Record<string, string>, {
    setProperty(this: Record<string, string>, k: string, v: string): void { this[k] = v; },
  });
  readonly classList = new FakeClassList(this);
  private cls = '';
  private text = '';
  private readonly listeners = new Map<string, Listener[]>();
  hidden = false;
  disabled = false;
  title = '';
  scrollTop = 0;
  width = 0;
  height = 0;
  tabIndex = 0;
  value = '';
  checked = false;
  constructor(readonly tagName: string, readonly ownerDocument: FakeDoc) {}
  get className(): string { return this.cls; }
  set className(v: string) { this.cls = v; this.classList.reset(v); }
  syncClass(): void { this.cls = this.classList.toString(); }
  get textContent(): string { return this.text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v: string | null) { this.children.length = 0; this.text = v ?? ''; }
  set innerHTML(_v: string) { this.children.length = 0; }
  get firstChild(): FakeEl | null { return this.children[0] ?? null; }
  get lastElementChild(): FakeEl | null { return this.children[this.children.length - 1] ?? null; }
  get childElementCount(): number { return this.children.length; }
  get clientWidth(): number { return 0; }
  get clientHeight(): number { return 0; }
  get scrollHeight(): number { return 0; }
  append(...nodes: (FakeEl | string)[]): void { for (const n of nodes) this.appendChild(n); }
  prepend(...nodes: (FakeEl | string)[]): void { this.append(...nodes); }
  appendChild(n: FakeEl | string): void {
    if (typeof n === 'string') { this.text += n; return; }
    n.parent?.children.splice(n.parent.children.indexOf(n), 1);
    n.parent = this;
    this.children.push(n);
  }
  insertBefore(n: FakeEl, _ref: FakeEl | null): void { this.appendChild(n); }
  replaceChildren(...nodes: (FakeEl | string)[]): void { this.children.length = 0; this.text = ''; this.append(...nodes); }
  remove(): void { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, String(v));
    if (k.startsWith('data-')) this.dataset[camel(k.slice(5))] = String(v);
    if (k === 'hidden') this.hidden = true;
  }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  hasAttribute(k: string): boolean { return this.attrs.has(k); }
  removeAttribute(k: string): void { this.attrs.delete(k); }
  toggleAttribute(k: string, force?: boolean): boolean { const on = force ?? !this.attrs.has(k); if (on) this.attrs.set(k, ''); else this.attrs.delete(k); return on; }
  addEventListener(type: string, fn: Listener): void { const l = this.listeners.get(type) ?? []; l.push(fn); this.listeners.set(type, l); }
  removeEventListener(type: string, fn: Listener): void { const l = this.listeners.get(type); if (l) l.splice(l.indexOf(fn), 1); }
  /** Bubble an event from this element (a click on a disabled button is dropped, as in a browser). */
  fire(type: string, extra: Record<string, unknown> = {}): void {
    if (type === 'click' && this.disabled) return;
    const ev = { type, target: this, preventDefault: () => {}, stopPropagation: () => {}, ...extra };
    for (let el: FakeEl | null = this; el; el = el.parent) for (const fn of el.listeners.get(type) ?? []) fn(ev);
  }
  click(): void { this.fire('click'); }
  contains(n: FakeEl | null): boolean { for (let e = n; e; e = e.parent) if (e === this) return true; return false; }
  closest(sel: string): FakeEl | null {
    const m = /^\[([\w-]+)\]$/.exec(sel);
    for (let e: FakeEl | null = this; e; e = e.parent) if (m && e.attrs.has(m[1])) return e;
    return null;
  }
  querySelector(sel: string): FakeEl | null { return this.querySelectorAll(sel)[0] ?? null; }
  querySelectorAll(sel: string): FakeEl[] {
    const cls = sel.startsWith('.') ? sel.slice(1) : null;
    return this.all().filter((e) => (cls ? e.classList.contains(cls) : e.tagName === sel.toUpperCase()));
  }
  getContext(): Record<string, () => void> { return { drawImage: () => {}, clearRect: () => {} }; }
  focus(): void {}
  blur(): void { this.fire('blur'); }
  getClientRects(): unknown[] { return [1]; }
  getBoundingClientRect(): { x: number; y: number; width: number; height: number; left: number; top: number; right: number; bottom: number } {
    return { x: 0, y: 0, width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 };
  }
  /** Every descendant (depth first). */
  all(): FakeEl[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  /** The first descendant carrying class `cls`. */
  byClass(cls: string): FakeEl | null { return this.all().find((e) => e.classList.contains(cls)) ?? null; }
  /** The first descendant whose own text (children included) is exactly `text`. */
  byText(text: string): FakeEl | null { return this.all().find((e) => e.tagName === 'BUTTON' && e.textContent.trim() === text) ?? null; }
}

export class FakeDoc {
  createElement(tag: string): FakeEl { return new FakeEl(tag.toUpperCase(), this); }
  createTextNode(t: string): string { return t; }
}

/** A window stand-in at 874 × 402 with the reference safe-area insets. */
export function fakeWindow(): Window {
  return {
    innerWidth: 874,
    innerHeight: 402,
    document: (globalThis as { document?: unknown }).document,
    requestAnimationFrame: (): number => 1,
    cancelAnimationFrame: (): void => {},
    addEventListener: (): void => {},
    removeEventListener: (): void => {},
    getComputedStyle: () => ({ paddingTop: '0px', paddingRight: '62px', paddingBottom: '21px', paddingLeft: '62px' }),
  } as unknown as Window;
}

/** Install a FakeDoc as `globalThis.document`; returns the restore function. */
export function installFakeDocument(): () => void {
  const g = globalThis as { document?: unknown };
  const saved = g.document;
  g.document = new FakeDoc();
  return () => { g.document = saved; };
}
