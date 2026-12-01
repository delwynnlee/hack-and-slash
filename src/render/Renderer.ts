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
 * Inc 3 (SPEC §6.12, §3.8; hand-off R10, R12, R15): ground fields (`fieldsView`: ember lanes, rifts, motes) are drawn as
 * state every frame (render/fx/Fields.ts; an ember lane's own Telegraph is drawn there in the danger look and skipped by
 * Telegraphs); FxEvent 'power' bursts (render/fx/PowerFx.ts); the Ashen Vigil's presentation (render/dungeon/VigilView.ts:
 * rim braziers banked / rekindled / guttered, −30 % brazier light during telegraphs, tolls, the boss kneel and blade).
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
import type { BakeProbeResult, CameraView, FxConsumer, ItemIconProvider, ScreenPoint, Settings } from '../app/contracts';
import type { Vec2 } from '../core/math';
import { dungeonHud, interactables } from '../sim/dungeon/director';
import { mapDungeonInfo, roomIdAt, type MapDungeonInfo } from '../sim/dungeon/layout';
import type { InteractableView, PresentationMode } from '../sim/dungeon/types';
import { lootView } from '../sim/loot/runtime';
import type { LootView } from '../sim/loot/types';
import type { FxEvent } from '../sim/types';
import type { World } from '../sim/world';
// Shared with the HUD target frame so the ring, chevron and frame always agree on the shown target.
import { isExplicitTarget, shownTarget } from '../ui/hud/targetRule';
import { paintFogTexture, paintTrailTexture, paintVignetteTexture } from './art/fx';
import { bakeTextures } from './art/index';
import { Camera, defaultFramingZones, framingZonesFromLayout, motionVelocity } from './camera';
import { InteractableLayer } from './dungeon/InteractableLayer';
import { VigilView } from './dungeon/VigilView';
import { EFFECTS_BUDGETS, FLOOR_STREAM_WORK_CAP_MS, ISO_Z, MAP_OVERHANG, SIM_STEP } from './constants';
import type { ControlLayout } from '../input/math/layout';
import { EntityLayer } from './entities/EntityLayer';
import type { AimPreview } from './fx/aim';
import { Atmosphere } from './fx/Atmosphere';
import { DamageNumbers } from './fx/DamageNumbers';
import { Decals } from './fx/Decals';
import { Emitters } from './fx/Emitters';
import { FieldLayer } from './fx/Fields';
import { installFonts, uninstallFonts } from './fx/fonts';
import { FxDirector } from './fx/FxDirector';
import { Ghosts } from './fx/Ghosts';
import { ImpactMarks } from './fx/ImpactMarks';
import { ParticleLayer } from './fx/Particles';
import { Pillars } from './fx/Pillars';
import { PowerFx } from './fx/PowerFx';
import { SwingTrails } from './fx/SwingTrails';
import { TargetMarker } from './fx/TargetMarker';
import { Telegraphs } from './fx/Telegraphs';
import { governorDisabledByEnvironment, ResolutionGovernor } from './governor';
import { Lighting, LightBuffer } from './lighting/Lighting';
import { LootLayer, type LootFrame } from './loot/LootLayer';
import { mapBounds, roomCameraBounds } from './map/bounds';
import { laneNeighbour } from './map/sparsePlan';
import { MapView, type ViewRect } from './map/MapView';
import { OUTER_FAR_COLOR } from './map/outerPlan';
import { OSSUARY_THEME } from '../content/dungeons/ossuary/theme';
import { roomAmbient, unlitPatches } from './dungeon/unlit';
import type { TextureBank } from './paint/bank';
import { DrawCallCounter } from './probe/drawCalls';
import { runChamberProbe, type ProbeOptions } from './probe/bakeProbe';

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
  /** M2 ground loot, interactables and transient light pillars (level up). */
  loot: LootLayer;
  interactables: InteractableLayer;
  pillars: Pillars;
  /** Inc 3: ground fields, power bursts and the Vigil's presentation. */
  fields: FieldLayer;
  powerFx: PowerFx;
  vigil: VigilView;
  ownedTextures: Texture[];
}

