import { describe, expect, it } from 'vitest';
import { updateActions } from '../src/sim/actions';
import {
  EARTHSPLITTER, GRAVE_CLEAVE, REAPING_GALE, REVENANT_ABILITIES, REVENANT_DEFAULT_LOADOUT, RUINOUS_LEAP,
  activeFissureCount, galeTickInterval,
} from '../src/sim/abilities/revenant';
import { LAST_COMBAT_KEY, dealDamage, updateVitals } from '../src/sim/combat';
import { updatePhysics } from '../src/sim/physics';
import { createPlayer, updatePlayer } from '../src/sim/player';
import { updateProjectiles } from '../src/sim/projectiles';
import { hasStatus, updateStatuses } from '../src/sim/status';
import { emptyIntent } from '../src/sim/types';
import type { Entity, FxEvent, GameEvents, InputIntent, PowerTierId } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { DT, fxOfType, makeWorld, sfxIds, solidRect, spawnFighter, spec } from './helpers/combatHarness';

// ───────────────────────────── harness ─────────────────────────────

/** One full sim step without AI/director (same order as stepWorld). */
function step(w: World, intent: InputIntent = emptyIntent()): void {
  for (const e of w.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; }
  updatePlayer(w, intent, DT);
  updateActions(w, DT);
  updateProjectiles(w, DT);
  updatePhysics(w, DT);
  updateStatuses(w, DT);
  updateVitals(w, DT);
  w.time += DT;
  w.cleanup();
  w.rebuildSpatial();
}

function run(w: World, seconds: number, intent: InputIntent | (() => InputIntent) = emptyIntent): FxEvent[] {
  const fx: FxEvent[] = [];
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    step(w, typeof intent === 'function' ? intent() : intent);
    fx.push(...w.drainFx());
  }
  return fx;
}

function input(over: Partial<InputIntent> = {}): InputIntent {
  return { ...emptyIntent(), ...over };
}
const press = (slot: number, aim: { x: number; y: number } | null = null, held = false): InputIntent => {
  const i = emptyIntent();
  i.abilityPressed[slot] = true;
  i.abilityAim[slot] = aim;
  i.abilityHeld[slot] = held;
  return i;
};
const hold = (slot: number): InputIntent => {
  const i = emptyIntent();
  i.abilityHeld[slot] = true;
  return i;
};

function setup(tier: PowerTierId = 'hollow', size = 32): { w: World; p: Entity } {
  const w = makeWorld(size, size, 7);
  const p = createPlayer(w, { x: size / 2, y: size / 2 }, tier);
  p.facing = 0;
  p.stats!.setBase('critChance', 0);
  w.drainFx();
  return { w, p };
}

/** A husk-like target with plenty of life/poise unless overridden. */
function enemy(w: World, x: number, y: number, o: Parameters<typeof spawnFighter>[1] = {}): Entity {
  const e = spawnFighter(w, { pos: { x, y }, life: 1000, poise: 1000, ...o });
  w.rebuildSpatial();
  return e;
}

function record<K extends keyof GameEvents>(w: World, type: K): GameEvents[K][] {
  const out: GameEvents[K][] = [];
  w.events.on(type, (ev) => out.push(ev));
  return out;
}

const lost = (e: Entity): number => e.health!.max - e.health!.hp;

/** Set Rage and mark the player as in combat so out-of-combat decay does not interfere. */
function setRage(w: World, p: Entity, v: number): void {
  p.resource!.current = v;
  p.data[LAST_COMBAT_KEY] = w.time;
}

// ───────────────────────────── catalogue ─────────────────────────────

