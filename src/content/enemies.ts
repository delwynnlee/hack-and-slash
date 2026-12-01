/**
 * Enemy definitions for Milestone 1 (combat laboratory). Numbers follow docs/M1_COMBAT_SPEC.md
 * "Enemies" and GAME_BALANCE.md §4 exactly; everything not fixed by the spec (attack shapes,
 * cooldowns, recoveries, radii, masses, turn rates) is tuned here and nowhere else.
 *
 * Balance pass 1 (harness-tuned, see GAME_BALANCE.md §10 and the spec's revision log): husk poise
 * 15 → 35, claw 7 → 12 damage; knight Shield Bash 10 → 14 damage and a 0.8 s shield riposte.
 * Polish round 2 (harness-tuned with the reactive bot, see the revision log): husk claw wind-up back
 * to 0.55 s (readability); the knight's heavy, ground-telegraphed Overhead Cleave became the skill
 * test (26 → 56; elites +60 % damage: elites.ts); caster / summoner last stand and the caster's stuck
 * fallback.
 *
 * Each behaviour reads its numbers from `def.tuning` through the typed tuning aliases below
 * (`tuningOf` in src/sim/enemies/kit.ts). Angles are radians, times seconds at speed 1.0, distances
 * world units. Wind-ups are clamped at runtime to the fairness floors (0.45 s, heavy 0.8 s) even
 * when an elite modifier speeds the enemy up.
 */
import type { EnemyDef } from '../sim/types';
import { VIGIL_DEF_ID, VIGIL_NAME, VIGIL_RIG, VIGIL_STATS, VIGIL_XP } from './dungeons/ossuary/boss';

const deg = (d: number): number => (d * Math.PI) / 180;

/** Swarmer (Husk): surrounds the player in ring slots and claws when it holds an attack token. */
export type SwarmerTuning = {
  turnRate: number;
  /** ± fraction applied to base move speed per individual (shamble variety). */
  speedVariance: number;
  clawWindup: number;
  clawStrike: number;
  clawRecovery: number;
  clawCooldown: number;
  /** Cone radius of the claw (telegraph and hit). */
  clawRange: number;
  clawHalfAngle: number;
  clawDamage: number;
  clawStagger: number;
  clawKnockback: number;
  /** Forward push (units/s) of the lunge when the claw lands. */
  clawLunge: number;
  /** Centre distance to the player at which a wind-up may begin. */
  engageRange: number;
  /** Radius of the inner surround ring (8 slots) and the outer waiting ring (12 slots). */
  ringRadius: number;
  outerRingRadius: number;
};

/** Guardian (Grave Knight): frontal guard, slow turn, Shield Bash and heavy Overhead Cleave. */
export type GuardianTuning = {
  turnRate: number;
  /** Distance the knight tries to hold while closing in. */
  holdRange: number;
  /** Max facing error (rad) at which an attack may start — flanking denies attacks. */
  attackArc: number;
  bashWindup: number;
  bashStrike: number;
  bashRecovery: number;
  bashCooldown: number;
  bashRange: number;
  bashHalfAngle: number;
  bashDamage: number;
  bashStagger: number;
  bashKnockback: number;
  cleaveWindup: number;
  cleaveStrike: number;
  cleaveRecovery: number;
  cleaveCooldown: number;
  cleaveLength: number;
  cleaveWidth: number;
  cleaveDamage: number;
  cleaveStagger: number;
  cleaveKnockback: number;
  cleaveHitstopMs: number;
  cleaveShake: number;
  /** Seconds the guard stays down after a stagger begins. */
  guardDropAfterStagger: number;
  /**
   * Shield riposte: for this many seconds after a hit lands on the raised guard, a ready Shield Bash
   * starts at once (no think delay) whenever the attacker is inside the bash cone, instead of only
   * inside the narrow attack arc. 0 disables. Hitting the shield is answered; flanking is not.
   */
  riposteWindow: number;
};

