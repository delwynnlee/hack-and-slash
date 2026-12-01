/**
 * Humanoid rig animation (pure): body proportions, per-style key tables for every AnimName, procedural
 * locomotion, and the solver that turns a pose into skeleton joints (two-bone IK for arms and legs).
 *
 * Poses are authored as keyframes of upper-body channels (twist, lean, lunge, crouch, weapon angles,
 * hand placements). Anticipation, snap and follow-through come from per-segment easing (see keys.ts).
 * Unknown or missing anims fall back to sensible generic tracks built from the style's base pose.
 */
import type { AnimName } from '../../sim/types';
import { D, EASE_IN, EASE_LINEAR, EASE_OUT, EASE_SMOOTH, sampleTrack, type Key } from './keys';
import { dirFromAngles, pitchV3, rollV3, setV3, solveTwoBone, v3, yawV3 } from './math3';
import { J, resetSkeletonScalars, type Skeleton } from './skeleton';

export type HumanoidStyleId = 'revenant' | 'husk' | 'knight' | 'cultist' | 'caller';
/**
 * Inc 3: render-only poses beside the sim's AnimName, driven by a presentation clock (never by the sim): 'kneel' sinks to
 * one knee and plants the weapon point-down ahead, then holds (u over the kneel window: down by KNEEL_DOWN_AT); 'kneelRise'
 * stands back up from it (the Ashen Vigil's 1.5 s transition kneel and its defeat, SPEC §6.12; render/dungeon/vigil.ts).
 */
export type RigAnim = AnimName | 'kneel' | 'kneelRise';
/** Progress of a 'kneel' at which the knee is down. */
export const KNEEL_DOWN_AT = 0.3;
/** Crouch of the kneeling pose (waist height = hipZ − this): the right knee reaches the ground. */
export const KNEEL_CROUCH = 0.46;
export type Gait = 'stride' | 'shamble' | 'heavy' | 'glide';

export interface HumanoidBody {
  style: HumanoidStyleId;
  hipZ: number;
  torsoLen: number;
  neckLen: number;
  shoulderW: number;
  hipW: number;
  upperArm: number;
  foreArm: number;
  thigh: number;
  shin: number;
  /** Grip → tip length of the held weapon/staff. */
  weaponLen: number;
  /** World units travelled per full locomotion cycle (two steps). */
  strideLen: number;
  gait: Gait;
  /** Long robe: legs hidden, skirt reaches the ground. */
  robe: boolean;
}

export const HUMANOID_BODIES: Record<HumanoidStyleId, HumanoidBody> = {
  revenant: { style: 'revenant', hipZ: 0.86, torsoLen: 0.5, neckLen: 0.2, shoulderW: 0.25, hipW: 0.1, upperArm: 0.3, foreArm: 0.32, thigh: 0.44, shin: 0.45, weaponLen: 1.42, strideLen: 2.5, gait: 'stride', robe: false },
  husk: { style: 'husk', hipZ: 0.78, torsoLen: 0.46, neckLen: 0.17, shoulderW: 0.19, hipW: 0.09, upperArm: 0.32, foreArm: 0.36, thigh: 0.41, shin: 0.41, weaponLen: 0.2, strideLen: 1.5, gait: 'shamble', robe: false },
  knight: { style: 'knight', hipZ: 0.94, torsoLen: 0.56, neckLen: 0.2, shoulderW: 0.31, hipW: 0.13, upperArm: 0.32, foreArm: 0.33, thigh: 0.48, shin: 0.49, weaponLen: 1.22, strideLen: 2, gait: 'heavy', robe: false },
  cultist: { style: 'cultist', hipZ: 0.88, torsoLen: 0.5, neckLen: 0.19, shoulderW: 0.19, hipW: 0.09, upperArm: 0.3, foreArm: 0.3, thigh: 0.45, shin: 0.45, weaponLen: 0.2, strideLen: 2, gait: 'glide', robe: true },
  caller: { style: 'caller', hipZ: 1.04, torsoLen: 0.6, neckLen: 0.2, shoulderW: 0.2, hipW: 0.1, upperArm: 0.36, foreArm: 0.38, thigh: 0.52, shin: 0.54, weaponLen: 1.25, strideLen: 2, gait: 'glide', robe: true },
};

// ───────────────────────── pose keys ─────────────────────────
interface PK {
  twist: number; lean: number; lunge: number; crouch: number;
  wAz: number; wEl: number;
  hAz: number; hR: number; hZ: number;
  lAz: number; lR: number; lZ: number;
  two: number; roll: number;
}
const C = { twist: 0, lean: 1, lunge: 2, crouch: 3, wAz: 4, wEl: 5, hAz: 6, hR: 7, hZ: 8, lAz: 9, lR: 10, lZ: 11, two: 12, roll: 13 } as const;
const CH = 14;

/** Angles in PK are degrees for readability; converted here. */
function key(t: number, e: number, p: PK): Key {
  return [t, e, p.twist * D, p.lean * D, p.lunge, p.crouch, p.wAz * D, p.wEl * D, p.hAz * D, p.hR, p.hZ, p.lAz * D, p.lR, p.lZ, p.two, p.roll * D];
}
const m = (b: PK, o: Partial<PK>): PK => ({ ...b, ...o });

type Tracks = Partial<Record<RigAnim, Key[]>>;

interface StyleTable {
  base: PK;
  run: PK;
  charge: PK;
  spin: PK;
  wind: PK;
  block: PK;
  tracks: Tracks;
}

