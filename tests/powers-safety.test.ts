/**
 * Power installation safety (SPEC §3.8 "Installation", "Cooldowns", "Recursion"; M2_PLAN §4.7 C3; R9). OWNER: the A-lead.
 *
 * Two parts:
 *  1. The installer itself, with two PROBE powers standing in for Penitent's Coil (ring) and Gravewalker's Treads (boots)
 *     — their modules are mocked to delegate to `probes` while a test sets one, else to the real file, so part 2 runs the
 *     real 15. A probe registers every kind of thing a power can (a proc gated on the PowerClock, hit hooks with commit,
 *     a cost hook, an ability param, a conditional stat modifier, a temp-more), so the proofs hold for any power:
 *     `installPowers` installs each worn named item once (keyed by uid; re-installing the same map or moving an item to
 *     another slot registers nothing new), unequip / uninstall leaves no proc listener, hook, param, modifier or temp-more
 *     (stat sheet and event listeners back to baseline), cooldowns survive unequip / re-equip, a world swap (heroCarry →
 *     createHero with the carry → install) and a resume (the carry through JSON), and the recursion guard holds ACROSS
 *     powers (two powers whose effects hit back terminate; every power hit carries 'proc' and procDepth ≥ 1).
 *  2. The real powers (POWER_IMPLS): all 15 installed together on one hero for
 *     60 s of scripted combat → EventBus.droppedEvents = 0, the proc budget never saturated, every proc-tagged hit has
 *     procDepth ≥ 1 and every procDepth ≥ 1 hit is proc-tagged, and uninstalling all of them returns the hero to baseline.
 */
import { describe, expect, it, vi } from 'vitest';
import { dealDamage } from '../src/sim/combat';
import { addField, addSimTimer, fieldsView, simTimerCount } from '../src/sim/fields';
import { abilityParam, costHooksOf, hitHooksOf, HOOK_ORDER } from '../src/sim/hitHooks';
import { heroCarry } from '../src/sim/hero/create';
import { applyLoadout } from '../src/sim/hero/loadout';
import { describeItem } from '../src/sim/items/describe';
import { itemModifierList } from '../src/sim/items/stats';
import { POWER_CLOCK_KEY, powerKey } from '../src/sim/items/powers/clock';
import { installPowers, installedPowers, powerInstallCtx, powerOfItem, powerSource, syncHeroPowers } from '../src/sim/items/powers';
import type { PowerInstallCtx } from '../src/sim/items/powers';
import { addPowerModifier, after, clearPowerState, dealPowerDamage, every, tempMore, tempMoreOf } from '../src/sim/items/powers/kit';
import { PROC_BUDGET_PER_STEP, procFiringsThisStep } from '../src/sim/procs';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import type { DamageSpec, Entity, StatId } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { SAMPLE_NAMED_NAMES, sampleNamedItem } from './fixtures/items/sampleNamed';
import { spawnFighter } from './helpers/combatHarness';
import { makeChamberWorld } from './helpers/dungeonWorld';

const probes = vi.hoisted(() => ({ map: new Map<string, (ctx: unknown) => void>(), installs: new Map<string, number>() }));

vi.mock('../src/sim/items/powers/penitentsCoil', async (orig) => {
  const real = (await orig()) as { penitentsCoil: { id: string; install(ctx: unknown): void } };
  return {
    penitentsCoil: {
      id: real.penitentsCoil.id,
      install: (ctx: unknown) => {
        probes.installs.set('penitents_coil', (probes.installs.get('penitents_coil') ?? 0) + 1);
        (probes.map.get('penitents_coil') ?? real.penitentsCoil.install)(ctx);
      },
    },
  };
});
vi.mock('../src/sim/items/powers/gravewalkersTreads', async (orig) => {
  const real = (await orig()) as { gravewalkersTreads: { id: string; install(ctx: unknown): void } };
  return {
    gravewalkersTreads: {
      id: real.gravewalkersTreads.id,
      install: (ctx: unknown) => {
        probes.installs.set('gravewalkers_treads', (probes.installs.get('gravewalkers_treads') ?? 0) + 1);
        (probes.map.get('gravewalkers_treads') ?? real.gravewalkersTreads.install)(ctx);
      },
    },
  };
});

