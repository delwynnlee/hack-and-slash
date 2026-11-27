/**
 * On-device performance soak (M1 criterion 9): The Ascendant on wave 10 played by the autoplay bot
 * in a loop (a cleared or lost wave restarts with a fresh world), for 5, 15 or 30 minutes of PLAYED
 * time at the current effects setting. Reachable from the installed Home-Screen app through
 * Settings → Device tests (no URL needed); `?soak=1` auto-starts one at boot and `?soakMinutes=N`
 * overrides the length (automated tests use 0.5).
 *
 * Soak runs are never written to the lab records. The shell (Game.ts) owns the loop; this module
 * holds the pure parts (query parsing, the session clock) and the screen wake lock.
 */

export const SOAK_DURATIONS_MIN: readonly number[] = [5, 15, 30];
export const SOAK_WAVE = 10;
/** Seconds between a soak loop ending (victory / defeat banner) and the next one starting. */
export const SOAK_RESTART_MS = 1200;
/**
 * Intro countdown of a soak loop (s; the lab's is 3 s). The bot clears wave 10 in ~10 s, so a short
 * intro keeps ≈ 80 % of the soak in combat, the load criterion 9 is about.
 */
export const SOAK_INTRO_SEC = 0.8;

/** Shorten a fresh lab world's intro countdown for a soak loop. */
export function shortenIntro(director: { phase: string; countdown: number }): void {
  if (director.phase === 'intro') director.countdown = Math.min(director.countdown, SOAK_INTRO_SEC);
}

export interface SoakQuery {
  /** `?soak=1`: start a soak as soon as the game has booted. */
  autoStart: boolean;
  /** `?soakMinutes=N` (0.1–120): overrides the chosen length. */
  minutes: number | null;
}

export function soakFromQuery(search: string): SoakQuery {
  const auto = /[?&]soak(?:=([^&]*))?(?:&|$)/.exec(search);
  const autoStart = !!auto && !/^(0|false|off)$/i.test(auto[1] ?? '1');
  const m = /[?&]soakMinutes=([0-9]*\.?[0-9]+)(?:&|$)/.exec(search);
  const n = m ? Number(m[1]) : NaN;
  return { autoStart, minutes: Number.isFinite(n) && n >= 0.1 && n <= 120 ? n : null };
}

/** Play-time clock of one soak session (pure). */
export class SoakClock {
  playedMs = 0;
  constructor(readonly plannedMs: number) {}

  /** Add one gameplay frame; returns true when the planned time is reached. */
  advance(intervalMs: number): boolean {
    if (intervalMs > 0 && Number.isFinite(intervalMs)) this.playedMs += intervalMs;
    return this.done;
  }

  get done(): boolean { return this.playedMs >= this.plannedMs; }
  get remainingMs(): number { return Math.max(0, this.plannedMs - this.playedMs); }
  get fraction(): number { return this.plannedMs > 0 ? Math.min(1, this.playedMs / this.plannedMs) : 1; }
}

type WakeLockSentinelLike = { released: boolean; release(): Promise<void>; addEventListener?(t: 'release', fn: () => void): void };
type WakeLockApi = { request(type: 'screen'): Promise<WakeLockSentinelLike> };

/**
 * Screen wake lock (keeps the display on during a soak). Request it inside a tap (iOS needs the
 * gesture); the OS releases it whenever the page is hidden, so the shell re-requests it on resume.
 * `state` is reported in the soak report: 'active', 'unsupported', 'released' or 'failed: …'.
 */
export class ScreenWakeLock {
  state = 'not requested';
  private sentinel: WakeLockSentinelLike | null = null;
  /** A request in flight: further request() calls wait for it instead of issuing another one. */
  private pending: Promise<unknown> | null = null;
  private wanted = false;
  onChange: ((state: string) => void) | null = null;

  constructor(private readonly nav: Navigator | undefined = typeof navigator !== 'undefined' ? navigator : undefined) {}

  get supported(): boolean {
    return !!this.nav && 'wakeLock' in this.nav && !!(this.nav as Navigator & { wakeLock?: WakeLockApi }).wakeLock;
  }

  /**
   * Request (or re-request) the lock. Safe to call repeatedly: while a request is in flight no second
   * one is issued, and a sentinel that resolves when it is no longer wanted (released meanwhile, or
   * another lock already held) is released at once, so at most one lock is ever held.
   */
  request(): void {
    this.wanted = true;
    if (this.pending || (this.sentinel && !this.sentinel.released)) return;
    const api = this.supported ? (this.nav as Navigator & { wakeLock: WakeLockApi }).wakeLock : null;
    if (!api) { this.set('unsupported'); return; }
    let p: Promise<WakeLockSentinelLike>;
    try { p = api.request('screen'); } catch (err) { this.set(`failed: ${errText(err)}`); return; }
    this.pending = p.then((s) => {
      this.pending = null;
      const held = this.sentinel;
      if (!this.wanted || (held && held !== s && !held.released)) { void s.release().catch(() => undefined); return; }
      this.sentinel = s;
      s.addEventListener?.('release', () => { if (this.sentinel === s) this.set('released'); });
      this.set('active');
    }, (err: unknown) => {
      this.pending = null;
      this.set(`failed: ${errText(err)}`);
    });
  }

  release(): void {
    this.wanted = false;
    const s = this.sentinel;
    this.sentinel = null;
    if (s && !s.released) void s.release().catch(() => undefined);
    if (this.state === 'active') this.set('released');
  }

  private set(state: string): void {
    if (state === this.state) return;
    this.state = state;
    this.onChange?.(state);
  }
}

function errText(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) return String((err as { name: unknown }).name);
  return String(err).slice(0, 60);
}
