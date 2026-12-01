/**
 * Inc 3 W0 delta, the A-LEAD (M2_PLAN §4.3–4.5; SPEC §2.9, §3.8; docs/M2_INC3_HANDOFF.md). Seeded by the lead; OWNER: the
 * A-lead. Pins every documented default the A-lead (and A1–A3, through them) work from — when you replace a stub, edit only
 * this file:
 *  - FINAL: `sim/hitHooks.ts` (Handle, HitCtx, HitHook, CostHook, HookRegistrar, HOOK_ORDER, the registry, ability params,
 *    `createHookRegistrar`); `powers/clock.ts` (PowerClock, the hero's clock, the carry export); `powers/index.ts`
 *    (PowerInstallCtx, PowerImpl, the 15-power registry, `powerInstallCtx`); `powers/kit.ts` helpers except `tempMore`;
 *    `sim/stealth.ts`; `sim/fields.ts` types, `addField`, `fieldsView`, `inField` and its step-6 place;
 *  - STUBS you replace: the hooks are NOT consulted by damage.ts / combat.ts / player/slots.ts / the abilities yet (a
 *    registered hook changes no hit); `installPowers` installs nothing; `tempMore` has no effect; `updateFields` only
 *    expires fields (no damage, no pull).
 * Inc 3 A-lead: each stub case below is FLIPPED as its stub is replaced (the full proofs live in tests/hit-hooks.test.ts and
 * tests/powers-safety.test.ts): the hook pipeline is wired (step 1); `installPowers` / `installedPowers`, `tempMore` and
 * the field damage ticks and pull are implemented (step 2).
 */
import { describe, expect, it } from 'vitest';
import { NAMED } from '../src/content/items/named';
import { dealDamage } from '../src/sim/combat';
import { inField, addField, fieldsView, type FieldShape } from '../src/sim/fields';
import { HOOK_ORDER, abilityParam, addCostHook, addHitHook, costHooksOf, createHookRegistrar, hitHooksOf, setAbilityParam, type HitHook } from '../src/sim/hitHooks';
import { HERO_POWER_COOLDOWNS_KEY, POWER_CLOCK_KEY, createPowerClock, exportHeroPowerCooldowns, heroPowerClock, powerKey } from '../src/sim/items/powers/clock';
import { POWER_IMPLS, installPowers, installedPowers, powerImpl, powerInstallCtx, powerOfItem, powerSource } from '../src/sim/items/powers';
import { BEHIND_FRONT_HALF_ANGLE, PerTargetCooldown, addBarrier, dealPowerDamage, fortify, isBehind, tempMore, weaponAverage } from '../src/sim/items/powers/kit';
import { hasStatus } from '../src/sim/status';
import { clearUnseen, isUnseen, setUnseen, unseenUntil, UNSEEN_KEY } from '../src/sim/stealth';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import type { DamageSpec, PowerFxKind, FxEvent } from '../src/sim/types';
import { heroCarry } from '../src/sim/hero/create';
import { sampleNamedItem } from './fixtures/items/sampleNamed';
import { makeChamberWorld } from './helpers/dungeonWorld';
import { spawnFighter } from './helpers/combatHarness';

// Compile-time pins (a signature change fails `tsc`).
const FROM_STATUS: DamageSpec['fromStatus'] = 'bleed';
const POWER_FX: PowerFxKind[] = ['thunder', 'moteBurst', 'eruption', 'rift'];
const POWER_EVENT: FxEvent = { type: 'power', fx: 'rift', pos: { x: 0, y: 0 }, radius: 1, ownerId: 1, dir: 0, length: 12 };

const world = () => {
  const c = makeChamberWorld();
  const foe = spawnFighter(c.w, { pos: { x: c.hero!.pos.x + 1.5, y: c.hero!.pos.y }, life: 500 });
  return { ...c, hero: c.hero!, foe };
};

