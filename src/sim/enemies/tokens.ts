/**
 * Attack tokens (fairness): at most 3 enemies may be winding up or striking in melee against the
 * player at once, and at most 2 may be casting. An enemy must hold a token from the moment its
 * wind-up starts until its strike resolves; others circle and wait.
 *
 * Heavy lane (M1 polish round 2, critic): on top of its melee / cast token, a HEAVY attack (ground
 * telegraph, wind-up ≥ 0.8 s: Grave Knight Overhead Cleave, Gorehound charge, Ash Ring) also needs
 * the single heavy slot, held from its wind-up until its strike resolves. So two heavies from
 * different attackers never resolve in one exchange: the next heavy wind-up can only start once the
 * previous strike resolved, i.e. heavy impacts land ≥ 0.8 s apart.
 *
 * Holders are kept per world in small reusable arrays. The registry heals itself: a holder that
 * died, was removed or no longer runs an action is pruned before every capacity check, so a missed
 * release can never lock tokens forever.
 */
import type { Entity, WorldLike } from '../types';

export type TokenKind = 'melee' | 'cast';
export const TOKEN_LIMITS: Readonly<Record<TokenKind, number>> = { melee: 3, cast: 2 };
/** Heavy attacks winding up / striking against the player at once. */
export const HEAVY_LIMIT = 1;

/** entity.data key holding the token kind an entity currently holds. */
export const TOKEN_KEY = 'enemies.token';
/** entity.data key: 1 while the entity holds the heavy slot. */
export const HEAVY_KEY = 'enemies.heavy';

interface Registry { melee: Entity[]; cast: Entity[]; heavy: Entity[] }
const registries = new WeakMap<WorldLike, Registry>();

function registry(w: WorldLike): Registry {
  let r = registries.get(w);
  if (!r) { r = { melee: [], cast: [], heavy: [] }; registries.set(w, r); }
  return r;
}

function pruneHeavy(list: Entity[]): void {
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.alive && !e.remove && e.action && e.data[HEAVY_KEY] === 1) list[n++] = e;
    else if (e.data[HEAVY_KEY] === 1) delete e.data[HEAVY_KEY];
  }
  list.length = n;
}

/** True if `e` holds the heavy slot or could take it now. */
export function heavyAvailable(w: WorldLike, e: Entity): boolean {
  const list = registry(w).heavy;
  if (e.data[HEAVY_KEY] === 1 && list.includes(e)) return true;
  pruneHeavy(list);
  return list.length < HEAVY_LIMIT;
}

/**
 * Take the heavy slot (call right after the melee / cast token, right before startEnemyAttack).
 * Released together with the attack token (strike resolved, interrupted, or failed to start).
 */
export function tryAcquireHeavy(w: WorldLike, e: Entity): boolean {
  if (!heavyAvailable(w, e)) return false;
  const list = registry(w).heavy;
  if (!list.includes(e)) list.push(e);
  e.data[HEAVY_KEY] = 1;
  return true;
}

/** Live holders of the heavy slot (after pruning stale holders). */
export function heavyHolders(w: WorldLike): number {
  const list = registry(w).heavy;
  pruneHeavy(list);
  return list.length;
}

function releaseHeavy(w: WorldLike, e: Entity): void {
  if (e.data[HEAVY_KEY] !== 1) return;
  delete e.data[HEAVY_KEY];
  const list = registry(w).heavy;
  const i = list.indexOf(e);
  if (i >= 0) list.splice(i, 1);
}

function prune(list: Entity[], kind: TokenKind): void {
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.alive && !e.remove && e.action && e.data[TOKEN_KEY] === kind) list[n++] = e;
    else if (e.data[TOKEN_KEY] === kind) delete e.data[TOKEN_KEY];
  }
  list.length = n;
}

/** Take a token of `kind` if one is free (or already held). Returns false when the limit is reached. */
export function tryAcquireToken(w: WorldLike, e: Entity, kind: TokenKind): boolean {
  const list = registry(w)[kind];
  if (e.data[TOKEN_KEY] === kind && list.includes(e)) return true;
  prune(list, kind);
  if (list.length >= TOKEN_LIMITS[kind]) return false;
  // Holding a token of the other kind is not allowed: drop it first.
  if (e.data[TOKEN_KEY] !== undefined) releaseToken(w, e);
  list.push(e);
  e.data[TOKEN_KEY] = kind;
  return true;
}

/** Return whatever token the entity holds, and the heavy slot (no-op if none). */
export function releaseToken(w: WorldLike, e: Entity): void {
  releaseHeavy(w, e);
  const kind = e.data[TOKEN_KEY] as TokenKind | undefined;
  if (kind === undefined) return;
  delete e.data[TOKEN_KEY];
  const list = registry(w)[kind];
  const i = list.indexOf(e);
  if (i >= 0) list.splice(i, 1);
}

/** Token kind held by `e`, or null. */
export function heldToken(e: Entity): TokenKind | null {
  return (e.data[TOKEN_KEY] as TokenKind | undefined) ?? null;
}

/** Number of live holders of `kind` (after pruning stale holders). */
export function tokenHolders(w: WorldLike, kind: TokenKind): number {
  const list = registry(w)[kind];
  prune(list, kind);
  return list.length;
}

/** True if a token of `kind` could be acquired right now. */
export function tokenAvailable(w: WorldLike, kind: TokenKind): boolean {
  return tokenHolders(w, kind) < TOKEN_LIMITS[kind];
}
