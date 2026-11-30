/**
 * Safe-point write scheduling (SPEC §8.4; C).
 *
 *  - Gameplay safe points ('roomClear', 'bossPhase') never write in the frame that raised them (that frame
 *    already carries the clear, the door unseal and the start of the gather cascade): the dirty documents are
 *    QUEUED in the write order (hero → run → account → stash; Inc 2 has hero, run and account) and written ONE
 *    DOCUMENT PER FRAME by `pump()`, starting from the frame after the safe point (the first pump after a queue
 *    is skipped, so this holds whether the shell pumps at the start or the end of a frame).
 *  - Inc 2 (R20): an expedition checkpoint (`ProfileService.checkpoint`) at a 'transition' is frame-spread the same
 *    way — hero → run → account from the frame AFTER the swap, all inside the 220 ms fade-in (≤ 13 frames). A plain
 *    `savePoint('transition')` (the courtyard's run start, Inc 1) still writes at once.
 *  - A queued document is serialised when its turn comes, so a change after the safe point is included: a
 *    queued write is superseded, never duplicated.
 *  - Inc 2: the run checkpoint's turn never writes two documents. When the hero changed since its own queued write (a
 *    kill or a pickup landed in between), that pump writes the hero, pulls the checkpoint at the same instant (so it
 *    holds nothing the stored hero lacks) and puts the run back at the head of the queue (`retry`): the next pump writes
 *    that checkpoint. A synchronous write (stairs, menu, chapel, runEnd, `flushNow`) still writes hero then run at once.
 *  - Every other reason (stairs, menu, chapel, runEnd) and `flushNow` (pagehide / hidden) write every dirty
 *    document synchronously, in the same order.
 */
import type { SavePointReason } from './types';

export type DocId = 'hero' | 'run' | 'account';

/** Write order: destination-before-source pairs rely on it (SPEC §8.4: pickup → hero then run; rescue → hero then run). */
export const WRITE_ORDER: readonly DocId[] = ['hero', 'run', 'account'];

/** Reasons whose writes are frame-spread (the rest write at once). */
export const SPREAD_REASONS: ReadonlySet<SavePointReason> = new Set<SavePointReason>(['roomClear', 'bossPhase']);

/** Reasons whose CHECKPOINT writes are frame-spread (R20 adds the chamber / floor transition). */
export const CHECKPOINT_SPREAD_REASONS: ReadonlySet<SavePointReason> = new Set<SavePointReason>(['roomClear', 'bossPhase', 'transition']);

export class WriteQueue {
  private readonly queue: DocId[] = [];
  private hold = false;
  /** Frames the current spread has taken so far (report v3). */
  private framesThisSpread = 0;
  maxSpreadFrames = 0;

  /** Queue `docs` (kept in write order, never twice). */
  enqueue(docs: Iterable<DocId>): void {
    const want = new Set<DocId>([...this.queue, ...docs]);
    this.queue.length = 0;
    for (const d of WRITE_ORDER) if (want.has(d)) this.queue.push(d);
    if (this.queue.length > 0) { this.hold = true; this.framesThisSpread = 0; }
  }

  /** The document to write in this frame, or null (nothing queued, or the safe point's own frame). */
  next(): DocId | null {
    if (this.queue.length === 0) return null;
    this.framesThisSpread++;
    if (this.hold) { this.hold = false; return null; }
    const d = this.queue.shift() as DocId;
    if (this.queue.length === 0) this.maxSpreadFrames = Math.max(this.maxSpreadFrames, this.framesThisSpread);
    return d;
  }

  /** Put `id` back at the head of the queue: the next `next()` returns it (no hold frame; the spread goes on). */
  retry(id: DocId): void {
    if (!this.queue.includes(id)) this.queue.unshift(id);
  }

  /** Drop everything queued (a synchronous write took over). */
  clear(): void {
    this.queue.length = 0;
    this.hold = false;
  }

  get pending(): readonly DocId[] {
    return this.queue;
  }
}
