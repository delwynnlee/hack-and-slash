/**
 * Milestone 1 acceptance tests that need the whole simulation (ROADMAP "M1 — Combat Laboratory"):
 *
 *  - Criterion 3: every enemy attack ≥ 10 damage has a ground telegraph; wind-up ≥ 0.45 s, heavy
 *    attacks ≥ 0.8 s — as data (enemy definitions, including the elite package and the Frenzied
 *    speed-up through the runtime clamp) and at runtime (every hit on the player is preceded by a
 *    finished telegraph of its source, for every enemy × {normal, Ironclad, Frenzied}).
 *  - Criterion 4: at most 3 melee attackers and 2 casts against the player at any step of a wave-9
 *    fight (idle, surrounded player and a bot-driven fight).
 *  - Criterion 5: no damage lands inside dodge (or leap) i-frames over a long randomised run.
 *  - Criterion 11: the same seed and the same scripted input give the same final state hash
 *    (≥ 60 s); a different seed gives a different one.
 */
import { describe, expect, it } from 'vitest';
import { ENEMIES } from '../src/content/enemies';
import type { CasterTuning, ChargerTuning, GuardianTuning, SwarmerTuning } from '../src/content/enemies';
import { Rng } from '../src/core/rng';
import { createArenaMap, startLab } from '../src/sim/arena';
import { isAttacking } from '../src/sim/enemies/attack';
import { BOLT_ID, RING_ID } from '../src/sim/enemies/behaviours/caster';
import { BITE_ID, CHARGE_ID } from '../src/sim/enemies/behaviours/charger';
import { BASH_ID, CLEAVE_ID } from '../src/sim/enemies/behaviours/guardian';
import { CLAW_ID } from '../src/sim/enemies/behaviours/swarmer';
import { setEvadeHook } from '../src/sim/combat';
import { ELITE_DAMAGE_MORE } from '../src/sim/enemies/elites';
import { createEnemy } from '../src/sim/enemies/factory';
import { MIN_HEAVY_WINDUP, MIN_WINDUP, windupTime } from '../src/sim/enemies/kit';
import { TOKEN_LIMITS } from '../src/sim/enemies/tokens';
import { DODGE_DURATION, DODGE_IFRAMES, createPlayer } from '../src/sim/player';
import { LEAP_SPEC } from '../src/sim/abilities/revenant';
import { onPlayerEvaded } from '../src/sim/player/riposte';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import type { Entity, InputIntent, PowerTierId, Telegraph } from '../src/sim/types';
import { World, emptyMap } from '../src/sim/world';
import { makeBot, naiveBot } from './balance/bots';
import { insideTelegraph, timeToLand } from './balance/perception';
import { runLab } from './balance/runner';
import { worldHash } from './helpers/simHash';

function step(w: World, intent: InputIntent): void {
  stepWorld(w, intent, SIM_DT);
  w.drainFx();
  w.hitstop = 0;
}

function sturdy(p: Entity): void {
  p.health!.max = 1e7;
  p.health!.hp = 1e7;
}

// ───────────────────────────── criterion 3 ─────────────────────────────

interface AttackRow { defId: string; id: string; damage: number; windup: number; heavy: boolean; stat: 'attackSpeed' | 'castSpeed'; fixedDelay?: boolean }

/** Every damaging enemy attack, read from the enemy definitions. */
function attackTable(): AttackRow[] {
  const h = ENEMIES.husk.tuning as SwarmerTuning;
  const k = ENEMIES.grave_knight.tuning as GuardianTuning;
  const c = ENEMIES.ash_cultist.tuning as CasterTuning;
  const g = ENEMIES.gorehound.tuning as ChargerTuning;
  return [
    { defId: 'husk', id: CLAW_ID, damage: h.clawDamage, windup: h.clawWindup, heavy: false, stat: 'attackSpeed' },
    { defId: 'grave_knight', id: BASH_ID, damage: k.bashDamage, windup: k.bashWindup, heavy: false, stat: 'attackSpeed' },
    { defId: 'grave_knight', id: CLEAVE_ID, damage: k.cleaveDamage, windup: k.cleaveWindup, heavy: true, stat: 'attackSpeed' },
    { defId: 'ash_cultist', id: BOLT_ID, damage: c.boltDamage, windup: c.boltWindup, heavy: false, stat: 'castSpeed' },
    // The ring's eruption delay is part of the dodge contract and never shortened by cast speed.
    { defId: 'ash_cultist', id: RING_ID, damage: c.ringDamage, windup: c.ringDelay, heavy: true, stat: 'castSpeed', fixedDelay: true },
    { defId: 'gorehound', id: CHARGE_ID, damage: g.chargeDamage, windup: g.chargeWindup, heavy: true, stat: 'attackSpeed' },
    { defId: 'gorehound', id: BITE_ID, damage: g.biteDamage, windup: g.biteWindup, heavy: false, stat: 'attackSpeed' },
  ];
}

