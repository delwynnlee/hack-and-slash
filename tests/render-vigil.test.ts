/**
 * The Ashen Vigil's presentation (SPEC §6.12; Inc 3 hand-off R12, R14, R15, R17). Owner: stream D. Pure models plus the
 * real MapView / EntityLayer in node with stub textures (as tests/render-floorview-node.test.ts):
 *  - the boss look: VIGIL_EQUIPMENT's part ids map to the crested helm, banner cape and ember blade on the Grave Knight
 *    rig (an unknown id keeps the knight's part, per part); the ember blade glows; visScale 1.6 stays ≤ 40 % of the phone
 *    screen height at the default zoom (ART §5); a plain knight is unchanged;
 *  - the presentation clock: banked in phase 1, igniting one by one inside the 1.5 s kneel with 3 tolls, lit in phase 2
 *    (a phase-2 start replays nothing), guttering 0.25 s apart inside the 2.0 s defeat, then out; brazier light −30 %
 *    during any telegraph; the kneel / rise / defeat kneel poses;
 *  - the arena's rim braziers (clockwise from the top) and MapView applying the overrides and the dim to brazier lights
 *    only; the boss's floating health bar is hidden (E's BossBar).
 */
import { Container, Texture, TextureSource } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import {
  VIGIL_BELL_TOLLS, VIGIL_BRAZIERS, VIGIL_DEFEAT_SEC, VIGIL_EQUIPMENT, VIGIL_GUTTER_STEP_SEC, VIGIL_TELEGRAPH_DIM, VIGIL_TRANSITION_SEC,
  VIGIL_VIS_SCALE,
} from '../src/content/dungeons/ossuary/boss';
import { VIGIL_CREST_U, VIGIL_PART_KEYS } from '../src/render/art/vigil';
import { Camera } from '../src/render/camera';
import { CHAR_SCALE, ISO_Z } from '../src/render/constants';
import {
  arenaBraziers, BANKED_LEVEL, bladeGlow, BLADE_GLOW, brazierLook, emptyVigilRecord, gutterAt, GUTTER_SEC, IGNITE_SEC, KNEEL_RISE_SEC,
  recordBossEvent, rekindleAt, telegraphDim, tollTimes, vigilCues, vigilKneel, vigilStage, type VigilRecord,
} from '../src/render/dungeon/vigil';
import { VigilView } from '../src/render/dungeon/VigilView';
import { EntityLayer } from '../src/render/entities/EntityLayer';
import type { Emitters } from '../src/render/fx/Emitters';
import type { Ghosts } from '../src/render/fx/Ghosts';
import { LightBuffer } from '../src/render/lighting/Lighting';
import { brazierLightScale, flameScale, MapView } from '../src/render/map/MapView';
import type { TextureBank } from '../src/render/paint/bank';
import { computeHumanoid, HUMANOID_BODIES, KNEEL_CROUCH, kneelWeight } from '../src/render/rig/humanoid';
import { createSkeleton, J } from '../src/render/rig/skeleton';
import { EMBER_BLADE_GLOWS, equipmentKey, KNIGHT_GEAR_IDS, rigSpec } from '../src/render/rig/specs';
import { buildVigil } from '../src/render/preview/vigil';
import { roomMap } from '../src/sim/dungeon/stamp';
import { createEnemy } from '../src/sim/enemies/factory';
import type { MapData, PropDef } from '../src/sim/types';
import { vigilFixtureLayout, fixtureLayout } from './fixtures/layouts';
import { makeChamberWorld } from './helpers/dungeonWorld';

vi.mock('../src/render/map/outerZone', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/render/map/outerZone')>();
  const { Container: C } = await import('pixi.js');
  return { ...m, buildOuterZone: () => ({ container: new C(), bounds: { x0: 0, y0: 0, x1: 0, y1: 0 }, destroy: (): void => {} }) };
});
afterEach(() => { vi.restoreAllMocks(); });

function stubBank(): TextureBank {
  const cache = new Map<string, Texture>();
  const tex = (k: string): Texture => {
    let t = cache.get(k);
    if (!t) { t = new Texture({ source: new TextureSource({ width: 64, height: 64 }) }); t.label = k; cache.set(k, t); }
    return t;
  };
  return { tex, entry: () => null } as unknown as TextureBank;
}

