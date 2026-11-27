/**
 * Shared skeleton output for all rigs (pure data). Pose functions fill a Skeleton; RigView projects it.
 *
 * Joints are rig-local 3D points (x forward, y right, z up) in world units. Not every rig uses every
 * joint; unused joints stay at the origin.
 */
import { v3, type V3 } from './math3';

export const J = {
  hipR: 0, hipL: 1, kneeR: 2, kneeL: 3, footR: 4, footL: 5,
  waist: 6, neck: 7, head: 8,
  shoulderR: 9, shoulderL: 10, elbowR: 11, elbowL: 12, handR: 13, handL: 14,
  grip: 15, tip: 16, off: 17, offTip: 18, cloakEnd: 19, skirtEnd: 20,
  // quadruped extras
  rump: 21, chest: 22, jaw: 23, tail: 24,
  hockR: 25, hockL: 26, pawHR: 27, pawHL: 28, hipHR: 29, hipHL: 30,
  // generic helpers (billboard tops, glow points); `origin` always stays at the feet (0, 0, 0)
  crown: 31, post: 32, origin: 33,
} as const;
export const JOINT_COUNT = 34;
export type JointId = (typeof J)[keyof typeof J];

export interface Skeleton {
  joints: V3[];
  /** Extra yaw (radians) added to the entity facing (spins). */
  yaw: number;
  /** Vertical body scale (1 = normal; dodges and landings squash). */
  squash: number;
  /** 0..1 topple progress for death. */
  fall: number;
  /** World units below ground (rise). */
  sink: number;
  /** 0..1 rig-specific glow (casting hands, weapon charge). */
  glow: number;
  /** Shake amplitude in world units (wind-ups, stagger). */
  tremble: number;
  /** Torso tilt follow for billboards (radians, screen space hint). */
  headTilt: number;
  /** Cloak / robe sway in radians (positive swings toward the character's back). */
  sway: number;
  /** Overall opacity multiplier (rise / spectral effects). */
  alpha: number;
  /** 0..1 mouth / maw opening (beasts). */
  open: number;
}

export function createSkeleton(): Skeleton {
  const joints: V3[] = [];
  for (let i = 0; i < JOINT_COUNT; i++) joints.push(v3());
  return { joints, yaw: 0, squash: 1, fall: 0, sink: 0, glow: 0, tremble: 0, headTilt: 0, sway: 0, alpha: 1, open: 0 };
}

export function resetSkeletonScalars(s: Skeleton): void {
  s.yaw = 0; s.squash = 1; s.fall = 0; s.sink = 0; s.glow = 0; s.tremble = 0; s.headTilt = 0; s.sway = 0; s.alpha = 1; s.open = 0;
}
