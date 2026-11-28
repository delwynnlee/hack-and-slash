/**
 * Balance bots: scripted "players" that drive the real simulation through InputIntent, exactly as
 * the input layer does (world-space move / aim, edge-triggered presses, held buttons).
 *
 *  - naive:    walks at the nearest enemy, holds attack in reach, never dodges, never uses abilities,
 *              drinks a flask below 35 % life.
 *  - skilled:  reads ground telegraphs and dodges (or walks) out of heavy ones — knight cleaves,
 *              gorehound charge lanes, ash rings — and out of stacked light attacks when hurt;
 *              side-steps ember bolts when not in melee; picks targets (callers and cultists first,
 *              knights last), flanks guarded knights or breaks their guard with Earthsplitter,
 *              leaps onto casters / clusters, spins Reaping Gale into ≥ 3 enemies while Rage allows
 *              (keeping 35 Rage for Earthsplitter when a knight is up), drinks below 45 % life.
 *              Perfect information, zero reaction time: an upper bound on a human.
 *  - reactive: the skilled policies seen through a human-like filter (view.ts): it perceives
 *              enemies, shots and decals 0.25 s late, misses 15 % of reactions to threats (seeded
 *              per threat), and knows nothing about foes more than 11 u away (it walks the arena,
 *              or follows the HUD's edge arrows when ≤ 3 foes remain). Like skilled, it uses Riposte
 *              opportunistically: while one is armed it swings if a foe is in reach.
 *  - duelist:  (skill-ceiling probe, not in the default matrix) skilled plus a perfect-dodge policy:
 *              it rolls THROUGH every light attack as its decal fills (Riposte) when a charge is spare.
 *
 * Bots read only what the screen shows (positions, telegraph decals, projectiles, the HUD's
 * cooldowns / charges / Rage / life / riposte glow). They hold per-run state, so create one per run.
 *
 * M2: `withRoomNav(bot)` adds room navigation (walk to an unopened chest, optionally to ground loot, when no
 * foe lives) for dungeon and courtyard runs (`runCourtyard` in runner.ts). The lab bots are unchanged.
 */
import type { Vec2 } from '../../src/core/math';
import { angleDiff } from '../../src/core/math';
import { Rng } from '../../src/core/rng';
import { isStaggered } from '../../src/sim/damage';
import { interactables } from '../../src/sim/dungeon/director';
import { lootView } from '../../src/sim/loot/runtime';
import { steerToward } from '../../src/sim/physics';
import { riposteArmed } from '../../src/sim/player/riposte';
import { isStunned } from '../../src/sim/status';
import { emptyIntent } from '../../src/sim/types';
import type { Entity, InputIntent, Telegraph } from '../../src/sim/types';
import type { World } from '../../src/sim/world';
import {
  countInCircle, countInLine, dist, escapeDirection, exitDistance, inGuardArc, incomingShots, insideTelegraph, livingEnemies,
  timeToLand,
} from './perception';
import type { IncomingShot } from './perception';
import { Perception } from './view';
import type { BotView } from './view';

export type BotName = 'naive' | 'skilled' | 'reactive' | 'duelist';
export interface Bot { readonly name: BotName; intent(w: World): InputIntent }

/** Human-like limits of the reactive bot. */
export const REACTIVE = {
  latency: 0.25,
  missChance: 0.15,
  sightRange: 11,
  /** Swing at a foe this close while a riposte is armed. */
  riposteReach: 2.7,
} as const;

/**
 * Perfect dodge (both tactical bots): roll THROUGH the attacker when a light attack's decal on the
 * player will fill within PERFECT_ETA s (inside Grave Step's 0.27 s of i-frames → Riposte), and stop
 * starting swings once one is due within PERFECT_HOLD s so the roll is free when it is time. A charge
 * is kept for heavy attacks while a knight, hound or cultist is up.
 */
