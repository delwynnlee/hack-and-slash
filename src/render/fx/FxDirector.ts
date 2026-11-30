/**
 * FxDirector — turns simulation FxEvents into presentation: hit sparks and blood by damage type, crit
 * flares, block clangs, impacts (slam/leap shockwaves and cracks, fissure spikes, fire explosions,
 * bone/blood bursts), death bursts on overkill, rise/portal/summon spawns, dodge afterimages, trails,
 * heal glows, status pops, camera shake, swing ribbons, floating text and short-lived impact lights.
 *
 * Polish round 2:
 *   - a swing ribbon whose owner lands a hit within STRUCK_WINDOW (sim time) is "struck" (white-hot
 *     core, SwingTrails.strike);
 *   - Sundering Slam and Ruinous Leap landings leave a glowing crack web (ImpactMarks) over the dark
 *     crack decal, plus shock and dust rings;
 *   - additive flashes near the player are capped (Emitters.guard, flashCap.ts);
 *   - M2 level up (FxEvent 'level'): a gold light column (Pillars), ring, motes and light;
 *   - riposte (FxEvent 'riposte'): 'ready' → gold rim + aura on the Revenant (EntityLayer), a gold ring
 *     and motes, and the sim's "Riposte" info text drawn large and gold (our own only if the sim sent
 *     none); 'spent' → a gold slash accent across the riposte's crit hit(s); 'expired' → the gold
 *     simply fades.
 */
import { BASES } from '../../content/items/bases';
import type { DamageType, Entity, FxEvent, RigId, StatusId } from '../../sim/types';
import type { World } from '../../sim/world';
import { COL } from '../art/palette';
import type { Camera } from '../camera';
import { CHAR_SCALE, ISO_X, ISO_Y } from '../constants';
import type { EntityLayer } from '../entities/EntityLayer';
import type { LightBuffer } from '../lighting/Lighting';
import type { DamageNumbers, TextKind } from './DamageNumbers';
import type { Emitters } from './Emitters';
import type { ImpactMarks } from './ImpactMarks';
import type { Pillars } from './Pillars';
import type { SwingTrails } from './SwingTrails';

interface TLight { x: number; y: number; r: number; c: number; a: number; life: number; max: number }

const FLESH: ReadonlySet<RigId | 'none' | 'projectile'> = new Set(['revenant', 'husk', 'gorehound', 'ash_cultist', 'bone_caller']);

const DAMAGE_COLOR: Record<DamageType, number> = {
  physical: 0xffe2b0, fire: 0xff7a2a, cold: 0xa8d4ff, lightning: 0xbcd4ff, void: 0xa07aff, poison: 0x9ccc5a, blood: 0xd0202a,
};

/** A hit from a swing's owner within this many sim seconds of its ribbon marks the ribbon as struck. */
export const STRUCK_WINDOW = 0.15;
/** Riposte window length assumed when 'ready' carries no `until`. */
const RIPOSTE_DEFAULT_SEC = 1.2;
const RIPOSTE_GOLD = 0xffc83a;
/** Level-up column / ring colour (seal gold). */
const LEVEL_GOLD = 0xf0c060;
const RIPOSTE_TEXT = /^riposte!?$/i;

/** True when a sim 'text' event is the riposte call-out (styled gold instead of plain info). */
export function isRiposteText(ev: { kind: string; text: string }): boolean {
  return ev.kind === 'info' && RIPOSTE_TEXT.test(ev.text.trim());
}

/** Floating-text style for a sim text event (the riposte call-out gets its own gold style). */
export function textKindFor(ev: { kind: Extract<FxEvent, { type: 'text' }>['kind']; text: string }): TextKind {
  return isRiposteText(ev) ? 'riposte' : ev.kind;
}

/** Screen-space angle (radians) of a slash drawn across a hit travelling along world direction (dx, dy). */
export function slashAngle(dx: number, dy: number): number {
  const sx = (dx - dy) * ISO_X, sy = (dx + dy) * ISO_Y;
  const a = Math.hypot(sx, sy) > 1e-6 ? Math.atan2(sy, sx) : 0;
  // Across the blow, tilted so it never reads as a flat horizontal line.
  return a + Math.PI / 2 - 0.45;
}

