/**
 * Atmosphere: low ground mist banks drifting across the floor (under bodies), falling ash flakes and a
 * few rising embers kept around the camera, a screen vignette and a crimson low-life vignette.
 * Everything is world-anchored (parallax-correct) and recycled as the camera moves; counts follow the
 * effects budget.
 */
import { Container, Particle, ParticleContainer, Sprite, type Texture } from 'pixi.js';
import { Rng } from '../../core/rng';
import { ISO_X, ISO_Y, ISO_Z } from '../constants';
import type { ViewRect } from '../map/MapView';

interface Fog { s: Sprite; x: number; y: number; vx: number; vy: number; a: number; phase: number }
interface Flake { p: Particle; x: number; y: number; z: number; vz: number; sway: number; phase: number; ember: boolean }

export class Atmosphere {
  /** Scene layer (under bodies). */
  readonly fogLayer = new Container();
  /** Scene layer (above bodies, under the light pass). */
  readonly ash: ParticleContainer;
  /** Emissive layer. */
  readonly embers: ParticleContainer;
  /** Screen layer. */
  readonly vignette: Sprite;
  readonly lowLife: Sprite;
  private fogs: Fog[] = [];
  private flakes: Flake[] = [];
  private readonly rng = new Rng('hc-atmosphere');
  private fogCount = 0;
  private ashCount = 0;

  constructor(private readonly fogTex: Texture, private readonly flakeTex: Texture, private readonly emberTex: Texture, vignetteTex: Texture) {
    this.ash = new ParticleContainer({ texture: flakeTex, dynamicProperties: { position: true, rotation: true, vertex: true, color: true, uvs: false } });
    this.embers = new ParticleContainer({ texture: emberTex, dynamicProperties: { position: true, rotation: false, vertex: true, color: true, uvs: false } });
    this.embers.blendMode = 'add';
    this.vignette = new Sprite(vignetteTex);
    this.vignette.alpha = 0.78;
    this.lowLife = new Sprite(vignetteTex);
    this.lowLife.tint = 0x8a0a0a;
    this.lowLife.blendMode = 'add';
    this.lowLife.alpha = 0;
  }

  setBudget(fog: number, ash: number): void {
    this.fogCount = fog;
    this.ashCount = ash;
    while (this.fogs.length > fog) (this.fogs.pop() as Fog).s.destroy();
    while (this.flakes.length > ash) this.flakes.pop();
    this.ash.particleChildren.length = 0;
    this.embers.particleChildren.length = 0;
    for (const f of this.flakes) (f.ember ? this.embers : this.ash).particleChildren.push(f.p);
    this.ash.update();
    this.embers.update();
  }

  resize(w: number, h: number): void {
    this.vignette.width = w;
    this.vignette.height = h;
    this.lowLife.width = w;
    this.lowLife.height = h;
  }

  private placeFog(f: Fog, v: ViewRect, anywhere: boolean): void {
    // Pick an iso point inside the view (or just off its left edge) and convert to world.
    const ix = anywhere ? this.rng.range(v.x0, v.x1) : v.x0 - 160;
    const iy = this.rng.range(v.y0, v.y1);
    const a = ix / ISO_X, b = iy / ISO_Y;
    f.x = (a + b) / 2; f.y = (b - a) / 2;
  }

  private placeFlake(f: Flake, v: ViewRect, anywhere: boolean): void {
    const ix = this.rng.range(v.x0, v.x1), iy = this.rng.range(v.y0, v.y1);
    const a = ix / ISO_X, b = iy / ISO_Y;
    f.x = (a + b) / 2; f.y = (b - a) / 2;
    f.z = f.ember ? this.rng.range(0, anywhere ? 2.5 : 0.2) : anywhere ? this.rng.range(0, 4) : 4;
  }

