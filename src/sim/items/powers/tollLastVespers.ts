import { clamp } from '../../../core/math';
import { ABILITY_IDS } from '../../abilities/revenant/tuning';
import { HOOK_ORDER } from '../../hitHooks';
import { applyStatus, isStunned } from '../../status';
import type { PowerImpl } from './index';
import { targetCooldown } from './kit';

export const tollLastVespers: PowerImpl = {
  id: 'last_vespers',
  install(ctx) {
    const multiplier = 1 + clamp(ctx.rolls.more ?? 25, 25, 35) / 100;
    const toll = targetCooldown(ctx, 'stun');
    ctx.hooks.proc({
      id: 'last_vespers.toll', event: 'strikeResolved', icd: 0,
      condition: (_w, _owner, ev) => ev.abilityId === ABILITY_IDS.graveCleave && ev.tags.includes('slam'),
      effect(w, owner, { pos }) {
        for (const foe of w.queryRadius(pos, 5, owner.team)) {
          if (!toll.ready(foe, w.time)) continue;
          toll.arm(foe, w.time, 6);
          if (foe.rank === 'boss') applyStatus(w, foe, owner, 'shock', 3, 0);
          else applyStatus(w, foe, owner, 'stun', 0.6, 0);
        }
      },
    });
    ctx.hooks.hit({
      id: 'last_vespers.slam', order: HOOK_ORDER.more,
      outgoing(_w, _owner, hit) {
        if (hit.spec.tags.includes('slam') && !hit.spec.unscaled && isStunned(hit.target)) hit.more *= multiplier;
      },
    });
  },
};
