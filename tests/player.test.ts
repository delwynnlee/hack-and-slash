import { describe, expect, it } from 'vitest';
import { updateActions } from '../src/sim/actions';
import { LAST_COMBAT_KEY, dealDamage, killEntity, updateVitals } from '../src/sim/combat';
import { computeHit } from '../src/sim/damage';
import { updatePhysics } from '../src/sim/physics';
import {
  POWER_TIERS, WRATH_SOURCE, createPlayer, potionHealAmount, potionUsable, setPowerTier, slotUsable, subscribeRevenantEvents, tierSource, updatePlayer,
} from '../src/sim/player';
import { updateProjectiles } from '../src/sim/projectiles';
import { Stats } from '../src/sim/stats';
import { updateStatuses } from '../src/sim/status';
import { emptyIntent } from '../src/sim/types';
import type { Entity, FxEvent, GameEvents, InputIntent, PowerTierId } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { DT, fxOfType, makeWorld, sfxIds, solidRect, spawnFighter, spec } from './helpers/combatHarness';

// ───────────────────────────── harness ─────────────────────────────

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

function setup(tier: PowerTierId = 'hollow'): { w: World; p: Entity } {
  const w = makeWorld(32, 32, 3);
  const p = createPlayer(w, { x: 16, y: 16 }, tier);
  p.facing = 0;
  p.stats!.setBase('critChance', 0);
  w.drainFx();
  return { w, p };
}

function record<K extends keyof GameEvents>(w: World, type: K): GameEvents[K][] {
  const out: GameEvents[K][] = [];
  w.events.on(type, (ev) => out.push(ev));
  return out;
}

function setRage(w: World, p: Entity, v: number): void {
  p.resource!.current = v;
  p.data[LAST_COMBAT_KEY] = w.time;
}

/** One Rising Sweep against the given targets (all must be inside the frontal cone). */
function swingOnce(w: World): void {
  run(w, 0.3, () => (w.time === 0 ? input({ attackPressed: true }) : input()));
}

// ───────────────────────────── creation & tiers ─────────────────────────────

