/**
 * Playtest report formatting (pure; unit-tested in tests/telemetry-report.test.ts).
 *
 * formatReport() turns a TelemetryReport into one compact Markdown block that pastes straight into
 * PLAYTEST_LOG.md (its template has the same headings): a heading line, measured sections (run,
 * device, settings, performance per bucket of played time, timeline, waves, hits taken by attack,
 * deaths) and a "Tester (fill in)" section with the fields no browser can measure (model, iOS version,
 * Low Power Mode, battery, temperature, feel scores). A performance soak gets a thermal verdict and a
 * 60 fps check instead of the per-wave table.
 */
import { tierInfo } from '../../ui/tiers';
import type { Settings } from '../contracts';
import { describeBrowser, describeDevice, describeLaunch, describeOs, type DeviceInfo } from './device';
import type { BucketRow, FrameWindow, TelemetryReport, ThermalWindows, TimelineEvent, WaveLog } from './RunTelemetry';

export const REPORT_VERSION = 2;

/** Fps drop (first → last window, %) above which a soak counts as drifting / throttled. */
export const THERMAL_DRIFT_PCT = 3;
export const THERMAL_THROTTLED_PCT = 10;
/** p95 frame-time rise (%) that also counts as drift. */
export const THERMAL_P95_RISE_PCT = 25;
/** 60 fps check: p50 at least this many fps and at most this share of frames over 25 ms. */
export const FPS_TARGET = 58;
export const LONG_SHARE_MAX = 0.01;

export type ThermalLevel = 'STABLE' | 'DRIFT' | 'THROTTLED' | 'TOO SHORT';

export interface ThermalVerdict {
  level: ThermalLevel;
  /** Fps (p50) drop from the first to the last window in percent (positive = slower). */
  fpsDropPct: number | null;
  /** p95 frame-time rise in percent (positive = slower). */
  p95RisePct: number | null;
  text: string;
}

const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** m:ss (h:mm:ss above an hour); tenths when `tenths`. */
export function clock(sec: number, tenths = false): string {
  const s = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const whole = Math.floor(s);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const rest = whole % 60;
  const frac = tenths ? `.${Math.floor((s - whole) * 10)}` : '';
  return h > 0 ? `${h}:${pad2(m)}:${pad2(rest)}${frac}` : `${m}:${pad2(rest)}${frac}`;
}

/** Local "YYYY-MM-DD HH:MM" (with ":SS" when `seconds`). */
export function localStamp(epochMs: number, seconds = false): string {
  const d = new Date(epochMs);
  const base = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return seconds ? `${base}:${pad2(d.getSeconds())}` : base;
}

const pct = (v: number): string => `${Math.round(v * 100)} %`;
const onOff = (b: boolean): string => (b ? 'on' : 'off');
const f1 = (v: number): string => (Number.isFinite(v) ? v.toFixed(1) : '-');
const f2 = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : '-');
const signedPct = (v: number): string => `${v > 0 ? '−' : v < 0 ? '+' : '±'}${Math.abs(v).toFixed(1)} %`;

