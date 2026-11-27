/**
 * Riposte — the perfect dodge (creative-director decision D2, M1 polish round 2; src/sim/player/riposte.ts).
 *
 * An enemy hit (melee, projectile or area) that would deal ≥ 1 damage and is negated by GRAVE STEP
 * i-frames arms a riposte once per dodge: +12 Rage, FxEvent 'riposte' ready (until = time + 1.2), a
 * gold "Riposte" info text on the player. The next Grave Cleave step that lands is a guaranteed crit
 * with +50 % stagger and +30 ms hit-stop, then 'spent'; unused, the window 'expired's after 1.2 s.
 * Ruinous Leap's flight i-frames never arm it. The roll's start point counts as "where the hit would
 * have landed" while its i-frames run (dodgeGhost), so a strike the roll carried the body out of
 * still arms it.
 */
import { describe, expect, it } from 'vitest';
import { updateActions } from '../src/sim/actions';
import { GRAVE_CLEAVE, LEAP_SPEC } from '../src/sim/abilities/revenant';
import { dealDamage, updateVitals } from '../src/sim/combat';
import { updateAI } from '../src/sim/enemies/ai';
import { CLAW_ID } from '../src/sim/enemies/behaviours/swarmer';
import { GRACE_KEY, createEnemy } from '../src/sim/enemies/factory';
import { updatePhysics } from '../src/sim/physics';
import { createPlayer, updatePlayer } from '../src/sim/player';
import {
  RIPOSTE_COLOR, RIPOSTE_HITSTOP_MS, RIPOSTE_RAGE, RIPOSTE_STAGGER_MULT, RIPOSTE_WINDOW, riposteArmed, riposteUntil,
} from '../src/sim/player/riposte';
import { spawnProjectile } from '../src/sim/projectiles';
import { updateProjectiles } from '../src/sim/projectiles';
import { updateStatuses } from '../src/sim/status';
import { emptyIntent } from '../src/sim/types';
import type { DamageSpec, Entity, FxEvent, InputIntent } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { DT, fxOfType, makeWorld, spec } from './helpers/combatHarness';
import { worldHash } from './helpers/simHash';

/** Player + AI + combat systems, stepWorld order, without the director. */
function step(w: World, intent: InputIntent = emptyIntent(), ai = false): void {
  for (const e of w.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; }
  updatePlayer(w, intent, DT);
  if (ai) updateAI(w, DT);
  updateActions(w, DT);
  updateProjectiles(w, DT);
  updatePhysics(w, DT);
  updateStatuses(w, DT);
  updateVitals(w, DT);
  w.time += DT;
  w.cleanup();
  w.rebuildSpatial();
}

function run(w: World, seconds: number, intent: InputIntent | (() => InputIntent) = emptyIntent, ai = false): FxEvent[] {
  const fx: FxEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    step(w, typeof intent === 'function' ? intent() : intent, ai);
    fx.push(...w.drainFx());
  }
  return fx;
}

const dodge = (x = 1, y = 0): InputIntent => ({ ...emptyIntent(), dodgePressed: true, move: { x, y } });
const attack = (x = 1, y = 0): InputIntent => ({ ...emptyIntent(), attackPressed: true, attackHeld: true, aim: { x, y } });

/** A Hollow Revenant at (10, 10) facing +x and a dormant husk 1.4 u in front (it never acts by itself). */
function setup(seed = 7): { w: World; p: Entity; h: Entity } {
  const w = makeWorld(30, 30, seed);
  const p = createPlayer(w, { x: 10, y: 10 }, 'hollow');
  p.facing = 0;
  const h = createEnemy(w, 'husk', { x: 11.4, y: 10 }, { facing: Math.PI });
  h.ai!.mem[GRACE_KEY] = Infinity;
  w.drainFx();
  return { w, p, h };
}

const melee = (): DamageSpec => spec({ base: { physical: 12 }, tags: ['attack', 'melee'], abilityId: CLAW_ID });

