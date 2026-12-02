/**
 * The hit-hook pipeline (SPEC §3.8; M2_PLAN §4.3, §4.7 C3; docs/M2_INC3_HANDOFF.md R8). OWNER: the A-lead (M2_PLAN §4.5).
 *
 * Proves, on plain combat-core worlds (tests/helpers/combatHarness.ts) and a lab Revenant: every hook kind does what
 * sim/hitHooks.ts documents — outgoing (conversion before the type pools, `more`, crit), incoming (before the guard,
 * `preTotal` filled first, `takenMult`), `stagger`, `lethal` (1 life, the first true wins), `commit` (after every event of
 * the hit, both sides, never for an evaded hit) —; the run order (order, then registration); removal by handle (the hit is
 * bit-identical to a world that never had the hook); the recursion guard (a commit never re-enters itself; no commit past
 * HOOK_MAX_NESTING); preview purity (`previewHitTotal` runs the pure hooks with `preview = true`, never commit / lethal,
 * draws no RNG and changes no state); the cost hooks (`canAfford` / `castSlot` pay what the hook resolves, Life never below
 * 1, an unaffordable ability does not start; Reaping Gale's channel drain resolves through them); and the ability
 * parameters the three ability files read (Earthsplitter `length`, Reaping Gale's Mantle parameters, Grave Cleave
 * `coefficient` / `stagger`).
 */
import { describe, expect, it } from 'vitest';
import { updateActions } from '../src/sim/actions';
import { EARTHSPLITTER_DEF } from '../src/sim/abilities/revenant/earthsplitter';
import { abilityCost } from '../src/sim/abilities/cost';
import { LAST_COMBAT_KEY, dealDamage, updateVitals } from '../src/sim/combat';
import { computeHit, previewHitTotal } from '../src/sim/damage';
import {
  HOOK_ORDER, HOOK_MAX_NESTING, addCostHook, addHitHook, hitHooksOf, hitNesting, setAbilityParam, type HitCtx, type HitHook,
} from '../src/sim/hitHooks';
import { updatePhysics } from '../src/sim/physics';
import { createPlayer, updatePlayer } from '../src/sim/player';
import { canAfford, castSlot } from '../src/sim/player/slots';
import { updateProjectiles } from '../src/sim/projectiles';
import { updateStatuses } from '../src/sim/status';
import { emptyIntent } from '../src/sim/types';
import type { DamageSpec, Entity, FxEvent, InputIntent } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { DT, fxOfType, makeWorld, spawnFighter } from './helpers/combatHarness';
import { worldHash } from './helpers/simHash';
import { installPowers } from '../src/sim/items/powers';
import { sampleNamedItem } from './fixtures/items/sampleNamed';

const hit = (over: Partial<DamageSpec> = {}): DamageSpec => ({ base: { physical: 20 }, tags: ['attack', 'melee'], canCrit: false, stagger: 0, knockback: 0, ...over });

/** An attacker and a defender 1.5 u apart on an open map (no armour, no resists unless given). */
function duel(seed = 3, atk: Parameters<typeof spawnFighter>[1] = {}, def: Parameters<typeof spawnFighter>[1] = {}): { w: World; a: Entity; t: Entity } {
  const w = makeWorld(16, 16, seed);
  const a = spawnFighter(w, { kind: 'player', team: 'player', pos: { x: 6, y: 8 }, life: 500, ...atk });
  const t = spawnFighter(w, { pos: { x: 7.5, y: 8 }, life: 500, poise: 50, facing: Math.PI, ...def });
  return { w, a, t };
}

const noop = (id: string, order: number): HitHook => ({ id, order, outgoing: () => undefined, incoming: () => undefined, commit: () => undefined, lethal: () => false });

