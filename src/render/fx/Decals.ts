/**
 * Ground decals (cracks, scorch, blood pools, rise holes): pooled sprites lying on the floor plane under
 * bodies and telegraphs. Each fades out over the last 35 % of its life; the oldest is recycled when the
 * budget is full.
 */
import { Container, Sprite, type Texture } from 'pixi.js';
import { ISO_X, ISO_Y } from '../constants';

interface Decal { s: Sprite; life: number; max: number; a0: number; grow: number; size: number; flip: boolean }

export class Decals {
  readonly container = new Container();
  private items: Decal[] = [];
  private free: Decal[] = [];
  private cap: number;

  constructor(cap: number) { this.cap = cap; }

  setCap(cap: number): void {
    this.cap = cap;
    while (this.items.length > cap) this.recycle(0);
  }

  /**
   * @param size world-unit radius of the decal footprint
   * @param grow 0..1 scale-in time fraction (cracks spreading), 0 = appear at full size
   * @param variant 0..1 random value; > 0.5 mirrors the decal for variety
   */
  add(tex: Texture, x: number, y: number, size: number, life: number, alpha = 1, tint = 0xffffff, grow = 0, variant = 0): void {
    if (this.cap <= 0) return;
    if (this.items.length >= this.cap) this.recycle(0);
    let d = this.free.pop();
    if (!d) {
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      d = { s, life: 0, max: 1, a0: 1, grow: 0, size: 1, flip: false };
    }
    const s = d.s;
    s.texture = tex;
    s.anchor.set(0.5);
    s.position.set((x - y) * ISO_X, (x + y) * ISO_Y);
    s.tint = tint;
    d.life = life; d.max = life; d.a0 = alpha; d.grow = grow;
    d.size = (size * 2 * ISO_X * Math.SQRT2) / Math.max(1, tex.width);
    d.flip = variant > 0.5;
    s.rotation = 0;
    s.alpha = alpha;
    this.container.addChild(s);
    this.items.push(d);
    this.apply(d);
  }

  private apply(d: Decal): void {
    const t = 1 - d.life / d.max;
    const g = d.grow > 0 ? Math.min(1, t / d.grow) : 1;
    const k = d.size * (d.grow > 0 ? 1 - (1 - g) * (1 - g) : 1);
    // Ground decals are round textures squashed 2:1; a sprite rotation would shear that footprint, so
    // variety comes from mirroring instead.
    d.s.scale.set(k * (d.flip ? -1 : 1), k * 0.5);
    d.s.alpha = d.a0 * (t > 0.65 ? (1 - t) / 0.35 : 1);
  }

  private recycle(i: number): void {
    const d = this.items[i];
    this.items.splice(i, 1);
    this.container.removeChild(d.s);
    this.free.push(d);
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const d = this.items[i];
      d.life -= dt;
      if (d.life <= 0) { this.recycle(i); continue; }
      this.apply(d);
    }
  }

  get count(): number { return this.items.length; }

  clear(): void { while (this.items.length) this.recycle(this.items.length - 1); }

  destroy(): void {
    this.clear();
    for (const d of this.free) d.s.destroy();
    this.free = [];
    this.container.destroy();
  }
}
