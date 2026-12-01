/**
 * Item contract (M2, SPEC §3.1). Owner after W0: stream A. Types only (no runtime code).
 *
 * Every item that exists in a save is an `ItemInstance`: rolled values (affixes, power rolls) are FROZEN in
 * the item; implicits and drawbacks are NOT stored, they are derived from the `BaseDef` × `baseTier` at read
 * time (so balance patches reach existing items, SPEC §3.1 [M2 decision]). Content data (bases, affix
 * families, named items, glyphs, Verses) is authored by A in `src/content/items/**` against these types;
 * `tests/content-ids.test.ts` freezes every `id` and `tests/content-names.test.ts` checks every displayed name.
 *
 * Who reads what:
 *  - `src/sim/items/stats.ts` `itemStatLines` / `itemModifiers` (A) are the ONE source of every number shown
 *    or applied (tooltip, compare, hero sheet, SPEC §3.5).
 *  - `src/meta/**` (C) stores and moves ItemInstances; `src/persist/**` serialises them (type import only).
 *  - `src/ui/**` (E) may import this file as types only (SPEC §2.1).
 *
 * Units: `TieredLine.values` and affix tier ranges are DISPLAY units (`ValueUnit`); `toStatValue()` (A, in
 * stats.ts) converts once ('pct' ÷ 100). Item levels are 1..19 in M2 (base tier I band).
 */
import type { AreaId, ModifierKind, Rarity, StatId } from '../types';

export type { AreaId, ModifierKind, Rarity, StatId };

/** The ten equipment slots of the hero (never `SlotId`: that is persist/save's A/B slot, SPEC §0). */
export type EquipSlot = 'weapon' | 'offhand' | 'helm' | 'chest' | 'gloves' | 'boots' | 'belt' | 'amulet' | 'ring1' | 'ring2';
/** Slot a base belongs to: rings share one base slot, equipped into ring1 or ring2. */
export type BaseSlot = Exclude<EquipSlot, 'ring1' | 'ring2'> | 'ring';
/** Hand / class category. Two-handers: w2, w2ranged, w2caster (they block the off-hand, SPEC §3.2). */
export type BaseCategory = 'w1' | 'w2' | 'w2ranged' | 'w1caster' | 'w2caster' | 'shield' | 'focus'
  | 'helm' | 'chest' | 'gloves' | 'boots' | 'belt' | 'amulet' | 'ring';
/** ITEM_DESIGN slot codes used by affix eligibility (`AffixFamilyDef.slots`). */
export type SlotCode = 'W1' | 'W2' | 'Sh' | 'Fo' | 'He' | 'Ch' | 'Gl' | 'Bo' | 'Be' | 'Am' | 'Ri';
/** Material grain (icon palette, Verse requirements). */
export type Grain = 'iron' | 'bone' | 'ashwood' | 'hide' | 'cloth' | 'relic';
export type ClassId = 'revenant' | 'arcanist' | 'nightstalker' | 'gravebinder';
/** Named-item tag (ITEM_DESIGN §8); 'build-defining' is the Mythic's (SPEC §3.7 table). */
export type ItemTag = 'build-enabling' | 'build-enhancing' | 'universal' | 'build-defining';
/** Base tier I (item level 1–19), II (20–39), III (40–60). Every M2 drop is tier I (SPEC §3.2). */
export type BaseTier = 1 | 2 | 3;
/** Affix tier; T5 is the lowest (ilvl 1), T1 the highest (ilvl 48). M2 rolls T5 and T4 only. */
export type AffixTierN = 1 | 2 | 3 | 4 | 5;
export type GlyphId = 'vael' | 'morrah' | 'kindre' | 'haemra' | 'anvar';
export type VerseId = 'cinders' | 'anvil' | 'vein' | 'unbroken';
/** Account currencies: Grave Ash, Oath Embers, Martyr's Tears. */
export type CurrencyId = 'ash' | 'embers' | 'tears';
/** Where an item came from (`ItemInstance.acquired.source`). 'start' = the starter kit; 'debug' = ?forceDrop. */
export type DropSourceKind = 'kill' | 'elite' | 'chest' | 'urn' | 'secret' | 'boss' | 'start' | 'debug';
/** Display unit of a value; `toStatValue()` converts once (pct ÷ 100). */
export type ValueUnit = 'flat' | 'pct' | 'perSec' | 'multi';
/** First increment whose drops may roll a piece of content (`ACTIVE_POOL` in content/items/pools.ts). */
export type LootPoolId = 'inc1' | 'inc2' | 'inc3' | 'inc4';

/**
 * Weapon handling (SPEC §3.2 table; lands in Inc 2). `arcDeg` is the cleave cone HALF-angle (M1 greatsword 75°).
 * Grave Cleave steps 1–2 use reach / arcDeg; step 3 radius 2.0 × reach / 2.3, centred 1.2 × reach / 2.3 ahead.
 */
