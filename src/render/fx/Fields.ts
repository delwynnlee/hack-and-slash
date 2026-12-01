/**
 * FieldLayer — every live ground field of `fieldsView(w)` (sim/fields.ts; Inc 3 hand-off R10), drawn as STATE each frame
 * (a field never needs an FX event to be seen). Owner: stream D.
 *
 *  - 'emberLane' (the Vigil's phase 2, SPEC §6.12): pending = its 1.2 s ground tell — danger-crimson outline, hatched
 *    edges, a fill growing from the lane's start, a flash in the last 10 %; live = burning: a charred core under a
 *    pulsing crimson fill, scrolling hatch stripes, red-hot motes and a red light along it; fades out at its end. B's
 *    matching line Telegraph is drawn here in this look (`tellIds`, which the Renderer hands Telegraphs to skip), never
 *    in the warm tell hue (ART §11, STATUS issue 9);
 *  - 'rift' (Faultline, A3): a jagged crack with a white-gold glowing core, dust rising along it;
 *  - 'mote' (The Listening Heart, A3): a void orb with a pale violet rim, a pull ring tightening toward its burst,
 *    motes drawn inward (its explosion is FxEvent 'power' 'moteBurst', PowerFx).
 * `reducedFlashes` removes pulses and flashes. Two Graphics (ground fill under the bodies, additive edges above them),
 * lights through the frame's LightBuffer (≤ 3 per lane), particles through Emitters: no textures of its own.
 */
import { Graphics } from 'pixi.js';
import { fieldsView, type FieldShape, type FieldView } from '../../sim/fields';
import type { Telegraph } from '../../sim/types';
import type { World } from '../../sim/world';
import { ISO_RX, ISO_RY, ISO_X, ISO_Y } from '../constants';
import type { LightBuffer } from '../lighting/Lighting';
import type { Emitters } from './Emitters';
import {
  fieldStage, hatchStripes, laneLook, laneQuad, laneSeams, laneTellIds, LANE_PALETTE, liveAlpha, moteLook, MOTE_PALETTE, riftPath, RIFT_PALETTE, tellProgress,
} from './fieldLook';

type Lane = Extract<FieldShape, { kind: 'lane' }>;

const quad: number[] = [];
const stripes: number[][] = [];
const path: number[] = [];
const seams: number[] = [];

/**
 * World points (x, y pairs) → a NEW array of iso-plane points. Pixi's Graphics keeps the array it is given until the
 * frame renders (its Polygon stores the reference), so every shape needs its own array (as Telegraphs does).
 */
function toIso(pts: readonly number[]): number[] {
  const out = new Array<number>(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    out[i] = (x - y) * ISO_X;
    out[i + 1] = (x + y) * ISO_Y;
  }
  return out;
}

export class FieldLayer {
  /** Fills and hatching (ground layer, under the bodies, above the decals). */
  readonly ground = new Graphics();
  /** Thin rims and the rift's glowing core (emissive, additive). */
  readonly edges = new Graphics();
  /** Telegraph ids that are ember-lane tells this frame (Telegraphs skips them). */
  readonly tellIds = new Set<number>();
  /** First time each field id was seen (tell progress of a pending field). */
  private readonly seen = new Map<number, number>();
  private readonly spawnT = new Map<number, number>();
  private drewLast = false;
  /** Fields drawn in the latest frame (tests, diagnostics). */
  drawn = 0;

  constructor(private readonly emit: Emitters | null) {
    this.edges.blendMode = 'add';
  }

  /**
   * Draw the fields of `w` at interpolated sim time `t` (`clock` = real seconds for pulses). Also fills `tellIds` from the
   * world's telegraphs — call it before Telegraphs.update.
   */
  update(w: World, t: number, clock: number, dt: number, zoom: number, lights: LightBuffer, reducedFlashes: boolean, telegraphs: readonly Telegraph[] = w.telegraphs): void {
    const list = fieldsView(w);
    laneTellIds(telegraphs, list, t, this.tellIds);
    this.drawn = 0;
    if (list.length === 0) {
      if (this.drewLast) { this.ground.clear(); this.edges.clear(); this.drewLast = false; }
      if (this.seen.size > 0) { this.seen.clear(); this.spawnT.clear(); }
      return;
    }
    this.ground.clear();
    this.edges.clear();
    this.drewLast = true;
    const lw = 1 / Math.max(0.2, zoom);
    for (const f of list) {
      let seenAt = this.seen.get(f.id);
      if (seenAt === undefined) { seenAt = Math.min(t, f.startAt); this.seen.set(f.id, seenAt); }
      const stage = fieldStage(f, t);
      if (stage === 'gone') continue;
      this.drawn++;
      if (f.kind === 'emberLane' && f.shape.kind === 'lane') this.lane(f, f.shape, stage, tellProgress(seenAt, f.startAt, t), t, clock, dt, lw, lights, reducedFlashes);
      else if (f.kind === 'rift' && f.shape.kind === 'lane') this.rift(f, f.shape, stage, t, clock, dt, lw, lights, reducedFlashes);
      else if (f.kind === 'mote') this.mote(f, stage, tellProgress(seenAt, f.startAt, t), t, clock, dt, lw, lights, reducedFlashes);
    }
    if (this.seen.size > list.length + 8) this.prune(list);
  }

