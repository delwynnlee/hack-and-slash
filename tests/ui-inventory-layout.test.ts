/**
 * Inventory layout (SPEC §7.1, §7.4; criterion C5): at both reference sizes (874 × 402, the owner's 6.3" phone;
 * 852 × 393, the 6.1" class) and both hands, every thumb-column control is inside the thumb column, ≥ 44 × 44 pt,
 * overlaps nothing, and nothing is below the usable bottom; the far side's only controls are the 10 doll squares
 * (tappable since the owner's Inc 1 iPhone session; tests/ui-inventory-worn-doll.test.ts checks them); the
 * x ranges are the SPEC's. Also: the grid model (chips, Worn, markers, preselection) on the fixture profile, and the
 * two-tap path (cell → Equip) from the bag control.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { newAccountDoc, newHeroDoc } from '../src/meta/profile';
import { buildProfileView } from '../src/meta/view';
import { rollItem } from '../src/sim/items/roll';
import type { ItemInstance } from '../src/sim/items/types';
import { BAG_SIZE, type CompareModel } from '../src/meta/types';
import { primaryAction } from '../src/ui/items/compare';
import {
  dollSquares, gridCells, groupOf, junkUids, preselectUid, RECOVERED_FIRST_CELL, targetSlot, unseenSummary, WORN_ORDER,
} from '../src/ui/items/grid';
import { CHIP_IDS, dollRects, INV, interactiveRects, inventoryLayout, overlaps, type Rect } from '../src/ui/items/layout';
import { sampleProfileView, starterProfileView } from './fixtures/profileView';

const SIZES = [
  { name: '874 x 402 (iPhone 17 Pro)', width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 }, thumbR: [432, 812], thumbL: [62, 442], far: [62, 424] },
  { name: '852 x 393 (6.1" class)', width: 852, height: 393, safe: { top: 0, left: 59, right: 59, bottom: 21 }, thumbR: [413, 793], thumbL: [59, 439], far: [59, 405] },
] as const;

const inside = (r: Rect, box: Rect): boolean => r.x >= box.x - 1e-9 && r.x + r.w <= box.x + box.w + 1e-9 && r.y >= box.y - 1e-9 && r.y + r.h <= box.y + box.h + 1e-9;

describe('inventory layout: thumb column, both reference sizes, both hands', () => {
  for (const s of SIZES) {
    for (const leftHanded of [false, true]) {
      const hand = leftHanded ? 'left-handed' : 'right-handed';
      const l = inventoryLayout({ width: s.width, height: s.height, safe: s.safe, leftHanded });
      const usableBottom = s.height - s.safe.bottom;

      it(`${s.name}, ${hand}: thumb column and far side x ranges`, () => {
        const [x0, x1] = leftHanded ? s.thumbL : s.thumbR;
        expect([l.thumb.x, l.thumb.x + l.thumb.w]).toEqual([x0, x1]);
        if (!leftHanded) expect([l.far.x, l.far.x + l.far.w]).toEqual([...s.far]);
        else expect([l.far.x, l.far.x + l.far.w]).toEqual([s.width - s.far[1], s.width - s.far[0]]);
        expect(l.far.w + INV.FAR_GAP + l.thumb.w).toBe(s.width - s.safe.left - s.safe.right);
      });

      for (const rings of [false, true]) {
        it(`${s.name}, ${hand}${rings ? ', ring pair' : ''}: every control is ≥ 44 × 44, inside the column, above the usable bottom, no overlaps`, () => {
          const list = interactiveRects(l, rings);
          expect(list.length).toBe(CHIP_IDS.length + 2 + BAG_SIZE + (rings ? 2 : 1) + 4);
          for (const { id, r } of list) {
            expect(r.w, id).toBeGreaterThanOrEqual(44);
            expect(r.h, id).toBeGreaterThanOrEqual(44);
            expect(inside(r, l.thumb), `${id} inside the thumb column`).toBe(true);
            expect(r.y + r.h, id).toBeLessThanOrEqual(usableBottom);
            expect(r.y, id).toBeGreaterThanOrEqual(s.safe.top + 4);
          }
          for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
            expect(overlaps(list[i].r, list[j].r), `${list[i].id} / ${list[j].id}`).toBe(false);
          }
        });
      }

      it(`${s.name}, ${hand}: SPEC rows (row 1 y 4–48, grid 352 × 220 at y 54–274, action bar y 280–332)`, () => {
        for (const r of [...l.chips, l.sort, l.close]) expect([r.y, r.y + r.h]).toEqual([4, 48]);
        expect(l.chips.map((r) => r.w)).toEqual([50, 50, 50, 50, 50]);
        expect([l.sort.w, l.close.w]).toEqual([56, 44]);
        const row1 = [...l.chips, l.sort, l.close];
        const span = Math.max(...row1.map((r) => r.x + r.w)) - Math.min(...row1.map((r) => r.x));
        expect(span).toBe(370);
        expect([l.grid.w, l.grid.h, l.grid.y, l.grid.y + l.grid.h]).toEqual([352, 220, 54, 274]);
        for (const c of l.cells) expect([c.w, c.h]).toEqual([INV.PITCH, INV.PITCH]);
        const bar = [l.primary, l.salvage, l.junk, l.favourite, l.junkAll];
        for (const r of bar) expect([r.y, r.y + r.h]).toEqual([280, 332]);
        expect(bar.map((r) => r.w)).toEqual([120, 60, 60, 60, 60]);
        expect(Math.max(...bar.map((r) => r.x + r.w)) - Math.min(...bar.map((r) => r.x))).toBe(376);
        expect([l.ring1.w, l.ring2.w]).toEqual([58, 58]);
        expect(l.ring1.x).toBeLessThan(l.ring2.x);
        expect(l.status.y + l.status.h).toBeLessThanOrEqual(usableBottom);
      });

      it(`${s.name}, ${hand}: the far side holds the wallet, the doll strip (its only controls) and the detail, none touching the column`, () => {
        for (const [name, r] of [['wallet', l.wallet], ['doll', l.doll], ['detail', l.detail]] as const) {
          expect(inside(r, l.far), `${name} inside the far side`).toBe(true);
          expect(overlaps(r, l.thumb), name).toBe(false);
          expect(r.y + r.h, name).toBeLessThanOrEqual(usableBottom);
        }
        // The doll squares are the strip's 10 pitch squares and the far side's only controls.
        const dolls = dollRects(l);
        expect(dolls.length).toBe(10);
        for (const { id, r } of dolls) {
          expect(inside(r, l.doll), id).toBe(true);
          expect([r.w, r.h], id).toEqual([INV.PITCH, INV.PITCH]);
        }
        for (const { id, r } of interactiveRects(l, false)) expect(overlaps(r, l.far), `${id} stays off the far side`).toBe(false);
        expect([l.doll.w, l.doll.h]).toEqual([88, 220]);
        expect([l.doll.y, l.doll.y + l.doll.h]).toEqual([52, 272]);
        expect(l.detail.w).toBe(240);
        expect(l.detail.y).toBe(52);
        expect(l.detail.y + l.detail.h).toBe(Math.min(377, usableBottom - 4));
        expect(l.dollCells.length).toBe(10);
        // The doll strip sits at the outer (screen-edge) side; the detail beside it.
        if (!leftHanded) { expect(l.doll.x).toBe(l.far.x); expect(l.detail.x).toBe(l.doll.x + 88 + 10); }
        else { expect(l.doll.x + l.doll.w).toBe(l.far.x + l.far.w); expect(l.detail.x + l.detail.w).toBe(l.doll.x - 10); }
        expect(88 + 10 + 240).toBeLessThanOrEqual(l.far.w);
      });

      it(`${s.name}, ${hand}: reading order is kept (All first, cell 0 top-left, Ring 1 left of Ring 2)`, () => {
        for (let i = 1; i < l.chips.length; i++) expect(l.chips[i].x).toBeGreaterThan(l.chips[i - 1].x);
        expect(l.cells[0].x).toBe(l.grid.x);
        expect(l.cells[0].y).toBe(l.grid.y);
        expect(l.cells[7].x).toBe(l.grid.x + 7 * 44);
        expect(l.cells[39].y).toBe(l.grid.y + 4 * 44);
      });
    }
  }

  it('left-handed mirrors the right-handed layout', () => {
    const s = SIZES[0];
    const r = inventoryLayout({ width: s.width, height: s.height, safe: s.safe, leftHanded: false });
    const lh = inventoryLayout({ width: s.width, height: s.height, safe: s.safe, leftHanded: true });
    const m = (x: Rect): number => s.width - x.x - x.w;
    expect(lh.thumb.x).toBe(m(r.thumb));
    expect(lh.grid.x).toBe(m(r.grid));
    expect(lh.close.x).toBe(m(r.close));
    expect(lh.primary.x).toBe(m(r.primary));
    expect(lh.doll.x).toBe(m(r.doll));
    expect(lh.detail.x).toBe(m(r.detail));
  });
});

describe('inventory grid model (fixture profile)', () => {
  const view = sampleProfileView();

  it('All shows the 40 bag cells in place with the ProfileView markers', () => {
    const cells = gridCells(view, 'all');
    expect(cells.length).toBe(BAG_SIZE);
    view.bag.forEach((it, i) => {
      expect(cells[i].uid).toBe(it?.uid ?? null);
      if (it) expect(cells[i].markers).toEqual(view.markers(it.uid));
      expect(cells[i].dim).toBe(false);
    });
    const junk = cells.find((c) => c.markers.junk);
    expect(junk?.item?.baseId).toBe('riding_boots');
    expect(cells.some((c) => c.markers.unseen)).toBe(true);
    expect(cells.some((c) => c.markers.levelUnmet)).toBe(true);
    expect(cells.some((c) => c.markers.compare === 'upgrade')).toBe(true);
  });

  it('category chips dim non-matching items in place (positions never move)', () => {
    for (const chip of ['weapons', 'armour', 'jewellery'] as const) {
      const cells = gridCells(view, chip);
      cells.forEach((c, i) => {
        expect(c.uid).toBe(view.bag[i]?.uid ?? null);
        if (c.item) expect(c.dim).toBe(groupOf(c.item) !== chip);
      });
    }
  });

  it('Worn swaps the grid to the 10 worn items in slot order (recovered from row 3)', () => {
    const cells = gridCells(view, 'worn');
    expect(cells.length).toBe(BAG_SIZE);
    WORN_ORDER.forEach((slot, i) => {
      expect(cells[i].slot).toBe(slot);
      expect(cells[i].uid).toBe(view.equipped[slot]?.uid ?? null);
      expect(cells[i].markers.compare).toBeNull();
    });
    expect(cells.slice(10).every((c) => c.uid === null)).toBe(true);
    const withRecovered = { ...view, recovered: [view.bag[0]!] } as typeof view;
    const rc = gridCells(withRecovered, 'worn');
    expect(rc[RECOVERED_FIRST_CELL].source).toBe('recovered');
  });

  it('the bag control preselects the best unseen Magic+ item (Equip-able first, then ▲, then the newest); the badge counts unseen Magic+', () => {
    const uid = preselectUid(view);
    expect(uid).not.toBeNull();
    const it = view.bag.find((c) => c?.uid === uid)!;
    expect(it.flags.seen).toBe(false);
    expect(['magic', 'rare', 'legendary', 'mythic']).toContain(it.rarity);
    // The fixture's newest unseen ▲ (the Rare helm) requires Lv 9: the older ▲ chest Equip accepts wins (review fix).
    expect(view.compare(uid!)?.blocked).toBeNull();
    const unseen = view.bag.filter((c) => c && !c.flags.seen && c.rarity !== 'common');
    const cls = (u: string): number => (view.compare(u)?.blocked ? 0 : 3) + (({ upgrade: 2, mixed: 1 } as Record<string, number>)[view.markers(u)?.compare ?? ''] ?? 0);
    for (const o of unseen) expect(cls(o!.uid)).toBeLessThanOrEqual(cls(it.uid));
    for (const o of unseen.filter((x) => cls(x!.uid) === cls(it.uid))) expect(o!.acquired.at * 1e6 + o!.acquired.playSec).toBeLessThanOrEqual(it.acquired.at * 1e6 + it.acquired.playSec);
    expect(unseenSummary(view).count).toBe(unseen.length);
    expect(preselectUid(starterProfileView())).toBeNull();
  });

  it('a same-step tie: an older ▲ beats a newer non-upgrade; on equal time the urn item beats a kill drop (Inc 1 fixer)', () => {
    const magic = (view.bag.filter((c) => c !== null).slice(0, 2) as ItemInstance[]).map((c) => ({ ...c, rarity: 'magic' as const }));
    expect(magic.length).toBe(2);
    const at = 1_700_000_000_000;
    const kill = { ...magic[0], uid: 'zzzkill0000001', flags: { ...magic[0].flags, seen: false }, acquired: { ...magic[0].acquired, at, playSec: 30, source: 'kill' as const } };
    const urn = { ...magic[1], uid: 'aaaurn00000001', flags: { ...magic[1].flags, seen: false }, acquired: { ...magic[1].acquired, at, playSec: 30, source: 'urn' as const } };
    const mk = (marks: Record<string, 'upgrade' | 'mixed' | null>, items: ItemInstance[]) => ({
      ...view, bag: [...items, ...Array(BAG_SIZE - items.length).fill(null)],
      markers: (u: string) => ({ compare: marks[u] ?? null, unseen: true, levelUnmet: false, junk: false, favourite: false }) as never,
    }) as typeof view;
    // same time, neither ▲: the urn item (whatever the uid order)
    expect(preselectUid(mk({}, [kill, urn]))).toBe(urn.uid);
    expect(preselectUid(mk({}, [urn, kill]))).toBe(urn.uid);
    // the urn item is ▲, a newer kill drop is not: the ▲
    const newerKill = { ...kill, acquired: { ...kill.acquired, at: at + 5000, playSec: 35 } };
    expect(preselectUid(mk({ [urn.uid]: 'upgrade' }, [newerKill, urn]))).toBe(urn.uid);
    // both ▲: the newest
    expect(preselectUid(mk({ [urn.uid]: 'upgrade', [kill.uid]: 'upgrade' }, [newerKill, urn]))).toBe(newerKill.uid);
    // both ▲ but Equip refuses the newer one (Requires Lv N / a shield under the two-hander): the one Equip accepts.
    const refusing = (blockedUid: string, marks: Record<string, 'upgrade' | 'mixed' | null>, items: ItemInstance[]) => ({
      ...mk(marks, items),
      compare: (u: string): CompareModel => ({
        uid: u, slot: 'offhand', replaces: [], strikeDelta: 0, toughnessDelta: 0.1, verdict: 'same', unequips: null,
        blocked: u === blockedUid ? 'A two-handed weapon is equipped' : null,
      }),
    }) as typeof view;
    expect(preselectUid(refusing(newerKill.uid, { [urn.uid]: 'upgrade', [kill.uid]: 'upgrade' }, [newerKill, urn]))).toBe(urn.uid);
    // a refused item is still preselected when it is the only unseen Magic+ (the newest unseen item is shown)
    expect(preselectUid(refusing(newerKill.uid, {}, [newerKill]))).toBe(newerKill.uid);
  });

  it('a Magic shield found after the urn\'s ▲ under the starter two-hander: no ▲, and the urn item keeps the preselection (Inc 2 W0 review fix)', () => {
    const rolled = (uid: string, baseId: string, families: string[], source: 'urn' | 'kill', playSec: number): ItemInstance => {
      const it = rollItem(new Rng(4), { uid, rarity: 'magic', itemLevel: 5, source, areaId: 'courtyard', areaLevel: 4, heroLevel: 5, playSec, baseId, affixFamilies: families, pool: 'inc2' });
      return { ...it, flags: { ...it.flags, seen: false }, acquired: { ...it.acquired, at: 1_700_000_000_000 + playSec * 1000, playSec } };
    };
    const helm = rolled('urnhelm0000001', 'greathelm', ['hale', 'iron_bound'], 'urn', 30);
    const heater = rolled('heater00000001', 'heater', ['hale', 'iron_bound'], 'kill', 95);
    const h = newHeroDoc('ps', 5, 0);
    const bag = h.bag.slice();
    bag[0] = helm; bag[1] = heater;
    const v = buildProfileView({ hero: { ...h, level: 5, bag }, account: newAccountDoc(), saveHealth: 'ok', isDebug: false, loadoutVersion: 1, areaLevel: 4 });
    expect(v.markers(helm.uid)?.compare).toBe('upgrade');
    expect(v.markers(heater.uid)?.compare).toBeNull();
    expect(v.compare(heater.uid)?.blocked).toBe('A two-handed weapon is equipped');
    expect(preselectUid(v)).toBe(helm.uid);
    expect(primaryAction(v, preselectUid(v))).toMatchObject({ kind: 'equip', reason: null });
  });

  it('a bag item highlights its target slot on the doll strip', () => {
    const helm = view.bag.find((c) => c?.baseId && view.compare(c.uid)?.slot === 'helm')!;
    expect(targetSlot(view, helm)).toBe('helm');
    const squares = dollSquares(view, 'helm');
    expect(squares.filter((s) => s.highlight).map((s) => s.slot)).toEqual(['helm']);
    expect(squares.length).toBe(10);
  });

  it('two taps from the bag control: preselected upgrade → Equip is enabled', () => {
    // An unseen upgrade with no refusal (the fixture's unseen Rare chest).
    const uid = view.bag.find((c) => c && !c.flags.seen && view.compare(c.uid)?.verdict === 'upgrade' && !view.compare(c.uid)?.blocked)?.uid ?? null;
    expect(uid).not.toBeNull();
    const p = primaryAction(view, uid);
    expect(p.kind).toBe('equip');
    expect(p.reason).toBeNull();
  });

  it('Junk all counts junk-marked, non-favourite bag items', () => {
    expect(junkUids(view)).toEqual(view.bag.filter((c) => c?.flags.junk && !c.flags.favourite).map((c) => c!.uid));
  });
});