function ripostes(fx: readonly FxEvent[]): Extract<FxEvent, { type: 'riposte' }>[] {
  return fxOfType(fx, 'riposte');
}

describe('Riposte: arming', () => {
  it('a melee hit negated by Grave Step i-frames arms it: +12 Rage, ready fx (until +1.2 s), gold "Riposte" text', () => {
    const { w, p, h } = setup();
    step(w, dodge());
    const rage = p.resource!.current;
    const now = w.time;
    const r = dealDamage(w, h, p, melee());
    expect(r!.evaded).toBe(true);
    expect(p.health!.hp).toBe(p.health!.max);
    expect(p.resource!.current).toBeCloseTo(rage + RIPOSTE_RAGE);
    const fx = w.drainFx();
    const ready = ripostes(fx);
    expect(ready).toEqual([{ type: 'riposte', entityId: p.id, phase: 'ready', pos: expect.any(Object), until: now + RIPOSTE_WINDOW }]);
    const text = fxOfType(fx, 'text');
    expect(text).toEqual([expect.objectContaining({ text: 'Riposte', kind: 'info', color: RIPOSTE_COLOR, entityId: p.id })]);
    expect(riposteArmed(w, p)).toBe(true);
    expect(riposteUntil(p)).toBeCloseTo(now + 1.2, 9);
  });

  it('an Ember Bolt dodged through arms it (projectile)', () => {
    const { w, p } = setup();
    const c = createEnemy(w, 'ash_cultist', { x: 16, y: 10 });
    c.ai!.mem[GRACE_KEY] = Infinity;
    const bolt = spec({ base: { fire: 12 }, tags: ['spell', 'ranged', 'projectile'] });
    spawnProjectile(w, c, { pos: { x: 12, y: 10 }, dir: { x: -1, y: 0 }, speed: 9, maxRange: 14, spec: bolt, visual: 'firebolt' });
    // Roll sideways just before the bolt arrives: it passes over the roll's start point during the i-frames.
    let fx: FxEvent[] = run(w, 0.12);
    fx = fx.concat(run(w, 0.3, () => (w.time < 0.13 ? dodge(0, 1) : emptyIntent())));
    expect(p.player!.stats.damageTaken).toBe(0);
    expect(ripostes(fx).map((f) => f.phase)).toEqual(['ready']);
  });

  it('an area hit (Ash Ring-like aoe) negated by the roll arms it', () => {
    const { w, p } = setup();
    const c = createEnemy(w, 'ash_cultist', { x: 16, y: 10 });
    c.ai!.mem[GRACE_KEY] = Infinity;
    step(w, dodge(0, 1));
    dealDamage(w, c, p, spec({ base: { fire: 18 }, tags: ['spell', 'aoe'] }));
    expect(ripostes(w.drainFx()).map((f) => f.phase)).toEqual(['ready']);
  });

  it('a real husk claw dodged out of at the last moment arms it (the roll began inside the cone)', () => {
    const { w, p, h } = setup();
    p.health!.max = p.health!.hp = 100000;
    h.ai!.mem[GRACE_KEY] = 0;
    const fx: FxEvent[] = [];
    let rolled = false;
    for (let i = 0; i < Math.round(3 / DT) && !rolled; i++) {
      const tg = w.telegraphs.find((t) => t.ownerId === h.id);
      // Roll away (out of the cone) once the decal is 0.15 s from full.
      const intent = tg && tg.start + tg.duration - w.time <= 0.15 ? dodge(-1, 0) : emptyIntent();
      if (intent.dodgePressed) rolled = true;
      step(w, intent, true);
      fx.push(...w.drainFx());
    }
    expect(rolled).toBe(true);
    fx.push(...run(w, 0.4, emptyIntent, true));
    expect(p.player!.stats.damageTaken).toBe(0);
    expect(ripostes(fx).map((f) => f.phase)).toContain('ready');
  });

  it('Ruinous Leap flight i-frames never arm it', () => {
    const { w, p, h } = setup();
    const i = emptyIntent();
    i.abilityPressed[0] = true;
    i.abilityAim[0] = { x: 0, y: 0.7 };
    step(w, i);
    expect(p.action?.spec.id).toBe(LEAP_SPEC.id);
    const r = dealDamage(w, h, p, melee());
    expect(r!.evaded).toBe(true);
    const fx = w.drainFx();
    expect(ripostes(fx)).toEqual([]);
    expect(fxOfType(fx, 'text').map((t) => t.text)).toEqual(['Evaded']);
    expect(riposteArmed(w, p)).toBe(false);
  });

  it('arms once per dodge: a second negated hit in the same roll shows "Evaded" and grants no Rage', () => {
    const { w, p, h } = setup();
    step(w, dodge());
    dealDamage(w, h, p, melee());
    const rage = p.resource!.current;
    w.drainFx();
    step(w);
    dealDamage(w, h, p, melee());
    const fx = w.drainFx();
    expect(ripostes(fx)).toEqual([]);
    expect(fxOfType(fx, 'text').map((t) => t.text)).toEqual(['Evaded']);
    expect(p.resource!.current).toBeLessThanOrEqual(rage);
    // A new roll arms it again (and refreshes the window).
    run(w, 1.7);
    w.drainFx();
    step(w, dodge(-1, 0));
    dealDamage(w, h, p, melee());
    expect(ripostes(w.drainFx()).map((f) => f.phase)).toEqual(['ready']);
  });

  it('ignores DoT ticks, friendly hits and hits that would deal < 1 damage', () => {
    const { w, p, h } = setup();
    step(w, dodge());
    dealDamage(w, h, p, spec({ base: { fire: 6 }, tags: ['dot'], unscaled: true }));
    dealDamage(w, p, p, melee());
    dealDamage(w, h, p, spec({ base: { physical: 0.4 }, tags: ['attack', 'melee'] }));
    expect(ripostes(w.drainFx())).toEqual([]);
    expect(riposteArmed(w, p)).toBe(false);
  });

  it('an ordinary hit outside the roll does nothing special', () => {
    const { w, p, h } = setup();
    dealDamage(w, h, p, melee());
    expect(ripostes(w.drainFx())).toEqual([]);
    expect(p.health!.hp).toBeLessThan(p.health!.max);
  });
});

