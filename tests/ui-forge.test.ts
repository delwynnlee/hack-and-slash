/**
 * Forge (SPEC §7.1, §7.9; M2_PLAN §3.8 `ui-forge`): the pure layout (`ui/expedition/layout.ts forgeLayout`) — tabs, the
 * 8 × 5 grid and the action bar inside the thumb column at both reference sizes × both hands, ≥ 44 × 44 pt, no overlaps,
 * nothing below the usable bottom; the wallet and detail on the far side — and the pure model (`ui/expedition/forge.ts`):
 * Salvage selection rules (favourites never, Select junk, All Commons), the exact armed label from the quote, the
 * save-failing refusal; Enhance before → after rows, the button from the exact quote, the ladder from ENHANCE_COSTS, the
 * absent-member defaults, and the C7 Forge decisions (SPEC §9 (d): an Enhance with an affordable alternative, and every
 * Rare+ item salvaged); the save-health guards are the UI's own (tested with quotes that do not block): failing
 * disables Salvage and Enhance, read-only locks both, and the wallet seal names the state.
 */
import { describe, expect, it } from 'vitest';
import { READ_ONLY_NEWER_TEXT, READ_ONLY_OTHER_TAB_TEXT } from '../src/app/profile/ProfileService';
import { ENHANCE_COSTS, ENHANCE_MAX } from '../src/content/items/rules';
import type { ProfileView } from '../src/meta/types';
import {
  commonSelection, costText, ENHANCE_FAILING, enhanceAlternative, enhanceDetail, enhanceLadder, enhanceRows, FORGE_READ_ONLY, FORGE_READ_ONLY_OTHER_TAB, forgeCells, forgeSeal,
  gainText, junkSelection, pruneSelection, SALVAGE_FAILING, salvageBar, salvageDecisions, salvageSummary, shortCost, toggleSelection, walletText,
} from '../src/ui/expedition/forge';
import { forgeControls, forgeLayout } from '../src/ui/expedition/layout';
import { INV, overlaps, type Rect } from '../src/ui/items/layout';
import { sampleInc2Item } from './fixtures/items/sampleInc2';
import { chapelProfileView, recoveredProfileView, sampleProfileView } from './fixtures/profileView';

const SIZES = [
  { name: '874 x 402 (iPhone 17 Pro)', width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 }, thumbR: [432, 812], thumbL: [62, 442] },
  { name: '852 x 393 (6.1" class)', width: 852, height: 393, safe: { top: 0, left: 59, right: 59, bottom: 21 }, thumbR: [413, 793], thumbL: [59, 439] },
] as const;

const inside = (r: Rect, box: Rect): boolean => r.x >= box.x - 1e-9 && r.x + r.w <= box.x + box.w + 1e-9 && r.y >= box.y - 1e-9 && r.y + r.h <= box.y + box.h + 1e-9;
const bagItems = (v: ProfileView) => v.bag.filter((c): c is NonNullable<typeof c> => c !== null);

describe('Forge layout: thumb column, both reference sizes, both hands', () => {
  for (const s of SIZES) {
    for (const leftHanded of [false, true]) {
      const hand = leftHanded ? 'left-handed' : 'right-handed';
      const l = forgeLayout({ width: s.width, height: s.height, safe: s.safe, leftHanded });
      const bottom = s.height - s.safe.bottom;

      it(`${s.name}, ${hand}: thumb column x range; grid = the inventory's 8 × 5 at pitch 44`, () => {
        const [x0, x1] = leftHanded ? s.thumbL : s.thumbR;
        expect([l.thumb.x, l.thumb.x + l.thumb.w]).toEqual([x0, x1]);
        expect([l.grid.w, l.grid.h]).toEqual([INV.COLS * INV.PITCH, INV.ROWS * INV.PITCH]);
        expect(l.cells).toHaveLength(40);
        expect(l.cells[1].x).toBeGreaterThan(l.cells[0].x);
        expect(l.cells[8].y).toBeGreaterThan(l.cells[0].y);
      });

      for (const tab of ['salvage', 'enhance'] as const) {
        it(`${s.name}, ${hand}, ${tab}: every control ≥ 44 × 44, inside the column, above the bottom, no overlaps`, () => {
          const list = forgeControls(l, tab);
          expect(list.length).toBe(5 + 40 + (tab === 'salvage' ? 3 : 1));
          for (const { id, r } of list) {
            expect(r.w, id).toBeGreaterThanOrEqual(44);
            expect(r.h, id).toBeGreaterThanOrEqual(44);
            expect(inside(r, l.thumb), `${id} inside the thumb column`).toBe(true);
            expect(r.y + r.h, id).toBeLessThanOrEqual(bottom);
            expect(r.y, id).toBeGreaterThanOrEqual(s.safe.top + 4);
          }
          for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
            expect(overlaps(list[i].r, list[j].r), `${list[i].id} / ${list[j].id}`).toBe(false);
          }
        });
      }

      it(`${s.name}, ${hand}: wallet and detail are far-side read-only boxes; the status line stays above the bottom`, () => {
        for (const r of [l.wallet, l.detail]) {
          expect(overlaps(r, l.thumb)).toBe(false);
          expect(r.y + r.h).toBeLessThanOrEqual(bottom);
        }
        expect(l.detail.h).toBeGreaterThan(250);
        expect(l.status.y + l.status.h).toBeLessThanOrEqual(bottom);
        expect(inside(l.status, l.thumb)).toBe(true);
        expect(l.tabs[1].x).toBeGreaterThan(l.tabs[0].x);
        expect(l.salvageBar[2].x).toBeGreaterThan(l.salvageBar[0].x);
      });
    }
  }
});