// ───────────────────────── generic tracks built from a style's base pose ─────────────────────────
function genericTracks(b: PK, wind: PK, block: PK): Tracks {
  const hit = [
    key(0, EASE_SMOOTH, b),
    key(0.2, EASE_OUT, m(b, { lean: b.lean - 20, twist: b.twist + 16, crouch: b.crouch + 0.06, hZ: b.hZ + 0.08, lZ: b.lZ + 0.08, roll: b.roll - 6 })),
    key(1, EASE_SMOOTH, b),
  ];
  const stagger = [
    key(0, EASE_SMOOTH, b),
    key(0.14, EASE_OUT, m(b, { lean: b.lean - 30, twist: b.twist + 26, crouch: b.crouch + 0.14, hR: b.hR + 0.1, hZ: b.hZ - 0.08, lR: b.lR + 0.12, lZ: b.lZ - 0.1, two: 0, roll: b.roll - 12 })),
    key(0.6, EASE_SMOOTH, m(b, { lean: b.lean - 8, crouch: b.crouch + 0.22, roll: b.roll + 9, two: 0, hZ: b.hZ - 0.16, lZ: b.lZ - 0.16, wEl: b.wEl - 25 })),
    key(1, EASE_SMOOTH, b),
  ];
  const deathPose = m(b, { lean: b.lean + 12, crouch: b.crouch + 0.36, hR: 0.32, hZ: b.hZ - 0.1, lR: 0.3, lZ: b.lZ - 0.1, two: 0, wEl: -78, twist: b.twist + 20 });
  const death = [
    key(0, EASE_SMOOTH, b),
    key(0.18, EASE_OUT, m(b, { lean: b.lean - 26, twist: b.twist + 30, crouch: b.crouch + 0.18, hR: 0.42, hZ: b.hZ + 0.28, lR: 0.4, lZ: b.lZ + 0.3, two: 0, wEl: -70, roll: -10 })),
    key(0.55, EASE_IN, deathPose),
    key(1, EASE_SMOOTH, deathPose),
  ];
  const dodgePose = m(b, { crouch: 0.4, lean: 52, lunge: 0.08, hAz: 22, hR: 0.18, hZ: -0.42, lAz: -22, lR: 0.18, lZ: -0.42, wAz: 165, wEl: -22, twist: 0 });
  const dodge = [key(0, EASE_SMOOTH, b), key(0.16, EASE_OUT, dodgePose), key(0.72, EASE_SMOOTH, dodgePose), key(1, EASE_SMOOTH, b)];
  const windup = [key(0, EASE_SMOOTH, b), key(0.4, EASE_OUT, wind), key(1, EASE_LINEAR, m(wind, { crouch: wind.crouch + 0.04 }))];
  const blockT = [key(0, EASE_SMOOTH, b), key(0.18, EASE_OUT, block), key(1, EASE_SMOOTH, block)];
  const gather = m(b, { crouch: b.crouch + 0.16, lean: b.lean + 18, hR: 0.2, hZ: -0.36, lR: 0.2, lZ: -0.36, two: 0 });
  const roar = m(b, { lean: b.lean - 22, crouch: b.crouch, hAz: 85, hR: 0.46, hZ: 0.06, lAz: -85, lR: 0.46, lZ: 0.06, two: 0, wAz: 110, wEl: -25 });
  const shout = [key(0, EASE_SMOOTH, b), key(0.25, EASE_OUT, gather), key(0.38, EASE_IN, roar), key(0.8, EASE_SMOOTH, roar), key(1, EASE_SMOOTH, b)];
  const raise = m(b, { hAz: 24, hR: 0.3, hZ: 0.42, lAz: -24, lR: 0.3, lZ: 0.42, two: 0, lean: b.lean - 14, wEl: 75, wAz: 0 });
  const summon = [key(0, EASE_SMOOTH, b), key(0.3, EASE_OUT, raise), key(0.85, EASE_SMOOTH, m(raise, { hZ: 0.48, lZ: 0.48 })), key(1, EASE_SMOOTH, b)];
  const castPose = m(b, { hAz: 6, hR: 0.5, hZ: -0.08, twist: b.twist - 12, lean: b.lean + 10, lunge: 0.06, two: 0 });
  const cast = [key(0, EASE_SMOOTH, b), key(0.45, EASE_OUT, m(b, { hAz: 55, hR: 0.2, hZ: 0.12, twist: b.twist + 22, two: 0 })), key(0.7, EASE_IN, castPose), key(1, EASE_SMOOTH, castPose)];
  const drinkPose = m(b, { two: 0, lAz: 4, lR: 0.13, lZ: 0.12, lean: b.lean - 12 });
  const drink = [key(0, EASE_SMOOTH, b), key(0.28, EASE_OUT, drinkPose), key(0.75, EASE_SMOOTH, drinkPose), key(1, EASE_SMOOTH, b)];
  const crouched = m(b, { crouch: 0.42, lean: 38, hAz: 25, hR: 0.32, hZ: 0.3, lAz: -25, lR: 0.32, lZ: 0.3, two: 0 });
  const rise = [key(0, EASE_SMOOTH, crouched), key(0.55, EASE_OUT, m(crouched, { crouch: 0.2, lean: 20 })), key(1, EASE_SMOOTH, b)];
  const recoverFrom = m(b, { lean: b.lean + 30, crouch: b.crouch + 0.26, lunge: 0.3, wAz: 0, wEl: -40, hAz: 0, hR: 0.52, hZ: -0.58, two: b.two });
  const recover = [key(0, EASE_SMOOTH, recoverFrom), key(1, EASE_SMOOTH, b)];
  const strike = m(b, { lean: b.lean + 30, lunge: 0.35, crouch: b.crouch + 0.1, hAz: 0, hR: 0.52, hZ: -0.3, lAz: -10, lR: 0.48, lZ: -0.32, wAz: 0, wEl: -10, twist: 0 });
  const attack = [key(0, EASE_SMOOTH, wind), key(0.3, EASE_IN, strike), key(0.55, EASE_OUT, m(strike, { twist: -20, hAz: -30 })), key(1, EASE_SMOOTH, b)];
  const leapCrouch = m(b, { crouch: 0.34, lean: 30, hZ: -0.55, lZ: -0.55 });
  const leapAir = m(b, { crouch: -0.04, lean: -12, wAz: 0, wEl: 145, hAz: 0, hR: 0.14, hZ: 0.4, lAz: 0, lR: 0.14, lZ: 0.4 });
  const leapLand = m(b, { crouch: 0.34, lean: 40, lunge: 0.28, wAz: 0, wEl: -40, hAz: 0, hR: 0.54, hZ: -0.55, lAz: 0, lR: 0.5, lZ: -0.55 });
  const leap = [key(0, EASE_SMOOTH, b), key(0.15, EASE_OUT, leapCrouch), key(0.3, EASE_IN, leapAir), key(0.55, EASE_SMOOTH, leapAir), key(0.65, EASE_IN, leapLand), key(1, EASE_SMOOTH, leapLand)];
  // Inc 3 kneel (render-only): head bowed, the weapon planted point-down ahead in the right hand, the off hand (a shield)
  // lowered at the left side.
  const kneelPose = m(b, { lean: 20, crouch: KNEEL_CROUCH, twist: 0, roll: 0, lunge: 0.04, hAz: 4, hR: 0.5, hZ: -0.16, lAz: -50, lR: 0.36, lZ: -0.42, two: 0, wAz: 0, wEl: -52 });
  const kneel = [key(0, EASE_SMOOTH, b), key(KNEEL_DOWN_AT * 0.55, EASE_OUT, m(kneelPose, { crouch: KNEEL_CROUCH * 0.7, lean: 30 })), key(KNEEL_DOWN_AT, EASE_IN, kneelPose), key(1, EASE_SMOOTH, m(kneelPose, { lean: 24 }))];
  const kneelRise = [key(0, EASE_SMOOTH, m(kneelPose, { lean: 24 })), key(0.55, EASE_OUT, m(b, { crouch: b.crouch + 0.16, lean: b.lean + 14 })), key(1, EASE_SMOOTH, b)];
  return { hit, stagger, death, dodge, windup, block: blockT, shout, summon, cast, drink, rise, recover, attack1: attack, leap, kneel, kneelRise };
}

