/**
 * Transient light pillars (additive beam sprites with a short life): the level-up column (SPEC §7.7 "Level up":
 * banner, sound and FX) and other one-off shafts. Pooled; no allocation once warm. Owner: stream D.
 */
import { Container, Sprite, type Texture } from 'pixi.js';
import { ISO_X, ISO_Y, ISO_Z } from '../constants';

interface Pillar { s: Sprite; halo: Sprite; t: number; life: number; h: number; w: number; x: number; y: number; active: boolean }

const POOL = 6;

export class Pillars {
  readonly container = new Container();
  private readonly pool: Pillar[] = [];

  constructor(private readonly beamTex: Texture, private readonly haloTex: Texture) {
    for (let i = 0; i < POOL; i++) {
      const s = new Sprite(beamTex), halo = new Sprite(haloTex);
      for (const sp of [halo, s]) { sp.anchor.set(0.5, 1); sp.blendMode = 'add'; sp.visible = false; }
      this.container.addChild(halo, s);
      this.pool.push({ s, halo, t: 0, life: 1, h: 3, w: 20, x: 0, y: 0, active: false });
    }
  }

  /** A pillar at world (x, y), `heightU` tall, `widthPt` wide, tinted `color`, for `life` seconds. */
  spawn(x: number, y: number, heightU: number, widthPt: number, color: number, life: number): void {
    let p = this.pool.find((q) => !q.active);
    if (!p) p = this.pool.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
    p.active = true; p.t = 0; p.life = life; p.h = heightU; p.w = widthPt;
    p.x = (x - y) * ISO_X; p.y = (x + y) * ISO_Y;
    p.s.tint = color; p.halo.tint = color;
    p.s.visible = p.halo.visible = true;
  }

  update(dt: number): void {
    for (const p of this.pool) {
      if (!p.active) continue;
      p.t += dt;
      const u = p.t / p.life;
      if (u >= 1) { p.active = false; p.s.visible = p.halo.visible = false; continue; }
      const grow = Math.min(1, u / 0.15);
      const a = u < 0.15 ? grow : 1 - (u - 0.15) / 0.85;
      const h = p.h * ISO_Z * (0.6 + 0.4 * grow);
      p.s.position.set(p.x, p.y);
      p.s.scale.set(p.w / 14 * (1 - 0.4 * u), h / 128);
      p.s.alpha = a;
      p.halo.position.set(p.x, p.y);
      p.halo.scale.set((p.w * 2.6) / 44, (h * 0.9) / 128);
      p.halo.alpha = a * 0.6;
    }
  }

  get count(): number { let n = 0; for (const p of this.pool) if (p.active) n++; return n; }

  clear(): void { for (const p of this.pool) { p.active = false; p.s.visible = p.halo.visible = false; } }

  destroy(): void { this.container.destroy({ children: true }); }
}
