/**
 * Area-level enemy scaling (SPEC §5.5; M2_PLAN §2.8 B): `applyAreaLevel` (source 'area') inside `createEnemy`
 * before the elite package and before `maxLife` becomes `health`; `rank`; summons inherit their caller's area;
 * lab spawns (no `areaLevel`) are exactly the M1 enemies and draw the same RNG.
 */
import { describe, expect, it } from 'vitest';
import { ENEMIES } from '../src/content/enemies';
import { AREA_SOURCE, ELITE_XP_MULT, applyAreaLevel, areaFactors } from '../src/sim/enemies/elites';
import { AREA_LEVEL_KEY, createEnemy, enemyAreaLevel } from '../src/sim/enemies/factory';
import { Stats, moreMultiplier } from '../src/sim/stats';
import type { Entity } from '../src/sim/types';
import { World, emptyMap } from '../src/sim/world';
import { REPO_ROOT, fs, path } from './helpers/node';

const RESISTS = ['resFire', 'resCold', 'resLightning', 'resVoid', 'resPoison'] as const;

function spawn(defId: string, opts: Parameters<typeof createEnemy>[3] = {}, seed = 7): { w: World; e: Entity } {
  const w = new World(emptyMap(20, 20), seed);
  const e = createEnemy(w, defId, { x: 10, y: 10 }, { spawnStyle: 'none', announce: false, ...opts });
  return { w, e };
}

describe('areaFactors / applyAreaLevel (SPEC §5.5 table)', () => {
  const TABLE: [number, number, number, number][] = [
    // area, life ×, damage ×, armour ×
    [2, 1.15, 1.18, 1.10], [5, 1.60, 1.72, 1.40], [8, 2.05, 2.26, 1.70], [11, 2.50, 2.80, 2.00], [14, 2.95, 3.34, 2.30], [16, 3.25, 3.70, 2.50],
  ];
  for (const [a, life, dmg, arm] of TABLE) {
    it(`area ${a}: life × ${life}, damage × ${dmg}, armour × ${arm}, resistances + ${Math.floor(a / 3)} %`, () => {
      const f = areaFactors(a);
      expect(f.life).toBeCloseTo(life, 10);
      expect(f.damage).toBeCloseTo(dmg, 10);
      expect(f.armour).toBeCloseTo(arm, 10);
      expect(f.resist).toBeCloseTo(Math.floor(a / 3) * 0.01, 10);
    });
  }

  it('area 1 (the M1 stats) and below add nothing; the resistance bonus caps at 25 %', () => {
    const s = new Stats({ maxLife: 100, armor: 10 });
    applyAreaLevel(s, 1);
    applyAreaLevel(s, 0);
    expect(s.get('maxLife')).toBe(100);
    expect(s.get('armor')).toBe(10);
    expect(s.breakdown('maxLife').more).toEqual([]);
    expect(areaFactors(300).resist).toBe(0.25);
  });

  it('every modifier is a more (life / damage / armour) or flat (resistances) modifier with source "area"', () => {
    const s = new Stats({ maxLife: 100, armor: 10, resFire: 0.5 });
    applyAreaLevel(s, 9);
    expect(s.get('maxLife')).toBeCloseTo(100 * 2.2, 9);
    expect(s.get('armor')).toBeCloseTo(10 * 1.8, 9);
    expect(moreMultiplier(s, 'damage')).toBeCloseTo(1 + 0.18 * 8, 9);
    expect(s.get('resFire')).toBeCloseTo(0.53, 9);
    for (const r of RESISTS) expect(s.breakdown(r).flat).toBeCloseTo(0.03, 9);
    expect(s.breakdown('maxLife').more).toHaveLength(1);
    s.removeBySource(AREA_SOURCE);
    expect(s.get('maxLife')).toBe(100);
    expect(s.get('armor')).toBe(10);
    expect(moreMultiplier(s, 'damage')).toBe(1);
    expect(s.get('resFire')).toBe(0.5);
    for (const r of RESISTS) expect(s.breakdown(r).flat).toBe(0);
  });
});

