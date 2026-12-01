/**
 * The Ashen Vigil's behaviour, `EnemyBehaviour 'boss_vigil'` (SPEC §6.12). OWNER: stream B (M2_PLAN §4.5).
 *
 * Inc 3 W0 STUB (lead): the Vigil holds its ground and turns toward the hero; it starts no attack, raises no choir and
 * draws no RNG. B replaces it with the SPEC §6.12 attack table (Shield Bash, Overhead Cleave → the phase-2 Cleave chain,
 * Vigil Sweep, Ember Brand; absolute area-1 damage × the area damage factor, no elite multiplier; heavies only inside the
 * ±9 × 4.5 u view box around the hero; the heavy lane and tokens apply) and reads `isUnseen` only to IGNORE it (bosses
 * ignore King's Betrayal, sim/stealth.ts). The phase script (seal, choir, the 50 % transition, ember lanes, the defeat
 * presentation, `DungeonHudState.boss`, FxEvent 'boss', `bossPhase`) is the room director's (sim/dungeon), not this file.
 *
 * Pinned by tests/dungeon-inc3-w0-stubs.test.ts (B's file): replace the pin when the real behaviour lands.
 */
import type { Entity, EnemyDef, WorldLike } from '../../types';
import { facePoint, stop } from '../kit';

/** Turn rate (rad/s) of the W0 stub while it faces the hero. */
const STUB_TURN_RATE = 2.2;

/** Per-step decision of the Vigil (W0 stub: stand, face the hero). */
export function tickBossVigil(w: WorldLike, e: Entity, def: EnemyDef, target: Entity | null, dt: number): void {
  void w; void def;
  stop(e);
  if (target) facePoint(e, target.pos, STUB_TURN_RATE, dt);
}

/** One-time setup when the Vigil first acts (W0 stub: nothing). */
export function initBossVigil(w: WorldLike, e: Entity, def: EnemyDef): void {
  void w; void e; void def;
}
