/**
 * FxDirector — turns simulation FxEvents into presentation: hit sparks and blood by damage type, crit
 * flares, block clangs, impacts (slam/leap shockwaves and cracks, fissure spikes, fire explosions,
 * bone/blood bursts), death bursts on overkill, rise/portal/summon spawns, dodge afterimages, trails,
 * heal glows, status pops, camera shake, swing ribbons, floating text and short-lived impact lights.
 */
import type { DamageType, Entity, FxEvent, RigId, StatusId } from '../../sim/types';
import type { World } from '../../sim/world';
import { COL } from '../art/palette';
import type { Camera } from '../camera';
import { CHAR_SCALE, ISO_X, ISO_Y } from '../constants';
import type { EntityLayer } from '../entities/EntityLayer';
import type { LightBuffer } from '../lighting/Lighting';
import type { DamageNumbers } from './DamageNumbers';
import type { Emitters } from './Emitters';
import type { SwingTrails } from './SwingTrails';

interface TLight { x: number; y: number; r: number; c: number; a: number; life: number; max: number }

const FLESH: ReadonlySet<RigId | 'none' | 'projectile'> = new Set(['revenant', 'husk', 'gorehound', 'ash_cultist', 'bone_caller']);

const DAMAGE_COLOR: Record<DamageType, number> = {
  physical: 0xffe2b0, fire: 0xff7a2a, cold: 0xa8d4ff, lightning: 0xbcd4ff, void: 0xa07aff, poison: 0x9ccc5a, blood: 0xd0202a,
};

const STATUS_COLOR: Partial<Record<StatusId, number>> = {
  burn: COL.ember, bleed: 0xb0141a, poison: COL.poison, chill: COL.frost, shock: COL.shock, stun: 0xfff0b0,
  vulnerable: 0xff6050, fortify: 0xffd080, enrage: 0xff4a2a, weaken: 0x9a9090, slow: 0xa0b0c8,
};

export class FxDirector {
  private tlights: TLight[] = [];
  maxLights = 20;

  constructor(
    private readonly emit: Emitters,
    private readonly trails: SwingTrails,
    private readonly numbers: DamageNumbers,
    private readonly entities: EntityLayer,
    private readonly camera: Camera,
  ) {}

  private light(x: number, y: number, r: number, c: number, a: number, life: number): void {
    if (this.tlights.length >= this.maxLights) this.tlights.shift();
    this.tlights.push({ x: (x - y) * ISO_X, y: (x + y) * ISO_Y, r, c, a, life, max: life });
  }

  /** Decay transient lights into the light buffer. */
  update(dt: number, lights: LightBuffer): void {
    for (let i = this.tlights.length - 1; i >= 0; i--) {
      const l = this.tlights[i];
      l.life -= dt;
      if (l.life <= 0) { this.tlights.splice(i, 1); continue; }
      const k = l.life / l.max;
      lights.push(l.x, l.y, l.r * (0.7 + 0.3 * k), l.c, l.a * k * k);
    }
  }

  clear(): void { this.tlights = []; }

