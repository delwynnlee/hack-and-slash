/**
 * Owner report after M2 Inc 1 ("end game screen spillover", iPhone, 874 × 402 landscape with 62 / 62 / 0 / 21 pt
 * safe-area insets, Iowan Old Style): on the courtyard results card the long best-find value ("Mauling Watch Halberd
 * of the Breaker") squeezed the table's label column, so "Encounters cleared", "Damage dealt", "Damage taken" and
 * "Items found" wrapped onto two lines and the last row ("Experience +78 XP") ran under the card's bottom border.
 * Headless checks missed it: insets 0 and the narrower Liberation Serif.
 *
 * The card is now a <dl> of flex rows: a label never wraps, a multi-part value (items by rarity, currency, XP) wraps
 * only between its parts, the best find wraps to at most two lines, and the list scrolls inside the card only as a
 * safety net. (Round 2, independent check: a one-line ellipsized find cut the owner's own "Mauling Watch Halberd of
 * the Breaker" on the device, 239 pt in Iowan against ≈ 215–231 pt of room, and the find tile cut it too, so the full
 * name was shown nowhere.) This file checks the row model, the row DOM and the CSS contract that makes that true, that
 * the worst case carries the longest title the content can roll, that the owner's find fits the find box in Iowan with
 * 10 % to spare, and a height budget from the CSS numbers with the worst-case line counts measured in the browser with
 * DejaVu Serif (wider than Iowan) at 852 × 393 / 59 pt. The browser geometry checks are `__hcUi.resultsCheck()`
 * (ui-preview.html) and the smoke's spoils pass (`resultsFitPass`); the owner's iPhone still needs a look.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fs, path, REPO_ROOT } from './helpers/node';
import { courtyardRowEl, courtyardRows } from '../src/ui/screens/ResultsScreen';
import type { RunSummary, SpoilsSummary } from '../src/ui/types';
import { ownerRunSpoils, WORST_FIND_NAME, worstSpoils } from '../src/ui/previewData';
import { allBases, allNamed } from '../src/sim/items/catalog';
import { eligibleFamilies } from '../src/sim/items/eligibility';

const resultsCss = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/styles/results.css'), 'utf8');
const menusCss = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/styles/menus.css'), 'utf8');
const inventoryCss = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/styles/inventory.css'), 'utf8');

/** The body of the rule whose selector list is exactly `selector`. */
function rule(css: string, selector: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\n|\\})\\s*${esc}\\s*\\{([^}]*)\\}`).exec(css);
  expect(m, `rule ${selector}`).not.toBeNull();
  return m![1];
}

function decl(css: string, selector: string, prop: string): string {
  const m = new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+);`).exec(rule(css, selector));
  expect(m, `${selector} { ${prop} }`).not.toBeNull();
  return m![1].trim();
}

/** `font: [style] weight SIZEpx/LH family` → size and line height in px. */
function font(css: string, selector: string): { px: number; line: number } {
  const m = /(\d+(?:\.\d+)?)px\s*\/\s*(\d+(?:\.\d+)?)/.exec(decl(css, selector, 'font'));
  expect(m, `${selector} font`).not.toBeNull();
  return { px: Number(m![1]), line: Number(m![1]) * Number(m![2]) };
}

/** px values of a padding / margin shorthand → [top, right, bottom, left]. */
function box(value: string): [number, number, number, number] {
  const v = value.split(/\s+/).map((x) => (x === '0' ? 0 : Number(/^(\d+(?:\.\d+)?)px$/.exec(x)?.[1] ?? NaN)));
  expect(v.every((x) => Number.isFinite(x)), value).toBe(true);
  const [t, r = t, b = t, l = r] = v;
  return [t, r, b, l];
}

const summary = (outcome: RunSummary['outcome'], spoils: SpoilsSummary = worstSpoils()): RunSummary => ({
  outcome, wave: outcome === 'victory' ? 6 : 4, totalWaves: 6, encountersCleared: outcome === 'victory' ? 6 : 3, timeSec: 3734,
  kills: 1204, damageDealt: 48_215, damageTaken: 12_870, highestHit: 4912, potionsUsed: 26, dodges: 287, tier: 'hollow', newRecord: false,
  kind: 'courtyard', spoils, runId: 'fit', areaLevel: 12,
});

