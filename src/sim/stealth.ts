/**
 * "Unseen" (SPEC §2.2 `sim/stealth.ts`, §3.8 The King's Betrayal, §6.12; M2_PLAN §4.4). OWNER: the A-lead (M2_PLAN §4.5).
 *
 * A2's King's Betrayal makes the hero unseen for 1.5 s after a kill from behind (ICD 8 s, its own clock). While unseen,
 * enemies lose their target and cancel their wind-ups against the hero: B's AI reads `isUnseen(w, hero, enemy)`
 * (enemies/ai.ts, kit `engageableTarget`, attack starts) — the reading is B's Inc 3 work. Bosses ignore it (SPEC §6.12):
 * `isUnseen` answers false when the viewer's rank is 'boss', so the rule lives in one place.
 *
 * Inc 3 W0 delta (lead): FINAL (fully specified; nothing calls it yet, so the lab is unchanged). State in
 * `entity.data[UNSEEN_KEY]` (world time until which the entity is unseen; AGENTS.md module-state rule).
 */
import type { Entity, WorldLike } from './types';

/** `entity.data` key: world time until which the entity is unseen. */
export const UNSEEN_KEY = 'stealth.unseenUntil';

/** Make `e` unseen for `seconds` from now (extends, never shortens, a running window). */
export function setUnseen(w: WorldLike, e: Entity, seconds: number): void {
  if (!(seconds > 0)) return;
  e.data[UNSEEN_KEY] = Math.max(unseenUntil(e), w.time + seconds);
}

/** World time until which `e` is unseen (−Infinity when never). */
export function unseenUntil(e: Entity): number {
  const v = e.data[UNSEEN_KEY];
  return typeof v === 'number' ? v : -Infinity;
}

/** Is `e` unseen right now — by `viewer` when given (a boss viewer never loses sight: false)? */
export function isUnseen(w: WorldLike, e: Entity, viewer?: Entity | null): boolean {
  if (viewer && viewer.rank === 'boss') return false;
  return w.time < unseenUntil(e);
}

/** End the window at once (the hero attacked, a power's rule; optional for A2). */
export function clearUnseen(e: Entity): void {
  delete e.data[UNSEEN_KEY];
}
