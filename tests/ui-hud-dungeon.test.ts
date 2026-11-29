/**
 * Dungeon HUD (SPEC §7.3): the room label from DungeonHudState (fixtures shared with B's director test), pickup
 * toasts (≤ 3, 2.5 s, Commons collapse, currency sums, ▲ / ▲▼), the bag control's clearance (off-screen arrows
 * and the target frame's 112 pt `--hud-clear-r`), and that the lab's arrow frame is unchanged when the bag is hidden.
 */
import { describe, expect, it } from 'vitest';
import { computeLayout } from '../src/input/math/layout';
import type { DungeonHudState } from '../src/sim/types';
import { edgeFrame } from '../src/ui/hud/offscreen';
import { newRoomKeyState, roman, roomKey, roomKeyChanged, roomView } from '../src/ui/hud/roomText';
import { TOAST_MAX, TOAST_SEC, ToastQueue } from '../src/ui/hud/toastQueue';
import { courtyardHud, courtyardHud3of6, courtyardHudBetween, courtyardHudCleared } from './fixtures/dungeonHud';

describe('room label', () => {
  it('courtyard: "Ashen Courtyard · 3/6", seal and "5 remain" while sealed', () => {
    const v = roomView(courtyardHud3of6());
    expect(v.label).toBe('Ashen Courtyard · 3/6');
    expect(v.sub).toBe('5 remain');
    expect(v.sealed).toBe(true);
    expect(v.tone).toBe('sealed');
  });

  it('between encounters: the area level; after the run end: "Cleared"', () => {
    expect(roomView(courtyardHudBetween())).toMatchObject({ label: 'Ashen Courtyard · 3/6', sub: 'Area 3', sealed: false, tone: 'open' });
    expect(roomView(courtyardHudCleared())).toMatchObject({ label: 'Ashen Courtyard · 6/6', sub: 'Cleared', tone: 'cleared' });
    expect(roomView(courtyardHud({ cleared: 0, areaLevel: 2 })).label).toBe('Ashen Courtyard · 0/6');
  });

  it('Ossuary label (Inc 2 format) and the cache key', () => {
    const d: DungeonHudState = { ...courtyardHud3of6(), areaId: 'ossuary', descent: 2, floor: 2, roomsCleared: 7, roomsTotal: 13 };
    expect(roomView(d).label).toBe('Ossuary · II · Floor 2 · 7/13');
    expect(roman(5)).toBe('V');
    expect(roomKey(courtyardHud3of6())).not.toBe(roomKey(courtyardHud({ cleared: 3, sealed: true, remaining: 4, areaLevel: 3 })));
    expect(roomKey(courtyardHud3of6())).toBe(roomKey(courtyardHud3of6()));
  });

  it('6/6 with the reliquary still closed: "Open the reliquary" until the hero opens it (Inc 1 fixer)', () => {
    const waiting: DungeonHudState = { ...courtyardHud({ cleared: 6, areaLevel: 3 }), exit: null };
    expect(roomView(waiting)).toMatchObject({ label: 'Ashen Courtyard · 6/6', sub: 'Open the reliquary', tone: 'open' });
    expect(roomView(courtyardHudCleared()).sub).toBe('Cleared');
  });

  it('roomKeyChanged: field-by-field (no key string per frame), true exactly when roomKey changes', () => {
    const k = newRoomKeyState();
    const states: DungeonHudState[] = [
      courtyardHud3of6(), courtyardHud3of6(), courtyardHud({ cleared: 3, sealed: true, remaining: 4, areaLevel: 3 }),
      courtyardHudBetween(), courtyardHudBetween(), { ...courtyardHud({ cleared: 6, areaLevel: 3 }), exit: null }, courtyardHudCleared(),
      { ...courtyardHud3of6(), areaId: 'ossuary', descent: 2, floor: 2, roomsCleared: 7, roomsTotal: 13 },
    ];
    let prev = '';
    for (const d of states) {
      const key = roomKey(d);
      expect(roomKeyChanged(d, k), key).toBe(key !== prev);
      prev = key;
    }
  });

  it('reuses its output object (no allocation per frame)', () => {
    const out = { label: '', sub: '', sealed: false, tone: 'open' as const };
    expect(roomView(courtyardHud3of6(), out)).toBe(out);
  });
});

