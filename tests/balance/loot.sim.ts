/**
 * `npm run sim` — the criterion-2 loot harness (SPEC §4.13), Inc 1 SKELETON (see lootHarness.ts for what is real and
 * what is a stand-in until the Inc 2 generator). Runs the gating "ossuary" profile and the "courtyardFirst"
 * sensitivity profile and prints the report. Environment overrides:
 *   LOOT_PLAYERS=300   seeded players per profile (SPEC target 1 000 once the generator lands)
 *   LOOT_HOURS=3       hours of played time per player
 *   LOOT_POOL=inc4     loot pool override ('inc1' = what Inc 1 can drop; default the M2 end state)
 *   LOOT_OUT=path.md   write the report (default "-" = do not write: the skeleton's numbers must not land in
 *                      docs/LOOT_REPORT.md before the Inc 2 generator replaces the stand-in floors)
 */
import { it } from 'vitest';
import type { LootPoolId } from '../../src/sim/items/types';
import { env, writeTextFile } from './env';
import { renderReport, simulatePlayer, summarize } from './lootHarness';
import type { HarnessOpts, HarnessProfile } from './lootHarness';

const players = Math.max(1, Number(env.LOOT_PLAYERS ?? 300) | 0);
const hours = Math.max(0.1, Number(env.LOOT_HOURS ?? 3));
const pool = (env.LOOT_POOL ?? 'inc4') as LootPoolId;
const out = env.LOOT_OUT ?? '-';

it('loot harness (Inc 1 skeleton): ossuary and courtyard-first profiles', async () => {
  const t0 = performance.now();
  const summaries = (['ossuary', 'courtyardFirst'] as HarnessProfile[]).map((profile) => {
    const opts: HarnessOpts = { hours, profile, pool };
    const results = Array.from({ length: players }, (_, k) => simulatePlayer(1 + k, opts));
    return summarize(results, opts);
  });
  const report = renderReport(summaries, { date: new Date().toISOString().slice(0, 10), wallSec: (performance.now() - t0) / 1000 });
  console.log(report);
  if (out !== '-') console.log(`wrote ${await writeTextFile(out, report)}`);
});
