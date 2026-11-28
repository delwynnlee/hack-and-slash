/**
 * Run telemetry (src/app/telemetry): histogram percentiles, whole-run and per-bucket frame statistics,
 * long-frame counts, governor / audio timeline, soak thermal windows, per-wave logs, Riposte counts,
 * hits by attack, and death-cause attribution (attacker, attack id, telegraph check, life before the
 * hit, dodge charges) — on synthetic events and on a real simulated run.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { createLabWorld } from '../src/app/run';
import type { DeviceInfo } from '../src/app/telemetry/device';
import { frameHistogram, Histogram } from '../src/app/telemetry/histogram';
import { LONG_FRAME_MS, RunTelemetry, TELEGRAPH_WINDOW_SEC, type RunMeta } from '../src/app/telemetry/RunTelemetry';
import { formatReport } from '../src/app/telemetry/report';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent, type DamageResult, type DamageSpec, type Entity, type FxEvent } from '../src/sim/types';
import type { World } from '../src/sim/world';

const DEVICE: DeviceInfo = {
  userAgent: 'test', platform: '', dpr: 3, screen: '393×852', viewport: '852×393', standalone: true, orientation: 'landscape-primary', cores: 6, touchPoints: 5,
};

function meta(over: Partial<RunMeta> = {}): RunMeta {
  return { kind: 'run', id: 'run-1', tier: 'hollow', seed: 7, build: 'abc1234 · test', startedAt: 1_000_000, settings: DEFAULT_SETTINGS, device: DEVICE, ...over };
}

function telemetry(over: Partial<RunMeta> = {}, opts: { bucketMs?: number } = {}) {
  let now = 1_000_000;
  const t = new RunTelemetry(meta(over), { ...opts, now: () => now });
  return { t, advance: (ms: number) => { now += ms; } };
}

describe('Histogram', () => {
  it('reports nearest-rank percentiles within half a bin, exact min / max', () => {
    const h = frameHistogram();
    for (let i = 0; i < 90; i++) h.add(16.7);
    for (let i = 0; i < 9; i++) h.add(33.4);
    h.add(120);
    expect(h.count).toBe(100);
    expect(Math.abs(h.percentile(0.5) - 16.7)).toBeLessThanOrEqual(0.125);
    expect(Math.abs(h.percentile(0.95) - 33.4)).toBeLessThanOrEqual(0.125);
    expect(h.percentile(0.99)).toBeCloseTo(33.4, 0);
    expect(h.percentile(1)).toBe(120);
    expect(h.max).toBe(120);
    expect(h.min).toBe(16.7);
    expect(h.countAbove(LONG_FRAME_MS)).toBe(10);
  });

  it('puts values past the last bin into overflow and reports the true max', () => {
    const h = new Histogram(1, 10, 10, 50);
    h.add(5);
    h.add(1000);
    expect(h.percentile(0.99)).toBe(1000);
    expect(h.counts[h.bins - 1]).toBe(1);
  });

  it('merges windows by summing counts', () => {
    const a = frameHistogram(), b = frameHistogram();
    for (let i = 0; i < 10; i++) a.add(10);
    for (let i = 0; i < 30; i++) b.add(20);
    a.merge(b);
    expect(a.count).toBe(40);
    expect(a.percentile(0.5)).toBeCloseTo(20, 0);
    expect(a.min).toBe(10);
    expect(a.max).toBe(20);
  });

  it('is empty-safe and ignores non-finite values', () => {
    const h = frameHistogram();
    h.add(Number.NaN);
    h.add(Number.POSITIVE_INFINITY);
    expect(h.count).toBe(0);
    expect(h.percentile(0.5)).toBe(0);
  });
});

describe('RunTelemetry frames', () => {
  it('aggregates the whole run and buckets of played time (thermal drift)', () => {
    const { t } = telemetry();
    // Minute 1 at 60 fps, minute 2 at 30 fps with a few long frames.
    for (let ms = 0; ms < 60_000; ms += 1000 / 60) t.frame(1000 / 60, 0.4, 40);
    for (let ms = 0; ms < 60_000; ms += 1000 / 30) t.frame(1000 / 30, 0.8, 60);
    t.frame(70, 1.5, 80);
    const r = t.report();
    expect(r.buckets.length).toBe(3);
    expect(r.bucketSec).toBe(60);
    const [m1, m2] = r.buckets;
    expect(m1.fps).toBeCloseTo(60, 0);
    expect(m1.long25).toBe(0);
    expect(m2.fps).toBeCloseTo(30, 0);
    expect(m2.long25).toBeGreaterThan(1700);
    expect(m2.simP95).toBeCloseTo(0.8, 1);
    expect(m1.complete && m2.complete).toBe(true);
    expect(r.buckets[2].complete).toBe(false);
    expect(r.frames.frames).toBe(m1.frames + m2.frames + r.buckets[2].frames);
    expect(r.frames.long50).toBe(1);
    expect(r.frames.max).toBe(70);
    expect(r.frames.drawP95).toBe(60);
    expect(r.frames.drawMax).toBe(80);
    expect(r.frames.playedSec).toBeCloseTo(120, 0);
  });

  it('reports draw calls as unavailable when they were never counted', () => {
    const { t } = telemetry();
    t.frame(16.7, 0.3, -1);
    expect(t.report().frames.drawP95).toBeNull();
  });

  it('uses 10 s buckets for soaks of two minutes or less and compares first vs last windows', () => {
    const { t } = telemetry({ kind: 'soak', soakPlannedMs: 60_000, tier: 'ascendant', startWave: 10 });
    expect(t.bucketMs).toBe(10_000);
    t.governor(1, true);
    for (let ms = 0; ms < 30_000; ms += 1000 / 60) t.frame(1000 / 60, 0.4, 40);
    t.governor(0.85, true);
    for (let ms = 0; ms < 30_000; ms += 20) t.frame(20, 0.6, 40);
    const r = t.report();
    expect(r.thermal).not.toBeNull();
    const th = r.thermal!;
    // 6 complete buckets → windows of 3 buckets each.
    expect(th.first.fromSec).toBe(0);
    expect(th.first.toSec).toBe(30);
    expect(th.last.fromSec).toBe(30);
    expect(th.first.fps).toBeCloseTo(60, 0);
    expect(th.last.fps).toBeCloseTo(50, 0);
    expect(th.governorDownLate).toBe(true);
    expect(r.governor).toEqual({ enabled: true, initial: 1, final: 0.85, min: 0.85 });
  });

  it('logs audio-state and governor changes once each, with wall-clock times', () => {
    const { t, advance } = telemetry();
    t.audioState('running');
    t.audioState('running');
    advance(65_000);
    t.audioState('interrupted');
    t.governor(1, true);
    t.governor(1, true);
    t.mark('hidden');
    const r = t.report();
    expect(r.timeline.map((e) => `${e.t} ${e.kind} ${e.detail}`)).toEqual(['0 audio running at start', '65 audio interrupted', '65 hidden ']);
  });
});

// ───────────────────────── synthetic world ─────────────────────────

function fakeEntity(over: Partial<Entity>): Entity {
  return {
    id: 1, kind: 'enemy', team: 'enemy', name: 'Husk', pos: { x: 0, y: 0 }, prevPos: { x: 0, y: 0 }, vel: { x: 0, y: 0 }, push: { x: 0, y: 0 },
    z: 0, facing: 0, radius: 0.4, mass: 1, solid: true, alive: true, removeAt: 0, remove: false, invulnerableUntil: 0, statuses: [], action: null,
    vis: { rig: 'husk', anim: 'idle', animStart: 0, animDur: 1, hitFlash: 0, tint: null, scale: 1, elite: false, equipment: {} },
    xp: 0, data: {}, ...over,
  };
}

function syntheticWorld() {
  const w = createLabWorld('hollow', 1);
  const p = w.player()!;
  const husk = fakeEntity({ id: 901, name: 'Husk', ai: { defId: 'husk', state: 'x', stateT: 0, targetId: null, nextThinkAt: 0, cooldowns: {}, home: { x: 0, y: 0 }, mem: {} } });
  const knight = fakeEntity({ id: 902, name: 'Grave Knight', ai: { defId: 'grave_knight', state: 'x', stateT: 0, targetId: null, nextThinkAt: 0, cooldowns: {}, home: { x: 0, y: 0 }, mem: {} } });
  knight.vis.elite = true;
  return { w, p, husk, knight };
}

const spec = (abilityId: string, tags: DamageSpec['tags'] = ['attack', 'melee']): DamageSpec => ({ base: { physical: 10 }, tags, canCrit: false, stagger: 0, knockback: 0, abilityId });
const result = (total: number, killed = false, overkill = 0): DamageResult => ({
  total, byType: { physical: total }, crit: false, blocked: false, mitigated: 0, killed, staggered: false, overkill, evaded: false,
});

describe('RunTelemetry death attribution', () => {
  it('attributes a killing blow to its attacker, attack, telegraph and the player state', () => {
    const { w, p, knight } = syntheticWorld();
    const { t } = telemetry();
    t.attach(w);
    // The knight's heavy telegraph is seen while it fills, then removed when the blow lands.
    w.time = 10;
    const tg = w.addTelegraph({ ownerId: knight.id, shape: 'cone', pos: { x: 0, y: 0 }, dir: 0, radius: 3, halfAngle: 1, duration: 0.9, team: 'enemy', danger: 'heavy' });
    t.observe(w);
    w.time = 10.9;
    w.removeTelegraph(tg.id);
    p.player!.dodgeCharges = 0;
    p.health!.hp = 0;
    w.events.emit('damageTaken', { target: p, source: knight, spec: spec('knight_heavy'), result: result(48, true, 8) });
    const r = t.report();
    expect(r.deaths).toHaveLength(1);
    const d = r.deaths[0];
    expect(d.attacker).toBe('Grave Knight');
    expect(d.defId).toBe('grave_knight');
    expect(d.elite).toBe(true);
    expect(d.ability).toBe('knight_heavy');
    expect(d.damage).toBe(48);
    expect(d.lifeBefore).toBe(40);
    expect(d.maxLife).toBe(Math.round(p.health!.max));
    expect(d.telegraph).toEqual({ telegraphed: true, endedAgo: 0, danger: 'heavy' });
    expect(d.dodgeCharges).toBe(0);
    expect(d.dodgeMax).toBe(p.player!.dodgeMax);
    expect(d.flasks).toBe(p.player!.potionCharges);
    // The killed event that follows does not add a second death.
    w.events.emit('killed', { target: p, killer: knight, spec: spec('knight_heavy') });
    expect(t.report().deaths).toHaveLength(1);
  });

  it('marks a hit with no telegraph of its attacker in the last 1.5 s as untelegraphed', () => {
    const { w, p, husk, knight } = syntheticWorld();
    const { t } = telemetry();
    t.attach(w);
    w.time = 5;
    const old = w.addTelegraph({ ownerId: husk.id, shape: 'circle', pos: { x: 0, y: 0 }, dir: 0, radius: 1, duration: 0.55, team: 'enemy', danger: 'normal' });
    // Another attacker's telegraph never counts for this one.
    w.addTelegraph({ ownerId: knight.id, shape: 'circle', pos: { x: 0, y: 0 }, dir: 0, radius: 1, duration: 2, team: 'enemy', danger: 'heavy' });
    t.observe(w);
    w.removeTelegraph(old.id);
    w.time = 5.55 + TELEGRAPH_WINDOW_SEC + 0.2;
    w.events.emit('damageTaken', { target: p, source: husk, spec: spec('husk_claw'), result: result(12) });
    w.time = 20;
    const fresh = w.addTelegraph({ ownerId: husk.id, shape: 'circle', pos: { x: 0, y: 0 }, dir: 0, radius: 1, duration: 0.55, team: 'enemy', danger: 'normal' });
    t.observe(w);
    w.time = 20.6;
    w.removeTelegraph(fresh.id);
    w.events.emit('damageTaken', { target: p, source: husk, spec: spec('husk_claw'), result: result(12) });
    const r = t.report();
    expect(r.sources).toHaveLength(1);
    expect(r.sources[0]).toMatchObject({ attacker: 'Husk', defId: 'husk', ability: 'husk_claw', hits: 2, damage: 24, telegraphed: 1, untelegraphable: 0 });
    expect(t.telegraphFor(w, husk.id, 20.6)).toEqual({ telegraphed: true, endedAgo: 0.05, danger: 'normal' });
  });

  it('counts riposte near misses: a telegraphed hit just after a roll began (early) or just before one (late)', () => {
    const { w, p, husk } = syntheticWorld();
    const { t } = telemetry();
    t.attach(w);
    const claw = (at: number): void => {
      w.time = at - 0.55;
      w.addTelegraph({ ownerId: husk.id, shape: 'cone', pos: { x: 0, y: 0 }, dir: 0, radius: 1.4, halfAngle: 0.8, duration: 0.55, team: 'enemy', danger: 'normal' });
      t.observe(w);
      w.time = at;
      w.events.emit('damageTaken', { target: p, source: husk, spec: spec('husk_claw'), result: result(12) });
    };
    // Early: rolled 0.4 s before the claw landed (i-frames 0.27 s had run out).
    w.time = 9.6;
    w.events.emit('dodged', { entity: p });
    claw(10);
    // Late: the roll came 0.2 s after the claw.
    claw(20);
    w.time = 20.2;
    w.events.emit('dodged', { entity: p });
    // Neither: a roll long before, and one long after another claw.
    w.time = 28;
    w.events.emit('dodged', { entity: p });
    claw(30);
    w.time = 31;
    w.events.emit('dodged', { entity: p });
    // An untelegraphed hit (DoT) right after a roll is not a riposte attempt.
    w.time = 31.2;
    w.events.emit('damageTaken', { target: p, source: husk, spec: spec('status.burn', ['dot']), result: result(3) });
    const r = t.report();
    expect(r.nearMisses).toEqual({ early: 1, late: 1 });
    expect(formatReport(r)).toContain('riposte near misses 1 early / 1 late');
  });

  it('records damage-over-time deaths without a telegraph verdict', () => {
    const { w, p, husk } = syntheticWorld();
    const { t } = telemetry();
    t.attach(w);
    p.health!.hp = 0;
    w.events.emit('damageTaken', { target: p, source: husk, spec: spec('status.burn', ['dot']), result: result(3, true, 1) });
    const r = t.report();
    expect(r.deaths[0]).toMatchObject({ ability: 'status.burn', dot: true, telegraph: null, lifeBefore: 2 });
    expect(r.sources[0].untelegraphable).toBe(1);
  });

  it('ignores damage to anything but the player', () => {
    const { w, husk, knight } = syntheticWorld();
    const { t } = telemetry();
    t.attach(w);
    w.events.emit('damageTaken', { target: husk, source: knight, spec: spec('x'), result: result(10, true) });
    expect(t.report().sources).toHaveLength(0);
    expect(t.report().deaths).toHaveLength(0);
  });

  it('counts the player\'s perfect dodges and landed ripostes per wave', () => {
    const { w } = syntheticWorld();
    const { t } = telemetry();
    t.attach(w);
    w.director.phase = 'fighting';
    w.director.wave = 1;
    t.observe(w);
    const pid = w.playerId;
    const rip = (phase: 'ready' | 'spent' | 'expired', entityId = pid): FxEvent => ({ type: 'riposte', entityId, phase, pos: { x: 0, y: 0 } });
    t.handleFx([rip('ready'), rip('spent'), rip('ready'), rip('expired'), rip('ready', 999)], pid);
    w.director.phase = 'intermission';
    t.observe(w);
    const r = t.report();
    expect(r.ripostes).toEqual({ ready: 2, landed: 1, expired: 1 });
    expect(r.waves[0]).toMatchObject({ wave: 1, result: 'cleared', ripostes: 2, ripostesLanded: 1 });
  });
});

// ───────────────────────── real simulated runs ─────────────────────────

function nearestEnemy(w: World, p: Entity): Entity | null {
  let best: Entity | null = null, bd = Infinity;
  for (const e of w.entities) {
    if (e.kind !== 'enemy' || !e.alive || e.remove) continue;
    const d = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

/** Step `w` frame by frame (4 steps per observe, like a slow device), feeding the telemetry. */
function play(w: World, t: RunTelemetry, seconds: number, bot: boolean, until: (w: World) => boolean): void {
  const frames = Math.round(seconds / (SIM_DT * 4));
  for (let f = 0; f < frames && !until(w); f++) {
    for (let s = 0; s < 4; s++) {
      const intent = emptyIntent();
      const p = w.player();
      if (bot && p?.alive) {
        const e = nearestEnemy(w, p);
        if (e) {
          const dx = e.pos.x - p.pos.x, dy = e.pos.y - p.pos.y, d = Math.hypot(dx, dy);
          if (d > 1.6) intent.move = { x: dx / d, y: dy / d };
          intent.attackHeld = d < 3;
        }
      }
      stepWorld(w, intent, SIM_DT);
      w.hitstop = 0;
    }
    t.handleFx(w.drainFx(), w.playerId);
    t.observe(w);
    t.frame(SIM_DT * 4000, 0.5, 30);
  }
}

