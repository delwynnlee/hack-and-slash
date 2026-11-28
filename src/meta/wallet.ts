/**
 * Wallet and the exactly-once banking of world pickups (SPEC §4.9, §8.4; C). Pure: every function returns new
 * objects and never mutates its inputs.
 *
 * Currency and glyphs picked up in a world go into the hero's OPEN CurrencyBatch (`HeroDoc.unbanked`, written
 * together with the ledger whose `rolledKeys` produced them). Once a hero write that holds a batch succeeded,
 * the batch is SEALED (the next pickup opens a new one); the next account write banks every sealed batch
 * (`wallet += amounts`, `banked[heroId] = seq`) and the hero then drops the banked batches. On load,
 * `bankStoredBatches` (inside reconcile) banks any stored batch the stored account has not seen. So whichever
 * of the two writes a crash interrupts, every pickup is counted exactly once (tests/persist-crash.test.ts).
 */
import type { AccountDoc, CurrencyBatch, CurrencyId, GlyphId, HeroDoc } from './types';

export const CURRENCY_IDS: readonly CurrencyId[] = ['ash', 'embers', 'tears'];
export const GLYPH_IDS: readonly GlyphId[] = ['vael', 'morrah', 'kindre', 'haemra', 'anvar'];

/** A wallet with every currency at 0. */
export function emptyWallet(): Record<CurrencyId, number> {
  return { ash: 0, embers: 0, tears: 0 };
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** A complete wallet from any value (unknown keys dropped, bad numbers 0). */
export function sanitizeWallet(raw: unknown): Record<CurrencyId, number> {
  const o = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const w = emptyWallet();
  for (const id of CURRENCY_IDS) w[id] = count(o[id]);
  return w;
}

/** Glyph counts from any value (zero counts dropped). */
export function sanitizeGlyphs(raw: unknown): Partial<Record<GlyphId, number>> {
  const o = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const g: Partial<Record<GlyphId, number>> = {};
  for (const id of GLYPH_IDS) { const n = count(o[id]); if (n > 0) g[id] = n; }
  return g;
}

/** `wallet + amounts` (new object). */
export function addToWallet(wallet: Readonly<Record<CurrencyId, number>>, amounts: Readonly<Partial<Record<CurrencyId, number>>>): Record<CurrencyId, number> {
  const w = { ...wallet };
  for (const id of CURRENCY_IDS) w[id] = (w[id] ?? 0) + count(amounts[id]);
  return w;
}

/** Can `cost` be paid? */
export function canAfford(wallet: Readonly<Record<CurrencyId, number>>, cost: Readonly<Partial<Record<CurrencyId, number>>>): boolean {
  return CURRENCY_IDS.every((id) => (wallet[id] ?? 0) >= count(cost[id]));
}

/** `glyphs + more` (new object). */
export function addGlyphs(glyphs: Readonly<Partial<Record<GlyphId, number>>>, more: Readonly<Partial<Record<GlyphId, number>>>): Partial<Record<GlyphId, number>> {
  const g: Partial<Record<GlyphId, number>> = { ...glyphs };
  for (const id of GLYPH_IDS) { const n = count(more[id]); if (n > 0) g[id] = (g[id] ?? 0) + n; }
  return g;
}

/** True if a batch holds nothing. */
export function batchEmpty(b: Readonly<CurrencyBatch>): boolean {
  return CURRENCY_IDS.every((id) => !count(b.currency[id])) && GLYPH_IDS.every((id) => !count(b.glyphs[id]));
}

/** The highest seq the account has banked for a hero (0 = none). */
export function bankedSeq(account: Readonly<AccountDoc>, heroId: string): number {
  return count(account.banked[heroId]);
}

/** Sum of the batches (currency and glyphs). */
export function sumBatches(batches: readonly CurrencyBatch[]): { currency: Record<CurrencyId, number>; glyphs: Partial<Record<GlyphId, number>> } {
  let currency = emptyWallet();
  let glyphs: Partial<Record<GlyphId, number>> = {};
  for (const b of batches) { currency = addToWallet(currency, b.currency); glyphs = addGlyphs(glyphs, b.glyphs); }
  return { currency, glyphs };
}

/** The account after banking `batches` of `heroId` (only batches with seq above the banked mark count). */
export function bankBatches(account: Readonly<AccountDoc>, heroId: string, batches: readonly CurrencyBatch[]): AccountDoc {
  const mark = bankedSeq(account, heroId);
  const fresh = batches.filter((b) => b.seq > mark);
  if (fresh.length === 0) return account as AccountDoc;
  const sum = sumBatches(fresh);
  const top = Math.max(mark, ...fresh.map((b) => b.seq));
  return {
    ...account,
    wallet: addToWallet(account.wallet, sum.currency),
    glyphs: addGlyphs(account.glyphs, sum.glyphs),
    banked: { ...account.banked, [heroId]: top },
  };
}

/**
 * Load-time banking (inside reconcile): bank the stored batches the stored account has not seen. The hero
 * drops only the batches the STORED account already holds; the freshly banked ones stay on the hero until an
 * account write persists them (they no longer count in `visibleWallet`, whose mark is the in-memory account's),
 * so a hero write before that account write cannot lose them.
 */
export function bankStoredBatches(account: Readonly<AccountDoc>, hero: Readonly<HeroDoc>): { account: AccountDoc; hero: HeroDoc; banked: number } {
  const mark = bankedSeq(account, hero.heroId);
  const fresh = hero.unbanked.filter((b) => b.seq > mark && !batchEmpty(b));
  const nextAccount = bankBatches(account, hero.heroId, fresh);
  const nextHero = fresh.length === hero.unbanked.length ? (hero as HeroDoc) : { ...hero, unbanked: fresh };
  return { account: nextAccount, hero: nextHero, banked: fresh.length };
}

/** The hero without the batches an account with banked mark `mark` already holds. */
export function pruneBanked(hero: Readonly<HeroDoc>, mark: number): HeroDoc {
  const keep = hero.unbanked.filter((b) => b.seq > mark);
  return keep.length === hero.unbanked.length ? (hero as HeroDoc) : { ...hero, unbanked: keep };
}

/** The wallet the player sees: banked + every unbanked batch the account has not banked yet. */
export function visibleWallet(account: Readonly<AccountDoc>, hero: Readonly<HeroDoc> | null): Record<CurrencyId, number> {
  if (!hero) return { ...account.wallet };
  const mark = bankedSeq(account, hero.heroId);
  return addToWallet(account.wallet, sumBatches(hero.unbanked.filter((b) => b.seq > mark)).currency);
}

/** The glyph counts the player sees (banked + unbanked). */
export function visibleGlyphs(account: Readonly<AccountDoc>, hero: Readonly<HeroDoc> | null): Partial<Record<GlyphId, number>> {
  if (!hero) return { ...account.glyphs };
  const mark = bankedSeq(account, hero.heroId);
  return addGlyphs(account.glyphs, sumBatches(hero.unbanked.filter((b) => b.seq > mark)).glyphs);
}

/** Next batch seq for a hero (above everything banked or held). */
export function nextBatchSeq(account: Readonly<AccountDoc>, hero: Readonly<HeroDoc>): number {
  let top = bankedSeq(account, hero.heroId);
  for (const b of hero.unbanked) top = Math.max(top, b.seq);
  return top + 1;
}

/**
 * The hero after a pickup of currency / a glyph: added to the open batch `openSeq` (created when absent).
 * The caller chooses `openSeq` (a sealed batch is never added to).
 */
export function addToBatch(hero: Readonly<HeroDoc>, openSeq: number, add: { currency?: Partial<Record<CurrencyId, number>>; glyphs?: Partial<Record<GlyphId, number>> }): HeroDoc {
  const list = hero.unbanked.slice();
  const i = list.findIndex((b) => b.seq === openSeq);
  const cur: CurrencyBatch = i >= 0 ? list[i] : { seq: openSeq, currency: {}, glyphs: {} };
  const currency: Partial<Record<CurrencyId, number>> = { ...cur.currency };
  for (const id of CURRENCY_IDS) { const n = count(add.currency?.[id]); if (n > 0) currency[id] = (currency[id] ?? 0) + n; }
  const glyphs = addGlyphs(cur.glyphs, add.glyphs ?? {});
  const next: CurrencyBatch = { seq: openSeq, currency, glyphs };
  if (i >= 0) list[i] = next; else list.push(next);
  return { ...hero, unbanked: list };
}