  update(dt: number, clock: number, view: ViewRect, lifeFrac: number, reducedFlashes: boolean): void {
    // Fog banks.
    while (this.fogs.length < this.fogCount) {
      const s = new Sprite(this.fogTex);
      s.anchor.set(0.5);
      s.tint = 0x9a98a8;
      this.fogLayer.addChild(s);
      const f: Fog = { s, x: 0, y: 0, vx: this.rng.range(0.12, 0.28), vy: -this.rng.range(0.05, 0.15), a: this.rng.range(0.1, 0.17), phase: this.rng.range(0, 6.28) };
      this.placeFog(f, view, true);
      this.fogs.push(f);
    }
    for (const f of this.fogs) {
      f.x += f.vx * dt; f.y += f.vy * dt;
      const ix = (f.x - f.y) * ISO_X, iy = (f.x + f.y) * ISO_Y;
      if (ix > view.x1 + 200 || iy < view.y0 - 120 || iy > view.y1 + 120 || ix < view.x0 - 260) { this.placeFog(f, view, false); continue; }
      f.s.position.set(ix, iy);
      const breathe = 1 + 0.08 * Math.sin(clock * 0.3 + f.phase);
      const k = 360 / Math.max(1, this.fogTex.width);
      f.s.scale.set(k * 2 * breathe, k * breathe);
      f.s.alpha = f.a * (0.8 + 0.2 * Math.sin(clock * 0.21 + f.phase));
    }
    // Ash and embers.
    while (this.flakes.length < this.ashCount) {
      const ember = this.flakes.length % 5 === 0;
      const p = new Particle({ texture: ember ? this.emberTex : this.flakeTex, anchorX: 0.5, anchorY: 0.5 });
      const f: Flake = { p, x: 0, y: 0, z: 0, vz: ember ? this.rng.range(0.25, 0.6) : -this.rng.range(0.18, 0.4), sway: this.rng.range(0.15, 0.4), phase: this.rng.range(0, 6.28), ember };
      this.placeFlake(f, view, true);
      p.tint = ember ? 0xff8a3a : 0xb8b0a8;
      p.scaleX = p.scaleY = ember ? this.rng.range(0.5, 0.9) : this.rng.range(0.5, 1.1);
      (ember ? this.embers : this.ash).particleChildren.push(p);
      this.flakes.push(f);
    }
    for (const f of this.flakes) {
      f.z += f.vz * dt;
      f.x += Math.sin(clock * 0.7 + f.phase) * f.sway * dt + 0.12 * dt;
      f.y += Math.cos(clock * 0.5 + f.phase) * f.sway * dt - 0.05 * dt;
      const ix = (f.x - f.y) * ISO_X, iy = (f.x + f.y) * ISO_Y - f.z * ISO_Z;
      if (f.z < 0 || f.z > 4.5 || ix < view.x0 - 40 || ix > view.x1 + 40 || iy < view.y0 - 120 || iy > view.y1 + 60) {
        this.placeFlake(f, view, false);
        continue;
      }
      const p = f.p;
      p.x = ix; p.y = iy;
      p.rotation = clock * 1.3 + f.phase;
      const tw = f.ember ? 0.55 + 0.45 * Math.sin(clock * 5 + f.phase * 3) : 0.55;
      p.alpha = f.ember ? tw * Math.min(1, (2.5 - f.z) * 0.8) : tw * Math.min(1, f.z * 2);
    }
    this.ash.update();
    this.embers.update();
    // Low-life warning.
    const danger = lifeFrac < 0.35 ? (0.35 - lifeFrac) / 0.35 : 0;
    const beat = reducedFlashes ? 0.7 : 0.55 + 0.45 * Math.abs(Math.sin(clock * (2.2 + danger * 2)));
    this.lowLife.alpha = danger * 0.5 * beat;
  }

  clear(): void {
    for (const f of this.fogs) f.s.destroy();
    this.fogs = [];
    this.flakes = [];
    this.ash.particleChildren.length = 0;
    this.embers.particleChildren.length = 0;
    this.ash.update();
    this.embers.update();
  }

  destroy(): void {
    this.clear();
    this.fogLayer.destroy({ children: true });
    this.ash.destroy();
    this.embers.destroy();
    this.vignette.destroy();
    this.lowLife.destroy();
  }
}

