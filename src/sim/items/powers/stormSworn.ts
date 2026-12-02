import { clamp } from '../../../core/math';
import { gainResource } from '../../combat';
import { CONVERSION_ORDER } from '../../hitHooks';
import { applyStatus } from '../../status';
import { DAMAGE_TYPES } from '../../types';
import { powerKey } from './clock';
import type { PowerImpl } from './index';
import { dealPowerDamage, weaponAverage } from './kit';

const PHYSICAL = DAMAGE_TYPES.indexOf('physical');
const LIGHTNING = DAMAGE_TYPES.indexOf('lightning');
const RADIUS = 2.2;

export const stormSworn: PowerImpl = {
  id: 'storm_sworn',
  install({ hooks, clock, uid, rolls }) {
    const multiplier = clamp(rolls.thunder ?? 120, 120, 160) / 100;
    const key = powerKey(uid, 'thunder');
    hooks.hit({
      id: 'storm_sworn.convert', order: CONVERSION_ORDER.weapon,
      outgoing(_w, _owner, hit) {
        if (!hit.spec.tags.includes('slam')) return;
        const converted = hit.base[PHYSICAL] * 0.5;
        hit.base[PHYSICAL] -= converted;
        hit.base[LIGHTNING] += converted;
      },
    });
    hooks.proc({
      id: 'storm_sworn.thunder', event: 'strikeResolved', icd: 0,
      condition: (w, _owner, ev) => ev.hits > 0 && ev.tags.includes('slam') && clock.ready(key, w.time),
      effect(w, owner, { pos }, depth) {
        clock.arm(key, w.time, 0.6);
        w.emitFx({ type: 'power', fx: 'thunder', ownerId: owner.id, pos: { ...pos }, radius: RADIUS });
        const damage = { lightning: weaponAverage(owner) * multiplier };
        let shocked = 0;
        for (const enemy of w.queryRadius(pos, RADIUS, owner.team)) {
          const hit = dealPowerDamage(w, owner, enemy, damage, ['aoe'], depth);
          if (hit && !hit.evaded && applyStatus(w, enemy, owner, 'shock', 3, 0)) shocked++;
        }
        if (owner.resource?.kind === 'rage') gainResource(w, owner, Math.min(shocked, 4) * 3);
      },
    });
  },
};