/** Thermal verdict of a soak from its first and last windows (pure). */
export function thermalVerdict(t: ThermalWindows | null): ThermalVerdict {
  if (!t || !(t.first.fps > 0) || !(t.last.fps > 0)) {
    return { level: 'TOO SHORT', fpsDropPct: null, p95RisePct: null, text: 'TOO SHORT — needs at least two complete buckets of played time.' };
  }
  const drop = ((t.first.fps - t.last.fps) / t.first.fps) * 100;
  const rise = t.first.p95 > 0 ? ((t.last.p95 - t.first.p95) / t.first.p95) * 100 : 0;
  let level: ThermalLevel = 'STABLE';
  if (drop > THERMAL_THROTTLED_PCT) level = 'THROTTLED';
  else if (drop > THERMAL_DRIFT_PCT || rise > THERMAL_P95_RISE_PCT || t.governorDownLate) level = 'DRIFT';
  const text = `${level} — fps ${f1(t.first.fps)} (${clock(t.first.fromSec)}–${clock(t.first.toSec)}) → ${f1(t.last.fps)} `
    + `(${clock(t.last.fromSec)}–${clock(t.last.toSec)}), ${signedPct(drop)}; p95 ${f1(t.first.p95)} → ${f1(t.last.p95)} ms; `
    + `${t.governorDownLate ? 'the resolution governor stepped down in the second half' : 'no governor step down in the second half'}.`
    // The verdict sees frame rate only: a phone held at its 60 fps cap with headroom can heat and
    // throttle its clocks without dropping a frame (Safari exposes no temperature).
    + (level === 'STABLE' && t.last.fps >= FPS_TARGET - 1 ? ' STABLE at the frame cap does not rule out throttling: note when the phone felt hot.' : '');
  return { level, fpsDropPct: Math.round(drop * 10) / 10, p95RisePct: Math.round(rise * 10) / 10, text };
}

/** 60 fps check over a window: ≥ FPS_TARGET frames per played second and ≤ 1 % of frames over 25 ms (pure). */
export function fpsCheck(w: FrameWindow): { pass: boolean; text: string } {
  const share = w.frames > 0 ? w.long25 / w.frames : 0;
  const pass = w.frames > 0 && w.fps >= FPS_TARGET && share <= LONG_SHARE_MAX;
  return {
    pass,
    text: `${pass ? 'PASS' : 'FAIL'} — ${f1(w.fps)} fps, ${(share * 100).toFixed(2)} % of frames over 25 ms`
      + ` (pass: ≥ ${FPS_TARGET} fps and ≤ ${LONG_SHARE_MAX * 100} % over 25 ms)`,
  };
}

export function settingsLine(s: Settings): string {
  return [
    `effects ${s.effects}`, `resolution ≤${s.maxPixelRatio}×`, `${s.frameRateCap} fps cap`, `aim ${s.aimAssist}`,
    `shake ${pct(s.screenShake)}`, `hit-stop ${onOff(s.hitStop)}`, `damage numbers ${onOff(s.damageNumbers)}`,
    `haptics ${onOff(s.haptics)}`, `reduce flashes ${onOff(s.reducedFlashes)}`, `left-handed ${onOff(s.leftHanded)}`,
    `controls ${pct(s.controlScale)} / ${pct(s.controlOpacity)}`, `volume ${pct(s.masterVolume)}`, `perf panel ${onOff(s.showFps)}`,
  ].join(' · ');
}

export function deviceLine(d: DeviceInfo): string {
  return [
    describeDevice(d.userAgent, d.platform, d.touchPoints), describeOs(d.userAgent, d.platform, d.touchPoints), describeBrowser(d.userAgent),
    `Home Screen app: ${d.standalone ? 'yes' : 'no'}`, d.orientation, `DPR ${d.dpr}`, `screen ${d.screen}`, `viewport ${d.viewport}`,
    d.cores > 0 ? `${d.cores} cores` : 'cores n/a', describeLaunch(d),
  ].join(' · ');
}

function timelineText(events: readonly TimelineEvent[], dropped: number): string {
  if (events.length === 0) return 'none';
  const parts = events.map((e) => `${clock(e.t)} ${e.kind}${e.detail ? ` (${e.detail})` : ''}`);
  return parts.join(' · ') + (dropped > 0 ? ` · … ${dropped} more` : '');
}

const PERF_HEAD = '| window | frames | fps | p50 ms | p95 ms | p99 ms | max ms | >25 ms | >50 ms | sim p95 ms | cpu p95 ms |\n'
  + '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|';

function perfRow(label: string, w: FrameWindow): string {
  const cpu = w.cpuP95 !== undefined && w.cpuP95 > 0 ? f2(w.cpuP95) : '–';
  return `| ${label} | ${w.frames} | ${f1(w.fps)} | ${f1(w.p50)} | ${f1(w.p95)} | ${f1(w.p99)} | ${f1(w.max)} | ${w.long25} | ${w.long50} | ${f2(w.simP95)} | ${cpu} |`;
}

