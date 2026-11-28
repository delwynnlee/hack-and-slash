/**
 * Safe-point write scheduling (SPEC §8.4; C).
 *
 *  - Gameplay safe points ('roomClear', 'bossPhase') never write in the frame that raised them (that frame
 *    already carries the clear, the door unseal and the start of the gather cascade): the dirty documents are
 *    QUEUED in the write order (hero → run → account → stash; Inc 1 has hero and account) and written ONE
 *    DOCUMENT PER FRAME by `pump()`, starting from the frame after the safe point (the first pump after a queue
 *    is skipped, so this holds whether the shell pumps at the start or the end of a frame).
 *  - A queued document is serialised when its turn comes, so a change after the safe point is included: a
 *    queued write is superseded, never duplicated.
 *  - Every other reason (transition — inside the fade's black frames —, stairs, menu, chapel, runEnd) and
 *    `flushNow` (pagehide / hidden) write every dirty document synchronously, in the same order.
 */
import type { SavePointReason } from './types';

export type DocId = 'hero' | 'account';

/** Write order: destination-before-source pairs rely on it (SPEC §8.4). */
export const WRITE_ORDER: readonly DocId[] = ['hero', 'account'];

/** Reasons whose writes are frame-spread (the rest write at once). */
export const SPREAD_REASONS: ReadonlySet<SavePointReason> = new Set<SavePointReason>(['roomClear', 'bossPhase']);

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

  /** Drop everything queued (a synchronous write took over). */
  clear(): void {
    this.queue.length = 0;
    this.hold = false;
  }

  get pending(): readonly DocId[] {
    return this.queue;
  }
}
