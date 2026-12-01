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
 *
 * WeaponFeel (SPEC §3.2 table, stream A Inc 2): every swing reads the feel of the weapon the caster holds
 * (`weaponFeelOf`, the M1 greatsword without one) when it STARTS, via `cleaveShape`: steps 1–2 use `reach` as the cone
 * radius and `arcDeg` as its half-angle; step 3 (Sundering Slam) a circle of 2.0 × reach / 2.3, centred 1.2 × reach /
 * 2.3 ahead; poise damage × `staggerMult`; the slam's hit-stop + `hitstopMs`; move multiplier while swinging =
 * `moveMult`; melee magnetism range × reach / 2.3; the sweep ribbon follows `swing` (sweep / thrust / overhead / spin).
 * The greatsword row reproduces every M1 number bit for bit (weapon-feel test, lab golden).
 *
 * M2 Inc 3 (A-lead; SPEC §3.8 ability parameters, sim/hitHooks.ts): every swing reads `abilityParam(caster,
 * 'grave_cleave', 'coefficient', step coefficient)` and `abilityParam(caster, 'grave_cleave', 'stagger', step stagger)` at
 * its hit marker — exactly the tuning values without a parameter op (the lab). No M2 power sets them yet; they are the
 * primary's seam for a power that needs one (a request to the A-lead, never an edit here by A1–A3).
 */
import type { Vec2 } from '../../../core/math';
import { easeOutCubic } from '../../../core/math';
import { actionProgress, startAction } from '../../actions';
import { queryCircle, queryCone } from '../../combat';
import { RAGE_PER_EXTRA_TARGET, RAGE_SWING_CAP_MULT, REVENANT_BASE_STATS } from '../../player/constants';
import { advancePlannedMove, planMove } from '../../player/motion';
import { weaponFeelOf } from '../../hero/feel';
import type { WeaponFeel } from '../../items/types';
import { abilityParam } from '../../hitHooks';
import { applyRiposte, spendRiposte } from '../../player/riposte';
import { nextSwingId } from '../../player/runtime';
import type { AbilityContext, AbilityDef, ActionInstance, ActionSpec, DamageResult, Entity, Tag, WorldLike } from '../../types';
import { SWEEP_RETURN, SWEEP_RISING, SWEEP_SPIN, areaScale, emitSfx, emitStrikeResolved, emitSwing, makeHitSpec, num, pct, strikeAll } from './shared';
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

const DEG = Math.PI / 180;
/** The reference reach (the M1 greatsword, SPEC §3.2): slam and magnetism scale with reach / REFERENCE_REACH. */
export const REFERENCE_REACH = 2.3;

/** One swing's geometry and feel numbers (SPEC §3.2 WeaponFeel). */
export interface CleaveShape {
  shape: 'cone' | 'circle';
  /** Cone radius (steps 1–2) or slam circle radius (step 3, before areaOfEffect). */
  radius: number;
  /** Cone half-angle in radians (steps 1–2). */
  halfAngle: number;
  /** Slam circle centre distance ahead of the caster (step 3). */
  offset: number;
  stagger: number;
  hitstopMs: number;
  moveMult: number;
  /** Magnetism band (centre distance) of the lunge. */
  magnetMin: number;
  magnetMax: number;
  /** Ribbon style of the swing. */
  swing: WeaponFeel['swing'];
}

/**
 * The shape of combo step `step` swung with `feel` (pure). With the greatsword feel every number equals the M1 tuning
 * exactly (the scale factor k = reach / 2.3 is exactly 1 and every term is either taken from tuning or multiplied by 1).
 */
export function cleaveShape(feel: Readonly<WeaponFeel>, step: number): CleaveShape {
  const s = C.steps[step] ?? C.steps[0];
  const k = feel.reach / REFERENCE_REACH;
  const cone = s.shape === 'cone';
  return {
    shape: s.shape,
    radius: cone ? feel.reach : s.radius * k,
    halfAngle: cone ? feel.arcDeg * DEG : s.halfAngle,
    offset: s.offset * k,
    stagger: s.stagger * feel.staggerMult,
    hitstopMs: cone ? s.hitstopMs : s.hitstopMs + feel.hitstopMs,
    moveMult: feel.moveMult,
    magnetMin: C.magnetMin * k,
    magnetMax: C.magnetMax * k,
    swing: cone ? feel.swing : 'overhead',
  };
}

/** The step's ActionSpec at move multiplier `moveMult` (the M1 spec object itself at the greatsword's 0.25). */
const specCache = new Map<string, ActionSpec>();
export function cleaveStepSpec(step: number, moveMult: number): ActionSpec {
  const base = CLEAVE_STEP_SPECS[step];
  if (moveMult === base.moveMult) return base;
  const key = `${step}:${moveMult}`;
  let spec = specCache.get(key);
  if (!spec) { spec = { ...base, moveMult }; specCache.set(key, spec); }
  return spec;
}

/** Ribbon styles stored in ActionInstance.data.style (numbers only). */
const SWING_CODES: readonly WeaponFeel['swing'][] = ['sweep', 'thrust', 'overhead', 'spin'];

/** Record the swing's feel numbers on the instance (read at the swing and hit markers). */
function storeShape(inst: ActionInstance, sh: CleaveShape): void {
  const d = inst.data;
  d.radius = sh.radius; d.half = sh.halfAngle; d.offset = sh.offset; d.stagger = sh.stagger; d.hitstop = sh.hitstopMs;
  d.magnetMin = sh.magnetMin; d.magnetMax = sh.magnetMax; d.style = SWING_CODES.indexOf(sh.swing);
}

