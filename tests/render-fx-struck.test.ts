import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { STRUCK_CORE_ALPHA, STRUCK_EXTRA_LIFE, SwingTrails } from '../src/render/fx/SwingTrails';

describe('struck swing ribbons (polish round 2, D7)', () => {
  it('a ribbon whose swing connects lights its core, lingers longer and can turn gold', () => {
    const trails = new SwingTrails(Texture.WHITE);
    const miss = trails.spawn('sweep', 0, 0, 0, 1.2, 2.3, 0xe0d4c0, -1, false);
    const hit = trails.spawn('sweep', 0, 0, 0, 1.2, 2.3, 0xe0d4c0, -1, false);
    expect(hit).not.toBe(miss);
    expect(trails.strike(hit)).toBe(true);
    expect(trails.strike(hit)).toBe(true); // idempotent
    // Advance past the plain ribbon's life (sweep 0.11 + 0.2) but within the struck one's.
    for (let i = 0; i < 20; i++) trails.update(0.31 / 20 + 1e-4);
    expect(trails.count).toBe(1);
    for (let i = 0; i < 10; i++) trails.update(STRUCK_EXTRA_LIFE / 10);
    expect(trails.count).toBe(0);
    expect(trails.strike(hit)).toBe(false);
    expect(STRUCK_CORE_ALPHA).toBeGreaterThan(0.5);
    trails.destroy();
  });

  it('strike with a tint recolours the ribbon (spent riposte gold)', () => {
    const trails = new SwingTrails(Texture.WHITE);
    const s = trails.spawn('sweep', 0, 0, 0, 1.2, 2.3, 0xe0d4c0, -1, false);
    expect(trails.strike(s, 0xffc83a)).toBe(true);
    const meshes = trails.container.children as unknown as { tint: number; visible: boolean }[];
    expect(meshes.filter((m) => m.visible).every((m) => m.tint === 0xffc83a)).toBe(true);
    trails.destroy();
  });
});
