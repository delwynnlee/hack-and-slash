/**
 * TextureBank — lookup of every baked atlas entry by key. Missing keys resolve to null (rigs skip the
 * part) and are reported once to the console so art gaps are visible during development.
 */
import { Texture } from 'pixi.js';
import type { AtlasEntry } from './atlas';

export class TextureBank {
  private entries = new Map<string, AtlasEntry>();
  private reported = new Set<string>();

  addAll(map: Map<string, AtlasEntry>): void {
    for (const [k, v] of map) this.entries.set(k, v);
  }

  has(key: string): boolean { return this.entries.has(key); }

  entry(key: string): AtlasEntry | null {
    const e = this.entries.get(key);
    if (!e) {
      if (!this.reported.has(key)) {
        this.reported.add(key);
        console.warn(`[render] missing texture "${key}"`);
      }
      return null;
    }
    return e;
  }

  tex(key: string): Texture {
    return this.entry(key)?.texture ?? Texture.EMPTY;
  }

  /** Destroy every page (the textures share sources, so destroying sources frees GPU memory). */
  destroy(): void {
    const sources = new Set<unknown>();
    for (const e of this.entries.values()) {
      for (const t of [e.texture, e.silhouette]) {
        if (!t || sources.has(t.source)) continue;
        sources.add(t.source);
        t.source.destroy();
      }
    }
    this.entries.clear();
  }
}
