/**
 * The Ashen Vigil's arena script (SPEC §6.12; docs/M2_INC3_HANDOFF.md R3, R5, R6, R10–R15). Owner: stream B. Driven by
 * the Ossuary room runtime (sim/dungeon/ossuary.ts) for the room of role 'boss' when `RoomStart.vigil` is set; the
 * Vigil's moves are its behaviour's (sim/enemies/behaviours/bossVigil.ts).
 *
 * Timeline of one arena world:
 *   entry      — the Vigil stands at the arena's `K` (`RoomInstance.vigil.start`), DORMANT and invulnerable (it only turns
 *                toward the hero); a resume / death retry at phase 2 (`RoomStart.bossPhase` 2) spawns it at 50 % life
 *                with phase 2 set, and the transition is not replayed (R6).
 *   seal       — the arena's door drops (the runtime's seal, SPEC §6.8): FxEvent 'boss' 'enter' (phase = the start phase),
 *                GameEvent `bossPhase`, the 'boss' banner VIGIL_ENTER_TEXT, `DungeonHudState.boss` set (R12, R14).
 *   wake       — VIGIL_WAKE_SEC later (the runtime's seal + rise delays): the Vigil fights; the choir and (phase 2) lane
 *                clocks start.
 *   phase 1    — the choir: every 12 s up to 3 husks (≤ 6 alive) rise from the `Q` alcoves, each alcove glowing (a
 *                Telegraph) 1.0 s before (`boss_choir` at the rise); normal husks at the Vigil's area, never loot sources,
 *                0 XP (SPEC §4.1).
 *   transition — the Vigil's life reaches 50 % (`VIGIL_PHASE2_AT`; a hit past it is held at exactly 50 %): FxEvent 'boss'
 *                'phase' (2) + `bossPhase` (F's 'bossPhase' safe point), `boss_phase`, banner VIGIL_REKINDLE_TEXT, three
 *                `boss_bell` tolls 0.5 s apart, a 1.5 s invulnerable kneel (D rekindles the braziers from the FX and the
 *                content timings); living choir husks crumble. Then phase 2: move speed + 15 %, the Cleave chain and Ember
 *                Brand, the choir 2 every 10 s (≤ 4), an ember lane every 8 s.
 *   ember lane — between a pair of opposite rim braziers: a 1.2 s line Telegraph (danger 'heavy'), then a 3 s 'emberLane'
 *                FIELD (sim/fields.ts, R10: D draws it from `fieldsView`) dealing fire `dot` 8 / s × the area damage factor
 *                in 0.5 s ticks to the hero inside (no armour, no crit); `ember_lane` at the ignition. DAMAGE: ONE mechanism
 *                (R10) — the field carries the lane spec and its 0.5 s tick and the A-lead's `updateFields` deals it
 *                (`LANE_TICKS_BY_SCRIPT` false). The script's own ticker remains behind that switch for a build without
 *                field ticks; tests/boss-script.test.ts pins exactly 6 ticks per lane (a second ticker would double them).
 *   kill       — FxEvent 'boss' 'defeated', one low `boss_bell`, lanes and the choir gone, the Vigil's Burn on the hero
 *                cleared; the 2.0 s defeat presentation runs with the hero in control (no time scaling); the loot burst
 *                (`dropFrom` kind 'boss', key `ossuaryVigilKey(run, d)`, + the Vigil's XP when its key had not rolled) follows
 *                the last brazier (6 × 0.25 s); at 2.0 s `boss` leaves the HUD and the runtime clears the room (doors open,
 *                checkpointSeq + 1) and lists the arena's OPEN far 'gate' (its use: runEnd 'victory', R5).
 * A hero death (SPEC §5.6, R6) freezes the script (`abortVigil`: lanes and glows removed); F starts a NEW arena world at
 * the phase reached (`RoomProgress.bossPhase`).
 *
 * Deterministic: draws `world.rng` only (lane pair, spawn spots); never Math.random. State lives in a WeakMap per world
 * (the runtime holds it) and in the Vigil entity's `data['vigil.*']` (behaviour).
 */