describe('Forge model: words', () => {
  it('gains and costs ("+31 Ash · +1 Ember", "1 000 Grave Ash + 5 Oath Embers")', () => {
    expect(gainText({ ash: 31, embers: 1 })).toBe('+31 Ash · +1 Ember');
    expect(gainText({ ash: 4, embers: 2, tears: 0 })).toBe('+4 Ash · +2 Embers');
    expect(gainText({})).toBe('');
    expect(costText({ ash: 250, embers: 0 })).toBe('250 Grave Ash');
    expect(costText(ENHANCE_COSTS[9])).toMatch(/^1.000 Grave Ash \+ 5 Oath Embers$/);
    expect(shortCost(ENHANCE_COSTS[5])).toBe('360 Ash + 1 Ember');
    expect(walletText(chapelProfileView())).toBe('Grave Ash 47 · Oath Embers 2');
  });

  it('the ladder +1…+10 reads ENHANCE_COSTS (10 n² Ash, n − 5 Embers from +6) with done / next / later', () => {
    const l = enhanceLadder(2);
    expect(l).toHaveLength(ENHANCE_MAX);
    expect(l.map((x) => x.state)).toEqual(['done', 'done', 'next', 'later', 'later', 'later', 'later', 'later', 'later', 'later']);
    expect(l[0].cost).toBe('10 Ash');
    expect(l[4].cost).toBe('250 Ash');
    expect(l[9].cost).toMatch(/^1.000 Ash \+ 5 Embers$/);
  });
});

