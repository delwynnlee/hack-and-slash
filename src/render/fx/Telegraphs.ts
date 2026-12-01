/**
 * Ground telegraphs and the ability aim preview, drawn as iso-projected vector decals under bodies.
 *
 * Enemy telegraphs are built to read in a glance on a phone, in the dark:
 *   - the whole danger area is filled (dim), and a brighter fill grows from the owner toward the
 *     impact (centre → rim for circles, owner → tip for cones and lines) over the wind-up;
 *   - the growing front carries a hot leading edge, and the area has a crisp rim;
 *   - normal attacks are ember orange with a single rim; heavy attacks are blood crimson with a thick
 *     double rim, a soft outer halo and a pulse that quickens toward impact;
 *   - the last 10 % flashes so the moment of impact is unmistakable;
 *   - a normal telegraph starts 40 % filled and gives one bright pulse half-way (creative direction D3),
 *     so even the 0.55 s husk claw reads from its first frame;
 *   - `edges` (added above the bodies, additive) repeats the rim and the leading edge thinly, so the
 *     shape stays readable where enemies and the Revenant stand on it.
 * The same shapes are added to the light map (glowGfx) so a telegraph lights its own patch of floor,
 * and nothing in the particle layers can hide it. The aim preview uses cold bone-white (muted red when
 * invalid).
 */
import { Graphics } from 'pixi.js';
import type { Telegraph } from '../../sim/types';
import { COL } from '../art/palette';
import { ISO_RX, ISO_RY, ISO_X, ISO_Y } from '../constants';
import type { AimPreview } from './aim';
import { telegraphLook } from './telegraphLook';

const ARC_STEPS = 24;
const pts: number[] = [];

function iso(x: number, y: number): void { pts.push((x - y) * ISO_X, (x + y) * ISO_Y); }

