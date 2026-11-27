import { describe, expect, it } from 'vitest';
import { createPlayer } from '../src/sim/player';
import { markLabRunning } from '../src/sim/arena/state';
import { dealDamage, killEntity } from '../src/sim/combat';
import {
  DUMMY_AUTO_RANGE, DUMMY_EXCLUSION_RANGE, EXPLICIT_TARGET_SECONDS, PICK_RADIUS, isWindingUp, pickAt, selectTarget,
} from '../src/sim/targeting';
import { emptyIntent } from '../src/sim/types';
import type { Entity, InputIntent } from '../src/sim/types';
import { makeWorld, spawnFighter, spec } from './helpers/combatHarness';

const RANGE = 8;

function setup(): { w: ReturnType<typeof makeWorld>; p: Entity } {
  const w = makeWorld(32, 32);
  const p = createPlayer(w, { x: 16, y: 16 }, 'hollow');
  p.facing = 0;
  return { w, p };
}

function intent(over: Partial<InputIntent> = {}): InputIntent {
  return { ...emptyIntent(), ...over };
}

describe('pickAt', () => {
  it('returns the nearest hostile within the radius', () => {
    const { w } = setup();
    const a = spawnFighter(w, { pos: { x: 10, y: 10 } });
    spawnFighter(w, { pos: { x: 11, y: 10 } });
    w.rebuildSpatial();
    expect(pickAt(w, { x: 10.3, y: 10 }, PICK_RADIUS)).toBe(a);
  });

  it('ignores empty ground, the player, dead and friendly entities', () => {
    const { w, p } = setup();
    const dead = spawnFighter(w, { pos: { x: 5, y: 5 } });
    dead.alive = false;
    spawnFighter(w, { pos: { x: 7, y: 5 }, team: 'player' });
    w.rebuildSpatial();
    expect(pickAt(w, { x: 5, y: 5 }, PICK_RADIUS)).toBeNull();
    expect(pickAt(w, { x: 7, y: 5 }, PICK_RADIUS)).toBeNull();
    expect(pickAt(w, p.pos, PICK_RADIUS)).toBeNull();
    expect(pickAt(w, { x: 2, y: 2 }, PICK_RADIUS)).toBeNull();
  });
});

