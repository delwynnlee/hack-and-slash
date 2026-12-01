/**
 * EntityLayer — keeps one view per simulation entity in sync with the World every frame.
 *
 * Per entity: interpolated position, smoothed facing, rig pose (humanoid / hound / dummy), hit flash,
 * status tints and particles, corpse fade, rise-from-ground clip, blob shadow, additive glows (cultist
 * hands, staff orbs, elite and ascendant auras), afterimage trails and screen-space health bars.
 * Projectiles get oriented sprites, glows, trails and lights. Views are destroyed when their entity is
 * removed from the World.
 *
 * Polish round 2: husks show a claw PRE-TELL on the body while their claw telegraph is up (the wind-up
 * pose is sampled on the telegraph's progress, and the eyes flare — huskTell); the Revenant's rim
 * turns gold with a gold aura while a riposte is armed (FxEvent 'riposte'); elite name plates show
 * only for the targeted elite or briefly after spawning (nameplate.ts).
 *
 * Inc 3 (SPEC §6.12): a boss (`rank 'boss'`) shows no floating health bar (E's BossBar carries its life); `pose` lets the
 * Vigil presentation (render/dungeon/vigil.ts) put the boss into a render-only kneel and drive its ember blade's glow —
 * also after the kill, so the defeat kneel replaces the death fall.
 */
import { Container, Sprite, type Texture } from 'pixi.js';
import type { Settings } from '../../app/contracts';
import type { AnimName, Entity, Telegraph } from '../../sim/types';
import type { World } from '../../sim/world';
import { COL } from '../art/palette';
import type { Camera } from '../camera';
import { CHAR_SCALE, ISO_RX, ISO_X, ISO_Y, ISO_Z, SIM_STEP } from '../constants';
import type { Emitters } from '../fx/Emitters';
import type { Ghosts } from '../fx/Ghosts';
import { depthKey } from '../iso';
import type { LightBuffer } from '../lighting/Lighting';
import type { TextureBank } from '../paint/bank';
import { computeHumanoid, HUMANOID_BODIES, huskTell, type HumanoidBody, type RigAnim } from '../rig/humanoid';
import { computeDummy, computeHound } from '../rig/quadruped';
import { RigView } from '../rig/RigView';
import { JOINT_COUNT } from '../rig/skeleton';
import { equipmentKey, rigSpec, type RigSpec } from '../rig/specs';
import { HealthBar } from './HealthBar';
import { easePlate, nameplateAlpha } from './nameplate';
import { createProjectileView, updateProjectileView } from './projectiles';
import { EntityView, STATUS_INDEX } from './EntityView';
import { mixColor, statusEmitInterval, statusTint } from './status';

const BODY_FOR_RIG: Partial<Record<string, HumanoidBody>> = {
  revenant: HUMANOID_BODIES.revenant,
  husk: HUMANOID_BODIES.husk,
  grave_knight: HUMANOID_BODIES.knight,
  ash_cultist: HUMANOID_BODIES.cultist,
  bone_caller: HUMANOID_BODIES.caller,
};


/**
 * Back-light rim of the player's figure (see RigView.setRim). Round 2: wider and brighter (≈ 2 pt at the
 * phone zoom) so it is actually perceptible on dark ground (creative direction D7).
 */
export const PLAYER_RIM = { color: 0xf8cf96, alpha: 0.68, width: 1.35 } as const;
/** Rim and aura while a riposte is armed (gold is the riposte colour, D2). */
export const RIPOSTE_RIM = { color: 0xffc83a, alpha: 1, width: 2.1 } as const;
export const RIPOSTE_GOLD = 0xffc83a;
/**
 * Inc 3: a boss's faint cool back-light (ART §3 rim colour), so the Vigil's dark plate keeps its silhouette in a
 * banked, dim arena. Dimmer and narrower than the player's (ART §1 player primacy, QA check 9).
 */
export const BOSS_RIM = { color: 0x9fb2cc, alpha: 0.36, width: 1.0 } as const;

export interface EntityLayerDeps {
  bank: TextureBank;
  sorted: Container;
  shadows: Container;
  emissive: Container;
  overlay: Container;
  emit: Emitters;
  ghosts: Ghosts;
  lights: LightBuffer;
}

const tmpPt = { x: 0, y: 0 };
const scr = { x: 0, y: 0 };

