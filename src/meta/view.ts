/**
 * The immutable ProfileView the UI reads (SPEC §2.4, §7.4; C). Pure: built from the documents plus the save
 * state; `compare` / `markers` are computed lazily and cached by (loadoutVersion, uid, slot) in a
 * `CompareCache` the service keeps across views, so re-reading the view after every action costs nothing for
 * the items already compared (≤ 0.1 ms per new compare).
 *
 *  - Hero card: level, XP and XP to next (content/classes/revenant.ts curve), Strike / Toughness / life / armour
 *    from `heroSheet` (sim/items/estimate.ts) at the view's area level.
 *  - Compare (bag and recovered items; equipped items → null): the slot asked for, else the item's slot (a ring:
 *    the weaker ring); `replaces` = what leaves the doll (a two-hander: weapon + off-hand); deltas from
 *    `compareDeltas` (an empty slot against its starter baseline); verdict 'upgrade' = one axis ≥ +3 % and
 *    neither ≤ −3 %, 'mixed' = one ≥ +3 % and one ≤ −3 %, 'downgrade' = one ≤ −3 % and none ≥ +3 %, else 'same';
 *    an off-hand refused under the worn two-hander is always 'same' (Inc 2 W0 review fix: off-hands drop from the
 *    inc2 pool and every Inc 1 weapon is two-handed); `blocked` = A's planEquip refusal text ("Requires Lv 6", "Bag
 *    full", "A two-handed weapon is equipped", …) or null.
 *  - Markers: compare ▲ / ▲▼ (bag and recovered only), unseen = !flags.seen, levelUnmet = requiredLevel > level,
 *    junk, favourite.
 */
import { xpToNextLevel } from '../content/classes/revenant';
import { EQUIP_SLOTS, displacedBy, equipSlotsFor, isTwoHandedItem, planEquip, refusalText } from '../sim/items/equip';
import { heroSheet } from '../sim/items/estimate';
import { INTERESTING_GAIN, compareBefore, compareDeltas, compareSlot, compareVerdict } from '../sim/items/interesting';
import type { CurrencyId, EquipSlot, ItemInstance } from '../sim/items/types';
import { enhanceQuoteOf, forgeActionAvailable, salvageQuoteOf } from './forge';
import { bagFree, locateItem } from './profile';
import type { AccountDoc, CellMarkers, CompareModel, ExpeditionResumeView, HeroDoc, ProfileView, ReadOnlyCause, SaveHealth } from './types';
import { visibleGlyphs, visibleWallet } from './wallet';

/** Compare / marker cache shared by successive views (cleared when the loadout version changes). */
export class CompareCache {
  private version = -1;
  private readonly compares = new Map<string, CompareModel | null>();
  /** Per-slot "before" estimates and the weaker ring of this loadout (shared by every compare of the version). */
  readonly before = new Map<EquipSlot, { strike: number; toughness: number }>();
  weakerRing: EquipSlot | null = null;
  /** Drop everything when `loadoutVersion` moved on. */
  sync(loadoutVersion: number): void {
    if (loadoutVersion !== this.version) {
      this.version = loadoutVersion;
      this.compares.clear();
      this.before.clear();
      this.weakerRing = null;
    }
  }
  get(key: string): CompareModel | null | undefined { return this.compares.get(key); }
  set(key: string, v: CompareModel | null): void { this.compares.set(key, v); }
  get size(): number { return this.compares.size; }
}

export interface ViewInput {
  hero: Readonly<HeroDoc>;
  account: Readonly<AccountDoc>;
  saveHealth: SaveHealth;
  /** Why saveHealth is 'readOnly' (ProfileView.readOnlyCause; null otherwise). Omitted = the view leaves the member out. */
  readOnlyCause?: ReadOnlyCause | null;
  isDebug: boolean;
  /** Changes whenever the equipped items or the level change (and with anything a compare depends on). */
  loadoutVersion: number;
  /** Area level of the estimates (the courtyard area of the hero's level outside a run). */
  areaLevel: number;
  cache?: CompareCache;
  /**
   * Inc 2 (C): fill the optional Chapel / Forge members (absent = the Inc 1 view, the members stay undefined). The
   * expedition line is LAZY (read on access only: it may regenerate the saved floor once to count its rooms).
   */
  inc2?: {
    /** The saved, non-stale expedition's Continue line (null = none); called at most once per view. */
    expedition: () => ExpeditionResumeView | null;
    /** The wallet Enhance may spend: the banked wallet plus every sealed batch (meta/forge.ts module doc). */
    spendable: Readonly<Record<CurrencyId, number>>;
  };
}

/** Verdict of a compare (SPEC §7.4 markers). */
export function verdictOf(strike: number, toughness: number, threshold = INTERESTING_GAIN): CompareModel['verdict'] {
  return compareVerdict(strike, toughness, threshold);
}

/**
 * The compare of one bag / recovered item (null for equipped or unknown uids). `cache` (optional) shares the
 * per-slot "before" estimates and the weaker ring across the compares of one loadout version.
 */