import type { Vec2 } from '../../core/math';
import {
  VIGIL_BELL_TOLLS, VIGIL_BOSS_ID, VIGIL_BRAZIERS, VIGIL_CHOIR, VIGIL_DEF_ID, VIGIL_DEFEAT_SEC, VIGIL_ENTER_TEXT, VIGIL_GUTTER_STEP_SEC,
  VIGIL_LANE, VIGIL_NAME, VIGIL_PHASE2_AT, VIGIL_PHASES, VIGIL_REKINDLE_TEXT, VIGIL_TRANSITION_SEC,
} from '../../content/dungeons/ossuary/boss';
import { ENEMIES } from '../../content/enemies';
import { interruptAction, startAction } from '../actions';
import { dealDamage, killEntity } from '../combat';
import { setVigilDormant, setVigilPhase } from '../enemies/behaviours/bossVigil';
import { areaFactors } from '../enemies/elites';
import { createEnemy } from '../enemies/factory';
import { addField } from '../fields';
import type { FieldDef, FieldHandle } from '../fields';
import { grantXp } from '../hero/xp';
import { dropFrom, killXp, lootLedger } from '../loot/runtime';
import { crowdSpotNear, freeSpotNear } from '../spawn';
import type { ActionSpec, DamageSpec, DungeonHudState, Entity, Telegraph, WorldLike } from '../types';
import { ossuaryVigilKey } from './keys';
import type { RoomInstance } from './types';

/**
 * R10 seam. false (since the A-lead's field ticks merged): each lane's field carries the lane spec and the 0.5 s tick, and
 * `updateFields` deals the damage. true = the script ticks the lanes itself and gives each field `tickEvery: 0` /
 * `spec: null` (the build before the field ticks); never both.
 */
export const LANE_TICKS_BY_SCRIPT: boolean = false;

/** The kneel of the 50 % transition (rooted, super armour; D poses it from FxEvent 'boss' 'phase'). */
export const VIGIL_KNEEL_ACTION_ID = 'vigil.kneel';
const KNEEL_SPEC: ActionSpec = {
  id: VIGIL_KNEEL_ACTION_ID, anim: 'recover', duration: VIGIL_TRANSITION_SEC, speedStat: null, moveMult: 0, turnRate: 0, cancelAfter: 1, superArmor: true,
};
/** Seconds between the transition's bell tolls. */
const TOLL_STEP_SEC = 0.5;
/** Choir husks rise at least this far from the hero (as close to their alcove as that allows). */
const CHOIR_FROM_HERO = 3;
/** Radius of an alcove's glow Telegraph. */
const GLOW_RADIUS = 0.9;

export type VigilStage = 'dormant' | 'waking' | 'fighting' | 'transition' | 'defeat' | 'done';

interface Lane { field: FieldHandle; from: Vec2; dir: Vec2; length: number; startAt: number; until: number; nextTick: number; ignited: boolean; telegraph: number }
interface Glow { at: number; pos: Vec2; telegraph: number }

/** One arena's script state (held by the room runtime; read through `vigilView`). */
export interface VigilScript {
  readonly room: RoomInstance;
  readonly origin: Vec2;
  readonly area: number;
  readonly descent: number;
  readonly run: number;
  readonly startPhase: 1 | 2;
  boss: Entity | null;
  phase: 1 | 2;
  stage: VigilStage;
  /** World time the stage began. */
  stageAt: number;
  /** World times of the fight's 'enter' and of the kill (NaN until then). */
  enteredAt: number;
  killedAt: number;
  tolls: number;
  choirAt: number;
  glows: Glow[];
  readonly choir: Set<Entity>;
  laneAt: number;
  lastPair: number;
  lanes: Lane[];
  /** Pairs of opposite brazier points (map frame), the ember lanes' ends. */
  readonly pairs: readonly (readonly [Vec2, Vec2])[];
  lootDone: boolean;
  deathPos: Vec2 | null;
}

