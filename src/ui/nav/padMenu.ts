/**
 * Gamepad → menu actions (pure polling logic; unit-tested in tests/ui-nav.test.ts).
 *
 * Standard mapping: D-pad or left stick move focus (with hold-to-repeat), A confirms, B goes back,
 * Start resumes. Edges are detected against the previous poll and the first poll after `reset()` only
 * records state, so the button that opened a menu (Start) or closed the previous one (A) does not
 * immediately act again.
 */
export interface PadButtonLike { pressed: boolean; value: number }
export interface PadLike { connected: boolean; axes: ArrayLike<number>; buttons: ArrayLike<PadButtonLike> }

export type PadMenuAction = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'start';

const BTN_A = 0;
const BTN_B = 1;
const BTN_START = 9;
const DPAD_UP = 12;
const DPAD_DOWN = 13;
const DPAD_LEFT = 14;
const DPAD_RIGHT = 15;
const STICK_THRESHOLD = 0.55;
/** Seconds a direction must be held before it repeats, then the repeat interval. */
export const REPEAT_DELAY = 0.38;
export const REPEAT_INTERVAL = 0.11;

type Dir = 'up' | 'down' | 'left' | 'right' | null;

function pressed(pad: PadLike, i: number): boolean {
  const b = pad.buttons[i];
  return !!b && (b.pressed || b.value > 0.5);
}

export class PadMenuReader {
  private prevConfirm = false;
  private prevBack = false;
  private prevStart = false;
  private dir: Dir = null;
  private held = 0;
  private nextRepeat = 0;
  private primed = false;

  /** Forget state; the next poll only records what is held. */
  reset(): void {
    this.primed = false;
    this.dir = null;
  }

  /** Merge all connected pads and return this poll's actions (at most one direction). */
  poll(pads: ArrayLike<PadLike | null>, dt: number, out: PadMenuAction[] = []): PadMenuAction[] {
    out.length = 0;
    let confirm = false, back = false, start = false, sx = 0, sy = 0;
    let up = false, down = false, left = false, right = false;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (!p || !p.connected) continue;
      confirm ||= pressed(p, BTN_A);
      back ||= pressed(p, BTN_B);
      start ||= pressed(p, BTN_START);
      up ||= pressed(p, DPAD_UP);
      down ||= pressed(p, DPAD_DOWN);
      left ||= pressed(p, DPAD_LEFT);
      right ||= pressed(p, DPAD_RIGHT);
      const ax = p.axes.length > 1 ? p.axes[0] : 0;
      const ay = p.axes.length > 1 ? p.axes[1] : 0;
      if (Math.abs(ax) > Math.abs(sx)) sx = ax;
      if (Math.abs(ay) > Math.abs(sy)) sy = ay;
    }
    let dir: Dir = up ? 'up' : down ? 'down' : left ? 'left' : right ? 'right' : null;
    if (!dir && Math.max(Math.abs(sx), Math.abs(sy)) > STICK_THRESHOLD) {
      dir = Math.abs(sx) > Math.abs(sy) ? (sx > 0 ? 'right' : 'left') : sy > 0 ? 'down' : 'up';
    }

    if (!this.primed) {
      this.primed = true;
      this.prevConfirm = confirm;
      this.prevBack = back;
      this.prevStart = start;
      this.dir = dir;
      this.held = 0;
      this.nextRepeat = REPEAT_DELAY;
      return out;
    }

    if (dir !== this.dir) {
      this.dir = dir;
      this.held = 0;
      this.nextRepeat = REPEAT_DELAY;
      if (dir) out.push(dir);
    } else if (dir) {
      this.held += dt;
      if (this.held >= this.nextRepeat) {
        this.nextRepeat += REPEAT_INTERVAL;
        out.push(dir);
      }
    }
    if (confirm && !this.prevConfirm) out.push('confirm');
    if (back && !this.prevBack) out.push('back');
    if (start && !this.prevStart) out.push('start');
    this.prevConfirm = confirm;
    this.prevBack = back;
    this.prevStart = start;
    return out;
  }
}
