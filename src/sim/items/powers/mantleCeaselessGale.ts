import type { PowerImpl } from './index';

export const mantleCeaselessGale: PowerImpl = {
  id: 'ceaseless_gale',
  install({ hooks }): void {
    hooks.param('reaping_gale', 'lifeDrainWhenEmpty', { add: 0.015 });
    hooks.param('reaping_gale', 'radiusGrowth', { add: 0.15 });
    hooks.param('reaping_gale', 'radiusGrowthMax', { add: 0.9 });
    hooks.param('reaping_gale', 'bleedStacks', { add: 1 });
  },
};
