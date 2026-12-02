import { CONVERSION_ORDER } from '../../hitHooks';
import { DAMAGE_TYPES } from '../../types';
import { isHostile } from '../../world';
import { powerKey } from './clock';
import type { PowerImpl } from './index';
import { dealPowerDamage } from './kit';

const PHYSICAL = DAMAGE_TYPES.indexOf('physical');
const FIRE = DAMAGE_TYPES.indexOf('fire');
const RADIUS = 1.8;

/** The rolled Burn chance is a loadout stat, applied once per attack by combat's rollItemStatuses. */
export const pyrePenitentsGrasp: PowerImpl = {
  id: 'pyre_penitent',
  install({ uid, hooks, clock }) {
    hooks.hit({
      id: 'pyre_penitent.convert',
      order: CONVERSION_ORDER.gloves,
      outgoing(_w, _owner, hit) {
        if (!hit.spec.tags.includes('attack')) return;
        const converted = hit.base[PHYSICAL] * 0.5;
        hit.base[PHYSICAL] -= converted;
        hit.base[FIRE] += converted;
      },
    });
    const eruptionKey = powerKey(uid, 'eruption');
    hooks.proc({
      id: 'pyre_penitent.eruption',
      event: 'killed',
      icd: 0,
      condition: (w, owner, ev) => ev.wasBurning === true && !!ev.target.health &&
        isHostile(owner.team, ev.target.team) && clock.ready(eruptionKey, w.time),
      effect(w, owner, { target }, depth) {
        clock.arm(eruptionKey, w.time, 0.3);
        const pos = { ...target.pos };
        w.emitFx({ type: 'power', fx: 'eruption', pos, radius: RADIUS, ownerId: owner.id });
        const damage = { fire: target.health!.max * 0.2 };
        for (const enemy of w.queryRadius(pos, RADIUS, owner.team)) {
          dealPowerDamage(w, owner, enemy, damage, ['aoe'], depth);
        }
      },
    });
  },
};