describe('outgoing hooks (the source): conversion, more, crit — before the type pools', () => {
  it('co-worn named conversions use weapon, gloves, amulet, then ring order through hot swaps and restore', () => {
    const weapon = sampleNamedItem('stormSworn'), gloves = sampleNamedItem('pyrePenitent');
    const amulet = { ...sampleNamedItem('listeningHeart'), powerRolls: { convert: 50 } };
    const ring1 = { ...sampleNamedItem('sanguinePact'), powerRolls: { more: 30, cost: 0.5 } };
    const gear = { weapon, gloves, amulet, ring1 };
    const getMix = ({ w, a, t }: ReturnType<typeof duel>) => computeHit(w, a, t, hit({
      base: { physical: 100 }, tags: ['attack', 'slam'], paidWithLife: true,
    }), null).byType;
    const live = duel();
    installPowers(live.w, live.a, { ring1 });
    installPowers(live.w, live.a, { ring1, amulet });
    installPowers(live.w, live.a, { ring1, amulet, gloves });
    installPowers(live.w, live.a, gear);
    const expected = { physical: 11.4, fire: 11.4, lightning: 22.8, void: 45.5, blood: 39 };
    expect(getMix(live)).toEqual(expected);
    installPowers(live.w, live.a, { weapon, amulet, ring1 });
    installPowers(live.w, live.a, gear);
    expect(getMix(live)).toEqual(expected);
    const restored = duel();
    installPowers(restored.w, restored.a, JSON.parse(JSON.stringify(gear)));
    expect(getMix(restored)).toEqual(expected);
  });

  it('conversion moves raw damage before the pools: the converted part scales as its new type only and keeps its tags', () => {
    const stats = { physicalDamage: 1, meleeDamage: 0.5 };
    const plain = duel(3, { stats });
    const conv = duel(3, { stats }, { stats: { resLightning: 0.5 } });
    addHitHook(conv.w, conv.a, {
      id: 'storm', order: HOOK_ORDER.conversion,
      outgoing: (_w, _o, c) => { const half = c.base[0] * 0.5; c.base[0] -= half; c.base[3] += half; },
    });
    // Unconverted: 20 × (1 + 1 + 0.5) = 50 physical.
    expect(dealDamage(plain.w, plain.a, plain.t, hit())!.total).toBe(50);
    // Converted 50 %: 10 × 2.5 physical + 10 × (1 + 0.5) lightning (melee kept, physicalDamage not), lightning resisted 50 %.
    const r = dealDamage(conv.w, conv.a, conv.t, hit())!;
    expect(r.byType).toEqual({ physical: 25, lightning: 7.5 });
    expect(r.total).toBe(32.5);
  });

  it('more multiplies the scaled amounts; critBonus 1 makes a canCrit hit crit without drawing RNG', () => {
    const plain = duel(5, { stats: { critChance: 0 } });
    const hooked = duel(5, { stats: { critChance: 0 } });
    addHitHook(hooked.w, hooked.a, { id: 'more', order: HOOK_ORDER.more, outgoing: (_w, _o, c) => { c.more *= 1.6; } });
    addHitHook(hooked.w, hooked.a, { id: 'crit', order: HOOK_ORDER.crit, outgoing: (_w, _o, c) => { c.critBonus += 1; } });
    const a = dealDamage(plain.w, plain.a, plain.t, hit({ canCrit: true }))!;
    const b = dealDamage(hooked.w, hooked.a, hooked.t, hit({ canCrit: true }))!;
    expect(a.crit).toBe(false);
    expect([b.crit, b.total]).toEqual([true, 20 * 1.6 * 1.5]);
    expect(hooked.w.rng.state).toBe(plain.w.rng.state);
  });

  it('a hook of the TARGET never runs outgoing; a hook of the SOURCE never runs incoming', () => {
    const { w, a, t } = duel();
    const calls: string[] = [];
    addHitHook(w, t, { id: 't', order: 200, outgoing: () => { calls.push('t.out'); }, incoming: () => { calls.push('t.in'); } });
    addHitHook(w, a, { id: 'a', order: 200, outgoing: () => { calls.push('a.out'); }, incoming: () => { calls.push('a.in'); } });
    dealDamage(w, a, t, hit());
    expect(calls).toEqual(['a.out', 't.in']);
  });
});

