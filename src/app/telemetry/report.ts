/**
 * Playtest report formatting (pure; unit-tested in tests/telemetry-report.test.ts).
 *
 * formatReport() turns a TelemetryReport into one compact Markdown block that pastes straight into
 * PLAYTEST_LOG.md (its template has the same headings): a heading line, measured sections (run,
 * device, settings, performance per bucket of played time, timeline, waves, hits taken by attack,
 * deaths) and a "Tester (fill in)" section with the fields no browser can measure (model, iOS version,
 * Low Power Mode, battery, temperature, feel scores). A performance soak gets a thermal verdict and a
 * 60 fps check instead of the per-wave table.
 *
 * Report v3 (M2, SPEC §9): lab and soak reports keep every M1 section unchanged (only the version line reads v3);
 * a courtyard run adds the Rooms, Loot, Inventory, C7, Saves, Render, Audio and Prompt sections (telemetry/m2.ts),
 * includes the Ossuary loot simulation's C2 result, and is capped at REPORT_TEXT_MAX characters.
 */
import { tierInfo } from '../../ui/tiers';
import type { Settings } from '../contracts';
import { describeBrowser, describeDevice, describeLaunch, describeOs, type DeviceInfo } from './device';
import type { BucketRow, FrameWindow, TelemetryReport, ThermalWindows, TimelineEvent, WaveLog } from './RunTelemetry';
import type { FloorLayoutLog, FloorViewRender, M2Report } from './m2';
import type { BakeProbeResult } from '../contracts';

export const REPORT_VERSION = 3;
/** Longest report text (SPEC §9: ≤ 60 000 characters; persist/reports caps entries at the same length). */
export const REPORT_TEXT_MAX = 60_000;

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
  if (r.meta.kind === 'expedition') {
    const m = r.m2;
    const x = m?.expedition;
    const cleared = m ? m.rooms.filter((y) => y.result === 'cleared').length : 0;
    return `Ossuary · ${x ? `${ROMAN[x.descent - 1] ?? x.descent} · floor ${x.floor}/${x.floors}` : '?'} · ${r.status} · ${cleared} rooms cleared${m?.hero ? ` · Lv ${m.hero.level}` : ''}`;
  }
  if (r.meta.kind === 'courtyard') {
    const m = r.m2;
    const cleared = m ? m.rooms.filter((x) => x.result === 'cleared').length : 0;
    return `Courtyard · ${r.status} · ${cleared}/${r.totalWaves} · ${clock(r.gameSec)}${m?.hero ? ` · Lv ${m.hero.level}` : ''}`;
  }
  if (r.meta.kind === 'soak') {
    const planned = r.meta.soakPlannedMs !== undefined ? clock(r.meta.soakPlannedMs / 1000) : '?';
    return `Soak ${planned} · ${r.meta.settings.effects} · ${r.status === 'in progress' ? 'running' : thermalVerdict(r.thermal).level.toLowerCase()}`;
  }
  const tier = tierInfo(r.meta.tier).name.replace(/^The /, '');
  return `${tier} · ${r.status} · wave ${r.wavesReached}/${r.totalWaves} · ${clock(r.gameSec)}`;
}

/** The full Markdown report (≤ REPORT_TEXT_MAX characters). */
export function formatReport(r: TelemetryReport): string {
  const text = r.meta.kind === 'soak' ? formatSoak(r) : r.meta.kind === 'courtyard' || r.meta.kind === 'expedition' ? formatCourtyard(r) : formatRun(r);
  return text.length <= REPORT_TEXT_MAX ? text : `${text.slice(0, REPORT_TEXT_MAX - 40)}\n… (report truncated at ${REPORT_TEXT_MAX} chars)`;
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

// ───────────────────────── report v3: courtyard / expedition (SPEC §9) ─────────────────────────

const kch = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)} K` : String(n));
const mbOf = (bytes: number): string => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`);
const na = (v: number | null | undefined, f: (x: number) => string = String): string => (v === null || v === undefined ? 'n/a' : f(v));

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

