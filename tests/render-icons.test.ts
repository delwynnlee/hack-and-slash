/**
 * Item icons (SPEC §2.4 ItemIconProvider, §11.1; M2_PLAN §2.8 D `render-icons`): ProceduralIcons keys, sliced
 * warming (menu ≤ 4 ms slices with both queues, gameplay only 'now' keys), onReady once per key; ManifestIcons
 * covering the 46 committed tier-I PNGs with the same keys and a per-key procedural fallback (tiers II/III, failed
 * loads); every base family has a painter. DOM-free (fake canvases, fake clock, fake image loader).
 */
import { describe, expect, it } from 'vitest';
import type { ItemIconRequest } from '../src/app/contracts';
import { BASES } from '../src/content/items/bases';
import { ICON_MANIFEST_TIER, ITEM_ICON_FILES } from '../src/content/items/iconManifest';
import { allTierOneRequests, iconRequestOf } from '../src/render/icons/iconRequest';
import { ManifestIcons, manifestPath, MAX_LOADS } from '../src/render/icons/ManifestIcons';
import { CATEGORY_PAINT, FAMILY_PAINT, familyPaint, PAINTER_KINDS } from '../src/render/icons/painters';
import { ICON_PX, ProceduralIcons, type IconSurface } from '../src/render/icons/ProceduralIcons';
import { fs, path, REPO_ROOT } from './helpers/node';
import { sampleItems } from './fixtures/items/sample';

/** A fake 2D surface: records the canvas size and counts painted icons. */
function fakeSurface(px: number): IconSurface {
  const canvas = { width: px, height: px, tag: 'fake-canvas' } as unknown as CanvasImageSource;
  const noop = (): void => {};
  const ctx = { save: noop, restore: noop, clearRect: noop, scale: noop } as unknown as CanvasRenderingContext2D;
  return { canvas, ctx };
}

function procedural(msPerIcon = 1): { p: ProceduralIcons; painted: string[]; clock: { t: number } } {
  const clock = { t: 0 };
  const painted: string[] = [];
  const p = new ProceduralIcons({
    createSurface: fakeSurface,
    paint: (_ctx, req) => { painted.push(req.baseId); clock.t += msPerIcon; },
    now: () => clock.t,
  });
  return { p, painted, clock };
}

const req = (baseId: string, extra: Partial<ItemIconRequest> = {}): ItemIconRequest => {
  const b = BASES.find((x) => x.id === baseId)!;
  return { baseId, baseTier: 1, category: b.category, grain: b.grain, rarity: 'common', ...extra };
};

describe('painters', () => {
  it('every base family has painter parameters of a known kind; every category has a default', () => {
    for (const b of BASES) {
      expect(FAMILY_PAINT[b.id], b.id).toBeDefined();
      expect(PAINTER_KINDS).toContain(familyPaint(b.id, b.category).kind);
    }
    for (const c of Object.values(CATEGORY_PAINT)) expect(PAINTER_KINDS).toContain(c.kind);
    expect(familyPaint('no_such_family', 'ring').kind).toBe(CATEGORY_PAINT.ring.kind);
  });
});

describe('ProceduralIcons', () => {
  it('one key per base family and tier: rarity and named crest do not change it (frames and crests are CSS)', () => {
    const { p } = procedural();
    const a = p.keyOf(req('greatsword'));
    expect(p.keyOf(req('greatsword', { rarity: 'rare' }))).toBe(a);
    expect(p.keyOf(req('greatsword', { rarity: 'legendary', namedId: 'storm_sworn' }))).toBe(a);
    expect(p.keyOf(req('greatsword', { baseTier: 2 }))).not.toBe(a);
    expect(p.keyOf(req('maul'))).not.toBe(a);
  });

  it('icon() is null until a slice paints it (and queues it); onReady fires once per key; the bitmap is 120 px', () => {
    const { p } = procedural();
    const ready: string[] = [];
    p.onReady = (k) => ready.push(k);
    expect(p.icon(req('hood'))).toBeNull();
    expect(p.pending).toBe(1);
    expect(p.slice(4, 'menu')).toBe(1);
    const bmp = p.icon(req('hood')) as unknown as { width: number };
    expect(bmp).not.toBeNull();
    expect(bmp.width).toBe(ICON_PX);
    p.warm([req('hood'), req('hood', { rarity: 'magic' })], 'now');
    p.slice(4, 'menu');
    expect(ready).toEqual([p.keyOf(req('hood'))]);
  });

  it('menu slices paint within ~4 ms and drain both queues ("now" first, then the 46 tier-I bases)', () => {
    const { p, painted, clock } = procedural(1);
    p.warm(allTierOneRequests(), 'idle');
    p.warm([req('signet')], 'now');
    expect(p.pending).toBe(46);
    const t0 = clock.t;
    const n = p.slice(4, 'menu');
    expect(n).toBe(4);
    expect(clock.t - t0).toBe(4);
    expect(painted[0]).toBe('signet');
    let guard = 0;
    while (p.pending > 0 && guard++ < 100) p.slice(4, 'menu');
    expect(painted.length).toBe(46);
    expect(new Set(painted).size).toBe(46);
  });

  it('gameplay slices paint only keys queued by a pickup ("now"), at least one per slice, ≤ 1 ms budget', () => {
    const { p, painted } = procedural(0.4);
    p.warm(allTierOneRequests(), 'idle');
    expect(p.slice(1, 'gameplay')).toBe(0);
    expect(painted).toEqual([]);
    p.warm([req('girdle'), req('band'), req('locket'), req('talisman')], 'now');
    const n = p.slice(1, 'gameplay');
    expect(n).toBe(3); // 0.4 + 0.4 + 0.4 ≥ 1 ms after the third
    expect(painted).toEqual(['girdle', 'band', 'locket']);
    // A slow icon still paints (one per slice), never more than one past the budget.
    const slow = procedural(5);
    slow.p.warm([req('maul'), req('hood')], 'now');
    expect(slow.p.slice(1, 'gameplay')).toBe(1);
  });

  it('a pickup promotes an idle key to the front', () => {
    const { p, painted } = procedural(1);
    p.warm(allTierOneRequests(), 'idle');
    p.warm([req('signet')], 'now');
    p.slice(1, 'gameplay');
    expect(painted).toEqual(['signet']);
    expect(p.pending).toBe(45);
  });
});