describe('Riposte: the ghost never grants immunity (QA round 2)', () => {
  it('rolling straight ALONG a bolt path: the ghost arms the riposte, but the bolt still hits the real body after the i-frames', () => {
    const w = makeWorld(40, 20, 3);
    const p = createPlayer(w, { x: 10, y: 10 }, 'hollow');
    const c = createEnemy(w, 'ash_cultist', { x: 2, y: 10 });
    c.ai!.mem[GRACE_KEY] = Infinity;
    w.drainFx();
    const bolt = spec({ base: { fire: 12 }, tags: ['spell', 'ranged', 'projectile'] });
    // A 9 u/s bolt 1.2 u behind the player, flying +x; the player rolls +x (faster than the bolt) and stops.
    spawnProjectile(w, c, { pos: { x: 8.8, y: 10 }, dir: { x: 1, y: 0 }, speed: 9, maxRange: 14, spec: bolt, visual: 'firebolt' });
    const fx = run(w, 1.5, () => (w.time < DT / 2 ? dodge(1, 0) : emptyIntent()));
    expect(ripostes(fx).map((f) => f.phase)).toContain('ready');
    expect(p.player!.stats.damageTaken).toBeGreaterThan(0);
  });

  it('rolling straight down a Gorehound charge lane: the hound still runs into the real body after the i-frames', () => {
    const w = makeWorld(40, 20, 5);
    const p = createPlayer(w, { x: 10, y: 10 }, 'hollow');
    p.health!.max = p.health!.hp = 10000;
    const g = createEnemy(w, 'gorehound', { x: 5.5, y: 10 }, { facing: 0 });
    w.drainFx();
    const fx: FxEvent[] = [];
    let rolled = false;
    let dash: unknown = null;
    for (let i = 0; i < Math.round(9 / DT); i++) {
      const dashing = !!g.action && g.action.data.dashFrom !== undefined;
      let intent = emptyIntent();
      if (!rolled && dashing) { intent = dodge(Math.cos(g.facing), Math.sin(g.facing)); rolled = true; dash = g.action; }
      // Judge this one charge only (a later charge could hit anyway).
      if (rolled && g.action !== dash) break;
      step(w, intent, true);
      fx.push(...w.drainFx());
    }
    expect(rolled).toBe(true);
    expect(ripostes(fx).map((f) => f.phase)).toContain('ready');
    expect(p.player!.stats.damageTaken).toBeGreaterThan(0);
  });

  it('a ghost evasion (the strike never reached the real body) shows no "Evaded" text', () => {
    const { w, p, h } = setup();
    p.health!.max = p.health!.hp = 100000;
    // The roll's riposte is already used by a real-body evasion.
    step(w, dodge(-1, 0));
    dealDamage(w, h, p, melee());
    expect(ripostes(w.drainFx()).map((f) => f.phase)).toEqual(['ready']);
    run(w, 0.05);
    w.drainFx();
    // A bolt crossing only the roll's start point (never the body) later in the same roll: nothing over the Revenant.
    const c = createEnemy(w, 'ash_cultist', { x: 10, y: 16 });
    c.ai!.mem[GRACE_KEY] = Infinity;
    const bolt = spec({ base: { fire: 12 }, tags: ['spell', 'ranged', 'projectile'] });
    spawnProjectile(w, c, { pos: { x: 10, y: 11 }, dir: { x: 0, y: -1 }, speed: 30, maxRange: 3, spec: bolt, visual: 'firebolt' });
    const fx = run(w, 0.1);
    expect(p.pos.x).toBeLessThan(10 - p.radius - 0.3);
    expect(fxOfType(fx, 'text').filter((t) => t.entityId === p.id)).toEqual([]);
    expect(p.player!.stats.damageTaken).toBe(0);
  });
});