function bucketLabel(b: BucketRow, bucketSec: number): string {
  return `${clock(b.startSec)}–${clock(b.startSec + bucketSec)}${b.complete ? '' : ' (partial)'}`;
}

function performanceSection(r: TelemetryReport, lines: string[]): void {
  lines.push(`#### Performance (gameplay frames, per ${r.bucketSec >= 60 ? 'minute' : `${r.bucketSec} s`} of played time)`);
  lines.push(PERF_HEAD);
  lines.push(perfRow(`**whole ${r.meta.kind === 'soak' ? 'soak' : 'run'}**`, r.frames));
  for (const b of r.buckets) lines.push(perfRow(bucketLabel(b, r.bucketSec), b));
  const f = r.frames;
  const draws = f.drawP95 !== null ? `draw calls p95 ${f.drawP95} · max ${f.drawMax}` : 'draw calls n/a';
  const g = r.governor;
  const gov = !g.enabled ? 'resolution governor off (pinned)'
    : g.min < g.initial ? `resolution governor ×${g.initial.toFixed(2)} → lowest ×${g.min.toFixed(2)}, final ×${g.final.toFixed(2)}`
      : `resolution governor ×${g.initial.toFixed(2)}, never stepped down`;
  const cpu = f.cpuMax !== undefined && (f.cpuP95 ?? 0) > 0 ? ` · cpu max ${f1(f.cpuMax)} ms` : '';
  const raf = f.rafPerSec ? ` · display callbacks ${f1(f.rafPerSec)}/s${f.rafPerSec > 90 ? ' (120 Hz display, 60 fps cap skips every other)' : ''}` : '';
  const hitches = f.hitchesUnmarked ? ` · ${f.hitchesUnmarked} more hitches ≥ 100 ms not on the timeline` : '';
  lines.push('');
  lines.push(`fps = frames ÷ played time · cpu = the game's own work per frame (sim + drawing commands), not GPU time`);
  lines.push(`${draws} · sim max ${f2(f.simMax)} ms${cpu}${raf} · ${gov}${hitches}`);
  lines.push(`Timeline (wall clock since start): ${timelineText(r.timeline, r.droppedTimeline)}`);
}

