/**
 * `npm run sim` — the criterion-2 loot harness v2 (SPEC §4.13; M2_PLAN §4.6–4.7 C2), writes docs/LOOT_REPORT.md. Runs the
 * gating "ossuary" profile and the "courtyardFirst" profile with the Inc 3 settings — pool 'inc3' EXPLICITLY (R2: the
 * build's ACTIVE_POOL stays 'inc2' until the lead's integration flip), the played-time anchors live, the Ashen Vigil
 * modelled — then the anchors-off sensitivity and the model sensitivities of v1 (Descent parity, bag), on generator
 * floors (lootHarness.ts says what is real and what is a model). Sims never gate a deploy: the C2 verdict is printed and
 * written into the report, not asserted. Environment:
 *   LOOT_PLAYERS=1000  seeded players per profile (SPEC: 1 000)
 *   LOOT_HOURS=3       hours of played time per player
 *   LOOT_POOL=inc3     loot pool
 *   LOOT_ANCHORS=1     played-time anchors of the gating runs (0 = all runs off)
 *   LOOT_VIGIL=1       model the Ashen Vigil after floor 3
 *   LOOT_OUT=docs/LOOT_REPORT.md   the report ("-" = print only)
 */
import { it } from 'vitest';
import { GEN_VERSION, dungeonVersions } from '../../src/sim/dungeon/generate';
import type { LootPoolId } from '../../src/sim/items/types';
import { env, writeTextFile } from './env';
import { LAYOUT_CACHE_SEEDS, c2Verdict, provisionalTags, renderReport, simulatePlayer, summarize } from './lootHarness';
import type { HarnessOpts, TuningStep } from './lootHarness';
import { roleSeconds } from './lootPace';

const players = Math.max(1, Number(env.LOOT_PLAYERS ?? 1000) | 0);
const hours = Math.max(0.1, Number(env.LOOT_HOURS ?? 3));
const pool = (env.LOOT_POOL ?? 'inc3') as LootPoolId;
const anchors = env.LOOT_ANCHORS !== '0';
const vigil = env.LOOT_VIGIL !== '0';
const out = env.LOOT_OUT ?? 'docs/LOOT_REPORT.md';

/**
 * The tuning record of the Inc 3 A-lead (SPEC §4.13 knob order), each row the gating profile (1 000 players, seeds
 * 1–1 000, 2.5 h, pool inc3, anchors live, Vigil modelled, C7 off) measured right after the step. Written back to
 * GAME_BALANCE §8.2 / §8.4 / §8.6. The current numbers are the C2 table above it (3 h, same seeds).
 */
const TUNING: readonly TuningStep[] = [
  { step: 'r2 values', knob: '—', change: 'anchors live, Vigil modelled, pool inc3 (before any knob)', ir: [7.3, 15.7, 29.9], leg: [24.4, 45.5, 65.2], fallbacks: 14 },
  { step: 'anchor build (not a knob)', knob: 'interesting-Rare anchor construction', change: 'item level ≤ hero level + 3; bases able to reach +3 %; 8th attempt on the best reference', ir: [7.3, 15.7, 29.7], leg: [24.4, 45.5, 65.2], fallbacks: 0 },
  { step: '1 (P10)', knob: 'rareMinArea (Ossuary)', change: '4 → 5 (the courtyard keeps 4)', ir: [11.1, 19.0, 30.3], leg: [24.3, 45.5, 65.2], fallbacks: 0 },
  { step: '1 (P10)', knob: 'legendaryMinPlaySec', change: '20 → 25 min', ir: [11.1, 19.0, 30.4], leg: [28.8, 48.2, 65.5], fallbacks: 0 },
];

it('loot harness v2: C2 on the ossuary and courtyard-first profiles (pool inc3, anchors live, the Vigil)', async () => {
  const t0 = performance.now();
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
    tuning: { rows: TUNING, measuredOn: 'the A-lead\'s tuning runs (tests/balance/loot.sim.ts TUNING: 1 000 players, seeds 1–1 000, 2.5 h, the gating profile, C7 off); each row after its step, in the SPEC §4.13 order. Knobs live in src/content/loot/rules.ts and are written back to GAME_BALANCE §8.' },
  });
  console.log(report);
  const c2 = c2Verdict(summaries[0]);
  console.log(`C2 ${c2.pass ? 'PASS' : 'FAIL'}${c2.pass ? '' : `: ${c2.misses.join('; ')}`}`);
  if (out !== '-') console.log(`wrote ${await writeTextFile(out, report)}`);
});
