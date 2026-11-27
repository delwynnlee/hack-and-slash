/**
 * World-level GameEvent hooks needed by enemy behaviours, registered once per world:
 *  - 'staggered'      → a guardian's frontal guard drops immediately (and stays down 2 s);
 *  - 'damageBlocked'  → a guardian arms its shield riposte (a blow on the raised shield);
 *  - 'damageTaken' → training dummies record the hit in their rolling DPS meter.
 * Registration is idempotent; createEnemy and updateAI both call `ensureEnemyHooks`.
 */
import type { WorldLike } from '../types';
import { onGuardianBlocked, onGuardianStaggered } from './behaviours/guardian';
import { recordDummyDamage } from './behaviours/dummy';
import { defOf } from './kit';

const hooked = new WeakSet<WorldLike>();

export function ensureEnemyHooks(w: WorldLike): void {
  if (hooked.has(w)) return;
  hooked.add(w);
  w.events.on('staggered', (ev) => {
    const e = ev.target;
    if (!e.ai || !e.guard) return;
    const def = defOf(e);
    if (def && def.behaviour === 'guardian') onGuardianStaggered(w, e, def);
  });
  w.events.on('damageBlocked', (ev) => {
    const e = ev.target;
    if (!e.ai || !e.guard || !e.alive) return;
    const def = defOf(e);
    if (def && def.behaviour === 'guardian') onGuardianBlocked(w, e, def);
  });
  w.events.on('damageTaken', (ev) => {
    const e = ev.target;
    if (e.kind !== 'dummy' || !e.ai) return;
    recordDummyDamage(w, e, defOf(e), ev.result.total);
  });
}
