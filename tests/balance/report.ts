/**
 * Aggregation and markdown for the balance harness report (docs/SIM_REPORT.md).
 */
import type { PowerTierId } from '../../src/sim/types';
import type { BotName } from './bots';
import { TTK_CASES } from './runner';
import type { RunResult, TtkCase } from './runner';

/**
 * GAME_BALANCE.md §5 reference (balance pass 1; Risen column recomputed with model.ts in polish round 2
 * for the new Risen weapon 20–32 / +20 % attack speed): [cold s, hot s, cold hits]. These are the
 * expected values of the independent model in model.ts (spec formulas, weapon-roll and crit
 * distributions); the report also recomputes the model live so doc and model cannot drift silently.
 */
export const TTK_REFERENCE: Readonly<Record<TtkCase, Readonly<Record<PowerTierId, readonly [number, number, number]>>>> = {
  husk: { hollow: [1.33, 1.06, 3.0], risen: [0.52, 0.36, 1.9], ascendant: [0.14, 0.12, 1.0] },
  ash_cultist: { hollow: [2.07, 1.38, 4.4], risen: [0.87, 0.51, 2.6], ascendant: [0.14, 0.12, 1.0] },
  bone_caller: { hollow: [2.73, 1.80, 5.6], risen: [1.03, 0.80, 2.9], ascendant: [0.14, 0.12, 1.0] },
  gorehound: { hollow: [3.15, 2.28, 6.3], risen: [1.10, 0.88, 3.0], ascendant: [0.15, 0.12, 1.0] },
  knight_flanked: { hollow: [5.01, 3.47, 9.7], risen: [1.66, 1.17, 4.3], ascendant: [0.35, 0.22, 1.7] },
  knight_frontal: { hollow: [11.49, 7.27, 21.4], risen: [4.46, 3.55, 10.3], ascendant: [1.30, 0.95, 4.3] },
  knight_split: { hollow: [6.68, 3.21, 12.7], risen: [1.63, 1.36, 4.0], ascendant: [0.30, 0.30, 1.0] },
  elite_husk: { hollow: [3.07, 2.24, 6.1], risen: [1.11, 0.88, 3.0], ascendant: [0.17, 0.12, 1.1] },
  elite_knight_flanked: { hollow: [14.49, 9.61, 26.8], risen: [4.46, 3.13, 10.3], ascendant: [0.69, 0.57, 2.6] },
};

/** GAME_BALANCE.md §5 raw sustained DPS: [cold, hot]. */
export const DPS_REFERENCE: Readonly<Record<PowerTierId, readonly [number, number]>> = {
  hollow: [28.5, 41.1],
  risen: [79.3, 111.0],
  ascendant: [497.4, 674.0],
};

export const TOLERANCE = 0.1;
/** GAME_BALANCE.md §6: Hollow, three husks, no dodges or flasks — seconds to die (polish round 2: claw wind-up 0.55 s → 2.65 s cycle). */
export const SURVIVAL_REFERENCE = 11.3;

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
  /** Per wave 1..10: reached, cleared, clear times, engagement times, damage fractions, potions, deaths. */
  waves: {
    wave: number; reached: number; cleared: number; clear: number[]; engage: number[]; dmg: number[]; potions: number[]; deaths: number;
    minLife: number[];
  }[];
}

