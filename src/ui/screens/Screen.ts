/**
 * Base of every menu screen: a full-viewport <section role="dialog"> that fades in and out. Closed
 * screens are `inert` and `visibility: hidden`, so they take no pointer, focus or accessibility
 * events; the UiManager opens one screen at a time.
 */
import { h, uid } from '../dom';
// Shared menu styles must precede every screen stylesheet (screens import this module first).
import '../styles/menus.css';

/**
 * Menu screens. M2 (SPEC §2.4): 'chapel' (Inc 2), 'inventory' (Inc 1), 'forge' (Inc 2), 'stash' (Inc 4),
 * 'journal' (Inc 4), 'floorMap' (Inc 2); stream E builds each as a Screen subclass. Inc 2 W0 delta: 'stairs' (the
 * stairs summary, whose first step is "Leave it?" when Rare+ loot is left, SPEC §1.4, §7.2).
 */
export type ScreenId = 'title' | 'pause' | 'settings' | 'results' | 'howto' | 'report'
  | 'chapel' | 'inventory' | 'forge' | 'stash' | 'journal' | 'floorMap' | 'stairs';

export abstract class Screen {
  readonly el: HTMLElement;
  /** Element labelling the dialog (its heading). */
  protected readonly titleId = uid('hc-title');
  private openState = false;

  constructor(readonly id: ScreenId, label: string) {
    this.el = h('section', {
      class: `hc-screen hc-screen--${id}`,
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': label,
      inert: true,
      tabindex: '-1',
    });
  }

  get isOpen(): boolean { return this.openState; }

  setOpen(open: boolean): void {
    if (open === this.openState) return;
    this.openState = open;
    this.el.toggleAttribute('inert', !open);
    this.el.classList.toggle('is-open', open);
    if (open) this.onOpen();
    else this.onClose();
  }

  /** The control focused when the screen opens with keyboard or gamepad. */
  abstract initialFocus(): HTMLElement | null;

  /** Escape / gamepad B. */
  abstract back(): void;

  protected onOpen(): void {}
  protected onClose(): void {}
}