const hit = (over: Partial<DamageSpec> = {}): DamageSpec => ({ base: { physical: 20 }, tags: ['attack', 'melee'], canCrit: false, stagger: 0, knockback: 0, ...over });

describe('sim/hitHooks.ts (FINAL registry; wired into the damage pipeline by the A-lead)', () => {
  it('HOOK_ORDER and the compile pins', () => {
    expect(HOOK_ORDER).toEqual({ conversion: 100, more: 200, crit: 300, reduce: 100, defer: 200 });
    expect([FROM_STATUS, POWER_FX.length, POWER_EVENT.type]).toEqual(['bleed', 4, 'power']);
  });

  it('hit hooks sort by (order, registration); handles are idempotent; an entity without hooks reads a shared empty list', () => {
    const { w, hero, foe } = world();
    expect(hitHooksOf(w, hero)).toBe(hitHooksOf(w, foe));
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    const mk = (id: string, order: number): HitHook => ({ id, order });
    const a = addHitHook(w, hero, mk('more1', HOOK_ORDER.more));
    addHitHook(w, hero, mk('conv', HOOK_ORDER.conversion));
    addHitHook(w, hero, mk('more2', HOOK_ORDER.more));
    addHitHook(w, hero, mk('crit', HOOK_ORDER.crit));
    expect(hitHooksOf(w, hero).map((h) => h.id)).toEqual(['conv', 'more1', 'more2', 'crit']);
    a.remove();
    a.remove();
    expect(hitHooksOf(w, hero).map((h) => h.id)).toEqual(['conv', 'more2', 'crit']);
    const c = addCostHook(w, hero, { id: 'pact', resolve: () => undefined });
    expect(costHooksOf(w, hero).map((h) => h.id)).toEqual(['pact']);
    c.remove();
    expect(costHooksOf(w, hero)).toHaveLength(0);
  });

  it('abilityParam = (base + Σ add) × Π mul over the live ops; exactly base with none (the lab)', () => {
    const { hero } = world();
    expect(abilityParam(hero, 'earthsplitter', 'length', 8)).toBe(8);
    const len = setAbilityParam(hero, 'earthsplitter', 'length', { add: 4 }, 'pw:x');
    const mul = setAbilityParam(hero, 'earthsplitter', 'length', { mul: 1.5 }, 'pw:y');
    expect(abilityParam(hero, 'earthsplitter', 'length', 8)).toBe(18);
    expect(abilityParam(hero, 'reaping_gale', 'length', 8)).toBe(8);
    len.remove();
    len.remove();
    expect(abilityParam(hero, 'earthsplitter', 'length', 8)).toBe(12);
    mul.remove();
    expect(abilityParam(hero, 'earthsplitter', 'length', 8)).toBe(8);
  });

  it('createHookRegistrar: procs are live at once; removeAll takes back every proc, hook and param', () => {
    const { w, hero } = world();
    const reg = createHookRegistrar(w, hero, 'pw:test');
    let fired = 0;
    reg.proc({ id: 'p', event: 'dodged', icd: 0, effect: () => { fired++; } });
    reg.hit({ id: 'h', order: HOOK_ORDER.more });
    reg.cost({ id: 'c', resolve: () => undefined });
    reg.param('earthsplitter', 'length', { add: 4 });
    w.events.emit('dodged', { entity: hero });
    expect(fired).toBe(1);
    expect([hitHooksOf(w, hero).length, costHooksOf(w, hero).length, abilityParam(hero, 'earthsplitter', 'length', 8)]).toEqual([1, 1, 12]);
    reg.removeAll();
    reg.removeAll();
    w.events.emit('dodged', { entity: hero });
    expect(fired).toBe(1);
    expect([hitHooksOf(w, hero).length, costHooksOf(w, hero).length, abilityParam(hero, 'earthsplitter', 'length', 8)]).toEqual([0, 0, 8]);
  });

  it('WIRED (was the W0 stub): an outgoing more × 3 and an incoming takenMult × 0.1 scale the hit; RNG draws unchanged', () => {
    const plain = world();
    const hooked = world();
    addHitHook(hooked.w, hooked.hero, { id: 'more', order: HOOK_ORDER.more, outgoing: (_w, _o, c) => { c.more *= 3; } });
    addHitHook(hooked.w, hooked.foe, { id: 'reduce', order: HOOK_ORDER.reduce, incoming: (_w, _o, c) => { c.takenMult *= 0.1; }, lethal: () => true });
    const a = dealDamage(plain.w, plain.hero, plain.foe, hit());
    const b = dealDamage(hooked.w, hooked.hero, hooked.foe, hit());
    expect(b!.total).toBeCloseTo(a!.total * 3 * 0.1, 6);
    expect(hooked.w.rng.state).toBe(plain.w.rng.state);
  });
});

