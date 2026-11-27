/**
 * RigView — runtime cut-out rig. Projects a Skeleton (rig-local 3D joints) through the iso projection
 * every frame, orients bone sprites between joints, swaps front/back textures by facing, mirrors for
 * screen-left facings, sorts parts by camera depth, and overlays white silhouettes for hit flashes.
 *
 * Coordinates: `root` sits at the entity's feet in iso-plane points; `body` holds the parts and carries
 * scale, squash, topple rotation and tremble.
 *
 * Optional rim (setRim): silhouette copies of every part, offset a point or two up and to the sides
 * and drawn behind the body, read as a thin back-light along the top and flanks of the figure — the
 * Revenant's dark cloak keeps an edge against dark walls and floor.
 */
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { AtlasEntry } from '../paint/atlas';
import { ISO_X, ISO_Y, ISO_Z } from '../constants';
import { PX } from '../art/kit';
import type { Skeleton } from './skeleton';
import type { PartDef, RigSpec } from './specs';

export interface TextureLookup { entry(key: string): AtlasEntry | null }

interface PartRT {
  def: PartDef;
  sprite: Sprite;
  flash: Sprite;
  front: AtlasEntry | null;
  back: AtlasEntry | null;
  side: AtlasEntry | null;
  frontOpen: AtlasEntry | null;
  sideOpen: AtlasEntry | null;
}

export interface RigFrame {
  /** Smoothed facing in world radians. */
  facing: number;
  /** 0..1 white overlay strength. */
  flash: number;
  tint: number;
  /** ±1: direction (screen x) the body topples when dying. */
  fallDir: number;
  /** Seconds, for tremble noise. */
  time: number;
  /** Final uniform scale (CHAR_SCALE × vis.scale). */
  scale: number;
  alpha: number;
}

const HALF_PI = Math.PI / 2;
const DEPTH_Z = 0.05;

/**
 * Rim offsets in iso-plane points (≈ screen points at zoom 1): up-left, up-right, up. The copies peek
 * out along the top and upper flanks only — a back-light, not a sticker outline.
 */
const RIM_OFFSETS: readonly number[] = [-1.1, -0.8, 1.1, -0.8, 0, -1.4];

export interface RimStyle { color: number; alpha: number; /** Offset multiplier (1 ≈ 1.5 pt). */ width: number }

export class RigView {
  readonly root = new Container();
  readonly body = new Container();
  spec: RigSpec;
  private parts: PartRT[] = [];
  private riseMask: Graphics | null = null;
  /** Body-local projected joint positions (x, y pairs). */
  readonly jx: Float32Array;
  readonly jy: Float32Array;
  /** Current body transform (for mapping joints into the iso plane). */
  private bodyRot = 0;
  private bodySx = 1;
  private bodySy = 1;
  private bodyX = 0;
  private bodyY = 0;
  private rim: Container | null = null;
  private rimSprites: Sprite[] = [];
  private rimStyle: RimStyle | null = null;

  constructor(private readonly bank: TextureLookup, spec: RigSpec, jointCount: number) {
    this.spec = spec;
    this.jx = new Float32Array(jointCount);
    this.jy = new Float32Array(jointCount);
    this.body.sortableChildren = true;
    this.root.addChild(this.body);
    this.setSpec(spec);
  }

  setSpec(spec: RigSpec): void {
    this.spec = spec;
    for (const p of this.parts) { p.sprite.destroy(); p.flash.destroy(); }
    this.parts = [];
    for (const def of spec.parts) {
      const front = this.bank.entry(def.views ? `${def.tex}.f` : def.tex);
      const back = def.views ? this.bank.entry(`${def.tex}.b`) : null;
      const side = def.profile ? this.bank.entry(`${def.tex}.s`) : null;
      const frontOpen = def.profile ? this.bank.entry(`${def.tex}.fo`) : null;
      const sideOpen = def.profile ? this.bank.entry(`${def.tex}.so`) : null;
      const sprite = new Sprite(front?.texture ?? Texture.EMPTY);
      const flash = new Sprite(front?.silhouette ?? Texture.EMPTY);
      flash.visible = false;
      this.body.addChild(sprite, flash);
      this.parts.push({ def, sprite, flash, front, back, side, frontOpen, sideOpen });
    }
    if (this.rimStyle) this.buildRim();
  }

  /** Turn the back-light rim on (style) or off (null). */
  setRim(style: RimStyle | null): void {
    this.rimStyle = style ? { ...style } : null;
    if (!style) {
      this.rim?.destroy({ children: true });
      this.rim = null;
      this.rimSprites = [];
      return;
    }
    this.buildRim();
  }

  /** Change the rim's colour, opacity and width in place (no sprite rebuild; no-op without a rim). */
  setRimLook(color: number, alpha: number, width: number): void {
    const st = this.rimStyle;
    if (!st) return;
    st.color = color;
    st.alpha = alpha;
    st.width = width;
  }

