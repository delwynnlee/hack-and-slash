/**
 * Hand-written ProfileView snapshots (M2_PLAN §1.3, §2.6) built from tests/fixtures/items/sample.ts, so E (inventory
 * grid, doll strip, compare, markers, hero card) and F (sessions) can build against a realistic profile before C's
 * ProfileService lands. Seeded by the lead at W0; OWNER AFTER W0: stream C (`tests/fixtures/profileView.ts`).
 *
 *  - `sampleProfileView()`: a Lv 6 hero wearing the Magic greatsword, the max-socket Kettle Hat and the Magic ring
 *    (ring1); eight items in the 40-cell bag (unseen, junk, favourite, above-level, a shield blocked by the
 *    two-hander, the Mythic); Ash and Embers in the wallet. The veiled sample stays a ground item.
 *  - `starterProfileView()`: a fresh Lv 1 hero holding only the starter kit (cold-start, first-open tests).
 *
 * The hero-card numbers and compare deltas are ILLUSTRATIVE (they come from C's `heroSheet` / compare once they
 * land); markers follow the CellMarkers rules (compare verdict, unseen = !flags.seen, levelUnmet =
 * requiredLevel > hero level, junk, favourite). `compare` is fixed per uid; a ring compare honours `slot`.
 */
import type { CellMarkers, CompareModel, EnhanceQuote, ExpeditionResumeView, LastExpeditionView, ProfileView, SalvageQuote, SaveHealth } from '../../src/meta/types';
import type { EquipSlot, ItemInstance } from '../../src/sim/items/types';
import { sampleItem, type SampleName } from './items/sample';
import { sampleInc2Item } from './items/sampleInc2';

/** Bag cells (SPEC §7.4); fixtures do not import the runtime constant so they never depend on meta's code. */
const BAG_CELLS = 40;

type CompareRow = Omit<CompareModel, 'uid' | 'replaces' | 'unequips'> & { replaces: SampleName[]; unequips?: SampleName };

function view(opts: {
  heroId: string; level: number; xp: number; xpToNext: number; life: number; armour: number; strike: number; toughness: number;
  equipped: Partial<Record<EquipSlot, SampleName>>; bag: SampleName[]; wallet: { ash: number; embers: number; tears: number };
  compare: Partial<Record<SampleName, CompareRow | ((slot: EquipSlot | undefined) => CompareRow)>>; loadoutVersion: number;
}): ProfileView {
  const byName = new Map<SampleName, ItemInstance>();
  const get = (n: SampleName): ItemInstance => {
    let it = byName.get(n);
    if (!it) { it = sampleItem(n); byName.set(n, it); }
    return it;
  };
  const equipped: Partial<Record<EquipSlot, ItemInstance>> = {};
  for (const [slot, n] of Object.entries(opts.equipped) as [EquipSlot, SampleName][]) equipped[slot] = get(n);
  const bag: (ItemInstance | null)[] = new Array<ItemInstance | null>(BAG_CELLS).fill(null);
  opts.bag.forEach((n, i) => { bag[i] = get(n); });
  const nameOf = new Map<string, SampleName>();
  for (const n of [...Object.values(opts.equipped), ...opts.bag] as SampleName[]) nameOf.set(get(n).uid, n);
  const inBag = (uid: string): boolean => bag.some((c) => c?.uid === uid);

  const compare = (uid: string, slot?: EquipSlot): CompareModel | null => {
    const n = nameOf.get(uid);
    if (!n || !inBag(uid)) return null;
    const row = opts.compare[n];
    if (!row) return null;
    const r = typeof row === 'function' ? row(slot) : row;
    return { ...r, uid, replaces: r.replaces.map(get), unequips: r.unequips ? get(r.unequips) : null };
  };
  const markers = (uid: string): CellMarkers | null => {
    const n = nameOf.get(uid);
    if (!n) return null;
    const it = get(n);
    const c = inBag(uid) ? compare(uid) : null;
    return {
      compare: c?.verdict === 'upgrade' ? 'upgrade' : c?.verdict === 'mixed' ? 'mixed' : null,
      unseen: !it.flags.seen, levelUnmet: it.requiredLevel > opts.level, junk: it.flags.junk, favourite: it.flags.favourite,
    };
  };
  return {
    heroId: opts.heroId,
    hero: { level: opts.level, xp: opts.xp, xpToNext: opts.xpToNext, strike: opts.strike, toughness: opts.toughness, life: opts.life, armour: opts.armour },
    equipped, bag, recovered: [], wallet: opts.wallet, glyphs: {}, stash: null, journal: null,
    saveHealth: 'ok', loadoutVersion: opts.loadoutVersion, isDebug: false, compare, markers,
  };
}

