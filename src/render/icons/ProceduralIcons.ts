/**
 * ProceduralIcons — the always-present ItemIconProvider (SPEC §2.4, §11.1). Owner: stream D.
 *
 * One 120 × 120 px canvas per key (the 40 pt art box at DPR 3), painted by render/icons/painters.ts and
 * shared by every bag cell, the doll strip, the tooltip and the toasts: the UI only ever drawImage()s it into
 * its own canvases. Rarity frames are CSS, so the key is the base family and tier only (a named item shows its
 * base icon plus a CSS crest in M2).
 *
 * Warming without idle callbacks (iOS has none): `warm()` only queues; the shell calls `slice(budgetMs, mode)`
 * once per frame:
 *  - 'menu' (title, Chapel, pause, inventory, and the black part of a fade): ≤ 4 ms slices, both queues
 *    ('now' first: the visible bag; then 'idle': the 46 tier-I bases);
 *  - 'gameplay': only keys queued with priority 'now' (a pickup), ≤ 1 ms slices, and only on frames whose CPU
 *    work was < 6 ms (the shell checks that before calling).
 * A slice always paints at least one queued key (an icon cannot be split), then stops at the budget.
 * `onReady(key)` fires once per key when its canvas is painted. `icon()` of an unpainted key returns null and
 * queues it at 'idle' (the UI shows the category silhouette meanwhile).
 *
 * Labelled honestly: these are procedural placeholders (STATUS), not final art.
 */
import type { ItemIconProvider, ItemIconRequest } from '../../app/contracts';
import type { GlyphId } from '../../sim/items/types';
import { paintItemIcon, type IconPaintReq } from './painters';

/** Icon canvas size in device pixels (40 pt at DPR 3, SPEC §11.1). */
export const ICON_PX = 120;
/** Design box of the painters. */
export const ICON_DESIGN = 128;
/** Slice budgets (SPEC §10 "Icon painting"). */
export const MENU_SLICE_MS = 4;
export const GAMEPLAY_SLICE_MS = 1;

export type SliceMode = 'menu' | 'gameplay';

/** Something drawable that holds one painted icon. */
export interface IconSurface { canvas: CanvasImageSource; ctx: CanvasRenderingContext2D }

export interface ProceduralIconsOptions {
  /** Canvas factory (default: a DOM canvas). Tests inject a fake. */
  createSurface?: (px: number) => IconSurface;
  /** Painter (default: painters.ts); receives a context already scaled to the 128 design box. */
  paint?: (ctx: CanvasRenderingContext2D, req: IconPaintReq) => void;
  /** Clock in ms (default performance.now). */
  now?: () => number;
}

function domSurface(px: number): IconSurface {
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  return { canvas, ctx };
}

/** Cache key of a request: one bitmap per base family and tier (rarity and named crest are CSS). */
export function proceduralKey(req: Pick<ItemIconRequest, 'baseId' | 'baseTier'>): string {
  return `base:${req.baseId}:${req.baseTier}`;
}

export class ProceduralIcons implements ItemIconProvider {
  readonly source = 'procedural' as const;
  onReady: ((key: string) => void) | null = null;
  private readonly cache = new Map<string, CanvasImageSource>();
  private readonly reqOf = new Map<string, ItemIconRequest>();
  private readonly queueNow: string[] = [];
  private readonly queueIdle: string[] = [];
  private readonly queued = new Set<string>();
  private readonly createSurface: (px: number) => IconSurface;
  private readonly paint: (ctx: CanvasRenderingContext2D, req: IconPaintReq) => void;
  private readonly now: () => number;
  /** Diagnostics: icons painted, total and worst paint time (ms). */
  readonly stats = { painted: 0, totalMs: 0, maxMs: 0 };

  constructor(opts: ProceduralIconsOptions = {}) {
    this.createSurface = opts.createSurface ?? domSurface;
    this.paint = opts.paint ?? paintItemIcon;
    this.now = opts.now ?? (() => performance.now());
  }

  keyOf(req: ItemIconRequest): string { return proceduralKey(req); }

  icon(req: ItemIconRequest): CanvasImageSource | null {
    const key = this.keyOf(req);
    const c = this.cache.get(key);
    if (c) return c;
    this.enqueue(key, req, 'idle');
    return null;
  }

  /** Inc 4 (glyph icons are procedural then); null in Inc 1. */
  glyph(_id: GlyphId): CanvasImageSource | null { return null; }

  warm(reqs: readonly ItemIconRequest[], priority: 'now' | 'idle'): void {
    for (const r of reqs) this.enqueue(this.keyOf(r), r, priority);
  }

  /** Keys still waiting to be painted. */
  get pending(): number { return this.queueNow.length + this.queueIdle.length; }

  /** True when the key's bitmap exists. */
  ready(key: string): boolean { return this.cache.has(key); }

  /**
   * Paint queued keys for up to `budgetMs` (at least one key when any is eligible). 'gameplay' paints only the
   * 'now' queue. Returns the number of icons painted.
   */
  slice(budgetMs: number, mode: SliceMode = 'menu'): number {
    const t0 = this.now();
    let n = 0;
    for (;;) {
      const key = this.queueNow.length > 0 ? this.queueNow.shift() : mode === 'menu' ? this.queueIdle.shift() : undefined;
      if (key === undefined) break;
      this.queued.delete(key);
      if (!this.cache.has(key)) { this.paintKey(key); n++; }
      if (this.now() - t0 >= budgetMs) break;
    }
    return n;
  }

  /** Paint a key synchronously now (tests, previews); returns its bitmap. */
  paintSync(req: ItemIconRequest): CanvasImageSource {
    const key = this.keyOf(req);
    this.reqOf.set(key, req);
    if (!this.cache.has(key)) this.paintKey(key);
    return this.cache.get(key) as CanvasImageSource;
  }

  /** Forget every bitmap (the UI redraws on the next onReady). */
  clear(): void {
    this.cache.clear();
    this.reqOf.clear();
    this.queueNow.length = 0;
    this.queueIdle.length = 0;
    this.queued.clear();
  }

  private enqueue(key: string, req: ItemIconRequest, priority: 'now' | 'idle'): void {
    if (this.cache.has(key)) return;
    if (!this.reqOf.has(key)) this.reqOf.set(key, req);
    if (this.queued.has(key)) {
      // Promote an idle key to 'now' (a pickup of a base still waiting in the idle warm-up).
      if (priority === 'now') {
        const i = this.queueIdle.indexOf(key);
        if (i >= 0) { this.queueIdle.splice(i, 1); this.queueNow.push(key); }
      }
      return;
    }
    this.queued.add(key);
    (priority === 'now' ? this.queueNow : this.queueIdle).push(key);
  }

  private paintKey(key: string): void {
    const req = this.reqOf.get(key);
    if (!req) return;
    const t0 = this.now();
    const s = this.createSurface(ICON_PX);
    const ctx = s.ctx;
    ctx.save();
    ctx.clearRect(0, 0, ICON_PX, ICON_PX);
    ctx.scale(ICON_PX / ICON_DESIGN, ICON_PX / ICON_DESIGN);
    this.paint(ctx, { baseId: req.baseId, category: req.category, grain: req.grain, baseTier: req.baseTier });
    ctx.restore();
    this.cache.set(key, s.canvas);
    const ms = this.now() - t0;
    this.stats.painted++;
    this.stats.totalMs += ms;
    this.stats.maxMs = Math.max(this.stats.maxMs, ms);
    this.onReady?.(key);
  }
}
