import { describe, expect, it } from 'vitest';
import { canStartAction, startAction } from '../src/sim/actions';
import {
  applyStatus, damageDealtFactor, damageTakenFactor, getStatus, hasStatus, isStunned, moveSpeedFactor, removeStatus,
} from '../src/sim/status';
import type { GameEvents } from '../src/sim/types';
import { actionSpec, fxOfType, makeWorld, runFor, runSteps, spawnFighter, spawnPlayer } from './helpers/combatHarness';

function record<K extends keyof GameEvents>(w: ReturnType<typeof makeWorld>, type: K): GameEvents[K][] {
  const out: GameEvents[K][] = [];
  w.events.on(type, (ev) => out.push(ev));
  return out;
}

describe('applying statuses', () => {
  it('creates an instance, emits fx and statusApplied', () => {
    const w = makeWorld();
    const src = spawnPlayer(w), t = spawnFighter(w);
    const applied = record(w, 'statusApplied');
    const inst = applyStatus(w, t, src, 'burn', 2, 3)!;
    expect(inst).toMatchObject({ id: 'burn', sourceId: src.id, stacks: 1, remaining: 2, duration: 2, magnitude: 3 });
    expect(hasStatus(t, 'burn')).toBe(true);
    expect(getStatus(t, 'burn')).toBe(inst);
    expect(applied).toEqual([{ target: t, source: src, status: 'burn' }]);
    expect(fxOfType(w.drainFx(), 'status')).toEqual([{ type: 'status', entityId: t.id, status: 'burn', applied: true }]);
  });

  it('rejects dead targets and non-positive durations', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    expect(applyStatus(w, t, null, 'burn', 0, 3)).toBeNull();
    t.alive = false;
    expect(applyStatus(w, t, null, 'burn', 2, 3)).toBeNull();
  });

  it('bleed stacks to 5, refreshes duration and keeps the highest magnitude', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    applyStatus(w, t, null, 'bleed', 3, 2);
    runFor(w, 1);
    for (let i = 0; i < 6; i++) applyStatus(w, t, null, 'bleed', 3, i === 2 ? 4 : 1);
    const b = getStatus(t, 'bleed')!;
    expect(b.stacks).toBe(5);
    expect(b.remaining).toBeCloseTo(3, 6);
    expect(b.magnitude).toBe(4);
    expect(t.statuses.filter((s) => s.id === 'bleed')).toHaveLength(1);
  });

  it('poison stacks to 10; burn and other statuses never stack', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    for (let i = 0; i < 12; i++) applyStatus(w, t, null, 'poison', 3, 1);
    expect(getStatus(t, 'poison')!.stacks).toBe(10);
    applyStatus(w, t, null, 'burn', 2, 5);
    applyStatus(w, t, null, 'burn', 4, 3);
    const burn = getStatus(t, 'burn')!;
    expect(burn.stacks).toBe(1);
    expect(burn.magnitude).toBe(5);
    expect(burn.remaining).toBe(4);
  });

  it('removeStatus removes and emits the expiry fx', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    applyStatus(w, t, null, 'slow', 2, 0.5);
    w.drainFx();
    removeStatus(w, t, 'slow');
    expect(hasStatus(t, 'slow')).toBe(false);
    expect(fxOfType(w.drainFx(), 'status')[0]).toMatchObject({ status: 'slow', applied: false });
  });
});

