/**
 * Stairs summary and "Leave it?" (SPEC §1.4, §4.8, §7.1, §7.2): the pure layout (`stairsLayout`) at both reference sizes
 * × both hands — the two buttons inside the thumb column at its bottom, ≥ 44 pt, no overlap, above the usable bottom; the
 * read-only summary card on the far side — and the pure model (`ui/expedition/stairs.ts`) on the shared fixture
 * tests/fixtures/expeditionUi.ts: "Leave it?" only when Rare+ is left, the summary rows (floor name, items by rarity, XP,
 * best find), the buttons' words and the NavigationLog detail.
 */
import { describe, expect, it } from 'vitest';
import { stairsControls, stairsLayout, STAIRS } from '../src/ui/expedition/layout';
import { floorLine, leaveItModel, navDetail, nextFloorName, rarityParts, showStep, stairsButtons, stairsRows, stairsSteps } from '../src/ui/expedition/stairs';
import { overlaps, type Rect } from '../src/ui/items/layout';
import { sampleStairsSummary } from './fixtures/expeditionUi';
import { fs, path, REPO_ROOT } from './helpers/node';

const SIZES = [
  { name: '874 x 402', width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 }, thumbR: [432, 812], thumbL: [62, 442] },
  { name: '852 x 393', width: 852, height: 393, safe: { top: 0, left: 59, right: 59, bottom: 21 }, thumbR: [413, 793], thumbL: [59, 439] },
] as const;
const inside = (r: Rect, box: Rect): boolean => r.x >= box.x - 1e-9 && r.x + r.w <= box.x + box.w + 1e-9 && r.y >= box.y - 1e-9 && r.y + r.h <= box.y + box.h + 1e-9;

describe('stairs layout: thumb column, both reference sizes, both hands', () => {
  for (const s of SIZES) {
    for (const leftHanded of [false, true]) {
      it(`${s.name}, ${leftHanded ? 'left' : 'right'}-handed: buttons at the column bottom, card on the far side`, () => {
        const l = stairsLayout({ width: s.width, height: s.height, safe: s.safe, leftHanded });
        const bottom = s.height - s.safe.bottom;
        const [x0, x1] = leftHanded ? s.thumbL : s.thumbR;
        expect([l.thumb.x, l.thumb.x + l.thumb.w]).toEqual([x0, x1]);
        const list = stairsControls(l);
        for (const { id, r } of list) {
          expect(r.w, id).toBeGreaterThanOrEqual(44);
          expect(r.h, id).toBeGreaterThanOrEqual(44);
          expect(inside(r, l.thumb), id).toBe(true);
          expect(r.y + r.h, id).toBeLessThanOrEqual(bottom);
        }
        expect(overlaps(list[0].r, list[1].r)).toBe(false);
        expect(l.primary.h).toBe(STAIRS.PRIMARY_H);
        expect(l.secondary.y + l.secondary.h).toBe(bottom - STAIRS.BOTTOM_MARGIN);
        expect(l.primary.y).toBeLessThan(l.secondary.y);
        expect(overlaps(l.card, l.thumb)).toBe(false);
        expect(l.card.y + l.card.h).toBeLessThanOrEqual(bottom);
        expect(inside(l.note, l.thumb)).toBe(true);
        expect(overlaps(l.note, l.primary)).toBe(false);
        expect(l.note.h).toBeGreaterThan(150);
      });
    }
  }
});

describe('stairs model', () => {
  it('"Leave it?" comes first only when Rare+ items are left on the floor', () => {
    expect(stairsSteps(sampleStairsSummary())).toEqual(['summary']);
    expect(stairsSteps(sampleStairsSummary({ leftBehind: 2 }))).toEqual(['leaveIt', 'summary']);
  });

  it('"Leave it?" words: one item named with its rarity, several counted; Go back is the primary', () => {
    const one = leaveItModel(sampleStairsSummary({ leftBehind: 1 }));
    expect(one).toMatchObject({ question: 'Leave it?', text: 'A Rare Heater still lies on this floor.', back: 'Go back', leave: 'Leave it', more: 0 });
    const many = leaveItModel(sampleStairsSummary({ leftBehind: 6 }));
    expect(many.text).toBe('6 Rare or better items still lie on this floor.');
    expect(many.items).toHaveLength(4);
    expect(many.more).toBe(2);
    expect(many.leave).toBe('Leave them');
  });

  it('the summary rows: floor time, chambers, encounters, foes, items by rarity, currency, best find, XP', () => {
    const s = sampleStairsSummary();
    const rows = stairsRows(s);
    const byLabel = Object.fromEntries(rows.map((r) => [r.label, r.parts.map((p) => p.text).join(' · ')]));
    expect(byLabel).toMatchObject({
      Time: '4:41', 'Chambers cleared': '13', Encounters: '5', 'Foes slain': '26 · 1 elite', Opened: '2 chests',
      'Items found': '4 Common · 3 Magic', Currency: '+42 Grave Ash', 'Best find': 'Smouldering Arming Sword of the Flurry',
      Experience: '+570 XP · 1 level gained',
    });
    expect(rows.find((r) => r.label === 'Best find')?.parts[0].rarity).toBe('magic');
    expect(rows.find((r) => r.label === 'Items found')?.kind).toBe('rarity');
    expect(rows.some((r) => r.label === 'Deaths')).toBe(false);
    expect(rarityParts({ ...s.stats, itemsByRarity: {} as typeof s.stats.itemsByRarity })).toEqual([]);
  });

  it('buttons and lines: Descend names the next floor; Rest returns to its entry', () => {
    const s = sampleStairsSummary();
    expect(floorLine(s)).toBe('Descent I · Floor 1 of 3');
    expect(nextFloorName(s)).toBe('The Niche Galleries');
    expect(stairsButtons(s)).toEqual({
      descend: 'Descend to floor 2', descendSub: 'The Niche Galleries', rest: 'Rest at the Chapel', restSub: "Continue later from floor 2's entry",
    });
    expect(nextFloorName(sampleStairsSummary({ floor: 2 }))).toBe('The Ember Nave');
    expect(navDetail(sampleStairsSummary({ leftBehind: 2 }))).toBe('d1 f1 282s left 2');
  });
});

describe('stairs: a repeated show keeps the step (F re-shows the SAME summary after a pause)', () => {
  it('Leave it, then a pause and the same summary again: no second "Leave it?"; a new summary starts over', () => {
    const s = sampleStairsSummary({ leftBehind: 2 });
    expect(s.leftBehind.length).toBeGreaterThan(0);
    expect(showStep(null, s)).toBe('leaveIt');
    expect(showStep({ summary: s, step: 'leaveIt' }, s)).toBe('leaveIt'); // paused before answering: still asked
    expect(showStep({ summary: s, step: 'summary' }, s)).toBe('summary'); // answered "Leave it": not asked again
    const next = { ...s };
    expect(showStep({ summary: s, step: 'summary' }, next)).toBe('leaveIt'); // a new stairs visit asks again
    const none = { ...s, leftBehind: [] };
    expect(showStep({ summary: s, step: 'leaveIt' }, none)).toBe('summary');
  });

  it('StairsScreen.show takes its step from showStep (DOM-bound: source check)', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/screens/StairsScreen.ts'), 'utf8');
    const show = src.slice(src.indexOf('  show(s: StairsSummary): void {'), src.indexOf('  get currentStep()'));
    expect(show).toMatch(/this\.step = showStep\(/);
    expect(show).not.toMatch(/stairsSteps\(s\)\[0\]/);
  });
});
