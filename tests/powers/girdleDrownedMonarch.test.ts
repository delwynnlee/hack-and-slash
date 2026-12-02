import { describe, expect, it } from 'vitest';
import { BARRIER_DECAY_PER_SECOND, updateVitals } from '../../src/sim/combat';
import { applyLoadout } from '../../src/sim/hero/loadout';
import { syncHeroPowers } from '../../src/sim/items/powers';
import { heroEquipped } from '../../src/sim/loot/hero';
import { drinkPotion, potionHealAmount } from '../../src/sim/player/potion';
import { getStatus, removeStatus } from '../../src/sim/status';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { powerWorld } from '../helpers/powers';

describe('Girdle of the Drowned Monarch', () => {
  it.each([25, 33, 40])('an Ichor Flask grants %i%% of its whole heal as a normally decaying barrier', barrier => {
    const { w, hero, foe } = powerWorld();
    const equipped = heroEquipped(hero)!;
    const level = hero.player!.level;
    const charges = hero.player!.potionMax;
    const belt = { ...sampleNamedItem('drownedMonarch'), powerRolls: { barrier } };
    applyLoadout(hero, { ...equipped, belt }, level);
    syncHeroPowers(w, hero);
    expect(hero.player!.potionMax).toBe(charges + 1);

    const health = hero.health!;
    w.events.emit('potionDrunk', { entity: foe, healed: 40 });
    expect(drinkPotion(w, hero)).toBe('rejected');
    expect(health.barrier).toBe(0);
    expect(getStatus(hero, 'fortify')).toBeUndefined();

    health.hp = 1;
    const heal = potionHealAmount(hero);
    const shield = heal * barrier / 100;
    const rng = w.rng.state;
    expect(drinkPotion(w, hero)).toBe('done');
    expect(health.barrier).toBeCloseTo(shield);
    expect(getStatus(hero, 'fortify')).toMatchObject({ remaining: 2 });
    w.events.emit('potionDrunk', { entity: hero, healed: heal });
    expect(health.barrier).toBeCloseTo(2 * shield);
    expect(w.rng.state).toBe(rng);

    // The M2 ruling uses ordinary continuous decay even beyond the sixth second.
    for (let i = 0; i < 420; i++) updateVitals(w, 1 / 60);
    expect(health.barrier).toBeCloseTo(2 * shield * (1 - BARRIER_DECAY_PER_SECOND / 60) ** 420);
    applyLoadout(hero, equipped, level);
    syncHeroPowers(w, hero);
    expect(hero.player!.potionMax).toBe(charges);
    const left = health.barrier;
    removeStatus(w, hero, 'fortify');
    w.events.emit('potionDrunk', { entity: hero, healed: heal });
    expect(health.barrier).toBe(left);
    expect(getStatus(hero, 'fortify')).toBeUndefined();
  });
});
