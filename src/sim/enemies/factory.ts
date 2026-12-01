/**
 * Enemy factory: builds a fully initialised enemy (or training dummy) from its definition in
 * src/content/enemies.ts and spawns it into the world.
 *
 *  - Stats: life, armour, resistances, move speed (husks get ±15 % individual variance), poise;
 *    enemies never crit (critChance 0).
 *  - Elites: +150 % life, +60 % damage ('elite' damage-pool modifier), +20 % speed, tint, larger
 *    scale, name prefix, ×4 xp (ELITE_XP_MULT) and one modifier (Ironclad / Frenzied) rolled with world.rng.
 *  - Spawn presentation: 'rise' plays the 0.9 s rise animation (rooted, no attacks, super armour,
 *    0.6 s of invulnerability; both shortened by the lab's tier delivery, e.g. 0.45 s / 0.3 s at
 *    Ascendant) and emits a 'spawn' fx; 'portal'/'summon' emit only the fx.
 *    Every new enemy also waits a short spawn grace before its first decision.
 *  - M2 (SPEC §5.5): `areaLevel` applies area scaling (source 'area') before the elite package, `rank` sets
 *    `entity.rank`; both absent in the lab, which therefore builds exactly the M1 enemies.
 *  - Inc 3 (R15, SPEC §6.12 "Body"): a 'boss_vigil' def is never an elite, always rank 'boss', and wears the boss look
 *    (`vis.equipment = { ...VIGIL_EQUIPMENT }`, `vis.scale = VIGIL_VIS_SCALE`).
 */
import type { Vec2 } from '../../core/math';
import { VIGIL_EQUIPMENT, VIGIL_VIS_SCALE } from '../../content/dungeons/ossuary/boss';
import { ENEMIES } from '../../content/enemies';
import type { SwarmerTuning } from '../../content/enemies';
import { startAction } from '../actions';
import { Stats } from '../stats';
import type { ActionSpec, Entity, EntityId, EntityRank, StatId, WorldLike } from '../types';
import { makeEntity } from '../world';
import { deliveryRiseSeconds } from '../arena/state';
import { ELITE_MODIFIERS, ELITE_SCALE, ELITE_XP_MULT, applyAreaLevel, applyElite, applyScale, rollEliteModifier } from './elites';
import type { EliteModifierId } from './elites';
import { ensureEnemyHooks } from './hooks';
import { ELITE_MODIFIER_KEY, SUMMONER_KEY, tuningOf } from './kit';

export type SpawnStyle = 'rise' | 'portal' | 'summon' | 'none';

export interface EnemySpawnOptions {
  elite?: boolean;
  /** multiplier on life & damage for endless waves */
  scale?: number;
  /** Force an elite modifier instead of rolling one with world.rng. */
  modifier?: EliteModifierId;
  /** Replaces the base name (e.g. 'Watch Captain'); elites still get their modifier prefix. */
  title?: string;
  /** Visual scale multiplier on top of the elite scale. */
  visScale?: number;
  /** Spawn presentation (default 'none'). */
  spawnStyle?: SpawnStyle;
  /**
   * Seconds of the 'rise' (default: the lab's tier delivery, else RISE_SECONDS). The rise's
   * invulnerability scales with it (RISE_INVULNERABLE_SECONDS per RISE_SECONDS).
   */
  riseSeconds?: number;
  /** Bone Caller that raised this enemy (counts toward its summon cap). */
  summonerId?: EntityId;
  /** Initial facing in radians (default: toward the player, else a random heading). */
  facing?: number;
  /** Seconds before the first decision (default 0.5; a rise adds its own duration). */
  grace?: number;
  /** Emit an 'announce' fx for elites (default true). */
  announce?: boolean;
  /**
   * M2 area level (SPEC §5.5): `applyAreaLevel(stats, areaLevel)` runs INSIDE createEnemy before the elite
   * package and before `maxLife` is copied into `health`; the level is kept in `data[AREA_LEVEL_KEY]` and a
   * Bone Caller's summons inherit it (through `summonerId`) when they pass none. Absent = M1 behaviour (the lab
   * never passes it, so lab enemies are unchanged). Draws no RNG.
   */
  areaLevel?: number;
  /** M2 rank (SPEC §5.5): copied into `entity.rank` after the area and elite modifiers. Absent = M1 behaviour (no rank field). */
  rank?: EntityRank;
}

/** entity.data key: the area level an enemy was scaled to (absent in the lab). */
export const AREA_LEVEL_KEY = 'enemies.areaLevel';

/** The area level `e` was created at (createEnemy's `areaLevel`), or undefined (lab enemies). */
export function enemyAreaLevel(e: Entity | undefined): number | undefined {
  const v = e?.data[AREA_LEVEL_KEY];
  return typeof v === 'number' ? v : undefined;
}

export const RISE_ACTION_ID = 'enemy.rise';
export const RISE_SECONDS = 0.9;
export const RISE_INVULNERABLE_SECONDS = 0.6;
export const DEFAULT_SPAWN_GRACE = 0.5;
/** ai.mem key: world.time before which a fresh enemy makes no decisions. */
export const GRACE_KEY = 'graceUntil';

const RISE_SPEC: ActionSpec = {
  id: RISE_ACTION_ID, anim: 'rise', duration: RISE_SECONDS, speedStat: null, moveMult: 0, turnRate: 0, cancelAfter: 1, superArmor: true,
};