const PERFECT_ETA = 0.2;
const PERFECT_HOLD = 0.5;
const HEAVY_FOES: ReadonlySet<string> = new Set(['grave_knight', 'gorehound', 'ash_cultist']);

/** Loadout slots (REVENANT_DEFAULT_LOADOUT): 0 Ruinous Leap, 1 Reaping Gale, 2 Earthsplitter. */
const SLOT_LEAP = 0, SLOT_GALE = 1, SLOT_SPLIT = 2;
const LEAP_RANGE = 7, LEAP_RADIUS = 2.6;
const SPLIT_RANGE = 8, SPLIT_HALF_WIDTH = 0.9, SPLIT_COST = 35;
const GALE_RADIUS = 2.4, GALE_COST = 15;
/** Re-press guard for the flask (its heal-over-time runs 1.2 s). */
const POTION_REPRESS = 1.3;

function lifeFrac(p: Entity): number {
  return p.health ? p.health.hp / p.health.max : 0;
}

function defId(e: Entity): string {
  return e.ai?.defId ?? '';
}

function nearest(p: Entity, list: readonly Entity[]): Entity | null {
  let best: Entity | null = null, bd = Infinity;
  for (const e of list) {
    const d = dist(p.pos, e.pos);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

/** Wall/pillar-aware unit direction toward `goal` (the enemies' own steering helper). */
function steer(w: World, p: Entity, goal: Vec2): Vec2 {
  const d = steerToward(w, p, goal);
  return { x: d.x, y: d.y };
}

function unitTo(from: Vec2, to: Vec2): Vec2 {
  const dx = to.x - from.x, dy = to.y - from.y;
  const l = Math.hypot(dx, dy);
  return l > 1e-6 ? { x: dx / l, y: dy / l } : { x: 1, y: 0 };
}

function busyDrinking(p: Entity): boolean {
  return p.action?.spec.id === 'revenant.drink';
}

// ───────────────────────────── naive ─────────────────────────────

export function naiveBot(): Bot {
  let lastPotion = -Infinity;
  return {
    name: 'naive',
    intent(w: World): InputIntent {
      const i = emptyIntent();
      const p = w.player();
      if (!p || !p.alive || !p.player) return i;
      if (lifeFrac(p) < 0.35 && p.player.potionCharges >= 1 && w.time - lastPotion > POTION_REPRESS && !busyDrinking(p)) {
        i.potionPressed = true;
        lastPotion = w.time;
      }
      const e = nearest(p, livingEnemies(w));
      if (!e) return i;
      const d = dist(p.pos, e.pos);
      if (d > 1.6) i.move = steer(w, p, e.pos);
      i.attackHeld = d < 2.8;
      return i;
    },
  };
}

// ───────────────────────────── skilled ─────────────────────────────

interface Threat { t: Telegraph; eta: number }

/** Reactions the bot fails to make (seeded per threat); `null` = never misses. */
type MissFilter = ((key: string) => boolean) | null;

/** Heavy enemy telegraphs that contain the player and have not landed yet. */
function heavyThreats(v: BotView, p: Entity, margin: number, missed: MissFilter): Threat[] {
  const out: Threat[] = [];
  for (const t of v.telegraphs) {
    if (t.team === p.team || t.danger !== 'heavy') continue;
    const eta = timeToLand(v, t);
    if (eta < -0.05 || eta > 1.5) continue;
    if (!insideTelegraph(t, p.pos, margin)) continue;
    if (missed && missed(`t${t.id}`)) continue;
    out.push({ t, eta });
  }
  out.sort((a, b) => a.eta - b.eta);
  return out;
}

/** Normal (light) telegraphs about to land on the player. */
function lightThreats(v: BotView, p: Entity, margin: number, within: number, missed: MissFilter): Threat[] {
  const out: Threat[] = [];
  for (const t of v.telegraphs) {
    if (t.team === p.team || t.danger !== 'normal') continue;
    const eta = timeToLand(v, t);
    if (eta < 0 || eta > within) continue;
    if (!insideTelegraph(t, p.pos, margin)) continue;
    if (missed && missed(`t${t.id}`)) continue;
    out.push({ t, eta });
  }
  return out;
}

/** Incoming bolts the bot reacts to. */
function seenShots(v: BotView, p: Entity, radius: number, missed: MissFilter): IncomingShot[] {
  const shots = incomingShots(v, p, radius);
  return missed ? shots.filter((s) => !missed(`s${s.projectile.id}`)) : shots;
}

/** Target value: lower is better. */
function focusScore(w: World, p: Entity, e: Entity, current: number | null): number {
  const d = dist(p.pos, e.pos);
  let s = d;
  switch (defId(e)) {
    case 'bone_caller': s -= 3.5; break;
    case 'ash_cultist': s -= 2; break;
    case 'gorehound': s += isStunned(e) || isStaggered(w, e) ? -3 : 1; break;
    case 'grave_knight': s += isStaggered(w, e) ? -2 : 2.5; break;
    default: break;
  }
  if (e.vis.elite) s += 1;
  if (e.health) s -= (1 - e.health.hp / e.health.max) * 2;
  if (e.id === current) s -= 1;
  return s;
}

/** Waypoints the reactive bot walks while it knows of no foe (arena centre, then the quarters). */
const SEARCH_POINTS: readonly Vec2[] = [{ x: 13, y: 12 }, { x: 7, y: 7 }, { x: 19, y: 7 }, { x: 19, y: 18 }, { x: 7, y: 18 }];

interface TacticalConfig {
  name: BotName;
  latency: number;
  missChance: number;
  sightRange: number;
  /** Swing at a foe in reach while a riposte is armed. */
  ripostes: boolean;
  /** Roll through light attacks for a Riposte (see PERFECT_ETA). */
  perfectDodge: boolean;
  seed: number;
}

/** The skilled policies, optionally behind a human-like perception filter (reactive bot). */
function tacticalBot(cfg: TacticalConfig): Bot {
  let focusId: number | null = null;
  let focusAt = -Infinity;
  let galeHeld = false;
  let lastPotion = -Infinity;
  let flankSide = 1;
  let search = 0;
  const eyes = new Perception({ latency: cfg.latency, sightRange: cfg.sightRange });
  const rng = new Rng((cfg.seed * 2654435761) ^ 0x5eed);
  const misses = new Map<string, boolean>();
  const missed: MissFilter = cfg.missChance > 0
    ? (key) => {
      let m = misses.get(key);
      if (m === undefined) { m = rng.chance(cfg.missChance); misses.set(key, m); }
      return m;
    }
    : null;

  /** No foe in sight: follow the HUD's edge arrows when ≤ 3 remain, else walk the search route. */
  function searchMove(w: World, p: Entity): Vec2 {
    const real = livingEnemies(w);
    if (real.length > 0 && w.director.enemiesRemainingInWave <= 3) {
      const t = nearest(p, real)!;
      return steer(w, p, t.pos);
    }
    let goal = SEARCH_POINTS[search % SEARCH_POINTS.length];
    if (dist(p.pos, goal) < 1.5) { search++; goal = SEARCH_POINTS[search % SEARCH_POINTS.length]; }
    return steer(w, p, goal);
  }

  return {
    name: cfg.name,
    intent(w: World): InputIntent {
      const i = emptyIntent();
      const p = w.player();
      if (!p || !p.alive || !p.player || !p.resource) return i;
      const st = p.player;
      const rage = p.resource.current;
      const life = lifeFrac(p);
      const margin = p.radius + 0.12;
      const v = eyes.see(w, p);
      const foes = livingEnemies(v);

      // ── flask ──
      if (life < 0.45 && st.potionCharges >= 1 && w.time - lastPotion > POTION_REPRESS && !busyDrinking(p)) {
        i.potionPressed = true;
        lastPotion = w.time;
      }
      if (foes.length === 0) {
        galeHeld = false;
        focusId = null;
        if (!eyes.perfect) i.move = searchMove(w, p);
        return i;
      }

      // ── danger: heavy telegraphs (knight cleave, charge lanes, ash rings) ──
      const heavy = heavyThreats(v, p, margin, missed);
      if (heavy.length > 0) {
        const { t, eta } = heavy[0];
        const esc = escapeDirection(t, p.pos, p.facing + Math.PI / 2);
        const need = exitDistance(t, p.pos, esc, margin);
        const speed = p.stats ? p.stats.get('moveSpeed') : 5;
        galeHeld = false;
        i.move = esc;
        if (!(eta > need / speed + 0.2 && eta > 0.3) && st.dodgeCharges >= 1) i.dodgePressed = true;
        else if (!(eta > need / speed + 0.2) && st.slots[SLOT_LEAP]!.cooldown <= 0) {
          // Out of dodges: Ruinous Leap's flight is invulnerable too.
          i.abilityPressed[SLOT_LEAP] = true;
          i.abilityAim[SLOT_LEAP] = { x: esc.x * 0.7, y: esc.y * 0.7 };
        }
        return i;
      }
      // ── Riposte armed (gold glow on the attack button): swing at a foe in reach ──
      if (cfg.ripostes && riposteArmed(w, p)) {
        const near = nearest(p, foes);
        if (near && dist(p.pos, near.pos) <= REACTIVE.riposteReach + near.radius) {
          i.aim = unitTo(p.pos, near.pos);
          i.attackHeld = true;
          i.attackPressed = true;
          galeHeld = false;
          return i;
        }
      }
      // ── perfect dodge: roll through a light attack as its decal fills (Riposte) ──
      let holdFire = false;
      if (cfg.perfectDodge) {
        const light = lightThreats(v, p, margin, PERFECT_HOLD, missed);
        if (light.length > 0) {
          let soon = light[0];
          for (const t of light) if (t.eta < soon.eta) soon = t;
          const spare = st.dodgeCharges >= (foes.some((e) => HEAVY_FOES.has(defId(e))) ? 2 : 1);
          if (spare && soon.eta <= PERFECT_ETA) {
            const owner = foes.find((e) => e.id === soon.t.ownerId);
            i.move = unitTo(p.pos, owner ? owner.pos : soon.t.pos);
            i.dodgePressed = true;
            galeHeld = false;
            return i;
          }
          if (spare) holdFire = true;
        }
      }
      // Stacked light attacks while hurt: roll out with a spare charge.
      if (life < 0.6 && st.dodgeCharges >= 2) {
        const light = lightThreats(v, p, margin, 0.3, missed);
        if (light.length >= 2) {
          const esc = escapeDirection(light[0].t, p.pos, p.facing + Math.PI / 2);
          i.move = esc;
          i.dodgePressed = true;
          galeHeld = false;
          return i;
        }
      }

      // ── focus target ──
      const current = foes.find((e) => e.id === focusId) ?? null;
      const close = foes.filter((e) => dist(p.pos, e.pos) <= 2.0 + e.radius);
      let focus: Entity | null = current;
      if (close.length > 0 && (!focus || dist(p.pos, focus.pos) > 2.6)) focus = nearest(p, close);
      if (!focus || w.time - focusAt > 0.35) {
        let best: Entity | null = null, bs = Infinity;
        const pool = close.length >= 2 ? close : foes;
        for (const e of pool) {
          const s = focusScore(w, p, e, focusId);
          if (s < bs) { bs = s; best = e; }
        }
        focus = best;
        focusAt = w.time;
      }
      if (!focus) return i;
      focusId = focus.id;
      const fd = dist(p.pos, focus.pos);
      const toFocus = unitTo(p.pos, focus.pos);
      i.aim = toFocus;

      const knightUp = foes.some((e) => defId(e) === 'grave_knight');
      const splitSlot = st.slots[SLOT_SPLIT]!, leapSlot = st.slots[SLOT_LEAP]!;
      const reserve = knightUp && splitSlot.cooldown < 2.5 ? SPLIT_COST : 0;

      // ── Reaping Gale: hold into crowds while Rage lasts ──
      const aroundMe = countInCircle(foes, p.pos, GALE_RADIUS);
      if (galeHeld) {
        if (aroundMe >= 2 && rage > 3) {
          i.abilityHeld[SLOT_GALE] = true;
          i.move = fd > 1.2 ? steer(w, p, focus.pos) : { x: 0, y: 0 };
          return i;
        }
        galeHeld = false;
      } else if (aroundMe >= 3 && rage >= GALE_COST + reserve + 10 && st.slots[SLOT_GALE]!.cooldown <= 0) {
        galeHeld = true;
        i.abilityPressed[SLOT_GALE] = true;
        i.abilityHeld[SLOT_GALE] = true;
        return i;
      }

      // ── Earthsplitter: break a frontal guard, or rake a line of ≥ 3 ──
      if (splitSlot.cooldown <= 0 && rage >= SPLIT_COST) {
        let dir: Vec2 | null = null;
        for (const e of foes) {
          if (defId(e) !== 'grave_knight' || dist(p.pos, e.pos) > 6) continue;
          if (inGuardArc(e, p.pos)) { dir = unitTo(p.pos, e.pos); break; }
        }
        if (!dir) {
          let bestN = 2;
          for (const e of foes) {
            if (dist(p.pos, e.pos) > SPLIT_RANGE) continue;
            const u = unitTo(p.pos, e.pos);
            const n = countInLine(foes, p.pos, u, SPLIT_RANGE, SPLIT_HALF_WIDTH);
            if (n > bestN) { bestN = n; dir = u; }
          }
        }
        if (dir) {
          i.abilityPressed[SLOT_SPLIT] = true;
          i.abilityAim[SLOT_SPLIT] = dir;
          return i;
        }
      }

      // ── Ruinous Leap: onto a caster / caller, or into a cluster ──
      if (leapSlot.cooldown <= 0) {
        let land: Vec2 | null = null;
        const role = defId(focus);
        if ((role === 'ash_cultist' || role === 'bone_caller') && fd >= 3.2 && fd <= LEAP_RANGE + 0.5) land = focus.pos;
        if (!land) {
          let bestN = 2;
          for (const e of foes) {
            const d = dist(p.pos, e.pos);
            if (d < 2.5 || d > LEAP_RANGE) continue;
            const n = countInCircle(foes, e.pos, LEAP_RADIUS);
            if (n > bestN) { bestN = n; land = e.pos; }
          }
        }
        if (land) {
          const dx = land.x - p.pos.x, dy = land.y - p.pos.y;
          const d = Math.hypot(dx, dy);
          const reach = Math.max(0, Math.min(LEAP_RANGE, d - 0.6));
          i.abilityPressed[SLOT_LEAP] = true;
          i.abilityAim[SLOT_LEAP] = { x: (dx / d) * (reach / LEAP_RANGE), y: (dy / d) * (reach / LEAP_RANGE) };
          return i;
        }
      }

      // ── side-step ember bolts when not trading blows ──
      if (close.length === 0) {
        const shots = seenShots(v, p, p.radius + 0.15, missed);
        const shot = shots.find((s) => s.eta < 0.7);
        if (shot) {
          i.move = shot.side;
          if (shot.eta < 0.18 && st.dodgeCharges >= 2 && life < 0.75) i.dodgePressed = true;
          return i;
        }
      }

      // ── guarded knight: circle to its back instead of hitting the shield ──
      if (defId(focus) === 'grave_knight' && inGuardArc(focus, p.pos) && fd < 4.5) {
        const back = focus.facing + Math.PI;
        const rel = angleDiff(focus.facing, Math.atan2(p.pos.y - focus.pos.y, p.pos.x - focus.pos.x));
        if (Math.abs(rel) > 0.1) flankSide = rel > 0 ? 1 : -1;
        // Orbit waypoint 70° further round toward its back, at sword's reach.
        const here = Math.atan2(p.pos.y - focus.pos.y, p.pos.x - focus.pos.x);
        let a = here + flankSide * 1.2;
        if (Math.abs(angleDiff(back, a)) < 0.6) a = back;
        const r = 1.7;
        i.move = steer(w, p, { x: focus.pos.x + Math.cos(a) * r, y: focus.pos.y + Math.sin(a) * r });
        return i;
      }

      // ── close in and swing ──
      if (fd > 1.9) i.move = steer(w, p, focus.pos);
      i.attackHeld = !holdFire && (fd <= 2.7 || close.length > 0);
      return i;
    },
  };
}

export function skilledBot(seed = 1): Bot {
  return tacticalBot({ name: 'skilled', latency: 0, missChance: 0, sightRange: Infinity, ripostes: true, perfectDodge: false, seed });
}

export function reactiveBot(seed = 1): Bot {
  return tacticalBot({
    name: 'reactive', latency: REACTIVE.latency, missChance: REACTIVE.missChance, sightRange: REACTIVE.sightRange,
    ripostes: true, perfectDodge: false, seed,
  });
}

/** Skill-ceiling probe (not in the default matrix): the skilled bot that also rolls through every light attack it can. */
export function duelistBot(seed = 1): Bot {
  return tacticalBot({ name: 'duelist', latency: 0, missChance: 0, sightRange: Infinity, ripostes: true, perfectDodge: true, seed });
}

export function makeBot(name: BotName, seed = 1): Bot {
  switch (name) {
    case 'naive': return naiveBot();
    case 'skilled': return skilledBot(seed);
    case 'reactive': return reactiveBot(seed);
    case 'duelist': return duelistBot(seed);
  }
}

// ───────────────────────────── room navigation (M2) ─────────────────────────────

/** Options of `withRoomNav`. */
export interface RoomNavOptions {
  /** Also walk onto visible, landed ground items (walk-over pickup) once no chest is waiting. Default false. */
  loot?: boolean;
  /** Stop this close to a chest (it opens within 1.2 u, SPEC §6.8). Default 0.6. */
  chestReach?: number;
}

/**
 * Room navigation for dungeon / courtyard runs (M2 Inc 1, stream B; used by C's curve.sim and A's loot.sim
 * through requests to B): wraps any bot. Every step the wrapped bot decides first (its state stays consistent);
 * while no foe lives, the wrapper replaces its movement with a walk to the nearest unopened chest ('idle'
 * interactable, `interactables(w)`), then, with `loot`, to the nearest visible landed ground item
 * (`lootView(w)`). Reads only what the screen shows. Inc 2 adds doors and stairs.
 */
export function withRoomNav(bot: Bot, opts: RoomNavOptions = {}): Bot {
  const reach = opts.chestReach ?? 0.6;
  return {
    name: bot.name,
    intent(w: World): InputIntent {
      const i = bot.intent(w);
      const p = w.player();
      if (!p || !p.alive || livingEnemies(w).length > 0) return i;
      let goal: Vec2 | null = null;
      let bd = Infinity;
      for (const it of interactables(w)) {
        if (it.kind !== 'chest' || it.state !== 'idle') continue;
        const d = dist(p.pos, it.pos);
        if (d < bd) { bd = d; goal = it.pos; }
      }
      if (goal && bd <= reach) goal = null;
      if (!goal && opts.loot) {
        const view = lootView(w);
        if (view) {
          for (const g of view.ground) {
            if (g.state !== 'ground' || g.hidden || w.time < g.landAt) continue;
            const d = dist(p.pos, g.pos);
            if (d < bd) { bd = d; goal = g.pos; }
          }
        }
      }
      if (goal) {
        i.move = steer(w, p, goal);
        i.attackHeld = false;
      }
      return i;
    },
  };
}
