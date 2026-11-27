/**
 * Tracks the player's armed Riposte (perfect dodge, D2) from FxEvents for the attack button's gold
 * glow (ControlsView.riposte): 'ready' arms it until `until` (world time; RIPOSTE_FALLBACK_SEC when
 * absent), 'spent' / 'expired' disarm it. Reads only the FX contract, never sim internals. Pure and
 * allocation-free (unit-tested in tests/app-riposte.test.ts).
 */
import type { FxEvent } from '../sim/types';

/** Window assumed when a 'ready' event carries no `until`. */
export const RIPOSTE_FALLBACK_SEC = 1.2;

export class RiposteGlow {
  private start = 0;
  private until = 0;

  reset(): void {
    this.start = this.until = 0;
  }

  /** Feed one frame's FX (only the player's riposte events count). `now` = world time. */
  handleFx(events: readonly FxEvent[], playerId: number, now: number): void {
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type !== 'riposte' || e.entityId !== playerId) continue;
      if (e.phase === 'ready') {
        this.start = now;
        this.until = e.until !== undefined && e.until > now ? e.until : now + RIPOSTE_FALLBACK_SEC;
      } else {
        this.start = this.until = 0;
      }
    }
  }

  /** Remaining fraction of the armed window (1 → 0), 0 when not armed. */
  fraction(now: number): number {
    if (!(this.until > now)) return 0;
    const len = this.until - this.start;
    return len > 0 ? Math.min(1, (this.until - now) / len) : 1;
  }

  armed(now: number): boolean {
    return this.until > now;
  }
}
