/**
 * MapView — static level presentation.
 *
 * bake(): composes the floor (flagstones, decals, wall AO, void cliffs, ritual circles, flat bones and
 * baked prop shadows) and the OUTER ZONE beyond the walls (outerPlan.ts / outerZone.ts: ruined
 * ground, collapsed masonry, stumps, graves, roots, chains, fog and a darkness falloff) once into
 * 512-point chunk RenderTextures — chunks near the courtyard at the floor resolution, far ones at half;
 * creates depth-sorted wall blocks (full height at the back, short stubs on camera-side edges) and prop
 * sprites with animated fire.
 * update(): per-frame culling, wall fading when a block hides the player, flame flicker, banner sway,
 * smouldering embers beyond the walls, and pushing flickering map lights into the light buffer.
 */
import { Container, Matrix, RenderTexture, Sprite, type Renderer, type Texture } from 'pixi.js';
import { Rng } from '../../core/rng';
import { mapDungeonInfo, roomIdAt } from '../../sim/dungeon/layout';
import type { LightDef, MapData, PropDef } from '../../sim/types';
import { BRAZIER_FLAME, CANDLE_FLAMES } from '../art/props';
import { WALL_FULL } from '../art/walls';
import type { Camera } from '../camera';
import { ISO_RX, ISO_X, ISO_Y } from '../constants';
import type { Emitters } from '../fx/Emitters';
import type { LightBuffer } from '../lighting/Lighting';
import type { TextureBank } from '../paint/bank';
import { floorBakeKey } from './bakeKey';
import { staticSolid } from './staticSolid';
import { planWalls } from './walls';
import { lightScaleAt } from '../dungeon/unlit';
import { BakeLru } from './bakeLru';
import { chamberChunkPlan, CHUNK, chunkBytes, floorIsoBounds } from './chunks';
import { planOuterZone, type OuterPlan } from './outerPlan';
import { buildOuterZone } from './outerZone';
import {
  boxMeets, type IsoRect, needsActivation, PROP_BOX, SparseResidency, sparsePlan, SPARSE_RES, type SparsePlan, WALL_BOX, wantedChunks,
} from './sparsePlan';

/**
 * A pillar / statue fades (to 0.35) while the Revenant stands behind it within this many iso points
 * of its centre line: the pillar's half-width (~20) plus the body's (±0.7 u ≈ 22). At 26 a Revenant
 * landing half behind a pillar stayed half hidden (critic round 2, crop-ascA-leap.png).
 */
const PROP_FADE_HALF_WIDTH = 42;
/** Render-only smouldering spot beyond the walls: a dim warm light. */
const SMOULDER_LIGHT = { z: 0.4, radius: 3.4, color: 0xff7030, intensity: 0.55 } as const;
/** Render-only cool haze around the outer ring (the outside stays a dim place, never a black hole). */
const HAZE_LIGHT = { z: 0, radius: 7.5, color: 0x6a7698, intensity: 0.2 } as const;

/** Baked static shadow size per prop kind (key light from the upper left). */
const PROP_SHADOW: Partial<Record<PropDef['kind'], number>> = {
  pillar: 1.6, statue: 1.4, sarcophagus: 2.2, gravestone: 0.7, brazier: 0.7, banner: 0.6,
  bonepile: 1.1, coffins: 1.7, niche: 0.9, altar: 1.6,
};

interface Chunk { sprite: Sprite; rt: RenderTexture; x0: number; y0: number }
/** One baked floor (a chamber LRU entry, render/map/bakeLru.ts): its chunks in their own container. */
/** `countsDrop`: an Ossuary chamber bake (the arena / lab bake shares the LRU but never counts a drop, bakeLru.ts). */
interface Baked { key: string; bytes: number; countsDrop: boolean; root: Container; chunks: Chunk[]; ritualCenters: { x: number; y: number; r: number }[]; chunkStats: { full: number; far: number }; capped: boolean }
interface Wall { sprite: Sprite; ix: number; iy: number; depth: number; full: boolean; alpha: number; roomId: number }
interface Flame { sprite: Sprite; base: number; phase: number }
interface Prop { def: PropDef; sprite: Sprite | null; ix: number; iy: number; flames: Flame[]; glow: Sprite | null; phase: number; emberT: number; roomId: number; active: boolean; mapIndex: number }

/**
 * The floor view's sparse floor (SPEC §6.10): the whole floor's composition is built once (CPU-side sprites, bucketed per
 * chunk) and only the chunks of `plan` the hero needs are rendered into RenderTextures, ≤ SPARSE_LRU live.
 */
interface SparseFloor {
  key: string;
  map: MapData;
  plan: SparsePlan;
  fr: FloorRoot;
  /** Composition sprites per sparse chunk key (each hidden except while its chunk renders). */
  buckets: Map<string, Sprite[]>;
  res: number;
  residency: SparseResidency;
  chunks: Map<string, Chunk>;
  root: Container;
  roomId: number;
  wanted: string[];
  /** Hero point of the latest `wanted` ranking (re-ranked after ≥ RERANK_U of movement or a room change). */
  rankedAt: { x: number; y: number } | null;
  /** Camera view of the latest ranking (re-ranked once the view moved ≥ RERANK_VIEW_PT: the camera glides on alone). */
  rankedView: IsoRect | null;
}

/** Floor view: the wanted chunks are re-ranked once the hero moved this far (u) since the last ranking. */
const RERANK_U = 0.75;
/**
 * Floor view: … or once the camera's view moved this far (points, summed over its edges) since the last ranking. The
 * camera keeps gliding after the hero stops (new door-lane bounds, the follow spring), so a ranking made from the hero
 * alone could miss a chunk the glide brings on screen.
 */
export const RERANK_VIEW_PT = 24;
/** `brazier`: index in `map.props` of the brazier this light belongs to (an authored light within 1.2 u, or its automatic one), else -1. */
interface MapLight { def: LightDef; ix: number; iy: number; phase: number; brazier: number }

/**
 * Inc 3 (SPEC §6.12; render/dungeon/vigil.ts): a brazier's presentation override — flame / light `level` (0 out … 1
 * normal) and a `flare` (0 … 1, an ignition or a gutter sputter). Set per frame by the Renderer for the Vigil arena's rim
 * braziers; every other brazier burns as before.
 */
export interface BrazierOverride { level: number; flare: number }

export interface ViewRect { x0: number; y0: number; x1: number; y1: number }

/** A built floor composition (its sprites' bounds for per-chunk culling) and the outer / rock plan it holds. */
interface FloorRoot {
  root: Container;
  outer: ReturnType<typeof buildOuterZone>;
  sprites: { s: Sprite; x0: number; y0: number; x1: number; y1: number }[];
  plan: OuterPlan;
  ritualCenters: { x: number; y: number; r: number }[];
}

const NO_RITUALS: readonly { x: number; y: number; r: number }[] = Object.freeze([]);

const hash = (x: number, y: number): number => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};

