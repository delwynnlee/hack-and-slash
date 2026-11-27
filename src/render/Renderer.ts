/**
 * Hollow Covenant renderer (PixiJS 8): premium gothic 2.5D isometric presentation of a World.
 *
 * The app shell owns the loop: each frame it calls handleFx(world.drainFx()) and
 * render(world, alpha, realDt). The renderer never mutates the World. Implements CameraView (input)
 * and FxConsumer (simulation presentation events).
 *
 * Stage (back to front):
 *   scene (camera)   floor chunks · ground mist · decals · telegraphs + aim · target ring · shadows ·
 *                    depth-sorted walls/props/bodies · alpha particles · ash
 *   light map        multiply, screen space, reduced resolution
 *   emissive (camera) glows · afterimages · swing ribbons · additive particles · embers
 *   screen           vignette · low-life pulse · health bars · damage numbers · target chevron
 */
import { Application, Container, Texture } from 'pixi.js';
import type { CameraView, FxConsumer, ScreenPoint, Settings } from '../app/contracts';
import type { Vec2 } from '../core/math';
import type { FxEvent } from '../sim/types';
import type { World } from '../sim/world';
import { paintFogTexture, paintTrailTexture, paintVignetteTexture } from './art/fx';
import { bakeTextures } from './art/index';
import { Camera } from './camera';
import { EFFECTS_BUDGETS, SIM_STEP } from './constants';
import { EntityLayer } from './entities/EntityLayer';
import type { AimPreview } from './fx/aim';
import { Atmosphere } from './fx/Atmosphere';
import { DamageNumbers } from './fx/DamageNumbers';
import { Decals } from './fx/Decals';
import { Emitters } from './fx/Emitters';
import { installFonts, uninstallFonts } from './fx/fonts';
import { FxDirector } from './fx/FxDirector';
import { Ghosts } from './fx/Ghosts';
import { ParticleLayer } from './fx/Particles';
import { SwingTrails } from './fx/SwingTrails';
import { TargetMarker } from './fx/TargetMarker';
import { Telegraphs } from './fx/Telegraphs';
import { Lighting, LightBuffer } from './lighting/Lighting';
import { MapView, type ViewRect } from './map/MapView';
import type { TextureBank } from './paint/bank';

export type { AimPreview } from './fx/aim';

const DECAL_CAP = { low: 16, medium: 30, high: 48 } as const;

/** Everything that exists only after init(). */
interface Systems {
  app: Application;
  bank: TextureBank;
  lighting: Lighting;
  particlesNormal: ParticleLayer;
  particlesAdd: ParticleLayer;
  decals: Decals;
  emitters: Emitters;
  ghosts: Ghosts;
  trails: SwingTrails;
  numbers: DamageNumbers;
  telegraphs: Telegraphs;
  target: TargetMarker;
  atmosphere: Atmosphere;
  mapView: MapView;
  entities: EntityLayer;
  fx: FxDirector;
  ownedTextures: Texture[];
}

export class Renderer implements CameraView, FxConsumer {
  readonly camera = new Camera();
  private settings: Settings;
  private sys: Systems | null = null;
  private world: World | null = null;
  private bakedMap: World['map'] | null = null;
  private bakedRes = 0;

  private readonly scene = new Container();
  private readonly floorLayer = new Container();
  private readonly groundLayer = new Container();
  private readonly shadowLayer = new Container();
  private readonly sorted = new Container();
  private readonly emissive = new Container();
  private readonly emissiveGlow = new Container();
  private readonly screen = new Container();
  /** Screen-space combat readouts (health bars, nameplates, damage numbers, target chevron). */
  private readonly readouts = new Container();
  private readonly overlay = new Container();

  private readonly lights = new LightBuffer();
  private readonly viewRect: ViewRect = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private aim: AimPreview | null = null;
  private fpsSmoothed = 60;
  private clock = 0;
  private simTime = 0;
  private playerScreen: ScreenPoint = { x: 0, y: 0 };
  private resizeObserver: ResizeObserver | null = null;
  private readonly onWindowResize = (): void => this.resize();
  private readonly targetInfo = { id: 0, x: 0, y: 0, z: 0, radius: 0.4, height: 1.8 };

