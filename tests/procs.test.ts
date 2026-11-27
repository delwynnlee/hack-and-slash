import { describe, expect, it } from 'vitest';
import { dealDamage, killEntity } from '../src/sim/combat';
import { PROC_BUDGET_PER_STEP, procFiringsThisStep, registerProc } from '../src/sim/procs';
import type { DamageSpec } from '../src/sim/types';
import { makeWorld, spawnFighter, spawnPlayer, spec, stepCore } from './helpers/combatHarness';

function setup(seed = 1) {
  const w = makeWorld(16, 16, seed);
  const player = spawnPlayer(w);
  const enemy = spawnFighter(w, { life: 1e6 });
  return { w, player, enemy };
}

describe('registerProc basics', () => {
  it('fires on the owner’s events with depth + 1, and stops after remove()', () => {
    const { w, player, enemy } = setup();
    const depths: number[] = [];
    const h = registerProc(w, player, { id: 'p', event: 'hitLanded', effect: (_w, _o, _ev, depth) => depths.push(depth) });
    dealDamage(w, player, enemy, spec());
    expect(depths).toEqual([1]);
    h.remove();
    h.remove();
    dealDamage(w, player, enemy, spec());
    expect(depths).toEqual([1]);
  });

  it('only fires when the owner is the relevant participant unless participant is any', () => {
    const { w, player, enemy } = setup();
    const mine: string[] = [];
    const any: string[] = [];
    registerProc(w, player, { id: 'mine', event: 'hitLanded', effect: (_w, _o, ev) => mine.push(ev.source.kind) });
    registerProc(w, player, { id: 'any', event: 'hitLanded', participant: 'any', effect: (_w, _o, ev) => any.push(ev.source.kind) });
    const taken: string[] = [];
    registerProc(w, player, { id: 'thorns', event: 'damageTaken', effect: (_w, _o, ev) => taken.push(ev.target.kind) });
    dealDamage(w, enemy, player, spec({ base: { physical: 1 } }));
    dealDamage(w, player, enemy, spec());
    expect(mine).toEqual(['player']);
    expect(any).toEqual(['enemy', 'player']);
    expect(taken).toEqual(['player']);
  });

  it('condition filters events', () => {
    const { w, player, enemy } = setup();
    let fired = 0;
    registerProc(w, player, { id: 'big', event: 'hitLanded', condition: (_w, _o, ev) => ev.result.total >= 20, effect: () => { fired++; } });
    dealDamage(w, player, enemy, spec({ base: { physical: 10 } }));
    dealDamage(w, player, enemy, spec({ base: { physical: 25 } }));
    expect(fired).toBe(1);
  });

  it('does not fire for removed owners', () => {
    const { w, player, enemy } = setup();
    let fired = 0;
    registerProc(w, player, { id: 'x', event: 'hitLanded', effect: () => { fired++; } });
    player.remove = true;
    dealDamage(w, player, enemy, spec());
    expect(fired).toBe(0);
  });

  it('killed events (spec may be null) count as depth 0', () => {
    const { w, player, enemy } = setup();
    const depths: number[] = [];
    registerProc(w, player, { id: 'onkill', event: 'killed', effect: (_w, _o, _ev, depth) => depths.push(depth) });
    killEntity(w, enemy, player, null);
    expect(depths).toEqual([1]);
  });
});

describe('chance and internal cooldown', () => {
  it('chance 0 never fires; chance 0.3 fires about 30 % (deterministic per seed)', () => {
    const run = (seed: number): number => {
      const { w, player, enemy } = setup(seed);
      let fired = 0;
      registerProc(w, player, { id: 'c', event: 'hitLanded', chance: 0.3, effect: () => { fired++; } });
      registerProc(w, player, { id: 'never', event: 'hitLanded', chance: 0, effect: () => { throw new Error('chance 0 fired'); } });
      for (let i = 0; i < 2000; i++) { dealDamage(w, player, enemy, spec()); stepCore(w); }
      return fired;
    };
    const n = run(11);
    expect(n / 2000).toBeGreaterThan(0.26);
    expect(n / 2000).toBeLessThan(0.34);
    expect(run(11)).toBe(n);
  });

  it('respects the internal cooldown', () => {
    const { w, player, enemy } = setup();
    const times: number[] = [];
    registerProc(w, player, { id: 'icd', event: 'hitLanded', icd: 1, effect: (ww) => times.push(Math.round(ww.time * 60)) });
    for (let i = 0; i < 150; i++) { dealDamage(w, player, enemy, spec()); stepCore(w); }
    // Fires at t = 0, 1 s, 2 s (frames 0, 60, 120).
    expect(times).toEqual([0, 60, 120]);
  });
});

