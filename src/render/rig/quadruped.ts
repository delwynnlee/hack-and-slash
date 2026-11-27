/**
 * Quadruped (gorehound) and training-dummy animation (pure).
 *
 * The hound body is three overlapping masses (rump, ribcage, chest) along a spine, a head on a short
 * neck, four two-segment legs (front knees bend back, hind hocks bend forward-down) and a tail.
 * Run = trot (diagonal pairs), charge = gallop (paired fronts / paired hinds) with spine flex.
 */
import type { AnimName } from '../../sim/types';
import { setV3, solveTwoBone, v3 } from './math3';
import { J, resetSkeletonScalars, type Skeleton } from './skeleton';

export const HOUND = {
  rumpX: -0.42, rumpZ: 0.6,
  chestX: 0.32, chestZ: 0.7,
  legUpper: 0.34, legLower: 0.38,
  hipW: 0.15, shoulderW: 0.16,
  strideLen: 2.4,
};

const tmp = v3(), pole = v3();
const sat = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const bump = (u: number, a: number, b: number): number => (u <= a || u >= b ? 0 : Math.sin((u - a) / (b - a) * Math.PI));

/** Fill a hound skeleton. Parameters as computeHumanoid. */
export function computeHound(anim: AnimName, u: number, t: number, speed: number, sk: Skeleton): void {
  resetSkeletonScalars(sk);
  const jo = sk.joints;
  let lunge = 0, crouchF = 0, crouchR = 0, headX = 0.36, headZ = 0.04, headDrop = 0, tailLift = 0.1;
  let gait = 0, phase = 0, gallop = false;
  const breath = Math.sin(t * 2.6);

  switch (anim) {
    case 'run':
    case 'charge': {
      gallop = anim === 'charge';
      gait = gallop ? 1.3 : 1;
      const cps = Math.max(speed, gallop ? 8 : 2) / HOUND.strideLen * (gallop ? 0.9 : 1);
      phase = t * cps * Math.PI * 2;
      headDrop = gallop ? 0.12 : 0.04;
      tailLift = 0.25;
      sk.open = gallop ? 0.5 : 0.15;
      break;
    }
    case 'windup': {
      // Coil: chest low, rump high, head down, paw scrape, growing tremble.
      const k = sat(u / 0.35);
      crouchF = 0.2 * k; crouchR = -0.04 * k; lunge = -0.12 * k; headDrop = 0.16 * k; headX = 0.3;
      sk.tremble = 0.01 + 0.02 * u;
      sk.open = 0.35 * k;
      tailLift = 0.35;
      break;
    }
    case 'attack1': case 'attack2': case 'attack3': case 'slam': {
      // Bite: snap forward and back.
      const strike = bump(u, 0.05, 0.6);
      lunge = 0.35 * strike; crouchF = 0.08 * strike; headX = 0.36 + 0.22 * strike; headDrop = -0.02 + 0.06 * strike;
      sk.open = u < 0.3 ? sat(u / 0.2) : sat((0.55 - u) / 0.25);
      break;
    }
    case 'leap': {
      const air = bump(u, 0.15, 0.7);
      lunge = 0.2 * air; crouchF = -0.1 * air; crouchR = 0.16 * bump(u, 0, 0.2); headX = 0.46; sk.open = air;
      tailLift = 0.4 * air;
      break;
    }
    case 'hit': {
      const k = bump(u, 0, 1);
      lunge = -0.16 * k; headDrop = -0.1 * k; crouchR = 0.06 * k; sk.open = 0.4 * k;
      break;
    }
    case 'stagger': case 'block': case 'recover': {
      const k = anim === 'recover' ? 1 - u : 1;
      crouchF = 0.12 * k; crouchR = 0.1 * k; headDrop = 0.2 * k + Math.sin(t * 9) * 0.03 * k;
      sk.tremble = 0.012 * k;
      tailLift = -0.1;
      break;
    }
    case 'death': {
      const k = sat(u / 0.3);
      crouchF = 0.25 * k; crouchR = 0.2 * k; headDrop = 0.25 * k; sk.open = 0.6 * k;
      sk.fall = Math.pow(sat((u - 0.12) / 0.38), 3);
      tailLift = -0.2;
      break;
    }
    case 'rise': {
      const k = 1 - sat(u / 0.85);
      sk.sink = k * k * (3 - 2 * k) * 1.1;
      crouchF = 0.15 * k;
      break;
    }
    case 'shout': case 'summon': case 'cast': {
      // Howl: head raised, maw open.
      const k = bump(u, 0, 1);
      headDrop = -0.28 * k; headX = 0.3; sk.open = k; crouchR = 0.05 * k;
      break;
    }
    case 'dodge': {
      const k = bump(u, 0, 1);
      crouchF = 0.12 * k; crouchR = 0.12 * k; sk.squash = 1 - 0.1 * k;
      break;
    }
    default: break;
  }
  if (gait === 0) { crouchF += breath * 0.01; headDrop += Math.sin(t * 1.3) * 0.015; }

  // Spine flex for gallop / trot bob.
  let flex = 0, bob = 0;
  if (gait > 0) {
    flex = gallop ? Math.sin(phase) * 0.08 : 0;
    bob = Math.abs(Math.sin(phase)) * (gallop ? 0.07 : 0.035);
  }
  const rump = jo[J.rump], chest = jo[J.chest], waist = jo[J.waist];
  setV3(rump, HOUND.rumpX + lunge * 0.6 - flex, 0, HOUND.rumpZ - crouchR + bob * 0.7);
  setV3(chest, HOUND.chestX + lunge + flex, 0, HOUND.chestZ - crouchF + bob);
  setV3(waist, (rump.x + chest.x) / 2, 0, (rump.z + chest.z) / 2 - 0.02);
  const neck = jo[J.neck];
  setV3(neck, chest.x + 0.16, 0, chest.z + 0.02 - headDrop * 0.4);
  const head = jo[J.head];
  setV3(head, chest.x + headX, 0, chest.z + headZ - headDrop);
  setV3(jo[J.jaw], head.x + 0.16, 0, head.z - 0.05 - sk.open * 0.06);
  const wag = Math.sin(t * (gait > 0 ? 9 : 2.2)) * (gait > 0 ? 0.08 : 0.05);
  setV3(jo[J.tail], rump.x - 0.38, wag, rump.z + tailLift - (gait > 0 ? 0 : 0.12));

  // Legs.
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const right = i % 2 === 0;
    const sgn = right ? 1 : -1;
    const root = front ? chest : rump;
    const topJ = front ? (right ? J.shoulderR : J.shoulderL) : (right ? J.hipHR : J.hipHL);
    const midJ = front ? (right ? J.elbowR : J.elbowL) : (right ? J.hockR : J.hockL);
    const endJ = front ? (right ? J.footR : J.footL) : (right ? J.pawHR : J.pawHL);
    const top = jo[topJ];
    setV3(top, root.x + (front ? 0.04 : -0.02), sgn * (front ? HOUND.shoulderW : HOUND.hipW), root.z - 0.08);
    let fx = root.x + (front ? 0.1 : -0.04), fz = 0;
    if (gait > 0) {
      // Trot: FR+HL in phase; gallop: fronts together, hinds together, half a cycle apart.
      const off = gallop ? (front ? 0 : Math.PI) + (right ? 0 : 0.5) : (front === right ? 0 : Math.PI);
      const ph = phase + off;
      const amp = HOUND.strideLen * (gallop ? 0.2 : 0.14);
      fx += -Math.cos(ph) * amp;
      fz = Math.max(0, Math.sin(ph)) * (gallop ? 0.2 : 0.13);
    }
    if (anim === 'leap') fz = Math.max(fz, 0.25 * bump(u, 0.15, 0.7));
    setV3(tmp, fx, sgn * (front ? HOUND.shoulderW : HOUND.hipW) * 1.05, fz);
    if (front) setV3(pole, -1, sgn * 0.1, 0); else setV3(pole, 1, sgn * 0.1, -0.2);
    solveTwoBone(top, tmp, HOUND.legUpper, HOUND.legLower, pole, jo[midJ], jo[endJ]);
  }
  sk.sway = gait > 0 ? 0.2 : 0;
}

/** Training dummy: a post with a straw sack that wobbles when struck. */
export function computeDummy(anim: AnimName, u: number, t: number, sk: Skeleton): void {
  resetSkeletonScalars(sk);
  const jo = sk.joints;
  let wobble = Math.sin(t * 1.1) * 0.015;
  if (anim === 'hit' || anim === 'stagger') wobble += Math.sin(u * Math.PI * 5) * (1 - u) * (anim === 'stagger' ? 0.3 : 0.18);
  if (anim === 'death') wobble += Math.sin(u * Math.PI * 7) * (1 - u) * 0.35;
  setV3(jo[J.post], 0, 0, 1.55);
  setV3(jo[J.waist], 0, Math.sin(wobble) * 0.35, 0.95);
  setV3(jo[J.neck], Math.sin(wobble) * 0.1, Math.sin(wobble) * 0.6, 1.4);
  setV3(jo[J.head], Math.sin(wobble) * 0.12, Math.sin(wobble) * 0.75, 1.55);
  sk.headTilt = wobble;
}
