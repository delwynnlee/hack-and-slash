/**
 * iOS Safari install hint: "For full screen, tap Share, then Add to Home Screen". Shown on the title
 * screen only when running in a Safari tab (not from the Home Screen); dismissing it is remembered.
 */
import { defaultStorage, safeGet, safeSet, type KeyValueStorage } from '../../persist/storage';
import { button, h } from '../dom';
import { readNavigatorInfo, shouldShowInstallHint } from '../platform';

export const INSTALL_HINT_KEY = 'hc.ui.installHintDismissed';

const SHARE_GLYPH = '<svg viewBox="0 0 20 24" aria-hidden="true"><path d="M10 2 V15 M5.5 6.5 L10 2 L14.5 6.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.5 10 H3.5 V22 H16.5 V10 H13.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

export class InstallHint {
  readonly el: HTMLElement;
  private dismissed: boolean;

  constructor(win: Window, private readonly storage: KeyValueStorage = defaultStorage(), force = false) {
    this.dismissed = safeGet(storage, INSTALL_HINT_KEY) === '1';
    const { nav, displayModeStandalone } = readNavigatorInfo(win);
    const show = force ? !this.dismissed : shouldShowInstallHint(nav, displayModeStandalone, this.dismissed);
    const close = button('hc-install__close', '', () => this.dismiss(), { 'aria-label': 'Dismiss' });
    close.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3 L11 11 M11 3 L3 11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    this.el = h('aside', { class: 'hc-install', 'aria-label': 'Install tip', hidden: !show }, [
      h('span', { class: 'hc-install__icon', html: SHARE_GLYPH }),
      h('p', { class: 'hc-install__text' }, [
        'For full screen, tap ',
        h('b', { text: 'Share' }),
        ', then ',
        h('b', { text: 'Add to Home Screen' }),
        '.',
      ]),
      close,
    ]);
  }

  get isShown(): boolean { return !this.el.hidden; }

  dismiss(): void {
    this.dismissed = true;
    this.el.hidden = true;
    safeSet(this.storage, INSTALL_HINT_KEY, '1');
  }
}
