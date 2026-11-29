/**
 * Icon texture cache of the gather / pickup flights (LootLayer; stream D, Inc 1 fixer).
 *
 * A bounded least-recently-used map key → texture. A texture an active flight still draws is NEVER destroyed:
 * eviction skips it (the cache may then hold up to `cap` + the in-use count for a moment), and `clear()` moves it
 * to a retired list that `sweep()` destroys once nothing draws it. Pixi 8's `Texture.destroy(true)` nulls the
 * texture's source, and drawing such a sprite throws on every frame (the QA finding this module fixes).
 * No allocation per frame: `get` and `sweep` only reorder / scan; `put` runs once per new icon.
 */

export interface Destroyable { destroy(destroySource?: boolean): void }

export class IconTextureCache<T extends Destroyable> {
  private readonly map = new Map<string, T>();
  private readonly retired: T[] = [];
  /** Textures destroyed so far (diagnostics, tests). */
  destroyed = 0;

  /** `inUse(t)`: true while an active flight draws `t` (it is then never destroyed). */
  constructor(private readonly cap: number, private readonly inUse: (t: T) => boolean) {}

  get size(): number { return this.map.size; }
  get retiredCount(): number { return this.retired.length; }

  /** The cached texture (marked most recently used), or undefined. */
  get(key: string): T | undefined {
    const t = this.map.get(key);
    if (t === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, t);
    return t;
  }

  /** Cache `t` under `key`, evicting least recently used textures that nothing draws while over the cap. */
  put(key: string, t: T): void {
    const old = this.map.get(key);
    if (old !== undefined && old !== t) this.retire(old);
    this.map.delete(key);
    if (this.map.size >= this.cap) {
      for (const [k, v] of this.map) {
        if (this.map.size < this.cap) break;
        if (this.inUse(v)) continue;
        this.map.delete(k);
        this.kill(v);
      }
    }
    this.map.set(key, t);
  }

  /** Drop every entry: destroyed now, or (still drawn by a flight) retired until `sweep` finds it unused. */
  clear(): void {
    for (const t of this.map.values()) this.retire(t);
    this.map.clear();
  }

  /** Destroy retired textures nothing draws any more (call once per frame after the flights advanced). */
  sweep(): void {
    for (let i = this.retired.length - 1; i >= 0; i--) {
      const t = this.retired[i];
      if (this.inUse(t)) continue;
      this.retired.splice(i, 1);
      this.kill(t);
    }
  }

  /** Destroy everything, in use or not (the layer itself is being destroyed). */
  destroyAll(): void {
    for (const t of this.map.values()) this.kill(t);
    for (const t of this.retired) this.kill(t);
    this.map.clear();
    this.retired.length = 0;
  }

  private retire(t: T): void {
    if (this.inUse(t)) this.retired.push(t);
    else this.kill(t);
  }

  private kill(t: T): void {
    this.destroyed++;
    t.destroy(true);
  }
}
