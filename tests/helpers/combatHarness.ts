/**
 * Test harness for the combat-core suites: builds headless worlds and fighters, and steps only the
 * combat-core systems (actions, projectiles, physics, statuses, vitals) plus world bookkeeping, so
 * tests do not depend on the player/AI/director modules.
 */
import { updateActions } from '../../src/sim/actions';
import { updateVitals } from '../../src/sim/combat';
import { updatePhysics } from '../../src/sim/physics';
import { updateProjectiles } from '../../src/sim/projectiles';
import { Stats } from '../../src/sim/stats';
import { updateStatuses } from '../../src/sim/status';
import type {
  ActionSpec, DamageSpec, Entity, EntityKind, FxEvent, Guard, PlayerState, RigId, StatId, Team,
} from '../../src/sim/types';
import { World, emptyMap, makeEntity } from '../../src/sim/world';

export const DT = 1 / 60;

export function makeWorld(width = 16, height = 16, seed: number | string = 1): World {
  return new World(emptyMap(width, height), seed);
}

/** Mark map tiles solid. */
export function solidTiles(w: World, tiles: [number, number][]): void {
  for (const [x, y] of tiles) w.map.solid[y * w.map.width + x] = 1;
}

/** Solid rectangle of tiles, inclusive bounds. */
export function solidRect(w: World, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) w.map.solid[y * w.map.width + x] = 1;
}

export interface FighterOptions {
  kind?: EntityKind;
  team?: Team;
  pos?: { x: number; y: number };
  stats?: Partial<Record<StatId, number>>;
  life?: number;
  poise?: number;
  radius?: number;
  mass?: number;
  rig?: RigId;
  facing?: number;
  guard?: Guard;
  resource?: { kind: 'rage' | 'mana'; current: number; max: number };
  solid?: boolean;
}

export function spawnFighter(w: World, o: FighterOptions = {}): Entity {
  const kind = o.kind ?? 'enemy';
  const team = o.team ?? (kind === 'player' ? 'player' : 'enemy');
  const life = o.life ?? 100;
  const poise = o.poise ?? 50;
  const e = makeEntity(w, {
    kind,
    team,
    pos: o.pos ?? { x: 8, y: 8 },
    radius: o.radius ?? 0.4,
    mass: o.mass ?? 1,
    facing: o.facing ?? 0,
    solid: o.solid ?? true,
    stats: new Stats({ maxLife: life, ...(o.stats ?? {}) }),
    health: { hp: life, max: life, barrier: 0, lastDamagedAt: -Infinity },
    poise: { current: poise, max: poise, staggeredUntil: 0, lastHitAt: -Infinity },
    guard: o.guard,
    resource: o.resource ? { ...o.resource, lastGainAt: -Infinity } : undefined,
  });
  e.vis.rig = o.rig ?? (kind === 'player' ? 'revenant' : kind === 'dummy' ? 'dummy' : 'husk');
  if (kind === 'player') e.player = makePlayerState();
  return w.spawn(e);
}

export function spawnPlayer(w: World, o: FighterOptions = {}): Entity {
  return spawnFighter(w, { kind: 'player', team: 'player', life: 120, poise: 60, ...o });
}

export function makePlayerState(): PlayerState {
  return {
    classId: 'revenant', level: 1, powerTier: 'hollow', primaryId: 'grave_cleave',
    slots: [null, null, null], comboStep: 0, comboTimer: 0,
    dodgeCharges: 2, dodgeMax: 2, dodgeRecharge: 0,
    potionCharges: 3, potionMax: 3, potionFill: 0,
    targetId: null, explicitTargetUntil: 0, buffered: null,
    stats: { kills: 0, damageDealt: 0, damageTaken: 0, highestHit: 0, potionsUsed: 0, dodges: 0 },
  };
}

/** A DamageSpec with sensible test defaults (10 physical, no crit, no stagger/knockback). */
export function spec(over: Partial<DamageSpec> = {}): DamageSpec {
  return { base: { physical: 10 }, tags: ['attack'], canCrit: false, stagger: 0, knockback: 0, ...over };
}

export function actionSpec(over: Partial<ActionSpec> = {}): ActionSpec {
  return { id: 'test', anim: 'attack1', duration: 1, moveMult: 0, turnRate: 10, cancelAfter: 1, ...over };
}

/** One step of the combat-core systems in the same order as stepWorld (minus player/AI/director). */
export function stepCore(w: World, dt = DT): void {
  for (const e of w.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; }
  updateActions(w, dt);
  updateProjectiles(w, dt);
  updatePhysics(w, dt);
  updateStatuses(w, dt);
  updateVitals(w, dt);
  w.time += dt;
  w.cleanup();
  w.rebuildSpatial();
}

export function runSteps(w: World, n: number, dt = DT): void {
  for (let i = 0; i < n; i++) stepCore(w, dt);
}

/** Step until `seconds` of sim time have elapsed (rounded to whole steps). */
export function runFor(w: World, seconds: number, dt = DT): void {
  runSteps(w, Math.round(seconds / dt), dt);
}

export function fxOfType<T extends FxEvent['type']>(fx: readonly FxEvent[], type: T): Extract<FxEvent, { type: T }>[] {
  return fx.filter((f): f is Extract<FxEvent, { type: T }> => f.type === type);
}

export function sfxIds(fx: readonly FxEvent[]): string[] {
  return fxOfType(fx, 'sfx').map((f) => f.id);
}
