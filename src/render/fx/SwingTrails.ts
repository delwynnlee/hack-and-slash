/**
 * Weapon swing ribbons: pooled additive meshes that sweep along the weapon arc (sweep, overhead, spin,
 * thrust) in world space and are re-projected every frame. The ribbon texture fades tail → head along
 * u and brightens toward the outer (blade-tip) edge along v.
 *
 * A swing that connects (FxDirector sees a hit from the same owner shortly after the ribbon spawns)
 * is "struck": a white-hot core ribbon sharing the same geometry lights up over it, it lingers a
 * little longer and widens slightly (creative direction D7: hits must look heavy in stills too).
 */
import { Container, Mesh, MeshSimple, type Texture } from 'pixi.js';
import { ISO_X, ISO_Y, ISO_Z } from '../constants';

const SEG = 22;
const TAU = Math.PI * 2;

export type SwingStyle = 'sweep' | 'thrust' | 'spin' | 'overhead';

/** Extra life (s) and core opacity of a ribbon whose swing connected. */
export const STRUCK_EXTRA_LIFE = 0.1;
export const STRUCK_CORE_ALPHA = 0.85;
const STRUCK_CORE_TINT = 0xfff2dc;

interface Trail {
  mesh: MeshSimple;
  /** White-hot overlay sharing the ribbon's geometry, shown when the swing connected. */
  core: Mesh;
  serial: number;
  struck: boolean;
  /** Radius widening applied to a struck ribbon (1 = none). */
  widen: number;
  verts: Float32Array;
  active: boolean;
  t: number;
  life: number;
  sweep: number;
  style: SwingStyle;
  x: number; y: number; z: number;
  facing: number;
  half: number;
  radius: number;
  /** +1: angles increase over the swing, −1: decrease. */
  dir: number;
}

export class SwingTrails {
  readonly container = new Container();
  private pool: Trail[] = [];
  private cap = 8;
  private serial = 0;

  constructor(private readonly tex: Texture) {}

  setCap(cap: number): void { this.cap = cap; }

