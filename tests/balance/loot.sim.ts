/**
 * `npm run sim` — the criterion-2 loot harness v1 (SPEC §4.13; M2_PLAN §3.3), writes docs/LOOT_REPORT.md. Runs the
 * gating "ossuary" profile and the "courtyardFirst" sensitivity profile with the Inc 2 build's settings (pool inc2,
 * anchors off, no Vigil) on generator floors (lootHarness.ts says what is real and what is a model). Environment:
 *   LOOT_PLAYERS=1000  seeded players per profile (SPEC: 1 000)
 *   LOOT_HOURS=3       hours of played time per player
 *   LOOT_POOL=inc2     loot pool ('inc4' = the M2 end state, with LOOT_ANCHORS=1 LOOT_VIGIL=1 for a harness-v2 preview)
 *   LOOT_ANCHORS=0     played-time anchors (Inc 3)
 *   LOOT_VIGIL=0       model the Ashen Vigil after floor 3 (Inc 3)
 *   LOOT_OUT=docs/LOOT_REPORT.md   the report ("-" = print only)
 */
import { it } from 'vitest';
import { GEN_VERSION, dungeonVersions } from '../../src/sim/dungeon/generate';
import type { LootPoolId } from '../../src/sim/items/types';
import { env, writeTextFile } from './env';
import { LAYOUT_CACHE_SEEDS, provisionalTags, renderReport, simulatePlayer, summarize } from './lootHarness';
import type { HarnessOpts } from './lootHarness';
import { roleSeconds } from './lootPace';

const players = Math.max(1, Number(env.LOOT_PLAYERS ?? 1000) | 0);
const hours = Math.max(0.1, Number(env.LOOT_HOURS ?? 3));
const pool = (env.LOOT_POOL ?? 'inc2') as LootPoolId;
const anchors = env.LOOT_ANCHORS === '1';
const vigil = env.LOOT_VIGIL === '1';
const out = env.LOOT_OUT ?? 'docs/LOOT_REPORT.md';

it('loot harness v1: ossuary and courtyard-first profiles on generator floors', async () => {
  const t0 = performance.now();
  // The gating profile and the courtyard-first sensitivity (SPEC §4.13); the same Ossuary profile with the anchors
  // flipped (Inc 3: ANCHORS_LIVE is false in the Inc 2 game); then the model sensitivities of the C7 / 30-minute miss:
  // the Descent held at hero-level parity, a bag for above-level items, and both.
  const runs: Pick<HarnessOpts, 'profile' | 'anchors' | 'descentPolicy' | 'bag'>[] = [
    { profile: 'ossuary', anchors }, { profile: 'courtyardFirst', anchors }, { profile: 'ossuary', anchors: !anchors },
    { profile: 'ossuary', anchors, descentPolicy: 'parity' }, { profile: 'ossuary', anchors, bag: true },
    { profile: 'ossuary', anchors, descentPolicy: 'parity', bag: true },
  ];
  const summaries = runs.map((r) => {
    const opts: HarnessOpts = { hours, pool, vigil, ...r };
    const results = Array.from({ length: players }, (_, k) => simulatePlayer(1 + k, opts));
    return summarize(results, opts);
  });
  const v = dungeonVersions();
  const pace = roleSeconds();
  const report = renderReport(summaries, {
    date: new Date().toISOString().slice(0, 10), wallSec: (performance.now() - t0) / 1000, paceSource: pace.source,
    provisional: provisionalTags(v.contentHash, pace.measured),
    layoutSource: `generateFloor (GEN_VERSION ${GEN_VERSION}, contentHash '${v.contentHash}'${v.contentHash === 'w0' ? ' = the W0 stub: the three authored fallback floors' : ''}; ${LAYOUT_CACHE_SEEDS} cached run seeds × 3 floors × 5 Descents)`,
  });
  console.log(report);
  if (out !== '-') console.log(`wrote ${await writeTextFile(out, report)}`);
});
