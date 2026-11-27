import { describe, expect, it } from 'vitest';
import type { AnimName } from '../src/sim/types';
import { computeHumanoid, HUMANOID_BODIES, isLoopingAnim, resolveTrack, type HumanoidStyleId } from '../src/render/rig/humanoid';
import { ease, EASE_IN, EASE_OUT, sampleTrack } from '../src/render/rig/keys';
import { dirFromAngles, lenV3, pitchV3, rollV3, solveTwoBone, v3, yawV3 } from '../src/render/rig/math3';
import { computeDummy, computeHound } from '../src/render/rig/quadruped';
import { createSkeleton, J } from '../src/render/rig/skeleton';

const ANIMS: AnimName[] = ['idle', 'run', 'attack1', 'attack2', 'attack3', 'slam', 'leap', 'spin', 'cast', 'shout', 'dodge', 'hit', 'stagger', 'death', 'windup', 'charge', 'block', 'summon', 'rise', 'recover', 'drink'];
const STYLES = Object.keys(HUMANOID_BODIES) as HumanoidStyleId[];
const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('rig math', () => {
  it('two-bone IK reaches reachable targets with exact segment lengths', () => {
    const root = v3(0, 0, 1), end = v3(0.3, 0.1, 0.3), mid = v3(), out = v3();
    solveTwoBone(root, end, 0.45, 0.45, v3(1, 0, 0), mid, out);
    expect(dist(out, end)).toBeLessThan(1e-9);
    expect(dist(root, mid)).toBeCloseTo(0.45, 9);
    expect(dist(mid, out)).toBeCloseTo(0.45, 9);
    // Bends toward the pole (+x).
    expect(mid.x).toBeGreaterThan((root.x + out.x) / 2);
  });

  it('two-bone IK clamps unreachable targets along the chain direction', () => {
    const root = v3(0, 0, 0), end = v3(5, 0, 0), mid = v3(), out = v3();
    solveTwoBone(root, end, 0.3, 0.3, v3(0, 0, 1), mid, out);
    expect(out.x).toBeLessThanOrEqual(0.6);
    expect(out.x).toBeGreaterThan(0.59);
    expect(Number.isFinite(mid.z)).toBe(true);
  });

  it('two-bone IK survives degenerate input (target on root, pole parallel)', () => {
    const mid = v3(), out = v3();
    solveTwoBone(v3(0, 0, 0), v3(0, 0, 0), 0.4, 0.3, v3(0, 0, -1), mid, out);
    for (const p of [mid, out]) for (const k of ['x', 'y', 'z'] as const) expect(Number.isFinite(p[k])).toBe(true);
  });

  it('rotations preserve length and follow the rig-space convention', () => {
    const a = v3(0, 0, 1);
    pitchV3(a, Math.PI / 2);
    expect(a.x).toBeCloseTo(1, 9); // leaning forward tips +z toward +x
    const b = v3(0, 0, 1);
    rollV3(b, Math.PI / 2);
    expect(b.y).toBeCloseTo(1, 9); // rolling right tips +z toward +y
    const c = v3(1, 0, 0);
    yawV3(c, Math.PI / 2);
    expect(c.y).toBeCloseTo(1, 9);
    expect(lenV3(dirFromAngles(0.7, -0.3, v3()))).toBeCloseTo(1, 9);
    expect(dirFromAngles(0, Math.PI * 0.8, v3()).x).toBeLessThan(0); // elevation past vertical points backward
  });

  it('keyframe sampling clamps and eases', () => {
    const track = [[0, 0, 0, 10], [0.5, EASE_IN, 1, 20], [1, EASE_OUT, 2, 0]];
    const out = [0, 0];
    expect(sampleTrack(track, -1, out)).toEqual([0, 10]);
    expect(sampleTrack(track, 2, out)).toEqual([2, 0]);
    sampleTrack(track, 0.25, out);
    expect(out[0]).toBeCloseTo(ease(EASE_IN, 0.5), 9);
    sampleTrack(track, 0.75, out);
    expect(out[0]).toBeCloseTo(1 + ease(EASE_OUT, 0.5), 9);
    for (const k of [0, 1, 2, 3, 4]) { expect(ease(k, 0)).toBeCloseTo(k === 4 ? 0 : 0, 9); if (k !== 4) expect(ease(k, 1)).toBeCloseTo(1, 9); }
  });
});