describe('modifier statuses', () => {
  it('chill is a fixed 30 % slow; slow uses magnitude; the strongest slow applies', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    expect(moveSpeedFactor(t)).toBe(1);
    applyStatus(w, t, null, 'chill', 2, 0.9);
    expect(moveSpeedFactor(t)).toBeCloseTo(0.7, 9);
    applyStatus(w, t, null, 'slow', 2, 0.5);
    expect(moveSpeedFactor(t)).toBeCloseTo(0.5, 9);
    removeStatus(w, t, 'slow');
    applyStatus(w, t, null, 'slow', 2, 0.1);
    expect(moveSpeedFactor(t)).toBeCloseTo(0.7, 9);
  });

  it('stun stops movement and actions and interrupts the current action', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    const ended: boolean[] = [];
    startAction(w, t, actionSpec(), { onEnd: (_w, _e, _i, interrupted) => ended.push(interrupted) });
    applyStatus(w, t, null, 'stun', 1.5, 0);
    expect(isStunned(t)).toBe(true);
    expect(ended).toEqual([true]);
    expect(t.action).toBeNull();
    expect(moveSpeedFactor(t)).toBe(0);
    expect(canStartAction(t)).toBe(false);
    runFor(w, 1.6);
    expect(isStunned(t)).toBe(false);
    expect(canStartAction(t)).toBe(true);
  });

  it('damage taken: shock +10 %, vulnerable default 0.2, fortify subtracts', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    applyStatus(w, t, null, 'shock', 2, 0.9);
    expect(damageTakenFactor(t)).toBeCloseTo(1.1, 9);
    applyStatus(w, t, null, 'vulnerable', 4, 0);
    expect(damageTakenFactor(t)).toBeCloseTo(1.1 * 1.2, 9);
    applyStatus(w, t, null, 'fortify', 4, 0.3);
    expect(damageTakenFactor(t)).toBeCloseTo(1.1 * 1.2 * 0.7, 9);
  });

  it('damage dealt: enrage adds, weaken subtracts', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    applyStatus(w, t, null, 'enrage', 2, 0.3);
    applyStatus(w, t, null, 'weaken', 2, 0.5);
    expect(damageDealtFactor(t)).toBeCloseTo(1.3 * 0.5, 9);
  });

  it('expires after its duration with an expiry fx', () => {
    const w = makeWorld();
    const t = spawnFighter(w);
    applyStatus(w, t, null, 'vulnerable', 1, 0.2);
    w.drainFx();
    runFor(w, 0.95);
    expect(hasStatus(t, 'vulnerable')).toBe(true);
    runFor(w, 0.1);
    expect(hasStatus(t, 'vulnerable')).toBe(false);
    expect(fxOfType(w.drainFx(), 'status')).toEqual([{ type: 'status', entityId: t.id, status: 'vulnerable', applied: false }]);
  });
});

describe('damage over time', () => {
  it('bleed ticks every 0.5 s for magnitude × stacks × 0.5 and bypasses armour', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { life: 100, stats: { armor: 1000 } });
    applyStatus(w, t, null, 'bleed', 3, 2, 2);
    runFor(w, 0.49);
    expect(t.health!.hp).toBe(100);
    runFor(w, 0.02);
    expect(t.health!.hp).toBeCloseTo(98, 9);
    runFor(w, 3);
    // 6 ticks of 2 over 3 s
    expect(t.health!.hp).toBeCloseTo(88, 9);
    expect(hasStatus(t, 'bleed')).toBe(false);
  });

  it('burn is fire damage reduced by fire resistance', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { life: 100, stats: { resFire: 0.5 } });
    applyStatus(w, t, null, 'burn', 2, 4);
    runFor(w, 2.05);
    // 4 ticks × 2 fire × 0.5
    expect(t.health!.hp).toBeCloseTo(96, 9);
  });

  it('ticks are DoT hits: status text, damageTaken, no hit fx/hitLanded/flash/stagger/knockback', () => {
    const w = makeWorld();
    const src = spawnPlayer(w, { stats: { critChance: 1, damage: 5 } });
    const t = spawnFighter(w, { poise: 10 });
    applyStatus(w, t, src, 'poison', 1, 4);
    w.drainFx();
    const landed = record(w, 'hitLanded'), taken = record(w, 'damageTaken');
    runFor(w, 0.55);
    const fx = w.drainFx();
    expect(fxOfType(fx, 'hit')).toHaveLength(0);
    expect(fxOfType(fx, 'text')).toEqual([expect.objectContaining({ kind: 'status', text: '2' })]);
    expect(landed).toHaveLength(0);
    expect(taken).toHaveLength(1);
    expect(taken[0].result.crit).toBe(false);
    expect(taken[0].source).toBe(src);
    expect(t.vis.hitFlash).toBe(0);
    expect(t.poise!.current).toBe(10);
    expect(w.hitstop).toBe(0);
    // Unscaled: the source's +500 % damage does not apply to the tick.
    expect(t.health!.hp).toBe(98);
  });

  it('a DoT kill is credited to the applier', () => {
    const w = makeWorld();
    const p = spawnPlayer(w);
    const t = spawnFighter(w, { life: 3 });
    const killed = record(w, 'killed');
    applyStatus(w, t, p, 'bleed', 5, 4);
    runSteps(w, 120);
    expect(t.alive).toBe(false);
    expect(killed).toHaveLength(1);
    expect(killed[0].killer).toBe(p);
    expect(p.player!.stats.kills).toBe(1);
    expect(t.statuses).toHaveLength(0);
  });

  it('refreshing keeps the tick cadence', () => {
    const w = makeWorld();
    const t = spawnFighter(w, { life: 100 });
    applyStatus(w, t, null, 'burn', 1, 2);
    runFor(w, 0.3);
    applyStatus(w, t, null, 'burn', 1, 2);
    runFor(w, 0.25);
    expect(t.health!.hp).toBeCloseTo(99, 9);
  });
});
