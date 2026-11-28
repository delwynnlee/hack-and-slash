/**
 * Pure profile operations (SPEC §8.2, §5.1, §1.3; C): new documents, the hero spec, starting a run, the
 * level/XP sync, firsts, and the uid index. Pure: inputs are never mutated; every op returns new objects
 * (items are treated as immutable, so an earlier document stays valid for a rollback, SPEC §7.13).
 *
 * The starter kit (SPEC §3.5) is A's `starterWeapon` (a Common Rusted Greatsword i1, 9–15, 0 sockets, source
 * 'start'); every other slot is empty. A new hero's ledger is A's `createLedger(seed)` (the anchor times are drawn
 * once, here, at creation).
 */
import { hashString64 } from '../core/rng';
import { HERO_CLASS_ID, HERO_PRIMARY, HERO_SLOTS } from '../content/classes/revenant';
import type { HeroCarry, HeroSpec } from '../sim/hero/types';
import { EQUIP_SLOTS } from '../sim/items/equip';
import { starterWeapon } from '../sim/items/roll';
import type { EquipSlot, ItemInstance } from '../sim/items/types';
import { beginRun as ledgerBeginRun, createLedger } from '../sim/loot/ledger';
import type { LootLedger } from '../sim/loot/types';
import type { AccountDoc, HeroDoc } from './types';
import { BAG_SIZE } from './types';
import { emptyWallet } from './wallet';

export type RunMode = 'courtyard' | 'ossuary';

/** Runs that get the opening urn's Magic-upgrade floor (SPEC §1.3). */
export const FIRST_RUNS = 5;

/** A stable hero id from a creation seed ('h' + 10 base-36 characters). */
export function newHeroId(seed: number): string {
  return `h${hashString64(`hero:${seed >>> 0}`).slice(0, 10)}`;
}

/** The uid of a hero's k-th starter weapon (k = 0 at creation; a repair re-issue uses the next free k). */
export function starterUid(heroId: string, k = 0): string {
  return hashString64(`start:${heroId}:${k}`);
}

/** The starter Rusted Greatsword of a hero (seen, stamped `at`). */
export function starterKitWeapon(heroId: string, now: number, k = 0): ItemInstance {
  const it = starterWeapon(starterUid(heroId, k));
  return { ...it, acquired: { ...it.acquired, at: now }, flags: { ...it.flags, seen: true } };
}

/** A fresh Lv 1 hero holding the starter kit. */
export function newHeroDoc(heroId: string, seed: number, now: number): HeroDoc {
  return {
    heroId, classId: HERO_CLASS_ID, createdAt: now, level: 1, xp: 0, playSec: 0,
    equipped: { weapon: starterKitWeapon(heroId, now) },
    bag: new Array<ItemInstance | null>(BAG_SIZE).fill(null),
    recovered: [],
    loadout: { primary: HERO_PRIMARY, slots: [...HERO_SLOTS] },
    ledger: createLedger(seed),
    progress: { descentsUnlocked: 1, vigilKills: [], floorsCleared: 0, runs: 0, deaths: 0 },
    firsts: {},
    unbanked: [],
  };
}

/** A fresh account (no hero yet). */
export function newAccountDoc(): AccountDoc {
  return {
    heroes: [], activeHero: null,
    wallet: emptyWallet(), glyphs: {}, forgeRng: 0x2f6b9d31,
    journal: { bases: {}, affixBest: {}, glyphs: {}, verses: {}, named: {}, bestiary: {}, bosses: {} },
    removedUids: [], stashTabs: 6,
    records: { courtyardRuns: 0, expeditions: 0, fastestExpeditionSec: null, deepestDescent: 0 },
    banked: {},
  };
}

/** The account with `hero` registered and active. */
export function withHero(account: Readonly<AccountDoc>, hero: Readonly<HeroDoc>): AccountDoc {
  const heroes = account.heroes.filter((h) => h.id !== hero.heroId);
  heroes.push({ id: hero.heroId, classId: hero.classId, level: hero.level });
  return { ...account, heroes, activeHero: hero.heroId };
}

/** The hero for a new world (equipped copied; the sim never sees the profile). */
export function heroSpecOf(hero: Readonly<HeroDoc>, carry: HeroCarry | null): HeroSpec {
  const equipped: Partial<Record<EquipSlot, ItemInstance>> = {};
  for (const s of EQUIP_SLOTS) { const it = hero.equipped[s]; if (it) equipped[s] = it; }
  return { heroId: hero.heroId, level: hero.level, xp: hero.xp, equipped, carry };
}

export interface RunStart { hero: HeroDoc; run: number; ledger: LootLedger; firstRuns: boolean; playSec: number; heroLevel: number }

