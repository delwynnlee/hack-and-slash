import { clamp } from '../../../core/math';
import { CONVERSION_ORDER } from '../../hitHooks';
import { DAMAGE_TYPES } from '../../types';
import type { PowerImpl } from './index';

const BLOOD = DAMAGE_TYPES.indexOf('blood');

export const sanguinePact: PowerImpl = {
  id: 'sanguine_pact',
  install({ hooks, rolls }): void {
    const lifePerPoint = clamp(rolls.cost ?? 0.7, 0.5, 0.7) / 100;
    const more = 1 + clamp(rolls.more ?? 30, 30, 40) / 100;
    hooks.cost({
      id: 'sanguine_pact',
      resolve(_w, owner, _ability, cost) {
        if (!owner.health || (cost.kind !== 'rage' && cost.kind !== 'mana')) return;
        cost.kind = 'life';
        cost.amount *= owner.health.max * lifePerPoint;
      },
    });
    hooks.hit({
      id: 'sanguine_pact', order: CONVERSION_ORDER.ring,
      outgoing(_w, _owner, hit) {
        const spec = hit.spec;
        if (!spec.paidWithLife || spec.unscaled || spec.procDepth || spec.tags.includes('dot') || spec.tags.includes('proc')) return;
        for (let i = 0; i < hit.base.length; i++) {
          if (i === BLOOD) continue;
          const converted = 0.3 * hit.base[i];
          hit.base[i] -= converted;
          hit.base[BLOOD] += converted;
        }
        hit.more *= more;
        hit.lifeStealBonus += 0.06;
      },
    });
  },
};