describe('incoming hooks (the target): preTotal, takenMult, before the guard step', () => {
  it('preTotal is the scaled total after the crit, filled before the incoming hooks; takenMult scales the mitigation', () => {
    const { w, a, t } = duel(3, { stats: { damage: 0.5, critChance: 1 } });
    let seen = -1;
    addHitHook(w, t, { id: 'coil', order: HOOK_ORDER.reduce, incoming: (_w, _o, c) => { seen = c.preTotal; c.takenMult *= 0.4; } });
    const r = dealDamage(w, a, t, hit({ canCrit: true }))!;
    expect(seen).toBe(20 * 1.5 * 1.5);
    expect(r.total).toBe(20 * 1.5 * 1.5 * 0.4);
  });

  it('an incoming reduction stacks with the frontal guard (the guard step runs after the hooks)', () => {
    const guard = { halfAngle: Math.PI / 2, reduction: 0.5, active: true };
    const { w, a, t } = duel(3, {}, { guard });
    addHitHook(w, t, { id: 'bastion', order: HOOK_ORDER.reduce, incoming: (_w, _o, c) => { c.takenMult *= 0.4; } });
    const r = dealDamage(w, a, t, hit())!;
    expect([r.blocked, r.total]).toEqual([true, 20 * 0.5 * 0.4]);
  });

  it('dir reaches the hooks (the Bastion reads where a hit comes from)', () => {
    const { w, a, t } = duel();
    let dir: HitCtx['dir'] = null;
    addHitHook(w, t, { id: 'd', order: 100, incoming: (_w, _o, c) => { dir = c.dir; } });
    dealDamage(w, a, t, hit(), { x: 1, y: 0 });
    expect(dir).toEqual({ x: 1, y: 0 });
  });
});

describe('run order and removal', () => {
  it('hooks run by (order, registration): conversion → more → crit, reduce → defer', () => {
    const { w, a, t } = duel();
    const log: string[] = [];
    const out = (id: string, order: number): HitHook => ({ id, order, outgoing: () => { log.push(id); } });
    const inc = (id: string, order: number): HitHook => ({ id, order, incoming: () => { log.push(id); } });
    addHitHook(w, a, out('crit', HOOK_ORDER.crit));
    addHitHook(w, a, out('more1', HOOK_ORDER.more));
    addHitHook(w, a, out('conv', HOOK_ORDER.conversion));
    addHitHook(w, a, out('more2', HOOK_ORDER.more));
    addHitHook(w, t, inc('defer', HOOK_ORDER.defer));
    addHitHook(w, t, inc('reduce', HOOK_ORDER.reduce));
    dealDamage(w, a, t, hit());
    expect(log).toEqual(['conv', 'more1', 'more2', 'crit', 'reduce', 'defer']);
  });

  it('removal by handle: the hit is bit-identical to a world that never had the hook (result, RNG, world hash)', () => {
    const plain = duel(9, { stats: { critChance: 0.3 } }, { stats: { blockChance: 0.3, blockReduction: 0.5 } });
    const hooked = duel(9, { stats: { critChance: 0.3 } }, { stats: { blockChance: 0.3, blockReduction: 0.5 } });
    const h1 = addHitHook(hooked.w, hooked.a, { id: 'm', order: 200, outgoing: (_w, _o, c) => { c.more *= 2; } });
    const h2 = addHitHook(hooked.w, hooked.t, { id: 'r', order: 100, incoming: (_w, _o, c) => { c.takenMult *= 0.5; }, commit: () => { throw new Error('removed'); } });
    h1.remove(); h2.remove(); h2.remove();
    expect(hitHooksOf(hooked.w, hooked.a)).toHaveLength(0);
    for (let i = 0; i < 6; i++) {
      expect(dealDamage(hooked.w, hooked.a, hooked.t, hit({ canCrit: true }))).toEqual(dealDamage(plain.w, plain.a, plain.t, hit({ canCrit: true })));
    }
    expect(worldHash(hooked.w)).toBe(worldHash(plain.w));
  });

  it('no-op hooks on both sides change nothing (the HitCtx path equals the fast path)', () => {
    const plain = duel(11, { stats: { critChance: 0.4, physicalDamage: 0.3 } }, { stats: { armor: 40, blockChance: 0.2, blockReduction: 0.6 } });
    const hooked = duel(11, { stats: { critChance: 0.4, physicalDamage: 0.3 } }, { stats: { armor: 40, blockChance: 0.2, blockReduction: 0.6 } });
    addHitHook(hooked.w, hooked.a, noop('a', 200));
    addHitHook(hooked.w, hooked.t, noop('t', 100));
    for (let i = 0; i < 8; i++) {
      const s = hit({ canCrit: true, base: { physical: 13 + i, fire: i }, stagger: 9 });
      expect(dealDamage(hooked.w, hooked.a, hooked.t, s)).toEqual(dealDamage(plain.w, plain.a, plain.t, { ...s, base: { ...s.base } }));
    }
    expect(worldHash(hooked.w)).toBe(worldHash(plain.w));
    expect(hitNesting(hooked.w)).toBe(0);
  });
});

