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

  constructor(private readonly opts: BakeSchedulerOptions) {}

  get pending(): number { return this.jobs.length; }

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
    for (let i = 0; i < this.jobs.length; ) {
      const job = this.jobs[i];
      if (job.key !== key) { i++; continue; }
      while (!job.step()) { /* finish this job now */ }
      this.jobs.splice(i, 1);
      ran = true;
    }
    return ran;
  }

  /** Complete every queued job synchronously. */
  flushAll(): void {
    while (this.jobs.length > 0) {
      const job = this.jobs[0];
      while (!job.step()) { /* finish this job now */ }
      this.jobs.shift();
    }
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
    while (this.jobs.length > 0) {
      const job = this.jobs[0];
      if (job.step()) this.jobs.shift();
      if (this.opts.now() - t0 >= this.opts.budgetMs) break;
    }
    this.kick();
  };
}
