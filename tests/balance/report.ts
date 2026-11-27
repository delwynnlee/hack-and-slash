/**
 * Aggregation and markdown for the balance harness report (docs/SIM_REPORT.md).
 */
import type { PowerTierId } from '../../src/sim/types';
import type { BotName } from './bots';
import { TTK_CASES } from './runner';
import type { RunResult, TtkCase } from './runner';

/**
 * GAME_BALANCE.md §5 reference (balance pass 1): [cold s, hot s, cold hits]. These are the
 * expected values of the independent model in model.ts (spec formulas, weapon-roll and crit
 * distributions); the report also recomputes the model live so doc and model cannot drift silently.
 */
export const TTK_REFERENCE: Readonly<Record<TtkCase, Readonly<Record<PowerTierId, readonly [number, number, number]>>>> = {
  husk: { hollow: [1.33, 1.06, 3.0], risen: [0.30, 0.16, 1.4], ascendant: [0.14, 0.12, 1.0] },
  ash_cultist: { hollow: [2.07, 1.38, 4.4], risen: [0.50, 0.43, 1.9], ascendant: [0.14, 0.12, 1.0] },
  bone_caller: { hollow: [2.73, 1.80, 5.6], risen: [0.68, 0.44, 2.2], ascendant: [0.14, 0.12, 1.0] },
  gorehound: { hollow: [3.15, 2.28, 6.3], risen: [0.92, 0.55, 2.7], ascendant: [0.15, 0.12, 1.0] },
  knight_flanked: { hollow: [5.01, 3.47, 9.7], risen: [1.12, 0.87, 3.1], ascendant: [0.35, 0.22, 1.7] },
  knight_frontal: { hollow: [11.49, 7.27, 21.4], risen: [3.76, 3.21, 9.1], ascendant: [1.30, 0.95, 4.3] },
  knight_split: { hollow: [6.68, 3.21, 12.7], risen: [1.33, 0.79, 3.4], ascendant: [0.30, 0.30, 1.0] },
  elite_husk: { hollow: [3.07, 2.24, 6.1], risen: [0.94, 0.59, 2.8], ascendant: [0.17, 0.12, 1.1] },
  elite_knight_flanked: { hollow: [14.49, 9.61, 26.8], risen: [2.98, 2.10, 7.4], ascendant: [0.69, 0.57, 2.6] },
};

/** GAME_BALANCE.md §5 raw sustained DPS: [cold, hot]. */
export const DPS_REFERENCE: Readonly<Record<PowerTierId, readonly [number, number]>> = {
  hollow: [28.5, 41.1],
  risen: [114.4, 159.2],
  ascendant: [497.4, 674.0],
};

export const TOLERANCE = 0.1;
/** GAME_BALANCE.md §6: Hollow, three husks, no dodges or flasks — seconds to die (balance pass 1). */
export const SURVIVAL_REFERENCE = 10.8;

export interface TtkRow {
  tier: PowerTierId; c: TtkCase; cold: number; hot: number; coldHits: number; hotHits: number; kills: number; trials: number;
  /** Live model.ts expectation (cold s, hot s). */
  modelCold: number; modelHot: number;
}
export interface DpsRow { tier: PowerTierId; cold: number; hot: number }