export interface WeaponFeel { reach: number; arcDeg: number; staggerMult: number; swing: 'sweep' | 'thrust' | 'overhead' | 'spin'; hitstopMs: number; moveMult: number }

/** An implicit or drawback line: one value per base tier I / II / III. */
export interface TieredLine { stat: StatId; kind: ModifierKind; values: readonly [number, number, number]; unit: ValueUnit }

/** One base family (ITEM_DESIGN §3 rows 1–46); the three base tiers live inside it. */
export interface BaseDef {
  /** Frozen family slug ('greatsword'); one def per family, tiers inside. */
  id: string;
  /** ITEM_DESIGN §3 row 1–46 (doc-parity test only). */
  doc: number;
  /** Display names of tiers I / II / III. Only tier I is displayed in M2 (content-names checks it). */
  names: readonly [string, string, string];
  slot: BaseSlot; category: BaseCategory; slotCode: SlotCode;
  weightClass: 'heavy' | 'medium' | 'light' | 'caster' | null;
  classLean: readonly ClassId[]; grain: Grain; reqLevel: readonly [number, number, number];
  weapon?: { hands: 1 | 2; factor: number; spread: number; attackSpeed: number; feel: WeaponFeel };
  /** Armour A1 at item level i = 1. */
  armor?: number;
  block?: { chance: number; reduction: number };
  implicit: readonly TieredLine[]; drawback: readonly TieredLine[];
  maxSockets: readonly [number, number, number];
  /** Within its slot, default 1. */
  dropWeight: number;
  /** First increment whose drops may roll it. */
  pool: LootPoolId;
  /** Icon key ('base-01', SPEC §11.1) and EquipmentVisuals id (fallback = the Hollow look). */
  visual: { icon: string; equip: string };
}

/** One affix tier: unlocked at `minIlvl`, value range [min, max] in display units (before slotMult / Magic × 1.3). */
export interface AffixTierDef { tier: AffixTierN; minIlvl: number; min: number; max: number }
/** What an affix modifies: a stat, or one of the local / composite targets (SPEC §3.3). */
export type AffixTarget = StatId | 'weaponFlat' | 'weaponPct' | 'armorFlatLocal' | 'armorPctLocal' | 'attackSpeedLocal' | 'allEleRes' | 'deepFlask';
/** One affix family (ITEM_DESIGN §4 rows 1–74; M2 authors 1–31 and 39–69). */
export interface AffixFamilyDef {
  id: string; doc: number; name: string; kind: 'prefix' | 'suffix';
  target: AffixTarget; modKind: ModifierKind; unit: ValueUnit;
  /** Rounding step of rolled values (display = effect, SPEC §3.4 step 7). */
  step: number;
  slots: readonly SlotCode[]; slotMult?: Partial<Record<SlotCode, number>>; slotWeight?: Partial<Record<SlotCode, number>>;
  classOnly?: ClassId; weight: number;
  /** Exclusive group: at most one family of a group per item (SPEC §3.3). */
  group: 'ADDED' | 'STATUS' | 'SUSTAIN' | 'TF' | 'MOBILITY' | 'CLASS' | null;
  tiers: readonly AffixTierDef[]; pool: LootPoolId;
}
/** A rolled affix (frozen in the item). `value` is the final display value (Magic × 1.3 already applied). */
export interface AffixRoll { family: string; tier: AffixTierN; value: number; reforged?: true }

/** A named item's power (Inc 3). `rolls` ranges are [worst, best]. */
export interface PowerSpec {
  /** Tooltip template, e.g. "reduced by {reduction}%": the tooltip fills value [range]. */
  text: string;
  rolls: Record<string, { range: readonly [number, number]; step: number }>;
  /** Several cooldowns per power (Reliquary Helm, Last Bastion); a `{ roll }` cooldown reads a rolled value. */
  cooldowns: Record<string, number | { roll: string }>;
  /** Proc recursion depth (default 1). */
  maxDepth: number;
  /**
   * Inc 3 A-lead (additive, optional): the power's STATIC stat bonuses — always on while the item is worn — applied by
   * `itemModifiers` (sim/items/stats.ts) with the item's equip source, so `applyLoadout` adds them before a carry is
   * clamped (the Girdle's + 1 flask survives a world swap) and the compare / estimate see them. A value `{ roll, scale }`
   * reads the item's power roll × scale. The tooltip shows them through the power `text` (not as stat lines). Conditional
   * or temporary bonuses (the Bastion's block while ready, the Treads' move speed) stay in the power's code.
   */
  stats?: readonly { stat: StatId; kind: ModifierKind; value: number | { roll: string; scale: number } }[];
}