const STATUS_COLOR: Partial<Record<StatusId, number>> = {
  burn: COL.ember, bleed: 0xb0141a, poison: COL.poison, chill: COL.frost, shock: COL.shock, stun: 0xfff0b0,
  vulnerable: 0xff6050, fortify: 0xffd080, enrage: 0xff4a2a, weaken: 0x9a9090, slow: 0xa0b0c8,
};

/**
 * Chest visuals that ring like metal when struck (armored sparks): the M1 tier plates and every chest base of grain
 * 'iron' (`BaseDef.visual.equip`). Cloth and hide chests (pilgrim_robe, burial_shroud, studded_jack, hunters_leathers)
 * and the Hollow rags spark like flesh. Keyed on the base's material, not on "any chest worn" (Inc 2 integration: since
 * C's heroEquipmentVisuals became real, a cloth robe threw metal sparks).
 */
export const METAL_CHESTS: ReadonlySet<string> = new Set([
  'risen_plate', 'ascendant_plate',
  ...BASES.filter((b) => b.slot === 'chest' && b.grain === 'iron').map((b) => b.visual.equip),
]);
export const isMetalChest = (chest: string | undefined): boolean => chest !== undefined && METAL_CHESTS.has(chest);

export class FxDirector {
  private tlights: TLight[] = [];
  maxLights = 20;
  /** Latest ribbon per swing owner (serial + sim time) for struck-ribbon correlation. */
  private readonly lastSwing = new Map<number, { serial: number; at: number }>();
  /** Entities whose riposte was spent in the batch being handled, and whether its accent was drawn. */
  private readonly spentBy = new Map<number, boolean>();
  private riposteTextInBatch = false;
  private lastPlayerCrit = { x: 0, y: 0, z: 0, dx: 1, dy: 0, at: -Infinity, source: -1 };

  constructor(
    private readonly emit: Emitters,
    private readonly trails: SwingTrails,
    private readonly numbers: DamageNumbers,
    private readonly entities: EntityLayer,
    private readonly camera: Camera,
    private readonly marks: ImpactMarks | null = null,
    private readonly pillars: Pillars | null = null,
  ) {}

  /** Settings.reducedFlashes (M2 level-up FX: no bloom flash when set). */
  reducedFlashes = false;

  private light(x: number, y: number, r: number, c: number, a: number, life: number): void {
    if (this.tlights.length >= this.maxLights) this.tlights.shift();
    this.tlights.push({ x: (x - y) * ISO_X, y: (x + y) * ISO_Y, r, c, a, life, max: life });
  }

  /** Decay transient lights into the light buffer. */
  update(dt: number, lights: LightBuffer): void {
    this.emit.tick(dt);
    for (let i = this.tlights.length - 1; i >= 0; i--) {
      const l = this.tlights[i];
      l.life -= dt;
      if (l.life <= 0) { this.tlights.splice(i, 1); continue; }
      const k = l.life / l.max;
      lights.push(l.x, l.y, l.r * (0.7 + 0.3 * k), l.c, l.a * k * k);
    }
  }

  clear(): void {
    this.tlights = [];
    this.lastSwing.clear();
    this.spentBy.clear();
    this.lastPlayerCrit.at = -Infinity;
  }

  handle(events: readonly FxEvent[], world: World | null, simTime: number): void {
    // The near-player flash cap follows the living player.
    const pl = world?.player();
    const g = this.emit.guard;
    g.active = !!pl && pl.alive;
    if (pl) { g.x = pl.pos.x; g.y = pl.pos.y; }
    // Riposte bookkeeping for this batch: a 'spent' accents the crit hit(s) it belongs to, and the
    // sim's own "Riposte" text replaces ours.
    this.spentBy.clear();
    this.riposteTextInBatch = false;
    for (const ev of events) {
      if (ev.type === 'riposte' && ev.phase === 'spent') this.spentBy.set(ev.entityId, false);
      else if (ev.type === 'text' && isRiposteText(ev)) this.riposteTextInBatch = true;
    }
    for (const ev of events) {
      switch (ev.type) {
        case 'hit': this.hit(ev, world, simTime); break;
        case 'swing': this.swing(ev, world, simTime); break;
        case 'riposte': this.riposte(ev, world, simTime); break;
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
        case 'level': this.levelUp(ev, world); break;
        default: break; // sfx, haptic, announce are handled by audio / UI; loot / currency / interact by LootLayer and InteractableLayer.
      }
    }
  }