describe('stagger, lethal and commit (combat.ts dealDamage)', () => {
  it('the hit\'s poise damage is c.stagger: an outgoing hook raises it (+40 breaks 50 poise), an incoming one zeroes it', () => {
    const plain = duel();
    expect(dealDamage(plain.w, plain.a, plain.t, hit({ stagger: 20 }))!.staggered).toBe(false);
    const up = duel();
    addHitHook(up.w, up.a, { id: 'treads', order: HOOK_ORDER.more, outgoing: (_w, _o, c) => { c.stagger += 40; } });
    expect(dealDamage(up.w, up.a, up.t, hit({ stagger: 20 }))!.staggered).toBe(true);
    const zero = duel();
    addHitHook(zero.w, zero.t, { id: 'bastion', order: HOOK_ORDER.reduce, incoming: (_w, _o, c) => { c.stagger = 0; } });
    dealDamage(zero.w, zero.a, zero.t, hit({ stagger: 80 }));
    expect(zero.t.poise!.current).toBe(50);
  });

  it('lethal: the first hook answering true leaves the target at 1 life (no kill, no killed event); others are not asked', () => {
    const { w, a, t } = duel(3, {}, { life: 15 });
    const asked: string[] = [];
    let killed = 0;
    w.events.on('killed', () => { killed++; });
    addHitHook(w, t, { id: 'rite', order: 100, lethal: (_w, owner, c, r) => { asked.push(`rite:${owner === t}:${c.target === t}:${r.total}`); return true; } });
    addHitHook(w, t, { id: 'second', order: 200, lethal: () => { asked.push('second'); return true; } });
    const r = dealDamage(w, a, t, hit())!;
    expect([r.killed, t.alive, t.health!.hp, killed]).toEqual([false, true, 1, 0]);
    expect(asked).toEqual(['rite:true:true:20']);
    // A hit that is not lethal never asks.
    t.health!.hp = 400;
    dealDamage(w, a, t, hit());
    expect(asked).toHaveLength(1);
    // A hook answering false: the target dies.
    const d = duel(3, {}, { life: 15 });
    addHitHook(d.w, d.t, { id: 'no', order: 100, lethal: () => false });
    expect(dealDamage(d.w, d.a, d.t, hit())!.killed).toBe(true);
  });

  it('commit runs after every event of the hit (death included), source first, then target; never for an evaded hit', () => {
    const { w, a, t } = duel(3, {}, { life: 15 });
    const log: string[] = [];
    for (const k of ['hitLanded', 'damageTaken', 'killed'] as const) w.events.on(k, () => { log.push(k); });
    addHitHook(w, a, { id: 'src', order: 200, commit: (_w, owner, c, r) => { log.push(`commit:src:${owner === c.source}:${r.killed}`); } });
    addHitHook(w, t, { id: 'tgt', order: 100, commit: (_w, owner, c) => { log.push(`commit:tgt:${owner === c.target}`); } });
    dealDamage(w, a, t, hit());
    expect(log).toEqual(['hitLanded', 'damageTaken', 'killed', 'commit:src:true:true', 'commit:tgt:true']);
    const e = duel();
    let commits = 0, outs = 0;
    addHitHook(e.w, e.a, { id: 'x', order: 200, outgoing: () => { outs++; }, commit: () => { commits++; } });
    e.t.invulnerableUntil = e.w.time + 1;
    expect(dealDamage(e.w, e.a, e.t, hit())!.evaded).toBe(true);
    expect([outs, commits]).toEqual([0, 0]);
  });

  it('hooks run on DoT ticks too (a hook decides by spec tags / fromStatus)', () => {
    const { w, a, t } = duel();
    const seen: string[] = [];
    addHitHook(w, t, { id: 'martyr', order: HOOK_ORDER.defer, incoming: (_w, _o, c) => { seen.push(`${c.spec.tags.join('+')}:${c.spec.fromStatus ?? '-'}`); } });
    dealDamage(w, a, t, { base: { physical: 3 }, tags: ['dot', 'proc'], canCrit: false, stagger: 0, knockback: 0, unscaled: true, procDepth: 1, fromStatus: 'bleed' });
    expect(seen).toEqual(['dot+proc:bleed']);
  });
});

