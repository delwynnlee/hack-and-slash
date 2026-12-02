/**
 * Reaping Gale — whirlwind channel and Rage spender (cooldown 0.5 s, 15 Rage).
 *
 * Every press starts one spin (0.45 s ÷ attack speed) with super armour at moveMult 0.75. At the
 * spin's midpoint the button state decides the mode:
 *  - Released (tap): one hit for ×1.2 weapon damage in a 2.4 u circle, then the spin finishes.
 *  - Held (channel): the action becomes open-ended. A tick hits the circle immediately and then
 *    every 0.25 s ÷ attack speed for ×0.55; Rage drains at 18/s. The channel ends on release or
 *    when Rage runs out, followed by a short spin-down.
 * Every hit has a 35 % chance to Bleed for 3 s at 20 % of the hit per second.
 *
 * Rage from channel ticks shares one per-swing budget per 1 s window (GAME_BALANCE.md watch list
 * #1), so the channel can slow its drain on crowds but never sustain itself. Drained Rage is
 * reported through 'resourceSpent' once per tick (not per step).
 *
 * M2 Inc 3 (A-lead; SPEC §3.8, sim/hitHooks.ts). Without a parameter op or a cost hook every number is the M1 one:
 *  - The channel drain is a COST: each step's 18 × dt Rage resolves through the caster's cost hooks (`resolveCost` with
 *    REAPING_GALE_DEF; the Sanguine Pact may pay it in Life — a Life payment never drops below 1 life, and the channel
 *    stops when it cannot be paid).
 *  - Ability parameters (`abilityParam(caster, 'reaping_gale', key, base)`; the Mantle of the Ceaseless Gale sets them):
 *    `lifeDrainWhenEmpty` (fraction of max life per second, base 0): with Rage at 0 the channel goes on by draining Life
 *    (a cost, not damage: no damageTaken), until Life would fall below `lifeDrainStopAt` × max (base 0.1);
 *    `radiusGrowth` (u per second channelled, base 0) up to `radiusGrowthMax` (u, base 0) on channel ticks;
 *    `bleedStacks` (base 1): the Bleed stacks one application adds (applyStatus's `stacks`).
 */
import type { Vec2 } from '../../../core/math';
import { startAction } from '../../actions';
import { queryCircle } from '../../combat';
import { abilityParam, resolveCost } from '../../hitHooks';
import type { CostKind } from '../../hitHooks';
import { isAbilityHeld, nextSwingId } from '../../player/runtime';
import { applyStatus } from '../../status';
import type { AbilityDef, ActionInstance, ActionSpec, DamageResult, Entity, Tag, WorldLike } from '../../types';
import { SWEEP_SPIN, areaScale, emitSfx, emitStrikeResolved, emitSwing, makeHitSpec, num, pct, strikeAll } from './shared';
import { ABILITY_IDS, REAPING_GALE } from './tuning';

const G = REAPING_GALE;
const TICK_TAGS: Tag[] = ['attack', 'melee', 'aoe', 'channel'];
const TAP_TAGS: Tag[] = ['attack', 'melee', 'aoe'];
/** Values of inst.data.mode. */
const MODE_SPIN = 0, MODE_CHANNEL = 1, MODE_WIND_DOWN = 2;

export const GALE_SPEC: ActionSpec = {
  id: 'revenant.gale',
  anim: 'spin',
  duration: G.tapDuration,
  speedStat: 'attackSpeed',
  moveMult: G.moveMult,
  turnRate: 0,
  cancelAfter: G.tapCancelAfter,
  dodgeCancelAfter: 0,
  superArmor: true,
  markers: [{ t: G.tapHitAt, id: 'spin' }],
};

/** True while the instance is an active (held) Reaping Gale channel. */
export function isGaleChanneling(inst: ActionInstance | null | undefined): boolean {
  return !!inst && inst.spec.id === GALE_SPEC.id && inst.data.mode === MODE_CHANNEL;
}

/** Seconds between channel ticks for this caster. */
export function galeTickInterval(caster: Entity): number {
  const as = caster.stats ? caster.stats.get('attackSpeed') : 1;
  return G.tickInterval / Math.max(0.2, as);
}

function bleedHook(w: WorldLike, caster: Entity, target: Entity, result: DamageResult): void {
  if (result.killed || !target.alive || !(result.total > 0)) return;
  if (w.rng.next() < G.bleedChance) {
    applyStatus(w, target, caster, 'bleed', G.bleedDuration, result.total * G.bleedFraction, abilityParam(caster, GALE_ID, 'bleedStacks', 1));
  }
}