describe('humanoid poses', () => {
  it('every style resolves a track for every one-shot attack/ability anim', () => {
    for (const s of STYLES) for (const a of ['attack1', 'attack2', 'attack3', 'slam', 'hit', 'stagger', 'death', 'windup', 'dodge', 'cast', 'summon', 'rise', 'recover', 'drink', 'shout', 'block', 'leap'] as AnimName[]) {
      expect(resolveTrack(s, a), `${s}/${a}`).not.toBeNull();
    }
    expect(isLoopingAnim('run')).toBe(true);
    expect(isLoopingAnim('attack1')).toBe(false);
  });

  it('produces finite joints and rigid limb lengths for every style × anim × progress', () => {
    const sk = createSkeleton();
    for (const s of STYLES) {
      const b = HUMANOID_BODIES[s];
      for (const a of ANIMS) {
        for (const u of [0, 0.13, 0.45, 0.62, 1]) {
          computeHumanoid(b, a, u, u * 0.9 + 0.31, a === 'run' ? 4 : 0, sk);
          for (const j of sk.joints) for (const k of ['x', 'y', 'z'] as const) expect(Number.isFinite(j[k]), `${s}/${a}@${u}`).toBe(true);
          expect(dist(sk.joints[J.shoulderR], sk.joints[J.elbowR])).toBeCloseTo(b.upperArm, 6);
          expect(dist(sk.joints[J.elbowR], sk.joints[J.handR])).toBeCloseTo(b.foreArm, 6);
          expect(dist(sk.joints[J.hipL], sk.joints[J.kneeL])).toBeCloseTo(b.thigh, 6);
          expect(dist(sk.joints[J.kneeL], sk.joints[J.footL])).toBeCloseTo(b.shin, 6);
          expect(dist(sk.joints[J.grip], sk.joints[J.tip])).toBeCloseTo(b.weaponLen, 6);
          expect(sk.squash).toBeGreaterThan(0.7);
          expect(sk.fall).toBeGreaterThanOrEqual(0);
          expect(sk.fall).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('keeps feet on or above the ground while standing and running', () => {
    const sk = createSkeleton();
    for (const s of STYLES) for (const a of ['idle', 'run', 'attack1', 'hit'] as AnimName[]) for (let t = 0; t < 2; t += 0.07) {
      computeHumanoid(HUMANOID_BODIES[s], a, Math.min(1, t), t, 5, sk);
      expect(sk.joints[J.footR].z).toBeGreaterThan(-1e-6);
      expect(sk.joints[J.footL].z).toBeGreaterThan(-1e-6);
    }
  });

  it('death topples fully, rise emerges from below ground', () => {
    const sk = createSkeleton();
    computeHumanoid(HUMANOID_BODIES.husk, 'death', 1, 1, 0, sk);
    expect(sk.fall).toBeCloseTo(1, 6);
    computeHumanoid(HUMANOID_BODIES.husk, 'death', 0, 0, 0, sk);
    expect(sk.fall).toBe(0);
    computeHumanoid(HUMANOID_BODIES.husk, 'rise', 0, 0, 0, sk);
    expect(sk.sink).toBeGreaterThan(1);
    computeHumanoid(HUMANOID_BODIES.husk, 'rise', 1, 1, 0, sk);
    expect(sk.sink).toBe(0);
  });

  it('Rising Sweep carries the blade from the right side across to the left', () => {
    const sk = createSkeleton();
    const side = (u: number): number => {
      computeHumanoid(HUMANOID_BODIES.revenant, 'attack1', u, u * 0.48, 0, sk);
      return sk.joints[J.tip].y - sk.joints[J.grip].y;
    };
    expect(side(0.3)).toBeGreaterThan(0.3); // wound up to the right
    expect(Math.abs(side(0.45))).toBeLessThan(0.3); // passing the front at the hit frame
    expect(side(0.62)).toBeLessThan(-0.3); // followed through to the left
  });

  it('spin rotates the whole body', () => {
    const sk = createSkeleton();
    computeHumanoid(HUMANOID_BODIES.revenant, 'spin', 0.5, 0.25, 0, sk);
    const quarter = sk.yaw;
    expect(quarter).toBeGreaterThan(Math.PI); // > half a turn in 0.25 s (2.4 turns/s)
    computeHumanoid(HUMANOID_BODIES.revenant, 'spin', 1, 0.45, 0, sk);
    expect(sk.yaw).toBeGreaterThan(quarter);
  });
});

describe('beast and dummy poses', () => {
  it('produce finite joints for every anim', () => {
    const sk = createSkeleton();
    for (const a of ANIMS) for (const u of [0, 0.3, 0.7, 1]) {
      computeHound(a, u, u + 0.2, a === 'run' || a === 'charge' ? 8 : 0, sk);
      for (const j of sk.joints) for (const k of ['x', 'y', 'z'] as const) expect(Number.isFinite(j[k]), `hound/${a}`).toBe(true);
      computeDummy(a, u, u, sk);
      for (const j of sk.joints) for (const k of ['x', 'y', 'z'] as const) expect(Number.isFinite(j[k]), `dummy/${a}`).toBe(true);
    }
  });

  it('opens the hound maw when biting and topples it on death', () => {
    const sk = createSkeleton();
    computeHound('attack1', 0.2, 0.2, 0, sk);
    expect(sk.open).toBeGreaterThan(0.5);
    computeHound('death', 1, 1, 0, sk);
    expect(sk.fall).toBeCloseTo(1, 6);
  });
});