describe('RunTelemetry on a simulated run', () => {
  it('logs cleared waves with clear time, damage taken and dodges (Ascendant bot)', () => {
    const w = createLabWorld('ascendant', 12345);
    const { t } = telemetry({ tier: 'ascendant', seed: 12345 });
    t.attach(w);
    play(w, t, 60, true, (x) => x.director.wave >= 3);
    const r = t.report();
    const cleared = r.waves.filter((x) => x.result === 'cleared');
    expect(cleared.length).toBeGreaterThanOrEqual(2);
    expect(cleared[0].wave).toBe(1);
    for (const c of cleared) {
      expect(c.clearSec).toBeGreaterThan(0);
      expect(c.clearSec).toBeLessThan(40);
      // The chase tail (from ≤ 3 foes left to the clear) is part of the clear time.
      expect(c.tailSec).not.toBeNull();
      expect(c.tailSec!).toBeGreaterThanOrEqual(0);
      expect(c.tailSec!).toBeLessThanOrEqual(c.clearSec! + 1e-9);
    }
    expect(r.stats.kills).toBeGreaterThan(0);
    expect(r.wavesReached).toBeGreaterThanOrEqual(3);
  });

  it('attributes the death of an idle Hollow Revenant to a real attacker and attack', () => {
    const w = createLabWorld('hollow', 777);
    const { t } = telemetry({ seed: 777 });
    t.attach(w);
    play(w, t, 150, false, (x) => x.director.phase === 'defeat');
    expect(w.director.phase).toBe('defeat');
    t.endLoop(w);
    t.finish('defeat');
    const r = t.report();
    expect(r.status).toBe('defeat');
    expect(r.deaths).toHaveLength(1);
    const d = r.deaths[0];
    expect(d.defId).toMatch(/^[a-z_]+$/);
    expect(d.ability).toBeTruthy();
    expect(d.lifeBefore).toBeGreaterThan(0);
    expect(d.lifeBefore).toBeLessThanOrEqual(d.damage + 1e-9);
    expect(d.wave).toBeGreaterThanOrEqual(1);
    // Every damaging melee attack of ≥ 10 has a telegraph (criterion 3), so the killer's hits show up as telegraphed.
    if (!d.dot && d.damage >= 10 && d.telegraph) expect(d.telegraph.telegraphed).toBe(true);
    const total = r.sources.reduce((n, s) => n + s.damage, 0);
    expect(total).toBeCloseTo(r.stats.damageTaken, -1);
    expect(r.waves[r.waves.length - 1].result).toBe('died');
  });

  it('keeps soak loops apart: stats carry over, loop counts and wave logs per loop', () => {
    const { t } = telemetry({ kind: 'soak', tier: 'ascendant', startWave: 10, soakPlannedMs: 600_000 });
    const w1 = createLabWorld('ascendant', 1, 10);
    t.attach(w1);
    play(w1, t, 25, true, (x) => x.director.phase === 'victory' || x.director.phase === 'defeat');
    t.endLoop(w1);
    const kills1 = w1.player()!.player!.stats.kills;
    const w2 = createLabWorld('ascendant', 2, 10);
    t.attach(w2);
    play(w2, t, 8, true, () => false);
    const r = t.report();
    expect(r.loops).toBe(2);
    expect(r.stats.kills).toBe(kills1 + w2.player()!.player!.stats.kills);
    expect(r.waves.every((x) => x.wave === 10)).toBe(true);
    expect(r.waves[0].loop).toBe(0);
    expect(r.timeline.some((e) => e.kind === 'loop' && e.detail === 'loop 2')).toBe(true);
    expect(r.loopSwap).toBeUndefined();
  });

  it('records the cost of each soak loop world swap (timeline + report summary; QA round 2)', () => {
    const { t } = telemetry({ kind: 'soak', tier: 'ascendant', startWave: 10, soakPlannedMs: 600_000 });
    const w1 = createLabWorld('ascendant', 1, 10);
    t.attach(w1);
    t.endLoop(w1);
    const w2 = createLabWorld('ascendant', 2, 10);
    t.attach(w2, 41.6);
    t.endLoop(w2);
    t.attach(createLabWorld('ascendant', 3, 10), 12.4);
    const r = t.report();
    expect(r.loops).toBe(3);
    expect(r.timeline.filter((e) => e.kind === 'loop').map((e) => e.detail)).toEqual(['loop 2 · swap 42 ms', 'loop 3 · swap 12 ms']);
    expect(r.loopSwap).toEqual({ count: 2, maxMs: 41.6, meanMs: 27 });
  });
});

