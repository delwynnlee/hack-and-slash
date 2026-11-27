/**
 * Autoplay bot for the on-device performance soak (not a balance bot: tests/balance/bots.ts has
 * those). It only has to keep a wave-10 fight busy and representative for 5–30 minutes:
 *
 *  - walk to the nearest living foe, hold Grave Cleave in reach;
 *  - press every ability that is ready while a foe is within its reach (Reaping Gale is held while
 *    foes stay inside its radius);
 *  - roll out of a heavy telegraph that covers it and lands within DODGE_ETA s (one roll per
 *    DODGE_LOCK s), sideways out of lanes and arcs, straight away from circles;
 *  - drink a flask below DRINK_AT life;
 *  - if it makes no progress toward its foe for STUCK_SEC (a pillar in the way), side-step for a while.
 *
 * One InputIntent object is reused (no allocation per decision). Call decide() once per simulation
 * step: edge fields (presses) are set for exactly that step.
 */
import { abilityInSlot, potionUsable, slotUsable } from '../sim/player';
import { emptyIntent, type Entity, type InputIntent, type Telegraph, type WorldLike } from '../sim/types';

export const DODGE_ETA = 0.32;
export const DODGE_LOCK = 0.6;
export const DRINK_AT = 0.45;
export const ATTACK_REACH = 2.4;
const STOP_AT = 1.35;
const STUCK_SEC = 1.5;
const SIDESTEP_SEC = 0.6;

function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Is `p` (body radius `margin`) inside telegraph `t`? */
export function insideTelegraph(t: Telegraph, px: number, py: number, margin: number): boolean {
  const dx = px - t.pos.x, dy = py - t.pos.y;
  const d = Math.hypot(dx, dy);
  switch (t.shape) {
    case 'circle':
      return d <= t.radius + margin;
    case 'ring':
      return d <= t.radius + margin && d >= (t.innerRadius ?? 0) - margin;
    case 'cone': {
      if (d > t.radius + margin) return false;
      if (d <= margin) return true;
      return Math.abs(angleDiff(t.dir, Math.atan2(dy, dx))) <= (t.halfAngle ?? Math.PI) + Math.asin(Math.min(1, margin / d));
    }
    case 'line': {
      const len = t.length ?? t.radius;
      const ux = Math.cos(t.dir), uy = Math.sin(t.dir);
      const along = dx * ux + dy * uy;
      if (along < -margin || along > len + margin) return false;
      return Math.abs(-dx * uy + dy * ux) <= (t.width ?? 1) / 2 + margin;
    }
  }
  return false;
}

export class AutoplayBot {
  readonly intent: InputIntent = emptyIntent();
  private readonly move = { x: 0, y: 0 };
  private dodgeLockUntil = 0;
  private attackWasHeld = false;
  private readonly abilityWasHeld: [boolean, boolean, boolean] = [false, false, false];
  private progressAt = 0;
  private bestDist = Number.POSITIVE_INFINITY;
  private targetId = -1;
  private sidestepUntil = 0;
  private sidestepSign = 1;

  /** Forget per-world state (a new soak loop starts). */
  reset(): void {
    this.dodgeLockUntil = 0;
    this.attackWasHeld = false;
    this.abilityWasHeld[0] = this.abilityWasHeld[1] = this.abilityWasHeld[2] = false;
    this.progressAt = 0;
    this.bestDist = Number.POSITIVE_INFINITY;
    this.targetId = -1;
    this.sidestepUntil = 0;
  }