describe('catalogue', () => {
  it('exposes the four abilities with the agreed icon ids, slots, aims and numbers', () => {
    expect(REVENANT_DEFAULT_LOADOUT).toEqual(['grave_cleave', 'ruinous_leap', 'reaping_gale', 'earthsplitter']);
    for (const id of REVENANT_DEFAULT_LOADOUT) {
      const def = REVENANT_ABILITIES[id];
      expect(def.id).toBe(id);
      expect(def.icon).toBe(id);
      expect(def.classId).toBe('revenant');
      expect(def.description).toMatch(/\d/);
    }
    const [cleave, leap, gale, earth] = REVENANT_DEFAULT_LOADOUT.map((id) => REVENANT_ABILITIES[id]);
    expect(cleave.slot).toBe('primary');
    expect([leap.aim, leap.range, leap.cooldown, leap.cost]).toEqual(['location', 7, 7, 0]);
    expect([gale.aim, gale.cooldown, gale.cost, gale.costKind, gale.channel]).toEqual(['none', 0.5, 15, 'rage', true]);
    expect([earth.aim, earth.range, earth.cooldown, earth.cost, earth.costKind]).toEqual(['direction', 8, 9, 35, 'rage']);
    expect(cleave.description).toContain('180%');
    expect(leap.description).toContain('220%');
    expect(gale.description).toContain('18 Rage per second');
    expect(earth.description).toContain('260%');
  });
});

// ───────────────────────────── Grave Cleave ─────────────────────────────

describe('Grave Cleave: combo', () => {
  it('a press starts Rising Sweep at once; holding chains Return Sweep and Sundering Slam, then wraps', () => {
    const { w, p } = setup();
    const ids: string[] = [];
    const starts = record(w, 'attackStarted');
    step(w, input({ attackPressed: true, attackHeld: true }));
    expect(p.action?.spec.id).toBe('revenant.cleave.1');
    expect(p.vis.anim).toBe('attack1');
    expect(p.action!.duration).toBeCloseTo(0.48, 9);
    expect(p.player!.comboStep).toBe(1);
    let last = '';
    for (let i = 0; i < 160; i++) {
      step(w, input({ attackHeld: true }));
      const id = p.action?.spec.id ?? '';
      if (id && id !== last) ids.push(id);
      last = id;
    }
    expect(ids.slice(0, 4)).toEqual(['revenant.cleave.1', 'revenant.cleave.2', 'revenant.cleave.3', 'revenant.cleave.1']);
    expect(starts.length).toBeGreaterThanOrEqual(4);
    expect(starts[2].tags).toContain('slam');
    expect(starts[0].tags).toEqual(['attack', 'melee', 'basic']);
  });

  it('full held cycle takes 1.66 s at attack speed 1 (swing durations 0.48 / 0.46 / 0.72)', () => {
    const { w, p } = setup();
    step(w, input({ attackPressed: true, attackHeld: true }));
    const startTimes: number[] = [w.time - DT];
    let last = p.action!;
    for (let i = 0; i < 220 && startTimes.length < 4; i++) {
      step(w, input({ attackHeld: true }));
      if (p.action && p.action !== last) { startTimes.push(w.time - DT); last = p.action; }
    }
    expect(startTimes[3] - startTimes[0]).toBeGreaterThan(1.66 - 0.001);
    expect(startTimes[3] - startTimes[0]).toBeLessThan(1.66 + 3 * DT + 1e-6);
  });

  it('the combo resets 0.6 s after a swing ends, and continues when attacking within 0.6 s', () => {
    const { w, p } = setup();
    step(w, input({ attackPressed: true }));
    run(w, 0.48);
    expect(p.action).toBeNull();
    run(w, 0.4);
    expect(p.player!.comboStep).toBe(1);
    step(w, input({ attackPressed: true }));
    expect(p.action?.spec.id).toBe('revenant.cleave.2');
    run(w, 0.46);
    run(w, 0.62);
    expect(p.player!.comboStep).toBe(0);
    step(w, input({ attackPressed: true }));
    expect(p.action?.spec.id).toBe('revenant.cleave.1');
  });

  it('buffers a press from 50 % of the swing and fires it exactly when the swing ends; earlier presses are dropped', () => {
    const { w, p } = setup();
    step(w, input({ attackPressed: true }));
    run(w, 0.1);
    step(w, input({ attackPressed: true })); // ~23 % — dropped
    expect(p.player!.buffered).toBeNull();
    run(w, 0.48);
    expect(p.action).toBeNull();

    step(w, input({ attackPressed: true })); // swing 2
    const first = p.action!;
    run(w, 0.3); // ~67 % of 0.46 s
    step(w, input({ attackPressed: true }));
    expect(p.player!.buffered?.kind).toBe('attack');
    let started = -1;
    for (let i = 0; i < 30 && started < 0; i++) {
      step(w);
      if (p.action && p.action !== first) started = i;
    }
    expect(p.action?.spec.id).toBe('revenant.cleave.3');
    expect(p.player!.buffered).toBeNull();
  });

  it('a swing interrupted before it connects loses the combo', () => {
    const { w, p } = setup();
    step(w, input({ attackPressed: true }));
    run(w, 0.46);
    step(w, input({ attackPressed: true }));
    expect(p.player!.comboStep).toBe(2);
    run(w, 0.05);
    dealDamage(w, null, p, spec({ base: { physical: 1 }, stagger: 999 }));
    expect(p.player!.comboStep).toBe(0);
  });
});

