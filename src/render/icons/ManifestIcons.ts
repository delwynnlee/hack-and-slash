/**
 * ManifestIcons — the generated tier-I PNGs as an ItemIconProvider (flag `manifestIcons`, owner Q1 = yes;
 * SPEC §11.1). Owner: stream D.
 *
 * Keys are the SAME as ProceduralIcons' (`base:<family>:<tier>`), so a per-key fallback is invisible to the UI:
 *  - a request whose family has a PNG (content/items/iconManifest.ts, via BaseDef.visual.icon) at base tier I
 *    loads and decodes the image (an HTMLImageElement is a CanvasImageSource); `onReady(key)` fires when it
 *    has decoded;
 *  - tiers II / III, families without a PNG, and any image that fails to load or decode are painted by the
 *    wrapped ProceduralIcons instead (the same `onReady`), and stay procedural for the session;
 *  - glyphs (Inc 4) are procedural.
 * Decoding is asynchronous (`img.decode()`), at most MAX_LOADS at once; `slice()` forwards to the procedural
 * fallback so the shell drives one object. The app never builds this in the single-file build (SPEC §11.1).
 *
 * The PNGs are generated art (OpenRouter, logged in ASSET_MANIFEST), labelled as such in STATUS; known issues:
 * #14 faint, #11 / #17 close silhouettes, #24 flame recoloured.
 */
import type { ItemIconProvider, ItemIconRequest } from '../../app/contracts';
import { BASES } from '../../content/items/bases';
import { ICON_MANIFEST_TIER, ITEM_ICON_FILES } from '../../content/items/iconManifest';
import type { GlyphId } from '../../sim/items/types';
import { ProceduralIcons, type SliceMode } from './ProceduralIcons';

/** Concurrent image loads. */
export const MAX_LOADS = 4;

export interface ManifestIconsOptions {
  /** Prefix of the relative PNG paths (default './', matching vite.config.ts `base: './'`). */
  baseUrl?: string;
  /** Image loader (default: HTMLImageElement + decode()). Tests inject one. */
  loadImage?: (url: string) => Promise<CanvasImageSource>;
  /** Icon key → path table (default: ITEM_ICON_FILES). */
  files?: Readonly<Record<string, string>>;
}

async function domLoad(url: string): Promise<CanvasImageSource> {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}

const iconKeyOfBase = new Map(BASES.map((b) => [b.id, b.visual.icon] as const));

/** The PNG path of a request, or null when it has none (→ procedural). */
export function manifestPath(req: Pick<ItemIconRequest, 'baseId' | 'baseTier'>, files: Readonly<Record<string, string>> = ITEM_ICON_FILES): string | null {
  if (req.baseTier !== ICON_MANIFEST_TIER) return null;
  const icon = iconKeyOfBase.get(req.baseId);
  return icon ? files[icon] ?? null : null;
}

export class ManifestIcons implements ItemIconProvider {
  readonly source = 'manifest' as const;
  private ready = new Map<string, CanvasImageSource>();
  private readonly failed = new Set<string>();
  private readonly loading = new Set<string>();
  private readonly waiting: { key: string; url: string; req: ItemIconRequest }[] = [];
  private readonly baseUrl: string;
  private readonly loadImage: (url: string) => Promise<CanvasImageSource>;
  private readonly files: Readonly<Record<string, string>>;
  private onReadyCb: ((key: string) => void) | null = null;
  private generation = 0;
  /** Diagnostics: images decoded / failed. */
  readonly stats = { loaded: 0, failed: 0 };

  constructor(readonly fallback: ProceduralIcons = new ProceduralIcons(), opts: ManifestIconsOptions = {}) {
    this.baseUrl = opts.baseUrl ?? './';
    this.loadImage = opts.loadImage ?? domLoad;
    this.files = opts.files ?? ITEM_ICON_FILES;
    this.fallback.onReady = (key) => this.onReadyCb?.(key);
  }

  get onReady(): ((key: string) => void) | null { return this.onReadyCb; }
  set onReady(cb: ((key: string) => void) | null) { this.onReadyCb = cb; }

  keyOf(req: ItemIconRequest): string { return this.fallback.keyOf(req); }

  icon(req: ItemIconRequest): CanvasImageSource | null {
    const key = this.keyOf(req);
    const img = this.ready.get(key);
    if (img) return img;
    const path = manifestPath(req, this.files);
    if (!path || this.failed.has(key)) return this.fallback.icon(req);
    this.request(key, path, req);
    return null;
  }

  glyph(id: GlyphId): CanvasImageSource | null { return this.fallback.glyph(id); }

  warm(reqs: readonly ItemIconRequest[], priority: 'now' | 'idle'): void {
    for (const r of reqs) {
      const key = this.keyOf(r);
      if (this.ready.has(key)) continue;
      const path = manifestPath(r, this.files);
      if (!path || this.failed.has(key)) this.fallback.warm([r], priority);
      else this.request(key, path, r, priority === 'now');
    }
  }

  /** Paint procedural fallbacks (see ProceduralIcons.slice). */
  slice(budgetMs: number, mode: SliceMode = 'menu'): number { return this.fallback.slice(budgetMs, mode); }

  /** Images still loading or queued. */
  get pending(): number { return this.loading.size + this.waiting.length + this.fallback.pending; }

  /** Whether a key resolved to the PNG (false: procedural or not ready). */
  isManifest(key: string): boolean { return this.ready.has(key); }

  clear(): void {
    this.generation++;
    this.ready = new Map();
    this.failed.clear();
    this.loading.clear();
    this.waiting.length = 0;
    this.fallback.clear();
  }

  private request(key: string, path: string, req: ItemIconRequest, front = false): void {
    if (this.loading.has(key) || this.waiting.some((w) => w.key === key)) return;
    const job = { key, url: this.baseUrl + path, req };
    if (front) this.waiting.unshift(job); else this.waiting.push(job);
    this.pump();
  }

  private pump(): void {
    while (this.loading.size < MAX_LOADS && this.waiting.length > 0) {
      const job = this.waiting.shift() as { key: string; url: string; req: ItemIconRequest };
      this.loading.add(job.key);
      const gen = this.generation;
      this.loadImage(job.url).then(
        (img) => {
          if (gen !== this.generation) return;
          this.loading.delete(job.key);
          this.ready.set(job.key, img);
          this.stats.loaded++;
          this.onReadyCb?.(job.key);
          this.pump();
        },
        () => {
          if (gen !== this.generation) return;
          this.loading.delete(job.key);
          this.failed.add(job.key);
          this.stats.failed++;
          // Per-key fallback: the procedural painter takes over (it fires onReady when painted).
          this.fallback.warm([job.req], 'now');
          this.pump();
        },
      );
    }
  }
}
