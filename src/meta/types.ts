/**
 * Profile documents and the profile view (M2, SPEC §8.2, §2.4). Owner after W0: stream C. Types only.
 *
 * `src/meta` is a PURE layer (SPEC §2.1): it may import src/core, src/sim/items/**, src/sim/loot/types.ts,
 * src/sim/hero/types.ts, src/sim/dungeon/types.ts and src/content/** (and src/sim/loot/ledger.ts for
 * `createLedger`); never sim/world, render, ui, input, audio, app or persist (tests/arch-boundaries.test.ts).
 * persist and ui may import THIS file, its types and its numeric constants (BAG_SIZE, RECOVERED_MAX): keep it to
 * types, type-only imports and numeric constants (no functions, classes or enums; the arch test checks it).
 *
 * Stores (SPEC §8.1; every one a SaveStore with A/B slots, checksum and migrations; C's src/persist/*):
 * `hc.account` → AccountDoc (v1), `hc.hero.<heroId>` → HeroDoc (v1), `hc.run.<heroId>` → RunDoc (v1, Inc 2),
 * `hc.stash` → StashDoc (v1, Inc 4); debug runs use the `hc.dev.` prefix (SPEC §8.7). Every schema change bumps
 * the doc's version with a migration (AGENTS.md); `tests/fixtures/saves/inc<N>/` freezes each increment.
 */
import type {
  AreaId, ClassId, CurrencyId, EquipSlot, GlyphId, ItemInstance, Rarity, VerseId,
} from '../sim/items/types';
import type { GroundSnapshot, LootLedger } from '../sim/loot/types';
import type { HeroCarry } from '../sim/hero/types';

export type { AreaId, ClassId, CurrencyId, EquipSlot, GlyphId, HeroCarry, ItemInstance, LootLedger, Rarity, VerseId };

/** Bag size (SPEC §7.4: 8 × 5 at a 44 pt pitch). */
export const BAG_SIZE = 40;
/** Max items in HeroDoc.recovered (version-mismatch rescue, SPEC §8.5). */
export const RECOVERED_MAX = 20;

/** Health of the profile's last writes (SPEC §7.13). 'readOnly' = a newer build owns the slots. */
export type SaveHealth = 'ok' | 'failing' | 'readOnly';

/** One hero (`hc.hero.<heroId>`, worst case 50 K chars with 70 items). */
export interface HeroDoc {
  heroId: string; classId: 'revenant'; createdAt: number;
  level: number;
  /** XP into the current level. */
  xp: number;
  /** Unpaused gameplay seconds, every mode (menus, inventory, Chapel and pause excluded). Every C2 time uses it. */
  playSec: number;
  equipped: Partial<Record<EquipSlot, ItemInstance>>;
  /** BAG_SIZE cells; null = empty. */
  bag: (ItemInstance | null)[];
  /** ≤ RECOVERED_MAX items saved from a version mismatch; shown under Worn with "Take". */
  recovered: ItemInstance[];
  /** An array, not a tuple: an M4 ultimate fits. */
  loadout: { primary: string; slots: (string | null)[] };
  /** The only source of run / attempt (SPEC §8.2). */
  ledger: LootLedger;
  progress: { descentsUnlocked: number; vigilKills: number[] /* per Descent */; floorsCleared: number; runs: number; deaths: number };
  /** C2 evidence: playSec of each first and the mode it came from (SPEC §4.13). */
  firsts: Partial<Record<'magic' | 'rare' | 'interestingRare' | 'legendary', { sec: number; mode: 'courtyard' | 'ossuary' }>>;
}

/** The account (`hc.account`, 20 K). */
export interface AccountDoc {
  heroes: { id: string; classId: ClassId; level: number }[];
  activeHero: string | null;
  wallet: Record<CurrencyId, number>;
  glyphs: Partial<Record<GlyphId, number>>;
  /** Forge stream (uint32 state) for salvage amounts (SPEC §4.9). */
  forgeRng: number;
  journal: {
    bases: Record<string, 1>; affixBest: Record<string, number>; glyphs: Record<string, 1>; verses: Record<string, 'tablet' | 'experiment'>;
    named: Record<string, number>; bestiary: Record<string, number>;
    bosses: Record<string, { kills: number; firstAtSec: number; bestSec: number }>;
  };
  /** Ring of the last 64 removed uids (salvaged …), for reconcile. */
  removedUids: string[];
  stashTabs: number;
  records: { courtyardRuns: number; expeditions: number; fastestExpeditionSec: number | null; deepestDescent: number };
}

/** Per-expedition statistics (results, stairs summary, report v3). */
export interface ExpeditionStats {
  kills: number; elites: number; roomsCleared: number; deaths: number; damageDealt: number; damageTaken: number;
  itemsByRarity: Record<Rarity, number>; ash: number; embers: number; xp: number; levels: number; bestFindUid: string | null;
}

