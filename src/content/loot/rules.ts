/**
 * Loot rules as data (SPEC §4.3–§4.11, §14; GAME_BALANCE §8.2–§8.4). Owner: stream A. Pure data.
 *
 * The cascade bases and caps, Treasure Find constants, the area / played-time gates (revision-controlled
 * tuning knobs, SPEC §4.13), pity, anchors, the starter baseline and the Revenant useful-family list (read by
 * C's `sim/items/interesting.ts`), and the ground / pickup numbers of the loot runtime.
 */
import type { BaseSlot, EquipSlot, Rarity } from '../../sim/items/types';

// ───────────────────────────── Cascade (SPEC §4.3; GAME_BALANCE §8.2) ─────────────────────────────

/** Base chance per check. Order Mythic → Legendary → (Set: disabled in M2) → Rare → Magic; else Common. */
export const CASCADE_BASE: Readonly<Record<Exclude<Rarity, 'common'>, number>> = {
  magic: 0.27, rare: 0.05, legendary: 0.0032, set: 0.0026, mythic: 0.00045,
};
/** Every check is capped at 0.5, Magic at 0.7. */
export const CASCADE_CAP = 0.5;
export const CASCADE_CAP_MAGIC = 0.7;
/** The Set check is disabled in M2 (every M2 area < 18, SPEC §4.1). */
export const SET_ENABLED = false;

/** Treasure Find diminishing returns: TF_eff(r) = K_r (1 − e^(−TF / K_r)) (SPEC §4.4). */
export const TF_K: Readonly<Record<Exclude<Rarity, 'common'>, number>> = {
  magic: 4.0, rare: 2.5, legendary: 1.5, set: 1.5, mythic: 0.75,
};

/** Gates (tuning knobs, SPEC §4.13 order 1). Every gate reads the AREA level, never the item level. */
/** The Rare gate of Courtyard Spoils (its "the ash ripens" area 4, SPEC §6.11) and of any area without its own entry. */
export const RARE_MIN_AREA = 4;
/**
 * Per-area Rare gates (M2 Inc 3 tuning, harness v2; GAME_BALANCE §8.2): the Ossuary's is area 5 (Descent II floor 1 on,
 * and Descent I's Vigil). With the measured 2.9-min floors Descent I floor 3 (area 4) is reached at ≈ min 6, which put
 * the first interesting Rare's P10 / P50 at 7.3 / 15.7 min, below C2's 8.4 / 17; the courtyard keeps area 4 (raising its
 * gate past its cap of 4 would end its Rares).
 */
export const RARE_MIN_AREA_BY_AREA: Readonly<Partial<Record<string, number>>> = { ossuary: 5 };
export const LEGENDARY_MIN_AREA = 4;
/** No natural Legendary before 25 minutes of played time (playSec). M2 Inc 3 tuning (harness v2): 20 → 25 min. */
export const LEGENDARY_MIN_PLAY_SEC = 25 * 60;
export const MYTHIC_MIN_AREA = 16;
/** Areas whose drops may be Legendary or Mythic (the courtyard never rolls them, SPEC §4.1). */
export const LEGENDARY_AREAS: readonly string[] = ['ossuary'];

/** Legendary pick: weight 1 × source weight × DISCOVERY_WEIGHT while the item has not been found yet. */
export const DISCOVERY_WEIGHT = 1.5;

// ───────────────────────────── Bad-luck protection (SPEC §4.5) ─────────────────────────────

/** Legendary pity: for n > PITY_SOFT_FROM rolls the Legendary chance × (1 + (n − 150) / 50). */
export const PITY_SOFT_FROM = 150;
export const PITY_SOFT_DIV = 50;
/** At n ≥ PITY_HARD_AT the next Legendary-eligible roll of these sources is upgraded to Legendary. */
export const PITY_HARD_AT = 300;
export const PITY_HARD_SOURCES: readonly string[] = ['elite', 'chest', 'secret', 'boss'];
/** Mythic soft ramp: after 12 eligible hours, × (1 + 0.1 per further hour). No hard pity. */
export const MYTHIC_RAMP_AFTER_SEC = 12 * 3600;
export const MYTHIC_RAMP_PER_HOUR = 0.1;

// ───────────────────────────── Anchors (SPEC §4.6; owner question Q2) ─────────────────────────────

/**
 * Are the played-time anchors (the interesting-Rare and the first-Legendary anchor) live in the game? M2 Inc 3 (A-lead,
 * with harness v2; GAME_BALANCE §8.4): TRUE. (Inc 2 kept them off: M2_PLAN §0 ships "pity and played-time anchors" with
 * Inc 3.) `rollDrops` reads it when the caller passes no `anchors` option (the runtime never does); the harness passes it
 * explicitly for its anchors-off sensitivity. The Legendary anchor offers only named items of the world's pool, so it
 * stays silent in an 'inc2' world (`named` off, R2); the interesting-Rare anchor needs no named item and is live wherever
 * the Ossuary is.
 */
export const ANCHORS_LIVE: boolean = true;

