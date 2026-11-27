/**
 * Keyboard and gamepad navigation for the menus.
 *
 * Keyboard (window, capture phase, only while a menu is open): arrow keys move focus spatially
 * between the visible controls of the open screen (Left / Right are left to a focused slider);
 * Escape goes back; P resumes from the pause menu. Handled keys stop propagating, so the game's own
 * key handlers (Escape / P = pause) never see the key that closed a menu. Tab and Enter / Space keep
 * their native behaviour on real buttons.
 *
 * Gamepad: polled with requestAnimationFrame only while a menu is open and a pad is connected
 * (D-pad / left stick move, A confirms, B goes back, Start resumes). Phones never pay for it.
 */
import { focusablesIn } from '../dom';
import { pickInDirection, type Box, type NavDir } from './spatial';
import { PadMenuReader, type PadLike, type PadMenuAction } from './padMenu';

export interface MenuNavHost {
  /** Root element of the open screen, or null when no menu is open. */
  activeRoot(): HTMLElement | null;
  back(): void;
  /** Start / P: resume if the pause menu is open. */
  resume(): void;
  /**
   * Keyboard or gamepad was used. Returns true when it moved focus onto the screen's primary control
   * (nothing was focused yet); that press is then consumed instead of moving or activating.
   */
  keyboardUsed(): boolean;
}

const KEY_DIRS: Readonly<Record<string, NavDir>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

export class MenuNavigator {
  private readonly reader = new PadMenuReader();
  private readonly actions: PadMenuAction[] = [];
  private raf = 0;
  private lastT = 0;
  private padConnected = false;
  private active = false;

  private readonly onKey = (e: KeyboardEvent): void => {
    const root = this.host.activeRoot();
    if (!root || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const dir = KEY_DIRS[e.key];
    if (dir) {
      const focused = this.doc.activeElement as HTMLElement | null;
      const inRange = focused instanceof HTMLInputElement && focused.type === 'range';
      if (inRange && (dir === 'left' || dir === 'right')) return;
      e.preventDefault();
      e.stopPropagation();
      if (!this.host.keyboardUsed()) this.move(root, dir);
      return;
    }
    if (e.key === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      this.host.keyboardUsed();
      if (e.key === 'Escape') this.host.back();
      else this.host.resume();
      return;
    }
    if (e.key === 'Tab') this.host.keyboardUsed();
  };

  private readonly onPadConnect = (): void => {
    this.padConnected = true;
    this.updatePolling();
  };

  private readonly onPadDisconnect = (): void => {
    this.padConnected = this.readPads().some((p) => !!p && p.connected);
    this.updatePolling();
  };

  private readonly tick = (t: number): void => {
    this.raf = 0;
    if (!this.active || !this.padConnected) return;
    const dt = this.lastT > 0 ? Math.min(0.1, (t - this.lastT) / 1000) : 0;
    this.lastT = t;
    const root = this.host.activeRoot();
    this.reader.poll(this.readPads(), dt, this.actions);
    if (root && this.actions.length > 0) {
      const focusedPrimary = this.host.keyboardUsed();
      for (const a of this.actions) {
        if (focusedPrimary && a !== 'back' && a !== 'start') continue;
        this.apply(root, a);
      }
    }
    this.raf = this.win.requestAnimationFrame(this.tick);
  };

  constructor(private readonly win: Window, private readonly doc: Document, private readonly host: MenuNavHost) {
    win.addEventListener('keydown', this.onKey, true);
    win.addEventListener('gamepadconnected', this.onPadConnect);
    win.addEventListener('gamepaddisconnected', this.onPadDisconnect);
  }

  /** Called by the UiManager whenever a menu opens or all menus close. */
  setActive(active: boolean): void {
    if (active === this.active) return;
    this.active = active;
    if (active) this.reader.reset();
    this.updatePolling();
  }

  /** Move focus within `root` in `dir` (focuses the first control when nothing inside is focused). */
  move(root: HTMLElement, dir: NavDir): void {
    const items = focusablesIn(root);
    if (items.length === 0) return;
    const focused = this.doc.activeElement as HTMLElement | null;
    const current = focused && root.contains(focused) ? items.indexOf(focused) : -1;
    if (current < 0) {
      items[0].focus({ preventScroll: false });
      return;
    }
    const others: HTMLElement[] = [];
    const boxes: Box[] = [];
    for (let i = 0; i < items.length; i++) {
      if (i === current) continue;
      others.push(items[i]);
      boxes.push(boxOf(items[i]));
    }
    const pick = pickInDirection(boxOf(items[current]), boxes, dir);
    if (pick >= 0) others[pick].focus({ preventScroll: false });
  }

  destroy(): void {
    this.win.removeEventListener('keydown', this.onKey, true);
    this.win.removeEventListener('gamepadconnected', this.onPadConnect);
    this.win.removeEventListener('gamepaddisconnected', this.onPadDisconnect);
    if (this.raf) this.win.cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private apply(root: HTMLElement, a: PadMenuAction): void {
    switch (a) {
      case 'up':
      case 'down':
      case 'left':
      case 'right': {
        const focused = this.doc.activeElement;
        if (focused instanceof HTMLInputElement && focused.type === 'range' && (a === 'left' || a === 'right')) {
          if (a === 'left') focused.stepDown();
          else focused.stepUp();
          focused.dispatchEvent(new Event('input', { bubbles: true }));
          focused.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          this.move(root, a);
        }
        break;
      }
      case 'confirm': {
        const focused = this.doc.activeElement as HTMLElement | null;
        if (focused && root.contains(focused) && typeof focused.click === 'function') focused.click();
        else this.move(root, 'down');
        break;
      }
      case 'back':
        this.host.back();
        break;
      case 'start':
        this.host.resume();
        break;
    }
  }

  private readPads(): (PadLike | null)[] {
    const nav = this.win.navigator as Navigator & { getGamepads?: () => (Gamepad | null)[] };
    if (typeof nav.getGamepads !== 'function') return [];
    try {
      return Array.from(nav.getGamepads());
    } catch {
      return [];
    }
  }

  private updatePolling(): void {
    const want = this.active && this.padConnected;
    if (want && !this.raf) {
      this.lastT = 0;
      this.raf = this.win.requestAnimationFrame(this.tick);
    } else if (!want && this.raf) {
      this.win.cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }
}