describe('selectTarget: scored auto-target', () => {
  it('returns null and clears targetId when nothing is in range', () => {
    const { w, p } = setup();
    spawnFighter(w, { pos: { x: 16 + RANGE + 2, y: 16 } });
    w.rebuildSpatial();
    p.player!.targetId = 99;
    expect(selectTarget(w, p, intent(), RANGE)).toBeNull();
    expect(p.player!.targetId).toBeNull();
  });

  it('prefers enemies in the move direction over a closer one behind', () => {
    const { w, p } = setup();
    const ahead = spawnFighter(w, { pos: { x: 19, y: 16 } });
    const behind = spawnFighter(w, { pos: { x: 14, y: 16 } });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent({ move: { x: 1, y: 0 } }), RANGE)).toBe(ahead);
    expect(p.player!.targetId).toBe(ahead.id);
    // Moving the other way flips the choice (clearly better candidate beats the sticky bonus).
    expect(selectTarget(w, p, intent({ move: { x: -1, y: 0 } }), RANGE)).toBe(behind);
  });

  it('uses the facing when idle and the free aim (mouse) when present', () => {
    const { w, p } = setup();
    const east = spawnFighter(w, { pos: { x: 19, y: 16 } });
    const south = spawnFighter(w, { pos: { x: 16, y: 19 } });
    w.rebuildSpatial();
    p.facing = 0;
    expect(selectTarget(w, p, intent(), RANGE)).toBe(east);
    p.player!.targetId = null;
    expect(selectTarget(w, p, intent({ aim: { x: 0, y: 1 }, move: { x: 1, y: 0 } }), RANGE)).toBe(south);
  });

  it('gives a bonus to enemies that are winding up (telegraph or wind-up anim)', () => {
    const { w, p } = setup();
    const near = spawnFighter(w, { pos: { x: 18, y: 16 } });
    const threat = spawnFighter(w, { pos: { x: 19, y: 16 } });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent(), RANGE)).toBe(near);
    p.player!.targetId = null;
    w.addTelegraph({ ownerId: threat.id, shape: 'cone', pos: { ...threat.pos }, dir: Math.PI, radius: 1.4, halfAngle: 0.6, duration: 0.55, team: 'enemy', danger: 'normal' });
    expect(isWindingUp(w, threat)).toBe(true);
    expect(isWindingUp(w, near)).toBe(false);
    expect(selectTarget(w, p, intent(), RANGE)).toBe(threat);
  });

  it('never auto-picks the training dummy while another hostile is within range + 2, but targets a lone dummy', () => {
    const { w, p } = setup();
    const dummy = spawnFighter(w, { kind: 'dummy', pos: { x: 17.5, y: 16 } });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent(), RANGE)).toBe(dummy);
    // A husk just outside auto-target range (but within range + 2) still excludes the dummy.
    const husk = spawnFighter(w, { pos: { x: 16 + RANGE + DUMMY_EXCLUSION_RANGE - 0.5, y: 16 } });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent(), RANGE)).toBeNull();
    expect(p.player!.targetId).toBeNull();
    // Even as the current (sticky) target the dummy loses to a far husk in range.
    p.player!.targetId = dummy.id;
    husk.pos.x = 16 + RANGE - 0.5;
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent(), RANGE)).toBe(husk);
    // Husk beyond range + 2: the dummy is fair game again.
    husk.pos.x = 16 + RANGE + DUMMY_EXCLUSION_RANGE + 0.5;
    w.rebuildSpatial();
    p.player!.targetId = null;
    expect(selectTarget(w, p, intent(), RANGE)).toBe(dummy);
  });

  it('explicit tap-selection still picks the dummy while enemies are near', () => {
    const { w, p } = setup();
    const dummy = spawnFighter(w, { kind: 'dummy', pos: { x: 19, y: 16 } });
    spawnFighter(w, { pos: { x: 17.5, y: 16 } });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent({ selectAt: { x: 19, y: 16.2 } }), RANGE)).toBe(dummy);
    expect(selectTarget(w, p, intent(), RANGE)).toBe(dummy);
  });

  it('hysteresis: keeps the current target against a marginally better one and up to range + 1', () => {
    const { w, p } = setup();
    const a = spawnFighter(w, { pos: { x: 20, y: 16 } });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent(), RANGE)).toBe(a);
    const b = spawnFighter(w, { pos: { x: 19.5, y: 16 } });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent(), RANGE)).toBe(a);
    // A clearly better candidate takes over.
    const c = spawnFighter(w, { pos: { x: 17.2, y: 16 } });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent(), RANGE)).toBe(c);
    expect(b.alive).toBe(true);

    // A lone current target beyond range stays until range + 1.
    const w2 = setup();
    const far = spawnFighter(w2.w, { pos: { x: 16 + RANGE - 0.5, y: 16 } });
    w2.w.rebuildSpatial();
    expect(selectTarget(w2.w, w2.p, intent(), RANGE)).toBe(far);
    far.pos.x = 16 + RANGE + 0.6;
    w2.w.rebuildSpatial();
    expect(selectTarget(w2.w, w2.p, intent(), RANGE)).toBe(far);
    far.pos.x = 16 + RANGE + 1.2;
    w2.w.rebuildSpatial();
    expect(selectTarget(w2.w, w2.p, intent(), RANGE)).toBeNull();
  });

  it('drops dead targets', () => {
    const { w, p } = setup();
    const a = spawnFighter(w, { pos: { x: 18, y: 16 } });
    const b = spawnFighter(w, { pos: { x: 20, y: 16 } });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent(), RANGE)).toBe(a);
    a.alive = false;
    expect(selectTarget(w, p, intent(), RANGE)).toBe(b);
  });
});

describe('selectTarget: explicit selection', () => {
  it('a tapped enemy overrides auto-targeting for 6 s, then auto-targeting resumes', () => {
    const { w, p } = setup();
    const near = spawnFighter(w, { pos: { x: 17.5, y: 16 } });
    const far = spawnFighter(w, { pos: { x: 22, y: 19 } });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent({ selectAt: { x: 22.2, y: 19.1 } }), RANGE)).toBe(far);
    expect(p.player!.explicitTargetUntil).toBeCloseTo(EXPLICIT_TARGET_SECONDS, 9);
    w.time = 5.9;
    expect(selectTarget(w, p, intent(), RANGE)).toBe(far);
    w.time = 6.01;
    expect(selectTarget(w, p, intent(), RANGE)).toBe(near);
  });

  it('tapping empty ground clears the explicit selection', () => {
    const { w, p } = setup();
    const near = spawnFighter(w, { pos: { x: 17.5, y: 16 } });
    const far = spawnFighter(w, { pos: { x: 22, y: 19 } });
    w.rebuildSpatial();
    selectTarget(w, p, intent({ selectAt: { ...far.pos } }), RANGE);
    expect(selectTarget(w, p, intent({ selectAt: { x: 3, y: 3 } }), RANGE)).toBe(near);
    expect(p.player!.explicitTargetUntil).toBe(0);
  });

  it('an explicit target that dies falls back to auto-targeting', () => {
    const { w, p } = setup();
    const near = spawnFighter(w, { pos: { x: 17.5, y: 16 } });
    const far = spawnFighter(w, { pos: { x: 22, y: 16 } });
    w.rebuildSpatial();
    selectTarget(w, p, intent({ selectAt: { ...far.pos } }), RANGE);
    far.alive = false;
    expect(selectTarget(w, p, intent(), RANGE)).toBe(near);
    expect(p.player!.explicitTargetUntil).toBe(0);
  });

  it('can select an enemy beyond the auto-target range', () => {
    const { w, p } = setup();
    const far = spawnFighter(w, { pos: { x: 16 + RANGE + 3, y: 16 } });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent({ selectAt: { ...far.pos } }), RANGE)).toBe(far);
    expect(selectTarget(w, p, intent(), RANGE)).toBe(far);
  });
});

