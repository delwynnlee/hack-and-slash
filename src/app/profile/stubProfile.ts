/**
 * W0 STUB ProfileService (SPEC §2.9): an IN-MEMORY profile with one starter-kit hero, so stream F's
 * CourtyardSession and stream E's screens can be built against real signatures before stream C lands
 * `src/app/profile/ProfileService.ts`. Owner after W0: stream C (replace, then delete this file).
 *
 * Behaviour (documented, deterministic):
 *  - one Lv 1 hero ('hero-stub' unless given) holding the starter kit: a Common Rusted Greatsword, item level 1,
 *    0 sockets, `source 'start'`, in the weapon slot; every other slot empty, a 40-cell empty bag;
 *  - `isDebug` is TRUE and nothing is ever written (`savePoint` / `flushNow` return true without storage);
 *  - `lootSink()` puts items into the first free bag cell and adds currency / glyphs to the in-memory wallet;
 *  - `actions` refuse everything (`ui/callbackStubs.ts` STUB_REASON) — equip / compare arrive with C;
 *  - `view()` builds the hero card from the W0 `heroSheet` stub; `compare` returns null, `markers` plain flags.
 */
import { hashString64 } from '../../core/rng';
import type { CellMarkers, HeroDoc, ProfileView } from '../../meta/types';
import { BAG_SIZE } from '../../meta/types';
import type { HeroCarry, HeroSpec } from '../../sim/hero/types';
import { xpToNext } from '../../sim/hero/xp';
import { heroSheet } from '../../sim/items/estimate';
import type { CurrencyId, GlyphId, ItemInstance } from '../../sim/items/types';
import { createLedger } from '../../sim/loot/ledger';
import type { LootSink } from '../../sim/loot/types';
import { stubInventoryActions } from '../../ui/callbackStubs';
import type { ProfileLoadReport, ProfileService, RunStartInfo, SaveHealth, SavePointReason } from './types';

/** The starter kit weapon (SPEC §3.5): a Common Rusted Greatsword i1 (9–15 comes from its base in A's data). */
export function starterWeapon(heroId: string, now = 0): ItemInstance {
  return {
    uid: hashString64(`start:${heroId}:0`), defVersion: 1,
    baseId: 'greatsword', baseTier: 1, rarity: 'common', itemLevel: 1, requiredLevel: 1,
    affixes: [], sockets: { max: 0, glyphs: [], bored: false }, enhance: 0, marks: { left: 0, max: 0 },
    condition: 'sound', veiled: false,
    acquired: { at: now, playSec: 0, source: 'start', areaId: 'courtyard', areaLevel: 1, heroLevel: 1 },
    flags: { favourite: false, junk: false, seen: true },
  };
}

/** A fresh Lv 1 hero document holding the starter kit (W0 stub data; C's meta/profile builds the real one). */
export function starterHeroDoc(heroId: string, seed: number, now = 0): HeroDoc {
  return {
    heroId, classId: 'revenant', createdAt: now, level: 1, xp: 0, playSec: 0,
    equipped: { weapon: starterWeapon(heroId, now) },
    bag: new Array<ItemInstance | null>(BAG_SIZE).fill(null),
    recovered: [],
    loadout: { primary: 'grave_cleave', slots: ['ruinous_leap', 'reaping_gale', 'earthsplitter'] },
    ledger: createLedger(seed),
    progress: { descentsUnlocked: 1, vigilKills: [], floorsCleared: 0, runs: 0, deaths: 0 },
    firsts: {},
  };
}

const PLAIN_MARKERS: CellMarkers = Object.freeze({ compare: null, unseen: false, levelUnmet: false, junk: false, favourite: false });

export function createStubProfileService(opts: { heroId?: string; seed?: number } = {}): ProfileService {
  const heroId = opts.heroId ?? 'hero-stub';
  const doc = starterHeroDoc(heroId, opts.seed ?? 1);
  const wallet: Record<CurrencyId, number> = { ash: 0, embers: 0, tears: 0 };
  const glyphs: Partial<Record<GlyphId, number>> = {};
  let loadoutVersion = 0;
  const saveHealth: SaveHealth = 'ok';
  const actions = stubInventoryActions();

  const allItems = (): ItemInstance[] => [
    ...Object.values(doc.equipped).filter((i): i is ItemInstance => !!i),
    ...doc.bag.filter((i): i is ItemInstance => !!i),
    ...doc.recovered,
  ];

  const sink: LootSink = {
    bagFree: () => doc.bag.reduce((n, c) => n + (c === null ? 1 : 0), 0),
    tryTakeItem: (item) => {
      const i = doc.bag.indexOf(null);
      if (i < 0) return false;
      doc.bag[i] = item;
      return true;
    },
    addCurrency: (id, n) => { wallet[id] += n; },
    addGlyph: (id) => { glyphs[id] = (glyphs[id] ?? 0) + 1; },
    knownUid: (uid) => allItems().some((i) => i.uid === uid),
  };

  return {
    load(): ProfileLoadReport {
      return { source: 'debug', heroId, reconciled: { removed: 0, deduplicated: 0, groundDropped: 0 }, saveHealth, notes: ['W0 stub profile: in memory, never saved'] };
    },
    get saveHealth(): SaveHealth { return saveHealth; },
    view(): ProfileView {
      const sheet = heroSheet(doc.level, doc.equipped, 2);
      return {
        heroId,
        hero: { level: doc.level, xp: doc.xp, xpToNext: xpToNext(doc.level), strike: sheet.strike, toughness: sheet.toughness, life: sheet.life, armour: sheet.armour },
        equipped: { ...doc.equipped }, bag: doc.bag.slice(), recovered: doc.recovered.slice(),
        wallet: { ...wallet }, glyphs: { ...glyphs }, stash: null, journal: null,
        saveHealth, loadoutVersion, isDebug: true,
        compare: () => null,
        markers: (uid) => (allItems().some((i) => i.uid === uid) ? PLAIN_MARKERS : null),
      };
    },
    actions,
    lootSink: () => sink,
    heroSpec(carry: HeroCarry | null): HeroSpec {
      return { heroId, level: doc.level, xp: doc.xp, equipped: { ...doc.equipped }, carry };
    },
    playSec: () => doc.playSec,
    addPlaySec(sec: number): void { if (sec > 0 && Number.isFinite(sec)) doc.playSec += sec; },
    beginRun(mode): RunStartInfo {
      void mode;
      const firstRuns = doc.progress.runs < 5;
      doc.ledger.run += 1;
      doc.ledger.attempt = 0;
      doc.ledger.rolledKeys = [];
      doc.progress.runs += 1;
      return { run: doc.ledger.run, ledger: doc.ledger, heroLevel: doc.level, firstRuns, playSec: doc.playSec };
    },
    syncHero(level: number, xp: number): void {
      if (level !== doc.level) loadoutVersion++;
      doc.level = level;
      doc.xp = xp;
    },
    savePoint(reason: SavePointReason): boolean { void reason; return true; },
    flushNow(reason): boolean { void reason; return true; },
    isDebug: true,
  };
}
