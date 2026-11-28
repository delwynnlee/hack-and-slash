/**
 * W0 stub expectations of stream C (M2_PLAN §2.4; SPEC §2.9, §5) that still hold after Inc 1: the shape of the
 * shared fixture tests/fixtures/profileView.ts. (The in-memory ProfileService stub was deleted at the Inc 1
 * integration once F used createProfileService; its service suite is persist-profile.) OWNER: stream C. The hero, XP, estimate and
 * interesting stubs are real now; their suites are hero-parity, hero-loadout, xp-curve, estimate, interesting.
 */
import { describe, expect, it } from 'vitest';
import { sampleProfileView, starterProfileView } from './fixtures/profileView';

describe('tests/fixtures/profileView.ts (C after W0)', () => {
  it('sample view: 3 equipped, 8 in a 40-cell bag, markers follow the CellMarkers rules', () => {
    const v = sampleProfileView();
    expect(Object.keys(v.equipped).sort()).toEqual(['helm', 'ring1', 'weapon']);
    expect(v.bag).toHaveLength(40);
    const bag = v.bag.filter((c) => c !== null);
    expect(bag).toHaveLength(8);
    expect(bag.some((i) => i.veiled)).toBe(false);
    const byBase = (b: string) => bag.find((i) => i.baseId === b)!;
    expect(v.markers(byBase('studded_jack').uid)).toMatchObject({ compare: 'upgrade', unseen: true, levelUnmet: false });
    expect(v.markers(byBase('signet').uid)).toMatchObject({ compare: 'upgrade', levelUnmet: true });
    expect(v.compare(byBase('signet').uid, 'ring1')).toMatchObject({ verdict: 'mixed', slot: 'ring1', blocked: 'Requires Lv 13' });
    expect(v.compare(byBase('signet').uid, 'ring1')?.replaces.map((i) => i.uid)).toEqual([v.equipped.ring1!.uid]);
    expect(v.markers(byBase('maul').uid)).toMatchObject({ favourite: true, levelUnmet: false });
    expect(v.markers(byBase('riding_boots').uid)?.junk).toBe(true);
    expect(v.compare(v.equipped.weapon!.uid)).toBeNull();
    expect(v.compare('nope')).toBeNull();
  });

  it('starter view: Lv 1, only the starter weapon, empty bag', () => {
    const v = starterProfileView();
    expect(v.hero.level).toBe(1);
    expect(v.equipped.weapon?.acquired.source).toBe('start');
    expect(v.bag.every((c) => c === null)).toBe(true);
  });
});
