/**
 * Grave Cleave — the Revenant's primary attack: a three-step combo
 * Rising Sweep → Return Sweep → Sundering Slam (docs/M1_COMBAT_SPEC.md).
 *
 *  - Each swing is an action scaled by attack speed, with a 'swing' marker (ribbon + whoosh, just
 *    before the blade connects) and a 'hit' marker (damage).
 *  - The combo step lives in PlayerState.comboStep (index of the next swing). The controller chains
 *    swings while the attack button is held, queues presses from 50 % of a swing, and resets the
 *    combo 0.6 s after a swing ends (PlayerState.comboTimer is armed by onEnd).
 *  - Melee magnetism: a target 2.0–3.5 u away is reached by a lunge of up to 1.5 u that completes
 *    before the hit; the lunge is planned with sweepTo so it never enters walls.
 *  - Dodge may cancel from the hit marker + 0.05, abilities from the hit marker + 0.15.
 *  - Riposte (player/riposte.ts): while armed, the next step that lands a hit is a guaranteed crit
 *    with +50 % stagger and +30 ms hit-stop on every target it hits, then the riposte is spent.
 *  - Kill hit-stop: a sweep (steps 1–2) killing blow adds 18 ms of hit-stop, at most once per 0.25 s.
 */
import type { Vec2 } from '../../../core/math';
import { easeOutCubic } from '../../../core/math';
import { actionProgress, startAction } from '../../actions';
import { queryCircle, queryCone } from '../../combat';
import { RAGE_PER_EXTRA_TARGET, RAGE_SWING_CAP_MULT, REVENANT_BASE_STATS } from '../../player/constants';
import { advancePlannedMove, planMove } from '../../player/motion';
import { applyRiposte, spendRiposte } from '../../player/riposte';
import { nextSwingId } from '../../player/runtime';
import type { AbilityContext, AbilityDef, ActionInstance, ActionSpec, DamageResult, Entity, Tag, WorldLike } from '../../types';
import { SWEEP_RETURN, SWEEP_RISING, areaScale, emitSfx, emitStrikeResolved, emitSwing, makeHitSpec, num, pct, strikeAll } from './shared';
import { ABILITY_IDS, GRAVE_CLEAVE } from './tuning';

const C = GRAVE_CLEAVE;
const SWEEP_TAGS: Tag[] = ['attack', 'melee', 'basic'];
const SLAM_TAGS: Tag[] = ['attack', 'melee', 'basic', 'aoe', 'slam'];
/** Visual reach of the overhead slam ribbon. */
const SLAM_RIBBON_RADIUS = 2.4;

/** One ActionSpec per combo step (ids revenant.cleave.1..3). */
export const CLEAVE_STEP_SPECS: readonly ActionSpec[] = C.steps.map((s, i): ActionSpec => ({
  id: `revenant.cleave.${i + 1}`,
  anim: s.anim,
  duration: s.duration,
  speedStat: 'attackSpeed',
  moveMult: C.moveMult,
  turnRate: C.turnRate,
  cancelAfter: s.hitAt + C.abilityCancelDelay,
  dodgeCancelAfter: s.hitAt + C.dodgeCancelDelay,
  markers: [{ t: Math.max(0, s.hitAt - C.swingLead), id: 'swing' }, { t: s.hitAt, id: 'hit' }],
}));

const STEP_IDS: ReadonlySet<string> = new Set(CLEAVE_STEP_SPECS.map((s) => s.id));

/** True if the action instance is a Grave Cleave swing. */
export function isCleaveAction(inst: ActionInstance | null | undefined): inst is ActionInstance {
  return !!inst && STEP_IDS.has(inst.spec.id);
}

/** Combo step index (0..2) of a cleave swing. */
export function cleaveStepOf(inst: ActionInstance): number {
  return inst.data.step ?? 0;
}

/** Tags of the swing (sweeps: attack/melee/basic; slam adds aoe/slam). */
export function cleaveStepTags(step: number): Tag[] {
  return C.steps[step]?.shape === 'circle' ? SLAM_TAGS : SWEEP_TAGS;
}