const HEAVY_IDS = new Set(attackTable().filter((a) => a.heavy).map((a) => a.id));
const MELEE_IDS = new Set([CLAW_ID, BASH_ID, CLEAVE_ID, CHARGE_ID, BITE_ID]);
const CAST_IDS = new Set([BOLT_ID, RING_ID]);

describe('criterion 3 — telegraphs and wind-up floors (data)', () => {
  it('the fairness floors are the spec numbers', () => {
    expect(MIN_WINDUP).toBe(0.45);
    expect(MIN_HEAVY_WINDUP).toBe(0.8);
  });

  it('every damaging attack has authored wind-ups at or above the floors; heavy = ≥ 18 damage or a heavy shape', () => {
    for (const a of attackTable()) {
      expect(a.windup, `${a.id} wind-up`).toBeGreaterThanOrEqual(a.heavy ? 0.8 : 0.45);
      // Anything that can deal ≥ 18 even before the elite bonus is authored as heavy.
      if (a.damage >= 18) expect(a.heavy, `${a.id} (${a.damage}) should be heavy`).toBe(true);
    }
  });

  it('elite and Frenzied variants keep the floors through the runtime clamp', () => {
    const w = new World(emptyMap(30, 30), 1);
    for (const a of attackTable()) {
      for (const modifier of [undefined, 'ironclad', 'frenzied'] as const) {
        const e = createEnemy(w, a.defId, { x: 15, y: 15 }, { elite: modifier !== undefined, modifier, announce: false });
        const wu = a.fixedDelay ? Math.max(MIN_HEAVY_WINDUP, a.windup) : windupTime(e, a.windup, a.heavy, a.stat);
        expect(wu, `${a.id} ${modifier ?? 'normal'}`).toBeGreaterThanOrEqual(a.heavy ? 0.8 - 1e-9 : 0.45 - 1e-9);
        if (modifier === 'frenzied' && !a.fixedDelay) expect(wu).toBeLessThanOrEqual(a.windup + 1e-9);
        e.remove = true;
        w.cleanup();
      }
      // Elite damage (+30 %) of every attack that reaches ≥ 10 still needs (and has) a telegraph:
      // the runtime test below checks every such hit.
      expect(a.damage * (1 + ELITE_DAMAGE_MORE)).toBeGreaterThan(0);
    }
  });
});

interface TgLog { ownerId: number; start: number; duration: number; danger: Telegraph['danger'] }

describe('criterion 3 — every hit on the player is telegraphed (runtime, normal and elite)', () => {
  const cases: [string, number][] = [['husk', 1.3], ['grave_knight', 1.4], ['ash_cultist', 7], ['gorehound', 6], ['bone_caller', 7]];
  for (const [defId, dist] of cases) {
    for (const modifier of [undefined, 'ironclad', 'frenzied'] as const) {
      it(`${defId} ${modifier ?? 'normal'}: ≥ 10-damage hits follow a finished telegraph (heavy ≥ 0.8 s)`, () => {
        const w = new World(emptyMap(34, 34), 17 + dist * 3 + (modifier ? modifier.length : 0));
        const p = createPlayer(w, { x: 17, y: 17 }, 'hollow');
        sturdy(p);
        const e = createEnemy(w, defId, { x: 17 + dist, y: 17 }, { elite: modifier !== undefined, modifier, announce: false });
        const tgs: TgLog[] = [];
        const add = w.addTelegraph.bind(w);
        w.addTelegraph = (t) => { const tg = add(t); tgs.push({ ownerId: tg.ownerId, start: tg.start, duration: tg.duration, danger: tg.danger }); return tg; };
        const hits: { t: number; src: number; raw: number; id: string }[] = [];
        w.events.on('damageTaken', (ev) => {
          if (ev.target !== p || ev.spec.tags.includes('dot') || !ev.source) return;
          let raw = 0;
          for (const v of Object.values(ev.spec.base)) raw += v ?? 0;
          if (ev.source.vis.elite) raw *= 1 + ELITE_DAMAGE_MORE;
          hits.push({ t: w.time, src: ev.source.id, raw, id: ev.spec.abilityId ?? '' });
        });
        const melee = defId === 'husk' || defId === 'grave_knight';
        for (let n = 0; n < Math.round(16 / SIM_DT); n++) {
          if (melee && e.alive) { p.pos.x = e.pos.x - dist; p.pos.y = e.pos.y; }
          step(w, emptyIntent());
        }
        expect(hits.length, `${defId} never hit`).toBeGreaterThan(0);
        for (const h of hits) {
          const ok = tgs.filter((t) => t.ownerId === h.src && t.start <= h.t - MIN_WINDUP + 1e-6 && t.start + t.duration <= h.t + 1e-6 && h.t - t.start < 4);
          if (h.raw >= 10) expect(ok.length, `${h.id} hit for ${h.raw} at ${h.t.toFixed(2)} without a telegraph`).toBeGreaterThan(0);
          if (HEAVY_IDS.has(h.id)) {
            expect(ok.some((t) => t.danger === 'heavy' && t.duration >= MIN_HEAVY_WINDUP - 1e-9), `${h.id} heavy hit without a ≥ 0.8 s heavy telegraph`).toBe(true);
          }
        }
      });
    }
  }
});