describe('createPlayer', () => {
  it('builds and spawns the Hollow Revenant with the spec base stats', () => {
    const w = makeWorld();
    const p = createPlayer(w, { x: 4, y: 5 }, 'hollow');
    expect(w.player()).toBe(p);
    expect(w.entities.filter((e) => e === p)).toHaveLength(1);
    expect(p.kind).toBe('player');
    expect(p.team).toBe('player');
    expect(p.pos).toEqual({ x: 4, y: 5 });
    const s = p.stats!;
    expect([s.get('maxLife'), s.get('lifeRegen'), s.get('armor'), s.get('maxPoise'), s.get('maxResource')]).toEqual([120, 1, 20, 60, 100]);
    expect([s.get('weaponMin'), s.get('weaponMax'), s.get('attackSpeed'), s.get('critChance'), s.get('critMulti')]).toEqual([9, 15, 1, 0.05, 1.5]);
    expect([s.get('moveSpeed'), s.get('dodgeCharges'), s.get('dodgeRecharge'), s.get('rageOnHit')]).toEqual([5, 2, 1.6, 6]);
    expect(p.health).toMatchObject({ hp: 120, max: 120, barrier: 0 });
    expect(p.poise).toMatchObject({ current: 60, max: 60 });
    expect(p.resource).toMatchObject({ kind: 'rage', current: 0, max: 100 });
    expect(p.vis.rig).toBe('revenant');
    expect(p.vis.equipment).toEqual({ weapon: 'rusted_greatsword', chest: 'rags' });
    const st = p.player!;
    expect(st.level).toBe(1);
    expect(st.powerTier).toBe('hollow');
    expect(st.primaryId).toBe('grave_cleave');
    expect(st.slots.map((x) => x?.abilityId)).toEqual(['ruinous_leap', 'reaping_gale', 'earthsplitter']);
    expect(st.slots.map((x) => x?.cooldownMax)).toEqual([7, 0.5, 9]);
    expect([st.dodgeCharges, st.dodgeMax, st.potionCharges, st.potionMax, st.potionFill]).toEqual([2, 2, 3, 3, 0]);
  });

  it('defines the three laboratory tiers', () => {
    expect(POWER_TIERS.map((t) => [t.id, t.level])).toEqual([['hollow', 1], ['risen', 15], ['ascendant', 40]]);
    for (const t of POWER_TIERS) expect(t.name.length * t.blurb.length).toBeGreaterThan(0);
  });

  it('applies the Risen stat package as tier modifiers with matching gear', () => {
    const w = makeWorld();
    const p = createPlayer(w, { x: 4, y: 4 }, 'risen');
    const s = p.stats!;
    // Polish round 2 Risen row (docs/M1_COMBAT_SPEC.md revision log).
    expect([s.get('weaponMin'), s.get('weaponMax'), s.get('maxLife'), s.get('armor')]).toEqual([20, 32, 160, 30]);
    expect(s.get('attackSpeed')).toBeCloseTo(1.2, 9);
    expect(s.get('critChance')).toBeCloseTo(0.12, 9);
    expect(s.get('critMulti')).toBeCloseTo(1.8, 9);
    expect(s.get('cooldownRecovery')).toBeCloseTo(0.15, 9);
    expect(s.get('areaOfEffect')).toBeCloseTo(0.15, 9);
    expect(s.get('rageOnHit')).toBe(8);
    expect(s.get('lifeOnHit')).toBe(5);
    expect(s.breakdown('attackSpeed').increased).toBeCloseTo(0.2, 9);
    expect(p.health!.max).toBe(160);
    expect(p.player!.level).toBe(15);
    expect(p.vis.equipment).toEqual({ weapon: 'risen_greatsword', helm: 'risen_helm', chest: 'risen_plate' });
  });

  it('applies the Ascendant stat package with matching gear', () => {
    const w = makeWorld();
    const p = createPlayer(w, { x: 4, y: 4 }, 'ascendant');
    const s = p.stats!;
    expect([s.get('weaponMin'), s.get('weaponMax'), s.get('maxLife'), s.get('armor'), s.get('lifeOnHit')]).toEqual([80, 125, 1300, 700, 6]);
    expect(s.get('attackSpeed')).toBeCloseTo(1.55, 9);
    expect(s.get('critChance')).toBeCloseTo(0.25, 9);
    expect(s.get('critMulti')).toBeCloseTo(2.4, 9);
    expect(s.get('cooldownRecovery')).toBeCloseTo(0.35, 9);
    expect(s.get('areaOfEffect')).toBeCloseTo(0.4, 9);
    expect(s.get('moveSpeed')).toBeCloseTo(5.6, 9);
    expect(p.player!.slots[0]!.cooldownMax).toBeCloseTo(7 / 1.35, 9);
    expect(p.vis.equipment).toEqual({ weapon: 'ascendant_greatsword', helm: 'ascendant_crown', chest: 'ascendant_plate', aura: 'ascendant' });
  });

  it('setPowerTier swaps the package, gear and level in place, keeping the life fraction', () => {
    const { p } = setup();
    p.health!.hp = 60;
    setPowerTier(p, 'ascendant');
    expect(p.health!.max).toBe(1300);
    expect(p.health!.hp).toBeCloseTo(650, 9);
    expect(p.player!.level).toBe(40);
    expect(p.vis.equipment.aura).toBe('ascendant');
    expect(p.player!.slots[2]!.cooldownMax).toBeCloseTo(9 / 1.35, 9);
    setPowerTier(p, 'hollow');
    expect(p.stats!.get('maxLife')).toBe(120);
    expect(p.stats!.breakdown('maxLife').flat).toBe(0);
    expect(tierSource('risen')).toBe('tier:risen');
  });
});

// ───────────────────────────── movement ─────────────────────────────

describe('movement and facing', () => {
  it('velocity = move × moveSpeed; facing turns toward movement at ~18 rad/s; run/idle anims', () => {
    const { w, p } = setup();
    step(w, input({ move: { x: 0, y: 1 } }));
    expect(p.vel).toEqual({ x: 0, y: 5 });
    expect(p.facing).toBeCloseTo(18 * DT, 9);
    expect(p.vis.anim).toBe('run');
    run(w, 0.2, input({ move: { x: 0, y: 1 } }));
    expect(p.facing).toBeCloseTo(Math.PI / 2, 9);
    expect(p.pos.y).toBeGreaterThan(16.9);
    step(w);
    expect(p.vel).toEqual({ x: 0, y: 0 });
    expect(p.vis.anim).toBe('idle');
  });

  it('a swing without a target follows the free (mouse) aim at the swing turn rate until it connects', () => {
    const { w, p } = setup();
    step(w, input({ attackPressed: true, aim: { x: 1, y: 0 } }));
    expect(p.facing).toBe(0);
    step(w, input({ aim: { x: 0, y: 1 } }));
    expect(p.facing).toBeCloseTo(14 * DT, 9);
    run(w, 0.15, input({ aim: { x: 0, y: 1 } }));
    expect(p.facing).toBeCloseTo(Math.PI / 2, 9); // 90° at 14 rad/s ≈ 0.11 s, before the hit at 0.216 s
  });

  it('moves at moveMult 0.25 while swinging', () => {
    const { w, p } = setup();
    step(w, input({ attackPressed: true, move: { x: 0, y: 1 } }));
    const y0 = p.pos.y;
    step(w, input({ move: { x: 0, y: 1 } }));
    expect(p.pos.y - y0).toBeCloseTo(5 * 0.25 * DT, 6);
  });
});