describe('Riposte: the window', () => {
  it('expires 1.2 s later when no Grave Cleave lands', () => {
    const { w, p, h } = setup();
    step(w, dodge(-1, 0));
    dealDamage(w, h, p, melee());
    const start = w.time;
    w.drainFx();
    const fx = run(w, 1.4);
    const expired = ripostes(fx);
    expect(expired.map((f) => f.phase)).toEqual(['expired']);
    expect(riposteArmed(w, p)).toBe(false);
    expect(w.time - start).toBeGreaterThanOrEqual(RIPOSTE_WINDOW);
  });

  it('the next cleave hit is a guaranteed crit with +50 % stagger and +30 ms hit-stop, then "spent"', () => {
    const { w, p, h } = setup();
    p.stats!.setBase('critChance', 0); // no natural crits: the crit must come from the riposte
    step(w, dodge(0, 1));
    dealDamage(w, h, p, melee());
    run(w, 0.4); // roll out (+y 4.2 u)
    // Walk back beside the husk, then swing.
    p.pos.x = 10; p.pos.y = 10; p.facing = 0;
    w.drainFx();
    const poiseBefore = h.poise!.current;
    let hitstop = 0;
    const crits: boolean[] = [];
    w.events.on('hitLanded', (ev) => { if (ev.source === p) { crits.push(ev.result.crit); hitstop = Math.max(hitstop, w.hitstop); } });
    const fx = run(w, 0.3, attack());
    expect(crits).toEqual([true]);
    const s1 = GRAVE_CLEAVE.steps[0];
    expect(poiseBefore - h.poise!.current).toBeCloseTo(s1.stagger * RIPOSTE_STAGGER_MULT, 6);
    // Light sweep: 0 ms + riposte 30 ms + crit 25 ms.
    expect(hitstop).toBeCloseTo((s1.hitstopMs + RIPOSTE_HITSTOP_MS + 25) / 1000, 6);
    expect(ripostes(fx).map((f) => f.phase)).toEqual(['spent']);
    expect(riposteArmed(w, p)).toBe(false);
    // The following swing is ordinary again.
    run(w, 0.6, attack());
    expect(crits).toEqual([true, false]);
  });

  it('a slam riposte is capped by the world hit-stop cap (70 + 30 + 25 → 120 ms)', () => {
    const { w, p, h } = setup();
    h.health!.max = h.health!.hp = 10000;
    p.player!.comboStep = 2; // next swing: Sundering Slam
    step(w, dodge(0, 1));
    dealDamage(w, h, p, melee());
    run(w, 0.4);
    p.pos.x = 10; p.pos.y = 10; p.facing = 0;
    p.player!.comboStep = 2;
    let hitstop = 0;
    w.events.on('hitLanded', (ev) => { if (ev.source === p) hitstop = Math.max(hitstop, w.hitstop); });
    run(w, 0.5, attack());
    expect(hitstop).toBeCloseTo(0.12, 6);
  });

  it('closes with "expired" when the Revenant dies with the window armed (QA round 2: ready = spent + expired)', () => {
    const { w, p, h } = setup();
    step(w, dodge(-1, 0));
    dealDamage(w, h, p, melee());
    expect(riposteArmed(w, p)).toBe(true);
    run(w, 0.4);
    w.drainFx();
    dealDamage(w, h, p, spec({ base: { physical: 100000 }, tags: ['attack', 'melee'] }));
    expect(p.alive).toBe(false);
    const fx = w.drainFx().concat(run(w, 1.5));
    expect(ripostes(fx).map((f) => f.phase)).toEqual(['expired']);
    expect(riposteUntil(p)).toBe(0);
  });

  it('a whiffed swing does not spend it', () => {
    const { w, p, h } = setup();
    step(w, dodge(0, 1));
    dealDamage(w, h, p, melee());
    run(w, 0.4);
    w.drainFx();
    // Swing at empty air (facing away from the husk).
    p.facing = Math.PI;
    const fx = run(w, 0.4, attack(-1, 0));
    expect(ripostes(fx)).toEqual([]);
    expect(riposteArmed(w, p)).toBe(true);
  });
});

