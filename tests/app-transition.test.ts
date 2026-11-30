/**
 * The transition clock (SPEC §2.5 `LaunchOpts.clock: 'transition'`, §6.1, §9, §10; M2_PLAN §3.8 F "app-transition").
 * DOM-free: the shell's pure SwapTiming (src/app/loop.ts) with the real FixedStepper and FrameStats, plus the run
 * recorder's transition bucket. Game.frame's per-frame decisions are SwapTiming's own (`begin`, `stepDt`, `book`), so the
 * harness below calls exactly what Game calls; only the call sequence is restated here (Game needs a GPU), and a source
 * check pins that Game routes its numbers through `book`.
 *
 *  - After a 'transition' launch the next frame simulates EXACTLY one SIM_DT although its real interval is long (the
 *    synchronous bake): no 0.25 s catch-up burst. A 'reset' / 'keep' launch never forces it.
 *  - The swap frame (its work holds the bake) and the frame after it are tagged: kept out of FrameStats, recorded in the
 *    recorder's transition bucket (count, max), and the first ordinary frame after them is the "frame after fade-in".
 *  - Held frames (SessionHost.suspend: a fade-out, the stairs summary, the gate banner) are no gameplay frames: no
 *    FrameStats, no recorder frame (played time), no transition bucket either.
 *  - "Frame after fade-in": with fades tracked, the first ordinary frame after the fade-in ENDED, not one inside it.
 *  - Game.ts routes a 'transition' launch through SwapTiming and Renderer.markTransitionFrame (the governor window).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { FixedStepper, SwapTiming } from '../src/app/loop';
import { FrameStats } from '../src/app/perf';
import { RunTelemetry } from '../src/app/telemetry/RunTelemetry';
import { SIM_DT } from '../src/sim/step';
import { fs, path, REPO_ROOT } from './helpers/node';

const MAX_FRAME = 0.25;

/** The shell's frame, reduced to its timing (Game.frame + playFrame). */
function shell() {
  const timing = new SwapTiming(SIM_DT, MAX_FRAME);
  const stepper = new FixedStepper(SIM_DT, MAX_FRAME);
  const stats = new FrameStats(600);
  const rec = new RunTelemetry({
    kind: 'expedition', id: 't', tier: 'hollow', seed: 1, build: 'test', startedAt: 0, settings: { ...DEFAULT_SETTINGS },
    device: { userAgent: 't', platform: 't', touchPoints: 0, standalone: false, orientation: 'landscape', dpr: 1, screen: '1x1', viewport: '1x1', cores: 1 } as never,
  }, { now: () => 0 });
  const clock = { hitstop: 0 };
  let lastFrameAt = -1;
  let steps = 0;
  /**
   * One frame at `now` (Game.frame + playFrame): `swap` = the session launches a world with that clock inside this frame;
   * `workMs` = its CPU; `held` = the sim was suspended when the frame began (it does not step).
   */
  const frame = (now: number, swap?: 'reset' | 'keep' | 'transition', workMs = 4, held = false) => {
    const intervalMs = lastFrameAt < 0 ? SIM_DT * 1000 : now - lastFrameAt;
    lastFrameAt = now;
    const t = timing.begin(now);
    const realDt = timing.stepDt(t, intervalMs);
    if (!held) stepper.advance(realDt, clock, true, () => { steps++; });
    const stepped = held ? 0 : stepper.stepsThisFrame;
    if (swap) {
      timing.launched(swap);
      stepper.reset();
      if (swap === 'reset') lastFrameAt = -1;
    }
    const booked = timing.book(t, held, intervalMs, workMs);
    if (booked.kind === 'gameplay') stats.record(intervalMs, workMs, stepped);
    if (booked.kind === 'transition') rec.transitionFrame(booked.transitionMs);
    else if (booked.kind === 'gameplay') rec.frame(intervalMs, 1, 10, workMs);
    return { intervalMs, stepped, tagged: booked.kind === 'transition', kind: booked.kind };
  };
  return { frame, stats, rec, steps: () => steps };
}

