import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { Lighting } from '../src/render/lighting/Lighting';

/**
 * Playtest 2026-11-28 (iPhone, Home Screen app): launched in portrait, turned to landscape, and the
 * darkness / light overlay covered only the left 402 pt of the 874 pt screen. The light map was
 * resized in place, but the multiply sprite kept the bounds of its first frame.
 */
describe('light map follows the viewport after rotation', () => {
  it('portrait → landscape: the overlay sprite covers the new viewport', () => {
    const l = new Lighting(Texture.WHITE);
    l.resize(402, 874); // portrait
    // Bounds are cached once the sprite has been measured (as after its first rendered frame).
    const portrait = l.sprite.getBounds();
    expect(portrait.width).toBeCloseTo(402, 0);
    expect(portrait.height).toBeCloseTo(874, 0);

    l.resize(874, 402); // landscape
    const land = l.sprite.getBounds();
    expect(land.width).toBeCloseTo(874, 0);
    expect(land.height).toBeCloseTo(402, 0);
    expect(l.mapSize).toEqual({ w: 437, h: 201 });
    l.destroy();
  });

  it('every later size change is picked up too, and an unchanged size keeps the texture', () => {
    const l = new Lighting(Texture.WHITE);
    l.resize(852, 393);
    l.sprite.getBounds();
    const tex = l.sprite.texture;
    l.resize(852, 393);
    expect(l.sprite.texture).toBe(tex);
    for (const [w, h] of [[393, 852], [1280, 720], [874, 402]] as const) {
      l.resize(w, h);
      const b = l.sprite.getBounds();
      expect(b.width).toBeCloseTo(w, -1);
      expect(b.height).toBeCloseTo(h, -1);
    }
    l.destroy();
  });
});
