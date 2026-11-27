/**
 * Independent time-to-kill model for GAME_BALANCE.md §5 — written from the spec formulas only
 * (docs/M1_COMBAT_SPEC.md "Core formulas", Revenant tables, enemy table). It shares NO code with
 * src/sim, so comparing it with the harness measurement checks the implementation against the
 * design, not against itself.
 *
 * Model: continuous time (no 60 Hz quantisation), the target always in reach (no knockback or
 * lunges), weapon rolls uniform in [min, max], crits Bernoulli, armour A / (A + 10 × raw) capped
 * 0.85 on the post-crit, pre-guard hit, frontal guard −80 % with half poise damage, poise breaks →
 * 1.2 s stagger with the guard down 2 s from the break and poise refilled at the stagger's end,
 * Vulnerable +20 % for 4 s after Earthsplitter, each hit rounded to 0.1. "Cold" = 0 Rage,
 * "hot" = 100 Rage (Wrath +20 % damage, +20 % increased attack speed). Expected values over
 * Monte-Carlo trials with a fixed seed.
 */
import type { PowerTierId } from '../../src/sim/types';

interface TierModel { wMin: number; wMax: number; asInc: number; crit: number; critMulti: number }
const TIERS: Readonly<Record<PowerTierId, TierModel>> = {
  hollow: { wMin: 9, wMax: 15, asInc: 0, crit: 0.05, critMulti: 1.5 },
  // Polish round 2: Risen weapon 28–44 → 20–32, attack speed +25 % → +20 % (spec revision log).
  risen: { wMin: 20, wMax: 32, asInc: 0.2, crit: 0.12, critMulti: 1.8 },
  ascendant: { wMin: 80, wMax: 125, asInc: 0.55, crit: 0.25, critMulti: 2.4 },
};

/** Grave Cleave steps: duration, hit time (normalised), coefficient, stagger. */
const STEPS = [
  { dur: 0.48, hitAt: 0.45, coef: 1.0, stagger: 15 },
  { dur: 0.46, hitAt: 0.42, coef: 1.05, stagger: 15 },
  { dur: 0.72, hitAt: 0.55, coef: 1.8, stagger: 45 },
] as const;
const SPLIT = { dur: 0.6, eruptAt: 0.5, cancelAfter: 0.9, coef: 2.6, stagger: 80, vulnerable: 0.2, vulnDur: 4 };
const GUARD_REDUCTION = 0.8;
const STAGGER_SECONDS = 1.2;
const GUARD_DOWN_SECONDS = 2;

export interface TargetModel { life: number; armor: number; poise: number; frontal: boolean; opener: boolean }

/** Spec targets for the §5 rows (elites: +150 % life; Ironclad +100 % armour and poise). */
export const MODEL_TARGETS = {
  husk: { life: 34, armor: 5, poise: 35, frontal: false, opener: false },
  ash_cultist: { life: 55, armor: 10, poise: 25, frontal: false, opener: false },
  bone_caller: { life: 70, armor: 8, poise: 20, frontal: false, opener: false },
  gorehound: { life: 80, armor: 20, poise: 40, frontal: false, opener: false },
  knight_flanked: { life: 120, armor: 30, poise: 90, frontal: false, opener: false },
  knight_frontal: { life: 120, armor: 30, poise: 90, frontal: true, opener: false },
  knight_split: { life: 120, armor: 30, poise: 90, frontal: true, opener: true },
  elite_husk: { life: 85, armor: 5, poise: 35, frontal: false, opener: false },
  elite_knight_flanked: { life: 300, armor: 60, poise: 180, frontal: false, opener: false },
} as const satisfies Record<string, TargetModel>;

/** mulberry32, local to the model. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    let t = (s = (s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function armorDR(armor: number, raw: number): number {
  return raw > 0 ? Math.min(0.85, armor / (armor + 10 * raw)) : 0.85;
}

/** One trial: [seconds from the first action to the killing hit, hits]. */
function trial(tier: TierModel, tg: TargetModel, hot: boolean, next: () => number): [number, number] {
  const as = 1 + tier.asInc + (hot ? 0.2 : 0);
  const dmgMult = hot ? 1.2 : 1;
  let life = tg.life, poise = tg.poise;
  let staggerEnd = -1, guardDownUntil = -1, vulnUntil = -1;
  let hits = 0;

  const hit = (t: number, coef: number, stagger: number, ignoreGuard: boolean): boolean => {
    if (t >= staggerEnd && staggerEnd >= 0) { poise = tg.poise; staggerEnd = -1; }
    let raw = (tier.wMin + (tier.wMax - tier.wMin) * next()) * coef * dmgMult;
    if (next() < tier.crit) raw *= tier.critMulti;
    const guarded = tg.frontal && !ignoreGuard && t >= guardDownUntil;
    let v = raw * (guarded ? 1 - GUARD_REDUCTION : 1) * (1 - armorDR(tg.armor, raw));
    if (t < vulnUntil) v *= 1 + SPLIT.vulnerable;
    v = Math.round(v * 10) / 10;
    life -= v;
    hits++;
    if (life <= 0) return true;
    if (staggerEnd < 0) {
      poise -= stagger * (guarded ? 0.5 : 1);
      if (poise <= 0) { staggerEnd = t + STAGGER_SECONDS; guardDownUntil = t + GUARD_DOWN_SECONDS; }
    }
    return false;
  };

  let t = 0;
  if (tg.opener) {
    const at = SPLIT.dur * SPLIT.eruptAt;
    if (hit(at, SPLIT.coef, SPLIT.stagger, true)) return [at, hits];
    vulnUntil = at + SPLIT.vulnDur;
    t = SPLIT.dur * SPLIT.cancelAfter;
  }
  for (let k = 0; k < 400; k++) {
    const s = STEPS[k % 3];
    const d = s.dur / as;
    const at = t + s.hitAt * d;
    if (hit(at, s.coef, s.stagger, false)) return [at, hits];
    t += d;
  }
  return [Infinity, hits];
}

export interface ModelTtk { seconds: number; hits: number }

/** Expected TTK and hits for a target at a tier (Monte Carlo, `n` trials, fixed seed). */
export function modelTtk(tier: PowerTierId, target: TargetModel, hot: boolean, n = 20000, seed = 1): ModelTtk {
  const next = rng(seed);
  let ts = 0, hs = 0;
  for (let i = 0; i < n; i++) {
    const [s, h] = trial(TIERS[tier], target, hot, next);
    ts += s; hs += h;
  }
  return { seconds: ts / n, hits: hs / n };
}

/** Raw sustained DPS of held Grave Cleave against armour 0 (expected value, closed form). */
export function modelDps(tier: PowerTierId, hot: boolean): number {
  const t = TIERS[tier];
  const as = 1 + t.asInc + (hot ? 0.2 : 0);
  const w = (t.wMin + t.wMax) / 2;
  const coef = STEPS.reduce((a, s) => a + s.coef, 0);
  const cycle = STEPS.reduce((a, s) => a + s.dur, 0) / as;
  return (w * coef * (hot ? 1.2 : 1) * (1 + t.crit * (t.critMulti - 1))) / cycle;
}