describe('Grave Cleave: hits', () => {
  it('Rising Sweep hits the 2.3 u / 75° cone for weapon (9–15) × 1.0 and misses enemies behind', () => {
    const { w, p } = setup();
    const front = enemy(w, 17.8, 16.4);
    const back = enemy(w, 14.6, 16);
    const fx = run(w, 0.5, () => (w.time === 0 ? input({ attackPressed: true }) : input()));
    expect(lost(front)).toBeGreaterThanOrEqual(9 - 1e-6);
    expect(lost(front)).toBeLessThanOrEqual(15 + 1e-6);
    expect(lost(back)).toBe(0);
    const swing = fxOfType(fx, 'swing')[0];
    expect(swing.style).toBe('sweep');
    expect(swing.radius).toBeCloseTo(2.3, 9);
    expect(swing.halfAngle).toBeCloseTo((75 * Math.PI) / 180, 9);
    expect(sfxIds(fx)).toContain('swing_light');
  });

  it('auto-faces the target and lunges toward it when it is 2.0–3.5 u away', () => {
    const { w, p } = setup();
    p.facing = Math.PI; // facing away
    const t = enemy(w, 16, 19); // 3 u south
    run(w, 0.4, () => (w.time === 0 ? input({ attackPressed: true }) : input()));
    expect(Math.abs(p.facing - Math.PI / 2)).toBeLessThan(0.05);
    // Lunge = min(1.5, 3.0 − 1.3) = 1.5 u straight at the target.
    expect(p.pos.y - 16).toBeCloseTo(1.5, 2);
    expect(p.pos.x).toBeCloseTo(16, 2);
    expect(lost(t)).toBeGreaterThan(0);
  });

  it('no lunge for targets closer than 2.0 u or farther than 3.5 u', () => {
    for (const dist of [1.5, 4.2]) {
      const { w, p } = setup();
      enemy(w, 16 + dist, 16);
      run(w, 0.45, () => (w.time === 0 ? input({ attackPressed: true }) : input()));
      expect(p.pos.x).toBeCloseTo(16, 2);
    }
  });

  it('Sundering Slam: circle r 2.0 centred 1.2 ahead, ×1.8, 45 stagger, knockback, 70 ms hit-stop, shake 0.35', () => {
    const { w, p } = setup();
    const t = enemy(w, 17.9, 16, { poise: 40 }); // 1.9 ahead: no lunge, centre stays 1.2 ahead
    const behind = enemy(w, 14.5, 16);
    p.player!.comboStep = 2;
    const fx = run(w, 0.5, () => (w.time === 0 ? input({ attackPressed: true }) : input()));
    expect(p.action?.spec.id).toBe('revenant.cleave.3');
    expect(lost(t)).toBeGreaterThanOrEqual(9 * 1.8 - 1e-6);
    expect(lost(t)).toBeLessThanOrEqual(15 * 1.8 + 1e-6);
    expect(t.poise!.staggeredUntil).toBeGreaterThan(w.time);
    expect(w.hitstop).toBeCloseTo(0.07, 9);
    expect(fxOfType(fx, 'shake')[0].intensity).toBeCloseTo(0.35, 9);
    const impact = fxOfType(fx, 'impact').find((f) => f.style === 'slam')!;
    expect(impact.pos.x).toBeCloseTo(17.2, 6);
    expect(impact.radius).toBeCloseTo(2, 9);
    expect(lost(behind)).toBe(0);
    expect(t.pos.x).toBeGreaterThan(17.9);
    expect(fxOfType(fx, 'swing')[0].style).toBe('overhead');
    expect(sfxIds(fx)).toEqual(expect.arrayContaining(['swing_heavy', 'slam']));
  });

  it('dodge cancels a swing only after the hit marker + 0.05', () => {
    const { w, p } = setup();
    step(w, input({ attackPressed: true }));
    run(w, 0.1);
    step(w, input({ dodgePressed: true }));
    expect(p.action?.spec.id).toBe('revenant.cleave.1');
    expect(p.player!.buffered?.kind).toBe('dodge');
    // Buffered (0.2 s) and executed once the window (0.50 × 0.48 = 0.24 s) opens.
    run(w, 0.08);
    expect(p.action?.spec.id).toBe('revenant.cleave.1');
    run(w, 0.07);
    expect(p.action?.spec.id).toBe('revenant.dodge');
    expect(p.player!.buffered).toBeNull();
  });
});

