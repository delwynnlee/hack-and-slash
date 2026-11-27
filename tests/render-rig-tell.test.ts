import { describe, expect, it } from 'vitest';
import { computeHumanoid, HUMANOID_BODIES, HUSK_CLAW_RAISED_AT, huskTell, resolveTrack } from '../src/render/rig/humanoid';
import { createSkeleton, J } from '../src/render/rig/skeleton';
import { rigSpec } from '../src/render/rig/specs';

const pose = (u: number) => {
  const sk = createSkeleton();
  computeHumanoid(HUMANOID_BODIES.husk, 'windup', u, u * 0.55, 0, sk);
  return sk;
};

describe('husk claw pre-tell (polish round 2, D3)', () => {
  it('has its own wind-up track, sampled on wind-up progress', () => {
    expect(resolveTrack('husk', 'windup')).not.toBeNull();
    expect(HUSK_CLAW_RAISED_AT).toBeLessThanOrEqual(0.25);
  });

  it('raises the right claw above the head within the first quarter of the wind-up and keeps it there', () => {
    const base = createSkeleton();
    computeHumanoid(HUMANOID_BODIES.husk, 'idle', 0, 0, 0, base);
    expect(base.joints[J.handR].z).toBeLessThan(base.joints[J.head].z);
    for (const u of [0.25, 0.5, 0.75, 0.99]) {
      const sk = pose(u);
      expect(sk.joints[J.handR].z).toBeGreaterThan(sk.joints[J.head].z);
    }
    // Rising from the very start (a visible change within the first 10 %).
    expect(pose(0.1).joints[J.handR].z - base.joints[J.handR].z).toBeGreaterThan(0.2);
  });

  it('the strike starts from the coiled wind-up pose (no pop at the hand-over)', () => {
    const end = pose(1);
    const strike = createSkeleton();
    computeHumanoid(HUMANOID_BODIES.husk, 'attack1', 0, 0, 0, strike);
    expect(Math.abs(strike.joints[J.handR].z - end.joints[J.handR].z)).toBeLessThan(0.05);
  });

  it('eyes flare bright from the first frame, settle, and swell back to full at the strike', () => {
    expect(huskTell(0)).toBeGreaterThanOrEqual(0.75);
    expect(huskTell(0.12)).toBeCloseTo(1, 6);
    expect(huskTell(0.4)).toBeLessThan(huskTell(0.12));
    expect(huskTell(0.4)).toBeGreaterThanOrEqual(0.7);
    expect(huskTell(0.99)).toBeGreaterThan(0.95);
    expect(huskTell(-1)).toBe(0);
    for (let p = 0; p <= 1; p += 0.02) {
      expect(huskTell(p)).toBeGreaterThanOrEqual(0);
      expect(huskTell(p)).toBeLessThanOrEqual(1);
    }
  });

  it('the husk rig carries an eye-flare glow driven by the skeleton glow', () => {
    const spec = rigSpec('husk', {});
    const eyes = spec.glows.filter((g) => g.joint === J.head && g.fromGlow);
    expect(eyes.length).toBeGreaterThan(0);
    expect(eyes.some((g) => g.light > 0)).toBe(true);
    // Idle husks do not glow.
    const idle = createSkeleton();
    computeHumanoid(HUMANOID_BODIES.husk, 'idle', 0, 1, 0, idle);
    expect(idle.glow).toBe(0);
  });
});
