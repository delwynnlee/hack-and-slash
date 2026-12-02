import { clamp } from '../../../core/math';
import { addField, fieldsView } from '../../fields';
import { CONVERSION_ORDER } from '../../hitHooks';
import { DAMAGE_TYPES } from '../../types';
import { isHostile } from '../../world';
import { powerKey } from './clock';
import type { PowerImpl } from './index';
import { dealPowerDamage } from './kit';

const VOID = DAMAGE_TYPES.indexOf('void');
const PULL_RADIUS = 3;
const BURST_RADIUS = 2;

export const listeningHeart: PowerImpl = {
  id: 'listening_heart',
  install({ hooks, rolls, uid, clock }) {
    const fraction = clamp(rolls.convert ?? 35, 35, 50) / 100;
    const key = powerKey(uid, 'mote');
    hooks.hit({
      id: 'listening_heart.convert', order: CONVERSION_ORDER.amulet,
      outgoing(_w, _owner, hit) {
        for (let i = 0; i < hit.base.length; i++) {
          if (i === VOID) continue;
          const converted = hit.base[i] * fraction;
          hit.base[i] -= converted;
          hit.base[VOID] += converted;
        }
      },
    });
    hooks.proc({
      id: 'listening_heart.mote', event: 'killed', icd: 0,
      condition(w, owner, ev) {
        return (ev.result?.byType.void ?? 0) > 0 && isHostile(owner.team, ev.target.team) &&
          clock.ready(key, w.time) && fieldsView(w).filter(f => f.kind === 'mote' && f.ownerId === owner.id && f.until > w.time).length < 3;
      },
      effect(w, owner, { target, result }, depth) {
        clock.arm(key, w.time, 0.25);
        const center = { ...target.pos };
        const damage = { void: result!.total * 0.25 };
        addField(w, {
          kind: 'mote', owner, source: `pw:${uid}`, hurts: target.team, startAt: w.time, duration: 0.8,
          shape: { kind: 'circle', center, radius: PULL_RADIUS },
          tickEvery: 0, spec: null, pull: { speed: 4, radius: PULL_RADIUS },
          onEnd(world) {
            world.emitFx({ type: 'power', fx: 'moteBurst', ownerId: owner.id, pos: center, radius: BURST_RADIUS });
            for (const enemy of world.queryRadius(center, BURST_RADIUS, owner.team)) {
              dealPowerDamage(world, owner, enemy, damage, ['aoe'], depth, { unscaled: true, abilityId: 'listening_heart.mote' });
            }
          },
        });
      },
    });
  },
};