// ───────────────────────────── Ruinous Leap ─────────────────────────────

describe('Ruinous Leap', () => {
  it('lands at the explicit aim point with i-frames in flight and a z arc', () => {
    const { w, p } = setup();
    step(w, press(0, { x: 0.5, y: 0 })); // 0.5 × range 7 = 3.5 u east
    expect(p.action?.spec.id).toBe('revenant.leap');
    expect(p.player!.slots[0]!.cooldown).toBeCloseTo(7, 9);
    run(w, 0.2);
    expect(p.z).toBeGreaterThan(1);
    expect(w.time).toBeLessThan(p.invulnerableUntil);
    const r = dealDamage(w, null, p, spec({ base: { physical: 50 } }))!;
    expect(r.evaded).toBe(true);
    run(w, 0.3);
    expect(p.z).toBe(0);
    expect(p.pos.x).toBeCloseTo(19.5, 2);
    expect(p.pos.y).toBeCloseTo(16, 2);
  });

  it('clamps explicit aim to range 7 and the landing short of walls', () => {
    const { w, p } = setup();
    solidRect(w, 20, 0, 31, 31); // wall from x = 20
    step(w, press(0, { x: 1, y: 0 }));
    run(w, 0.7);
    expect(p.pos.x).toBeLessThanOrEqual(20 - p.radius + 1e-3);
    expect(p.pos.x).toBeGreaterThan(19);
    const w2 = setup();
    step(w2.w, press(0, { x: 1, y: 0 }));
    run(w2.w, 0.7);
    expect(w2.p.pos.x).toBeCloseTo(16 + 7, 2);
  });

  it('tap: onto the target stopping 0.8 u short, else 5 u forward', () => {
    const { w, p } = setup();
    const t = enemy(w, 21, 16);
    step(w, press(0));
    run(w, 0.7);
    expect(t.pos.x - p.pos.x).toBeGreaterThan(0.7);
    expect(p.pos.x).toBeGreaterThan(19.5);
    const w2 = setup();
    w2.p.facing = Math.PI / 2;
    step(w2.w, press(0));
    run(w2.w, 0.7);
    expect(w2.p.pos.y).toBeCloseTo(21, 2);
  });

  it('landing hits r 2.6 for ×2.2, stagger, outward knockback, 80 ms hit-stop, +20 Rage and leap fx', () => {
    const { w, p } = setup();
    const a = enemy(w, 21.5, 16, { poise: 50 });
    const b = enemy(w, 19.5, 17.5);
    const fx = run(w, 0.7, () => (w.time === 0 ? press(0, { x: 4 / 7, y: 0 }) : input()));
    for (const t of [a, b]) {
      expect(lost(t)).toBeGreaterThanOrEqual(9 * 2.2 - 1e-6);
      expect(lost(t)).toBeLessThanOrEqual(15 * 2.2 * 1.1 + 1e-6); // allow Wrath gained mid-landing
    }
    expect(a.poise!.staggeredUntil).toBeGreaterThan(0);
    expect(a.pos.x).toBeGreaterThan(21.5);
    // 6 + 2 per-swing Rage for two targets, plus the 20 Rage leap bonus.
    expect(p.resource!.current).toBeCloseTo(28, 6);
    expect(fxOfType(fx, 'impact').some((f) => f.style === 'leap' && Math.abs(f.radius - RUINOUS_LEAP.radius) < 1e-9)).toBe(true);
    expect(fxOfType(fx, 'trail').map((f) => [f.style, f.on])).toEqual([['leap', true], ['leap', false]]);
    expect(sfxIds(fx)).toEqual(expect.arrayContaining(['leap_launch', 'leap_land']));
    expect(fxOfType(fx, 'shake').some((f) => Math.abs(f.intensity - 0.5) < 1e-9)).toBe(true);
  });

  it('no bonus Rage when the landing hits nothing', () => {
    const { w, p } = setup();
    run(w, 0.7, () => (w.time === 0 ? press(0) : input()));
    expect(p.resource!.current).toBe(0);
  });

  it('cooldown is reduced by cooldownRecovery (Risen: 7 / 1.15)', () => {
    const { w, p } = setup('risen');
    step(w, press(0));
    expect(p.player!.slots[0]!.cooldown).toBeCloseTo(7 / 1.15, 9);
    expect(p.player!.slots[0]!.cooldownMax).toBeCloseTo(7 / 1.15, 9);
  });

  it('a press during cooldown does nothing; cooldownCompleted fires when ready', () => {
    const { w, p } = setup();
    const done = record(w, 'cooldownCompleted');
    step(w, press(0));
    run(w, 1);
    step(w, press(0));
    expect(p.action).toBeNull();
    run(w, 6.1);
    expect(done.map((d) => d.abilityId)).toEqual(['ruinous_leap']);
    expect(p.player!.slots[0]!.cooldown).toBe(0);
  });
});