export function summarise(results: readonly RunResult[], tier: PowerTierId, bot: BotName, totalWaves = 10): GroupSummary {
  const rs = results.filter((r) => r.tier === tier && r.bot === bot);
  const waves = Array.from({ length: totalWaves }, (_, k) => ({
    wave: k + 1, reached: 0, cleared: 0, clear: [] as number[], engage: [] as number[], dmg: [] as number[], potions: [] as number[],
    deaths: 0, minLife: [] as number[],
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
      if (ws.engagement !== null) row.engage.push(ws.engagement);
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
    '| Wave | Reached | Cleared | Clear time median (min–max) s | Engagement median (max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |',
    '|---|---|---|---|---|---|---|---|---|',
  ];
  for (const w of g.waves) {
    if (w.reached === 0) { out.push(`| ${w.wave} | 0 | — | — | — | — | — | — | — |`); continue; }
    const ct = w.clear.length ? `${median(w.clear).toFixed(1)} (${Math.min(...w.clear).toFixed(1)}–${Math.max(...w.clear).toFixed(1)})` : '—';
    const et = w.engage.length ? `${median(w.engage).toFixed(1)} (${Math.max(...w.engage).toFixed(1)})` : '—';
    out.push(`| ${w.wave} | ${w.reached} | ${w.cleared} | ${ct} | ${et} | ${pct(mean(w.dmg))} (${pct(Math.min(...w.dmg))}–${pct(Math.max(...w.dmg))}) | ${pct(mean(w.minLife))} | ${mean(w.potions).toFixed(2)} | ${w.deaths} |`);
  }
  return out;
}

/** Mean of the per-wave mean damage fractions over waves a..b (waves nobody reached are skipped). */
export function meanWaveDamage(g: GroupSummary, a: number, b: number): number {
  const xs: number[] = [];
  for (let k = a; k <= b; k++) { const row = g.waves[k - 1]; if (row && row.dmg.length) xs.push(mean(row.dmg)); }
  return mean(xs);
}

/** Tier × bot matrices: mean damage per wave and median engagement per wave. */
function matrices(groups: readonly GroupSummary[]): string[] {
  const head = `| Tier | Bot | Wins | Defeat waves | ${Array.from({ length: 10 }, (_, k) => `W${k + 1}`).join(' | ')} |`;
  const sep = `|---|---|---|---|${'---|'.repeat(10)}`;
  const out = ['### Damage taken per wave (mean % of life)', '', head, sep];
  const dw = (g: GroupSummary): string => {
    const counts = new Map<number, number>();
    for (const d of g.defeatWaves) counts.set(d, (counts.get(d) ?? 0) + 1);
    return counts.size ? [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([w, n]) => `W${w} ×${n}`).join(', ') : '—';
  };
  for (const g of groups) {
    out.push(`| ${g.tier} | ${g.bot} | ${g.victories}/${g.runs} | ${dw(g)} | ${g.waves.map((w) => (w.dmg.length ? pct(mean(w.dmg)) : '—')).join(' | ')} |`);
  }
  out.push('', '### Wave engagement time (median s, first enemy active → last kill)', '', head, sep);
  for (const g of groups) {
    out.push(`| ${g.tier} | ${g.bot} | ${g.victories}/${g.runs} | ${dw(g)} | ${g.waves.map((w) => (w.engage.length ? median(w.engage).toFixed(1) : '—')).join(' | ')} |`);
  }
  return out;
}

const mark = (ok: boolean): string => (ok ? '✓' : '✗');

/** Feel targets of M1 polish round 2 (creative-director brief), one line each. */
export function verdictLines(groups: readonly GroupSummary[]): string[] {
  const get = (t: PowerTierId, b: BotName): GroupSummary | undefined => groups.find((g) => g.tier === t && g.bot === b);
  const lines: string[] = [];
  const hn = get('hollow', 'naive'), hs = get('hollow', 'skilled'), hr = get('hollow', 'reactive');
  if (hn) {
    const in48 = hn.defeatWaves.filter((w) => w >= 4 && w <= 8).length;
    const w12 = hn.waves[0].cleared === hn.runs && hn.waves[1].cleared === hn.runs;
    lines.push(`Hollow naive defeated in waves 4–8: ${in48}/${hn.runs} (target ≥ 75 %) ${mark(in48 >= 0.75 * hn.runs)}; waves 1–2 always cleared: ${mark(w12)} (W1 ${hn.waves[0].cleared}/${hn.runs}, W2 ${hn.waves[1].cleared}/${hn.runs}).`);
  }
  if (hr) {
    const share = hr.victories / Math.max(1, hr.runs);
    let tail = '';
    if (hn) {
      const r14 = meanWaveDamage(hr, 1, 4), n14 = meanWaveDamage(hn, 1, 4);
      tail = `; waves 1–4 mean damage ${pct(r14)} vs naive ${pct(n14)} = ${pct(r14 / n14)} of naive (target ≤ 75 %) ${mark(r14 <= 0.75 * n14)}`;
    }
    lines.push(`Hollow reactive clears wave 10: ${hr.victories}/${hr.runs} (target 25–75 %) ${mark(share >= 0.25 && share <= 0.75)}${tail}.`);
  }
  if (hs) {
    const w4 = mean(hs.waves[3].dmg);
    lines.push(`Hollow skilled clears wave 10: ${hs.victories}/${hs.runs} (target ≥ 90 %) ${mark(hs.victories >= 0.9 * hs.runs)}; wave-4 damage mean ${pct(w4)} (target 15–40 %) ${mark(w4 >= 0.15 && w4 <= 0.4)}.`);
  }
  const rn = get('risen', 'naive'), rs = get('risen', 'skilled'), rr = get('risen', 'reactive');
  if (rr) {
    const m48 = meanWaveDamage(rr, 4, 8);
    const per = [4, 5, 6, 7, 8].map((k) => pct(mean(rr.waves[k - 1].dmg))).join(' / ');
    lines.push(`Risen reactive life lost per wave, waves 4–8: mean ${pct(m48)} (W4–W8: ${per}; target 10–25 %) ${mark(m48 >= 0.1 && m48 <= 0.25)}.`);
  }
  if (rn) lines.push(`Risen naive defeated: ${rn.defeatWaves.length}/${rn.runs} (target ≤ 25 %) ${mark(rn.defeatWaves.length <= 0.25 * rn.runs)}.`);
  if (rs) lines.push(`Risen skilled victories: ${rs.victories}/${rs.runs} (target ${rs.runs}/${rs.runs}) ${mark(rs.victories === rs.runs)}.`);
  for (const b of ['naive', 'skilled', 'reactive', 'duelist'] as const) {
    const a = get('ascendant', b);
    if (!a) continue;
    const e17 = Math.max(...a.waves.slice(0, 7).map((w) => (w.engage.length ? median(w.engage) : Infinity)));
    const e10 = a.waves[9].engage.length ? median(a.waves[9].engage) : Infinity;
    const dmax = Math.max(...a.waves.map((w) => (w.dmg.length ? mean(w.dmg) : 0)));
    const w7 = a.waves[6];
    const worst7 = w7.clear.length ? Math.max(...w7.clear) : NaN;
    lines.push(`Ascendant ${b}: deaths ${a.defeatWaves.length}/${a.runs} (target 0) ${mark(a.defeatWaves.length === 0)}; engagement median worst of W1–7 ${e17.toFixed(1)} s (target ≤ 6) ${mark(e17 <= 6)}, W10 ${e10.toFixed(1)} s (target ≤ 12) ${mark(e10 <= 12)}; worst per-wave mean damage ${pct(dmax)} (target ≤ 5 %) ${mark(dmax <= 0.05)}; wave 7 cleared in ${worst7.toFixed(1)} s worst case from the banner (ROADMAP < 20 s) ${mark(worst7 < 20)}.`);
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
  lines.push('- Times are **simulation** seconds (hit-stop pauses the real-time loop, not the sim). A wave\'s clear time starts at its banner and includes the tier\'s arrival (Hollow ~2.3 s trickle + 0.9 s husk rise; Risen ≤ 1.2 s; Ascendant one 0.6 s surge + 0.45 s rise). **Engagement time** runs from the first enemy of the wave becoming active (spawn grace / rise over) to the last kill.');
  lines.push('- Bots: **naive** walks to the nearest enemy, holds attack, never dodges or uses abilities, drinks < 35 % life. **skilled** dodges/walks out of heavy telegraphs (and stacked light ones when hurt), side-steps bolts, flanks guarded knights, Earthsplitter on guards / lines, Leap onto casters / clusters, Gale into ≥ 3 enemies, drinks < 45 %; perfect information, no reaction time. **reactive** = the skilled policies seen 0.25 s late, missing 15 % of threat reactions (seeded), blind to foes > 11 u away (walks the arena / follows the HUD edge arrows when ≤ 3 foes remain), and swinging at a foe in reach while a Riposte is armed.');
  for (const n of r.notes) lines.push(`- ${n}`);
  lines.push('');
  lines.push('## Feel targets');
  lines.push('');
  for (const v of verdictLines(groups)) lines.push(`- ${v}`);
  lines.push('');
  lines.push('## Tier × bot overview');
  lines.push('');
  lines.push(...matrices(groups));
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
  out.push('tier       bot       win    defeat-waves (count by wave)   dmg% W1..W10                              engage-median s W1..W10');
  for (const g of groups) {
    const counts = new Map<number, number>();
    for (const d of g.defeatWaves) counts.set(d, (counts.get(d) ?? 0) + 1);
    const dw = counts.size ? [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([w, n]) => `${w}×${n}`).join(' ') : '-';
    const dmg = g.waves.map((w) => (w.dmg.length ? String(Math.round(mean(w.dmg) * 100)) : '-').padStart(3)).join(' ');
    const eng = g.waves.map((w) => (w.engage.length ? median(w.engage).toFixed(1) : '-').padStart(4)).join(' ');
    out.push(`${g.tier.padEnd(10)} ${g.bot.padEnd(9)} ${String(g.victories).padStart(2)}/${g.runs}  ${dw.padEnd(30)} ${dmg}   ${eng}`);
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