  private buildRim(): void {
    if (!this.rim) {
      this.rim = new Container();
      this.root.addChildAt(this.rim, 0);
    }
    for (const s of this.rimSprites) s.destroy();
    this.rimSprites = [];
    const k = RIM_OFFSETS.length / 2;
    for (let i = 0; i < this.parts.length * k; i++) {
      const s = new Sprite(Texture.EMPTY);
      this.rim.addChild(s);
      this.rimSprites.push(s);
    }
  }

  private updateRim(): void {
    const rim = this.rim, st = this.rimStyle;
    if (!rim || !st) return;
    rim.position.copyFrom(this.body.position);
    rim.scale.copyFrom(this.body.scale);
    rim.rotation = this.body.rotation;
    rim.alpha = this.body.alpha * st.alpha;
    // Offsets are wanted in iso points; undo the body transform (rotation, then scale).
    const c = Math.cos(-this.bodyRot), sn = Math.sin(-this.bodyRot);
    const sx = this.bodySx || 1, sy = this.bodySy || 1;
    const k = RIM_OFFSETS.length / 2;
    let n = 0;
    for (const part of this.parts) {
      const src = part.sprite;
      const tex = part.flash.texture;
      for (let j = 0; j < k; j++) {
        const s = this.rimSprites[n++];
        if (!s) continue;
        if (tex === Texture.EMPTY) { s.visible = false; continue; }
        s.visible = true;
        if (s.texture !== tex) s.texture = tex;
        s.anchor.copyFrom(src.anchor);
        const ox = RIM_OFFSETS[j * 2] * st.width, oy = RIM_OFFSETS[j * 2 + 1] * st.width;
        s.position.set(src.position.x + (ox * c - oy * sn) / sx, src.position.y + (ox * sn + oy * c) / sy);
        s.rotation = src.rotation;
        s.scale.copyFrom(src.scale);
        s.tint = st.color;
      }
    }
  }

  /** Clip everything below the ground line (used while rising out of the earth). */
  setGroundClip(on: boolean): void {
    if (on && !this.riseMask) {
      const g = new Graphics();
      g.rect(-160, -320, 320, 322).fill(0xffffff);
      this.root.addChild(g);
      this.root.mask = g;
      this.riseMask = g;
    } else if (!on && this.riseMask) {
      this.root.mask = null;
      this.riseMask.destroy();
      this.riseMask = null;
    }
  }

  /** Map a joint to iso-plane coordinates relative to the rig root (valid after update()). */
  jointLocal(j: number, out: { x: number; y: number }): { x: number; y: number } {
    const px = this.jx[j] * this.bodySx, py = this.jy[j] * this.bodySy;
    const c = Math.cos(this.bodyRot), s = Math.sin(this.bodyRot);
    out.x = this.bodyX + px * c - py * s;
    out.y = this.bodyY + px * s + py * c;
    return out;
  }

