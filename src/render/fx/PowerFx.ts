/**
 * PowerFx — one-shot Legendary power bursts, FxEvent 'power' (SPEC §3.8; Inc 3 hand-off R12; PowerFxKind). Owner: D.
 * Lasting ground effects (an open rift, a live void mote) are FIELDS (render/fx/Fields.ts); these are the moments:
 *  - 'thunder'   (Oath of the Storm-Sworn, r 2.2): a forked bolt from the sky onto the impact point, a shock-blue ring,
 *                sparks, a cold light (and a bloom unless `reducedFlashes`);
 *  - 'moteBurst' (The Listening Heart, r 2): a void mote bursting — violet ring, motes flung outward, violet light;
 *  - 'eruption'  (Pyre-Penitent's Grasp, r 1.8): a burning kill erupting — fire burst, flame column, scorch, ember light;
 *  - 'rift'      (Faultline, `dir` / `length`): the rift tearing open along the fissure — a white-gold crack drawn along
 *                it, dust and rock along its length, lights along it.
 * Colours follow the damage types' hit colours (FxDirector DAMAGE_COLOR) and the gameplay palette (ART §4.2: shock,
 * fire); none uses the danger crimson of hazards. PROCEDURAL placeholder FX (PLAN §4.9 cut item 3 = "power FX polish").
 */
import { Graphics } from 'pixi.js';
import type { FxEvent, PowerFxKind } from '../../sim/types';
import { COL } from '../art/palette';
import { ISO_X, ISO_Y, ISO_Z } from '../constants';
import type { LightBuffer } from '../lighting/Lighting';
import type { Emitters } from './Emitters';

export type PowerEvent = Extract<FxEvent, { type: 'power' }>;

/** What a burst shows (pure; tests/render-fields-powers.test.ts). */
export interface PowerBurstPlan {
  color: number;
  /** Ground ring radius (u); 0 = none. */
  ring: number;
  /** Transient light: radius (u), intensity, seconds. */
  light: { r: number; a: number; life: number };
  bolt: boolean;
  /** Crack along `dir` for `length` (u), else null. */
  crack: { dx: number; dy: number; length: number } | null;
  /** Additive bloom (dropped with reducedFlashes). */
  bloom: number;
}

export const POWER_COLOR: Readonly<Record<PowerFxKind, number>> = {
  thunder: COL.shock,
  moteBurst: 0xa07aff,
  eruption: COL.ember,
  rift: 0xffd890,
};

/** The burst plan of an event. Pure. */
export function powerBurstPlan(ev: Pick<PowerEvent, 'fx' | 'radius' | 'dir' | 'length'>, reducedFlashes: boolean): PowerBurstPlan {
  const r = Math.max(0.4, ev.radius);
  const color = POWER_COLOR[ev.fx];
  switch (ev.fx) {
    case 'thunder': return { color, ring: r, light: { r: r * 2.2, a: 1, life: 0.3 }, bolt: true, crack: null, bloom: reducedFlashes ? 0 : 0.5 };
    case 'moteBurst': return { color, ring: r, light: { r: r * 1.8, a: 0.85, life: 0.35 }, bolt: false, crack: null, bloom: reducedFlashes ? 0 : 0.4 };
    case 'eruption': return { color, ring: r, light: { r: r * 2.4, a: 1, life: 0.5 }, bolt: false, crack: null, bloom: reducedFlashes ? 0 : 0.45 };
    case 'rift': {
      const a = ev.dir ?? 0;
      return { color, ring: 0, light: { r: 2.2, a: 0.75, life: 0.5 }, bolt: false, crack: { dx: Math.cos(a), dy: Math.sin(a), length: Math.max(0.5, ev.length ?? r * 4) }, bloom: 0 };
    }
  }
}

/**
 * Iso-plane points (x, y pairs) of a lightning bolt from `height` u above the ground point (ix, iy) down to it, `segs`
 * jagged segments, deterministic from `seed`. Pure.
 */
export function boltPoints(seed: number, ix: number, iy: number, height: number, segs = 9, out: number[] = []): number[] {
  out.length = 0;
  let h = (seed * 2654435761 + 1013904223) >>> 0;
  const top = height * ISO_Z;
  for (let i = 0; i <= segs; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    const k = i / segs;
    const jitter = i === 0 || i === segs ? 0 : ((h & 1023) / 1023 - 0.5) * 22 * (1 - k * 0.6);
    out.push(ix + jitter, iy - top * (1 - k));
  }
  return out;
}

interface Stroke { pts: number[]; life: number; max: number; color: number; width: number; core: number }
interface TLight { x: number; y: number; r: number; c: number; a: number; life: number; max: number }

const MAX_STROKES = 12;
const MAX_LIGHTS = 8;

export class PowerFx {
  /** Bolts and rift cracks (additive, emissive, above the bodies). */
  readonly gfx = new Graphics();
  private strokes: Stroke[] = [];
  private lights: TLight[] = [];
  private seed = 1;
  reducedFlashes = false;
  /** Bursts handled so far (tests, diagnostics). */
  handled = 0;

  constructor(private readonly emit: Emitters | null) {
    this.gfx.blendMode = 'add';
  }

