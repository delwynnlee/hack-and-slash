/**
 * Balance bots: scripted "players" that drive the real simulation through InputIntent, exactly as
 * the input layer does (world-space move / aim, edge-triggered presses, held buttons).
 *
 *  - naive:   walks at the nearest enemy, holds attack in reach, never dodges, never uses abilities,
 *             drinks a flask below 35 % life.
 *  - skilled: reads ground telegraphs and dodges (or walks) out of heavy ones — knight cleaves,
 *             gorehound charge lanes, ash rings — and out of stacked light attacks when hurt;
 *             side-steps ember bolts when not in melee; picks targets (callers and cultists first,
 *             knights last), flanks guarded knights or breaks their guard with Earthsplitter,
 *             leaps onto casters / clusters, spins Reaping Gale into ≥ 3 enemies while Rage allows
 *             (keeping 35 Rage for Earthsplitter when a knight is up), drinks below 45 % life.
 *
 * Bots read only what the screen shows (positions, telegraph decals, projectiles, the HUD's
 * cooldowns / charges / Rage / life). They hold per-run state, so create one per run.
 */
import type { Vec2 } from '../../src/core/math';
import { angleDiff } from '../../src/core/math';
import { isStaggered } from '../../src/sim/damage';
import { steerToward } from '../../src/sim/physics';
import { isStunned } from '../../src/sim/status';
import { emptyIntent } from '../../src/sim/types';
import type { Entity, InputIntent, Telegraph } from '../../src/sim/types';
import type { World } from '../../src/sim/world';
import {
  countInCircle, countInLine, dist, escapeDirection, exitDistance, inGuardArc, incomingShots, insideTelegraph, livingEnemies,
  timeToLand,
} from './perception';

export type BotName = 'naive' | 'skilled';
export interface Bot { readonly name: BotName; intent(w: World): InputIntent }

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

/** Heavy enemy telegraphs that contain the player and have not landed yet. */
function heavyThreats(w: World, p: Entity, margin: number): Threat[] {
  const out: Threat[] = [];
  for (const t of w.telegraphs) {
    if (t.team === p.team || t.danger !== 'heavy') continue;
    const eta = timeToLand(w, t);
    if (eta < -0.05 || eta > 1.5) continue;
    if (insideTelegraph(t, p.pos, margin)) out.push({ t, eta });
  }
  out.sort((a, b) => a.eta - b.eta);
  return out;
}

/** Normal (light) telegraphs about to land on the player. */
function lightThreats(w: World, p: Entity, margin: number, within: number): Threat[] {
  const out: Threat[] = [];
  for (const t of w.telegraphs) {
    if (t.team === p.team || t.danger !== 'normal') continue;
    const eta = timeToLand(w, t);
    if (eta < 0 || eta > within) continue;
    if (insideTelegraph(t, p.pos, margin)) out.push({ t, eta });
  }
  return out;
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

export function skilledBot(): Bot {
  let focusId: number | null = null;
  let focusAt = -Infinity;
  let galeHeld = false;
  let lastPotion = -Infinity;
  let flankSide = 1;

  return {
    name: 'skilled',
    intent(w: World): InputIntent {
      const i = emptyIntent();
      const p = w.player();
      if (!p || !p.alive || !p.player || !p.resource) return i;
      const st = p.player;
      const rage = p.resource.current;
      const life = lifeFrac(p);
      const margin = p.radius + 0.12;
      const foes = livingEnemies(w);

      // ── flask ──
      if (life < 0.45 && st.potionCharges >= 1 && w.time - lastPotion > POTION_REPRESS && !busyDrinking(p)) {
        i.potionPressed = true;
        lastPotion = w.time;
      }
      if (foes.length === 0) { galeHeld = false; focusId = null; return i; }

      // ── danger: heavy telegraphs (knight cleave, charge lanes, ash rings) ──
      const heavy = heavyThreats(w, p, margin);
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
      // Stacked light attacks while hurt: roll out with a spare charge.
      if (life < 0.6 && st.dodgeCharges >= 2) {
        const light = lightThreats(w, p, margin, 0.3);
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
        const shots = incomingShots(w, p, p.radius + 0.15);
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
      i.attackHeld = fd <= 2.7 || close.length > 0;
      return i;
    },
  };
}

export function makeBot(name: BotName): Bot {
  return name === 'naive' ? naiveBot() : skilledBot();
}
