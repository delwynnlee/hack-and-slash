/**
 * Loot contract (M2, SPEC §4.2). Owner after W0: stream A. Types only.
 *
 * Pipeline (A implements it in `sim/loot/**`):
 *  1. Register: the room director (B) calls `registerLootSource(e, ref)` for every spawned enemy that can drop
 *     (never summons, choir adds or dummies); chests and urns call `dropFrom(w, ref)` when they open.
 *  2. Kill: the runtime listens with `w.events.on('killed', …)` (never registerProc) AND sweeps the registry
 *     every step at step 6a (`updateLoot`), so a dropped `killed` emit (EventBus depth 8) still drops once.
 *     XP is granted on the same two paths with the same rolled-once rule.
 *  3. Roll: `rollDrops` is pure (the harness calls the same function): a `ref.key` already in
 *     `ledger.rolledKeys` rolls nothing; otherwise the key is appended, then items (anchors and pity first,
 *     then the cascade, then rollItem), currency, glyphs (Inc 4). Items whose uid `sink.knownUid` knows are
 *     dropped ("suppressed duplicate", expected 0).
 *  4. Ground: scatter, landing (0.35 s), FX `loot` (see FxEvent in sim/types.ts).
 *  5. Pickup: walk-over / gather / tap / nearest → `sink.tryTakeItem` → GameEvent `itemPickedUp`.
 *  6. App sink (C's src/app/profile/lootSink.ts): bag + dirty flag; saved with the ledger at the next safe point.
 *
 * Determinism: every per-item seed is `hash32(ledger.seed, ledger.run, hashString(ref.key), rollIndex)` and
 * every uid `hashString64(ledger.seed + ':' + ref.key + ':' + rollIndex)` (SPEC §2.7 r2.3, `itemUid`); `ledger.attempt` never enters a loot key.
 * Loot never draws `world.rng`.
 */
import type { AreaId, Rarity, Vec2 } from '../types';
import type { BaseCategory, ClassId, CurrencyId, DropSourceKind, EquipSlot, GlyphId, ItemInstance, LootPoolId, VerseId } from '../items/types';

/** Per hero, persisted in HeroDoc.ledger: the ONLY source of `run` and `attempt` (SPEC §8.2). */
export interface LootLedger {
  /** Hero-creation seed of every keyed loot stream. */
  seed: number;
  /** Run counter: advanced (and rolledKeys cleared) in the hero write that starts a courtyard run / expedition. */
  run: number;
  /** Death attempt inside the current run: seeds `world.rng` only, never a loot key (SPEC §5.6). */
  attempt: number;
  /** Item rolls since the last Legendary or Mythic (hidden pity, SPEC §4.5). */
  rollsSinceLegendary: number; legendaries: number; mythics: number; pityForced: number;
  /** Drawn once at hero creation from `new Rng(hash32(seed, 0xA7C4))` (SPEC §4.6), in seconds of playSec. */
  rareAnchorAtSec: number; legendaryAnchorAtSec: number;
  /** C2 metric flags, set at PICKUP. */
  anchors: { interestingRare: boolean; firstLegendary: boolean; essential2h: boolean };
  /** The forced anchor item was rolled (each fires once). */
  anchorFired: { rare: boolean; legendary: boolean };
  /** Descents whose first-kill bonus is spent. */
  vigilFirstKills: number[];
  namedFound: string[];
  /** Area ≥ 16 play time (Mythic soft ramp). */
  mythicEligibleSec: number;
  /** Source keys already rolled this run (≤ 512; cleared when `run` advances). */
  rolledKeys: string[];
}

/** Fixed for one world; `installLoot` takes it. */
export interface LootContext {
  areaId: AreaId; areaLevel: number;
  /** 0 in the courtyard. */
  descent: number;
  floor: number;
  classId: ClassId;
  /** HeroDoc.playSec when this world started; the runtime adds `w.time` (pause never steps w.time). */
  playSecAtWorldStart: number;
  knownVerses: readonly VerseId[];
  /** The hero's first 5 runs (opening-urn Magic floor, SPEC §1.3). */
  firstRuns: boolean;
  /** `?forceDrop=<rarity>` (SPEC §8.7): the next registered source's FIRST item roll is this rarity (gates ignored), then cleared. */
  debugForce?: Rarity;
  /**
   * Inc 3 W0 (lead; FINAL): the loot pool of THIS world's drops. Absent = `ACTIVE_POOL` (content/items/pools.ts; every
   * world before Inc 3). F sets it from the `named` flag with `worldLootPool(features.enabled('named'))`, so the flag is a
   * real kill switch for named drops (SPEC §2.6) independent of ACTIVE_POOL; the runtime passes it to `rollDrops` as
   * `opts.pool`. The harness and the χ² tests keep passing `opts.pool` explicitly.
   */
  pool?: LootPoolId;
}

