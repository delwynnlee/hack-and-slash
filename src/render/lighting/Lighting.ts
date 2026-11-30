/**
 * Darkness / light pass.
 *
 * A reduced-resolution RenderTexture is cleared to the map's ambient colour (lifted so silhouettes stay
 * readable on a phone in daylight), darker ambient patches are painted over it (the floor view's unlit rooms,
 * render/dungeon/unlit.ts), and it is lit by additive radial light sprites — map lights with flicker,
 * a soft light around the player, transient impact/fire lights, glowing projectiles and telegraph
 * glows. The result is composited over the scene with a multiply blend (one full-screen pass).
 */
import { Container, Graphics, RenderTexture, Sprite, type Renderer, type Texture } from 'pixi.js';
import type { Camera } from '../camera';
import { ISO_RX } from '../constants';
import type { AmbientPatch } from '../dungeon/unlit';
import { liftAmbient } from './ambient';

/** Light-map resolution relative to the viewport in logical points. */
const RT_SCALE = 0.5;
/** Vertical stretch of light pools (0.5 = exact ground ellipse; larger also lights standing bodies). */
const LIGHT_ASPECT = 0.62;
const MAX_LIGHTS = 160;

/** Per-frame list of lights in iso-plane coordinates (struct of arrays, no allocation). */
export class LightBuffer {
  n = 0;
  readonly x = new Float32Array(MAX_LIGHTS);
  readonly y = new Float32Array(MAX_LIGHTS);
  readonly r = new Float32Array(MAX_LIGHTS);
  readonly a = new Float32Array(MAX_LIGHTS);
  readonly c = new Uint32Array(MAX_LIGHTS);

  reset(): void { this.n = 0; }

  /** @param ix iso-plane x, @param iy iso-plane y (ground point), @param radius world units */
  push(ix: number, iy: number, radius: number, color: number, intensity: number): void {
    if (this.n >= MAX_LIGHTS || intensity <= 0.003) return;
    const i = this.n++;
    this.x[i] = ix; this.y[i] = iy; this.r[i] = radius; this.c[i] = color; this.a[i] = intensity;
  }
}

export class Lighting {
  readonly sprite: Sprite;
  /** Telegraph and spell glow shapes in iso-plane coordinates (drawn by their owners each frame). */
  readonly glowGfx = new Graphics();
  private rt: RenderTexture;
  private readonly root = new Container();
  private readonly lightsLayer = new Container();
  /** Ambient patches (iso-plane polygons filled with their lifted ambient, normal blend, under the lights). */
  readonly patchGfx = new Graphics();
  private patchCount = 0;
  private readonly pool: Sprite[] = [];
  private fill = 0x404048;
  private w = 1;
  private h = 1;

  constructor(private readonly lightTex: Texture) {
    this.rt = RenderTexture.create({ width: 4, height: 4, resolution: 1 });
    this.sprite = new Sprite(this.rt);
    this.sprite.blendMode = 'multiply';
    this.sprite.scale.set(1 / RT_SCALE);
    this.glowGfx.blendMode = 'add';
    this.root.addChild(this.patchGfx, this.lightsLayer, this.glowGfx);
  }

  setAmbient(color: number): void { this.fill = liftAmbient(color, 0.235); }

  /**
   * Regions whose ambient differs from the base (`setAmbient`): each polygon (iso points) is painted with its own lifted
   * ambient before the lights add up, so one room of a floor-view map can be darker than the rest. null / [] = none.
   */
  setAmbientPatches(patches: readonly AmbientPatch[] | null): void {
    const g = this.patchGfx;
    g.clear();
    this.patchCount = patches ? patches.length : 0;
    if (patches) for (const p of patches) g.poly(p.pts).fill({ color: liftAmbient(p.color, 0.235) });
    g.visible = this.patchCount > 0;
  }

  /** Ambient patches drawn (tests, diagnostics). */
  get ambientPatches(): number { return this.patchCount; }

  /** Light-map size in pixels (tests). */
  get mapSize(): { w: number; h: number } { return { w: this.w, h: this.h }; }

  /**
   * Size the light map to the viewport.
   *
   * A fresh RenderTexture is made on every size change. Resizing the existing one in place is not
   * enough: a Sprite only re-reads its texture's frame when the texture is `dynamic` or when it is
   * handed a different texture object, so after the first rendered frame the multiply overlay kept
   * its old size. On an iPhone that launched in portrait and was then turned to landscape, the
   * darkness covered only the left 402 pt of the 874 pt screen (playtest 2026-11-28).
   */
  resize(viewW: number, viewH: number): void {
    const w = Math.max(4, Math.ceil(viewW * RT_SCALE)), h = Math.max(4, Math.ceil(viewH * RT_SCALE));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    const old = this.rt;
    this.rt = RenderTexture.create({ width: w, height: h, resolution: 1 });
    this.sprite.texture = this.rt;
    old.destroy(true);
  }

  render(renderer: Renderer, cam: Camera, lights: LightBuffer): void {
    const z = cam.zoom * RT_SCALE;
    this.root.position.set(cam.offsetX * RT_SCALE, cam.offsetY * RT_SCALE);
    this.root.scale.set(z);
    const tw = this.lightTex.width;
    let used = 0;
    for (let i = 0; i < lights.n; i++) {
      let s = this.pool[used];
      if (!s) {
        s = new Sprite(this.lightTex);
        s.anchor.set(0.5);
        s.blendMode = 'add';
        this.pool.push(s);
        this.lightsLayer.addChild(s);
      }
      used++;
      s.visible = true;
      const d = lights.r[i] * ISO_RX * 2 / tw;
      s.position.set(lights.x[i], lights.y[i]);
      s.scale.set(d, d * LIGHT_ASPECT);
      s.tint = lights.c[i];
      s.alpha = Math.min(1, lights.a[i]);
    }
    for (let i = used; i < this.pool.length; i++) this.pool[i].visible = false;
    renderer.render({ container: this.root, target: this.rt, clear: true, clearColor: this.fill });
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.sprite.destroy();
    this.rt.destroy(true);
  }
}
