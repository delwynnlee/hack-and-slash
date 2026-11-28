/**
 * Inventory first open with a COLD icon cache (SPEC §7.4, §11.1; criterion C5 performance): opening with 40 items
 * stays ≤ 100 ms (painting excluded) and paints no icon synchronously; cells show their category silhouette until
 * the provider's onReady, then are painted in animation-frame slices. Also the two-tap path through the real
 * screen (cell → Equip), the bag-control preselection, and the dead-tap rule (thumb column counted, far side not).
 *
 * The suite runs in Node without a DOM library, so this file carries a minimal fake document (only what the
 * InventoryScreen, IconHub and dom.ts helpers touch).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ItemIconProvider, ItemIconRequest } from '../src/app/contracts';
import { Rng, hash32, hashString64 } from '../src/core/rng';
import type { CellMarkers, CompareModel, ProfileView } from '../src/meta/types';
import { droppableBases, rollItem } from '../src/sim/items/roll';
import type { ItemInstance, Rarity } from '../src/sim/items/types';
import { IconHub } from '../src/ui/items/icons';
import { InventoryScreen, type InventoryHost } from '../src/ui/screens/InventoryScreen';
import type { InventoryActions, OpResult, UiMetric } from '../src/ui/types';

// ───────────────────────────── minimal fake DOM ─────────────────────────────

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

class FakeCtx {
  draws = 0;
  clears = 0;
  drawImage(): void { this.draws++; }
  clearRect(): void { this.clears++; }
}

let totalDraws = 0;

class FakeEl {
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
  private ctx: FakeCtx | null = null;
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
  append(...nodes: (FakeEl | string)[]): void { for (const n of nodes) this.appendChild(n); }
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
  removeAttribute(k: string): void { this.attrs.delete(k); }
  toggleAttribute(k: string, force?: boolean): boolean { const on = force ?? !this.attrs.has(k); if (on) this.attrs.set(k, ''); else this.attrs.delete(k); return on; }
  addEventListener(type: string, fn: Listener): void { const l = this.listeners.get(type) ?? []; l.push(fn); this.listeners.set(type, l); }
  removeEventListener(type: string, fn: Listener): void { const l = this.listeners.get(type); if (l) l.splice(l.indexOf(fn), 1); }
  /** Bubble an event from this element. */
  fire(type: string, extra: Record<string, unknown> = {}): void {
    if (type === 'click' && this.disabled) return;
    const ev = { type, target: this, ...extra };
    for (let el: FakeEl | null = this; el; el = el.parent) for (const fn of el.listeners.get(type) ?? []) fn(ev);
  }
  contains(n: FakeEl | null): boolean { for (let e = n; e; e = e.parent) if (e === this) return true; return false; }
  closest(sel: string): FakeEl | null {
    const m = /^\[([\w-]+)\]$/.exec(sel);
    for (let e: FakeEl | null = this; e; e = e.parent) if (m && e.attrs.has(m[1])) return e;
    return null;
  }
  querySelector(sel: string): FakeEl | null {
    const cls = sel.startsWith('.') ? sel.slice(1) : null;
    for (const c of this.children) {
      if (cls && c.classList.contains(cls)) return c;
      const d = c.querySelector(sel);
      if (d) return d;
    }
    return null;
  }
  getContext(): FakeCtx {
    if (!this.ctx) {
      const ctx = new FakeCtx();
      const draw = ctx.drawImage.bind(ctx);
      ctx.drawImage = () => { totalDraws++; draw(); };
      this.ctx = ctx;
    }
    return this.ctx;
  }
  focus(): void {}
  blur(): void {}
  getClientRects(): unknown[] { return [1]; }
  /** Every descendant (depth first). */
  all(): FakeEl[] { return this.children.flatMap((c) => [c, ...c.all()]); }
}

class FakeDoc {
  createElement(tag: string): FakeEl { return new FakeEl(tag, this); }
}

const rafQueue: (() => void)[] = [];
const fakeWin = {
  innerWidth: 874,
  innerHeight: 402,
  requestAnimationFrame(cb: () => void): number { rafQueue.push(cb); return rafQueue.length; },
  cancelAnimationFrame(): void {},
  addEventListener(): void {},
  removeEventListener(): void {},
  getComputedStyle: () => ({ paddingTop: '0px', paddingRight: '62px', paddingBottom: '21px', paddingLeft: '62px' }),
};

function runFrames(max = 100): number {
  let frames = 0;
  while (rafQueue.length > 0 && frames < max) {
    const list = rafQueue.splice(0);
    for (const cb of list) cb();
    frames++;
  }
  return frames;
}

let savedDoc: unknown;
beforeAll(() => {
  savedDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = new FakeDoc();
});
afterAll(() => {
  (globalThis as { document?: unknown }).document = savedDoc;
});

// ───────────────────────────── fixtures ─────────────────────────────