export function compareItem(hero: Readonly<HeroDoc>, uid: string, slot: EquipSlot | undefined, areaLevel: number, cache?: CompareCache): CompareModel | null {
  const loc = locateItem(hero, uid);
  if (!loc || loc.where === 'equipped') return null;
  const item = loc.item;
  const ctx = { level: hero.level, equipped: hero.equipped, areaLevel };
  const slots = equipSlotsFor(item);
  let target: EquipSlot | null;
  if (slot && slots.includes(slot)) target = slot;
  else if (slots.length > 1 && cache) target = cache.weakerRing ??= compareSlot(item, ctx);
  else target = compareSlot(item, ctx);
  if (!target) {
    return { uid, slot: slot ?? 'weapon', replaces: [], strikeDelta: 0, toughnessDelta: 0, verdict: 'same', unequips: null, blocked: 'Unknown item' };
  }
  const plan = planEquip(hero.equipped, item, { heroLevel: hero.level, bagFree: bagFree(hero), fromBag: loc.where === 'bag', slot: target });
  let before = cache?.before.get(target);
  if (!before) { before = compareBefore(target, ctx); cache?.before.set(target, before); }
  const d = compareDeltas(item, target, ctx, before);
  const unequips = target === 'weapon' && isTwoHandedItem(item) && hero.equipped.offhand ? hero.equipped.offhand : null;
  // An off-hand under the worn two-hander cannot be equipped ('twoHanded'): it is no upgrade, so never ▲ / ▲▼ (no grid
  // marker, no bag preselection) — the rule of isInterestingRare and urnUpgradeScore. Its deltas stay for the compare
  // block (what it would add beside a one-hander), with the refusal as `blocked`.
  const handsRefused = !plan.ok && plan.reason === 'twoHanded';
  return {
    uid, slot: target,
    replaces: displacedBy(hero.equipped, item, target),
    strikeDelta: d.strike, toughnessDelta: d.toughness,
    verdict: handsRefused ? 'same' : verdictOf(d.strike, d.toughness),
    unequips,
    blocked: plan.ok ? null : refusalText(plan),
  };
}

/** Build the view (see module doc). */
export function buildProfileView(input: ViewInput): ProfileView {
  const { hero, account, areaLevel } = input;
  const cache = input.cache ?? new CompareCache();
  cache.sync(input.loadoutVersion);
  const sheet = heroSheet(hero.level, hero.equipped, areaLevel);
  const equipped: Partial<Record<EquipSlot, ItemInstance>> = {};
  for (const s of EQUIP_SLOTS) { const it = hero.equipped[s]; if (it) equipped[s] = it; }
  const compare = (uid: string, slot?: EquipSlot): CompareModel | null => {
    const key = `${uid}|${slot ?? ''}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const c = compareItem(hero, uid, slot, areaLevel, cache);
    cache.set(key, c);
    return c;
  };
  const markers = (uid: string): CellMarkers | null => {
    const loc = locateItem(hero, uid);
    if (!loc) return null;
    const it = loc.item;
    const c = loc.where === 'equipped' ? null : compare(uid);
    return {
      compare: c?.verdict === 'upgrade' ? 'upgrade' : c?.verdict === 'mixed' ? 'mixed' : null,
      unseen: !it.flags.seen,
      levelUnmet: it.requiredLevel > hero.level,
      junk: it.flags.junk,
      favourite: it.flags.favourite,
    };
  };
  const view: ProfileView = {
    heroId: hero.heroId,
    hero: {
      level: hero.level, xp: hero.xp, xpToNext: xpToNextLevel(hero.level),
      strike: sheet.strike, toughness: sheet.toughness, life: sheet.life, armour: sheet.armour,
    },
    equipped: Object.freeze(equipped),
    bag: Object.freeze(hero.bag.slice()),
    recovered: Object.freeze(hero.recovered.slice()),
    wallet: Object.freeze(visibleWallet(account, hero)),
    glyphs: Object.freeze(visibleGlyphs(account, hero)),
    stash: null,
    journal: null,
    saveHealth: input.saveHealth,
    ...(input.readOnlyCause !== undefined ? { readOnlyCause: input.readOnlyCause } : {}),
    loadoutVersion: input.loadoutVersion,
    isDebug: input.isDebug,
    compare,
    markers,
  };
  if (input.inc2) addInc2Members(view, input, input.inc2);
  return Object.freeze(view);
}

/** The Inc 2 optional members (see ViewInput.inc2): progress, Continue, the last expedition, Forge quotes. */
function addInc2Members(view: ProfileView, input: ViewInput, x: NonNullable<ViewInput['inc2']>): void {
  const { hero, account, saveHealth } = input;
  const p = hero.progress;
  const m = view as { -readonly [K in keyof ProfileView]: ProfileView[K] };
  m.progress = Object.freeze({ descentsUnlocked: p.descentsUnlocked, floorsCleared: p.floorsCleared, runs: p.runs, deaths: p.deaths });
  let exp: ExpeditionResumeView | null | undefined;
  Object.defineProperty(view, 'expedition', { enumerable: true, get: () => (exp === undefined ? (exp = x.expedition()) : exp) });
  const last = hero.lastExpedition;
  m.lastExpedition = last ? Object.freeze({
    descent: last.descent, floorReached: last.floorReached, roomsCleared: last.roomsCleared, timeSec: last.timeSec, deaths: last.deaths,
    itemsByRarity: { ...last.itemsByRarity }, bestFind: last.bestFind ? { ...last.bestFind } : null, end: last.end, endedAt: last.endedAt,
  }) : null;
  let forge: boolean | undefined;
  Object.defineProperty(view, 'forgeAvailable', { enumerable: true, get: () => (forge ??= forgeActionAvailable(hero, x.spendable)) });
  m.enhanceQuote = (uid: string) => enhanceQuoteOf(hero, x.spendable, uid, saveHealth);
  m.salvageQuote = (uids: readonly string[]) => salvageQuoteOf(hero, account, uids, saveHealth);
}