/** M2 bake statistics (SPEC §9 report v3 "Render" row; F's telemetry reads them). */
export interface BakeStats {
  /**
   * Whole-map floor bakes performed (chamber, arena) and their timings (ms; the last ≤ 32 kept). A floor-view entry bake
   * is not one of them (`entryBakeMs`; QA Q13): report v3's "chamber bake p50/max" reads chamber bakes only.
   */
  bakes: number;
  lastMs: number;
  maxMs: number;
  recentMs: readonly number[];
  /** Resident floor RenderTexture memory (MB, chunk pixels × 4 B) and its chunk counts. */
  residentRtMB: number;
  chunks: { full: number; far: number };
  /** Chamber LRU drops forced by the 48 MB budget (LRU 2 → 1 for a pair, SPEC §6.10; render/map/bakeLru.ts). */
  lruDrops: number;
  /** Draw calls of the latest rendered frame (null when the GL context could not be instrumented). */
  drawCalls: number | null;
  // ── Inc 2 (W0 delta fields, filled by D) ──
  /** `floorBakeKey` of the bake on screen ('' before the first bake): smoke checks it is unchanged across a sealed-room context loss. */
  key: string;
  /** What the baked map is: 'chamber' / 'floor' (an Ossuary map, `mapDungeonInfo`), else null (lab, courtyard, nothing baked). */
  presentation: PresentationMode | null;
  /** The latest bake reused a resident bake (the floor on screen or an LRU entry: 0 ms). */
  lastCached: boolean;
  /** Baked floors kept resident (chamber LRU 2 → 1 above 48 MB, SPEC §6.10); 0 before the first bake. */
  residentFloors: number;
  /** Floor view: chunks streamed after the entry bake and their timings (gate: ≤ 4 ms each); zeros outside it. */
  stream: { chunks: number; lastMs: number; maxMs: number };
  /**
   * Floor view: frames on which chunks were rendered at once (MapView.focusSparse: a door crossing or a jump that outran
   * the stream renders the on-screen chunks of the room the hero stands in), the chunks in all, the most on one frame
   * and the worst frame's ms (SPEC §6.1 gate: chunk work on any frame ≤ 4 ms, no frame > 50 ms at doors); zeros outside.
   */
  burst: { frames: number; chunks: number; maxChunks: number; maxMs: number };
  /** Floor view: the latest entry bake (the room, what the camera shows, its neighbours; gate ≤ 250 ms); 0 outside it. */
  entryBakeMs: number;
  /** Live floor chunks: floor view the sparse chunks (≤ 16, SPEC §6.10); else the chamber bake's chunk count (full + far). */
  liveChunks: number;
  /**
   * Every floor bake performed so far — whole-map and floor-view entry (a context-loss rebake included), never a reuse
   * from the LRU. A report row's "bake ms" is its launch's bake only when `seq` advanced during that launch (QA Q13; a
   * row opened in place, a floor-view door crossing, has none). Optional (added after W0) so older stubs still type-check.
   */
  seq?: number;
}

