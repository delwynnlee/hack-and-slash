// STUB — implemented by the combat-core workstream. Keep these exported signatures.
import type { Entity, GameEvents, WorldLike } from './types';
/**
 * Data-driven trigger ("proc") definition — the foundation for item powers and passives.
 * Resolution rules: chance roll → internal cooldown (icd) → condition → effect. A proc never fires
 * for an event whose DamageSpec.procDepth >= maxDepth (default 1), preventing proc→proc loops.
 */
export interface ProcDef<K extends keyof GameEvents = keyof GameEvents> {
  id: string;
  event: K;
  chance?: number;
  /** Internal cooldown in seconds. */
  icd?: number;
  maxDepth?: number;
  /** Fires only when the owner is the relevant participant (source for hits, target for damageTaken …). */
  condition?: (w: WorldLike, owner: Entity, ev: GameEvents[K]) => boolean;
  effect: (w: WorldLike, owner: Entity, ev: GameEvents[K], depth: number) => void;
}
export interface ProcHandle { remove(): void }
/** Register a proc owned by `owner`. Returns a handle to unregister (e.g. on unequip). */
export function registerProc<K extends keyof GameEvents>(_w: WorldLike, _owner: Entity, _def: ProcDef<K>): ProcHandle { throw new Error('TODO'); }
