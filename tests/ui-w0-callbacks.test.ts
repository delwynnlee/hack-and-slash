/**
 * W0 expectations of stream E's files (M2_PLAN §2.4; SPEC §2.4): the documented no-op UiCallbacks stubs and the
 * M2 HUD announce hold times. Seeded by the lead at W0; OWNER: stream E. When F wires a real callback, its stub
 * expectation here can go (the stub stays for ui/preview.ts until E retires it).
 */
import { describe, expect, it } from 'vitest';
import { m2CallbackStubs, STUB_REASON } from '../src/ui/callbackStubs';
import { HOLD_SEC } from '../src/ui/hud/announceQueue';

describe('ui/callbackStubs W0 stubs (E)', () => {
  it('inventory refuses (markSeen too), no profile, empty probe and storage', async () => {
    const cb = m2CallbackStubs();
    expect(cb.inventory.equip('x')).toEqual({ ok: false, reason: STUB_REASON });
    expect(cb.inventory.markSeen(['x'])).toEqual({ ok: false, reason: STUB_REASON });
    expect(cb.getProfileView()).toBeNull();
    expect(cb.getPreviewFeatures()).toEqual([]);
    expect(await cb.onBakeProbe()).toEqual({ rows: [], peakRtMB: 0, capped: false });
    expect(cb.getStorageUsage().totalChars).toBe(0);
    expect(cb.deleteOldReports(3)).toBe(0);
  });
});

describe('ui/hud/announceQueue (E)', () => {
  it('HUD announce hold times for the M2 styles (SPEC §2.4)', () => {
    expect(HOLD_SEC).toMatchObject({ room: 1.2, floor: 2.0, level: 1.6, loot: 2.0, boss: 2.5, secret: 1.6 });
  });
});
