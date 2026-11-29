/**
 * Fix round 2, UI-2 (SPEC §7.5, TEST_PLAN manual tooltip checklist "the affix block fully above the fold"): every
 * Inc 1 Rare has exactly 4 affixes and every Inc 1 weapon is two-handed; with the kind line (2 rows with "Requires
 * Lv N") and the weapon line (2 rows) before the affixes and a 3-row "vs equipped <long Magic name> …" compare line,
 * the 4th affix of a two-hander Rare fell under the fade or below the tooltip at 874 × 402 and 852 × 393. Now the
 * affix list follows the rarity line directly (before the kind and base lines; implicits and drawbacks after the base
 * line) and the compare "against" line is one row with an ellipsis. Browser measurements are in the fix report; this
 * file pins the DOM order the real InventoryScreen builds, the one-row CSS rule and the plain-text order.
 *
 * The suite runs in Node without a DOM library, so this file carries a minimal fake document (the subset the
 * InventoryScreen and dom.ts touch; same approach as tests/ui-first-open.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fs, path, REPO_ROOT } from './helpers/node';
import type { ItemIconProvider } from '../src/app/contracts';
import { Rng, hash32, hashString64 } from '../src/core/rng';
import type { CellMarkers, CompareModel, ProfileView } from '../src/meta/types';
import { BAG_SIZE } from '../src/meta/types';
import { isTwoHandedItem } from '../src/sim/items/equip';
import { droppableBases, rollItem } from '../src/sim/items/roll';
import type { ItemInstance } from '../src/sim/items/types';
import { compareBlock } from '../src/ui/items/compare';
import { IconHub } from '../src/ui/items/icons';
import { tooltipModel, tooltipText } from '../src/ui/items/tooltip';
import { InventoryScreen, type InventoryHost } from '../src/ui/screens/InventoryScreen';
import type { InventoryActions, OpResult } from '../src/ui/types';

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
  getContext(): { drawImage(): void; clearRect(): void } { return { drawImage() {}, clearRect() {} }; }
  focus(): void {}
  blur(): void {}
  getClientRects(): unknown[] { return [1]; }
  all(): FakeEl[] { return this.children.flatMap((c) => [c, ...c.all()]); }
}

class FakeDoc {
  createElement(tag: string): FakeEl { return new FakeEl(tag, this); }
}

const fakeWin = {
  innerWidth: 874,
  innerHeight: 402,
  requestAnimationFrame(): number { return 1; },
  cancelAnimationFrame(): void {},
  addEventListener(): void {},
  removeEventListener(): void {},
  getComputedStyle: () => ({ paddingTop: '0px', paddingRight: '62px', paddingBottom: '21px', paddingLeft: '62px' }),
};

let savedDoc: unknown;
beforeAll(() => {
  savedDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = new FakeDoc();
});
afterAll(() => {
  (globalThis as { document?: unknown }).document = savedDoc;
});

// ───────────────────────────── fixtures ─────────────────────────────

/** A realistic Courtyard two-hander Rare (item level 5, 4 affixes) and a worn 2-affix Magic weapon. */
function items(): { rare: ItemInstance; worn: ItemInstance } {
  const two = droppableBases('inc1').filter((b) => b.slot === 'weapon');
  const roll = (k: number, rarity: 'rare' | 'magic', ilvl: number, baseId: string): ItemInstance => {
    const it = rollItem(new Rng(hash32(0xF1C2, k)), {
      uid: hashString64(`fix2-order:${k}`), rarity, itemLevel: ilvl, source: 'kill', areaId: 'courtyard', areaLevel: 4, heroLevel: 5, playSec: 600, baseId,
    });
    return { ...it, flags: { favourite: false, junk: false, seen: true } };
  };
  return { rare: roll(1, 'rare', 5, two[0].id), worn: roll(2, 'magic', 4, two[two.length - 1].id) };
}

