import { EventBus } from '../core/events';
import { Rng } from '../core/rng';
import type { Vec2 } from '../core/math';
import type {
  DirectorState, Entity, EntityId, EntityKind, FxEvent, GameEvents, MapData, Team, Telegraph, VisualState, WorldLike,
} from './types';

export const HITSTOP_MAX_MS = 120;
const CELL = 2; // spatial hash cell size (units)

/** Fill in every required Entity field with safe defaults. */
export function makeEntity(world: WorldLike, init: Partial<Entity> & { kind: EntityKind; team: Team; pos: Vec2 }): Entity {
  const vis: VisualState = {
    rig: 'none', anim: 'idle', animStart: world.time, animDur: 1, hitFlash: 0, tint: null, scale: 1, elite: false, equipment: {},
    ...(init.vis ?? {}),
  };
  return {
    id: world.nextEntityId(),
    name: '',
    prevPos: { x: init.pos.x, y: init.pos.y },
    vel: { x: 0, y: 0 },
    push: { x: 0, y: 0 },
    z: 0,
    facing: 0,
    radius: 0.4,
    mass: 1,
    solid: true,
    alive: true,
    removeAt: Infinity,
    remove: false,
    invulnerableUntil: 0,
    statuses: [],
    action: null,
    xp: 0,
    data: {},
    ...init,
    pos: { x: init.pos.x, y: init.pos.y },
    vis,
  };
}

export function emptyMap(width = 16, height = 16): MapData {
  return {
    width, height,
    solid: new Uint8Array(width * height),
    floor: new Uint8Array(width * height).fill(1),
    props: [], lights: [], theme: 'ashen_crypt', ambientColor: 0x1a1620,
    playerSpawn: { x: width / 2, y: height / 2 }, enemySpawns: [],
  };
}

/** Simulation container. Owns entities, map, events and the presentation queue. Pure logic: no DOM. */
export class World implements WorldLike {
  time = 0;
  rng: Rng;
  entities: Entity[] = [];
  private byId = new Map<EntityId, Entity>();
  map: MapData;
  telegraphs: Telegraph[] = [];
  events = new EventBus<GameEvents>(8);
  playerId: EntityId = -1;
  /** Seconds of global hit-stop remaining; the game loop pauses sim stepping while > 0. */
  hitstop = 0;
  /** Pending camera shake request (max of requests this frame). */
  shake = { intensity: 0, duration: 0 };
  director: DirectorState = {
    mode: 'lab', phase: 'intro', wave: 0, totalWaves: 10, countdown: 3, enemiesAlive: 0, enemiesRemainingInWave: 0, elapsed: 0, dummyDps: 0,
  };
  private fx: FxEvent[] = [];
  private idCounter = 1;
  private telegraphCounter = 1;
  private grid = new Map<number, Entity[]>();

  constructor(map: MapData, seed: number | string = 1) {
    this.map = map;
    this.rng = new Rng(seed);
  }

  nextEntityId(): EntityId { return this.idCounter++; }

  spawn(e: Entity): Entity {
    this.entities.push(e);
    this.byId.set(e.id, e);
    if (e.kind === 'player') this.playerId = e.id;
    this.insertGrid(e);
    return e;
  }
  get(id: EntityId | null | undefined): Entity | undefined { return id == null ? undefined : this.byId.get(id); }
  player(): Entity | undefined { return this.byId.get(this.playerId); }

  emitFx(fx: FxEvent): void { if (this.fx.length < 2000) this.fx.push(fx); }
  /** Presentation layers call this once per rendered frame. */
  drainFx(): FxEvent[] { const out = this.fx; this.fx = []; return out; }

  addTelegraph(t: Omit<Telegraph, 'id' | 'start'>): Telegraph {
    const tg: Telegraph = { ...t, id: this.telegraphCounter++, start: this.time };
    this.telegraphs.push(tg);
    return tg;
  }
  removeTelegraph(id: number): void { const i = this.telegraphs.findIndex((t) => t.id === id); if (i >= 0) this.telegraphs.splice(i, 1); }

  requestHitstop(ms: number): void { this.hitstop = Math.max(this.hitstop, Math.min(ms, HITSTOP_MAX_MS) / 1000); }
  requestShake(intensity: number, duration: number): void {
    this.shake.intensity = Math.max(this.shake.intensity, Math.min(1, intensity));
    this.shake.duration = Math.max(this.shake.duration, duration);
    this.emitFx({ type: 'shake', intensity: Math.min(1, intensity), duration });
  }

  isSolidAt(x: number, y: number): boolean {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.map.width || ty >= this.map.height) return true;
    return this.map.solid[ty * this.map.width + tx] === 1;
  }

  // ── spatial hash ──
  private key(cx: number, cy: number): number { return (cx + 512) * 4096 + (cy + 512); }
  private insertGrid(e: Entity): void {
    const k = this.key(Math.floor(e.pos.x / CELL), Math.floor(e.pos.y / CELL));
    let list = this.grid.get(k);
    if (!list) { list = []; this.grid.set(k, list); }
    list.push(e);
  }
  rebuildSpatial(): void {
    this.grid.clear();
    for (const e of this.entities) if (e.alive && !e.remove) this.insertGrid(e);
  }
  queryRadius(pos: Vec2, r: number, hostileTo?: Team): Entity[] {
    const out: Entity[] = [];
    const reach = r + 1.5; // max entity radius margin
    const x0 = Math.floor((pos.x - reach) / CELL), x1 = Math.floor((pos.x + reach) / CELL);
    const y0 = Math.floor((pos.y - reach) / CELL), y1 = Math.floor((pos.y + reach) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const list = this.grid.get(this.key(cx, cy));
      if (!list) continue;
      for (const e of list) {
        if (!e.alive || e.remove || e.kind === 'projectile' || e.kind === 'prop') continue;
        if (hostileTo && !isHostile(hostileTo, e.team)) continue;
        const rr = r + e.radius;
        const dx = e.pos.x - pos.x, dy = e.pos.y - pos.y;
        if (dx * dx + dy * dy <= rr * rr) out.push(e);
      }
    }
    return out;
  }

  /** Remove flagged entities and expired telegraphs. Called at the end of each sim step. */
  cleanup(): void {
    if (this.entities.some((e) => e.remove || (!e.alive && this.time >= e.removeAt))) {
      this.entities = this.entities.filter((e) => {
        const dead = e.remove || (!e.alive && this.time >= e.removeAt);
        if (dead) this.byId.delete(e.id);
        return !dead;
      });
    }
    this.telegraphs = this.telegraphs.filter((t) => {
      if (this.time > t.start + t.duration + 0.2) return false;
      const owner = this.byId.get(t.ownerId);
      if (!owner || !owner.alive) return false;
      if (t.followOwner) { t.pos.x = owner.pos.x; t.pos.y = owner.pos.y; }
      return true;
    });
  }
}

export function isHostile(a: Team, b: Team): boolean {
  return (a === 'player' && b === 'enemy') || (a === 'enemy' && b === 'player');
}