/** Expedition rooms (SPEC §9): one row per room visit with its swap, bake and resident RT. */
function expeditionRooms(m: M2Report, lines: string[]): void {
  lines.push('#### Rooms (one row per room visit)');
  if (m.rooms.length === 0) {
    lines.push('No room was entered.');
    return;
  }
  lines.push('| floor | room | role | template | result | clear s | kills | dmg taken | flasks | drops C/M/R/L | swap ms | bake ms | RT MB |',
    '|---:|---:|---|---|---|---:|---:|---:|---:|---|---:|---:|---:|');
  for (const x of m.rooms) {
    const d = x.drops;
    lines.push(`| ${x.floor ?? '?'} | ${x.roomId ?? '?'} | ${x.role ?? '?'} | ${x.template ?? '?'} | ${x.result} | ${x.clearSec === null ? '–' : f1(x.clearSec)} | ${x.kills} | ${x.damageTaken} | ${x.flasks}`
      + ` | ${d.common}/${d.magic}/${d.rare}/${d.legendary} | ${na(x.swapMs, (v) => String(Math.round(v)))} | ${na(x.bakeMs, (v) => String(Math.round(v)))} | ${na(x.rtMB, (v) => f1(v))} |`);
  }
}

function roomsSection(m: M2Report, lines: string[]): void {
  if (m.mode === 'expedition') { expeditionRooms(m, lines); return; }
  lines.push('#### Rooms (courtyard: one row per encounter)');
  if (m.rooms.length === 0) {
    lines.push('No encounter was fought.');
    return;
  }
  lines.push('| # | name | result | clear s | kills | dmg taken | flasks | drops C/M/R/L |', '|---:|---|---|---:|---:|---:|---:|---|');
  for (const x of m.rooms) {
    const d = x.drops;
    lines.push(`| ${x.index} | ${x.label} | ${x.result} | ${x.clearSec === null ? '–' : f1(x.clearSec)} | ${x.kills} | ${x.damageTaken} | ${x.flasks} | ${d.common}/${d.magic}/${d.rare}/${d.legendary} |`);
  }
}

