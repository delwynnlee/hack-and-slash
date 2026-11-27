/**
 * EntityView — per-entity presentation state owned by EntityLayer: the rig or projectile sprites,
 * blob shadow, glows, aura, health bar, smoothed facing and the transient state of death, rise,
 * gib and trail effects.
 */
import { Sprite, type Texture } from 'pixi.js';
import type { RigView } from '../rig/RigView';
import { createSkeleton, type Skeleton } from '../rig/skeleton';
import type { RigSpec } from '../rig/specs';
import type { HealthBar } from './HealthBar';

export const STATUS_COUNT = 11;
export const STATUS_INDEX: Record<string, number> = { bleed: 0, burn: 1, poison: 2, chill: 3, shock: 4, slow: 5, stun: 6, vulnerable: 7, fortify: 8, enrage: 9, weaken: 10 };

export class EntityView {
  rig: RigView | null = null;
  spec: RigSpec | null = null;
  specKey = '';
  readonly skel: Skeleton = createSkeleton();
  proj: Sprite | null = null;
  projGlow: Sprite | null = null;
  shadow: Sprite;
  glows: Sprite[] = [];
  aura: Sprite | null = null;
  bar: HealthBar | null = null;
  barElite = '';
  facing = 0;
  hasFacing = false;
  fallDir = 1;
  gibbed = false;
  riseStart = -1;
  deathStart = -1;
  seen = 0;
  /** EntityLayer clock when the view was created (elite name plates show briefly after spawning). */
  born = 0;
  /** Current elite name-plate opacity (eased). */
  plateA = 0;
  wx = 0; wy = 0; z = 0;
  ix = 0; iy = 0;
  vx = 0; vy = 0;
  height = 1.8;
  readonly statusT = new Float32Array(STATUS_COUNT);
  trailStyle: 'leap' | 'charge' | 'dodge' | null = null;
  trailUntil = 0;
  ghostT = 0;
  projTrailT = 0;

  constructor(readonly id: number, shadowTex: Texture) {
    this.shadow = new Sprite(shadowTex);
    this.shadow.anchor.set(0.5);
  }
}
