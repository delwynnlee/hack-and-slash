/**
 * Rig part definitions: which painted texture hangs on which joints, how it sorts and squashes.
 *
 * Bone parts stretch from joint `a` (texture anchor) to joint `b`; their texture is painted for a
 * nominal length `len` (world units). Billboards (`b === null`) sit upright at `a`. Parts with `views`
 * have front (`.f`) and back (`.b`) textures chosen by facing. `plate` parts (shields) orient by the
 * a → plate joint normal. Glow points are additive sprites drawn above the lighting pass.
 */
import type { EquipmentVisuals, RigId } from '../../sim/types';
import { revChest, revHelm, revWeapon } from '../art/revenant';
import { VIGIL_CREST_U, VIGIL_PART_KEYS } from '../art/vigil';
import { HUMANOID_BODIES } from './humanoid';
import { HOUND } from './quadruped';
import { J, type JointId } from './skeleton';

export interface PartDef {
  id: string;
  a: JointId;
  b: JointId | null;
  len: number;
  tex: string;
  views: boolean;
  /** 0..1 width loss when seen side-on. */
  squash: number;
  bias: number;
  /** Billboards: fraction of the torso tilt they follow. */
  tilt?: number;
  /** Plate normal joint (shields). */
  plate?: JointId;
  /** Hound head: has a side-profile texture (`.s`) and open-maw variants (`.fo`, `.so`). */
  profile?: boolean;
}

export interface GlowDef {
  joint: JointId;
  color: number;
  /** Radius in world units at full glow. */
  size: number;
  /** Base intensity; multiplied by skeleton.glow when `fromGlow`. */
  alpha: number;
  fromGlow: boolean;
  /** Also casts a light into the light map. */
  light: number;
}

export type Skel = 'humanoid' | 'hound' | 'dummy';

export interface RigSpec {
  skel: Skel;
  parts: PartDef[];
  glows: GlowDef[];
  /** Approximate height in world units (labels, health bars, hit flashes). */
  height: number;
  /** Blob shadow radius in world units. */
  shadow: number;
  /** Floor of skeleton.glow for `fromGlow` glows while no anim raises it (the ember blade's resting glow); absent = 0. */
  glowBase?: number;
}

const bone = (id: string, a: JointId, b: JointId, len: number, tex: string, bias: number, views = false, squash = 0): PartDef => ({ id, a, b, len, tex, views, squash, bias });
const board = (id: string, a: JointId, tex: string, bias: number, views = true, tilt = 0, squash = 0): PartDef => ({ id, a, b: null, len: 0, tex, views, squash, bias, tilt });

function legs(thigh: number, shin: number, thighTex: string, shinTex: string): PartDef[] {
  return [
    bone('thighR', J.hipR, J.kneeR, thigh, thighTex, -0.08),
    bone('shinR', J.kneeR, J.footR, shin, shinTex, -0.09),
    bone('thighL', J.hipL, J.kneeL, thigh, thighTex, -0.08),
    bone('shinL', J.kneeL, J.footL, shin, shinTex, -0.09),
  ];
}

function arms(upper: number, fore: number, uTex: string, fTex: string): PartDef[] {
  return [
    bone('uarmR', J.shoulderR, J.elbowR, upper, uTex, 0.02),
    bone('farmR', J.elbowR, J.handR, fore, fTex, 0.07),
    bone('uarmL', J.shoulderL, J.elbowL, upper, uTex, 0.02),
    bone('farmL', J.elbowL, J.handL, fore, fTex, 0.07),
  ];
}

function revenantSpec(eq: EquipmentVisuals): RigSpec {
  const b = HUMANOID_BODIES.revenant;
  const c = revChest(eq.chest), h = revHelm(eq.helm), w = revWeapon(eq.weapon);
  const parts: PartDef[] = [
    bone('cloak', J.neck, J.cloakEnd, 1, `rev.cloak.${c}`, -0.01, true, 0.25),
    ...legs(b.thigh, b.shin, `rev.thigh.${c}`, `rev.shin.${c}`),
    bone('hips', J.waist, J.skirtEnd, 0.34, `rev.hips.${c}`, -0.02, true, 0.3),
    bone('torso', J.neck, J.waist, b.torsoLen, `rev.torso.${c}`, 0, true, 0.28),
    board('head', J.head, `rev.head.${h}`, 0.12, true, 0.5),
    ...arms(b.upperArm, b.foreArm, `rev.uarm.${c}`, `rev.farm.${c}`),
    bone('weapon', J.grip, J.tip, b.weaponLen, `rev.weapon.${w}`, 0.04),
  ];
  const glows: GlowDef[] = [];
  if (w === 'ascendant') glows.push({ joint: J.tip, color: 0xff7a2a, size: 0.32, alpha: 0.22, fromGlow: false, light: 0 });
  return { skel: 'humanoid', parts, glows, height: 1.9, shadow: 0.42 };
}

