/**
 * Pooled 3D particle layer on a PixiJS ParticleContainer (one draw call per layer).
 *
 * Particles live in world space (x, y ground plane, z height) and are projected to the iso plane each
 * frame, so sparks arc up and fall back to the floor. Dead particles are swap-removed; the Pixi
 * Particle objects are recycled, so steady-state emission allocates nothing. Every texture must come
 * from the FX atlas page (ParticleContainer requirement).
 */
import { Particle, ParticleContainer, type BLEND_MODES, type Texture } from 'pixi.js';
import { ISO_X, ISO_Y, ISO_Z } from '../constants';

export const PF_STRETCH = 1;   // elongate along screen velocity (sparks, streaks)
export const PF_FLAT = 2;      // lies on the ground plane (rings, dust discs): 2:1 squash, no rotation
export const PF_GROUND = 4;    // collides with the floor (z ≥ 0), loses speed
export const PF_BOUNCE = 8;    // bounce once on landing
export const PF_LAND = 16;     // notify `onLand` once when touching the floor (stains)
export const PF_SPIN = 32;     // rotate with vrot
export const PF_FADE_IN = 64;  // fade in over the first 15 % of life

export class P {
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;
  gravity = 0;
  drag = 0;
  life = 1;
  max = 1;
  s0 = 1;
  s1 = 1;
  a0 = 1;
  rot = 0;
  vrot = 0;
  stretch = 0;
  flags = 0;
  tint = 0xffffff;
  /** Arbitrary tag for onLand handlers (e.g. stain colour). */
  tag = 0;
  readonly px: Particle;
  constructor(tex: Texture) {
    this.px = new Particle({ texture: tex, anchorX: 0.5, anchorY: 0.5 });
  }
}

export type LandHandler = (p: P) => void;

export class ParticleLayer {
  readonly container: ParticleContainer;
  private alive: P[] = [];
  private free: P[] = [];
  private cap: number;
  onLand: LandHandler | null = null;

  constructor(private readonly baseTexture: Texture, cap: number, blend: BLEND_MODES) {
    this.cap = cap;
    this.container = new ParticleContainer({
      texture: baseTexture,
      dynamicProperties: { position: true, rotation: true, vertex: true, color: true, uvs: true },
    });
    this.container.blendMode = blend;
  }

  get count(): number { return this.alive.length; }

  setCap(cap: number): void {
    this.cap = cap;
    while (this.alive.length > cap) this.kill(this.alive.length - 1);
  }

  /** Get a fresh particle (fields reset to defaults) or null when the budget is exhausted. */
  spawn(tex: Texture, x: number, y: number, z: number, life: number): P | null {
    if (this.alive.length >= this.cap) return null;
    const p = this.free.pop() ?? new P(this.baseTexture);
    p.x = x; p.y = y; p.z = z;
    p.vx = 0; p.vy = 0; p.vz = 0;
    p.gravity = 0; p.drag = 0;
    p.life = life; p.max = life;
    p.s0 = 1; p.s1 = 1; p.a0 = 1;
    p.rot = 0; p.vrot = 0; p.stretch = 0; p.flags = 0; p.tint = 0xffffff; p.tag = 0;
    const px = p.px;
    px.texture = tex;
    const da = tex.defaultAnchor;
    px.anchorX = da ? da.x : 0.5;
    px.anchorY = da ? da.y : 0.5;
    this.alive.push(p);
    this.container.particleChildren.push(px);
    return p;
  }

  /** Tag the most recently spawned `n` particles that carry `flag` (e.g. blood drops that may stain). */
  tagRecent(n: number, flag: number, tag: number): void {
    const list = this.alive;
    for (let i = Math.max(0, list.length - n); i < list.length; i++) if ((list[i].flags & flag) !== 0) list[i].tag = tag;
  }

  private kill(i: number): void {
    const list = this.alive;
    const kids = this.container.particleChildren;
    const last = list.length - 1;
    const p = list[i];
    if (i !== last) { list[i] = list[last]; kids[i] = kids[last]; }
    list.pop();
    kids.pop();
    this.free.push(p);
  }

  clear(): void {
    while (this.alive.length) this.kill(this.alive.length - 1);
    this.container.update();
  }

  update(dt: number): void {
    const list = this.alive;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) { this.kill(i); continue; }
      if (p.gravity !== 0) p.vz -= p.gravity * dt;
      if (p.drag !== 0) {
        const k = 1 / (1 + p.drag * dt);
        p.vx *= k; p.vy *= k; p.vz *= p.gravity !== 0 ? 1 : k;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const f = p.flags;
      if ((f & PF_GROUND) !== 0 && p.z < 0) {
        p.z = 0;
        if ((f & PF_LAND) !== 0 && this.onLand) { this.onLand(p); p.flags &= ~PF_LAND; }
        if ((f & PF_BOUNCE) !== 0 && p.vz < -1) { p.vz = -p.vz * 0.32; p.vx *= 0.55; p.vy *= 0.55; p.flags &= ~PF_BOUNCE; }
        else { p.vz = 0; p.vx *= 0.82; p.vy *= 0.82; p.vrot *= 0.8; }
      }
      const t = 1 - p.life / p.max;
      const e = 1 - (1 - t) * (1 - t);
      const size = p.s0 + (p.s1 - p.s0) * e;
      let alpha = p.a0 * (t > 0.6 ? (1 - t) / 0.4 : 1);
      if ((f & PF_FADE_IN) !== 0 && t < 0.15) alpha *= t / 0.15;
      const px = p.px;
      px.x = (p.x - p.y) * ISO_X;
      px.y = (p.x + p.y) * ISO_Y - p.z * ISO_Z;
      if ((f & PF_FLAT) !== 0) {
        px.rotation = 0;
        px.scaleX = size;
        px.scaleY = size * 0.5;
      } else if ((f & PF_STRETCH) !== 0) {
        const svx = (p.vx - p.vy) * ISO_X, svy = (p.vx + p.vy) * ISO_Y - p.vz * ISO_Z;
        const sp = Math.hypot(svx, svy);
        px.rotation = sp > 1e-3 ? Math.atan2(svy, svx) : p.rot;
        px.scaleX = size * (1 + sp * p.stretch);
        px.scaleY = size;
      } else {
        if ((f & PF_SPIN) !== 0) p.rot += p.vrot * dt;
        px.rotation = p.rot;
        px.scaleX = size;
        px.scaleY = size;
      }
      const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
      const c = p.tint;
      px.color = ((c & 0xff) << 16) + (c & 0xff00) + ((c >> 16) & 0xff) + (((a * 255) | 0) << 24);
    }
    this.container.update();
  }

  destroy(): void {
    this.alive = [];
    this.free = [];
    this.container.destroy();
  }
}
