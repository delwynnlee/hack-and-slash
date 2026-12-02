import { clamp } from '../../../core/math';
import { dealDamage } from '../../combat';
import { HOOK_ORDER, type Handle } from '../../hitHooks';
import { DOT_TICK_INTERVAL } from '../../status';
import { powerKey } from './clock';
import type { PowerImpl } from './index';
import { every } from './kit';

const DRAIN_DURATION = 5;

export const lastMartyr: PowerImpl = {
  id: 'last_martyr',
  install(ctx): void {
    const { owner, w, clock, hooks } = ctx;
    const key = powerKey(ctx.uid, 'lastRite');
    const cooldown = clamp(ctx.rolls.lastRite ?? 120, 90, 120);
    let pool = 0;
    const drains = new Set<Handle>();
    const clearPool = (): void => {
      for (const drain of drains) drain.remove();
      drains.clear();
      pool = 0;
    };

    // Each wound gets its own five seconds. Cumulative rounding pays even a 0.1-life wound in full.
    function addDebt(amount: number): void {
      if (!(amount > 0)) return;
      pool += amount;
      const start = w.time;
      let paid = 0;
      const drain = every(ctx, DOT_TICK_INTERVAL, () => {
        const fraction = Math.min(1, (w.time - start + 1e-9) / DRAIN_DURATION);
        const due = Math.round(amount * fraction * 10) / 10;
        const tick = Math.round((due - paid) * 10) / 10;
        if (fraction === 1) {
          drain.remove();
          drains.delete(drain);
        }
        if (tick <= 0) return;
        pool = Math.max(0, pool - tick);
        paid = due;
        dealDamage(w, null, owner, {
          base: { blood: tick }, tags: ['dot', 'proc'], fromStatus: 'martyrdom',
          unscaled: true, canCrit: false, stagger: 0, knockback: 0, procDepth: 1,
        });
      });
      drains.add(drain);
    }

    hooks.hit({
      id: 'last_martyr', order: HOOK_ORDER.defer,
      incoming(_, hero, hit) {
        if (hit.spec.fromStatus === 'martyrdom' || !hero.health) return;
        hit.deferral = { fraction: 0.30, capacity: Math.max(0, hero.health.max - pool), amount: 0 };
      },
      appliedIncoming(_, _hero, hit) {
        addDebt(hit.deferral?.amount ?? 0);
      },
      lethal(_, hero) {
        if (!hero.health || !clock.ready(key, w.time)) return false;
        clock.arm(key, w.time, cooldown);
        hero.invulnerableUntil = Math.max(hero.invulnerableUntil, w.time + 2);
        clearPool();
        addDebt(hero.health.max);
        return true;
      },
      outgoing(_, _hero, hit) {
        if (hit.spec.martyrdomBonus && !hit.spec.unscaled && !(hit.spec.procDepth ?? 0)
          && !hit.spec.tags.includes('dot') && !hit.spec.tags.includes('proc')) {
          hit.more *= 1 + hit.spec.martyrdomBonus;
        }
      },
    });
    hooks.proc({
      id: 'last_martyr.spend', event: 'abilityCast', icd: 0,
      condition: (_, hero, ev) => pool > 0 && !!hero.player?.slots.some(s => s?.abilityId === ev.abilityId),
      effect(_, hero, ev) {
        if (ev.action && hero.health) ev.action.martyrdomBonus = Math.min(1, pool / hero.health.max);
        clearPool();
      },
    });
  },
};
