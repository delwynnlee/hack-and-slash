/**
 * Ground fields and power bursts as render draws them (SPEC §6.12 ember lanes, §3.8 power FX; Inc 3 hand-off R10, R12).
 * Owner: stream D. Pure looks plus the real FieldLayer / PowerFx / Telegraphs in node.
 *  - fields are STATE (`fieldsView`): pending (the lane's 1.2 s tell) → live → ending → gone, drawn from the view alone;
 *  - an ember lane uses the danger palette with hatched edges, never the warm tell / brazier hue; `reducedFlashes`
 *    removes its pulses and flash; B's matching line Telegraph is drawn in the lane look and skipped by Telegraphs;
 *  - rifts are jagged cracks inside their lane, motes tighten toward their burst;
 *  - FxEvent 'power' bursts: one plan per PowerFxKind; reducedFlashes drops the blooms; the bolt is deterministic.
 */
import { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { COL } from '../src/render/art/palette';
import { ISO_X, ISO_Y, ISO_Z } from '../src/render/constants';
import {
  fieldStage, FIELD_FADE_SEC, HATCH_BAND_U, hatchStripes, hueDistance, isLaneTell, LANE_PALETTE, laneLook, laneQuad, laneTellIds, liveAlpha,
  moteLook, riftPath, tellProgress, WARM_TELL_HUES,
} from '../src/render/fx/fieldLook';
import { FieldLayer } from '../src/render/fx/Fields';
import { boltPoints, POWER_COLOR, powerBurstPlan, PowerFx } from '../src/render/fx/PowerFx';
import { Telegraphs } from '../src/render/fx/Telegraphs';
import { LightBuffer } from '../src/render/lighting/Lighting';
import { addField, fieldsView, inField, updateFields, type FieldShape, type FieldView } from '../src/sim/fields';
import type { PowerFxKind, Telegraph } from '../src/sim/types';
import { makeChamberWorld } from './helpers/dungeonWorld';

type Lane = Extract<FieldShape, { kind: 'lane' }>;
const lane = (o: Partial<Lane> = {}): Lane => ({ kind: 'lane', from: { x: 4, y: 6 }, dir: { x: Math.SQRT1_2, y: Math.SQRT1_2 }, length: 8, width: 1.4, ...o });
const fv = (o: Partial<FieldView> = {}): FieldView => ({ id: 1, kind: 'emberLane', shape: lane(), ownerId: 5, hurts: 'player', startAt: 10, until: 13, ...o });
const tg = (o: Partial<Telegraph> = {}): Telegraph => ({
  id: 3, ownerId: 5, shape: 'line', pos: { x: 4, y: 6 }, dir: Math.PI / 4, radius: 8, length: 8, width: 1.4, start: 8.8, duration: 1.2, team: 'enemy', danger: 'heavy', ...o,
});

describe('field stages (state, never FX)', () => {
  it('pending before startAt, live, ending in the last FIELD_FADE_SEC, gone at until', () => {
    const f = fv();
    expect([fieldStage(f, 9), fieldStage(f, 10), fieldStage(f, 12.5), fieldStage(f, 12.8), fieldStage(f, 13)]).toEqual(['pending', 'live', 'live', 'ending', 'gone']);
    expect(liveAlpha(f, 11)).toBe(1);
    expect(liveAlpha(f, 13 - FIELD_FADE_SEC / 2)).toBeCloseTo(0.5, 9);
    expect(liveAlpha(f, 9)).toBe(0);
    expect(tellProgress(8.8, 10, 9.4)).toBeCloseTo(0.5, 9);
    expect(tellProgress(10, 10, 10)).toBe(1);
  });
});

describe('ember lanes: the danger palette with hatched edges (ART §11; STATUS issue 9)', () => {
  it('never the warm tell / brazier hue; the fill is the gameplay danger crimson', () => {
    expect(LANE_PALETTE.danger).toBe(COL.telegraphHeavy);
    for (const c of Object.values(LANE_PALETTE)) {
      if (c === LANE_PALETTE.char) continue;
      for (const warm of WARM_TELL_HUES) expect(hueDistance(c, warm), `${c.toString(16)} vs ${warm.toString(16)}`).toBeGreaterThanOrEqual(10);
    }
    expect(WARM_TELL_HUES).toContain(COL.telegraph);
  });

  it('the tell grows along the lane and flashes in its last 10 %; burning pulses; reducedFlashes removes both', () => {
    const a = laneLook('pending', 0.2, 0, 0, false), b = laneLook('pending', 0.8, 0, 0, false);
    expect(b.front).toBeGreaterThan(a.front);
    expect(b.fillA).toBeGreaterThan(a.fillA);
    expect(a.hatchA).toBeGreaterThan(0.5);
    expect(laneLook('pending', 0.85, 0, 0, false).flash).toBe(0);
    expect(laneLook('pending', 0.95, 0, 0, false).flash).toBeCloseTo(0.5, 9);
    expect(laneLook('pending', 0.95, 0, 0, true).flash).toBe(0);
    const live = [0, 0.1, 0.2, 0.3].map((c) => laneLook('live', 1, 1, c, false).fillA);
    expect(new Set(live).size).toBeGreaterThan(1);
    const still = [0, 0.1, 0.2, 0.3].map((c) => laneLook('live', 1, 1, c, true).fillA);
    expect(new Set(still).size).toBe(1);
    expect(laneLook('live', 1, 1, 0, false).charA).toBeGreaterThan(0);
    expect(laneLook('gone', 1, 1, 0, false)).toMatchObject({ baseA: 0, hatchA: 0, rimA: 0, lightA: 0 });
  });

  it('the quad is the lane; every hatch stripe lies inside it, in a band along BOTH long edges', () => {
    const s = lane();
    const q = laneQuad(s);
    for (let i = 0; i < 8; i += 2) expect(inField({ shape: s }, { x: q[i], y: q[i + 1] }, 1e-6)).toBe(true);
    const stripes = hatchStripes(s, 0.13);
    expect(stripes.length).toBeGreaterThan(30);
    let left = 0, right = 0;
    for (const st of stripes) {
      for (let i = 0; i < 8; i += 2) {
        const p = { x: st[i], y: st[i + 1] };
        expect(inField({ shape: s }, p, 1e-6)).toBe(true);
        const across = (p.x - s.from.x) * -s.dir.y + (p.y - s.from.y) * s.dir.x;
        expect(Math.abs(across)).toBeGreaterThanOrEqual(s.width / 2 - HATCH_BAND_U - 1e-9);
      }
      const across = (st[0] - s.from.x) * -s.dir.y + (st[1] - s.from.y) * s.dir.x;
      if (across > 0) left++; else right++;
    }
    expect(left).toBeGreaterThan(10);
    expect(right).toBeGreaterThan(10);
    // The stripes scroll with the phase.
    expect(hatchStripes(s, 0.2)[2]).not.toEqual(hatchStripes(s, 0)[2]);
  });

  it("B's lane Telegraph is recognised (either direction) and skipped by Telegraphs; other telegraphs are not", () => {
    const f = fv();
    expect(isLaneTell(tg(), f)).toBe(true);
    expect(isLaneTell(tg({ pos: { x: 4 + 8 * Math.SQRT1_2, y: 6 + 8 * Math.SQRT1_2 }, dir: Math.PI / 4 + Math.PI }), f)).toBe(true);
    expect(isLaneTell(tg({ ownerId: 6 }), f)).toBe(false);
    expect(isLaneTell(tg({ shape: 'cone' }), f)).toBe(false);
    expect(isLaneTell(tg({ dir: 0 }), f)).toBe(false);
    expect(isLaneTell(tg({ pos: { x: 14, y: 6 } }), f)).toBe(false);
    expect(isLaneTell(tg({ width: 3.2 }), f)).toBe(false);
    expect(isLaneTell(tg(), fv({ kind: 'rift' }))).toBe(false);
    const ids = laneTellIds([tg(), tg({ id: 4, shape: 'cone' })], [f], 9, new Set());
    expect([...ids]).toEqual([3]);
    expect([...laneTellIds([tg()], [f], 13.5, new Set())]).toEqual([]);
    // Telegraphs draws nothing for a skipped tell, and still draws the others.
    const t = new Telegraphs(new Graphics());
    const count = (): number => (t.gfx.context as unknown as { instructions: unknown[] }).instructions.length;
    t.update([tg()], 9.4, 0, null, 1, new Set([3]));
    expect(count()).toBe(0);
    t.update([tg(), tg({ id: 4, shape: 'cone', halfAngle: 1 })], 9.4, 0, null, 1, new Set([3]));
    const one = count();
    expect(one).toBeGreaterThan(0);
    t.update([tg(), tg({ id: 4, shape: 'cone', halfAngle: 1 })], 9.4, 0, null, 1, null);
    expect(count()).toBeGreaterThan(one);
  });
});

describe('FieldLayer reads fieldsView', () => {
  it('draws pending and live fields, lights them, finds the lane tell, and forgets expired ones', () => {
    const { w, hero } = makeChamberWorld();
    const h = hero!.pos;
    const boss = hero!;
    addField(w, { kind: 'emberLane', owner: boss, hurts: 'player', shape: lane({ from: { x: h.x - 4, y: h.y } , dir: { x: 1, y: 0 } }), startAt: w.time + 1.2, duration: 3, tickEvery: 0.5, spec: null });
    addField(w, { kind: 'rift', owner: boss, hurts: 'enemy', shape: lane({ from: { x: h.x, y: h.y + 2 }, dir: { x: 0, y: 1 }, length: 5, width: 1.2 }), duration: 3, tickEvery: 0.5, spec: null });
    addField(w, { kind: 'mote', owner: boss, hurts: 'enemy', shape: { kind: 'circle', center: { x: h.x + 2, y: h.y }, radius: 3 }, duration: 0.8, tickEvery: 0, spec: null, pull: { speed: 2, radius: 3 } });
    const tell = w.addTelegraph({ ownerId: boss.id, shape: 'line', pos: { x: h.x - 4, y: h.y }, dir: 0, radius: 8, length: 8, width: 1.4, duration: 1.2, team: 'enemy', danger: 'heavy' });
    const layer = new FieldLayer(null);
    const lb = new LightBuffer();
    layer.update(w, w.time, 0, 1 / 60, 0.83, lb, false);
    expect(layer.drawn).toBe(3);
    expect([...layer.tellIds]).toEqual([tell.id]);
    expect(lb.n).toBeGreaterThanOrEqual(3);
    // Lane light is red, never the brazier's warm hue.
    for (let i = 0; i < lb.n; i++) if (lb.c[i] === LANE_PALETTE.light) for (const warm of WARM_TELL_HUES) expect(hueDistance(lb.c[i], warm)).toBeGreaterThanOrEqual(10);
    for (let s = 0; s < 60 * 5; s++) { w.time += 1 / 60; updateFields(w, 1 / 60); }
    expect(fieldsView(w)).toHaveLength(0);
    lb.reset();
    layer.update(w, w.time, 0, 1 / 60, 0.83, lb, false);
    expect(layer.drawn).toBe(0);
    expect(lb.n).toBe(0);
  });

  it('rifts are jagged inside their lane, ends pinned; motes tighten toward the burst', () => {
    const s = lane({ width: 1.2, length: 6 });
    const p = riftPath(s, 42);
    expect(p.slice(0, 2)).toEqual([s.from.x, s.from.y]);
    expect(p[p.length - 2]).toBeCloseTo(s.from.x + s.dir.x * s.length, 9);
    for (let i = 0; i < p.length; i += 2) expect(inField({ shape: s }, { x: p[i], y: p[i + 1] }, 1e-6)).toBe(true);
    expect(riftPath(s, 42)).toEqual(p);
    expect(riftPath(s, 43)).not.toEqual(p);
    expect(moteLook('live', 1, 1, 1).ringK).toBeGreaterThan(moteLook('live', 1, 1, 0.1).ringK);
    expect(moteLook('pending', 0, 0.5, 1).orbA).toBeLessThan(moteLook('live', 1, 1, 1).orbA);
  });
});

describe("FxEvent 'power' bursts (PowerFxKind)", () => {
  const kinds: PowerFxKind[] = ['thunder', 'moteBurst', 'eruption', 'rift'];
  it('one plan per kind, in its damage colour, never the hazard crimson; reducedFlashes drops the blooms', () => {
    for (const k of kinds) {
      const plan = powerBurstPlan({ fx: k, radius: 2, dir: 0.5, length: 6 }, false);
      expect(plan.color).toBe(POWER_COLOR[k]);
      expect(plan.color).not.toBe(LANE_PALETTE.danger);
      expect(plan.light.a).toBeGreaterThan(0);
      expect(powerBurstPlan({ fx: k, radius: 2 }, true).bloom).toBe(0);
    }
    expect(powerBurstPlan({ fx: 'thunder', radius: 2.2 }, false)).toMatchObject({ bolt: true, ring: 2.2, color: COL.shock });
    const rift = powerBurstPlan({ fx: 'rift', radius: 0.6, dir: Math.PI / 2, length: 6 }, false);
    expect(rift.crack!.length).toBe(6);
    expect(rift.crack!.dy).toBeCloseTo(1, 9);
    expect(powerBurstPlan({ fx: 'eruption', radius: 1.8 }, false).ring).toBe(1.8);
  });

  it('the bolt falls from the sky onto the impact point, deterministically', () => {
    const b = boltPoints(3, 100, 50, 6.5);
    expect(b[1]).toBeCloseTo(50 - 6.5 * ISO_Z, 9);
    expect(b.slice(-2)).toEqual([100, 50]);
    expect(b[0]).toBe(100);
    expect(boltPoints(3, 100, 50, 6.5)).toEqual(b);
    expect(boltPoints(4, 100, 50, 6.5)).not.toEqual(b);
  });

  it('PowerFx handles every kind, lights the burst and lets it decay', () => {
    const fx = new PowerFx(null);
    fx.handle(kinds.map((k, i) => ({ type: 'power', fx: k, pos: { x: 4 + i, y: 4 }, radius: 2, ownerId: 1, dir: 0, length: 5 })));
    fx.handle([{ type: 'level', entityId: 1, level: 2 }]);
    expect(fx.handled).toBe(4);
    const lb = new LightBuffer();
    fx.update(1 / 60, lb);
    expect(lb.n).toBeGreaterThanOrEqual(4);
    // The thunder at (4, 4) lights its impact point (iso plane).
    const at = Array.from({ length: lb.n }, (_, i) => [lb.x[i], lb.y[i]]);
    expect(at.some(([x, y]) => Math.abs(x - (4 - 4) * ISO_X) < 1e-3 && Math.abs(y - (4 + 4) * ISO_Y) < 1e-3)).toBe(true);
    for (let i = 0; i < 60; i++) { lb.reset(); fx.update(1 / 60, lb); }
    expect(fx.active).toBe(0);
    expect(lb.n).toBe(0);
  });
});
