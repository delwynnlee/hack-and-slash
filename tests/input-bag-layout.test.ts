/**
 * The M2 bag control in the touch layout (SPEC §2.4, §7.3; stream F; folds in the W0 `input-w0-bag` checks).
 * At 874 × 402 (iPhone 17 Pro) and 852 × 393 (6.1" class), both hands, control scales 0.8 – 1.3: the bag is the
 * size of pause, PAUSE_MARGIN beside it on the inner side, mirrored; its 44 pt hit circle never overlaps the
 * ability arc, the attack cluster, dodge, potion, pause or the joystick ghost, stays inside the safe area and
 * outside the joystick zone; it is hit-testable only while shown. The presenter shows / hides it from
 * ControlsView.bag and writes its badge ("!" when full, else the unseen Magic+ count).
 */
import { describe, expect, it } from 'vitest';
import { PAUSE_MARGIN } from '../src/input/constants';
import { ALL_CONTROLS, computeLayout, hitTestControl, inRect, WITHOUT_BAG, type CircleControl } from '../src/input/math/layout';
import { bagBadgeText, ControlsPresenter, type BagSink, type ButtonSink } from '../src/input/touch/controlsPresenter';
import type { ControlsView } from '../src/app/contracts';
import type { ButtonFlag } from '../src/input/touch/buttonView';

const SIZES = [
  { name: '874 × 402', width: 874, height: 402, safe: { top: 0, right: 62, bottom: 21, left: 62 } },
  { name: '852 × 393', width: 852, height: 393, safe: { top: 0, right: 59, bottom: 21, left: 59 } },
] as const;
const SCALES = [0.8, 0.9, 1, 1.1, 1.2, 1.3];

const gap = (a: CircleControl, b: CircleControl): number => Math.hypot(a.x - b.x, a.y - b.y) - a.hit - b.hit;

describe('input/math/layout: the bag control', () => {
  it('computed beside pause, mirrored, hit-testable only when included (W0 checks)', () => {
    for (const leftHanded of [false, true]) {
      const l = computeLayout({ width: 874, height: 402, safe: { top: 0, right: 62, bottom: 21, left: 62 }, controlScale: 1, leftHanded });
      expect(l.bag.r).toBe(l.pause.r);
      expect(l.bag.y).toBe(l.pause.y);
      expect(Math.abs(l.bag.x - l.pause.x)).toBeCloseTo(2 * l.pause.hit + PAUSE_MARGIN, 6);
      expect(leftHanded ? l.bag.x > l.pause.x : l.bag.x < l.pause.x).toBe(true);
      expect(hitTestControl(l, l.bag.x, l.bag.y, WITHOUT_BAG)).toBeNull();
      expect(hitTestControl(l, l.bag.x, l.bag.y, ALL_CONTROLS)).toBe('bag');
      expect(hitTestControl(l, l.pause.x, l.pause.y, WITHOUT_BAG)).toBe('pause');
    }
  });

  for (const size of SIZES) {
    for (const leftHanded of [false, true]) {
      it(`${size.name} ${leftHanded ? 'left' : 'right'}-handed: clear of every control at scales 0.8 – 1.3`, () => {
        for (const controlScale of SCALES) {
          const l = computeLayout({ width: size.width, height: size.height, safe: size.safe, controlScale, leftHanded });
          const tag = `scale ${controlScale}`;
          expect(l.bag.hit * 2, tag).toBeGreaterThanOrEqual(44);
          for (const c of [...l.abilities, l.attack, l.dodge, l.potion]) expect(gap(l.bag, c), tag).toBeGreaterThan(8);
          expect(gap(l.bag, l.pause), tag).toBeGreaterThanOrEqual(PAUSE_MARGIN - 1e-9);
          // Joystick: the bag sits outside the spawn zone and far from the resting ghost.
          expect(inRect(l.joystick.zone, l.bag.x, l.bag.y), tag).toBe(false);
          expect(Math.hypot(l.bag.x - l.joystick.ghostX, l.bag.y - l.joystick.ghostY), tag).toBeGreaterThan(l.joystick.radius + l.bag.hit);
          // Inside the safe area (visual circle).
          expect(l.bag.x - l.bag.r, tag).toBeGreaterThanOrEqual(l.safe.left - 1e-6);
          expect(l.bag.x + l.bag.r, tag).toBeLessThanOrEqual(l.width - l.safe.right + 1e-6);
          expect(l.bag.y - l.bag.r, tag).toBeGreaterThanOrEqual(l.safe.top - 1e-6);
          // The centre of every other control still hit-tests to itself with the bag included.
          for (const id of ['attack', 'ability0', 'ability1', 'ability2', 'dodge', 'potion', 'pause'] as const) {
            const c = id === 'attack' ? l.attack : id === 'dodge' ? l.dodge : id === 'potion' ? l.potion : id === 'pause' ? l.pause : l.abilities[Number(id.slice(-1))];
            expect(hitTestControl(l, c.x, c.y, ALL_CONTROLS), `${tag} ${id}`).toBe(id);
          }
        }
      });
    }
  }
});