export class EntityLayer {
  private views = new Map<number, EntityView>();
  private frame = 0;
  private clock = 0;
  /** Pending rise requests from spawn FX that arrived before the view existed. */
  private pendingRise = new Map<number, number>();
  /** Wind-up progress (0..1) of the newest telegraph each entity owns, rebuilt every frame. */
  private readonly teleProgress = new Map<number, number>();
  /** Riposte windows: entity id → clock time the gold rim ends (cut short on 'spent' / 'expired'). */
  private readonly riposte = new Map<number, { until: number; start: number }>();
  private readonly glowTex: Texture;
  private readonly shadowTex: Texture;
  partsDrawn = 0;
  /**
   * Inc 3: a render-only pose override for one entity (the Vigil), set every frame by the Renderer from the presentation
   * clock: `anim` (null = the sim's own) at progress `u`, and `glow` (skeleton.glow, null = the rig's own).
   */
  readonly pose: { id: number; anim: Extract<RigAnim, 'kneel' | 'kneelRise'> | null; u: number; glow: number | null } = { id: -1, anim: null, u: 0, glow: null };
  /**
   * Floor view (SPEC §6.10): world AABB of the visible ground plus CULL_MARGIN; rigs whose body lies outside it are not
   * posed and stay hidden (the hero and projectiles never are). Null = no culling (lab, courtyard, chambers).
   */
  cull: { x0: number; y0: number; x1: number; y1: number } | null = null;
  /** Rigs skipped by `cull` in the latest frame (diagnostics, tests). */
  culled = 0;

  constructor(private readonly d: EntityLayerDeps) {
    this.glowTex = d.bank.tex('fx.glow');
    this.shadowTex = d.bank.tex('fx.shadow');
  }

  view(id: number): EntityView | undefined { return this.views.get(id); }

  /** Called by the FX director: `rise` spawns should emerge from the ground even if the sim anim differs. */
  requestRise(id: number, simTime: number): void {
    const v = this.views.get(id);
    if (v) v.riseStart = simTime; else this.pendingRise.set(id, simTime);
  }

  setFallDirection(id: number, dirX: number, dirY: number): void {
    const v = this.views.get(id);
    if (v && (dirX !== 0 || dirY !== 0)) v.fallDir = dirX - dirY >= 0 ? 1 : -1;
  }

  /**
   * Riposte armed ('ready': seconds the window lasts) or over (null: the gold fades out in 0.15 s).
   * Purely visual: the gold rim and aura also time out on their own if no closing event arrives.
   */
  setRiposte(id: number, seconds: number | null): void {
    if (seconds !== null) { this.riposte.set(id, { until: this.clock + Math.max(0.1, seconds), start: this.clock }); return; }
    const r = this.riposte.get(id);
    if (r) r.until = Math.min(r.until, this.clock + 0.15);
  }

  gib(id: number): void {
    const v = this.views.get(id);
    if (v) v.gibbed = true;
  }

  setTrail(id: number, style: 'leap' | 'charge' | 'dodge', on: boolean, duration = 3): void {
    const v = this.views.get(id);
    if (!v) return;
    if (on) { v.trailStyle = style; v.trailUntil = this.clock + duration; v.ghostT = 0; }
    else if (v.trailStyle === style) v.trailUntil = this.clock + 0.06;
  }

  update(world: World, alpha: number, simTime: number, dt: number, settings: Settings): void {
    this.frame++;
    this.clock += dt;
    this.partsDrawn = 0;
    this.culled = 0;
    this.indexTelegraphs(world.telegraphs, simTime);
    const ents = world.entities;
    const c = this.cull;
    for (let i = 0; i < ents.length; i++) {
      const e = ents[i];
      if (e.vis.rig === 'none' || e.kind === 'prop') continue;
      if (c && e.kind !== 'player' && e.vis.rig !== 'projectile' && (e.pos.x < c.x0 || e.pos.x > c.x1 || e.pos.y < c.y0 || e.pos.y > c.y1)) {
        this.culled++;
        const cv = this.views.get(e.id);
        if (cv) { cv.seen = this.frame; hideView(cv); }
        continue;
      }
      let v = this.views.get(e.id);
      if (!v) v = this.create(e);
      v.seen = this.frame;
      this.updateView(v, e, alpha, simTime, dt, settings);
    }
    for (const [id, v] of this.views) if (v.seen !== this.frame) this.destroyView(id, v);
    if (this.pendingRise.size > 0) for (const [id, t] of this.pendingRise) if (simTime - t > 2) this.pendingRise.delete(id);
  }

