/**
 * PowerClock: the cooldowns of item powers, per HERO, keyed by item uid (SPEC §3.8; M2_PLAN §4.4). OWNER: the A-lead.
 *
 * Inc 3 W0 delta (lead). FINAL (fully specified by SPEC §3.8): `PowerClock`, `createPowerClock`, the hero's clock
 * (`heroPowerClock`) and the carry export (`exportHeroPowerCooldowns`).
 *
 * Rules (SPEC §3.8 "Cooldowns"): item powers never use `registerProc`'s `icd` (per registration and per world); they set
 * `icd: 0`, check `clock.ready(uid + ':' + name)` in `condition` and `arm` it in the effect. Keyed by item uid, so
 * unequip / re-equip does not reset a cooldown, and `HeroCarry.powerCooldowns` (remaining seconds) carries it across
 * chamber swaps, floor swaps and resume:
 *  - world start: C's `createHero` → `applyCarry` stores the carried map (remaining seconds at the world's start, w.time 0)
 *    in `hero.data[HERO_POWER_COOLDOWNS_KEY]`; the first `heroPowerClock(w, hero)` (the A-lead's `installPowers`, at
 *    world creation) imports it at time 0;
 *  - leaving: C's `heroCarry` takes `exportHeroPowerCooldowns(w, hero)` — the clock's export at `w.time` (remaining > 0
 *    only), or the carried map unchanged when no clock was ever made in this world (no named item: nothing decays, as
 *    before Inc 3).
 * The clock lives in `hero.data[POWER_CLOCK_KEY]` (AGENTS.md: module state in `entity.data['<module>.<key>']`); never
 * created in the lab (no hero, no named item), so lab hashes do not move.
 */
import type { Entity, WorldLike } from '../../types';

/** A hero's power cooldowns (SPEC §3.8; FINAL). Keys are `uid + ':' + name` (`powerKey`). Times are world seconds. */
export interface PowerClock {
  /** True when `key` was never armed or its cooldown has run out at `now`. */
  ready(key: string, now: number): boolean;
  /** Start `key`'s cooldown: ready again at `now + seconds`. */
  arm(key: string, now: number, seconds: number): void;
  /** key → remaining seconds at `now` (only keys still cooling down, > 0). */
  export(now: number): Record<string, number>;
  /** readyAt = now + remaining for each given key (finite, > 0); keys not given keep their state. */
  import(remaining: Record<string, number>, now: number): void;
}

/** `entity.data` key of the carried map (remaining seconds at world start; written by C's `applyCarry`). */
export const HERO_POWER_COOLDOWNS_KEY = 'hero.powerCooldowns';
/** `entity.data` key of the hero's live PowerClock (this module's). */
export const POWER_CLOCK_KEY = 'powers.clock';

/** Tolerance for accumulated floating-point error in world time (as procs.ts). */
const EPS = 1e-6;

/** The clock key of power cooldown `name` of item `uid` (SPEC §3.8: `uid + ':' + name`). */
export const powerKey = (uid: string, name: string): string => `${uid}:${name}`;

/** A fresh clock (nothing cooling down). */
export function createPowerClock(): PowerClock {
  const readyAt = new Map<string, number>();
  let nextSweep = 0;
  // Named-item timers include spawn-specific keys. Retire old encounters in batches, outside the pure ready() path.
  const pruneExpired = (now: number): void => {
    if (readyAt.size < 32 || now < nextSweep) return;
    for (const [key, until] of readyAt) if (until - now <= EPS) readyAt.delete(key);
    nextSweep = now + 1;
  };
  return {
    ready(key, now): boolean {
      const t = readyAt.get(key);
      return t === undefined || now >= t - EPS;
    },
    arm(key, now, seconds): void {
      pruneExpired(now);
      readyAt.set(key, now + (Number.isFinite(seconds) && seconds > 0 ? seconds : 0));
    },
    export(now): Record<string, number> {
      const out: Record<string, number> = {};
      for (const [k, t] of readyAt) if (t - now > EPS) out[k] = t - now;
      return out;
    },
    import(remaining, now): void {
      pruneExpired(now);
      for (const [k, v] of Object.entries(remaining)) if (typeof v === 'number' && Number.isFinite(v) && v > 0) readyAt.set(k, now + v);
    },
  };
}

function carriedMap(hero: Entity): Record<string, number> {
  const out: Record<string, number> = {};
  const raw = hero.data[HERO_POWER_COOLDOWNS_KEY];
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = v;
  }
  return out;
}

/** The hero's clock in this world, created on first use from the carried map (imported at world start, time 0). */
export function heroPowerClock(w: WorldLike, hero: Entity): PowerClock {
  void w;
  const have = hero.data[POWER_CLOCK_KEY] as PowerClock | undefined;
  if (have) return have;
  const clock = createPowerClock();
  clock.import(carriedMap(hero), 0);
  hero.data[POWER_CLOCK_KEY] = clock;
  return clock;
}

/** What `heroCarry` carries out of this world (see the module doc). Never creates a clock. */
export function exportHeroPowerCooldowns(w: WorldLike, hero: Entity): Record<string, number> {
  const clock = hero.data[POWER_CLOCK_KEY] as PowerClock | undefined;
  return clock ? clock.export(w.time) : carriedMap(hero);
}