// ───────────────────────────── Reaping Gale ─────────────────────────────

describe('Reaping Gale', () => {
  it('needs 15 Rage and spends it on activation', () => {
    const { w, p } = setup();
    setRage(w, p, 10);
    step(w, press(1));
    expect(p.action).toBeNull();
    setRage(w, p, 40);
    const spent = record(w, 'resourceSpent');
    step(w, press(1));
    expect(p.action?.spec.id).toBe('revenant.gale');
    expect(p.action?.spec.superArmor).toBe(true);
    expect(p.resource!.current).toBeCloseTo(25, 9);
    expect(spent[0].amount).toBe(15);
  });

  it('tap: a single 0.45 s spin hitting r 2.4 once for ×1.2', () => {
    const { w, p } = setup();
    setRage(w, p, 40);
    const t = enemy(w, 17.8, 16);
    const behind = enemy(w, 14.2, 16);
    const fx = run(w, 0.6, () => (w.time === 0 ? press(1) : input()));
    expect(p.action).toBeNull();
    for (const e of [t, behind]) {
      expect(lost(e)).toBeGreaterThanOrEqual(9 * 1.2 - 1e-6);
      expect(lost(e)).toBeLessThanOrEqual(15 * 1.2 * 1.1 + 1e-6); // Wrath from 25–37 Rage
    }
    expect(fxOfType(fx, 'swing').filter((s) => s.style === 'spin')).toHaveLength(1);
  });

  it('hold: channels ticks every 0.25 s for ×0.55 while draining 18 Rage/s, ends on release', () => {
    const { w, p } = setup();
    setRage(w, p, 100);
    p.player!.slots[1]!.cooldown = 0;
    const dummy = spawnFighter(w, { kind: 'dummy', pos: { x: 17.5, y: 16 }, life: 100000, poise: 100000 });
    w.rebuildSpatial();
    const hits = record(w, 'hitLanded');
    step(w, press(1, null, true));
    run(w, 1.6, () => hold(1));
    expect(p.action?.spec.id).toBe('revenant.gale');
    const galeHits = hits.filter((h) => h.target === dummy);
    // Ticks from the decision point (0.225 s): 0.225, 0.475, … ≈ 6 within 1.6 s.
    expect(galeHits.length).toBeGreaterThanOrEqual(5);
    expect(galeHits.length).toBeLessThanOrEqual(7);
    for (const h of galeHits) expect(h.spec.tags).toContain('channel');
    // Drain 18/s for ~1.4 s of channel, minus at most 12 Rage per 1 s window regained from hits.
    const rage = p.resource!.current;
    expect(rage).toBeLessThan(100 - 15 - 18 * 1.35 + 2 * 12);
    expect(rage).toBeGreaterThan(100 - 15 - 18 * 1.45);
    run(w, 0.2); // released
    expect(p.action).toBeNull();
  });

  it('channel ends when Rage runs out', () => {
    const { w, p } = setup();
    setRage(w, p, 20); // 15 cost + 5 → ~0.28 s of channel
    step(w, press(1, null, true));
    run(w, 0.9, () => hold(1));
    expect(p.resource!.current).toBe(0);
    expect(p.action).toBeNull();
  });

  it('tick interval scales with attack speed', () => {
    const { p } = setup();
    expect(galeTickInterval(p)).toBeCloseTo(REAPING_GALE.tickInterval, 9);
    p.stats!.addModifier({ stat: 'attackSpeed', kind: 'increased', value: 1, source: 'test' });
    expect(galeTickInterval(p)).toBeCloseTo(REAPING_GALE.tickInterval / 2, 9);
  });

  it('super armour: stagger and knockback do not interrupt the spin', () => {
    const { w, p } = setup();
    setRage(w, p, 100);
    step(w, press(1, null, true));
    run(w, 0.3, () => hold(1));
    dealDamage(w, null, p, spec({ base: { physical: 1 }, stagger: 500, knockback: 20 }), { x: 1, y: 0 });
    expect(p.action?.spec.id).toBe('revenant.gale');
    expect(p.push).toEqual({ x: 0, y: 0 });
  });

  it('hits can apply Bleed (3 s, 20 % of the hit per second)', () => {
    const { w, p } = setup();
    setRage(w, p, 40);
    w.rng.next = () => 0; // every roll succeeds (weapon rolls hit the minimum)
    const t = enemy(w, 17.5, 16);
    const hits = record(w, 'hitLanded');
    run(w, 0.3, () => (w.time === 0 ? press(1) : input()));
    expect(hasStatus(t, 'bleed')).toBe(true);
    const bleed = t.statuses.find((s) => s.id === 'bleed')!;
    expect(bleed.duration).toBe(3);
    expect(bleed.magnitude).toBeCloseTo(hits[0].result.total * 0.2, 9);
  });

  it('channel Rage gain is capped at 12 per 1 s window across ticks (cannot self-sustain)', () => {
    const { w, p } = setup();
    setRage(w, p, 100);
    for (let i = 0; i < 6; i++) spawnFighter(w, { kind: 'dummy', pos: { x: 16 + Math.cos(i) * 1.5, y: 16 + Math.sin(i) * 1.5 }, life: 1e6, poise: 1e6 });
    w.rebuildSpatial();
    const gained = record(w, 'resourceGained');
    step(w, press(1, null, true));
    run(w, 2.2, () => hold(1));
    const total = gained.reduce((s, g) => s + g.amount, 0);
    expect(total).toBeLessThanOrEqual(12 * 3 + 1e-6);
    expect(total).toBeGreaterThanOrEqual(12 * 2 - 1e-6);
  });
});