export class Renderer implements CameraView, FxConsumer {
  readonly camera = new Camera();
  private settings: Settings;
  private sys: Systems | null = null;
  private world: World | null = null;
  private bakedMap: World['map'] | null = null;
  /** Presentation of the baked map (mapDungeonInfo), null for the lab / courtyard. */
  private bakedPresentation: PresentationMode | null = null;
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
  /** Floor view (SPEC §6.10): the room the camera frames, the room across the door lane the hero stands in. */
  private floorRoom = -1;
  private floorLane: number | null = null;
  private readonly cullRect = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private readonly streamStats = { chunks: 0, lastMs: 0, maxMs: 0 };
  /** Inc 2 W0: the next frame follows a chamber swap (markTransitionFrame); D's governFrame consumes it. */
  private transitionFramePending = false;
  /** M2: the injected icon provider (gather flights show the item's icon). */
  private itemIcons: ItemIconProvider | null = null;
  /** M2 read-only sim accessors (injectable for previews and tests; default: the sim's own). */
  lootSource: (w: World) => LootView | null = lootView;
  interactableSource: (w: World) => readonly InteractableView[] = interactables;
  private readonly lootFrame: LootFrame;
  private readonly bagPoint: ScreenPoint = { x: 0, y: 0 };
  private readonly heroPoint: ScreenPoint = { x: 0, y: 0 };
  private readonly heroWorld: Vec2 = { x: 0, y: 0 };
  private readonly drawCalls = new DrawCallCounter();
  private probing = false;
  /** Room whose ambient is applied (NaN = recompute). */
  private ambientRoom = Number.NaN;
  private contextLost = false;
  private floorLost = false;
  private contextRestores = 0;
  /**
   * Dev tooling only (render-preview `t=`): run every per-frame update but skip the GPU passes (light map, stage). The
   * game never sets it.
   */
  skipDraw = false;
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
    this.lootFrame = {
      view: null, simTime: 0, clock: 0, dt: 0, cam: this.camera, hero: null, sealed: false, roomId: null,
      labelSize: settings.lootLabels ?? 'standard', reducedFlashes: settings.reducedFlashes, lights: this.lights, bag: null,
    };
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
    const pillars = new Pillars(bank.tex('fx.loot.beam'), bank.tex('fx.loot.beamHalo'));
    const fx = new FxDirector(emitters, trails, numbers, entities, this.camera, marks, pillars);
    fx.maxLights = budget.lights;
    fx.reducedFlashes = this.settings.reducedFlashes;
    const loot = new LootLayer(bank, emitters);
    loot.setItemIcons(this.itemIcons);
    const inter = new InteractableLayer(bank, this.sorted, emitters);
    const fields = new FieldLayer(emitters);
    const powerFx = new PowerFx(emitters);
    powerFx.reducedFlashes = this.settings.reducedFlashes;
    const vigil = new VigilView();

    this.sorted.sortableChildren = true;
    this.floorLayer.addChild(mapView.floor);
    this.groundLayer.addChild(atmosphere.fogLayer, inter.ground, decals.container, marks.container, loot.ground, fields.ground, telegraphs.gfx, target.ground);
    this.scene.addChild(this.floorLayer, this.groundLayer, this.shadowLayer, this.sorted, particlesNormal.container, atmosphere.ash);
    this.emissive.addChild(this.emissiveGlow, inter.glow, loot.glow, pillars.container, fields.edges, telegraphs.edges, ghosts.container, trails.container, particlesAdd.container, powerFx.gfx, marks.air, atmosphere.embers);
    this.readouts.addChild(loot.labels, this.overlay, numbers.container, target.chevron, loot.flights);
    this.screen.addChild(atmosphere.vignette, atmosphere.lowLife, this.readouts);
    app.stage.addChild(this.scene, lighting.sprite, this.emissive, this.screen);