  private prune(list: readonly FieldView[]): void {
    for (const id of this.seen.keys()) if (!list.some((f) => f.id === id)) { this.seen.delete(id); this.spawnT.delete(id); }
  }

  /** Particle cadence per field: true once every `every` seconds. */
  private tick(id: number, dt: number, every: number): boolean {
    const v = (this.spawnT.get(id) ?? 0) - dt;
    if (v > 0) { this.spawnT.set(id, v); return false; }
    this.spawnT.set(id, v + every);
    return true;
  }

  private lane(f: FieldView, s: Lane, stage: ReturnType<typeof fieldStage>, p: number, t: number, clock: number, dt: number, lw: number, lights: LightBuffer, rf: boolean): void {
    const g = this.ground, ed = this.edges;
    const L = laneLook(stage, p, liveAlpha(f, t), clock, rf);
    const P = LANE_PALETTE;
    const full = toIso(laneQuad(s, 0, 1, 1, quad));
    g.poly(full).fill({ color: P.danger, alpha: L.baseA });
    if (L.charA > 0) g.poly(toIso(laneQuad(s, 0.02, 0.98, 0.55, quad))).fill({ color: P.char, alpha: L.charA });
    if (L.front > 0) g.poly(toIso(laneQuad(s, 0, L.front, 1, quad))).fill({ color: P.danger, alpha: L.fillA });
    if (stage === 'pending' && L.front < 1) {
      // The hot leading edge of the growing tell.
      g.poly(toIso(laneQuad(s, Math.max(0, L.front - 0.03), L.front, 1, quad))).fill({ color: P.rim, alpha: 0.85 });
    }
    // Hatched edges: crimson stripes over a char band.
    for (const side of [1, -1]) {
      const h = s.width / 2, band = Math.min(0.24, h * 0.5);
      const nx = -s.dir.y * side, ny = s.dir.x * side;
      quad.length = 0;
      const ox = nx * h, oy = ny * h, ix = nx * (h - band), iy = ny * (h - band);
      quad.push(s.from.x + ox, s.from.y + oy, s.from.x + s.dir.x * s.length + ox, s.from.y + s.dir.y * s.length + oy,
        s.from.x + s.dir.x * s.length + ix, s.from.y + s.dir.y * s.length + iy, s.from.x + ix, s.from.y + iy);
      g.poly(toIso(quad)).fill({ color: P.char, alpha: L.hatchA * 0.85 });
    }
    for (const st of hatchStripes(s, L.hatchPhase, stripes)) g.poly(toIso(st)).fill({ color: P.danger, alpha: L.hatchA });
    if (L.flash > 0) g.poly(full).fill({ color: P.rim, alpha: 0.25 * L.flash });
    if (L.charA > 0) {
      // Burning: glowing seams crawl along the charred core (additive, above the bodies) — a still lane is a tell.
      const h = s.width * 0.3, nx = -s.dir.y, ny = s.dir.x;
      for (const d of laneSeams(s.length, clock, rf)) {
        const x = s.from.x + s.dir.x * d, y = s.from.y + s.dir.y * d;
        const kx = s.dir.x * 0.12, ky = s.dir.y * 0.12;
        ed.poly(toIso([x + nx * h, y + ny * h, x + kx, y + ky, x - nx * h, y - ny * h]), false)
          .stroke({ width: 1.6 * lw, color: P.rim, alpha: 0.55 * L.charA, cap: 'round', join: 'round' });
      }
    }
    g.poly(full).stroke({ width: 2.4 * lw, color: P.danger, alpha: L.rimA, join: 'round' });
    ed.poly(full).stroke({ width: 1.3 * lw, color: P.rim, alpha: L.rimA * (stage === 'pending' ? 0.55 : 0.7), join: 'round' });
    // Light along the lane (red, never the brazier's warm hue).
    const n = Math.max(1, Math.min(3, Math.round(s.length / 3)));
    for (let i = 0; i < n; i++) {
      const a = (s.length * (i + 0.5)) / n;
      const x = s.from.x + s.dir.x * a, y = s.from.y + s.dir.y * a;
      lights.push((x - y) * ISO_X, (x + y) * ISO_Y, Math.max(1.6, s.length / n), P.light, L.lightA);
    }
    // Red-hot motes rising from a burning lane.
    const em = this.emit;
    if (em && stage !== 'pending' && this.tick(f.id, dt, Math.max(0.025, 0.25 / Math.max(1, s.length)))) {
      const a = em.rng.next() * s.length, c = (em.rng.next() - 0.5) * s.width * 0.8;
      em.embers(s.from.x + s.dir.x * a - s.dir.y * c, s.from.y + s.dir.y * a + s.dir.x * c, 0.05, 1, 0.1, P.mote, 1.6);
    }
  }

