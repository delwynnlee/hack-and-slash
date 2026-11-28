/**
 * Hollow Covenant renderer (PixiJS 8): premium gothic 2.5D isometric presentation of a World.
 *
 * The app shell owns the loop: each frame it calls handleFx(world.drainFx()) and
 * render(world, alpha, realDt). The renderer never mutates the World. Implements CameraView (input)
 * and FxConsumer (simulation presentation events).
 *
 * Stage (back to front):
 *   scene (camera)   floor chunks · ground mist · decals · hot cracks · telegraphs + aim · target ring · shadows ·
 *                    depth-sorted walls/props/bodies · alpha particles · ash
 *   light map        multiply, screen space, reduced resolution
 *   emissive (camera) glows · telegraph edges · afterimages · swing ribbons · additive particles ·
 *                    slash accents · embers
 *   screen           vignette · low-life pulse · health bars · damage numbers · target chevron
 *
 * Camera: follows the interpolated player (drawn a little above centre), leans toward the shown
 * target; near walls the map-bounds clamp wins (MAP_OVERHANG) while the Revenant's body is kept clear
 * of the touch controls (`setControlLayout`, else zones from the settings and reference insets) and
 * the top HUD band. Beyond the walls the baked outer zone fades into OUTER_FAR_COLOR, the clear
 * colour. The player carries a warm flickering light and a back-light rim.
 *
 * WebGL context loss (iOS drops contexts under memory pressure and after long backgrounding): Pixi
 * restores the context itself, but RenderTexture contents (the baked floor) are lost, so the floor
 * is re-baked on the first frame after 'webglcontextrestored'. `onContextLost` lets the shell pause
 * the run while nothing can be drawn.
 *
 * Adaptive resolution: a ResolutionGovernor watches gameplay frame intervals and steps the render
 * resolution down (×0.85, ×0.7 of the settings' pixel ratio, never below DPR 1) when frames miss
 * their budget for ~2 s, and back up after ~6 s of headroom. `?noGovernor` in the URL or
 * localStorage `hc.debug.noGovernor` = '1' pins full resolution (automated tests).
 */
import { Application, Container, Texture } from 'pixi.js';
import type { CameraView, FxConsumer, ScreenPoint, Settings } from '../app/contracts';
import type { Vec2 } from '../core/math';
import type { FxEvent } from '../sim/types';
import type { World } from '../sim/world';
// Shared with the HUD target frame so the ring, chevron and frame always agree on the shown target.
import { isExplicitTarget, shownTarget } from '../ui/hud/targetRule';
import { paintFogTexture, paintTrailTexture, paintVignetteTexture } from './art/fx';
import { bakeTextures } from './art/index';
import { Camera, defaultFramingZones, framingZonesFromLayout, motionVelocity } from './camera';
import { EFFECTS_BUDGETS, ISO_Z, MAP_OVERHANG, SIM_STEP } from './constants';
import type { ControlLayout } from '../input/math/layout';
import { EntityLayer } from './entities/EntityLayer';
import type { AimPreview } from './fx/aim';
import { Atmosphere } from './fx/Atmosphere';
import { DamageNumbers } from './fx/DamageNumbers';
import { Decals } from './fx/Decals';
import { Emitters } from './fx/Emitters';
import { installFonts, uninstallFonts } from './fx/fonts';
import { FxDirector } from './fx/FxDirector';
import { Ghosts } from './fx/Ghosts';
import { ImpactMarks } from './fx/ImpactMarks';
import { ParticleLayer } from './fx/Particles';
import { SwingTrails } from './fx/SwingTrails';
import { TargetMarker } from './fx/TargetMarker';
import { Telegraphs } from './fx/Telegraphs';
import { governorDisabledByEnvironment, ResolutionGovernor } from './governor';
import { Lighting, LightBuffer } from './lighting/Lighting';
import { MapView, type ViewRect } from './map/MapView';
import { OUTER_FAR_COLOR } from './map/outerPlan';
import type { TextureBank } from './paint/bank';

export type { AimPreview } from './fx/aim';

const DECAL_CAP = { low: 16, medium: 30, high: 48 } as const;
/** Viewport fraction where the player's feet are framed (a little above centre). */
const PLAYER_ANCHOR_Y = 0.47;
/** A world counts as live (gameplay) for this long after its clock last moved (covers hit-stop). */
const LIVE_GRACE = 0.3;