describe('selectTarget: combat lull and deaths', () => {
  function labSetup(phase: 'intro' | 'intermission' | 'fighting' | 'victory' | 'defeat') {
    const { w, p } = setup();
    markLabRunning(w);
    w.director.phase = phase;
    const dummy = spawnFighter(w, { kind: 'dummy', pos: { x: 17.5, y: 16 } });
    w.rebuildSpatial();
    return { w, p, dummy };
  }

  for (const phase of ['intro', 'intermission', 'victory', 'defeat'] as const) {
    it(`acquires nothing during ${phase} unless the player attacks`, () => {
      const { w, p, dummy } = labSetup(phase);
      p.player!.targetId = dummy.id;
      expect(selectTarget(w, p, intent(), RANGE)).toBeNull();
      expect(p.player!.targetId).toBeNull();
      expect(selectTarget(w, p, intent({ attackHeld: true }), RANGE)).toBe(dummy);
      expect(selectTarget(w, p, intent({ abilityPressed: [false, true, false] }), RANGE)).toBe(dummy);
      expect(selectTarget(w, p, intent(), RANGE)).toBeNull();
    });
  }

  it('keeps the target while an attack action is still running after the button is released', () => {
    const { w, p, dummy } = labSetup('intermission');
    expect(selectTarget(w, p, intent({ attackPressed: true }), RANGE)).toBe(dummy);
    p.action = { spec: { id: 'revenant.cleave.1', anim: 'attack1', duration: 0.48, moveMult: 0.25, turnRate: 14, cancelAfter: 1 }, t: 0.1, duration: 0.48, nextMarker: 0, aim: { x: 1, y: 0 }, aimPoint: null, targetId: dummy.id, data: {} };
    expect(selectTarget(w, p, intent(), RANGE)).toBe(dummy);
  });

  it('a dummy beyond melee reach is never auto-picked: a tapped Leap between waves goes forward', () => {
    const { w, p, dummy } = labSetup('intro');
    dummy.pos.x = 16 + DUMMY_AUTO_RANGE + 2.5; // ~6 u away, inside auto-target range
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent({ abilityPressed: [true, false, false] }), RANGE)).toBeNull();
    expect(selectTarget(w, p, intent({ attackHeld: true }), RANGE)).toBeNull();
    // Walk up to it and swing: within melee reach the dummy is faced as before.
    dummy.pos.x = 16 + DUMMY_AUTO_RANGE - 0.5;
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent({ attackHeld: true }), RANGE)).toBe(dummy);
    // A tap on it still selects it from anywhere.
    dummy.pos.x = 23;
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent({ selectAt: { x: 23, y: 16 } }), RANGE)).toBe(dummy);
  });

  it('explicit selection works during a lull', () => {
    const { w, p, dummy } = labSetup('intermission');
    expect(selectTarget(w, p, intent({ selectAt: { x: 17.5, y: 16 } }), RANGE)).toBe(dummy);
    expect(selectTarget(w, p, intent(), RANGE)).toBe(dummy);
  });

  it('auto-targets normally while fighting, and in worlds that never ran the lab', () => {
    const { w, p, dummy } = labSetup('fighting');
    expect(selectTarget(w, p, intent(), RANGE)).toBe(dummy);
    const plain = setup();
    const d2 = spawnFighter(plain.w, { kind: 'dummy', pos: { x: 17.5, y: 16 } });
    plain.w.rebuildSpatial();
    expect(plain.w.director.phase).toBe('intro');
    expect(selectTarget(plain.w, plain.p, intent(), RANGE)).toBe(d2);
  });

  it('a target that dies is cleared from PlayerState.targetId at once (explicit lock too)', () => {
    const { w, p } = setup();
    const husk = spawnFighter(w, { pos: { x: 17.5, y: 16 }, life: 5 });
    w.rebuildSpatial();
    expect(selectTarget(w, p, intent({ selectAt: { x: 17.5, y: 16 } }), RANGE)).toBe(husk);
    expect(p.player!.explicitTargetUntil).toBeGreaterThan(w.time);
    dealDamage(w, p, husk, spec({ base: { physical: 50 } }));
    expect(husk.alive).toBe(false);
    expect(p.player!.targetId).toBeNull();
    expect(p.player!.explicitTargetUntil).toBe(0);
    const other = spawnFighter(w, { pos: { x: 18, y: 16 } });
    p.player!.targetId = other.id;
    killEntity(w, husk, null, null); // already dead: no effect on an unrelated target
    expect(p.player!.targetId).toBe(other.id);
  });
});