describe('pickup toasts', () => {
  it('at most 3, each 2.5 s', () => {
    const q = new ToastQueue();
    q.item('rare', 'Bucket Greathelm', '▲');
    q.item('magic', 'Kettle Hat of Winter', '▲▼');
    q.currencyGain('ash', 12);
    q.item('rare', 'Watch Halberd', '');
    expect(q.visible.length).toBe(TOAST_MAX);
    expect(q.visible.map((t) => t.text)).toEqual(['Kettle Hat of Winter', '+12 Grave Ash', 'Watch Halberd']);
    q.update(TOAST_SEC - 0.01);
    expect(q.visible.length).toBe(3);
    q.update(0.02);
    expect(q.visible.length).toBe(0);
  });

  it('Commons collapse into "+N items"; a Common upgrade keeps its own toast', () => {
    const q = new ToastQueue();
    q.item('common', 'Kettle Hat', '');
    expect(q.visible[0].text).toBe('Kettle Hat');
    q.item('common', 'Riding Boots', '');
    q.item('common', 'Rope Belt', '');
    expect(q.visible.length).toBe(1);
    expect(q.visible[0].text).toBe('+3 items');
    q.item('common', 'Iron Sallet', '▲');
    expect(q.visible.length).toBe(2);
    expect(q.visible[1]).toMatchObject({ kind: 'item', text: 'Iron Sallet', mark: '▲' });
  });

  it('currency sums while visible; "Bag full" is not repeated', () => {
    const q = new ToastQueue();
    q.currencyGain('ash', 12);
    q.currencyGain('ash', 5);
    q.currencyGain('embers', 1);
    expect(q.visible.map((t) => t.text)).toEqual(['+17 Grave Ash', '+1 Oath Embers']);
    q.notice('Bag full');
    q.notice('Bag full');
    expect(q.visible.filter((t) => t.text === 'Bag full').length).toBe(1);
    q.currencyGain('ash', 0);
    expect(q.visible.length).toBe(3);
  });

  it('an unknown item falls back to its rarity word; the version moves on every change', () => {
    const q = new ToastQueue();
    const v0 = q.version;
    q.item('magic', null, '');
    expect(q.visible[0].text).toBe('Magic item');
    expect(q.version).toBeGreaterThan(v0);
  });
});

describe('bag control clearance (shown only in dungeon worlds)', () => {
  const sizes = [
    { width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 } },
    { width: 852, height: 393, safe: { top: 0, left: 59, right: 59, bottom: 21 } },
  ];

  it('the arrow track avoids the bag when shown; the lab frame (bag hidden) is unchanged', () => {
    for (const s of sizes) for (const leftHanded of [false, true]) {
      const layout = computeLayout({ ...s, controlScale: 1, leftHanded });
      const lab = edgeFrame(s.width, s.height, s.safe, layout);
      const labExplicit = edgeFrame(s.width, s.height, s.safe, layout, false, false);
      expect(labExplicit).toEqual(lab);
      const bag = edgeFrame(s.width, s.height, s.safe, layout, false, true);
      expect(bag.avoid.length).toBe(lab.avoid.length + 1);
      const z = bag.avoid.find((c) => c.x === layout.bag.x && c.y === layout.bag.y);
      expect(z).toBeDefined();
      expect(z!.r).toBeGreaterThan(layout.bag.hit);
      expect(lab.avoid.some((c) => c.x === layout.bag.x && c.y === layout.bag.y)).toBe(false);
    }
  });

  it('the target frame clearance (112 pt beside the safe edge) covers pause + bag at control scales 0.8–1.3', () => {
    for (const s of sizes) for (const scale of [0.8, 1, 1.15, 1.3]) {
      const r = computeLayout({ ...s, controlScale: scale, leftHanded: false });
      const usedFromRight = s.width - s.safe.right - (r.bag.x - r.bag.hit);
      expect(usedFromRight).toBeLessThanOrEqual(112);
      const l = computeLayout({ ...s, controlScale: scale, leftHanded: true });
      expect(l.bag.x + l.bag.hit - s.safe.left).toBeLessThanOrEqual(112);
    }
  });
});