function setup(rare: ItemInstance, worn: ItemInstance) {
  const bag: (ItemInstance | null)[] = new Array<ItemInstance | null>(BAG_SIZE).fill(null);
  bag[0] = rare;
  const cmp: CompareModel = { uid: rare.uid, slot: 'weapon', replaces: [worn], strikeDelta: 0.12, toughnessDelta: 0.01, verdict: 'upgrade', unequips: null, blocked: null };
  const markers = (uid: string): CellMarkers | null => (uid === rare.uid ? { compare: 'upgrade', unseen: false, levelUnmet: false, junk: false, favourite: false } : null);
  const view: ProfileView = {
    heroId: 'h', hero: { level: 5, xp: 10, xpToNext: 300, strike: 30, toughness: 200, life: 180, armour: 40 },
    equipped: { weapon: worn }, bag, recovered: [], wallet: { ash: 3, embers: 0, tears: 0 }, glyphs: {}, stash: null, journal: null,
    saveHealth: 'ok', loadoutVersion: 1, isDebug: false, compare: (uid) => (uid === rare.uid ? cmp : null), markers,
  };
  const ok = (): OpResult => ({ ok: true });
  const actions = new Proxy({}, { get: () => ok }) as unknown as InventoryActions;
  const provider: ItemIconProvider = {
    source: 'procedural', onReady: null, keyOf: (r) => r.baseId, icon: () => null, glyph: () => null, warm: () => undefined,
  };
  const hub = new IconHub(fakeWin as unknown as Window);
  hub.setProvider(provider);
  const host: InventoryHost = { view: () => view, actions, close: () => undefined, metric: () => undefined, playSec: () => 42, icons: hub, leftHanded: () => false };
  const screen = new InventoryScreen(host, fakeWin as unknown as Window);
  return { screen, root: screen.el as unknown as FakeEl, cmp };
}

const byClass = (root: FakeEl, cls: string): FakeEl => root.all().find((e) => e.classList.contains(cls))!;

describe('UI-2: a 4-affix Rare shows its affixes right after the rarity line; the compare line is one row', () => {
  const { rare, worn } = items();

  it('the fixture is the reported case: a two-handed Rare with 4 affixes, an implicit, and a worn Magic weapon', () => {
    expect(rare.rarity).toBe('rare');
    expect(rare.affixes.length).toBe(4);
    expect(isTwoHandedItem(rare)).toBe(true);
    expect(worn.rarity).toBe('magic');
    expect(tooltipModel(rare, 5).base).toContain('Weapon damage');
  });

  it('InventoryScreen detail order: title, rarity, affixes, kind, base, implicits/drawbacks, footer, provenance', () => {
    const { screen, root, cmp } = setup(rare, worn);
    screen.prepare('pause');
    screen.setOpen(true);
    const cell = root.all().filter((e) => e.classList.contains('hc-cell'))[0];
    cell.fire('click');
    expect(screen.selectedUid).toBe(rare.uid);
    const body = byClass(root, 'hc-tip__body');
    const order = body.children.map((c) => c.className.split(' ').filter((k) => k.startsWith('hc-tip__') && k !== 'hc-tip__lines').join(' '));
    const m = tooltipModel(rare, 5);
    const expected = ['hc-tip__title', 'hc-tip__rarity', 'hc-tip__affixes', 'hc-tip__kind', 'hc-tip__base'];
    if (m.implicits.length + m.drawbacks.length > 0) expected.push('hc-tip__fixed');
    expected.push('hc-tip__foot', 'hc-tip__found');
    expect(order).toEqual(expected);
    expect(byClass(root, 'hc-tip__affixes').children.length).toBe(4);
    // The compare "against" line names the worn Magic in full (DOM text and title); CSS keeps it on one row.
    const against = byClass(root, 'hc-cmp__against');
    expect(against.textContent).toBe(compareBlock(cmp).against);
    expect(against.textContent).toContain('Magic');
    expect(against.getAttribute('title')).toBe(against.textContent);
  });

  it('inventory.css keeps the "against" line on one row with an ellipsis', () => {
    const css = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/styles/inventory.css'), 'utf8');
    const rule = /\.hc-cmp__against\s*\{([^}]*)\}/.exec(css);
    expect(rule, '.hc-cmp__against rule').not.toBeNull();
    const body = rule![1];
    expect(body).toMatch(/white-space:\s*nowrap/);
    expect(body).toMatch(/overflow:\s*hidden/);
    expect(body).toMatch(/text-overflow:\s*ellipsis/);
  });

  it('tooltipText (snapshot and screen-reader text) follows the same order', () => {
    const m = tooltipModel(rare, 5);
    const lines = tooltipText(m).split('\n');
    const firstAffix = lines.findIndex((l) => l.includes(m.affixes[0].value));
    const lastAffix = lines.findIndex((l) => l.includes(m.affixes[3].value));
    const kind = lines.indexOf(`  ${m.kind}`);
    const base = lines.indexOf(`  ${m.base}`);
    expect(firstAffix).toBe(1);
    expect(lastAffix).toBe(4);
    expect(kind).toBe(5);
    expect(base).toBe(6);
  });
});