export const mean = (xs: readonly number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export function median(xs: readonly number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const pct = (v: number): string => (Number.isFinite(v) ? `${Math.round(v * 100)} %` : '—');
const sec = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : '—');
const dev = (measured: number, ref: number): number => (measured - ref) / ref;
const devPct = (measured: number, ref: number, tol: number): string => {
  const d = dev(measured, ref);
  return `${d >= 0 ? '+' : ''}${(d * 100).toFixed(0)} %${Math.abs(d) <= tol ? ' ✓' : ' ✗'}`;
};
const devText = (measured: number, ref: number | null): string => {
  if (ref === null || !Number.isFinite(measured)) return '—';
  const d = dev(measured, ref);
  return `${d >= 0 ? '+' : ''}${(d * 100).toFixed(0)} %${Math.abs(d) <= TOLERANCE ? ' ✓' : ' ✗'}`;
};

export interface GroupSummary {
  tier: PowerTierId;
  bot: BotName;
  runs: number;
  victories: number;
  defeatWaves: number[];
  timeouts: number;
  /** Per wave 1..10: reached, cleared, clear times, damage fractions, potions, deaths. */
  waves: { wave: number; reached: number; cleared: number; clear: number[]; dmg: number[]; potions: number[]; deaths: number; minLife: number[] }[];
}

export function summarise(results: readonly RunResult[], tier: PowerTierId, bot: BotName, totalWaves = 10): GroupSummary {
  const rs = results.filter((r) => r.tier === tier && r.bot === bot);
  const waves = Array.from({ length: totalWaves }, (_, k) => ({
    wave: k + 1, reached: 0, cleared: 0, clear: [] as number[], dmg: [] as number[], potions: [] as number[], deaths: 0, minLife: [] as number[],
  }));
  for (const r of rs) {
    for (const ws of r.waves) {
      const row = waves[ws.wave - 1];
      if (!row) continue;
      row.reached++;
      row.dmg.push(ws.damageFrac);
      row.potions.push(ws.potions);
      row.minLife.push(ws.minLife);
      if (ws.clearTime !== null) { row.cleared++; row.clear.push(ws.clearTime); }
      if (ws.died) row.deaths++;
    }
  }
  return {
    tier, bot, runs: rs.length,
    victories: rs.filter((r) => r.victory).length,
    defeatWaves: rs.filter((r) => r.defeatWave !== null).map((r) => r.defeatWave!),
    timeouts: rs.filter((r) => r.timedOut).length,
    waves,
  };
}

export interface ReportInput {
  date: string;
  seeds: number[];
  tiers: readonly PowerTierId[];
  bots: readonly BotName[];
  results: readonly RunResult[];
  ttk: readonly TtkRow[];
  ttkSeeds: number[];
  dps: readonly DpsRow[];
  /** Seconds from the first claw to death, one per seed (Infinity = survived). */
  survival: readonly number[];
  simCost: { meanMs: number; peakEntities: number };
  wallSeconds: number;
  notes: string[];
}

function waveTable(g: GroupSummary): string[] {
  const out = [
    '| Wave | Reached | Cleared | Clear time median (min–max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const w of g.waves) {
    if (w.reached === 0) { out.push(`| ${w.wave} | 0 | — | — | — | — | — | — |`); continue; }
    const ct = w.clear.length ? `${median(w.clear).toFixed(1)} (${Math.min(...w.clear).toFixed(1)}–${Math.max(...w.clear).toFixed(1)})` : '—';
    out.push(`| ${w.wave} | ${w.reached} | ${w.cleared} | ${ct} | ${pct(mean(w.dmg))} (${pct(Math.min(...w.dmg))}–${pct(Math.max(...w.dmg))}) | ${pct(mean(w.minLife))} | ${mean(w.potions).toFixed(2)} | ${w.deaths} |`);
  }
  return out;
}

export function verdictLines(groups: readonly GroupSummary[]): string[] {
  const get = (t: PowerTierId, b: BotName): GroupSummary | undefined => groups.find((g) => g.tier === t && g.bot === b);
  const lines: string[] = [];
  const hn = get('hollow', 'naive'), hs = get('hollow', 'skilled');
  if (hn) {
    const in48 = hn.defeatWaves.filter((w) => w >= 4 && w <= 8).length;
    const w12 = hn.waves[0].cleared === hn.runs && hn.waves[1].cleared === hn.runs;
    lines.push(`Hollow naive defeated in waves 4–8: ${in48}/${hn.runs} (target: most) ${in48 * 2 > hn.runs ? '✓' : '✗'}; waves 1–2 always cleared: ${w12 ? '✓' : '✗'} (W1 ${hn.waves[0].cleared}/${hn.runs}, W2 ${hn.waves[1].cleared}/${hn.runs}).`);
  }
  if (hs) {
    const w4 = hs.waves[3];
    const careful = mean(w4.dmg);
    lines.push(`Hollow skilled clears wave 10: ${hs.victories}/${hs.runs} (target ≥ 50 %) ${hs.victories * 2 >= hs.runs ? '✓' : '✗'}; wave-4 damage taken mean ${pct(careful)} of life (target ≥ 25 %) ${careful >= 0.25 ? '✓' : '✗'}.`);
  }
  const rn = get('risen', 'naive'), rs = get('risen', 'skilled');
  if (rs) lines.push(`Risen skilled victories: ${rs.victories}/${rs.runs} (target: comfortable) ${rs.victories === rs.runs ? '✓' : '✗'}.`);
  if (rn) {
    const reached8 = rn.waves[7].reached;
    lines.push(`Risen naive reaches wave 8+: ${reached8}/${rn.runs} (target: usually) ${reached8 * 2 > rn.runs ? '✓' : '✗'}; victories ${rn.victories}/${rn.runs}.`);
  }
  for (const b of ['naive', 'skilled'] as const) {
    const a = get('ascendant', b);
    if (!a) continue;
    const w7 = a.waves[6];
    const worst = w7.clear.length ? Math.max(...w7.clear) : NaN;
    lines.push(`Ascendant ${b}: deaths ${a.defeatWaves.length}/${a.runs} (target 0) ${a.defeatWaves.length === 0 ? '✓' : '✗'}; wave 7 cleared in ${worst.toFixed(1)} s worst case (target < 20 s) ${worst < 20 ? '✓' : '✗'}.`);
  }
  return lines;
}

/** "1–32" for a contiguous run, else a comma list. */
function seedList(xs: readonly number[]): string {
  if (xs.length > 2 && xs.every((v, i) => i === 0 || v === xs[i - 1] + 1)) return `${xs[0]}–${xs[xs.length - 1]}`;
  return xs.join(', ');
}

export function buildReport(r: ReportInput): string {
  const groups: GroupSummary[] = [];
  for (const t of r.tiers) for (const b of r.bots) groups.push(summarise(r.results, t, b));
  const lines: string[] = [];
  lines.push('# Hollow Covenant — Simulation Report (Milestone 1 combat laboratory)');
  lines.push('');
  lines.push(`> **Generated** by \`npm run sim\` (tests/balance/) on ${r.date}. Do not edit by hand — rerun the harness.`);
  lines.push('');
  lines.push(`- Seeds: ${seedList(r.seeds)} (${r.seeds.length} per tier × bot); TTK scenario seeds: ${seedList(r.ttkSeeds)}; DPS seeds 1–4.`);
  lines.push(`- Runs: ${r.results.length} full labs (10 waves, real \`startLab\` + \`stepWorld\` at 60 Hz, bots drive \`InputIntent\`). Wall time ${r.wallSeconds.toFixed(1)} s.`);
  lines.push('- Times are **simulation** seconds (hit-stop pauses the real-time loop, not the sim). A wave\'s clear time starts at its banner and includes the ~2.3 s staggered arrival (+0.9 s rise for husks).');
  lines.push('- Bots: **naive** walks to the nearest enemy, holds attack, never dodges or uses abilities, drinks < 35 % life. **skilled** dodges/walks out of heavy telegraphs (and stacked light ones when hurt), side-steps bolts, flanks guarded knights, Earthsplitter on guards / lines, Leap onto casters / clusters, Gale into ≥ 3 enemies, drinks < 45 %.');
  for (const n of r.notes) lines.push(`- ${n}`);
  lines.push('');
  lines.push('## Feel targets');
  lines.push('');
  for (const v of verdictLines(groups)) lines.push(`- ${v}`);
  lines.push('');
  lines.push('## Outcome per tier and bot');
  lines.push('');
  lines.push('| Tier | Bot | Runs | Victories | Defeat waves | Timeouts |');
  lines.push('|---|---|---|---|---|---|');
  for (const g of groups) {
    const dw = g.defeatWaves.length ? [...g.defeatWaves].sort((a, b) => a - b).join(', ') : '—';
    lines.push(`| ${g.tier} | ${g.bot} | ${g.runs} | ${g.victories} (${pct(g.victories / Math.max(1, g.runs))}) | ${dw} | ${g.timeouts} |`);
  }
  lines.push('');
  lines.push('## Per wave');
  for (const g of groups) {
    lines.push('');
    lines.push(`### ${g.tier} — ${g.bot}`);
    lines.push('');
    lines.push(...waveTable(g));
  }
  lines.push('');
  lines.push('## Time to kill vs GAME_BALANCE.md §5 (±10 % target)');
  lines.push('');
  lines.push(`Controlled scenario: one stationary enemy 1.5 u in front of the Revenant (flanked cases face away and never turn; frontal cases face the player with the guard cycling), held Grave Cleave from the first swing, Rage pinned at 0 (cold) or 100 (hot). Mean of ${r.ttkSeeds.length} seeded trials per cell; crits included. "Model" is tests/balance/model.ts (spec formulas only, no sim code); §5 lists the model's values.`);
  for (const t of r.tiers) {
    lines.push('');
    lines.push(`### ${t}`);
    lines.push('');
    lines.push('| Enemy | §5 hits / cold s | Measured hits / cold s | Δ cold | §5 hot s | Measured hot s | Δ hot | Model cold / hot (live) |');
    lines.push('|---|---|---|---|---|---|---|---|');
    for (const row of r.ttk.filter((x) => x.tier === t)) {
      const [rc, rh, rhits] = TTK_REFERENCE[row.c][t];
      lines.push(`| ${TTK_CASES[row.c].label} | ${rhits.toFixed(1)} / ${sec(rc)} | ${row.coldHits.toFixed(1)} / ${sec(row.cold)} | ${devText(row.cold, rc)} | ${sec(rh)} | ${sec(row.hot)} | ${devText(row.hot, rh)} | ${sec(row.modelCold)} / ${sec(row.modelHot)} |`);
    }
  }
  lines.push('');
  lines.push('## Sustained DPS vs GAME_BALANCE.md §5');
  lines.push('');
  lines.push('Held Grave Cleave on the training dummy (armour 0) for 20 s, Rage pinned.');
  lines.push('');
  lines.push('| Tier | §5 cold | Measured cold | Δ | §5 hot | Measured hot | Δ |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const d of r.dps) {
    const [c, h] = DPS_REFERENCE[d.tier];
    lines.push(`| ${d.tier} | ${c} | ${d.cold.toFixed(1)} | ${devText(d.cold, c)} | ${h} | ${d.hot.toFixed(1)} | ${devText(d.hot, h)} |`);
  }
  lines.push('');
  const surv = r.survival.filter(Number.isFinite);
  const med = median(surv);
  lines.push('## Survival vs GAME_BALANCE.md §6 (TEST_PLAN.md §2.3)');
  lines.push('');
  lines.push(`Idle Hollow Revenant, no flask charges, three husks already in their ring slots; seconds from the first claw that lands to death, ${r.survival.length} seeds.`);
  lines.push('');
  lines.push('| §6 model | Measured median | Min–max | Δ (±20 % target) |');
  lines.push('|---|---|---|---|');
  lines.push(`| ${SURVIVAL_REFERENCE} s | ${med.toFixed(1)} s | ${Math.min(...surv).toFixed(1)}–${Math.max(...surv).toFixed(1)} s | ${devPct(med, SURVIVAL_REFERENCE, 0.2)} |`);
  lines.push('');
  lines.push('## Simulation cost (TEST_PLAN.md §2.3)');
  lines.push('');
  lines.push(`60 mixed enemies (+ projectiles and summons, peak ${r.simCost.peakEntities} entities) around an idle Revenant, 10 000 steps: **${r.simCost.meanMs.toFixed(3)} ms per step** on the machine that generated this report (target ≤ 1.0 ms on the CI runner; not an iPhone measurement).`);
  lines.push('');
  return lines.join('\n');
}

/** Compact console summary. */
export function consoleSummary(r: ReportInput): string {
  const groups: GroupSummary[] = [];
  for (const t of r.tiers) for (const b of r.bots) groups.push(summarise(r.results, t, b));
  const out: string[] = [];
  out.push('tier       bot      win  defeat-waves              W4 dmg  W7 clear(max)');
  for (const g of groups) {
    const dw = g.defeatWaves.length ? [...g.defeatWaves].sort((a, b) => a - b).join(',') : '-';
    const w4 = g.waves[3], w7 = g.waves[6];
    out.push(`${g.tier.padEnd(10)} ${g.bot.padEnd(8)} ${String(g.victories).padStart(2)}/${g.runs}  ${dw.padEnd(24)}  ${pct(mean(w4.dmg)).padStart(5)}  ${w7.clear.length ? Math.max(...w7.clear).toFixed(1) : '-'}`);
  }
  out.push(...verdictLines(groups));
  let ok = 0, n = 0;
  for (const row of r.ttk) {
    const [rc, rh] = TTK_REFERENCE[row.c][row.tier];
    n += 2;
    if (Math.abs(dev(row.cold, rc)) <= TOLERANCE) ok++;
    if (Math.abs(dev(row.hot, rh)) <= TOLERANCE) ok++;
  }
  out.push(`TTK within ±10 % of §5: ${ok}/${n}`);
  for (const d of r.dps) out.push(`DPS ${d.tier}: cold ${d.cold.toFixed(1)} (${devText(d.cold, DPS_REFERENCE[d.tier][0])}), hot ${d.hot.toFixed(1)} (${devText(d.hot, DPS_REFERENCE[d.tier][1])})`);
  const surv = median(r.survival.filter(Number.isFinite));
  out.push(`Survival (Hollow, 3 husks, no dodges/flasks): median ${surv.toFixed(1)} s vs §6 ${SURVIVAL_REFERENCE} s (${devPct(surv, SURVIVAL_REFERENCE, 0.2)})`);
  out.push(`Sim cost: ${r.simCost.meanMs.toFixed(3)} ms/step with 60 enemies (peak ${r.simCost.peakEntities} entities), this machine`);
  return out.join('\n');
}