/**
 * Start a courtyard run / expedition (SPEC §8.2): `ledger.run + 1`, attempt 0, `rolledKeys` cleared, the run
 * counted in `progress.runs`. `firstRuns` = fewer than FIRST_RUNS runs BEFORE this one (SPEC §1.3).
 */
export function beginRunDoc(hero: Readonly<HeroDoc>, mode: RunMode): RunStart {
  void mode;
  const firstRuns = hero.progress.runs < FIRST_RUNS;
  const ledger = ledgerBeginRun(hero.ledger);
  const next: HeroDoc = { ...hero, ledger, progress: { ...hero.progress, runs: hero.progress.runs + 1 } };
  return { hero: next, run: ledger.run, ledger, firstRuns, playSec: hero.playSec, heroLevel: hero.level };
}

/** The account after a run started (records). */
export function countRunStart(account: Readonly<AccountDoc>, mode: RunMode): AccountDoc {
  const r = account.records;
  return { ...account, records: mode === 'courtyard' ? { ...r, courtyardRuns: r.courtyardRuns + 1 } : { ...r, expeditions: r.expeditions + 1 } };
}

/** Copy the hero entity's level and XP into the doc (the entity is the authority during a run). */
export function syncHeroLevel(hero: Readonly<HeroDoc>, level: number, xp: number): HeroDoc {
  if (hero.level === level && hero.xp === xp) return hero as HeroDoc;
  return { ...hero, level, xp };
}

/** The account's hero list with the hero's current level. */
export function syncAccountHero(account: Readonly<AccountDoc>, hero: Readonly<HeroDoc>): AccountDoc {
  const i = account.heroes.findIndex((h) => h.id === hero.heroId);
  if (i >= 0 && account.heroes[i].level === hero.level) return account as AccountDoc;
  return withHero(account, hero);
}

export type FirstKind = 'magic' | 'rare' | 'interestingRare' | 'legendary';

/**
 * The hero after a pickup's C2 "firsts" (SPEC §4.13): playSec and mode of the first Magic, Rare, interesting
 * Rare and Legendary (Mythic counts as Legendary-class). Unchanged when nothing is new.
 */
export function recordFirsts(hero: Readonly<HeroDoc>, item: ItemInstance, playSec: number, mode: RunMode, interesting: boolean): HeroDoc {
  const add: FirstKind[] = [];
  if (item.rarity === 'magic') add.push('magic');
  if (item.rarity === 'rare') add.push('rare');
  if (item.rarity === 'rare' && interesting) add.push('interestingRare');
  if (item.rarity === 'legendary' || item.rarity === 'mythic') add.push('legendary');
  const fresh = add.filter((k) => !hero.firsts[k]);
  if (fresh.length === 0) return hero as HeroDoc;
  const firsts = { ...hero.firsts };
  for (const k of fresh) firsts[k] = { sec: playSec, mode };
  return { ...hero, firsts };
}

/** Every item the hero holds (equipped in doll order, bag, recovered). */
export function heroItems(hero: Readonly<HeroDoc>): ItemInstance[] {
  const out: ItemInstance[] = [];
  for (const s of EQUIP_SLOTS) { const it = hero.equipped[s]; if (it) out.push(it); }
  for (const c of hero.bag) if (c) out.push(c);
  for (const r of hero.recovered) out.push(r);
  return out;
}

/** Where a uid is in the hero doc. */
export type ItemLocation = { where: 'equipped'; slot: EquipSlot; item: ItemInstance } | { where: 'bag'; index: number; item: ItemInstance } | { where: 'recovered'; index: number; item: ItemInstance };

export function locateItem(hero: Readonly<HeroDoc>, uid: string): ItemLocation | null {
  for (const s of EQUIP_SLOTS) { const it = hero.equipped[s]; if (it && it.uid === uid) return { where: 'equipped', slot: s, item: it }; }
  for (let i = 0; i < hero.bag.length; i++) { const it = hero.bag[i]; if (it && it.uid === uid) return { where: 'bag', index: i, item: it }; }
  for (let i = 0; i < hero.recovered.length; i++) { const it = hero.recovered[i]; if (it.uid === uid) return { where: 'recovered', index: i, item: it }; }
  return null;
}

/** Free bag cells. */
export function bagFree(hero: Readonly<HeroDoc>): number {
  let n = 0;
  for (const c of hero.bag) if (c === null) n++;
  return n;
}

/**
 * The hero after taking `item` into the first free bag cell (`acquired.at` stamped), or null when the bag is
 * full. The item is stored unseen unless the roll marked it seen.
 */
export function takeIntoBag(hero: Readonly<HeroDoc>, item: ItemInstance, now: number): HeroDoc | null {
  const i = hero.bag.indexOf(null);
  if (i < 0) return null;
  const bag = hero.bag.slice();
  bag[i] = { ...item, acquired: { ...item.acquired, at: now } };
  return { ...hero, bag };
}