// ───────────────────────────── Rage & Wrath ─────────────────────────────

describe('Rage', () => {
  it('+6 for one target, +2 per extra target, capped at 12 per swing', () => {
    for (const [count, expected] of [[1, 6], [3, 10], [5, 12]] as const) {
      const { w, p } = setup();
      for (let i = 0; i < count; i++) spawnFighter(w, { pos: { x: 17.6, y: 15.2 + i * 0.4 }, life: 1000, poise: 1000, solid: false });
      w.rebuildSpatial();
      swingOnce(w);
      expect(p.resource!.current).toBeCloseTo(expected, 9);
    }
  });

  it('Risen rageOnHit 8 → 8 per single-target swing', () => {
    const { w, p } = setup('risen');
    spawnFighter(w, { pos: { x: 17.5, y: 16 }, life: 1000, poise: 1000 });
    w.rebuildSpatial();
    swingOnce(w);
    expect(p.resource!.current).toBeCloseTo(8, 9);
  });

  it('plays the rage_full cue when Rage reaches its maximum', () => {
    const { w, p } = setup();
    setRage(w, p, 95);
    spawnFighter(w, { pos: { x: 17.5, y: 16 }, life: 1000, poise: 1000 });
    w.rebuildSpatial();
    const fx: FxEvent[] = [];
    step(w, input({ attackPressed: true }));
    fx.push(...w.drainFx(), ...run(w, 0.3));
    expect(p.resource!.current).toBe(100);
    expect(sfxIds(fx)).toContain('rage_full');
  });

  it('+1 per 2 % of max life lost', () => {
    const { w, p } = setup();
    p.stats!.setBase('armor', 0);
    dealDamage(w, null, p, spec({ base: { physical: 12 } }));
    expect(p.resource!.current).toBeCloseTo(5, 9);
  });

  it('proc hits (procDepth > 0) and hits by others grant no Rage; repeated subscription never doubles gains', () => {
    const { w, p } = setup();
    const t = spawnFighter(w, { pos: { x: 17.5, y: 16 }, life: 1000 });
    dealDamage(w, p, t, spec({ procDepth: 1 }));
    expect(p.resource!.current).toBe(0);
    const other = spawnFighter(w, { pos: { x: 10, y: 10 }, team: 'player', kind: 'summon' });
    dealDamage(w, other, t, spec());
    expect(p.resource!.current).toBe(0);
    subscribeRevenantEvents(w);
    subscribeRevenantEvents(w);
    dealDamage(w, p, t, spec());
    expect(p.resource!.current).toBe(6);
  });

  it('decays 8/s after 3 s without dealing or taking damage; combat resets the timer', () => {
    const { w, p } = setup();
    setRage(w, p, 100);
    run(w, 2.9);
    expect(p.resource!.current).toBe(100);
    run(w, 1.1);
    expect(p.resource!.current).toBeLessThan(100);
    expect(p.resource!.current).toBeGreaterThan(100 - 8 * 1.05);
    const t = spawnFighter(w, { pos: { x: 17.5, y: 16 }, life: 1000 });
    w.rebuildSpatial();
    dealDamage(w, p, t, spec({ base: { physical: 1 } }));
    const after = p.resource!.current;
    run(w, 2.5);
    expect(p.resource!.current).toBe(after);
  });
});