const RARITIES: readonly Rarity[] = ['common', 'magic', 'rare'];

function fortyItems(): ItemInstance[] {
  const bases = droppableBases('inc1');
  const out: ItemInstance[] = [];
  for (let k = 0; k < 40; k++) {
    const it = rollItem(new Rng(hash32(0xF1257, k)), {
      uid: hashString64(`first-open:${k}`), rarity: RARITIES[k % 3], itemLevel: 1 + (k % 6), source: 'kill',
      areaId: 'courtyard', areaLevel: 2, heroLevel: 6, playSec: 10 * k, baseId: bases[k % bases.length].id,
    });
    out.push({ ...it, acquired: { ...it.acquired, at: 1_000_000 + k }, flags: { ...it.flags, seen: k < 30 } });
  }
  return out;
}

function makeView(bag: (ItemInstance | null)[], equipped: Partial<Record<string, ItemInstance>> = {}): ProfileView {
  const compare = (uid: string): CompareModel | null => (bag.some((c) => c?.uid === uid)
    ? { uid, slot: 'helm', replaces: [], strikeDelta: 0.05, toughnessDelta: 0.01, verdict: 'upgrade', unequips: null, blocked: null } : null);
  const markers = (uid: string): CellMarkers | null => {
    const it = bag.find((c) => c?.uid === uid);
    return it ? { compare: 'upgrade', unseen: !it.flags.seen, levelUnmet: false, junk: it.flags.junk, favourite: it.flags.favourite } : null;
  };
  return {
    heroId: 'h', hero: { level: 6, xp: 10, xpToNext: 300, strike: 30, toughness: 200, life: 180, armour: 40 },
    equipped, bag, recovered: [], wallet: { ash: 3, embers: 0, tears: 0 }, glyphs: {}, stash: null, journal: null,
    saveHealth: 'ok', loadoutVersion: 1, isDebug: false, compare, markers,
  };
}

class FakeIcons implements ItemIconProvider {
  readonly source = 'procedural' as const;
  onReady: ((key: string) => void) | null = null;
  readonly ready = new Set<string>();
  warmed: { reqs: readonly ItemIconRequest[]; priority: string }[] = [];
  iconCalls = 0;
  keyOf(r: ItemIconRequest): string { return `${r.baseId}:${r.rarity}`; }
  icon(r: ItemIconRequest): CanvasImageSource | null { this.iconCalls++; return this.ready.has(this.keyOf(r)) ? ({} as CanvasImageSource) : null; }
  glyph(): CanvasImageSource | null { return null; }
  warm(reqs: readonly ItemIconRequest[], priority: 'now' | 'idle'): void { this.warmed.push({ reqs, priority }); }
  /** Bring every warmed key online and announce it, like a painter finishing its slices. */
  finish(): void {
    for (const w of this.warmed) for (const r of w.reqs) {
      const k = this.keyOf(r);
      if (this.ready.has(k)) continue;
      this.ready.add(k);
      this.onReady?.(k);
    }
  }
}

function setup(bag: (ItemInstance | null)[]) {
  let view = makeView(bag);
  const calls: string[] = [];
  const metrics: UiMetric[] = [];
  const ok = (name: string) => (...args: unknown[]): OpResult => { calls.push(`${name}:${JSON.stringify(args)}`); return { ok: true }; };
  const actions = {
    equip: (uid: string, slot?: string): OpResult => {
      calls.push(`equip:${uid}:${slot ?? ''}`);
      const i = bag.findIndex((c) => c?.uid === uid);
      const it = bag[i]!;
      bag = bag.map((c, j) => (j === i ? null : c));
      view = makeView(bag, { helm: it });
      return { ok: true };
    },
    unequip: ok('unequip'), salvage: ok('salvage'), markJunk: ok('markJunk'), favourite: ok('favourite'), sort: ok('sort'),
    takeRecovered: ok('take'), enhance: ok('enhance'), socket: ok('socket'), unsocket: ok('unsocket'), seal: ok('seal'),
    toStash: ok('toStash'), toBag: ok('toBag'),
    markSeen: (uids: readonly string[]): OpResult => {
      calls.push(`markSeen:${uids.join(',')}`);
      bag = bag.map((c) => (c && uids.includes(c.uid) ? { ...c, flags: { ...c.flags, seen: true } } : c));
      view = makeView(bag);
      return { ok: true };
    },
  } as unknown as InventoryActions;
  const provider = new FakeIcons();
  const hub = new IconHub(fakeWin as unknown as Window);
  hub.setProvider(provider);
  let closed = 0;
  const host: InventoryHost = {
    view: () => view, actions, close: () => { closed++; }, metric: (m) => metrics.push(m), playSec: () => 42, icons: hub, leftHanded: () => false,
  };
  const screen = new InventoryScreen(host, fakeWin as unknown as Window);
  return { screen, provider, hub, calls, metrics, closed: () => closed, root: screen.el as unknown as FakeEl };
}

