/**
 * Base of every menu screen: a full-viewport <section role="dialog"> that fades in and out. Closed
 * screens are `inert` and `visibility: hidden`, so they take no pointer, focus or accessibility
 * events; the UiManager opens one screen at a time.
 */
import { h, uid } from '../dom';
// Shared menu styles must precede every screen stylesheet (screens import this module first).
import '../styles/menus.css';

export type ScreenId = 'title' | 'pause' | 'settings' | 'results' | 'howto' | 'report';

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