describe('courtyard results rows (SPEC §7.11 order; values split into unbreakable parts)', () => {
  it('worst case: every row, parts never carry their own separators, numbers grouped', () => {
    const rows = courtyardRows(summary('defeat'));
    expect(rows.map((r) => r.label)).toEqual(['Time', 'Encounters cleared', 'Foes slain', 'Damage dealt', 'Damage taken', 'Items found', 'Currency', 'Best find', 'Experience']);
    expect(rows.map((r) => r.kind)).toEqual(['stat', 'stat', 'stat', 'stat', 'stat', 'rarity', 'list', 'find', 'list']);
    const v = (label: string): string[] => rows.find((r) => r.label === label)!.parts.map((p) => p.text);
    expect(v('Time')).toEqual(['1:02:14']);
    expect(v('Encounters cleared')).toEqual(['3 of 6']);
    expect(v('Damage dealt')).toEqual(['48\u202f215']);
    expect(v('Items found')).toEqual(['3 Common', '2 Magic', '1 Rare', '1 Legendary', '1 Mythic', '1 Set']);
    expect(rows[5].parts.map((p) => p.rarity)).toEqual(['common', 'magic', 'rare', 'legendary', 'mythic', 'set']);
    expect(v('Currency')).toEqual(['+1\u202f248 Grave Ash', '+37 Oath Embers', "+12 Martyr's Tears"]);
    expect(rows[7].parts).toEqual([{ text: WORST_FIND_NAME, rarity: 'magic' }]);
    expect(v('Experience')).toEqual(['+12\u202f480 XP', '2 levels gained']);
    for (const r of rows) for (const p of r.parts) expect(p.text).not.toContain('·');
    // Grouped digits use the narrow NO-BREAK space (ui/format.ts), so a number never splits across lines.
    expect(v('Damage dealt')[0]).not.toMatch(/\d \d/);
  });

  it('the owner\'s run (defeat in encounter 4, one Magic, Grave Ash, a best find, no level) and an empty run', () => {
    const owner = courtyardRows(summary('defeat', ownerRunSpoils()));
    expect(owner.map((r) => [r.label, r.parts.map((p) => p.text).join(' | ')])).toEqual([
      ['Time', '1:02:14'], ['Encounters cleared', '3 of 6'], ['Foes slain', '1\u202f204'], ['Damage dealt', '48\u202f215'], ['Damage taken', '12\u202f870'],
      ['Items found', '1 Magic'], ['Currency', '+8 Grave Ash'], ['Best find', 'Mauling Watch Halberd of the Breaker'], ['Experience', '+78 XP'],
    ]);
    const empty = courtyardRows({ ...summary('victory'), spoils: undefined });
    expect(empty.map((r) => r.label)).toEqual(['Time', 'Encounters cleared', 'Foes slain', 'Damage dealt', 'Damage taken', 'Items found', 'Experience']);
    expect(empty[1].parts[0].text).toBe('6 of 6');
    expect(empty[5]).toEqual({ label: 'Items found', kind: 'stat', parts: [{ text: 'None' }] });
  });
});

// ───────── the row DOM (a minimal fake document: only what dom.ts `h` and courtyardRowEl touch) ─────────

class FakeEl {
  className = '';
  readonly attrs = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  kids: (FakeEl | string)[] = [];
  constructor(readonly tagName: string) {}
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  append(...c: (FakeEl | string)[]): void { this.kids.push(...c); }
  set textContent(v: string) { this.kids = [v]; }
  get textContent(): string { return this.kids.map((k) => (typeof k === 'string' ? k : k.textContent)).join(''); }
  els(): FakeEl[] { return this.kids.filter((k): k is FakeEl => typeof k !== 'string'); }
}