/** Drawn once at hero creation from `new Rng(hash32(seed, 0xA7C4))`: U(22, 32) min and U(45, 75) min of playSec. */
export const RARE_ANCHOR_WINDOW_SEC: readonly [number, number] = [22 * 60, 32 * 60];
export const LEGENDARY_ANCHOR_WINDOW_SEC: readonly [number, number] = [45 * 60, 75 * 60];
/** Seed salt of the anchor-time draw (SPEC §2.7). */
export const ANCHOR_DRAW_SALT = 0xa7c4;
/** Seed salt of the anchor-item construction stream: hash32(seed, run, hashString(key), rollIndex, 0xA2C1 + k). */
export const ANCHOR_BUILD_SALT = 0xa2c1;
/**
 * 'playedTime' (default) or 'firstKill' (GAME_BALANCE §8.4 #2 literally; kept as a tested one-line fallback).
 * Inc 3 W0 (lead; SPEC §4.6, §13 Q2): SET FROM Q2 — the owner ruling of 2026-12-01 (no further playtests; owner questions
 * take their SPEC defaults) gives Q2 its default, so the build ships 'playedTime'. The Inc 3 W0 brief asked for this
 * constant here; it already existed since Inc 1 with the same value, so only this record changed. The anchors are still
 * OFF in play (`ANCHORS_LIVE` false, above) until the A-lead turns them on in Inc 3 with the harness v2 (M2_PLAN §4.2,
 * §4.6): that flip is a data change here, written back to GAME_BALANCE §8.4 in the same integration.
 */
export type LegendaryAnchorMode = 'playedTime' | 'firstKill';
export const LEGENDARY_ANCHOR_MODE: LegendaryAnchorMode = 'playedTime';
/** Sources that can carry the first-Legendary anchor (Ossuary only). */
export const LEGENDARY_ANCHOR_SOURCES: readonly string[] = ['elite', 'chest', 'secret', 'boss'];
/** The anchor-eligible Legendaries and their weights; Bastion only with a one-hander equipped. */
export const LEGENDARY_ANCHOR_ITEMS: readonly { namedId: string; weight: number; needsOneHander: boolean }[] = [
  { namedId: 'penitents_coil', weight: 0.4, needsOneHander: false },
  { namedId: 'gravewalkers_treads', weight: 0.35, needsOneHander: false },
  { namedId: 'last_bastion', weight: 0.25, needsOneHander: true },
];
/** Sources that can carry the first-interesting-Rare anchor, from Ossuary floor ≥ RARE_ANCHOR_MIN_FLOOR. */
export const RARE_ANCHOR_SOURCES: readonly string[] = ['elite', 'chest', 'secret'];
export const RARE_ANCHOR_MIN_FLOOR = 2;
/** Construction attempts (k = 0..7); none passing → the attempt with the largest gain ("anchor fallback"). */
export const RARE_ANCHOR_ATTEMPTS = 8;
/** Useful families the anchor Rare carries (the other two are ordinary draws). */
export const RARE_ANCHOR_USEFUL = 2;

// ───────────────────────────── Opening urn, first 5 runs (SPEC §1.3; integration Inc 1) ─────────────────────────────

/**
 * The first-runs urn item must compare as ▲ (SPEC §1.3). The ordinary floored roll is kept when it already passes;
 * otherwise up to URN_UPGRADE_ATTEMPTS constructions (one useful prefix + one useful suffix, on the stream
 * hash32(seed, run, hashString(key), rollIndex, URN_BUILD_SALT + k), k = 1..N) are tried, and none passing → the
 * best-scoring attempt ("urn fallback", counted). Pass = the best axis ≥ URN_UPGRADE_GAIN and the worst axis
 * > −URN_UPGRADE_MAX_LOSS: a margin over the ±3 % ▲ verdict (SPEC §7.4) so a level-up between the roll and the
 * compare keeps the ▲.
 */
export const URN_UPGRADE_ATTEMPTS = 12;
export const URN_BUILD_SALT = 0x0e71;
export const URN_UPGRADE_GAIN = 0.04;
export const URN_UPGRADE_MAX_LOSS = 0.015;

/** Vigil first kill per Descent: +1 bonus roll with this floor (Descent I Magic-or-better; II–V Rare-or-better). */
export const VIGIL_BONUS_FLOOR_D1: Rarity = 'magic';
export const VIGIL_BONUS_FLOOR: Rarity = 'rare';
/** Martyr's Tears on the hero's first Vigil kill only. */
export const VIGIL_FIRST_KILL_TEARS = 2;

/** Opening urn: Magic floor (for an empty-or-Common slot) during the hero's first N runs (SPEC §1.3). */
export const URN_MAGIC_RUNS = 5;

// ───────────────────────────── "Interesting" Rares (SPEC §4.6; used by C's interesting.ts) ─────────────────────────────