describe('powers/clock.ts (FINAL)', () => {
  it('ready / arm / export / import by key; export lists only keys still cooling down', () => {
    const c = createPowerClock();
    const k = powerKey('u1', 'penance');
    expect(k).toBe('u1:penance');
    expect(c.ready(k, 0)).toBe(true);
    c.arm(k, 10, 8);
    expect([c.ready(k, 17.9), c.ready(k, 18)]).toEqual([false, true]);
    c.arm('u2:x', 10, 1);
    expect(c.export(12)).toEqual({ [k]: 6 });
    const d = createPowerClock();
    d.import({ [k]: 6, bad: -1, nan: Number.NaN }, 100);
    expect([d.ready(k, 105.9), d.ready(k, 106), d.ready('bad', 0)]).toEqual([false, true, true]);
  });

  it("the hero's clock imports the carried map at world start; heroCarry exports it (C's seam); no clock = the carried map unchanged", () => {
    const { w, hero } = world();
    hero.data[HERO_POWER_COOLDOWNS_KEY] = { 'u1:penance': 5 };
    expect(exportHeroPowerCooldowns(w, hero)).toEqual({ 'u1:penance': 5 });
    expect(hero.data[POWER_CLOCK_KEY]).toBeUndefined();
    for (let i = 0; i < 60; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(heroCarry(w, hero).powerCooldowns).toEqual({ 'u1:penance': 5 });
    const clock = heroPowerClock(w, hero);
    expect(heroPowerClock(w, hero)).toBe(clock);
    expect(clock.ready('u1:penance', 4.9)).toBe(false);
    expect(heroCarry(w, hero).powerCooldowns['u1:penance']).toBeCloseTo(5 - w.time, 6);
    clock.arm('u2:thunder', w.time, 0.6);
    expect(Object.keys(heroCarry(w, hero).powerCooldowns).sort()).toEqual(['u1:penance', 'u2:thunder']);
  });
});

describe('powers/index.ts (FINAL registry; installPowers implemented by the A-lead)', () => {
  it('one PowerImpl per NamedItemDef.powerId, its id matching; unknown ids give undefined', () => {
    expect(Object.keys(POWER_IMPLS).sort()).toEqual(NAMED.map((n) => n.powerId).sort());
    for (const n of NAMED) expect(powerImpl(n.powerId)?.id, n.id).toBe(n.powerId);
    expect(powerImpl('toString')).toBeUndefined();
    expect(powerOfItem(sampleNamedItem('penitentsCoil'))).toBe(POWER_IMPLS.penitents_coil);
    expect(powerOfItem({})).toBeUndefined();
  });

  it("powerInstallCtx: the item's rolls (a copy), the hero's clock, a registrar with source 'pw:<uid>'", () => {
    const { w, hero } = world();
    const item = sampleNamedItem('faultline');
    const ctx = powerInstallCtx(w, hero, item);
    expect([ctx.uid, ctx.rolls, ctx.owner, ctx.w]).toEqual([item.uid, item.powerRolls, hero, w]);
    expect(ctx.rolls).not.toBe(item.powerRolls);
    expect(ctx.clock).toBe(heroPowerClock(w, hero));
    expect(powerSource(item.uid)).toBe(`pw:${item.uid}`);
    ctx.hooks.param('earthsplitter', 'length', { add: 4 });
    expect(abilityParam(hero, 'earthsplitter', 'length', 8)).toBe(12);
    ctx.hooks.removeAll();
    expect(abilityParam(hero, 'earthsplitter', 'length', 8)).toBe(8);
  });

  it('IMPLEMENTED (was the W0 stub): installPowers installs each worn named item by uid and makes the clock; {} uninstalls', () => {
    const { w, hero } = world();
    installPowers(w, hero, { ring1: sampleNamedItem('penitentsCoil'), boots: sampleNamedItem('gravewalkersTreads') });
    expect([...installedPowers(w, hero)].sort()).toEqual([sampleNamedItem('penitentsCoil').uid, sampleNamedItem('gravewalkersTreads').uid].sort());
    expect(hero.data[POWER_CLOCK_KEY]).toBeDefined();
    installPowers(w, hero, {});
    expect(installedPowers(w, hero)).toEqual([]);
    expect(hitHooksOf(w, hero)).toHaveLength(0);
  });
});

describe('powers/kit.ts', () => {
  it('PerTargetCooldown: per target, pruned of dead targets', () => {
    const { w, foe } = world();
    const other = spawnFighter(w, { pos: { x: 2, y: 2 } });
    const cd = new PerTargetCooldown();
    cd.arm(foe, 1, 6);
    expect([cd.ready(foe, 6.9), cd.ready(foe, 7), cd.ready(other, 1)]).toEqual([false, true, true]);
    cd.arm(other, 1, 6);
    other.alive = false;
    cd.prune();
    expect(cd.size).toBe(1);
  });

  it("dealPowerDamage always carries 'proc' and procDepth = depth (≥ 1); no crit, stagger or knockback by default", () => {
    const { w, hero, foe } = world();
    let seen: DamageSpec | null = null;
    w.events.on('hitLanded', (ev) => { seen = ev.spec; });
    const r = dealPowerDamage(w, hero, foe, { lightning: 10 }, ['aoe'], 1);
    expect(r!.total).toBeGreaterThan(0);
    expect(seen!).toMatchObject({ tags: ['aoe', 'proc'], procDepth: 1, canCrit: false, stagger: 0, knockback: 0 });
    dealPowerDamage(w, hero, foe, { void: 5 }, ['proc'], 2, { fromStatus: 'bleed', unscaled: true });
    expect(seen!).toMatchObject({ tags: ['proc'], procDepth: 2, fromStatus: 'bleed', unscaled: true });
  });

  it('fortify, addBarrier, isBehind, weaponAverage; tempMore (implemented: × (1 + value) on direct hits until it expires)', () => {
    const { w, hero, foe } = world();
    fortify(w, hero, 2);
    expect(hasStatus(hero, 'fortify')).toBe(true);
    const b = hero.health!.barrier;
    expect(addBarrier(w, hero, 25)).toBe(25);
    expect(hero.health!.barrier).toBe(b + 25);
    expect(addBarrier(w, hero, -3)).toBe(0);
    foe.facing = Math.PI; // facing toward -x; the hero stands at -x of it (in front)
    expect(isBehind(hero, foe)).toBe(false);
    foe.facing = 0;
    expect(isBehind(hero, foe)).toBe(true);
    expect(BEHIND_FRONT_HALF_ANGLE).toBeCloseTo(Math.PI / 3, 9);
    expect(weaponAverage(hero)).toBe((hero.stats!.get('weaponMin') + hero.stats!.get('weaponMax')) / 2);
    // Rage (Wrath) reset before every hit so only tempMore changes the numbers.
    const strike = (over: Partial<DamageSpec> = {}): number => { hero.resource!.current = 0; return dealDamage(w, hero, foe, hit(over))!.total; };
    const before = strike();
    const procBefore = strike({ tags: ['attack', 'melee', 'proc'], procDepth: 1 });
    const h = tempMore(w, hero, 1, 5, 'pw:x');
    expect(strike()).toBeCloseTo(before * 2, 6);
    expect(strike({ tags: ['attack', 'melee', 'proc'], procDepth: 1 })).toBe(procBefore);
    h.remove();
    expect(strike()).toBe(before);
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    tempMore(w, hero, 0.5, 0.5, 'pw:x');
    for (let i = 0; i < 31; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(strike()).toBe(before);
    expect(hitHooksOf(w, hero)).toHaveLength(0);
  });
});

describe('sim/fields.ts (FINAL view; damage ticks and pull by the A-lead) and sim/stealth.ts (FINAL)', () => {
  it('addField lists a field (pending before startAt), inField geometry, the step hook ticks it and expires it', () => {
    const { w, hero, foe } = world();
    const lane: FieldShape = { kind: 'lane', from: { x: foe.pos.x - 2, y: foe.pos.y }, dir: { x: 1, y: 0 }, length: 4, width: 1.4 };
    const spec: DamageSpec = { base: { fire: 4 }, tags: ['dot'], canCrit: false, stagger: 0, knockback: 0, unscaled: true };
    const h = addField(w, { kind: 'emberLane', owner: hero, hurts: 'enemy', shape: lane, startAt: w.time + 0.5, duration: 1, tickEvery: 0.5, spec });
    expect(fieldsView(w)).toHaveLength(1);
    expect(fieldsView(w)[0]).toMatchObject({ id: h.id, kind: 'emberLane', ownerId: hero.id, hurts: 'enemy' });
    expect(inField(fieldsView(w)[0], foe.pos)).toBe(true);
    expect(inField(fieldsView(w)[0], { x: foe.pos.x, y: foe.pos.y + 1.0 })).toBe(false);
    expect(inField(fieldsView(w)[0], { x: foe.pos.x, y: foe.pos.y + 1.0 }, 0.4)).toBe(true);
    expect(inField({ shape: { kind: 'circle', center: { x: 0, y: 0 }, radius: 2 } }, { x: 1.9, y: 0 })).toBe(true);
    const life = foe.health!.hp;
    for (let i = 0; i < 60; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(fieldsView(w)).toHaveLength(1);
    for (let i = 0; i < 40; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(fieldsView(w)).toHaveLength(0);
    // IMPLEMENTED (was "no damage at W0"): live from 0.5 s for 1 s, a tick every 0.5 s → 2 ticks of 4 fire (unscaled dot).
    expect(foe.health!.hp).toBeCloseTo(life - 8, 6);
    h.remove();
    const g = addField(w, { kind: 'rift', owner: hero, hurts: 'enemy', shape: { kind: 'circle', center: foe.pos, radius: 1 }, duration: 3, tickEvery: 0.5, spec: null });
    g.remove();
    g.remove();
    expect(fieldsView(w)).toHaveLength(0);
  });

  it('setUnseen / isUnseen (a boss viewer never loses sight) / clearUnseen', () => {
    const { w, hero, foe } = world();
    expect([isUnseen(w, hero), unseenUntil(hero)]).toEqual([false, -Infinity]);
    setUnseen(w, hero, 1.5);
    expect(hero.data[UNSEEN_KEY]).toBe(w.time + 1.5);
    expect(isUnseen(w, hero, foe)).toBe(true);
    foe.rank = 'boss';
    expect(isUnseen(w, hero, foe)).toBe(false);
    setUnseen(w, hero, 0.5);
    expect(unseenUntil(hero)).toBe(w.time + 1.5);
    for (let i = 0; i < 100; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(isUnseen(w, hero)).toBe(false);
    setUnseen(w, hero, 3);
    clearUnseen(hero);
    expect(isUnseen(w, hero)).toBe(false);
  });
});