  constructor(private readonly parent: HTMLElement, settings: Settings) {
    this.settings = { ...settings };
  }

  async init(): Promise<void> {
    const app = new Application();
    const rect = this.parent.getBoundingClientRect();
    await app.init({
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
      resolution: this.pixelRatio(),
      autoDensity: true,
      antialias: false,
      powerPreference: 'high-performance',
      background: 0x050405,
      autoStart: false,
      sharedTicker: false,
      preference: 'webgl',
    });
    app.ticker.stop();
    const canvas = app.canvas;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    this.parent.appendChild(canvas);

    installFonts(app.renderer.resolution);
    const bank = bakeTextures();
    const fxTex = bank.tex('fx.dot');
    const budget = EFFECTS_BUDGETS[this.settings.effects];
    const particlesNormal = new ParticleLayer(fxTex, budget.particles, 'normal');
    const particlesAdd = new ParticleLayer(fxTex, budget.particles, 'add');
    const decals = new Decals(DECAL_CAP[this.settings.effects]);
    const emitters = new Emitters(bank, particlesNormal, particlesAdd, decals);
    emitters.density = budget.density;
    const ghosts = new Ghosts();
    // Owned (uncached) textures: destroyed with the renderer.
    const trailTex = Texture.from(paintTrailTexture().canvas, true);
    const fogTex = Texture.from(paintFogTexture().canvas, true);
    const vignetteTex = Texture.from(paintVignetteTexture().canvas, true);
    const trails = new SwingTrails(trailTex);
    trails.setCap(budget.trails);
    const numbers = new DamageNumbers();
    numbers.enabled = this.settings.damageNumbers;
    const lighting = new Lighting(bank.tex('fx.light'));
    const telegraphs = new Telegraphs(lighting.glowGfx);
    const target = new TargetMarker(bank.tex('fx.target'), bank.tex('fx.chevron'));
    const atmosphere = new Atmosphere(fogTex, bank.tex('fx.flake'), bank.tex('fx.ember'), vignetteTex);
    atmosphere.setBudget(budget.fog, budget.ash);
    const mapView = new MapView(bank, this.sorted, this.emissiveGlow);
    const entities = new EntityLayer({
      bank, sorted: this.sorted, shadows: this.shadowLayer, emissive: this.emissiveGlow, overlay: this.overlay,
      emit: emitters, ghosts, lights: this.lights,
    });
    const fx = new FxDirector(emitters, trails, numbers, entities, this.camera);
    fx.maxLights = budget.lights;

    this.sorted.sortableChildren = true;
    this.floorLayer.addChild(mapView.floor);
    this.groundLayer.addChild(atmosphere.fogLayer, decals.container, telegraphs.gfx, target.ground);
    this.scene.addChild(this.floorLayer, this.groundLayer, this.shadowLayer, this.sorted, particlesNormal.container, atmosphere.ash);
    this.emissive.addChild(this.emissiveGlow, ghosts.container, trails.container, particlesAdd.container, atmosphere.embers);
    this.readouts.addChild(this.overlay, numbers.container, target.chevron);
    this.screen.addChild(atmosphere.vignette, atmosphere.lowLife, this.readouts);
    app.stage.addChild(this.scene, lighting.sprite, this.emissive, this.screen);

    this.sys = {
      app, bank, lighting, particlesNormal, particlesAdd, decals, emitters, ghosts, trails, numbers, telegraphs, target,
      atmosphere, mapView, entities, fx, ownedTextures: [trailTex, fogTex, vignetteTex],
    };

    this.resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.resize()) : null;
    this.resizeObserver?.observe(this.parent);
    window.addEventListener('resize', this.onWindowResize);
    window.addEventListener('orientationchange', this.onWindowResize);
    this.resize();
    if (this.world) this.setWorld(this.world);
  }

  private pixelRatio(): number {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.max(1, Math.min(dpr, this.settings.maxPixelRatio));
  }

  private floorResolution(): number {
    return Math.min(this.sys ? this.sys.app.renderer.resolution : 1, 1.5);
  }

  /** Bind a World: bakes its map and resets every transient view. */
  setWorld(world: World): void {
    this.world = world;
    const s = this.sys;
    if (!s) return;
    s.entities.clear();
    s.particlesNormal.clear();
    s.particlesAdd.clear();
    s.decals.clear();
    s.ghosts.clear();
    s.trails.clear();
    s.numbers.clear();
    s.fx.clear();
    s.lighting.setAmbient(world.map.ambientColor);
    this.bakeMap(world);
    const p = world.player();
    const c = p ? p.pos : world.map.playerSpawn;
    this.camera.snapTo(c.x, c.y);
  }

  private bakeMap(world: World): void {
    const s = this.sys;
    if (!s) return;
    s.mapView.bake(world.map, s.app.renderer, this.floorResolution());
    this.bakedMap = world.map;
    this.bakedRes = this.floorResolution();
  }

  render(world: World, alpha: number, realDt: number): void {
    const s = this.sys;
    if (!s) return;
    if (world !== this.world) this.setWorld(world);
    else if (world.map !== this.bakedMap) this.bakeMap(world);
    const dt = Math.max(0, Math.min(0.1, realDt));
    this.clock += dt;
    if (dt > 0) this.fpsSmoothed += (1 / Math.max(1e-3, dt) - this.fpsSmoothed) * 0.08;
    const a = Math.max(0, Math.min(1, alpha));
    this.simTime = world.time - SIM_STEP + a * SIM_STEP;
    this.lights.reset();

    // Camera follows the interpolated player with a lead toward movement.
    const cam = this.camera;
    const player = world.player();
    if (player) {
      const px = player.prevPos.x + (player.pos.x - player.prevPos.x) * a;
      const py = player.prevPos.y + (player.pos.y - player.prevPos.y) * a;
      cam.follow(px, py, player.vel.x, player.vel.y, dt);
    }
    cam.updateShake(dt, this.settings.screenShake);
    this.scene.position.set(cam.offsetX, cam.offsetY);
    this.scene.scale.set(cam.zoom);
    this.emissive.position.copyFrom(this.scene.position);
    this.emissive.scale.copyFrom(this.scene.scale);
    MapView.viewRect(cam, 90, this.viewRect);

    // Bodies.
    s.entities.update(world, a, this.simTime, dt, this.settings);
    const pv = player ? s.entities.view(player.id) : undefined;
    if (pv) {
      cam.project(pv.wx, pv.wy, pv.z, this.playerScreen);
      this.lights.push(pv.ix, pv.iy, 5.4, 0xffe6c8, 0.78);
    }
    s.entities.updateOverlays(world, cam, this.simTime, dt);

    // Level.
    s.mapView.update(dt, this.clock, this.viewRect, pv ? { x: pv.wx, y: pv.wy } : null, this.lights, s.emitters);

    // Target marker.
    let tgt: typeof this.targetInfo | null = null;
    let explicit = false;
    const tid = player?.player?.targetId;
    if (player && tid != null) {
      const te = world.get(tid);
      const tv = s.entities.view(tid);
      if (te && te.alive && tv) {
        tgt = this.targetInfo;
        tgt.id = tid; tgt.x = tv.wx; tgt.y = tv.wy; tgt.z = tv.z; tgt.radius = te.radius; tgt.height = tv.height * te.vis.scale;
        explicit = (player.player?.explicitTargetUntil ?? 0) > world.time;
        this.lights.push(tv.ix, tv.iy, 1.6, explicit ? 0xffd080 : 0xff5040, explicit ? 0.35 : 0.2);
      }
    }
    s.target.update(tgt, explicit, this.clock, dt, cam);

    // Telegraphs and aim preview (also lights their area in the light map).
    s.telegraphs.update(world.telegraphs, this.simTime, this.clock, this.aim, cam.zoom);

    // Effects.
    s.fx.update(dt, this.lights);
    s.particlesNormal.update(dt);
    s.particlesAdd.update(dt);
    s.decals.update(dt);
    s.ghosts.update(dt);
    s.trails.update(dt);
    s.numbers.update(dt, cam);
    const life = player?.health ? player.health.hp / Math.max(1, player.health.max) : 1;
    s.atmosphere.update(dt, this.clock, this.viewRect, player?.alive === false ? 0 : life, this.settings.reducedFlashes);

    s.lighting.render(s.app.renderer, cam, this.lights);
    s.app.renderer.render(s.app.stage);
  }

  handleFx(events: readonly FxEvent[]): void {
    if (!this.sys || events.length === 0) return;
    // Events were produced during the latest sim steps, so stamp them with the newest sim time.
    this.sys.fx.handle(events, this.world, this.world ? this.world.time : this.simTime);
  }

  resize(): void {
    const s = this.sys;
    if (!s) return;
    const rect = this.parent.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width)), h = Math.max(1, Math.round(rect.height));
    s.app.renderer.resize(w, h, this.pixelRatio());
    this.camera.setViewport(w, h);
    s.lighting.resize(w, h);
    s.atmosphere.resize(w, h);
  }

  applySettings(next: Settings): void {
    const prevRes = this.pixelRatio();
    this.settings = { ...next };
    const s = this.sys;
    if (!s) return;
    const budget = EFFECTS_BUDGETS[next.effects];
    s.particlesNormal.setCap(budget.particles);
    s.particlesAdd.setCap(budget.particles);
    s.emitters.density = budget.density;
    s.decals.setCap(DECAL_CAP[next.effects]);
    s.trails.setCap(budget.trails);
    s.atmosphere.setBudget(budget.fog, budget.ash);
    s.fx.maxLights = budget.lights;
    s.numbers.enabled = next.damageNumbers;
    if (this.pixelRatio() !== prevRes) {
      this.resize();
      if (this.world && this.floorResolution() !== this.bakedRes) this.bakeMap(this.world);
    }
  }

  setAimPreview(p: AimPreview | null): void { this.aim = p; }

  /** Show or hide screen-space combat readouts (hidden behind menus so they do not show through). */
  setReadoutsVisible(visible: boolean): void { this.readouts.visible = visible; }

  getPlayerScreenPos(): ScreenPoint { return { x: this.playerScreen.x, y: this.playerScreen.y }; }

  debugStats(): { fps?: number; sprites: number; particles: number } {
    const s = this.sys;
    if (!s) return { sprites: 0, particles: 0 };
    const particles = s.particlesNormal.count + s.particlesAdd.count;
    const sprites = s.entities.partsDrawn + s.mapView.spriteCount + s.decals.count + s.ghosts.count + s.numbers.count;
    return { fps: Math.round(this.fpsSmoothed), sprites, particles };
  }

  // ── CameraView ──
  worldToScreen(p: Vec2, z?: number): ScreenPoint { return this.camera.worldToScreen(p, z); }
  screenToWorld(p: ScreenPoint): Vec2 { return this.camera.screenToWorld(p); }
  screenDirToWorld(d: ScreenPoint): Vec2 { return this.camera.screenDirToWorld(d); }
  unitsPerPoint(): number { return this.camera.unitsPerPoint(); }

  destroy(): void {
    const s = this.sys;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('resize', this.onWindowResize);
    window.removeEventListener('orientationchange', this.onWindowResize);
    if (!s) return;
    this.sys = null;
    s.entities.clear();
    s.mapView.clear();
    s.lighting.destroy();
    s.particlesNormal.destroy();
    s.particlesAdd.destroy();
    s.decals.destroy();
    s.ghosts.destroy();
    s.trails.destroy();
    s.numbers.destroy();
    s.telegraphs.destroy();
    s.target.destroy();
    s.atmosphere.destroy();
    s.app.destroy({ removeView: true }, { children: true });
    for (const t of s.ownedTextures) t.destroy(true);
    s.bank.destroy();
    uninstallFonts();
  }
}
