/**
 * The transition clock (SPEC §2.5 `LaunchOpts.clock: 'transition'`, §6.1, §9, §10; M2_PLAN §3.8 F "app-transition").
 * DOM-free: the shell's pure SwapTiming (src/app/loop.ts) with the real FixedStepper and FrameStats, driven frame by
 * frame the way Game.frame drives them, plus the run recorder's transition bucket.
 *
 *  - After a 'transition' launch the next frame simulates EXACTLY one SIM_DT although its real interval is long (the
 *    synchronous bake): no 0.25 s catch-up burst. A 'reset' / 'keep' launch never forces it.
 *  - The swap frame (its work holds the bake) and the frame after it are tagged: kept out of FrameStats, recorded in the
 *    recorder's transition bucket (count, max), and the first ordinary frame after them is the "frame after fade-in".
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
  /** One frame at `now`; `swap` = the session launches a world with that clock inside this frame; `workMs` = its CPU. */
  const frame = (now: number, swap?: 'reset' | 'keep' | 'transition', workMs = 4) => {
    const intervalMs = lastFrameAt < 0 ? SIM_DT * 1000 : now - lastFrameAt;
    lastFrameAt = now;
    const t = timing.begin(now);
    const realDt = t.transition ? SIM_DT : Math.min(MAX_FRAME, Math.max(0, intervalMs / 1000));
    stepper.advance(realDt, clock, true, () => { steps++; });
    const stepped = stepper.stepsThisFrame;
    if (swap) {
      timing.launched(swap);
      stepper.reset();
      if (swap === 'reset') lastFrameAt = -1;
    }
    const tagged = t.transition || timing.swapFrame;
    if (!tagged) stats.record(intervalMs, workMs, stepped);
    if (tagged) rec.transitionFrame(Math.max(intervalMs, timing.swapFrame ? workMs : 0));
    else rec.frame(intervalMs, 1, 10, workMs);
    return { intervalMs, stepped, tagged };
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

describe('Game.ts wiring (source check; Game needs a GPU)', () => {
  it("routes 'transition' launches through SwapTiming and the renderer's governor flag", () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/app/Game.ts'), 'utf8');
    expect(src).toContain('this.timing.launched(opts.clock)');
    expect(src).toContain('this.renderer.markTransitionFrame()');
    expect(src).toContain('const tagged = swap.transition || this.timing.swapFrame;');
    expect(src).toContain('if (!tagged) this.stats.record(');
  });
});