describe('createEnemy with areaLevel and rank (SPEC §5.5)', () => {
  it('applies area scaling before health is filled: life, armour, damage, resistances', () => {
    for (const defId of ['husk', 'grave_knight', 'ash_cultist', 'gorehound', 'bone_caller']) {
      const def = ENEMIES[defId];
      const { e } = spawn(defId, { areaLevel: 5 });
      expect(e.health!.max, defId).toBeCloseTo(def.maxLife * 1.6, 9);
      expect(e.health!.hp, defId).toBe(e.health!.max);
      expect(e.stats!.get('armor'), defId).toBeCloseTo(def.armor * 1.4, 9);
      expect(moreMultiplier(e.stats!, 'damage'), defId).toBeCloseTo(1.72, 9);
      expect(e.stats!.get('resCold'), defId).toBeCloseTo(0.01, 9);
      expect(enemyAreaLevel(e)).toBe(5);
      expect(e.data[AREA_LEVEL_KEY]).toBe(5);
    }
    const { e: cultist } = spawn('ash_cultist', { areaLevel: 4 });
    expect(cultist.stats!.get('resFire')).toBeCloseTo(0.5 + 0.01, 9);
  });

  it('elites keep the M1 package on top of area scaling; rank is copied from the options', () => {
    const { e } = spawn('husk', { areaLevel: 5, elite: true, modifier: 'ironclad', rank: 'elite' });
    expect(e.health!.max).toBeCloseTo(34 * 1.6 * 2.5, 9);
    expect(moreMultiplier(e.stats!, 'damage')).toBeCloseTo(1.72 * 1.6, 9);
    expect(e.stats!.get('armor')).toBeCloseTo(5 * 1.4 * 2, 9);
    expect(e.rank).toBe('elite');
    expect(e.xp).toBe(ENEMIES.husk.xp * ELITE_XP_MULT); // XP area scaling is applied when it is granted (SPEC §5.2)
    const { e: n } = spawn('grave_knight', { areaLevel: 3, rank: 'normal' });
    expect(n.rank).toBe('normal');
    expect(n.xp).toBe(ENEMIES.grave_knight.xp);
  });

  it('a Bone Caller\'s summons inherit its area level; lab summons stay M1', () => {
    const { w, e: caller } = spawn('bone_caller', { areaLevel: 4 });
    const s = createEnemy(w, 'husk', { x: 12, y: 10 }, { spawnStyle: 'rise', summonerId: caller.id });
    expect(enemyAreaLevel(s)).toBe(4);
    expect(s.health!.max).toBeCloseTo(34 * 1.45, 9);
    expect(s.rank).toBeUndefined();
    const { w: lw, e: labCaller } = spawn('bone_caller');
    const ls = createEnemy(lw, 'husk', { x: 12, y: 10 }, { spawnStyle: 'rise', summonerId: labCaller.id });
    expect(enemyAreaLevel(ls)).toBeUndefined();
    expect(ls.health!.max).toBe(34);
  });

  it('training dummies are never scaled', () => {
    const { e } = spawn('training_dummy', { areaLevel: 9 });
    expect(e.health!.max).toBe(ENEMIES.training_dummy.maxLife);
    expect(enemyAreaLevel(e)).toBeUndefined();
  });
});

describe('lab spawns are unchanged (no areaLevel, no rank)', () => {
  it('identical stats, entity fields and world.rng draws with and without the M2 options absent', () => {
    for (const defId of ['husk', 'grave_knight', 'ash_cultist', 'gorehound', 'bone_caller']) {
      for (const elite of [false, true]) {
        const a = spawn(defId, { elite });
        const b = spawn(defId, { elite, areaLevel: undefined, rank: undefined });
        expect(b.e.health).toEqual(a.e.health);
        expect(b.e.name).toBe(a.e.name);
        expect(b.w.rng.state).toBe(a.w.rng.state);
        expect('rank' in a.e).toBe(false);
        expect(a.e.data[AREA_LEVEL_KEY]).toBeUndefined();
        expect(a.e.stats!.get('maxLife')).toBeCloseTo(ENEMIES[defId].maxLife * (elite ? 2.5 : 1), 9);
      }
    }
  });

  it('area scaling draws no RNG: the same seed gives the same rng state with or without it', () => {
    for (const elite of [false, true]) {
      const a = spawn('husk', { elite });
      const b = spawn('husk', { elite, areaLevel: 7, rank: elite ? 'elite' : 'normal' });
      expect(b.w.rng.state).toBe(a.w.rng.state);
      expect(b.e.stats!.get('moveSpeed')).toBeCloseTo(a.e.stats!.get('moveSpeed'), 12);
    }
  });

  it('the lab director and the lab waves never pass areaLevel or rank', () => {
    const dir = path.join(REPO_ROOT, 'src', 'sim', 'arena');
    for (const f of fs.readdirSync(dir)) {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      expect(/areaLevel|\brank\b/.test(text), f).toBe(false);
    }
  });
});