/** Caster (Ash Cultist): keeps range, strafes, Ember Bolt and Ash Ring. */
export type CasterTuning = {
  turnRate: number;
  preferredMin: number;
  preferredMax: number;
  backOffRange: number;
  strafeSpeedMult: number;
  boltWindup: number;
  boltStrike: number;
  boltRecovery: number;
  boltCooldown: number;
  boltSpeed: number;
  boltRange: number;
  boltDamage: number;
  boltStagger: number;
  boltBurnDuration: number;
  /** Burn damage per second. */
  boltBurnDps: number;
  /** Length of the short line telegraph shown during the cast. */
  boltTelegraphLength: number;
  ringInterval: number;
  ringIntervalJitter: number;
  ringRadius: number;
  /** Seconds from the telegraph appearing under the player to the eruption. */
  ringDelay: number;
  ringRecovery: number;
  ringDamage: number;
  ringStagger: number;
  ringKnockback: number;
  /** Max distance to the player at which either spell is cast. */
  castRange: number;
  /**
   * Last stand (≤ 2 enemies left, all casters / summoners): no backing off; keeps lastStandMin–
   * lastStandMax from the player and casts only within lastStandMax, so the player can catch it.
   */
  lastStandMin: number;
  lastStandMax: number;
  /**
   * Stuck fallback: after this long without a line of fire and without casting, cast an Ash Ring if
   * ready (it needs no line of fire), else walk to a reachable firing spot (wider search, closer
   * rings) or skirt the obstacle.
   */
  stuckAfter: number;
};

/** Charger (Gorehound): circles, line-telegraphed charge, wall stun, melee bite. */
export type ChargerTuning = {
  turnRate: number;
  circleMin: number;
  circleMax: number;
  chargeWindup: number;
  chargeSpeed: number;
  chargeDistance: number;
  chargeRecovery: number;
  chargeCooldown: number;
  chargeMinRange: number;
  chargeDamage: number;
  chargeStagger: number;
  chargeKnockback: number;
  chargeHitstopMs: number;
  chargeShake: number;
  /** Stun when the charge slams into a wall or pillar. */
  wallStun: number;
  biteWindup: number;
  biteStrike: number;
  biteRecovery: number;
  biteCooldown: number;
  biteRange: number;
  biteHalfAngle: number;
  biteDamage: number;
  biteStagger: number;
  biteKnockback: number;
};

/** Summoner (Bone Caller): hangs back behind allies, flees, channels to raise husks. */
export type SummonerTuning = {
  turnRate: number;
  keepDistance: number;
  fleeRange: number;
  summonInterval: number;
  firstSummonDelay: number;
  channel: number;
  channelRecovery: number;
  /** Retry delay after a channel is cancelled by a stagger. */
  interruptedRetry: number;
  summonCount: number;
  maxSummons: number;
  /** Distance from the caller at which the husks rise. */
  summonDistance: number;
  summonSpotRadius: number;
  /** Last stand (≤ 2 enemies left, all casters / summoners): no fleeing; holds this distance. */
  lastStandDistance: number;
};

/** Dummy: immortal target that heals and feeds the DPS meter. */
export type DummyTuning = {
  healDelay: number;
  dpsWindow: number;
};

type Def<T> = EnemyDef & { tuning: T };

export const HUSK: Def<SwarmerTuning> = {
  id: 'husk',
  name: 'Husk',
  rig: 'husk',
  behaviour: 'swarmer',
  maxLife: 34,
  armor: 5,
  resists: {},
  moveSpeed: 2.4,
  radius: 0.4,
  mass: 1,
  maxPoise: 35,
  xp: 3, // GAME_BALANCE §7 base XP (M2 W0; was 4). The lab never reads XP.
  tuning: {
    turnRate: 7,
    speedVariance: 0.15,
    clawWindup: 0.55,
    clawStrike: 0.2,
    clawRecovery: 0.3,
    clawCooldown: 1.6,
    clawRange: 1.4,
    clawHalfAngle: deg(45),
    clawDamage: 12,
    clawStagger: 6,
    clawKnockback: 1.5,
    clawLunge: 3.5,
    engageRange: 1.55,
    ringRadius: 1.45,
    outerRingRadius: 2.7,
  },
  lore: 'Villagers buried without rites. The ash remembers their hunger, if not their names.',
};