describe('courtyard row DOM: <div.hc-cy__row><dt.hc-cy__k/><dd.hc-cy__v/></div>', () => {
  const g = globalThis as unknown as { document?: unknown };
  const saved = g.document;
  beforeAll(() => { g.document = { createElement: (t: string) => new FakeEl(t.toUpperCase()) }; });
  afterAll(() => { g.document = saved; });
  const el = (r: ReturnType<typeof courtyardRows>[number]): FakeEl => courtyardRowEl(r) as unknown as FakeEl;

  it('every row: a label cell and a value cell of its kind; parts are spans separated only by spaces', () => {
    for (const r of courtyardRows(summary('defeat'))) {
      const row = el(r);
      expect(row.tagName).toBe('DIV');
      expect(row.className).toBe('hc-cy__row');
      expect(row.attrs.get('data-kind')).toBe(r.kind);
      const [k, v] = row.els();
      expect(k.tagName).toBe('DT');
      expect(k.className).toBe('hc-cy__k');
      expect(k.textContent).toBe(r.label);
      expect(v.tagName).toBe('DD');
      expect(v.className).toBe(`hc-cy__v hc-cy__v--${r.kind}`);
      if (r.kind === 'find') continue;
      expect(v.kids.filter((x) => typeof x === 'string')).toEqual(new Array(r.parts.length - 1).fill(' '));
      expect(v.els().map((p) => p.className)).toEqual(r.parts.map((p) => (p.rarity ? 'hc-cy__part hc-cy__rc' : 'hc-cy__part')));
      expect(v.els().map((p) => p.textContent)).toEqual(r.parts.map((p) => p.text));
    }
  });

  it('the rarity chips and the best find carry their rarity and its shape (colour is never alone)', () => {
    const rows = courtyardRows(summary('victory'));
    const chips = el(rows[5]).els()[1].els();
    expect(chips.map((c) => c.attrs.get('data-r'))).toEqual(['common', 'magic', 'rare', 'legendary', 'mythic', 'set']);
    expect(chips.every((c) => c.els()[0]?.className === 'hc-shape')).toBe(true);
    const find = el(rows[7]).els()[1];
    expect(find.dataset.r).toBe('magic');
    expect(find.els()[0].className).toBe('hc-shape');
    expect(find.textContent).toBe(WORST_FIND_NAME);
  });
});