export class MapView {
  readonly floor = new Container();
  /** The floor on screen (one of the LRU's entries), or null. */
  private live: Baked | null = null;
  /** Chamber bake LRU (SPEC §6.10): ≤ 2 baked floors within CHAMBER_RT_BUDGET_MB; destroyed on a context loss. */
  readonly lru = new BakeLru<Baked>((b) => this.destroyBaked(b));
  /** The latest bake() reused a resident bake (0 ms; BakeStats.lastCached). */
  lastCached = false;
  /** Full bakes refused because the map is a floor-view map (presentation 'floor': the sparse baker's job). */
  refusedFloorBakes = 0;
  private walls: Wall[] = [];
  private props: Prop[] = [];
  private lights: MapLight[] = [];
  /** Inc 3: brazier overrides by `map.props` index (render/dungeon/vigil.ts), cleared with the level. */
  private readonly brazierOverrides = new Map<number, BrazierOverride>();
  /**
   * Inc 3 (SPEC §6.12 readability, STATUS issue 9): multiplier of every brazier LIGHT (map lights tied to a brazier and
   * the automatic ones) and of the brazier glow sprites — the Renderer eases it to 0.7 during any telegraph in the arena.
   */
  brazierDim = 1;
  /** Number of floor bakes performed, chamber and floor-view entry (diagnostics / tests of the cache; BakeStats.seq). */
  floorBakes = 0;
  get ritualCenters(): readonly { x: number; y: number; r: number }[] { return this.live ? this.live.ritualCenters : NO_RITUALS; }
  /** Outer-zone layout of the baked map (cached with the floor key). */
  private outerPlan: OuterPlan | null = null;
  private outerKey = '';
  private smoulders: { x: number; y: number; t: number }[] = [];
  /** Floor chunks of the floor on screen at full / reduced resolution (diagnostics). */
  get chunkStats(): { full: number; far: number } { return this.live ? this.live.chunkStats : { full: 0, far: 0 }; }
  /**
   * M2 bake timings (ms, wall clock) of whole-map (chamber / arena) bakes: how many, last, worst, and the last ≤ 32 (report
   * v3 "Render" "chamber bake p50/max"). Floor-view entry bakes are kept apart in `sparseTiming` (QA Q13); `floorBakes`
   * counts both kinds (BakeStats.seq).
   */
  readonly bakeTiming = { count: 0, lastMs: 0, maxMs: 0, recent: [] as number[] };
  /**
   * M2 bake-probe hook (render/probe): RenderTexture byte budget of the NEXT floor bake. Chunks that would exceed
   * it are not created and `lastBakeCapped` is set; null = unlimited (the game never sets it).
   */
  rtBudgetBytes: number | null = null;
  get lastBakeCapped(): boolean { return this.live?.capped ?? false; }
  /** Clock for bake timings (injectable). */
  now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  // ── floor view (sparse floor) ──
  private sparse: SparseFloor | null = null;
  /** The level on screen is a floor-view level: walls and props enter the sorted layer by view (activateView). */
  private floorLevel = false;
  /** Floor view: the view rect the sorted layer was activated for (null: not yet; sparsePlan.needsActivation). */
  private floorAct: IsoRect | null = null;
  /** Floor view: sorted-layer activations so far (diagnostics; the hysteresis keeps it far below the frame count). */
  activations = 0;
  /** Walls in the sorted layer (all of them outside the floor view). */
  private activeWalls: Wall[] = [];
  /** Floor view: the entry bake (ms) and the chunks streamed since (SPEC §6.1 gate: ≤ 250 ms, ≤ 4 ms each). */
  readonly sparseTiming = { entryMs: 0, entryChunks: 0, streamed: 0, lastMs: 0, maxMs: 0, liveMax: 0 };
  /**
   * Floor view: chunks `focusSparse` rendered at once (a door crossing or a jump that outran the streaming): frames with
   * such a burst, chunks in all, the most in one frame and the worst frame's total ms (SPEC §6.1 gate: "any streamed chunk
   * ≤ 4 ms on the frame it bakes", "no frame > 50 ms at doors"; BakeStats.burst).
   */
  readonly burstTiming = { frames: 0, chunks: 0, lastChunks: 0, lastMs: 0, maxChunks: 0, maxMs: 0 };

  /** Zero `burstTiming` (the Renderer does it on every floor-view entry bake, with its stream stats). */
  resetBurst(): void {
    const b = this.burstTiming;
    b.frames = 0; b.chunks = 0; b.lastChunks = 0; b.lastMs = 0; b.maxChunks = 0; b.maxMs = 0;
  }

  constructor(private readonly bank: TextureBank, private readonly sorted: Container, private readonly emissive: Container) {}

  get spriteCount(): number { return this.activeWalls.length + this.props.length + (this.live ? this.live.chunks.length : 0) + (this.sparse ? this.sparse.chunks.size : 0); }

  /** Floor view: live sparse chunks (≤ SPARSE_LRU), 0 otherwise. */
  get liveSparseChunks(): number { return this.sparse ? this.sparse.chunks.size : 0; }

  /** Floor view: the sparse floor's chunk keys resident now (tests, probe). */
  get sparseKeys(): readonly string[] { return this.sparse ? this.sparse.residency.keys : []; }

  /** Floor view: wall blocks in the sorted layer now (SPEC §6.10 ≤ 300: those the camera view meets, sparsePlan.ts). */
  get activeWallCount(): number { return this.activeWalls.length; }

  /** Props in the sorted layer now (floor view: those the camera view meets; else every prop). */
  get activePropCount(): number { let n = 0; for (const p of this.props) if (p.active) n++; return n; }

  /** Resident floor RenderTexture memory in bytes (every LRU bake: device pixels × 4 B per chunk). */
  residentBytes(): number { return this.lru.bytes + (this.sparse ? this.sparse.chunks.size * chunkBytes(this.sparse.res) : 0); }

  /** Baked floors resident (the chamber LRU). */
  get residentFloors(): number { return this.lru.size; }

