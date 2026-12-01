/**
 * Gravewalker's Treads — power `gravewalkers_treads` (SPEC §3.7–3.8). OWNER: A1 (M2_PLAN §4.5: this file and src/sim/items/powers/gravewalkersTreads.ts).
 *
 * Inc 3 W0 pin (lead): the power is a registered stub that installs nothing. Replace this file with the SPEC §3.8 power
 * test (C3): the trigger fires on the right event and condition; each ICD holds (two triggers inside it give one effect);
 * the ICD survives a world swap, unequip / re-equip and resume (PowerClock export / import); the recursion guard ('proc'
 * tag, procDepth, no self-retrigger, the 64-per-step budget); unequip leaves no handler or modifier (entity hash back to
 * baseline); rolls stay in range; RNG draws counted for determinism. Harness: tests/helpers/powers.ts.
 */
import { describe, expect, it } from 'vitest';
import { NAMED } from '../../src/content/items/named';
import { hitHooksOf } from '../../src/sim/hitHooks';
import { POWER_IMPLS } from '../../src/sim/items/powers';
import { gravewalkersTreads } from '../../src/sim/items/powers/gravewalkersTreads';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { countingCtx, powerWorld } from '../helpers/powers';

describe('Gravewalker\'s Treads (W0 stub, A1)', () => {
  it('is the registry entry of its named item', () => {
    const def = NAMED.find((n) => n.powerId === 'gravewalkers_treads');
    expect(def).toBeDefined();
    expect(gravewalkersTreads.id).toBe('gravewalkers_treads');
    expect(POWER_IMPLS[def!.powerId]).toBe(gravewalkersTreads);
  });

  it('W0 stub: install registers nothing (no proc, hit or cost hook, no ability param)', () => {
    const { w, hero } = powerWorld();
    const { ctx, counts } = countingCtx(w, hero, sampleNamedItem('gravewalkersTreads'));
    gravewalkersTreads.install(ctx);
    expect(counts).toEqual({ procs: 0, hits: 0, costs: 0, params: 0 });
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    ctx.hooks.removeAll();
  });
});
