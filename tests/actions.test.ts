import { describe, expect, it } from 'vitest';
import { actionProgress, canStartAction, inActionIframes, interruptAction, setAnim, startAction, updateActions } from '../src/sim/actions';
import { dealDamage, killEntity } from '../src/sim/combat';
import { applyStatus } from '../src/sim/status';
import { DT, actionSpec, makeWorld, runFor, runSteps, spawnFighter, spawnPlayer, spec, stepCore } from './helpers/combatHarness';

describe('startAction', () => {
  it('creates an instance, sets anim and scales duration by speedStat', () => {
    const w = makeWorld();
    const p = spawnPlayer(w, { stats: { attackSpeed: 2 } });
    w.time = 1.5;
    const inst = startAction(w, p, actionSpec({ duration: 0.48, anim: 'attack1', speedStat: 'attackSpeed' }), { targetId: 7, aim: { x: 0, y: 1 } })!;
    expect(p.action).toBe(inst);
    expect(inst.duration).toBeCloseTo(0.24, 9);
    expect(inst.t).toBe(0);
    expect(inst.targetId).toBe(7);
    expect(inst.aim).toEqual({ x: 0, y: 1 });
    expect(p.vis.anim).toBe('attack1');
    expect(p.vis.animStart).toBe(1.5);
    expect(p.vis.animDur).toBeCloseTo(0.24, 9);
  });

  it('opts.speed overrides the stat; no speedStat means speed 1; default aim = facing', () => {
    const w = makeWorld();
    const p = spawnPlayer(w, { stats: { castSpeed: 3 }, facing: Math.PI / 2 });
    expect(startAction(w, p, actionSpec({ duration: 1, speedStat: 'castSpeed' }), { speed: 0.5, force: true })!.duration).toBeCloseTo(2, 9);
    const inst = startAction(w, p, actionSpec({ duration: 1 }), { force: true })!;
    expect(inst.duration).toBe(1);
    expect(inst.aim.x).toBeCloseTo(0, 9);
    expect(inst.aim.y).toBeCloseTo(1, 9);
  });

  it('refuses when not cancelable; force interrupts with onEnd(interrupted=true)', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    const ends: boolean[] = [];
    startAction(w, e, actionSpec({ cancelAfter: 1 }), { onEnd: (_w, _e, _i, interrupted) => ends.push(interrupted) });
    expect(startAction(w, e, actionSpec({ id: 'b' }))).toBeNull();
    const b = startAction(w, e, actionSpec({ id: 'b' }), { force: true })!;
    expect(ends).toEqual([true]);
    expect(e.action).toBe(b);
  });

  it('never starts on dead entities, even forced', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    killEntity(w, e, null, null);
    expect(startAction(w, e, actionSpec(), { force: true })).toBeNull();
  });
});

describe('canStartAction', () => {
  it('true when idle; false when dead, stunned or staggered', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    expect(canStartAction(e)).toBe(true);
    applyStatus(w, e, null, 'stun', 1, 0);
    expect(canStartAction(e)).toBe(false);
    e.statuses.length = 0;
    e.poise!.staggeredUntil = 1;
    expect(canStartAction(e)).toBe(false);
    expect(canStartAction(e, false, 0.5)).toBe(false);
    expect(canStartAction(e, false, 1)).toBe(true);
    e.poise!.staggeredUntil = 0;
    e.alive = false;
    expect(canStartAction(e)).toBe(false);
  });

  it('respects cancelAfter and the dodge window', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    startAction(w, e, actionSpec({ duration: 1, cancelAfter: 0.8, dodgeCancelAfter: 0.5 }));
    runFor(w, 0.4);
    expect(canStartAction(e)).toBe(false);
    expect(canStartAction(e, true)).toBe(false);
    runFor(w, 0.15);
    expect(canStartAction(e)).toBe(false);
    expect(canStartAction(e, true)).toBe(true);
    // startAction picks the dodge window automatically for 'dodge' anims.
    expect(startAction(w, e, actionSpec({ id: 'atk' }))).toBeNull();
    expect(startAction(w, e, actionSpec({ id: 'roll', anim: 'dodge' }))).not.toBeNull();
  });

  it('dodgeCancelAfter defaults to cancelAfter', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    startAction(w, e, actionSpec({ duration: 1, cancelAfter: 0.5 }));
    runFor(w, 0.3);
    expect(canStartAction(e, true)).toBe(false);
    runFor(w, 0.25);
    expect(canStartAction(e, true)).toBe(true);
    expect(canStartAction(e)).toBe(true);
  });
});