describe('Riposte: determinism', () => {
  it('the same seed and input script give the same world, fx and riposte phases', () => {
    const script = (n: number): InputIntent => (n === 5 ? dodge(0, 1) : n > 30 && n < 80 ? attack() : emptyIntent());
    const once = (): { hash: string; phases: string[]; rng: number } => {
      const { w, p, h } = setup(42);
      const phases: string[] = [];
      for (let n = 0; n < 150; n++) {
        step(w, script(n));
        if (n === 6) dealDamage(w, h, p, melee());
        if (n === 25) { p.pos.x = 10; p.pos.y = 10; }
        for (const f of w.drainFx()) if (f.type === 'riposte') phases.push(f.phase);
      }
      return { hash: worldHash(w), phases, rng: w.rng.state };
    };
    const a = once(), b = once();
    expect(a).toEqual(b);
    expect(a.phases).toEqual(['ready', 'spent']);
  });

  it('detecting a riposte never draws from world.rng', () => {
    const { w, p, h } = setup(3);
    step(w, dodge());
    const before = w.rng.state;
    dealDamage(w, h, p, spec({ base: { physical: 12 }, tags: ['attack', 'melee'], canCrit: true }));
    expect(riposteArmed(w, p)).toBe(true);
    expect(w.rng.state).toBe(before);
  });
});