/** Strike or Toughness gain that makes a Rare "interesting" (≥ +3 % vs the item in that slot). */
export const INTERESTING_MIN_GAIN = 0.03;
/** Useful families an interesting Rare carries at least. */
export const INTERESTING_MIN_USEFUL = 2;
/**
 * Starter baseline (SPEC §4.6): an EMPTY slot compares against a Common tier-I item of this family at item level 1
 * with no affixes, never against nothing. Rings compare against the weaker equipped ring.
 */
export const STARTER_BASELINE: Readonly<Record<EquipSlot, string>> = {
  weapon: 'greatsword', offhand: 'heater', helm: 'kettle_hat', chest: 'studded_jack', gloves: 'bracers',
  boots: 'riding_boots', belt: 'girdle', amulet: 'talisman', ring1: 'band', ring2: 'band',
};
/** Revenant useful families as ITEM_DESIGN §4.2 rows (SPEC §4.6). */
export const USEFUL_FAMILY_DOCS: readonly number[] = [
  1, 2, 3, 16, 17, 19, 20, 21, 22, 24, 25, 26, 28, 30, 31, 39, 40, 41, 42, 44, 46, 47, 49, 54, 55, 56, 60, 61, 62, 63, 65, 67,
];
/** The same list as family ids (content/items/affixes.ts). */
export const USEFUL_FAMILIES: readonly string[] = [
  'whetted', 'grave_forged', 'sawtoothed', 'mauling', 'sweeping', 'executioners', 'dire', 'crownbreakers', 'of_the_flurry',
  'of_the_keen_eye', 'of_slaughter', 'of_sundering', 'of_the_breaker', 'of_the_wide_arc', 'of_turning_hours', 'hale',
  'iron_bound', 'reinforced', 'unbowed', 'shriven', 'of_the_undying', 'of_renewal', 'of_cinderward', 'of_the_covenant',
  'wrathful', 'of_fervour', 'vampiric', 'of_feasting', 'of_the_reaper', 'distilled', 'fleet', 'of_the_restless',
];

// ───────────────────────────── Ground and pickup (SPEC §4.2 steps 4–5, §4.8, §4.10, §4.11) ─────────────────────────────

/** Live ground items per chamber world; beyond it the oldest Common becomes GROUND_CONVERT_ASH Grave Ash. */
export const GROUND_CAP = 24;
export const GROUND_CAP_FLOOR = 64;
export const GROUND_CONVERT_ASH = 2;
/**
 * Unpicked items kept for the floor in RunDoc.ground (SPEC §4.8, §8.1): ≤ 16 per room, ≤ 40 per floor, Rare+ first
 * (sim/loot/ground.ts `snapshotGround`, sim/loot/snapshots.ts `mergeFloorGround`; meta/types.ts RUN_GROUND_MAX = 40
 * mirrors the floor cap for persist, which may not import content — a test pins the two equal).
 */
export const GROUND_SAVED_PER_ROOM = 16;
export const GROUND_SAVED_PER_FLOOR = 40;
/** Scatter: 12 deterministic ring offsets between 0.6 and 1.4 u, snapped to walkable tiles. */
export const SCATTER_SLOTS = 12;
export const SCATTER_MIN = 0.6;
export const SCATTER_MAX = 1.4;
/** Seconds from drop to landing (FX 'land'); nothing is picked up before it lands. */
export const LAND_SEC = 0.35;
/** Walk-over pickup radius from the hero's centre. */
export const WALK_PICKUP_RADIUS = 0.9;
/** Currency magnet radius (always on). */
export const MAGNET_RADIUS = 2.5;
/** Keyboard G / gamepad: nearest visible item within this radius. */
export const NEAREST_PICKUP_RADIUS = 2.5;
/** During an active encounter only items this close to the hero are tappable. */
export const ENCOUNTER_TAP_RADIUS = 3;
/** Gather on clear transfers one item every N sim steps (0.05 s at 60 Hz). */
export const GATHER_EVERY_STEPS = 3;
/**
 * A freshly landed item stays on the ground this long before the gather takes it, so its beam, ring and label are
 * seen (the opening urn's Magic used to fly to the bag 0.4 s after the clear; Inc 1 fixer, critic). Through the
 * hold it keeps state 'ground' (labelled, tappable, walk-over takes it) and only then turns 'gathering' (fix 2,
 * QA LOOT-V2-1). Items that landed earlier (mid-fight drops) are gathered at once.
 */
export const GATHER_HOLD_SEC = 1;
/** Minimum seconds between two 'bagFull' FX (the toast is throttled to 5 s). */
export const BAG_FULL_FX_SEC = 5;
/** `ledger.rolledKeys` keeps at most this many keys (oldest dropped first). */
export const ROLLED_KEYS_MAX = 512;
/** Slots a base slot equips into. */
export const EQUIP_SLOTS_OF: Readonly<Record<BaseSlot, readonly EquipSlot[]>> = {
  weapon: ['weapon'], offhand: ['offhand'], helm: ['helm'], chest: ['chest'], gloves: ['gloves'], boots: ['boots'],
  belt: ['belt'], amulet: ['amulet'], ring: ['ring1', 'ring2'],
};
