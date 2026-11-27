/**
 * Texture atlas builder: packs painted canvases into a few large pages (shelf packing) so every
 * character, prop and wall batches into very few draw calls. Each entry keeps its pivot as the
 * texture's default anchor and can carry a white silhouette twin (used for hit flashes and afterimages).
 */
import { CanvasSource, Rectangle, Texture } from 'pixi.js';
import { PAINT_SCALE } from '../constants';
import type { Paint } from './canvas';

export interface AtlasEntry {
  texture: Texture;
  /** White silhouette twin, if requested. */
  silhouette: Texture | null;
  ax: number;
  ay: number;
  /** Size in design points. */
  w: number;
  h: number;
}

interface Pending {
  key: string;
  canvas: HTMLCanvasElement;
  ax: number;
  ay: number;
  w: number;
  h: number;
  sil: HTMLCanvasElement | null;
}

const GUTTER = 4;

function silhouetteOf(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

const nextPow2 = (v: number): number => { let p = 64; while (p < v) p *= 2; return p; };

export class AtlasBuilder {
  private pending: Pending[] = [];
  private keys = new Set<string>();

  constructor(private readonly pageSize = 2048, private readonly label = 'atlas') {}

  /** Register a painted canvas with its pivot (normalised anchor). */
  add(key: string, paint: Paint, ax = 0.5, ay = 0.5, withSilhouette = false): void {
    if (this.keys.has(key)) throw new Error(`Atlas key registered twice: ${key}`);
    this.keys.add(key);
    this.pending.push({
      key, canvas: paint.canvas, ax, ay, w: paint.w, h: paint.h,
      sil: withSilhouette ? silhouetteOf(paint.canvas) : null,
    });
  }

  get size(): number { return this.pending.length; }

  /** Pack everything and upload the pages. Returns key → entry. */
  build(): Map<string, AtlasEntry> {
    type Item = { p: Pending; c: HTMLCanvasElement; sil: boolean };
    const items: Item[] = [];
    for (const p of this.pending) {
      items.push({ p, c: p.canvas, sil: false });
      if (p.sil) items.push({ p, c: p.sil, sil: true });
    }
    items.sort((a, b) => b.c.height - a.c.height || b.c.width - a.c.width);

    const S = this.pageSize;
    const pages: { items: { item: Item; x: number; y: number }[]; height: number }[] = [];
    let page = { items: [] as { item: Item; x: number; y: number }[], height: 0 };
    let x = GUTTER, y = GUTTER, rowH = 0;
    for (const item of items) {
      const w = item.c.width, h = item.c.height;
      if (w + GUTTER * 2 > S || h + GUTTER * 2 > S) throw new Error(`Atlas entry too large: ${item.p.key}`);
      if (x + w + GUTTER > S) { x = GUTTER; y += rowH + GUTTER; rowH = 0; }
      if (y + h + GUTTER > S) {
        pages.push(page);
        page = { items: [], height: 0 };
        x = GUTTER; y = GUTTER; rowH = 0;
      }
      page.items.push({ item, x, y });
      page.height = Math.max(page.height, y + h + GUTTER);
      x += w + GUTTER;
      rowH = Math.max(rowH, h);
    }
    if (page.items.length) pages.push(page);

    const out = new Map<string, AtlasEntry>();
    const res = PAINT_SCALE;
    pages.forEach((pg, pageIndex) => {
      const canvas = document.createElement('canvas');
      canvas.width = S;
      canvas.height = nextPow2(pg.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      for (const { item, x: px, y: py } of pg.items) ctx.drawImage(item.c, px, py);
      const source = new CanvasSource({
        resource: canvas, resolution: res, scaleMode: 'linear', label: `${this.label}-${pageIndex}`,
      });
      for (const { item, x: px, y: py } of pg.items) {
        const frame = new Rectangle(px / res, py / res, item.c.width / res, item.c.height / res);
        const tex = new Texture({ source, frame, defaultAnchor: { x: item.p.ax, y: item.p.ay }, label: item.p.key });
        let e = out.get(item.p.key);
        if (!e) {
          e = { texture: Texture.EMPTY, silhouette: null, ax: item.p.ax, ay: item.p.ay, w: item.p.w, h: item.p.h };
          out.set(item.p.key, e);
        }
        if (item.sil) e.silhouette = tex; else e.texture = tex;
      }
    });
    this.pending = [];
    return out;
  }
}
