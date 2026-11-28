/**
 * W0 expectations of stream F's `src/app/features.ts` mechanics (M2_PLAN §2.4; SPEC §2.6, §11.1): preview opt-in
 * in `hc.preview`, Device-tests rows, and side-file features off in the single-file build. Seeded by the lead at W0;
 * OWNER: stream F. The FEATURES VALUES are lead-owned and pinned in tests/w0-contracts.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { FEATURES, Features, PREVIEW_KEY, readPreviewOptIns, SIDE_FILE_FEATURES, SINGLE_FILE_BUILD } from '../src/app/features';
import { FaultyStorage } from './helpers/faultyStorage';

describe('app/features (F after W0)', () => {
  it('preview opt-in in hc.preview (malformed values ignored); rows for Device tests', () => {
    const store = new FaultyStorage({}, { [PREVIEW_KEY]: '["ossuary","bogus",3]' });
    const f = new Features({ ...FEATURES, courtyard: 'on', ossuary: 'preview', forge: 'preview' }, store);
    expect(f.enabled('ossuary')).toBe(true);
    expect(f.enabled('forge')).toBe(false);
    expect(f.enabled('courtyard')).toBe(true);
    expect(f.setPreview('forge', true)).toBe(true);
    expect(store.getItem(PREVIEW_KEY)).toBe('["ossuary","forge"]');
    expect(new Features({ ...FEATURES, forge: 'preview' }, store).enabled('forge')).toBe(true);
    expect([...readPreviewOptIns(new FaultyStorage({}, { [PREVIEW_KEY]: '{not json' }))]).toEqual([]);
    expect(f.rows().find((r) => r.id === 'forge')).toEqual({ id: 'forge', label: 'The Forge', state: 'preview', optedIn: true, enabled: true });
  });

  it('the contract-tag courtyard (preview) is reachable only on opted-in devices', () => {
    expect(new Features(FEATURES, new FaultyStorage()).enabled('courtyard')).toBe(FEATURES.courtyard === 'on');
    expect(new Features(FEATURES, new FaultyStorage({}, { [PREVIEW_KEY]: '["courtyard"]' })).enabled('courtyard')).toBe(true);
  });

  it('side-file features (manifestIcons) are never enabled in the single-file build', () => {
    expect(SIDE_FILE_FEATURES).toEqual(['manifestIcons']);
    expect(SINGLE_FILE_BUILD).toBe(false); // Vitest runs the PWA config (vite.config.ts define)
    const flags = { ...FEATURES, manifestIcons: 'on' as const };
    expect(new Features(flags, new FaultyStorage(), false).enabled('manifestIcons')).toBe(true);
    const single = new Features(flags, new FaultyStorage(), true);
    expect(single.enabled('manifestIcons')).toBe(false);
    expect(single.rows().find((r) => r.id === 'manifestIcons')?.enabled).toBe(false);
  });
});