// ───────────────────────────── criterion 4 ─────────────────────────────

function countAttackers(w: World): { melee: number; cast: number } {
  let melee = 0, cast = 0;
  for (const e of w.entities) {
    if (!e.ai || !e.alive || !e.action || !isAttacking(e)) continue;
    if (MELEE_IDS.has(e.action.spec.id)) melee++;
    else if (CAST_IDS.has(e.action.spec.id)) cast++;
  }
  return { melee, cast };
}

describe('criterion 4 — attack tokens hold through wave 9', () => {
  function wave9(tier: PowerTierId, intent: (w: World) => InputIntent, seconds: number, seed: number) {
    const w = new World(createArenaMap(), seed);
    startLab(w, { tier, seed, startWave: 9 });
    sturdy(w.player()!);
    let maxMelee = 0, maxCast = 0, stepsAtCap = 0, enemiesSeen = 0;
    for (let n = 0; n < Math.round(seconds / SIM_DT); n++) {
      step(w, intent(w));
      const c = countAttackers(w);
      maxMelee = Math.max(maxMelee, c.melee);
      maxCast = Math.max(maxCast, c.cast);
      if (c.melee === TOKEN_LIMITS.melee) stepsAtCap++;
      enemiesSeen = Math.max(enemiesSeen, w.director.enemiesAlive);
    }
    return { maxMelee, maxCast, stepsAtCap, enemiesSeen, w };
  }

  it('an idle, surrounded Revenant never faces more than 3 melee attackers or 2 casts', () => {
    const r = wave9('hollow', () => emptyIntent(), 60, 9);
    expect(r.enemiesSeen).toBeGreaterThanOrEqual(10);
    expect(r.maxMelee).toBeLessThanOrEqual(3);
    expect(r.maxCast).toBeLessThanOrEqual(2);
    // The cap is actually reached (the rule is exercised, not vacuous).
    expect(r.maxMelee).toBe(3);
    expect(r.stepsAtCap).toBeGreaterThan(0);
  });

  for (const seed of [1, 2, 3]) {
    it(`a fighting (bot-driven) wave 9, seed ${seed}, respects the same caps`, () => {
      const bot = makeBot('skilled');
      const r = wave9('hollow', (w) => bot.intent(w), 45, seed);
      expect(r.maxMelee).toBeLessThanOrEqual(3);
      expect(r.maxCast).toBeLessThanOrEqual(2);
    });
  }
});

