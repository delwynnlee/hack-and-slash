/**
 * W0 expectations of the M2 Settings rules (M2_PLAN §2.4; SPEC §2.4, §8.3): additive keys at version 1, sanitised.
 * Seeded by the lead at W0; OWNER: stream C (`src/persist/settingsSchema.ts` after W0). The rollback read by the
 * frozen M1 schema lives in tests/m1-save-fixtures.test.ts (lead).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { sanitizeSettings } from '../src/persist/settingsSchema';

describe('persist/settingsSchema: M2 keys (C after W0)', () => {
  it('M2 keys are additive at version 1 and sanitized', () => {
    const s = sanitizeSettings({ ...DEFAULT_SETTINGS, lootHideCommonBelow: 99, lootHideMagicBelow: -4, lootLabels: 'huge', lastMode: 'lab', autoPickup: 'yes' });
    expect(s.version).toBe(1);
    expect(s.lootHideCommonBelow).toBe(20);
    expect(s.lootHideMagicBelow).toBe(0);
    expect(s.lootLabels).toBe('standard');
    expect(s.lastMode).toBe('lab');
    expect(s.autoPickup).toBe(true);
    expect(sanitizeSettings({}).lastMode).toBe('ossuary');
  });
});