  private isVoid(m: MapData, x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= m.width || y >= m.height) return true;
    return m.floor[y * m.width + x] === 0 && staticSolid(m)[y * m.width + x] === 0;
  }

  private isWall(m: MapData, x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= m.width || y >= m.height) return false;
    return staticSolid(m)[y * m.width + x] === 1;
  }

  /**
   * Forget the cached floor so the next bake() repaints it. Needed after a WebGL context loss: the
   * chunk RenderTextures survive as objects but their GPU contents are gone (they would draw black).
   */
  invalidateFloor(): void {
    // Every resident bake lost its GPU contents: the LRU never survives a context loss.
    this.lru.clear();
    this.live = null;
    // The sparse floor keeps its (CPU) composition; its chunks are gone and re-bake from the entry set.
    if (this.sparse) { this.dropSparseChunks(this.sparse); this.sparse.key = ''; }
  }

  /** Inc 2 W0: `floorBakeKey` of the floor on screen ('' before the first bake or after `invalidateFloor`); BakeStats.key. */
  get bakedKey(): string { return this.live ? this.live.key : this.sparse ? this.sparse.key : ''; }

  bake(map: MapData, renderer: Renderer, floorResolution: number): void {
    const key = floorBakeKey(map, floorResolution);
    this.clearLevel();
    if (mapDungeonInfo(map)?.presentation === 'floor') {
      // A floor-view map is never baked whole (≈ 40–50 chunks, ≈ 100 MB at res 1.5): the sparse baker owns it.
      this.refusedFloorBakes++;
      this.lastCached = false;
      this.showBaked(null);
      return;
    }
    this.destroySparse();
    this.floorLevel = false;
    const contentKey = floorBakeKey(map, 0);
    if (!this.outerPlan || this.outerKey !== contentKey) { this.outerPlan = planOuterZone(map); this.outerKey = contentKey; }
    const hit = this.live && this.live.key === key ? this.live : this.lru.get(key);
    this.lastCached = hit !== null;
    if (hit) this.showBaked(hit);
    else {
      const t0 = this.now();
      const baked = this.bakeFloor(map, renderer, floorResolution, key);
      const ms = this.now() - t0;
      this.showBaked(baked);
      this.floorBakes++;
      const bt = this.bakeTiming;
      bt.count++;
      bt.lastMs = ms;
      bt.maxMs = Math.max(bt.maxMs, ms);
      bt.recent.push(ms);
      if (bt.recent.length > 32) bt.recent.shift();
    }
    this.buildLevel(map, this.outerPlan);
  }

  /** Walls, props and lights of a baked map (outer-plan hazes and smoulders, map lights, automatic prop lights). */
  private buildLevel(map: MapData, plan: OuterPlan): void {
    for (const hz of plan.hazes) {
      const def: LightDef = { pos: { x: hz.x, y: hz.y }, z: HAZE_LIGHT.z, radius: HAZE_LIGHT.radius, color: HAZE_LIGHT.color, intensity: HAZE_LIGHT.intensity, flicker: false };
      this.lights.push({ def, ix: (hz.x - hz.y) * ISO_X, iy: (hz.x + hz.y) * ISO_Y, phase: 0, brazier: -1 });
    }
    for (const sm of plan.smoulders) {
      const def: LightDef = { pos: { x: sm.x, y: sm.y }, z: SMOULDER_LIGHT.z, radius: SMOULDER_LIGHT.radius, color: SMOULDER_LIGHT.color, intensity: SMOULDER_LIGHT.intensity, flicker: true };
      this.lights.push({ def, ix: (sm.x - sm.y) * ISO_X, iy: (sm.x + sm.y) * ISO_Y, phase: (sm.x * 1.3 + sm.y) % 6.28, brazier: -1 });
      this.smoulders.push({ x: sm.x, y: sm.y, t: 0 });
    }
    this.buildWalls(map);
    this.buildProps(map);
    // An unlit room's own lamps burn low (render/dungeon/unlit.ts, SPEC §6.2).
    for (const l0 of map.lights) {
      const k = lightScaleAt(map, l0.pos.x, l0.pos.y);
      const l = k === 1 ? l0 : { ...l0, intensity: l0.intensity * k };
      this.lights.push({ def: l, ix: (l.pos.x - l.pos.y) * ISO_X, iy: (l.pos.x + l.pos.y) * ISO_Y, phase: hash(Math.round(l.pos.x * 10), Math.round(l.pos.y * 10)) % 1000 / 159, brazier: brazierOfLight(map, l0.pos) });
    }
    // Props that burn but have no authored light get a small automatic one.
    map.props.forEach((p, pi) => {
      if (p.kind !== 'brazier' && p.kind !== 'candles' && p.kind !== 'niche' && p.kind !== 'altar') return;
      if (map.lights.some((l) => Math.hypot(l.pos.x - p.pos.x, l.pos.y - p.pos.y) < 1.2)) return;
      const def: LightDef = p.kind === 'brazier'
        ? { pos: p.pos, z: 1, radius: 5.5, color: 0xff9040, intensity: 0.95, flicker: true }
        : { pos: p.pos, z: 0.3, radius: 2.6, color: 0xffb060, intensity: 0.6, flicker: true };
      this.lights.push({ def, ix: (p.pos.x - p.pos.y) * ISO_X, iy: (p.pos.x + p.pos.y) * ISO_Y, phase: (p.id * 1.7) % 6.28, brazier: p.kind === 'brazier' ? pi : -1 });
    });
  }

  // ───────────────────────── floor ─────────────────────────
  /** Build the floor composition (tiles, decals, rituals, flat props, shadows, outer zone) and its sprite bounds. */
  private buildFloorRoot(m: MapData): FloorRoot | null {
    const root = new Container();
    const tiles = new Container();
    const decals = new Container();
    const top = new Container();
    root.addChild(tiles, decals, top);
    const rng = new Rng(`floor:${m.width}x${m.height}:${m.floor.length}:${staticSolid(m).reduce((a, b) => a + b, 0)}`);
    const t = (k: string): Texture => this.bank.tex(k);
    const put = (layer: Container, tex: Texture, ix: number, iy: number, sx = 1, sy = 1, alpha = 1): void => {
      const s = new Sprite(tex);
      const da = tex.defaultAnchor;
      s.anchor.set(da?.x ?? 0.5, da?.y ?? 0.5);
      s.position.set(ix, iy);
      s.scale.set(sx, sy);
      s.alpha = alpha;
      layer.addChild(s);
    };
    // Ossuary (SPEC §6.10): ash flagstones; a wall tile keeps its floor tile only under an edge-wall block (the rock
    // plan paints the rest of the rock mass).
    const oss = m.theme === 'ossuary';
    const edge = oss ? new Set(planWalls(m).map((w) => w.y * m.width + w.x)) : null;
    for (let y = 0; y < m.height; y++) {
      for (let x = 0; x < m.width; x++) {
        const v = m.floor[y * m.width + x];
        if (v === 0) continue;
        const wallTile = this.isWall(m, x, y);
        if (edge && wallTile && !edge.has(y * m.width + x)) continue;
        const h = hash(x, y);
        const ix = (x - y) * ISO_X, iy = (x + y + 1) * ISO_Y;
        const tv = (((v - 1) % 4) * 2 + (h >>> 4) % 2) % 8;
        const key = oss ? (v === 5 ? `floor.oss.slate.${h % 3}` : `floor.oss.${tv}`) : v === 5 ? `floor.slate.${h % 3}` : `floor.tile.${tv}`;
        put(tiles, t(key), ix, iy, (h & 1) ? -1 : 1, 1);
        if (wallTile) continue;
        // Wall ambient occlusion on edges facing a wall behind.
        if (this.isWall(m, x - 1, y)) put(top, t('floor.ao.ul'), ix, iy);
        if (this.isWall(m, x, y - 1)) put(top, t('floor.ao.ur'), ix, iy);
        // Cliffs where the floor ends toward the camera at a chasm (beyond the map the outer ground
        // continues at floor level, so the map edge itself gets no cliff).
        if (x + 1 < m.width && this.isVoid(m, x + 1, y)) put(top, t('floor.cliff.r'), ix, iy);
        if (y + 1 < m.height && this.isVoid(m, x, y + 1)) put(top, t('floor.cliff.l'), ix, iy);
        if (v === 5) continue;
        const adj = (this.isWall(m, x - 1, y) ? 1 : 0) + (this.isWall(m, x, y - 1) ? 1 : 0) + (this.isWall(m, x + 1, y) ? 1 : 0) + (this.isWall(m, x, y + 1) ? 1 : 0);
        const jx = rng.range(-10, 10), jy = rng.range(-5, 5), flip = rng.chance(0.5) ? -1 : 1;
        const r = rng.next();
        if (oss) {
          if (r < 0.06 + adj * 0.14) put(decals, t(`floor.decal.soot${rng.int(0, 1)}`), ix + jx, iy + jy, flip, 1, 0.9);
          else if (r < 0.14 + adj * 0.14) put(decals, t(`floor.decal.ash${rng.int(0, 1)}`), ix + jx, iy + jy, flip, 1, 0.85);
          else if (r < 0.2 + adj * 0.12) put(decals, t(`floor.decal.bonechips${rng.int(0, 1)}`), ix + jx, iy + jy, flip, 1, 0.95);
          else if (r < 0.25 + adj * 0.12) put(decals, t(`floor.decal.crack${rng.int(0, 1)}`), ix + jx, iy + jy, flip, 1, 0.85);
          else if (r < 0.265 + adj * 0.1) put(decals, t(`floor.decal.blood${rng.int(0, 2)}`), ix + jx, iy + jy, flip, 1, 0.7);
          continue;
        }
        if (r < 0.06 + adj * 0.14) put(decals, t(`floor.decal.moss${rng.int(0, 2)}`), ix + jx, iy + jy, flip, 1, 0.9);
        else if (r < 0.16 + adj * 0.14) put(decals, t(`floor.decal.ash${rng.int(0, 1)}`), ix + jx, iy + jy, flip, 1, 0.85);
        else if (r < 0.2 + adj * 0.14) put(decals, t(`floor.decal.pebbles${rng.int(0, 1)}`), ix + jx, iy + jy, flip, 1);
        else if (r < 0.26 + adj * 0.14) put(decals, t(`floor.decal.crack${rng.int(0, 1)}`), ix + jx, iy + jy, flip, 1, 0.85);
        else if (r < 0.285 + adj * 0.14) put(decals, t(`floor.decal.blood${rng.int(0, 2)}`), ix + jx, iy + jy, flip, 1, 0.8);
      }
    }
    // Ritual circles over connected regions of variant-5 tiles.
    const ritualCenters = this.findRituals(m);
    for (const c of ritualCenters) {
      const s = (c.r * 2 * ISO_RX) / 256;
      put(decals, t('floor.ritual'), (c.x - c.y) * ISO_X, (c.x + c.y) * ISO_Y, s, s * 0.5, 0.95);
    }
    // Flat props and static cast shadows.
    for (const p of m.props) {
      const ix = (p.pos.x - p.pos.y) * ISO_X, iy = (p.pos.x + p.pos.y) * ISO_Y;
      if (p.kind === 'bones') { put(decals, t(`floor.bones.${p.variant % 2}`), ix, iy, Math.cos(p.rot) < 0 ? -1 : 1, 1); continue; }
      const sh = PROP_SHADOW[p.kind] ?? 0.5;
      // Key light comes from the upper left, so static shadows fall toward the lower right.
      put(top, t('fx.shadow'), ix + 14, iy + 6, sh * 1.25, sh * 0.85, 0.7);
    }
    // The outer zone goes underneath everything above.
    const plan = this.outerPlan ?? planOuterZone(m);
    const outer = buildOuterZone(plan, this.bank);
    root.addChildAt(outer.container, 0);
    // Render into chunks covering the floor and the outer ring (map/chunks.ts chamberChunkPlan); skip empty maps.
    if (!floorIsoBounds(m)) { outer.destroy(); root.destroy({ children: true }); return null; }
    // Per-chunk culling of the (thousands of) baked sprites keeps the one-off bake cheap.
    const sprites: { s: Sprite; x0: number; y0: number; x1: number; y1: number }[] = [];
    const collect = (c: Container): void => {
      for (const ch of c.children) {
        if (ch instanceof Sprite) {
          const w = ch.texture.width * Math.abs(ch.scale.x), h = ch.texture.height * Math.abs(ch.scale.y);
          const ax = ch.scale.x < 0 ? 1 - ch.anchor.x : ch.anchor.x;
          sprites.push({ s: ch, x0: ch.position.x - ax * w, y0: ch.position.y - ch.anchor.y * h, x1: ch.position.x + (1 - ax) * w, y1: ch.position.y + (1 - ch.anchor.y) * h });
        } else collect(ch as Container);
      }
    };
    collect(root);
    return { root, outer, sprites, plan, ritualCenters };
  }

  private destroyFloorRoot(fr: FloorRoot): void {
    fr.root.removeChild(fr.outer.container);
    fr.outer.destroy();
    fr.root.destroy({ children: true });
  }

  /**
   * Bake a chamber floor into a new LRU entry: the chunk plan is known before anything is created, so the LRU first
   * drops the least recently used bakes that would break LRU_MAX or the chamber budget (SPEC §6.10).
   */
  private bakeFloor(m: MapData, renderer: Renderer, res: number, key: string): Baked | null {
    const fr = this.buildFloorRoot(m);
    if (!fr) return null;
    const cells = chamberChunkPlan(m, fr.plan, res);
    const chamber = mapDungeonInfo(m) !== undefined;
    const baked: Baked = { key, bytes: 0, countsDrop: chamber, root: new Container(), chunks: [], ritualCenters: fr.ritualCenters, chunkStats: { full: 0, far: 0 }, capped: false };
    let planned = 0;
    for (const c of cells) {
      if (this.rtBudgetBytes !== null && planned + c.bytes > this.rtBudgetBytes) { baked.capped = true; continue; }
      planned += c.bytes;
    }
    this.lru.reserve(planned, chamber);
    for (const c of cells) {
      const { cx, cy } = c;
      if (this.rtBudgetBytes !== null && baked.bytes + c.bytes > this.rtBudgetBytes) continue;
      baked.bytes += c.bytes;
      for (const e of fr.sprites) e.s.visible = e.x0 < cx + CHUNK && e.x1 > cx && e.y0 < cy + CHUNK && e.y1 > cy;
      const rt = RenderTexture.create({ width: CHUNK, height: CHUNK, resolution: c.res });
      renderer.render({ container: fr.root, target: rt, clear: true, clearColor: [0, 0, 0, 0], transform: new Matrix(1, 0, 0, 1, -cx, -cy) });
      const sprite = new Sprite(rt);
      sprite.position.set(cx, cy);
      baked.root.addChild(sprite);
      baked.chunks.push({ sprite, rt, x0: cx, y0: cy });
      if (c.full) baked.chunkStats.full++; else baked.chunkStats.far++;
    }
    this.destroyFloorRoot(fr);
    this.lru.add(baked);
    this.floor.addChild(baked.root);
    return baked;
  }

  /** Show one baked floor (or none): every other resident bake stays hidden in its container. */
  private showBaked(b: Baked | null): void {
    this.live = b;
    for (const e of this.lru.entries) e.root.visible = e === b;
  }

  private destroyBaked(b: Baked): void {
    for (const c of b.chunks) { c.sprite.destroy(); c.rt.destroy(true); }
    b.chunks = [];
    b.root.parent?.removeChild(b.root);
    b.root.destroy();
    if (this.live === b) this.live = null;
  }

  /**
   * M2 bake probe (render/probe/bakeProbe.ts, SPEC §9): `n` single-chunk renders of this map's floor at `res`,
   * each one 512-point RenderTexture created, rendered (per-chunk culling as in bake) and destroyed at once,
   * cycling over the chunks a bake would create (near ones first). Returns the wall time of building the floor
   * composition (tiles, decals, outer zone; once) and of each render in ms (`finish` runs inside the timing, e.g.
   * gl.finish). Leaves this view untouched.
   */
  probeChunkRenders(m: MapData, renderer: Renderer, res: number, n: number, finish: () => void = () => {}): { buildMs: number; renders: number[] } {
    const tb = this.now();
    const fr = this.buildFloorRoot(m);
    const buildMs = this.now() - tb;
    if (!fr) return { buildMs, renders: [] };
    const cells = chamberChunkPlan(m, fr.plan, res);
    cells.sort((a, b) => Number(b.full) - Number(a.full));
    const out: number[] = [];
    for (let i = 0; i < n && cells.length > 0; i++) {
      const { cx, cy } = cells[i % cells.length];
      const t0 = this.now();
      for (const e of fr.sprites) e.s.visible = e.x0 < cx + CHUNK && e.x1 > cx && e.y0 < cy + CHUNK && e.y1 > cy;
      const rt = RenderTexture.create({ width: CHUNK, height: CHUNK, resolution: res });
      renderer.render({ container: fr.root, target: rt, clear: true, clearColor: [0, 0, 0, 0], transform: new Matrix(1, 0, 0, 1, -cx, -cy) });
      finish();
      rt.destroy(true);
      out.push(this.now() - t0);
    }
    this.destroyFloorRoot(fr);
    return { buildMs, renders: out };
  }

  private findRituals(m: MapData): { x: number; y: number; r: number }[] {
    const seen = new Uint8Array(m.width * m.height);
    const out: { x: number; y: number; r: number }[] = [];
    for (let i = 0; i < seen.length; i++) {
      if (seen[i] || m.floor[i] !== 5) continue;
      const stack = [i];
      seen[i] = 1;
      let n = 0, sx = 0, sy = 0;
      while (stack.length) {
        const k = stack.pop() as number;
        const x = k % m.width, y = (k / m.width) | 0;
        n++; sx += x + 0.5; sy += y + 0.5;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= m.width || ny >= m.height) continue;
          const j = ny * m.width + nx;
          if (!seen[j] && m.floor[j] === 5) { seen[j] = 1; stack.push(j); }
        }
      }
      if (n >= 4) out.push({ x: sx / n, y: sy / n, r: Math.sqrt(n / Math.PI) + 0.35 });
    }
    return out;
  }

  // ───────────────────────── walls ─────────────────────────
  private buildWalls(m: MapData): void {
    // Edge walls only, full at the back and short on the camera side, from the static wall layout (map/walls.ts).
    const oss = m.theme === 'ossuary';
    for (const wt of planWalls(m, mapDungeonInfo(m)?.rooms ?? [])) {
      const { x, y, full } = wt;
      const tex = this.bank.tex(`wall.${oss ? 'oss.' : ''}${full ? `full.${wt.hash % 3}` : `short.${wt.hash % 2}`}`);
      const s = new Sprite(tex);
      s.anchor.copyFrom(tex.defaultAnchor ?? { x: 0.5, y: 0.5 });
      const ix = (x - y) * ISO_X, iy = (x + y + 1) * ISO_Y;
      s.position.set(ix, iy);
      s.zIndex = x + y + 1;
      const w: Wall = { sprite: s, ix, iy, depth: x + y + 1, full, alpha: 1, roomId: wt.roomId };
      this.walls.push(w);
      // Floor view: the block waits for activateView (only what the camera meets enters the sorted layer).
      if (!this.floorLevel) { this.sorted.addChild(s); this.activeWalls.push(w); }
    }
  }

  // ───────────────────────── props ─────────────────────────
  private buildProps(m: MapData): void {
    const flameTex = [this.bank.tex('fx.flame0'), this.bank.tex('fx.flame1')];
    const glowTex = this.bank.tex('fx.glow');
    for (let mapIndex = 0; mapIndex < m.props.length; mapIndex++) {
      const def = m.props[mapIndex];
      if (def.kind === 'bones') continue;
      const ix = (def.pos.x - def.pos.y) * ISO_X, iy = (def.pos.x + def.pos.y) * ISO_Y;
      const key = this.propKey(def);
      const tex = this.bank.tex(key);
      const s = new Sprite(tex);
      s.anchor.copyFrom(tex.defaultAnchor ?? { x: 0.5, y: 1 });
      s.position.set(ix, iy);
      const mirror = def.kind === 'sarcophagus' ? Math.abs(Math.sin(def.rot)) > Math.abs(Math.cos(def.rot)) : (def.kind === 'gravestone' || def.kind === 'statue') && Math.cos(def.rot) < 0;
      s.scale.set(mirror ? -1 : 1, 1);
      s.zIndex = def.pos.x + def.pos.y + (def.kind === 'sarcophagus' ? 0.3 : 0);
      const roomId = roomIdAt(m, Math.floor(def.pos.x), Math.floor(def.pos.y));
      if (!this.floorLevel) this.sorted.addChild(s);
      const prop: Prop = { def, sprite: s, ix, iy, flames: [], glow: null, phase: (def.id * 2.39) % 6.28, emberT: 0, roomId, active: !this.floorLevel, mapIndex };
      const anchors = def.kind === 'brazier' ? [BRAZIER_FLAME, BRAZIER_FLAME, BRAZIER_FLAME] : def.kind === 'candles' ? CANDLE_FLAMES[def.variant % 2] : [];
      anchors.forEach((a, i) => {
        const f = new Sprite(flameTex[i % 2]);
        f.anchor.copyFrom(f.texture.defaultAnchor ?? { x: 0.5, y: 0.9 });
        f.blendMode = 'add';
        const dx = def.kind === 'brazier' ? (i - 1) * 3.2 : a.x;
        f.position.set(ix + dx, iy + a.y + (def.kind === 'brazier' ? Math.abs(i - 1) * 1.5 : 0));
        this.emissive.addChild(f);
        prop.flames.push({ sprite: f, base: def.kind === 'brazier' ? (i === 1 ? 1.15 : 0.8) : 0.32, phase: i * 1.9 + prop.phase });
      });
      if (anchors.length) {
        const g = new Sprite(glowTex);
        g.anchor.set(0.5);
        g.blendMode = 'add';
        g.tint = def.kind === 'brazier' ? 0xff7a2a : 0xffa050;
        g.position.set(ix, iy + (def.kind === 'brazier' ? BRAZIER_FLAME.y - 4 : -8));
        const gs = def.kind === 'brazier' ? 1.5 : 0.7;
        g.scale.set(gs, gs * 0.85);
        this.emissive.addChild(g);
        prop.glow = g;
      }
      this.props.push(prop);
    }
  }

  private propKey(p: PropDef): string {
    switch (p.kind) {
      case 'pillar': return `prop.pillar.${p.variant % 2}`;
      case 'brazier': return 'prop.brazier';
      case 'gravestone': return `prop.gravestone.${p.variant % 3}`;
      case 'rubble': return `prop.rubble.${p.variant % 2}`;
      case 'candles': return `prop.candles.${p.variant % 2}`;
      case 'sarcophagus': return 'prop.sarcophagus';
      case 'statue': return 'prop.statue';
      case 'banner': return `prop.banner.${p.variant % 2}`;
      case 'bonepile': return `prop.bonepile.${p.variant % 2}`;
      case 'coffins': return 'prop.coffins';
      case 'niche': return 'prop.niche';
      case 'altar': return 'prop.altar';
      default: return 'prop.rubble.0';
    }
  }

  // ───────────────────────── per frame ─────────────────────────
  /**
   * @param view visible iso-plane rectangle (with margin)
   * @param player player world position (null if none) for wall fading
   */
  update(dt: number, time: number, view: ViewRect, player: { x: number; y: number } | null, lights: LightBuffer, emit: Emitters | null): void {
    if (this.live) for (const c of this.live.chunks) c.sprite.visible = c.x0 < view.x1 && c.x0 + CHUNK > view.x0 && c.y0 < view.y1 && c.y0 + CHUNK > view.y0;
    if (this.sparse) for (const c of this.sparse.chunks.values()) c.sprite.visible = c.x0 < view.x1 && c.x0 + CHUNK > view.x0 && c.y0 < view.y1 && c.y0 + CHUNK > view.y0;
    if (this.floorLevel && needsActivation(this.floorAct, view)) this.activateView(view);
    const pix = player ? (player.x - player.y) * ISO_X : 0, piy = player ? (player.x + player.y) * ISO_Y : 0;
    const pd = player ? player.x + player.y : -Infinity;
    const k = Math.min(1, dt * 9);
    for (const w of this.activeWalls) {
      const vis = boxMeets(w.ix, w.iy, WALL_BOX, view);
      w.sprite.visible = vis;
      if (!vis) continue;
      let target = 1;
      if (w.full && player && w.depth > pd + 0.2) {
        const overlapX = Math.abs(w.ix - pix) < 44;
        const overlapY = piy - 70 < w.iy + 16 && piy > w.iy - 16 - WALL_FULL * 32;
        if (overlapX && overlapY) target = 0.28;
      }
      w.alpha += (target - w.alpha) * k;
      w.sprite.alpha = w.alpha;
    }
    for (const p of this.props) {
      const vis = p.active && boxMeets(p.ix, p.iy, PROP_BOX, view);
      if (p.sprite) p.sprite.visible = vis;
      if (p.def.kind === 'banner' && p.sprite) p.sprite.skew.x = Math.sin(time * 0.9 + p.phase) * 0.035;
      if (p.def.kind === 'pillar' || p.def.kind === 'statue') {
        if (p.sprite && player && p.def.pos.x + p.def.pos.y > pd + 0.3 && Math.abs(p.ix - pix) < PROP_FADE_HALF_WIDTH && piy < p.iy + 6 && piy > p.iy - 90) p.sprite.alpha += (0.35 - p.sprite.alpha) * k;
        else if (p.sprite) p.sprite.alpha += (1 - p.sprite.alpha) * k;
      }
      const brazier = p.def.kind === 'brazier';
      const ov = brazier ? this.brazierOverrides.get(p.mapIndex) : undefined;
      const level = ov ? ov.level : 1, flare = ov ? ov.flare : 0;
      const fk = flameScale(level, flare);
      for (const f of p.flames) {
        f.sprite.visible = vis && fk > 0.02;
        if (!f.sprite.visible) continue;
        const n = Math.sin(time * 11 + f.phase) * 0.5 + Math.sin(time * 23.7 + f.phase * 2.3) * 0.3 + Math.sin(time * 5.1 + f.phase) * 0.2;
        f.sprite.scale.set(f.base * (0.85 + n * 0.08) * (0.6 + 0.4 * fk), f.base * (1 + n * 0.22) * fk);
        f.sprite.rotation = Math.sin(time * 3.1 + f.phase) * 0.08;
        f.sprite.alpha = (0.85 + n * 0.12) * Math.min(1, 0.35 + fk);
      }
      if (p.glow) {
        p.glow.visible = vis;
        p.glow.alpha = (brazier ? 0.42 * this.brazierDim : 0.28) * (0.9 + 0.1 * Math.sin(time * 9 + p.phase)) * (ov ? Math.min(1.6, 0.15 + 0.85 * level + 0.6 * flare) : 1);
      }
      if (vis && emit && brazier && level > 0.12) {
        p.emberT -= dt * (ov ? 0.4 + 0.6 * level : 1);
        if (p.emberT <= 0) { p.emberT = 0.12 + emit.rng.next() * 0.2; emit.embers(p.def.pos.x, p.def.pos.y, 1.05, 1, 0.15, 0xff8a3a, 1.8); }
      }
    }
    if (emit) {
      for (const sm of this.smoulders) {
        const ix = (sm.x - sm.y) * ISO_X, iy = (sm.x + sm.y) * ISO_Y;
        if (ix + 80 < view.x0 || ix - 80 > view.x1 || iy + 40 < view.y0 || iy - 160 > view.y1) continue;
        sm.t -= dt;
        if (sm.t <= 0) { sm.t = 0.18 + emit.rng.next() * 0.3; emit.embers(sm.x + emit.rng.range(-0.5, 0.5), sm.y + emit.rng.range(-0.3, 0.3), 0.3, 1, 0.2, 0xff7a30, 1.6); }
      }
    }
    for (const l of this.lights) {
      const d = l.def;
      const mx = Math.max(300, d.radius * ISO_RX), my = Math.max(200, d.radius * ISO_RX * 0.62);
      if (l.ix + mx < view.x0 || l.ix - mx > view.x1 || l.iy + my < view.y0 || l.iy - my > view.y1) continue;
      const fl = d.flicker ? 0.86 + 0.08 * Math.sin(time * 9.3 + l.phase) + 0.05 * Math.sin(time * 23.1 + l.phase * 1.7) + 0.03 * Math.sin(time * 41 + l.phase * 3) : 1;
      let k = 1, rk = 1;
      if (l.brazier >= 0) {
        const ov = this.brazierOverrides.get(l.brazier);
        k = this.brazierDim * (ov ? brazierLightScale(ov.level, ov.flare) : 1);
        if (ov) rk = 0.55 + 0.45 * Math.min(1, ov.level) + 0.25 * ov.flare;
      }
      lights.push(l.ix, l.iy, d.radius * rk * (d.flicker ? 0.97 + 0.03 * fl : 1), d.color, d.intensity * fl * k);
    }
    for (const c of this.ritualCenters) lights.push((c.x - c.y) * ISO_X, (c.x + c.y) * ISO_Y, c.r * 1.3, 0xb02020, 0.22 + 0.06 * Math.sin(time * 1.3));
  }

  /** Iso-plane rectangle of the camera view, expanded by a margin in points. */
  static viewRect(cam: Camera, margin: number, out: ViewRect): ViewRect {
    out.x0 = -cam.offsetX / cam.zoom - margin;
    out.y0 = -cam.offsetY / cam.zoom - margin;
    out.x1 = (cam.viewW - cam.offsetX) / cam.zoom + margin;
    out.y1 = (cam.viewH - cam.offsetY) / cam.zoom + margin;
    return out;
  }

  /** Walls, props and lights (rebuilt on every bake; cheap). */
  private clearLevel(): void {
    this.floorAct = null;
    for (const w of this.walls) w.sprite.destroy();
    for (const p of this.props) { p.sprite?.destroy(); for (const f of p.flames) f.sprite.destroy(); p.glow?.destroy(); }
    this.walls = [];
    this.activeWalls = [];
    this.props = [];
    this.lights = [];
    this.smoulders = [];
    this.brazierOverrides.clear();
    this.brazierDim = 1;
  }

  /**
   * Inc 3: override how the brazier `map.props[mapIndex]` burns this frame (null = back to normal). The Renderer calls
   * it for the Vigil arena's rim braziers (render/dungeon/vigil.ts); the objects are reused (no per-frame allocation).
   */
  setBrazierOverride(mapIndex: number, level: number | null, flare = 0): void {
    if (level === null) { this.brazierOverrides.delete(mapIndex); return; }
    let o = this.brazierOverrides.get(mapIndex);
    if (!o) { o = { level, flare }; this.brazierOverrides.set(mapIndex, o); }
    o.level = level;
    o.flare = flare;
  }

  /** The current override of a brazier (tests, diagnostics). */
  brazierOverride(mapIndex: number): Readonly<BrazierOverride> | null { return this.brazierOverrides.get(mapIndex) ?? null; }

  /** Brazier light entries of the level (tests): each light's `map.props` index of its brazier, or -1. */
  get lightBraziers(): readonly number[] { return this.lights.map((l) => l.brazier); }

  private clearFloor(): void {
    this.lru.clear();
    this.live = null;
  }

  clear(): void {
    this.clearLevel();
    this.clearFloor();
    this.destroySparse();
    this.floorLevel = false;
  }

  // ───────────────────────── floor view (sparse floor, SPEC §6.10) ─────────────────────────
  /**
   * Bake a floor-view map: build the whole floor's composition once (sprites bucketed per sparse chunk), then render the
   * entry set — the chunks of `roomId`, those the camera `view` shows and its door neighbours' (wantedChunks, ≤ 16) —
   * behind the floor fade. Returns the entry bake's wall time (ms). A context-loss rebake of the same floor keeps the
   * composition and re-renders the entry set only.
   */
  bakeSparse(map: MapData, renderer: Renderer, res: number, roomId: number, hero: { x: number; y: number } | null, view: IsoRect | null): number {
    const info = mapDungeonInfo(map);
    if (!info || info.presentation !== 'floor') throw new Error('bakeSparse: not a floor-view map');
    const r = Math.min(res, SPARSE_RES);
    const key = floorBakeKey(map, r);
    const t0 = this.now();
    this.clearLevel();
    this.clearFloor();
    let sf = this.sparse && this.sparse.map === map && this.sparse.res === r ? this.sparse : null;
    if (!sf) {
      this.destroySparse();
      const contentKey = floorBakeKey(map, 0);
      if (!this.outerPlan || this.outerKey !== contentKey) { this.outerPlan = planOuterZone(map); this.outerKey = contentKey; }
      const fr = this.buildFloorRoot(map);
      if (!fr) return 0;
      const plan = sparsePlan(info);
      const buckets = new Map<string, Sprite[]>();
      for (const e of fr.sprites) {
        e.s.visible = false;
        const u0 = Math.floor(e.x0 / CHUNK), u1 = Math.ceil(e.x1 / CHUNK) - 1, v0 = Math.floor(e.y0 / CHUNK), v1 = Math.ceil(e.y1 / CHUNK) - 1;
        for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
          const k = `${u},${v}`;
          if (!plan.chunks.has(k)) continue;
          let b = buckets.get(k);
          if (!b) { b = []; buckets.set(k, b); }
          b.push(e.s);
        }
      }
      const root = new Container();
      this.floor.addChild(root);
      sf = { key, map, plan, fr, buckets, res: r, residency: new SparseResidency(), chunks: new Map(), root, roomId: roomId, wanted: [], rankedAt: null, rankedView: null };
      this.sparse = sf;
    }
    sf.key = key;
    this.floorLevel = true;
    sf.roomId = roomId;
    sf.wanted = wantedChunks(sf.plan, roomId, hero, view);
    sf.rankedAt = hero ? { x: hero.x, y: hero.y } : null;
    sf.rankedView = view ? { ...view } : null;
    sf.residency.touch(sf.wanted);
    let n = 0;
    for (let st = sf.residency.step(sf.wanted); st; st = sf.residency.step(sf.wanted)) { this.bakeSparseChunk(sf, renderer, st.bake, st.evict); n++; }
    this.buildLevel(map, this.outerPlan as OuterPlan);
    if (view) this.activateView(view);
    const ms = this.now() - t0;
    this.lastCached = false;
    this.floorBakes++;
    const st = this.sparseTiming;
    st.entryMs = ms; st.entryChunks = n; st.liveMax = Math.max(st.liveMax, sf.chunks.size);
    return ms;
  }

  /**
   * Floor view, every frame: the hero is in `roomId` at `hero`, the camera shows `view`. Re-ranks the wanted chunks
   * after a room change, RERANK_U of hero movement or RERANK_VIEW_PT of camera travel (the sorted layer follows the view
   * in `update`). On a re-rank, every chunk of the current room that the camera shows and that is not resident (a door
   * crossing that outran the streaming, the trapdoor jump inside its fade) is rendered at once unless `immediate` is
   * false; the room's other chunks and the rest stream through `streamSparse`. These bursts are timed per frame in
   * `burstTiming` (BakeStats.burst). Returns the chunks rendered now.
   */
  focusSparse(renderer: Renderer, roomId: number, hero: { x: number; y: number } | null, view: IsoRect | null, immediate = true): number {
    const sf = this.sparse;
    if (!sf) return 0;
    const moved = !hero || !sf.rankedAt || Math.abs(hero.x - sf.rankedAt.x) + Math.abs(hero.y - sf.rankedAt.y) >= RERANK_U;
    const rv = sf.rankedView;
    const panned = view !== null && (!rv || Math.abs(view.x0 - rv.x0) + Math.abs(view.y0 - rv.y0) + Math.abs(view.x1 - rv.x1) + Math.abs(view.y1 - rv.y1) >= RERANK_VIEW_PT);
    if (roomId !== sf.roomId) sf.roomId = roomId;
    else if (!moved && !panned) return 0;
    sf.wanted = wantedChunks(sf.plan, roomId, hero, view);
    sf.rankedAt = hero ? { x: hero.x, y: hero.y } : null;
    sf.rankedView = view ? { ...view } : null;
    sf.residency.touch(sf.wanted);
    if (!immediate) return 0;
    let n = 0;
    const t0 = this.now();
    for (const k of sf.plan.byRoom.get(roomId) ?? []) {
      if (sf.chunks.has(k)) continue;
      // Only what the camera shows now is urgent; the room's other chunks stream (≤ 1 per frame).
      const c = sf.plan.chunks.get(k);
      if (view && c && (c.x0 >= view.x1 || c.x0 + CHUNK <= view.x0 || c.y0 >= view.y1 || c.y0 + CHUNK <= view.y0)) continue;
      const st = sf.residency.step([k, ...sf.wanted]);
      if (!st) break;
      this.bakeSparseChunk(sf, renderer, st.bake, st.evict);
      n++;
    }
    if (n > 0) {
      const ms = this.now() - t0;
      const b = this.burstTiming;
      b.frames++; b.chunks += n; b.lastChunks = n; b.lastMs = ms;
      b.maxChunks = Math.max(b.maxChunks, n); b.maxMs = Math.max(b.maxMs, ms);
      this.sparseTiming.liveMax = Math.max(this.sparseTiming.liveMax, sf.chunks.size);
    }
    return n;
  }

  /** Floor view: render the next wanted chunk (evicting one unwanted chunk when 16 are live). Returns its ms, or -1. */
  streamSparse(renderer: Renderer): number {
    const sf = this.sparse;
    if (!sf) return -1;
    const st = sf.residency.step(sf.wanted);
    if (!st) return -1;
    const t0 = this.now();
    this.bakeSparseChunk(sf, renderer, st.bake, st.evict);
    const ms = this.now() - t0;
    const t = this.sparseTiming;
    t.streamed++; t.lastMs = ms; t.maxMs = Math.max(t.maxMs, ms); t.liveMax = Math.max(t.liveMax, sf.chunks.size);
    return ms;
  }

  /** Floor view: wanted chunks not resident yet (0 = streaming settled). */
  get sparsePending(): number {
    const sf = this.sparse;
    if (!sf) return 0;
    let n = 0;
    for (const k of sf.wanted) if (!sf.chunks.has(k)) n++;
    return n;
  }

  private bakeSparseChunk(sf: SparseFloor, renderer: Renderer, key: string, evict: string | null): void {
    if (evict !== null) {
      const old = sf.chunks.get(evict);
      if (old) { old.sprite.destroy(); old.rt.destroy(true); sf.chunks.delete(evict); }
      sf.residency.remove(evict);
      sf.residency.evictions++;
    }
    const c = sf.plan.chunks.get(key);
    if (!c) return;
    const bucket = sf.buckets.get(key) ?? [];
    for (const sp of bucket) sp.visible = true;
    const rt = RenderTexture.create({ width: CHUNK, height: CHUNK, resolution: sf.res });
    renderer.render({ container: sf.fr.root, target: rt, clear: true, clearColor: [0, 0, 0, 0], transform: new Matrix(1, 0, 0, 1, -c.x0, -c.y0) });
    for (const sp of bucket) sp.visible = false;
    const sprite = new Sprite(rt);
    sprite.position.set(c.x0, c.y0);
    sf.root.addChild(sprite);
    sf.chunks.set(key, { sprite, rt, x0: c.x0, y0: c.y0 });
    sf.residency.add(key);
  }

  /**
   * Floor view: the wall blocks and props whose sprite box meets `view` (the camera view with its margin) go into the
   * sorted layer, every other one leaves it (sparsePlan.ts "sorted-layer activation"). `update` calls it again once the
   * view drifted ACTIVE_SLACK points out of the rect it was activated for.
   */
  private activateView(view: IsoRect): void {
    this.floorAct = { x0: view.x0, y0: view.y0, x1: view.x1, y1: view.y1 };
    this.activations++;
    this.activeWalls = [];
    for (const w of this.walls) {
      const on = boxMeets(w.ix, w.iy, WALL_BOX, view);
      if (on) this.activeWalls.push(w);
      if (on && w.sprite.parent !== this.sorted) this.sorted.addChild(w.sprite);
      else if (!on && w.sprite.parent === this.sorted) this.sorted.removeChild(w.sprite);
    }
    for (const p of this.props) {
      const on = boxMeets(p.ix, p.iy, PROP_BOX, view);
      p.active = on;
      if (!p.sprite) continue;
      if (on && p.sprite.parent !== this.sorted) this.sorted.addChild(p.sprite);
      else if (!on && p.sprite.parent === this.sorted) this.sorted.removeChild(p.sprite);
    }
  }

  private dropSparseChunks(sf: SparseFloor): void {
    for (const c of sf.chunks.values()) { c.sprite.destroy(); c.rt.destroy(true); }
    sf.chunks.clear();
    sf.residency.clear();
  }

  private destroySparse(): void {
    const sf = this.sparse;
    if (!sf) return;
    this.sparse = null;
    this.dropSparseChunks(sf);
    sf.root.parent?.removeChild(sf.root);
    sf.root.destroy();
    for (const e of sf.fr.sprites) e.s.visible = true;
    this.destroyFloorRoot(sf.fr);
  }
}