  private rift(f: FieldView, s: Lane, stage: ReturnType<typeof fieldStage>, t: number, clock: number, dt: number, lw: number, lights: LightBuffer, rf: boolean): void {
    const R = RIFT_PALETTE;
    const a = stage === 'pending' ? 0.35 : liveAlpha(f, t);
    const pulse = rf ? 0.85 : 0.8 + 0.2 * Math.sin(clock * 9 + f.id);
    const pts = toIso(riftPath(s, f.id, path));
    // Dark fissure, then a glowing core above the bodies.
    this.ground.poly(pts, false).stroke({ width: Math.max(2, s.width * 6) * lw, color: R.dark, alpha: 0.85 * a, cap: 'round', join: 'round' });
    this.edges.poly(pts, false).stroke({ width: 3.4 * lw, color: R.edge, alpha: 0.55 * a * pulse, cap: 'round', join: 'round' });
    this.edges.poly(pts, false).stroke({ width: 1.4 * lw, color: R.core, alpha: 0.9 * a * pulse, cap: 'round', join: 'round' });
    const mid = s.length / 2;
    const x = s.from.x + s.dir.x * mid, y = s.from.y + s.dir.y * mid;
    lights.push((x - y) * ISO_X, (x + y) * ISO_Y, Math.max(1.8, s.length * 0.6), R.light, 0.55 * a * pulse);
    const em = this.emit;
    if (em && stage !== 'pending' && this.tick(f.id, dt, 0.09)) {
      const k = em.rng.next() * s.length;
      em.dust(s.from.x + s.dir.x * k, s.from.y + s.dir.y * k, 1, 0.15, 0x6a5e50);
    }
  }

  private mote(f: FieldView, stage: ReturnType<typeof fieldStage>, p: number, t: number, clock: number, dt: number, lw: number, lights: LightBuffer, rf: boolean): void {
    const M = MOTE_PALETTE;
    const c = f.shape.kind === 'circle' ? f.shape.center : f.shape.from;
    const r = f.shape.kind === 'circle' ? f.shape.radius : 1;
    const span = Math.max(1e-6, f.until - f.startAt);
    const look = moteLook(stage, liveAlpha(f, t), p, (f.until - t) / span);
    const ix = (c.x - c.y) * ISO_X, iy = (c.x + c.y) * ISO_Y;
    const orb = 0.28 * (rf ? 1 : 1 + 0.08 * Math.sin(clock * 11 + f.id));
    this.ground.ellipse(ix, iy, r * look.ringK * ISO_RX, r * look.ringK * ISO_RY).stroke({ width: 1.6 * lw, color: M.swirl, alpha: look.ringA });
    this.ground.ellipse(ix, iy - 18, orb * ISO_RX, orb * ISO_RX).fill({ color: M.core, alpha: 0.85 * look.orbA });
    this.edges.ellipse(ix, iy - 18, orb * ISO_RX, orb * ISO_RX).stroke({ width: 2 * lw, color: M.rim, alpha: 0.9 * look.orbA });
    lights.push(ix, iy, 1.6, M.light, 0.5 * look.orbA);
    const em = this.emit;
    if (em && stage !== 'pending' && this.tick(f.id, dt, 0.05)) {
      // Motes drawn inward along the pull ring.
      const ang = em.rng.next() * Math.PI * 2, rr = r * look.ringK;
      em.streak(c.x + Math.cos(ang) * rr, c.y + Math.sin(ang) * rr, 0.6, -Math.cos(ang) * rr * 2.2, -Math.sin(ang) * rr * 2.2, M.swirl, 0.3, 0.7);
    }
  }

  clear(): void {
    this.ground.clear();
    this.edges.clear();
    this.tellIds.clear();
    this.seen.clear();
    this.spawnT.clear();
    this.drewLast = false;
    this.drawn = 0;
  }

  destroy(): void {
    this.ground.destroy();
    this.edges.destroy();
  }
}
