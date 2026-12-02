import { clamp } from '../../../core/math';
import { DOT_TICK_INTERVAL, getStatus, removeStatus } from '../../status';
import type { StatusInstance } from '../../types';
import type { PowerImpl } from './index';
import { dealPowerDamage, targetCooldown } from './kit';

/** An enhancement belongs to this particular Bleed. Expiry, consumption and death discard it. */
const enhancements = new WeakMap<StatusInstance, { base: number; extra: number }>();

export const ninefoldHunger: PowerImpl = {
  id: 'ninefold_hunger',
  install(ctx) {
    const multiplier = clamp(ctx.rolls.burst ?? 1.2, 1.2, 1.4);
    const consume = targetCooldown(ctx, 'consume');
    ctx.hooks.proc({
      id: 'ninefold_hunger.ramp', event: 'statusApplied', icd: 0,
      condition: (_w, _owner, ev) => ev.status === 'bleed' && ev.previousStacks === 5,
      effect(_w, _owner, ev) {
        const bleed = getStatus(ev.target, 'bleed');
        if (!bleed) return;
        const previous = enhancements.get(bleed);
        const base = previous ? Math.max(previous.base, ev.appliedMagnitude ?? 0) : bleed.magnitude;
        const extra = Math.min(4, (previous?.extra ?? 0) + 1);
        enhancements.set(bleed, { base, extra });
        bleed.magnitude = base * (1 + 0.2 * extra);
      },
    });
    ctx.hooks.proc({
      id: 'ninefold_hunger.consume', event: 'hitLanded', icd: 0,
      condition(w, owner, { target, spec, result }) {
        if (result.killed || spec.tags.includes('proc') || !consume.ready(target, w.time)) return false;
        const bleed = getStatus(target, 'bleed');
        return !!bleed && bleed.sourceId === owner.id && enhancements.get(bleed)?.extra === 4;
      },
      effect(w, owner, { target }, depth) {
        const bleed = getStatus(target, 'bleed')!;
        // Match the remaining scheduled half-second ticks, including one exactly at expiry.
        const ticks = Math.max(0, 1 + Math.floor((bleed.remaining - bleed.tickTimer + 1e-6) / DOT_TICK_INTERVAL));
        const damage = bleed.stacks * bleed.magnitude * ticks * DOT_TICK_INTERVAL * multiplier;
        consume.arm(target, w.time, 1);
        removeStatus(w, target, 'bleed');
        if (damage > 0) dealPowerDamage(w, owner, target, { physical: damage }, ['dot'], depth, { unscaled: true, fromStatus: 'bleed' });
      },
    });
  },
};
