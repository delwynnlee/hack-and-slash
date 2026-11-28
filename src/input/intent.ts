/**
 * Intent assembly (pure, unit-tested in tests/input-intent.test.ts).
 *
 * Device handlers record EDGES (attack/ability/dodge/potion presses, target taps, M2 loot pickups) into an
 * IntentAccumulator as they happen — possibly several times between two frames. `composeIntent`
 * merges them with the CONTINUOUS state (movement, aim, held buttons) into one InputIntent and clears
 * the edges, so every edge is reported by exactly one sample().
 *
 * Each composed intent is a fresh object: the simulation may keep references (e.g. a buffered press
 * retains its aim vector), so reusing one would alias across frames. That costs a handful of tiny
 * allocations per rendered frame and nothing per pointer event.
 */
import type { Vec2 } from '../core/math';
import type { InputIntent } from '../sim/types';
import type { AimKind } from './types';

export class IntentAccumulator {
  private attack = false;
  private readonly ability: [boolean, boolean, boolean] = [false, false, false];
  private readonly abilityAim: [Vec2 | null, Vec2 | null, Vec2 | null] = [null, null, null];
  private dodge = false;
  private potion = false;
  private select: Vec2 | null = null;
  /** M2 (SPEC §4.10): a loot label tap / tap-through (ground id; the latest wins) and keyboard G / gamepad pickup. */
  private pickupGid: number | null = null;
  private nearest = false;

  pressAttack(): void { this.attack = true; }

  /** Record an ability press. The aim of the LATEST press before the next sample wins. */
  pressAbility(slot: number, aim: Vec2 | null): void {
    if (slot < 0 || slot > 2) return;
    this.ability[slot] = true;
    this.abilityAim[slot] = aim ? { x: aim.x, y: aim.y } : null;
  }

  pressDodge(): void { this.dodge = true; }
  pressPotion(): void { this.potion = true; }

  /** Record an explicit target selection (world point). The latest one wins. */
  selectAt(p: Vec2): void { this.select = { x: p.x, y: p.y }; }

  /** M2: pick up ground item `gid` (a label tap or a tap-through; the sim validates it). The latest wins. */
  pickup(gid: number): void { if (Number.isInteger(gid) && gid >= 0) this.pickupGid = gid; }

  /** M2: pick up the nearest visible item within 2.5 u (keyboard G, gamepad). */
  pickupNearest(): void { this.nearest = true; }

  get hasPending(): boolean {
    return this.attack || this.dodge || this.potion || this.select !== null || this.ability[0] || this.ability[1] || this.ability[2]
      || this.pickupGid !== null || this.nearest;
  }

  /** Drop all pending edges (menus opened, focus lost). */
  clear(): void {
    this.attack = false;
    this.dodge = false;
    this.potion = false;
    this.select = null;
    this.pickupGid = null;
    this.nearest = false;
    for (let i = 0; i < 3; i++) { this.ability[i] = false; this.abilityAim[i] = null; }
  }

  /** Move pending edges into `intent` and clear them. */
  drainInto(intent: InputIntent): void {
    intent.attackPressed = this.attack;
    intent.dodgePressed = this.dodge;
    intent.potionPressed = this.potion;
    intent.selectAt = this.select;
    intent.pickupId = this.pickupGid;
    intent.pickupNearest = this.nearest;
    for (let i = 0; i < 3; i++) {
      intent.abilityPressed[i] = this.ability[i];
      intent.abilityAim[i] = this.ability[i] ? this.abilityAim[i] : null;
    }
    this.clear();
  }
}

/** Continuous (level) input gathered from every device for one sample. */
export interface ContinuousInput {
  /** World-space movement sum of all devices (clamped to length 1 by composeIntent). */
  moveX: number;
  moveY: number;
  /** World-space unit aim direction, or null. */
  aim: Vec2 | null;
  attackHeld: boolean;
  abilityHeld: readonly [boolean, boolean, boolean];
  /** Aim kind of each slot; holds are reported only for non-aimed (channel) slots. */
  slotAim: readonly [AimKind, AimKind, AimKind];
}

/** Clamp (x, y) to length ≤ max, writing into `out`. */
export function clampLength(x: number, y: number, max: number, out: Vec2): Vec2 {
  const l = Math.hypot(x, y);
  if (l > max && l > 0) { out.x = (x / l) * max; out.y = (y / l) * max; } else { out.x = x; out.y = y; }
  return out;
}

/** Build one InputIntent from continuous state plus the pending edges (which are consumed). */
export function composeIntent(acc: IntentAccumulator, c: ContinuousInput): InputIntent {
  const intent: InputIntent = {
    move: clampLength(c.moveX, c.moveY, 1, { x: 0, y: 0 }),
    aim: c.aim ? { x: c.aim.x, y: c.aim.y } : null,
    attackHeld: c.attackHeld,
    attackPressed: false,
    abilityPressed: [false, false, false],
    abilityHeld: [
      c.abilityHeld[0] && c.slotAim[0] === 'none',
      c.abilityHeld[1] && c.slotAim[1] === 'none',
      c.abilityHeld[2] && c.slotAim[2] === 'none',
    ],
    abilityAim: [null, null, null],
    dodgePressed: false,
    potionPressed: false,
    selectAt: null,
    // M2 pickup edges (SPEC §4.10): label tap / tap-through / keyboard G / gamepad, set by drainInto.
    pickupId: null,
    pickupNearest: false,
  };
  acc.drainInto(intent);
  return intent;
}