// ───────────────────────── husk claw pre-tell ─────────────────────────
/** Wind-up progress at which the husk's claw arm is fully raised. */
export const HUSK_CLAW_RAISED_AT = 0.2;

/**
 * Strength (0..1) of the husk's eye flare at claw wind-up progress p: it is already bright on the first
 * frame and flares to full within the first 12 % (the moment the attack is chosen), settles to a
 * steady burn, then swells back to full at the strike. Pure; tests/render-rig-tell.test.ts.
 */
export function huskTell(p: number): number {
  if (!(p >= 0)) return 0;
  if (p >= 1) return 1;
  if (p < 0.12) return 0.8 + 0.2 * (p / 0.12);
  const settle = Math.max(0, 1 - (p - 0.12) / 0.2);
  const swell = Math.max(0, (p - 0.5) / 0.5);
  return Math.min(1, 0.72 + 0.28 * settle + 0.28 * swell * swell);
}

// ───────────────────────── style tables ─────────────────────────
function revenantTable(): StyleTable {
  const base: PK = { twist: 14, lean: 5, lunge: 0, crouch: 0.04, wAz: -38, wEl: -20, hAz: 30, hR: 0.28, hZ: -0.46, lAz: -25, lR: 0.22, lZ: -0.6, two: 1, roll: 0 };
  const run = m(base, { twist: -6, lean: 14, wAz: 150, wEl: -30, hAz: 62, hR: 0.24, hZ: -0.52, lAz: -40, lR: 0.2, lZ: -0.5, two: 0 });
  const charge = m(base, { lean: 34, wAz: 0, wEl: -8, hAz: 4, hR: 0.5, hZ: -0.34, two: 1 });
  const spin = m(base, { lean: 12, crouch: 0.12, wAz: 88, wEl: -4, hAz: 70, hR: 0.5, hZ: -0.3, two: 1, twist: 0 });
  const wind = m(base, { twist: 45, lean: 8, lunge: -0.05, crouch: 0.12, wAz: 140, wEl: -22, hAz: 75, hR: 0.3, hZ: -0.44 });
  const block = m(base, { crouch: 0.12, wAz: -92, wEl: 14, hAz: 8, hR: 0.36, hZ: -0.14, two: 1 });
  const g = genericTracks(base, wind, block);

  // Grave Cleave 1 — Rising Sweep (hit at 0.45): right-low → across the front → high left.
  const a1End = m(base, { twist: -12, lean: 6, lunge: 0.05, wAz: -40, wEl: -8, hAz: -10, hR: 0.34, hZ: -0.34 });
  const attack1 = [
    key(0, EASE_SMOOTH, base),
    key(0.3, EASE_OUT, wind),
    key(0.45, EASE_IN, m(base, { twist: 0, lean: 18, lunge: 0.26, crouch: 0.08, wAz: 0, wEl: 6, hAz: 0, hR: 0.52, hZ: -0.24 })),
    key(0.62, EASE_OUT, m(base, { twist: -40, lean: 12, lunge: 0.26, crouch: 0.06, wAz: -122, wEl: 36, hAz: -60, hR: 0.4, hZ: -0.04 })),
    key(1, EASE_SMOOTH, a1End),
  ];
  // Grave Cleave 2 — Return Sweep (hit at 0.42): high left → across → low right.
  const a2End = m(base, { twist: 18, lean: 8, lunge: 0.05, crouch: 0.05, wAz: 62, wEl: -34, hAz: 30, hR: 0.34, hZ: -0.46 });
  const attack2 = [
    key(0, EASE_SMOOTH, a1End),
    key(0.26, EASE_OUT, m(base, { twist: -46, lean: 6, lunge: -0.04, crouch: 0.12, wAz: -150, wEl: 12, hAz: -75, hR: 0.3, hZ: -0.18 })),
    key(0.42, EASE_IN, m(base, { twist: 0, lean: 20, lunge: 0.26, crouch: 0.08, wAz: 0, wEl: 0, hAz: 0, hR: 0.54, hZ: -0.26 })),
    key(0.6, EASE_OUT, m(base, { twist: 44, lean: 12, lunge: 0.26, crouch: 0.06, wAz: 126, wEl: -20, hAz: 66, hR: 0.4, hZ: -0.36 })),
    key(1, EASE_SMOOTH, a2End),
  ];
  // Grave Cleave 3 — Sundering Slam (hit at 0.55): overhead raise, crash down, hold, recover.
  const slamDown = m(base, { twist: 0, lean: 42, lunge: 0.36, crouch: 0.32, wAz: 0, wEl: -36, hAz: 0, hR: 0.55, hZ: -0.56 });
  const attack3 = [
    key(0, EASE_SMOOTH, a2End),
    key(0.38, EASE_OUT, m(base, { twist: 6, lean: -16, lunge: -0.06, crouch: 0, wAz: 0, wEl: 150, hAz: 0, hR: 0.12, hZ: 0.36 })),
    key(0.55, EASE_IN, slamDown),
    key(0.78, EASE_SMOOTH, m(slamDown, { wEl: -38, hZ: -0.6 })),
    key(1, EASE_SMOOTH, m(base, { lean: 14, crouch: 0.1, lunge: 0.2 })),
  ];
  // Ruinous Leap (lands at 0.65).
  const leapAir = m(base, { crouch: -0.04, lean: -12, wAz: 0, wEl: 148, hAz: 0, hR: 0.13, hZ: 0.4 });
  const leapLand = m(slamDown, { lean: 46, crouch: 0.36 });
  const leap = [
    key(0, EASE_SMOOTH, base),
    key(0.15, EASE_OUT, m(base, { crouch: 0.36, lean: 30, wEl: -52, hZ: -0.56 })),
    key(0.3, EASE_IN, leapAir),
    key(0.56, EASE_SMOOTH, m(leapAir, { wEl: 138, lean: -6 })),
    key(0.65, EASE_IN, leapLand),
    key(1, EASE_SMOOTH, m(leapLand, { crouch: 0.3 })),
  ];
  // Earthsplitter-style ground slam: two-handed overhead into the ground (same as attack3 timing).
  const slam = attack3;
  const castPose = m(base, { two: 0, hAz: 40, hR: 0.3, hZ: -0.5, wAz: 20, wEl: -60, lAz: -8, lR: 0.5, lZ: -0.06, lean: 10, twist: -14 });
  const cast = [key(0, EASE_SMOOTH, base), key(0.4, EASE_OUT, m(castPose, { lZ: 0.15, lR: 0.3 })), key(0.62, EASE_IN, castPose), key(1, EASE_SMOOTH, castPose)];
  return { base, run, charge, spin, wind, block, tracks: { ...g, attack1, attack2, attack3, slam, leap, cast, windup: g.windup } };
}