describe('SwapTiming: one SIM_DT after a transition (SPEC §2.5)', () => {
  it('a 250 ms bake frame is followed by exactly one fixed step, never a catch-up burst', () => {
    const s = shell();
    let now = 1000;
    for (let i = 0; i < 10; i++) s.frame((now += 16.7));
    const swapFrame = s.frame((now += 16.7), 'transition', 230);   // the bake runs inside this frame
    expect(swapFrame.tagged).toBe(true);
    const next = s.frame((now += 250));
    expect(next.intervalMs).toBeCloseTo(250, 5);
    expect(next.stepped).toBe(1);
    expect(next.tagged).toBe(true);
    const after = s.frame((now += 16.7));
    expect(after.tagged).toBe(false);
    expect(after.stepped).toBeLessThanOrEqual(2);
  });

  it('without the transition clock the same 250 ms frame would replay up to 0.25 s (the burst it prevents)', () => {
    const s = shell();
    let now = 1000;
    for (let i = 0; i < 5; i++) s.frame((now += 16.7));
    s.frame((now += 16.7), 'keep', 230);
    const next = s.frame((now += 250));
    expect(next.stepped).toBeGreaterThan(10);
    expect(next.tagged).toBe(false);
  });

  it('a reset launch restarts the clock (first frame = one SIM_DT) and tags nothing', () => {
    const s = shell();
    let now = 0;
    s.frame((now += 16.7));
    const r = s.frame((now += 16.7), 'reset');
    expect(r.tagged).toBe(false);
    const first = s.frame((now += 400));
    expect(first.intervalMs).toBeCloseTo(SIM_DT * 1000, 5);
    expect(first.stepped).toBe(1);
  });
});

describe('Tagged frames stay out of the frame statistics (SPEC §2.5, §9)', () => {
  it('FrameStats never sees the bake frame or the frame after it; the recorder buckets them and the frame after the fade', () => {
    const s = shell();
    let now = 0;
    for (let i = 0; i < 30; i++) s.frame((now += 16.7));
    const before = s.stats.summary();
    s.frame((now += 16.7), 'transition', 236);
    s.frame((now += 240));
    const mid = s.stats.summary();
    expect(mid.frames).toBe(before.frames);
    expect(mid.intervalMax).toBe(before.intervalMax);
    s.frame((now += 18));
    const rep = s.rec.report();
    expect(rep.transitions).toEqual({ count: 2, maxMs: 240, afterFadeMaxMs: 18 });
    // Long-frame counters of the recorder never saw the 236 / 240 ms frames.
    expect(rep.frames.long50 ?? 0).toBe(0);
  });
});

describe('Held frames: the sim stands still behind a menu or a fade (SPEC §2.5, §9)', () => {
  it('the stairs summary / gate banner frames are neither gameplay nor transition frames', () => {
    const s = shell();
    let now = 0;
    for (let i = 0; i < 20; i++) s.frame((now += 16.7));
    const before = s.stats.summary().frames;
    const playedBefore = s.rec.played;
    // 30 s reading the stairs summary at 60 fps (regression: before the fix they were FrameStats / played time).
    for (let i = 0; i < 1800; i++) expect(s.frame((now += 16.7), undefined, 3, true)).toMatchObject({ kind: 'held', stepped: 0 });
    expect(s.stats.summary().frames).toBe(before);
    expect(s.rec.played).toBe(playedBefore);
    expect(s.rec.report().transitions).toBeUndefined();
    expect(s.steps()).toBe(20);
  });

  it('a swap inside a held fade is still a transition frame (the bake goes to the bucket)', () => {
    const s = shell();
    let now = 0;
    s.frame((now += 16.7));
    expect(s.frame((now += 16.7), undefined, 3, true).kind).toBe('held');
    expect(s.frame((now += 16.7), 'transition', 200, true).kind).toBe('transition');
    expect(s.frame((now += 220)).kind).toBe('transition');
    expect(s.frame((now += 16.7)).kind).toBe('gameplay');
    expect(s.rec.report().transitions).toMatchObject({ count: 2, maxMs: 220 });
  });
});

describe('"Frame after fade-in" (SPEC §9, §10): the first frame once the fade-in has ended', () => {
  it('with fades tracked (an expedition), frames inside the 220 ms fade-in are not it', () => {
    const s = shell();
    s.rec.trackFades();
    let now = 0;
    for (let i = 0; i < 5; i++) s.frame((now += 16.7));
    s.frame((now += 16.7), 'transition', 200);
    s.frame((now += 210));
    s.frame((now += 30));               // inside the fade-in (a hitch the overlay hides): not the frame after it
    s.frame((now += 16.7));
    s.rec.fadeInEnded();                // the session: the fade-in is over
    s.frame((now += 19));
    s.frame((now += 40));
    expect(s.rec.report().transitions).toEqual({ count: 2, maxMs: 210, afterFadeMaxMs: 19 });
  });
});

describe('Game.ts wiring (source check — a grep, not behaviour: Game needs a GPU)', () => {
  it("routes 'transition' launches through SwapTiming, books every frame with SwapTiming.book, keeps held frames out of the governor", () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/app/Game.ts'), 'utf8');
    expect(src).toContain('this.timing.launched(opts.clock)');
    expect(src).toContain('this.renderer.markTransitionFrame()');
    expect(src).toContain('const realDt = this.timing.stepDt(swap, intervalMs);');
    expect(src).toContain('const booked = this.timing.book(swap, held, intervalMs, work);');
    expect(src).toContain("if (booked.kind === 'gameplay') this.stats.record(");
    expect(src).toContain("else if (booked.kind === 'gameplay') t.frame(");
  });
});
