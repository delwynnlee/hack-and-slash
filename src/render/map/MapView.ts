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
import { mapDungeonInfo } from '../../sim/dungeon/layout';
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
import { OUTER_NEAR, planOuterZone, type OuterPlan, type OuterRect } from './outerPlan';
import { buildOuterZone } from './outerZone';

const CHUNK = 512;
/**
 * A pillar / statue fades (to 0.35) while the Revenant stands behind it within this many iso points
 * of its centre line: the pillar's half-width (~20) plus the body's (±0.7 u ≈ 22). At 26 a Revenant
 * landing half behind a pillar stayed half hidden (critic round 2, crop-ascA-leap.png).
 */
const PROP_FADE_HALF_WIDTH = 42;
/** Chunks wholly in the far outer zone are baked at this share of the floor resolution. */
const FAR_CHUNK_RES = 0.5;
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
interface Wall { sprite: Sprite; ix: number; iy: number; depth: number; full: boolean; alpha: number }
interface Flame { sprite: Sprite; base: number; phase: number }
interface Prop { def: PropDef; sprite: Sprite | null; ix: number; iy: number; flames: Flame[]; glow: Sprite | null; phase: number; emberT: number }
interface MapLight { def: LightDef; ix: number; iy: number; phase: number }

export interface ViewRect { x0: number; y0: number; x1: number; y1: number }

/** A built floor composition and its chunk grid extent (iso points). */
interface FloorRoot {
  root: Container;
  outer: ReturnType<typeof buildOuterZone>;
  sprites: { s: Sprite; x0: number; y0: number; x1: number; y1: number }[];
  near: OuterRect;
  ring: OuterRect;
  x0: number; y0: number; x1: number; y1: number;
}

const hash = (x: number, y: number): number => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};

export class MapView {
  readonly floor = new Container();
  private chunks: Chunk[] = [];
  private walls: Wall[] = [];
  private props: Prop[] = [];
  private lights: MapLight[] = [];
  /** Content key of the baked floor chunks (reused while a new map draws the same floor). */
  private floorKey = '';
  /** Number of floor bakes performed (diagnostics / tests of the cache). */
  floorBakes = 0;
  ritualCenters: { x: number; y: number; r: number }[] = [];
  /** Outer-zone layout of the baked map (cached with the floor key). */
  private outerPlan: OuterPlan | null = null;
  private outerKey = '';
  private smoulders: { x: number; y: number; t: number }[] = [];
  /** Floor chunks baked at full / reduced resolution (diagnostics). */
  chunkStats = { full: 0, far: 0 };
  /** M2 bake timings (ms, wall clock) of floor bakes: last, worst, and the last ≤ 32 (report v3 "Render"). */
  readonly bakeTiming = { lastMs: 0, maxMs: 0, recent: [] as number[] };
  /**
   * M2 bake-probe hook (render/probe): RenderTexture byte budget of the NEXT floor bake. Chunks that would exceed
   * it are not created and `lastBakeCapped` is set; null = unlimited (the game never sets it).
   */
  rtBudgetBytes: number | null = null;
  lastBakeCapped = false;
  /** Clock for bake timings (injectable). */
  now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  constructor(private readonly bank: TextureBank, private readonly sorted: Container, private readonly emissive: Container) {}

  get spriteCount(): number { return this.walls.length + this.props.length + this.chunks.length; }