/**
 * Create an enemy from its definition id and spawn it into the world at `pos`. Returns the spawned
 * entity. Throws on an unknown id (a content error, not a runtime condition).
 */
export function createEnemy(w: WorldLike, defId: string, pos: Vec2, opts?: EnemySpawnOptions): Entity {
  const def = ENEMIES[defId];
  if (!def) throw new Error(`createEnemy: unknown enemy definition '${defId}'`);
  const o = opts ?? {};
  ensureEnemyHooks(w);

  const isDummy = def.behaviour === 'dummy';
  // Inc 3 (R15, SPEC §6.12 "Body"): the Vigil is never an elite; it always has rank 'boss' and the boss look.
  const isBoss = def.behaviour === 'boss_vigil';
  const elite = !!o.elite && !isDummy && !isBoss;
  let moveSpeed = def.moveSpeed;
  if (def.behaviour === 'swarmer') {
    const v = tuningOf<SwarmerTuning>(def).speedVariance;
    if (v > 0) moveSpeed *= 1 + w.rng.range(-v, v);
  }
  const base: Partial<Record<StatId, number>> = {
    maxLife: def.maxLife, armor: def.armor, moveSpeed, maxPoise: def.maxPoise, critChance: 0,
  };
  for (const k of Object.keys(def.resists) as (keyof typeof def.resists)[]) base[k] = def.resists[k];
  const stats = new Stats(base);

  // M2 area scaling first (SPEC §5.5), then the elite package; summons inherit their caller's area level.
  const areaLevel = o.areaLevel ?? (o.summonerId !== undefined ? enemyAreaLevel(w.get(o.summonerId)) : undefined);
  if (areaLevel !== undefined && !isDummy) applyAreaLevel(stats, areaLevel);

  let modifier: EliteModifierId | null = null;
  if (elite) {
    modifier = o.modifier ?? rollEliteModifier(w.rng);
    applyElite(stats, modifier);
  }
  if (o.scale !== undefined) applyScale(stats, o.scale);

  const maxLife = stats.get('maxLife');
  const maxPoise = stats.get('maxPoise');
  const baseName = o.title ?? def.name;
  const player = w.player();
  const facing = o.facing
    ?? (player && player.alive ? Math.atan2(player.pos.y - pos.y, player.pos.x - pos.x) : w.rng.range(-Math.PI, Math.PI));
  const rise = o.spawnStyle === 'rise' && !isDummy;
  const riseFor = Math.max(0.05, o.riseSeconds ?? deliveryRiseSeconds(w) ?? RISE_SECONDS);
  const grace = (o.grace ?? DEFAULT_SPAWN_GRACE) + (rise ? riseFor : 0);

  const e = makeEntity(w, {
    kind: isDummy ? 'dummy' : 'enemy',
    team: 'enemy',
    name: modifier ? `${ELITE_MODIFIERS[modifier].name} ${baseName}` : baseName,
    pos,
    facing,
    radius: def.radius,
    mass: def.mass,
    solid: true,
    stats,
    health: { hp: maxLife, max: maxLife, barrier: 0, lastDamagedAt: -Infinity },
    poise: Number.isFinite(maxPoise) && maxPoise > 0
      ? { current: maxPoise, max: maxPoise, staggeredUntil: 0, lastHitAt: -Infinity }
      : undefined,
    guard: def.guard ? { ...def.guard } : undefined,
    xp: def.xp * (elite ? ELITE_XP_MULT : 1),
    ai: {
      defId: def.id, state: 'idle', stateT: 0, targetId: null, nextThinkAt: w.time,
      cooldowns: {}, home: { x: pos.x, y: pos.y }, mem: { [GRACE_KEY]: w.time + grace },
    },
    vis: {
      rig: def.rig, anim: 'idle', animStart: w.time, animDur: 1, hitFlash: 0,
      tint: modifier ? ELITE_MODIFIERS[modifier].tint : null,
      scale: (elite ? ELITE_SCALE : 1) * (isBoss ? VIGIL_VIS_SCALE : 1) * (o.visScale ?? 1),
      elite, equipment: isBoss ? { ...VIGIL_EQUIPMENT } : {},
    },
  });
  if (modifier) e.data[ELITE_MODIFIER_KEY] = modifier;
  if (o.summonerId !== undefined) e.data[SUMMONER_KEY] = o.summonerId;
  if (areaLevel !== undefined && !isDummy) e.data[AREA_LEVEL_KEY] = areaLevel;
  if (o.rank !== undefined) e.rank = o.rank;
  if (isBoss) e.rank = 'boss';
  w.spawn(e);

  const at = { x: e.pos.x, y: e.pos.y };
  if (rise) {
    startAction(w, e, RISE_SPEC, { force: true, speed: RISE_SECONDS / riseFor });
    e.invulnerableUntil = Math.max(e.invulnerableUntil, w.time + RISE_INVULNERABLE_SECONDS * (riseFor / RISE_SECONDS));
    w.emitFx({ type: 'spawn', entityId: e.id, pos: at, style: 'rise' });
  } else if (o.spawnStyle === 'portal' || o.spawnStyle === 'summon') {
    w.emitFx({ type: 'spawn', entityId: e.id, pos: at, style: o.spawnStyle });
  }
  if (modifier && o.announce !== false) {
    w.emitFx({ type: 'announce', text: e.name, sub: ELITE_MODIFIERS[modifier].description, style: 'elite' });
  }
  return e;
}