function huskSpec(): RigSpec {
  const b = HUMANOID_BODIES.husk;
  return {
    skel: 'humanoid', height: 1.55, shadow: 0.36,
    // Claw pre-tell eye flare (driven by skeleton.glow, which EntityLayer sets from huskTell while the
    // husk's claw telegraph is up): a hot core over an ember halo that also lights the husk's body.
    glows: [
      { joint: J.head, color: 0xff3a14, size: 0.46, alpha: 0.85, fromGlow: true, light: 0.9 },
      { joint: J.head, color: 0xffe2a0, size: 0.15, alpha: 1, fromGlow: true, light: 0 },
    ],
    parts: [
      ...legs(b.thigh, b.shin, 'husk.thigh', 'husk.shin'),
      bone('hips', J.waist, J.skirtEnd, 0.34, 'husk.hips', -0.02, true, 0.3),
      bone('torso', J.neck, J.waist, b.torsoLen, 'husk.torso', 0, true, 0.3),
      board('head', J.head, 'husk.head', 0.12, true, 0.6),
      ...arms(b.upperArm, b.foreArm, 'husk.uarm', 'husk.farm'),
    ],
  };
}

/**
 * Inc 3 (SPEC §6.12 "Body", hand-off R15): Grave Knight equipment part ids → atlas keys. Only the Ashen Vigil's
 * VIGIL_EQUIPMENT ids exist (content/dungeons/ossuary/boss.ts); any other or absent id keeps the knight's own part.
 */
export const KNIGHT_GEAR_IDS = {
  helm: { vigil_crest: VIGIL_PART_KEYS.head },
  chest: { vigil_cape: VIGIL_PART_KEYS.cape },
  weapon: { vigil_ember_blade: VIGIL_PART_KEYS.weapon },
} as const satisfies { helm: Record<string, string>; chest: Record<string, string>; weapon: Record<string, string> };

const own = <T>(table: Readonly<Record<string, T>>, id: string | undefined): T | undefined =>
  id !== undefined && Object.prototype.hasOwnProperty.call(table, id) ? table[id] : undefined;

/** The ember blade's glow (additive, at the tip; `fromGlow` so the Vigil presentation can swell / gutter it). */
export const EMBER_BLADE_GLOWS: readonly GlowDef[] = [
  { joint: J.tip, color: 0xff7a2a, size: 0.42, alpha: 0.75, fromGlow: true, light: 0.75 },
  { joint: J.tip, color: 0xffd08a, size: 0.14, alpha: 0.9, fromGlow: true, light: 0 },
];
/** Resting glow of the ember blade outside a presentation (skeleton.glow floor, RigSpec.glowBase). */
export const EMBER_BLADE_GLOW_BASE = 0.55;

function knightSpec(eq: EquipmentVisuals): RigSpec {
  const b = HUMANOID_BODIES.knight;
  const head = own<string>(KNIGHT_GEAR_IDS.helm, eq.helm) ?? 'knight.head';
  const cape = own<string>(KNIGHT_GEAR_IDS.chest, eq.chest) ?? 'knight.cape';
  const weapon = own<string>(KNIGHT_GEAR_IDS.weapon, eq.weapon) ?? 'knight.weapon';
  const blade = weapon === VIGIL_PART_KEYS.weapon;
  return {
    skel: 'humanoid', height: 2.1 + (head === VIGIL_PART_KEYS.head ? VIGIL_CREST_U : 0), shadow: 0.5,
    glows: blade ? EMBER_BLADE_GLOWS.map((g) => ({ ...g })) : [],
    ...(blade ? { glowBase: EMBER_BLADE_GLOW_BASE } : {}),
    parts: [
      bone('cape', J.neck, J.cloakEnd, 1, cape, -0.01, true, 0.25),
      ...legs(b.thigh, b.shin, 'knight.thigh', 'knight.shin'),
      bone('hips', J.waist, J.skirtEnd, 0.34, 'knight.hips', -0.02, true, 0.3),
      bone('torso', J.neck, J.waist, b.torsoLen, 'knight.torso', 0, true, 0.25),
      board('head', J.head, head, 0.12, true, 0.5),
      ...arms(b.upperArm, b.foreArm, 'knight.uarm', 'knight.farm'),
      bone('weapon', J.grip, J.tip, b.weaponLen, weapon, 0.04),
      { id: 'shield', a: J.off, b: null, len: 0, tex: 'knight.shield', views: true, squash: 0, bias: 0.1, plate: J.offTip },
    ],
  };
}

