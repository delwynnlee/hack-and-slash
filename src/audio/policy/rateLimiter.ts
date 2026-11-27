/**
 * Sliding-window rate limiter (pure, allocation-free): at most `maxEvents` units within any `windowMs`
 * span. Timestamps live in a fixed ring buffer; a request of `cost` units either fits entirely or is
 * refused without side effects. Used to cap haptic pulses (≤ 12 per second).
 */
export class RateLimiter {
  private readonly ring: Float64Array;
  private head = 0;
  private size = 0;

  constructor(readonly maxEvents: number, readonly windowMs: number) {
    if (!(maxEvents >= 1)) throw new Error('RateLimiter: maxEvents must be >= 1');
    this.ring = new Float64Array(Math.floor(maxEvents));
  }

  /** Units still available at `nowMs`. */
  available(nowMs: number): number {
    this.evict(nowMs);
    return this.ring.length - this.size;
  }

  /** Consume `cost` units at `nowMs` if they all fit in the window; returns whether they did. */
  tryAcquire(nowMs: number, cost = 1): boolean {
    const c = Math.max(1, Math.floor(cost));
    this.evict(nowMs);
    if (this.size + c > this.ring.length) return false;
    for (let i = 0; i < c; i++) {
      this.ring[(this.head + this.size) % this.ring.length] = nowMs;
      this.size++;
    }
    return true;
  }

  reset(): void {
    this.head = 0;
    this.size = 0;
  }

  private evict(nowMs: number): void {
    const cutoff = nowMs - this.windowMs;
    while (this.size > 0 && this.ring[this.head] <= cutoff) {
      this.head = (this.head + 1) % this.ring.length;
      this.size--;
    }
  }
}