describe('Wrath', () => {
  it('each full 10 Rage adds +2 % attack speed as a "wrath" increased modifier, max +20 %', () => {
    const { w, p } = setup();
    setRage(w, p, 55);
    step(w);
    const bd = p.stats!.breakdown('attackSpeed');
    expect(bd.increased).toBeCloseTo(0.1, 9);
    expect(p.stats!.get('attackSpeed')).toBeCloseTo(1.1, 9);
    setRage(w, p, 100);
    step(w);
    expect(p.stats!.get('attackSpeed')).toBeCloseTo(1.2, 9);
    setRage(w, p, 0);
    step(w);
    expect(p.stats!.get('attackSpeed')).toBe(1);
    expect(p.stats!.breakdown('attackSpeed').increased).toBe(0);
  });

  it('stacks additively with the tier attack speed (Ascendant hot: 1 + 0.55 + 0.2)', () => {
    const { w, p } = setup('ascendant');
    setRage(w, p, 100);
    step(w);
    expect(p.stats!.get('attackSpeed')).toBeCloseTo(1.75, 9);
  });

  it('speeds up swings and adds +2 % damage per 10 Rage exactly once (damage pipeline)', () => {
    const { w, p } = setup();
    const t = spawnFighter(w, { pos: { x: 17.5, y: 16 }, life: 1000 });
    const cold = computeHit(w, p, t, spec({ base: { physical: 100 } }), null).total;
    setRage(w, p, 100);
    step(w);
    const hot = computeHit(w, p, t, spec({ base: { physical: 100 } }), null).total;
    expect(cold).toBe(100);
    expect(hot).toBe(120);
    expect(p.stats!.get('damage')).toBe(0);
    step(w, input({ attackPressed: true }));
    expect(p.action!.duration).toBeCloseTo(0.48 / 1.2, 9);
  });

  it('modifiers follow Rage decay', () => {
    const { w, p } = setup();
    setRage(w, p, 100);
    run(w, 5.05); // 3 s delay, then ~2 s × 8/s
    expect(p.resource!.current).toBeLessThan(85);
    expect(p.resource!.current).toBeGreaterThan(82);
    expect(p.stats!.breakdown('attackSpeed').increased).toBeCloseTo(0.16, 9);
    expect(p.stats).toBeInstanceOf(Stats);
    expect((p.stats as Stats).hasSource(WRATH_SOURCE)).toBe(true);
  });
});

// ───────────────────────────── Grave Step ─────────────────────────────

describe('Grave Step (dodge)', () => {
  it('rolls 4.2 u along the move input with i-frames for the first 75 %, fx, trail, sound and event', () => {
    const { w, p } = setup();
    const dodged = record(w, 'dodged');
    step(w, input({ dodgePressed: true, move: { x: 0, y: 1 } }));
    const fx = w.drainFx();
    expect(p.action?.spec.id).toBe('revenant.dodge');
    expect(p.vis.anim).toBe('dodge');
    expect(p.player!.dodgeCharges).toBe(1);
    expect(p.player!.stats.dodges).toBe(1);
    expect(dodged).toHaveLength(1);
    const d = fxOfType(fx, 'dodge')[0];
    expect(d.from).toEqual({ x: 16, y: 16 });
    expect(d.to.y).toBeCloseTo(20.2, 9);
    expect(fxOfType(fx, 'trail')[0]).toMatchObject({ style: 'dodge', on: true });
    expect(sfxIds(fx)).toContain('dodge');
    expect(p.invulnerableUntil).toBeCloseTo(0.75 * 0.36, 9);
    // Hits inside the window are evaded.
    run(w, 0.2);
    expect(dealDamage(w, null, p, spec({ base: { physical: 30 } }))!.evaded).toBe(true);
    const rest = run(w, 0.2);
    expect(p.pos.y).toBeCloseTo(20.2, 6);
    expect(p.pos.x).toBeCloseTo(16, 6);
    expect(fxOfType(rest, 'trail').some((f) => f.style === 'dodge' && !f.on)).toBe(true);
    expect(dealDamage(w, null, p, spec({ base: { physical: 30 } }))!.evaded).toBe(false);
  });

  it('rolls along the facing without move input and stops at walls', () => {
    const { w, p } = setup();
    solidRect(w, 19, 0, 31, 31);
    step(w, input({ dodgePressed: true }));
    run(w, 0.4);
    expect(p.pos.x).toBeLessThanOrEqual(19 - p.radius + 1e-3);
    expect(p.pos.x).toBeGreaterThan(18);
  });

  it('has 2 charges recharging one at a time every 1.6 s', () => {
    const { w, p } = setup();
    step(w, input({ dodgePressed: true }));
    const t0 = w.time - DT;
    run(w, 0.4);
    step(w, input({ dodgePressed: true }));
    expect(p.player!.dodgeCharges).toBe(0);
    run(w, 0.4);
    step(w, input({ dodgePressed: true }));
    expect(p.action).toBeNull();
    // The first charge returns 1.6 s after the first roll, the second 1.6 s later.
    run(w, t0 + 1.6 - w.time - 2 * DT);
    expect(p.player!.dodgeCharges).toBe(0);
    run(w, 4 * DT);
    expect(p.player!.dodgeCharges).toBe(1);
    run(w, 1.6);
    expect(p.player!.dodgeCharges).toBe(2);
    expect(p.player!.dodgeRecharge).toBe(0);
  });

  it('a press while unable is buffered for 0.2 s, then dropped', () => {
    const { w, p } = setup();
    p.player!.dodgeCharges = 0;
    p.player!.dodgeRecharge = 1.6 - 0.1;
    step(w, input({ dodgePressed: true }));
    expect(p.player!.buffered?.kind).toBe('dodge');
    run(w, 0.12);
    expect(p.action?.spec.id).toBe('revenant.dodge');

    const s2 = setup();
    s2.p.player!.dodgeCharges = 0;
    s2.p.player!.dodgeRecharge = 1.6 - 0.4;
    step(s2.w, input({ dodgePressed: true }));
    run(s2.w, 0.25);
    expect(s2.p.player!.buffered).toBeNull();
    run(s2.w, 0.3);
    expect(s2.p.action).toBeNull();
  });

  it('cancels Reaping Gale at any time but not Earthsplitter before 90 %', () => {
    const { w, p } = setup();
    setRage(w, p, 100);
    const pressSlot = (slot: number): InputIntent => { const i = emptyIntent(); i.abilityPressed[slot] = true; i.abilityHeld[slot] = true; return i; };
    step(w, pressSlot(1));
    step(w, input({ dodgePressed: true }));
    expect(p.action?.spec.id).toBe('revenant.dodge');
    run(w, 0.4);
    setRage(w, p, 100);
    step(w, pressSlot(2));
    step(w, input({ dodgePressed: true }));
    expect(p.action?.spec.id).toBe('revenant.earthsplitter');
  });
});