/** Chunk geometry lives in map/chunks.ts (pure); re-exported for the probe and older tests. */
export { chunkBytes, isoRectHitsWorldRect } from './chunks';
/** Chunk edge in points (exported for the bake probe's extrapolation). */
export const CHUNK_PT = CHUNK;

/** Index in `map.props` of the brazier an authored light belongs to (within 1.2 u, as the automatic-light rule), else -1. */
function brazierOfLight(map: MapData, pos: { x: number; y: number }): number {
  for (let i = 0; i < map.props.length; i++) {
    const p = map.props[i];
    if (p.kind === 'brazier' && Math.hypot(p.pos.x - pos.x, p.pos.y - pos.y) < 1.2) return i;
  }
  return -1;
}

/** Flame size factor of an overridden brazier (render/dungeon/vigil.ts level / flare). Pure. */
export function flameScale(level: number, flare: number): number {
  const l = level <= 0 ? 0 : level;
  return Math.min(1.6, l + 0.6 * flare);
}

/** Light intensity factor of an overridden brazier: out = 0, a smoulder keeps a glow, a flare overshoots. Pure. */
export function brazierLightScale(level: number, flare: number): number {
  const base = level <= 0.001 ? 0 : 0.12 + 0.88 * Math.min(1, level);
  return base + 0.7 * flare;
}
