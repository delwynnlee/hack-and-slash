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
import type { DungeonVersions, PresentationMode, RoomArrival } from '../sim/dungeon/types';

export type { AreaId, ClassId, CurrencyId, EquipSlot, GlyphId, HeroCarry, ItemInstance, LootLedger, Rarity, VerseId };
/** Inc 2 W0: re-exported for persist and ui, which may import only this file of meta (SPEC §2.1). */
export type { DungeonVersions, GroundSnapshot, PresentationMode, RoomArrival };

/** Bag size (SPEC §7.4: 8 × 5 at a 44 pt pitch). */
export const BAG_SIZE = 40;
/** Max items in HeroDoc.recovered (version-mismatch rescue, SPEC §8.5). */
export const RECOVERED_MAX = 20;
/** AccountDoc.removedUids is a ring of this many uids (SPEC §8.2). */
export const REMOVED_UIDS_MAX = 64;
/** Highest hero level (content/classes/revenant.ts HERO_LEVEL_CAP; persist and ui read it here). */
export const HERO_LEVEL_MAX = 20;
/** HeroDoc.ledger.rolledKeys cap (SPEC §4.2). */
export const ROLLED_KEYS_MAX = 512;
/** SaveStore versions of the M2 documents (SPEC §8.1); a schema change bumps them with a migration. */
export const HERO_DOC_VERSION = 1;
export const ACCOUNT_DOC_VERSION = 1;
/**
 * Worst-case characters of one slot (SPEC §8.1; tests/persist-size.test.ts). The hero budget is 60 K, not the
 * SPEC's 50 K: 70 items at ≈ 630 chars are ≈ 45 K, and a full ledger (512 Ossuary rolledKeys) adds ≈ 13 K
 * (measured 58.8 K; a lead request to update SPEC §8.1).
 */
export const HERO_DOC_MAX_CHARS = 60_000;
export const ACCOUNT_DOC_MAX_CHARS = 20_000;
/** Inc 2 W0: SaveStore version of `hc.run.<heroId>` (SPEC §8.1); a schema change bumps it with a migration. */
export const RUN_DOC_VERSION = 1;
/**
 * Inc 2: worst-case characters of one `hc.run` slot. SPEC §8.1 says 30 K with 40 ground items; C measured 30.6 K
 * (tests/persist-size.test.ts: 40 ground items of the largest roll ≈ 28 K, plus a full 20-room floor, two full
 * statistics blocks and a phase carry), so the budget is 32 K (a lead request to update SPEC §8.1; the quota gate
 * counts it, ≈ +8 K over both slots of the owner and dev profiles).
 */
export const RUN_DOC_MAX_CHARS = 32_000;
/**
 * Inc 2 W0: RunDoc.ground cap (SPEC §4.8, §8.1): ≤ 40 per floor (≤ 16 per room, Rare+ first). Mirrors content/loot/
 * rules.ts GROUND_SAVED_PER_FLOOR for persist, which may not import content (tests/w0-contracts.test.ts pins them equal).
 */
export const RUN_GROUND_MAX = 40;
/**
 * Inc 2 (C): flask and dodge charges a "full" carry asks for (a new expedition, a rise, a carry repaired without them):
 * `applyCarry` (sim/hero/create.ts) clamps them to the world's potionMax / dodgeMax, so a deeper flask belt is honoured.
 * Here (not meta/expedition.ts) so persist/run.ts can default a missing charge count to it.
 */
export const FULL_CHARGES = 99;

/**
 * Health of the profile's last writes (SPEC §7.13). 'failing' = a write was refused (storage full or blocked; retried at
 * every safe point). 'readOnly' = until a reload, this instance writes no document because another instance (a second
 * tab) wrote the save since this one loaded it (SPEC §8.3 r2.3) or a newer build owns both slots of the account or the
 * hero; or it cannot write the expedition checkpoint because a newer build owns both of its slots (only the checkpoint is
 * refused then: the hero and the account keep saving; app/profile/ProfileService.ts `runLocked`).
 */
export type SaveHealth = 'ok' | 'failing' | 'readOnly';