// ───────────────────────────── Ichor Flask ─────────────────────────────

describe('Ichor Flask (potion)', () => {
  it('heals 40 % of max life: half instantly, the rest over 1.2 s; 0.35 s drink at moveMult 0.6', () => {
    const { w, p } = setup();
    p.stats!.setBase('lifeRegen', 0);
    p.health!.hp = 50;
    step(w, input({ potionPressed: true }));
    expect(p.action?.spec.id).toBe('revenant.drink');
    expect(p.action?.spec.moveMult).toBe(0.6);
    expect(p.action!.duration).toBeCloseTo(0.35, 9);
    expect(p.vis.anim).toBe('drink');
    expect(p.player!.potionCharges).toBe(2);
    expect(p.player!.stats.potionsUsed).toBe(1);
    expect(p.health!.hp).toBeCloseTo(50 + 24, 9);
    const fx = w.drainFx();
    expect(sfxIds(fx)).toContain('potion');
    expect(fxOfType(fx, 'heal')[0].amount).toBeCloseTo(24, 9);
    run(w, 0.6);
    expect(p.health!.hp).toBeGreaterThan(74);
    expect(p.health!.hp).toBeLessThan(98);
    run(w, 0.7);
    expect(p.health!.hp).toBeCloseTo(98, 6);
    expect(potionHealAmount(p)).toBeCloseTo(48, 9);
  });

  it('is refused at full life or without charges (and potionUsable says so for the HUD)', () => {
    const { w, p } = setup();
    expect(potionUsable(p)).toBe(false);
    step(w, input({ potionPressed: true }));
    expect(p.action).toBeNull();
    expect(p.player!.potionCharges).toBe(3);
    p.health!.hp = 10;
    expect(potionUsable(p)).toBe(true);
    p.player!.potionCharges = 0;
    expect(potionUsable(p)).toBe(false);
    step(w, input({ potionPressed: true }));
    expect(p.action).toBeNull();
  });

  it('kills refill charges: husk 0.12, others 0.25, elites a full charge; capped at max', () => {
    const { w, p } = setup();
    p.player!.potionCharges = 1;
    const kill = (o: Parameters<typeof spawnFighter>[1], elite = false): void => {
      const t = spawnFighter(w, { pos: { x: 3, y: 3 }, ...o });
      t.vis.elite = elite;
      killEntity(w, t, p, null);
    };
    kill({ rig: 'husk' });
    expect(p.player!.potionFill).toBeCloseTo(0.12, 9);
    kill({ rig: 'grave_knight' });
    expect(p.player!.potionFill).toBeCloseTo(0.37, 9);
    const husk = spawnFighter(w, { pos: { x: 3, y: 3 }, rig: 'gorehound' });
    husk.ai = { defId: 'husk', state: 'idle', stateT: 0, targetId: null, nextThinkAt: 0, cooldowns: {}, home: { x: 3, y: 3 }, mem: {} };
    killEntity(w, husk, p, null);
    expect(p.player!.potionFill).toBeCloseTo(0.49, 9);
    kill({ rig: 'gorehound' }, true);
    expect(p.player!.potionCharges).toBe(2);
    expect(p.player!.potionFill).toBeCloseTo(0.49, 9);
    for (let i = 0; i < 3; i++) kill({ rig: 'ash_cultist' });
    expect(p.player!.potionCharges).toBe(3);
    expect(p.player!.potionFill).toBe(0);
    kill({ rig: 'ash_cultist' });
    expect(p.player!.potionFill).toBe(0);
    // Kills by someone else, and dummies, do not count.
    p.player!.potionCharges = 0;
    kill({ rig: 'husk' });
    const other = spawnFighter(w, { pos: { x: 3, y: 3 } });
    killEntity(w, other, null, null);
    expect(p.player!.potionFill).toBeCloseTo(0.12, 9);
  });

  it('a potion press during a swing is buffered and drunk when the swing can be cancelled', () => {
    const { w, p } = setup();
    p.health!.hp = 50;
    step(w, input({ attackPressed: true }));
    run(w, 0.25);
    step(w, input({ potionPressed: true }));
    expect(p.action?.spec.id).toBe('revenant.cleave.1');
    run(w, 0.15);
    expect(p.player!.potionCharges).toBe(2);
  });
});

