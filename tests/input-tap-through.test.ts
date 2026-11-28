/**
 * M2 loot input (SPEC §4.10, §7.7; stream F): the touch controller's loot hit path, the tap-through of the
 * joystick zone, the reveal haptic inside the touch-down, keyboard G / I, gamepad D-pad down / Back, and the
 * accumulator's pickup edges. DOM-free: the controller runs against a fake element and host.
 */
import { describe, expect, it } from 'vitest';
import { IntentAccumulator, composeIntent } from '../src/input/intent';
import { actionForKey } from '../src/input/keyboard';
import { GamepadReader, PAD_BUTTON, type PadLike } from '../src/input/gamepad';
import { computeLayout } from '../src/input/math/layout';
import { TouchController, type TouchHost } from '../src/input/touch/TouchController';
import type { TouchLayer } from '../src/input/touch/TouchLayer';
import { TAP_THROUGH_MAX_PT, TAP_THROUGH_MS } from '../src/input/constants';
import type { ButtonKind } from '../src/input/types';

type Handler = (e: unknown) => void;

function fakeEl(): { el: HTMLElement; fire(type: string, e: object): void } {
  const handlers = new Map<string, Handler>();
  const el = {
    addEventListener: (type: string, fn: Handler) => { handlers.set(type, fn); },
    removeEventListener: (type: string) => { handlers.delete(type); },
    setPointerCapture: () => undefined,
    releasePointerCapture: () => undefined,
    hasPointerCapture: () => false,
  } as unknown as HTMLElement;
  return { el, fire: (type, e) => handlers.get(type)?.(e) };
}

const fakeLayer = { setPressed: () => undefined } as unknown as TouchLayer;

interface Harness {
  ctl: TouchController;
  acc: IntentAccumulator;
  pressed: ButtonKind[];
  taps: { how: string; gid: number }[];
  /** Hit-test calls made inside a pointerdown (true) or a pointerup (false). */
  hitCalls: { x: number; y: number; inDown: boolean }[];
  down(id: number, x: number, y: number, t: number, type?: string): void;
  move(id: number, x: number, y: number, t: number): void;
  up(id: number, x: number, y: number, t: number): void;
  opts: { loot: { gid: number; veiled: boolean } | null; through: boolean; bag: boolean };
  bagRequests: number;
}

/** 852 × 393 right-handed, insets 59 / 59 / 21: the joystick zone is x < 383. */
function harness(): Harness {
  const { el, fire } = fakeEl();
  const acc = new IntentAccumulator();
  const h: Harness = {
    ctl: null as unknown as TouchController, acc, pressed: [], taps: [], hitCalls: [], bagRequests: 0,
    opts: { loot: null, through: false, bag: false },
    down: (id, x, y, t, type = 'touch') => { inDown = true; fire('pointerdown', ev(id, x, y, t, type)); inDown = false; },
    move: (id, x, y, t) => fire('pointermove', ev(id, x, y, t)),
    up: (id, x, y, t) => fire('pointerup', ev(id, x, y, t)),
  };
  let inDown = false;
  const ev = (pointerId: number, clientX: number, clientY: number, timeStamp: number, pointerType = 'touch') => ({
    pointerId, clientX, clientY, timeStamp, pointerType, button: 0, preventDefault: () => undefined,
  });
  const host: TouchHost = {
    acc,
    slotAim: () => 'none', slotRange: () => 0, slotAbilityId: () => null, slotEmpty: () => false,
    screenDirToWorld: (dx, dy) => ({ x: dx, y: dy }),
    screenToWorld: (x, y) => ({ x: x / 10, y: y / 10 }),
    playerAnchor: () => ({ x: 0, y: 0 }),
    controlsVisible: () => true,
    touchActivity: () => undefined,
    mouseDown: () => { acc.pressAttack(); return true; },
    mouseUp: () => undefined,
    buttonPressed: (k) => { h.pressed.push(k); },
    pauseRequested: () => undefined,
    preview: () => undefined,
    bagEnabled: () => h.opts.bag,
    bagRequested: () => { h.bagRequests++; },
    hitLoot: (x, y) => { h.hitCalls.push({ x, y, inDown }); return h.opts.loot; },
    tapThroughEnabled: () => h.opts.through,
    lootTapped: (how, gid) => { h.taps.push({ how, gid }); },
  };
  const ctl = new TouchController(el, fakeLayer, host, () => undefined);
  ctl.setLayout(computeLayout({ width: 852, height: 393, safe: { top: 0, right: 59, bottom: 21, left: 59 }, controlScale: 1, leftHanded: false }), 0, 0);
  ctl.attach();
  h.ctl = ctl;
  return h;
}