function huskTable(): StyleTable {
  const base: PK = { twist: 0, lean: 32, lunge: 0, crouch: 0.08, wAz: 0, wEl: -60, hAz: 32, hR: 0.27, hZ: -0.62, lAz: -32, lR: 0.27, lZ: -0.62, two: 0, roll: 6 };
  const run = m(base, { lean: 40, hAz: 40, hR: 0.3, hZ: -0.5, lAz: -40, lR: 0.3, lZ: -0.5 });
  const wind = m(base, { lean: 8, crouch: 0.14, hAz: 72, hR: 0.22, hZ: 0.16, lAz: -72, lR: 0.22, lZ: 0.16, roll: -4, twist: 8 });
  const block = m(base, { lean: 20, hAz: 10, hR: 0.3, hZ: -0.1, lAz: -10, lR: 0.3, lZ: -0.1 });
  const g = genericTracks(base, wind, block);
  const lunge = m(base, { lean: 56, lunge: 0.46, crouch: 0.14, hAz: 8, hR: 0.55, hZ: -0.44, lAz: -10, lR: 0.5, lZ: -0.5, roll: 0 });
  // Claw PRE-TELL (creative direction D3). The wind-up track is sampled on wind-up progress (EntityLayer
  // maps the husk's telegraph progress onto u), so the claw arm is up within the first fifth of the
  // wind-up whatever its length: the right claw rears high above the head, the off hand reaches
  // forward, the torso twists away — then it coils a little further until the strike.
  const clawUp = m(base, { lean: 4, crouch: 0.12, twist: 24, roll: -6, hAz: 70, hR: 0.2, hZ: 0.42, lAz: -28, lR: 0.36, lZ: -0.3 });
  const coil = m(clawUp, { twist: 32, crouch: 0.17, lean: 0, hAz: 84, hR: 0.16, hZ: 0.46, lR: 0.4 });
  const windup = [key(0, EASE_SMOOTH, base), key(HUSK_CLAW_RAISED_AT, EASE_OUT, clawUp), key(1, EASE_LINEAR, coil)];
  const attack1 = [
    key(0, EASE_SMOOTH, coil),
    key(0.28, EASE_IN, lunge),
    key(0.5, EASE_OUT, m(lunge, { hAz: -30, hR: 0.45, hZ: -0.6, lAz: -50, lR: 0.42, lZ: -0.62, lunge: 0.5 })),
    key(1, EASE_SMOOTH, base),
  ];
  const attack2 = [
    key(0, EASE_SMOOTH, base),
    key(0.25, EASE_OUT, m(base, { hAz: 82, hR: 0.3, hZ: 0.12, twist: 26, lean: 18 })),
    key(0.42, EASE_IN, m(base, { hAz: -22, hR: 0.56, hZ: -0.4, twist: -22, lean: 46, lunge: 0.3 })),
    key(1, EASE_SMOOTH, base),
  ];
  return { base, run, charge: m(run, { lean: 50 }), spin: m(base, { hAz: 90, hR: 0.5, hZ: -0.3, lAz: -90, lR: 0.5, lZ: -0.3 }), wind, block, tracks: { ...g, attack1, attack2, attack3: attack1, slam: attack1, windup } };
}

