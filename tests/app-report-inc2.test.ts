/**
 * Report v3 after the Inc 2 merge (SPEC §9, §6.1; stream F × D × E):
 *  - the bake probe report describes D's real Inc 2 probe (the sparse bake of a 13-room floor, a door tour with its
 *    streamed chunks and door-crossing bursts), never the Inc 1 "extrapolated … (estimate)", and prints its §6.1 gate;
 *  - a floor-view expedition's Render section reads D's BakeStats `stream` and `burst` ("doors max frame") summed over
 *    every floor world's bake (D restarts them at each entry bake; the session samples them before each launch);
 *  - E's Forge salvage decision ({ kind 'forge', action 'salvage', otherUid null }, one per Rare+ item salvaged) counts in
 *    the C7 line, also when it arrives in the Chapel after the expedition's recorder closed.
 * D's probe runs for real in node on a stub Pixi renderer (its outer zone's canvas painting is replaced, as D's tests do).
 */
import { Texture, TextureSource, type Renderer as PixiRenderer } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { createProfileService } from '../src/app/profile/ProfileService';
import { ExpeditionSession, RISE_DELAY_MS } from '../src/app/session/ExpeditionSession';
import type { SessionHost, TelemetryMeta } from '../src/app/session/types';
import { FLOOR_GATE_NOT_MEASURED, floorViewLine, formatReport, probeLine, probeReportText } from '../src/app/telemetry/report';
import { RunTelemetry } from '../src/app/telemetry/RunTelemetry';
import { MemoryStorage } from '../src/persist/storage';
import type { TextureBank } from '../src/render/paint/bank';
import { runChamberProbe } from '../src/render/probe/bakeProbe';
import type { BakeStats } from '../src/render/Renderer';
import { killEntity } from '../src/sim/combat';
import { generateFloor } from '../src/sim/dungeon/generate';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import { salvageDecisions } from '../src/ui/expedition/forge';
import { sampleItems } from './fixtures/items/sample';
import { fs, path, REPO_ROOT } from './helpers/node';

vi.mock('../src/render/map/outerZone', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/render/map/outerZone')>();
  const { Container: C } = await import('pixi.js');
  return { ...m, buildOuterZone: () => ({ container: new C(), bounds: { x0: 0, y0: 0, x1: 0, y1: 0 }, destroy: (): void => {} }) };
});

function stubBank(): TextureBank {
  const cache = new Map<string, Texture>();
  const tex = (k: string): Texture => {
    let t = cache.get(k);
    if (!t) { t = new Texture({ source: new TextureSource({ width: 64, height: 64 }) }); t.label = k; cache.set(k, t); }
    return t;
  };
  return { tex, entry: () => null } as unknown as TextureBank;
}