const intentOf = (acc: IntentAccumulator) => composeIntent(acc, {
  moveX: 0, moveY: 0, aim: null, attackHeld: false, abilityHeld: [false, false, false], slotAim: ['none', 'none', 'none'],
});

/** A point outside the joystick zone and clear of every control (the middle-right of the screen). */
const FIELD = { x: 500, y: 200 };
/** A point inside the joystick zone. */
const ZONE = { x: 150, y: 200 };

describe('input: loot label taps (SPEC §4.10)', () => {
  it('a select touch on loot is hit-tested inside pointerdown and commits a pickup (never a target selection)', () => {
    const h = harness();
    h.opts.loot = { gid: 7, veiled: false };
    h.down(1, FIELD.x, FIELD.y, 0);
    expect(h.hitCalls).toEqual([{ x: FIELD.x, y: FIELD.y, inDown: true }]);
    h.up(1, FIELD.x, FIELD.y, 80);
    const i = intentOf(h.acc);
    expect(i.pickupId).toBe(7);
    expect(i.selectAt).toBeNull();
    expect(h.taps).toEqual([{ how: 'label', gid: 7 }]);
    expect(h.pressed).toEqual([]);
  });

  it('a veiled hit fires the loot haptic synchronously inside the touch-down', () => {
    const h = harness();
    h.opts.loot = { gid: 3, veiled: true };
    h.down(1, FIELD.x, FIELD.y, 0);
    expect(h.pressed).toEqual(['loot']);
    h.up(1, FIELD.x, FIELD.y, 50);
    expect(h.pressed).toEqual(['loot']);
    expect(intentOf(h.acc).pickupId).toBe(3);
  });

  it('a tap on empty ground still selects a target; a drag or a long press commits nothing', () => {
    const h = harness();
    h.down(1, FIELD.x, FIELD.y, 0);
    h.up(1, FIELD.x, FIELD.y, 60);
    let i = intentOf(h.acc);
    expect(i.pickupId).toBeNull();
    expect(i.selectAt).toEqual({ x: FIELD.x / 10, y: FIELD.y / 10 });
    h.opts.loot = { gid: 9, veiled: false };
    h.down(2, FIELD.x, FIELD.y, 100);
    h.move(2, FIELD.x + 40, FIELD.y, 130);
    h.up(2, FIELD.x + 40, FIELD.y, 160);
    h.down(3, FIELD.x, FIELD.y, 200);
    h.up(3, FIELD.x, FIELD.y, 900);
    i = intentOf(h.acc);
    expect(i.pickupId).toBeNull();
    expect(h.taps).toEqual([]);
  });

  it('a mouse click on loot picks it up instead of attacking', () => {
    const h = harness();
    h.opts.loot = { gid: 11, veiled: false };
    h.down(5, FIELD.x, FIELD.y, 0, 'mouse');
    h.up(5, FIELD.x, FIELD.y, 40);
    const i = intentOf(h.acc);
    expect(i.pickupId).toBe(11);
    expect(i.attackPressed).toBe(false);
    expect(h.taps).toEqual([{ how: 'mouse', gid: 11 }]);
  });
});

