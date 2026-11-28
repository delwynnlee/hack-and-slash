/**
 * Time-sliced job runner for offline synthesis on the main thread.
 *
 * Jobs run in FIFO order in slices of at most `budgetMs` (a job step is a bounded chunk, so a slice
 * overshoots by at most one step), with `gapMs` between slices so baking never monopolises the main
 * thread while the game renders. `flush(key)` finishes a specific job synchronously when a sound is
 * needed before its turn. Clock and deferral are injected, so the scheduler is testable headless.
 */

export interface BakeJob {
  readonly key: string;
  /** Do one bounded chunk of work; return true when the job is complete. */
  step(): boolean;
}

export interface BakeSchedulerOptions {
  /** Maximum milliseconds of work per slice. */
  budgetMs: number;
  /** Delay between slices (ms). */
  gapMs: number;
  now(): number;
  /** Run `fn` after `delayMs` (setTimeout in the browser, manual in tests). */
  defer(fn: () => void, delayMs: number): void;
}

export class BakeScheduler {
  private jobs: BakeJob[] = [];
  private scheduled = false;
  private paused = false;
  /** M2 report v3 (SPEC §9 "Audio"): milliseconds of baking work done so far (slices and flushes). */
  private busy = 0;

  constructor(private readonly opts: BakeSchedulerOptions) {}

  get pending(): number { return this.jobs.length; }

  /** Total milliseconds spent running jobs (background slices plus synchronous flushes). */
  get busyMs(): number { return this.busy; }

  has(key: string): boolean {
    for (const j of this.jobs) if (j.key === key) return true;
    return false;
  }

  enqueue(job: BakeJob): void {
    this.jobs.push(job);
    this.kick();
  }

  /** Complete every queued job for `key` synchronously. Returns true if any job ran. */
  flush(key: string): boolean {
    let ran = false;
    const t0 = this.opts.now();
    for (let i = 0; i < this.jobs.length; ) {
      const job = this.jobs[i];
      if (job.key !== key) { i++; continue; }
      while (!job.step()) { /* finish this job now */ }
      this.jobs.splice(i, 1);
      ran = true;
    }
    if (ran) this.busy += Math.max(0, this.opts.now() - t0);
    return ran;
  }

  /** Complete every queued job synchronously. */
  flushAll(): void {
    if (this.jobs.length === 0) return;
    const t0 = this.opts.now();
    while (this.jobs.length > 0) {
      const job = this.jobs[0];
      while (!job.step()) { /* finish this job now */ }
      this.jobs.shift();
    }
    this.busy += Math.max(0, this.opts.now() - t0);
  }

  pause(): void { this.paused = true; }

  resume(): void {
    this.paused = false;
    this.kick();
  }

  /** Drop every queued job. */
  clear(): void { this.jobs = []; }

  private kick(): void {
    if (this.scheduled || this.paused || this.jobs.length === 0) return;
    this.scheduled = true;
    this.opts.defer(this.slice, this.opts.gapMs);
  }

  /** One slice of work (also callable directly). */
  readonly slice = (): void => {
    this.scheduled = false;
    if (this.paused) return;
    const t0 = this.opts.now();
    let t = t0;
    while (this.jobs.length > 0) {
      const job = this.jobs[0];
      if (job.step()) this.jobs.shift();
      t = this.opts.now();
      if (t - t0 >= this.opts.budgetMs) break;
    }
    this.busy += Math.max(0, t - t0);
    this.kick();
  };
}
