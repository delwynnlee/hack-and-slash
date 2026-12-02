import { describe, expect, it } from 'vitest';
import { abilityCost } from '../../src/sim/abilities/cost';
import { EARTHSPLITTER_DEF } from '../../src/sim/abilities/revenant/earthsplitter';
import { REAPING_GALE_DEF } from '../../src/sim/abilities/revenant/reapingGale';
import { interruptAction, updateActions } from '../../src/sim/actions';
import { dealDamage } from '../../src/sim/combat';
import { previewHitTotal } from '../../src/sim/damage';
import { costHooksOf, hitHooksOf } from '../../src/sim/hitHooks';
import { installPowers } from '../../src/sim/items/powers';
import { canAfford, castSlot } from '../../src/sim/player/slots';
import { SIM_DT, stepWorld } from '../../src/sim/step';
import { emptyIntent } from '../../src/sim/types';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { spec } from '../helpers/combatHarness';
import { powerWorld } from '../helpers/powers';

describe('The Sanguine Pact', () => {
  it.each([[0.5, 40], [0.7, 30]])('honours the cost and damage rolls (%s, %s)', (costRoll, more) => {
    const { w, hero, foe } = powerWorld();
    const ring = sampleNamedItem('sanguinePact');
    installPowers(w, hero, { ring1: { ...ring, powerRolls: { cost: costRoll, more } } });
    hero.stats!.setBase('resourceCostReduction', 0.2);
    for (const costKind of ['rage', 'mana'] as const) {
      const cost = abilityCost(hero, { ...EARTHSPLITTER_DEF, costKind });
      expect(cost.kind).toBe('life');
      expect(cost.amount).toBeCloseTo(hero.health!.max * 35 * 0.8 * costRoll / 100);
    }

    // All non-blood components convert before their own type's scaling.
    hero.resource!.current = 0;
    hero.stats!.setBase('bloodDamage', 0.5);
    const raw = { physical: 50, fire: 30, blood: 20 };
    const hit = spec({ abilityId: 'reaping_gale', base: raw, paidWithLife: true });
    hero.health!.hp = 20;
    const state = w.rng.state;
    const preview = previewHitTotal(w, hero, foe, hit, null);
    expect(w.rng.state).toBe(state);
    expect(hero.health!.hp).toBe(20);
    const dealt = dealDamage(w, hero, foe, hit)!;
    const scale = 1 + more / 100;
    expect(dealt.byType.physical).toBeCloseTo(35 * scale, 1);
    expect(dealt.byType.fire).toBeCloseTo(21 * scale, 1);
    expect(dealt.byType.blood).toBeCloseTo(44 * 1.5 * scale, 1);
    expect(dealt.total).toBe(preview);
    expect(hero.health!.hp).toBeCloseTo(20 + 0.06 * dealt.total);
    expect(w.rng.state).toBe(state);
    expect(raw).toEqual({ physical: 50, fire: 30, blood: 20 });
  });

  it('declines an unaffordable cast and refunds the actual payment on interrupt after a gear swap', () => {
    const { w, hero } = powerWorld();
    installPowers(w, hero, { ring1: sampleNamedItem('sanguinePact') });
    const cost = abilityCost(hero, EARTHSPLITTER_DEF).amount;
    hero.resource!.current = 0;
    hero.health!.hp = cost;
    expect(canAfford(hero, EARTHSPLITTER_DEF)).toBe(false);
    expect(castSlot(w, hero, 2, null, null)).toBe('blocked');
    hero.health!.hp = cost + 0.4;
    expect(castSlot(w, hero, 2, null, null)).toBe('done');
    expect(hero.health!.hp).toBe(1);
    expect(hero.resource!.current).toBe(0);
    installPowers(w, hero, {});
    interruptAction(w, hero);
    expect(hero.health!.hp).toBeCloseTo(cost + 0.4);
    expect(hero.resource!.current).toBe(0);
    expect(costHooksOf(w, hero)).toHaveLength(0);
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    expect(abilityCost(hero, EARTHSPLITTER_DEF)).toEqual({ kind: 'rage', amount: 35 });
  });

  it.each([true, false])('Earthsplitter snapshots how it paid even if the ring changes before eruption (Life=%s)', (paidLife) => {
    const { w, hero } = powerWorld();
    const equipped = { ring1: sampleNamedItem('sanguinePact') };
    hero.resource!.current = 40;
    if (paidLife) installPowers(w, hero, equipped);
    expect(castSlot(w, hero, 2, { x: 1, y: 0 }, null)).toBe('done');
    installPowers(w, hero, equipped);
    const blood: number[] = [];
    w.events.on('hitLanded', ({ source, result }) => {
      if (source === hero) blood.push(result.byType.blood ?? 0);
    });
    w.rebuildSpatial();
    updateActions(w, 0.35);
    expect(blood).toHaveLength(1);
    expect(blood[0] > 0).toBe(paidLife);
  });

  it('routes actual Reaping Gale channel hits through blood conversion and one life-steal heal per hit', () => {
    const { w, hero, foe } = powerWorld();
    hero.health!.hp = hero.health!.max * 0.5;
    hero.resource!.current = 0;
    hero.stats!.setBase('lifeRegen', 0);
    installPowers(w, hero, { ring1: sampleNamedItem('sanguinePact') });
    const hits: number[] = [];
    const heals: number[] = [];
    w.events.on('hitLanded', ({ source, target, spec, result }) => {
      if (source === hero && target === foe && spec.abilityId === 'reaping_gale') {
        expect(spec.tags).toContain('channel');
        expect(result.byType.blood).toBeGreaterThan(0);
        hits.push(result.total);
      }
    });
    w.events.on('healed', ({ target, amount }) => { if (target === hero) heals.push(amount); });
    for (let i = 0; i < 40; i++) {
      const input = emptyIntent();
      input.abilityPressed[1] = i === 0;
      input.abilityHeld[1] = true;
      stepWorld(w, input, SIM_DT);
    }
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(heals).toEqual(hits.map((total) => total * 0.06));
  });

  it('an exhausted Gale stops draining at 1 life', () => {
    const { w, hero, foe } = powerWorld();
    foe.pos = { x: hero.pos.x + 10, y: hero.pos.y };
    hero.stats!.setBase('lifeRegen', 0);
    hero.resource!.current = 0;
    installPowers(w, hero, { ring1: sampleNamedItem('sanguinePact') });
    hero.health!.hp = abilityCost(hero, REAPING_GALE_DEF).amount + 2;
    for (let i = 0; i < 100; i++) {
      const input = emptyIntent();
      input.abilityPressed[1] = i === 0;
      input.abilityHeld[1] = true;
      stepWorld(w, input, SIM_DT);
    }
    expect(hero.health!.hp).toBe(1);
    expect(hero.action).toBeNull();
  });

  it('ignores unpaid, proc, and status damage and contributes no RNG draws or persistent stat bonuses', () => {
    const { w, hero, foe } = powerWorld();
    installPowers(w, hero, { ring1: sampleNamedItem('sanguinePact') });
    hero.resource!.current = 0;
    hero.health!.hp = 25;
    const state = w.rng.state;
    const hits = [
      spec({ abilityId: 'grave_cleave' }),
      spec({ paidWithLife: true, tags: ['proc'] }),
      spec({ paidWithLife: true, procDepth: 1 }),
      spec({ paidWithLife: true, tags: ['dot'], fromStatus: 'bleed' }),
    ];
    for (const hit of hits) {
      const dealt = dealDamage(w, hero, foe, hit)!;
      expect(dealt.byType.blood ?? 0).toBe(0);
    }
    expect(hero.stats!.get('lifeSteal')).toBe(0);
    expect(hero.health!.hp).toBe(25);
    expect(w.rng.state).toBe(state);
  });
});