function knightTable(): StyleTable {
  const base: PK = { twist: -10, lean: 6, lunge: 0, crouch: 0.05, wAz: 32, wEl: -56, hAz: 52, hR: 0.3, hZ: -0.52, lAz: -30, lR: 0.36, lZ: -0.24, two: 0, roll: 0 };
  const run = m(base, { lean: 12 });
  const wind = m(base, { twist: 12, lean: -10, crouch: 0.1, wAz: 0, wEl: 140, hAz: 14, hR: 0.15, hZ: 0.38, lAz: -72, lR: 0.3, lZ: -0.36 });
  const block = m(base, { crouch: 0.1, lAz: -4, lR: 0.42, lZ: -0.16, lean: 10 });
  const g = genericTracks(base, wind, block);
  const bashBack = m(base, { lAz: -48, lR: 0.22, lZ: -0.26, twist: -26, crouch: 0.1, lean: 2 });
  const bash = m(base, { lAz: -8, lR: 0.62, lZ: -0.2, twist: 16, lean: 22, lunge: 0.42 });
  const attack1 = [key(0, EASE_SMOOTH, bashBack), key(0.3, EASE_IN, bash), key(0.55, EASE_OUT, bash), key(1, EASE_SMOOTH, base)];
  const cleave = m(base, { wAz: 0, wEl: -42, hAz: 5, hR: 0.55, hZ: -0.5, lean: 36, lunge: 0.36, crouch: 0.26, twist: 0, lAz: -82, lR: 0.3, lZ: -0.42 });
  const overhead = [key(0, EASE_SMOOTH, wind), key(0.22, EASE_IN, cleave), key(0.5, EASE_SMOOTH, m(cleave, { wEl: -46 })), key(1, EASE_SMOOTH, m(cleave, { lean: 28, crouch: 0.2 }))];
  const recover = [key(0, EASE_SMOOTH, m(cleave, { lean: 28, crouch: 0.2 })), key(0.7, EASE_SMOOTH, m(base, { lean: 14, crouch: 0.1 })), key(1, EASE_SMOOTH, base)];
  const windup = [key(0, EASE_SMOOTH, base), key(0.45, EASE_OUT, wind), key(1, EASE_LINEAR, m(wind, { hZ: 0.42, crouch: 0.14 }))];
  return { base, run, charge: m(run, { lean: 26, lAz: -6, lR: 0.5, lZ: -0.18 }), spin: m(base, { wAz: 90, wEl: -5, hAz: 80, hR: 0.5, hZ: -0.3 }), wind, block, tracks: { ...g, attack1, attack2: overhead, attack3: overhead, slam: overhead, recover, windup } };
}