describe('recursion guard', () => {
  it('a commit that deals a hit never re-enters itself; two entities answering each other terminate', () => {
    const { w, a, t } = duel(3, {}, { life: 10_000 });
    a.health!.hp = a.health!.max = 10_000;
    let hits = 0;
    w.events.on('damageTaken', () => { hits++; });
    const answer = (other: () => Entity): HitHook => ({
      id: 'answer', order: 200,
      commit: (ww, owner) => { dealDamage(ww, owner, other(), { base: { physical: 1 }, tags: ['proc'], canCrit: false, stagger: 0, knockback: 0, unscaled: true, procDepth: 1 }); },
    });
    addHitHook(w, a, answer(() => t));
    addHitHook(w, t, answer(() => a));
    dealDamage(w, a, t, hit());
    expect(hits).toBeGreaterThan(1);
    expect(hits).toBeLessThanOrEqual(6);
    expect(hitNesting(w)).toBe(0);
  });

  it(`no commit runs deeper than HOOK_MAX_NESTING (${HOOK_MAX_NESTING}): a chain of distinct hooks stops there`, () => {
    const w = makeWorld(40, 8, 1);
    const chain = Array.from({ length: 20 }, (_, i) => spawnFighter(w, { pos: { x: 1 + i * 1.5, y: 4 }, life: 1000 }));
    let hits = 0;
    chain.forEach((e, i) => {
      addHitHook(w, e, {
        id: `link${i}`, order: 100,
        commit: (ww, owner, c) => {
          if (owner !== c.target || i + 1 >= chain.length) return;
          dealDamage(ww, owner, chain[i + 1], { base: { physical: 1 }, tags: ['proc'], canCrit: false, stagger: 0, knockback: 0, unscaled: true, procDepth: 1 });
        },
      });
    });
    w.events.on('damageTaken', () => { hits++; });
    dealDamage(w, null, chain[0], { base: { physical: 1 }, tags: [], canCrit: false, stagger: 0, knockback: 0, unscaled: true });
    expect(hits).toBe(HOOK_MAX_NESTING + 1);
    expect(hitNesting(w)).toBe(0);
  });
});

describe('preview purity (previewHitTotal, the Riposte rule)', () => {
  it('runs outgoing / incoming with preview = true (Riposte sees a Coil reduction), never commit / lethal, no RNG, no state', () => {
    const { w, a, t } = duel(4, { stats: { critChance: 0.5 } }, { stats: { blockChance: 0.5, blockReduction: 0.5 }, life: 5 });
    const flags: boolean[] = [];
    addHitHook(w, a, { id: 'conv', order: HOOK_ORDER.conversion, outgoing: (_w, _o, c) => { flags.push(c.preview); c.more *= 2; } });
    addHitHook(w, t, {
      id: 'coil', order: HOOK_ORDER.reduce, incoming: (_w, _o, c) => { flags.push(c.preview); c.takenMult *= 0.25; },
      commit: () => { throw new Error('commit in a preview'); }, lethal: () => { throw new Error('lethal in a preview'); },
    });
    const rng0 = w.rng.state, hash0 = worldHash(w);
    const fx0 = w.drainFx().length;
    expect(previewHitTotal(w, a, t, hit({ canCrit: true }), null)).toBe(20 * 2 * 0.25);
    expect(flags).toEqual([true, true]);
    expect(w.rng.state).toBe(rng0);
    expect(worldHash(w)).toBe(hash0);
    expect([w.drainFx().length, fx0]).toEqual([0, 0]);
    expect(hitNesting(w)).toBe(0);
    // The real hit afterwards: preview = false, the same hooks.
    flags.length = 0;
    t.health!.hp = t.health!.max = 1000;
    expect(() => computeHit(w, a, t, hit(), null)).not.toThrow();
    expect(flags).toEqual([false, false]);
  });
});

// ───────────────────────────── cost hooks and ability parameters (a lab Revenant) ─────────────────────────────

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

/** A lab Revenant on an open map; no crit, no life regen, and never out of combat (no Rage decay). */
function revenant(size = 40): { w: World; p: Entity } {
  const w = makeWorld(size, size, 7);
  const p = createPlayer(w, { x: size / 2, y: size / 2 }, 'hollow');
  p.facing = 0;
  p.stats!.setBase('critChance', 0);
  p.stats!.setBase('lifeRegen', 0);
  p.data[LAST_COMBAT_KEY] = 1e9;
  w.drainFx();
  return { w, p };
}