/** True until the swing's hit marker has fired (the swing still tracks its target). */
export function cleaveHitPending(inst: ActionInstance): boolean {
  return inst.data.hit !== 1;
}

/** True once a queued attack press is accepted for this swing (from 50 % of the swing). */
export function cleaveAcceptsQueue(inst: ActionInstance): boolean {
  return actionProgress(inst) >= C.bufferFrom;
}

function planLunge(w: WorldLike, caster: Entity, inst: ActionInstance): void {
  const t = w.get(inst.targetId);
  if (!t || !t.alive || t.remove) return;
  const dx = t.pos.x - caster.pos.x, dy = t.pos.y - caster.pos.y;
  const d = Math.hypot(dx, dy);
  if (d < C.magnetMin || d > C.magnetMax) return;
  const lunge = Math.min(C.magnetLunge, d - C.magnetStop);
  if (lunge <= 0) return;
  planMove(w, caster, { x: caster.pos.x + (dx / d) * lunge, y: caster.pos.y + (dy / d) * lunge }, inst.data);
}

const center: Vec2 = { x: 0, y: 0 };

/** entity.data key: world.time of the last sweep kill hit-stop (rate limit). */
const KILL_STOP_KEY = 'revenant.killStopAt';
let sweepKills = 0;
const countKill = (_w: WorldLike, _c: Entity, _t: Entity, r: DamageResult): void => { if (r.killed) sweepKills++; };

/**
 * Kill hit-stop: a sweep (steps 1–2) that lands a killing blow requests C.killHitstopMs, at most once
 * per C.killHitstopInterval s (a sweep through a pack of husks stays snappy).
 */
function sweepKillStop(w: WorldLike, self: Entity): void {
  if (sweepKills === 0) return;
  const last = (self.data[KILL_STOP_KEY] as number | undefined) ?? -Infinity;
  if (w.time - last < C.killHitstopInterval - 1e-9) return;
  self.data[KILL_STOP_KEY] = w.time;
  w.requestHitstop(C.killHitstopMs);
}

function resolveHit(w: WorldLike, self: Entity, inst: ActionInstance): void {
  const step = cleaveStepOf(inst);
  const s = C.steps[step];
  const facing = self.facing;
  const spec = makeHitSpec({
    abilityId: ABILITY_IDS.graveCleave, tags: cleaveStepTags(step),
    stagger: s.stagger, knockback: s.knockback, hitstopMs: s.hitstopMs, shake: s.shake,
  });
  const riposte = applyRiposte(w, self, spec);
  let landed: number;
  if (s.shape === 'cone') {
    center.x = self.pos.x;
    center.y = self.pos.y;
    const targets = queryCone(w, center, facing, s.radius, s.halfAngle, self.team);
    sweepKills = 0;
    landed = strikeAll(w, self, targets, spec, s.coefficient, inst.data.swing, center, facing, countKill);
    sweepKillStop(w, self);
    emitStrikeResolved(w, self, ABILITY_IDS.graveCleave, spec.tags, center.x, center.y, landed);
  } else {
    const r = s.radius * areaScale(self);
    center.x = self.pos.x + Math.cos(facing) * s.offset;
    center.y = self.pos.y + Math.sin(facing) * s.offset;
    w.emitFx({ type: 'impact', pos: { x: center.x, y: center.y }, radius: r, style: 'slam', dir: facing });
    w.emitFx({ type: 'sfx', id: 'slam', pos: { x: center.x, y: center.y } });
    const targets = queryCircle(w, center, r, self.team);
    landed = strikeAll(w, self, targets, spec, s.coefficient, inst.data.swing, center, facing);
    emitStrikeResolved(w, self, ABILITY_IDS.graveCleave, spec.tags, center.x, center.y, landed);
  }
  if (riposte && landed > 0) spendRiposte(w, self);
}

