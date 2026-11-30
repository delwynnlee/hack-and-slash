/**
 * Chapel (SPEC §7.1, §7.2; M2_PLAN §3.8 `ui-chapel`): the pure layout (`ui/expedition/layout.ts chapelLayout`) at both
 * reference sizes × both hands — every control inside the thumb column, ≥ 44 × 44 pt, no overlaps, nothing below the
 * usable bottom, the far side read-only — and the pure model (`ui/expedition/chapel.ts`): the Descent picker (area
 * ranges, sealed Descents, the default = the last chosen floored into the unlocked range), the Continue line (R21), the
 * Forge highlight after a Rest, the footer (last expedition, save health), the hero card. The save-health row is its
 * own far-side row under the footer (review fix: the footer's overflow-hidden flow clipped the "Not saved" seal under a
 * long notice); the browser fit of the footer itself is `__hcUi.chapelCheck()` in ui-preview.html. The title's R18
 * arm rule and copy are tested in ui-flows.
 */
import { describe, expect, it } from 'vitest';
import { OSSUARY_DESCENTS } from '../src/content/dungeons/ossuary/descents';
import type { ExpeditionResumeView } from '../src/meta/types';
import {
  areaRange, continueLine, continueWhere, DEFAULT_PROGRESS, defaultDescent, descendText, descentChoices, forgeHighlighted, heroCardLines,
  lastExpeditionLines, saveHealthText, savedExpedition, unlockedDescents,
} from '../src/ui/expedition/chapel';
import { CHAPEL, chapelControls, chapelLayout } from '../src/ui/expedition/layout';
import { overlaps, type Rect } from '../src/ui/items/layout';
import { chapelProfileView, sampleProfileView } from './fixtures/profileView';

const SIZES = [
  { name: '874 x 402 (iPhone 17 Pro)', width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 }, thumbR: [432, 812], thumbL: [62, 442] },
  { name: '852 x 393 (6.1" class)', width: 852, height: 393, safe: { top: 0, left: 59, right: 59, bottom: 21 }, thumbR: [413, 793], thumbL: [59, 439] },
] as const;

const inside = (r: Rect, box: Rect): boolean => r.x >= box.x - 1e-9 && r.x + r.w <= box.x + box.w + 1e-9 && r.y >= box.y - 1e-9 && r.y + r.h <= box.y + box.h + 1e-9;

