/**
 * Preview-only fake simulation: a real World (world.ts) whose entities are driven by small scripts
 * instead of the unfinished sim modules. Steps at the fixed 60 Hz rate so interpolation matches the game.
 */
import type { AnimName, Entity, EntityKind, FxEvent, MapData, Team, VisualState } from '../../sim/types';
import { makeEntity, World } from '../../sim/world';

export const STEP = 1 / 60;

export type Script = (w: World, dt: number) => void;

export class PreviewSim {
  readonly world: World;
  private scripts: Script[] = [];
  private acc = 0;

  constructor(map: MapData) {
    this.world = new World(map, 7);
  }

  add(script: Script): void { this.scripts.push(script); }

  spawn(kind: EntityKind, team: Team, x: number, y: number, vis: Partial<VisualState>, extra: Partial<Entity> = {}): Entity {
    const e = makeEntity(this.world, { kind, team, pos: { x, y }, vis: vis as VisualState, ...extra });
    return this.world.spawn(e);
  }

  /** Advance real time; returns the interpolation alpha for rendering. */
  advance(realDt: number): number {
    this.acc += Math.min(0.1, realDt);
    while (this.acc >= STEP) { this.step(); this.acc -= STEP; }
    return this.acc / STEP;
  }

  step(): void {
    const w = this.world;
    for (const e of w.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; }
    for (const s of this.scripts) s(w, STEP);
    for (const e of w.entities) if (e.vis.hitFlash > 0) e.vis.hitFlash = Math.max(0, e.vis.hitFlash - STEP);
    w.time += STEP;
    w.cleanup();
    w.rebuildSpatial();
  }

  emit(fx: FxEvent): void { this.world.emitFx(fx); }
}

export function playAnim(e: Entity, anim: AnimName, time: number, dur: number): void {
  e.vis.anim = anim;
  e.vis.animStart = time;
  e.vis.animDur = dur;
}