/**
 * What the hero wears that matters to anchors ("usable with the current loadout", SPEC §4.6) and to the opening
 * urn's first-5-runs Magic floor ("a slot that is empty or holds a Common", SPEC §1.3). `slotsCommon` (lead
 * ruling on stream B's request 2, Inc 1): the equip slots whose worn item is a Common. Built by A's
 * `sim/items/equip.ts loadoutSummary`; never by hand outside tests.
 */
export interface LoadoutSummary { weaponHands: 1 | 2; offhand: BaseCategory | null; slotsEmpty: readonly EquipSlot[]; slotsCommon: readonly EquipSlot[] }

/** Built per roll by the runtime (live values) and passed to the pure `rollDrops`; the harness builds the same. */
export interface LootRollCtx extends LootContext {
  /** ctx.playSecAtWorldStart + w.time (deterministic). */
  playSec: number;
  /** Read from the hero entity at roll time (level-ups and equips mid-world count). */
  heroLevel: number; tf: number;
  loadout: LoadoutSummary;
  /**
   * The hero's equipped items at roll time (A, additive): the interesting-Rare anchor estimates gains against
   * them and the opening urn picks an empty-or-Common slot. Absent = derive from `loadout.slotsEmpty` (the
   * runtime fills it from the hero entity, see runtime.ts `HERO_EQUIPPED_KEY`).
   */
  equipped?: Readonly<Partial<Record<EquipSlot, ItemInstance>>>;
}

/**
 * A drop source. Key grammar (SPEC §2.7): `'cy:<run>:p<pack>:e<spawn>'` (courtyard), `'cy:<run>:urn'`,
 * `'cy:<run>:chest'`, `'o:<run>:d<descent>:f<floor>:r<room>:s<spawn>'`, `'o:<run>:d1:f2:r9:chest1'`,
 * `'o:<run>:d1:f1:urn'`, `'o:<run>:d1:f3:vigil'`, `'o:<run>:d1:f2:secret'`. A key names a source once per run
 * and never carries the death attempt.
 */
export interface DropRef { kind: DropSourceKind; key: string; pos: Vec2; roomId: number; descent?: number }

export type Drop = { kind: 'item'; item: ItemInstance } | { kind: 'currency'; id: CurrencyId; amount: number } | { kind: 'glyph'; id: GlyphId };

/** Where picked-up loot goes (implemented by C's app sink; tests use tests/helpers/fakeLootSink.ts). */
export interface LootSink {
  /** Free bag cells. */
  bagFree(): number;
  /** Put the item in the bag; false = bag full (the item stays on the ground). */
  tryTakeItem(item: ItemInstance): boolean;
  addCurrency(id: CurrencyId, n: number): void;
  addGlyph(id: GlyphId): void;
  /** True if the uid is in the bag, equipped, recovered, the stash or AccountDoc.removedUids. */
  knownUid(uid: string): boolean;
}

/** A live ground item of one world. `gid` is unique per world (FxEvent `loot.gid`, InputIntent.pickupId). */
export interface GroundItem { gid: number; item: ItemInstance; pos: Vec2; from: Vec2; landAt: number; roomId: number; hidden: boolean; state: 'ground' | 'gathering' | 'taken' }
/** A ground item as saved in RunDoc (unpicked loot of cleared rooms). */
export interface GroundSnapshot { item: ItemInstance; x: number; y: number; roomId: number }
/** From Settings.lootHideCommonBelow / lootHideMagicBelow (0 = off; ITEM_DESIGN §9, SPEC §4.11). */
export interface LootFilterRule { commonBelow: number; magicBelow: number }
/**
 * A currency pile on the ground (SPEC §4.9–4.10): taken by the magnet (2.5 u, always) or walk-over; `gid` shares
 * the world's ground-id sequence with GroundItem (FxEvent `currency.gid`). Never saved (picked up or lost with the world).
 */
export interface GroundCurrency { gid: number; id: CurrencyId; amount: number; pos: Vec2; from: Vec2; landAt: number; roomId: number }
/**
 * Read-only accessor for render (D) and UI (E): `version` changes whenever `ground` or `currency` changes.
 * D draws items and currency piles from it; E's toasts read FxEvents `loot` / `currency`.
 */
export interface LootView { readonly ground: readonly GroundItem[]; readonly currency: readonly GroundCurrency[]; readonly version: number }

/** Arguments of `installLoot` (sim/loot/runtime.ts). */
export interface LootInit {
  ledger: LootLedger; ctx: LootContext; sink: LootSink; filter: LootFilterRule;
  gather: boolean; autoPickup: boolean;
  /** Restored ground items (resume, re-entry of a cleared room). */
  ground?: readonly GroundSnapshot[];
  /**
   * Inc 2 W0: live ground items before the oldest Common converts to Grave Ash (SPEC §4.8). Default GROUND_CAP (24, a
   * chamber world); F's floor-view session passes GROUND_CAP_FLOOR (64). content/loot/rules.ts.
   */
  groundCap?: number;
}