// ───────────────────────────── slots, buffer, death ─────────────────────────────

describe('slots and input buffer', () => {
  it('slotUsable reflects cooldown and Rage', () => {
    const { w, p } = setup();
    expect(slotUsable(p, 0)).toBe(true);
    expect(slotUsable(p, 1)).toBe(false);
    setRage(w, p, 40);
    expect(slotUsable(p, 1)).toBe(true);
    expect(slotUsable(p, 2)).toBe(true);
    p.player!.slots[0]!.cooldown = 1;
    expect(slotUsable(p, 0)).toBe(false);
  });

  it('an ability pressed during a swing fires once the swing is cancellable (within 0.2 s)', () => {
    const { w, p } = setup();
    const cast = record(w, 'abilityCast');
    step(w, input({ attackPressed: true }));
    run(w, 0.15);
    const i = emptyIntent();
    i.abilityPressed[0] = true;
    step(w, i);
    expect(p.player!.buffered?.kind).toBe('ability');
    run(w, 0.15);
    expect(p.action?.spec.id).toBe('revenant.leap');
    expect(cast.map((c) => c.abilityId)).toEqual(['ruinous_leap']);
  });

  it('an ability tapped at any moment of a held-attack combo is never dropped', () => {
    // Regression: the 0.2 s buffer used to expire before a slam's cancel window opened, so ~1 in 4
    // ability taps made while holding attack did nothing.
    for (let delaySteps = 0; delaySteps < 120; delaySteps += 3) {
      const { w, p } = setup();
      const hold = (): InputIntent => input({ attackHeld: true });
      step(w, input({ attackHeld: true, attackPressed: true }));
      for (let i = 0; i < delaySteps; i++) step(w, hold());
      const press = hold();
      press.abilityPressed[0] = true;
      step(w, press);
      let leapt = p.action?.spec.id === 'revenant.leap';
      for (let i = 0; i < 60 && !leapt; i++) { step(w, hold()); leapt = p.action?.spec.id === 'revenant.leap'; }
      expect(leapt, `tap after ${delaySteps} steps of swinging`).toBe(true);
    }
  });
});

describe('death', () => {
  it('updatePlayer does nothing once the player is dead', () => {
    const { w, p } = setup();
    dealDamage(w, null, p, spec({ base: { physical: 10000 } }));
    expect(p.alive).toBe(false);
    run(w, 0.5, input({ attackPressed: true, attackHeld: true, dodgePressed: true, move: { x: 1, y: 0 } }));
    expect(p.action).toBeNull();
    expect(p.vel).toEqual({ x: 0, y: 0 });
    expect(p.vis.anim).toBe('death');
    expect(p.player!.dodgeCharges).toBe(2);
  });
});