describe('Forge model: Salvage', () => {
  const v = chapelProfileView();

  it('cells: the bag; favourites dimmed and not selectable ("Favourite"); empty cells inert', () => {
    const cells = forgeCells(v, 'salvage', 'worn');
    expect(cells).toHaveLength(40);
    const fav = cells.find((c) => c.item?.flags.favourite);
    expect(fav).toBeDefined();
    expect([fav?.selectable, fav?.reason, fav?.dim]).toEqual([false, 'Favourite', true]);
    const other = cells.find((c) => c.item && !c.item.flags.favourite);
    expect(other?.selectable).toBe(true);
    expect(cells.filter((c) => !c.item).every((c) => !c.selectable)).toBe(true);
    // Salvage ignores the Worn view: always the bag.
    expect(cells.map((c) => c.uid)).toEqual(v.bag.map((c) => c?.uid ?? null));
  });

  it('Select junk / All Commons never pick a favourite; toggle and prune keep only selectable bag items', () => {
    const junk = junkSelection(v);
    expect(junk.length).toBeGreaterThan(0);
    for (const u of junk) expect(bagItems(v).find((i) => i.uid === u)?.flags.junk).toBe(true);
    const fav = bagItems(v).find((i) => i.flags.favourite)!;
    const flagged: ProfileView = { ...v, bag: v.bag.map((c) => (c?.uid === fav.uid ? { ...c, flags: { ...c.flags, junk: true }, rarity: 'common' } : c)) };
    expect(junkSelection(flagged)).not.toContain(fav.uid);
    expect(commonSelection(flagged)).not.toContain(fav.uid);
    expect(commonSelection(v).every((u) => bagItems(v).find((i) => i.uid === u)?.rarity === 'common')).toBe(true);
    const cells = forgeCells(v, 'salvage', 'bag');
    expect(toggleSelection([], fav.uid, cells)).toEqual([]);
    const a = bagItems(v).find((i) => !i.flags.favourite)!.uid;
    expect(toggleSelection([], a, cells)).toEqual([a]);
    expect(toggleSelection([a], a, cells)).toEqual([]);
    expect(pruneSelection([a, 'gone'], v)).toEqual([a]);
  });

  it('the armed label is the exact quote: "Salvage n → +Ash · +Embers"; refusals are named', () => {
    const uids = bagItems(v).filter((i) => !i.flags.favourite).map((i) => i.uid);
    const q = v.salvageQuote!(uids);
    const bar = salvageBar(v, uids);
    expect(bar.label).toBe(`Salvage ${q.uids.length} → ${gainText(q.gain)}`);
    expect(bar.disabled).toBe(false);
    expect(bar.quote).toEqual(q);
    const fav = bagItems(v).find((i) => i.flags.favourite)!.uid;
    expect(salvageBar(v, [...uids, fav]).note).toBe('1 kept: Favourite');
    expect(salvageSummary(v, uids).head).toBe(`Salvage ${uids.length}`);
    expect(salvageSummary(v, uids).lines[1]).toBe(`Yields ${gainText(q.gain)}`);
  });

  it('nothing selected, only favourites, saving failing, or no quote: the documented states', () => {
    expect(salvageBar(v, [])).toMatchObject({ label: 'Salvage', disabled: true });
    const fav = bagItems(v).find((i) => i.flags.favourite)!.uid;
    expect(salvageBar(v, [fav])).toMatchObject({ disabled: true, note: 'Nothing to salvage' });
    const failing = chapelProfileView({ saveHealth: 'failing' });
    const some = junkSelection(failing);
    expect(salvageBar(failing, some)).toMatchObject({ disabled: true, note: 'Saving is failing — salvage is disabled until it works again' });
    // Absent salvageQuote (Inc 1 views): the action works, without a preview.
    expect(salvageBar(sampleProfileView(), some)).toEqual({ label: `Salvage ${some.length}`, disabled: false, note: null, quote: null });
    expect(salvageBar(null, some).disabled).toBe(true);
  });
});