  handle(events: readonly FxEvent[]): void {
    for (const ev of events) if (ev.type === 'power') this.burst(ev);
  }

  burst(ev: PowerEvent): void {
    this.handled++;
    const plan = powerBurstPlan(ev, this.reducedFlashes);
    const { x, y } = ev.pos;
    const em = this.emit;
    const ix = (x - y) * ISO_X, iy = (x + y) * ISO_Y;
    this.light(ix, iy, plan.light.r, plan.color, plan.light.a, plan.light.life);
    switch (ev.fx) {
      case 'thunder': {
        const s = this.seed++;
        this.stroke(boltPoints(s, ix, iy, 6.5), 0.22, plan.color, 3.2, 0xffffff);
        this.stroke(boltPoints(s + 7, ix + 6, iy - 70, 2.2, 5), 0.16, plan.color, 1.8, 0xe8f0ff);
        if (em) {
          em.shockwave(x, y, plan.ring, plan.color, 0.35, true, false);
          em.sparks(x, y, 0.3, 0, 0, 14, plan.color, 9);
          em.dust(x, y, 5, plan.ring * 0.3, 0x7a7a86);
          if (plan.bloom > 0) em.flash(x, y, 0.8, plan.ring * 1.2, 0xdce8ff, 0.18, plan.bloom);
        }
        break;
      }
      case 'moteBurst':
        if (em) {
          em.shockwave(x, y, plan.ring, plan.color, 0.4, true, false);
          em.motes(x, y, 0.4, 18, 0xc4a8ff, plan.ring * 0.8, 1.8);
          em.sparks(x, y, 0.6, 0, 0, 10, plan.color, 6);
          if (plan.bloom > 0) em.flash(x, y, 0.6, plan.ring, plan.color, 0.22, plan.bloom);
        }
        break;
      case 'eruption':
        if (em) {
          em.explosion(x, y, plan.ring, plan.color);
          em.fire(x, y, 0.2, 10, plan.ring * 0.25, 1.4);
          if (plan.bloom > 0) em.flash(x, y, 0.7, plan.ring * 1.1, 0xffb060, 0.2, plan.bloom);
        }
        break;
      case 'rift': {
        const c = plan.crack!;
        const n = Math.max(3, Math.round(c.length / 0.5));
        const pts: number[] = [];
        let h = (this.seed++ * 2246822519) >>> 0;
        for (let i = 0; i <= n; i++) {
          h = Math.imul(h ^ (h >>> 15), 2654435761) >>> 0;
          const k = (c.length * i) / n, j = i === 0 || i === n ? 0 : ((h & 1023) / 1023 - 0.5) * 0.5;
          const px = x + c.dx * k - c.dy * j, py = y + c.dy * k + c.dx * j;
          pts.push((px - py) * ISO_X, (px + py) * ISO_Y);
        }
        this.stroke(pts, 0.5, plan.color, 4, 0xfff4dc);
        for (let i = 0; i < 3; i++) {
          const k = (c.length * (i + 0.5)) / 3, px = x + c.dx * k, py = y + c.dy * k;
          this.light((px - py) * ISO_X, (px + py) * ISO_Y, 2.2, 0xffb060, 0.6, 0.5);
          if (em) { em.dust(px, py, 3, 0.3, 0x6a5e50); em.debris(px, py, 2, 'rock', 2.5); }
        }
        break;
      }
    }
  }

  private stroke(pts: number[], life: number, color: number, width: number, core: number): void {
    if (this.strokes.length >= MAX_STROKES) this.strokes.shift();
    this.strokes.push({ pts: pts.slice(), life, max: life, color, width, core });
  }

  private light(x: number, y: number, r: number, c: number, a: number, life: number): void {
    if (this.lights.length >= MAX_LIGHTS) this.lights.shift();
    this.lights.push({ x, y, r, c, a, life, max: life });
  }

  update(dt: number, lights: LightBuffer): void {
    const g = this.gfx;
    if (this.strokes.length > 0 || g.visible) g.clear();
    for (let i = this.strokes.length - 1; i >= 0; i--) {
      const s = this.strokes[i];
      s.life -= dt;
      if (s.life <= 0) { this.strokes.splice(i, 1); continue; }
      const k = s.life / s.max;
      // Pixi keeps the array until the frame renders: each draw gets its own copy.
      g.poly(s.pts.slice(), false).stroke({ width: s.width * 2.2, color: s.color, alpha: 0.35 * k, cap: 'round', join: 'round' });
      g.poly(s.pts.slice(), false).stroke({ width: s.width, color: s.core, alpha: Math.min(1, 1.2 * k), cap: 'round', join: 'round' });
    }
    g.visible = this.strokes.length > 0;
    for (let i = this.lights.length - 1; i >= 0; i--) {
      const l = this.lights[i];
      l.life -= dt;
      if (l.life <= 0) { this.lights.splice(i, 1); continue; }
      const k = l.life / l.max;
      lights.push(l.x, l.y, l.r * (0.7 + 0.3 * k), l.c, l.a * k * k);
    }
  }

  get active(): number { return this.strokes.length + this.lights.length; }

  clear(): void {
    this.strokes = [];
    this.lights = [];
    this.gfx.clear();
  }

  destroy(): void { this.gfx.destroy(); }
}
