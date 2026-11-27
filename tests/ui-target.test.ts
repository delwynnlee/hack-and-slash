import { describe, expect, it } from 'vitest';
import { DUMMY_CLEAR_RADIUS, DUMMY_HIT_WINDOW, isExplicitTarget, shownTarget } from '../src/ui/hud/targetRule';
import { makeWorld, spawnFighter, spawnPlayer } from './helpers/combatHarness';

function setup() {
  const w = makeWorld(40, 40);
  const p = spawnPlayer(w, { pos: { x: 10, y: 10 } });
  const foe = spawnFighter(w, { pos: { x: 12, y: 10 } });
  const dummy = spawnFighter(w, { kind: 'dummy', team: 'neutral', pos: { x: 11, y: 11 } });
  w.time = 20;
  return { w, p, foe, dummy };
}

describe('target frame / marker rule (creative note 5)', () => {
  it('shows a living enemy target', () => {
    const { w, p, foe } = setup();
    expect(w.player()).toBe(p);
    p.player!.targetId = foe.id;
    expect(shownTarget(w)).toBe(foe);
  });

  it('hides with no target, a dead or removed target, or a dead player', () => {
    const { w, p, foe } = setup();
    expect(shownTarget(w)).toBeUndefined();
    p.player!.targetId = foe.id;
    foe.alive = false;
    expect(shownTarget(w)).toBeUndefined();
    foe.alive = true;
    foe.remove = true;
    expect(shownTarget(w)).toBeUndefined();
    foe.remove = false;
    p.alive = false;
    expect(shownTarget(w)).toBeUndefined();
    p.alive = true;
    p.player!.targetId = 99999;
    expect(shownTarget(w)).toBeUndefined();
  });

  it('never shows an auto-targeted training dummy the player is not hitting', () => {
    const { w, p, foe, dummy } = setup();
    p.player!.targetId = dummy.id;
    foe.remove = true; // between waves: no hostiles around
    expect(shownTarget(w)).toBeUndefined();
  });

  it('shows the dummy when the player explicitly selected it', () => {
    const { w, p, dummy } = setup();
    p.player!.targetId = dummy.id;
    p.player!.explicitTargetUntil = w.time + 3;
    expect(shownTarget(w)).toBe(dummy);
    expect(isExplicitTarget(w)).toBe(true);
  });

  it('shows the dummy while the player is hitting it with no other hostile within 8 u', () => {
    const { w, p, foe, dummy } = setup();
    p.player!.targetId = dummy.id;
    dummy.health!.lastDamagedAt = w.time - 0.5;
    // A husk 2 u away: the frame must not claim the dummy is the foe.
    expect(shownTarget(w)).toBeUndefined();
    foe.pos.x = p.pos.x + DUMMY_CLEAR_RADIUS + 0.5;
    expect(shownTarget(w)).toBe(dummy);
    foe.pos.x = 12;
    foe.alive = false;
    expect(shownTarget(w)).toBe(dummy);
    // Stopped hitting it.
    dummy.health!.lastDamagedAt = w.time - DUMMY_HIT_WINDOW - 0.1;
    expect(shownTarget(w)).toBeUndefined();
    expect(isExplicitTarget(w)).toBe(false);
  });
});