describe('loop protection', () => {
  it('a damaging proc that would re-trigger itself fires once per original hit (procDepth)', () => {
    const { w, player, enemy } = setup();
    let fired = 0;
    registerProc(w, player, {
      id: 'echo', event: 'hitLanded',
      effect: (ww, owner, ev, depth) => {
        fired++;
        const echo: DamageSpec = { ...spec({ base: { physical: 5 } }), procDepth: depth, tags: ['proc'] };
        dealDamage(ww, owner, ev.target, echo);
      },
    });
    const before = enemy.health!.hp;
    dealDamage(w, player, enemy, spec({ base: { physical: 10 } }));
    expect(fired).toBe(1);
    expect(before - enemy.health!.hp).toBe(15);
  });

  it('a proc that forgets procDepth still cannot re-enter itself', () => {
    const { w, player, enemy } = setup();
    let a = 0, b = 0;
    registerProc(w, player, { id: 'a', event: 'hitLanded', effect: (ww, o, ev) => { a++; dealDamage(ww, o, ev.target, spec({ base: { physical: 1 } })); } });
    registerProc(w, player, { id: 'b', event: 'hitLanded', effect: (ww, o, ev) => { b++; dealDamage(ww, o, ev.target, spec({ base: { physical: 1 } })); } });
    dealDamage(w, player, enemy, spec());
    // a → (b → (a blocked, b blocked)), then b's own top-level trigger → (a → (…blocked)) …
    expect(a).toBeLessThanOrEqual(3);
    expect(b).toBeLessThanOrEqual(3);
    expect(a).toBeGreaterThanOrEqual(1);
    expect(b).toBeGreaterThanOrEqual(1);
  });

  it('maxDepth 2 allows exactly one nested level', () => {
    const { w, player, enemy } = setup();
    const depths: number[] = [];
    registerProc(w, player, {
      id: 'deep', event: 'hitLanded', maxDepth: 2,
      effect: (ww, o, ev, depth) => {
        depths.push(depth);
        // Re-entry of the same registration is blocked; route the nested hit through a second proc.
        dealDamage(ww, o, ev.target, { ...spec(), procDepth: depth });
      },
    });
    const nested: number[] = [];
    registerProc(w, player, { id: 'watch', event: 'hitLanded', maxDepth: 2, effect: (_w, _o, ev, depth) => nested.push(depth) });
    dealDamage(w, player, enemy, spec());
    expect(depths).toEqual([1]);
    // 'watch' fires for the original hit (depth 1) and for the depth-1 echo (depth 2).
    expect(nested.sort()).toEqual([1, 2]);
  });

  it('enforces a per-step budget of 64 firings, reset each step', () => {
    const { w, player } = setup();
    const targets = Array.from({ length: 100 }, () => spawnFighter(w, { life: 1e6 }));
    let fired = 0;
    registerProc(w, player, { id: 'spam', event: 'hitLanded', effect: () => { fired++; } });
    for (const t of targets) dealDamage(w, player, t, spec());
    expect(fired).toBe(PROC_BUDGET_PER_STEP);
    expect(procFiringsThisStep(w)).toBe(PROC_BUDGET_PER_STEP);
    stepCore(w);
    for (const t of targets.slice(0, 10)) dealDamage(w, player, t, spec());
    expect(fired).toBe(PROC_BUDGET_PER_STEP + 10);
  });
});
