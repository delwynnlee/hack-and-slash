/**
 * ImpactMarks — short-lived impact marks:
 *   - hot cracks (`container`, additive, on the ground layer under the bodies; FxDirector lights them
 *     with a lingering ember light so they read on dark stone): a glowing crack web under a Sundering
 *     Slam / Ruinous Leap landing that cools from gold through ember to nothing over HOT_CRACK_LIFE (the
 *     dark crack decal under it lingers a little longer in Decals) — creative direction D7;
 *   - slashes (`air`, normal blend, drawn after the swing ribbons and additive sparks so a white-hot
 *     ribbon cannot wash them out): a crisp tapered gold slash across a spent riposte's crit (D2).
 * Textures are painted once here (owned, destroyed with the marks); sprites are pooled.
 */
import { Container, Sprite, Texture } from 'pixi.js';
import { ISO_RX, ISO_X, ISO_Y, ISO_Z } from '../constants';
import { artRng, createPaint } from '../paint/canvas';

/** Seconds a hot crack takes to cool to nothing. */
export const HOT_CRACK_LIFE = 1.5;
const SLASH_LIFE = 0.34;

interface Mark {
  s: Sprite;
  kind: 'crack' | 'slash';
  life: number;
  max: number;
  /** Footprint scale (crack) or full length scale (slash). */
  k: number;
  color: number;
  a0: number;
}

/** Colour of a cooling crack at normalised age t (0 = fresh, 1 = cold). Pure. */
export function crackHeat(t: number): { color: number; alpha: number } {
  const u = Math.max(0, Math.min(1, t));
  // white-gold → ember orange → deep red
  const stops: [number, number][] = [[0, 0xffd890], [0.22, 0xff9a3a], [0.6, 0xd0401a], [1, 0x601008]];
  let i = 0;
  while (i < stops.length - 2 && u > stops[i + 1][0]) i++;
  const [t0, c0] = stops[i], [t1, c1] = stops[i + 1];
  const k = Math.max(0, Math.min(1, (u - t0) / (t1 - t0)));
  const mix = (sh: number): number => Math.round(((c0 >> sh) & 255) + (((c1 >> sh) & 255) - ((c0 >> sh) & 255)) * k);
  const color = (mix(16) << 16) | (mix(8) << 8) | mix(0);
  const alpha = 0.85 * (u < 0.08 ? 0.75 + 0.25 * (u / 0.08) : Math.pow(1 - (u - 0.08) / 0.92, 1.3));
  return { color, alpha: Math.max(0, Math.min(1, alpha)) };
}

/** Hot-crack texture size (texels); the web is drawn with thin strokes so it stays crisp when scaled. */
const CRACK_TEX = 256;