  /** Resident floor RenderTexture memory in bytes (device pixels × 4 B per chunk). */
  residentBytes(): number {
    let b = 0;
    for (const c of this.chunks) b += chunkBytes(c.rt.source.resolution);
    return b;
  }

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
    this.floorKey = '';
  }

  /** Inc 2 W0: `floorBakeKey` of the floor on screen ('' before the first bake or after `invalidateFloor`); BakeStats.key. */
  get bakedKey(): string { return this.floorKey; }

  bake(map: MapData, renderer: Renderer, floorResolution: number): void {
    const key = floorBakeKey(map, floorResolution);
    this.clearLevel();
    const contentKey = floorBakeKey(map, 0);
    if (!this.outerPlan || this.outerKey !== contentKey) { this.outerPlan = planOuterZone(map); this.outerKey = contentKey; }
    if (key !== this.floorKey || this.chunks.length === 0) {
      this.clearFloor();
      const t0 = this.now();
      this.bakeFloor(map, renderer, floorResolution);
      const ms = this.now() - t0;
      this.floorKey = key;
      this.floorBakes++;
      const bt = this.bakeTiming;
      bt.lastMs = ms;
      bt.maxMs = Math.max(bt.maxMs, ms);
      bt.recent.push(ms);
      if (bt.recent.length > 32) bt.recent.shift();
    }
    for (const hz of this.outerPlan.hazes) {
      const def: LightDef = { pos: { x: hz.x, y: hz.y }, z: HAZE_LIGHT.z, radius: HAZE_LIGHT.radius, color: HAZE_LIGHT.color, intensity: HAZE_LIGHT.intensity, flicker: false };
      this.lights.push({ def, ix: (hz.x - hz.y) * ISO_X, iy: (hz.x + hz.y) * ISO_Y, phase: 0 });
    }
    for (const sm of this.outerPlan.smoulders) {
      const def: LightDef = { pos: { x: sm.x, y: sm.y }, z: SMOULDER_LIGHT.z, radius: SMOULDER_LIGHT.radius, color: SMOULDER_LIGHT.color, intensity: SMOULDER_LIGHT.intensity, flicker: true };
      this.lights.push({ def, ix: (sm.x - sm.y) * ISO_X, iy: (sm.x + sm.y) * ISO_Y, phase: (sm.x * 1.3 + sm.y) % 6.28 });
      this.smoulders.push({ x: sm.x, y: sm.y, t: 0 });
    }
    this.buildWalls(map);
    this.buildProps(map);
    // An unlit room's own lamps burn low (render/dungeon/unlit.ts, SPEC §6.2).
    for (const l0 of map.lights) {
      const k = lightScaleAt(map, l0.pos.x, l0.pos.y);
      const l = k === 1 ? l0 : { ...l0, intensity: l0.intensity * k };
      this.lights.push({ def: l, ix: (l.pos.x - l.pos.y) * ISO_X, iy: (l.pos.x + l.pos.y) * ISO_Y, phase: hash(Math.round(l.pos.x * 10), Math.round(l.pos.y * 10)) % 1000 / 159 });
    }
    // Props that burn but have no authored light get a small automatic one.
    for (const p of map.props) {
      if (p.kind !== 'brazier' && p.kind !== 'candles' && p.kind !== 'niche' && p.kind !== 'altar') continue;
      if (map.lights.some((l) => Math.hypot(l.pos.x - p.pos.x, l.pos.y - p.pos.y) < 1.2)) continue;
      const def: LightDef = p.kind === 'brazier'
        ? { pos: p.pos, z: 1, radius: 5.5, color: 0xff9040, intensity: 0.95, flicker: true }
        : { pos: p.pos, z: 0.3, radius: 2.6, color: 0xffb060, intensity: 0.6, flicker: true };
      this.lights.push({ def, ix: (p.pos.x - p.pos.y) * ISO_X, iy: (p.pos.x + p.pos.y) * ISO_Y, phase: (p.id * 1.7) % 6.28 });
    }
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
    this.ritualCenters = this.findRituals(m);
    for (const c of this.ritualCenters) {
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
    // Render into chunks covering the floor and the outer ring; skip chunks that show nothing.
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
      if (m.floor[y * m.width + x] === 0) continue;
      const ix = (x - y) * ISO_X, iy = (x + y + 1) * ISO_Y;
      minX = Math.min(minX, ix - 40); maxX = Math.max(maxX, ix + 40);
      minY = Math.min(minY, iy - 24); maxY = Math.max(maxY, iy + 70);
    }
    if (!Number.isFinite(minX)) { outer.destroy(); root.destroy({ children: true }); return null; }
    minX = Math.min(minX, outer.bounds.x0); minY = Math.min(minY, outer.bounds.y0);
    maxX = Math.max(maxX, outer.bounds.x1); maxY = Math.max(maxY, outer.bounds.y1);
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
    const near = expandRect(plan.rect, OUTER_NEAR);
    const ring = expandRect(plan.rect, plan.ring + 0.75);
    return { root, outer, sprites, near, ring, x0: Math.floor(minX / CHUNK) * CHUNK, y0: Math.floor(minY / CHUNK) * CHUNK, x1: maxX, y1: maxY };
  }

  private destroyFloorRoot(fr: FloorRoot): void {
    fr.root.removeChild(fr.outer.container);
    fr.outer.destroy();
    fr.root.destroy({ children: true });
  }

  private bakeFloor(m: MapData, renderer: Renderer, res: number): void {
    const fr = this.buildFloorRoot(m);
    if (!fr) return;
    const { root, sprites, near, ring } = fr;
    this.chunkStats = { full: 0, far: 0 };
    this.lastBakeCapped = false;
    let bytes = 0;
    for (let cy = fr.y0; cy < fr.y1; cy += CHUNK) {
      for (let cx = fr.x0; cx < fr.x1; cx += CHUNK) {
        if (!isoRectHitsWorldRect(cx, cy, cx + CHUNK, cy + CHUNK, ring)) continue;
        const full = isoRectHitsWorldRect(cx, cy, cx + CHUNK, cy + CHUNK, near);
        const chunkRes = full ? res : Math.max(0.5, res * FAR_CHUNK_RES);
        const cost = chunkBytes(chunkRes);
        if (this.rtBudgetBytes !== null && bytes + cost > this.rtBudgetBytes) { this.lastBakeCapped = true; continue; }
        bytes += cost;
        for (const e of sprites) e.s.visible = e.x0 < cx + CHUNK && e.x1 > cx && e.y0 < cy + CHUNK && e.y1 > cy;
        const rt = RenderTexture.create({ width: CHUNK, height: CHUNK, resolution: chunkRes });
        renderer.render({ container: root, target: rt, clear: true, clearColor: [0, 0, 0, 0], transform: new Matrix(1, 0, 0, 1, -cx, -cy) });
        const sprite = new Sprite(rt);
        sprite.position.set(cx, cy);
        this.floor.addChild(sprite);
        this.chunks.push({ sprite, rt, x0: cx, y0: cy });
        if (full) this.chunkStats.full++; else this.chunkStats.far++;
      }
    }
    this.destroyFloorRoot(fr);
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
    const cells: { cx: number; cy: number; full: boolean }[] = [];
    for (let cy = fr.y0; cy < fr.y1; cy += CHUNK) {
      for (let cx = fr.x0; cx < fr.x1; cx += CHUNK) {
        if (!isoRectHitsWorldRect(cx, cy, cx + CHUNK, cy + CHUNK, fr.ring)) continue;
        cells.push({ cx, cy, full: isoRectHitsWorldRect(cx, cy, cx + CHUNK, cy + CHUNK, fr.near) });
      }
    }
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
      this.sorted.addChild(s);
      this.walls.push({ sprite: s, ix, iy, depth: x + y + 1, full, alpha: 1 });
    }
  }

  // ───────────────────────── props ─────────────────────────
  private buildProps(m: MapData): void {
    const flameTex = [this.bank.tex('fx.flame0'), this.bank.tex('fx.flame1')];
    const glowTex = this.bank.tex('fx.glow');
    for (const def of m.props) {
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
      this.sorted.addChild(s);
      const prop: Prop = { def, sprite: s, ix, iy, flames: [], glow: null, phase: (def.id * 2.39) % 6.28, emberT: 0 };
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
    for (const c of this.chunks) c.sprite.visible = c.x0 < view.x1 && c.x0 + CHUNK > view.x0 && c.y0 < view.y1 && c.y0 + CHUNK > view.y0;
    const pix = player ? (player.x - player.y) * ISO_X : 0, piy = player ? (player.x + player.y) * ISO_Y : 0;
    const pd = player ? player.x + player.y : -Infinity;
    const k = Math.min(1, dt * 9);
    for (const w of this.walls) {
      const vis = w.ix + 34 > view.x0 && w.ix - 34 < view.x1 && w.iy + 20 > view.y0 && w.iy - 20 - WALL_FULL * 32 < view.y1;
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
      const vis = p.ix + 60 > view.x0 && p.ix - 60 < view.x1 && p.iy + 30 > view.y0 && p.iy - 120 < view.y1;
      if (p.sprite) p.sprite.visible = vis;
      if (p.def.kind === 'banner' && p.sprite) p.sprite.skew.x = Math.sin(time * 0.9 + p.phase) * 0.035;
      if (p.def.kind === 'pillar' || p.def.kind === 'statue') {
        if (p.sprite && player && p.def.pos.x + p.def.pos.y > pd + 0.3 && Math.abs(p.ix - pix) < PROP_FADE_HALF_WIDTH && piy < p.iy + 6 && piy > p.iy - 90) p.sprite.alpha += (0.35 - p.sprite.alpha) * k;
        else if (p.sprite) p.sprite.alpha += (1 - p.sprite.alpha) * k;
      }
      for (const f of p.flames) {
        f.sprite.visible = vis;
        if (!vis) continue;
        const n = Math.sin(time * 11 + f.phase) * 0.5 + Math.sin(time * 23.7 + f.phase * 2.3) * 0.3 + Math.sin(time * 5.1 + f.phase) * 0.2;
        f.sprite.scale.set(f.base * (0.85 + n * 0.08), f.base * (1 + n * 0.22));
        f.sprite.rotation = Math.sin(time * 3.1 + f.phase) * 0.08;
        f.sprite.alpha = 0.85 + n * 0.12;
      }
      if (p.glow) {
        p.glow.visible = vis;
        p.glow.alpha = (p.def.kind === 'brazier' ? 0.42 : 0.28) * (0.9 + 0.1 * Math.sin(time * 9 + p.phase));
      }
      if (vis && emit && p.def.kind === 'brazier') {
        p.emberT -= dt;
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
      lights.push(l.ix, l.iy, d.radius * (d.flicker ? 0.97 + 0.03 * fl : 1), d.color, d.intensity * fl);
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
    for (const w of this.walls) w.sprite.destroy();
    for (const p of this.props) { p.sprite?.destroy(); for (const f of p.flames) f.sprite.destroy(); p.glow?.destroy(); }
    this.walls = [];
    this.props = [];
    this.lights = [];
    this.smoulders = [];
  }

  private clearFloor(): void {
    for (const c of this.chunks) { c.sprite.destroy(); c.rt.destroy(true); }
    this.chunks = [];
    this.ritualCenters = [];
    this.floorKey = '';
  }

  clear(): void {
    this.clearLevel();
    this.clearFloor();
  }
}

/** Device bytes of one 512-point chunk RenderTexture at a resolution (RGBA8). */
export function chunkBytes(res: number): number {
  const px = Math.ceil(CHUNK * res);
  return px * px * 4;
}

/** Chunk edge in points (exported for the bake probe's extrapolation). */
export const CHUNK_PT = CHUNK;

function expandRect(r: OuterRect, k: number): OuterRect {
  return { x0: r.x0 - k, y0: r.y0 - k, x1: r.x1 + k, y1: r.y1 + k };
}

/**
 * Whether the iso-plane rectangle [u0, u1] × [v0, v1] overlaps the iso image (a rhombus) of the world
 * rectangle r. Separating-axis test on the two shapes' edge normals.
 */
export function isoRectHitsWorldRect(u0: number, v0: number, u1: number, v1: number, r: OuterRect): boolean {
  const P = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].map(([x, y]) => [(x - y) * ISO_X, (x + y) * ISO_Y]);
  const Q = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  // Axes: iso u, iso v, and the normals of the rhombus edges (world x and world y directions).
  const axes = [[1, 0], [0, 1], [ISO_Y, ISO_X], [-ISO_Y, ISO_X]];
  for (const [ax, ay] of axes) {
    let pmin = Infinity, pmax = -Infinity, qmin = Infinity, qmax = -Infinity;
    for (const [x, y] of P) { const d = x * ax + y * ay; pmin = Math.min(pmin, d); pmax = Math.max(pmax, d); }
    for (const [x, y] of Q) { const d = x * ax + y * ay; qmin = Math.min(qmin, d); qmax = Math.max(qmax, d); }
    if (pmax < qmin || qmax < pmin) return false;
  }
  return true;
}
