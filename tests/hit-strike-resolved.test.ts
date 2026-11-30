/**
 * 'strikeResolved' emitters (ruling R14, SPEC §2.3, §3.8, §6.9; stream A Inc 2): one emit per strike resolution, also
 * with 0 hits — Grave Cleave steps 1–2 at the caster, Sundering Slam at its circle centre, Ruinous Leap at the landing
 * point, Earthsplitter once per fissure segment at the segment centre, Reaping Gale once per damage tick at the caster.
 * `tags` are the strike's own ('slam' on Slam, Leap, Earthsplitter); `hits` = targets damaged.
 */
import { describe, expect, it } from 'vitest';
import { EARTHSPLITTER } from '../src/sim/abilities/revenant/tuning';
import { castSlot } from '../src/sim/player/slots';
import { SIM_DT, stepWorld } from '../src/sim/step';
import type { GameEvents, InputIntent } from '../src/sim/types';
import { emptyIntent } from '../src/sim/types';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { spawnFighter } from './helpers/combatHarness';

type Ev = GameEvents['strikeResolved'];

function world(seed = 3) {
  const { w, hero } = makeDungeonWorld({ seed });
  const evs: Ev[] = [];
  w.events.on('strikeResolved', (e) => { evs.push({ ...e, pos: { ...e.pos }, tags: [...e.tags] }); });
  return { w, hero: hero!, evs };
}

const run = (w: ReturnType<typeof world>['w'], n: number, intent: (i: number) => Partial<InputIntent> = () => ({})): void => {
  for (let i = 0; i < n; i++) stepWorld(w, { ...emptyIntent(), ...intent(i) }, SIM_DT);
};

describe('strikeResolved (R14)', () => {
  it('Grave Cleave: one per swing; sweeps at the caster, the slam 1.2 u ahead with the slam tag; also with 0 hits', () => {
    const { w, hero, evs } = world();
    hero.facing = 0;
    run(w, 150, (i) => ({ attackHeld: true, attackPressed: i === 0, aim: { x: 1, y: 0 } }));
    const cleave = evs.filter((e) => e.abilityId === 'grave_cleave');
    expect(cleave.length).toBeGreaterThanOrEqual(3);
    const [a, b, c] = cleave;
    expect(a.tags).toEqual(['attack', 'melee', 'basic']);
    expect(b.tags).toEqual(['attack', 'melee', 'basic']);
    expect(c.tags).toContain('slam');
    expect([a.hits, b.hits, c.hits]).toEqual([0, 0, 0]);
    expect(a.source).toBe(hero);
    // The hero stands still (no target to lunge at): sweeps resolve at the hero, the slam 1.2 u ahead.
    expect(a.pos.x).toBeCloseTo(hero.pos.x, 6);
    expect(c.pos.x).toBeCloseTo(hero.pos.x + 1.2, 6);
    expect(c.pos.y).toBeCloseTo(hero.pos.y, 6);
  });

  it('hits counts the targets damaged', () => {
    const { w, hero, evs } = world(4);
    spawnFighter(w, { pos: { x: hero.pos.x + 1.2, y: hero.pos.y }, life: 10_000 });
    spawnFighter(w, { pos: { x: hero.pos.x + 1.4, y: hero.pos.y + 0.6 }, life: 10_000 });
    hero.facing = 0;
    run(w, 40, (i) => ({ attackHeld: true, attackPressed: i === 0, aim: { x: 1, y: 0 } }));
    expect(evs.find((e) => e.abilityId === 'grave_cleave')!.hits).toBe(2);
  });

  it('Ruinous Leap: once, at the landing point, tagged slam', () => {
    const { w, hero, evs } = world();
    hero.facing = 0;
    expect(castSlot(w, hero, 0, null, null)).toBe('done');
    run(w, 60);
    const leap = evs.filter((e) => e.abilityId === 'ruinous_leap');
    expect(leap).toHaveLength(1);
    expect(leap[0].tags).toContain('slam');
    expect(leap[0].pos.x).toBeCloseTo(hero.pos.x, 6);
    expect(leap[0].pos.y).toBeCloseTo(hero.pos.y, 6);
  });

  it('Earthsplitter: once per fissure segment at the segment centre, tagged slam, even through empty air', () => {
    const { w, hero, evs } = world();
    hero.resource!.current = 100;
    hero.facing = 0;
    const x0 = hero.pos.x, y0 = hero.pos.y;
    expect(castSlot(w, hero, 2, { x: 1, y: 0 }, null)).toBe('done');
    run(w, 90);
    const seg = evs.filter((e) => e.abilityId === 'earthsplitter');
    expect(seg).toHaveLength(EARTHSPLITTER.segments);
    for (const s of seg) { expect(s.tags).toContain('slam'); expect(s.hits).toBe(0); expect(s.pos.y).toBeCloseTo(y0, 6); }
    const len = (seg[1].pos.x - seg[0].pos.x);
    expect(len).toBeGreaterThan(0);
    expect(seg[0].pos.x - x0).toBeCloseTo(len / 2, 6);
  });

  it('Reaping Gale: one per damage tick (the tap once; a channel once per tick)', () => {
    const tap = world();
    tap.hero.resource!.current = 100;
    expect(castSlot(tap.w, tap.hero, 1, null, null)).toBe('done');
    run(tap.w, 60);
    expect(tap.evs.filter((e) => e.abilityId === 'reaping_gale')).toHaveLength(1);
    const ch = world();
    ch.hero.resource!.current = 100;
    run(ch.w, 60, (i) => ({ abilityPressed: [false, i === 0, false], abilityHeld: [false, true, false] }));
    const ticks = ch.evs.filter((e) => e.abilityId === 'reaping_gale');
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    for (const t of ticks) expect(t.tags).not.toContain('slam');
  });
});
