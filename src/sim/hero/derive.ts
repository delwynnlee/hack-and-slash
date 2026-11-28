/**
 * Derived pools after a stat change (SPEC §3.5). Owner after W0: stream C.
 *
 * Real rule: life / poise / Rage maxima keeping their fractions, `dodgeMax` from `dodgeCharges`,
 * `potionMax = 3 + potionCharges`, slot cooldown maxima, Wrath sync.
 *
 * W0 STUB: no-op.
 */
import type { Entity } from '../types';

export function refreshDerived(e: Entity): void {
  void e;
}