/** Read-only view of an arena's script for F (telemetry, `recordVigilKill(descent, fightSec)`), D and tests. */
export interface VigilView {
  readonly bossId: number | null;
  readonly phase: 1 | 2;
  readonly stage: VigilStage;
  /** Seconds from the fight's 'enter' to the kill (null until the kill). */
  readonly fightSec: number | null;
}

const local = (p: Vec2, o: Vec2): Vec2 => ({ x: p.x - o.x, y: p.y - o.y });
const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** The arena's ember-lane pairs: its rim braziers paired with their opposite (the template's six), else six synthetic points. */
function lanePairs(w: WorldLike, rect: { x0: number; y0: number; x1: number; y1: number }): [Vec2, Vec2][] {
  const c = { x: (rect.x0 + rect.x1) / 2, y: (rect.y0 + rect.y1) / 2 };
  const pts = w.map.props.filter((p) => p.kind === 'brazier' && p.pos.x >= rect.x0 && p.pos.x < rect.x1 && p.pos.y >= rect.y0 && p.pos.y < rect.y1).map((p) => p.pos);
  if (pts.length < VIGIL_BRAZIERS) {
    // The authored fallback arena (rectangle stamp) has no braziers: six points on a ring inside its walls.
    const r = Math.min(rect.x1 - rect.x0, rect.y1 - rect.y0) / 2 - 3;
    pts.length = 0;
    for (let k = 0; k < VIGIL_BRAZIERS; k++) {
      const a = (k * 2 * Math.PI) / VIGIL_BRAZIERS + Math.PI / 6;
      pts.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
    }
  }
  const out: [Vec2, Vec2][] = [];
  const used = new Set<number>();
  for (let i = 0; i < pts.length; i++) {
    if (used.has(i)) continue;
    const want = { x: 2 * c.x - pts[i].x, y: 2 * c.y - pts[i].y };
    let best = -1, bd = Infinity;
    for (let j = 0; j < pts.length; j++) {
      if (j === i || used.has(j)) continue;
      const d = dist(pts[j], want);
      if (d < bd) { bd = d; best = j; }
    }
    if (best < 0) break;
    used.add(i); used.add(best);
    out.push([{ ...pts[i] }, { ...pts[best] }]);
  }
  return out;
}

/** Create the script of the arena `room` (map frame `origin`, footprint `rect` in the map frame). */
export function createVigil(w: WorldLike, o: {
  room: RoomInstance; origin: Vec2; rect: { x0: number; y0: number; x1: number; y1: number }; area: number; descent: number; run: number; startPhase: 1 | 2;
}): VigilScript {
  return {
    room: o.room, origin: o.origin, area: o.area, descent: o.descent, run: o.run, startPhase: o.startPhase, boss: null, phase: o.startPhase,
    stage: 'dormant', stageAt: w.time, enteredAt: NaN, killedAt: NaN, tolls: 0, choirAt: Infinity, glows: [], choir: new Set(),
    laneAt: Infinity, lastPair: -1, lanes: [], pairs: lanePairs(w, o.rect), lootDone: false, deathPos: null,
  };
}

/** The arena entered (the runtime's first entry of the room in this world): the Vigil appears at `K`, asleep. */
export function spawnVigil(w: WorldLike, vs: VigilScript): Entity | null {
  if (vs.boss || vs.stage !== 'dormant') return vs.boss;
  const start = vs.room.vigil ? local(vs.room.vigil.start, vs.origin) : { x: w.map.playerSpawn.x, y: w.map.playerSpawn.y };
  const hero = w.player();
  const facing = hero ? Math.atan2(hero.pos.y - start.y, hero.pos.x - start.x) : Math.PI / 2;
  const boss = createEnemy(w, VIGIL_DEF_ID, start, { areaLevel: vs.area, rank: 'boss', facing, grace: 0, announce: false });
  boss.data['dungeon.vigilKey'] = ossuaryVigilKey(vs.run, vs.descent);
  setVigilPhase(boss, vs.startPhase);
  setVigilDormant(boss, true);
  boss.invulnerableUntil = Infinity;
  if (vs.startPhase === 2 && boss.health) boss.health.hp = boss.health.max * VIGIL_PHASE2_AT;
  vs.boss = boss;
  return boss;
}