function waveRows(waves: readonly WaveLog[], stats?: { damageTaken: number; potionsUsed: number; dodges: number }): string[] {
  const out = ['| wave | result | clear s | last 3 foes s | damage taken | flasks | dodges | ripostes (landed) |', '|---:|---|---:|---:|---:|---:|---:|---|'];
  let dmg = 0, flasks = 0, dodges = 0;
  for (const w of waves) {
    const tail = w.tailSec === null || w.tailSec === undefined ? '–' : f1(w.tailSec);
    out.push(`| ${w.wave} | ${w.result} | ${w.clearSec === null ? '–' : f1(w.clearSec)} | ${tail} | ${w.damageTaken} | ${w.flasks} | ${w.dodges} | ${w.ripostes} (${w.ripostesLanded}) |`);
    dmg += w.damageTaken; flasks += w.flasks; dodges += w.dodges;
  }
  // Flasks drunk (and dodges, damage) between waves belong to no wave's fight: show them on their own row.
  if (stats) {
    const bf = stats.potionsUsed - flasks, bd = stats.dodges - dodges, bdmg = stats.damageTaken - dmg;
    if (bf > 0 || bd > 0 || bdmg > 1) out.push(`| between waves | – | – | – | ${Math.max(0, bdmg)} | ${Math.max(0, bf)} | ${Math.max(0, bd)} | – |`);
  }
  return out;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = values.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function hitsSection(r: TelemetryReport, lines: string[]): void {
  lines.push('#### Hits taken by attack');
  if (r.sources.length === 0) {
    lines.push('No damage taken.');
    return;
  }
  lines.push('| attacker | attack | hits | damage | telegraphed |', '|---|---|---:|---:|---|');
  for (const s of r.sources) {
    const tele = s.untelegraphable === s.hits ? 'n/a (over time)' : `${s.telegraphed}/${s.hits - s.untelegraphable}`;
    lines.push(`| ${s.attacker}${s.defId ? ` (${s.defId})` : ''} | ${s.ability ?? '–'} | ${s.hits} | ${Math.round(s.damage)} | ${tele} |`);
  }
}

function deathsSection(r: TelemetryReport, lines: string[]): void {
  lines.push('#### Deaths');
  if (r.deaths.length === 0) {
    lines.push('None.');
    return;
  }
  r.deaths.forEach((d, i) => {
    const who = `**${d.attacker}**${d.defId ? ` (${d.defId}${d.elite ? ', elite' : ''})` : ''}`;
    const tele = d.telegraph === null ? 'telegraph n/a (damage over time or unknown source)'
      : d.telegraph.telegraphed ? `telegraphed: yes (${d.telegraph.danger}, ended ${f2(d.telegraph.endedAgo ?? 0)} s before)`
        : 'telegraphed: NO (no telegraph of this attacker ended in the 1.5 s before)';
    const loop = r.meta.kind === 'soak' ? `loop ${d.loop + 1}, ` : '';
    lines.push(`${i + 1}. ${loop}wave ${d.wave} at ${clock(d.gameT)} — ${who} · ${d.ability ?? 'unknown attack'} · ${f1(d.damage)} damage with `
      + `${f1(d.lifeBefore)}/${d.maxLife} life left · ${tele} · dodge charges ${d.dodgeCharges}/${d.dodgeMax} · flasks ${d.flasks}`);
  });
}

/** One-line title for lists (recent reports). */
export function reportTitle(r: TelemetryReport): string {
  if (r.meta.kind === 'soak') {
    const planned = r.meta.soakPlannedMs !== undefined ? clock(r.meta.soakPlannedMs / 1000) : '?';
    return `Soak ${planned} · ${r.meta.settings.effects} · ${r.status === 'in progress' ? 'running' : thermalVerdict(r.thermal).level.toLowerCase()}`;
  }
  const tier = tierInfo(r.meta.tier).name.replace(/^The /, '');
  return `${tier} · ${r.status} · wave ${r.wavesReached}/${r.totalWaves} · ${clock(r.gameSec)}`;
}

/** The full Markdown report. */
export function formatReport(r: TelemetryReport): string {
  return r.meta.kind === 'soak' ? formatSoak(r) : formatRun(r);
}

function header(r: TelemetryReport, what: string): string[] {
  return [
    `### ${localStamp(r.meta.startedAt)} — <tester> — ${what} — build ${r.meta.build}`,
    '',
    `> Generated in-game (report v${REPORT_VERSION}). Measured fields are filled in; complete the \`<…>\` fields by hand.`,
    '',
  ];
}

function formatRun(r: TelemetryReport): string {
  const t = tierInfo(r.meta.tier);
  const lines = header(r, `${t.name} · ${r.status}`);
  const debug = r.meta.startWave !== undefined ? ` · debug start wave ${r.meta.startWave}` : '';
  lines.push(`**Run** ${t.name} (Lv ${t.level}) · **${r.status}** · wave ${r.wavesReached}/${r.totalWaves} · game time ${clock(r.gameSec)}`
    + ` · wall ${clock(r.wallSec)} · seed ${r.meta.seed}${debug} · started ${localStamp(r.meta.startedAt, true)} local  `);
  const s = r.stats;
  lines.push(`**Stats** ${s.kills} kills · ${s.damageDealt} damage dealt · ${s.damageTaken} taken · highest hit ${s.highestHit} · `
    + `${s.potionsUsed} flasks · ${s.dodges} dodges · ripostes ${r.ripostes.ready} (${r.ripostes.landed} landed, ${r.ripostes.expired} expired)`
    + (r.nearMisses ? ` · riposte near misses ${r.nearMisses.early} early / ${r.nearMisses.late} late` : '') + '  ');
  lines.push(`**Device** ${deviceLine(r.meta.device)}  `);
  lines.push(`**Settings** ${settingsLine(r.meta.settings)}${r.meta.settingsSource ? ` · loaded from ${r.meta.settingsSource}` : ''}`);
  lines.push('');
  performanceSection(r, lines);
  lines.push('');
  lines.push('#### Waves');
  if (r.waves.length === 0) lines.push('No wave was fought.');
  else lines.push(...waveRows(r.waves, r.stats));
  lines.push('');
  hitsSection(r, lines);
  lines.push('');
  deathsSection(r, lines);
  lines.push('');
  lines.push(...testerSection(false));
  return lines.join('\n');
}

function formatSoak(r: TelemetryReport): string {
  const planned = r.meta.soakPlannedMs !== undefined ? r.meta.soakPlannedMs / 1000 : 0;
  const lines = header(r, `performance soak ${clock(planned)} · effects ${r.meta.settings.effects}`);
  const verdict = thermalVerdict(r.thermal);
  const fps = fpsCheck(r.frames);
  const clears = r.waves.filter((w) => w.result === 'cleared' && w.clearSec !== null).map((w) => w.clearSec as number);
  lines.push(`**Soak** ${r.status} · ${clock(r.frames.playedSec)} played of ${clock(planned)} · wall ${clock(r.wallSec)} · The Ascendant, wave 10, autoplay`
    + ` · ${r.loops} loops (${r.loopsCleared} cleared, ${r.loopsDied} deaths)`
    + (r.loopSwap ? ` · loop swap max ${f1(r.loopSwap.maxMs)} ms, mean ${f1(r.loopSwap.meanMs)} ms` : '')
    + ` · started ${localStamp(r.meta.startedAt, true)} local  `);
  lines.push(`**Thermal** ${verdict.text}  `);
  lines.push(`**60 fps** ${fps.text}  `);
  lines.push(`**Wave 10 clears** ${clears.length}${clears.length ? ` · median ${f1(median(clears))} s · slowest ${f1(Math.max(...clears))} s` : ''}  `);
  lines.push(`**Device** ${deviceLine(r.meta.device)}  `);
  lines.push(`**Settings** ${settingsLine(r.meta.settings)}${r.meta.settingsSource ? ` · loaded from ${r.meta.settingsSource}` : ''}`);
  lines.push('');
  performanceSection(r, lines);
  lines.push('');
  deathsSection(r, lines);
  lines.push('');
  lines.push(...testerSection(true));
  return lines.join('\n');
}

function testerSection(soak: boolean): string[] {
  const common = [
    '#### Tester (fill in)',
    '- Tester <name> · iPhone <model> · iOS <Settings → General → About> · Low Power Mode <on/off> · battery <start> % → <end> % · room <cool/warm> · charging <yes/no>',
  ];
  if (soak) {
    return [
      ...common,
      '- Felt warm after <min> · hot after <min> · screen dimmed or locked during the soak <yes/no>',
      '- Visible stutter or slowdown (when, what) <…>',
      '- Issues filed <P0–P3 ids>',
    ];
  }
  return [
    ...common,
    '- Feel 1–5: combat weight <n> · responsiveness <n> · clarity <n> · fun <n>',
    '- Criterion 8: Hollow wave 4 a careful fight? <yes/no, why> · Ascendant wave 7 cleared in < 20 s? <see Waves>',
    '- Deaths fair and readable? <…> · Perfect dodges (Riposte) felt <…>',
    '- Touch / multi-touch <ok / issues> · Readability (telegraphs, numbers, HUD, safe areas) <ok / issues>',
    '- Audio / haptics <ok / issues> · Backgrounding / settings persistence <ok / issues>',
    '- Emotional beats (dread / mastery / anticipation / triumph), quotes <…>',
    '- Issues filed <P0–P3 ids>',
  ];
}