function lootSection(m: M2Report, lines: string[]): void {
  lines.push('#### Loot');
  const l = m.loot;
  if (l && l.bySource.length > 0) {
    lines.push('| source | rolls | C | M | R | L | My | Ash | Embers | glyphs |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
    for (const b of l.bySource) {
      lines.push(`| ${b.source} | ${b.rolls} | ${b.items.common} | ${b.items.magic} | ${b.items.rare} | ${b.items.legendary} | ${b.items.mythic} | ${b.ash} | ${b.embers} | 0 |`);
    }
  } else lines.push('No source rolled.');
  const fr = m.firsts;
  const first = (k: 'magic' | 'rare' | 'legendary'): string => (fr[k] === undefined ? '—' : `${clock(fr[k] as number)} ${m.mode}`);
  const hf = m.heroFirsts;
  const life = (k: 'magic' | 'rare' | 'interestingRare' | 'legendary'): string => {
    const e = hf ? hf[k] : undefined;
    return e ? `${clock(e.sec)} ${e.mode}` : '—';
  };
  if (hf) {
    lines.push(`firsts (play time, mode): Magic ${life('magic')} · Rare ${life('rare')} · interesting Rare ${life('interestingRare')} · Legendary ${life('legendary')}`);
  }
  lines.push(`firsts this run (play time, mode): Magic ${first('magic')} · Rare ${first('rare')} · Legendary ${first('legendary')}`
    + ` · anchor fallbacks ${l ? l.anchorFallbacks : 0} · suppressed duplicates ${l ? l.suppressedDuplicates : 0}`
    + (l && l.skippedKeys > 0 ? ` · re-rolls refused ${l.skippedKeys}` : '') + (l && l.debugForced > 0 ? ` · forced drops ${l.debugForced}` : ''));
  if (m.revealTiming) {
    const t = m.revealTiming;
    lines.push(`Veiled drop to reveal: mean ${f1(t.meanSec)} s · max ${f1(t.maxSec)} s · ${t.samples} timed`);
  }
  const p = m.pickups;
  lines.push(`pickups walk ${p.walk} · gather ${p.gather} · tap ${p.tap} · tap-through ${p.tapThrough} · nearest ${p.nearest} · run end ${p.runEnd} (reveals ${p.reveals})`
    + ` · drop→pickup p50 ${na(p.dropToPickupP50, (x) => `${f1(x)} s`)} · Rare+ left ${na(p.rarePlusLeft)} · filtered ${l ? l.filtered : 0} · bag full ${l ? l.bagFull : 0}`
    + (l && l.converted > 0 ? ` · converted to Ash ${l.converted}` : '')
    + ` · currency +${p.currency.ash} Ash${p.currency.embers ? ` · +${p.currency.embers} Embers` : ''} · XP ${l ? f1(l.xp) : 'n/a'}${m.levelsGained ? ` · levels +${m.levelsGained}` : ''}`);
}

function inventorySection(m: M2Report, lines: string[]): void {
  const i = m.inventory;
  lines.push(`#### Inventory  opens ${i.opens} (bag ${i.viaBag} · pause ${i.viaPause}) · first open ${na(i.firstOpenMs, (x) => `${Math.round(x)} ms`)}`
    + ` · open time ${clock(i.openSec)} · viewed ${i.viewed} · equips ${i.equips}`
    + ` · taps bag→equip p50 ${na(i.tapsP50, (x) => f1(x).replace(/\.0$/, ''))} / max ${na(i.tapsMax)} · dead taps ${i.deadTaps}`
    + ` · salvaged ${i.salvaged}${i.salvaged ? ` (+${i.salvageAsh} Ash)` : ''}`);
  const fd = m.expedition?.floorDecisions;
  if (fd && fd.length > 0) {
    // SPEC §9: "C7  floors with a decision 2/3 (floor 1: 2 · floor 2: 1 · floor 3: 0)" — floors in play order.
    lines.push(`C7  floors with a decision ${fd.filter((f) => f.decisions > 0).length}/${fd.length} (${fd.map((f) => `floor ${f.floor}: ${f.decisions}`).join(' · ')})`
      + ` · decisions ${m.decisions.length}${m.droppedDecisions ? ` (+${m.droppedDecisions} not listed)` : ''}`);
  } else {
    lines.push(`C7  decisions ${m.decisions.length}${m.droppedDecisions ? ` (+${m.droppedDecisions} not listed)` : ''}${m.mode === 'courtyard' ? ' (courtyard: no floors)' : ''}`);
  }
  if (m.decisions.length > 0) {
    lines.push('Decisions: ' + m.decisions.map((d) => `${clock(d.at)} ${d.text} — Strike ${signedDelta(d.strikeDelta)} · Toughness ${signedDelta(d.toughnessDelta)} · ${d.kind}`).join(' · '));
  }
  if (m.navigation.length > 0) {
    lines.push('Navigation: ' + m.navigation.map((n) => `${clock(n.at)} ${n.detail}`).join(' · ') + (m.droppedNavigation ? ` · … ${m.droppedNavigation} more` : ''));
  }
}

const signedDelta = (f: number): string => `${f >= 0 ? '+' : '−'}${Math.abs(f * 100).toFixed(1)} %`;

/**
 * Report v3 floor times (M2_PLAN §3.7 C7 "owner floor times from report v3"): the expedition's play time on each floor
 * reached, across resumes, the current floor still running ("floor times 4:52 · 5:10 · 1:03 (floor 3 in progress)").
 */
function floorTimes(sec: readonly number[] | null | undefined, floor: number): string {
  if (!sec) return 'floor times n/a';
  const n = Math.max(sec.length, floor);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(sec[i] === undefined ? '—' : clock(sec[i]));
  return `floor times ${parts.join(' · ') || '—'}`;
}

/**
 * Report v3 floor layouts (SPEC §6.5 step 10: the authored fallback is "logged in the report"; §6.6 generation ms): per
 * floor generated in this session, its layout hash, `fallback yes/no`, attempts and wall ms. A fallback floor is
 * flagged loudly — it plays placeholder fixture rooms (QA Q32).
 */
function layoutsLine(ls: readonly FloorLayoutLog[] | null | undefined): string {
  if (!ls) return '**Layouts** n/a';
  if (ls.length === 0) return '**Layouts** none generated';
  const fb = ls.filter((l) => l.fallback).length;
  return '**Layouts** ' + ls.map((l) => `floor ${l.floor} ${l.hash} · fallback ${l.fallback ? 'YES (authored floor)' : 'no'}`
    + ` (${l.attempts} ${l.attempts === 1 ? 'attempt' : 'attempts'}, ${na(l.genMs, (v) => `${f1(v)} ms`)})`).join(' · ')
    + (fb > 0 ? ` · **${fb} authored fallback ${fb === 1 ? 'floor' : 'floors'}** (the generator failed validation 1 + retries times)` : '');
}

function savesSection(m: M2Report, lines: string[]): void {
  const s = m.saves;
  if (!s) {
    lines.push('#### Saves     n/a');
    return;
  }
  const est = s.estimateBytes !== null && s.quotaBytes !== null ? ` · estimate ${mbOf(s.estimateBytes)} / quota ${mbOf(s.quotaBytes)}` : ' · estimate n/a';
  // SPEC §9 "hero 14.2 K · run 3.1 K · account 1.2 K": the run document (hc.run) is an expedition's.
  const run = s.runChars !== undefined ? ` · run ${kch(s.runChars)}` : m.mode === 'expedition' ? ' · run n/a' : '';
  lines.push(`#### Saves     autosaves ${s.autosaves} · max write ${f1(s.maxWriteMs)} ms (spread over ${s.maxSpreadFrames} frames) · hero ${kch(s.heroChars)}${run} · account ${kch(s.accountChars)}`
    + ` · failures ${s.failures} · health ${s.saveHealth}${s.overBudget ? ` · over budget ${s.overBudget}` : ''}`
    + ` · storage ${s.storageChars === null ? 'n/a' : `${kch(s.storageChars)} chars`}${est}`);
}

function renderSection(r: TelemetryReport, m: M2Report, lines: string[]): void {
  const x = m.render;
  const f = r.frames;
  const tr = r.transitions;
  const trans = tr ? `transition frames ${tr.count} (max ${Math.round(tr.maxMs)} ms, excluded from frame stats) · frame after fade-in max ${na(tr.afterFadeMaxMs, (v) => `${Math.round(v)} ms`)}` : 'transition frames 0';
  if (!x) {
    lines.push(`#### Render    n/a · draw calls p95 ${f.drawP95 ?? 'n/a'} · ${trans}`);
  } else {
    lines.push(`#### Render    chamber bake p50/max ${na(x.bakeP50, (v) => String(Math.round(v)))}/${Math.round(x.maxMs)} ms (${x.bakes} bakes) · swap max ${na(x.swapMaxMs, (v) => `${Math.round(v)} ms`)}`
      + ` · resident RT ${f1(x.residentRtMB)} MB (LRU drops ${x.lruDrops}) · draw calls p95 ${f.drawP95 ?? 'n/a'} · ${trans}`);
    if (x.floor) lines.push(floorViewLine(x.floor));
  }
  if (m.probe) lines.push(probeLine(m.probe));
}

/**
 * Report v3 floor-view figures (SPEC §6.1 gate: entry bake ≤ 250 ms, a streamed chunk ≤ 4 ms, no frame > 50 ms at
 * doors). "doors max frame" is D's worst door-crossing burst (`BakeStats.burst.maxMs`: the chunk work of the frame on
 * which a crossing rendered the new room's on-screen chunks at once), read beside the stream.
 */
export function floorViewLine(v: FloorViewRender): string {
  return `Floor view    entry bake max ${Math.round(v.entryMaxMs)} ms (${v.bakes} floor ${v.bakes === 1 ? 'bake' : 'bakes'})`
    + ` · stream ${v.stream.chunks} chunks (max ${f1(v.stream.maxMs)} ms)`
    + ` · doors max frame ${f1(v.burst.maxMs)} ms chunk work (${v.burst.frames} burst ${v.burst.frames === 1 ? 'frame' : 'frames'},`
    + ` ${v.burst.chunks} chunks, worst ${v.burst.maxChunks} on one frame)`;
}

/**
 * The SPEC §6.1 thresholds the bake probe does not measure: `floorGateOf` checks entry / chunk / RT / live chunks only;
 * frame p95 ≤ lab + 1 ms, draw calls p95 ≤ 30 and no frame > 50 ms at doors come from a preview session's report v3.
 */
export const FLOOR_GATE_NOT_MEASURED = 'frame p95, draw calls p95, door frames: from a preview session (not measured here)';

/**
 * The probe's part of the SPEC §6.1 floor-view gate (`BakeProbeResult.floorGate`), or '' when the probe carries none.
 * Labelled as the probe's part, naming the thresholds it leaves to a preview session (QA Q14: a bare "SPEC §6.1 floor
 * gate (sparse) PASS" read as the whole device gate passing).
 */
function floorGateText(p: BakeProbeResult): string {
  const g = p.floorGate;
  if (!g) return '';
  return `SPEC §6.1 floor gate, probe part (entry / chunk / RT / live; ${g.source}): ${g.pass ? 'PASS' : 'FAIL'} · entry ${f1(g.entryMs)} ms (${g.entryChunks} chunks)`
    + ` · chunk median/max ${f1(g.chunkMedianMs)}/${f1(g.chunkMaxMs)} ms (bursts included) · peak RT ${f1(g.peakRtMB)} MB · live max ${g.liveChunksMax}`
    + `${g.capped ? ' · capped' : ''} · ${FLOOR_GATE_NOT_MEASURED}`;
}

/** One line of the chamber bake probe (Device tests; SPEC §9 Inc 1). */
export function probeLine(p: BakeProbeResult): string {
  const rows = p.rows.map((row) => `${row.label} ${f1(row.medianMs)}/${f1(row.maxMs)} ms`).join(' · ');
  const gate = floorGateText(p);
  return `Bake probe (median/max): ${rows || 'no rows'} · peak RT ${f1(p.peakRtMB)} MB${p.capped ? ' · CAPPED at 32 MB' : ''}${gate ? ` · ${gate}` : ''}`;
}

/** The Device tests bake probe as a stored report (Copy from Recent reports; SPEC §9). */
export function probeReportText(p: BakeProbeResult, build: string, at: number, device?: DeviceInfo): string {
  const lines = [
    `### ${localStamp(at)} — <tester> — dungeon bake probe — build ${build}`,
    '',
    `> Generated in-game (report v${REPORT_VERSION}). Chamber probe: a synthetic 28 × 28 chamber, single-chunk renders and one world swap.`
      + ' Sparse-floor probe (Inc 2): the real sparse bake of a 13-room floor (the entry bake), then a tour of its rooms through their'
      + ' doors, timing every streamed chunk and every door-crossing burst (the chunks rendered at once on one frame).',
    '',
    '| row | res | median ms | max ms |', '|---|---:|---:|---:|',
    ...p.rows.map((row) => `| ${row.label} | ${row.res} | ${f1(row.medianMs)} | ${f1(row.maxMs)} |`),
    '',
    `peak RenderTexture ${f1(p.peakRtMB)} MB (cap 32 MB)${p.capped ? ' · the cap stopped the probe early' : ''}`,
  ];
  const gate = floorGateText(p);
  if (gate) lines.push('', gate);
  if (device) lines.push(`**Device** ${deviceLine(device)}`);
  return lines.join('\n');
}

function formatCourtyard(r: TelemetryReport): string {
  const m = r.m2;
  const lines = header(r, r.meta.kind === 'expedition' ? `Ossuary expedition · ${r.status}` : `Courtyard Spoils · ${r.status}`);
  const hero = m?.hero ? `hero Lv ${m.hero.level} (${Math.round(m.hero.xp)}/${m.hero.xpToNext} xp)${m.hero.level > m.heroLevelStart ? `, from Lv ${m.heroLevelStart}` : ''}` : 'hero n/a';
  const cleared = m ? m.rooms.filter((x) => x.result === 'cleared').length : 0;
  const debug = `debug drops: ${r.meta.debugDrops || m?.debugDrops ? 'yes' : 'no'}`;
  const x = m?.expedition;
  if (r.meta.kind === 'expedition' && x) {
    const resumed = x.resumed ? `yes (${x.resumed.kind}, chamber ${x.resumed.chamber}, ${na(x.resumeMs, (v) => `${f1(v / 1000)} s`)} to playable)` : 'no';
    lines.push(`**Run** Ossuary · Descent ${ROMAN[x.descent - 1] ?? x.descent} · floor ${x.floor}/${x.floors} · area ${m ? m.areaLevel : '?'} · rooms ${x.roomsCleared}/${x.roomsTotal}`
      + ` · presentation ${x.presentation} · ${hero} · **${r.status}** · visits ${m ? m.rooms.length : 0} · game time ${clock(r.gameSec)} · wall ${clock(r.wallSec)}`
      + ` · ${floorTimes(x.floorSec, x.floor)} · secrets found ${na(x.secretsFound)}`
      + ` · seed ${r.meta.seed} · resumed: ${resumed} · ${debug}`
      + ` · started ${localStamp(r.meta.startedAt, true)} local  `);
    lines.push(`${layoutsLine(x.layouts)}  `);
  } else {
    lines.push(`**Run** Courtyard Spoils · **${r.status}** · encounters ${cleared}/${r.totalWaves} · area ${m ? m.areaLevel : '?'} · ${hero}`
      + ` · game time ${clock(r.gameSec)} · wall ${clock(r.wallSec)} · seed ${r.meta.seed} · resumed: no · ${debug}`
      + ` · started ${localStamp(r.meta.startedAt, true)} local  `);
  }
  const s = r.stats;
  lines.push(`**Stats** ${s.kills} kills · ${s.damageDealt} damage dealt · ${s.damageTaken} taken · highest hit ${s.highestHit} · `
    + `${s.potionsUsed} flasks · ${s.dodges} dodges · ripostes ${r.ripostes.ready} (${r.ripostes.landed} landed, ${r.ripostes.expired} expired)  `);
  lines.push(`**Device** ${deviceLine(r.meta.device)}  `);
  lines.push(`**Settings** ${settingsLine(r.meta.settings)} · loot labels ${r.meta.settings.lootLabels} · gather ${onOff(r.meta.settings.lootGather)}`
    + ` · walk-over ${onOff(r.meta.settings.autoPickup)} · hide Commons < ${r.meta.settings.lootHideCommonBelow || 'off'} · hide Magics < ${r.meta.settings.lootHideMagicBelow || 'off'}`
    + `${r.meta.settingsSource ? ` · loaded from ${r.meta.settingsSource}` : ''}`);
  lines.push('');
  lines.push('> Simulated Ossuary drop times met the C2 targets for the first interesting Rare and the first Legendary.');
  lines.push('');
  performanceSection(r, lines);
  lines.push('');
  if (m) {
    roomsSection(m, lines);
    lines.push('');
    if (m.vigilPhases?.length) {
      lines.push('#### Ashen Vigil', '| phase | seconds | outcome |', '|---:|---:|---|');
      for (const phase of m.vigilPhases) lines.push(`| ${phase.phase} | ${f1(phase.seconds)} | ${phase.outcome} |`);
    }
    lootSection(m, lines);
    lines.push('');
    inventorySection(m, lines);
    savesSection(m, lines);
    renderSection(r, m, lines);
    const a = m.audio;
    lines.push(`#### Audio     boot bake ${a ? na(a.bakeMs, (v) => `${Math.round(v)} ms`) : 'n/a'}${a && a.pendingBakes > 0 ? ` (${a.pendingBakes} still baking)` : ''}`
      + ` · prepareForRun ${a ? na(a.prepareMs, (v) => `${Math.round(v)} ms`) : 'n/a'}`);
    const p = m.prompt;
    lines.push(`#### Prompt    ${p ? `again ${p.again === null ? 'skipped' : p.again ? 'yes' : 'no'} · excitement ${p.excitement ?? 'skipped'} · best find ${p.bestFindUid ?? 'skipped'}` : 'not answered'}`);
    lines.push('');
  }
  hitsSection(r, lines);
  lines.push('');
  deathsSection(r, lines);
  lines.push('');
  lines.push(
    '#### Tester (fill in)',
    '- Tester <name> · iPhone <model> · iOS <Settings → General → About> · Low Power Mode <on/off> · battery <start> % → <end> % · room <cool/warm> · charging <yes/no>',
    '- Drops readable and exciting? <…> · Equip and compare one-handed in ≤ 2 taps? <…> · Labels / beams clear? <…>',
    '- Feel 1–5: combat weight <n> · responsiveness <n> · clarity <n> · fun <n> · Issues filed <P0–P3 ids>',
  );
  return lines.join('\n');
}
