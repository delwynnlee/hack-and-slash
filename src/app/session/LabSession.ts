/**
 * The M1 combat laboratory run as a GameSession (SPEC §2.5). Moved out of Game.ts in M2 W0 with NO behaviour
 * change (lab golden hashes, every M1 smoke pass). Owner after W0: stream F.
 *
 *  - start: a fresh lab world for the tier (optional `?startWave=N`), fresh timing, a 'run' recorder.
 *  - afterFrame: RunEndTracker — the run is recorded on the very first frame it is over (telemetry closed with
 *    victory / defeat, lab records updated unless it was a `?startWave` debug run), and the results screen
 *    follows RESULTS_DELAY_MS later; then the session ends ('end').
 *  - pause shows the pause menu; resume / onHidden have nothing of their own; end(status) closes the recorder.
 */
import { recordRun } from '../../persist/records';
import type { FxEvent, PowerTierId } from '../../sim/types';
import type { World } from '../../sim/world';
import type { RunSummary } from '../../ui/types';
import { createLabWorld, randomSeed, RunEndTracker, runRecord, runSummary } from '../run';
import type { RunTelemetry } from '../telemetry/RunTelemetry';
import type { GameSession, SessionEnd, SessionHost } from './types';

/** Delay between the victory / defeat banner and the results screen (ms). */
export const RESULTS_DELAY_MS = 1750;

export interface LabSessionOptions {
  tier: PowerTierId;
  /** Default: a fresh random seed. */
  seed?: number;
  /** `?startWave=N` debug runs (not recorded). */
  startWave?: number;
}

export class LabSession implements GameSession {
  readonly kind = 'lab' as const;
  readonly world: World;
  readonly tier: PowerTierId;
  readonly seed: number;
  readonly startWave: number | undefined;
  private host: SessionHost | null = null;
  private telemetry: RunTelemetry | null = null;
  private readonly runEnd = new RunEndTracker(RESULTS_DELAY_MS);
  private newRecord = false;
  private ended = false;

  constructor(opts: LabSessionOptions) {
    this.tier = opts.tier;
    this.seed = opts.seed ?? randomSeed();
    this.startWave = opts.startWave;
    this.world = createLabWorld(this.tier, this.seed, this.startWave);
  }

  start(host: SessionHost): void {
    this.host = host;
    host.launchWorld(this.world, { clock: 'reset', reason: 'lab run' });
    this.runEnd.reset();
    this.newRecord = false;
    this.telemetry = host.beginTelemetry({
      kind: 'run', tier: this.tier, seed: this.seed, debugDrops: false,
      ...(this.startWave !== undefined ? { startWave: this.startWave } : {}),
    });
  }

  /** The lab has no `intent` hook: it plays the shell's sampled intent. */
  afterFrame(now: number, _intervalMs: number, _fx: readonly FxEvent[]): 'continue' | 'end' {
    const host = this.host;
    if (!host || this.ended) return 'continue';
    const end = this.runEnd.update(this.world.director, now);
    if (end === 'record') this.recordFinishedRun(host);
    else if (end === 'results') {
      this.ended = true;
      host.ui.showResults(runSummary(this.world, this.tier, this.newRecord));
      host.enterResults();
      return 'end';
    }
    return 'continue';
  }

  pause(_reason: string): 'menu' | 'pill' { return 'menu'; }
  resume(): void {}
  onHidden(): void {}

  end(status: SessionEnd): void {
    if (this.ended) return;
    this.ended = true;
    const host = this.host;
    if (!host) return;
    host.detach(this);
    host.closeTelemetry(status === 'rest' ? 'abandoned' : status);
  }

  summary(): RunSummary | null {
    return runSummary(this.world, this.tier, this.newRecord);
  }

  /** The run just ended: persist it at once (the results screen follows after the banner). */
  private recordFinishedRun(host: SessionHost): void {
    const t = this.telemetry;
    const world = this.world;
    if (t && !t.finished) {
      t.observe(world);
      host.closeTelemetry(world.director.phase === 'victory' ? 'victory' : 'defeat');
    }
    if (this.startWave !== undefined) return; // debug runs that skipped waves are not records
    const update = recordRun(runRecord(world, this.tier));
    this.newRecord = update.newRecord;
    host.ui.setRecords(update.records);
  }
}