/** Floor view: the hero left the arena before its seal — the sleeping Vigil goes (it reappears on return). */
export function standDownVigil(w: WorldLike, vs: VigilScript): void {
  void w;
  if (vs.stage !== 'dormant' || !vs.boss) return;
  vs.boss.remove = true;
  vs.boss = null;
}

/** The arena sealed (R12, R14): 'enter' FX, `bossPhase`, the banner, the boss bar. */
export function sealVigil(w: WorldLike, vs: VigilScript, hud: DungeonHudState): void {
  const boss = vs.boss ?? spawnVigil(w, vs);
  if (!boss || vs.stage !== 'dormant') return;
  vs.stage = 'waking';
  vs.stageAt = w.time;
  vs.enteredAt = w.time;
  w.emitFx({ type: 'boss', event: 'enter', phase: vs.phase, entityId: boss.id });
  w.events.emit('bossPhase', { boss, phase: vs.phase });
  w.emitFx({ type: 'announce', text: VIGIL_ENTER_TEXT, style: 'boss' });
  hud.boss = { entityId: boss.id, name: VIGIL_NAME, phase: vs.phase, phases: VIGIL_PHASES };
}

/** The runtime's rise delay ended: the Vigil wakes and the clocks of its phase start. */
export function wakeVigil(w: WorldLike, vs: VigilScript): void {
  const boss = vs.boss;
  if (!boss || vs.stage !== 'waking') return;
  setVigilDormant(boss, false);
  boss.invulnerableUntil = w.time;
  startPhaseClocks(w, vs);
  vs.stage = 'fighting';
  vs.stageAt = w.time;
}

function startPhaseClocks(w: WorldLike, vs: VigilScript): void {
  const c = vs.phase === 1 ? VIGIL_CHOIR.phase1 : VIGIL_CHOIR.phase2;
  vs.choirAt = w.time + c.everySec;
  vs.laneAt = vs.phase === 2 ? w.time + VIGIL_LANE.everySec : Infinity;
}

/**
 * One step of the script while the arena fights (the runtime's stage 'fighting'). Returns true once the defeat
 * presentation is over (the runtime then clears the room and lists the open gate).
 */
export function stepVigil(w: WorldLike, vs: VigilScript, hud: DungeonHudState): boolean {
  const boss = vs.boss;
  if (!boss) return false;
  stepLanes(w, vs);
  switch (vs.stage) {
    case 'fighting':
      if (!boss.alive) { onKill(w, vs, hud); return false; }
      if (vs.phase === 1 && boss.health && boss.health.hp <= boss.health.max * VIGIL_PHASE2_AT + 1e-9) { beginTransition(w, vs, boss, hud); return false; }
      stepChoir(w, vs, boss);
      if (vs.phase === 2 && w.time >= vs.laneAt - 1e-9) { igniteLane(w, vs, boss); vs.laneAt += VIGIL_LANE.everySec; }
      return false;
    case 'transition': {
      const t = w.time - vs.stageAt;
      while (vs.tolls < VIGIL_BELL_TOLLS && t >= vs.tolls * TOLL_STEP_SEC - 1e-9) {
        w.emitFx({ type: 'sfx', id: 'boss_bell', pos: { x: boss.pos.x, y: boss.pos.y } });
        vs.tolls++;
      }
      if (!boss.alive) { onKill(w, vs, hud); return false; }
      if (t >= VIGIL_TRANSITION_SEC - 1e-9) {
        setVigilDormant(boss, false);
        vs.stage = 'fighting';
        vs.stageAt = w.time;
        startPhaseClocks(w, vs);
      }
      return false;
    }
    case 'defeat': {
      const t = w.time - vs.killedAt;
      if (!vs.lootDone && t >= VIGIL_BRAZIERS * VIGIL_GUTTER_STEP_SEC - 1e-9) { lootBurst(w, vs, boss); vs.lootDone = true; }
      if (t >= VIGIL_DEFEAT_SEC - 1e-9) {
        if (!vs.lootDone) { lootBurst(w, vs, boss); vs.lootDone = true; }
        delete hud.boss;
        vs.stage = 'done';
        vs.stageAt = w.time;
        return true;
      }
      return false;
    }
    default:
      return false;
  }
}

