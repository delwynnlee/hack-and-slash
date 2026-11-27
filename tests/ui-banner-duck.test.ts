import { describe, expect, it } from 'vitest';
import { bannerCoversBody, DUCK_HALF_WIDTH, DUCK_MIN_OVERLAP } from '../src/ui/hud/bannerDuck';

// A banner like the HUD's on an 852 × 393 viewport: centred, from ~64 to ~112 pt.
const rect = { left: 300, top: 64, right: 552, bottom: 112 };

describe('banner duck rule', () => {
  it('ducks when the head is inside the banner band', () => {
    // Feet at 0.30 H (118 pt), head ~54 pt above.
    expect(bannerCoversBody(rect, { x: 426, y: 64 }, { x: 426, y: 118 })).toBe(true);
  });

  it('does not duck when the Revenant is framed at the usual 0.47 H', () => {
    expect(bannerCoversBody(rect, { x: 426, y: 131 }, { x: 426, y: 185 })).toBe(false);
  });

  it('does not duck when the body is beside the banner', () => {
    expect(bannerCoversBody(rect, { x: 552 + DUCK_HALF_WIDTH + 1, y: 70 }, { x: 552 + DUCK_HALF_WIDTH + 1, y: 124 })).toBe(false);
    expect(bannerCoversBody(rect, { x: 552 + DUCK_HALF_WIDTH - 1, y: 70 }, { x: 552 + DUCK_HALF_WIDTH - 1, y: 124 })).toBe(true);
  });

  it('a hood that only touches the bottom edge does not fade the banner', () => {
    // Feet at the top of the comfort rectangle (0.42 H = 165 pt), head ~54 pt above: 111 pt, 1 pt into the banner.
    expect(bannerCoversBody(rect, { x: 426, y: 111 }, { x: 426, y: 165 })).toBe(false);
    expect(bannerCoversBody(rect, { x: 426, y: rect.bottom - DUCK_MIN_OVERLAP - 1 }, { x: 426, y: 160 })).toBe(true);
  });

  it('ignores an empty rectangle', () => {
    expect(bannerCoversBody({ left: 0, top: 0, right: 0, bottom: 0 }, { x: 0, y: 0 }, { x: 0, y: 10 })).toBe(false);
  });
});
