/**
 * Queue and timing of HUD announcement banners (pure; unit-tested in tests/ui-hud.test.ts).
 *
 * One banner is visible at a time: it enters, holds for a style-dependent time (shortened while
 * others wait), leaves, and the next one enters. Duplicates of the visible or last queued banner are
 * dropped; when the queue is full the oldest waiting banner is discarded. A run-ending banner
 * (victory / defeat) pre-empts: waiting banners are dropped and the visible one leaves at once, so
 * the outcome is read before the results screen (a burst of elite banners cannot bury it).
 */
import type { Rarity } from '../../sim/types';

/**
 * Banner styles. M2 (SPEC §2.3, §2.4): 'room' (room label change), 'floor' (floor name + whisper),
 * 'level' (level up), 'loot' (reveal banner), 'boss' (Inc 3), 'secret' (trapdoor revealed). Until stream E
 * styles `.hc-banner--<style>` for them, the new styles show with the base banner look.
 */
export type AnnounceStyle = 'wave' | 'victory' | 'defeat' | 'elite' | 'info' | 'room' | 'floor' | 'level' | 'loot' | 'boss' | 'secret';
/**
 * Inc 3 (E): `tone` = a rarity (the reveal banner's colour and accent, `data-r` on the banner); `small` = the compact
 * in-encounter variant (SPEC §7.7). Both optional; FxEvent 'announce' never sets them.
 */
export interface Announcement { text: string; sub?: string; style: AnnounceStyle; tone?: Rarity; small?: boolean }

export const HOLD_SEC: Readonly<Record<AnnounceStyle, number>> = {
  wave: 2.4, elite: 2.2, info: 2.0, victory: 4.0, defeat: 4.0,
  // M2 (SPEC §2.4)
  room: 1.2, floor: 2.0, level: 1.6, loot: 2.0, boss: 2.5, secret: 1.6,
};
/** Hold used when more banners are waiting. */
export const HURRY_HOLD_SEC = 1.3;
/** Time the leave transition needs before the next banner may enter. */
export const LEAVE_SEC = 0.4;
const MAX_WAITING = 4;

export type AnnounceChange = { kind: 'show'; item: Announcement } | { kind: 'hide' } | null;

export class AnnounceQueue {
  private readonly waiting: Announcement[] = [];
  private current: Announcement | null = null;
  private phase: 'idle' | 'showing' | 'leaving' = 'idle';
  private t = 0;
  /** A run-ending banner is waiting: cut the visible banner short. */
  private preempt = false;

  get visible(): Announcement | null { return this.phase === 'showing' ? this.current : null; }
  get pending(): number { return this.waiting.length; }

  push(a: Announcement): void {
    const last = this.waiting.length > 0 ? this.waiting[this.waiting.length - 1] : this.phase === 'showing' ? this.current : null;
    if (last && last.text === a.text && last.sub === a.sub && last.style === a.style) return;
    if (a.style === 'victory' || a.style === 'defeat') {
      this.waiting.length = 0;
      this.preempt = this.phase === 'showing';
    } else if (this.waiting.length >= MAX_WAITING) this.waiting.shift();
    this.waiting.push({ text: a.text, sub: a.sub, style: a.style, tone: a.tone, small: a.small });
  }

  clear(): void {
    this.waiting.length = 0;
    this.current = null;
    this.phase = 'idle';
    this.t = 0;
    this.preempt = false;
  }

  /** Advance by dt seconds; returns the visual change to apply this frame (at most one). */
  update(dt: number): AnnounceChange {
    this.t += dt;
    if (this.phase === 'showing' && this.current) {
      const hold = this.waiting.length > 0 ? Math.min(HURRY_HOLD_SEC, HOLD_SEC[this.current.style]) : HOLD_SEC[this.current.style];
      if (this.preempt || this.t >= hold) {
        this.preempt = false;
        this.phase = 'leaving';
        this.t = 0;
        return { kind: 'hide' };
      }
      return null;
    }
    if (this.phase === 'leaving' && this.t < LEAVE_SEC) return null;
    if (this.waiting.length === 0) {
      this.phase = 'idle';
      this.current = null;
      return null;
    }
    this.current = this.waiting.shift() as Announcement;
    this.phase = 'showing';
    this.t = 0;
    return { kind: 'show', item: this.current };
  }
}
