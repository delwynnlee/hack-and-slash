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
 */
import type { Vec2 } from '../../../core/math';
import { startAction } from '../../actions';
import { queryCircle } from '../../combat';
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
  if (w.rng.next() < G.bleedChance) applyStatus(w, target, caster, 'bleed', G.bleedDuration, result.total * G.bleedFraction);
}

const center: Vec2 = { x: 0, y: 0 };

function spinHit(w: WorldLike, self: Entity, inst: ActionInstance, tap: boolean): void {
  center.x = self.pos.x;
  center.y = self.pos.y;
  const r = G.radius * areaScale(self);
  const spec = makeHitSpec(tap
    ? { abilityId: ABILITY_IDS.reapingGale, tags: TAP_TAGS, stagger: G.tapStagger, knockback: G.tapKnockback }
    : { abilityId: ABILITY_IDS.reapingGale, tags: TICK_TAGS, stagger: G.tickStagger, knockback: G.tickKnockback });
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
  if (isAbilityHeld(self, ABILITY_IDS.reapingGale) && r && r.current > 0) {
    inst.data.mode = MODE_CHANNEL;
    inst.duration = Infinity;
    inst.data.windowStart = w.time;
    inst.data.tick = galeTickInterval(self);
    spinHit(w, self, inst, false);
  } else {
    spinHit(w, self, inst, true);
  }
}

function onUpdate(w: WorldLike, self: Entity, dt: number, inst: ActionInstance): void {
  if (inst.data.mode !== MODE_CHANNEL) return;
  const r = self.resource;
  if (!r || !isAbilityHeld(self, ABILITY_IDS.reapingGale) || r.current <= 1e-9) {
    stopChannel(w, self, inst);
    return;
  }
  const drain = Math.min(r.current, G.drainPerSecond * dt);
  r.current -= drain;
  inst.data.drained = (inst.data.drained ?? 0) + drain;

  inst.data.tick -= dt;
  while (inst.data.tick <= 1e-9 && inst.data.mode === MODE_CHANNEL) {
    if (w.time - inst.data.windowStart >= G.rageWindow - 1e-6) {
      inst.data.swing = nextSwingId(self);
      inst.data.windowStart = w.time;
    }
    spinHit(w, self, inst, false);
    flushDrain(w, self, inst);
    inst.data.tick += galeTickInterval(self);
    if (self.action !== inst) return;
  }
  if (r.current <= 1e-9) stopChannel(w, self, inst);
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