describe('results.css: the card cannot spill (one-line labels, wrapping only between parts, a two-line find)', () => {
  it('labels never wrap or shrink; values shrink and wrap between unbreakable parts; the find wraps to two lines', () => {
    expect(decl(resultsCss, '.hc-cy__k', 'white-space')).toBe('nowrap');
    expect(decl(resultsCss, '.hc-cy__k', 'flex')).toBe('none');
    expect(decl(resultsCss, '.hc-cy__row', 'display')).toBe('flex');
    expect(decl(resultsCss, '.hc-cy__v', 'min-width')).toBe('0');
    expect(decl(resultsCss, '.hc-cy__v', 'flex')).toMatch(/^0 1 /);
    expect(decl(resultsCss, '.hc-cy__part', 'white-space')).toBe('nowrap');
    expect(decl(resultsCss, '.hc-cy__part', 'display')).toBe('inline-block');
    // Round 2: the owner's own find was cut by the one-line ellipsis; it now wraps, clamped only past two lines.
    expect(decl(resultsCss, '.hc-cy__v--find', 'white-space')).toBe('normal');
    expect(decl(resultsCss, '.hc-cy__v--find', 'display')).toBe('-webkit-box');
    expect(decl(resultsCss, '.hc-cy__v--find', '-webkit-box-orient')).toBe('vertical');
    expect(decl(resultsCss, '.hc-cy__v--find', '-webkit-line-clamp')).toBe('2');
    expect(decl(resultsCss, '.hc-cy__v--find', 'overflow')).toBe('hidden');
    // The prompt's find tiles: a long first word must not widen a tile and push the third past the safe area.
    expect(decl(resultsCss, '.hc-cy__finds', 'grid-template-columns')).toBe('repeat(3, minmax(0, 1fr))');
  });

  it('the card is bounded by its grid area and only the list scrolls (safety net)', () => {
    expect(decl(resultsCss, '.hc-cy__stats', 'display')).toBe('flex');
    expect(decl(resultsCss, '.hc-cy__stats', 'flex-direction')).toBe('column');
    expect(decl(resultsCss, '.hc-cy__stats', 'max-height')).toBe('100%');
    expect(decl(resultsCss, '.hc-cy__list', 'min-height')).toBe('0');
    expect(decl(resultsCss, '.hc-cy__list', 'overflow-y')).toBe('auto');
    expect(decl(resultsCss, '.hc-cy', 'padding')).toBe('4px var(--hc-safe-right) var(--hc-safe-bottom) var(--hc-safe-left)');
  });

  it('no card text below 12 px', () => {
    for (const sel of ['.hc-cy__k', '.hc-cy__v', '.hc-cy__sub', '.hc-cy__title']) expect(font(resultsCss, sel).px).toBeGreaterThanOrEqual(12);
    expect(font(menusCss, '.hc-eyebrow').px).toBeGreaterThanOrEqual(12);
  });

  /**
   * Line counts of the worst case (every rarity, three currencies, 5-digit XP and levels gained, the longest title,
   * defeat sub-line) measured with DejaVu Serif at 852 × 393 / 59 pt (`__hcUi.resultsCheck()`, worst=1): sub-line 2,
   * Items found 3, Currency 3, Best find 2 (the clamp), every other row 1. The budget is the card's height from the CSS
   * numbers; it must leave ≥ 8 px of the height between the grid's 4 px top padding and the 21 pt bottom inset at both
   * iPhone sizes.
   */
  it('height budget: the worst-case card fits 402 and 393 pt less the 4 px top and 21 pt bottom inset, with ≥ 8 px to spare', () => {
    const rows = courtyardRows(summary('defeat'));
    const findLines = Number(decl(resultsCss, '.hc-cy__v--find', '-webkit-line-clamp'));
    const lines = rows.map((r) => (r.kind === 'rarity' ? Math.ceil(r.parts.length / 2) : r.label === 'Currency' ? r.parts.length : r.kind === 'find' ? findLines : 1));
    expect(lines).toEqual([1, 1, 1, 1, 1, 3, 3, 2, 1]);
    const [padT, , padB] = box(decl(resultsCss, '.hc-cy__stats', 'padding'));
    const border = 2 * Number(/^(\d+)px/.exec(decl(menusCss, '.hc-panel', 'border'))![1]);
    const eyebrow = font(menusCss, '.hc-eyebrow').line;
    const [titleT, , titleB] = box(decl(resultsCss, '.hc-cy__title', 'margin'));
    const title = font(resultsCss, '.hc-cy__title').line + titleT + titleB;
    const [subT, , subB] = box(decl(resultsCss, '.hc-cy__sub', 'margin'));
    const sub = 2 * font(resultsCss, '.hc-cy__sub').line + subT + subB;
    const [rowT, , rowB] = box(decl(resultsCss, '.hc-cy__row', 'padding'));
    const rule = Number(/^(\d+)px/.exec(decl(resultsCss, '.hc-cy__row + .hc-cy__row', 'border-top'))![1]);
    const line = Math.max(font(resultsCss, '.hc-cy__k').line, font(resultsCss, '.hc-cy__v').line);
    const list = lines.reduce((a, n) => a + n * line + rowT + rowB, 0) + (rows.length - 1) * rule;
    const card = border + padT + padB + eyebrow + title + sub + list;
    for (const h of [402, 393]) {
      const room = h - 4 - 21;
      expect(card, `${h} pt: card ${card.toFixed(1)} px of ${room}`).toBeLessThanOrEqual(room - 8);
    }
  });
});