/** 50 % (SPEC §6.12 "Transition"): the kneel, the bells, the banner, the choir crumbles; phase 2 begins after it. */
function beginTransition(w: WorldLike, vs: VigilScript, boss: Entity, hud: DungeonHudState): void {
  const h = boss.health!;
  h.hp = Math.max(h.hp, h.max * VIGIL_PHASE2_AT);
  vs.phase = 2;
  vs.stage = 'transition';
  vs.stageAt = w.time;
  vs.tolls = 0;
  setVigilPhase(boss, 2);
  setVigilDormant(boss, true);
  if (boss.action) interruptAction(w, boss);
  boss.invulnerableUntil = Math.max(boss.invulnerableUntil, w.time + VIGIL_TRANSITION_SEC);
  startAction(w, boss, KNEEL_SPEC, { force: true });
  clearChoir(w, vs);
  clearLanes(w, vs);
  vs.choirAt = Infinity;
  vs.laneAt = Infinity;
  if (hud.boss) hud.boss.phase = 2;
  w.emitFx({ type: 'boss', event: 'phase', phase: 2, entityId: boss.id });
  w.events.emit('bossPhase', { boss, phase: 2 });
  w.emitFx({ type: 'sfx', id: 'boss_phase', pos: { x: boss.pos.x, y: boss.pos.y } });
  w.emitFx({ type: 'announce', text: VIGIL_REKINDLE_TEXT, style: 'boss' });
}

/** The kill: the defeat presentation starts (SPEC §6.12 "Defeat presentation"). */
function onKill(w: WorldLike, vs: VigilScript, hud: DungeonHudState): void {
  const boss = vs.boss!;
  vs.stage = 'defeat';
  vs.stageAt = w.time;
  vs.killedAt = w.time;
  vs.deathPos = { x: boss.pos.x, y: boss.pos.y };
  clearChoir(w, vs);
  clearLanes(w, vs);
  // The Vigil's embers die with it: its Burn on the hero ends.
  const hero = w.player();
  if (hero) {
    // In place (the statuses array is shared by reference with the HUD and the status runtime).
    const gone = hero.statuses.filter((s) => s.sourceId === boss.id);
    let n = 0;
    for (const s of hero.statuses) if (s.sourceId !== boss.id) hero.statuses[n++] = s;
    hero.statuses.length = n;
    for (const s of gone) w.emitFx({ type: 'status', entityId: hero.id, status: s.id, applied: false });
  }
  w.emitFx({ type: 'boss', event: 'defeated', phase: vs.phase, entityId: boss.id });
  w.emitFx({ type: 'sfx', id: 'boss_bell', pos: { ...vs.deathPos }, pitch: 0.6 });
  if (hud.boss) hud.boss.phase = vs.phase;
}

/** The loot burst after the last brazier: the Vigil's single source key (rolls once per run) and its XP. */
function lootBurst(w: WorldLike, vs: VigilScript, boss: Entity): void {
  const key = ossuaryVigilKey(vs.run, vs.descent);
  const pos = vs.deathPos ?? { x: boss.pos.x, y: boss.pos.y };
  const ledger = lootLedger(w);
  const fresh = !!ledger && !ledger.rolledKeys.includes(key);
  dropFrom(w, { kind: 'boss', key, pos, roomId: vs.room.id, descent: vs.descent });
  const hero = w.player();
  if (fresh && hero && hero.alive) {
    const amount = killXp(boss.xp, hero.player?.level ?? 1, vs.area);
    if (amount > 0) grantXp(w, hero, amount);
  }
}