const press = (slot: number, aim: { x: number; y: number } | null = null, held = false): InputIntent => {
  const i = emptyIntent();
  i.abilityPressed[slot] = true;
  i.abilityAim[slot] = aim;
  i.abilityHeld[slot] = held;
  return i;
};
const hold = (slot: number): InputIntent => { const i = emptyIntent(); i.abilityHeld[slot] = true; return i; };
/** The Sanguine Pact's shape: Rage → Life at `pct` of max life per point. */
const pact = (pct: number) => ({
  id: 'pact', resolve: (_w: unknown, owner: Entity, _d: unknown, c: { kind: string; amount: number }) => {
    if (c.kind === 'rage') { c.kind = 'life'; c.amount = c.amount * pct * owner.health!.max; }
  },
});

describe('cost hooks (player/slots.ts canAfford / payCost; Reaping Gale\'s drain)', () => {
  it('a cost hook paying Life: castable with 0 Rage, pays the resolved Life, never below 1; unaffordable = not started', () => {
    const { w, p } = revenant();
    p.resource!.current = 0;
    expect(canAfford(p, EARTHSPLITTER_DEF)).toBe(false);
    const h = addCostHook(w, p, pact(0.006) as never);
    const cost = abilityCost(p, EARTHSPLITTER_DEF);
    expect(cost.kind).toBe('life');
    expect(cost.amount).toBeCloseTo(35 * 0.006 * p.health!.max, 9);
    expect(canAfford(p, EARTHSPLITTER_DEF)).toBe(true);
    const hp0 = p.health!.hp;
    expect(castSlot(w, p, 2, { x: 1, y: 0 }, null)).toBe('done');
    expect(p.health!.hp).toBeCloseTo(hp0 - cost.amount, 9);
    expect(p.resource!.current).toBe(0);
    // Unaffordable (life ≤ cost): the ability does not start.
    p.player!.slots[2]!.cooldown = 0;
    p.action = null;
    p.health!.hp = cost.amount;
    expect(canAfford(p, EARTHSPLITTER_DEF)).toBe(false);
    expect(castSlot(w, p, 2, { x: 1, y: 0 }, null)).toBe('blocked');
    // Just affordable: pays down to (never below) 1.
    p.health!.hp = cost.amount + 0.4;
    expect(castSlot(w, p, 2, { x: 1, y: 0 }, null)).toBe('done');
    expect(p.health!.hp).toBe(1);
    h.remove();
    expect(abilityCost(p, EARTHSPLITTER_DEF)).toEqual({ kind: 'rage', amount: 35 });
  });

  it("Reaping Gale's channel drain resolves through the cost hooks (Life under a Pact-like hook; Rage untouched)", () => {
    const run = (withPact: boolean): { rage: number; hp: number; channelling: boolean } => {
      const { w, p } = revenant();
      p.resource!.current = 40;
      if (withPact) addCostHook(w, p, pact(0.006) as never);
      step(w, press(1, null, true));
      for (let i = 0; i < 120; i++) step(w, hold(1));
      return { rage: p.resource!.current, hp: p.health!.hp, channelling: p.action?.data.mode === 1 };
    };
    const plain = run(false);
    // 40 − 15 activation, then 18 / s: empty after ≈ 1.4 s of channel, which then stops (no foe: no Rage gained).
    expect([plain.rage, plain.channelling]).toEqual([0, false]);
    const paid = run(true);
    expect(paid.rage).toBe(40);
    expect(paid.channelling).toBe(true);
    expect(paid.hp).toBeLessThan(plain.hp);
  });
});