function conePts(cx: number, cy: number, dir: number, half: number, r: number, r0 = 0): number[] {
  pts.length = 0;
  if (r0 <= 0) iso(cx, cy);
  for (let i = 0; i <= ARC_STEPS; i++) {
    const a = dir - half + (2 * half * i) / ARC_STEPS;
    iso(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  if (r0 > 0) for (let i = ARC_STEPS; i >= 0; i--) {
    const a = dir - half + (2 * half * i) / ARC_STEPS;
    iso(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
  }
  return pts.slice();
}

/** Open arc polyline (for leading edges). */
function arcPts(cx: number, cy: number, dir: number, half: number, r: number): number[] {
  pts.length = 0;
  for (let i = 0; i <= ARC_STEPS; i++) {
    const a = dir - half + (2 * half * i) / ARC_STEPS;
    iso(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return pts.slice();
}

function rectPts(x: number, y: number, dx: number, dy: number, len: number, halfW: number, from = 0): number[] {
  pts.length = 0;
  const nx = -dy, ny = dx;
  iso(x + dx * from + nx * halfW, y + dy * from + ny * halfW);
  iso(x + dx * len + nx * halfW, y + dy * len + ny * halfW);
  iso(x + dx * len - nx * halfW, y + dy * len - ny * halfW);
  iso(x + dx * from - nx * halfW, y + dy * from - ny * halfW);
  return pts.slice();
}

export class Telegraphs {
  readonly gfx = new Graphics();
  /** Thin additive rim / leading-edge pass drawn above the bodies (Renderer adds it to the emissive layer). */
  readonly edges = new Graphics();
  private drewLast = false;

  constructor(private readonly glow: Graphics) {
    this.edges.blendMode = 'add';
  }

  /**
   * @param skip Inc 3: ids drawn elsewhere (an ember lane's tell is drawn by the field layer in the danger look, never in
   *   the warm tell hue — render/fx/fieldLook.ts `isLaneTell`); null / empty = none.
   */
  update(list: readonly Telegraph[], simTime: number, clock: number, aim: AimPreview | null, zoom: number, skip: ReadonlySet<number> | null = null): void {
    const g = this.gfx;
    const gl = this.glow;
    if (skip && skip.size > 0 && list.length > 0 && list.every((t) => skip.has(t.id))) list = [];
    if (list.length === 0 && !aim) {
      if (this.drewLast) { g.clear(); gl.clear(); this.edges.clear(); this.drewLast = false; }
      return;
    }
    g.clear();
    gl.clear();
    this.edges.clear();
    this.drewLast = true;
    const lw = 1 / zoom;
    const sk = skip && skip.size > 0 ? skip : null;
    for (const t of list) if (t.danger !== 'heavy' && !(sk && sk.has(t.id))) this.drawTelegraph(t, simTime, clock, lw);
    // Heavy telegraphs draw last so their rim reads on top of overlapping normal ones.
    for (const t of list) if (t.danger === 'heavy' && !(sk && sk.has(t.id))) this.drawTelegraph(t, simTime, clock, lw);
    if (aim) this.drawAim(aim, lw * 1.6, clock);
  }

  /** @param lw one screen point in iso-plane units */
  private drawTelegraph(t: Telegraph, simTime: number, clock: number, lw: number): void {
    const g = this.gfx, gl = this.glow, ed = this.edges;
    const p = Math.max(0, Math.min(1, t.duration > 0 ? (simTime - t.start) / t.duration : 1));
    const heavy = t.danger === 'heavy';
    const L = telegraphLook(heavy, t.team, p, clock);
    const { color, edge } = L;
    const f = L.front;
    const cx = t.pos.x, cy = t.pos.y;
    const rimW = L.rimW * lw;
    const edgeW = (heavy ? 1.6 : 1.3) * lw;
    switch (t.shape) {
      case 'circle': {
        const ix = (cx - cy) * ISO_X, iy = (cx + cy) * ISO_Y;
        const r = t.radius;
        const rx = r * ISO_RX, ry = r * ISO_RY;
        if (L.halo > 0) g.ellipse(ix, iy, rx + 4 * lw, ry + 2 * lw).stroke({ width: 6 * lw, color, alpha: L.halo });
        g.ellipse(ix, iy, rx, ry).fill({ color, alpha: L.baseA });
        if (f > 0) {
          g.ellipse(ix, iy, rx * f, ry * f).fill({ color, alpha: L.fillA });
          if (p < 1) {
            g.ellipse(ix, iy, rx * f, ry * f).stroke({ width: 2.6 * lw, color: edge, alpha: 0.9 });
            ed.ellipse(ix, iy, rx * f, ry * f).stroke({ width: edgeW, color: edge, alpha: L.edgeA * 0.8 });
          }
        }
        if (L.flash > 0) g.ellipse(ix, iy, rx, ry).fill({ color: edge, alpha: 0.22 * L.flash });
        g.ellipse(ix, iy, rx, ry).stroke({ width: rimW, color, alpha: L.rimA });
        if (L.double) g.ellipse(ix, iy, rx - 5 * lw, ry - 2.5 * lw).stroke({ width: 1.4 * lw, color: edge, alpha: L.rimA * 0.7 });
        ed.ellipse(ix, iy, rx, ry).stroke({ width: edgeW, color, alpha: L.edgeA });
        gl.ellipse(ix, iy, rx, ry).fill({ color, alpha: L.glowA });
        break;
      }
      case 'ring': {
        const r0 = t.innerRadius ?? t.radius * 0.5, r1 = t.radius;
        const full = conePts(cx, cy, 0, Math.PI, r1, r0);
        const ix = (cx - cy) * ISO_X, iy = (cx + cy) * ISO_Y;
        if (L.halo > 0) g.ellipse(ix, iy, r1 * ISO_RX + 4 * lw, r1 * ISO_RY + 2 * lw).stroke({ width: 6 * lw, color, alpha: L.halo });
        g.poly(full).fill({ color, alpha: L.baseA });
        const rp = r0 + (r1 - r0) * f;
        if (f > 0) {
          g.poly(conePts(cx, cy, 0, Math.PI, rp, r0)).fill({ color, alpha: L.fillA });
          if (p < 1) {
            g.ellipse(ix, iy, rp * ISO_RX, rp * ISO_RY).stroke({ width: 2.6 * lw, color: edge, alpha: 0.9 });
            ed.ellipse(ix, iy, rp * ISO_RX, rp * ISO_RY).stroke({ width: edgeW, color: edge, alpha: L.edgeA * 0.8 });
          }
        }
        if (L.flash > 0) g.poly(full).fill({ color: edge, alpha: 0.22 * L.flash });
        g.ellipse(ix, iy, r1 * ISO_RX, r1 * ISO_RY).stroke({ width: rimW, color, alpha: L.rimA });
        g.ellipse(ix, iy, r0 * ISO_RX, r0 * ISO_RY).stroke({ width: rimW * 0.7, color, alpha: L.rimA * 0.85 });
        ed.ellipse(ix, iy, r1 * ISO_RX, r1 * ISO_RY).stroke({ width: edgeW, color, alpha: L.edgeA });
        ed.ellipse(ix, iy, r0 * ISO_RX, r0 * ISO_RY).stroke({ width: edgeW, color, alpha: L.edgeA * 0.8 });
        gl.poly(full).fill({ color, alpha: L.glowA });
        break;
      }
      case 'cone': {
        const half = t.halfAngle ?? Math.PI / 4;
        const full = conePts(cx, cy, t.dir, half, t.radius);
        if (L.halo > 0) g.poly(full).stroke({ width: 7 * lw, color, alpha: L.halo, join: 'round' });
        g.poly(full).fill({ color, alpha: L.baseA });
        if (f > 0) {
          const rp = t.radius * f;
          g.poly(conePts(cx, cy, t.dir, half, rp)).fill({ color, alpha: L.fillA });
          if (p < 1) {
            const arc = arcPts(cx, cy, t.dir, half, rp);
            g.poly(arc, false).stroke({ width: 2.8 * lw, color: edge, alpha: 0.92, cap: 'round' });
            ed.poly(arc, false).stroke({ width: edgeW, color: edge, alpha: L.edgeA * 0.8, cap: 'round' });
          }
        }
        if (L.flash > 0) g.poly(full).fill({ color: edge, alpha: 0.22 * L.flash });
        g.poly(full).stroke({ width: rimW, color, alpha: L.rimA, join: 'round' });
        if (L.double) g.poly(arcPts(cx, cy, t.dir, half * 0.92, t.radius * 0.9), false).stroke({ width: 1.4 * lw, color: edge, alpha: L.rimA * 0.7 });
        ed.poly(full).stroke({ width: edgeW, color, alpha: L.edgeA, join: 'round' });
        gl.poly(full).fill({ color, alpha: L.glowA });
        break;
      }
      case 'line': {
        const len = t.length ?? t.radius;
        const half = (t.width ?? 1) / 2;
        const dx = Math.cos(t.dir), dy = Math.sin(t.dir);
        const full = rectPts(cx, cy, dx, dy, len, half);
        if (L.halo > 0) g.poly(full).stroke({ width: 7 * lw, color, alpha: L.halo, join: 'round' });
        g.poly(full).fill({ color, alpha: L.baseA });
        if (f > 0) {
          g.poly(rectPts(cx, cy, dx, dy, len * f, half)).fill({ color, alpha: L.fillA });
          if (p < 1) g.poly(rectPts(cx, cy, dx, dy, len * f, half, Math.max(0, len * f - 0.14))).fill({ color: edge, alpha: 0.85 });
        }
        if (L.flash > 0) g.poly(full).fill({ color: edge, alpha: 0.22 * L.flash });
        g.poly(full).stroke({ width: rimW, color, alpha: L.rimA, join: 'round' });
        if (L.double) g.poly(rectPts(cx, cy, dx, dy, len - 0.12, Math.max(0.05, half - 0.12), 0.12)).stroke({ width: 1.4 * lw, color: edge, alpha: L.rimA * 0.6 });
        ed.poly(full).stroke({ width: edgeW, color, alpha: L.edgeA, join: 'round' });
        // Chevrons pointing along the line for direction.
        const n = Math.max(1, Math.floor(len / 1.4));
        for (let i = 0; i < n; i++) {
          const s = (i + 0.6) / n * len;
          pts.length = 0;
          const nx = -dy, ny = dx;
          iso(cx + dx * (s - 0.3) + nx * half * 0.55, cy + dy * (s - 0.3) + ny * half * 0.55);
          iso(cx + dx * s, cy + dy * s);
          iso(cx + dx * (s - 0.3) - nx * half * 0.55, cy + dy * (s - 0.3) - ny * half * 0.55);
          const lit = s <= len * f;
          g.poly(pts.slice(), false).stroke({ width: 2 * lw, color: lit ? edge : color, alpha: lit ? 0.9 : L.rimA * 0.6, cap: 'round', join: 'round' });
        }
        gl.poly(full).fill({ color, alpha: L.glowA });
        break;
      }
    }
  }

  private drawAim(a: AimPreview, lw: number, clock: number): void {
    const g = this.gfx, gl = this.glow;
    const color = a.valid ? COL.bone : 0xa05050;
    const shimmer = 0.85 + 0.15 * Math.sin(clock * 5);
    const ox = a.origin.x, oy = a.origin.y;
    const dl = Math.hypot(a.dir.x, a.dir.y) || 1;
    const dx = a.dir.x / dl, dy = a.dir.y / dl;
    if (a.shape === 'circle') {
      const cx = ox + dx * a.length, cy = oy + dy * a.length;
      const ix = (cx - cy) * ISO_X, iy = (cx + cy) * ISO_Y;
      g.moveTo((ox - oy) * ISO_X, (ox + oy) * ISO_Y).lineTo(ix, iy).stroke({ width: lw * 0.8, color, alpha: 0.35 });
      g.ellipse(ix, iy, a.radius * ISO_RX, a.radius * ISO_RY).fill({ color, alpha: 0.12 }).stroke({ width: lw * 1.3, color, alpha: 0.85 * shimmer });
      g.ellipse(ix, iy, a.radius * 0.18 * ISO_RX, a.radius * 0.18 * ISO_RY).fill({ color, alpha: 0.5 });
      gl.ellipse(ix, iy, a.radius * ISO_RX, a.radius * ISO_RY).fill({ color: 0xc8d0e0, alpha: 0.3 });
    } else if (a.shape === 'line') {
      const full = rectPts(ox, oy, dx, dy, a.length, a.radius);
      g.poly(full).fill({ color, alpha: 0.12 }).stroke({ width: lw * 1.2, color, alpha: 0.8 * shimmer });
      pts.length = 0;
      const nx = -dy, ny = dx;
      const L = a.length;
      iso(ox + dx * (L - 0.5) + nx * a.radius * 0.8, oy + dy * (L - 0.5) + ny * a.radius * 0.8);
      iso(ox + dx * (L + 0.05), oy + dy * (L + 0.05));
      iso(ox + dx * (L - 0.5) - nx * a.radius * 0.8, oy + dy * (L - 0.5) - ny * a.radius * 0.8);
      g.poly(pts.slice(), false).stroke({ width: lw * 1.4, color, alpha: 0.9 });
      gl.poly(full).fill({ color: 0xc8d0e0, alpha: 0.25 });
    } else {
      const half = Math.atan2(a.radius, Math.max(0.01, a.length));
      const full = conePts(ox, oy, Math.atan2(dy, dx), half, a.length);
      g.poly(full).fill({ color, alpha: 0.12 }).stroke({ width: lw * 1.2, color, alpha: 0.8 * shimmer });
      gl.poly(full).fill({ color: 0xc8d0e0, alpha: 0.25 });
    }
  }

  destroy(): void { this.gfx.destroy(); this.edges.destroy(); }
}