function cultistSpec(): RigSpec {
  const b = HUMANOID_BODIES.cultist;
  return {
    skel: 'humanoid', height: 1.85, shadow: 0.38,
    glows: [
      { joint: J.handR, color: 0xff6a20, size: 0.32, alpha: 0.9, fromGlow: true, light: 0.55 },
      { joint: J.handL, color: 0xff6a20, size: 0.32, alpha: 0.9, fromGlow: true, light: 0 },
    ],
    parts: [
      bone('skirt', J.waist, J.skirtEnd, b.hipZ - 0.02, 'cult.skirt', -0.03, true, 0.25),
      bone('torso', J.neck, J.waist, b.torsoLen, 'cult.torso', 0, true, 0.28),
      board('head', J.head, 'cult.head', 0.12, true, 0.5),
      ...arms(b.upperArm, b.foreArm, 'cult.uarm', 'cult.farm'),
    ],
  };
}

function callerSpec(): RigSpec {
  const b = HUMANOID_BODIES.caller;
  return {
    skel: 'humanoid', height: 2.3, shadow: 0.38,
    glows: [{ joint: J.tip, color: 0x8fe0c0, size: 0.38, alpha: 0.85, fromGlow: true, light: 0.6 }],
    parts: [
      bone('skirt', J.waist, J.skirtEnd, b.hipZ - 0.02, 'caller.skirt', -0.03, true, 0.25),
      bone('torso', J.neck, J.waist, b.torsoLen, 'caller.torso', 0, true, 0.28),
      board('head', J.head, 'caller.head', 0.12, true, 0.5),
      ...arms(b.upperArm, b.foreArm, 'caller.uarm', 'caller.farm'),
      bone('staff', J.grip, J.tip, b.weaponLen, 'caller.staff', 0.05),
    ],
  };
}

function houndSpec(): RigSpec {
  const legsDefs: PartDef[] = [];
  const sets: [JointId, JointId, JointId, string][] = [
    [J.shoulderR, J.elbowR, J.footR, 'hound.fleg'],
    [J.shoulderL, J.elbowL, J.footL, 'hound.fleg'],
    [J.hipHR, J.hockR, J.pawHR, 'hound.hleg'],
    [J.hipHL, J.hockL, J.pawHL, 'hound.hleg'],
  ];
  sets.forEach(([a, m, e, tex], i) => {
    legsDefs.push(bone(`leg${i}u`, a, m, HOUND.legUpper, `${tex}.u`, -0.02));
    legsDefs.push(bone(`leg${i}l`, m, e, HOUND.legLower, `${tex}.l`, -0.03));
  });
  return {
    skel: 'hound', height: 1.2, shadow: 0.62, glows: [],
    parts: [
      ...legsDefs,
      bone('tail', J.rump, J.tail, 0.45, 'hound.tail', -0.02),
      board('rump', J.rump, 'hound.rump', 0.01, false),
      bone('ribs', J.chest, J.rump, HOUND.chestX - HOUND.rumpX, 'hound.ribs', 0.02),
      board('chest', J.chest, 'hound.chest', 0.03, false),
      { id: 'head', a: J.head, b: null, len: 0, tex: 'hound.head', views: true, squash: 0, bias: 0.06, profile: true },
    ],
  };
}

function dummySpec(): RigSpec {
  return {
    skel: 'dummy', height: 1.75, shadow: 0.36, glows: [],
    parts: [
      { id: 'post', a: J.origin, b: null, len: 0, tex: 'dummy.post', views: false, squash: 0, bias: -0.05 },
      board('bar', J.neck, 'dummy.bar', 0.0, false, 0.6),
      board('body', J.waist, 'dummy.body', 0.02, false, 0.8),
      board('head', J.head, 'dummy.head', 0.04, false, 1),
    ],
  };
}

/** Build the part list for a rig and its equipment. */
export function rigSpec(rig: RigId, eq: EquipmentVisuals): RigSpec {
  switch (rig) {
    case 'revenant': return revenantSpec(eq);
    case 'husk': return huskSpec();
    case 'grave_knight': return knightSpec(eq);
    case 'ash_cultist': return cultistSpec();
    case 'bone_caller': return callerSpec();
    case 'gorehound': return houndSpec();
    case 'dummy': return dummySpec();
    default: return huskSpec();
  }
}

/** Stable cache key for a rig + equipment combination (rebuild parts only when it changes). */
export function equipmentKey(rig: RigId, eq: EquipmentVisuals): string {
  if (rig === 'revenant') return `${rig}|${eq.weapon ?? ''}|${eq.helm ?? ''}|${eq.chest ?? ''}|${eq.aura ?? ''}`;
  // Inc 3: the Grave Knight rig carries the Vigil's parts (an unequipped knight keeps the bare rig key).
  if (rig === 'grave_knight' && (eq.weapon || eq.helm || eq.chest)) return `${rig}|${eq.weapon ?? ''}|${eq.helm ?? ''}|${eq.chest ?? ''}`;
  return rig;
}
