/**
 * The doll strip's worn items are tappable (owner, Inc 1 iPhone session, build 2066288: "cannot tap on equipped item
 * to view details"; until then SPEC §7.4 made the strip a read-only picture and the Worn chip the only way in).
 *
 * Pure half (the DOM half is in tests/ui-first-open.test.ts, "doll strip"):
 *  - geometry: the 10 doll squares are ≥ 44 × 44 pt hit squares on the far side, inside the safe area, above the
 *    usable bottom, clear of the thumb column (and every control in it) and of the detail panel, at 874 × 402 with
 *    62 pt insets and 852 × 393 with 59 pt, both hands; mirrored with the strip when left-handed;
 *  - model: a filled square selects its worn item (labelled "<slot>: <item name>", marked selected); an empty one
 *    switches the bag filter to the chip that holds that slot's items and highlights the slot.
 */
import { describe, expect, it } from 'vitest';
import type { EquipSlot } from '../src/sim/items/types';
import { itemTitle } from '../src/sim/items/describe';
import { primaryAction } from '../src/ui/items/compare';
import { chipForSlot, DOLL_ORDER, dollLabel, dollSquares, dollTap, fitsSlot, gridCells, groupOf, SLOT_LABELS } from '../src/ui/items/grid';
import { dollRects, interactiveRects, inventoryLayout, overlaps, type Rect } from '../src/ui/items/layout';
import { sampleProfileView, starterProfileView } from './fixtures/profileView';

const SIZES = [
  { name: '874 x 402, insets 62', width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 } },
  { name: '852 x 393, insets 59', width: 852, height: 393, safe: { top: 0, left: 59, right: 59, bottom: 21 } },
] as const;

const inside = (r: Rect, box: Rect): boolean => r.x >= box.x - 1e-9 && r.x + r.w <= box.x + box.w + 1e-9 && r.y >= box.y - 1e-9 && r.y + r.h <= box.y + box.h + 1e-9;
/** Horizontal gap between two rects (0 when they overlap on x). */
const gapX = (a: Rect, b: Rect): number => Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));

describe('doll strip geometry: real hit squares on the far side that never reach the thumb column', () => {
  for (const s of SIZES) {
    for (const leftHanded of [false, true]) {
      it(`${s.name}, ${leftHanded ? 'left' : 'right'}-handed`, () => {
        const l = inventoryLayout({ width: s.width, height: s.height, safe: s.safe, leftHanded });
        const dolls = dollRects(l);
        expect(dolls.map((d) => d.id)).toEqual(DOLL_ORDER.map((slot) => `doll:${slot}`));
        const usable: Rect = { x: s.safe.left, y: s.safe.top + 4, w: s.width - s.safe.left - s.safe.right, h: s.height - s.safe.bottom - s.safe.top - 4 };
        const thumbControls = [...interactiveRects(l, false), ...interactiveRects(l, true)];
        for (const { id, r } of dolls) {
          expect(r.w, id).toBeGreaterThanOrEqual(44);
          expect(r.h, id).toBeGreaterThanOrEqual(44);
          expect(inside(r, l.far), `${id} on the far side`).toBe(true);
          expect(inside(r, usable), `${id} inside the safe area`).toBe(true);
          expect(inside(r, l.doll), `${id} inside the strip`).toBe(true);
          expect(overlaps(r, l.thumb), `${id} / thumb column`).toBe(false);
          // The detail panel (240 pt) sits between the strip and the thumb column: a thumb reaching for the grid's
          // edge never lands on a doll square.
          expect(gapX(r, l.thumb), id).toBeGreaterThanOrEqual(240);
          expect(overlaps(r, l.detail), `${id} / detail`).toBe(false);
          expect(overlaps(r, l.wallet), `${id} / wallet`).toBe(false);
          for (const c of thumbControls) expect(overlaps(r, c.r), `${id} / ${c.id}`).toBe(false);
        }
        for (let i = 0; i < dolls.length; i++) for (let j = i + 1; j < dolls.length; j++) {
          expect(overlaps(dolls[i].r, dolls[j].r), `${dolls[i].id} / ${dolls[j].id}`).toBe(false);
        }
        // Reading order kept when mirrored: weapon top-left, off-hand to its right, rings at the bottom.
        expect(dolls[0].r.x).toBeLessThan(dolls[1].r.x);
        expect(dolls[0].r.y).toBe(l.doll.y);
        expect(dolls[9].r.y).toBe(l.doll.y + 4 * 44);
        // The strip stays at the outer (screen-edge) side.
        if (leftHanded) expect(l.doll.x + l.doll.w).toBe(s.width - s.safe.right);
        else expect(l.doll.x).toBe(s.safe.left);
      });
    }
  }
});

