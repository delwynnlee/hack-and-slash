/**
 * Particle presets (sparks, blood, dust, embers, debris, shockwaves…) on top of the two particle layers:
 * `normal` (alpha-blended, under the light pass: blood, dust, debris, ash) and `add` (additive, above
 * the light pass: sparks, fire, glows). Counts scale with the user's effects density. Telegraph
 * readability rule: everything here is short-lived and either additive or semi-transparent.
 * Additive flashes near the player are capped (flashCap.ts) so the Revenant stays visible.
 */
import type { Texture } from 'pixi.js';
import { Rng } from '../../core/rng';
import { COL } from '../art/palette';
import type { TextureBank } from '../paint/bank';
import type { Decals } from './Decals';
import { capFlash, createFlashGuard, nearPlayerScale, refillFlashGuard } from './flashCap';
import { PF_BOUNCE, PF_FADE_IN, PF_FLAT, PF_GROUND, PF_LAND, PF_SPIN, PF_STRETCH, type P, type ParticleLayer } from './Particles';

const TAU = Math.PI * 2;

export class Emitters {
  density = 1;
  readonly rng = new Rng('hc-render-fx');
  /** Player position + rolling opacity budget for additive flashes near the player (see flashCap.ts). */
  readonly guard = createFlashGuard();
  private t: Record<string, Texture> = {};

  constructor(bank: TextureBank, readonly normal: ParticleLayer, readonly add: ParticleLayer, private readonly decals: Decals) {
    for (const k of ['dot', 'glow', 'spark', 'ember', 'smoke0', 'smoke1', 'dust', 'drop', 'splat0', 'splat1', 'splat2', 'chunk0', 'chunk1', 'chunk2', 'bone0', 'bone1', 'clod', 'flake', 'ring', 'shock', 'crack0', 'crack1', 'scorch', 'flame0', 'flame1', 'rune', 'hole', 'spike0', 'spike1', 'spike2', 'mote', 'streak', 'crackline']) {
      this.t[k] = bank.tex(`fx.${k}`);
    }
    normal.onLand = (p) => this.onLand(p);
  }

  tex(k: string): Texture { return this.t[k]; }

  private n(count: number): number {
    const v = count * this.density;
    const whole = Math.floor(v);
    return whole + (this.rng.next() < v - whole ? 1 : 0);
  }

  private r(lo: number, hi: number): number { return this.rng.range(lo, hi); }

  private onLand(p: P): void {
    if (p.tag === 1 && this.rng.chance(0.35)) {
      const k = this.rng.int(0, 2);
      this.decals.add(this.t[`splat${k}`], p.x, p.y, this.r(0.12, 0.24), this.r(5, 8), 0.85, 0xffffff, 0, this.rng.next());
    }
  }

  // ───────────── primitives ─────────────
  private spray(layer: ParticleLayer, tex: string, x: number, y: number, z: number, count: number, dx: number, dy: number, spread: number,
    speed: [number, number], up: [number, number], life: [number, number], size: [number, number], end: number, tint: number, flags: number, gravity: number, drag: number, stretch = 0): void {
    const base = Math.atan2(dy, dx);
    const hasDir = dx !== 0 || dy !== 0;
    for (let i = 0, c = this.n(count); i < c; i++) {
      const p = layer.spawn(this.t[tex], x, y, z, this.r(life[0], life[1]));
      if (!p) return;
      const a = hasDir ? base + this.r(-spread, spread) : this.r(0, TAU);
      const sp = this.r(speed[0], speed[1]);
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.vz = this.r(up[0], up[1]);
      const s = this.r(size[0], size[1]);
      p.s0 = s; p.s1 = s * end;
      p.tint = tint; p.flags = flags; p.gravity = gravity; p.drag = drag; p.stretch = stretch;
      p.rot = this.r(0, TAU); p.vrot = this.r(-8, 8);
    }
  }