// ───────────────────────────── the choir ─────────────────────────────

function aliveChoir(vs: VigilScript): number {
  let n = 0;
  for (const e of vs.choir) if (e.alive && !e.remove) n++; else vs.choir.delete(e);
  return n;
}

function stepChoir(w: WorldLike, vs: VigilScript, boss: Entity): void {
  const cfg = vs.phase === 1 ? VIGIL_CHOIR.phase1 : VIGIL_CHOIR.phase2;
  const alcoves = (vs.room.vigil?.choir ?? []).map((p) => local(p, vs.origin));
  if (vs.glows.length === 0 && w.time >= vs.choirAt - VIGIL_CHOIR.glowSec - 1e-9 && alcoves.length > 0) {
    const n = Math.min(cfg.count, cfg.maxAlive - aliveChoir(vs));
    for (let k = 0; k < n; k++) {
      const pos = alcoves[k % alcoves.length];
      const t = w.addTelegraph({ ownerId: boss.id, shape: 'circle', pos: { ...pos }, dir: 0, radius: GLOW_RADIUS, duration: VIGIL_CHOIR.glowSec, team: boss.team, danger: 'normal' });
      vs.glows.push({ at: vs.choirAt, pos, telegraph: t.id });
    }
    if (n <= 0) vs.choirAt += cfg.everySec;
  }
  if (vs.glows.length > 0 && w.time >= vs.glows[0].at - 1e-9) {
    const hero = w.player();
    const from = hero ? hero.pos : w.map.playerSpawn;
    const r = ENEMIES[VIGIL_CHOIR.defId]?.radius ?? 0.4;
    for (const g of vs.glows) {
      w.removeTelegraph(g.telegraph);
      const spot = freeSpotNear(w, g.pos, r, 1.2, from, CHOIR_FROM_HERO) ?? crowdSpotNear(w, g.pos, r, from, CHOIR_FROM_HERO) ?? g.pos;
      const husk = createEnemy(w, VIGIL_CHOIR.defId, spot, { spawnStyle: 'rise', areaLevel: vs.area, rank: 'normal' });
      husk.xp = 0; // choir adds give no XP and are never loot sources (SPEC §4.1, §6.12)
      vs.choir.add(husk);
    }
    w.emitFx({ type: 'sfx', id: 'boss_choir', pos: { ...vs.glows[0].pos } });
    vs.glows = [];
    vs.choirAt += cfg.everySec;
  }
}

/** Living choir husks crumble (transition, kill); pending glows go out. */
function clearChoir(w: WorldLike, vs: VigilScript): void {
  for (const g of vs.glows) w.removeTelegraph(g.telegraph);
  vs.glows = [];
  for (const e of vs.choir) if (e.alive && !e.remove) killEntity(w, e, null, null);
  vs.choir.clear();
}

// ───────────────────────────── ember lanes ─────────────────────────────

/** The damage of one lane tick (fire `dot`, unscaled: the area damage factor is applied here; no armour, no crit). */
export function emberLaneSpec(area: number): DamageSpec {
  return {
    base: { fire: VIGIL_LANE.perSecond * VIGIL_LANE.tickSec * areaFactors(area).damage }, tags: ['dot'], canCrit: false,
    stagger: 0, knockback: 0, unscaled: true, procDepth: 0, abilityId: 'vigil.ember_lane',
  };
}

/** The FieldDef of a lane (R10). While LANE_TICKS_BY_SCRIPT, the field carries no ticks (the script deals them). */
export function emberLaneFieldDef(owner: Entity, from: Vec2, dir: Vec2, length: number, startAt: number, area: number): FieldDef {
  return {
    kind: 'emberLane', owner, hurts: 'player', shape: { kind: 'lane', from: { ...from }, dir: { ...dir }, length, width: VIGIL_LANE.width },
    startAt, duration: VIGIL_LANE.burnSec,
    tickEvery: LANE_TICKS_BY_SCRIPT ? 0 : VIGIL_LANE.tickSec, spec: LANE_TICKS_BY_SCRIPT ? null : emberLaneSpec(area),
  };
}