describe('ManifestIcons (owner Q1 = yes; the 46 generated tier-I PNGs)', () => {
  it('the manifest covers every base family exactly once, and every file is a committed 128 × 128 PNG', () => {
    expect(ICON_MANIFEST_TIER).toBe(1);
    const keys = Object.keys(ITEM_ICON_FILES);
    expect(keys).toHaveLength(46);
    const icons = BASES.map((b) => b.visual.icon).sort();
    expect([...keys].sort()).toEqual(icons);
    const readLatin1 = fs.readFileSync as unknown as (p: string, enc: string) => string;
    for (const [k, rel] of Object.entries(ITEM_ICON_FILES)) {
      const file = path.join(REPO_ROOT, 'public', rel);
      expect(fs.existsSync(file), `${k}: ${rel}`).toBe(true);
      const bytes = readLatin1(file, 'latin1');
      expect(bytes.slice(1, 4), rel).toBe('PNG');
      const u32 = (o: number): number => ((bytes.charCodeAt(o) << 24) | (bytes.charCodeAt(o + 1) << 16) | (bytes.charCodeAt(o + 2) << 8) | bytes.charCodeAt(o + 3)) >>> 0;
      expect([u32(16), u32(20)], rel).toEqual([128, 128]);
      expect(rel.startsWith(`icons/items/base/${k.slice(5)}-`), rel).toBe(true);
    }
    const dir = fs.readdirSync(path.join(REPO_ROOT, 'public', 'icons', 'items', 'base')).filter((f) => f.endsWith('.png'));
    expect(dir).toHaveLength(46);
  });

  it('maps tier I families to their PNG; tiers II / III have none', () => {
    expect(manifestPath(req('greatsword'))).toBe('icons/items/base/01-rusted-greatsword.png');
    expect(manifestPath(req('mace'))).toBe('icons/items/base/09-flanged-mace.png');
    expect(manifestPath(req('greatsword', { baseTier: 2 }))).toBeNull();
    expect(manifestPath({ baseId: 'nope', baseTier: 1 })).toBeNull();
  });

  it('same keys as procedural; loads tier I PNGs (≤ MAX_LOADS at once), falls back per key for tier II and failed loads', async () => {
    const { p: fallback, painted } = procedural();
    const started: string[] = [];
    const resolvers: { url: string; ok: () => void; fail: () => void }[] = [];
    const m = new ManifestIcons(fallback, {
      baseUrl: 'BASE/',
      loadImage: (url) => new Promise((resolve, reject) => {
        started.push(url);
        resolvers.push({ url, ok: () => resolve({ img: url } as unknown as CanvasImageSource), fail: () => reject(new Error('404')) });
      }),
    });
    const ready: string[] = [];
    m.onReady = (k) => ready.push(k);
    expect(m.source).toBe('manifest');
    expect(m.keyOf(req('hood'))).toBe(fallback.keyOf(req('hood')));
    m.warm(allTierOneRequests().slice(0, 6), 'idle');
    expect(started).toHaveLength(MAX_LOADS);
    expect(started[0]).toBe('BASE/icons/items/base/01-rusted-greatsword.png');
    expect(m.icon(req('greatsword'))).toBeNull();
    resolvers[0].ok();
    resolvers[1].fail();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(ready).toContain(m.keyOf(req('greatsword')));
    expect(m.icon(req('greatsword'))).toEqual({ img: 'BASE/icons/items/base/01-rusted-greatsword.png' });
    expect(m.isManifest(m.keyOf(req('greatsword')))).toBe(true);
    // The failed one (great_axe) is painted procedurally under the same key.
    expect(started.length).toBe(MAX_LOADS + 2);
    m.slice(4, 'gameplay');
    expect(painted).toContain('great_axe');
    expect(ready).toContain(m.keyOf(req('great_axe')));
    expect(m.icon(req('great_axe'))).not.toBeNull();
    expect(m.isManifest(m.keyOf(req('great_axe')))).toBe(false);
    // Tier II: straight to procedural.
    m.warm([req('hood', { baseTier: 2 })], 'now');
    m.slice(4, 'menu');
    expect(painted).toContain('hood');
    expect(m.icon(req('hood', { baseTier: 2 }))).not.toBeNull();
  });
});

describe('iconRequestOf', () => {
  it('builds the request from the item and its BaseDef (category, grain); named items keep their id', () => {
    for (const it of sampleItems()) {
      const r = iconRequestOf(it);
      const b = BASES.find((x) => x.id === it.baseId)!;
      expect(r.category).toBe(b.category);
      expect(r.grain).toBe(b.grain);
      expect(r.rarity).toBe(it.rarity);
      expect(r.namedId).toBe(it.namedId);
    }
  });
});