  /**
   * M2 level up (SPEC §5.3, §7.7: banner and sound elsewhere, full heal in the sim): a gold light column on the
   * hero, a ground ring, rising motes and a warm light; a bloom flash unless `reducedFlashes`.
   */
  private levelUp(ev: Extract<FxEvent, { type: 'level' }>, world: World | null): void {
    const e = world?.get(ev.entityId);
    if (!e) return;
    const v = this.entities.view(e.id);
    const x = v ? v.wx : e.pos.x, y = v ? v.wy : e.pos.y;
    this.pillars?.spawn(x, y, 3.4, 20, LEVEL_GOLD, 1.25);
    this.emit.shockwave(x, y, 2.4, LEVEL_GOLD, 0.65, true, false);
    this.emit.motes(x, y, 0.2, 28, LEVEL_GOLD, 0.8, 2.4);
    this.emit.embers(x, y, 0.4, 10, 0.6, 0xffd08a, 2.2);
    this.light(x, y, 4.2, 0xffd890, 0.95, 1.1);
    if (!this.reducedFlashes) this.emit.flash(x, y, 1.1, 3, 0xffe2a0, 0.3, 0.7);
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
    const kind = textKindFor(ev);
    this.numbers.spawn(kind, ev.text, x, y, z + (kind === 'riposte' ? 0.25 : 0), kind === 'riposte' ? undefined : ev.color, this.emit.rng.next(), e ? e.id : -1);
  }

  private riposte(ev: Extract<FxEvent, { type: 'riposte' }>, world: World | null, simTime: number): void {
    const e = world?.get(ev.entityId);
    const x = e ? e.pos.x : ev.pos.x, y = e ? e.pos.y : ev.pos.y;
    const em = this.emit;
    switch (ev.phase) {
      case 'ready': {
        const secs = ev.until !== undefined && ev.until > simTime ? ev.until - simTime : RIPOSTE_DEFAULT_SEC;
        this.entities.setRiposte(ev.entityId, secs);
        em.shockwave(x, y, 1.6, RIPOSTE_GOLD, 0.4, true, false);
        em.motes(x, y, 0.3, 14, RIPOSTE_GOLD, 0.55, 2.2);
        em.sparks(x, y, 1.1, 0, 0, 8, 0xffe7a0, 5);
        em.flash(x, y, 1, 1.1, RIPOSTE_GOLD, 0.16, 0.55);
        this.light(x, y, 3.2, 0xffc860, 0.9, 0.5);
        if (!this.riposteTextInBatch) {
          let z = 2.25;
          const v = e ? this.entities.view(e.id) : undefined;
          if (e) z = e.z + (v && v.height > 0 ? v.height : 1.9) * e.vis.scale * CHAR_SCALE + 0.45;
          this.numbers.spawn('riposte', 'Riposte', v ? v.wx : x, v ? v.wy : y, z, undefined, this.emit.rng.next(), e ? e.id : -1);
        }
        break;
      }
      case 'spent': {
        this.entities.setRiposte(ev.entityId, null);
        // The accent normally lands on the crit hit(s) of this batch (see hit()); otherwise use the
        // player's latest crit, else the event position.
        if (this.spentBy.get(ev.entityId) === false) {
          const c = this.lastPlayerCrit;
          if (c.source === ev.entityId && simTime - c.at <= 0.25) this.goldSlash(c.x, c.y, c.z, c.dx, c.dy, true);
          else this.goldSlash(ev.pos.x, ev.pos.y, 1, 1, 0, true);
          this.spentBy.set(ev.entityId, true);
        }
        break;
      }
      case 'expired':
        this.entities.setRiposte(ev.entityId, null);
        break;
    }
  }

