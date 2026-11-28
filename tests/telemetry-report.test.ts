/**
 * Playtest report formatting (src/app/telemetry/report.ts) and device description (device.ts):
 * Markdown sections that paste into PLAYTEST_LOG.md, the soak thermal verdict and 60 fps check,
 * list titles, and user-agent parsing (iOS version as the UA reports it).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { describeBrowser, describeDevice, describeLaunch, describeOs, type DeviceInfo } from '../src/app/telemetry/device';
import {
  clock, formatReport, fpsCheck, reportTitle, settingsLine, thermalVerdict, THERMAL_DRIFT_PCT, THERMAL_THROTTLED_PCT,
} from '../src/app/telemetry/report';
import type { FrameWindow, TelemetryReport, ThermalWindows } from '../src/app/telemetry/RunTelemetry';

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const DEVICE: DeviceInfo = {
  userAgent: IPHONE_UA, platform: 'iPhone', dpr: 3, screen: '402×874', viewport: '874×402', standalone: true, orientation: 'landscape-primary', cores: 6, touchPoints: 5,
};

function win(fps: number, over: Partial<FrameWindow> = {}): FrameWindow {
  const p50 = 1000 / fps;
  return { frames: 3600, playedSec: 60, p50, p95: p50 * 1.05, p99: p50 * 1.2, max: p50 * 2, fps, long25: 0, long50: 0, simP95: 0.5, ...over };
}

function report(over: Partial<TelemetryReport> = {}): TelemetryReport {
  return {
    meta: { kind: 'run', id: 'run-1', tier: 'ascendant', seed: 42, build: '48e2266+ · 2026-11-27 16:02 UTC', startedAt: Date.UTC(2026, 10, 27, 16, 0), settings: DEFAULT_SETTINGS, device: DEVICE },
    status: 'victory',
    wallSec: 412,
    gameSec: 402.5,
    wavesReached: 10,
    totalWaves: 10,
    loops: 1,
    loopsCleared: 0,
    loopsDied: 0,
    frames: { ...win(60), frames: 24000, playedSec: 400, long25: 12, simMax: 1.2, drawP95: 38, drawMax: 61 },
    bucketSec: 60,
    buckets: [
      { ...win(60), index: 0, startSec: 0, complete: true },
      { ...win(59.5, { long25: 3 }), index: 1, startSec: 60, complete: true },
      { ...win(60, { frames: 400, playedSec: 7 }), index: 2, startSec: 120, complete: false },
    ],
    timeline: [{ t: 0, kind: 'audio', detail: 'running at start' }, { t: 62, kind: 'pause', detail: 'menu' }, { t: 70, kind: 'resume', detail: '' }],
    droppedTimeline: 0,
    waves: [
      { wave: 1, loop: 0, startT: 3, clearSec: 4.2, result: 'cleared', damageTaken: 0, flasks: 0, dodges: 1, ripostes: 1, ripostesLanded: 1 },
      { wave: 7, loop: 0, startT: 200, clearSec: 7.8, result: 'cleared', damageTaken: 31, flasks: 1, dodges: 3, ripostes: 0, ripostesLanded: 0, tailSec: 2.4 },
    ],
    deaths: [],
    sources: [
      { attacker: 'Husk', defId: 'husk', ability: 'husk.claw', hits: 4, damage: 41.2, telegraphed: 4, untelegraphable: 0 },
      { attacker: 'Ash Cultist', defId: 'ash_cultist', ability: 'status.burn', hits: 3, damage: 6, telegraphed: 0, untelegraphable: 3 },
    ],
    stats: { kills: 212, damageDealt: 48210, damageTaken: 312, highestHit: 1204, potionsUsed: 2, dodges: 34 },
    ripostes: { ready: 5, landed: 4, expired: 1 },
    governor: { enabled: true, initial: 1, final: 1, min: 1 },
    thermal: null,
    ...over,
  };
}

describe('formatReport (run)', () => {
  it('produces the PLAYTEST_LOG sections with measured values and fill-in fields', () => {
    const text = formatReport(report());
    expect(text).toMatch(/^### \d{4}-\d{2}-\d{2} \d{2}:\d{2} — <tester> — The Ascendant · victory — build 48e2266\+ · 2026-11-27 16:02 UTC$/m);
    for (const heading of ['#### Performance', '#### Waves', '#### Hits taken by attack', '#### Deaths', '#### Tester (fill in)']) {
      expect(text).toContain(heading);
    }
    expect(text).toContain('**Run** The Ascendant (Lv 40) · **victory** · wave 10/10 · game time 6:42');
    expect(text).toContain('seed 42');
    expect(text).toContain('ripostes 5 (4 landed, 1 expired)');
    expect(text).toContain('iPhone · iOS 18.6 (UA) · Safari · Home Screen app: yes · landscape-primary · DPR 3');
    expect(text).toContain('| **whole run** | 24000 | 60.0 | 16.7 |');
    expect(text).toContain('| 2:00–3:00 (partial) |');
    expect(text).toContain('| 7 | cleared | 7.8 | 2.4 | 31 | 1 | 3 | 0 (0) |');
    expect(text).toContain('| Husk (husk) | husk.claw | 4 | 41 | 4/4 |');
    expect(text).toContain('| Ash Cultist (ash_cultist) | status.burn | 3 | 6 | n/a (over time) |');
    expect(text).toContain('draw calls p95 38 · max 61');
    expect(text).toContain('1:02 pause (menu) · 1:10 resume');
    expect(text).toContain('Deaths\nNone.');
    expect(text).toContain('Criterion 8: Hollow wave 4 a careful fight?');
    // Every table row has the same number of cells as its header.
    for (const block of text.split('\n\n')) {
      const rows = block.split('\n').filter((l) => l.startsWith('|'));
      if (rows.length < 2) continue;
      const cells = (l: string): number => l.split('|').length;
      for (const r of rows) expect(cells(r)).toBe(cells(rows[0]));
    }
  });

  it('describes a death with its cause and the telegraph verdict', () => {
    const text = formatReport(report({
      status: 'defeat',
      deaths: [
        {
          gameT: 252, wave: 7, loop: 0, attacker: 'Grave Knight', defId: 'grave_knight', elite: true, ability: 'knight.heavy', dot: false,
          damage: 48, lifeBefore: 40, maxLife: 220, telegraph: { telegraphed: true, endedAgo: 0.02, danger: 'heavy' }, dodgeCharges: 0, dodgeMax: 2, flasks: 1,
        },
        {
          gameT: 300, wave: 8, loop: 0, attacker: 'Husk', defId: 'husk', elite: false, ability: 'husk.claw', dot: false,
          damage: 12, lifeBefore: 5, maxLife: 220, telegraph: { telegraphed: false, endedAgo: null, danger: null }, dodgeCharges: 1, dodgeMax: 2, flasks: 0,
        },
      ],
    }));
    expect(text).toContain('1. wave 7 at 4:12 — **Grave Knight** (grave_knight, elite) · knight.heavy · 48.0 damage with 40.0/220 life left · '
      + 'telegraphed: yes (heavy, ended 0.02 s before) · dodge charges 0/2 · flasks 1');
    expect(text).toContain('telegraphed: NO (no telegraph of this attacker ended in the 1.5 s before)');
  });

  it('notes debug start waves and an empty fight', () => {
    const r = report({ waves: [], sources: [] });
    r.meta = { ...r.meta, startWave: 4 };
    const text = formatReport(r);
    expect(text).toContain('debug start wave 4');
    expect(text).toContain('No wave was fought.');
    expect(text).toContain('No damage taken.');
  });
});

describe('soak report and verdicts', () => {
  const windows = (first: number, last: number, late = false, p95Rise = 1): ThermalWindows => ({
    first: { ...win(first), fromSec: 0, toSec: 300 },
    last: { ...win(last, { p95: (1000 / last) * 1.05 * p95Rise }), fromSec: 1500, toSec: 1800 },
    governorDownLate: late,
  });

  it('grades the thermal drift between the first and last windows', () => {
    expect(thermalVerdict(windows(60, 59.8)).level).toBe('STABLE');
    expect(thermalVerdict(windows(60, 60 * (1 - (THERMAL_DRIFT_PCT + 1) / 100))).level).toBe('DRIFT');
    expect(thermalVerdict(windows(60, 60 * (1 - (THERMAL_THROTTLED_PCT + 1) / 100))).level).toBe('THROTTLED');
    expect(thermalVerdict(windows(60, 60, true)).level).toBe('DRIFT');
    expect(thermalVerdict(windows(60, 60, false, 1.5)).level).toBe('DRIFT');
    expect(thermalVerdict(null).level).toBe('TOO SHORT');
    const v = thermalVerdict(windows(60, 54));
    expect(v.fpsDropPct).toBe(10);
    expect(v.text).toContain('fps 60.0 (0:00–5:00) → 54.0 (25:00–30:00), −10.0 %');
  });

  it('checks 60 fps: p50 ≥ 58 fps and ≤ 1 % of frames over 25 ms', () => {
    expect(fpsCheck(win(60)).pass).toBe(true);
    expect(fpsCheck(win(57)).pass).toBe(false);
    expect(fpsCheck(win(60, { long25: 50 })).pass).toBe(false);
    expect(fpsCheck(win(60, { frames: 0 })).pass).toBe(false);
  });

  it('formats a soak with verdict, loops and wave-10 clear times, without the per-wave table', () => {
    const r = report({
      status: 'completed',
      loops: 41, loopsCleared: 39, loopsDied: 2,
      loopSwap: { count: 40, maxMs: 63.4, meanMs: 21.2 },
      thermal: windows(60, 59.9),
      waves: [
        { wave: 10, loop: 0, startT: 3, clearSec: 14, result: 'cleared', damageTaken: 0, flasks: 0, dodges: 1, ripostes: 0, ripostesLanded: 0 },
        { wave: 10, loop: 1, startT: 3, clearSec: 18, result: 'cleared', damageTaken: 0, flasks: 0, dodges: 1, ripostes: 0, ripostesLanded: 0 },
      ],
    });
    r.meta = { ...r.meta, kind: 'soak', startWave: 10, soakPlannedMs: 1_800_000, settings: { ...DEFAULT_SETTINGS, effects: 'medium' } };
    const text = formatReport(r);
    expect(text).toContain('performance soak 30:00 · effects medium');
    expect(text).toContain('41 loops (39 cleared, 2 deaths) · loop swap max 63.4 ms, mean 21.2 ms');
    expect(text).toContain('**Thermal** STABLE');
    expect(text).toContain('**60 fps** PASS');
    expect(text).toContain('**Wave 10 clears** 2 · median 16.0 s · slowest 18.0 s');
    expect(text).toContain('| **whole soak** |');
    expect(text).not.toContain('#### Waves');
    expect(text).toContain('Felt warm after <min>');
    expect(reportTitle(r)).toBe('Soak 30:00 · medium · stable');
  });
});

describe('launch line (criterion 10 evidence)', () => {
  it('says whether the run launched offline from the service-worker cache', () => {
    expect(describeLaunch({ online: false, swControlled: true })).toBe('launch: OFFLINE from the service-worker cache');
    expect(describeLaunch({ online: true, swControlled: true })).toBe('launch: online, service worker controlling');
    expect(describeLaunch({ online: true, swControlled: false })).toBe('launch: online, no service worker');
    expect(describeLaunch({})).toBe('launch n/a');
  });
});

describe('report helpers', () => {
  it('titles runs for the recent-reports list', () => {
    expect(reportTitle(report())).toBe('Ascendant · victory · wave 10/10 · 6:42');
  });

  it('formats clocks', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(61.94)).toBe('1:01');
    expect(clock(61.94, true)).toBe('1:01.9');
    expect(clock(3725)).toBe('1:02:05');
    expect(clock(Number.NaN)).toBe('0:00');
  });

  it('snapshots every setting in one line', () => {
    const line = settingsLine({ ...DEFAULT_SETTINGS, effects: 'medium', frameRateCap: 120, leftHanded: true });
    expect(line).toContain('effects medium');
    expect(line).toContain('120 fps cap');
    expect(line).toContain('left-handed on');
    expect(line).toContain('resolution ≤2×');
  });
});

describe('device description', () => {
  it('reads the iOS version the user agent reports', () => {
    expect(describeOs(IPHONE_UA)).toBe('iOS 18.6 (UA)');
    expect(describeOs('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4_1 like Mac OS X)')).toBe('iOS 17.4.1 (UA)');
    expect(describeOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe('iPadOS (desktop UA)');
    expect(describeOs('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe('Android 15');
    expect(describeOs('Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/140.0')).toBe('Linux');
  });

  it('names the device class and browser', () => {
    expect(describeDevice(IPHONE_UA)).toBe('iPhone');
    expect(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe('iPad');
    expect(describeDevice('Mozilla/5.0 (X11; Linux x86_64)', 'Linux', 0)).toBe('computer');
    expect(describeBrowser(IPHONE_UA)).toBe('Safari');
    expect(describeBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) CriOS/140.0 Mobile Safari/604.1')).toBe('Chrome (iOS)');
    expect(describeBrowser('Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/140.0 Safari/537.36')).toBe('Headless Chrome');
  });
});

describe('between-wave row (iPhone playtest 2026-11-28: "1 flasks" but no wave showed one)', () => {
  it('flasks, dodges and damage outside any wave get their own row', () => {
    const base = report();
    const waves = base.waves.map((w) => ({ ...w }));
    const sum = (k: 'flasks' | 'dodges' | 'damageTaken') => waves.reduce((a, w) => a + w[k], 0);
    const r = { ...base, waves, stats: { ...base.stats, potionsUsed: sum('flasks') + 1, dodges: sum('dodges') + 2, damageTaken: sum('damageTaken') } };
    expect(formatReport(r)).toContain('| between waves | – | – | – | 0 | 1 | 2 | – |');
    expect(formatReport({ ...base, waves, stats: { ...base.stats, potionsUsed: sum('flasks'), dodges: sum('dodges'), damageTaken: sum('damageTaken') } })).not.toContain('between waves');
  });
});