describe('Forge model: Enhance', () => {
  const v = chapelProfileView();

  it('cells: bag or worn; recovered items are never enhanced here; +10 items name the reason', () => {
    const worn = forgeCells(v, 'enhance', 'worn');
    expect(worn.filter((c) => c.source === 'worn').map((c) => c.uid).sort()).toEqual(Object.values(v.equipped).map((i) => i!.uid).sort());
    const rec = forgeCells(recoveredProfileView(), 'enhance', 'worn').filter((c) => c.source === 'recovered');
    expect(rec.length).toBe(3);
    expect(rec.every((c) => !c.selectable)).toBe(true);
    const ten = sampleInc2Item('enhanced10');
    const withTen: ProfileView = { ...v, bag: [ten, ...v.bag.slice(1)] };
    expect(forgeCells(withTen, 'enhance', 'bag')[0].reason).toBe(`Already +${ENHANCE_MAX}`);
  });

  it('before → after rows grow the base by 3 % per level (the describe numbers)', () => {
    const it3 = sampleInc2Item('enhanced3');
    const rows = enhanceRows(it3, { ...it3, enhance: 4 });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].changed).toBe(true);
    expect(rows[0].label).toMatch(/^(Weapon damage|Armour)$/);
    expect(enhanceRows(it3, it3).every((r) => !r.changed)).toBe(true);
  });

  it('the button and cost come from the exact quote; unaffordable and failing are disabled with the reason', () => {
    const weapon = v.equipped.weapon!;
    const q = v.enhanceQuote!(weapon.uid)!;
    const d = enhanceDetail(v, weapon);
    expect(d.step).toBe(`+${q.from} → +${q.to}`);
    expect(d.cost).toBe(`Cost ${costText(q.cost)}`);
    expect(d.button).toBe(`Enhance +${q.to} · ${shortCost(q.cost)}`);
    expect(d.disabled).toBe(!q.affordable || q.blocked !== null);
    const poor: ProfileView = { ...v, wallet: { ash: 0, embers: 0, tears: 0 } };
    const rich = { ...v, enhanceQuote: (uid: string) => ({ ...v.enhanceQuote!(uid)!, affordable: true, blocked: null }) };
    expect(enhanceDetail(rich, weapon).disabled).toBe(false);
    const broke = { ...poor, enhanceQuote: (uid: string) => ({ ...v.enhanceQuote!(uid)!, affordable: false, blocked: 'Need 10 Grave Ash' }) };
    expect(enhanceDetail(broke, weapon)).toMatchObject({ disabled: true, note: 'Need 10 Grave Ash' });
    const failing = chapelProfileView({ saveHealth: 'failing' });
    expect(enhanceDetail(failing, failing.equipped.weapon!)).toMatchObject({ disabled: true, note: 'Saving is failing — Enhance is disabled until it works again' });
  });

  it('defaults: no hero, no selection, no quote member (Inc 1 view), +10 complete', () => {
    expect(enhanceDetail(null, null)).toMatchObject({ disabled: true, note: 'No hero yet' });
    expect(enhanceDetail(v, null).note).toMatch(/^Pick an item: each level adds 3 % to its base and implicits/);
    const inc1 = sampleProfileView();
    expect(enhanceDetail(inc1, inc1.equipped.weapon!)).toMatchObject({ disabled: true, note: 'Enhance is not available in this build' });
    expect(enhanceDetail(v, sampleInc2Item('enhanced10'))).toMatchObject({ step: '+10 (complete)', disabled: true, note: 'Already +10' });
  });

  it('a Forge decision has an alternative: another item with an affordable quote (none → not a decision)', () => {
    const weapon = v.equipped.weapon!;
    const rich: ProfileView = { ...v, enhanceQuote: (uid: string) => ({ ...v.enhanceQuote!(uid)!, affordable: true, blocked: null }) };
    const alt = enhanceAlternative(rich, weapon.uid);
    expect(alt).not.toBeNull();
    expect(alt).not.toBe(weapon.uid);
    const poor: ProfileView = { ...v, enhanceQuote: (uid: string) => ({ ...v.enhanceQuote!(uid)!, affordable: false, blocked: 'Need' }) };
    expect(enhanceAlternative(poor, weapon.uid)).toBeNull();
    expect(enhanceAlternative(sampleProfileView(), weapon.uid)).toBeNull();
  });
});

