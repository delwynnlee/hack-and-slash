/**
 * Validation rules for every user setting, shared by persistence (clamping on load) and the settings
 * screen (slider ranges, segmented options), so the two can never disagree.
 *
 * Compatibility rule (SPEC §8.3, ARCHITECTURE.md): additive Settings keys NEVER bump the SaveStore version
 * (it stays 1). A new key gets a rule here and a default in DEFAULT_SETTINGS; `sanitizeSettings` fills it
 * for an older slot and an older build drops it on read. A breaking change bumps the version to 2 with a
 * migration.
 */
import { DEFAULT_SETTINGS, type Settings } from '../app/contracts';
import type { PowerTierId } from '../sim/types';

export const POWER_TIER_IDS: readonly PowerTierId[] = ['hollow', 'risen', 'ascendant'];
/** Title modes remembered in Settings.lastMode (M2). */
export const MODE_IDS: readonly Settings['lastMode'][] = ['lab', 'courtyard', 'ossuary'];
/** Loot-filter thresholds (item level; 0 = off, ITEM_DESIGN §9). */
export const LOOT_FILTER_MAX = 20;

export interface NumberRule { kind: 'number'; min: number; max: number; step: number }
export interface BooleanRule { kind: 'boolean' }
export interface EnumRule<V> { kind: 'enum'; values: readonly V[] }

/** Free numbers get a range; numeric unions (60 | 120) and string unions are enumerations. */
type RuleFor<V> = [V] extends [boolean] ? BooleanRule : [V] extends [number] ? (number extends V ? NumberRule : EnumRule<V>) : EnumRule<V>;

/** Every user-editable key (the schema `version` is managed by persistence). */
export type SettingsKey = Exclude<keyof Settings, 'version'>;
export type SettingsRules = { readonly [K in SettingsKey]: RuleFor<Settings[K]> };

export const SETTINGS_RULES: SettingsRules = {
  masterVolume: { kind: 'number', min: 0, max: 1, step: 0.05 },
  sfxVolume: { kind: 'number', min: 0, max: 1, step: 0.05 },
  ambienceVolume: { kind: 'number', min: 0, max: 1, step: 0.05 },
  screenShake: { kind: 'number', min: 0, max: 1, step: 0.05 },
  hitStop: { kind: 'boolean' },
  effects: { kind: 'enum', values: ['low', 'medium', 'high'] },
  damageNumbers: { kind: 'boolean' },
  reducedFlashes: { kind: 'boolean' },
  haptics: { kind: 'boolean' },
  leftHanded: { kind: 'boolean' },
  controlScale: { kind: 'number', min: 0.8, max: 1.3, step: 0.05 },
  controlOpacity: { kind: 'number', min: 0.3, max: 1, step: 0.05 },
  maxPixelRatio: { kind: 'number', min: 1, max: 3, step: 0.5 },
  frameRateCap: { kind: 'enum', values: [60, 120] },
  showFps: { kind: 'boolean' },
  aimAssist: { kind: 'enum', values: ['off', 'standard', 'strong'] },
  lastTier: { kind: 'enum', values: POWER_TIER_IDS },
  // M2 (SPEC §2.4, §7.12): appended, so M1 keys keep their order in the stored JSON.
  lootLabels: { kind: 'enum', values: ['standard', 'large'] },
  lootGather: { kind: 'boolean' },
  autoPickup: { kind: 'boolean' },
  lootHideCommonBelow: { kind: 'number', min: 0, max: LOOT_FILTER_MAX, step: 1 },
  lootHideMagicBelow: { kind: 'number', min: 0, max: LOOT_FILTER_MAX, step: 1 },
  lastMode: { kind: 'enum', values: MODE_IDS },
  // M2 Inc 2 (W0 delta): the Chapel's Descent picker default (SPEC §7.2); additive, version stays 1.
  lastDescent: { kind: 'number', min: 1, max: 5, step: 1 },
};

export const SETTINGS_KEYS = Object.keys(SETTINGS_RULES) as SettingsKey[];

type AnyRule = NumberRule | BooleanRule | EnumRule<unknown>;

/** A valid value for `rule` derived from `raw`, or `fallback` when `raw` cannot be used. */
function coerce(rule: AnyRule, raw: unknown, fallback: unknown): unknown {
  switch (rule.kind) {
    case 'number':
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
      return Math.min(rule.max, Math.max(rule.min, raw));
    case 'boolean':
      return typeof raw === 'boolean' ? raw : fallback;
    case 'enum':
      return rule.values.includes(raw) ? raw : fallback;
  }
}

/**
 * A complete, valid Settings object from anything (parsed JSON, partial objects, garbage): unknown
 * keys are dropped, invalid or missing fields fall back to DEFAULT_SETTINGS, numbers are clamped.
 */
export function sanitizeSettings(raw: unknown): Settings {
  const src = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = { version: 1 };
  for (const key of SETTINGS_KEYS) out[key] = coerce(SETTINGS_RULES[key] as AnyRule, src[key], DEFAULT_SETTINGS[key]);
  return out as unknown as Settings;
}

/** True when two settings objects hold identical values. */
export function settingsEqual(a: Settings, b: Settings): boolean {
  for (const key of SETTINGS_KEYS) if (a[key] !== b[key]) return false;
  return true;
}