describe('the bake probe report describes D\'s real sparse-floor probe', () => {
  it('no "extrapolated … (estimate)"; D\'s three sparse rows and the SPEC §6.1 floor gate are printed', async () => {
    const clock = { t: 0 };
    const pr = { render: (): void => { clock.t += 1; } } as unknown as PixiRenderer;
    const p = await runChamberProbe(pr, stubBank(), { runs: 1, chunks: 1, resolutions: [1.5], yieldFrame: async () => {}, now: () => clock.t, layout: generateFloor(7, 1, 1) });
    expect(p.floorGate?.source).toBe('sparse');
    const text = probeReportText(p, 'abc1234', 1_700_000_000_000);
    expect(text).not.toMatch(/extrapolat|estimate/i);
    expect(text).toContain('Sparse-floor probe (Inc 2): the real sparse bake of a 13-room floor');
    for (const row of ['sparse floor entry bake (', 'sparse floor streamed chunk x', 'sparse floor door burst x']) {
      const r = p.rows.find((x) => x.label.startsWith(row))!;
      expect(r, row).toBeDefined();
      expect(text).toContain(`| ${r.label} |`);
    }
    expect(text).toMatch(/door crossings, \d+ live max\)/);
    const g = p.floorGate!;
    // QA Q14: the probe checks 4 of SPEC §6.1's thresholds; the verdict is labelled as its part and names the other three.
    const gate = `SPEC §6.1 floor gate, probe part (entry / chunk / RT / live; sparse): ${g.pass ? 'PASS' : 'FAIL'} · entry ${g.entryMs.toFixed(1)} ms (${g.entryChunks} chunks)`;
    const unmeasured = 'frame p95, draw calls p95, door frames: from a preview session (not measured here)';
    expect(text).toContain(gate);
    expect(text).toContain(unmeasured);
    expect(probeLine(p)).toContain(gate);
    expect(probeLine(p)).toContain(unmeasured);
    // Never the bare verdict that read as the whole device gate.
    expect(text).not.toMatch(/floor gate \(sparse\) (PASS|FAIL)/);
    expect(probeLine(p)).not.toMatch(/floor gate \(sparse\) (PASS|FAIL)/);
    // A probe without a gate (an Inc 1 result kept in a report) prints none.
    expect(probeLine({ ...p, floorGate: null })).not.toContain('floor gate');
  }, 60_000);

  it('the preview page\'s probe HUD uses the same probe-part wording (source pin: render/preview/main.ts runs only in a browser)', () => {
    // QA Q14 asked for the same wording in render/preview/main.ts. Its HUD is built in a browser-only entry point, so
    // this pins its source text (render may not import app/telemetry, hence the duplicated string).
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/render/preview/main.ts'), 'utf8');
    expect(src).toContain('SPEC §6.1 floor gate, probe part (entry / chunk / RT / live; ${g.source}): ');
    expect(src).toContain(FLOOR_GATE_NOT_MEASURED);
    expect(src).not.toMatch(/`\\nfloor gate \(\$\{g\.source\}\)/);
  });
});

// ───────────── an expedition's report ─────────────

/** A floor-view bake as D reports it (BakeStats' Inc 2 fields; the rest as a chamber's). */
function floorBake(key: string, entryBakeMs: number): BakeStats {
  return {
    bakes: 1, lastMs: entryBakeMs, maxMs: entryBakeMs, recentMs: [entryBakeMs], residentRtMB: 18, chunks: { full: 0, far: 0 }, lruDrops: 0, drawCalls: 20,
    key, presentation: 'floor', lastCached: false, residentFloors: 1, stream: { chunks: 0, lastMs: 0, maxMs: 0 },
    burst: { frames: 0, chunks: 0, maxChunks: 0, maxMs: 0 }, entryBakeMs, liveChunks: 9,
  };
}

function reportHost(presentation: 'floor' | 'chamber' = 'floor') {
  let telemetry: RunTelemetry | null = null;
  const h = { clock: 0, suspended: false, bake: floorBake('none', 0), bakes: 0 };
  const host: SessionHost = {
    // Game.launchWorld bakes the new world synchronously (Renderer.setWorld): D restarts its floor counters there. The
    // first floor world's entry bake takes 180 ms, the later ones 150 + n.
    launchWorld: (w) => {
      h.bakes++;
      h.bake = { ...floorBake(`floor-${h.bakes}`, h.bakes === 1 ? 180 : 150 + h.bakes), presentation };
      if (telemetry) telemetry.attach(w, 3);
      return 3;
    },
    beginTelemetry: (m: TelemetryMeta) => {
      telemetry = new RunTelemetry({
        kind: m.kind, id: 'x', tier: m.tier, seed: m.seed, build: 'test', startedAt: 0, settings: { ...DEFAULT_SETTINGS },
        device: { userAgent: 'test', platform: 'test', touchPoints: 0, standalone: false, orientation: 'landscape', dpr: 1, screen: '1x1', viewport: '1x1', cores: 1 } as never,
      }, { now: () => 0 });
      return telemetry;
    },
    closeTelemetry: (s) => { if (telemetry && !telemetry.finished) telemetry.finish(s); },
    get telemetry() { return telemetry; }, report: () => null, enterResults: () => undefined, quitToTitle: () => undefined, detach: () => undefined,
    ui: { showResults: () => undefined, showStairsSummary: () => undefined } as never,
    renderer: { bakeStats: () => h.bake } as never,
    audio: { bakeBusyMs: 0, pendingBakes: 0, play: () => undefined } as never, stats: {} as never, features: { enabled: () => true }, profile: null,
    now: () => h.clock, fade: () => undefined, suspend: () => { h.suspended = true; }, unsuspend: () => { h.suspended = false; },
  };
  return { h, host, recorder: () => telemetry as RunTelemetry };
}

function frame(s: ExpeditionSession, h: { clock: number; suspended: boolean }, ms = 16): void {
  h.clock += ms;
  if (!h.suspended) stepWorld(s.world, emptyIntent(), SIM_DT);
  const fx = s.world.drainFx();
  s.recorder?.handleFx(fx, s.world.playerId);
  s.recorder?.observe(s.world);
  s.afterFrame(h.clock, ms, fx);
}

function profile() {
  const p = createProfileService({ mode: 'normal', storage: new MemoryStorage(), now: () => 0, clock: () => 0, seed: () => 21 });
  p.load();
  return p;
}

describe('report v3 Render: the floor view\'s stream and door bursts ("doors max frame") over every floor bake', () => {
  it('the first floor world\'s counters survive the rise\'s rebake (D restarts them); the line reads both bakes', () => {
    const { h, host, recorder } = reportHost();
    const s = new ExpeditionSession({ profile: profile(), settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new', descent: 1 }, presentation: 'floor', runSeed: 7, debugDrops: false });
    s.start(host);
    // The floor world on screen streams 5 chunks (max 2.5 ms) and bursts twice at doors (worst 7.25 ms, 4 chunks).
    h.bake = { ...h.bake, stream: { chunks: 5, lastMs: 1, maxMs: 2.5 }, burst: { frames: 2, chunks: 6, maxChunks: 4, maxMs: 7.25 } };
    frame(s, h);
    // A death: the rise rebuilds the floor world (a new bake; D's counters restart at 0).
    killEntity(s.world, s.world.player()!, null, null);
    frame(s, h);
    h.clock += RISE_DELAY_MS;
    for (let i = 0; i < 60 && s.transitions === 0; i++) frame(s, h);
    expect(s.transitions).toBe(1);
    expect(h.bake.stream.chunks).toBe(0);
    h.bake = { ...h.bake, stream: { chunks: 2, lastMs: 3.5, maxMs: 3.5 }, burst: { frames: 1, chunks: 3, maxChunks: 3, maxMs: 5 } };
    const r = recorder().report();
    expect(r.m2!.render!.floor).toEqual({ bakes: 2, entryMaxMs: 180, stream: { chunks: 7, maxMs: 3.5 }, burst: { frames: 3, chunks: 9, maxChunks: 4, maxMs: 7.3 } });
    const text = formatReport(r);
    expect(text).toContain('Floor view    entry bake max 180 ms (2 floor bakes) · stream 7 chunks (max 3.5 ms) · doors max frame 7.3 ms chunk work (3 burst frames, 9 chunks, worst 4 on one frame)');
  });

  it('a chamber expedition prints no floor-view line', () => {
    const { h, host, recorder } = reportHost('chamber');
    const s = new ExpeditionSession({ profile: profile(), settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new', descent: 1 }, presentation: 'chamber', runSeed: 7, debugDrops: false });
    s.start(host);
    frame(s, h);
    const r = recorder().report();
    expect(r.m2!.render!.floor).toBeNull();
    expect(formatReport(r)).not.toContain('Floor view');
    expect(floorViewLine({ bakes: 1, entryMaxMs: 99.6, stream: { chunks: 1, maxMs: 1 }, burst: { frames: 1, chunks: 2, maxChunks: 2, maxMs: 3 } }))
      .toBe('Floor view    entry bake max 100 ms (1 floor bake) · stream 1 chunks (max 1.0 ms) · doors max frame 3.0 ms chunk work (1 burst frame, 2 chunks, worst 2 on one frame)');
  });
});

describe('report v3 Saves: the run document\'s size comes from C (ProfileSaveStats.runChars)', () => {
  it('an expedition on C\'s real service prints "run <n> K", never "run n/a", once the first checkpoint is written', () => {
    const { h, host, recorder } = reportHost('chamber');
    const p = profile();
    const s = new ExpeditionSession({ profile: p, settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new', descent: 1 }, presentation: 'chamber', runSeed: 7, debugDrops: false });
    s.start(host);
    for (let i = 0; i < 8; i++) frame(s, h);
    expect(p.saveStats().runChars).toBeGreaterThan(1000);
    const text = formatReport(recorder().report());
    expect(text).toMatch(/· run \d+\.\d K ·/);
    expect(text).not.toContain('run n/a');
  });
});

describe('report v3 C7: E\'s Forge salvage decision counts (otherUid null), also from the Chapel after the expedition', () => {
  it('one decision per Rare+ item salvaged reaches "floors with a decision" and the Decisions line', () => {
    const { h, host, recorder } = reportHost();
    const p = profile();
    const s = new ExpeditionSession({ profile: p, settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new', descent: 1 }, presentation: 'chamber', runSeed: 7, debugDrops: false });
    s.start(host);
    for (let i = 0; i < 30; i++) frame(s, h);
    const rare = { ...sampleItems().find((i) => i.rarity === 'rare')!, uid: 'forge-rare' };
    const magic = { ...sampleItems().find((i) => i.rarity === 'magic')!, uid: 'forge-magic' };
    expect(p.lootSink().tryTakeItem(rare)).toBe(true);
    expect(p.lootSink().tryTakeItem(magic)).toBe(true);
    const ds = salvageDecisions(p.view(), [rare.uid, magic.uid], p.playSec());
    expect(ds).toHaveLength(1);
    expect(ds[0]).toMatchObject({ kind: 'forge', action: 'salvage', otherUid: null });
    // Game.onUiMetric feeds the recorder's collector (during play: the inventory; after Rest: the Chapel's Forge).
    for (const d of ds) s.report!.uiMetric({ kind: 'decision', decision: d });
    let text = formatReport(recorder().report());
    expect(text).toContain('C7  floors with a decision 1/1 (floor 1: 1) · decisions 1');
    expect(text).toContain(`Decisions: `);
    expect(text).toContain(ds[0].text);
    // The expedition ends (the recorder closes); a Forge salvage in the Chapel afterwards still counts on the last floor.
    s.end('rest');
    expect(recorder().finished).toBe(true);
    const later = salvageDecisions({ ...p.view(), bag: [rare] } as never, [rare.uid], p.playSec() + 30);
    s.report!.uiMetric({ kind: 'decision', decision: later[0] });
    text = formatReport(recorder().report());
    expect(text).toContain('C7  floors with a decision 1/1 (floor 1: 2) · decisions 2');
  });
});