const GALE_ID = ABILITY_IDS.reapingGale;

/** Extra radius of a channel tick (Mantle: + radiusGrowth u per second channelled, up to radiusGrowthMax). */
function radiusGrowth(w: WorldLike, self: Entity, inst: ActionInstance): number {
  const rate = abilityParam(self, GALE_ID, 'radiusGrowth', 0);
  if (!(rate > 0) || inst.data.channelAt === undefined) return 0;
  return Math.max(0, Math.min(abilityParam(self, GALE_ID, 'radiusGrowthMax', 0), rate * (w.time - inst.data.channelAt)));
}

/** Life drained per second once Rage is out (Mantle), or 0; and the life it may not go below. */
function lifeDrain(self: Entity): { perSec: number; floor: number } | null {
  const frac = abilityParam(self, GALE_ID, 'lifeDrainWhenEmpty', 0);
  const h = self.health;
  if (!(frac > 0) || !h) return null;
  return { perSec: frac * h.max, floor: abilityParam(self, GALE_ID, 'lifeDrainStopAt', 0.1) * h.max };
}

/** Can the channel go on with Rage at 0 (the Mantle's life drain with life above its floor)? */
function canDrainLife(self: Entity, dt: number): boolean {
  const d = lifeDrain(self);
  return !!d && !!self.health && self.health.hp - d.perSec * dt >= d.floor;
}

/** The resolved cost of `amount` Rage of channel drain (the cost hooks; `{ 'rage', amount }` without them). */
function drainCost(self: Entity, amount: number): { kind: CostKind; amount: number } {
  const cost = { kind: 'rage' as CostKind, amount };
  resolveCost(self, REAPING_GALE_DEF, cost);
  return cost;
}

/**
 * Pay one step of channel drain (see module doc). Returns the kind paid in, or null when it cannot be paid (the channel
 * stops). Rage: as M1 (min(Rage, drain), counted for 'resourceSpent'); Rage at 0 → the Mantle's life drain if any.
 */
function payDrain(self: Entity, inst: ActionInstance, r: NonNullable<Entity['resource']>, dt: number): CostKind | null {
  const cost = drainCost(self, G.drainPerSecond * dt);
  if (cost.kind === 'rage') {
    if (r.current > 1e-9) {
      const drain = Math.min(r.current, cost.amount);
      r.current -= drain;
      inst.data.drained = (inst.data.drained ?? 0) + drain;
      return 'rage';
    }
    if (!canDrainLife(self, dt)) return null;
    self.health!.hp -= lifeDrain(self)!.perSec * dt;
    return 'life';
  }
  if (cost.kind === 'life') {
    const h = self.health;
    if (!h || h.hp <= 1 || !(h.hp > cost.amount)) return null;
    h.hp = Math.max(1, h.hp - cost.amount);
    return 'life';
  }
  return cost.kind;
}

/** Can the channel be paid WITHOUT Rage now: a cost hook that pays in Life (or nothing), or the Mantle's life drain? */
function payableWithoutRage(self: Entity): boolean {
  const cost = drainCost(self, G.drainPerSecond / 60);
  if (cost.kind === 'rage') return canDrainLife(self, 1 / 60);
  if (cost.kind === 'life') return !!self.health && self.health.hp > 1 && self.health.hp > cost.amount;
  return true;
}

const center: Vec2 = { x: 0, y: 0 };

function spinHit(w: WorldLike, self: Entity, inst: ActionInstance, tap: boolean, paidWithLife: boolean): void {
  center.x = self.pos.x;
  center.y = self.pos.y;
  let r = G.radius * areaScale(self);
  if (!tap) { const g = radiusGrowth(w, self, inst); if (g > 0) r += g; }
  const spec = makeHitSpec(tap
    ? { abilityId: ABILITY_IDS.reapingGale, tags: TAP_TAGS, stagger: G.tapStagger, knockback: G.tapKnockback }
    : { abilityId: ABILITY_IDS.reapingGale, tags: TICK_TAGS, stagger: G.tickStagger, knockback: G.tickKnockback });
  spec.paidWithLife = paidWithLife;
  spec.martyrdomBonus = inst.martyrdomBonus;
  emitSwing(w, self, 'spin', self.facing, Math.PI, r, SWEEP_SPIN);
  const ticks = inst.data.ticks ?? 0;
  if (tap || ticks % 2 === 1) emitSfx(w, self, 'spin', tap ? 1 : 0.8);
  inst.data.ticks = ticks + 1;
  const targets = queryCircle(w, center, r, self.team);
  const cx = center.x, cy = center.y;
  const landed = strikeAll(w, self, targets, spec, tap ? G.tapCoefficient : G.coefficient, inst.data.swing, center, self.facing, bleedHook);
  emitStrikeResolved(w, self, ABILITY_IDS.reapingGale, spec.tags, cx, cy, landed);
}

