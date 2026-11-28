/**
 * The on-device performance soak as a GameSession (SPEC §2.5; M1 criterion 9). Moved out of Game.ts in M2 W0
 * with NO behaviour change (the smoke soak pass proves it). Owner after W0: stream F.
 *
 * The Ascendant on wave 10, played by the autoplay bot (`intent` returns bot.decide(w) every fixed step), in a
 * loop: a cleared or lost wave restarts with a fresh world SOAK_RESTART_MS after the banner, swapped with
 * `clock: 'keep'` so the swap frame counts in the frame statistics; the 30-min clock is fed from the frame
 * interval (`afterStats`, after the shell recorded the frame); a screen wake lock keeps the display on (re-
 * requested on resume, retried on taps when a URL-started soak had no gesture); pause shows only the pill; the
 * soak report (thermal verdict, 60 fps check) opens at the end. Soaks never touch the lab records.
 */
import { AutoplayBot } from '../autoplay';
import { createLabWorld, randomSeed, RunEndTracker } from '../run';
import { ScreenWakeLock, shortenIntro, SOAK_RESTART_MS, SOAK_WAVE, SoakClock } from '../soak';
import { clock, fpsCheck, thermalVerdict } from '../telemetry/report';
import type { TelemetryReport } from '../telemetry/RunTelemetry';
import type { FxEvent, InputIntent } from '../../sim/types';
import type { World } from '../../sim/world';
import type { ReportView } from '../../ui/UiManager';
import type { RunSummary } from '../../ui/types';
import { RESULTS_DELAY_MS } from './LabSession';
import type { GameSession, SessionEnd, SessionHost } from './types';

/** Soak pill refresh interval (ms). */
const SOAK_HUD_MS = 250;
/** A URL-started soak retries a refused wake lock on at most this many taps. */
export const WAKE_RETRIES = 3;

/** The Ascendant on wave 10 with a short intro (soak loops). */
export function soakWorld(seed: number): World {
  const world = createLabWorld('ascendant', seed, SOAK_WAVE);
  shortenIntro(world.director);
  return world;
}

/** The soak report screen's view (pure; M1 Game.finishSoak). */
export function soakReportView(r: { report: TelemetryReport; title: string; text: string }, status: 'completed' | 'stopped'): ReportView {
  const v = thermalVerdict(r.report.thermal);
  const fps = fpsCheck(r.report.frames);
  const tone = v.level === 'STABLE' ? 'good' : v.level === 'THROTTLED' ? 'bad' : 'warn';
  return {
    eyebrow: `Performance soak · ${status}`,
    title: r.title,
    text: r.text,
    summary: [
      { label: 'Thermal', value: v.text, tone },
      { label: '60 fps', value: fps.text, tone: fps.pass ? 'good' : 'bad' },
      { label: 'Played', value: `${clock(r.report.frames.playedSec)} · ${r.report.loops} loops (${r.report.loopsCleared} cleared, ${r.report.loopsDied} deaths)` },
    ],
  };
}

export class SoakSession implements GameSession {
  readonly kind = 'soak' as const;
  readonly clock: SoakClock;
  readonly bot = new AutoplayBot();
  readonly wake: ScreenWakeLock;
  private worldValue: World;
  private readonly seed: number;
  private host: SessionHost | null = null;
  private readonly runEnd = new RunEndTracker(RESULTS_DELAY_MS);
  /** rAF time at which the next loop starts (-1 = none pending). */
  private restartAt = -1;
  private hudAt = Number.NEGATIVE_INFINITY;
  /** Wake-lock retries made from a tap after a refused request (capped at WAKE_RETRIES). */
  private wakeRetries = 0;
  private ended = false;

  /** @param plannedMs minutes of PLAYED time × 60 000 (`?soakMinutes` already applied by the shell) */
  constructor(plannedMs: number, nav: Navigator | undefined) {
    this.clock = new SoakClock(plannedMs);
    this.wake = new ScreenWakeLock(nav);
    this.seed = randomSeed();
    this.worldValue = soakWorld(this.seed);
  }

  get world(): World { return this.worldValue; }

  start(host: SessionHost): void {
    this.host = host;
    this.wake.onChange = (state) => host.telemetry?.mark('wakeLock', state);
    host.launchWorld(this.worldValue, { clock: 'reset', reason: 'soak' });
    this.runEnd.reset();
    const t = host.beginTelemetry({ kind: 'soak', tier: 'ascendant', seed: this.seed, startWave: SOAK_WAVE, soakPlannedMs: this.clock.plannedMs, debugDrops: false });
    t.mark('wakeLock', this.wake.supported ? 'requested' : 'unsupported');
    this.wake.request();
    host.ui.beginSoak();
  }