describe('markers and lifecycle', () => {
  it('fires markers in order at the right time and ends with onEnd(false) → idle', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    const log: string[] = [];
    let updates = 0;
    startAction(w, e, actionSpec({ duration: 0.5, markers: [{ t: 0.45, id: 'hit' }, { t: 0.9, id: 'late' }] }), {
      onMarker: (_w, _e, id, inst) => log.push(`${id}@${actionProgress(inst).toFixed(2)}`),
      onUpdate: () => { updates++; },
      onEnd: (_w, _e, _i, interrupted) => log.push(`end:${interrupted}`),
    });
    runFor(w, 0.2);
    expect(log).toEqual([]);
    runFor(w, 0.05);
    expect(log).toEqual(['hit@0.47']);
    runFor(w, 0.3);
    expect(log).toEqual(['hit@0.47', 'late@0.90', 'end:false']);
    expect(e.action).toBeNull();
    expect(e.vis.anim).toBe('idle');
    expect(updates).toBeGreaterThan(20);
  });

  it('fires several markers in one big step, sorting unsorted marker lists', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    const ids: string[] = [];
    startAction(w, e, actionSpec({ duration: 1, markers: [{ t: 0.6, id: 'c' }, { t: 0.1, id: 'a' }, { t: 0.3, id: 'b' }] }), {
      onMarker: (_w, _e, id) => ids.push(id),
    });
    updateActions(w, 0.7);
    expect(ids).toEqual(['a', 'b', 'c']);
  });

  it('a marker at t = 1 fires on the final step before onEnd', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    const log: string[] = [];
    startAction(w, e, actionSpec({ duration: 0.1, markers: [{ t: 1, id: 'last' }] }), {
      onMarker: (_w, _e, id) => log.push(id), onEnd: () => log.push('end'),
    });
    runFor(w, 0.2);
    expect(log).toEqual(['last', 'end']);
  });

  it('a marker callback that replaces the action stops the old instance', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    const ids: string[] = [];
    const ends: string[] = [];
    startAction(w, e, actionSpec({ id: 'first', duration: 1, markers: [{ t: 0.1, id: 'a' }, { t: 0.2, id: 'b' }] }), {
      onMarker: (ww, ee, id) => {
        ids.push(id);
        startAction(ww, ee, actionSpec({ id: 'second', duration: 5 }), { force: true });
      },
      onEnd: (_w, _e, inst, interrupted) => ends.push(`${inst.spec.id}:${interrupted}`),
    });
    updateActions(w, 0.5);
    expect(ids).toEqual(['a']);
    expect(ends).toEqual(['first:true']);
    expect(e.action?.spec.id).toBe('second');
  });

  it('interruptAction calls onEnd(true) and returns the anim to idle', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    const ends: boolean[] = [];
    startAction(w, e, actionSpec({ anim: 'windup' }), { onEnd: (_w, _e, _i, interrupted) => ends.push(interrupted) });
    interruptAction(w, e);
    expect(ends).toEqual([true]);
    expect(e.action).toBeNull();
    expect(e.vis.anim).toBe('idle');
    interruptAction(w, e);
    expect(ends).toEqual([true]);
  });
});

describe('i-frames', () => {
  const dodge = actionSpec({ id: 'grave_step', anim: 'dodge', duration: 0.36, moveMult: 1, iframes: [0, 0.75], cancelAfter: 0.75 });

  it('a dodge is invulnerable from its first frame until 75 % of its duration', () => {
    const w = makeWorld();
    const p = spawnPlayer(w);
    w.time = 2;
    startAction(w, p, dodge);
    expect(p.invulnerableUntil).toBeCloseTo(2 + 0.27, 9);
    // Same-step hit before updateActions runs: evaded.
    expect(dealDamage(w, null, p, spec({ base: { physical: 50 } }))!.evaded).toBe(true);
    runFor(w, 0.25);
    expect(inActionIframes(p.action)).toBe(true);
    expect(dealDamage(w, null, p, spec({ base: { physical: 50 } }))!.evaded).toBe(true);
    runSteps(w, 2);
    expect(w.time).toBeGreaterThanOrEqual(2.27 - 1e-9);
    const r = dealDamage(w, null, p, spec({ base: { physical: 50 } }))!;
    expect(r.evaded).toBe(false);
    expect(p.health!.hp).toBe(70);
  });

  it('a window starting mid-action covers exactly that window', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    startAction(w, e, actionSpec({ duration: 1, iframes: [0.5, 0.8] }));
    runFor(w, 0.45);
    expect(dealDamage(w, null, e, spec({ base: { physical: 1 } }))!.evaded).toBe(false);
    runFor(w, 0.1);
    expect(dealDamage(w, null, e, spec({ base: { physical: 1 } }))!.evaded).toBe(true);
    runFor(w, 0.2);
    expect(dealDamage(w, null, e, spec({ base: { physical: 1 } }))!.evaded).toBe(true);
    runFor(w, 0.1);
    expect(dealDamage(w, null, e, spec({ base: { physical: 1 } }))!.evaded).toBe(false);
  });

  it('interrupting the action revokes its i-frames but not longer grants', () => {
    const w = makeWorld();
    const p = spawnPlayer(w);
    startAction(w, p, dodge);
    stepCore(w);
    interruptAction(w, p);
    expect(dealDamage(w, null, p, spec())!.evaded).toBe(false);
    p.invulnerableUntil = w.time + 5; // spawn grace from elsewhere
    startAction(w, p, dodge);
    interruptAction(w, p);
    expect(p.invulnerableUntil).toBeCloseTo(w.time + 5, 9);
  });

  it('i-frame bookkeeping holds across many steps at 60 Hz', () => {
    const w = makeWorld();
    const p = spawnPlayer(w);
    startAction(w, p, dodge);
    let evaded = 0;
    for (let i = 0; i < 30; i++) {
      const r = dealDamage(w, null, p, spec({ base: { physical: 0.1 } }))!;
      if (r.evaded) evaded++;
      stepCore(w, DT);
    }
    // 0.27 s of i-frames at 60 Hz = 16.2 steps → hits at steps 0..16 evade.
    expect(evaded).toBe(17);
  });
});

describe('setAnim', () => {
  it('resets animStart for one-shots but keeps looping anims in phase', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    w.time = 1;
    setAnim(w, e, 'run');
    w.time = 2;
    setAnim(w, e, 'run');
    expect(e.vis.animStart).toBe(1);
    setAnim(w, e, 'attack1', 0.5);
    expect(e.vis).toMatchObject({ anim: 'attack1', animStart: 2, animDur: 0.5 });
    w.time = 3;
    setAnim(w, e, 'attack1', 0.5);
    expect(e.vis.animStart).toBe(3);
  });
});