/** Player-carried light: warm, ~4.6 u, with a subtle torch flicker; plus a small body fill light. */
const PLAYER_LIGHT = { radius: 4.6, color: 0xffc890, intensity: 0.82 } as const;
const PLAYER_FILL = { radius: 1.5, color: 0xffe2b8, intensity: 0.5, height: 0.95 } as const;

interface TargetInfo { id: number; x: number; y: number; z: number; radius: number; height: number }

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
  marks: ImpactMarks;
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
  private readonly governor = new ResolutionGovernor();
  private lastWorldTime = Number.NaN;
  private liveFor = Infinity;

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
  private readonly targetInfo: TargetInfo = { id: 0, x: 0, y: 0, z: 0, radius: 0.4, height: 1.8 };
  private readonly leadVel: Vec2 = { x: 0, y: 0 };
  private controlLayout: ControlLayout | null = null;
  /** M2 W0 (SPEC §2.4, §7.3): the bag control is on screen (see setBagShown). */
  private bagShown = false;
  private contextLost = false;
  private floorLost = false;
  private contextRestores = 0;
  /** Called when the WebGL context is lost (the shell pauses the run). */
  onContextLost: (() => void) | null = null;
  private readonly handleContextLost = (): void => {
    this.contextLost = true;
    this.onContextLost?.();
  };
  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    this.floorLost = true;
    this.contextRestores++;
  };

  constructor(private readonly parent: HTMLElement, settings: Settings) {
    this.settings = { ...settings };
    this.camera.anchorY = PLAYER_ANCHOR_Y;
    this.governor.setEnabled(!governorDisabledByEnvironment());
  }

  async init(): Promise<void> {
    const app = new Application();
    const rect = this.parent.getBoundingClientRect();
    await app.init({
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
      resolution: this.renderResolution(),
      autoDensity: true,
      antialias: false,
      powerPreference: 'high-performance',
      // The outer zone's darkness falloff ends in this colour, so the world fades out instead of ending.
      background: OUTER_FAR_COLOR,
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
    // Registered after Pixi's own handlers, so Pixi has re-created its GL state when ours run.
    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);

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
    const marks = new ImpactMarks();
    const fx = new FxDirector(emitters, trails, numbers, entities, this.camera, marks);
    fx.maxLights = budget.lights;

    this.sorted.sortableChildren = true;
    this.floorLayer.addChild(mapView.floor);
    this.groundLayer.addChild(atmosphere.fogLayer, decals.container, marks.container, telegraphs.gfx, target.ground);
    this.scene.addChild(this.floorLayer, this.groundLayer, this.shadowLayer, this.sorted, particlesNormal.container, atmosphere.ash);
    this.emissive.addChild(this.emissiveGlow, telegraphs.edges, ghosts.container, trails.container, particlesAdd.container, marks.air, atmosphere.embers);
    this.readouts.addChild(this.overlay, numbers.container, target.chevron);
    this.screen.addChild(atmosphere.vignette, atmosphere.lowLife, this.readouts);
    app.stage.addChild(this.scene, lighting.sprite, this.emissive, this.screen);

    this.sys = {
      app, bank, lighting, particlesNormal, particlesAdd, decals, emitters, ghosts, marks, trails, numbers, telegraphs, target,
      atmosphere, mapView, entities, fx, ownedTextures: [trailTex, fogTex, vignetteTex],
    };

    this.resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.resize()) : null;
    this.resizeObserver?.observe(this.parent);
    window.addEventListener('resize', this.onWindowResize);
    window.addEventListener('orientationchange', this.onWindowResize);
    this.resize();
    if (this.world) this.setWorld(this.world);
  }

  /** The settings' pixel ratio (device DPR capped by maxPixelRatio, at least 1). */
  private pixelRatio(): number {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.max(1, Math.min(dpr, this.settings.maxPixelRatio));
  }

  /** Render resolution: the settings' pixel ratio scaled by the governor, never below DPR 1. */
  private renderResolution(): number {
    const full = this.pixelRatio();
    return Math.max(1, Math.round(full * this.governor.scale * 100) / 100);
  }

  /** Floor bake resolution follows the settings, not the governor, so a step never re-bakes. */
  private floorResolution(): number {
    return Math.min(this.pixelRatio(), 1.5);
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
    s.marks.clear();
    s.trails.clear();
    s.numbers.clear();
    s.fx.clear();
    s.lighting.setAmbient(world.map.ambientColor);
    this.bakeMap(world);
    this.camera.setBounds(mapBounds(world.map, MAP_OVERHANG));
    const p = world.player();
    if (p) this.camera.snapFraming(p.pos.x, p.pos.y);
    else this.camera.snapTo(world.map.playerSpawn.x, world.map.playerSpawn.y);
    this.lastWorldTime = Number.NaN;
    this.liveFor = Infinity;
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
    if (this.contextLost) return;
    if (this.floorLost) {
      // The context came back: the floor chunks' GPU contents are gone, repaint them.
      this.floorLost = false;
      s.mapView.invalidateFloor();
      if (world === this.world) this.bakeMap(world);
    }
    if (world !== this.world) this.setWorld(world);
    else if (world.map !== this.bakedMap) this.bakeMap(world);
    const dt = Math.max(0, Math.min(0.1, realDt));
    this.clock += dt;
    if (dt > 0) this.fpsSmoothed += (1 / Math.max(1e-3, dt) - this.fpsSmoothed) * 0.08;
    this.governFrame(world, realDt);
    const a = Math.max(0, Math.min(1, alpha));
    this.simTime = world.time - SIM_STEP + a * SIM_STEP;
    this.lights.reset();

    // Camera follows the interpolated player with a lead toward movement and a lean toward the
    // shown target, inside the map bounds.
    const cam = this.camera;
    const player = world.player();
    const shown = shownTarget(world);
    if (player) {
      const px = player.prevPos.x + (player.pos.x - player.prevPos.x) * a;
      const py = player.prevPos.y + (player.pos.y - player.prevPos.y) * a;
      // Lead along the actual motion of the last step (not the intended locomotion velocity).
      const lv = motionVelocity(player.prevPos, player.pos, SIM_STEP, this.leadVel);
      if (shown && player.alive) {
        const fx = shown.prevPos.x + (shown.pos.x - shown.prevPos.x) * a;
        const fy = shown.prevPos.y + (shown.pos.y - shown.prevPos.y) * a;
        cam.follow(px, py, lv.x, lv.y, dt, fx, fy);
      } else cam.follow(px, py, lv.x, lv.y, dt);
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
      if (player?.alive !== false) {
        // Carried light: a warm pool with a slow torch flicker, plus a small fill on the body.
        const t = this.clock;
        const fl = 0.94 + 0.035 * Math.sin(t * 7.3) + 0.02 * Math.sin(t * 17.9 + 1.3) + 0.01 * Math.sin(t * 31.7 + 0.4);
        const L = PLAYER_LIGHT, F = PLAYER_FILL;
        this.lights.push(pv.ix, pv.iy - pv.z * ISO_Z, L.radius * (0.985 + 0.015 * fl), L.color, L.intensity * fl);
        this.lights.push(pv.ix, pv.iy - (pv.z + F.height) * ISO_Z, F.radius, F.color, F.intensity * fl);
      } else this.lights.push(pv.ix, pv.iy, 3, 0xd8b090, 0.4);
    }
    s.entities.updateOverlays(world, cam, this.simTime, dt, shown ? shown.id : -1);

    // Level.
    s.mapView.update(dt, this.clock, this.viewRect, pv ? { x: pv.wx, y: pv.wy } : null, this.lights, s.emitters);

    // Target marker: the same target the HUD frame shows (never a stale, dead or auto-picked dummy).
    let tgt: TargetInfo | null = null;
    let explicit = false;
    const tv = shown ? s.entities.view(shown.id) : undefined;
    if (shown && tv) {
      tgt = this.targetInfo;
      tgt.id = shown.id; tgt.x = tv.wx; tgt.y = tv.wy; tgt.z = tv.z; tgt.radius = shown.radius; tgt.height = tv.height * shown.vis.scale;
      explicit = isExplicitTarget(world);
      this.lights.push(tv.ix, tv.iy, 1.7, explicit ? 0xffd080 : 0xff6a4a, explicit ? 0.4 : 0.3);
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
    s.marks.update(dt);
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

  /** Feed the resolution governor with gameplay frames only (menus redraw slowly on purpose). */
  private governFrame(world: World, realDt: number): void {
    if (world.time !== this.lastWorldTime) {
      this.lastWorldTime = world.time;
      this.liveFor = 0;
    } else this.liveFor += Math.max(0, realDt);
    if (this.liveFor > LIVE_GRACE || !(realDt > 0)) return;
    if (this.governor.sample(realDt) && this.sys && this.sys.app.renderer.resolution !== this.renderResolution()) this.resize();
  }

  resize(): void {
    const s = this.sys;
    if (!s) return;
    const rect = this.parent.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width)), h = Math.max(1, Math.round(rect.height));
    s.app.renderer.resize(w, h, this.renderResolution());
    this.camera.setViewport(w, h);
    this.applyControlZones();
    s.lighting.resize(w, h);
    s.atmosphere.resize(w, h);
  }

  applySettings(next: Settings): void {
    const prevRes = this.pixelRatio();
    const prevCap = this.settings.frameRateCap;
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
    this.applyControlZones();
    if (this.pixelRatio() !== prevRes || next.frameRateCap !== prevCap) this.governor.reset();
    if (this.pixelRatio() !== prevRes || s.app.renderer.resolution !== this.renderResolution()) {
      this.resize();
      if (this.world && this.floorResolution() !== this.bakedRes) this.bakeMap(this.world);
    }
  }

  setAimPreview(p: AimPreview | null): void { this.aim = p; }

  /**
   * The touch-control layout currently on screen (from the input layer), so the camera never frames
   * the Revenant under a control. Null = derive zones from the settings and the reference insets.
   */
  setControlLayout(layout: ControlLayout | null): void {
    this.controlLayout = layout;
    this.applyControlZones();
  }

  /**
   * M2 (SPEC §2.4, §7.3): whether the bag control is on screen. `ControlLayout.bag` is always computed, so the
   * camera keepouts must add it ONLY while this is true. The shell (F) calls it with `ControlsView.bag != null`
   * whenever that changes; the lab never calls it, so its framing is unchanged (D's `render-camera-framing` test).
   * W0 stub: stored only; D adds the bag keepout in `applyControlZones`.
   */
  setBagShown(shown: boolean): void {
    this.bagShown = shown;
  }

  /** M2: last value given to setBagShown (false in the lab). */
  get bagControlShown(): boolean { return this.bagShown; }

  private applyControlZones(): void {
    const cam = this.camera, l = this.controlLayout;
    const fits = l && Math.abs(l.width - cam.viewW) < 1 && Math.abs(l.height - cam.viewH) < 1;
    cam.setControlZones(fits && l ? framingZonesFromLayout(l)
      : defaultFramingZones(cam.viewW, cam.viewH, this.settings.controlScale, this.settings.leftHanded));
  }

  /** Show or hide screen-space combat readouts (hidden behind menus so they do not show through). */
  setReadoutsVisible(visible: boolean): void { this.readouts.visible = visible; }

  getPlayerScreenPos(): ScreenPoint { return { x: this.playerScreen.x, y: this.playerScreen.y }; }

  debugStats(): { fps?: number; sprites: number; particles: number; resolutionScale: number; resolution: number; governor: boolean; governorUndone: boolean; floorBakes: number; contextRestores: number } {
    const s = this.sys;
    const gov = {
      resolutionScale: this.governor.scale, resolution: s ? s.app.renderer.resolution : this.renderResolution(), governor: this.governor.enabled,
      governorUndone: this.governor.undone,
      contextRestores: this.contextRestores,
    };
    if (!s) return { sprites: 0, particles: 0, floorBakes: 0, ...gov };
    const particles = s.particlesNormal.count + s.particlesAdd.count;
    const sprites = s.entities.partsDrawn + s.mapView.spriteCount + s.decals.count + s.ghosts.count + s.numbers.count;
    return { fps: Math.round(this.fpsSmoothed), sprites, particles, floorBakes: s.mapView.floorBakes, ...gov };
  }

  // ── CameraView ──
  worldToScreen(p: Vec2, z?: number): ScreenPoint { return this.camera.worldToScreen(p, z); }
  project(x: number, y: number, z: number, out: ScreenPoint): ScreenPoint { return this.camera.project(x, y, z, out); }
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
    s.app.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    s.app.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.onContextLost = null;
    s.entities.clear();
    s.mapView.clear();
    s.lighting.destroy();
    s.particlesNormal.destroy();
    s.particlesAdd.destroy();
    s.decals.destroy();
    s.ghosts.destroy();
    s.marks.destroy();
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

/** World AABB of the map's drawn floor (void tiles excluded) plus the allowed overhang. */
function mapBounds(m: World['map'], margin: number): { x0: number; y0: number; x1: number; y1: number; margin: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      if (m.floor[y * m.width + x] === 0 && m.solid[y * m.width + x] === 0) continue;
      if (x < x0) x0 = x; if (x + 1 > x1) x1 = x + 1;
      if (y < y0) y0 = y; if (y + 1 > y1) y1 = y + 1;
    }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1, margin } : null;
}
