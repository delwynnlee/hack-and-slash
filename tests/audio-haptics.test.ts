import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../src/app/contracts';
import { Haptics, PRESS_MAX_PER_SECOND } from '../src/audio/Haptics';
import { isAppleTouchDevice, NullDriver, VibrateDriver, type HapticDriver } from '../src/audio/haptics/drivers';
import { MAX_PULSES_PER_SECOND, strongerPattern, type HapticPattern } from '../src/audio/haptics/patterns';
import type { FxEvent } from '../src/sim/types';

function setup(settings: Partial<Settings> = {}) {
  const played: HapticPattern[] = [];
  let disposed = false;
  const driver: HapticDriver = { kind: 'ios-switch', play: (p) => { played.push(p); }, dispose: () => { disposed = true; } };
  let clock = 0;
  const h = new Haptics({ ...DEFAULT_SETTINGS, ...settings }, driver, () => clock);
  return { h, played, advance: (ms: number) => { clock += ms; }, isDisposed: () => disposed };
}

const haptic = (pattern: HapticPattern): FxEvent => ({ type: 'haptic', pattern });

describe('Haptics', () => {
  it('fires the strongest haptic event of a frame once', () => {
    const { h, played } = setup();
    h.handleFx([haptic('light'), { type: 'shake', intensity: 1, duration: 0.2 }, haptic('heavy'), haptic('medium')]);
    expect(played).toEqual(['heavy']);
    h.handleFx([{ type: 'sfx', id: 'slam' }]);
    h.handleFx([]);
    expect(played).toEqual(['heavy']);
  });

  it('exposes light/medium/heavy and a bound click', () => {
    const { h, played } = setup();
    h.light();
    h.medium();
    h.heavy();
    const click = h.click;
    click();
    expect(played).toEqual(['light', 'medium', 'heavy', 'light']);
  });

  it('is silent while settings.haptics is false and follows applySettings', () => {
    const { h, played } = setup({ haptics: false });
    h.heavy();
    h.handleFx([haptic('medium')]);
    expect(played).toEqual([]);
    h.applySettings({ ...DEFAULT_SETTINGS, haptics: true });
    h.light();
    expect(played).toEqual(['light']);
    h.applySettings({ ...DEFAULT_SETTINGS, haptics: false });
    h.light();
    expect(played).toEqual(['light']);
  });

  it('caps pulses at 12 per second', () => {
    const { h, played, advance } = setup();
    for (let i = 0; i < 30; i++) { h.light(); advance(10); }
    expect(played).toHaveLength(MAX_PULSES_PER_SECOND);
    advance(1000);
    h.light();
    expect(played).toHaveLength(MAX_PULSES_PER_SECOND + 1);
  });

  it('heavy costs two pulses and degrades to medium when only one is left', () => {
    const { h, played } = setup();
    for (let i = 0; i < 5; i++) h.heavy();
    expect(played).toEqual(['heavy', 'heavy', 'heavy', 'heavy', 'heavy']);
    h.light();
    h.heavy();
    expect(played.slice(5)).toEqual(['light', 'medium']);
    h.heavy();
    expect(played).toHaveLength(7);
  });

  it('reports support and releases the driver on dispose', () => {
    const { h, isDisposed, played } = setup();
    expect(h.supported).toBe(true);
    expect(h.driverKind).toBe('ios-switch');
    h.dispose();
    expect(isDisposed()).toBe(true);
    h.heavy();
    expect(played).toEqual([]);
    const none = new Haptics(DEFAULT_SETTINGS, new NullDriver(), () => 0);
    expect(none.supported).toBe(false);
    none.heavy();
  });

  it('picks the stronger of two patterns', () => {
    expect(strongerPattern(null, 'light')).toBe('light');
    expect(strongerPattern('medium', 'light')).toBe('medium');
    expect(strongerPattern('medium', 'heavy')).toBe('heavy');
  });
});

describe('isAppleTouchDevice', () => {
  it('recognises iPhone and iPadOS, not desktop Macs or Android', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
    const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
    expect(isAppleTouchDevice({ userAgent: iphone, maxTouchPoints: 5, platform: 'iPhone' })).toBe(true);
    expect(isAppleTouchDevice({ userAgent: mac, maxTouchPoints: 5, platform: 'MacIntel' })).toBe(true);
    expect(isAppleTouchDevice({ userAgent: mac, maxTouchPoints: 0, platform: 'MacIntel' })).toBe(false);
    expect(isAppleTouchDevice({ userAgent: android, maxTouchPoints: 5, platform: 'Linux armv8l' })).toBe(false);
  });
});

describe('Haptics.press (gesture-bound control presses)', () => {
  it('plays a single-pulse pattern synchronously, per control kind', () => {
    const { h, played } = setup();
    expect(h.press('attack')).toBe(true);
    expect(h.press('dodge')).toBe(true);
    expect(h.press('potion')).toBe(true);
    expect(h.press('ability')).toBe(true);
    // Played inside the call (no timer / frame in between) and never the two-pulse 'heavy'.
    expect(played).toEqual(['light', 'medium', 'light', 'medium']);
  });

  it('uses one synchronous long vibration for a reveal tap; combat heavy still plays its two pulses', () => {
    const played: VibratePattern[] = [];
    const nav = { vibrate: (p: VibratePattern) => { played.push(p); return true; } } as Navigator;
    const h = new Haptics(DEFAULT_SETTINGS, new VibrateDriver(nav), () => 1000);
    h.press('loot');
    h.heavy();
    expect(played).toEqual([28, [28, 45, 28]]);
  });

  it('is not starved by combat haptics (separate budget)', () => {
    const { h, played } = setup();
    for (let i = 0; i < MAX_PULSES_PER_SECOND * 2; i++) h.handleFx([haptic('heavy')]);
    const events = played.length;
    expect(h.press('attack')).toBe(true);
    expect(played.length).toBe(events + 1);
  });

  it('caps runaway presses and recovers after the window', () => {
    const { h, advance } = setup();
    let ok = 0;
    for (let i = 0; i < PRESS_MAX_PER_SECOND + 5; i++) if (h.press('attack')) ok++;
    expect(ok).toBe(PRESS_MAX_PER_SECOND);
    advance(1001);
    expect(h.press('attack')).toBe(true);
  });

  it('respects the setting and devices without haptics', () => {
    const { h, played } = setup({ haptics: false });
    expect(h.press('attack')).toBe(false);
    expect(played).toEqual([]);
    const none = new Haptics(DEFAULT_SETTINGS, new NullDriver(), () => 0);
    expect(none.press('dodge')).toBe(false);
  });
});