    this.sys = {
      app, bank, lighting, particlesNormal, particlesAdd, decals, emitters, ghosts, marks, trails, numbers, telegraphs, target,
      atmosphere, mapView, entities, fx, loot, interactables: inter, pillars, fields, powerFx, vigil, ownedTextures: [trailTex, fogTex, vignetteTex],
    };
    this.drawCalls.attach(app.renderer);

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
    s.loot.clear();
    s.interactables.clear();
    s.pillars.clear();
    s.fields.clear();
    s.powerFx.clear();
    s.vigil.reset();
    this.applyTheme(world);
    this.floorRoom = -1;
    this.floorLane = null;
    const info = mapDungeonInfo(world.map);
    const p = world.player();
    if (info?.presentation === 'floor') this.updateFloorBounds(world, info);
    else this.camera.setBounds(mapBounds(world.map, MAP_OVERHANG));
    if (p) this.camera.snapFraming(p.pos.x, p.pos.y);
    else this.camera.snapTo(world.map.playerSpawn.x, world.map.playerSpawn.y);
    this.bakeMap(world);
    this.lastWorldTime = Number.NaN;
    this.liveFor = Infinity;
  }

  /**
   * Per-world look (SPEC §6.10, §6.2): the clear colour (Ossuary soot, else the courtyard murk), the ambient light (an
   * unlit room ×0.7 from its tag, R11: the stamp never pre-dims — a chamber dims its whole light map, the floor view only
   * each unlit room's footprint, `unlitPatches`), and the door markers of the layout's rooms.
   */
  private applyTheme(world: World): void {
    const s = this.sys;
    if (!s) return;
    const info = mapDungeonInfo(world.map);
    s.app.renderer.background.color = world.map.theme === 'ossuary' ? OSSUARY_THEME.soot : OUTER_FAR_COLOR;
    this.ambientRoom = Number.NaN;
    this.updateAmbient(world);
    s.lighting.setAmbientPatches(unlitPatches(world.map));
    const markers = new Map<number, string>();
    if (info) for (const r of info.layout.rooms) markers.set(r.id, r.marker);
    s.interactables.markerOf = (id: number): string => markers.get(id) ?? 'unknown';
    s.interactables.ossuary = world.map.theme === 'ossuary';
  }

  /**
   * Base ambient of the light map: a chamber's room (its unlit tag dims everything on screen); the floor view and every
   * other map keep the map's ambient (the floor view's unlit rooms are patches, applyTheme).
   */
  private updateAmbient(world: World): void {
    const s = this.sys;
    if (!s) return;
    const info = mapDungeonInfo(world.map);
    const roomId = info && info.presentation === 'chamber' ? info.roomId ?? -1 : -1;
    if (roomId === this.ambientRoom) return;
    this.ambientRoom = roomId;
    s.lighting.setAmbient(roomAmbient(world.map.ambientColor, info?.layout.rooms.find((r) => r.id === roomId)?.tags ?? []));
  }

  /**
   * Floor view (SPEC §6.10): the current room — the room whose footprint holds the hero (what the camera must frame;
   * the director's `dungeon.roomId` follows it when the hero crosses a door), else the director's — and the room across
   * a door lane the hero stands in; camera bounds = the room ⊕ 1.5 u, or the union of both in a lane (the speed-capped
   * follow spring glides between them). Returns the current room.
   */
  private updateFloorBounds(world: World, info: Readonly<MapDungeonInfo>): number {
    const hero = world.player()?.pos ?? world.map.playerSpawn;
    let room = roomIdAt(world.map, Math.floor(hero.x), Math.floor(hero.y));
    if (room < 0) room = dungeonHud(world)?.roomId ?? -1;
    if (!info.rooms.some((r) => r.roomId === room)) room = info.layout.rooms[0]?.id ?? -1;
    const lane = laneNeighbour(info, room, hero);
    if (room !== this.floorRoom || lane !== this.floorLane) {
      this.floorRoom = room;
      this.floorLane = lane;
      this.camera.setBounds(roomCameraBounds(info.rooms, room, lane) ?? mapBounds(world.map, MAP_OVERHANG));
    }
    return room;
  }

  private bakeMap(world: World): void {
    const s = this.sys;
    if (!s) return;
    if (mapDungeonInfo(world.map)?.presentation === 'floor') {
      // Floor view: never a full bake; the sparse floor renders the entry set behind the floor fade (SPEC §6.10).
      const info = mapDungeonInfo(world.map);
      if (this.floorRoom < 0 && info) this.updateFloorBounds(world, info);
      MapView.viewRect(this.camera, 90, this.viewRect);
      const hero = world.player()?.pos ?? world.map.playerSpawn;
      s.mapView.bakeSparse(world.map, s.app.renderer, this.floorResolution(), this.floorRoom, hero, this.viewRect);
      this.streamStats.chunks = 0; this.streamStats.lastMs = 0; this.streamStats.maxMs = 0;
      s.mapView.resetBurst();
    } else s.mapView.bake(world.map, s.app.renderer, this.floorResolution());
    this.bakedMap = world.map;
    this.bakedPresentation = mapDungeonInfo(world.map)?.presentation ?? null;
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
    const floorInfo = this.bakedPresentation === 'floor' ? mapDungeonInfo(world.map) : undefined;
    if (floorInfo) this.updateFloorBounds(world, floorInfo);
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
    if (floorInfo) {
      // Floor view: the current room's chunks are always live (a jump past the stream renders them now), the rest
      // stream through streamChunks; rigs outside the view + 3 u are not posed.
      s.mapView.focusSparse(s.app.renderer, this.floorRoom, player ? player.pos : null, this.viewRect);
      cam.visibleWorldBounds(3, this.cullRect);
      s.entities.cull = this.cullRect;
    } else s.entities.cull = null;

    // Inc 3: the Vigil's presentation clock (brazier overrides, cues, the boss pose) before bodies and the level.
    s.vigil.update(world, this.simTime, dt, s.mapView, s.entities, s.emitters, this.settings.reducedFlashes);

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

    // Inc 3: ground fields (ember lanes, rifts, motes) as state; an ember lane's tell is drawn there, not by Telegraphs.
    s.fields.update(world, this.simTime, this.clock, dt, cam.zoom, this.lights, this.settings.reducedFlashes);
    // Telegraphs and aim preview (also lights their area in the light map).
    s.telegraphs.update(world.telegraphs, this.simTime, this.clock, this.aim, cam.zoom, s.fields.tellIds);

    // M2: interactables (urn, chest) and ground loot (beams, pips, labels, gather flights). Both are no-ops
    // in the lab (no loot view, no dungeon mode).
    s.interactables.update(this.interactableSource(world), this.clock, dt, this.lights, this.settings.reducedFlashes, this.bakedPresentation === 'floor' ? this.viewRect : null);
    let hero: Vec2 | null = null;
    if (player) { this.heroWorld.x = pv ? pv.wx : player.pos.x; this.heroWorld.y = pv ? pv.wy : player.pos.y; hero = this.heroWorld; }
    this.updateLoot(world, dt, hero);

    // Effects.
    s.fx.update(dt, this.lights);
    s.powerFx.update(dt, this.lights);
    s.pillars.update(dt);
    s.particlesNormal.update(dt);
    s.particlesAdd.update(dt);
    s.decals.update(dt);
    s.ghosts.update(dt);
    s.marks.update(dt);
    s.trails.update(dt);
    s.numbers.update(dt, cam);
    const life = player?.health ? player.health.hp / Math.max(1, player.health.max) : 1;
    s.atmosphere.update(dt, this.clock, this.viewRect, player?.alive === false ? 0 : life, this.settings.reducedFlashes);

    if (this.skipDraw) return;
    s.lighting.render(s.app.renderer, cam, this.lights);
    this.drawCalls.beginFrame();
    s.app.renderer.render(s.app.stage);
    this.drawCalls.endFrame();
  }

  private updateLoot(world: World, dt: number, hero: Vec2 | null): void {
    const s = this.sys;
    if (!s) return;
    const f = this.lootFrame;
    f.view = this.lootSource(world);
    if (!f.view && s.loot.stats.items === 0 && s.loot.stats.flights === 0) return;
    const hud = dungeonHud(world);
    f.simTime = this.simTime;
    f.clock = this.clock;
    f.dt = dt;
    f.hero = hero;
    f.sealed = hud?.sealed ?? false;
    f.roomId = hud ? hud.roomId : null;
    f.labelSize = this.settings.lootLabels ?? 'standard';
    f.reducedFlashes = this.settings.reducedFlashes;
    f.bag = this.bagScreenPoint();
    s.loot.update(f);
  }

  /** Bag control centre while it is shown (gather flights fly there), else null. */
  private bagScreenPoint(): ScreenPoint | null {
    const l = this.controlLayout;
    if (!this.bagShown || !l) return null;
    this.bagPoint.x = l.bag.x;
    this.bagPoint.y = l.bag.y;
    return this.bagPoint;
  }

  /**
   * M2 (SPEC §4.10, §7.7): the ground item under a touch, for `TouchHost.hitLoot` (F calls it from
   * TouchController.onDown when a touch becomes a select). Screen space: the label rect inflated to ≥ 44 pt, or
   * a 56 pt circle around the item; during a sealed encounter only items ≤ 3 u from the hero, otherwise any
   * item of the current room; labels faded under a control or the HUD band are not hit-testable. Uses the
   * layout of the latest rendered frame. Null when nothing is there (or outside the canvas).
   */
  hitLoot(clientX: number, clientY: number): { gid: number; veiled: boolean } | null {
    const s = this.sys;
    if (!s) return null;
    const r = s.app.canvas.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) return null;
    return s.loot.hit(x, y);
  }

  /** Screen point (canvas points) of a ground item, or null (smoke drives label taps with it). */
  lootScreenPoint(gid: number): ScreenPoint | null { return this.sys?.loot.screenPoint(gid) ?? null; }

  /** Drawn label rect of a ground item (canvas points), or null (smoke, tests). */
  lootLabelRect(gid: number): { x: number; y: number; w: number; h: number; faded: boolean } | null { return this.sys?.loot.labelRect(gid) ?? null; }

  /** Loot layer counters of the latest frame (items, labels, "+N" overflow, lights, flights). */
  lootStats(): Readonly<LootLayer['stats']> | null { return this.sys ? this.sys.loot.stats : null; }

  /**
   * M2 (SPEC §2.4, §11.1): the icon provider the app built (ProceduralIcons, or ManifestIcons behind the flag);
   * the gather flights draw its bitmaps. The same provider goes to UiManager.setItemIcons.
   */
  setItemIcons(p: ItemIconProvider | null): void {
    this.itemIcons = p;
    this.sys?.loot.setItemIcons(p);
  }

  /** M2 bake statistics for report v3 (SPEC §9 "Render"). */
  bakeStats(): BakeStats {
    const s = this.sys;
    const mv = s?.mapView;
    const key = mv ? mv.bakedKey : '';
    return {
      bakes: mv ? mv.bakeTiming.count : 0,
      seq: mv ? mv.floorBakes : 0,
      lastMs: mv ? mv.bakeTiming.lastMs : 0,
      maxMs: mv ? mv.bakeTiming.maxMs : 0,
      recentMs: mv ? mv.bakeTiming.recent.slice() : [],
      residentRtMB: mv ? mv.residentBytes() / (1024 * 1024) : 0,
      chunks: mv ? { ...mv.chunkStats } : { full: 0, far: 0 },
      lruDrops: mv ? mv.lru.drops : 0,
      drawCalls: this.drawCalls.lastFrame,
      key,
      presentation: this.bakedPresentation,
      lastCached: mv ? mv.lastCached : false,
      residentFloors: mv ? mv.residentFloors : 0,
      stream: this.bakedPresentation === 'floor' ? { ...this.streamStats } : { chunks: 0, lastMs: 0, maxMs: 0 },
      burst: this.bakedPresentation === 'floor' && mv
        ? { frames: mv.burstTiming.frames, chunks: mv.burstTiming.chunks, maxChunks: mv.burstTiming.maxChunks, maxMs: mv.burstTiming.maxMs }
        : { frames: 0, chunks: 0, maxChunks: 0, maxMs: 0 },
      entryBakeMs: this.bakedPresentation === 'floor' && mv ? mv.sparseTiming.entryMs : 0,
      liveChunks: mv ? (this.bakedPresentation === 'floor' ? mv.liveSparseChunks : mv.chunkStats.full + mv.chunkStats.far) : 0,
    };
  }

  /**
   * F calls it from Game.ts once per rendered frame with the frame's shell CPU ms: floor view only — render at most one
   * wanted chunk (the current room's neighbours, nearest the hero first) when `frameWorkMs` < FLOOR_STREAM_WORK_CAP_MS
   * (SPEC §6.10), evicting an unwanted one when 16 are live. Returns the chunks rendered (0 or 1). No-op outside the
   * floor view, before init, while the context is lost or the bake probe runs.
   */
  streamChunks(frameWorkMs: number): number {
    const s = this.sys;
    if (!s || this.bakedPresentation !== 'floor' || this.contextLost || this.probing) return 0;
    if (!(frameWorkMs < FLOOR_STREAM_WORK_CAP_MS)) return 0;
    const ms = s.mapView.streamSparse(s.app.renderer);
    if (ms < 0) return 0;
    const st = this.streamStats;
    st.chunks++; st.lastMs = ms; st.maxMs = Math.max(st.maxMs, ms);
    return 1;
  }

  /**
   * F calls it from `launchWorld(…, { clock: 'transition' })`: the next rendered frame follows a chamber swap and stays
   * out of the resolution governor's window (SPEC §2.5). Game.ts hands that frame realDt = SIM_DT (the stepper runs
   * exactly one step) instead of its real interval (which holds the bake, report v3's transition bucket), so its sample
   * is synthetic: `governFrame` drops it once and clears the flag. The bake's own cost never reaches the governor.
   */
  markTransitionFrame(): void {
    this.transitionFramePending = true;
  }

  /** A transition frame is pending for the governor (see markTransitionFrame). */
  get transitionFrameMarked(): boolean { return this.transitionFramePending; }

  /**
   * M2 Device tests → "Dungeon bake probe" (SPEC §9 Inc 1 chamber probe; F wires `UiCallbacks.onBakeProbe` to it,
   * E shows the result). Menu only, never during play. Bakes a synthetic 28 × 28 chamber at floor res 1.5 / 1.25
   * / 1.0 (3 times each), 16 single-chunk renders per res, one cold world swap, and the Inc 2 sparse-floor probe (a
   * real floor through the floor view's baker: entry bake, a door tour with its streamed chunks and door-crossing
   * bursts, filling `floorGate`); probe RenderTextures stay under a hard 32 MB cap (the probe stops early and reports
   * `capped`).
   * The game's own baked floor is left untouched.
   */
  async runBakeProbe(opts: ProbeOptions = {}): Promise<BakeProbeResult> {
    const s = this.sys;
    if (!s) return { rows: [], peakRtMB: 0, capped: false };
    if (this.probing) throw new Error('bake probe already running');
    this.probing = true;
    try {
      return await runChamberProbe(s.app.renderer, s.bank, opts);
    } finally {
      this.probing = false;
    }
  }

  handleFx(events: readonly FxEvent[]): void {
    if (!this.sys || events.length === 0) return;
    // Events were produced during the latest sim steps, so stamp them with the newest sim time.
    const stamp = this.world ? this.world.time : this.simTime;
    this.sys.fx.handle(events, this.world, stamp);
    this.sys.vigil.handleFx(events, stamp);
    this.sys.powerFx.handle(events);
    const rf = this.settings.reducedFlashes;
    this.heroPoint.x = this.playerScreen.x;
    this.heroPoint.y = this.playerScreen.y;
    this.sys.loot.handleFx(events, this.camera, this.bagScreenPoint(), this.heroPoint, rf);
    this.sys.interactables.handleFx(events, rf);
  }

  /**
   * Feed the resolution governor with gameplay frames only (menus redraw slowly on purpose). The frame after a chamber
   * swap (`markTransitionFrame`, SPEC §2.5) is skipped once: its realDt is the shell's synthetic SIM_DT, not a measured
   * interval, and must not count as a fast frame.
   */
  private governFrame(world: World, realDt: number): void {
    if (this.transitionFramePending) {
      this.transitionFramePending = false;
      this.lastWorldTime = world.time;
      return;
    }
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
    s.fx.reducedFlashes = next.reducedFlashes;
    s.powerFx.reducedFlashes = next.reducedFlashes;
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
   * While shown, the camera keeps the Revenant's body clear of the bag too (merged with pause into one hull),
   * and gathered loot flies to it.
   */
  setBagShown(shown: boolean): void {
    if (this.bagShown === shown) return;
    this.bagShown = shown;
    this.applyControlZones();
  }

  /** M2: last value given to setBagShown (false in the lab). */
  get bagControlShown(): boolean { return this.bagShown; }

  private applyControlZones(): void {
    const cam = this.camera, l = this.controlLayout;
    const fits = l && Math.abs(l.width - cam.viewW) < 1 && Math.abs(l.height - cam.viewH) < 1;
    const bag = this.bagShown;
    cam.setControlZones(fits && l ? framingZonesFromLayout(l, undefined, bag)
      : defaultFramingZones(cam.viewW, cam.viewH, this.settings.controlScale, this.settings.leftHanded, bag));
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
    const sprites = s.entities.partsDrawn + s.mapView.spriteCount + s.decals.count + s.ghosts.count + s.numbers.count + s.interactables.count + s.loot.stats.items;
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
    this.drawCalls.detach();
    s.loot.destroy();
    s.interactables.destroy();
    s.pillars.destroy();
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
    s.fields.destroy();
    s.powerFx.destroy();
    s.target.destroy();
    s.atmosphere.destroy();
    s.app.destroy({ removeView: true }, { children: true });
    for (const t of s.ownedTextures) t.destroy(true);
    s.bank.destroy();
    uninstallFonts();
  }
}