function onMarker(w: WorldLike, self: Entity, id: string, inst: ActionInstance): void {
  const s = C.steps[cleaveStepOf(inst)];
  if (id === 'swing') {
    if (s.swingStyle === 'overhead') {
      emitSwing(w, self, 'overhead', self.facing, 0.6, SLAM_RIBBON_RADIUS);
      emitSfx(w, self, 'swing_heavy');
    } else {
      // Rising Sweep (attack1) cuts right → left of the character, Return Sweep (attack2) back.
      emitSwing(w, self, 'sweep', self.facing, s.halfAngle, s.radius, s.anim === 'attack2' ? SWEEP_RETURN : SWEEP_RISING);
      emitSfx(w, self, 'swing_light');
    }
  } else if (id === 'hit') {
    advancePlannedMove(w, self, inst.data, 1);
    inst.data.hit = 1;
    resolveHit(w, self, inst);
  }
}

function onUpdate(w: WorldLike, self: Entity, _dt: number, inst: ActionInstance): void {
  if (inst.data.mx === undefined || inst.data.hit === 1) return;
  const s = C.steps[cleaveStepOf(inst)];
  const end = s.hitAt * C.lungeEnd;
  advancePlannedMove(w, self, inst.data, easeOutCubic(actionProgress(inst) / end));
}

function onEnd(_w: WorldLike, self: Entity, inst: ActionInstance, interrupted: boolean): void {
  const st = self.player;
  if (!st) return;
  st.comboTimer = C.comboReset;
  // A swing broken before it connected (stagger, stun) loses the combo.
  if (interrupted && inst.data.hit !== 1) st.comboStep = 0;
}

/** Start the next combo swing toward ctx.aimDir, tracking ctx.targetId. */
function activate(w: WorldLike, caster: Entity, ctx: AbilityContext): boolean {
  const st = caster.player;
  const step = st ? ((st.comboStep % 3) + 3) % 3 : 0;
  const inst = startAction(w, caster, CLEAVE_STEP_SPECS[step], {
    aim: ctx.aimDir, targetId: ctx.targetId, onMarker, onUpdate, onEnd,
  });
  if (!inst) return false;
  if (ctx.aimDir.x !== 0 || ctx.aimDir.y !== 0) caster.facing = Math.atan2(ctx.aimDir.y, ctx.aimDir.x);
  inst.data.step = step;
  inst.data.swing = nextSwingId(caster);
  planLunge(w, caster, inst);
  if (st) {
    st.comboStep = (step + 1) % 3;
    st.comboTimer = 0;
  }
  return true;
}

function describe(): string {
  const [a, b, c] = C.steps;
  const rage = REVENANT_BASE_STATS.rageOnHit ?? 0;
  return `Hold to chain a three-swing combo. ${a.name}: ${pct(a.coefficient)} weapon damage in a ${num(a.radius)} m, `
    + `${num((a.halfAngle * 2 * 180) / Math.PI)}° arc. ${b.name}: ${pct(b.coefficient)} in the same arc. `
    + `${c.name}: ${pct(c.coefficient)} in a ${num(c.radius)} m circle ${num(c.offset)} m ahead, ${c.stagger} stagger. `
    + `Lunges up to ${num(C.magnetLunge)} m at targets ${num(C.magnetMin)}–${num(C.magnetMax)} m away. `
    + `Each swing generates ${rage} Rage (+${RAGE_PER_EXTRA_TARGET} per extra target, max ${rage * RAGE_SWING_CAP_MULT}). `
    + `The combo resets ${num(C.comboReset)} s after a swing ends.`;
}

export const GRAVE_CLEAVE_DEF: AbilityDef = {
  id: ABILITY_IDS.graveCleave,
  name: 'Grave Cleave',
  classId: 'revenant',
  description: describe(),
  icon: 'grave_cleave',
  slot: 'primary',
  aim: 'direction',
  range: C.steps[0].radius,
  cooldown: 0,
  cost: 0,
  costKind: 'none',
  tags: ['attack', 'melee', 'basic'],
  activate,
};