// ───────────────────────────── Earthsplitter ─────────────────────────────

describe('Earthsplitter', () => {
  it('costs 35 Rage, 9 s cooldown, and erupts 4 sequential fissure segments along the aim', () => {
    const { w, p } = setup();
    setRage(w, p, 50);
    step(w, press(2, { x: 0, y: 1 }));
    expect(p.action?.spec.id).toBe('revenant.earthsplitter');
    expect(p.resource!.current).toBeCloseTo(15, 9);
    expect(p.player!.slots[2]!.cooldown).toBeCloseTo(9, 9);
    expect(p.facing).toBeCloseTo(Math.PI / 2, 9);
    const times: number[] = [];
    const segs: Extract<FxEvent, { type: 'impact' }>[] = [];
    for (let i = 0; i < 60; i++) {
      step(w);
      for (const f of fxOfType(w.drainFx(), 'impact')) if (f.style === 'fissure') { segs.push(f); times.push(w.time); }
    }
    expect(segs).toHaveLength(4);
    expect(times[0]).toBeCloseTo(0.3 + DT, 1);
    expect(times[3] - times[0]).toBeGreaterThan(0.2);
    expect(times[3] - times[0]).toBeLessThan(0.3);
    for (let k = 0; k < 4; k++) {
      expect(segs[k].dir).toBeCloseTo(Math.PI / 2, 9);
      expect(segs[k].length).toBeCloseTo(2, 9);
      expect(segs[k].pos.y).toBeCloseTo(16 + 2 * k, 6);
    }
    expect(activeFissureCount(p)).toBe(0);
  });

  it('ignores frontal guards, applies Vulnerable and knocks targets sideways', () => {
    const { w, p } = setup();
    setRage(w, p, 100);
    const guard = { halfAngle: (70 * Math.PI) / 180, reduction: 0.8, active: true };
    const knight = enemy(w, 16.5, 21, { facing: -Math.PI / 2, guard }); // faces the player, slightly right of the line
    const fx = run(w, 0.7, () => (w.time === 0 ? press(2, { x: 0, y: 1 }) : input()));
    const dmg = lost(knight);
    expect(dmg).toBeGreaterThanOrEqual(9 * 2.6 - 1e-6);
    expect(dmg).toBeLessThanOrEqual(15 * 2.6 * 1.2 + 1e-6);
    expect(hasStatus(knight, 'vulnerable')).toBe(true);
    expect(knight.statuses.find((s) => s.id === 'vulnerable')!.remaining).toBeGreaterThan(3.5);
    expect(knight.pos.x).toBeGreaterThan(16.6); // on the +x side of the line → pushed further +x
    expect(w.hitstop).toBeGreaterThan(0);
    expect(sfxIds(fx)).toEqual(expect.arrayContaining(['slam', 'fissure']));
    // The same guarded hit from a cleave would be reduced by 80 %.
    const w2 = setup();
    const k2 = enemy(w2.w, 17.5, 16, { facing: Math.PI, guard: { ...guard } });
    run(w2.w, 0.4, () => (w2.w.time === 0 ? input({ attackPressed: true }) : input()));
    expect(lost(k2)).toBeLessThan(15 * 0.2 + 1e-6);
  });

  it('hits each enemy once per cast and stops at walls', () => {
    const { w, p } = setup();
    setRage(w, p, 100);
    solidRect(w, 0, 20, 31, 31); // wall from y = 20
    const t = enemy(w, 16, 18);
    const beyond = enemy(w, 16, 19.4);
    const hits = record(w, 'hitLanded');
    const fx = run(w, 0.7, () => (w.time === 0 ? press(2, { x: 0, y: 1 }) : input()));
    expect(hits.filter((h) => h.target === t)).toHaveLength(1);
    const segs = fxOfType(fx, 'impact').filter((f) => f.style === 'fissure');
    const end = segs[3].pos.y + (segs[3].length ?? 0);
    expect(end).toBeLessThanOrEqual(20 + 1e-6);
    expect(beyond.alive).toBe(true);
  });

  it('the fissure completes even if the slam is interrupted after it erupts', () => {
    const { w, p } = setup();
    setRage(w, p, 100);
    step(w, press(2, { x: 1, y: 0 }));
    run(w, 0.32);
    expect(activeFissureCount(p)).toBe(1);
    dealDamage(w, null, p, spec({ base: { physical: 1 }, stagger: 999 }));
    expect(p.action?.spec.id).toBe('combat.stagger');
    const fx = run(w, 0.3);
    expect(fxOfType(fx, 'impact').filter((f) => f.style === 'fissure').length).toBe(3);
    // Erupted before the interrupt: the cost stays spent.
    expect(p.resource!.current).toBeLessThan(100 - 35 + 1);
  });

  it('a slam interrupted before the eruption refunds its 35 Rage (the cooldown keeps running)', () => {
    const { w, p } = setup();
    setRage(w, p, 50);
    step(w, press(2, { x: 1, y: 0 }));
    expect(p.resource!.current).toBeCloseTo(15, 9);
    run(w, 0.1);
    dealDamage(w, null, p, spec({ base: { physical: 1 }, stagger: 999 }));
    expect(p.action?.spec.id).toBe('combat.stagger');
    expect(activeFissureCount(p)).toBe(0);
    expect(p.resource!.current).toBeGreaterThanOrEqual(50 - 1e-6);
    expect(p.player!.slots[2]!.cooldown).toBeGreaterThan(8);
    const fx = run(w, 0.6);
    expect(fxOfType(fx, 'impact').filter((f) => f.style === 'fissure')).toHaveLength(0);
  });
});