function igniteLane(w: WorldLike, vs: VigilScript, boss: Entity): void {
  if (vs.pairs.length === 0) return;
  let k = vs.pairs.length === 1 ? 0 : w.rng.int(0, vs.pairs.length - 2);
  if (vs.pairs.length > 1 && k >= vs.lastPair && vs.lastPair >= 0) k++;
  vs.lastPair = k;
  const [a, b] = vs.pairs[k];
  const length = dist(a, b);
  const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const startAt = w.time + VIGIL_LANE.telegraphSec;
  const t: Telegraph = w.addTelegraph({
    ownerId: boss.id, shape: 'line', pos: { ...a }, dir: Math.atan2(dir.y, dir.x), radius: length, length, width: VIGIL_LANE.width,
    duration: VIGIL_LANE.telegraphSec, team: boss.team, danger: 'heavy',
  });
  const field = addField(w, emberLaneFieldDef(boss, a, dir, length, startAt, vs.area));
  vs.lanes.push({ field, from: a, dir, length, startAt, until: startAt + VIGIL_LANE.burnSec, nextTick: startAt, ignited: false, telegraph: t.id });
}

/** Ignitions (sound) and, while the script owns them, the damage ticks of the live lanes; expired lanes are dropped. */
function stepLanes(w: WorldLike, vs: VigilScript): void {
  if (vs.lanes.length === 0) return;
  const boss = vs.boss;
  for (const lane of vs.lanes) {
    if (!lane.ignited && w.time >= lane.startAt - 1e-9) {
      lane.ignited = true;
      w.emitFx({ type: 'sfx', id: 'ember_lane', pos: { x: lane.from.x + lane.dir.x * lane.length / 2, y: lane.from.y + lane.dir.y * lane.length / 2 } });
    }
    if (!LANE_TICKS_BY_SCRIPT) continue;
    while (lane.nextTick <= w.time + 1e-9 && lane.nextTick < lane.until - 1e-9) {
      lane.nextTick += VIGIL_LANE.tickSec;
      const spec = emberLaneSpec(vs.area);
      for (const e of w.entities) {
        if (!e.alive || e.remove || e.team !== 'player' || !e.health) continue;
        if (insideLane(lane, e.pos, e.radius)) dealDamage(w, boss && boss.alive ? boss : null, e, spec);
      }
    }
  }
  vs.lanes = vs.lanes.filter((l) => w.time < l.until - 1e-9);
}

function insideLane(l: Lane, p: Vec2, r: number): boolean {
  const px = p.x - l.from.x, py = p.y - l.from.y;
  const along = px * l.dir.x + py * l.dir.y;
  if (along < -r || along > l.length + r) return false;
  return Math.abs(px * -l.dir.y + py * l.dir.x) <= VIGIL_LANE.width / 2 + r;
}

function clearLanes(w: WorldLike, vs: VigilScript): void {
  for (const l of vs.lanes) { l.field.remove(); w.removeTelegraph(l.telegraph); }
  vs.lanes = [];
}

/** The hero died in the arena (R6): freeze the script — lanes and glows removed; the world stays as it is. */
export function abortVigil(w: WorldLike, vs: VigilScript): void {
  clearLanes(w, vs);
  for (const g of vs.glows) w.removeTelegraph(g.telegraph);
  vs.glows = [];
  vs.choirAt = Infinity;
  vs.laneAt = Infinity;
}

export function vigilViewOf(vs: VigilScript): VigilView {
  return {
    bossId: vs.boss ? vs.boss.id : null, phase: vs.phase, stage: vs.stage,
    fightSec: Number.isFinite(vs.killedAt) && Number.isFinite(vs.enteredAt) ? vs.killedAt - vs.enteredAt : null,
  };
}

/** The boss id of the Vigil's journal entry / named-item source (re-exported for F's telemetry). */
export { VIGIL_BOSS_ID };