  // ───────────── combat ─────────────
  sparks(x: number, y: number, z: number, dx: number, dy: number, count: number, color = COL.emberHot, speed = 7): void {
    this.spray(this.add, 'spark', x, y, z, count, dx, dy, 0.9, [speed * 0.5, speed * 1.4], [1, 5], [0.18, 0.42], [0.45, 0.8], 0.4, color, PF_STRETCH | PF_GROUND, 14, 1.5, 0.012);
    this.spray(this.add, 'dot', x, y, z, Math.ceil(count * 0.3), dx, dy, 1.2, [1, 3], [0, 2], [0.12, 0.2], [0.5, 0.9], 1.6, color, 0, 0, 4);
  }

  blood(x: number, y: number, z: number, dx: number, dy: number, count: number, scale = 1, color = COL.blood): void {
    this.spray(this.normal, 'drop', x, y, z, count, dx, dy, 0.8, [1.5 * scale, 4.5 * scale], [1, 4], [0.45, 0.8], [0.7 * scale, 1.2 * scale], 0.8, color, PF_GROUND | PF_LAND | PF_STRETCH, 16, 0.6, 0.006);
    // Tag drops so landing ones may stain the floor.
    this.normal.tagRecent(Math.ceil(count * this.density) + 1, PF_LAND, 1);
    this.spray(this.normal, 'smoke0', x, y, z, Math.ceil(count * 0.25), dx, dy, 0.6, [0.5, 1.5], [0, 0.6], [0.3, 0.5], [0.25 * scale, 0.4 * scale], 2, color, 0, 0, 3);
  }

  dust(x: number, y: number, count: number, radius: number, tint = 0x8a7c6c): void {
    for (let i = 0, c = this.n(count); i < c; i++) {
      const a = this.r(0, TAU), d = this.r(0, radius);
      const p = this.normal.spawn(this.t[this.rng.chance(0.5) ? 'dust' : 'smoke1'], x + Math.cos(a) * d, y + Math.sin(a) * d, this.r(0, 0.2), this.r(0.6, 1.1));
      if (!p) return;
      p.vx = Math.cos(a) * this.r(0.8, 2.2); p.vy = Math.sin(a) * this.r(0.8, 2.2); p.vz = this.r(0.2, 0.9);
      p.drag = 2.5; p.s0 = this.r(0.5, 0.8); p.s1 = p.s0 * 2.1; p.a0 = 0.55; p.tint = tint; p.rot = this.r(0, TAU);
      p.flags = PF_FADE_IN;
    }
  }

  /** Expanding flat ring on the ground (shockwave). `radius` in world units at the end of life. */
  shockwave(x: number, y: number, radius: number, color = 0xffe2b0, life = 0.42, additive = true, thick = true): void {
    const layer = additive ? this.add : this.normal;
    const p = layer.spawn(this.t[thick ? 'shock' : 'ring'], x, y, 0.02, life);
    if (!p) return;
    const k = 2 * 45.25 / 128;
    // A thick additive shock front centred near the Revenant (Leap landing) is dimmed by proximity so
    // its bright early disc does not white him out (D7); thin rings (riposte, pale ring) are accents.
    const near = additive && thick ? nearPlayerScale(this.guard, x, y) : 1;
    p.s0 = radius * k * 0.2; p.s1 = radius * k * 1.05; p.tint = color; p.a0 = (additive ? 0.6 : 0.75) * near; p.flags = PF_FLAT;
  }

  /** Advance per-frame state (the near-player flash budget refills). */
  tick(dt: number): void { refillFlashGuard(this.guard, dt); }

  flash(x: number, y: number, z: number, size: number, color: number, life = 0.18, alpha = 1): void {
    alpha = capFlash(this.guard, x, y, alpha);
    if (alpha < 0.02) return;
    const p = this.add.spawn(this.t.glow, x, y, z, life);
    if (!p) return;
    p.s0 = size * 0.6; p.s1 = size; p.tint = color; p.a0 = alpha;
  }

