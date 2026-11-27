/**
 * Settings persistence: loadSettings() / saveSettings() over a SaveStore (A/B slots + checksum).
 *
 * Loading always yields a complete, valid Settings object: stored values are merged over
 * DEFAULT_SETTINGS and every field is validated and clamped (settingsSchema.ts); corrupt JSON or
 * unusable slots fall back to the other slot, then to defaults. Version 0 is the shape written before
 * versioned saves existed: a bare JSON object under the key 'hc.settings', possibly partial.
 */
import type { Settings } from '../app/contracts';
import { SaveStore, type LoadReport } from './save';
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

/**
 * Where the shared store's last load came from (playtest reports, criterion 10: "settings persist"):
 * e.g. "slot a, save #12", "defaults (nothing stored)", "slot b (fallback: 1 unusable slot)".
 */
export function describeSettingsLoad(r: LoadReport | null = shared ? shared.lastLoad : null): string {
  if (!r) return 'not loaded';
  if (r.source === 'defaults') return r.rejectedSlots > 0 ? `defaults (${r.rejectedSlots} unusable slot${r.rejectedSlots === 1 ? '' : 's'})` : 'defaults (nothing stored)';
  if (r.source === 'legacy') return 'legacy key (migrated from v0)';
  const base = `slot ${r.slot ?? '?'}, save #${r.seq}`;
  const notes: string[] = [];
  if (r.source === 'fallback') notes.push(`fallback: ${r.rejectedSlots} unusable slot${r.rejectedSlots === 1 ? '' : 's'}`);
  if (r.migratedFrom !== null) notes.push(`migrated from v${r.migratedFrom}`);
  return notes.length ? `${base} (${notes.join(', ')})` : base;
}