describe('Forge model: save health is the UI\'s own guard (SPEC §7.13), whatever the quotes say', () => {
  /** The view with quotes that never block: only the UI's rule can disable the actions. */
  const permissive = (v: ProfileView): ProfileView => ({
    ...v,
    salvageQuote: (u) => ({ ...v.salvageQuote!(u), blocked: null }),
    enhanceQuote: (u) => {
      const q = v.enhanceQuote!(u);
      return q && { ...q, affordable: true, blocked: null };
    },
  });
  const pick = (v: ProfileView): string[] => bagItems(v).filter((i) => !i.flags.favourite).map((i) => i.uid);

  it('saving works: the permissive quotes enable both actions (the control case)', () => {
    const v = permissive(chapelProfileView());
    expect(salvageBar(v, pick(v))).toMatchObject({ disabled: false, note: null });
    expect(enhanceDetail(v, v.equipped.weapon!)).toMatchObject({ disabled: false, note: null });
  });

  it('failing: Salvage and Enhance are disabled with the save reason even when the quote does not block', () => {
    const v = permissive(chapelProfileView({ saveHealth: 'failing' }));
    expect(salvageBar(v, pick(v))).toMatchObject({ disabled: true, note: SALVAGE_FAILING });
    expect(enhanceDetail(v, v.equipped.weapon!)).toMatchObject({ disabled: true, note: ENHANCE_FAILING });
  });

  it('read only: both actions are locked with the read-only reason (not "saving is failing"), as the inventory', () => {
    const v = permissive(chapelProfileView({ saveHealth: 'readOnly' }));
    const bar = salvageBar(v, pick(v));
    expect(bar).toMatchObject({ disabled: true, note: FORGE_READ_ONLY });
    const d = enhanceDetail(v, v.equipped.weapon!);
    expect(d).toMatchObject({ disabled: true, note: FORGE_READ_ONLY, button: 'Enhance' });
    // The preview stays readable: before → after rows and the ladder cost.
    expect(d.rows.length).toBeGreaterThan(0);
    expect(d.cost).toMatch(/^Cost /);
    // No quote member (an Inc 1 view) is locked too.
    const inc1 = { ...sampleProfileView(), saveHealth: 'readOnly' as const };
    expect(salvageBar(inc1, pick(inc1)).disabled).toBe(true);
    expect(enhanceDetail(inc1, inc1.equipped.weapon!).note).toBe(FORGE_READ_ONLY);
  });

  it('read only because another tab wrote the save: both locks say so and ask for a reload (ProfileView.readOnlyCause)', () => {
    const tab: ProfileView = { ...permissive(chapelProfileView({ saveHealth: 'readOnly' })), readOnlyCause: 'otherInstance' };
    expect(salvageBar(tab, pick(tab))).toMatchObject({ disabled: true, note: FORGE_READ_ONLY_OTHER_TAB });
    expect(enhanceDetail(tab, tab.equipped.weapon!)).toMatchObject({ disabled: true, note: FORGE_READ_ONLY_OTHER_TAB, button: 'Enhance' });
    // A newer build's lock, or a view without the member, keeps the newer-version words.
    for (const readOnlyCause of ['newerBuild', null, undefined] as const) {
      const v: ProfileView = { ...permissive(chapelProfileView({ saveHealth: 'readOnly' })), readOnlyCause };
      expect(salvageBar(v, pick(v)).note).toBe(FORGE_READ_ONLY);
      expect(enhanceDetail(v, v.equipped.weapon!).note).toBe(FORGE_READ_ONLY);
    }
    // The same words as the refused action's own reason (app/profile/ProfileService.ts).
    expect([FORGE_READ_ONLY_OTHER_TAB, FORGE_READ_ONLY]).toEqual([READ_ONLY_OTHER_TAB_TEXT, READ_ONLY_NEWER_TEXT]);
  });

  it('the wallet seal: "Not saved" while failing, "Read only", "Debug, not saved"; none when saving works', () => {
    expect(forgeSeal(chapelProfileView())).toBeNull();
    expect(forgeSeal(chapelProfileView({ saveHealth: 'failing' }))).toBe('Not saved');
    expect(forgeSeal(chapelProfileView({ saveHealth: 'readOnly' }))).toBe('Read only');
    expect(forgeSeal({ ...chapelProfileView(), isDebug: true })).toBe('Debug, not saved');
    expect(forgeSeal(null)).toBeNull();
  });
});

describe('Forge model: C7 Forge decisions of a salvage (SPEC §9 (d) "salvaging a Rare+ item")', () => {
  const v = chapelProfileView();

  it('one decision per Rare / Set / Legendary / Mythic item salvaged; Commons and Magics are not decisions', () => {
    const all = bagItems(v).filter((i) => !i.flags.favourite);
    const rarities = new Set(all.map((i) => i.rarity));
    expect(rarities.has('common') && rarities.has('magic') && rarities.has('rare')).toBe(true);
    const ds = salvageDecisions(v, all.map((i) => i.uid), 42);
    const want = all.filter((i) => ['rare', 'set', 'legendary', 'mythic'].includes(i.rarity));
    expect(ds.map((d) => d.uid)).toEqual(want.map((i) => i.uid));
    expect(want.length).toBeGreaterThanOrEqual(3);
    for (const d of ds) {
      expect(d).toMatchObject({ at: 42, kind: 'forge', action: 'salvage', otherUid: null, slot: null, strikeDelta: 0, toughnessDelta: 0 });
      expect(d.text).toMatch(/^salvaged (Rare|Set|Legendary|Mythic) .+ \(ilvl \d+\) at the Forge$/);
    }
    const lows = all.filter((i) => i.rarity === 'common' || i.rarity === 'magic').map((i) => i.uid);
    expect(salvageDecisions(v, lows, 42)).toEqual([]);
  });

  it('only the uids salvaged count (the quote\'s accepted list); unknown uids and favourites never log', () => {
    const fav = bagItems(v).find((i) => i.flags.favourite)!;
    expect(fav.rarity).toBe('rare');
    expect(salvageDecisions(v, [fav.uid, 'gone', v.equipped.weapon!.uid], 1)).toEqual([]);
    const rare = bagItems(v).find((i) => i.rarity === 'rare' && !i.flags.favourite)!;
    expect(salvageDecisions(v, [rare.uid], 1).map((d) => d.uid)).toEqual([rare.uid]);
  });
});