/** A Lv 6 hero mid-progress (see module doc). */
export function sampleProfileView(): ProfileView {
  return view({
    heroId: 'hero-sample', level: 6, xp: 120, xpToNext: 390, life: 182, armour: 41, strike: 31.4, toughness: 236,
    equipped: { weapon: 'magicGreatsword', helm: 'maxSocketHelm', ring1: 'magicRing' },
    bag: ['rareHelm', 'unseenChest', 'rareMaul', 'rareRingAboveLevel', 'bastion', 'mythicPlate', 'starter', 'junkBoots'],
    wallet: { ash: 47, embers: 2, tears: 0 },
    loadoutVersion: 3,
    compare: {
      rareHelm: { slot: 'helm', replaces: ['maxSocketHelm'], strikeDelta: 0.03, toughnessDelta: 0.14, verdict: 'upgrade', blocked: 'Requires Lv 9' },
      unseenChest: { slot: 'chest', replaces: [], strikeDelta: 0, toughnessDelta: 0.09, verdict: 'upgrade', blocked: null },
      rareMaul: { slot: 'weapon', replaces: ['magicGreatsword'], strikeDelta: 0.22, toughnessDelta: 0, verdict: 'upgrade', blocked: null },
      rareRingAboveLevel: (slot) => slot === 'ring1'
        ? { slot: 'ring1', replaces: ['magicRing'], strikeDelta: 0.06, toughnessDelta: -0.04, verdict: 'mixed', blocked: 'Requires Lv 13' }
        : { slot: 'ring2', replaces: [], strikeDelta: 0.06, toughnessDelta: 0, verdict: 'upgrade', blocked: 'Requires Lv 13' },
      // Under the worn two-hander an off-hand is refused and never ▲ (meta/view.ts compareItem; Inc 2 W0 review fix).
      bastion: { slot: 'offhand', replaces: [], strikeDelta: 0, toughnessDelta: 0.12, verdict: 'same', blocked: 'A two-handed weapon is equipped' },
      mythicPlate: { slot: 'chest', replaces: [], strikeDelta: 0, toughnessDelta: 0.35, verdict: 'upgrade', blocked: 'Requires Lv 15' },
      starter: { slot: 'weapon', replaces: ['magicGreatsword'], strikeDelta: -0.31, toughnessDelta: 0, verdict: 'downgrade', blocked: null },
      junkBoots: { slot: 'boots', replaces: [], strikeDelta: 0, toughnessDelta: 0.03, verdict: 'upgrade', blocked: null },
    },
  });
}

/** A fresh Lv 1 hero with only the starter kit equipped and an empty bag. */
export function starterProfileView(): ProfileView {
  return view({
    heroId: 'hero-new', level: 1, xp: 0, xpToNext: 200, life: 120, armour: 20, strike: 12.1, toughness: 120,
    equipped: { weapon: 'starter' }, bag: [], wallet: { ash: 0, embers: 0, tears: 0 }, loadoutVersion: 0, compare: {},
  });
}

// ───────────────────────────── Inc 2 W0 delta (lead; owner after W0: stream C) ─────────────────────────────

/**
 * The sample hero with three items in `recovered` (SPEC §7.4 "recovered under Worn", §8.5: a version-mismatch rescue),
 * for E's Worn badge and Take flow: a Rare shield, a Magic caster haft and a Magic belt (tests/fixtures/items/sampleInc2.ts).
 * `compare` / `markers` answer null for them (as for any non-bag uid in these fixtures).
 */
export function recoveredProfileView(): ProfileView {
  const base = sampleProfileView();
  return { ...base, recovered: [sampleInc2Item('heater'), sampleInc2Item('ironScepter'), sampleInc2Item('deepFlaskBelt')] };
}