/**
 * Why saveHealth is 'readOnly' (ProfileView.readOnlyCause): 'otherInstance' = another instance (a second tab) wrote the
 * save since this one loaded it (a reload continues); 'newerBuild' = a newer build owns both slots of the account, the
 * hero or the expedition checkpoint (the run lock).
 */
export type ReadOnlyCause = 'otherInstance' | 'newerBuild';

/**
 * Currency and glyphs picked up in a world but not yet BANKED into AccountDoc.wallet / glyphs (C, Inc 1
 * addition to SPEC §8.2; exactly-once rule of SPEC §8.4). The batch is written in the same HeroDoc write as
 * the ledger whose `rolledKeys` produced it; the next account write adds every batch the stored hero holds
 * and records `AccountDoc.banked[heroId] = seq`. A batch with `seq ≤ banked[heroId]` is already in the wallet
 * and is ignored (reconcile drops it), so a crash between the two writes neither loses nor doubles currency.
 */
export interface CurrencyBatch {
  seq: number;
  currency: Partial<Record<CurrencyId, number>>;
  glyphs: Partial<Record<GlyphId, number>>;
}

/** One hero (`hc.hero.<heroId>`, worst case ≈ 59 K chars with 70 items and a full ledger: HERO_DOC_MAX_CHARS). */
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
  /** Currency / glyphs not yet banked into the account (see CurrencyBatch). Usually empty or one batch. */
  unbanked: CurrencyBatch[];
  /**
   * Inc 2 (C; lead ruling on the Chapel footer, docs/M2_INC2_HANDOFF.md §6.2): the last ENDED expedition of this hero.
   * OPTIONAL and additive, so HeroDoc stays at version 1: an Inc 1 build's `sanitizeHeroDoc` rebuilds the doc field by
   * field and simply drops it (tests/persist-run.test.ts proves it with a frozen copy of the Inc 1 validator); the footer
   * is then hidden until the next expedition ends. Its `run` also marks a leftover RunDoc of that run as ended.
   */
  lastExpedition?: LastExpeditionRecord;
  /** Once per expedition. A durable hero write can restore the boss journal after an interrupted account write. */
  lastVigilKill?: {
    run: number; descent: number; firstOnDescent: boolean; firstEver: boolean;
    journal: AccountDoc['journal']['bosses'][string];
  };
}

/** Inc 2 (C): HeroDoc.lastExpedition — the Chapel footer's view plus the ledger run it ended (see HeroDoc). */
export interface LastExpeditionRecord extends LastExpeditionView {
  /** HeroDoc.ledger.run of the ended expedition. */
  run: number;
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
  /** heroId → the highest CurrencyBatch.seq already added to the wallet (exactly-once banking, see CurrencyBatch). */
  banked: Record<string, number>;
}

/**
 * Per-expedition statistics (results, stairs summary, report v3). FINAL at the Inc 2 W0 delta (it is persisted inside
 * RunDoc v1 twice: `stats` for the expedition, `floorStats` for the current floor). Add a field only with a RunDoc
 * migration.
 */
export interface ExpeditionStats {
  kills: number; elites: number;
  /** Regular rooms cleared (the HUD's semantics: a room without an encounter counts on its first visit). */
  roomsCleared: number;
  /** Sealed encounters cleared (combat + elite rooms and guarded treasure; the results row, SPEC §7.11). */
  encountersCleared: number;
  floorsCleared: number;
  secretsFound: number; chestsOpened: number;
  deaths: number; damageDealt: number; damageTaken: number;
  itemsByRarity: Record<Rarity, number>;
  ash: number; embers: number;
  /** Martyr's Tears (the Vigil's first-kill reward, Inc 3); 0 in Inc 2. */
  tears: number;
  xp: number; levels: number;
  bestFindUid: string | null;
  /** playSec spent on each floor (index = floor − 1): report v3 floor times, the stairs summary. */
  floorSec: number[];
}

/**
 * The expedition checkpoint (`hc.run.<heroId>`, Inc 2, ≤ RUN_DOC_MAX_CHARS with RUN_GROUND_MAX ground items). FINAL v1
 * shape at the Inc 2 W0 delta (SPEC §8.2 + the W0 additions marked below; C's persist/run.ts, meta/expedition.ts).
 * Positions in `ground` are FLOOR-frame (sim/dungeon/types.ts header). Room, chest and spawn ids follow the dungeon
 * conventions (chest ids unique per floor; fonts by room id; spawns = plan spawn indices).
 */
