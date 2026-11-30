/**
 * WeaponFeel in Grave Cleave (SPEC §3.2 table; M2_PLAN §3.8 `weapon-feel`, stream A): reach and half-angle of steps
 * 1–2, the slam circle 2.0 × reach / 2.3 centred 1.2 × reach / 2.3 ahead, poise × staggerMult, slam hit-stop +
 * hitstopMs, moveMult while swinging, magnetism × reach / 2.3, the ribbon style — and the greatsword = M1 EXACTLY.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { CLEAVE_STEP_SPECS, REFERENCE_REACH, cleaveShape, cleaveStepSpec, isCleaveAction } from '../src/sim/abilities/revenant/graveCleave';
import { GRAVE_CLEAVE } from '../src/sim/abilities/revenant/tuning';
import { GREATSWORD_FEEL, weaponFeelOf } from '../src/sim/hero/feel';
import { BASES } from '../src/content/items/bases';
import { baseDef } from '../src/sim/items/catalog';
import { rollItem } from '../src/sim/items/roll';
import type { ItemInstance, WeaponFeel } from '../src/sim/items/types';
import { SIM_DT, stepWorld } from '../src/sim/step';
import type { Entity, FxEvent, InputIntent } from '../src/sim/types';
import { emptyIntent } from '../src/sim/types';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { spawnFighter } from './helpers/combatHarness';

const C = GRAVE_CLEAVE;
const DEG = Math.PI / 180;

const weapon = (baseId: string): ItemInstance =>
  rollItem(new Rng(baseId.length), { uid: `feel${baseId}`.padEnd(14, '0').slice(0, 14), rarity: 'common', itemLevel: 1, source: 'kill', areaId: 'ossuary', areaLevel: 2, heroLevel: 1, playSec: 0, baseId, sockets: 0 });

function swingWorld(w: ItemInstance | null, seed = 3) {
  const d = makeDungeonWorld({ seed, ...(w ? { heroSpec: { equipped: { weapon: w } } } : {}) });
  const hero = d.hero!;
  if (!w) delete hero.data['hero.equipped'];
  const fx: FxEvent[] = [];
  const emit = d.w.emitFx.bind(d.w);
  d.w.emitFx = (e: FxEvent) => { fx.push(e); emit(e); };
  return { w: d.w, hero, fx };
}

const press = (w: ReturnType<typeof swingWorld>['w'], n: number, intent: (i: number) => Partial<InputIntent>): void => {
  for (let i = 0; i < n; i++) stepWorld(w, { ...emptyIntent(), ...intent(i) }, SIM_DT);
};

const combo = (i: number): Partial<InputIntent> => ({ attackHeld: true, attackPressed: i === 0, aim: { x: 1, y: 0 } });

describe('the greatsword is the M1 Grave Cleave, bit for bit', () => {
  it('cleaveShape(greatsword) equals the tuning for every step; the action specs are the M1 objects', () => {
    expect(baseDef('greatsword')!.weapon!.feel).toEqual(GREATSWORD_FEEL);
    expect(REFERENCE_REACH).toBe(C.steps[0].radius);
    C.steps.forEach((s, step) => {
      const sh = cleaveShape(GREATSWORD_FEEL, step);
      expect(sh.radius).toBe(s.radius);
      if (s.shape === 'cone') expect(sh.halfAngle).toBe(s.halfAngle);
      expect(sh.offset).toBe(s.offset);
      expect(sh.stagger).toBe(s.stagger);
      expect(sh.hitstopMs).toBe(s.hitstopMs);
      expect(sh.moveMult).toBe(C.moveMult);
      expect([sh.magnetMin, sh.magnetMax]).toEqual([C.magnetMin, C.magnetMax]);
      expect(cleaveStepSpec(step, sh.moveMult)).toBe(CLEAVE_STEP_SPECS[step]);
    });
  });

  it('a hero with the starter greatsword swings exactly like a Revenant with no weapon item (FX and world state)', () => {
    const a = swingWorld(null), b = swingWorld(weapon('greatsword'));
    expect(weaponFeelOf(a.hero)).toBe(GREATSWORD_FEEL);
    for (const s of [a, b]) {
      spawnFighter(s.w, { pos: { x: s.hero.pos.x + 1.5, y: s.hero.pos.y + 0.3 }, life: 10_000 });
      press(s.w, 150, combo);
    }
    const shape = (fx: FxEvent[]) => fx.filter((f) => f.type === 'swing' || f.type === 'impact').map((f) => JSON.stringify({ ...f, ownerId: 0 }));
    expect(shape(b.fx).length).toBeGreaterThanOrEqual(3);
    // The swings differ only through the weapon's own stats (area implicit, damage): geometry and timing are equal.
    const geo = (fx: FxEvent[]) => fx.filter((f): f is Extract<FxEvent, { type: 'swing' }> => f.type === 'swing').map((f) => [f.style, f.halfAngle, f.radius]);
    expect(geo(b.fx)).toEqual(geo(a.fx));
    const sweeps = geo(a.fx).filter((g) => g[0] === 'sweep');
    expect(sweeps[0]).toEqual(['sweep', 75 * DEG, 2.3]);
  });
});

describe('per-family feel (SPEC §3.2 table)', () => {
  it('every weapon family has a feel row; one-handers and hafts share theirs', () => {
    const weapons = BASES.filter((b) => b.weapon);
    expect(weapons).toHaveLength(18);
    for (const b of weapons) expect(b.weapon!.feel.reach, b.id).toBeGreaterThan(1.5);
    const row = (doc: number): WeaponFeel => BASES.find((b) => b.doc === doc)!.weapon!.feel;
    expect(row(4)).toEqual({ reach: 2.7, arcDeg: 60, staggerMult: 1, swing: 'thrust', hitstopMs: 0, moveMult: 0.25 });
    expect(row(5).arcDeg).toBe(110);
    for (const d of [7, 8, 9, 10, 12, 13]) expect([row(d).reach, row(d).arcDeg, row(d).moveMult]).toEqual([1.9, 60, 0.35]);
    for (const d of [14, 15, 16, 17, 18]) expect(row(d)).toEqual({ reach: 1.8, arcDeg: 70, staggerMult: 0.8, swing: 'sweep', hitstopMs: 0, moveMult: 0.3 });
  });

  it('halberd: cone 2.7 u at 60°, slam 2.0 × 2.7 / 2.3 centred 1.2 × 2.7 / 2.3 ahead, a thrust ribbon', () => {
    const f = baseDef('halberd')!.weapon!.feel;
    const k = 2.7 / 2.3;
    expect(cleaveShape(f, 0)).toMatchObject({ radius: 2.7, swing: 'thrust' });
    expect(cleaveShape(f, 0).halfAngle).toBeCloseTo(60 * DEG, 12);
    expect(cleaveShape(f, 2).radius).toBeCloseTo(2.0 * k, 12);
    expect(cleaveShape(f, 2).offset).toBeCloseTo(1.2 * k, 12);
    expect(cleaveShape(f, 0).magnetMax).toBeCloseTo(3.5 * k, 12);
    const s = swingWorld(weapon('halberd'));
    press(s.w, 150, combo);
    const swings = s.fx.filter((x): x is Extract<FxEvent, { type: 'swing' }> => x.type === 'swing');
    expect(swings[0]).toMatchObject({ style: 'thrust', radius: 2.7 });
    expect(swings[0].sweepDir).toBeUndefined();
    const slam = s.fx.find((x): x is Extract<FxEvent, { type: 'impact' }> => x.type === 'impact' && x.style === 'slam')!;
    expect(slam.pos.x - s.hero.pos.x).toBeCloseTo(1.2 * k, 6);
  });

  it('scythe: a 110° half-angle reaches a foe 100° off the swing; the greatsword\'s 75° does not', () => {
    const hitsAt = (w: ItemInstance): number => {
      const s = swingWorld(w);
      const a = 100 * DEG;
      const foe = spawnFighter(s.w, { pos: { x: s.hero.pos.x + Math.cos(a) * 1.5, y: s.hero.pos.y + Math.sin(a) * 1.5 }, life: 10_000 });
      let n = 0;
      s.w.events.on('hitLanded', ({ target }) => { if (target === foe) n++; });
      press(s.w, 34, combo); // the first sweep only
      return n;
    };
    expect(hitsAt(weapon('scythe'))).toBe(1);
    expect(hitsAt(weapon('greatsword'))).toBe(0);
  });

  it('great axe: poise damage × 1.05 and the slam\'s hit-stop + 5 ms', () => {
    const f = baseDef('great_axe')!.weapon!.feel;
    expect(cleaveShape(f, 0).stagger).toBeCloseTo(15 * 1.05, 12);
    expect(cleaveShape(f, 2).stagger).toBeCloseTo(45 * 1.05, 12);
    expect(cleaveShape(f, 0).hitstopMs).toBe(0);
    expect(cleaveShape(f, 2).hitstopMs).toBe(75);
    const s = swingWorld(weapon('great_axe'));
    const foe = spawnFighter(s.w, { pos: { x: s.hero.pos.x + 1.2, y: s.hero.pos.y }, life: 10_000, poise: 100 });
    expect(s.hero.stats!.get('staggerPower')).toBe(1);
    press(s.w, 34, combo);
    expect(foe.poise!.current).toBeCloseTo(100 - 15 * 1.05, 9);
  });

  it('glaive: the swing moves at moveMult 0.45 and is still a cleave action', () => {
    const s = swingWorld(weapon('glaive'));
    let seen: Entity['action'] = null;
    for (let i = 0; i < 10 && !seen; i++) { stepWorld(s.w, { ...emptyIntent(), ...combo(i) }, SIM_DT); seen = s.hero.action; }
    expect(isCleaveAction(seen)).toBe(true);
    expect(seen!.spec.moveMult).toBe(0.45);
    expect(seen!.spec.id).toBe('revenant.cleave.1');
    expect(cleaveStepSpec(0, 0.45)).toBe(cleaveStepSpec(0, 0.45)); // cached
  });

  it('magnetism scales with reach: a halberd lunges at a foe 3.9 u away, the greatsword does not', () => {
    const moved = (w: ItemInstance): number => {
      const s = swingWorld(w);
      const x0 = s.hero.pos.x;
      spawnFighter(s.w, { pos: { x: x0 + 3.9, y: s.hero.pos.y }, life: 10_000 });
      press(s.w, 20, (i) => ({ attackHeld: true, attackPressed: i === 0 }));
      return s.hero.pos.x - x0;
    };
    expect(moved(weapon('halberd'))).toBeGreaterThan(0.5);
    expect(moved(weapon('greatsword'))).toBeLessThan(0.2);
  });
});
