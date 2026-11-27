import { describe, expect, it } from 'vitest';
import { isActivationEvent } from '../src/ui/gesture';
import { isIOS, isIOSSafari, isStandalone, shouldShowInstallHint } from '../src/ui/platform';

const UA = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iphoneInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 357.0.0.25.101',
  ipadDesktopMode: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
};

describe('install hint detection', () => {
  it('recognises iPhone and iPadOS (desktop user agent with touch)', () => {
    expect(isIOS({ userAgent: UA.iphoneSafari })).toBe(true);
    expect(isIOS({ userAgent: UA.ipadDesktopMode, platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true);
    expect(isIOS({ userAgent: UA.macSafari, platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false);
    expect(isIOS({ userAgent: UA.android })).toBe(false);
  });

  it('only Safari proper counts as iOS Safari', () => {
    expect(isIOSSafari({ userAgent: UA.iphoneSafari })).toBe(true);
    expect(isIOSSafari({ userAgent: UA.iphoneChrome })).toBe(false);
    expect(isIOSSafari({ userAgent: UA.iphoneInstagram })).toBe(false);
  });

  it('standalone via navigator.standalone or display-mode', () => {
    expect(isStandalone({ userAgent: UA.iphoneSafari, standalone: true }, false)).toBe(true);
    expect(isStandalone({ userAgent: UA.iphoneSafari, standalone: false }, true)).toBe(true);
    expect(isStandalone({ userAgent: UA.iphoneSafari, standalone: false }, false)).toBe(false);
  });

  it('shows the hint only in an iOS Safari tab that has not dismissed it', () => {
    const tab = { userAgent: UA.iphoneSafari, standalone: false };
    expect(shouldShowInstallHint(tab, false, false)).toBe(true);
    expect(shouldShowInstallHint(tab, false, true)).toBe(false);
    expect(shouldShowInstallHint({ ...tab, standalone: true }, false, false)).toBe(false);
    expect(shouldShowInstallHint({ userAgent: UA.android }, false, false)).toBe(false);
    expect(shouldShowInstallHint({ userAgent: UA.macSafari, platform: 'MacIntel', maxTouchPoints: 0 }, false, false)).toBe(false);
  });
});

describe('first-gesture activation rules', () => {
  it('touch activates on release, mouse on press, keys except Escape', () => {
    expect(isActivationEvent('pointerdown', 'touch')).toBe(false);
    expect(isActivationEvent('pointerup', 'touch')).toBe(true);
    expect(isActivationEvent('pointerup', 'pen')).toBe(true);
    expect(isActivationEvent('touchend')).toBe(true);
    expect(isActivationEvent('pointerdown', 'mouse')).toBe(true);
    expect(isActivationEvent('pointerup', 'mouse')).toBe(false);
    expect(isActivationEvent('mousedown')).toBe(true);
    expect(isActivationEvent('click')).toBe(true);
    expect(isActivationEvent('keydown', undefined, 'Enter')).toBe(true);
    expect(isActivationEvent('keydown', undefined, 'Escape')).toBe(false);
    expect(isActivationEvent('scroll')).toBe(false);
  });
});