export const GRAVE_KNIGHT: Def<GuardianTuning> = {
  id: 'grave_knight',
  name: 'Grave Knight',
  rig: 'grave_knight',
  behaviour: 'guardian',
  maxLife: 120,
  armor: 30,
  resists: {},
  moveSpeed: 1.9,
  radius: 0.55,
  mass: 2.5,
  maxPoise: 90,
  xp: 10, // GAME_BALANCE §7 base XP (M2 W0; was 14). The lab never reads XP.
  guard: { halfAngle: deg(70), reduction: 0.8, active: true },
  tuning: {
    turnRate: 2.2,
    holdRange: 1.5,
    attackArc: deg(20),
    bashWindup: 0.5,
    bashStrike: 0.2,
    bashRecovery: 0.4,
    bashCooldown: 2.8,
    bashRange: 1.8,
    bashHalfAngle: deg(50),
    bashDamage: 14,
    bashStagger: 20,
    bashKnockback: 7,
    cleaveWindup: 1.0,
    cleaveStrike: 0.25,
    cleaveRecovery: 0.9,
    cleaveCooldown: 5.5,
    cleaveLength: 3,
    cleaveWidth: 1.2,
    cleaveDamage: 56,
    cleaveStagger: 40,
    cleaveKnockback: 5,
    cleaveHitstopMs: 50,
    cleaveShake: 0.25,
    guardDropAfterStagger: 2,
    riposteWindow: 0.8,
  },
  lore: 'Sworn to guard the covenant crypt, they kept the oath long after the flesh gave out.',
};

export const ASH_CULTIST: Def<CasterTuning> = {
  id: 'ash_cultist',
  name: 'Ash Cultist',
  rig: 'ash_cultist',
  behaviour: 'caster',
  maxLife: 55,
  armor: 10,
  resists: { resFire: 0.5 },
  moveSpeed: 2.8,
  radius: 0.4,
  mass: 1,
  maxPoise: 25,
  xp: 6, // GAME_BALANCE §7 base XP (M2 W0; was 9). The lab never reads XP.
  tuning: {
    turnRate: 6,
    preferredMin: 6,
    preferredMax: 9,
    backOffRange: 4,
    strafeSpeedMult: 0.7,
    boltWindup: 0.7,
    boltStrike: 0.15,
    boltRecovery: 0.3,
    boltCooldown: 2.8,
    boltSpeed: 9,
    boltRange: 14,
    boltDamage: 12,
    boltStagger: 8,
    boltBurnDuration: 2,
    boltBurnDps: 2,
    boltTelegraphLength: 3,
    ringInterval: 8,
    ringIntervalJitter: 1,
    ringRadius: 1.8,
    ringDelay: 1.2,
    ringRecovery: 0.3,
    ringDamage: 18,
    ringStagger: 15,
    ringKnockback: 2,
    castRange: 11,
    lastStandMin: 3.5,
    lastStandMax: 5,
    stuckAfter: 2,
  },
  lore: 'Pyre-keepers who breathe cinders. Their prayers end in fire, and so do their congregations.',
};

export const GOREHOUND: Def<ChargerTuning> = {
  id: 'gorehound',
  name: 'Gorehound',
  rig: 'gorehound',
  behaviour: 'charger',
  maxLife: 80,
  armor: 20,
  resists: {},
  moveSpeed: 3.6,
  radius: 0.5,
  mass: 1.6,
  maxPoise: 40,
  xp: 7, // GAME_BALANCE §7 base XP (M2 W0; was 11). The lab never reads XP.
  tuning: {
    turnRate: 7,
    circleMin: 5,
    circleMax: 7,
    chargeWindup: 0.8,
    chargeSpeed: 14,
    chargeDistance: 9,
    chargeRecovery: 0.5,
    chargeCooldown: 4.5,
    chargeMinRange: 3.5,
    chargeDamage: 18,
    chargeStagger: 30,
    chargeKnockback: 9,
    chargeHitstopMs: 40,
    chargeShake: 0.2,
    wallStun: 1.5,
    biteWindup: 0.45,
    biteStrike: 0.15,
    biteRecovery: 0.35,
    biteCooldown: 1.4,
    biteRange: 1.3,
    biteHalfAngle: deg(40),
    biteDamage: 6,
    biteStagger: 8,
    biteKnockback: 2,
  },
  lore: 'Bred to run down deserters. Death only made them faster, and less particular.',
};