function cultistTable(): StyleTable {
  const base: PK = { twist: 0, lean: 4, lunge: 0, crouch: 0.02, wAz: 0, wEl: 0, hAz: 26, hR: 0.22, hZ: -0.32, lAz: -26, lR: 0.22, lZ: -0.32, two: 0, roll: 0 };
  const run = m(base, { lean: 12, hAz: 40, hZ: -0.4, lAz: -40, lZ: -0.4 });
  const wind = m(base, { hAz: 60, hR: 0.2, hZ: 0.16, twist: 24, lean: -6, lAz: -20, lR: 0.36, lZ: -0.1 });
  const block = m(base, { hAz: 10, hR: 0.32, hZ: -0.05, lAz: -10, lR: 0.32, lZ: -0.05 });
  const g = genericTracks(base, wind, block);
  const thrust = m(base, { hAz: 4, hR: 0.56, hZ: -0.1, twist: -16, lean: 14, lunge: 0.1, lAz: -40, lR: 0.25, lZ: -0.3 });
  const cast = [key(0, EASE_SMOOTH, base), key(0.55, EASE_OUT, wind), key(0.8, EASE_IN, thrust), key(1, EASE_SMOOTH, thrust)];
  const raise = m(base, { hAz: 30, hR: 0.26, hZ: 0.46, lAz: -30, lR: 0.26, lZ: 0.46, lean: -12 });
  const summon = [key(0, EASE_SMOOTH, base), key(0.35, EASE_OUT, raise), key(0.85, EASE_SMOOTH, m(raise, { hZ: 0.5, lZ: 0.5 })), key(1, EASE_SMOOTH, m(raise, { hAz: 50, lAz: -50, hR: 0.4, lR: 0.4, hZ: 0.1, lZ: 0.1, lean: 10 }))];
  return { base, run, charge: run, spin: m(base, { hAz: 90, hR: 0.45, hZ: -0.2, lAz: -90, lR: 0.45, lZ: -0.2 }), wind, block, tracks: { ...g, cast, attack1: cast, attack2: summon, attack3: summon, slam: summon, summon, windup: [key(0, EASE_SMOOTH, base), key(0.5, EASE_OUT, wind), key(1, EASE_LINEAR, wind)] } };
}

function callerTable(): StyleTable {
  const base: PK = { twist: 0, lean: 8, lunge: 0, crouch: 0, wAz: 8, wEl: 82, hAz: 42, hR: 0.32, hZ: -0.36, lAz: -30, lR: 0.2, lZ: -0.56, two: 0, roll: 0 };
  const run = m(base, { lean: 14, wEl: 70, wAz: 30 });
  const wind = m(base, { wAz: 0, wEl: 72, hAz: 16, hR: 0.38, hZ: 0.3, lAz: -40, lR: 0.36, lZ: 0.26, lean: -14 });
  const block = m(base, { wAz: -60, wEl: 20, hAz: 10, hR: 0.36, hZ: -0.15 });
  const g = genericTracks(base, wind, block);
  const summon = [key(0, EASE_SMOOTH, base), key(0.3, EASE_OUT, wind), key(0.9, EASE_SMOOTH, m(wind, { hZ: 0.36, lZ: 0.32, lean: -18 })), key(1, EASE_SMOOTH, base)];
  const thrust = m(base, { wEl: 28, wAz: 0, hAz: 10, hR: 0.5, hZ: -0.05, lean: 16, lunge: 0.1 });
  const cast = [key(0, EASE_SMOOTH, base), key(0.4, EASE_OUT, m(base, { wEl: 100, hZ: 0.1, lean: -8 })), key(0.65, EASE_IN, thrust), key(1, EASE_SMOOTH, thrust)];
  return { base, run, charge: run, spin: m(base, { wAz: 90, wEl: 5, hAz: 80, hR: 0.5, hZ: -0.2 }), wind, block, tracks: { ...g, summon, cast, attack1: cast, attack2: cast, attack3: summon, slam: summon, windup: summon } };
}

const TABLES: Record<HumanoidStyleId, StyleTable> = {
  revenant: revenantTable(),
  husk: huskTable(),
  knight: knightTable(),
  cultist: cultistTable(),
  caller: callerTable(),
};

/** Anims that loop (sampled by time, not progress). */
export function isLoopingAnim(anim: RigAnim): boolean {
  return anim === 'idle' || anim === 'run' || anim === 'charge';
}

/** Which key track an anim resolves to for a style (exported for tests). */
export function resolveTrack(style: HumanoidStyleId, anim: RigAnim): readonly Key[] | null {
  const t = TABLES[style].tracks;
  const direct = t[anim];
  if (direct) return direct;
  switch (anim) {
    case 'attack2': return t.attack1 ?? null;
    case 'attack3': return t.slam ?? t.attack1 ?? null;
    case 'slam': return t.attack3 ?? t.attack1 ?? null;
    default: return null;
  }
}

/** 0..1 how far a kneel has gone down, from the crouch reached (base crouch → KNEEL_CROUCH). Pure. */
export function kneelWeight(baseCrouch: number, crouch: number): number {
  const k = (crouch - baseCrouch) / Math.max(1e-6, KNEEL_CROUCH - baseCrouch);
  return k <= 0 ? 0 : k >= 1 ? 1 : k;
}

// ───────────────────────── solver ─────────────────────────
const chans: number[] = new Array(CH).fill(0);
const tmpA = v3(), tmpB = v3(), tmpDir = v3(), up = v3(), pole = v3(), free = v3();
const BASE_CHANS: Record<HumanoidStyleId, number[]> = {} as Record<HumanoidStyleId, number[]>;
for (const s of Object.keys(TABLES) as HumanoidStyleId[]) {
  const k = key(0, 0, TABLES[s].base);
  BASE_CHANS[s] = k.slice(2) as number[];
}

function loadPose(p: PK, out: number[]): void {
  const k = key(0, 0, p);
  for (let i = 0; i < CH; i++) out[i] = k[i + 2];
}

/**
 * Compute joints for a humanoid.
 * @param u one-shot progress 0..1 (ignored by looping anims)
 * @param t seconds since the anim started (drives loops, breathing and tremble)
 * @param speed current ground speed in units/s (drives stride rate)
 */