  /** Gold slash accent of a spent riposte across a hit point. */
  private goldSlash(x: number, y: number, z: number, dx: number, dy: number, first: boolean): void {
    const a = slashAngle(dx, dy);
    const len = first ? 120 : 80;
    this.marks?.slash(x, y, z, a, len, RIPOSTE_GOLD, 1);
    if (first) this.marks?.slash(x, y, z, a + 0.95, len * 0.55, 0xffe8a0, 0.9);
    this.emit.sparks(x, y, z, dx, dy, first ? 12 : 6, 0xffd870, 9);
    this.light(x, y, 2.6, 0xffc860, first ? 0.9 : 0.5, 0.3);
  }

  private hit(ev: Extract<FxEvent, { type: 'hit' }>, world: World | null, simTime: number): void {
    const em = this.emit;
    const target: Entity | undefined = world?.get(ev.targetId);
    const z = target ? target.z + 0.9 * (target.vis.rig === 'gorehound' ? 0.6 : 1) : 0.9;
    const x = ev.pos.x, y = ev.pos.y;
    const dx = ev.dir.x, dy = ev.dir.y;
    if (ev.sourceId !== null) {
      // A connecting swing: light its ribbon's white-hot core (gold for a riposte's blow).
      const sw = this.lastSwing.get(ev.sourceId);
      const riposteBlow = ev.crit && this.spentBy.has(ev.sourceId);
      if (sw && simTime - sw.at <= STRUCK_WINDOW && simTime >= sw.at) this.trails.strike(sw.serial, riposteBlow ? RIPOSTE_GOLD : undefined);
      if (ev.crit && !ev.blocked) {
        const c = this.lastPlayerCrit;
        c.x = x; c.y = y; c.z = z; c.dx = dx; c.dy = dy; c.at = simTime; c.source = ev.sourceId;
        const spent = this.spentBy.get(ev.sourceId);
        if (spent !== undefined) {
          this.goldSlash(x, y, z, dx, dy, !spent);
          this.spentBy.set(ev.sourceId, true);
        }
      }
    }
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
        const armored = target?.vis.rig === 'grave_knight' || (target?.vis.rig === 'revenant' && isMetalChest(target.vis.equipment.chest));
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

  private swing(ev: Extract<FxEvent, { type: 'swing' }>, world: World | null, simTime: number): void {
    const owner = world?.get(ev.ownerId);
    let color = ev.color;
    if (color === undefined) {
      const w = owner?.vis.equipment.weapon;
      color = w === 'ascendant_greatsword' ? 0xff9a40 : w === 'risen_greatsword' ? 0xcfe0ff : owner?.vis.rig === 'revenant' ? 0xe0d4c0 : 0xc8ccd4;
    }
    // Contract: sweepDir 1 = right→left on screen, -1 = left→right; older events fall back to the anim.
    const dir = ev.sweepDir ?? (owner?.vis.anim === 'attack2' ? 1 : -1);
    const serial = this.trails.spawn(ev.style, ev.pos.x, ev.pos.y, ev.facing, ev.halfAngle, ev.radius, color, dir, ev.style === 'overhead' || ev.style === 'spin');
    const last = this.lastSwing.get(ev.ownerId);
    if (last) { last.serial = serial; last.at = simTime; } else this.lastSwing.set(ev.ownerId, { serial, at: simTime });
    if (this.lastSwing.size > 64) this.lastSwing.clear();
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
        // Glowing crack web that cools over ~1.5 s (reads above the light pass on dark stone).
        this.marks?.hotCrack(x, y, r * (leap ? 1.0 : 0.95), em.rng.next());
        this.light(x, y, r * 2.2, 0xffb070, leap ? 1 : 0.8, 0.45);
        this.light(x, y, r * 1.4, 0xff7a30, 0.45, 1.3);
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