export const BONE_CALLER: Def<SummonerTuning> = {
  id: 'bone_caller',
  name: 'Bone Caller',
  rig: 'bone_caller',
  behaviour: 'summoner',
  maxLife: 70,
  armor: 8,
  resists: {},
  moveSpeed: 2.2,
  radius: 0.4,
  mass: 1,
  maxPoise: 20,
  xp: 7, // GAME_BALANCE §7 base XP (M2 W0; was 12). The lab never reads XP.
  tuning: {
    turnRate: 5,
    keepDistance: 8,
    fleeRange: 4,
    summonInterval: 7,
    firstSummonDelay: 2.5,
    channel: 1.2,
    channelRecovery: 0.3,
    interruptedRetry: 3.5,
    summonCount: 2,
    maxSummons: 6,
    summonDistance: 2.2,
    summonSpotRadius: 0.7,
    lastStandDistance: 4.5,
  },
  lore: 'A priest who learned the names of the dead, and now will not let them rest.',
};

export const TRAINING_DUMMY: Def<DummyTuning> = {
  id: 'training_dummy',
  name: 'Training Dummy',
  rig: 'dummy',
  behaviour: 'dummy',
  // "Infinite" life: dealDamage never lets a dummy drop below 1, and it heals to full when idle.
  maxLife: 10000,
  armor: 0,
  resists: {},
  moveSpeed: 0,
  radius: 0.45,
  mass: Infinity,
  maxPoise: Infinity,
  xp: 0,
  tuning: {
    healDelay: 3,
    dpsWindow: 5,
  },
  lore: 'Straw, sackcloth and old nails. It has outlasted every recruit who ever struck it.',
};

/**
 * The Ashen Vigil (M2 Inc 3, SPEC §6.12; B): the Ossuary's boss. Its attack table, cadences and stats are the single
 * source in content/dungeons/ossuary/boss.ts (VIGIL_STATS, VIGIL_ATTACKS); the behaviour reads them there, so `tuning`
 * holds only the movement numbers the shared AI code reads (`turnRate` while it waits out its grace). Rank 'boss' and the
 * look (`vis.equipment` = VIGIL_EQUIPMENT, `vis.scale` = VIGIL_VIS_SCALE) are set by `createEnemy` (factory.ts) from the
 * behaviour. The lab never spawns it (the sandbox may: it then fights without the arena script).
 */
export const ASHEN_VIGIL: Def<VigilTuning> = {
  id: VIGIL_DEF_ID,
  name: VIGIL_NAME,
  rig: VIGIL_RIG,
  behaviour: 'boss_vigil',
  maxLife: VIGIL_STATS.maxLife,
  armor: VIGIL_STATS.armor,
  resists: {},
  moveSpeed: VIGIL_STATS.moveSpeed,
  radius: VIGIL_STATS.radius,
  mass: VIGIL_STATS.mass,
  maxPoise: VIGIL_STATS.maxPoise,
  xp: VIGIL_XP,
  guard: { halfAngle: VIGIL_STATS.guardHalfAngle, reduction: VIGIL_STATS.guardReduction, active: true },
  tuning: { turnRate: VIGIL_STATS.turnRate, holdRange: VIGIL_STATS.holdRange, attackArc: VIGIL_STATS.attackArc },
  lore: 'The last of the watch would not lie down. It kneels at the ember gate still, and the choir sings it awake.',
};

/** The Vigil's movement tuning (its attacks are VIGIL_ATTACKS, content/dungeons/ossuary/boss.ts). */
export type VigilTuning = { turnRate: number; holdRange: number; attackArc: number };

/** Every enemy the lab can spawn, keyed by id (the sandbox menu lists these in order). */
export const ENEMIES: Record<string, EnemyDef> = {
  husk: HUSK,
  grave_knight: GRAVE_KNIGHT,
  ash_cultist: ASH_CULTIST,
  gorehound: GOREHOUND,
  bone_caller: BONE_CALLER,
  training_dummy: TRAINING_DUMMY,
  // M2 Inc 3 (B): appended last, so the sandbox lists the M1 foes first.
  [VIGIL_DEF_ID]: ASHEN_VIGIL,
};
