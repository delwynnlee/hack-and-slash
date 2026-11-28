/**
 * Item icons in the UI (SPEC §2.4, §7.4, §11.1). The app injects an ItemIconProvider (render/icons:
 * ProceduralIcons or ManifestIcons); the UI never imports render. Every cell, doll square, tooltip and toast owns
 * a 120 × 120 px `<canvas>` (the 40 pt art box at DPR 3) and `drawImage()`s the provider's shared bitmap into it.
 *
 * Rules:
 *  - Painting never happens synchronously inside an open or an update: `assign()` only records what a canvas
 *    should show and queues it; queued canvases are painted in animation-frame slices (≤ SLICE_MS per frame), and
 *    a canvas whose bitmap is not ready yet keeps its category silhouette (CSS mask) until the provider's
 *    `onReady(key)` fires, which re-queues it. tests/ui-first-open.test.ts holds the open to that.
 *  - The hub owns `provider.onReady` (one subscriber per provider) and fans it out to the waiting canvases.
 */
import type { ItemIconProvider, ItemIconRequest } from '../../app/contracts';
import { baseDef } from '../../sim/items/catalog';
import type { ItemInstance } from '../../sim/items/types';

/** Backing size of every icon canvas (40 pt × DPR 3). */
export const ICON_PX = 120;
/** Longest painting slice per animation frame (menus; SPEC §11.1 allows ≤ 4 ms). */
export const SLICE_MS = 4;

export function iconRequest(item: Pick<ItemInstance, 'baseId' | 'baseTier' | 'rarity' | 'namedId'>): ItemIconRequest {
  const b = baseDef(item.baseId);
  const req: ItemIconRequest = { baseId: item.baseId, baseTier: item.baseTier, category: b?.category ?? 'chest', grain: b?.grain ?? 'iron', rarity: item.rarity };
  if (item.namedId) req.namedId = item.namedId;
  return req;
}

/** One canvas that shows an item icon; `host` gets `has-icon` once painted (the silhouette hides). */
export interface IconTarget {
  readonly canvas: HTMLCanvasElement;
  readonly host: HTMLElement;
  /** What it should show (null = nothing). */
  req: ItemIconRequest | null;
  key: string | null;
  /** Key currently painted. */
  painted: string | null;
  queued: boolean;
}

export function makeIconTarget(doc: Document, host: HTMLElement, className: string): IconTarget {
  const canvas = doc.createElement('canvas');
  canvas.width = ICON_PX;
  canvas.height = ICON_PX;
  canvas.className = className;
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);
  return { canvas, host, req: null, key: null, painted: null, queued: false };
}

type FrameHost = Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>;
const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class IconHub {
  private provider: ItemIconProvider | null = null;
  private readonly waiting = new Map<string, Set<IconTarget>>();
  private readonly queue: IconTarget[] = [];
  private raf = 0;
  /** Paint calls so far (tests). */
  paints = 0;

  constructor(private readonly frames: FrameHost | null) {}

  setProvider(p: ItemIconProvider | null): void {
    if (this.provider && this.provider.onReady === this.onReady) this.provider.onReady = null;
    this.provider = p;
    if (p) p.onReady = this.onReady;
    // Every target repaints with the new source.
    for (const set of this.waiting.values()) for (const t of set) { t.painted = null; this.enqueue(t); }
  }

  get source(): ItemIconProvider['source'] | null { return this.provider?.source ?? null; }

  /** Point `t` at `item` (or nothing). Never paints synchronously. */
  assign(t: IconTarget, item: Pick<ItemInstance, 'baseId' | 'baseTier' | 'rarity' | 'namedId'> | null): void {
    const req = item ? iconRequest(item) : null;
    const key = req ? (this.provider?.keyOf(req) ?? `${req.baseId}:${req.baseTier}:${req.rarity}:${req.namedId ?? ''}`) : null;
    if (key !== t.key) {
      if (t.key !== null) this.waiting.get(t.key)?.delete(t);
      t.req = req;
      t.key = key;
      if (key === null) { this.clear(t); return; }
      let set = this.waiting.get(key);
      if (!set) { set = new Set(); this.waiting.set(key, set); }
      set.add(t);
    }
    if (key === null) return;
    // The host's class list may have been rewritten by its owner: restate the painted state.
    if (t.painted === key) t.host.classList.add('has-icon');
    else { t.host.classList.remove('has-icon'); this.enqueue(t); }
  }

  /** Ask the provider to prepare these items (cells of an opening inventory: 'now'; toasts: 'idle'). */
  warm(items: readonly (Pick<ItemInstance, 'baseId' | 'baseTier' | 'rarity' | 'namedId'> | null)[], priority: 'now' | 'idle'): void {
    if (!this.provider) return;
    const reqs: ItemIconRequest[] = [];
    for (const it of items) if (it) reqs.push(iconRequest(it));
    if (reqs.length > 0) this.provider.warm(reqs, priority);
  }

  /** Paint every queued target now (tests, and the preview's screenshot mode). */
  flush(): void {
    this.cancel();
    this.drain(Infinity);
  }

  get pending(): number { return this.queue.length; }

  dispose(): void {
    this.cancel();
    this.setProvider(null);
    this.waiting.clear();
    this.queue.length = 0;
  }

  private readonly onReady = (key: string): void => {
    const set = this.waiting.get(key);
    if (!set) return;
    for (const t of set) if (t.painted !== key) this.enqueue(t);
  };

  private enqueue(t: IconTarget): void {
    if (t.queued) return;
    t.queued = true;
    this.queue.push(t);
    if (this.raf === 0 && this.frames) this.raf = this.frames.requestAnimationFrame(this.tick);
  }

  private readonly tick = (): void => {
    this.raf = 0;
    this.drain(SLICE_MS);
    if (this.queue.length > 0 && this.frames) this.raf = this.frames.requestAnimationFrame(this.tick);
  };

  private cancel(): void {
    if (this.raf !== 0 && this.frames) this.frames.cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Paint queued targets for up to `budgetMs`; targets whose bitmap is not ready wait for onReady. */
  private drain(budgetMs: number): void {
    const t0 = nowMs();
    let i = 0;
    for (; i < this.queue.length; i++) {
      if (i > 0 && nowMs() - t0 > budgetMs) break;
      const t = this.queue[i];
      t.queued = false;
      this.paint(t);
    }
    this.queue.splice(0, i);
  }

  private paint(t: IconTarget): void {
    if (!t.req || !t.key) { this.clear(t); return; }
    if (t.painted === t.key) return;
    const bmp = this.provider?.icon(t.req) ?? null;
    if (!bmp) { this.clear(t); return; }
    const ctx = t.canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, ICON_PX, ICON_PX);
    ctx.drawImage(bmp, 0, 0, ICON_PX, ICON_PX);
    t.painted = t.key;
    t.host.classList.add('has-icon');
    this.paints++;
  }

  private clear(t: IconTarget): void {
    if (t.painted !== null) {
      t.canvas.getContext('2d')?.clearRect(0, 0, ICON_PX, ICON_PX);
      t.painted = null;
    }
    t.host.classList.remove('has-icon');
  }
}