  intent(w: World, _sampled: InputIntent): InputIntent {
    return this.bot.decide(w);
  }

  /** Loop end: wave 10 cleared or lost → the next loop starts after the banner (soak loops are never recorded). */
  afterFrame(now: number, _intervalMs: number, _fx: readonly FxEvent[]): 'continue' | 'end' {
    const end = this.runEnd.update(this.worldValue.director, now);
    if (end === 'record') {
      this.host?.telemetry?.endLoop(this.worldValue);
      this.restartAt = now + SOAK_RESTART_MS;
    }
    return 'continue';
  }

  /** Per gameplay frame of a soak, after the frame statistics: clock, pill, next loop (M1 soakFrame). */
  afterStats(now: number, intervalMs: number): 'continue' | 'end' {
    const host = this.host;
    if (!host || this.ended) return 'continue';
    if (this.clock.advance(intervalMs)) {
      this.finish('completed');
      return 'end';
    }
    if (now - this.hudAt >= SOAK_HUD_MS) {
      this.hudAt = now;
      host.ui.soak.update(
        `${clock(this.clock.playedMs / 1000)} / ${clock(this.clock.plannedMs / 1000)}`,
        `${host.stats.fps.toFixed(1)} fps`,
        `loop ${(host.telemetry?.loops ?? 0) + 1}`,
      );
    }
    if (this.restartAt >= 0 && now >= this.restartAt) this.nextLoop(host);
    return 'continue';
  }

  pause(_reason: string): 'menu' | 'pill' {
    this.host?.ui.soak.setPaused(true);
    return 'pill';
  }

  resume(): void {
    this.host?.ui.soak.setPaused(false);
    this.wake.request();
  }

  onHidden(): void {}

  /**
   * A URL-started soak (?soak=1) had no gesture, so its wake lock request was refused: retry inside the soak's
   * next taps (pointerup carries user activation for touch; touchend of the same tap is skipped so one tap is
   * one retry). The shell calls it from its gesture listener while playing.
   */
  retryWakeOnGesture(e?: Event): void {
    if (this.wake.state.startsWith('failed') && this.wakeRetries < WAKE_RETRIES && (e?.type === 'pointerup' || e?.type === 'keydown')) {
      this.wakeRetries++;
      this.host?.telemetry?.mark('wakeLock', `retry ${this.wakeRetries} on tap`);
      this.wake.request();
    }
  }

  /** The soak's own end: Stop on the pill, or the planned time reached. Shows the soak report. */
  finish(status: 'completed' | 'stopped'): void {
    const host = this.host;
    if (!host || this.ended) return;
    this.leave(host);
    host.closeTelemetry(status);
    const r = host.report();
    host.enterResults();
    if (!r) return host.quitToTitle();
    host.ui.endSoak(soakReportView(r, status));
  }

  /** Abandoned from outside (title, a new run or soak): pill away, wake lock off, recorder closed. */
  end(status: SessionEnd): void {
    const host = this.host;
    if (!host || this.ended) return;
    this.leave(host);
    host.closeTelemetry(status === 'rest' ? 'abandoned' : status);
  }

  /** The shell is being destroyed: release the wake lock only (M1 Game.destroy). */
  dispose(): void {
    this.ended = true;
    this.wake.release();
  }

  summary(): RunSummary | null { return null; }

  /** Leave soak mode (M1 endSoakSession): the shell forgets the session, wake lock off, pill hidden. */
  private leave(host: SessionHost): void {
    this.ended = true;
    host.detach(this);
    this.wake.release();
    host.ui.soak.hide();
  }

  /**
   * Wave 10 cleared or lost: a fresh world (new seed) after the banner. The swap runs inside a frame; its cost
   * (world creation included) is timed and the frame clock is kept, so the next frame's interval includes the
   * swap and the soak's frame stats, long-frame counters and clock all see it.
   */
  private nextLoop(host: SessionHost): void {
    const t0 = host.now();
    this.restartAt = -1;
    this.bot.reset();
    const world = soakWorld(randomSeed());
    this.worldValue = world;
    this.runEnd.reset();
    host.launchWorld(world, { clock: 'keep', reason: 'soak loop', startedAt: t0 });
  }
}
