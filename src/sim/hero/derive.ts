/**
 * Derived pools after a stat change (SPEC §3.5). Owner: stream C.
 *
 * `refreshDerived(e)` re-reads the sheet after an equip, an unequip or a level-up:
 *  - life and poise maxima keep their FRACTIONS (a +life item does not heal, a −life item does not kill);
 *  - Rage maximum from maxResource (current Rage kept, clamped);
 *  - `dodgeMax` = ⌊dodgeCharges⌋ (charges kept, clamped);
 *  - `potionMax` = 3 + potionCharges (the deep-flask stat, clamped 0..3 by the sheet; charges kept, clamped);
 *  - slot cooldown maxima (cooldownRecovery; remaining cooldowns clamped to the new maximum);
 *  - Wrath re-synced (its attack-speed modifier is re-applied on top of the new sheet).
 * Runs only on equip or level-up, never per frame. Draws no RNG. A non-player entity is ignored.
 */
import { REVENANT_ABILITIES } from '../abilities/revenant';
import { POTION_CHARGES } from '../player/constants';
import { syncWrath } from '../player/rage';
import { runtimeOf } from '../player/runtime';
import { effectiveCooldown } from '../player/slots';
import type { Entity } from '../types';

const frac = (cur: number, max: number): number => (max > 0 ? Math.max(0, Math.min(1, cur / max)) : 1);

export function refreshDerived(e: Entity): void {
  const st = e.player;
  const stats = e.stats;
  if (!st || !stats) return;
  if (e.health) {
    const f = frac(e.health.hp, e.health.max);
    e.health.max = stats.get('maxLife');
    e.health.hp = e.alive ? Math.min(e.health.max, e.health.max * f) : e.health.hp;
  }
  if (e.poise) {
    const f = frac(e.poise.current, e.poise.max);
    e.poise.max = stats.get('maxPoise');
    e.poise.current = e.poise.max * f;
  }
  if (e.resource) {
    e.resource.max = stats.get('maxResource');
    e.resource.current = Math.min(e.resource.current, e.resource.max);
  }
  st.dodgeMax = Math.max(0, Math.floor(stats.get('dodgeCharges') + 1e-9));
  st.dodgeCharges = Math.min(st.dodgeCharges, st.dodgeMax);
  st.potionMax = POTION_CHARGES + Math.max(0, Math.floor(stats.get('potionCharges') + 1e-9));
  st.potionCharges = Math.min(st.potionCharges, st.potionMax);
  for (const s of st.slots) {
    const def = s ? REVENANT_ABILITIES[s.abilityId] : undefined;
    if (!s || !def) continue;
    s.cooldownMax = effectiveCooldown(def, stats);
    s.cooldown = Math.min(s.cooldown, s.cooldownMax);
  }
  runtimeOf(e).wrathApplied = -1;
  syncWrath(e);
}