// ───────────────────────────── probes ─────────────────────────────

interface ProbeLog { penance: number; thunder: number; dodges: number; speedEnded: number }
const log: ProbeLog = { penance: 0, thunder: 0, dodges: 0, speedEnded: 0 };
const PENANCE_SEC = 8;

/** Coil-like probe: damageTaken (clock-gated 8 s) → +15 Rage and a power hit back; an incoming reduce hook while ready. */
function coilProbe(ctx: PowerInstallCtx): void {
  const key = powerKey(ctx.uid, 'penance');
  ctx.hooks.proc({
    id: 'probe.penance', event: 'damageTaken', icd: 0,
    condition: (w) => ctx.clock.ready(key, w.time),
    effect: (w, owner, ev, depth) => {
      ctx.clock.arm(key, w.time, PENANCE_SEC);
      log.penance++;
      if (owner.resource) owner.resource.current = Math.min(owner.resource.max, owner.resource.current + 15);
      if (ev.source && ev.source.alive) dealPowerDamage(w, owner, ev.source, { physical: 3 }, ['aoe'], depth);
    },
  });
  ctx.hooks.hit({
    id: 'probe.coil', order: HOOK_ORDER.reduce,
    incoming: (w, _o, c) => { if (ctx.clock.ready(key, w.time)) c.takenMult *= 0.5; },
  });
}

/** Treads-like probe: dodged → temp-more + a move-speed modifier; a hitLanded power hit; param, cost hook, commit hit. */
function treadsProbe(ctx: PowerInstallCtx): void {
  ctx.hooks.proc({
    id: 'probe.dodge', event: 'dodged', icd: 0,
    effect: (w, owner) => {
      log.dodges++;
      tempMore(w, owner, 0.6, 1.5, powerSource(ctx.uid));
      const speed = addPowerModifier(ctx, 'moveSpeed', 'increased', 0.15);
      after(ctx, 2, () => { speed.remove(); log.speedEnded++; });
    },
  });
  ctx.hooks.proc({
    id: 'probe.thunder', event: 'hitLanded', icd: 0,
    effect: (w, owner, ev, depth) => { log.thunder++; if (ev.target.alive) dealPowerDamage(w, owner, ev.target, { lightning: 2 }, ['aoe'], depth); },
  });
  ctx.hooks.param('earthsplitter', 'length', { add: 4 });
  ctx.hooks.cost({ id: 'probe.cost', resolve: () => undefined });
  ctx.hooks.hit({
    id: 'probe.commit', order: HOOK_ORDER.more,
    commit: (w, owner, c) => {
      // A commit that hits again (any power's commit could): the pipeline guard must stop the echo.
      if (c.source === owner && c.target.alive && (c.spec.procDepth ?? 0) === 0) dealPowerDamage(w, owner, c.target, { physical: 1 }, ['aoe'], 1);
    },
  });
}

function withProbes<T>(fn: () => T): T {
  probes.map.set('penitents_coil', coilProbe as (ctx: unknown) => void);
  probes.map.set('gravewalkers_treads', treadsProbe as (ctx: unknown) => void);
  log.penance = log.thunder = log.dodges = log.speedEnded = 0;
  probes.installs.clear();
  try { return fn(); } finally { probes.map.clear(); }
}

// ───────────────────────────── helpers ─────────────────────────────

const STATS_CHECKED: StatId[] = ['moveSpeed', 'blockChance', 'staggerPower', 'bleedChance', 'burnChance', 'potionCharges', 'maxLife', 'armor'];
const sheet = (e: Entity): number[] => STATS_CHECKED.map((s) => e.stats!.get(s));
/** Total registered event listeners of a world (EventBus keeps them private). */
const listeners = (w: World): number => [...((w.events as unknown as { handlers: Map<string, unknown[]> }).handlers.values())].reduce((a, l) => a + l.length, 0);

const coil = () => sampleNamedItem('penitentsCoil');
const treads = () => sampleNamedItem('gravewalkersTreads');

const foeOf = (w: World, hero: Entity, life = 5000): Entity => spawnFighter(w, { pos: { x: hero.pos.x + 1.2, y: hero.pos.y }, life, poise: 5000 });
const blow = (over: Partial<DamageSpec> = {}): DamageSpec => ({ base: { physical: 10 }, tags: ['attack', 'melee'], canCrit: false, stagger: 0, knockback: 0, ...over });