/** The stored shape of a started swing (the M1 tuning for an instance started without one). */
function shapeOf(inst: ActionInstance): CleaveShape {
  const d = inst.data;
  const s = C.steps[cleaveStepOf(inst)] ?? C.steps[0];
  if (d.radius === undefined) return cleaveShape(GREATSWORD_REFERENCE, cleaveStepOf(inst));
  return {
    shape: s.shape, radius: d.radius, halfAngle: d.half, offset: d.offset, stagger: d.stagger, hitstopMs: d.hitstop, moveMult: inst.spec.moveMult,
    magnetMin: d.magnetMin, magnetMax: d.magnetMax, swing: SWING_CODES[d.style] ?? 'sweep',
  };
}

/** The M1 reference feel, from the tuning itself (equal to hero/feel.ts GREATSWORD_FEEL; the weapon-feel test pins both). */
const GREATSWORD_REFERENCE: Readonly<WeaponFeel> = Object.freeze({
  reach: C.steps[0].radius, arcDeg: 75, staggerMult: 1, swing: 'sweep', hitstopMs: 0, moveMult: C.moveMult,
});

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

function planLunge(w: WorldLike, caster: Entity, inst: ActionInstance, sh: CleaveShape): void {
  const t = w.get(inst.targetId);
  if (!t || !t.alive || t.remove) return;
  const dx = t.pos.x - caster.pos.x, dy = t.pos.y - caster.pos.y;
  const d = Math.hypot(dx, dy);
  if (d < sh.magnetMin || d > sh.magnetMax) return;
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
  const sh = shapeOf(inst);
  const facing = self.facing;
  const spec = makeHitSpec({
    abilityId: ABILITY_IDS.graveCleave, tags: cleaveStepTags(step),
    stagger: abilityParam(self, ABILITY_IDS.graveCleave, 'stagger', sh.stagger), knockback: s.knockback, hitstopMs: sh.hitstopMs, shake: s.shake,
  });
  const coefficient = abilityParam(self, ABILITY_IDS.graveCleave, 'coefficient', s.coefficient);
  const riposte = applyRiposte(w, self, spec);
  let landed: number;
  if (s.shape === 'cone') {
    center.x = self.pos.x;
    center.y = self.pos.y;
    const targets = queryCone(w, center, facing, sh.radius, sh.halfAngle, self.team);
    sweepKills = 0;
    landed = strikeAll(w, self, targets, spec, coefficient, inst.data.swing, center, facing, countKill);
    sweepKillStop(w, self);
    emitStrikeResolved(w, self, ABILITY_IDS.graveCleave, spec.tags, center.x, center.y, landed);
  } else {
    const r = sh.radius * areaScale(self);
    center.x = self.pos.x + Math.cos(facing) * sh.offset;
    center.y = self.pos.y + Math.sin(facing) * sh.offset;
    w.emitFx({ type: 'impact', pos: { x: center.x, y: center.y }, radius: r, style: 'slam', dir: facing });
    w.emitFx({ type: 'sfx', id: 'slam', pos: { x: center.x, y: center.y } });
    const targets = queryCircle(w, center, r, self.team);
    landed = strikeAll(w, self, targets, spec, coefficient, inst.data.swing, center, facing);
    emitStrikeResolved(w, self, ABILITY_IDS.graveCleave, spec.tags, center.x, center.y, landed);
  }
  if (riposte && landed > 0) spendRiposte(w, self);
}

function onMarker(w: WorldLike, self: Entity, id: string, inst: ActionInstance): void {
  const s = C.steps[cleaveStepOf(inst)];
  if (id === 'swing') {
    const sh = shapeOf(inst);
    if (s.swingStyle === 'overhead') {
      emitSwing(w, self, 'overhead', self.facing, 0.6, SLAM_RIBBON_RADIUS * (sh.offset / s.offset));
      emitSfx(w, self, 'swing_heavy');
    } else {
      // Rising Sweep (attack1) cuts right → left of the character, Return Sweep (attack2) back. The weapon's swing
      // kind restyles the ribbon (a thrust or an overhead has no lateral direction; a spin turns one way).
      if (sh.swing === 'sweep') emitSwing(w, self, 'sweep', self.facing, sh.halfAngle, sh.radius, s.anim === 'attack2' ? SWEEP_RETURN : SWEEP_RISING);
      else if (sh.swing === 'spin') emitSwing(w, self, 'spin', self.facing, sh.halfAngle, sh.radius, SWEEP_SPIN);
      else emitSwing(w, self, sh.swing, self.facing, sh.halfAngle, sh.radius);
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
  const sh = cleaveShape(weaponFeelOf(caster), step);
  const inst = startAction(w, caster, cleaveStepSpec(step, sh.moveMult), {
    aim: ctx.aimDir, targetId: ctx.targetId, onMarker, onUpdate, onEnd,
  });
  if (!inst) return false;
  if (ctx.aimDir.x !== 0 || ctx.aimDir.y !== 0) caster.facing = Math.atan2(ctx.aimDir.y, ctx.aimDir.x);
  inst.data.step = step;
  inst.data.swing = nextSwingId(caster);
  storeShape(inst, sh);
  planLunge(w, caster, inst, sh);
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
