import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { sanitizeSettings, SETTINGS_KEYS, SETTINGS_RULES } from '../src/persist/settingsSchema';
import { choiceIndex, HIDDEN_SETTINGS_KEYS, LOOT_SETTINGS_GROUP, SETTINGS_GROUPS, type ChoiceField } from '../src/ui/settings/fields';

// M2 W0: the Loot group is defined but not yet shown (it ships with the loot filter, SPEC §4.11), and
// lastMode has no field; both still count towards "every Settings field exactly once".
const fields = [...SETTINGS_GROUPS, LOOT_SETTINGS_GROUP].flatMap((g) => g.fields);

describe('settings screen fields', () => {
  it('shows every Settings field exactly once', () => {
    const keys = [...fields.map((f) => f.key), ...HIDDEN_SETTINGS_KEYS].sort();
    expect(keys).toEqual([...SETTINGS_KEYS].sort());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('has four groups with labelled, non-empty field lists', () => {
    expect(SETTINGS_GROUPS.map((g) => g.label)).toEqual(['Audio', 'Combat', 'Controls', 'Display']);
    for (const g of SETTINGS_GROUPS) {
      expect(g.fields.length).toBeGreaterThan(0);
      for (const f of g.fields) expect(f.label.length).toBeGreaterThan(0);
    }
  });

  it('slider ranges come from the persistence rules', () => {
    for (const f of fields) {
      if (f.kind !== 'slider') continue;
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
