/**
 * Revenant creation and tier switching.
 *
 * createPlayer builds the entity (stats = base sheet + tier package, life / poise / Rage pools,
 * PlayerState with the default loadout, 'revenant' rig with the tier's equipment), SPAWNS it into the
 * world (so world.playerId points at it) and subscribes the Revenant gameplay hooks on world.events
 * (idempotent per world). Callers must not call world.spawn on the returned entity again.
 */
import type { Vec2 } from '../../core/math';
import { REVENANT_ABILITIES, REVENANT_DEFAULT_LOADOUT } from '../abilities/revenant';
import type { Entity, PlayerState, PowerTierId, WorldLike } from '../types';
import { makeEntity } from '../world';
import { PLAYER_MASS, PLAYER_RADIUS, PLAYER_START_FACING, POTION_CHARGES } from './constants';
import { subscribeRevenantEvents, syncWrath } from './rage';
import { runtimeOf } from './runtime';
import { effectiveCooldown, makeSlots } from './slots';
import { applyTierPackage, createRevenantStats, tierDef, tierEquipment } from './tiers';

function makePlayerState(tier: PowerTierId, level: number, dodgeMax: number, slots: PlayerState['slots']): PlayerState {
  return {
    classId: 'revenant',
    level,
    powerTier: tier,
    primaryId: REVENANT_DEFAULT_LOADOUT[0],
    slots,
    comboStep: 0,
    comboTimer: 0,
    dodgeCharges: dodgeMax,
    dodgeMax,
    dodgeRecharge: 0,
    potionCharges: POTION_CHARGES,
    potionMax: POTION_CHARGES,
    potionFill: 0,
    targetId: null,
    explicitTargetUntil: 0,
    buffered: null,
    stats: { kills: 0, damageDealt: 0, damageTaken: 0, highestHit: 0, potionsUsed: 0, dodges: 0 },
  };
}

/** Create the Revenant at `pos` with the given power tier, spawn it and hook its gameplay events. */
export function createPlayer(w: WorldLike, pos: Vec2, tier: PowerTierId): Entity {
  const def = tierDef(tier);
  const stats = createRevenantStats(def.id);
  const maxLife = stats.get('maxLife');
  const maxPoise = stats.get('maxPoise');
  const dodgeMax = Math.max(0, Math.floor(stats.get('dodgeCharges') + 1e-9));
  const e = makeEntity(w, {
    kind: 'player',
    team: 'player',
    name: 'Revenant',
    pos,
    facing: PLAYER_START_FACING,
    radius: PLAYER_RADIUS,
    mass: PLAYER_MASS,
    stats,
    health: { hp: maxLife, max: maxLife, barrier: 0, lastDamagedAt: -Infinity },
    poise: { current: maxPoise, max: maxPoise, staggeredUntil: 0, lastHitAt: -Infinity },
    resource: { kind: 'rage', current: 0, max: stats.get('maxResource'), lastGainAt: -Infinity },
    vis: {
      rig: 'revenant', anim: 'idle', animStart: w.time, animDur: 1, hitFlash: 0, tint: null, scale: 1, elite: false,
      equipment: tierEquipment(def.id),
    },
    player: makePlayerState(def.id, def.level, dodgeMax, makeSlots(REVENANT_DEFAULT_LOADOUT, stats)),
  });
  runtimeOf(e);
  w.spawn(e);
  subscribeRevenantEvents(w);
  return e;
}

/**
 * Switch a living Revenant to another power tier in place (laboratory tier picker): replaces the
 * stat package, gear visuals and level, keeps the current life / poise fractions and re-derives
 * slot cooldown maxima.
 */
export function setPowerTier(e: Entity, tier: PowerTierId): void {
  const st = e.player;
  const stats = e.stats;
  if (!st || !stats) return;
  const def = tierDef(tier);
  const lifeFrac = e.health && e.health.max > 0 ? e.health.hp / e.health.max : 1;
  const poiseFrac = e.poise && e.poise.max > 0 ? e.poise.current / e.poise.max : 1;
  applyTierPackage(stats, def.id);
  st.powerTier = def.id;
  st.level = def.level;
  e.vis.equipment = tierEquipment(def.id);
  if (e.health) { e.health.max = stats.get('maxLife'); e.health.hp = e.health.max * lifeFrac; }
  if (e.poise) { e.poise.max = stats.get('maxPoise'); e.poise.current = e.poise.max * poiseFrac; }
  if (e.resource) e.resource.max = stats.get('maxResource');
  for (const s of st.slots) {
    const ability = s ? REVENANT_ABILITIES[s.abilityId] : undefined;
    if (s && ability) s.cooldownMax = effectiveCooldown(ability, stats);
  }
  runtimeOf(e).wrathApplied = -1;
  syncWrath(e);
}
