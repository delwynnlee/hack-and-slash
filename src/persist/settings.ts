/**
 * Settings persistence: loadSettings() / saveSettings() over a SaveStore (A/B slots + checksum).
 *
 * Loading always yields a complete, valid Settings object: stored values are merged over
 * DEFAULT_SETTINGS and every field is validated and clamped (settingsSchema.ts); corrupt JSON or
 * unusable slots fall back to the other slot, then to defaults. Version 0 is the shape written before
 * versioned saves existed: a bare JSON object under the key 'hc.settings', possibly partial.
 */
import type { Settings } from '../app/contracts';
import { SaveStore } from './save';
import { sanitizeSettings } from './settingsSchema';
import type { KeyValueStorage } from './storage';

export { sanitizeSettings, settingsEqual, SETTINGS_RULES, SETTINGS_KEYS, type SettingsKey } from './settingsSchema';

export const SETTINGS_KEY = 'hc.settings';
export const SETTINGS_SAVE_VERSION = 1;

export function createSettingsStore(storage?: KeyValueStorage): SaveStore<Settings> {
  return new SaveStore<Settings>({
    key: SETTINGS_KEY,
    version: SETTINGS_SAVE_VERSION,
    defaults: () => sanitizeSettings(null),
    validate: (data) => (data !== null && typeof data === 'object' && !Array.isArray(data) ? sanitizeSettings(data) : null),
    migrations: {
      0: (old: unknown) => (old !== null && typeof old === 'object' ? { ...(old as object), version: 1 } : old),
    },
    storage,
  });
}

let shared: SaveStore<Settings> | null = null;

function storeFor(storage?: KeyValueStorage): SaveStore<Settings> {
  if (storage) return createSettingsStore(storage);
  if (!shared) shared = createSettingsStore();
  return shared;
}

/** Stored settings merged over the defaults; never throws. `storage` defaults to localStorage. */
export function loadSettings(storage?: KeyValueStorage): Settings {
  return storeFor(storage).load();
}

/** Validate and persist. Returns false if storage refused the write (kept in memory for the session). */
export function saveSettings(s: Settings, storage?: KeyValueStorage): boolean {
  return storeFor(storage).save(sanitizeSettings(s));
}
