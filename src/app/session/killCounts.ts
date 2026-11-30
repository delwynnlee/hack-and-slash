/**
 * Bestiary kill counts of one world for `ProfileWorldSource.kills` (SPEC §7.10: journal data is recorded from Inc 2; C's
 * `foldBestiary` folds them into AccountDoc.journal.bestiary as deltas). Owner: stream F; used by the courtyard and the
 * expedition sessions.
 *
 * C's contract (app/profile/types.ts): the counts are CUMULATIVE for the world behind the source (never decreasing while
 * it lives); each new world is attached before its first kill is reported; re-attaching a world never counts twice. So:
 * call this once per world, BEFORE the world steps, and hand the returned record (the same object for the world's whole
 * life) to `attachWorld` through `kills: () => counts`. Only enemies count (`target.kind === 'enemy'`, keyed by
 * `ai.defId`), whoever landed the blow.
 */
import type { Entity, WorldLike } from '../../sim/types';

export function worldKillCounts(w: WorldLike, onEnemyKill?: (target: Entity) => void): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  w.events.on('killed', (e) => {
    const t = e.target;
    if (t.kind !== 'enemy') return;
    const id = t.ai?.defId ?? 'unknown';
    counts[id] = (counts[id] ?? 0) + 1;
    onEnemyKill?.(t);
  });
  return counts;
}