// ───────────────────────────── 1. the installer ─────────────────────────────

describe('installPowers (probe powers): install once, uninstall clean', () => {
  it('installs each worn named item once by uid; the same map again or a slot move registers nothing new', () => withProbes(() => {
    const c = makeChamberWorld({ heroLevel: 20 });
    const hero = c.hero!;
    const w = c.w;
    const baseListeners = listeners(w);
    const baseSheet = sheet(hero);
    installPowers(w, hero, { ...(hero.data['hero.equipped'] as Record<string, never>), ring1: coil(), boots: treads() });
    expect([...installedPowers(w, hero)].sort()).toEqual([coil().uid, treads().uid].sort());
    expect(hero.data[POWER_CLOCK_KEY]).toBeDefined();
    const hooks = hitHooksOf(w, hero).length, costs = costHooksOf(w, hero).length, l1 = listeners(w);
    expect([hooks, costs, abilityParam(hero, 'earthsplitter', 'length', 8)]).toEqual([2, 1, 12]);
    expect(l1).toBe(baseListeners + 3);
    // The same map again, and the ring moved to ring2: nothing re-installed.
    installPowers(w, hero, { ring1: coil(), boots: treads() });
    installPowers(w, hero, { ring2: coil(), boots: treads() });
    expect([hitHooksOf(w, hero).length, costHooksOf(w, hero).length, listeners(w)]).toEqual([hooks, costs, l1]);
    expect([probes.installs.get('penitents_coil'), probes.installs.get('gravewalkers_treads')]).toEqual([1, 1]);
    expect(abilityParam(hero, 'earthsplitter', 'length', 8)).toBe(12);
    // Unequip everything: no listener, hook, param, modifier or temp-more is left.
    w.events.emit('dodged', { entity: hero });
    expect([tempMoreOf(w, hero), hero.stats!.get('moveSpeed') > baseSheet[0]]).toEqual([1.6, true]);
    installPowers(w, hero, {});
    expect(installedPowers(w, hero)).toEqual([]);
    expect([hitHooksOf(w, hero).length, costHooksOf(w, hero).length, listeners(w)]).toEqual([0, 0, baseListeners]);
    expect([abilityParam(hero, 'earthsplitter', 'length', 8), tempMoreOf(w, hero)]).toEqual([8, 1]);
    expect(sheet(hero)).toEqual(baseSheet);
    // Procs are gone: the events do nothing any more.
    const n = log.dodges;
    w.events.emit('dodged', { entity: hero });
    expect(log.dodges).toBe(n);
  }));

  it('a power timer (kit after): the dodge buff ends 2 s later; uninstalling inside the window cancels the timer', () => withProbes(() => {
    const c = makeChamberWorld({ heroLevel: 20 });
    const { w } = c;
    const hero = c.hero!;
    const speed0 = hero.stats!.get('moveSpeed');
    installPowers(w, hero, { boots: treads() });
    w.events.emit('dodged', { entity: hero });
    expect(hero.stats!.get('moveSpeed')).toBeGreaterThan(speed0);
    expect(simTimerCount(w)).toBe(1);
    for (let i = 0; i < 119; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(log.speedEnded).toBe(0);
    for (let i = 0; i < 2; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect([log.speedEnded, hero.stats!.get('moveSpeed'), simTimerCount(w)]).toEqual([1, speed0, 0]);
    // Uninstall inside the window: the modifier goes with the power and the timer never fires.
    w.events.emit('dodged', { entity: hero });
    installPowers(w, hero, {});
    expect([simTimerCount(w), hero.stats!.get('moveSpeed')]).toEqual([0, speed0]);
    for (let i = 0; i < 180; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(log.speedEnded).toBe(1);
    // every(): a ticker fires on its period until removed.
    let ticks = 0;
    const h = every({ w, uid: 'x' }, 0.5, () => { ticks++; });
    for (let i = 0; i < 125; i++) stepWorld(w, emptyIntent(), SIM_DT);
    h.remove();
    for (let i = 0; i < 60; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(ticks).toBe(4);
    let once = 0;
    addSimTimer(w, 0, () => { once++; });
    stepWorld(w, emptyIntent(), SIM_DT);
    stepWorld(w, emptyIntent(), SIM_DT);
    expect(once).toBe(1);
  }));

  it('syncHeroPowers follows the equipped map applyLoadout publishes (equip, then unequip mid-run)', () => withProbes(() => {
    const c = makeChamberWorld({ heroLevel: 20 });
    const hero = c.hero!;
    const eq0 = { ...(hero.data['hero.equipped'] as Record<string, never>) };
    syncHeroPowers(c.w, hero);
    expect(installedPowers(c.w, hero)).toEqual([]);
    applyLoadout(hero, { ...eq0, ring1: coil() }, 20);
    syncHeroPowers(c.w, hero);
    expect(installedPowers(c.w, hero)).toEqual([coil().uid]);
    applyLoadout(hero, eq0, 20);
    syncHeroPowers(c.w, hero);
    expect([installedPowers(c.w, hero), hitHooksOf(c.w, hero).length]).toEqual([[], 0]);
  }));
});

describe('cooldowns survive unequip / re-equip, a world swap and a resume (the PowerClock, R9)', () => {
  const triggerPenance = (w: World, hero: Entity, foe: Entity): void => { dealDamage(w, foe, hero, blow()); };

  it('unequip and re-equip inside the armed window: still cooling down, ready again at arm + 8 s', () => withProbes(() => {
    const c = makeChamberWorld({ heroLevel: 20 });
    const { w } = c;
    const hero = c.hero!;
    const foe = foeOf(w, hero);
    installPowers(w, hero, { ring1: coil() });
    triggerPenance(w, hero, foe);
    expect(log.penance).toBe(1);
    const armedAt = w.time;
    installPowers(w, hero, {});
    for (let i = 0; i < 120; i++) stepWorld(w, emptyIntent(), SIM_DT);
    installPowers(w, hero, { ring1: coil() });
    triggerPenance(w, hero, foe);
    expect(log.penance).toBe(1);
    while (w.time < armedAt + PENANCE_SEC - 1e-6) stepWorld(w, emptyIntent(), SIM_DT);
    triggerPenance(w, hero, foe);
    expect(log.penance).toBe(2);
  }));

  it('a world swap (heroCarry → createHero with the carry → installPowers) and a resume (the carry through JSON) keep the remaining time', () => withProbes(() => {
    const a = makeChamberWorld({ heroLevel: 20 });
    const hero = a.hero!;
    const foe = foeOf(a.w, hero);
    installPowers(a.w, hero, { ring1: coil() });
    triggerPenance(a.w, hero, foe);
    for (let i = 0; i < 180; i++) stepWorld(a.w, emptyIntent(), SIM_DT); // 3 s pass: 5 s remain
    const carry = heroCarry(a.w, hero);
    const key = powerKey(coil().uid, 'penance');
    expect(carry.powerCooldowns[key]).toBeCloseTo(5, 6);
    for (const viaJson of [false, true]) {
      const c = viaJson ? JSON.parse(JSON.stringify(carry)) as typeof carry : carry;
      const b = makeChamberWorld({ heroLevel: 20, heroSpec: { carry: c } });
      const h2 = b.hero!;
      const f2 = foeOf(b.w, h2);
      installPowers(b.w, h2, { ring1: coil() });
      const n = log.penance;
      triggerPenance(b.w, h2, f2);
      expect(log.penance, `still cooling at t=0 (json ${viaJson})`).toBe(n);
      while (b.w.time < 5 - 1e-6) stepWorld(b.w, emptyIntent(), SIM_DT);
      triggerPenance(b.w, h2, f2);
      expect(log.penance, `ready at 5 s (json ${viaJson})`).toBe(n + 1);
    }
  }));

  it('cooldowns keep decaying in a world where the item is not worn (installPowers always makes the clock)', () => withProbes(() => {
    const a = makeChamberWorld({ heroLevel: 20 });
    installPowers(a.w, a.hero!, {});
    a.hero!.data['hero.powerCooldowns'] = { 'x:y': 4 };
    const b = makeChamberWorld({ heroLevel: 20, heroSpec: { carry: { ...heroCarry(a.w, a.hero!), powerCooldowns: { 'x:y': 4 } } } });
    installPowers(b.w, b.hero!, {});
    for (let i = 0; i < 60; i++) stepWorld(b.w, emptyIntent(), SIM_DT);
    expect(heroCarry(b.w, b.hero!).powerCooldowns['x:y']).toBeCloseTo(3, 6);
  }));
});

describe('the recursion guard across powers', () => {
  it('two powers reacting to each other\'s hits terminate: one power hit per trigger, all proc-tagged at depth ≥ 1', () => withProbes(() => {
    const c = makeChamberWorld({ heroLevel: 20 });
    const { w } = c;
    const hero = c.hero!;
    const foe = foeOf(w, hero);
    installPowers(w, hero, { ring1: coil(), boots: treads() });
    const specs: DamageSpec[] = [];
    w.events.on('damageTaken', (ev) => { specs.push(ev.spec); });
    // The hero's direct hit: Thunder (hitLanded) once, the commit echo once; neither power hit re-triggers anything.
    dealDamage(w, hero, foe, blow());
    // The foe's hit on the hero: penance once, its power hit back once.
    dealDamage(w, foe, hero, blow());
    expect([log.thunder, log.penance]).toEqual([1, 1]);
    const direct = specs.filter((s) => (s.procDepth ?? 0) === 0);
    const power = specs.filter((s) => (s.procDepth ?? 0) > 0);
    expect(direct).toHaveLength(2);
    expect(power).toHaveLength(3);
    expect(power.every((s) => s.tags.includes('proc') && (s.procDepth ?? 0) >= 1)).toBe(true);
    expect(w.events.droppedEvents).toBe(0);
    expect(procFiringsThisStep(w)).toBeLessThan(PROC_BUDGET_PER_STEP);
  }));
});

// ───────────────────────────── 2. the real powers ─────────────────────────────

describe('the 15 named powers installed together', () => {
  it('60 s of scripted combat: no dropped event, proc budget never saturated, proc tag ⇔ procDepth ≥ 1; uninstall = baseline', () => {
    expect(probes.map.size).toBe(0);
    const c = makeChamberWorld({ heroLevel: 20 });
    const { w } = c;
    const hero = c.hero!;
    hero.stats!.setBase('lifeRegen', 1e4);
    const baseListeners = listeners(w), baseSheet = sheet(hero);
    let procs = 0;
    const regs = SAMPLE_NAMED_NAMES.map((n) => {
      const item = sampleNamedItem(n);
      const base = powerInstallCtx(w, hero, item);
      const ctx: PowerInstallCtx = { ...base, hooks: { ...base.hooks, proc: (def) => { procs++; return base.hooks.proc(def); } } };
      powerOfItem(item)!.install(ctx);
      return ctx;
    });
    expect(listeners(w)).toBe(baseListeners + procs);
    const foes = [0, 1, 2, 3].map((k) => spawnFighter(w, { pos: { x: hero.pos.x + 1 + k * 0.4, y: hero.pos.y + (k % 2 ? 0.6 : -0.6) }, life: 1e5, poise: 300 }));
    let saturated = 0, bad = 0, hits = 0;
    w.events.on('damageTaken', (ev) => {
      hits++;
      const proc = ev.spec.tags.includes('proc'), deep = (ev.spec.procDepth ?? 0) >= 1;
      if (proc !== deep && !ev.spec.tags.includes('dot')) bad++;
    });
    for (let i = 0; i < 60 * 60; i++) {
      const it = emptyIntent();
      it.attackHeld = true;
      it.attackPressed = i % 20 === 0;
      it.abilityPressed[i % 3] = i % 90 === 0;
      it.abilityHeld[1] = (i % 300) < 120;
      it.dodgePressed = i % 240 === 0;
      if (hero.resource) hero.resource.current = Math.max(hero.resource.current, 60);
      stepWorld(w, it, SIM_DT);
      if (i % 30 === 0) for (const f of foes) if (f.alive) dealDamage(w, f, hero, blow({ base: { physical: 25 } }));
      if (procFiringsThisStep(w) >= PROC_BUDGET_PER_STEP) saturated++;
    }
    expect(hits).toBeGreaterThan(100);
    expect(w.events.droppedEvents).toBe(0);
    expect(saturated).toBe(0);
    expect(bad).toBe(0);
    // Uninstall as installPowers does: the registrar, then the kit state. (The world's own listeners — spawns, the loot
    // runtime — may have grown during the fight; only the powers' must be gone.)
    const before = listeners(w);
    for (const ctx of regs) { ctx.hooks.removeAll(); clearPowerState(hero, ctx.uid, w); }
    expect([hitHooksOf(w, hero).length, costHooksOf(w, hero).length]).toEqual([0, 0]);
    expect(simTimerCount(w)).toBe(0);
    expect(fieldsView(w)).toHaveLength(0);
    expect(listeners(w)).toBe(before - procs);
    expect(sheet(hero)).toEqual(baseSheet);
    expect(tempMoreOf(w, hero)).toBe(1);
  });
});

// ───────────────────────────── static power stats are item data (PowerSpec.stats) ─────────────────────────────

describe('static power stats (named.ts power.stats, applied by itemModifiers while worn)', () => {
  it('Girdle + 1 flask, Ninefold bleedChance + 0.25, Toll staggerPower × 1.25, Pyre burnChance = its roll; a carried 4th flask survives a swap', () => {
    const c = makeChamberWorld({ heroLevel: 20 });
    const hero = c.hero!;
    const eq0 = { ...(hero.data['hero.equipped'] as Record<string, never>) };
    const s0 = { pot: hero.player!.potionMax, bleed: hero.stats!.get('bleedChance'), stag: hero.stats!.get('staggerPower'), burn: hero.stats!.get('burnChance') };
    const pyre = sampleNamedItem('pyrePenitent');
    applyLoadout(hero, { ...eq0, belt: sampleNamedItem('drownedMonarch'), gloves: pyre }, 20);
    expect(hero.player!.potionMax).toBe(s0.pot + 1);
    expect(hero.stats!.get('burnChance')).toBeCloseTo(s0.burn + pyre.powerRolls!.burn / 100, 9);
    const axe = sampleNamedItem('ninefoldHunger');
    const axeBleed = itemModifierList(axe, 'weapon').filter((m) => m.stat === 'bleedChance');
    expect(axeBleed.map((m) => m.value)).toContain(0.25); // the power's line, beside the Great Axe's own implicit
    applyLoadout(hero, { ...eq0, weapon: axe }, 20);
    expect(hero.player!.potionMax).toBe(s0.pot);
    expect(hero.stats!.get('bleedChance')).toBeCloseTo(s0.bleed + axeBleed.reduce((a, m) => a + m.value, 0), 9);
    const maul = sampleNamedItem('lastVespers');
    expect(itemModifierList(maul, 'weapon')).toContainEqual({ stat: 'staggerPower', kind: 'increased', value: 0.25, source: 'eq:weapon' });
    applyLoadout(hero, { ...eq0, weapon: maul }, 20);
    expect(hero.stats!.get('staggerPower')).toBeGreaterThan(s0.stag * 1.25 - 1e-9);
    // The swap: a full 4-flask hero carries 4 into a new world wearing the Girdle (applyLoadout runs before applyCarry).
    applyLoadout(hero, { ...eq0, belt: sampleNamedItem('drownedMonarch') }, 20);
    hero.player!.potionCharges = hero.player!.potionMax;
    const carry = heroCarry(c.w, hero);
    const b = makeChamberWorld({ heroLevel: 20, heroSpec: { carry, equipped: { ...eq0, belt: sampleNamedItem('drownedMonarch') } } });
    expect(b.hero!.player!.potionCharges).toBe(s0.pot + 1);
  });
});

// ───────────────────────────── 3. ground fields (R10: damage ticks and pull) ─────────────────────────────

describe('sim/fields.ts updateFields: damage ticks, pull, onEnd', () => {
  const rift = (): DamageSpec => ({ base: { physical: 5 }, tags: ['dot', 'aoe', 'proc'], canCrit: false, stagger: 0, knockback: 0, unscaled: true, procDepth: 1 });

  it('a 3 s field ticking every 0.5 s hits each member of its hurt team inside the shape 6 times; others never', () => {
    const c = makeChamberWorld({ heroLevel: 20 });
    const { w } = c;
    const hero = c.hero!;
    const inside = spawnFighter(w, { pos: { x: hero.pos.x + 2, y: hero.pos.y }, life: 1000 });
    const outside = spawnFighter(w, { pos: { x: hero.pos.x + 2, y: hero.pos.y + 3 }, life: 1000 });
    const hp0 = hero.health!.hp;
    let ended = 0;
    addField(w, {
      kind: 'rift', owner: hero, hurts: 'enemy', duration: 3, tickEvery: 0.5, spec: rift(),
      shape: { kind: 'lane', from: { x: hero.pos.x, y: hero.pos.y }, dir: { x: 1, y: 0 }, length: 4, width: 1.4 },
      onEnd: () => { ended++; },
    });
    for (let i = 0; i < 60 * 4; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(1000 - inside.health!.hp).toBeCloseTo(30, 6);
    expect(outside.health!.hp).toBe(1000);
    expect(hero.health!.hp).toBe(hp0);
    expect([fieldsView(w).length, ended]).toEqual([0, 1]);
  });

  it('an environmental field (owner null, an ember lane on the hero) ticks only once live (startAt)', () => {
    const c = makeChamberWorld({ heroLevel: 20 });
    const { w } = c;
    const hero = c.hero!;
    hero.stats!.setBase('lifeRegen', 0);
    const hp0 = hero.health!.hp;
    addField(w, {
      kind: 'emberLane', owner: null, hurts: 'player', startAt: w.time + 1.2, duration: 3, tickEvery: 0.5,
      spec: { base: { fire: 4 }, tags: ['dot'], canCrit: false, stagger: 0, knockback: 0, unscaled: true },
      shape: { kind: 'circle', center: { x: hero.pos.x, y: hero.pos.y }, radius: 1 },
    });
    for (let i = 0; i < 60; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(hero.health!.hp).toBe(hp0);
    for (let i = 0; i < 60 * 4; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(hp0 - hero.health!.hp).toBeGreaterThan(0);
  });

  it("a pulling circle draws hurt-team bodies toward its centre (never the owner's team); a removed field does nothing", () => {
    const c = makeChamberWorld({ heroLevel: 20 });
    const { w } = c;
    const hero = c.hero!;
    const center = { x: hero.pos.x + 2.5, y: hero.pos.y };
    const foe = spawnFighter(w, { pos: { x: center.x + 2, y: center.y }, life: 1000 });
    const d0 = Math.hypot(foe.pos.x - center.x, foe.pos.y - center.y);
    const heroX = hero.pos.x;
    addField(w, { kind: 'mote', owner: hero, hurts: 'enemy', duration: 0.8, tickEvery: 0, spec: null, shape: { kind: 'circle', center, radius: 0.5 }, pull: { speed: 4, radius: 3 } });
    for (let i = 0; i < 48; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(Math.hypot(foe.pos.x - center.x, foe.pos.y - center.y)).toBeLessThan(d0 - 1);
    expect(hero.pos.x).toBeCloseTo(heroX, 6);
    const g = addField(w, { kind: 'rift', owner: hero, hurts: 'enemy', duration: 3, tickEvery: 0.5, spec: rift(), shape: { kind: 'circle', center: foe.pos, radius: 1 } });
    g.remove();
    const hp = foe.health!.hp;
    for (let i = 0; i < 60; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(foe.health!.hp).toBe(hp);
  });
});

describe('saved power rolls', () => {
  it('uses the same bounds for tooltips, combat hooks and loadout stats', () => {
    const { w, hero } = makeChamberWorld();
    const grasp = sampleNamedItem('pyrePenitent');
    const bastion = sampleNamedItem('lastBastion');
    delete grasp.powerRolls;
    expect(powerInstallCtx(w, hero!, grasp).rolls.burn).toBe(20);
    expect(describeItem(grasp).power?.rolls[0]?.value).toBe(20);
    expect(itemModifierList(grasp, 'gloves')).toContainEqual(expect.objectContaining({ stat: 'burnChance', value: 0.2 }));

    bastion.powerRolls = { cooldown: -1 };
    expect(powerInstallCtx(w, hero!, bastion).rolls.cooldown).toBe(30);
    expect(describeItem(bastion).power?.cooldowns[0]?.seconds).toBe(30);
  });
});