const texOf = (eq: Parameters<typeof rigSpec>[1], part: string): string => rigSpec('grave_knight', eq).parts.find((p) => p.id === part)!.tex;

/** The Vigil arena chamber with six rim braziers on a ring (B's template brings them; the W0 stamp has none). */
function arenaWithBraziers(): MapData {
  const l = vigilFixtureLayout();
  const map = roomMap(l, l.boss!);
  const cx = map.width / 2, cy = map.height / 2;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const p: PropDef = { id: 900 + i, kind: 'brazier', pos: { x: Math.floor(cx + Math.cos(a) * 10) + 0.5, y: Math.floor(cy + Math.sin(a) * 10) + 0.5 }, radius: 0.4, solid: true, variant: 0, rot: 0 };
    map.props.push(p);
  }
  return map;
}

function rec(o: Partial<VigilRecord> = {}): VigilRecord { return { ...emptyVigilRecord(), bossId: 7, ...o }; }

describe('the Vigil look on the Grave Knight rig (R15)', () => {
  it("maps the three part ids to the crest, the banner cape and the ember blade; a plain knight is unchanged", () => {
    expect(Object.keys(KNIGHT_GEAR_IDS.helm)).toEqual([VIGIL_EQUIPMENT.helm]);
    expect(Object.keys(KNIGHT_GEAR_IDS.chest)).toEqual([VIGIL_EQUIPMENT.chest]);
    expect(Object.keys(KNIGHT_GEAR_IDS.weapon)).toEqual([VIGIL_EQUIPMENT.weapon]);
    const vigil = rigSpec('grave_knight', { ...VIGIL_EQUIPMENT });
    expect([texOf(VIGIL_EQUIPMENT, 'head'), texOf(VIGIL_EQUIPMENT, 'cape'), texOf(VIGIL_EQUIPMENT, 'weapon')]).toEqual([VIGIL_PART_KEYS.head, VIGIL_PART_KEYS.cape, VIGIL_PART_KEYS.weapon]);
    expect(vigil.glows.map((g) => g.joint)).toEqual(EMBER_BLADE_GLOWS.map((g) => g.joint));
    expect(vigil.glows.every((g) => g.joint === J.tip && g.fromGlow)).toBe(true);
    expect(vigil.glowBase).toBeGreaterThan(0);
    expect(vigil.height).toBeCloseTo(2.1 + VIGIL_CREST_U, 6);
    // The rest of the knight (shield, plate, legs) is the knight's own.
    expect(vigil.parts.map((p) => p.id)).toEqual(rigSpec('grave_knight', {}).parts.map((p) => p.id));
    for (const id of ['torso', 'hips', 'thighR', 'shinL', 'uarmR', 'farmL', 'shield']) expect(texOf(VIGIL_EQUIPMENT, id)).toBe(texOf({}, id));
    const plain = rigSpec('grave_knight', {});
    expect([texOf({}, 'head'), texOf({}, 'cape'), texOf({}, 'weapon')]).toEqual(['knight.head', 'knight.cape', 'knight.weapon']);
    expect(plain.glows).toEqual([]);
    expect(plain.glowBase).toBeUndefined();
    expect(plain.height).toBe(2.1);
  });

  it('an unknown id keeps the knight\'s own part, per part (prototype keys too)', () => {
    expect(texOf({ helm: 'vigil_crest', chest: 'tattered_cloak', weapon: 'toString' }, 'head')).toBe(VIGIL_PART_KEYS.head);
    expect(texOf({ helm: 'vigil_crest', chest: 'tattered_cloak', weapon: 'toString' }, 'cape')).toBe('knight.cape');
    expect(texOf({ helm: 'vigil_crest', chest: 'tattered_cloak', weapon: 'toString' }, 'weapon')).toBe('knight.weapon');
    expect(texOf({ helm: 'constructor' }, 'head')).toBe('knight.head');
    expect(rigSpec('grave_knight', { weapon: 'rusty_cleaver' }).glows).toEqual([]);
    // Other rigs ignore the ids.
    expect(rigSpec('husk', { ...VIGIL_EQUIPMENT }).parts.map((p) => p.tex)).toEqual(rigSpec('husk', {}).parts.map((p) => p.tex));
  });

  it('the part change rebuilds the rig (cache key); a bare knight keeps the M1 key', () => {
    expect(equipmentKey('grave_knight', {})).toBe('grave_knight');
    expect(equipmentKey('grave_knight', { aura: 'x' })).toBe('grave_knight');
    expect(equipmentKey('grave_knight', { ...VIGIL_EQUIPMENT })).not.toBe('grave_knight');
    expect(equipmentKey('grave_knight', { ...VIGIL_EQUIPMENT })).not.toBe(equipmentKey('grave_knight', { helm: VIGIL_EQUIPMENT.helm }));
    expect(equipmentKey('husk', { ...VIGIL_EQUIPMENT })).toBe('husk');
  });

  it('visScale 1.6: about 3 u tall before the crest, ≤ 40 % of a phone landscape screen at the default zoom (ART §5)', () => {
    const cam = new Camera();
    cam.setViewport(852, 393);
    const h = rigSpec('grave_knight', { ...VIGIL_EQUIPMENT }).height * VIGIL_VIS_SCALE * CHAR_SCALE * ISO_Z * cam.zoom;
    expect(2.1 * VIGIL_VIS_SCALE).toBeGreaterThan(3);
    expect(h / 393).toBeLessThanOrEqual(0.4);
    expect(h / 393).toBeGreaterThan(0.2);
  });
});