/** Fixture-local Enhance cost (ITEM_DESIGN §6: 10 n² Ash, n − 5 Embers from +6); content/items/rules.ts ENHANCE_COSTS is the source. */
const enhanceCostAt = (n: number): { ash: number; embers: number } => ({ ash: 10 * n * n, embers: Math.max(0, n - 5) });
/** Fixture-local salvage yields (illustrative: the real ones are random draws on the account Forge stream). */
const SALVAGE_GAIN: Readonly<Record<string, { ash: number; embers: number }>> = { common: { ash: 3, embers: 0 }, magic: { ash: 6, embers: 0 }, rare: { ash: 10, embers: 1 } };

/**
 * The Chapel's view (SPEC §7.2, §7.9; E's ChapelScreen, Descent picker, Continue card and ForgeScreen): the sample hero
 * with the Inc 2 optional members filled — Descents I–II unlocked, a saved expedition (Descent I · Floor 2 · Chamber 8,
 * `tests/fixtures/runDoc.ts` sampleRunDoc), the last expedition summary, a Forge action available, and deterministic
 * Enhance / Salvage quotes. Options override any of them (`expedition: null` = no Continue).
 */
export function chapelProfileView(o: {
  descentsUnlocked?: number; expedition?: ExpeditionResumeView | null; lastExpedition?: LastExpeditionView | null; saveHealth?: SaveHealth;
} = {}): ProfileView {
  const base = sampleProfileView();
  const items = [...Object.values(base.equipped), ...base.bag].filter((i): i is NonNullable<typeof i> => !!i);
  const find = (uid: string) => items.find((i) => i.uid === uid) ?? null;
  const saveHealth = o.saveHealth ?? 'ok';
  const enhanceQuote = (uid: string): EnhanceQuote | null => {
    const it = find(uid);
    if (!it) return null;
    const from = it.enhance, to = from + 1;
    if (to > 10) return { uid, from, to: from, cost: { ash: 0, embers: 0 }, affordable: false, blocked: 'Already +10', after: null };
    const cost = enhanceCostAt(to);
    const affordable = base.wallet.ash >= cost.ash && base.wallet.embers >= cost.embers;
    const blocked = saveHealth !== 'ok' ? 'Saving is failing — Enhance is disabled until it works again' : affordable ? null : `Need ${cost.ash} Grave Ash`;
    return { uid, from, to, cost, affordable, blocked, after: { ...it, enhance: to } };
  };
  const salvageQuote = (uids: readonly string[]): SalvageQuote => {
    const ok: string[] = [];
    const refused: { uid: string; reason: string }[] = [];
    const gain = { ash: 0, embers: 0 };
    for (const uid of uids) {
      const it = base.bag.find((c) => c?.uid === uid) ?? null;
      if (!it) refused.push({ uid, reason: find(uid) ? 'Unequip it first' : 'Not in the bag' });
      else if (it.flags.favourite) refused.push({ uid, reason: 'Favourite' });
      else { ok.push(uid); const g = SALVAGE_GAIN[it.rarity] ?? SALVAGE_GAIN.rare; gain.ash += g.ash; gain.embers += g.embers; }
    }
    const blocked = saveHealth !== 'ok' ? 'Saving is failing — salvage is disabled until it works again' : ok.length === 0 ? 'Nothing to salvage' : null;
    return { uids: ok, refused, gain, glyphs: {}, blocked };
  };
  return {
    ...base,
    saveHealth,
    progress: { descentsUnlocked: o.descentsUnlocked ?? 2, floorsCleared: 4, runs: 9, deaths: 2 },
    expedition: o.expedition !== undefined ? o.expedition : {
      descent: 1, floor: 2, floors: 3, chamber: 8, roomsCleared: 6, roomsTotal: 12, areaLevel: 3, atFloorEntry: false, shifted: false, presentation: 'chamber',
    },
    lastExpedition: o.lastExpedition !== undefined ? o.lastExpedition : {
      descent: 1, floorReached: 3, roomsCleared: 37, timeSec: 912, deaths: 1, itemsByRarity: { common: 9, magic: 5, rare: 1 },
      bestFind: { name: 'Heater', rarity: 'rare' }, end: 'gate', endedAt: Date.UTC(2026, 11, 2, 20, 0, 0),
    },
    forgeAvailable: true,
    enhanceQuote,
    salvageQuote,
  };
}