function flushDrain(w: WorldLike, self: Entity, inst: ActionInstance): void {
  const drained = inst.data.drained ?? 0;
  if (drained <= 0) return;
  inst.data.drained = 0;
  w.events.emit('resourceSpent', { entity: self, amount: drained });
}

function stopChannel(w: WorldLike, self: Entity, inst: ActionInstance): void {
  inst.data.mode = MODE_WIND_DOWN;
  inst.duration = inst.t + G.windDown;
  flushDrain(w, self, inst);
}

function onMarker(w: WorldLike, self: Entity, id: string, inst: ActionInstance): void {
  if (id !== 'spin') return;
  const r = self.resource;
  if (isAbilityHeld(self, ABILITY_IDS.reapingGale) && r && (r.current > 0 || payableWithoutRage(self))) {
    inst.data.mode = MODE_CHANNEL;
    inst.duration = Infinity;
    inst.data.windowStart = w.time;
    inst.data.channelAt = w.time;
    inst.data.tick = galeTickInterval(self);
    spinHit(w, self, inst, false, inst.paidCost?.kind === 'life');
  } else {
    spinHit(w, self, inst, true, inst.paidCost?.kind === 'life');
  }
}

function onUpdate(w: WorldLike, self: Entity, dt: number, inst: ActionInstance): void {
  if (inst.data.mode !== MODE_CHANNEL) return;
  const r = self.resource;
  if (!r || !isAbilityHeld(self, ABILITY_IDS.reapingGale)) {
    stopChannel(w, self, inst);
    return;
  }
  const paid = payDrain(self, inst, r, dt);
  if (paid === null) {
    stopChannel(w, self, inst);
    return;
  }

  inst.data.tick -= dt;
  while (inst.data.tick <= 1e-9 && inst.data.mode === MODE_CHANNEL) {
    if (w.time - inst.data.windowStart >= G.rageWindow - 1e-6) {
      inst.data.swing = nextSwingId(self);
      inst.data.windowStart = w.time;
    }
    spinHit(w, self, inst, false, paid === 'life');
    flushDrain(w, self, inst);
    inst.data.tick += galeTickInterval(self);
    if (self.action !== inst) return;
  }
  if (r.current <= 1e-9 && !payableWithoutRage(self)) stopChannel(w, self, inst);
}

function onEnd(w: WorldLike, self: Entity, inst: ActionInstance): void {
  flushDrain(w, self, inst);
}

function activate(w: WorldLike, caster: Entity): boolean {
  const inst = startAction(w, caster, GALE_SPEC, { onMarker, onUpdate, onEnd });
  if (!inst) return false;
  inst.data.mode = MODE_SPIN;
  inst.data.swing = nextSwingId(caster);
  inst.data.drained = 0;
  inst.data.ticks = 0;
  return true;
}

export const REAPING_GALE_DEF: AbilityDef = {
  id: ABILITY_IDS.reapingGale,
  name: 'Reaping Gale',
  classId: 'revenant',
  description:
    `Costs ${G.cost} Rage. Spin for ${pct(G.tapCoefficient)} weapon damage around you (${num(G.radius)} m). `
    + `Hold to keep spinning: ${pct(G.coefficient)} every ${num(G.tickInterval)} s (faster with attack speed) `
    + `while draining ${G.drainPerSecond} Rage per second. Unstoppable and ${pct(G.moveMult)} movement speed while spinning. `
    + `Hits have a ${pct(G.bleedChance)} chance to Bleed for ${num(G.bleedDuration)} s, dealing ${pct(G.bleedFraction)} of the hit per second. `
    + `Cooldown ${num(G.cooldown)} s.`,
  icon: 'reaping_gale',
  slot: 'active',
  aim: 'none',
  range: G.radius,
  cooldown: G.cooldown,
  cost: G.cost,
  costKind: 'rage',
  tags: ['attack', 'melee', 'aoe', 'channel', 'rage'],
  channel: true,
  activate,
};