describe('swing fx', () => {
  it('Rising Sweep sweeps right → left of the character (sweepDir -1), Return Sweep back (+1), slam has none', () => {
    const { w } = setup();
    const fx = run(w, 1.8, () => input({ attackHeld: true }));
    const swings = fxOfType(fx, 'swing').filter((f) => f.style === 'sweep' || f.style === 'overhead');
    expect(swings.length).toBeGreaterThanOrEqual(3);
    expect(swings[0]).toMatchObject({ style: 'sweep', sweepDir: -1 });
    expect(swings[1]).toMatchObject({ style: 'sweep', sweepDir: 1 });
    expect(swings[2].style).toBe('overhead');
    expect(swings[2].sweepDir).toBeUndefined();
  });

  it('Reaping Gale spins with increasing angle (sweepDir +1)', () => {
    const { w, p } = setup();
    setRage(w, p, 50);
    const fx = run(w, 0.5, () => (w.time === 0 ? press(1) : input()));
    const spins = fxOfType(fx, 'swing').filter((f) => f.style === 'spin');
    expect(spins.length).toBeGreaterThan(0);
    for (const s of spins) expect(s.sweepDir).toBe(1);
  });

  it('damage numbers carry the entity they belong to', () => {
    const { w, p } = setup();
    const t = enemy(w, 17.5, 16);
    const fx = run(w, 0.6, () => input({ attackHeld: true }));
    const texts = fxOfType(fx, 'text');
    expect(texts.length).toBeGreaterThan(0);
    for (const x of texts) expect(x.entityId).toBe(t.id);
    void p;
  });
});