  private make(): Trail {
    const verts = new Float32Array((SEG + 1) * 4);
    const uvs = new Float32Array((SEG + 1) * 4);
    const idx = new Uint32Array(SEG * 6);
    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG;
      uvs[i * 4] = u; uvs[i * 4 + 1] = 0.02;
      uvs[i * 4 + 2] = u; uvs[i * 4 + 3] = 0.98;
    }
    for (let i = 0; i < SEG; i++) {
      const a = i * 2;
      idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
    }
    const mesh = new MeshSimple({ texture: this.tex, vertices: verts, uvs, indices: idx });
    mesh.autoUpdate = false;
    mesh.blendMode = 'add';
    mesh.visible = false;
    const core = new Mesh({ geometry: mesh.geometry, texture: this.tex });
    core.blendMode = 'add';
    core.tint = STRUCK_CORE_TINT;
    core.visible = false;
    this.container.addChild(mesh, core);
    return { mesh, core, serial: 0, struck: false, widen: 1, verts: mesh.vertices as Float32Array, active: false, t: 0, life: 0.3, sweep: 0.12, style: 'sweep', x: 0, y: 0, z: 0, facing: 0, half: 1, radius: 2, dir: 1 };
  }

  /** Spawn a ribbon; returns its serial (pass it to `strike` when the swing connects). */
  spawn(style: SwingStyle, x: number, y: number, facing: number, halfAngle: number, radius: number, color: number, dir: number, heavy: boolean): number {
    let tr = this.pool.find((p) => !p.active);
    if (!tr) {
      if (this.pool.length >= this.cap) {
        tr = this.pool.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
      } else {
        tr = this.make();
        this.pool.push(tr);
      }
    }
    tr.active = true;
    tr.t = 0;
    tr.style = style;
    tr.x = x; tr.y = y;
    tr.facing = facing;
    tr.half = Math.max(0.2, halfAngle);
    tr.radius = radius;
    tr.dir = dir >= 0 ? 1 : -1;
    tr.sweep = style === 'spin' ? 0.22 : style === 'overhead' ? 0.13 : style === 'thrust' ? 0.07 : 0.11;
    tr.life = tr.sweep + (heavy ? 0.26 : 0.2);
    tr.z = style === 'spin' ? 0.55 : 0.7;
    tr.mesh.tint = color;
    tr.mesh.visible = true;
    tr.core.visible = false;
    tr.struck = false;
    tr.widen = 1;
    tr.serial = ++this.serial;
    return tr.serial;
  }

  /**
   * The swing with this serial connected: light its white-hot core (once). `tint` recolours a ribbon
   * that is already struck or not (a spent riposte turns the whole ribbon gold). Returns false if the
   * ribbon is gone.
   */
  strike(serial: number, tint?: number): boolean {
    for (const tr of this.pool) {
      if (!tr.active || tr.serial !== serial) continue;
      if (tint !== undefined) { tr.mesh.tint = tint; tr.core.tint = tint; }
      if (tr.struck) return true;
      tr.struck = true;
      tr.life += STRUCK_EXTRA_LIFE;
      tr.widen = 1.08;
      if (tint === undefined) tr.core.tint = STRUCK_CORE_TINT;
      tr.core.visible = true;
      return true;
    }
    return false;
  }

  update(dt: number): void {
    for (const tr of this.pool) {
      if (!tr.active) continue;
      tr.t += dt;
      if (tr.t >= tr.life) { tr.active = false; tr.mesh.visible = false; tr.core.visible = false; continue; }
      const head = Math.min(1, tr.t / tr.sweep);
      const he = 1 - (1 - head) * (1 - head);
      const tail = Math.max(0, (tr.t - tr.sweep * 0.35) / (tr.life - tr.sweep * 0.35));
      const te = tail * tail;
      const fade = 1 - Math.max(0, (tr.t - tr.sweep) / (tr.life - tr.sweep));
      tr.mesh.alpha = Math.min(1, Math.max(0, fade) * 1.15);
      if (tr.struck) tr.core.alpha = STRUCK_CORE_ALPHA * Math.max(0, fade);
      this.build(tr, te, he);
      tr.mesh.geometry.getBuffer('aPosition').update();
    }
  }

  /** Fill vertices between normalised arc positions s0 (tail) and s1 (head). */
  private build(tr: Trail, s0: number, s1: number): void {
    const v = tr.verts;
    const cf = Math.cos(tr.facing), sf = Math.sin(tr.facing);
    const radius = tr.radius * tr.widen;
    for (let i = 0; i <= SEG; i++) {
      const s = s0 + (s1 - s0) * (i / SEG);
      let ix0: number, iy0: number, ix1: number, iy1: number;
      if (tr.style === 'overhead') {
        // Vertical arc in the facing plane: behind-over-front, inner radius 35 %.
        const th = (110 - 125 * s) * Math.PI / 180;
        const r1 = radius * 0.95, r0 = radius * 0.35;
        const f1 = Math.cos(th) * r1, z1 = Math.sin(th) * r1 * 0.75 + 0.9;
        const f0 = Math.cos(th) * r0, z0 = Math.sin(th) * r0 * 0.75 + 0.9;
        const ax = tr.x + cf * f1, ay = tr.y + sf * f1, bx = tr.x + cf * f0, by = tr.y + sf * f0;
        ix1 = (ax - ay) * ISO_X; iy1 = (ax + ay) * ISO_Y - Math.max(0.02, z1) * ISO_Z;
        ix0 = (bx - by) * ISO_X; iy0 = (bx + by) * ISO_Y - Math.max(0.02, z0) * ISO_Z;
      } else if (tr.style === 'thrust') {
        const along = 0.3 + (radius - 0.3) * s;
        const nx = -sf * 0.16, ny = cf * 0.16;
        const ax = tr.x + cf * along + nx, ay = tr.y + sf * along + ny;
        const bx = tr.x + cf * along - nx, by = tr.y + sf * along - ny;
        ix1 = (ax - ay) * ISO_X; iy1 = (ax + ay) * ISO_Y - tr.z * ISO_Z;
        ix0 = (bx - by) * ISO_X; iy0 = (bx + by) * ISO_Y - tr.z * ISO_Z;
      } else {
        const span = tr.style === 'spin' ? TAU * 1.05 : tr.half * 2;
        const start = tr.style === 'spin' ? tr.facing : tr.facing - tr.half * tr.dir;
        const a = start + span * s * tr.dir;
        const ca = Math.cos(a), sa = Math.sin(a);
        const r1 = radius, r0 = radius * 0.42;
        const lift = Math.sin(s * Math.PI) * 0.15;
        ix1 = (ca - sa) * r1 * ISO_X + (tr.x - tr.y) * ISO_X;
        iy1 = (ca + sa) * r1 * ISO_Y + (tr.x + tr.y) * ISO_Y - (tr.z + lift) * ISO_Z;
        ix0 = (ca - sa) * r0 * ISO_X + (tr.x - tr.y) * ISO_X;
        iy0 = (ca + sa) * r0 * ISO_Y + (tr.x + tr.y) * ISO_Y - (tr.z + 0.08) * ISO_Z;
      }
      const k = i * 4;
      v[k] = ix0; v[k + 1] = iy0; v[k + 2] = ix1; v[k + 3] = iy1;
    }
  }

  get count(): number { return this.pool.reduce((n, t) => n + (t.active ? 1 : 0), 0); }

  clear(): void { for (const t of this.pool) { t.active = false; t.mesh.visible = false; t.core.visible = false; } }

  destroy(): void { this.container.destroy({ children: true }); this.pool = []; }
}
