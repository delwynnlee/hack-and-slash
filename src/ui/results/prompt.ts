/**
 * The results screen's optional 3-tap prompt (SPEC §7.11; pure, tests/ui-prompt.test.ts):
 *  (1) Best find: tap one of the 3 best items of the run (tap again to clear), or skip;
 *  (2) Excitement: 5 pips 1–5 (tap again to clear);
 *  (3) Again / Rest: the real navigation buttons, so "one more run" is recorded as behaviour.
 * The answer (PromptAnswer, report v3 "Prompt") is produced once, by the navigation: Again → again true,
 * Rest → false, leaving any other way (Title, Escape) → null. Skipped steps stay null.
 * Tester profiles (Inc 4) hide steps 1–2 (`testerMode`): no question may prime "one more run".
 */
import type { Rarity } from '../../sim/items/types';
import type { PromptAnswer, SpoilsSummary } from '../types';

export const BEST_FIND_CHOICES = 3;

const RANK: Readonly<Record<Rarity, number>> = { common: 0, magic: 1, rare: 2, set: 2, legendary: 3, mythic: 4 };

export type SpoilItem = SpoilsSummary['items'][number];

/**
 * The best finds to offer: highest rarity first, then upgrades, then pick-up order. The run's `bestFindUid`
 * (if the shell set one) is always included.
 */
export function bestCandidates(spoils: SpoilsSummary | undefined, n = BEST_FIND_CHOICES): SpoilItem[] {
  if (!spoils) return [];
  const indexed = spoils.items.map((it, i) => ({ it, i }));
  indexed.sort((a, b) => (RANK[b.it.rarity] - RANK[a.it.rarity]) || (Number(b.it.upgrade) - Number(a.it.upgrade)) || (a.i - b.i));
  const out = indexed.slice(0, n).map((x) => x.it);
  const best = spoils.bestFindUid;
  if (best && !out.some((x) => x.uid === best)) {
    const b = spoils.items.find((x) => x.uid === best);
    if (b) { out.pop(); out.unshift(b); }
  }
  return out;
}

/** Items found per rarity, in rarity order (results row "items by rarity"). */
export function countByRarity(spoils: SpoilsSummary | undefined): { rarity: Rarity; count: number }[] {
  const counts = new Map<Rarity, number>();
  for (const it of spoils?.items ?? []) counts.set(it.rarity, (counts.get(it.rarity) ?? 0) + 1);
  return (['common', 'magic', 'rare', 'legendary', 'mythic', 'set'] as const)
    .filter((r) => (counts.get(r) ?? 0) > 0)
    .map((r) => ({ rarity: r, count: counts.get(r) ?? 0 }));
}

export class ResultsPrompt {
  private best: string | null = null;
  private excite: PromptAnswer['excitement'] = null;
  private done = false;
  /** Taps spent on the prompt (≤ 3 when every step is answered once). */
  taps = 0;

  constructor(readonly runId: string, readonly choices: readonly SpoilItem[], readonly testerMode = false) {}

  get bestFindUid(): string | null { return this.best; }
  get excitement(): PromptAnswer['excitement'] { return this.excite; }
  get answered(): boolean { return this.done; }

  /** Step 1: tap a find (tap it again to clear). Unknown uids are ignored. */
  pickBest(uid: string): void {
    if (this.done || this.testerMode || !this.choices.some((c) => c.uid === uid)) return;
    this.taps++;
    this.best = this.best === uid ? null : uid;
  }

  /** Step 2: a pip 1–5 (tap the same pip again to clear). */
  setExcitement(n: number): void {
    if (this.done || this.testerMode || !Number.isInteger(n) || n < 1 || n > 5) return;
    this.taps++;
    const v = n as 1 | 2 | 3 | 4 | 5;
    this.excite = this.excite === v ? null : v;
  }

  /** Step 3: the navigation. Returns the answer once; later calls return null. */
  finish(again: boolean | null): PromptAnswer | null {
    if (this.done) return null;
    this.done = true;
    if (again !== null) this.taps++;
    return { runId: this.runId, again, bestFindUid: this.best, excitement: this.excite };
  }
}
