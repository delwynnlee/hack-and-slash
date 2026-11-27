/**
 * Afterimages: pooled additive silhouettes snapshotted from a rig (dodges, leaps, charges). Each ghost
 * copies the rig's current part silhouettes and transforms, then fades and drifts slightly.
 */
import { Container, Sprite } from 'pixi.js';
import type { RigView } from '../rig/RigView';

interface Ghost { root: Container; body: Container; sprites: Sprite[]; life: number; max: number; a0: number }

export class Ghosts {
  readonly container = new Container();
  private active: Ghost[] = [];
  private free: Ghost[] = [];
  private cap = 14;

  setCap(cap: number): void { this.cap = cap; }

  spawn(rig: RigView, color: number, alpha: number, life: number): void {
    if (this.cap <= 0) return;
    if (this.active.length >= this.cap) this.release(0);
    let g = this.free.pop();
    if (!g) {
      const root = new Container();
      const body = new Container();
      root.addChild(body);
      g = { root, body, sprites: [], life: 0, max: 1, a0: 1 };
    }
    const n = rig.snapshot(g.body, g.sprites);
    for (let i = 0; i < n; i++) { g.sprites[i].tint = color; g.sprites[i].blendMode = 'add'; }
    g.root.position.copyFrom(rig.root.position);
    g.life = life; g.max = life; g.a0 = alpha;
    g.root.alpha = alpha;
    this.container.addChild(g.root);
    this.active.push(g);
  }

  private release(i: number): void {
    const g = this.active[i];
    this.active.splice(i, 1);
    this.container.removeChild(g.root);
    this.free.push(g);
  }

  update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const g = this.active[i];
      g.life -= dt;
      if (g.life <= 0) { this.release(i); continue; }
      const t = g.life / g.max;
      g.root.alpha = g.a0 * t * t;
      g.root.y -= dt * 6;
    }
  }

  clear(): void { while (this.active.length) this.release(this.active.length - 1); }

  get count(): number { return this.active.length; }

  destroy(): void {
    this.clear();
    this.container.destroy({ children: true });
    for (const g of this.free) g.root.destroy({ children: true });
    this.free = [];
  }
}
