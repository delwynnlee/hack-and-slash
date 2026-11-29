/**
 * Gather-flight icon textures (Inc 1 fixer, QA major "icon texture cache vs pickup flights"): the LootLayer's icon
 * cache must never destroy a texture an active flight still draws. Pixi 8's `Texture.destroy(true)` nulls the
 * source and every later frame threw "Cannot read properties of null (reading 'alphaMode')" until the flight
 * landed (forever while paused). DOM-free: `Texture.from` is replaced by plain sized textures.
 */
import { Texture, TextureSource } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItemIconProvider, ItemIconRequest } from '../src/app/contracts';
import { BASES } from '../src/content/items/bases';
import { IconTextureCache } from '../src/render/loot/iconCache';
import { LootLayer } from '../src/render/loot/LootLayer';
import type { TextureBank } from '../src/render/paint/bank';
import type { GroundItem, LootView } from '../src/sim/loot/types';
import type { FxEvent } from '../src/sim/types';
import { sampleItems } from './fixtures/items/sample';

const bank = { tex: () => Texture.WHITE, entry: () => null } as unknown as TextureBank;
const cam = { project: (x: number, y: number, _z: number, o: { x: number; y: number }) => { o.x = x; o.y = y; return o; } };

function provider(): ItemIconProvider {
  const bmp = {} as CanvasImageSource;
  return {
    source: 'procedural',
    keyOf: (r: ItemIconRequest) => `base:${r.baseId}:${r.baseTier}`,
    icon: () => bmp,
    glyph: () => null,
    warm: () => undefined,
    onReady: null,
  };
}

interface Internals {
  sync(v: LootView | null): void;
  updateFlights(f: { dt: number }): void;
  flightPool: { active: boolean; sprite: { texture: Texture } }[];
}

function ground(n: number): GroundItem[] {
  const base = sampleItems()[0];
  return BASES.slice(0, n).map((b, i) => ({
    gid: i + 1, item: { ...base, uid: `ic${String(i).padStart(12, '0')}`, baseId: b.id, baseTier: 1 }, pos: { x: i, y: 0 }, from: { x: i, y: 0 },
    landAt: 0, roomId: 0, hidden: false, state: 'ground' as const,
  }));
}

const pickup = (g: GroundItem): FxEvent => ({ type: 'loot', phase: 'pickup', gid: g.gid, uid: g.item.uid, rarity: g.item.rarity, veiled: false, pos: g.pos, method: 'gather' }) as FxEvent;

const liveFlightTextures = (L: Internals): Texture[] => L.flightPool.filter((f) => f.active).map((f) => f.sprite.texture);

describe('LootLayer icon cache vs in-flight textures', () => {
  beforeEach(() => {
    vi.spyOn(Texture, 'from').mockImplementation(() => new Texture({ source: new TextureSource({ width: 120, height: 120 }) }));
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('a 17th distinct icon while 16 flights are in the air destroys none of their textures', () => {
    const layer = new LootLayer(bank, null);
    const L = layer as unknown as Internals;
    layer.setItemIcons(provider());
    const items = ground(17);
    L.sync({ ground: items, currency: [], version: 1 });
    const bag = { x: 800, y: 40 };
    for (let i = 0; i < 16; i++) layer.handleFx([pickup(items[i])], cam as never, bag, { x: 0, y: 0 }, false);
    expect(liveFlightTextures(L)).toHaveLength(16);
    layer.handleFx([pickup(items[16])], cam as never, bag, { x: 0, y: 0 }, false);
    const live = liveFlightTextures(L);
    expect(live).toHaveLength(17);
    expect(live.filter((t) => t.destroyed)).toEqual([]);
    expect(new Set(live).size).toBe(17);
    // The flights land; nothing leaks past the cap once they are done.
    L.updateFlights({ dt: 2 });
    expect(liveFlightTextures(L)).toHaveLength(0);
    layer.destroy();
  });

  it('swapping the icon provider mid-flight keeps the flying texture until it lands, then frees it', () => {
    const layer = new LootLayer(bank, null);
    const L = layer as unknown as Internals;
    layer.setItemIcons(provider());
    const items = ground(2);
    L.sync({ ground: items, currency: [], version: 1 });
    layer.handleFx([pickup(items[0])], cam as never, { x: 800, y: 40 }, { x: 0, y: 0 }, false);
    const [flying] = liveFlightTextures(L);
    expect(flying.destroyed).toBe(false);
    layer.setItemIcons(null);              // e.g. the icon source changes while the item flies to the bag
    expect(flying.destroyed).toBe(false);
    L.updateFlights({ dt: 0 });            // paused (menu dt 0): still drawn, still alive
    expect(flying.destroyed).toBe(false);
    L.updateFlights({ dt: 2 });            // landed: the retired texture is released
    expect(flying.destroyed).toBe(true);
    layer.destroy();
  });
});

describe('IconTextureCache (LRU, never destroys a texture in use)', () => {
  const mk = () => { const t = { destroyed: false, destroy() { this.destroyed = true; } }; return t; };
  it('evicts the least recently used texture that nothing draws', () => {
    const inUse = new Set<unknown>();
    const c = new IconTextureCache<ReturnType<typeof mk>>(3, (t) => inUse.has(t));
    const a = mk(), b = mk(), d = mk(), e = mk();
    c.put('a', a); c.put('b', b); c.put('d', d);
    expect(c.get('a')).toBe(a);            // a is now the most recent
    inUse.add(b);                          // b is flying
    c.put('e', e);                         // over the cap: b skipped (in use), d evicted
    expect(b.destroyed).toBe(false);
    expect(d.destroyed).toBe(true);
    expect(a.destroyed).toBe(false);
    expect(c.get('d')).toBeUndefined();
    expect(c.size).toBe(3);
  });
  it('when every entry is in use the cache grows past the cap instead of destroying', () => {
    const c = new IconTextureCache<ReturnType<typeof mk>>(2, () => true);
    const t = [mk(), mk(), mk()];
    t.forEach((x, i) => c.put(String(i), x));
    expect(t.every((x) => !x.destroyed)).toBe(true);
    expect(c.size).toBe(3);
  });
  it('clear retires in-use textures; sweep destroys them once unused; destroyAll frees everything', () => {
    const inUse = new Set<unknown>();
    const c = new IconTextureCache<ReturnType<typeof mk>>(4, (t) => inUse.has(t));
    const a = mk(), b = mk();
    c.put('a', a); c.put('b', b);
    inUse.add(a);
    c.clear();
    expect(b.destroyed).toBe(true);
    expect(a.destroyed).toBe(false);
    expect(c.retiredCount).toBe(1);
    c.sweep();
    expect(a.destroyed).toBe(false);
    inUse.delete(a);
    c.sweep();
    expect(a.destroyed).toBe(true);
    expect(c.retiredCount).toBe(0);
    const x = mk(); c.put('x', x); inUse.add(x);
    c.destroyAll();
    expect(x.destroyed).toBe(true);
  });
});
