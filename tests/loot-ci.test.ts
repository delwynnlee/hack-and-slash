/**
 * loot-ci (SPEC §4.13 "CI guard", §12.3; M2_PLAN §3.8, §4.7): the loot harness on the 20 COMMITTED layouts
 * (`tests/fixtures/layouts/ci`, `ciLayouts()`; never the 4 500-floor generator cache), 200 players × 2 h of play, fixed
 * seeds, ≤ 10 s. Since M2 Inc 3 (A-lead, harness v2) it runs the C2 settings — pool 'inc3' EXPLICITLY (R2), the anchors
 * live, the Vigil modelled — and also guards the first Legendary P50. Every P50 (and rate) stays within ±25 % of the
 * committed baseline `tests/balance/lootCiBaseline.ts`; a drift beyond that is a loot-rate change that must be
 * re-baselined on purpose (with the reason in the commit and docs/LOOT_REPORT.md re-run).
 *
 * Until stream B's dump lands, `ciLayouts()` falls back to the generator stub (the three authored floors): the baseline
 * then says `layouts: 'w0-stub'`, and the integration re-baselines once the real dumps are committed (handoff §2 A).
 * The first case checks that label against what `ciLayouts()` returns (dumps present or not; the stub's authored floors)
 * and the baseline's layout fingerprint, so a re-baseline cannot be skipped silently.
 */
import { describe, expect, it } from 'vitest';
import { fallbackLayout } from '../src/content/dungeons/ossuary/fallback';
import { LOOT_CI_BASELINE, LOOT_CI_KEYS, ciLayoutsHash, lootCiMetrics } from './balance/lootCiBaseline';
import type { LootCiKey } from './balance/lootCiBaseline';
import { fixedLayouts, simulatePlayer, summarize } from './balance/lootHarness';
import type { HarnessOpts } from './balance/lootHarness';
import { FALLBACK_PACE } from './balance/lootPace';
import { CI_LAYOUT_SET, ciLayouts } from './fixtures/layouts/ci';

const PLAYERS = 200;
const HOURS = 2;

/** B's committed dumps (the same glob as ciLayouts()). */
const CI_DUMPS = Object.keys(import.meta.glob('./fixtures/layouts/ci/*.json'));
const REBASELINE = 'loot-ci layouts changed: re-baseline tests/balance/lootCiBaseline.ts on purpose (its header says how)';

describe('loot-ci: the baseline belongs to the layouts ciLayouts() returns now', () => {
  it(`label '${LOOT_CI_BASELINE.layouts}' matches the source, and the layouts fingerprint matches`, () => {
    const layouts = ciLayouts();
    if (LOOT_CI_BASELINE.layouts === 'dump') {
      expect(CI_DUMPS.length, `${REBASELINE}: label 'dump' without committed dumps`).toBe(20);
    } else {
      expect(CI_DUMPS, `${REBASELINE}: B's dumps are committed, the baseline is still 'w0-stub'`).toEqual([]);
      // The W0 stub: every CI entry is its authored floor (a real generator before its dump fails here).
      CI_LAYOUT_SET.forEach((e, k) => {
        const authored = fallbackLayout(e.runSeed, e.descent, e.floor);
        expect({ ...layouts[k], genVersion: authored.genVersion, contentHash: authored.contentHash },
          `${REBASELINE}: CI layout ${k} is not the W0 stub's authored floor`).toEqual(authored);
      });
    }
    const hash = ciLayoutsHash(layouts);
    expect(hash, `${REBASELINE}: set layoutsHash: '${hash}' with the metrics the guard below prints`).toBe(LOOT_CI_BASELINE.layoutsHash);
  });
});

describe('loot-ci: 200 players × 2 h on the 20 committed layouts', () => {
  it('every P50 and rate within ± 25 % of the committed baseline', () => {
    const layouts = ciLayouts();
    expect(layouts).toHaveLength(20);
    // The fixed calibration of the baseline (the SPEC constants), so B's dungeon.sim table cannot move this guard.
    const opts: HarnessOpts = { hours: HOURS, profile: 'ossuary', pool: 'inc3', anchors: true, vigil: true, layouts: fixedLayouts(layouts), pace: FALLBACK_PACE, c7: false };
    const t0 = performance.now();
    const s = summarize(Array.from({ length: PLAYERS }, (_, k) => simulatePlayer(1 + k, opts)), opts);
    const sec = (performance.now() - t0) / 1000;
    const got = lootCiMetrics(s);
    const off: string[] = [];
    for (const k of LOOT_CI_KEYS) {
      const want = LOOT_CI_BASELINE.metrics[k as LootCiKey];
      const v = got[k as LootCiKey];
      if (v === null || !(Math.abs(v - want) <= 0.25 * Math.abs(want))) off.push(`${k}: ${v === null ? 'null' : v.toFixed(3)} vs baseline ${want} (± 25 %)`);
    }
    expect(off, `measured ${JSON.stringify(got)} in ${sec.toFixed(1)} s`).toEqual([]);
  }, 10_000);
});