const cellsOf = (root: FakeEl): FakeEl[] => root.all().filter((e) => e.classList.contains('hc-cell'));
const buttonWithMetric = (root: FakeEl, m: string): FakeEl => root.all().find((e) => e.dataset.m === m)!;

describe('inventory first open (cold icon cache, 40 items)', () => {
  it('opens in ≤ 100 ms without painting, then paints after onReady in frame slices', () => {
    const { screen, provider, hub, root } = setup(fortyItems());
    rafQueue.length = 0;
    totalDraws = 0;
    const t0 = performance.now();
    screen.prepare('pause');
    screen.setOpen(true);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThanOrEqual(100);
    expect(screen.lastOpenMs).toBeLessThanOrEqual(100);
    // Nothing painted inside the open; the provider was asked to warm every bag item at 'now'.
    expect(totalDraws).toBe(0);
    expect(hub.paints).toBe(0);
    expect(provider.warmed.some((w) => w.priority === 'now' && w.reqs.length >= 40)).toBe(true);
    const cells = cellsOf(root);
    expect(cells.length).toBe(40);
    expect(cells.every((c) => !c.classList.contains('has-icon'))).toBe(true);
    expect(cells.every((c) => !!c.dataset.sil)).toBe(true);
    // Cold: the queued frames find no bitmap, so still nothing is painted (silhouettes stay).
    runFrames();
    expect(totalDraws).toBe(0);
    // The painter finishes: onReady re-queues the waiting canvases, painted on later frames.
    provider.finish();
    expect(totalDraws).toBe(0);
    runFrames();
    expect(totalDraws).toBeGreaterThanOrEqual(40);
    expect(cells.every((c) => c.classList.contains('has-icon'))).toBe(true);
  });

  it('with a warm cache the open still paints nothing synchronously', () => {
    const items = fortyItems();
    const { screen, provider } = setup(items);
    for (const it of items) provider.ready.add(`${it.baseId}:${it.rarity}`);
    rafQueue.length = 0;
    totalDraws = 0;
    screen.prepare('pause');
    screen.setOpen(true);
    expect(totalDraws).toBe(0);
    runFrames();
    expect(totalDraws).toBeGreaterThanOrEqual(40);
  });

  it('the bag control preselects the newest unseen Magic+ item and marks it seen; Equip is the second tap', () => {
    const items = fortyItems();
    const { screen, calls, metrics, root } = setup(items);
    screen.prepare('bag');
    screen.setOpen(true);
    const newestUnseen = items.filter((i) => !i.flags.seen && i.rarity !== 'common').sort((a, b) => b.acquired.at - a.acquired.at)[0];
    expect(screen.selectedUid).toBe(newestUnseen.uid);
    expect(calls).toContain(`markSeen:${newestUnseen.uid}`);
    const equip = buttonWithMetric(root, 'equip');
    expect(equip.disabled).toBe(false);
    equip.fire('pointerdown', { clientX: 500, clientY: 300 });
    equip.fire('click');
    expect(calls).toContain(`equip:${newestUnseen.uid}:`);
    expect(metrics.some((m) => m.kind === 'tap' && m.target === 'equip')).toBe(true);
    expect(screen.selectedUid).toBeNull();
  });

  it('two taps from the bag: tap a cell (tap 1) → Equip (tap 2)', () => {
    const items = fortyItems();
    const { screen, calls, root } = setup(items);
    screen.prepare('pause');
    screen.setOpen(true);
    const cells = cellsOf(root);
    cells[5].fire('click');
    expect(screen.selectedUid).toBe(items[5].uid);
    buttonWithMetric(root, 'equip').fire('click');
    expect(calls).toContain(`equip:${items[5].uid}:`);
  });

  it('dead taps: a pointer-down in the thumb column off any control counts; the far side never does', () => {
    const { screen, metrics, root } = setup(fortyItems());
    screen.prepare('pause');
    screen.setOpen(true);
    const l = screen.currentLayout!;
    metrics.length = 0;
    root.fire('pointerdown', { clientX: l.thumb.x + 2, clientY: l.status.y + 2 });
    expect(metrics).toEqual([expect.objectContaining({ kind: 'tap', screen: 'inventory', target: null })]);
    metrics.length = 0;
    root.fire('pointerdown', { clientX: l.detail.x + 10, clientY: l.detail.y + 10 });
    expect(metrics).toEqual([]);
  });

  it('✕ closes; Escape (back) closes', () => {
    const { screen, closed, root } = setup(fortyItems());
    screen.prepare('pause');
    screen.setOpen(true);
    buttonWithMetric(root, 'close').fire('click');
    expect(closed()).toBe(1);
    screen.back();
    expect(closed()).toBe(2);
  });
});
