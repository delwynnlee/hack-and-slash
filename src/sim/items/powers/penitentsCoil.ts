import { gainResource } from '../../combat';
import { HOOK_MAX_NESTING, HOOK_ORDER, hitNesting, type HitCtx } from '../../hitHooks';
import { applyStatus } from '../../status';
import { powerKey } from './clock';
import type { PowerImpl } from './index';

export const penitentsCoil: PowerImpl = {
  id: 'penitents_coil',
  install({ owner, rolls, clock, hooks, uid }): void {
    const key = powerKey(uid, 'penance');
    const reduction = Math.min(60, Math.max(40, rolls.reduction ?? 40)) / 100;
    const protects = (hit: HitCtx, time: number): boolean =>
      hit.target === owner && hit.source !== owner && hit.preTotal > 0 &&
      !hit.spec.tags.includes('dot') && clock.ready(key, time);

    let protectedHit: HitCtx | undefined;
    hooks.hit({
      id: 'penitents_coil', order: HOOK_ORDER.reduce,
      incoming(w, _owner, hit) {
        if (protects(hit, w.time)) hit.takenMult *= 1 - reduction;
      },
      appliedIncoming(w, _owner, hit) {
        if (!protects(hit, w.time)) return;
        clock.arm(key, w.time, 8);
        // Commit rewards only at depths where combat will dispatch the matching commit.
        if (hitNesting(w) <= HOOK_MAX_NESTING) protectedHit = hit;
      },
      commit(w, _owner, hit) {
        if (hit !== protectedHit) return;
        protectedHit = undefined;
        const resource = owner.resource;
        if (resource) gainResource(w, owner, resource.kind === 'mana' ? resource.max * 0.1 : 15);
        if (hit.source && owner.health && hit.preTotal >= owner.health.max * 0.2) {
          applyStatus(w, hit.source, owner, 'weaken', 4, 0);
        }
      },
    });
  },
};