  embers(x: number, y: number, z: number, count: number, spread: number, color = COL.ember, rise = 1.6): void {
    for (let i = 0, c = this.n(count); i < c; i++) {
      const a = this.r(0, TAU), d = this.r(0, spread);
      const p = this.add.spawn(this.t.ember, x + Math.cos(a) * d, y + Math.sin(a) * d, z + this.r(-0.1, 0.2), this.r(0.6, 1.3));
      if (!p) return;
      p.vx = this.r(-0.5, 0.5); p.vy = this.r(-0.5, 0.5); p.vz = this.r(rise * 0.5, rise * 1.2);
      p.drag = 1.2; p.s0 = this.r(0.6, 1.1); p.s1 = 0.2; p.tint = color; p.flags = PF_FADE_IN;
    }
  }

  smoke(x: number, y: number, z: number, count: number, spread: number, tint = 0x2a2626, alpha = 0.5): void {
    for (let i = 0, c = this.n(count); i < c; i++) {
      const a = this.r(0, TAU), d = this.r(0, spread);
      const p = this.normal.spawn(this.t[this.rng.chance(0.5) ? 'smoke0' : 'smoke1'], x + Math.cos(a) * d, y + Math.sin(a) * d, z, this.r(0.8, 1.5));
      if (!p) return;
      p.vx = Math.cos(a) * this.r(0.2, 0.8); p.vy = Math.sin(a) * this.r(0.2, 0.8); p.vz = this.r(0.5, 1.2);
      p.drag = 1.5; p.s0 = this.r(0.5, 0.8); p.s1 = p.s0 * 2.4; p.a0 = alpha; p.tint = tint; p.rot = this.r(0, TAU);
      p.flags = PF_FADE_IN | PF_SPIN; p.vrot = this.r(-0.6, 0.6);
    }
  }

  debris(x: number, y: number, count: number, kind: 'rock' | 'bone' | 'dirt', speed = 4, z = 0.1): void {
    for (let i = 0, c = this.n(count); i < c; i++) {
      const key = kind === 'rock' ? `chunk${this.rng.int(0, 2)}` : kind === 'bone' ? `bone${this.rng.int(0, 1)}` : 'clod';
      const a = this.r(0, TAU);
      const p = this.normal.spawn(this.t[key], x, y, z, this.r(0.9, 1.6));
      if (!p) return;
      const sp = this.r(speed * 0.3, speed);
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.vz = this.r(2.5, 6);
      p.gravity = 18; p.s0 = this.r(0.6, 1.1); p.s1 = p.s0; p.rot = this.r(0, TAU); p.vrot = this.r(-12, 12);
      p.flags = PF_GROUND | PF_BOUNCE | PF_SPIN;
    }
  }

  fire(x: number, y: number, z: number, count: number, spread: number, scale = 1): void {
    for (let i = 0, c = this.n(count); i < c; i++) {
      const a = this.r(0, TAU), d = this.r(0, spread);
      const p = this.add.spawn(this.t[this.rng.chance(0.5) ? 'flame0' : 'flame1'], x + Math.cos(a) * d, y + Math.sin(a) * d, z, this.r(0.35, 0.7));
      if (!p) return;
      p.vz = this.r(1, 2.4); p.vx = this.r(-0.4, 0.4); p.vy = this.r(-0.4, 0.4);
      p.s0 = this.r(0.6, 1) * scale; p.s1 = 0.2 * scale; p.tint = this.rng.chance(0.3) ? 0xffd080 : 0xffffff; p.rot = this.r(-0.25, 0.25);
    }
    this.embers(x, y, z + 0.3, count * 0.5, spread, COL.ember, 2.2);
  }