  update(sk: Skeleton, f: RigFrame): void {
    const yaw = f.facing + sk.yaw;
    const cf = Math.cos(yaw), sf = Math.sin(yaw);
    const front = cf + sf > -0.05;
    const sdx = cf - sf, sdy = (cf + sf) * 0.5;
    const sl = Math.hypot(sdx, sdy) || 1;
    const sideness = Math.abs(sdx / sl);
    const mirror = sdx < 0 ? -1 : 1;
    const sink = sk.sink;
    const jo = sk.joints;

    // Project all joints once.
    for (let i = 0; i < jo.length; i++) {
      const p = jo[i];
      const wx = p.x * cf - p.y * sf;
      const wy = p.x * sf + p.y * cf;
      this.jx[i] = (wx - wy) * ISO_X;
      this.jy[i] = (wx + wy) * ISO_Y - (p.z - sink) * ISO_Z;
    }

    // Torso tilt (screen rotation of the spine) drives billboard tilt.
    let torsoRot = 0;
    for (const part of this.parts) {
      if (part.def.id === 'torso' && part.def.b !== null) {
        const dx = this.jx[part.def.b] - this.jx[part.def.a], dy = this.jy[part.def.b] - this.jy[part.def.a];
        torsoRot = Math.atan2(dy, dx) - HALF_PI;
        break;
      }
    }

    const tint = f.tint;
    for (const part of this.parts) {
      const d = part.def;
      const s = part.sprite;
      const pa = jo[d.a];
      let depth: number;
      let tex: AtlasEntry | null = front ? part.front : part.back ?? part.front;
      let sx = mirror * (1 - d.squash * sideness);
      let sy = 1;
      let rot = 0;
      const ax = this.jx[d.a], ay = this.jy[d.a];
      if (d.b !== null) {
        const pb = jo[d.b];
        const bx = this.jx[d.b], by = this.jy[d.b];
        const dx = bx - ax, dy = by - ay;
        const plen = Math.hypot(dx, dy);
        rot = Math.atan2(dy, dx) - HALF_PI;
        sy = plen / (d.len * PX);
        if (sy < 0.02) sy = 0.02;
        const mx = (pa.x + pb.x) * 0.5, my = (pa.y + pb.y) * 0.5, mz = (pa.z + pb.z) * 0.5;
        depth = (mx * cf - my * sf) + (mx * sf + my * cf) + mz * DEPTH_Z;
      } else {
        depth = (pa.x * cf - pa.y * sf) + (pa.x * sf + pa.y * cf) + pa.z * DEPTH_Z;
        if (d.tilt) rot = torsoRot * d.tilt + (d.id === 'head' ? sk.headTilt * 0.25 * mirror : 0);
        if (d.plate !== undefined) {
          // Flat plate facing its normal: front when the normal faces the camera; narrows edge-on.
          const pn = jo[d.plate];
          const nx = pn.x - pa.x, ny = pn.y - pa.y;
          const wnx = nx * cf - ny * sf, wny = nx * sf + ny * cf;
          const nl = Math.hypot(wnx, wny) || 1;
          const along = (wnx - wny) / (nl * Math.SQRT2);
          tex = wnx + wny > 0 ? part.front : part.back ?? part.front;
          sx = (along < 0 ? -1 : 1) * Math.max(0.42, Math.sqrt(Math.max(0, 1 - along * along)));
        } else if (d.profile) {
          // Beast head: profile when side-on, front/back otherwise, open maw variants.
          const open = sk.open > 0.45;
          if (sideness > 0.6) tex = (open ? part.sideOpen : null) ?? part.side ?? part.front;
          else if (front) tex = (open ? part.frontOpen : null) ?? part.front;
          else tex = part.back ?? part.front;
        }
      }
      if (tex) {
        if (s.texture !== tex.texture) {
          s.texture = tex.texture;
          s.anchor.set(tex.ax, tex.ay);
          part.flash.texture = tex.silhouette ?? Texture.EMPTY;
          part.flash.anchor.set(tex.ax, tex.ay);
        }
      }
      s.position.set(ax, ay);
      s.rotation = rot;
      s.scale.set(sx, sy);
      s.tint = tint;
      const z = depth + d.bias;
      if (s.zIndex !== z) s.zIndex = z;
      const fl = part.flash;
      if (f.flash > 0.01) {
        fl.visible = true;
        fl.position.set(ax, ay);
        fl.rotation = rot;
        fl.scale.set(sx, sy);
        fl.alpha = f.flash;
        fl.zIndex = z + 0.0005;
      } else if (fl.visible) fl.visible = false;
    }

    // Body transform: scale, squash, topple, tremble.
    const scale = f.scale;
    this.bodySx = scale;
    this.bodySy = scale * sk.squash;
    this.bodyRot = sk.fall * 1.42 * f.fallDir;
    const tr = sk.tremble * PX * scale;
    this.bodyX = tr > 0 ? Math.sin(f.time * 61) * tr : 0;
    this.bodyY = (tr > 0 ? Math.cos(f.time * 47) * tr * 0.5 : 0) + sk.fall * 3 * scale;
    this.body.scale.set(this.bodySx, this.bodySy);
    this.body.rotation = this.bodyRot;
    this.body.position.set(this.bodyX, this.bodyY);
    this.body.alpha = f.alpha * sk.alpha;
    if (this.rim) this.updateRim();
  }

  /**
   * Copy the current pose as silhouettes into `target` (reusing `pool` sprites). Returns the number of
   * sprites used. The target container receives the body transform.
   */
  snapshot(target: Container, pool: Sprite[]): number {
    const ordered = this.parts.slice().sort((a, b) => a.sprite.zIndex - b.sprite.zIndex);
    let n = 0;
    for (const part of ordered) {
      const src = part.sprite;
      if (!src.visible || part.flash.texture === Texture.EMPTY) continue;
      let s = pool[n];
      if (!s) { s = new Sprite(); pool.push(s); }
      if (s.parent !== target) target.addChild(s);
      s.visible = true;
      s.texture = part.flash.texture;
      s.anchor.copyFrom(src.anchor);
      s.position.copyFrom(src.position);
      s.rotation = src.rotation;
      s.scale.copyFrom(src.scale);
      target.setChildIndex(s, Math.min(n, target.children.length - 1));
      n++;
    }
    for (let i = n; i < pool.length; i++) pool[i].visible = false;
    target.scale.copyFrom(this.body.scale);
    target.rotation = this.body.rotation;
    target.position.copyFrom(this.body.position);
    return n;
  }

  destroy(): void {
    this.setGroundClip(false);
    this.root.destroy({ children: true });
    this.parts = [];
  }
}