describe('ability parameters read by the three ability files', () => {
  it('Earthsplitter `length` (Faultline + 4): an enemy 10 u along the aim is hit only with the parameter', () => {
    const hitAt10 = (withParam: boolean): boolean => {
      const { w, p } = revenant();
      p.resource!.current = 100;
      if (withParam) setAbilityParam(p, 'earthsplitter', 'length', { add: 4 }, 'pw:test');
      const foe = spawnFighter(w, { pos: { x: p.pos.x + 10, y: p.pos.y }, life: 1000, poise: 1000 });
      step(w, press(2, { x: 1, y: 0 }));
      for (let i = 0; i < 60; i++) step(w);
      return foe.health!.hp < 1000;
    };
    expect(hitAt10(false)).toBe(false);
    expect(hitAt10(true)).toBe(true);
  });

  it("Reaping Gale (the Mantle's parameters): lifeDrainWhenEmpty channels on at 0 Rage down to 10 % life; radiusGrowth; bleedStacks", () => {
    const { w, p } = revenant();
    p.resource!.current = 15;
    setAbilityParam(p, 'reaping_gale', 'lifeDrainWhenEmpty', { add: 0.015 }, 'pw:mantle');
    setAbilityParam(p, 'reaping_gale', 'radiusGrowth', { add: 0.15 }, 'pw:mantle');
    setAbilityParam(p, 'reaping_gale', 'radiusGrowthMax', { add: 0.9 }, 'pw:mantle');
    setAbilityParam(p, 'reaping_gale', 'bleedStacks', { add: 1 }, 'pw:mantle');
    const max = p.health!.max;
    const radii: number[] = [];
    step(w, press(1, null, true));
    let started = false;
    for (let i = 0; i < 60 * 12; i++) {
      step(w, hold(1));
      for (const f of fxOfType(w.drainFx() as FxEvent[], 'swing')) radii.push(f.radius);
      if (p.action?.data.mode === 1) started = true;
      else if (started) break;
    }
    expect(p.resource!.current).toBeLessThan(1e-6);
    // 1.5 % max life per second from 100 % → stops at 10 %: ≈ 60 s; we held 12 s, so it is still channelling.
    expect(p.action?.data.mode).toBe(1);
    expect(p.health!.hp).toBeLessThan(max * (1 - 0.015 * 10));
    expect(Math.max(...radii) - Math.min(...radii)).toBeCloseTo(0.9, 6);
    // Bleed stacks: the first application on a ticked foe adds 2 stacks (cap 5).
    const foe = spawnFighter(w, { pos: { x: p.pos.x + 1, y: p.pos.y }, life: 100_000, poise: 100_000 });
    const firstStacks: number[] = [];
    w.events.on('statusApplied', (ev) => { if (ev.status === 'bleed' && firstStacks.length === 0) firstStacks.push(ev.target.statuses.find((s) => s.id === 'bleed')!.stacks); });
    for (let i = 0; i < 240 && firstStacks.length === 0; i++) step(w, hold(1));
    expect(firstStacks).toEqual([2]);
    // Rage out and Life at the 10 % floor: the channel stops.
    foe.remove = true;
    p.resource!.current = 0;
    p.health!.hp = max * 0.1;
    step(w, hold(1));
    step(w, hold(1));
    expect(p.action?.data.mode === 1).toBe(false);
  });

  it('without the Mantle the channel stops when Rage runs out (the M1 rule)', () => {
    const { w, p } = revenant();
    p.resource!.current = 20;
    step(w, press(1, null, true));
    let channelled = false;
    for (let i = 0; i < 180; i++) { step(w, hold(1)); if (p.action?.data.mode === 1) channelled = true; }
    expect(channelled).toBe(true);
    expect(p.action?.data.mode === 1).toBe(false);
    expect(p.health!.hp).toBe(p.health!.max);
  });

  it('Grave Cleave `coefficient` and `stagger`: × the parameter on the hit, exact without one', () => {
    const swing = (op: { coef?: number; stagger?: number }): { lost: number; poise: number } => {
      const { w, p } = revenant();
      if (op.coef !== undefined) setAbilityParam(p, 'grave_cleave', 'coefficient', { mul: op.coef }, 'pw:t');
      if (op.stagger !== undefined) setAbilityParam(p, 'grave_cleave', 'stagger', { add: op.stagger }, 'pw:t');
      p.stats!.setBase('weaponMin', 10);
      p.stats!.setBase('weaponMax', 10);
      const foe = spawnFighter(w, { pos: { x: p.pos.x + 1.2, y: p.pos.y }, life: 1000, poise: 1000 });
      const i = emptyIntent();
      i.attackPressed = true;
      step(w, i);
      for (let k = 0; k < 40; k++) step(w);
      return { lost: 1000 - foe.health!.hp, poise: foe.poise!.current };
    };
    const base = swing({});
    expect(base.lost).toBeGreaterThan(0);
    expect(swing({ coef: 2 }).lost).toBeCloseTo(base.lost * 2, 6);
    expect(swing({ stagger: 100 }).poise).toBeCloseTo(base.poise - 100, 6);
  });
});