  motes(x: number, y: number, z: number, count: number, color: number, radius: number, rise = 1.2): void {
    for (let i = 0, c = this.n(count); i < c; i++) {
      const a = this.r(0, TAU), d = this.r(radius * 0.3, radius);
      const p = this.add.spawn(this.t.mote, x + Math.cos(a) * d, y + Math.sin(a) * d, z + this.r(0, 0.8), this.r(0.6, 1.1));
      if (!p) return;
      p.vz = this.r(rise * 0.6, rise * 1.3); p.vx = -Math.cos(a) * 0.3; p.vy = -Math.sin(a) * 0.3;
      p.s0 = this.r(0.7, 1.2); p.s1 = 0.3; p.tint = color; p.flags = PF_FADE_IN;
    }
  }

  /** Fissure: rock spikes erupting along a line, staggered by distance. */
  spikesLine(x: number, y: number, dirX: number, dirY: number, length: number, halfWidth: number): void {
    const steps = Math.max(3, Math.round(length * 1.6 * Math.max(0.5, this.density)));
    const nx = -dirY, ny = dirX;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const off = this.r(-halfWidth, halfWidth) * 0.8;
      const px = x + dirX * length * t + nx * off, py = y + dirY * length * t + ny * off;
      const p = this.normal.spawn(this.t[`spike${this.rng.int(0, 2)}`], px, py, -0.6, 0.55 + t * 0.35);
      if (!p) break;
      p.vz = 5.5 + this.r(0, 1.5); p.gravity = 22; p.s0 = this.r(0.9, 1.4); p.s1 = p.s0 * 0.9; p.flags = PF_GROUND; p.rot = this.r(-0.25, 0.25);
      this.dust(px, py, 1.2, 0.3, 0x6a5e50);
      if (this.rng.chance(0.5)) this.debris(px, py, 1, 'rock', 2.5);
    }
  }

  streak(x: number, y: number, z: number, vx: number, vy: number, color: number, life = 0.25, size = 1): void {
    const p = this.add.spawn(this.t.streak, x, y, z, life);
    if (!p) return;
    p.vx = vx; p.vy = vy; p.drag = 6; p.s0 = size; p.s1 = size * 0.4; p.tint = color; p.flags = PF_STRETCH; p.stretch = 0.004; p.a0 = 0.7;
  }

  drip(x: number, y: number, z: number, color = COL.blood): void {
    const p = this.normal.spawn(this.t.drop, x + this.r(-0.12, 0.12), y + this.r(-0.12, 0.12), z, 0.9);
    if (!p) return;
    p.gravity = 12; p.s0 = this.r(0.5, 0.8); p.s1 = p.s0; p.tint = color; p.flags = PF_GROUND | PF_LAND | PF_STRETCH; p.stretch = 0.004; p.tag = 1;
  }

  bubbles(x: number, y: number, z: number, color: number): void {
    const p = this.add.spawn(this.t.dot, x + this.r(-0.25, 0.25), y + this.r(-0.25, 0.25), z, this.r(0.5, 0.9));
    if (!p) return;
    p.vz = this.r(0.6, 1.2); p.s0 = this.r(0.4, 0.7); p.s1 = p.s0 * 1.4; p.tint = color; p.a0 = 0.7; p.flags = PF_FADE_IN;
  }

  // ───────────── composite impacts ─────────────
  /**
   * Ground impact of a Sundering Slam / Ruinous Leap: a hot shock ring, a second pale ring, an expanding
   * ring of dust, rock debris, sparks and a dark crack decal that fades within ~2 s (the glowing crack
   * web on top lives in ImpactMarks).
   */
  slamImpact(x: number, y: number, radius: number, heavy: boolean): void {
    this.shockwave(x, y, radius * 1.15, 0xffb070, heavy ? 0.5 : 0.42, true, true);
    if (!heavy) this.shockwave(x, y, radius * 0.75, 0xffe0b0, 0.28, true, false);
    this.shockwave(x, y, radius * 1.25, 0x9a8670, 0.7, false, false);
    this.dustRing(x, y, radius, heavy ? 16 : 12);
    this.dust(x, y, 6 + radius * 2, radius * 0.4);
    this.debris(x, y, 6 + radius * 2, 'rock', 3 + radius);
    this.sparks(x, y, 0.1, 0, 0, heavy ? 12 : 8, COL.emberHot, 5);
    const k = this.rng.int(0, 1);
    this.decals.add(this.t[`crack${k}`], x, y, radius * 1.0, 2.0, 1, 0xffffff, 0.05, this.rng.next());
  }

  /** Dust thrown outward in a ring (reads as a shock front on the floor). */
  dustRing(x: number, y: number, radius: number, count: number): void {
    const n = this.n(count);
    for (let i = 0; i < n; i++) {
      const a = (i / Math.max(1, n)) * TAU + this.r(-0.15, 0.15);
      const r0 = radius * 0.35;
      const p = this.normal.spawn(this.t[this.rng.chance(0.5) ? 'dust' : 'smoke1'], x + Math.cos(a) * r0, y + Math.sin(a) * r0, this.r(0, 0.15), this.r(0.55, 0.85));
      if (!p) return;
      const sp = radius * this.r(2.6, 3.4);
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.vz = this.r(0.1, 0.5);
      p.drag = 4.5; p.s0 = this.r(0.55, 0.8); p.s1 = p.s0 * 2.2; p.a0 = 0.6; p.tint = 0x9a8a78; p.rot = this.r(0, TAU);
      p.flags = PF_FADE_IN;
    }
  }

  explosion(x: number, y: number, radius: number, color = COL.ember): void {
    this.flash(x, y, 0.4, radius * 1.1, color, 0.22, 0.6);
    this.shockwave(x, y, radius, color, 0.35, true, true);
    this.fire(x, y, 0.1, 10 + radius * 4, radius * 0.5, 1.2);
    this.smoke(x, y, 0.4, 6 + radius * 2, radius * 0.5, 0x221c1a, 0.55);
    this.sparks(x, y, 0.3, 0, 0, 10, COL.emberHot, 6);
    this.decals.add(this.t.scorch, x, y, radius * 0.9, 6, 0.85);
  }

  burst(x: number, y: number, z: number, kind: 'bone' | 'blood', scale: number): void {
    if (kind === 'bone') {
      this.debris(x, y, 10 * scale, 'bone', 4.5, z);
      this.smoke(x, y, z, 5 * scale, 0.3, 0x8a8070, 0.45);
      this.flash(x, y, z, 1.4 * scale, 0xd8d0c0, 0.15, 0.6);
    } else {
      this.blood(x, y, z, 0, 0, 22 * scale, 1.3);
      this.debris(x, y, 5 * scale, 'dirt', 3.5, z);
      this.decals.add(this.t[`splat${this.rng.int(0, 2)}`], x, y, 0.7 * scale, 9, 0.9, 0xffffff, 0.1, this.rng.next());
    }
  }

  riseDirt(x: number, y: number): void {
    this.decals.add(this.t.hole, x, y, 0.55, 3.5, 0.95, 0xffffff, 0.15);
    this.debris(x, y, 7, 'dirt', 2.2);
    this.dust(x, y, 6, 0.4, 0x6a5a48);
  }

  runeCircle(x: number, y: number, radius: number, color: number, life = 1.2): void {
    const p = this.add.spawn(this.t.rune, x, y, 0.03, life);
    if (!p) return;
    const k = 2 * 45.25 / 128;
    p.s0 = radius * k * 0.85; p.s1 = radius * k; p.tint = color; p.a0 = 0.8; p.flags = PF_FLAT | PF_FADE_IN;
  }

  fissureDecal(x: number, y: number, dirX: number, dirY: number, length: number): void {
    const steps = Math.max(2, Math.round(length / 1.2));
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      this.decals.add(this.t[`crack${(i & 1)}`], x + dirX * length * t, y + dirY * length * t, 0.75, 5.5, 0.85, 0xffffff, 0.1 + t * 0.2, this.rng.next());
    }
  }
}

