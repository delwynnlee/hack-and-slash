import { clamp } from '../../../core/math';
import { HOOK_ORDER, type Handle } from '../../hitHooks';
import type { PowerImpl } from './index';
import { addPowerModifier, after } from './kit';

/** One empowered strike per dodge, including every target hit by that strike. */
export const gravewalkersTreads: PowerImpl = {
  id: 'gravewalkers_treads',
  install(ctx) {
    const multiplier = 1 + clamp(ctx.rolls.more ?? 50, 50, 70) / 100;
    let armedUntil = -Infinity;
    let speed: Handle | undefined;
    let speedExpiry: Handle | undefined;

    ctx.hooks.proc({
      id: 'gravewalkers_treads.dodge', event: 'dodged', icd: 0,
      effect(w) {
        armedUntil = w.time + 1.5;
        speed ??= addPowerModifier(ctx, 'moveSpeed', 'increased', 0.15);
        speedExpiry?.remove();
        speedExpiry = after(ctx, 2, () => {
          speed?.remove();
          speed = undefined;
        });
      },
    });
    ctx.hooks.hit({
      id: 'gravewalkers_treads.strike', order: HOOK_ORDER.more,
      outgoing(w, _owner, hit) {
        const { spec } = hit;
        if (w.time >= armedUntil || spec.unscaled || (spec.procDepth ?? 0) > 0 ||
          spec.tags.includes('proc') || spec.tags.includes('dot')) return;
        if (!spec.abilityId && !spec.tags.includes('attack') && !spec.tags.includes('spell')) return;
        hit.more *= multiplier;
        hit.stagger += 40;
      },
    });
    ctx.hooks.proc({
      id: 'gravewalkers_treads.spend', event: 'strikeResolved', icd: 0,
      condition: (w) => w.time < armedUntil,
      effect() { armedUntil = -Infinity; },
    });
  },
};