function fakeButton(): ButtonSink {
  return {
    setFlag: (_f: ButtonFlag, _on: boolean) => undefined, setIcon: () => undefined, setAriaLabel: () => undefined, setCooldown: () => undefined,
    setRim: () => undefined, setLabel: () => undefined, setBadge: () => undefined, setPips: () => undefined, pulse: () => undefined,
  };
}

function view(bag: ControlsView['bag']): ControlsView {
  const slot = { abilityId: 'reaping_gale', icon: 'reaping_gale', name: 'Reaping Gale', cooldownFrac: 0, cooldownLeft: 0, usable: true, aim: 'none' as const, range: 0 };
  return { slots: [{ ...slot }, { ...slot }, { ...slot }], dodge: { charges: 2, max: 2, rechargeFrac: 0 }, potion: { charges: 3, max: 3, fill: 0 }, resourceFrac: 0, riposte: 0, bag };
}

describe('input/touch/controlsPresenter: the bag view', () => {
  it('badge text: "!" when full, else the unseen Magic+ count (capped at 99), empty when none', () => {
    expect(bagBadgeText(null)).toBe('');
    expect(bagBadgeText({ badge: 0, full: false })).toBe('');
    expect(bagBadgeText({ badge: 3, full: false })).toBe('3');
    expect(bagBadgeText({ badge: 250, full: false })).toBe('99');
    expect(bagBadgeText({ badge: 3, full: true })).toBe('!');
  });

  it('shows the bag only while ControlsView.bag is non-null (also while the controls are hidden)', () => {
    const calls: string[] = [];
    const bag: BagSink = { setShown: (on) => calls.push(`shown ${on}`), setBagState: (t, r) => calls.push(`state ${t} ${r}`) };
    const p = new ControlsPresenter({ attack: fakeButton(), abilities: [fakeButton(), fakeButton(), fakeButton()], dodge: fakeButton(), potion: fakeButton(), bag });
    p.update(view(null), 0, true);
    expect(p.bagShown).toBe(false);
    expect(calls).toContain('shown false');
    calls.length = 0;
    p.update(view({ badge: 2, rarity: 'rare', full: false }), 16, true);
    expect(p.bagShown).toBe(true);
    expect(calls).toContain('shown true');
    expect(calls).toContain('state 2 rare');
    calls.length = 0;
    p.update(view({ badge: 2, rarity: 'rare', full: true }), 32, false);
    expect(p.bagShown).toBe(true);
    expect(calls).toEqual(['shown true']);
    p.refresh(48);
    expect(calls).toContain('state ! null');
    // The lab: no bag in the view → hidden.
    p.update(view(undefined), 64, true);
    expect(p.bagShown).toBe(false);
  });

  it('copies the view (the shell may reuse its object)', () => {
    const p = new ControlsPresenter({ attack: fakeButton(), abilities: [fakeButton(), fakeButton(), fakeButton()], dodge: fakeButton(), potion: fakeButton() });
    const b = { badge: 1, rarity: 'magic' as const, full: false };
    p.update(view(b), 0, true);
    b.badge = 9;
    expect(p.snapshot.bag?.badge).toBe(1);
  });
});
