/**
 * Results 3-tap prompt (SPEC §7.11, report v3 "Prompt"): best find among the 3 best items (rarity, then upgrades,
 * then pick-up order; the run's best find always offered), excitement 1–5, Again / Rest as the real navigation.
 * The answer is produced exactly once; skipped steps stay null; ≤ 3 taps when each step is answered once; tester
 * mode (Inc 4) ignores steps 1–2.
 */
import { describe, expect, it } from 'vitest';
import { BEST_FIND_CHOICES, bestCandidates, countByRarity, ResultsPrompt } from '../src/ui/results/prompt';
import type { SpoilsSummary } from '../src/ui/types';

const spoils = (): SpoilsSummary => ({
  items: [
    { uid: 'c1', rarity: 'common', name: 'Kettle Hat', upgrade: false },
    { uid: 'm1', rarity: 'magic', name: 'Grave Maul of Litanies', upgrade: false },
    { uid: 'c2', rarity: 'common', name: 'Riding Boots', upgrade: true },
    { uid: 'm2', rarity: 'magic', name: 'Hale Kettle Hat', upgrade: true },
    { uid: 'r1', rarity: 'rare', name: 'Watch Halberd', upgrade: false },
  ],
  currency: { ash: 14, embers: 1 },
  xp: 420, levelsGained: 1, bestFindUid: null,
});

describe('best-find choices', () => {
  it('the 3 best: rarity first, then upgrades, then pick-up order', () => {
    expect(bestCandidates(spoils()).map((i) => i.uid)).toEqual(['r1', 'm2', 'm1']);
    expect(BEST_FIND_CHOICES).toBe(3);
  });

  it('the shell\'s best find is always offered; fewer items → fewer choices; none → none', () => {
    const s = { ...spoils(), bestFindUid: 'c2' };
    const c = bestCandidates(s).map((i) => i.uid);
    expect(c[0]).toBe('c2');
    expect(c.length).toBe(3);
    expect(bestCandidates({ ...spoils(), items: spoils().items.slice(0, 1) }).map((i) => i.uid)).toEqual(['c1']);
    expect(bestCandidates(undefined)).toEqual([]);
  });

  it('items by rarity for the results row', () => {
    expect(countByRarity(spoils())).toEqual([{ rarity: 'common', count: 2 }, { rarity: 'magic', count: 2 }, { rarity: 'rare', count: 1 }]);
    expect(countByRarity(undefined)).toEqual([]);
  });
});

describe('the prompt', () => {
  it('three taps: best find, excitement, Again', () => {
    const p = new ResultsPrompt('run-7', bestCandidates(spoils()));
    p.pickBest('r1');
    p.setExcitement(4);
    const a = p.finish(true);
    expect(a).toEqual({ runId: 'run-7', again: true, bestFindUid: 'r1', excitement: 4 });
    expect(p.taps).toBe(3);
    expect(p.finish(false)).toBeNull();
  });

  it('every step is optional: Rest with nothing answered; leaving another way records again = null', () => {
    const p = new ResultsPrompt('run-8', bestCandidates(spoils()));
    expect(p.finish(false)).toEqual({ runId: 'run-8', again: false, bestFindUid: null, excitement: null });
    const q = new ResultsPrompt('run-9', []);
    expect(q.finish(null)).toEqual({ runId: 'run-9', again: null, bestFindUid: null, excitement: null });
    expect(q.taps).toBe(0);
  });

  it('tapping a chosen find or pip again clears it; out-of-range and unknown picks are ignored', () => {
    const p = new ResultsPrompt('r', bestCandidates(spoils()));
    p.pickBest('m2');
    p.pickBest('m2');
    expect(p.bestFindUid).toBeNull();
    p.pickBest('c1'); // not one of the three offered
    expect(p.bestFindUid).toBeNull();
    p.setExcitement(5);
    p.setExcitement(5);
    expect(p.excitement).toBeNull();
    p.setExcitement(0);
    p.setExcitement(6);
    p.setExcitement(2.5);
    expect(p.excitement).toBeNull();
    p.setExcitement(1);
    expect(p.excitement).toBe(1);
  });

  it('nothing changes after the answer', () => {
    const p = new ResultsPrompt('r', bestCandidates(spoils()));
    p.finish(true);
    p.pickBest('r1');
    p.setExcitement(3);
    expect(p.bestFindUid).toBeNull();
    expect(p.excitement).toBeNull();
  });

  it('tester mode (Inc 4): steps 1–2 are not taken, only the navigation is recorded', () => {
    const p = new ResultsPrompt('t', bestCandidates(spoils()), true);
    p.pickBest('r1');
    p.setExcitement(5);
    expect(p.finish(true)).toEqual({ runId: 't', again: true, bestFindUid: null, excitement: null });
  });
});