describe('input: tap-through of the joystick zone (SPEC §4.10)', () => {
  it('outside an encounter a quick, still joystick tap is re-emitted for loot only', () => {
    const h = harness();
    h.opts.loot = { gid: 4, veiled: false };
    h.opts.through = true;
    h.down(1, ZONE.x, ZONE.y, 0);
    expect(h.hitCalls).toEqual([]); // the joystick never hit-tests on the way down
    h.move(1, ZONE.x + TAP_THROUGH_MAX_PT - 2, ZONE.y, 60);
    h.up(1, ZONE.x + TAP_THROUGH_MAX_PT - 2, ZONE.y, TAP_THROUGH_MS - 10);
    const i = intentOf(h.acc);
    expect(i.pickupId).toBe(4);
    expect(i.selectAt).toBeNull(); // never targeting
    expect(h.taps).toEqual([{ how: 'through', gid: 4 }]);
    expect(h.hitCalls[0].inDown).toBe(false);
  });

  it('a veiled tap-through fires the reveal haptic on pointerup (still inside the gesture)', () => {
    const h = harness();
    h.opts.loot = { gid: 2, veiled: true };
    h.opts.through = true;
    h.down(1, ZONE.x, ZONE.y, 0);
    expect(h.pressed).toEqual([]);
    h.up(1, ZONE.x, ZONE.y, 90);
    expect(h.pressed).toEqual(['loot']);
  });

  it('during an encounter (tap-through off) a label tap in the zone does nothing', () => {
    const h = harness();
    h.opts.loot = { gid: 4, veiled: false };
    h.opts.through = false;
    h.down(1, ZONE.x, ZONE.y, 0);
    h.up(1, ZONE.x, ZONE.y, 50);
    expect(intentOf(h.acc).pickupId).toBeNull();
    expect(h.hitCalls).toEqual([]);
    expect(h.taps).toEqual([]);
  });

  it('too slow, or moved too far: an ordinary joystick touch', () => {
    const h = harness();
    h.opts.loot = { gid: 4, veiled: false };
    h.opts.through = true;
    h.down(1, ZONE.x, ZONE.y, 0);
    h.up(1, ZONE.x, ZONE.y, TAP_THROUGH_MS + 30);
    h.down(2, ZONE.x, ZONE.y, 1000);
    h.move(2, ZONE.x + TAP_THROUGH_MAX_PT + 4, ZONE.y, 1050);
    h.up(2, ZONE.x + TAP_THROUGH_MAX_PT + 4, ZONE.y, 1100);
    expect(intentOf(h.acc).pickupId).toBeNull();
    expect(h.taps).toEqual([]);
  });

  it('a second touch in the zone (ignored) never taps through', () => {
    const h = harness();
    h.opts.loot = { gid: 4, veiled: false };
    h.opts.through = true;
    h.down(1, ZONE.x, ZONE.y, 0); // joystick
    h.down(2, ZONE.x + 30, ZONE.y + 30, 10); // ignored
    h.up(2, ZONE.x + 30, ZONE.y + 30, 60);
    expect(intentOf(h.acc).pickupId).toBeNull();
  });
});

describe('input: the bag control is hit-testable only while shown', () => {
  it('hidden: a touch on the bag is an ordinary select; shown: a bag press (haptic on down, open on release)', () => {
    const h = harness();
    const l = computeLayout({ width: 852, height: 393, safe: { top: 0, right: 59, bottom: 21, left: 59 }, controlScale: 1, leftHanded: false });
    h.down(1, l.bag.x, l.bag.y, 0);
    h.up(1, l.bag.x, l.bag.y, 40);
    expect(h.bagRequests).toBe(0);
    expect(h.pressed).toEqual([]);
    h.opts.bag = true;
    h.down(2, l.bag.x, l.bag.y, 100);
    expect(h.pressed).toEqual(['bag']);
    expect(h.bagRequests).toBe(0);
    h.up(2, l.bag.x, l.bag.y, 150);
    expect(h.bagRequests).toBe(1);
  });
});

describe('input: pickup edges, keyboard G / I, gamepad D-pad down / Back', () => {
  it('the accumulator reports pickupId / pickupNearest for exactly one sample', () => {
    const acc = new IntentAccumulator();
    acc.pickup(5);
    acc.pickup(6);
    acc.pickupNearest();
    expect(acc.hasPending).toBe(true);
    const a = intentOf(acc);
    expect(a.pickupId).toBe(6);
    expect(a.pickupNearest).toBe(true);
    const b = intentOf(acc);
    expect(b.pickupId).toBeNull();
    expect(b.pickupNearest).toBe(false);
    acc.pickup(-1);
    acc.pickup(1.5);
    expect(intentOf(acc).pickupId).toBeNull();
  });

  it('G picks up, I opens the inventory; E stays Reaping Gale (lead ruling r2.1)', () => {
    expect(actionForKey('KeyG')).toBe('pickup');
    expect(actionForKey('KeyI')).toBe('inventory');
    expect(actionForKey('KeyE')).toBe('ability1');
  });

  it('gamepad: D-pad down = pickup, Back = inventory, edges only', () => {
    const pad = (pressed: number[]): PadLike => ({
      connected: true, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
    });
    const r = new GamepadReader();
    r.read([pad([])]);
    let f = r.read([pad([PAD_BUTTON.DPAD_DOWN, PAD_BUTTON.BACK])]);
    expect(f.pickupPressed).toBe(true);
    expect(f.bagPressed).toBe(true);
    f = r.read([pad([PAD_BUTTON.DPAD_DOWN, PAD_BUTTON.BACK])]);
    expect(f.pickupPressed).toBe(false);
    expect(f.bagPressed).toBe(false);
  });
});
