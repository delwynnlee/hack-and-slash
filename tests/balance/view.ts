/**
 * What a bot "sees" (balance harness): the live world, or a delayed, range-limited copy of it.
 *
 * A human reacts to what the screen showed a moment ago and only knows about foes on or near the
 * screen. `Perception` records a snapshot of every enemy, projectile and telegraph each step and
 * hands the bot the frame `latency` seconds old — including that frame's clock, so a decal looks
 * as full as it was then — keeping only things within `sightRange` of the player's CURRENT position
 * (the player always knows where it is, its life, Rage, charges and cooldowns — the HUD). With
 * latency 0 and an infinite sight range it returns the live world itself, so a perfect-information
 * bot behaves exactly as before.
 *
 * Snapshots are shallow copies with their own position / life / poise / guard / statuses, so a
 * delayed foe keeps the position, facing and guard it had then. Nothing here mutates the world.
 */
import type { Entity, Telegraph } from '../../src/sim/types';
import type { World } from '../../src/sim/world';

/** The part of a world the bot policies read. */
export interface BotView {
  /**
   * The time the view shows. Delayed views show an old frame and report ITS time, so every judgement
   * made from it (how full a decal is, where a bolt will be) is as late as the latency.
   */
  time: number;
  /** Enemies and projectiles as perceived (never the player). */
  entities: readonly Entity[];
  telegraphs: readonly Telegraph[];
}

export interface PerceptionConfig {
  /** Seconds between the world state and the bot seeing it. */
  latency: number;
  /** Foes, shots and decals farther than this from the player are unknown. */
  sightRange: number;
}

interface Frame { time: number; entities: Entity[]; telegraphs: Telegraph[] }

function snapEntity(e: Entity): Entity {
  return {
    ...e,
    pos: { x: e.pos.x, y: e.pos.y },
    vel: { x: e.vel.x, y: e.vel.y },
    health: e.health ? { ...e.health } : undefined,
    poise: e.poise ? { ...e.poise } : undefined,
    guard: e.guard ? { ...e.guard } : undefined,
    statuses: e.statuses.map((s) => ({ ...s })),
  };
}

function snapTelegraph(t: Telegraph): Telegraph {
  return { ...t, pos: { x: t.pos.x, y: t.pos.y } };
}

export class Perception {
  private frames: Frame[] = [];
  constructor(private readonly cfg: PerceptionConfig) {}

  get perfect(): boolean {
    return this.cfg.latency <= 0 && !Number.isFinite(this.cfg.sightRange);
  }

  /** Record this step and return what the bot perceives now. */
  see(w: World, p: Entity): BotView {
    if (this.perfect) return { time: w.time, entities: w.entities, telegraphs: w.telegraphs };
    const entities: Entity[] = [];
    for (const e of w.entities) {
      if (e === p || e.remove || !e.alive) continue;
      if (e.kind === 'enemy' || e.kind === 'projectile') entities.push(snapEntity(e));
    }
    this.frames.push({ time: w.time, entities, telegraphs: w.telegraphs.map(snapTelegraph) });
    // Keep only what the latency window needs (frames are in time order).
    const cutoff = w.time - this.cfg.latency;
    let k = 0;
    while (k + 1 < this.frames.length && this.frames[k + 1].time <= cutoff + 1e-9) k++;
    if (k > 0) this.frames.splice(0, k);
    const f = this.frames[0];
    const range = this.cfg.sightRange;
    const near = (x: number, y: number): boolean => Math.hypot(x - p.pos.x, y - p.pos.y) <= range;
    return {
      time: f.time,
      entities: f.entities.filter((e) => near(e.pos.x, e.pos.y)),
      telegraphs: f.telegraphs.filter((t) => near(t.pos.x, t.pos.y)),
    };
  }
}
