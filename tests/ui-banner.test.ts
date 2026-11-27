import { describe, expect, it } from 'vitest';
import { HUD_MAX_STEP } from '../src/ui/Hud';
import { AnnounceQueue, HOLD_SEC, LEAVE_SEC } from '../src/ui/hud/announceQueue';

describe('HUD banners run on real time at low frame rates', () => {
  it('does not clip ordinary slow frames (4 fps = 0.25 s per frame)', () => {
    expect(HUD_MAX_STEP).toBeGreaterThanOrEqual(0.25);
  });

  it('a wave banner shown at 4 fps leaves after its real hold time', () => {
    const q = new AnnounceQueue();
    q.push({ text: 'Wave 2', sub: 'Six husks rise', style: 'wave' });
    const frame = Math.min(0.25, HUD_MAX_STEP);
    expect(q.update(frame)?.kind).toBe('show');
    let t = 0;
    let hidden = -1;
    for (let i = 0; i < 40 && hidden < 0; i++) {
      t += frame;
      if (q.update(frame)?.kind === 'hide') hidden = t;
    }
    expect(hidden).toBeGreaterThanOrEqual(HOLD_SEC.wave - 1e-9);
    expect(hidden).toBeLessThanOrEqual(HOLD_SEC.wave + frame + 1e-9);
    expect(LEAVE_SEC).toBeLessThan(1);
  });
});
