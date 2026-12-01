/**
 * `npm run sim` — boss.sim (SPEC §6.12 "Stats": tuned to TTK 80 ± 20 s for the skilled bot at on-curve gear; M2_PLAN §4.7).
 * Owner: stream B.
 *
 * The skilled bot (and, reported only, the reactive bot: 0.25 s latency, 15 % missed reactions) fights the Vigil of
 * Descents I and V (areas 5 and 16) on generated GEN_VERSION 2 floors with B's on-curve hero (tests/balance/bossRun.ts:
 * level vigilArea + 1, best-of-12 gear). Asserted: every skilled fight is won, and its MEDIAN fight time (FxEvent 'boss'
 * 'enter' → 'defeated') lies in 60–100 s at both Descents. Printed: P10 / P50 / P90 fight times, phase-1 times, deaths,
 * flasks, the damage the hero took per attack and the telegraph counts.
 *
 * Environment: BOSS_SEEDS (default 16 per Descent and bot).
 */
import { expect, it } from 'vitest';
import { runVigil } from './bossRun';
import type { VigilRunResult } from './bossRun';
import { env } from './env';

const SEEDS = Math.max(1, Number(env.BOSS_SEEDS ?? 16) | 0);
/** SPEC §6.12: TTK 80 ± 20 s (skilled bot, on-curve). */
export const VIGIL_TTK = { target: 80, tolerance: 20 } as const;

const pct = (xs: readonly number[], p: number): number => {
  const s = xs.slice().sort((a, b) => a - b);
  return s.length === 0 ? NaN : s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
};
const r1 = (x: number): number => Math.round(x * 10) / 10;

it(`boss.sim: the Vigil, ${SEEDS} seeds x Descents I and V, skilled median TTK within ${VIGIL_TTK.target} +/- ${VIGIL_TTK.tolerance} s`, () => {
  const t0 = performance.now();
  const lines: string[] = [];
  const medians: Record<string, number> = {};
  for (const descent of [1, 5]) {
    for (const bot of ['skilled', 'reactive'] as const) {
      const runs: VigilRunResult[] = [];
      for (let s = 1; s <= SEEDS; s++) runs.push(runVigil(bot, descent, s));
      const won = runs.filter((r) => r.won);
      const ttk = won.map((r) => r.fightSec);
      const p1 = runs.map((r) => r.phase1Sec).filter((x) => Number.isFinite(x));
      const dmg: Record<string, number> = {};
      for (const r of runs) for (const [k, v] of Object.entries(r.damage)) dmg[k] = (dmg[k] ?? 0) + v / runs.length;
      const life = runs[0].heroLife;
      lines.push(`Descent ${descent} ${bot.padEnd(8)} hero Lv ${runs[0].heroLevel} life ${Math.round(life)}: won ${won.length}/${runs.length}, died ${runs.filter((r) => r.died).length}, `
        + `timed out ${runs.filter((r) => r.timedOut).length}; TTK P10 ${r1(pct(ttk, 0.1))} / P50 ${r1(pct(ttk, 0.5))} / P90 ${r1(pct(ttk, 0.9))} s; `
        + `phase 1 P50 ${r1(pct(p1, 0.5))} s; flasks/fight ${r1(runs.reduce((k, r) => k + r.flasks, 0) / runs.length)}; `
        + `life lost/fight ${r1(100 * runs.reduce((k, r) => k + r.lifeLost, 0) / runs.length)} %; telegraphs/fight normal ${r1(runs.reduce((k, r) => k + r.telegraphs.normal, 0) / runs.length)} heavy ${r1(runs.reduce((k, r) => k + r.telegraphs.heavy, 0) / runs.length)}`);
      lines.push(`    damage taken per fight (% of life): ${Object.entries(dmg).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${r1((100 * v) / life)}`).join(', ')}`);
      if (bot === 'skilled') {
        medians[`D${descent}`] = pct(ttk, 0.5);
        expect(won.length, `Descent ${descent}: skilled wins`).toBe(runs.length);
      }
    }
  }
  console.log([`boss.sim (${SEEDS} seeds per Descent and bot, ${r1((performance.now() - t0) / 1000)} s wall)`, ...lines].join('\n'));
  for (const [k, m] of Object.entries(medians)) {
    expect(m, `${k} skilled median TTK`).toBeGreaterThanOrEqual(VIGIL_TTK.target - VIGIL_TTK.tolerance);
    expect(m, `${k} skilled median TTK`).toBeLessThanOrEqual(VIGIL_TTK.target + VIGIL_TTK.tolerance);
  }
});
