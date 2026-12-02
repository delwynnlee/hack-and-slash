import { tickCooldowns } from '../../player/slots';
import { powerKey } from './clock';
import type { PowerImpl } from './index';
import { fortify } from './kit';

export const reliquaryHelm: PowerImpl = {
  id: 'iron_saint',
  install({ uid, hooks, clock, rolls }): void {
    const ward = powerKey(uid, 'fortify');
    const recovery = powerKey(uid, 'recover');
    const seconds = rolls.recover ?? 0.8;
    hooks.proc({
      id: 'iron_saint', event: 'staggered', icd: 0,
      condition: (w, owner, { target }) =>
        target.team === 'enemy' && target.team !== owner.team && (clock.ready(ward, w.time) || clock.ready(recovery, w.time)),
      effect(w, owner, { target }) {
        if (clock.ready(ward, w.time)) {
          clock.arm(ward, w.time, 4);
          fortify(w, owner, 3);
        }
        if (clock.ready(recovery, w.time)) {
          clock.arm(recovery, w.time, target.rank === 'boss' ? 3 : 1);
          tickCooldowns(w, owner, seconds);
        }
      },
    });
  },
};