export interface RunDoc {
  dungeonId: 'ossuary'; genVersion: number; contentHash: string; encounterVersion: number;
  /** A view choice, not a version: a 'floor' doc resumes as chambers when `floorView` is off on this device. */
  presentation: PresentationMode;
  runSeed: number;
  /**
   * Foreign key only: must equal HeroDoc.ledger.run, else the RunDoc is stale — discarded (its ground rescued) when an
   * expedition is resumed or started, never at load (SPEC §8.2 r2.6, §2.6 kill switch).
   */
  run: number;
  descent: number; floor: number;
  /** Area level of floors 1..3 of this Descent (index = floor − 1; content/dungeons/ossuary/descents.ts ossuaryArea). */
  areaLevels: number[];
  rooms: {
    cleared: number[]; visited: number[]; chestsOpened: number[]; fontsUsed: number[]; secretRevealed: boolean;
    /**
     * Inc 2 W0: plan spawn indices killed in UNCLEARED rooms other than `current` (the room of a death keeps its kills
     * after the rise at the entry, SPEC §5.6; a transit left with living stragglers). Cleared rooms are not listed.
     * meta/expedition.ts moves the room being left here (`enterRoom`; a floor world's `recordRoom` as the hero walks on)
     * and back into `current.killedSpawns` when the hero returns.
     */
    killed: { roomId: number; spawns: number[] }[];
    /** Inc 2 W0: worlds started per room on this floor (index = room id; absent = 0), the `visit` of SPEC §2.7. */
    visits: number[];
  };
  current: {
    /** The checkpoint's room (floor presentation: the room the hero was in, RoomProgress.roomId). */
    roomId: number;
    /** Edge id of the door the hero came through (arrival 'door'), else null. */
    fromDoor: number | null;
    /** Inc 2 W0: how the hero entered `roomId` (a resume places the hero the same way). */
    arrival: RoomArrival;
    /**
     * Inc 2 W0: RoomStart.visit of the current world (its world.rng seed part, SPEC §2.7). Floor presentation: the floor
     * world's, kept as the hero walks into other rooms (so it may differ from `rooms.visits[roomId]`).
     */
    visit: number;
    /** Plan spawn indices killed in the current room. */
    killedSpawns: number[];
    bossPhase?: 1 | 2;
    phaseCarry?: HeroCarry;
  };
  ground: GroundSnapshot[]; carry: HeroCarry;
  /** The whole expedition so far. */
  stats: ExpeditionStats;
  /** Inc 2 W0: the current floor only (stairs summary: items by rarity, XP, best find; reset on each new floor). */
  floorStats: ExpeditionStats;
  playSec: number; startedAt: number;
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

// ── Inc 2 W0 delta: Chapel, Descent picker, Continue and Forge views (SPEC §1.1, §5.5, §7.2, §7.9). The ProfileView
// members using them are OPTIONAL (C's buildProfileView fills them in Inc 2); an absent member means the default
// documented on it, so ui/previewData.ts, InventoryScreen and the fixtures compile unchanged. ──

/** HeroDoc.progress for the Descent picker and the Chapel (SPEC §5.5: until the Vigil ships, clearing floor 3 unlocks the next Descent). */
export interface HeroProgressView { descentsUnlocked: number; floorsCleared: number; runs: number; deaths: number }

/** The saved expedition behind the title / Chapel "Continue · Descent I · Floor 2 · Chamber 6" (SPEC §1.1, §7.2). */
export interface ExpeditionResumeView {
  descent: number; floor: number; floors: number;
  /** "Chamber 6" (W0 ruling): rooms visited on this floor, the current one included (RunDoc.rooms.visited.length). */
  chamber: number;
  roomsCleared: number;
  /** The floor's regular rooms R (12–13). */
  roomsTotal: number;
  areaLevel: number;
  /** Rested at the stairs: Continue starts at this floor's entry (nothing on it visited beyond the entry). */
  atFloorEntry: boolean;
  /** genVersion / contentHash differ from this build: Continue regenerates the floor at its entry with SHIFTED_NOTICE. */
  shifted: boolean;
  presentation: PresentationMode;
}

/**
 * The Chapel footer's last expedition (SPEC §7.2). Persisted as HeroDoc.lastExpedition (lead ruling after W0: no
 * AccountDoc version bump); written by `endExpedition` ('gate' | 'victory' | 'abandoned'). C never produces 'rest' in
 * Inc 2: a Rest keeps the expedition saved, and the Continue line (`ProfileView.expedition`) shows it.
 */
export interface LastExpeditionView {
  descent: number; floorReached: number; roomsCleared: number; timeSec: number; deaths: number;
  itemsByRarity: Partial<Record<Rarity, number>>;
  bestFind: { name: string; rarity: Rarity } | null;
  end: 'gate' | 'victory' | 'abandoned' | 'rest';
  endedAt: number;
}

/** The Forge Enhance tab's quote for one item (SPEC §7.9: exact before / after, cost and wallet). */
export interface EnhanceQuote {
  uid: string;
  /** Current level and the target (from + 1, ≤ ENHANCE_MAX). */
  from: number; to: number;
  cost: { ash: number; embers: number };
  affordable: boolean;
  /** 'Already +10', 'Need 250 Grave Ash', 'Saving is failing …', else null. */
  blocked: string | null;
  /** The item at `to` (for itemStatLines before / after; sim/items/stats.ts enhancePreview); null when blocked at +10. */
  after: ItemInstance | null;
}

/** The Forge Salvage tab's exact preview ("Salvage 7 → +31 Ash · +1 Ember", SPEC §7.9; the account Forge stream is peeked, never advanced). */
export interface SalvageQuote {
  /** Accepted uids (favourites, equipped and unknown uids excluded). */
  uids: readonly string[];
  refused: readonly { uid: string; reason: string }[];
  gain: Readonly<Partial<Record<CurrencyId, number>>>;
  /** Socketed glyphs returned (Inc 4). */
  glyphs: Readonly<Partial<Record<GlyphId, number>>>;
  /** 'Nothing to salvage', 'Saving is failing — salvage is disabled …', else null. */
  blocked: string | null;
}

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
  /**
   * Why `saveHealth` is 'readOnly' (null otherwise), so the lock texts name the cause: another tab (reload) or a newer
   * build. Optional (additive, no save field). Absent = 'newerBuild' while read only (the r2.3 wording).
   */
  readonly readOnlyCause?: ReadOnlyCause | null;
  /** Changes whenever equipped items or the level change (compare cache key). */
  readonly loadoutVersion: number;
  /** In-memory debug hero (SPEC §8.7): the UI shows "Debug — not saved". */
  readonly isDebug: boolean;
  /** Compare a bag / recovered item against the equipped one(s); null for an unknown uid. */
  compare(uid: string, slot?: EquipSlot): CompareModel | null;
  /** Markers of one item; null for an unknown uid. */
  markers(uid: string): CellMarkers | null;

  // ── Inc 2 W0 (optional; C fills them; the default when absent is given on each) ──
  /** Descent picker / Chapel. Absent = { descentsUnlocked: 1, floorsCleared: 0, runs: 0, deaths: 0 }. */
  readonly progress?: HeroProgressView;
  /** The validated saved expedition (Continue), null = none. Absent = null. */
  readonly expedition?: ExpeditionResumeView | null;
  /** The Chapel footer. Absent = null (hidden). */
  readonly lastExpedition?: LastExpeditionView | null;
  /** A Forge action is available (Rest lands on the Chapel with the Forge highlighted, SPEC §7.2). Absent = false. */
  readonly forgeAvailable?: boolean;
  /** Enhance +1 quote for a bag / equipped item; null for an unknown or recovered uid. Absent = Enhance not available. */
  enhanceQuote?(uid: string): EnhanceQuote | null;
  /** Exact salvage preview of a selection. Absent = Salvage preview not available (the tab shows the action only). */
  salvageQuote?(uids: readonly string[]): SalvageQuote;
}