describe('the best find is shown in full (round 2: the owner\'s own find was cut on the iPhone)', () => {
  /** The longest title an item can carry: Magic "<prefix> <base> <suffix>" (describe.ts itemTitle) or a named item. */
  function longestTitle(): string {
    const longest = (names: readonly string[]): string => names.reduce((a, n) => (n.length > a.length ? n : a), '');
    let out = longest(allNamed().map((n) => n.name));
    for (const b of allBases()) {
      const pre = longest(eligibleFamilies(b, { itemLevel: 100, kind: 'prefix' }).map((f) => f.name));
      const suf = longest(eligibleFamilies(b, { itemLevel: 100, kind: 'suffix' }).map((f) => f.name));
      for (const n of b.names) {
        const t = [pre, n, suf].filter((x) => x.length > 0).join(' ');
        if (t.length > out.length) out = t;
      }
    }
    return out;
  }

  it('the worst case (preview, fit checks, budget) carries the longest title the content can roll', () => {
    const w = worstSpoils();
    const best = w.items.find((i) => i.uid === w.bestFindUid);
    expect(best?.name).toBe(WORST_FIND_NAME);
    expect(WORST_FIND_NAME.length).toBeGreaterThanOrEqual(longestTitle().length);
    // The smoke's in-page fit check carries its own copy (page.evaluate cannot import).
    const smoke = fs.readFileSync(path.join(REPO_ROOT, 'scripts/smoke/spoils.mjs'), 'utf8');
    expect(smoke).toContain(`const LONGEST_TITLE = '${WORST_FIND_NAME}';`);
  });

  /**
   * The find box from the CSS numbers at both §7.1 reference sizes: viewport − both side insets − thumb column − grid
   * gap − card margins − card padding − card border − "Best find" label − row gap. The owner's name and label widths
   * are measured on their iPhone screenshot (Iowan Old Style: 239.0 pt at 600 13 px; label 49.7 pt at 400 13 px); the
   * name gets 10 % on top plus the rarity shape. Greedy wrapping into L lines fits when the text is at most
   * L × box − (L − 1) × its longest word (estimated from the name's average letter width, ×1.25 for capitals).
   * The one-line ellipsis allowed L = 1: 278 pt into 246 / 230 pt, so this failed before the fix.
   */
  it("the owner's \"Mauling Watch Halberd of the Breaker\" fits the find box in Iowan with 10 % to spare at 874 × 402 / 62 and 852 × 393 / 59", () => {
    const name = ownerRunSpoils().items[0].name;
    expect(name).toBe('Mauling Watch Halberd of the Breaker');
    const IOWAN_NAME = 239.0, IOWAN_LABEL = 49.7, SPARE = 1.1;
    const column = Number(/(\d+)px\s*$/.exec(decl(resultsCss, '.hc-cy', 'grid-template-columns'))![1]);
    const gap = Number(/^(\d+)px$/.exec(decl(resultsCss, '.hc-cy', 'gap'))![1]);
    const [, mR, , mL] = box(decl(resultsCss, '.hc-cy__stats', 'margin'));
    const [, pR, , pL] = box(decl(resultsCss, '.hc-cy__stats', 'padding'));
    const border = 2 * Number(/^(\d+)px/.exec(decl(menusCss, '.hc-panel', 'border'))![1]);
    const rowGap = Number(/^(\d+)px$/.exec(decl(resultsCss, '.hc-cy__row', 'gap'))![1]);
    const shape = Number(/^(\d+)px$/.exec(decl(inventoryCss, '.hc-shape', 'width'))![1])
      + box(decl(resultsCss, '.hc-cy__v--find .hc-shape', 'margin-right'))[0];
    const lines = decl(resultsCss, '.hc-cy__v--find', 'white-space') === 'nowrap' ? 1 : Number(decl(resultsCss, '.hc-cy__v--find', '-webkit-line-clamp'));
    const need = IOWAN_NAME * SPARE + shape;
    const word = Math.max(...name.split(' ').map((w) => w.length)) * (IOWAN_NAME / name.length) * 1.25 * SPARE;
    for (const [W, inset] of [[874, 62], [852, 59]]) {
      const findBox = W - 2 * inset - column - gap - mL - mR - pL - pR - border - IOWAN_LABEL - rowGap;
      const room = lines * findBox - (lines - 1) * word;
      expect(need, `${W} pt: ${need.toFixed(1)} pt of name into ${lines} × ${findBox.toFixed(1)} pt`).toBeLessThanOrEqual(room);
    }
  });
});
