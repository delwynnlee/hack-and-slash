/**
 * What the settings screen shows for each Settings field: group, label, hint and control type.
 * Ranges and allowed values come from persist/settingsSchema.ts so the UI can never offer a value
 * that loading would reject. Pure data (unit-tested in tests/ui-settings.test.ts).
 */
import type { Settings } from '../../app/contracts';
import { SETTINGS_RULES, type SettingsKey } from '../../persist/settingsSchema';
import type { PowerTierId } from '../../sim/types';
import { formatMultiplier, formatPercent } from '../format';
import { tierInfo } from '../tiers';

type KeysOfType<V> = { [K in SettingsKey]: Settings[K] extends V ? (V extends Settings[K] ? K : never) : never }[SettingsKey];
export type NumberKey = KeysOfType<number>;
export type BoolKey = KeysOfType<boolean>;
export type ChoiceKey = Exclude<SettingsKey, NumberKey | BoolKey>;

export interface SliderField {
  kind: 'slider';
  key: NumberKey;
  label: string;
  hint?: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

export interface ToggleField {
  kind: 'toggle';
  key: BoolKey;
  label: string;
  hint?: string;
}

export interface ChoiceOption { value: string | number; label: string }

/** Segmented control. Number-valued fields (maxPixelRatio) highlight the nearest option. */
export interface ChoiceField {
  kind: 'choice';
  key: ChoiceKey | NumberKey;
  label: string;
  hint?: string;
  options: readonly ChoiceOption[];
}

export type SettingsField = SliderField | ToggleField | ChoiceField;

export interface SettingsGroup { id: string; label: string; fields: readonly SettingsField[] }

function slider(key: NumberKey, label: string, format: (v: number) => string, hint?: string): SliderField {
  const r = SETTINGS_RULES[key];
  return { kind: 'slider', key, label, hint, min: r.min, max: r.max, step: r.step, format };
}

function choice<K extends ChoiceKey>(key: K, label: string, names: Record<string, string>, hint?: string): ChoiceField {
  const rule = SETTINGS_RULES[key] as { values: readonly (string | number)[] };
  return { kind: 'choice', key, label, hint, options: rule.values.map((v) => ({ value: v, label: names[String(v)] ?? String(v) })) };
}

const tierNames = (): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const id of SETTINGS_RULES.lastTier.values as readonly PowerTierId[]) out[id] = tierInfo(id).name.replace(/^The /, '');
  return out;
};

export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  {
    id: 'audio',
    label: 'Audio',
    fields: [
      slider('masterVolume', 'Master volume', formatPercent, 'The iPhone\'s silent switch mutes the game'),
      slider('sfxVolume', 'Effects', formatPercent, 'Blows, spells and footfalls'),
      slider('ambienceVolume', 'Ambience', formatPercent, 'Wind, fire and the crypt'),
    ],
  },
  {
    id: 'combat',
    label: 'Combat',
    fields: [
      choice('aimAssist', 'Aim assist', { off: 'Off', standard: 'Standard', strong: 'Strong' }, 'How firmly attacks turn toward foes'),
      slider('screenShake', 'Screen shake', formatPercent),
      { kind: 'toggle', key: 'hitStop', label: 'Hit-stop', hint: 'A heartbeat of stillness on heavy blows' },
      { kind: 'toggle', key: 'damageNumbers', label: 'Damage numbers' },
      choice('lastTier', 'Power tier', tierNames(), 'Used when you enter the laboratory'),
    ],
  },
  {
    id: 'controls',
    label: 'Controls',
    fields: [
      { kind: 'toggle', key: 'leftHanded', label: 'Left-handed layout', hint: 'Buttons on the left, movement on the right' },
      slider('controlScale', 'Control size', formatPercent),
      slider('controlOpacity', 'Control opacity', formatPercent),
      { kind: 'toggle', key: 'haptics', label: 'Haptics', hint: 'Vibration where the device supports it' },
    ],
  },
  {
    id: 'display',
    label: 'Display',
    fields: [
      choice('effects', 'Visual effects', { low: 'Low', medium: 'Medium', high: 'High' }, 'Lower saves battery and heat'),
      {
        kind: 'choice',
        key: 'maxPixelRatio',
        label: 'Resolution',
        hint: 'Sharper costs battery',
        options: [
          { value: 1, label: formatMultiplier(1) },
          { value: 1.5, label: formatMultiplier(1.5) },
          { value: 2, label: formatMultiplier(2) },
          { value: 3, label: formatMultiplier(3) },
        ],
      },
      choice('frameRateCap', 'Frame rate', { 60: '60 fps', 120: '120 fps' }, '120 needs a ProMotion display'),
      { kind: 'toggle', key: 'reducedFlashes', label: 'Reduce flashes', hint: 'Softer hit flashes and no pulsing' },
      { kind: 'toggle', key: 'showFps', label: 'Show performance stats', hint: 'Frame time, draw calls and memory' },
    ],
  },
];

/** Item-level threshold of the loot filter: 0 = off. */
const formatFilter = (v: number): string => (v <= 0 ? 'Off' : `Below ilvl ${Math.round(v)}`);

/**
 * M2 "Loot" tab (SPEC §7.12; fields from the W0 rules). NOT in SETTINGS_GROUPS yet: the filter and its two
 * steppers ship together (SPEC §4.11: no build shows a stepper that does nothing), so stream E appends this
 * group to SETTINGS_GROUPS in the same merge as A's loot filter, turns the two thresholds into steppers with
 * "Set to my level − 3", and updates tests/ui-settings.test.ts (group count).
 */
export const LOOT_SETTINGS_GROUP: SettingsGroup = {
  id: 'loot',
  label: 'Loot',
  fields: [
    choice('lootLabels', 'Label size', { standard: 'Standard', large: 'Large' }, 'Names of items on the ground'),
    { kind: 'toggle', key: 'lootGather', label: 'Gather on clear', hint: 'Every item in a cleared room flies to your bag' },
    { kind: 'toggle', key: 'autoPickup', label: 'Walk-over pickup', hint: 'Pick items up by walking over them' },
    slider('lootHideCommonBelow', 'Hide Commons below', formatFilter, 'Item level; a Common with full sockets always shows'),
    slider('lootHideMagicBelow', 'Hide Magics below', formatFilter, 'Item level'),
  ],
};

/**
 * Persisted keys that no Settings tab shows: the title remembers the last mode (like lastTier, but with no
 * picker of its own).
 */
export const HIDDEN_SETTINGS_KEYS: readonly SettingsKey[] = ['lastMode'];

/** Index of the option to highlight for `value` (exact match, else nearest number). */
export function choiceIndex(field: ChoiceField, value: unknown): number {
  const exact = field.options.findIndex((o) => o.value === value);
  if (exact >= 0 || typeof value !== 'number') return exact;
  let best = -1;
  let bestDist = Infinity;
  field.options.forEach((o, i) => {
    if (typeof o.value !== 'number') return;
    const d = Math.abs(o.value - value);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}
