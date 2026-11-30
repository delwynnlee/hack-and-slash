/**
 * Worst-case document sizes (SPEC §8.1; M2_PLAN §2.8 C persist-size). One slot record (key + `HC|…` header + JSON)
 * of each M2 document at its worst case, built from REAL rolled items (the largest Inc 1–4 roll of every base,
 * tests/fixtures/saves/inc1/worstCase.ts):
 *  - HeroDoc: 70 items (10 worn, 40 bag, 20 recovered) and a full ledger (512 Ossuary keys, named finds);
 *  - AccountDoc: a full journal (every base, affix best, named, bestiary), 64 removed uids, every wallet field;
 *  - RunDoc (Inc 2): RUN_GROUND_MAX ground items of the largest roll, every list of a 20-room floor full.
 * The budgets are the constants in src/meta/types.ts (HERO_DOC_MAX_CHARS, ACCOUNT_DOC_MAX_CHARS, RUN_DOC_MAX_CHARS).
 */
import { describe, expect, it } from 'vitest';
import { ACCOUNT_DOC_MAX_CHARS, HERO_DOC_MAX_CHARS, RUN_DOC_MAX_CHARS, RUN_GROUND_MAX } from '../src/meta/types';
import { DOC_BUDGET_CHARS, docChars } from '../src/persist/quota';
import { sanitizeRunDoc } from '../src/persist/run';
import { largestItem, worstAccount, worstHero, worstRunDoc } from './fixtures/saves/inc1/worstCase';

describe('worst-case document sizes (SPEC §8.1)', () => {
  it('one item is ≈ 650 chars at most', () => {
    const len = JSON.stringify(largestItem()).length;
    expect(len).toBeLessThanOrEqual(700);
  });

  it(`HeroDoc ≤ ${HERO_DOC_MAX_CHARS} chars per slot with 70 items and a full ledger`, () => {
    const chars = docChars('hc.hero.hzzzzzzzzzz.a', JSON.stringify(worstHero()));
    expect(chars).toBeLessThanOrEqual(HERO_DOC_MAX_CHARS);
  });

  it(`AccountDoc ≤ ${ACCOUNT_DOC_MAX_CHARS} chars per slot`, () => {
    const chars = docChars('hc.account.a', JSON.stringify(worstAccount()));
    expect(chars).toBeLessThanOrEqual(ACCOUNT_DOC_MAX_CHARS);
  });

  it(`RunDoc ≤ ${RUN_DOC_MAX_CHARS} chars per slot with ${RUN_GROUND_MAX} ground items of the largest roll (Inc 2)`, () => {
    const doc = worstRunDoc();
    expect(doc.ground).toHaveLength(RUN_GROUND_MAX);
    // The worst case is a valid checkpoint the store keeps as it is (so the measured record is what would be written).
    expect(sanitizeRunDoc(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    const chars = docChars('hc.dev.run.hzzzzzzzzzz.a', JSON.stringify(doc));
    expect(chars).toBeLessThanOrEqual(RUN_DOC_MAX_CHARS);
    expect(DOC_BUDGET_CHARS.run).toBe(RUN_DOC_MAX_CHARS);
  });
});