/** A Legendary or Mythic (ITEM_DESIGN §8; M2 rules SPEC §3.7). */
export interface NamedItemDef {
  id: string; name: string; rarity: 'legendary' | 'mythic'; tag: ItemTag;
  /** M2 rolls on base tier I of this family (SPEC §3.7); `designBaseTier` is kept for M3 Ascend. */
  baseId: string; designBaseTier: BaseTier;
  powerId: string; power: PowerSpec;
  fixedAffixes: readonly { family: string; tier: AffixTierN }[]; randomAffixes: number; sockets: number;
  lore: string;
  /** M2 area gate: clamp(round(0.6 × doc gate), 1, 15) (SPEC §3.7). */
  minArea: number;
  sources: readonly ({ kind: 'world'; weight: number } | { kind: 'boss'; bossId: string; weight: number })[];
  anchorEligible: boolean; pool: LootPoolId;
}

/** A rolled item. Persisted as is (HeroDoc, StashDoc, RunDoc ground); `defVersion` drives item migrations. */
export interface ItemInstance {
  /** `hashString64(ledger.seed + ':' + ref.key + ':' + rollIndex)` (SPEC §2.7 r2.3, `itemUid`): 14 chars [0-9a-z]. Unique per profile. */
  uid: string;
  /** ITEM_DATA_VERSION at roll time (content/items/rules.ts). */
  defVersion: number;
  baseId: string; baseTier: BaseTier; namedId?: string; rarity: Rarity;
  itemLevel: number; requiredLevel: number;
  /** Rolled affixes. Implicits are NOT stored: derived from BaseDef × baseTier. */
  affixes: AffixRoll[];
  powerRolls?: Record<string, number>;
  sockets: { max: number; glyphs: (GlyphId | null)[]; bored: boolean };
  verse?: { id: VerseId; sealed: true };
  /** Forge enhance level 0..10 (Inc 2). */
  enhance: number;
  /** Stored for M3 Temper / Reforge. */
  marks: { left: number; max: number };
  /** 'ruined' and `lost` are reserved for M3 (Restore). */
  condition: 'sound';
  /** Legendary / Mythic until revealed (SPEC §7.7). */
  veiled: boolean;
  /** `at` = epoch ms stamped by the app sink; every other field is set at roll time. */
  acquired: { at: number; playSec: number; source: DropSourceKind; areaId: AreaId; areaLevel: number; heroLevel: number; descent?: number; floor?: number };
  flags: { favourite: boolean; junk: boolean; seen: boolean };
}

/** Depth-I glyph (Inc 4). */
export interface GlyphDef { id: GlyphId; name: string; sign: string; depth: 1; weight: number;
  bonus: Record<'weapon' | 'armour' | 'jewellery', readonly { stat: StatId; kind: ModifierKind; value: number }[]> }
/** A Verse (Inc 4). */
export interface VerseDef { id: VerseId; doc: 1 | 2 | 3 | 10; name: string; glyphs: readonly GlyphId[];
  categories: readonly BaseCategory[]; grains: readonly Grain[]; powerId: string; power: PowerSpec; tabletId: string }

// ───────────────────────────── Item stat lines (SPEC §3.5; built by stats.ts) ─────────────────────────────

/** Where a stat line comes from, in tooltip order. */
export type ItemStatLineKind = 'base' | 'implicit' | 'drawback' | 'affix' | 'glyph' | 'power';

/**
 * One number of an item, exactly as shown AND as applied: `itemModifiers` turns these lines (and nothing else)
 * into StatModifiers, so the tooltip is exact by construction (criterion 4). `value` is in `unit` display units.
 */
export interface ItemStatLine {
  kind: ItemStatLineKind;
  /** The stat it modifies, or a local target applied to the item's own base (weaponFlat, armorPctLocal …). */
  target: AffixTarget;
  modKind: ModifierKind;
  value: number;
  unit: ValueUnit;
  /** Affix lines: the family id and its tier; null otherwise. */
  family: string | null;
  tier: AffixTierN | null;
  /** The roll range of this line's tier in display units (Magic × 1.3 applied), or null for fixed values. */
  range: readonly [number, number] | null;
  /** True when the stat has no consumer for the Revenant (tooltip adds "(no effect for the Revenant)", SPEC §3.2). */
  inert: boolean;
}

/** Everything `itemStatLines` computes for one item (SPEC §3.5). */
export interface ItemStatLines {
  /** Weapons: local damage after families 2, 3 and enhance; attacks per second after local AS (family 22). */
  weapon: { min: number; max: number; attacksPerSec: number; hands: 1 | 2; reach: number } | null;
  /** Armour pieces: local armour after families 40, 41 and enhance. */
  armour: number | null;
  /** Shields: block chance and reduction. */
  block: { chance: number; reduction: number } | null;
  /** Implicits, drawbacks, affixes, glyph bonuses and power rolls, in tooltip order. */
  lines: readonly ItemStatLine[];
}