function paintHotCrack(seed: string, branches: number): HTMLCanvasElement {
  const size = CRACK_TEX;
  const p = createPaint(size, size, 1);
  const { ctx } = p;
  const rng = artRng(seed);
  const c = size / 2;
  // Soft heat under the centre.
  const g = ctx.createRadialGradient(c, c, 0, c, c, c * 0.42);
  g.addColorStop(0, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const lines: number[][] = [];
  const branch = (x: number, y: number, ang: number, len: number, depth: number): void => {
    const pts = [x, y];
    let px = x, py = y;
    for (let i = 0; i < 6; i++) {
      ang += rng.range(-0.5, 0.5);
      px += Math.cos(ang) * len / 6;
      py += Math.sin(ang) * len / 6;
      pts.push(px, py);
      if (depth > 0 && rng.chance(0.3)) branch(px, py, ang + rng.range(-1.1, 1.1), len * 0.45, depth - 1);
    }
    lines.push(pts);
  };
  for (let i = 0; i < branches; i++) branch(c, c, (i / branches) * Math.PI * 2 + rng.range(-0.3, 0.3), c * rng.range(0.62, 0.95), 2);
  const stroke = (w: number, a: number): void => {
    ctx.strokeStyle = `rgba(255,255,255,${a})`;
    ctx.lineWidth = w;
    for (const pts of lines) {
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      ctx.stroke();
    }
  };
  stroke(7, 0.12);
  stroke(3.4, 0.3);
  stroke(1.5, 1);
  return p.canvas;
}

function paintSlash(): HTMLCanvasElement {
  const p = createPaint(96, 12, 1);
  const { ctx } = p;
  // Tapered lens with a hot core: bright in the middle, sharp ends.
  const lens = (h: number, a: number): void => {
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.quadraticCurveTo(48, 6 - h, 96, 6);
    ctx.quadraticCurveTo(48, 6 + h, 0, 6);
    ctx.fill();
  };
  lens(6, 0.25);
  lens(3.4, 0.6);
  lens(1.6, 1);
  return p.canvas;
}

export class ImpactMarks {
  readonly container = new Container();
  /** Slash accents: add after the swing ribbons and additive particles. */
  readonly air = new Container();
  private readonly crackTex: Texture[];
  private readonly slashTex: Texture;
  private items: Mark[] = [];
  private free: Mark[] = [];
  cap = 24;

  constructor() {
    this.crackTex = [Texture.from(paintHotCrack('fx.hotcrack0', 7), true), Texture.from(paintHotCrack('fx.hotcrack1', 9), true)];
    this.slashTex = Texture.from(paintSlash(), true);
  }

  private take(kind: Mark['kind'], tex: Texture): Mark {
    if (this.items.length >= this.cap) this.recycle(0);
    let m = this.free.pop();
    if (!m) {
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      m = { s, kind, life: 1, max: 1, k: 1, color: 0xffffff, a0: 1 };
    }
    m.kind = kind;
    m.s.texture = tex;
    m.s.rotation = 0;
    m.s.blendMode = kind === 'crack' ? 'add' : 'normal';
    (kind === 'crack' ? this.container : this.air).addChild(m.s);
    this.items.push(m);
    return m;
  }

  /**
   * A glowing crack web on the floor at (x, y), `radius` world units, cooling over HOT_CRACK_LIFE.
   * @param variant 0..1 picks the texture and mirrors it for variety
   */
  hotCrack(x: number, y: number, radius: number, variant: number): void {
    const m = this.take('crack', this.crackTex[variant < 0.5 ? 0 : 1]);
    m.life = m.max = HOT_CRACK_LIFE;
    m.k = (radius * 2 * ISO_RX) / CRACK_TEX * (variant > 0.75 || (variant > 0.25 && variant < 0.5) ? -1 : 1);
    m.s.position.set((x - y) * ISO_X, (x + y) * ISO_Y);
    this.apply(m);
  }

  /**
   * A tapered slash accent across a point (screen-space angle in radians, length in iso points).
   */
  slash(x: number, y: number, z: number, angle: number, length: number, color: number, alpha = 1): void {
    const m = this.take('slash', this.slashTex);
    m.life = m.max = SLASH_LIFE;
    m.k = length / 96;
    m.color = color;
    m.a0 = alpha;
    m.s.rotation = angle;
    m.s.position.set((x - y) * ISO_X, (x + y) * ISO_Y - z * ISO_Z);
    this.apply(m);
  }

  private apply(m: Mark): void {
    const t = 1 - m.life / m.max;
    if (m.kind === 'crack') {
      const h = crackHeat(t);
      const grow = Math.min(1, t / 0.05);
      const k = m.k * (0.55 + 0.45 * (1 - (1 - grow) * (1 - grow)));
      m.s.scale.set(k, Math.abs(k) * 0.5);
      m.s.tint = h.color;
      m.s.alpha = h.alpha;
    } else {
      // Snaps open in 40 ms, then thins and fades.
      const open = Math.min(1, t / 0.12);
      const len = m.k * (0.35 + 0.65 * (1 - (1 - open) * (1 - open)));
      const thick = m.k * (t < 0.12 ? 1.6 : 1.6 - 1.1 * ((t - 0.12) / 0.88));
      m.s.scale.set(len, Math.max(0.05, thick));
      m.s.tint = m.color;
      m.s.alpha = m.a0 * (t < 0.3 ? 1 : Math.max(0, 1 - (t - 0.3) / 0.7));
    }
  }

  private recycle(i: number): void {
    const m = this.items[i];
    this.items.splice(i, 1);
    m.s.parent?.removeChild(m.s);
    this.free.push(m);
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const m = this.items[i];
      m.life -= dt;
      if (m.life <= 0) { this.recycle(i); continue; }
      this.apply(m);
    }
  }

  get count(): number { return this.items.length; }

  clear(): void { while (this.items.length) this.recycle(this.items.length - 1); }

  destroy(): void {
    this.clear();
    for (const m of this.free) m.s.destroy();
    this.free = [];
    this.container.destroy();
    this.air.destroy();
    for (const t of this.crackTex) t.destroy(true);
    this.slashTex.destroy(true);
  }
}
