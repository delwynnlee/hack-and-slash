/**
 * Projectile visuals: per-type body sprite (alpha-blended and depth-sorted, or additive), glow, light
 * and trail particles (firebolt flames and smoke, blood-orb drips, spectral-blade and bone-shard streaks).
 */
import { Sprite, type Container, type Texture } from 'pixi.js';
import type { Entity, ProjectileVisual } from '../../sim/types';
import { ISO_RX, ISO_X, ISO_Y, ISO_Z } from '../constants';
import type { Emitters } from '../fx/Emitters';
import { depthKey } from '../iso';
import type { LightBuffer } from '../lighting/Lighting';
import type { TextureBank } from '../paint/bank';
import type { EntityView } from './EntityView';

const PROJ: Record<ProjectileVisual, { tex: string; glow: number; glowSize: number; light: number; lightR: number; z: number; additive: boolean; scale: number }> = {
  firebolt: { tex: 'fx.glow', glow: 0xff6a1a, glowSize: 1.3, light: 0.95, lightR: 2.8, z: 0.95, additive: true, scale: 0.42 },
  bone_shard: { tex: 'fx.shard', glow: 0xe8e0c8, glowSize: 0.5, light: 0.15, lightR: 1.2, z: 0.9, additive: false, scale: 1.1 },
  blood_orb: { tex: 'fx.orb', glow: 0xc01020, glowSize: 1, light: 0.6, lightR: 2.2, z: 0.95, additive: false, scale: 1 },
  spectral_blade: { tex: 'fx.blade', glow: 0xa8c8ff, glowSize: 0.9, light: 0.5, lightR: 2, z: 0.9, additive: true, scale: 1.2 },
};

/** Create the body + glow sprites for a projectile view. */
export function createProjectileView(v: EntityView, e: Entity, bank: TextureBank, glowTex: Texture, sorted: Container, emissive: Container): void {
  const def = PROJ[e.vis.projectile ?? 'firebolt'];
  v.proj = new Sprite(bank.tex(def.tex));
  v.proj.anchor.copyFrom(v.proj.texture.defaultAnchor ?? { x: 0.5, y: 0.5 });
  v.proj.scale.set(def.scale);
  if (def.additive) { v.proj.blendMode = 'add'; emissive.addChild(v.proj); } else sorted.addChild(v.proj);
  v.projGlow = new Sprite(glowTex);
  v.projGlow.anchor.set(0.5);
  v.projGlow.blendMode = 'add';
  v.projGlow.tint = def.glow;
  emissive.addChild(v.projGlow);
  v.shadow.alpha = 0.5;
}

/** Per-frame projectile update (position, orientation, glow, light, trail). */
export function updateProjectileView(v: EntityView, e: Entity, dt: number, clock: number, emit: Emitters, lights: LightBuffer): void {
  const vis = e.vis.projectile ?? 'firebolt';
  const def = PROJ[vis];
  const z = e.z > 0.05 ? e.z : def.z;
  const sx = v.ix, sy = v.iy - z * ISO_Z;
  const svx = (v.vx - v.vy) * ISO_X, svy = (v.vx + v.vy) * ISO_Y;
  const ang = Math.hypot(svx, svy) > 1e-3 ? Math.atan2(svy, svx) : (Math.cos(e.facing) - Math.sin(e.facing) >= 0 ? 0 : Math.PI);
  const p = v.proj as Sprite;
  p.position.set(sx, sy);
  p.rotation = vis === 'firebolt' || vis === 'blood_orb' ? 0 : ang;
  if (vis === 'firebolt') {
    const fl = 0.9 + 0.1 * Math.sin(clock * 40 + v.id);
    p.tint = 0xffd08a;
    p.scale.set(def.scale * fl);
  }
  if (!def.additive) p.zIndex = depthKey(v.wx, v.wy, z);
  const g = v.projGlow as Sprite;
  g.position.set(sx, sy);
  g.scale.set((def.glowSize * ISO_RX * 2) / 64 * (0.9 + 0.1 * Math.sin(clock * 25 + v.id)));
  g.alpha = vis === 'bone_shard' ? 0.25 : 0.75;
  v.shadow.position.set(v.ix, v.iy);
  v.shadow.scale.set(0.35, 0.35);
  v.shadow.alpha = 0.45;
  lights.push(v.ix, v.iy, def.lightR, def.glow, def.light);
  // Trails.
  v.projTrailT -= dt;
  if (v.projTrailT <= 0) {
    v.projTrailT = 0.016;
    const em = emit;
    const bx = v.wx, by = v.wy;
    switch (vis) {
      case 'firebolt':
        em.fire(bx, by, z - 0.15, 1, 0.08, 0.7);
        if (em.rng.chance(0.4)) em.smoke(bx, by, z, 1, 0.1, 0x2a2220, 0.35);
        break;
      case 'blood_orb':
        if (em.rng.chance(0.5)) em.drip(bx, by, z);
        em.flash(bx, by, z, 0.5, 0x8a0a14, 0.2, 0.5);
        break;
      case 'spectral_blade':
        em.streak(bx, by, z, -v.vx * 0.2, -v.vy * 0.2, 0xa8c8ff, 0.18, 1);
        break;
      case 'bone_shard':
        if (em.rng.chance(0.5)) em.streak(bx, by, z, -v.vx * 0.15, -v.vy * 0.15, 0xd8d0c0, 0.14, 0.7);
        break;
    }
  }
}
