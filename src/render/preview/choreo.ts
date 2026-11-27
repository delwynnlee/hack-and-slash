/**
 * Preview choreography: a tiny timeline of scripted actions (anims, moves, FxEvents, telegraphs) that
 * loops, so the renderer can be judged on a realistic fight without the unfinished sim modules.
 */
import type { AnimName, DamageType, Entity, FxEvent, StatusId, Telegraph } from '../../sim/types';
import type { World } from '../../sim/world';
import { playAnim } from './sim';

type Action = (w: World) => void;

interface Tween { e: Entity; fx: number; fy: number; tx: number; ty: number; t0: number; t1: number; arc: number }

export class Timeline {
  private events: { t: number; fn: Action }[] = [];
  private tweens: Tween[] = [];
  private last = -1;

  constructor(private readonly length: number, private readonly onLoop: (w: World) => void) {}

  at(t: number, fn: Action): this { this.events.push({ t, fn }); this.events.sort((a, b) => a.t - b.t); return this; }

  move(e: Entity, tx: number, ty: number, t0: number, t1: number, arc = 0): void {
    this.tweens = this.tweens.filter((tw) => tw.e !== e);
    this.tweens.push({ e, fx: e.pos.x, fy: e.pos.y, tx, ty, t0, t1, arc });
  }

  /** Advance with the world clock (call once per sim step, before time advances). */
  step(w: World): void {
    const lt = w.time % this.length;
    if (lt < this.last) { this.tweens = []; this.onLoop(w); this.last = -1; }
    for (const ev of this.events) if (ev.t > this.last && ev.t <= lt) ev.fn(w);
    this.last = lt;
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      if (lt < tw.t0) continue;
      const k = Math.min(1, (lt - tw.t0) / Math.max(1e-3, tw.t1 - tw.t0));
      const e = 1 - (1 - k) * (1 - k);
      tw.e.pos.x = tw.fx + (tw.tx - tw.fx) * e;
      tw.e.pos.y = tw.fy + (tw.ty - tw.fy) * e;
      tw.e.vel.x = (tw.tx - tw.fx) / Math.max(1e-3, tw.t1 - tw.t0) * (k < 1 ? 1 : 0);
      tw.e.vel.y = (tw.ty - tw.fy) / Math.max(1e-3, tw.t1 - tw.t0) * (k < 1 ? 1 : 0);
      if (tw.arc > 0) tw.e.z = Math.sin(Math.min(1, k) * Math.PI) * tw.arc;
      if (k >= 1) { tw.e.vel.x = 0; tw.e.vel.y = 0; tw.e.z = 0; this.tweens.splice(i, 1); }
    }
  }
}

export const face = (e: Entity, x: number, y: number): void => { e.facing = Math.atan2(y - e.pos.y, x - e.pos.x); };

export function anim(w: World, e: Entity, a: AnimName, dur: number): void { playAnim(e, a, w.time, dur); }

export function hit(w: World, src: Entity | null, tgt: Entity, amount: number, opts: { type?: DamageType; crit?: boolean; heavy?: boolean; killed?: boolean; blocked?: boolean; text?: boolean } = {}): void {
  const dx = tgt.pos.x - (src?.pos.x ?? tgt.pos.x - 1), dy = tgt.pos.y - (src?.pos.y ?? tgt.pos.y);
  const l = Math.hypot(dx, dy) || 1;
  const fx: FxEvent = {
    type: 'hit', pos: { x: tgt.pos.x - dx / l * 0.2, y: tgt.pos.y - dy / l * 0.2 }, targetId: tgt.id, sourceId: src?.id ?? null, amount,
    damageType: opts.type ?? 'physical', crit: !!opts.crit, blocked: !!opts.blocked, killed: !!opts.killed, heavy: !!opts.heavy, dir: { x: dx / l, y: dy / l },
  };
  w.emitFx(fx);
  tgt.vis.hitFlash = 0.08;
  if (tgt.health) { tgt.health.hp = Math.max(opts.killed ? 0 : 1, tgt.health.hp - amount); tgt.health.lastDamagedAt = w.time; }
  if (opts.text !== false) {
    const kind = tgt.team === 'player' ? 'player_damage' : opts.crit ? 'crit' : 'damage';
    w.emitFx({ type: 'text', pos: { ...tgt.pos }, text: opts.blocked ? 'Blocked' : `${Math.round(amount)}`, kind: opts.blocked ? 'info' : kind });
  }
  if (!opts.killed && tgt.alive && tgt.kind !== 'player') playAnim(tgt, 'hit', w.time, 0.2);
}

export function kill(w: World, src: Entity | null, tgt: Entity, overkill: boolean): void {
  tgt.alive = false;
  tgt.removeAt = w.time + 6;
  tgt.solid = false;
  const dx = tgt.pos.x - (src?.pos.x ?? tgt.pos.x - 1), dy = tgt.pos.y - (src?.pos.y ?? tgt.pos.y);
  const l = Math.hypot(dx, dy) || 1;
  playAnim(tgt, 'death', w.time, 0.9);
  w.emitFx({ type: 'death', entityId: tgt.id, pos: { ...tgt.pos }, rig: tgt.vis.rig === 'projectile' ? 'none' : tgt.vis.rig, overkill, dir: { x: dx / l, y: dy / l } });
}

export function status(w: World, e: Entity, id: StatusId, duration: number): void {
  e.statuses = e.statuses.filter((s) => s.id !== id);
  e.statuses.push({ id, sourceId: null, stacks: 1, remaining: duration, duration, magnitude: 1, tickTimer: 0 });
  w.emitFx({ type: 'status', entityId: e.id, status: id, applied: true });
}

export function telegraph(w: World, owner: Entity, t: Omit<Telegraph, 'id' | 'start' | 'ownerId'>): void {
  w.addTelegraph({ ...t, ownerId: owner.id });
}