describe('the presentation clock (FxEvent boss, content timings)', () => {
  it('ignitions fall inside the 1.5 s kneel, one by one; three tolls; gutters 0.25 s apart inside the 2.0 s defeat', () => {
    const ign = Array.from({ length: VIGIL_BRAZIERS }, (_, i) => rekindleAt(i));
    expect(ign[0]).toBe(0);
    for (let i = 1; i < ign.length; i++) expect(ign[i]).toBeGreaterThan(ign[i - 1]);
    expect(ign[ign.length - 1] + IGNITE_SEC).toBeLessThanOrEqual(VIGIL_TRANSITION_SEC);
    expect(tollTimes('phase')).toHaveLength(VIGIL_BELL_TOLLS);
    expect(tollTimes('phase').every((t) => t >= 0 && t < VIGIL_TRANSITION_SEC)).toBe(true);
    expect(tollTimes('defeated')).toEqual([0]);
    const gut = Array.from({ length: VIGIL_BRAZIERS }, (_, i) => gutterAt(i));
    for (let i = 1; i < gut.length; i++) expect(gut[i] - gut[i - 1]).toBeCloseTo(VIGIL_GUTTER_STEP_SEC, 9);
    expect(gut[gut.length - 1] + GUTTER_SEC).toBeLessThan(VIGIL_DEFEAT_SEC);
  });

  it('none → banked → rekindle → lit → gutter → out; brazier levels follow', () => {
    const r = rec();
    const L = (i: number, t: number, hud: number | null = 1): number => brazierLook(r, hud, i, 6, t).level;
    expect(vigilStage(r, null, 1)).toBe('none');
    expect(L(0, 1, null)).toBe(1);
    recordBossEvent(r, { event: 'enter', phase: 1, entityId: 7 }, 10);
    expect(vigilStage(r, 1, 10.1)).toBe('banked');
    expect(L(0, 10)).toBe(1);
    expect(L(3, 11)).toBeCloseTo(BANKED_LEVEL, 9);
    recordBossEvent(r, { event: 'phase', phase: 2, entityId: 7 }, 20);
    expect(vigilStage(r, 2, 20.1)).toBe('rekindle');
    // Brazier 3 ignites at 0.75 s: banked before, full after its ramp, with a flare at the moment.
    expect(L(3, 20.7, 2)).toBeCloseTo(BANKED_LEVEL, 9);
    expect(L(3, 20.75 + IGNITE_SEC, 2)).toBeCloseTo(1, 9);
    expect(brazierLook(r, 2, 3, 6, 20.76).flare).toBeGreaterThan(0.8);
    expect(L(0, 20.3, 2)).toBeGreaterThan(L(5, 20.3, 2));
    expect(vigilStage(r, 2, 21.6)).toBe('lit');
    for (let i = 0; i < 6; i++) expect(L(i, 25, 2)).toBe(1);
    recordBossEvent(r, { event: 'defeated', phase: 2, entityId: 7 }, 30);
    expect(vigilStage(r, null, 30.1)).toBe('gutter');
    expect(L(0, 30 + GUTTER_SEC, null)).toBeCloseTo(0, 9);
    expect(L(5, 30 + 1.2, null)).toBe(1);
    expect(L(5, 30 + 1.25 + GUTTER_SEC, null)).toBeCloseTo(0, 9);
    expect(vigilStage(r, null, 32)).toBe('out');
    for (let i = 0; i < 6; i++) expect(L(i, 32, null)).toBe(0);
  });

  it('a fight that starts in phase 2 (resume at the phase start) replays nothing: lit at once, no cues', () => {
    const r = rec();
    recordBossEvent(r, { event: 'enter', phase: 2, entityId: 7 }, 5);
    expect(vigilStage(r, 2, 5.01)).toBe('lit');
    expect(brazierLook(r, 2, 4, 6, 5.01).level).toBe(1);
    expect(vigilCues(r, 4, 6)).toEqual([]);
    expect(vigilKneel(r, 5.5)).toBeNull();
    // A HUD state alone (events drained before render bound): phase 1 banked, phase 2 lit.
    const h = emptyVigilRecord();
    expect(vigilStage(h, 1, 0)).toBe('banked');
    expect(brazierLook(h, 1, 0, 6, 0).level).toBe(BANKED_LEVEL);
    expect(vigilStage(h, 2, 0)).toBe('lit');
  });

  it('cues between two frames, in time order', () => {
    const r = rec({ enterAt: 1, phaseAt: 10, defeatAt: 20 });
    expect(vigilCues(r, 0.9, 1.0)).toEqual([{ kind: 'bank', index: 0 }]);
    const tr = vigilCues(r, 9.99, 11.6);
    expect(tr.filter((c) => c.kind === 'toll').map((c) => c.index)).toEqual([0, 1, 2]);
    expect(tr.filter((c) => c.kind === 'ignite').map((c) => c.index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(tr[0]).toEqual({ kind: 'toll', index: 0 });
    const df = vigilCues(r, 19.99, 22);
    expect(df.filter((c) => c.kind === 'defeatToll')).toHaveLength(1);
    expect(df.filter((c) => c.kind === 'gutter').map((c) => c.index)).toEqual([0, 1, 2, 3, 4, 5]);
    // Frame by frame at 60 Hz each cue fires exactly once.
    let n = 0;
    for (let t = 19.9; t < 22.5; t += 1 / 60) n += vigilCues(r, t, t + 1 / 60).length;
    expect(n).toBe(7);
  });

  it('the kneel: 1.5 s at the transition then a rise; the defeat kneel holds (it replaces the death fall)', () => {
    const r = rec({ phaseAt: 10, defeatAt: 30 });
    expect(vigilKneel(r, 9.9)).toBeNull();
    expect(vigilKneel(r, 10.75)).toEqual({ anim: 'kneel', u: 0.5 });
    expect(vigilKneel(r, 10 + VIGIL_TRANSITION_SEC + KNEEL_RISE_SEC / 2)?.anim).toBe('kneelRise');
    expect(vigilKneel(r, 10 + VIGIL_TRANSITION_SEC + KNEEL_RISE_SEC + 0.01)).toBeNull();
    expect(vigilKneel(r, 31)).toEqual({ anim: 'kneel', u: 0.5 });
    expect(vigilKneel(r, 60)).toEqual({ anim: 'kneel', u: 1 });
    // The ember blade: banked, swelling through the transition, lit, then guttering with the braziers.
    const g = rec({ enterAt: 1, phaseAt: 10, defeatAt: 30 });
    expect(bladeGlow(g, null, 0.5)).toBeNull();
    expect(bladeGlow(g, 1, 2)).toBe(BLADE_GLOW.banked);
    expect(bladeGlow(g, 2, 15)).toBe(BLADE_GLOW.lit);
    expect(bladeGlow(g, 2, 30.5)!).toBeLessThan(BLADE_GLOW.lit);
    expect(bladeGlow(g, 2, 33)).toBe(0);
  });

  it('the kneeling pose puts the right knee down and plants the blade ahead; the rise returns to the stance', () => {
    const body = HUMANOID_BODIES.knight;
    const sk = createSkeleton();
    computeHumanoid(body, 'idle', 0, 0, 0, sk);
    const standWaist = sk.joints[J.waist].z;
    computeHumanoid(body, 'kneel', 1, 1, 0, sk);
    expect(sk.joints[J.waist].z).toBeLessThan(standWaist - KNEEL_CROUCH + 0.08);
    expect(sk.joints[J.kneeR].z).toBeLessThan(0.15);
    expect(sk.joints[J.kneeL].z).toBeGreaterThan(sk.joints[J.kneeR].z + 0.2);
    expect(sk.joints[J.tip].z).toBeLessThan(sk.joints[J.grip].z - 0.6);
    expect(sk.joints[J.tip].x).toBeGreaterThan(0.4);
    expect(sk.fall).toBe(0);
    computeHumanoid(body, 'kneelRise', 1, 1, 0, sk);
    expect(Math.abs(sk.joints[J.waist].z - standWaist)).toBeLessThan(0.05);
    expect([kneelWeight(0.05, 0.05), kneelWeight(0.05, KNEEL_CROUCH), kneelWeight(0.05, 1)]).toEqual([0, 1, 1]);
  });

  it('brazier light eases to −30 % during a telegraph and back', () => {
    let d = 1;
    for (let i = 0; i < 60; i++) d = telegraphDim(d, true, 1 / 60);
    expect(d).toBeCloseTo(1 - VIGIL_TELEGRAPH_DIM, 2);
    expect(d).toBeGreaterThanOrEqual(1 - VIGIL_TELEGRAPH_DIM);
    for (let i = 0; i < 60; i++) d = telegraphDim(d, false, 1 / 60);
    expect(d).toBeCloseTo(1, 2);
    // One frame does not snap.
    expect(telegraphDim(1, true, 1 / 60)).toBeGreaterThan(0.9);
  });
});

describe('the arena and its braziers', () => {
  it('rim braziers: every brazier in the boss room, clockwise on screen from the top; none elsewhere', () => {
    const map = arenaWithBraziers();
    const order = arenaBraziers(map);
    expect(order).toHaveLength(6);
    const ang = order.map((i) => {
      const p = map.props[i].pos, dx = p.x - map.width / 2, dy = p.y - map.height / 2;
      return (Math.atan2((dx + dy) / 2, dx - dy) + Math.PI / 2 + Math.PI * 4) % (Math.PI * 2);
    });
    for (let i = 1; i < ang.length; i++) expect(ang[i]).toBeGreaterThan(ang[i - 1]);
    // The W0 fixture arena has none; an ordinary chamber with a brazier has no rim braziers.
    const l = vigilFixtureLayout();
    expect(arenaBraziers(roomMap(l, l.boss!))).toEqual([]);
    const f1 = fixtureLayout(1);
    const other = roomMap(f1, f1.entry);
    other.props.push({ id: 1, kind: 'brazier', pos: { x: 5.5, y: 5.5 }, radius: 0.4, solid: true, variant: 0, rot: 0 });
    expect(arenaBraziers(other)).toEqual([]);
  });

  it('MapView: overrides scale a rim brazier\'s light; the dim touches brazier lights only', () => {
    const map = arenaWithBraziers();
    map.props.push({ id: 990, kind: 'candles', pos: { x: 6.5, y: 6.5 }, radius: 0.3, solid: false, variant: 0, rot: 0 });
    const mv = new MapView(stubBank(), new Container(), new Container());
    const pr = { render: (): void => {} } as unknown as Parameters<MapView['bake']>[1];
    mv.bake(map, pr, 1);
    const tags = mv.lightBraziers;
    const brz = arenaBraziers(map);
    for (const i of brz) expect(tags).toContain(i);
    const view = { x0: -1e5, y0: -1e5, x1: 1e5, y1: 1e5 };
    // The rim braziers here have no authored light: their automatic lights are the only 0xff9040 ones.
    const sum = (): { brazier: number; other: number } => {
      const lb = new LightBuffer();
      mv.update(1 / 60, 0, view, null, lb, null);
      let brazier = 0, other = 0;
      for (let i = 0; i < lb.n; i++) (lb.c[i] === 0xff9040 ? (brazier += lb.a[i]) : (other += lb.a[i]));
      return { brazier, other };
    };
    const base = sum();
    expect(base.brazier).toBeGreaterThan(0);
    mv.brazierDim = 1 - VIGIL_TELEGRAPH_DIM;
    const dimmed = sum();
    expect(dimmed.brazier / base.brazier).toBeCloseTo(0.7, 6);
    expect(dimmed.other).toBeCloseTo(base.other, 6);
    mv.brazierDim = 1;
    for (const i of brz) mv.setBrazierOverride(i, 0, 0);
    expect(sum().brazier).toBe(0);
    for (const i of brz) mv.setBrazierOverride(i, BANKED_LEVEL, 0);
    const banked = sum().brazier;
    expect(banked).toBeGreaterThan(0);
    expect(banked).toBeLessThan(base.brazier * 0.5);
    for (const i of brz) mv.setBrazierOverride(i, null);
    expect(sum().brazier).toBeCloseTo(base.brazier, 6);
    expect(mv.brazierOverride(brz[0])).toBeNull();
    // Pure scales: out = no light, no flame; a flare overshoots.
    expect([brazierLightScale(0, 0), flameScale(0, 0)]).toEqual([0, 0]);
    expect(brazierLightScale(1, 1)).toBeGreaterThan(brazierLightScale(1, 0));
    expect(flameScale(BANKED_LEVEL, 0)).toBeLessThan(flameScale(1, 0));
  });
});

describe('VigilView and EntityLayer in node', () => {
  it('the scene timeline drives braziers, cues and the boss pose; the boss has no floating health bar', () => {
    const scene = buildVigil(new URLSearchParams('show=fight'));
    const w = scene.sim.world;
    const mv = new MapView(stubBank(), new Container(), new Container());
    const pr = { render: (): void => {} } as unknown as Parameters<MapView['bake']>[1];
    mv.bake(w.map, pr, 1);
    // Emitters stub: every preset a no-op, an RNG that never fires a random ember.
    const noop = new Proxy({}, { get: (_t, k) => (k === 'rng' ? { next: () => 1, chance: () => false } : () => {}) });
    const layer = new EntityLayer({
      bank: stubBank(), sorted: new Container(), shadows: new Container(), emissive: new Container(), overlay: new Container(),
      emit: noop as Emitters, ghosts: noop as Ghosts, lights: new LightBuffer(),
    });
    const vv = new VigilView();
    vv.setMap(w.map);
    expect(vv.rimBraziers).toHaveLength(6);
    const boss = w.entities.find((e) => e.rank === 'boss')!;
    expect(boss.vis.scale).toBe(VIGIL_VIS_SCALE);
    expect(boss.vis.equipment).toEqual(VIGIL_EQUIPMENT);
    const stages = new Set<string>();
    let kneelSeen = false, maxDim = 1, minDim = 1;
    for (let f = 0; f < 60 * 13; f++) {
      scene.sim.step();
      vv.handleFx(w.drainFx(), w.time);
      vv.update(w, w.time, 1 / 60, mv, layer, null, false);
      layer.update(w, 1, w.time, 1 / 60, DEFAULT_SETTINGS);
      stages.add(vv.stage);
      if (layer.pose.id === boss.id && layer.pose.anim === 'kneel') kneelSeen = true;
      minDim = Math.min(minDim, mv.brazierDim); maxDim = Math.max(maxDim, mv.brazierDim);
      if (Math.abs(w.time - 2.2) < 1 / 120) expect(mv.brazierOverride(vv.rimBraziers[0])!.level).toBeCloseTo(BANKED_LEVEL, 6);
    }
    expect([...stages]).toEqual(['none', 'banked', 'rekindle', 'lit', 'gutter', 'out']);
    expect(vv.fired).toEqual({ toll: VIGIL_BELL_TOLLS + 1, ignite: 6, gutter: 6, bank: 1 });
    expect(kneelSeen).toBe(true);
    expect(minDim).toBeLessThan(0.75);
    expect(maxDim).toBe(1);
    for (const i of vv.rimBraziers) expect(mv.brazierOverride(i)!.level).toBe(0);
    // No floating bar over the boss (E's BossBar), an ordinary knight keeps one.
    expect(layer.view(boss.id)?.bar ?? null).toBeNull();
    const { w: w2, hero } = makeChamberWorld();
    const knight = createEnemy(w2, 'grave_knight', { x: hero!.pos.x + 2, y: hero!.pos.y });
    const l2 = new EntityLayer({
      bank: stubBank(), sorted: new Container(), shadows: new Container(), emissive: new Container(), overlay: new Container(),
      emit: noop as Emitters, ghosts: noop as Ghosts, lights: new LightBuffer(),
    });
    l2.update(w2, 1, w2.time, 1 / 60, DEFAULT_SETTINGS);
    expect(l2.view(knight.id)?.bar ?? null).not.toBeNull();
  });
});