describe('Chapel layout: thumb column, both reference sizes, both hands', () => {
  for (const s of SIZES) {
    for (const leftHanded of [false, true]) {
      const hand = leftHanded ? 'left-handed' : 'right-handed';
      const l = chapelLayout({ width: s.width, height: s.height, safe: s.safe, leftHanded });
      const bottom = s.height - s.safe.bottom;

      it(`${s.name}, ${hand}: the thumb column is the SPEC's x range`, () => {
        const [x0, x1] = leftHanded ? s.thumbL : s.thumbR;
        expect([l.thumb.x, l.thumb.x + l.thumb.w]).toEqual([x0, x1]);
        expect(l.leftHanded).toBe(leftHanded);
      });

      for (const withContinue of [true, false]) {
        it(`${s.name}, ${hand}${withContinue ? ', with Continue' : ''}: every control ≥ 44 × 44, inside the column, above the bottom, no overlaps`, () => {
          const list = chapelControls(l, withContinue);
          expect(list.length).toBe(1 + (withContinue ? 1 : 0) + 5 + 3);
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

      it(`${s.name}, ${hand}: primaries are 56 pt, the picker keeps its reading order, read-only boxes stay off the controls`, () => {
        expect(l.descend.h).toBe(CHAPEL.PRIMARY_H);
        expect(l.cont.h).toBe(CHAPEL.PRIMARY_H);
        for (let i = 1; i < 5; i++) expect(l.descents[i].x).toBeGreaterThan(l.descents[i - 1].x);
        expect(l.pair[1].x).toBeGreaterThan(l.pair[0].x);
        // Descend sits under the picker, the pair at the bottom, Continue above the picker label.
        expect(l.descend.y).toBeGreaterThan(l.descents[0].y);
        expect(l.pair[0].y).toBeGreaterThan(l.descend.y);
        expect(l.cont.y + l.cont.h).toBeLessThanOrEqual(l.pickerLabel.y);
        expect(l.pickerLabel.y + l.pickerLabel.h).toBeLessThanOrEqual(l.descents[0].y);
        // The far side: hero card, footer and save row, entirely outside the thumb column, inside the usable area.
        for (const r of [l.hero, l.footer, l.save]) {
          expect(overlaps(r, l.thumb)).toBe(false);
          expect(r.y + r.h).toBeLessThanOrEqual(bottom);
          expect(r.x).toBeGreaterThanOrEqual(leftHanded ? s.width - s.safe.right - l.far.w : s.safe.left);
        }
        expect(l.footer.y).toBeGreaterThan(l.hero.y + l.hero.h);
        expect(l.footer.h).toBeGreaterThan(80);
      });

      it(`${s.name}, ${hand}: the save-health row is pinned at the far side's bottom, outside the footer's clipped box`, () => {
        // The "Not saved" seal (SPEC §7.13) is 19 px tall in the browser (11 px / 1.2 + 2 × 2 padding + 2 × 1 border).
        expect(l.save.h).toBeGreaterThanOrEqual(20);
        expect(l.save.y + l.save.h).toBe(bottom - CHAPEL.BOTTOM_MARGIN);
        expect([l.save.x, l.save.w]).toEqual([l.footer.x, l.footer.w]);
        expect(l.footer.y + l.footer.h).toBeLessThanOrEqual(l.save.y - CHAPEL.SAVE_GAP);
        for (const r of [l.hero, l.footer, l.thumb]) expect(overlaps(l.save, r)).toBe(false);
        expect(inside(l.save, l.far)).toBe(true);
        for (const { id, r } of chapelControls(l, true)) expect(overlaps(r, l.eyebrow) && id !== 'back', id).toBe(false);
      });
    }
  }

  it('left-handed mirrors the right-handed layout (picker and pair keep their reading order)', () => {
    const s = SIZES[0];
    const r = chapelLayout({ width: s.width, height: s.height, safe: s.safe, leftHanded: false });
    const lh = chapelLayout({ width: s.width, height: s.height, safe: s.safe, leftHanded: true });
    expect(lh.descend).toEqual({ ...r.descend, x: s.width - r.descend.x - r.descend.w });
    expect(lh.back.x).toBe(s.width - r.back.x - r.back.w);
    expect(lh.descents.map((d) => d.y)).toEqual(r.descents.map((d) => d.y));
    expect(lh.descents[0].x).toBe(s.width - r.descents[4].x - r.descents[4].w);
  });
});

describe('Chapel model: the Descent picker', () => {
  it('area ranges come from the Descent table ("Area 1–3", …)', () => {
    for (const d of OSSUARY_DESCENTS) expect(areaRange(d.descent)).toBe(`Area ${d.areas[0]}–${d.areas[2]}`);
    expect(descendText(2)).toEqual({ label: 'Descend', sub: `Descent II · 3 floors · ${areaRange(2)}` });
  });

  it('Descents above progress.descentsUnlocked are sealed; the selected one is marked', () => {
    const v = chapelProfileView({ descentsUnlocked: 2 });
    const c = descentChoices(v, 2);
    expect(c.map((x) => x.locked)).toEqual([false, false, true, true, true]);
    expect(c.map((x) => x.selected)).toEqual([false, true, false, false, false]);
    expect(c[0].label).toBe(`Descent I, area ${OSSUARY_DESCENTS[0].areas[0]} to ${OSSUARY_DESCENTS[0].areas[2]}`);
    expect(c[2].label).toBe('Descent III, sealed: clear floor 3 of Descent II');
  });

  it('absent progress = one Descent open (the documented default); the unlocked count is clamped to 1..5', () => {
    expect(unlockedDescents(sampleProfileView())).toBe(DEFAULT_PROGRESS.descentsUnlocked);
    expect(unlockedDescents(null)).toBe(1);
    expect(unlockedDescents(chapelProfileView({ descentsUnlocked: 9 }))).toBe(5);
    expect(unlockedDescents(chapelProfileView({ descentsUnlocked: 0 }))).toBe(1);
  });

  it('the default is the last chosen Descent floored into 1..unlocked (a hidden key may hold anything)', () => {
    const v = chapelProfileView({ descentsUnlocked: 3 });
    expect(defaultDescent(v, 2)).toBe(2);
    expect(defaultDescent(v, 5)).toBe(3);
    expect(defaultDescent(v, 2.9)).toBe(2);
    expect(defaultDescent(v, 0)).toBe(1);
    expect(defaultDescent(v, Number.NaN)).toBe(1);
    expect(defaultDescent(null, 4)).toBe(1);
  });
});

describe('Chapel model: Continue, Forge highlight, footer, hero card', () => {
  const exp = (o: Partial<ExpeditionResumeView> = {}): ExpeditionResumeView => ({
    descent: 1, floor: 2, floors: 3, chamber: 6, roomsCleared: 5, roomsTotal: 12, areaLevel: 2, atFloorEntry: false, shifted: false, presentation: 'chamber', ...o,
  });

  it('R21: "Chamber N" = rooms visited on the floor; a Rest reads "from the entry"; a shifted floor "a new floor"', () => {
    expect(continueLine(exp())).toBe('Continue · Descent I · Floor 2 · Chamber 6');
    expect(continueWhere(exp({ atFloorEntry: true }))).toBe('Descent I · Floor 2 · from the entry');
    expect(continueWhere(exp({ shifted: true, descent: 3 }))).toBe('Descent III · Floor 2 · a new floor');
    expect(continueWhere(exp({ chamber: 0 }))).toBe('Descent I · Floor 2 · Chamber 1');
    expect(continueLine(savedExpedition(chapelProfileView()) as ExpeditionResumeView)).toBe('Continue · Descent I · Floor 2 · Chamber 8');
  });

  it('no saved expedition: absent member or null → no Continue', () => {
    expect(savedExpedition(sampleProfileView())).toBeNull();
    expect(savedExpedition(chapelProfileView({ expedition: null }))).toBeNull();
    expect(savedExpedition(null)).toBeNull();
  });

  it('Forge is highlighted only after a Rest AND when a Forge action is available (absent forgeAvailable = false)', () => {
    expect(forgeHighlighted(chapelProfileView(), true)).toBe(true);
    expect(forgeHighlighted(chapelProfileView(), false)).toBe(false);
    expect(forgeHighlighted(chapelProfileView(), undefined)).toBe(false);
    expect(forgeHighlighted(sampleProfileView(), true)).toBe(false);
    expect(forgeHighlighted({ ...chapelProfileView(), forgeAvailable: false }, true)).toBe(false);
  });

  it('footer: the last expedition in words, rarity counts in rarity order, the best find; absent = nothing', () => {
    const f = lastExpeditionLines(chapelProfileView().lastExpedition);
    expect(f).toEqual({
      head: 'Last expedition · Descent I',
      lines: ['Ended at the sealed Vigil gate · floor 3 of 3', '37 rooms cleared · 15:12 · 1 death'],
      items: [{ text: '9 Common', rarity: 'common' }, { text: '5 Magic', rarity: 'magic' }, { text: '1 Rare', rarity: 'rare' }],
      best: { name: 'Heater', rarity: 'rare' },
    });
    expect(lastExpeditionLines(undefined)).toBeNull();
    expect(lastExpeditionLines(null)).toBeNull();
    const rest = lastExpeditionLines({ ...chapelProfileView().lastExpedition!, end: 'rest', deaths: 0, itemsByRarity: {}, bestFind: null });
    expect(rest?.lines[0]).toBe('Rested at the Chapel · floor 3 of 3');
    expect(rest?.lines[1]).toContain('0 deaths');
    expect(rest?.items).toEqual([]);
  });

  it('save health: "Not saved" seal while failing (SPEC §7.13), debug and read-only marked, ok quiet', () => {
    expect(saveHealthText(chapelProfileView({ saveHealth: 'failing' }))).toEqual({ text: 'Not saved', seal: true });
    expect(saveHealthText(chapelProfileView({ saveHealth: 'readOnly' }))).toEqual({ text: 'Read only', seal: true });
    expect(saveHealthText({ ...chapelProfileView(), isDebug: true }).seal).toBe(true);
    expect(saveHealthText(chapelProfileView()).seal).toBe(false);
    expect(saveHealthText(null)).toEqual({ text: '', seal: false });
  });

  it('hero card: level, Strike / Toughness / Life / Armour, wallet, open Descents', () => {
    const v = chapelProfileView();
    const t = heroCardLines(v);
    expect(t.title).toBe(`Revenant · Level ${v.hero.level}`);
    expect(t.stats).toMatch(/^Strike \d+\.\d · Toughness \d+ · Life \d+ · Armour \d+$/);
    expect(t.wallet).toContain(`Grave Ash ${v.wallet.ash}`);
    expect(t.progress).toBe('Descents I–II open · 4 floors cleared · 9 runs');
    expect(heroCardLines(sampleProfileView()).progress).toBe('Descent I open · 0 floors cleared · 0 runs');
  });
});
