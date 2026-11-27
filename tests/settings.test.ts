import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../src/app/contracts';
import { encodeSlot } from '../src/persist/saveCodec';
import { createSettingsStore, describeSettingsLoad, loadSettings, sanitizeSettings, saveSettings, SETTINGS_KEYS, SETTINGS_RULES, settingsEqual } from '../src/persist/settings';
import { MemoryStorage, type KeyValueStorage } from '../src/persist/storage';

class FakeLocalStorage implements KeyValueStorage {
  readonly map = new Map<string, string>();
  failWrites = false;
  getItem(key: string): string | null { return this.map.get(key) ?? null; }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.map.set(key, value);
  }
  removeItem(key: string): void { this.map.delete(key); }
}

describe('settings schema', () => {
  it('has a rule for every Settings field except the schema version', () => {
    const fields = Object.keys(DEFAULT_SETTINGS).filter((k) => k !== 'version').sort();
    expect([...SETTINGS_KEYS].sort()).toEqual(fields);
  });

  it('defaults satisfy their own rules', () => {
    expect(sanitizeSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    for (const key of SETTINGS_KEYS) {
      const rule = SETTINGS_RULES[key];
      const v = DEFAULT_SETTINGS[key];
      if (rule.kind === 'number') {
        expect(v).toBeGreaterThanOrEqual(rule.min);
        expect(v).toBeLessThanOrEqual(rule.max);
      }
    }
  });
});

describe('sanitizeSettings', () => {
  it('clamps every numeric field into range', () => {
    const s = sanitizeSettings({
      masterVolume: 4, sfxVolume: -1, ambienceVolume: 1.5, screenShake: -0.2,
      controlScale: 9, controlOpacity: 0.01, maxPixelRatio: 0.25,
    });
    expect(s).toMatchObject({
      masterVolume: 1, sfxVolume: 0, ambienceVolume: 1, screenShake: 0,
      controlScale: 1.3, controlOpacity: 0.3, maxPixelRatio: 1,
    });
    expect(sanitizeSettings({ controlScale: 0.1, maxPixelRatio: 7 })).toMatchObject({ controlScale: 0.8, maxPixelRatio: 3 });
  });

  it('replaces wrong types, non-finite numbers and unknown enum values with defaults', () => {
    const s = sanitizeSettings({
      masterVolume: NaN, sfxVolume: '0.5', ambienceVolume: Infinity, hitStop: 'yes', haptics: 1,
      effects: 'ultra', frameRateCap: 90, aimAssist: 'aimbot', lastTier: 'godlike', showFps: null,
    });
    const { version: _v, ...rest } = s;
    const { version: _d, ...defaults } = DEFAULT_SETTINGS;
    expect(rest).toEqual(defaults);
  });

  it('keeps valid values, drops unknown keys and pins the version', () => {
    const s = sanitizeSettings({ effects: 'low', frameRateCap: 120, lastTier: 'ascendant', leftHanded: true, version: 99, cheat: true });
    expect(s).toMatchObject({ effects: 'low', frameRateCap: 120, lastTier: 'ascendant', leftHanded: true, version: 1 });
    expect('cheat' in s).toBe(false);
  });

  it('returns a complete defaults object for garbage input', () => {
    for (const junk of [null, undefined, 42, 'text', [1, 2]]) expect(sanitizeSettings(junk)).toEqual(DEFAULT_SETTINGS);
  });

  it('settingsEqual compares every field', () => {
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS })).toBe(true);
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, showFps: true })).toBe(false);
  });
});

describe('loadSettings / saveSettings', () => {
  it('returns defaults when nothing is stored', () => {
    expect(loadSettings(new FakeLocalStorage())).toEqual(DEFAULT_SETTINGS);
  });

  it('round-trips through storage', () => {
    const ls = new FakeLocalStorage();
    const mine: Settings = { ...DEFAULT_SETTINGS, masterVolume: 0.35, effects: 'medium', leftHanded: true, frameRateCap: 120, lastTier: 'risen' };
    expect(saveSettings(mine, ls)).toBe(true);
    expect(loadSettings(ls)).toEqual(mine);
  });

  it('clamps values that were saved out of range', () => {
    const ls = new FakeLocalStorage();
    ls.map.set('hc.settings.a', encodeSlot(1, 1, JSON.stringify({ ...DEFAULT_SETTINGS, screenShake: 3, controlScale: 0.2 })));
    expect(loadSettings(ls)).toMatchObject({ screenShake: 1, controlScale: 0.8 });
  });

  it('tolerates corrupt JSON in one slot and in both slots', () => {
    const ls = new FakeLocalStorage();
    saveSettings({ ...DEFAULT_SETTINGS, sfxVolume: 0.2 }, ls);
    saveSettings({ ...DEFAULT_SETTINGS, sfxVolume: 0.4 }, ls);
    ls.map.set('hc.settings.b', 'HC|2|1|ffffffff|{"sfxVolume":');
    expect(loadSettings(ls).sfxVolume).toBe(0.2);
    ls.map.set('hc.settings.a', '\u0000\u0001 not json');
    expect(loadSettings(ls)).toEqual(DEFAULT_SETTINGS);
  });

  it('migrates unversioned (v0) settings and merges them over the defaults', () => {
    const ls = new FakeLocalStorage();
    ls.map.set('hc.settings', JSON.stringify({ masterVolume: 0.5, showFps: true, effects: 'bogus' }));
    const store = createSettingsStore(ls);
    expect(store.load()).toEqual({ ...DEFAULT_SETTINGS, masterVolume: 0.5, showFps: true });
    expect(store.lastLoad.source).toBe('legacy');
  });

  it('ignores corrupt legacy JSON', () => {
    const ls = new FakeLocalStorage();
    ls.map.set('hc.settings', '{"masterVolume":');
    expect(loadSettings(ls)).toEqual(DEFAULT_SETTINGS);
  });

  it('sanitizes before saving and survives a refused write', () => {
    const ls = new FakeLocalStorage();
    const store = createSettingsStore(ls);
    store.save(sanitizeSettings({ ...DEFAULT_SETTINGS, masterVolume: 2 }));
    expect(store.load().masterVolume).toBe(1);
    ls.failWrites = true;
    expect(store.save({ ...DEFAULT_SETTINGS, showFps: true })).toBe(false);
    expect(store.load().showFps).toBe(true);
    expect(saveSettings(DEFAULT_SETTINGS, new MemoryStorage())).toBe(true);
  });
});

describe('settings provenance (playtest reports, criterion 10)', () => {
  it('describes where the last load came from', () => {
    const storage = new MemoryStorage();
    const store = createSettingsStore(storage);
    store.load();
    expect(describeSettingsLoad(store.lastLoad)).toBe('defaults (nothing stored)');
    store.save({ ...DEFAULT_SETTINGS, effects: 'medium' });
    store.save({ ...DEFAULT_SETTINGS, effects: 'low' });
    const again = createSettingsStore(storage);
    expect(again.load().effects).toBe('low');
    expect(describeSettingsLoad(again.lastLoad)).toMatch(/^slot [ab], save #\d+$/);
    expect(describeSettingsLoad(null)).toBe('not loaded');
  });
});