export function computeHumanoid(body: HumanoidBody, anim: RigAnim, u: number, t: number, speed: number, sk: Skeleton): void {
  resetSkeletonScalars(sk);
  const table = TABLES[body.style];
  const jo = sk.joints;
  let locomotion = 0;
  let phase = 0;

  if (anim === 'run' || anim === 'charge') {
    loadPose(anim === 'charge' ? table.charge : table.run, chans);
    const minSpeed = anim === 'charge' ? 6 : 1.6;
    const cps = Math.max(speed, minSpeed) / body.strideLen * (anim === 'charge' ? 1.15 : 1);
    phase = t * cps * Math.PI * 2;
    locomotion = anim === 'charge' ? 1.25 : 1;
  } else if (anim === 'spin') {
    loadPose(table.spin, chans);
    sk.yaw = t * Math.PI * 2 * 2.4;
  } else if (anim === 'idle') {
    const base = BASE_CHANS[body.style];
    for (let i = 0; i < CH; i++) chans[i] = base[i];
  } else {
    const track = resolveTrack(body.style, anim);
    if (track) sampleTrack(track, u, chans);
    else { const base = BASE_CHANS[body.style]; for (let i = 0; i < CH; i++) chans[i] = base[i]; }
  }

  // Breathing / idle life (all non-locomotion anims get a little).
  const breath = Math.sin(t * 2.1);
  if (locomotion === 0) {
    chans[C.lean] += breath * 0.018;
    chans[C.crouch] += (Math.sin(t * 2.1 + 0.6) + 1) * 0.008;
    chans[C.hZ] += breath * 0.012;
    chans[C.lZ] += breath * 0.012;
  }
  if (body.gait === 'shamble') {
    chans[C.roll] += Math.sin(t * 1.3) * 0.08;
    chans[C.twist] += Math.sin(t * 0.9) * 0.06;
  }

  // Per-anim scalar extras.
  switch (anim) {
    case 'death': {
      const f = Math.min(1, Math.max(0, (u - 0.16) / 0.4));
      sk.fall = f * f * f;
      if (u > 0.56 && u < 0.72) sk.fall = 1 - Math.sin((u - 0.56) / 0.16 * Math.PI) * 0.06;
      break;
    }
    case 'rise': {
      const k = 1 - Math.min(1, u / 0.85);
      sk.sink = k * k * (3 - 2 * k) * 1.5;
      sk.tremble = 0.012 * k;
      break;
    }
    case 'windup': sk.tremble = 0.006 + 0.016 * u; break;
    case 'stagger': sk.tremble = 0.02 * (1 - u); break;
    case 'dodge': sk.squash = 1 - 0.14 * Math.sin(Math.min(1, u) * Math.PI); break;
    case 'leap': if (u > 0.62 && u < 0.8) sk.squash = 1 - 0.12 * Math.sin((u - 0.62) / 0.18 * Math.PI); break;
    case 'cast': sk.glow = 0.4 + 0.6 * Math.min(1, u / 0.75); break;
    case 'summon': sk.glow = 0.5 + 0.5 * Math.min(1, u / 0.4); sk.tremble = 0.004; break;
    default: break;
  }
  if (body.style === 'cultist' || body.style === 'caller') sk.glow = Math.max(sk.glow, 0.35 + 0.1 * Math.sin(t * 3.1));
  if (anim === 'windup' && (body.style === 'cultist' || body.style === 'caller')) sk.glow = 0.5 + 0.5 * u;

  // ── torso ──
  const lean = chans[C.lean], roll = chans[C.roll], twist = chans[C.twist];
  const lunge = chans[C.lunge];
  let crouch = chans[C.crouch];
  let bob = 0;
  if (locomotion > 0) {
    const s = Math.sin(phase);
    bob = (Math.abs(s) - 0.5) * (body.gait === 'heavy' ? 0.07 : body.gait === 'glide' ? 0.025 : 0.055);
    if (body.gait === 'shamble') bob += Math.sin(phase * 0.5) * 0.03;
  }
  const waist = jo[J.waist];
  setV3(waist, lunge, 0, body.hipZ - crouch + bob);
  setV3(up, 0, 0, 1);
  pitchV3(up, lean);
  rollV3(up, roll);
  const neck = jo[J.neck];
  setV3(neck, waist.x + up.x * body.torsoLen, waist.y + up.y * body.torsoLen, waist.z + up.z * body.torsoLen);
  const head = jo[J.head];
  const headLean = anim === 'drink' ? -0.5 : anim === 'shout' && u > 0.35 && u < 0.85 ? -0.35 : lean * -0.35;
  setV3(tmpA, 0, 0, body.neckLen);
  pitchV3(tmpA, lean + headLean);
  rollV3(tmpA, roll * 0.5);
  setV3(head, neck.x + tmpA.x, neck.y + tmpA.y, neck.z + tmpA.z);
  sk.headTilt = headLean;

  // Shoulders (rotated by twist about the spine, then follow the lean).
  for (let side = 0; side < 2; side++) {
    const sgn = side === 0 ? 1 : -1;
    setV3(tmpA, 0, sgn * body.shoulderW, -0.07);
    yawV3(tmpA, twist);
    pitchV3(tmpA, lean * 0.5);
    const sh = jo[side === 0 ? J.shoulderR : J.shoulderL];
    setV3(sh, neck.x + tmpA.x, neck.y + tmpA.y, neck.z + tmpA.z);
  }

  // ── hands & weapon ──
  const shoulderZ0 = body.hipZ + body.torsoLen - 0.07 - crouch + bob;
  const hAz = chans[C.hAz], hR = chans[C.hR];
  let hx = lunge + Math.cos(hAz) * hR, hy = Math.sin(hAz) * hR, hz = shoulderZ0 + chans[C.hZ];
  const lAz = chans[C.lAz], lR = chans[C.lR];
  let lx = lunge + Math.cos(lAz) * lR, ly = Math.sin(lAz) * lR, lz = shoulderZ0 + chans[C.lZ];
  if (locomotion > 0) {
    const s = Math.sin(phase);
    const armAmp = body.gait === 'glide' ? 0.04 : 0.13 * locomotion;
    lx += s * armAmp;
    lz += Math.abs(s) * 0.03;
    hx -= s * armAmp * 0.35;
  }
  dirFromAngles(chans[C.wAz], chans[C.wEl], tmpDir);
  const two = Math.min(1, Math.max(0, chans[C.two]));
  // Left hand target: blend between free placement and the two-handed grip (pommel side of the right hand).
  setV3(free, lx, ly, lz);
  const gx = hx - tmpDir.x * 0.17, gy = hy - tmpDir.y * 0.17, gz = hz - tmpDir.z * 0.17;
  setV3(tmpB, free.x + (gx - free.x) * two, free.y + (gy - free.y) * two, free.z + (gz - free.z) * two);

  setV3(tmpA, hx, hy, hz);
  setV3(pole, -0.5, 0.7, -0.4);
  solveTwoBone(jo[J.shoulderR], tmpA, body.upperArm, body.foreArm, pole, jo[J.elbowR], jo[J.handR]);
  setV3(pole, -0.5, -0.7, -0.4);
  solveTwoBone(jo[J.shoulderL], tmpB, body.upperArm, body.foreArm, pole, jo[J.elbowL], jo[J.handL]);

  const hand = jo[J.handR];
  setV3(jo[J.grip], hand.x, hand.y, hand.z);
  setV3(jo[J.tip], hand.x + tmpDir.x * body.weaponLen, hand.y + tmpDir.y * body.weaponLen, hand.z + tmpDir.z * body.weaponLen);
  // Off-hand plate (shield): held at the left hand, its normal mostly follows the facing.
  const handL = jo[J.handL];
  setV3(jo[J.off], handL.x + 0.04, handL.y, handL.z);
  const nAz = lAz * 0.3;
  setV3(jo[J.offTip], jo[J.off].x + Math.cos(nAz) * 0.3, jo[J.off].y + Math.sin(nAz) * 0.3, jo[J.off].z);

  // ── legs ──
  const stanceY = body.hipW + 0.04 + Math.max(0, crouch) * 0.12;
  // Kneel (Inc 3): the right knee goes down (its foot back), the left foot steps forward; weighted by the crouch reached.
  const kneelW = anim === 'kneel' || anim === 'kneelRise' ? kneelWeight(TABLES[body.style].base.crouch, crouch) : 0;
  for (let side = 0; side < 2; side++) {
    const sgn = side === 0 ? 1 : -1;
    const hip = jo[side === 0 ? J.hipR : J.hipL];
    setV3(hip, waist.x * 0.9, sgn * body.hipW, waist.z - 0.04);
    let fx: number, fz = 0;
    if (locomotion > 0) {
      const ph = phase + (side === 0 ? 0 : Math.PI);
      const amp = body.strideLen * (body.gait === 'glide' ? 0.12 : body.gait === 'shamble' ? 0.16 : 0.19) * Math.min(1.3, locomotion);
      fx = waist.x - Math.cos(ph) * amp;
      fz = Math.max(0, Math.sin(ph)) * (body.gait === 'glide' ? 0.05 : 0.17) * locomotion;
    } else {
      fx = side === 0 ? 0.06 + lunge * 1.1 : -0.08 + lunge * 0.15;
    }
    if (kneelW > 0) fx += ((side === 0 ? -0.44 : 0.3) - fx) * kneelW;
    if (anim === 'dodge' && u < 0.8) fz = Math.max(fz, 0.12 * Math.sin(Math.min(1, u / 0.8) * Math.PI));
    if (anim === 'leap' && u > 0.2 && u < 0.62) fz = Math.max(fz, 0.28 * Math.sin((u - 0.2) / 0.42 * Math.PI));
    setV3(tmpA, fx, sgn * stanceY, fz);
    setV3(pole, 1, sgn * 0.15, 0.1);
    solveTwoBone(hip, tmpA, body.thigh, body.shin, pole, jo[side === 0 ? J.kneeR : J.kneeL], jo[side === 0 ? J.footR : J.footL]);
  }

  // ── cloth ──
  const sway = locomotion > 0 ? 0.22 * locomotion + Math.sin(phase * 2) * 0.05 : Math.sin(t * 1.7) * 0.04;
  sk.sway = sway + (anim === 'dodge' ? 0.3 : 0) + (anim === 'leap' && u > 0.2 && u < 0.62 ? 0.25 : 0);
  setV3(tmpA, -0.16 - sk.sway * 0.55, 0, -(body.robe ? 0.62 : 0.98) + sk.sway * 0.3);
  pitchV3(tmpA, lean * 0.4);
  setV3(jo[J.cloakEnd], neck.x + tmpA.x, neck.y + tmpA.y, neck.z + tmpA.z);
  const skirtLen = body.robe ? waist.z - 0.02 : 0.34;
  setV3(jo[J.skirtEnd], waist.x - sk.sway * 0.12 + lean * 0.05, 0, waist.z - skirtLen);
  setV3(jo[J.crown], head.x, head.y, head.z + 0.22);
}
