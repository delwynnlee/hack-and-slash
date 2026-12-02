import type { PowerImpl } from './index';
import { addBarrier, fortify } from './kit';

export const girdleDrownedMonarch: PowerImpl = {
  id: 'drowned_monarch',
  install({ hooks, rolls }): void {
    const fraction = (rolls.barrier ?? 25) / 100;
    hooks.proc({
      id: 'drowned_monarch', event: 'potionDrunk', icd: 0,
      effect(w, owner, { healed }) {
        addBarrier(w, owner, healed * fraction);
        fortify(w, owner, 2);
      },
    });
  },
};