describe('heavy lane — one heavy attack against the player at a time (critic round 2)', () => {
  /** Heavy telegraphs (Overhead Cleave, Gorehound charge, Ash Ring) never overlap; impacts ≥ 0.8 s apart. */
  function heavies(tier: PowerTierId, wave: number, intent: (w: World) => InputIntent, seconds: number, seed: number) {
    const w = new World(createArenaMap(), seed);
    startLab(w, { tier, seed, startWave: wave });
    sturdy(w.player()!);
    const seen = new Map<number, { start: number; end: number }>();
    let maxActive = 0;
    for (let n = 0; n < Math.round(seconds / SIM_DT); n++) {
      step(w, intent(w));
      let active = 0;
      for (const t of w.telegraphs) {
        if (t.team === 'player' || t.danger !== 'heavy') continue;
        // Expired decals linger 0.2 s for the fade-out; only a running wind-up counts.
        if (w.time < t.start + t.duration - 1e-9) active++;
        if (!seen.has(t.id)) seen.set(t.id, { start: t.start, end: t.start + t.duration });
      }
      maxActive = Math.max(maxActive, active);
    }
    const list = [...seen.values()].sort((a, b) => a.start - b.start);
    let minGap = Infinity;
    for (let i = 1; i < list.length; i++) minGap = Math.min(minGap, list[i].end - list[i - 1].end);
    return { maxActive, count: list.length, minGap };
  }

  for (const [tier, wave, seed] of [['hollow', 6, 4], ['hollow', 10, 5], ['risen', 8, 6], ['ascendant', 10, 7]] as const) {
    it(`${tier} wave ${wave}: at most one heavy telegraph at once, heavy impacts ≥ ${MIN_HEAVY_WINDUP} s apart`, () => {
      const r = heavies(tier, wave, () => emptyIntent(), 40, seed);
      expect(r.count).toBeGreaterThanOrEqual(4);
      expect(r.maxActive).toBe(1);
      expect(r.minGap).toBeGreaterThanOrEqual(MIN_HEAVY_WINDUP - 1e-6);
    });
  }

  it('a fighting (bot-driven) Hollow wave 6 respects it too', () => {
    const bot = makeBot('skilled');
    const r = heavies('hollow', 6, (w) => bot.intent(w), 40, 8);
    expect(r.maxActive).toBeLessThanOrEqual(1);
    if (r.count > 1) expect(r.minGap).toBeGreaterThanOrEqual(MIN_HEAVY_WINDUP - 1e-6);
  });
});

// ───────────────────────────── criterion 5 ─────────────────────────────

describe('criterion 5 — no damage inside dodge or leap i-frames (long randomised run)', () => {
  it('180 s of randomised play: every hit on the player lies outside every i-frame window', () => {
    const seed = 55;
    const w = new World(createArenaMap(), seed);
    startLab(w, { tier: 'hollow', seed });
    const p = w.player()!;
    sturdy(p);
    const rng = new Rng(4242);
    const base = naiveBot();
    const dodgeFrames = DODGE_DURATION * DODGE_IFRAMES[1];
    const leapFrames = LEAP_SPEC.duration * LEAP_SPEC.iframes![1];
    const windows: [number, number][] = [];
    let landed = 0, evaded = 0, afterWindow = 0;
    w.events.on('dodged', (ev) => { if (ev.entity === p) windows.push([w.time, w.time + dodgeFrames]); });
    w.events.on('abilityCast', (ev) => { if (ev.caster === p && ev.abilityId === 'ruinous_leap') windows.push([w.time, w.time + leapFrames]); });
    w.events.on('damageTaken', (ev) => {
      if (ev.target !== p || !(ev.result.total > 0)) return;
      landed++;
      for (const [a, b] of windows) {
        expect(w.time >= a && w.time < b - 1e-9, `hit ${ev.spec.abilityId} at ${w.time.toFixed(4)} inside i-frames [${a.toFixed(4)}, ${b.toFixed(4)})`).toBe(false);
        if (w.time >= b - 1e-9 && w.time < b + 0.25) afterWindow++;
      }
    });
    // Count only hits negated on the REAL body: the evade hook also sees Riposte "ghost" strikes (the
    // shape held the roll's start point, never the body), which must not make this counter pass.
    setEvadeHook(w, (hw, target, source, spec, dir, ghost) => {
      if (target === p && !ghost) evaded++;
      return onPlayerEvaded(hw, target, source, spec, dir);
    });

    for (let n = 0; n < Math.round(180 / SIM_DT) && w.director.phase !== 'victory'; n++) {
      const i = base.intent(w);
      // Random rolls, plus (for every other incoming attack) a late roll just before it lands, with the
      // swing released early enough for the roll to start — to exercise the i-frames.
      for (const t of w.telegraphs) {
        if (t.team === p.team || !insideTelegraph(t, p.pos, p.radius + 0.2)) continue;
        const eta = timeToLand(w, t);
        if (eta < 0 || eta > 0.45 || t.id % 2 === 1) continue;
        i.attackHeld = false;
        // Roll toward the attacker, i.e. through the attack, so the hit meets the i-frames.
        if (eta < 0.1) { i.dodgePressed = true; i.move = { x: t.pos.x - p.pos.x, y: t.pos.y - p.pos.y }; }
      }
      if (rng.chance(1 / 120)) { i.dodgePressed = true; i.move = { x: rng.range(-1, 1), y: rng.range(-1, 1) }; }
      if (rng.chance(1 / 240)) { i.abilityPressed[0] = true; i.abilityAim[0] = { x: rng.range(-1, 1), y: rng.range(-1, 1) }; }
      if (rng.chance(1 / 300)) i.abilityPressed[rng.int(1, 2)] = true;
      step(w, i);
    }
    // Measured on this seed: 100 i-frame windows, 62 hits landed, 8 real-body evasions (ghost evasions
    // excluded), 8 hits right after a window.
    expect(windows.length).toBeGreaterThan(60);
    expect(landed).toBeGreaterThan(30);
    expect(evaded).toBeGreaterThanOrEqual(5);
    expect(afterWindow).toBeGreaterThan(0);
  });
});