describe('doll strip model', () => {
  const view = sampleProfileView();

  it('every square is labelled "<slot>: <item name>" (or "<slot>: empty")', () => {
    const squares = dollSquares(view, null, null);
    expect(squares.map((q) => q.slot)).toEqual([...DOLL_ORDER]);
    for (const q of squares) {
      const it = view.equipped[q.slot];
      expect(q.label).toBe(it ? `${SLOT_LABELS[q.slot]}: ${itemTitle(it)}` : `${SLOT_LABELS[q.slot]}: empty`);
      expect(dollLabel(q.slot, it ?? null)).toBe(q.label);
    }
    expect(squares.find((q) => q.slot === 'weapon')!.label).toBe(`Weapon: ${itemTitle(view.equipped.weapon!)}`);
  });

  it('a selected worn item marks its own square selected (and only that one)', () => {
    const helm = view.equipped.helm!;
    const squares = dollSquares(view, null, helm.uid);
    expect(squares.filter((q) => q.selected).map((q) => q.slot)).toEqual(['helm']);
    expect(dollSquares(view, null, null).some((q) => q.selected)).toBe(false);
    // A bag item is never "selected" on the strip (it highlights its target slot instead).
    const bagUid = view.bag[0]!.uid;
    expect(dollSquares(view, 'helm', bagUid).some((q) => q.selected)).toBe(false);
  });

  for (const slot of ['weapon', 'helm', 'ring1'] as const) {
    it(`tapping the worn ${slot} selects it like the Worn chip does, whatever chip is on; the chip stays`, () => {
      const worn = view.equipped[slot]!;
      for (const chip of ['all', 'weapons', 'armour', 'jewellery', 'worn'] as const) {
        const t = dollTap(view, slot, chip, view.bag[0]!.uid);
        expect(t).toEqual({ selected: worn.uid, chip, focusSlot: null });
      }
      // Same Primary as selecting the worn cell under Worn.
      const wornCell = gridCells(view, 'worn').find((c) => c.slot === slot)!;
      expect(wornCell.uid).toBe(worn.uid);
      expect(primaryAction(view, worn.uid)).toEqual(primaryAction(view, wornCell.uid));
      expect(primaryAction(view, worn.uid).kind).toBe('unequip');
    });
  }

  it('the weapon offers Unequip disabled with the Worn view\'s reason; other worn items offer Unequip', () => {
    expect(primaryAction(view, view.equipped.weapon!.uid)).toMatchObject({ kind: 'unequip', label: 'Unequip', reason: 'The weapon slot is never empty' });
    expect(primaryAction(view, view.equipped.helm!.uid)).toMatchObject({ kind: 'unequip', label: 'Unequip', reason: null });
  });

  it('every empty slot maps to the chip that holds its items', () => {
    const want: Record<EquipSlot, string> = {
      weapon: 'weapons', offhand: 'weapons', helm: 'armour', chest: 'armour', gloves: 'armour', boots: 'armour', belt: 'armour',
      amulet: 'jewellery', ring1: 'jewellery', ring2: 'jewellery',
    };
    for (const slot of DOLL_ORDER) expect(chipForSlot(slot), slot).toBe(want[slot]);
    // Consistent with the chips' own filter: every bag item that fits a slot is in that slot's chip.
    for (const it of view.bag) {
      if (!it) continue;
      for (const slot of DOLL_ORDER) if (fitsSlot(it, slot)) expect(groupOf(it), `${it.baseId} → ${slot}`).toBe(chipForSlot(slot));
    }
  });

  it('tapping an empty slot switches the filter to its chip and highlights the slot; a bag item that fits stays selected', () => {
    // The sample hero wears no chest, no off-hand, no ring 2.
    expect(view.equipped.chest).toBeUndefined();
    const chestItem = view.bag.find((c) => c && fitsSlot(c, 'chest'))!;
    const helmItem = view.bag.find((c) => c && fitsSlot(c, 'helm'))!;
    expect(dollTap(view, 'chest', 'all', null)).toEqual({ selected: null, chip: 'armour', focusSlot: 'chest' });
    expect(dollTap(view, 'chest', 'worn', chestItem.uid)).toEqual({ selected: chestItem.uid, chip: 'armour', focusSlot: 'chest' });
    // A selection that does not fit the empty slot is cleared (its compare is about another slot).
    expect(dollTap(view, 'chest', 'all', helmItem.uid)).toEqual({ selected: null, chip: 'armour', focusSlot: 'chest' });
    expect(dollTap(view, 'chest', 'all', view.equipped.helm!.uid)).toEqual({ selected: null, chip: 'armour', focusSlot: 'chest' });
    expect(dollTap(view, 'ring2', 'all', null)).toEqual({ selected: null, chip: 'jewellery', focusSlot: 'ring2' });
    expect(dollTap(view, 'offhand', 'armour', null)).toEqual({ selected: null, chip: 'weapons', focusSlot: 'offhand' });
    // The highlight shows the tapped slot.
    expect(dollSquares(view, 'ring2', null).filter((q) => q.highlight).map((q) => q.slot)).toEqual(['ring2']);
  });

  it('a starter hero: every slot but the weapon is empty and taps there filter the bag', () => {
    const v = starterProfileView();
    for (const slot of DOLL_ORDER) {
      const t = dollTap(v, slot, 'all', null);
      if (slot === 'weapon') expect(t.selected).toBe(v.equipped.weapon!.uid);
      else expect(t).toEqual({ selected: null, chip: chipForSlot(slot), focusSlot: slot });
    }
  });
});
