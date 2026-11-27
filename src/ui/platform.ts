/**
 * Platform detection for the install hint (pure; unit-tested in tests/ui-platform.test.ts).
 *
 * The hint ("Share, then Add to Home Screen") is shown in iOS Safari when the game is not already
 * running as a Home-Screen web app. iPadOS reports a desktop Mac user agent, so a Mac with touch
 * points counts as iOS. Other iOS browsers and in-app web views are excluded: their share menus differ.
 */
export interface NavigatorInfo {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  /** iOS Safari only: true when launched from the Home Screen. */
  standalone?: boolean;
}

export function isIOS(nav: NavigatorInfo): boolean {
  if (/iPhone|iPad|iPod/i.test(nav.userAgent)) return true;
  return nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1;
}

/** iOS Safari proper (not Chrome, Firefox, Edge or an app's embedded browser). */
export function isIOSSafari(nav: NavigatorInfo): boolean {
  if (!isIOS(nav)) return false;
  const ua = nav.userAgent;
  if (/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA\/|FBAN|FBAV|Instagram|Line\/|Twitter|Snapchat/i.test(ua)) return false;
  return /Safari\//.test(ua) || /Version\//.test(ua);
}

/**
 * @param displayModeStandalone result of matchMedia('(display-mode: standalone)') or '(display-mode: fullscreen)'.
 */
export function isStandalone(nav: NavigatorInfo, displayModeStandalone: boolean): boolean {
  return nav.standalone === true || displayModeStandalone;
}

export function shouldShowInstallHint(nav: NavigatorInfo, displayModeStandalone: boolean, dismissed: boolean): boolean {
  return !dismissed && isIOSSafari(nav) && !isStandalone(nav, displayModeStandalone);
}

/** Read the live browser state (DOM only). */
export function readNavigatorInfo(win: Window): { nav: NavigatorInfo; displayModeStandalone: boolean } {
  const n = win.navigator as Navigator & { standalone?: boolean };
  const mm = (q: string): boolean => typeof win.matchMedia === 'function' && win.matchMedia(q).matches;
  return {
    nav: { userAgent: n.userAgent ?? '', platform: n.platform, maxTouchPoints: n.maxTouchPoints, standalone: n.standalone },
    displayModeStandalone: mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)'),
  };
}
