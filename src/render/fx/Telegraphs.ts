/**
 * Ground telegraphs and the ability aim preview, drawn as iso-projected vector decals under bodies.
 *
 * Each enemy telegraph has a faint full-area fill, a crisp outline, and an inner fill that grows 0 → 1
 * over its duration with a bright leading edge. Normal = ember orange-red; heavy = crimson with a pulse
 * that quickens toward impact. The same shapes are added to the light map so a telegraph stays
 * readable in darkness, and nothing in the particle layers can hide it (they are additive/translucent).
 * The aim preview uses cold bone-white (muted red when invalid).
 */
import { Graphics } from 'pixi.js';
import type { Telegraph } from '../../sim/types';
import { COL } from '../art/palette';
import { ISO_RX, ISO_RY, ISO_X, ISO_Y } from '../constants';
import type { AimPreview } from './aim';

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
  private drewLast = false;

  constructor(private readonly glow: Graphics) {}

  update(list: readonly Telegraph[], simTime: number, clock: number, aim: AimPreview | null, zoom: number): void {
    const g = this.gfx;
    const gl = this.glow;
    if (list.length === 0 && !aim) {
      if (this.drewLast) { g.clear(); gl.clear(); this.drewLast = false; }
      return;
    }
    g.clear();
    gl.clear();
    this.drewLast = true;
    const lw = 1.6 / zoom;
    for (const t of list) this.drawTelegraph(t, simTime, clock, lw);
    if (aim) this.drawAim(aim, lw, clock);
  }

  private drawTelegraph(t: Telegraph, simTime: number, clock: number, lw: number): void {
    const g = this.gfx, gl = this.glow;
    const p = Math.max(0, Math.min(1, t.duration > 0 ? (simTime - t.start) / t.duration : 1));
    const heavy = t.danger === 'heavy';
    const color = t.team === 'player' ? COL.bone : heavy ? COL.telegraphHeavy : COL.telegraph;
    const pulse = heavy ? 0.6 + 0.4 * Math.sin(clock * (9 + p * 16)) : 1;
    const baseA = heavy ? 0.16 : 0.12;
    const fillA = (heavy ? 0.22 : 0.18) + p * 0.16 + (p > 0.92 ? 0.12 : 0);
    const outlineA = (0.75 + 0.25 * p) * pulse;
    const cx = t.pos.x, cy = t.pos.y;
    const glowA = 0.18 + 0.22 * p;
    switch (t.shape) {
      case 'circle': {
        const ix = (cx - cy) * ISO_X, iy = (cx + cy) * ISO_Y;
        const r = t.radius;
        g.ellipse(ix, iy, r * ISO_RX, r * ISO_RY).fill({ color, alpha: baseA });
        if (p > 0) g.ellipse(ix, iy, r * p * ISO_RX, r * p * ISO_RY).fill({ color, alpha: fillA });
        if (p > 0.02 && p < 1) g.ellipse(ix, iy, r * p * ISO_RX, r * p * ISO_RY).stroke({ width: lw * 0.9, color: 0xffd0a0, alpha: 0.55 });
        g.ellipse(ix, iy, r * ISO_RX, r * ISO_RY).stroke({ width: lw * (heavy ? 1.6 : 1.2), color, alpha: outlineA });
        if (heavy) g.ellipse(ix, iy, r * 0.9 * ISO_RX, r * 0.9 * ISO_RY).stroke({ width: lw * 0.7, color, alpha: outlineA * 0.6 });
        gl.ellipse(ix, iy, r * ISO_RX, r * ISO_RY).fill({ color, alpha: glowA });
        break;
      }
      case 'ring': {
        const r0 = t.innerRadius ?? t.radius * 0.5, r1 = t.radius;
        const full = conePts(cx, cy, 0, Math.PI, r1, r0);
        g.poly(full).fill({ color, alpha: baseA });
        const rp = r0 + (r1 - r0) * p;
        if (p > 0) g.poly(conePts(cx, cy, 0, Math.PI, rp, r0)).fill({ color, alpha: fillA });
        const ix = (cx - cy) * ISO_X, iy = (cx + cy) * ISO_Y;
        g.ellipse(ix, iy, r1 * ISO_RX, r1 * ISO_RY).stroke({ width: lw * 1.2, color, alpha: outlineA });
        g.ellipse(ix, iy, r0 * ISO_RX, r0 * ISO_RY).stroke({ width: lw, color, alpha: outlineA * 0.8 });
        gl.poly(full).fill({ color, alpha: glowA });
        break;
      }
      case 'cone': {
        const half = t.halfAngle ?? Math.PI / 4;
        const full = conePts(cx, cy, t.dir, half, t.radius);
        g.poly(full).fill({ color, alpha: baseA });
        if (p > 0) {
          g.poly(conePts(cx, cy, t.dir, half, t.radius * p)).fill({ color, alpha: fillA });
          if (p < 1) { const edge = conePts(cx, cy, t.dir, half, t.radius * p, t.radius * p * 0.97); g.poly(edge).fill({ color: 0xffd0a0, alpha: 0.5 }); }
        }
        g.poly(full).stroke({ width: lw * (heavy ? 1.6 : 1.2), color, alpha: outlineA });
        gl.poly(full).fill({ color, alpha: glowA });
        break;
      }
      case 'line': {
        const len = t.length ?? t.radius;
        const half = (t.width ?? 1) / 2;
        const dx = Math.cos(t.dir), dy = Math.sin(t.dir);
        const full = rectPts(cx, cy, dx, dy, len, half);
        g.poly(full).fill({ color, alpha: baseA });
        if (p > 0) {
          g.poly(rectPts(cx, cy, dx, dy, len * p, half)).fill({ color, alpha: fillA });
          if (p < 1) g.poly(rectPts(cx, cy, dx, dy, len * p, half, Math.max(0, len * p - 0.12))).fill({ color: 0xffd0a0, alpha: 0.55 });
        }
        g.poly(full).stroke({ width: lw * (heavy ? 1.6 : 1.2), color, alpha: outlineA });
        // Chevrons pointing along the line for direction.
        const n = Math.max(1, Math.floor(len / 1.6));
        for (let i = 0; i < n; i++) {
          const s = (i + 0.6) / n * len;
          pts.length = 0;
          const nx = -dy, ny = dx;
          iso(cx + dx * (s - 0.25) + nx * half * 0.5, cy + dy * (s - 0.25) + ny * half * 0.5);
          iso(cx + dx * s, cy + dy * s);
          iso(cx + dx * (s - 0.25) - nx * half * 0.5, cy + dy * (s - 0.25) - ny * half * 0.5);
          g.poly(pts.slice(), false).stroke({ width: lw, color, alpha: outlineA * 0.55 });
        }
        gl.poly(full).fill({ color, alpha: glowA });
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

  destroy(): void { this.gfx.destroy(); }
}