describe('frame histogram layout', () => {
  it('resolves slow frames up to a second (headless / stalls) within 5 ms', () => {
    const h = frameHistogram();
    for (let i = 0; i < 10; i++) h.add(416.6);
    expect(Math.abs(h.percentile(0.5) - 416.6)).toBeLessThanOrEqual(5);
    h.add(2500);
    expect(h.percentile(1)).toBe(2500);
  });
});

describe('device findings (iPhone playtests 2026-11-28)', () => {
  it('fps is frames ÷ played time, not 1000 / p50 (Safari reports whole milliseconds)', () => {
    const { t } = telemetry();
    // 60 fps as Safari timestamps it: 16, 17, 17, 16, 17, 17 … (mean 16.67 ms).
    for (let i = 0; i < 3600; i++) t.frame(i % 3 === 0 ? 16 : 17, 0.5, 12, 4);
    const r = t.report();
    expect(r.frames.p50).toBeCloseTo(17, 0);
    expect(r.frames.fps).toBeCloseTo(60, 0); // was 58.8 under 1000 / p50
    expect(r.frames.fps).toBeGreaterThanOrEqual(59.5);
  });

  it('records the shell CPU time per frame (p95 and max) per window', () => {
    const { t } = telemetry();
    for (let i = 0; i < 100; i++) t.frame(16.7, 0.5, 12, i < 90 ? 3 : 9);
    const r = t.report();
    expect(r.frames.cpuP95).toBeCloseTo(9, 0);
    expect(r.frames.cpuMax).toBeCloseTo(9, 1);
    expect(r.buckets[0].cpuP95).toBeCloseTo(9, 0);
    expect(formatReport(r)).toContain('| cpu p95 ms |');
  });

  it('logs every frame ≥ 100 ms as a hitch on the timeline, with its CPU time', () => {
    const { t, advance } = telemetry();
    t.frame(16.7, 0.5, 12, 3);
    advance(5000);
    t.frame(308, 0.5, 12, 41);
    t.frame(99, 0.5, 12, 3);
    const hitches = t.report().timeline.filter((e) => e.kind === 'hitch');
    expect(hitches).toEqual([{ t: 5, kind: 'hitch', detail: '308 ms, cpu 41 ms' }]);
  });

  it('counts display callbacks: 120 per second means a 120 Hz display behind the 60 fps cap', () => {
    const { t } = telemetry();
    for (let i = 0; i < 600; i++) {
      t.rafCall();
      t.rafCall();
      t.frame(16.67, 0.5, 12, 3);
    }
    const r = t.report();
    expect(r.frames.rafPerSec).toBeCloseTo(120, 0);
    expect(formatReport(r)).toContain('120 Hz display');
  });

  it('a governor undo is named on the timeline', () => {
    const { t } = telemetry();
    t.governor(1, true);
    t.governor(0.85, true);
    t.governor(1, true, true);
    const g = t.report().timeline.filter((e) => e.kind === 'governor').map((e) => e.detail);
    expect(g).toEqual(['×1.00 → ×0.85', '×0.85 → ×1.00, undo: lower resolution did not reduce stutter']);
  });
});
