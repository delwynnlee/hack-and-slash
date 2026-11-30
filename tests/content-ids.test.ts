/**
 * Frozen content ids (SPEC §8.3). Saves store ids (stats, enemies, settings keys, items, affixes, named items,
 * templates…); removing or renaming one without a migration (persist/itemMigrations.ts) breaks a save. This
 * test compares the live ids with the snapshot tests/fixtures/content-ids.json:
 *  - every snapshot id must still exist (a removal or rename fails);
 *  - an `ordered` kind (STAT_IDS, DAMAGE_TYPES, SETTINGS_KEYS) must keep the snapshot as a prefix (append only);
 *  - ids are unique within a kind.
 * New ids and new kinds pass; the lead refreshes the snapshot at each integration (additions only) with
 * HC_IDS_OUT=<file>. M2 content modules are picked up automatically (tests/helpers/contentScan.ts).
 */
import { describe, expect, it } from 'vitest';
import { FEATURE_IDS, PREVIEW_KEY } from '../src/app/features';
import { ENEMIES } from '../src/content/enemies';
import { REVENANT_ABILITIES } from '../src/sim/abilities/revenant';
import { ELITE_MODIFIERS } from '../src/sim/enemies/elites';
import { POWER_TIERS } from '../src/sim/player';
import { SETTINGS_KEYS } from '../src/persist/settingsSchema';
import { RECORDS_KEY } from '../src/persist/records';
import { REPORTS_KEY } from '../src/persist/reports';
import { SETTINGS_KEY } from '../src/persist/settings';
import { accountKey } from '../src/persist/account';
import { heroKey } from '../src/persist/hero';
import { runKey } from '../src/persist/run';
import { DAMAGE_TYPES, STAT_IDS } from '../src/sim/types';
import snapshot from './fixtures/content-ids.json';
import { contentKinds, idsOf } from './helpers/contentScan';
import { env, fs } from './helpers/node';

interface KindIds { ordered: boolean; ids: string[] }

/** Live ids by kind. */
function liveKinds(): Record<string, KindIds> {
  const out: Record<string, KindIds> = {
    statIds: { ordered: true, ids: [...STAT_IDS] },
    damageTypes: { ordered: true, ids: [...DAMAGE_TYPES] },
    settingsKeys: { ordered: true, ids: [...SETTINGS_KEYS] },
    // Every localStorage key a build reads (SaveStores and plain keys). Inc 1: hc.account and the hc.hero.<id>
    // prefix (C's stores; the hc.dev. debug namespace is not frozen, SPEC §8.7). Inc 2 W0: hc.run.<id> (C's run store).
    storageKeys: { ordered: false, ids: [SETTINGS_KEY, RECORDS_KEY, REPORTS_KEY, PREVIEW_KEY, accountKey(), heroKey('<id>'), runKey('<id>')] },
    featureIds: { ordered: false, ids: [...FEATURE_IDS] },
    enemyDefs: { ordered: false, ids: Object.keys(ENEMIES) },
    eliteModifiers: { ordered: false, ids: Object.keys(ELITE_MODIFIERS) },
    abilities: { ordered: false, ids: Object.keys(REVENANT_ABILITIES) },
    powerTiers: { ordered: false, ids: POWER_TIERS.map((t) => t.id) },
  };
  for (const k of contentKinds()) {
    const ids = idsOf(k);
    if (ids.length > 0) out[k.kind] = { ordered: false, ids };
  }
  return out;
}

const live = liveKinds();
const frozen = (snapshot as { kinds: Record<string, KindIds> }).kinds;

describe('content ids (frozen; additions only)', () => {
  // Snapshot refresh (lead, at integration): HC_IDS_OUT=<file> writes the live ids as JSON to that file.
  it.runIf(!!env.HC_IDS_OUT)('writes the live ids for a snapshot refresh', () => {
    fs.writeFileSync(env.HC_IDS_OUT as string, `${JSON.stringify({ note: (snapshot as { note?: string }).note, kinds: live }, null, 2)}\n`);
  });

  for (const [kind, snap] of Object.entries(frozen)) {
    it(`${kind}: every frozen id still exists${snap.ordered ? ' in its frozen position' : ''}`, () => {
      const now = live[kind];
      expect(now, `kind ${kind} disappeared (an export was renamed or removed)`).toBeDefined();
      const missing = snap.ids.filter((id) => !now.ids.includes(id));
      expect(missing, `${kind}: removed or renamed without a migration`).toEqual([]);
      if (snap.ordered) expect(now.ids.slice(0, snap.ids.length), `${kind}: append only, never reorder`).toEqual(snap.ids);
    });
  }

  it('ids are unique within every kind', () => {
    for (const [kind, k] of Object.entries(live)) expect(new Set(k.ids).size, kind).toBe(k.ids.length);
  });

  it('the M2 stat ids are appended after the 48 M1 ids', () => {
    expect(STAT_IDS.length).toBe(72);
    expect(STAT_IDS.indexOf('addedFire')).toBe(48);
    expect(STAT_IDS[STAT_IDS.length - 1]).toBe('knockbackTaken');
  });
});
