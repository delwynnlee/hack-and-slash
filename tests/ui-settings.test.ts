import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { sanitizeSettings, SETTINGS_KEYS, SETTINGS_RULES } from '../src/persist/settingsSchema';
import { choiceIndex, HIDDEN_SETTINGS_KEYS, levelMinus3, LOOT_SETTINGS_GROUP, SETTINGS_GROUPS, type ChoiceField, type StepperField } from '../src/ui/settings/fields';

// M2 Inc 1: the Loot tab ships with A's loot filter (SPEC §4.11, §7.12); lastMode has no field (title highlight only).
const fields = SETTINGS_GROUPS.flatMap((g) => g.fields);

describe('settings screen fields', () => {
  it('shows every Settings field exactly once', () => {
    const keys = [...fields.map((f) => f.key), ...HIDDEN_SETTINGS_KEYS].sort();
    expect(keys).toEqual([...SETTINGS_KEYS].sort());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('has five groups (M2: Loot last) with labelled, non-empty field lists', () => {
    expect(SETTINGS_GROUPS.map((g) => g.label)).toEqual(['Audio', 'Combat', 'Controls', 'Display', 'Loot']);
    expect(SETTINGS_GROUPS[4]).toBe(LOOT_SETTINGS_GROUP);
    for (const g of SETTINGS_GROUPS) {
      expect(g.fields.length).toBeGreaterThan(0);
      for (const f of g.fields) expect(f.label.length).toBeGreaterThan(0);
    }
  });

  it('the Loot tab: labels, gather, walk-over and the two filter steppers with "Set to my level − 3"', () => {
    expect(LOOT_SETTINGS_GROUP.fields.map((f) => f.key)).toEqual(['lootLabels', 'lootGather', 'autoPickup', 'lootHideCommonBelow', 'lootHideMagicBelow']);
    const steppers = LOOT_SETTINGS_GROUP.fields.filter((f): f is StepperField => f.kind === 'stepper');
    expect(steppers.map((f) => f.key)).toEqual(['lootHideCommonBelow', 'lootHideMagicBelow']);
    for (const f of steppers) {
      expect(f.levelShortcut).toBe(true);
      expect([f.min, f.max, f.step]).toEqual([SETTINGS_RULES[f.key].min, SETTINGS_RULES[f.key].max, SETTINGS_RULES[f.key].step]);
      expect(f.format(0)).toBe('Off');
      expect(f.format(7)).toBe('Below item level 7');
      expect(levelMinus3(10, f)).toBe(7);
      expect(levelMinus3(2, f)).toBe(0);
      expect(levelMinus3(99, f)).toBe(f.max);
      expect(sanitizeSettings({ ...DEFAULT_SETTINGS, [f.key]: levelMinus3(9, f) })[f.key]).toBe(6);
    }
  });

  it('slider and stepper ranges come from the persistence rules', () => {
    for (const f of fields) {
      if (f.kind !== 'slider' && f.kind !== 'stepper') continue;
      const rule = SETTINGS_RULES[f.key];
      expect([f.min, f.max, f.step]).toEqual([rule.min, rule.max, rule.step]);
      expect(f.format(f.min).length).toBeGreaterThan(0);
    }
  });

  it('every choice option survives sanitizing, and enumerations offer every allowed value', () => {
    for (const f of fields) {
      if (f.kind !== 'choice') continue;
      for (const o of f.options) {
        expect(sanitizeSettings({ ...DEFAULT_SETTINGS, [f.key]: o.value })[f.key]).toBe(o.value);
      }
      const rule = SETTINGS_RULES[f.key];
      if (rule.kind === 'enum') expect(f.options.map((o) => o.value)).toEqual([...rule.values]);
    }
  });

  it('toggles map to boolean settings', () => {
    for (const f of fields) if (f.kind === 'toggle') expect(typeof DEFAULT_SETTINGS[f.key]).toBe('boolean');
  });

  it('choiceIndex highlights exact matches and the nearest number', () => {
    const resolution = fields.find((f) => f.key === 'maxPixelRatio') as ChoiceField;
    expect(choiceIndex(resolution, 2)).toBe(2);
    expect(choiceIndex(resolution, 2.4)).toBe(2);
    expect(choiceIndex(resolution, 2.8)).toBe(3);
    expect(choiceIndex(resolution, 1.2)).toBe(0);
    const effects = fields.find((f) => f.key === 'effects') as ChoiceField;
    expect(choiceIndex(effects, 'medium')).toBe(1);
    expect(choiceIndex(effects, 'ultra')).toBe(-1);
  });
});
