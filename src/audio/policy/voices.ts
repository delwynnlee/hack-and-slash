/**
 * Voice limiting (pure logic, no WebAudio): decides whether a new sound may start and which playing
 * voice it replaces.
 *
 * Rules, in order:
 *  1. Ended voices (end time ≤ now) are pruned first.
 *  2. Per-key cap: when `perKeyMax` voices of the same key are playing, the OLDEST of them is stolen.
 *  3. Global cap: when `globalMax` voices are playing, the oldest voice of the LOWEST priority that is
 *     ≤ the new voice's priority is stolen; if every voice outranks the newcomer, it is rejected (a
 *     warning cue is never cut off by a hit splat).
 *
 * Slots are preallocated; admitting and adding voices never allocates. Stolen handles are reported
 * through `onSteal` so the engine can fade and stop them.
 */

interface Slot<T> {
  active: boolean;
  key: string;
  priority: number;
  start: number;
  end: number;
  handle: T | null;
}

export class VoiceLimiter<T> {
  private readonly slots: Slot<T>[];
  private activeCount = 0;

  /**
   * @param globalMax maximum simultaneous voices
   * @param onSteal called synchronously with the handle of every voice stolen by `admit`
   */
  constructor(readonly globalMax: number, private readonly onSteal: (handle: T) => void = () => {}) {
    this.slots = [];
    for (let i = 0; i < globalMax; i++) this.slots.push({ active: false, key: '', priority: 0, start: 0, end: 0, handle: null });
  }

  get count(): number { return this.activeCount; }

  countOf(key: string): number {
    let n = 0;
    for (const s of this.slots) if (s.active && s.key === key) n++;
    return n;
  }

  /** Voices of `key` that started within the `window` seconds up to and including `now`. */
  recentCount(key: string, now: number, window: number): number {
    let n = 0;
    for (const s of this.slots) {
      if (!s.active || s.key !== key) continue;
      const age = now - s.start;
      if (age >= 0 && age < window) n++;
    }
    return n;
  }

  /** Free every voice whose end time has passed. */
  prune(now: number): void {
    for (const s of this.slots) {
      if (s.active && s.end <= now) this.free(s);
    }
  }

  /**
   * Make room for a voice of `key`. Returns false if it must not play. On true, exactly one slot is
   * free for the following `add` call (possibly by stealing a voice, reported via `onSteal`).
   */
  admit(key: string, perKeyMax: number, priority: number, now: number): boolean {
    this.prune(now);
    if (perKeyMax <= 0) return false;
    if (this.countOf(key) >= perKeyMax) {
      const victim = this.oldestOfKey(key);
      if (victim) this.steal(victim);
    }
    if (this.activeCount < this.globalMax) return true;
    let victim: Slot<T> | null = null;
    for (const s of this.slots) {
      if (!s.active || s.priority > priority) continue;
      if (!victim || s.priority < victim.priority || (s.priority === victim.priority && s.start < victim.start)) victim = s;
    }
    if (!victim) return false;
    this.steal(victim);
    return true;
  }

  /** Register a started voice. Call only after a successful `admit`. Returns false if no slot was free. */
  add(key: string, priority: number, start: number, end: number, handle: T): boolean {
    for (const s of this.slots) {
      if (s.active) continue;
      s.active = true;
      s.key = key;
      s.priority = priority;
      s.start = start;
      s.end = end;
      s.handle = handle;
      this.activeCount++;
      return true;
    }
    return false;
  }

  /** Forget the voice holding `handle` (its channel was reused) without reporting a steal. */
  forget(handle: T): boolean {
    for (const s of this.slots) {
      if (s.active && s.handle === handle) {
        this.free(s);
        return true;
      }
    }
    return false;
  }

  /** Forget every voice without reporting steals (e.g. when the audio context is rebuilt). */
  clear(): void {
    for (const s of this.slots) if (s.active) this.free(s);
  }

  private oldestOfKey(key: string): Slot<T> | null {
    let best: Slot<T> | null = null;
    for (const s of this.slots) {
      if (s.active && s.key === key && (!best || s.start < best.start)) best = s;
    }
    return best;
  }

  private steal(s: Slot<T>): void {
    const h = s.handle;
    this.free(s);
    if (h !== null) this.onSteal(h);
  }

  private free(s: Slot<T>): void {
    s.active = false;
    s.handle = null;
    s.key = '';
    this.activeCount--;
  }
}