describe('tuning tables match the spec', () => {
  it('Grave Cleave / Leap / Gale / Earthsplitter numbers', () => {
    expect(GRAVE_CLEAVE.steps.map((s) => [s.duration, s.hitAt, s.coefficient, s.stagger, s.knockback])).toEqual([
      [0.48, 0.45, 1.0, 15, 3], [0.46, 0.42, 1.05, 15, 3], [0.72, 0.55, 1.8, 45, 7],
    ]);
    expect([RUINOUS_LEAP.duration, RUINOUS_LEAP.landAt, RUINOUS_LEAP.arcHeight, RUINOUS_LEAP.radius, RUINOUS_LEAP.coefficient]).toEqual([0.7, 0.65, 1.8, 2.6, 2.2]);
    expect([REAPING_GALE.tickInterval, REAPING_GALE.radius, REAPING_GALE.coefficient, REAPING_GALE.drainPerSecond, REAPING_GALE.tapCoefficient]).toEqual([0.25, 2.4, 0.55, 18, 1.2]);
    expect([EARTHSPLITTER.length, EARTHSPLITTER.halfWidth, EARTHSPLITTER.segments, EARTHSPLITTER.spread, EARTHSPLITTER.coefficient, EARTHSPLITTER.stagger]).toEqual([8, 0.9, 4, 0.3, 2.6, 80]);
  });
});
