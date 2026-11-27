/**
 * `npm run sim` — the Milestone 1 balance harness (ROADMAP M1 criteria 7 and 8).
 *
 * Runs every tier × bot × seed through the full 10-wave laboratory, then the controlled TTK, DPS,
 * survival (GAME_BALANCE.md §6) and sim-cost scenarios (TEST_PLAN.md §2.3), writes
 * docs/SIM_REPORT.md and prints a summary. Environment overrides:
 *   SIM_SEEDS=12        number of seeds per tier × bot (default 64 — at 32 one seed moves a win rate by 3 pp; seeds are 1..N)
 *   SIM_TIERS=hollow,risen
 *   SIM_BOTS=skilled
 *   SIM_TTK_TRIALS=160  seeded trials per TTK cell (default 160)
 *   SIM_OUT=path.md     report path (default docs/SIM_REPORT.md; "-" = do not write)
 *   SIM_PATCH='{"husk.maxPoise":40,"grave_knight.tuning.bashDamage":12}'
 *                       try enemy-definition changes without editing content (recorded in the report)
 */
import { it } from 'vitest';
import type { PowerTierId } from '../../src/sim/types';
import type { BotName } from './bots';
import { env, writeTextFile } from './env';
import { MODEL_TARGETS, modelTtk } from './model';
import { applyPatch } from './patch';
import { buildReport, consoleSummary, mean } from './report';
import type { DpsRow, TtkRow } from './report';
import { BOTS, TIERS, TTK_CASES, measureDps, measureSimCost, measureSurvival, measureTtk, runLab } from './runner';
import type { RunResult, TtkCase } from './runner';

const seedCount = Math.max(1, Number(env.SIM_SEEDS ?? 64) | 0);
const tiers = (env.SIM_TIERS ? env.SIM_TIERS.split(',') : TIERS) as PowerTierId[];
const bots = (env.SIM_BOTS ? env.SIM_BOTS.split(',') : BOTS) as BotName[];
const out = env.SIM_OUT ?? 'docs/SIM_REPORT.md';
const TTK_SEEDS = Array.from({ length: Math.max(1, Number(env.SIM_TTK_TRIALS ?? 160) | 0) }, (_, k) => 1001 + k);
const patch = env.SIM_PATCH ? applyPatch(JSON.parse(env.SIM_PATCH) as Record<string, number>) : [];

it('balance simulation: full labs, TTK and DPS', async () => {
  const t0 = performance.now();
  const seeds = Array.from({ length: seedCount }, (_, k) => k + 1);
  const results: RunResult[] = [];
  for (const tier of tiers) for (const bot of bots) for (const seed of seeds) results.push(runLab(tier, bot, seed));

  const ttk: TtkRow[] = [];
  for (const tier of tiers) {
    for (const c of Object.keys(TTK_CASES) as TtkCase[]) {
      const cold = TTK_SEEDS.map((s) => measureTtk(tier, c, false, s));
      const hot = TTK_SEEDS.map((s) => measureTtk(tier, c, true, s));
      const ok = (r: { killed: boolean }) => r.killed;
      ttk.push({
        tier, c,
        cold: mean(cold.filter(ok).map((r) => r.seconds)),
        hot: mean(hot.filter(ok).map((r) => r.seconds)),
        coldHits: mean(cold.filter(ok).map((r) => r.hits)),
        hotHits: mean(hot.filter(ok).map((r) => r.hits)),
        kills: cold.filter(ok).length + hot.filter(ok).length,
        trials: cold.length + hot.length,
        modelCold: modelTtk(tier, MODEL_TARGETS[c], false).seconds,
        modelHot: modelTtk(tier, MODEL_TARGETS[c], true).seconds,
      });
    }
  }
  const dps: DpsRow[] = tiers.map((tier) => ({
    tier,
    cold: mean([1, 2, 3, 4].map((s) => measureDps(tier, false, s))),
    hot: mean([1, 2, 3, 4].map((s) => measureDps(tier, true, s))),
  }));

  const survival = Array.from({ length: 64 }, (_, k) => measureSurvival(501 + k));
  const simCost = measureSimCost();

  const wallSeconds = (performance.now() - t0) / 1000;
  const input = {
    date: new Date().toISOString().slice(0, 10),
    seeds, tiers, bots, results, ttk, ttkSeeds: TTK_SEEDS, dps, survival, simCost, wallSeconds,
    notes: patch.length ? [`**SIM_PATCH applied (not the shipped numbers):** ${patch.join('; ')}`] : [],
  };
  if (out !== '-') await writeTextFile(out, buildReport(input));
  console.log(`\n${consoleSummary(input)}\n${out !== '-' ? `report → ${out}` : ''}`);
});
