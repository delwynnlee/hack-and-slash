import { angleDiff, clamp, sub } from '../../../core/math';
import { attackOriginDir } from '../../damage';
import { HOOK_ORDER, type Handle } from '../../hitHooks';
import { applyKnockback } from '../../physics';
import { powerKey } from './clock';
import type { PowerImpl } from './index';
import { addPowerModifier, after } from './kit';

export const lastBastion: PowerImpl = {
  id: 'last_bastion',
  install(ctx): void {
    const { w, uid, rolls, clock, hooks } = ctx;
    const key = powerKey(uid, 'bastion');
    const cooldown = clamp(rolls.cooldown ?? 40, 30, 40);
    let activeUntil = -Infinity;
    let block: Handle | undefined;
    let restore: Handle | undefined;
    const restoreBlock = (): void => {
      block = addPowerModifier(ctx, 'blockChance', 'flat', 0.10);
    };
    if (clock.ready(key, w.time)) restoreBlock();
    else restore = after(ctx, clock.export(w.time)[key], restoreBlock);

    hooks.proc({
      id: 'last_bastion', event: 'damageTaken', icd: 0,
      condition: (_, hero, ev) => !!hero.health && !ev.result.killed && ev.result.total > 0
        && hero.health.hp < hero.health.max * 0.35 && clock.ready(key, w.time),
      effect(): void {
        activeUntil = w.time + 4;
        clock.arm(key, w.time, cooldown);
        block?.remove();
        block = undefined;
        restore?.remove();
        restore = after(ctx, cooldown, restoreBlock);
      },
    });

    const origin = { x: 0, y: 0 };
    hooks.hit({
      id: 'last_bastion', order: HOOK_ORDER.reduce,
      incoming(_, hero, hit): void {
        if (w.time >= activeUntil) return;
        hit.stagger = 0;
        if (hit.spec.tags.includes('dot')) return;
        if (attackOriginDir(hit.source, hero, hit.spec, hit.dir, origin)
          && Math.abs(angleDiff(hero.facing, Math.atan2(origin.y, origin.x))) <= Math.PI / 2) {
          hit.takenMult *= 0.4;
        }
      },
      commit(_, hero, hit): void {
        const attacker = hit.source;
        if (hit.target === hero && w.time < activeUntil && attacker?.alive && attacker.team !== hero.team
          && hit.spec.tags.includes('melee') && !hit.spec.tags.includes('dot')) {
          applyKnockback(attacker, sub(attacker.pos, hero.pos), 4);
        }
      },
    });
  },
};
