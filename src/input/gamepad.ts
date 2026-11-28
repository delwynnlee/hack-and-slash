/**
 * Gamepad source (pure polling logic, unit-tested in tests/input-gamepad.test.ts with fake pads).
 *
 * Standard mapping: left stick move, right stick aim, A attack (hold), X / Y / B abilities 1-3,
 * RB dodge, LB potion, Start pause; M2 (SPEC §4.10): D-pad down picks up the nearest item and Back / Select opens
 * the inventory (every face button is taken by M1, so the pickup uses the D-pad). All connected pads are merged (buttons OR-ed, the most deflected
 * stick wins). Edges are detected against the previous poll; after `reset()` the first poll only
 * records state, so a button still held when a menu closes does not fire — and its held level is
 * masked too until it is released once (the A that confirmed "Resume" must not start a hold-attack,
 * a held ability button must not start a channel).
 *
 * The input manager polls only after a 'gamepadconnected' event, so phones never pay for it.
 */
import { PAD_ACTIVITY_THRESHOLD, PAD_AIM_THRESHOLD, PAD_STICK_DEAD_ZONE } from './constants';
import { responseCurve, stickVector } from './math/joystick';

export const PAD_BUTTON = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, BACK: 8, START: 9, DPAD_DOWN: 13 } as const;

/** Button index for ability slots 1-3. */
const ABILITY_BUTTONS: readonly [number, number, number] = [PAD_BUTTON.X, PAD_BUTTON.Y, PAD_BUTTON.B];
const WATCHED = [PAD_BUTTON.A, PAD_BUTTON.B, PAD_BUTTON.X, PAD_BUTTON.Y, PAD_BUTTON.LB, PAD_BUTTON.RB, PAD_BUTTON.START, PAD_BUTTON.BACK, PAD_BUTTON.DPAD_DOWN];
const STICK_SATURATION = 0.95;

/** Minimal structural view of the Gamepad API (lets tests pass plain objects). */
export interface PadLike {
  connected: boolean;
  axes: ArrayLike<number>;
  buttons: ArrayLike<{ pressed: boolean; value: number }>;
}

export interface PadFrame {
  connected: boolean;
  /** Screen-space movement (+y down), length 0..1 after dead zone and response curve. */
  moveX: number;
  moveY: number;
  /** Screen-space unit aim direction (valid when aimMag > 0). */
  aimX: number;
  aimY: number;
  /** Curved right-stick deflection 0..1 (0 = not aiming). */
  aimMag: number;
  attackHeld: boolean;
  abilityHeld: [boolean, boolean, boolean];
  attackPressed: boolean;
  abilityPressed: [boolean, boolean, boolean];
  dodgePressed: boolean;
  potionPressed: boolean;
  pausePressed: boolean;
  /** M2: D-pad down (pick up the nearest item) and Back / Select (inventory). */
  pickupPressed: boolean;
  bagPressed: boolean;
  /** The player touched the pad during this poll (button edge or strong stick deflection). */
  activity: boolean;
}

function emptyFrame(): PadFrame {
  return {
    connected: false, moveX: 0, moveY: 0, aimX: 0, aimY: 0, aimMag: 0, attackHeld: false,
    abilityHeld: [false, false, false], attackPressed: false, abilityPressed: [false, false, false],
    dodgePressed: false, potionPressed: false, pausePressed: false, pickupPressed: false, bagPressed: false, activity: false,
  };
}

export class GamepadReader {
  /** Reused every poll. */
  readonly frame: PadFrame = emptyFrame();
  private readonly prev = new Uint8Array(17);
  private readonly cur = new Uint8Array(17);
  private primed = false;
  /** Buttons that were down on the first poll after reset(): their held level reads false until released. */
  private readonly mask = new Uint8Array(17);
  private maskPending = false;
  private readonly vec = { x: 0, y: 0 };

  private edge(b: number): boolean {
    return this.primed && this.cur[b] === 1 && this.prev[b] === 0;
  }

  /** Forget previous button state: the next poll records state without producing edges. */
  reset(): void {
    this.primed = false;
    this.prev.fill(0);
    this.maskPending = true;
  }

  private held(b: number): boolean {
    return this.cur[b] === 1 && this.mask[b] === 0;
  }

  read(pads: ArrayLike<PadLike | null> | null | undefined): PadFrame {
    const f = this.frame;
    this.cur.fill(0);
    let connected = false;
    let lx = 0, ly = 0, lm = 0, rx = 0, ry = 0, rm = 0;
    const n = pads ? pads.length : 0;
    for (let i = 0; i < n; i++) {
      const p = pads![i];
      if (!p || !p.connected) continue;
      connected = true;
      for (const b of WATCHED) {
        const btn = b < p.buttons.length ? p.buttons[b] : undefined;
        if (btn && (btn.pressed || btn.value > 0.5)) this.cur[b] = 1;
      }
      const ax = p.axes.length > 1 ? p.axes[0] : 0, ay = p.axes.length > 1 ? p.axes[1] : 0;
      const bx = p.axes.length > 3 ? p.axes[2] : 0, by = p.axes.length > 3 ? p.axes[3] : 0;
      const am = Math.hypot(ax, ay), bm = Math.hypot(bx, by);
      if (am > lm) { lm = am; lx = ax; ly = ay; }
      if (bm > rm) { rm = bm; rx = bx; ry = by; }
    }

    if (this.maskPending) {
      this.maskPending = false;
      for (const b of WATCHED) this.mask[b] = this.cur[b];
    } else {
      for (const b of WATCHED) if (this.cur[b] === 0) this.mask[b] = 0;
    }

    f.connected = connected;
    stickVector(lx, ly, PAD_STICK_DEAD_ZONE, STICK_SATURATION, this.vec);
    f.moveX = this.vec.x;
    f.moveY = this.vec.y;
    if (rm >= PAD_AIM_THRESHOLD) {
      f.aimX = rx / rm;
      f.aimY = ry / rm;
      f.aimMag = responseCurve(Math.min(1, rm), PAD_STICK_DEAD_ZONE, STICK_SATURATION);
    } else {
      f.aimX = 0; f.aimY = 0; f.aimMag = 0;
    }

    f.attackHeld = this.held(PAD_BUTTON.A);
    f.attackPressed = this.edge(PAD_BUTTON.A);
    for (let s = 0; s < 3; s++) {
      f.abilityHeld[s] = this.held(ABILITY_BUTTONS[s]);
      f.abilityPressed[s] = this.edge(ABILITY_BUTTONS[s]);
    }
    f.dodgePressed = this.edge(PAD_BUTTON.RB);
    f.potionPressed = this.edge(PAD_BUTTON.LB);
    f.pausePressed = this.edge(PAD_BUTTON.START);
    f.pickupPressed = this.edge(PAD_BUTTON.DPAD_DOWN);
    f.bagPressed = this.edge(PAD_BUTTON.BACK);

    let anyEdge = false;
    for (const b of WATCHED) if (this.edge(b)) { anyEdge = true; break; }
    f.activity = anyEdge || lm > PAD_ACTIVITY_THRESHOLD || rm > PAD_ACTIVITY_THRESHOLD;

    this.prev.set(this.cur);
    this.primed = true;
    return f;
  }
}
