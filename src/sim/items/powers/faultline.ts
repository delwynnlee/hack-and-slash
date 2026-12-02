import { clamp } from '../../../core/math';
import { addField, inField, type FieldShape } from '../../fields';
import type { Entity } from '../../types';
import type { PowerImpl } from './index';
import { weaponAverage } from './kit';

export const faultline: PowerImpl = {
  id: 'faultline',
  install({ hooks, uid, rolls }): void {
    hooks.param('earthsplitter', 'length', { add: 4 });
    const fraction = clamp(rolls.rift ?? 25, 25, 35) / 100;
    const rifts = new Map<number, { shape: FieldShape; until: number; refunds: number }>();

    hooks.proc({
      id: 'faultline.rift', event: 'fissureOpened', icd: 0,
      effect(w, hero, { from, dir, length, width }, depth) {
        const shape: FieldShape = { kind: 'lane', from, dir, length, width };
        const handle = addField(w, {
          kind: 'rift', source: `pw:${uid}`, owner: hero, hurts: 'enemy', shape,
          duration: 3, tickEvery: 0.5,
          spec: { base: { physical: weaponAverage(hero) * fraction }, tags: ['dot', 'aoe', 'proc'],
            canCrit: false, procDepth: depth, stagger: 0, knockback: 0 },
          onEnd: (_world, field) => { rifts.delete(field.id); },
        });
        rifts.set(handle.id, { shape, until: w.time + 3, refunds: 0 });
        w.emitFx({ type: 'power', fx: 'rift', ownerId: hero.id, pos: from, radius: width / 2,
          dir: Math.atan2(dir.y, dir.x), length });
      },
    });

    function refundable(now: number, target: Entity) {
      for (const rift of rifts.values()) {
        if (now < rift.until && rift.refunds < 3 && inField(rift, target.pos, target.radius)) return rift;
      }
    }

    hooks.proc({
      id: 'faultline.refund', event: 'killed', icd: 0,
      // A depth-1 rift tick may earn a refund. Refunding emits no hit or kill.
      maxDepth: 2,
      condition: (w, hero, { target }) => target.team !== hero.team && !!refundable(w.time, target),
      effect(w, hero, { target }) {
        const slot = hero.player?.slots.find((s) => s?.abilityId === 'earthsplitter');
        const rift = refundable(w.time, target);
        if (!slot || !rift || slot.cooldown <= 0) return;
        rift.refunds++;
        slot.cooldown = Math.max(0, slot.cooldown - 1);
        if (slot.cooldown === 0) w.events.emit('cooldownCompleted', { entity: hero, abilityId: slot.abilityId });
      },
    });
  },
};
