import { clamp } from '../../../core/math';
import { isEliteRank } from '../../damage';
import { HOOK_ORDER } from '../../hitHooks';
import { setUnseen } from '../../stealth';
import { isHostile } from '../../world';
import { powerKey } from './clock';
import type { PowerImpl } from './index';
import { isBehind } from './kit';

export const kingsBetrayal: PowerImpl = {
  id: 'kings_betrayal',
  install({ uid, rolls, hooks, clock }) {
    const multiplier = 1 + clamp(rolls.more ?? 30, 30, 50) / 100;
    hooks.hit({
      id: 'kings_betrayal.backstab', order: HOOK_ORDER.crit,
      outgoing(_w, owner, hit) {
        const { spec, target } = hit;
        if (spec.tags.includes('dot') || spec.tags.includes('proc') || (spec.procDepth ?? 0) > 0 ||
          !isBehind(owner, target)) return;
        hit.critBonus += 1;
        if (isEliteRank(target)) hit.more *= multiplier;
      },
    });
    const unseen = powerKey(uid, 'unseen');
    hooks.proc({
      id: 'kings_betrayal.unseen', event: 'killed', icd: 0,
      condition: (w, owner, { target, spec }) => !!spec && !spec.tags.includes('proc') &&
        isHostile(owner.team, target.team) && isBehind(owner, target) && clock.ready(unseen, w.time),
      effect(w, owner) {
        clock.arm(unseen, w.time, 8);
        setUnseen(w, owner, 1.5);
      },
    });
  },
};