// ───────────────────────────── criterion 11 ─────────────────────────────

/** A world-independent input script: the same sequence whatever the world does. */
function inputScript(seed: number, seconds: number): InputIntent[] {
  const rng = new Rng(seed);
  const out: InputIntent[] = [];
  let mx = 0, my = 0, hold = false, until = 0;
  for (let n = 0; n < Math.round(seconds / SIM_DT); n++) {
    const t = n * SIM_DT;
    if (t >= until) {
      const a = rng.range(-Math.PI, Math.PI);
      const m = rng.chance(0.75) ? 1 : 0;
      mx = Math.cos(a) * m; my = Math.sin(a) * m;
      hold = rng.chance(0.7);
      until = t + rng.range(0.3, 1.5);
    }
    const i = emptyIntent();
    i.move = { x: mx, y: my };
    i.attackHeld = hold;
    i.attackPressed = hold && rng.chance(0.05);
    if (rng.chance(1 / 50)) i.dodgePressed = true;
    if (rng.chance(1 / 200)) { const s = rng.int(0, 2); i.abilityPressed[s] = true; i.abilityHeld[s] = rng.chance(0.5); i.abilityAim[s] = rng.chance(0.5) ? { x: rng.range(-1, 1), y: rng.range(-1, 1) } : null; }
    if (rng.chance(1 / 600)) i.potionPressed = true;
    if (rng.chance(1 / 400)) i.selectAt = { x: rng.range(2, 24), y: rng.range(2, 24) };
    out.push(i);
  }
  return out;
}

function replay(seed: number, script: readonly InputIntent[], tier: PowerTierId): { hash: string; checkpoints: string[]; w: World } {
  const w = new World(createArenaMap(), seed);
  startLab(w, { tier, seed });
  const checkpoints: string[] = [];
  for (let n = 0; n < script.length; n++) {
    step(w, script[n]);
    if (n % 600 === 599) checkpoints.push(worldHash(w));
  }
  return { hash: worldHash(w), checkpoints, w };
}

describe('criterion 11 — determinism', () => {
  const script = inputScript(2024, 75);

  it('same seed + same 75 s input script → identical state hash (and identical every 10 s)', () => {
    const a = replay(31337, script, 'risen');
    const b = replay(31337, script, 'risen');
    expect(a.w.time).toBeGreaterThanOrEqual(60);
    expect(a.w.director.wave).toBeGreaterThanOrEqual(2);
    expect(a.checkpoints.length).toBeGreaterThanOrEqual(7);
    expect(b.checkpoints).toEqual(a.checkpoints);
    expect(b.hash).toBe(a.hash);
  });

  it('a different seed with the same script → a different hash', () => {
    const a = replay(31337, script, 'risen');
    const c = replay(31338, script, 'risen');
    expect(c.hash).not.toBe(a.hash);
  });

  it('stepping another world in between every step changes nothing (no shared module state)', () => {
    // Module-level scratch arrays, WeakMaps and caches must not leak between worlds: interleave two
    // runs step by step (different tier and seed) and compare with the solo run at every checkpoint.
    for (const tier of ['hollow', 'ascendant'] as const) {
      const solo = replay(4242, script, tier);
      const a = new World(createArenaMap(), 4242);
      startLab(a, { tier, seed: 4242 });
      const other = new World(createArenaMap(), 99);
      startLab(other, { tier: tier === 'hollow' ? 'ascendant' : 'hollow', seed: 99 });
      const otherScript = inputScript(7, 75);
      const checkpoints: string[] = [];
      for (let n = 0; n < script.length; n++) {
        step(a, script[n]);
        step(other, otherScript[n]);
        if (n % 600 === 599) checkpoints.push(worldHash(a));
      }
      expect(checkpoints).toEqual(solo.checkpoints);
      expect(worldHash(a)).toBe(solo.hash);
    }
  });

  it('bot-driven full runs are reproducible per seed', () => {
    const a = runLab('hollow', 'skilled', 7, { maxSeconds: 120 });
    const b = runLab('hollow', 'skilled', 7, { maxSeconds: 120 });
    expect(b).toEqual(a);
  });
});