  /** Wind-up progress of the newest live telegraph per owner (the husk claw pre-tell keys off it). */
  private indexTelegraphs(list: readonly Telegraph[], simTime: number): void {
    const m = this.teleProgress;
    m.clear();
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      const p = t.duration > 0 ? (simTime - t.start) / t.duration : 1;
      const prev = m.get(t.ownerId);
      if (prev === undefined || p < prev) m.set(t.ownerId, Math.max(0, Math.min(1, p)));
    }
  }

  private create(e: Entity): EntityView {
    const v = new EntityView(e.id, this.shadowTex);
    v.born = this.clock;
    this.d.shadows.addChild(v.shadow);
    const pr = this.pendingRise.get(e.id);
    if (pr !== undefined) { v.riseStart = pr; this.pendingRise.delete(e.id); }
    v.facing = e.facing;
    v.hasFacing = true;
    v.wx = e.pos.x; v.wy = e.pos.y;
    if (e.vis.rig === 'projectile') createProjectileView(v, e, this.d.bank, this.glowTex, this.d.sorted, this.d.emissive);
    this.views.set(e.id, v);
    return v;
  }

  private ensureRig(v: EntityView, e: Entity): void {
    const rig = e.vis.rig as Exclude<Entity['vis']['rig'], 'projectile' | 'none'>;
    const key = equipmentKey(rig, e.vis.equipment);
    if (key === v.specKey && v.rig) return;
    v.specKey = key;
    v.spec = rigSpec(rig, e.vis.equipment);
    v.height = v.spec.height;
    if (!v.rig) {
      v.rig = new RigView(this.d.bank, v.spec, JOINT_COUNT);
      // The player's figure carries a warm back-light rim so the dark cloak reads against dark stone.
      if (e.kind === 'player') v.rig.setRim(PLAYER_RIM);
      else if (e.rank === 'boss') v.rig.setRim(BOSS_RIM);
      this.d.sorted.addChild(v.rig.root);
    } else v.rig.setSpec(v.spec);
    for (const g of v.glows) g.destroy();
    v.glows = v.spec.glows.map((gd) => {
      const s = new Sprite(this.glowTex);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.tint = gd.color;
      this.d.emissive.addChild(s);
      return s;
    });
  }

  private updateView(v: EntityView, e: Entity, alpha: number, simTime: number, dt: number, settings: Settings): void {
    const px = e.prevPos.x + (e.pos.x - e.prevPos.x) * alpha;
    const py = e.prevPos.y + (e.pos.y - e.prevPos.y) * alpha;
    v.vx = (e.pos.x - e.prevPos.x) / SIM_STEP;
    v.vy = (e.pos.y - e.prevPos.y) / SIM_STEP;
    // Height is interpolated too: at 120 Hz a leap arc would otherwise stair-step every other frame.
    v.wx = px; v.wy = py; v.z = e.prevZ === undefined ? e.z : e.prevZ + (e.z - e.prevZ) * alpha;
    v.ix = (px - py) * ISO_X;
    v.iy = (px + py) * ISO_Y;
    if (e.vis.rig === 'projectile') { updateProjectileView(v, e, dt, this.clock, this.d.emit, this.d.lights); return; }
    this.ensureRig(v, e);
    const rig = v.rig as RigView;
    const spec = v.spec as RigSpec;

    // Facing: fast exponential turn toward the sim facing.
    let df = e.facing - v.facing;
    df = Math.atan2(Math.sin(df), Math.cos(df));
    v.facing += df * (1 - Math.exp(-24 * dt));

    // Animation selection with death / rise overrides (and the Inc 3 presentation pose, which wins over both).
    let anim: RigAnim = e.vis.anim;
    let start = e.vis.animStart;
    let dur = e.vis.animDur;
    if (!e.alive) {
      if (v.deathStart < 0) v.deathStart = anim === 'death' ? start : simTime;
      if (anim !== 'death') { anim = 'death'; start = v.deathStart; dur = 0.9; }
    } else v.deathStart = -1;
    if (e.alive && v.riseStart >= 0) {
      if (anim === 'rise' || simTime - v.riseStart > 0.95) v.riseStart = -1;
      else { anim = 'rise'; start = v.riseStart; dur = 0.95; }
    }
    const t = Math.max(0, simTime - start);
    let u = dur > 0 ? Math.min(1, t / dur) : 1;
    const po = this.pose.id === e.id ? this.pose : null;
    if (po && po.anim) { anim = po.anim; u = Math.max(0, Math.min(1, po.u)); }
    // Husk claw pre-tell: while its claw telegraph is up, the wind-up pose follows the telegraph's
    // progress (claw raised within the first fifth whatever the wind-up length) and the eyes flare.
    const tell = e.alive && e.vis.rig === 'husk' ? this.teleProgress.get(e.id) : undefined;
    if (tell !== undefined && anim === 'windup') u = tell;
    const speed = Math.hypot(v.vx, v.vy);
    const sk = v.skel;
    if (spec.skel === 'humanoid') computeHumanoid(BODY_FOR_RIG[e.vis.rig] ?? HUMANOID_BODIES.husk, anim, u, anim === 'idle' || anim === 'run' || anim === 'charge' ? simTime - start + e.id * 0.37 : t, speed, sk);
    else {
      // Render-only poses exist for humanoids only; other skeletons keep the sim's anim.
      const simAnim: AnimName = anim === 'kneel' || anim === 'kneelRise' ? e.vis.anim : anim;
      if (spec.skel === 'hound') computeHound(simAnim, u, simAnim === 'idle' || simAnim === 'run' || simAnim === 'charge' ? t + e.id * 0.31 : t, speed, sk);
      else computeDummy(simAnim, u, t + e.id, sk);
    }
    if (tell !== undefined) sk.glow = Math.max(sk.glow, huskTell(tell));
    if (spec.glowBase !== undefined) sk.glow = Math.max(sk.glow, spec.glowBase);
    if (po && po.glow !== null) sk.glow = po.glow;

    // Flash, tint, corpse fade.
    const hf = e.vis.hitFlash;
    const flash = hf > 0 ? (settings.reducedFlashes ? 0.38 : 0.9) * Math.min(1, hf / 0.05) : 0;
    let tint = statusTint(e.vis.tint, e.statuses, this.clock);
    let fade = 1;
    if (!e.alive) {
      const since = simTime - (v.deathStart < 0 ? simTime : v.deathStart);
      tint = mixColor(tint, 0x6f6660, Math.min(1, Math.max(0, (since - 1) / 3)));
      if (Number.isFinite(e.removeAt)) fade = Math.max(0, Math.min(1, (e.removeAt - simTime) / 1.4));
    }
    const scale = CHAR_SCALE * e.vis.scale;
    const gold = e.kind === 'player' && e.alive ? this.riposteLevel(e.id) : 0;
    if (e.kind === 'player') {
      if (gold > 0) {
        const beat = 0.8 + 0.2 * Math.sin(this.clock * 14);
        rig.setRimLook(RIPOSTE_RIM.color, RIPOSTE_RIM.alpha * Math.min(1, 0.55 + 0.45 * gold) * beat, RIPOSTE_RIM.width);
      } else rig.setRimLook(PLAYER_RIM.color, PLAYER_RIM.alpha, PLAYER_RIM.width);
    }
    rig.update(sk, { facing: v.facing, flash, tint, fallDir: v.fallDir, time: this.clock, scale, alpha: fade });
    const visible = !v.gibbed && fade > 0.01;
    rig.root.visible = visible;
    rig.root.position.set(v.ix, v.iy - v.z * ISO_Z);
    const zi = depthKey(px, py, v.z) - (e.alive ? 0 : 0.45);
    if (rig.root.zIndex !== zi) rig.root.zIndex = zi;
    rig.setGroundClip(sk.sink > 0.002);
    if (visible) this.partsDrawn += spec.parts.length;

    // Shadow: shrinks and fades with height; grows in while rising.
    const sh = v.shadow;
    sh.visible = visible;
    if (visible) {
      const lift = 1 / (1 + v.z * 0.6);
      const r = spec.shadow * e.vis.scale * CHAR_SCALE * lift * (sk.sink > 0 ? Math.max(0.2, 1 - sk.sink / 1.5) : 1);
      sh.position.set(v.ix, v.iy);
      sh.scale.set((r * 2 * ISO_RX) / 64 * (1 + sk.fall * 0.6), (r * 2 * ISO_RX) / 64 * (1 + sk.fall * 0.2));
      sh.alpha = fade * lift * (e.alive ? 1 : 0.8);
    }

    // Additive glows at joints (cultist hands, staff orb, ascendant blade).
    for (let i = 0; i < spec.glows.length; i++) {
      const gd = spec.glows[i];
      const s = v.glows[i];
      const k = gd.fromGlow ? sk.glow : 1;
      const a = visible && (e.alive || (po !== null && po.glow !== null)) ? gd.alpha * k * fade : 0;
      s.visible = a > 0.01;
      if (!s.visible) continue;
      rig.jointLocal(gd.joint, tmpPt);
      const gx = rig.root.position.x + tmpPt.x, gy = rig.root.position.y + tmpPt.y;
      const flick = 0.85 + 0.15 * Math.sin(this.clock * 13 + i * 2.1 + e.id);
      s.position.set(gx, gy);
      s.scale.set((gd.size * ISO_RX * 2) / 64 * (0.8 + 0.4 * k) * flick);
      s.alpha = a;
      if (gd.light > 0) this.d.lights.push(gx, gy + 18, 1.6 + 1.2 * k, gd.color, gd.light * k * flick);
      if (gd.fromGlow && k > 0.6 && this.d.emit.rng.next() < dt * 10 * k) {
        // Rig-local joint → world space for the ember spawn.
        const jt = sk.joints[gd.joint];
        const cf = Math.cos(v.facing + sk.yaw), sf = Math.sin(v.facing + sk.yaw);
        this.d.emit.embers(px + (jt.x * cf - jt.y * sf) * scale, py + (jt.x * sf + jt.y * cf) * scale, v.z + jt.z * scale, 1, 0.08, gd.color, 1.2);
      }
    }

    // Elite / ascendant aura (gold while a riposte is armed).
    const auraColor = gold > 0 ? RIPOSTE_GOLD : e.vis.elite ? (e.vis.tint ?? 0xff3a20) : e.vis.equipment.aura === 'ascendant' ? 0xff7a2a : -1;
    if (auraColor >= 0 && visible && e.alive) {
      if (!v.aura) {
        v.aura = new Sprite(this.glowTex);
        v.aura.anchor.set(0.5);
        v.aura.blendMode = 'add';
        this.d.emissive.addChild(v.aura);
      }
      const pulse = 0.75 + 0.25 * Math.sin(this.clock * 2.6 + e.id);
      v.aura.visible = true;
      v.aura.tint = auraColor;
      v.aura.position.set(v.ix, v.iy - (v.z + spec.height * 0.45 * e.vis.scale) * ISO_Z);
      const s = (spec.height * e.vis.scale * CHAR_SCALE * ISO_Z * 1.25) / 64;
      v.aura.scale.set(s * 0.85, s * 1.15);
      v.aura.alpha = (gold > 0 ? 0.22 + 0.3 * gold : e.vis.elite ? 0.26 : 0.3) * pulse * fade;
      if (this.d.emit.rng.next() < dt * (gold > 0 ? 14 : e.vis.elite ? 4 : 9)) this.d.emit.embers(px, py, 0.3, 1, 0.45, auraColor, 1.4);
      if (gold > 0) this.d.lights.push(v.ix, v.iy - 0.9 * ISO_Z, 2.4, 0xffc860, 0.55 * gold);
      else if (e.vis.equipment.aura === 'ascendant') this.d.lights.push(v.ix, v.iy, 2.2, 0xff8a40, 0.35 * pulse);
    } else if (v.aura) v.aura.visible = false;

    // Status particles.
    if (e.alive && visible && e.statuses.length > 0) this.emitStatuses(v, e, px, py, dt, spec.height * e.vis.scale);

    // Afterimage trail.
    if (v.trailStyle && this.clock < v.trailUntil && visible) {
      v.ghostT -= dt;
      if (v.ghostT <= 0) {
        v.ghostT = v.trailStyle === 'dodge' ? 0.03 : 0.045;
        const col = v.trailStyle === 'dodge' ? 0x7ea6ff : v.trailStyle === 'leap' ? 0xff8a3a : 0xc0302a;
        this.d.ghosts.spawn(rig, col, v.trailStyle === 'dodge' ? 0.42 : 0.32, 0.28);
        if (v.trailStyle !== 'dodge') this.d.emit.streak(px, py, 0.6 + v.z, -v.vx * 0.3, -v.vy * 0.3, col, 0.22, 1.2);
      }
    } else if (v.trailStyle && this.clock >= v.trailUntil) v.trailStyle = null;

    // Health bar (positioned later in screen space by updateOverlays).
    // A boss's life is E's BossBar (SPEC §6.12): no floating bar over it.
    const showBars = e.team === 'enemy' && e.kind !== 'dummy' && !!e.health && e.rank !== 'boss';
    if (showBars && !v.bar) {
      v.bar = new HealthBar();
      this.d.overlay.addChild(v.bar.root);
    }
    if (v.bar) {
      const eliteName = e.vis.elite ? (e.name || 'Elite') : '';
      if (eliteName !== v.barElite) { v.barElite = eliteName; v.bar.setElite(eliteName || null, e.vis.tint ? mixColor(e.vis.tint, 0xffffff, 0.5) : 0xf0c060); }
    }
  }

  private emitStatuses(v: EntityView, e: Entity, x: number, y: number, dt: number, height: number): void {
    const em = this.d.emit;
    for (let i = 0; i < e.statuses.length; i++) {
      const s = e.statuses[i];
      const idx = STATUS_INDEX[s.id];
      if (idx === undefined) continue;
      const interval = statusEmitInterval(s.id);
      if (interval <= 0) continue;
      v.statusT[idx] -= dt;
      if (v.statusT[idx] > 0) continue;
      v.statusT[idx] = interval / Math.max(0.35, em.density);
      const z = v.z + height * (0.3 + em.rng.next() * 0.5);
      switch (s.id) {
        case 'burn':
          em.embers(x, y, z, 1, 0.3, COL.ember, 2);
          if (em.rng.chance(0.35)) em.fire(x, y, z - 0.3, 1, 0.2, 0.6);
          this.d.lights.push(v.ix, v.iy, 1.8, 0xff7a2a, 0.35);
          break;
        case 'bleed': em.drip(x, y, z); break;
        case 'poison': em.bubbles(x, y, z, COL.poison); break;
        case 'chill': em.motes(x, y, z - 0.2, 1, COL.frost, 0.35, 0.5); break;
        case 'shock': em.sparks(x, y, z, 0, 0, 2, COL.shock, 3); break;
        case 'stun': {
          const a = this.clock * 7 + v.id;
          em.motes(x + Math.cos(a) * 0.35, y + Math.sin(a) * 0.35, v.z + height + 0.15, 1, 0xfff0b0, 0.01, 0.05);
          break;
        }
        case 'enrage': em.embers(x, y, z, 1, 0.35, 0xff3a2a, 1.4); break;
        default: break;
      }
    }
  }

  /**
   * Position screen-space overlays (health bars, elite name plates) after the camera has moved.
   * @param targetId the target the HUD shows (−1 for none): only it, or an elite that just appeared,
   *   carries a name plate (nameplate.ts).
   */
  updateOverlays(world: World, cam: Camera, simTime: number, dt: number, targetId = -1): void {
    for (const v of this.views.values()) {
      if (!v.bar) continue;
      const e = world.get(v.id);
      if (!e || !e.health || !e.alive || v.gibbed) { v.plateA = 0; v.bar.update(1, 0, 0, 0, dt); continue; }
      const h = e.health;
      const since = simTime - h.lastDamagedAt;
      const damaged = h.hp < h.max && since >= 0 && since < 3;
      const showBar = damaged ? Math.min(1, (3 - since) / 0.5) : 0;
      v.plateA = easePlate(v.plateA, nameplateAlpha(e.vis.elite, e.id === targetId, this.clock - v.born), dt);
      const showLabel = v.plateA;
      cam.project(v.wx, v.wy, v.z + (v.height * e.vis.scale * CHAR_SCALE) + 0.28, scr);
      v.bar.root.position.set(Math.round(scr.x), Math.round(scr.y));
      v.bar.update(h.hp / Math.max(1, h.max), h.barrier / Math.max(1, h.max), showBar, showLabel, dt);
    }
  }

  get viewCount(): number { return this.views.size; }

  private destroyView(id: number, v: EntityView): void {
    v.rig?.destroy();
    v.proj?.destroy();
    v.projGlow?.destroy();
    v.shadow.destroy();
    for (const g of v.glows) g.destroy();
    v.aura?.destroy();
    v.bar?.destroy();
    this.views.delete(id);
  }

  /** 0..1 strength of the riposte look (fades in fast, out over the last 0.15 s). */
  private riposteLevel(id: number): number {
    const r = this.riposte.get(id);
    if (!r) return 0;
    if (this.clock >= r.until) { this.riposte.delete(id); return 0; }
    return Math.min(1, (this.clock - r.start) / 0.06, (r.until - this.clock) / 0.15);
  }

  clear(): void {
    for (const [id, v] of this.views) this.destroyView(id, v);
    this.pendingRise.clear();
    this.riposte.clear();
  }
}

/** Hide a culled view's sprites (its pose is not computed this frame). */
function hideView(v: EntityView): void {
  if (v.rig) v.rig.root.visible = false;
  v.shadow.visible = false;
  for (const g of v.glows) g.visible = false;
  if (v.aura) v.aura.visible = false;
}