/** The expedition checkpoint (`hc.run.<heroId>`, Inc 2, 30 K with 40 ground items). */
export interface RunDoc {
  dungeonId: 'ossuary'; genVersion: number; contentHash: string; encounterVersion: number;
  presentation: 'chamber' | 'floor';
  runSeed: number;
  /** Foreign key only: must equal HeroDoc.ledger.run, else the RunDoc is stale and discarded (SPEC §8.2). */
  run: number;
  descent: number; floor: number; areaLevels: number[];
  rooms: { cleared: number[]; visited: number[]; chestsOpened: number[]; fontsUsed: number[]; secretRevealed: boolean };
  current: { roomId: number; fromDoor: number | null; killedSpawns: number[]; bossPhase?: 1 | 2; phaseCarry?: HeroCarry };
  ground: GroundSnapshot[]; carry: HeroCarry; stats: ExpeditionStats; playSec: number; startedAt: number;
}

/** The shared stash (`hc.stash`, Inc 4): tabs × 48 cells. */
export interface StashDoc { tabs: (ItemInstance | null)[][] }

// ───────────────────────────── ProfileView (built by C's src/app/profile; read by E's UI) ─────────────────────────────

/** The hero card (SPEC §7.4). Strike / Toughness from `heroSheet` (sim/items/estimate.ts). */
export interface HeroCardView { level: number; xp: number; xpToNext: number; strike: number; toughness: number; life: number; armour: number }

/**
 * A compare of one item against what it would replace (SPEC §7.4). Deltas are FRACTIONS of the current value
 * (0.03 = +3 %). Two-handers compare against weapon + off-hand together (`unequips` = the evicted off-hand).
 */
export interface CompareModel {
  uid: string;
  /** The slot it would go into (a ring: the slot asked for, else the weaker ring). */
  slot: EquipSlot;
  /** The equipped items it replaces (empty slot: the starter baseline is used for the deltas, none listed). */
  replaces: readonly ItemInstance[];
  strikeDelta: number;
  toughnessDelta: number;
  /** 'upgrade': one axis ≥ +3 % and neither below −3 %; 'mixed': one up, one down (a decision); else 'downgrade' / 'same'. */
  verdict: 'upgrade' | 'mixed' | 'downgrade' | 'same';
  /** Off-hand moved to the bag by a two-hander ("Unequips: <off-hand>"). */
  unequips: ItemInstance | null;
  /** Why Equip is disabled ("Requires Lv 6", "Bag full"), else null. */
  blocked: string | null;
}

/** Per-cell markers of the bag grid (SPEC §7.4). */
export interface CellMarkers {
  /** ▲ green clear upgrade / ▲▼ amber mixed / none. */
  compare: 'upgrade' | 'mixed' | null;
  /** Ember dot. */
  unseen: boolean;
  /** Red bar: requiredLevel > hero level. */
  levelUnmet: boolean;
  junk: boolean;
  favourite: boolean;
}

/** Journal summary (Inc 4; null before). Denominator 136 in M2 (SPEC §7.10). */
export interface JournalSummary { found: number; total: number }

/**
 * Immutable snapshot of the profile for the UI (SPEC §2.4). The UI re-reads it after every InventoryActions call.
 * `compare` / `markers` are cached by (loadoutVersion, uid); ≤ 0.1 ms per item.
 */
export interface ProfileView {
  readonly heroId: string;
  readonly hero: HeroCardView;
  readonly equipped: Readonly<Partial<Record<EquipSlot, ItemInstance>>>;
  /** BAG_SIZE cells; null = empty. */
  readonly bag: readonly (ItemInstance | null)[];
  readonly recovered: readonly ItemInstance[];
  readonly wallet: Readonly<Record<CurrencyId, number>>;
  readonly glyphs: Readonly<Partial<Record<GlyphId, number>>>;
  /** Inc 4; null before. */
  readonly stash: readonly (readonly (ItemInstance | null)[])[] | null;
  /** Inc 4; null before. */
  readonly journal: JournalSummary | null;
  readonly saveHealth: SaveHealth;
  /** Changes whenever equipped items or the level change (compare cache key). */
  readonly loadoutVersion: number;
  /** In-memory debug hero (SPEC §8.7): the UI shows "Debug — not saved". */
  readonly isDebug: boolean;
  /** Compare a bag / recovered item against the equipped one(s); null for an unknown uid. */
  compare(uid: string, slot?: EquipSlot): CompareModel | null;
  /** Markers of one item; null for an unknown uid. */
  markers(uid: string): CellMarkers | null;
}