  /** The intent for the next simulation step of `w`. */
  decide(w: WorldLike): InputIntent {
    const it = this.intent;
    it.move = this.move;
    this.move.x = this.move.y = 0;
    it.aim = null;
    it.attackHeld = false;
    it.attackPressed = false;
    it.dodgePressed = false;
    it.potionPressed = false;
    it.selectAt = null;
    for (let i = 0; i < 3; i++) {
      it.abilityPressed[i] = false;
      it.abilityHeld[i] = false;
      it.abilityAim[i] = null;
    }
    const p = w.player();
    if (!p || !p.alive || !p.player) {
      this.attackWasHeld = false;
      return it;
    }
    const st = p.player;
    const now = w.time;

    // 1. Roll out of a heavy telegraph that is about to land on us.
    if (st.dodgeCharges > 0 && now >= this.dodgeLockUntil) {
      const tgs = w.telegraphs;
      for (let i = 0; i < tgs.length; i++) {
        const t = tgs[i];
        if (t.team === 'player' || t.danger !== 'heavy') continue;
        const eta = t.start + t.duration - now;
        if (eta < 0 || eta > DODGE_ETA || !insideTelegraph(t, p.pos.x, p.pos.y, p.radius)) continue;
        this.escape(t, p);
        it.dodgePressed = true;
        this.dodgeLockUntil = now + DODGE_LOCK;
        this.release();
        return it;
      }
    }

    // 2. Drink when low.
    const h = p.health;
    if (h && h.hp < h.max * DRINK_AT && potionUsable(p)) it.potionPressed = true;

    // 3. Fight the nearest foe.
    const foe = nearestFoe(w, p);
    if (!foe) {
      this.release();
      return it;
    }
    const dx = foe.pos.x - p.pos.x, dy = foe.pos.y - p.pos.y;
    const d = Math.hypot(dx, dy);
    this.trackProgress(foe.id, d, now);
    if (now < this.sidestepUntil && d > 1e-3) {
      this.move.x = (-dy / d) * this.sidestepSign;
      this.move.y = (dx / d) * this.sidestepSign;
    } else if (d > STOP_AT && d > 1e-3) {
      this.move.x = dx / d;
      this.move.y = dy / d;
    }
    const inReach = d <= ATTACK_REACH + foe.radius;
    it.attackHeld = inReach;
    it.attackPressed = inReach && !this.attackWasHeld;
    this.attackWasHeld = inReach;

    for (let i = 0; i < 3; i++) {
      const def = abilityInSlot(p, i);
      if (!def) continue;
      const reach = Math.max(ATTACK_REACH, def.range) + foe.radius;
      if (def.channel) {
        const hold = d <= reach && (this.abilityWasHeld[i] || slotUsable(p, i));
        it.abilityHeld[i] = hold;
        it.abilityPressed[i] = hold && !this.abilityWasHeld[i];
        this.abilityWasHeld[i] = hold;
      } else if (d <= reach && slotUsable(p, i)) {
        it.abilityPressed[i] = true;
      }
    }
    return it;
  }

  private release(): void {
    this.attackWasHeld = false;
    this.abilityWasHeld[0] = this.abilityWasHeld[1] = this.abilityWasHeld[2] = false;
  }

  private escape(t: Telegraph, p: Entity): void {
    const dx = p.pos.x - t.pos.x, dy = p.pos.y - t.pos.y;
    if (t.shape === 'line' || t.shape === 'cone') {
      const ux = Math.cos(t.dir), uy = Math.sin(t.dir);
      const s = -dx * uy + dy * ux >= 0 ? 1 : -1;
      this.move.x = -uy * s;
      this.move.y = ux * s;
      return;
    }
    const d = Math.hypot(dx, dy);
    this.move.x = d > 1e-3 ? dx / d : Math.cos(p.facing + Math.PI);
    this.move.y = d > 1e-3 ? dy / d : Math.sin(p.facing + Math.PI);
  }

  /** No progress toward the same foe for STUCK_SEC → side-step for SIDESTEP_SEC (alternating sides). */
  private trackProgress(id: number, d: number, now: number): void {
    if (id !== this.targetId || d < this.bestDist - 0.25 || d <= ATTACK_REACH) {
      this.targetId = id;
      this.bestDist = d;
      this.progressAt = now;
      return;
    }
    if (now - this.progressAt > STUCK_SEC && now >= this.sidestepUntil) {
      this.sidestepUntil = now + SIDESTEP_SEC;
      this.sidestepSign = -this.sidestepSign;
      this.progressAt = now + SIDESTEP_SEC;
      this.bestDist = d;
    }
  }
}

/** Nearest living hostile enemy (summons included, the training dummy excluded). */
export function nearestFoe(w: WorldLike, p: Entity): Entity | null {
  let best: Entity | null = null;
  let bd = Number.POSITIVE_INFINITY;
  const ents = w.entities;
  for (let i = 0; i < ents.length; i++) {
    const e = ents[i];
    if (e.kind !== 'enemy' || e.team !== 'enemy' || !e.alive || e.remove) continue;
    const d = (e.pos.x - p.pos.x) ** 2 + (e.pos.y - p.pos.y) ** 2;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
