/**
 * `src/app/features.ts` mechanics (SPEC §2.6, §11.1; stream F; was the W0 `app-w0-features` file): preview opt-in
 * in `hc.preview`, Device-tests rows, side-file features off in the single-file build, and the app's icon provider
 * following `manifestIcons`. The FEATURES VALUES are lead-owned and pinned in tests/w0-contracts.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { FEATURES, Features, PREVIEW_KEY, readPreviewOptIns, SIDE_FILE_FEATURES, SINGLE_FILE_BUILD } from '../src/app/features';
import { createItemIcons } from '../src/app/icons';
import { FaultyStorage } from './helpers/faultyStorage';

describe('app/features', () => {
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

  it('the courtyard flag: reachable on every device once on (Inc 1 integration); a preview flag needs the opt-in', () => {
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

  it('the icon provider: ManifestIcons (procedural fallback) while manifestIcons is enabled, else ProceduralIcons', () => {
    const flags = { ...FEATURES, manifestIcons: 'on' as const };
    expect(createItemIcons(new Features(flags, new FaultyStorage(), false)).source).toBe('manifest');
    expect(createItemIcons(new Features(flags, new FaultyStorage(), true)).source).toBe('procedural');
    expect(createItemIcons(new Features({ ...FEATURES, manifestIcons: 'off' }, new FaultyStorage(), false)).source).toBe('procedural');
  });

  it('opting out of a preview feature hides it again; unknown ids are refused', () => {
    const store = new FaultyStorage();
    const f = new Features({ ...FEATURES, courtyard: 'preview' }, store);
    expect(f.setPreview('courtyard', true)).toBe(true);
    expect(f.enabled('courtyard')).toBe(true);
    expect(f.setPreview('courtyard', false)).toBe(true);
    expect(f.enabled('courtyard')).toBe(false);
    expect(store.getItem(PREVIEW_KEY)).toBe('[]');
    expect(f.setPreview('bogus' as never, true)).toBe(false);
  });

  it('an off feature never turns on by opt-in', () => {
    const store = new FaultyStorage({}, { [PREVIEW_KEY]: '["vigil"]' });
    expect(new Features({ ...FEATURES, vigil: 'off' }, store).enabled('vigil')).toBe(false);
  });
});