  handle(events: readonly FxEvent[], world: World | null, simTime: number): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'hit': this.hit(ev, world); break;
        case 'swing': this.swing(ev, world); break;
        case 'impact': this.impact(ev); break;
        case 'shake': this.camera.addTrauma(ev.intensity, ev.duration); break;
        case 'text': this.text(ev, world); break;
        case 'death': this.death(ev); break;
        case 'spawn': this.spawn(ev, simTime); break;
        case 'status': this.status(ev, world); break;
        case 'dodge': {
          this.entities.setTrail(ev.entityId, 'dodge', true, 0.3);
          this.emit.dust(ev.from.x, ev.from.y, 5, 0.3, 0x7a6e62);
          break;
        }
        case 'heal': {
          const e = world?.get(ev.entityId);
          if (!e) break;
          this.emit.motes(e.pos.x, e.pos.y, 0.2, 10 + Math.min(14, ev.amount / 6), COL.heal, 0.6, 1.6);
          this.emit.flash(e.pos.x, e.pos.y, 0.9, 2.2, 0xffb050, 0.35, 0.45);
          this.light(e.pos.x, e.pos.y, 3, 0xffc070, 0.7, 0.6);
          break;
        }
        case 'trail': this.entities.setTrail(ev.entityId, ev.style, ev.on); break;
        default: break; // sfx, haptic, announce are handled by audio / UI.
      }
    }
  }

  /**
   * Floating text anchored at the struck entity's head (FxEvent text.entityId; falls back to the
   * entity standing at the event position, then to the position at a generic head height).
   */
  private text(ev: Extract<FxEvent, { type: 'text' }>, world: World | null): void {
    let e: Entity | undefined = ev.entityId != null ? world?.get(ev.entityId) : undefined;
    if (!e && world) {
      let best = 0.3;
      for (const c of world.entities) {
        if (c.vis.rig === 'none' || c.vis.rig === 'projectile' || c.kind === 'prop') continue;
        const d = Math.hypot(c.pos.x - ev.pos.x, c.pos.y - ev.pos.y);
        if (d < best) { best = d; e = c; }
      }
    }
    let x = ev.pos.x, y = ev.pos.y, z = 2.2;
    if (e) {
      const v = this.entities.view(e.id);
      if (v) { x = v.wx; y = v.wy; }
      const h = v && v.height > 0 ? v.height : e.vis.rig === 'gorehound' ? 1.2 : 1.8;
      z = e.z + h * e.vis.scale * CHAR_SCALE + 0.2;
    }
    this.numbers.spawn(ev.kind, ev.text, x, y, z, ev.color, this.emit.rng.next(), e ? e.id : -1);
  }

  private hit(ev: Extract<FxEvent, { type: 'hit' }>, world: World | null): void {
    const em = this.emit;
    const target: Entity | undefined = world?.get(ev.targetId);
    const z = target ? target.z + 0.9 * (target.vis.rig === 'gorehound' ? 0.6 : 1) : 0.9;
    const x = ev.pos.x, y = ev.pos.y;
    const dx = ev.dir.x, dy = ev.dir.y;
    const big = ev.heavy || ev.crit;
    const n = Math.min(16, 4 + ev.amount / 10) * (big ? 1.5 : 1);
    const col = DAMAGE_COLOR[ev.damageType];
    this.entities.setFallDirection(ev.targetId, dx, dy);
    if (ev.blocked) {
      em.sparks(x, y, z, -dx, -dy, n + 6, 0xd8e4ff, 8);
      em.flash(x, y, z, 1.3, 0xc8d8ff, 0.12, 0.8);
      this.light(x, y, 2.2, 0xc0d0ff, 0.6, 0.2);
      return;
    }
    switch (ev.damageType) {
      case 'fire':
        em.fire(x, y, z - 0.3, n * 0.6, 0.3, 0.9);
        em.sparks(x, y, z, dx, dy, n * 0.5, COL.ember, 5);
        this.light(x, y, 2.4, 0xff7a2a, 0.75, 0.3);
        break;
      case 'cold': em.motes(x, y, z - 0.3, n, COL.frost, 0.4, 0.6); em.sparks(x, y, z, dx, dy, n * 0.5, COL.frost, 5); break;
      case 'lightning': em.sparks(x, y, z, dx, dy, n * 1.4, COL.shock, 10); this.light(x, y, 2.2, 0xa0c0ff, 0.7, 0.15); break;
      case 'void': em.motes(x, y, z - 0.3, n, 0xa07aff, 0.4, 0.8); break;
      case 'poison': em.bubbles(x, y, z, COL.poison); em.motes(x, y, z - 0.3, n * 0.5, COL.poison, 0.35, 0.5); break;
      default: {
        const flesh = target ? FLESH.has(target.vis.rig) : true;
        const armored = target?.vis.rig === 'grave_knight' || (target?.vis.rig === 'revenant' && target.vis.equipment.chest !== undefined && target.vis.equipment.chest !== 'rags');
        if (target?.vis.rig === 'dummy') { em.debris(x, y, n * 0.5, 'dirt', 3, z - 0.2); em.dust(x, y, 3, 0.2, 0xb09a6a); }
        else if (armored) em.sparks(x, y, z, dx, dy, n + 4, 0xffe0a8, 8);
        else em.sparks(x, y, z, dx, dy, n * 0.6, col, 6);
        if (flesh || ev.damageType === 'blood') em.blood(x, y, z, dx, dy, n * (big ? 1.2 : 0.8), big ? 1.2 : 1, target?.vis.rig === 'husk' ? 0x4a2a20 : COL.blood);
        if (target?.vis.rig === 'husk' || target?.vis.rig === 'bone_caller') em.debris(x, y, big ? 3 : 1, 'bone', 3, z);
      }
    }
    em.flash(x, y, z, big ? 1.3 : 0.9, col, big ? 0.14 : 0.1, big ? 0.55 : 0.4);
    if (ev.crit) {
      // Crit flare: hot gold star burst and a bright core.
      em.flash(x, y, z, 1.8, 0xffc94a, 0.2, 0.6);
      em.sparks(x, y, z, 0, 0, 10, 0xffd870, 9);
      this.light(x, y, 3, 0xffc060, 0.9, 0.25);
    } else if (ev.heavy) {
      em.shockwave(x, y, 1.1, 0xffe2b0, 0.25, true, false);
      this.light(x, y, 2.2, 0xffd0a0, 0.55, 0.2);
    }
  }

  private swing(ev: Extract<FxEvent, { type: 'swing' }>, world: World | null): void {
    const owner = world?.get(ev.ownerId);
    let color = ev.color;
    if (color === undefined) {
      const w = owner?.vis.equipment.weapon;
      color = w === 'ascendant_greatsword' ? 0xff9a40 : w === 'risen_greatsword' ? 0xcfe0ff : owner?.vis.rig === 'revenant' ? 0xe0d4c0 : 0xc8ccd4;
    }
    // Contract: sweepDir 1 = right→left on screen, -1 = left→right; older events fall back to the anim.
    const dir = ev.sweepDir ?? (owner?.vis.anim === 'attack2' ? 1 : -1);
    this.trails.spawn(ev.style, ev.pos.x, ev.pos.y, ev.facing, ev.halfAngle, ev.radius, color, dir, ev.style === 'overhead' || ev.style === 'spin');
  }

  private impact(ev: Extract<FxEvent, { type: 'impact' }>): void {
    const em = this.emit;
    const { x, y } = ev.pos;
    const r = Math.max(0.4, ev.radius);
    switch (ev.style) {
      case 'slam':
      case 'leap': {
        const leap = ev.style === 'leap';
        em.slamImpact(x, y, r, leap);
        em.flash(x, y, 0.3, r * 0.9, 0xffc890, 0.18, leap ? 0.5 : 0.4);
        if (leap) em.shockwave(x, y, r * 1.4, 0xff8a40, 0.5, true, false);
        this.light(x, y, r * 2.2, 0xffb070, leap ? 1 : 0.8, 0.45);
        break;
      }
      case 'fissure': {
        const a = ev.dir ?? 0;
        const len = ev.length ?? r * 4;
        const dx = Math.cos(a), dy = Math.sin(a);
        em.spikesLine(x, y, dx, dy, len, r);
        em.fissureDecal(x, y, dx, dy, len);
        for (let i = 0; i < 3; i++) this.light(x + dx * len * (i + 0.5) / 3, y + dy * len * (i + 0.5) / 3, 2.4, 0xff7a3a, 0.7, 0.5);
        break;
      }
      case 'explosion':
      case 'fire':
        em.explosion(x, y, r, ev.style === 'fire' ? COL.ember : 0xffa040);
        this.light(x, y, r * 2.4, 0xff7a2a, 1, 0.5);
        break;
      case 'bone': em.burst(x, y, 0.7, 'bone', Math.min(2, r)); break;
      case 'blood': em.burst(x, y, 0.7, 'blood', Math.min(2, r)); this.light(x, y, 1.8, 0xb01010, 0.4, 0.3); break;
      case 'dust': em.dust(x, y, 6 + r * 4, r * 0.6); em.shockwave(x, y, r, 0x9a8670, 0.45, false, false); break;
    }
  }

  private death(ev: Extract<FxEvent, { type: 'death' }>): void {
    const em = this.emit;
    const { x, y } = ev.pos;
    this.entities.setFallDirection(ev.entityId, ev.dir.x, ev.dir.y);
    if (ev.rig === 'dummy') return;
    if (ev.overkill) {
      this.entities.gib(ev.entityId);
      const boney = ev.rig === 'husk' || ev.rig === 'bone_caller' || ev.rig === 'grave_knight';
      em.burst(x, y, 0.8, boney ? 'bone' : 'blood', ev.rig === 'grave_knight' ? 1.6 : 1.2);
      if (boney) em.blood(x, y, 0.8, ev.dir.x, ev.dir.y, 10, 1, 0x4a2a20);
      else em.burst(x, y, 0.8, 'bone', 0.6);
      if (ev.rig === 'ash_cultist') em.fire(x, y, 0.4, 8, 0.4, 1);
      this.light(x, y, 2.4, 0xff9060, 0.6, 0.3);
    } else {
      em.dust(x + ev.dir.x * 0.6, y + ev.dir.y * 0.6, 6, 0.5, 0x6a5e52);
      if (ev.rig === 'ash_cultist') em.embers(x, y, 0.6, 10, 0.4, COL.ember, 2);
      if (ev.rig === 'bone_caller') em.motes(x, y, 0.8, 12, COL.necro, 0.5, 1.4);
    }
  }

  private spawn(ev: Extract<FxEvent, { type: 'spawn' }>, simTime: number): void {
    const { x, y } = ev.pos;
    if (ev.style === 'rise') {
      this.emit.riseDirt(x, y);
      this.entities.requestRise(ev.entityId, simTime);
    } else if (ev.style === 'portal') {
      this.emit.runeCircle(x, y, 1, 0xd02a2a, 1.2);
      this.emit.smoke(x, y, 0.2, 8, 0.4, 0x1a1012, 0.6);
      this.light(x, y, 2.6, 0xc02020, 0.7, 0.9);
    } else {
      this.emit.runeCircle(x, y, 0.9, COL.necro, 1.1);
      this.emit.motes(x, y, 0.1, 12, COL.necro, 0.6, 1.5);
      this.entities.requestRise(ev.entityId, simTime);
      this.light(x, y, 2.4, 0x80e0c0, 0.6, 0.9);
    }
  }

  private status(ev: Extract<FxEvent, { type: 'status' }>, world: World | null): void {
    if (!ev.applied) return;
    const e = world?.get(ev.entityId);
    if (!e) return;
    const c = STATUS_COLOR[ev.status] ?? 0xffffff;
    const h = e.vis.rig === 'gorehound' ? 0.6 : 1.1;
    this.emit.motes(e.pos.x, e.pos.y, e.z + h * 0.5, 7, c, 0.45, 1.1);
    this.emit.flash(e.pos.x, e.pos.y, e.z + h, 1.2, c, 0.18, 0.45);
  }
}
