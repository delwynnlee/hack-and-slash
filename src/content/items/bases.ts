/**
 * The 46 base families (ITEM_DESIGN §3; SPEC §3.2). Owner: stream A. Pure data.
 *
 * One `BaseDef` per family; the three base tiers live inside it (`names`, `reqLevel`, `maxSockets`, implicit
 * values). Every M2 drop is base tier I. `id` is the frozen family slug (tests/content-ids.test.ts freezes it at
 * integration); `doc` is the ITEM_DESIGN §3 row. Only the tier-I name is displayed in M2 (content-names).
 *
 * Value conventions (display units; `toStatValue` in sim/items/stats.ts converts 'pct' ÷ 100 once):
 *  - pool stats (resistances, crit chance, `damage`, areaOfEffect, cooldownRecovery, sustain …) use kind 'flat'
 *    (the pools are additive, as in the M1 tier packages);
 *  - "% more/less" of a scalar stat (staggerPower, knockback, moveSpeed, maxPoise %, armour %, dodge recharge,
 *    attack / cast speed, maxLife %) uses kind 'increased';
 *  - flat amounts (life, poise, crit multiplier, resource, regen per second) use kind 'flat'.
 *  - Drawbacks are stored with their sign (−5 % → −5), so display = effect.
 *
 * Interpretations recorded for content-docparity (Inc 2):
 *  - The AS drawbacks "AS ×0.95 / ×0.85 / ×0.80" (#2, #3, #15) are already in the AS column and are NOT stat
 *    lines (SPEC §3.2: not applied twice).
 *  - "no block", "no armour", "low block", "armour low" drawbacks are the base numbers themselves (no line).
 *  - #14 "MS −15 % while attacking" is the haft feel (moveMult 0.30, Inc 2), not a stat line.
 *  - "all res" (#30, #32) = all five resistances (fire, cold, lightning, void, poison).
 *  - "DR −8 %" = dodge recharge 8 % faster (dodgeRecharge increased −8 %); "DR +6 % slower" = +6 %.
 *  - Single-valued implicits apply the same value at all three base tiers.
 */
import type { BaseDef, TieredLine, WeaponFeel } from '../../sim/items/types';
import type { ModifierKind, StatId } from '../../sim/types';

type V3 = readonly [number, number, number];
const v3 = (a: number, b = a, c = b): V3 => [a, b, c];
/** A percentage line (display %, 'pct'). */
const pct = (stat: StatId, kind: ModifierKind, a: number, b?: number, c?: number): TieredLine => ({ stat, kind, values: v3(a, b, c), unit: 'pct' });
/** A flat line. */
const flat = (stat: StatId, a: number, b?: number, c?: number): TieredLine => ({ stat, kind: 'flat', values: v3(a, b, c), unit: 'flat' });
/** A flat per-second line. */
const perSec = (stat: StatId, a: number, b?: number, c?: number): TieredLine => ({ stat, kind: 'flat', values: v3(a, b, c), unit: 'perSec' });
/** A flat multiplier line (crit multiplier). */
const multi = (stat: StatId, a: number, b?: number, c?: number): TieredLine => ({ stat, kind: 'flat', values: v3(a, b, c), unit: 'multi' });

const ALL_RES: readonly StatId[] = ['resFire', 'resCold', 'resLightning', 'resVoid', 'resPoison'];
const allRes = (a: number): TieredLine[] => ALL_RES.map((s) => pct(s, 'flat', a));

const feel = (reach: number, arcDeg: number, staggerMult: number, swing: WeaponFeel['swing'], hitstopMs: number, moveMult: number): WeaponFeel =>
  ({ reach, arcDeg, staggerMult, swing, hitstopMs, moveMult });
/** One-handers 7–10, 12, 13 (SPEC §3.2 feel table). */
const oneHand = (swing: WeaponFeel['swing']): WeaponFeel => feel(1.9, 60, 1, swing, 0, 0.35);
/** Ranged and caster weapons 14–18, swung as "haft" melee implements. */
const HAFT: WeaponFeel = feel(1.8, 70, 0.8, 'sweep', 0, 0.3);

const REQ: V3 = [1, 20, 40];
const icon = (doc: number): string => `base-${String(doc).padStart(2, '0')}`;

type Draft = Omit<BaseDef, 'reqLevel' | 'dropWeight' | 'visual' | 'implicit' | 'drawback'> & {
  implicit?: readonly TieredLine[]; drawback?: readonly TieredLine[]; equip: string;
};
const def = (d: Draft): BaseDef => {
  const { equip, implicit, drawback, ...rest } = d;
  return { ...rest, reqLevel: REQ, dropWeight: 1, implicit: implicit ?? [], drawback: drawback ?? [], visual: { icon: icon(d.doc), equip } };
};

export const BASES: readonly BaseDef[] = [
  // ───────────────────────────── Weapons (two-handed) ─────────────────────────────
  def({ id: 'greatsword', doc: 1, names: ['Rusted Greatsword', 'Gravesteel Greatsword', 'Oathbound Greatsword'],
    slot: 'weapon', category: 'w2', slotCode: 'W2', weightClass: null, classLean: ['revenant'], grain: 'iron',
    weapon: { hands: 2, factor: 1.0, spread: 0.25, attackSpeed: 1.0, feel: feel(2.3, 75, 1.0, 'sweep', 0, 0.25) },
    implicit: [pct('areaOfEffect', 'flat', 8)], drawback: [pct('staggerPower', 'increased', -5)],
    maxSockets: [3, 4, 5], pool: 'inc1', equip: 'rusted_greatsword' }),
  def({ id: 'great_axe', doc: 2, names: ['Notched Great Axe', "Reaver's Great Axe", "Headsman's Great Axe"],
    slot: 'weapon', category: 'w2', slotCode: 'W2', weightClass: null, classLean: ['revenant'], grain: 'iron',
    weapon: { hands: 2, factor: 1.05, spread: 0.35, attackSpeed: 0.95, feel: feel(2.3, 70, 1.05, 'sweep', 5, 0.25) },
    implicit: [multi('critMulti', 0.2), pct('bleedChance', 'flat', 10)],
    maxSockets: [3, 4, 5], pool: 'inc2', equip: 'notched_great_axe' }),
  def({ id: 'maul', doc: 3, names: ['Grave Maul', "Penitent's Maul", 'Covenant Maul'],
    slot: 'weapon', category: 'w2', slotCode: 'W2', weightClass: null, classLean: ['revenant'], grain: 'iron',
    weapon: { hands: 2, factor: 1.18, spread: 0.2, attackSpeed: 0.85, feel: feel(2.1, 65, 1.0, 'overhead', 15, 0.2) },
    implicit: [pct('staggerPower', 'increased', 30), pct('knockback', 'increased', 25)], drawback: [pct('areaOfEffect', 'flat', -10)],
    maxSockets: [3, 4, 5], pool: 'inc1', equip: 'grave_maul' }),
  def({ id: 'halberd', doc: 4, names: ['Watch Halberd', 'Sepulchre Halberd', 'Throne Halberd'],
    slot: 'weapon', category: 'w2', slotCode: 'W2', weightClass: null, classLean: ['revenant'], grain: 'ashwood',
    weapon: { hands: 2, factor: 0.98, spread: 0.3, attackSpeed: 1.0, feel: feel(2.7, 60, 1.0, 'thrust', 0, 0.25) },
    implicit: [pct('areaOfEffect', 'flat', 12)], drawback: [pct('critChance', 'flat', -2)],
    maxSockets: [3, 4, 5], pool: 'inc1', equip: 'watch_halberd' }),
  def({ id: 'scythe', doc: 5, names: ['Harvest Scythe', 'Ossuary Scythe', 'Reaping Scythe'],
    slot: 'weapon', category: 'w2', slotCode: 'W2', weightClass: null, classLean: ['gravebinder'], grain: 'bone',
    weapon: { hands: 2, factor: 0.92, spread: 0.3, attackSpeed: 1.05, feel: feel(2.4, 110, 0.9, 'sweep', 0, 0.25) },
    implicit: [flat('lifeOnKill', 4), pct('dotDamage', 'flat', 8)], drawback: [pct('maxPoise', 'increased', -10)],
    maxSockets: [3, 4, 5], pool: 'inc1', equip: 'harvest_scythe' }),
  def({ id: 'glaive', doc: 6, names: ["Hunter's Glaive", 'Moonblade Glaive', 'Eclipse Glaive'],
    slot: 'weapon', category: 'w2', slotCode: 'W2', weightClass: null, classLean: ['nightstalker'], grain: 'ashwood',
    weapon: { hands: 2, factor: 0.95, spread: 0.25, attackSpeed: 1.1, feel: feel(2.5, 90, 1.0, 'spin', 0, 0.45) },
    implicit: [pct('moveSpeed', 'increased', 4)], drawback: [pct('staggerPower', 'increased', -15)],
    maxSockets: [3, 4, 5], pool: 'inc1', equip: 'hunters_glaive' }),
  // ───────────────────────────── Weapons (one-handed) ─────────────────────────────
  def({ id: 'arming_sword', doc: 7, names: ['Arming Sword', "Knight's Sword", 'Covenant Blade'],
    slot: 'weapon', category: 'w1', slotCode: 'W1', weightClass: null, classLean: [], grain: 'iron',
    weapon: { hands: 1, factor: 0.62, spread: 0.2, attackSpeed: 1.15, feel: oneHand('thrust') },
    implicit: [pct('critChance', 'flat', 2)], drawback: [pct('staggerPower', 'increased', -10)],
    maxSockets: [2, 2, 3], pool: 'inc2', equip: 'arming_sword' }),
  def({ id: 'hatchet', doc: 8, names: ['Hatchet', 'Bearded Axe', "Executioner's Axe"],
    slot: 'weapon', category: 'w1', slotCode: 'W1', weightClass: null, classLean: [], grain: 'iron',
    weapon: { hands: 1, factor: 0.66, spread: 0.35, attackSpeed: 1.1, feel: oneHand('sweep') },
    implicit: [pct('bleedChance', 'flat', 10)], drawback: [pct('critChance', 'flat', -1.5)],
    maxSockets: [2, 2, 3], pool: 'inc2', equip: 'hatchet' }),
  def({ id: 'mace', doc: 9, names: ['Ridged Mace', 'Iron Morningstar', "Saint's Mace"],
    slot: 'weapon', category: 'w1', slotCode: 'W1', weightClass: null, classLean: [], grain: 'iron',
    weapon: { hands: 1, factor: 0.7, spread: 0.15, attackSpeed: 1.0, feel: oneHand('overhead') },
    implicit: [pct('staggerPower', 'increased', 20)], drawback: [multi('critMulti', -0.1)],
    maxSockets: [2, 2, 3], pool: 'inc2', equip: 'ridged_mace' }),
  def({ id: 'flail', doc: 10, names: ['Chain Flail', 'Penance Flail', 'Thousand-Link Flail'],
    slot: 'weapon', category: 'w1', slotCode: 'W1', weightClass: null, classLean: [], grain: 'iron',
    weapon: { hands: 1, factor: 0.72, spread: 0.4, attackSpeed: 0.95, feel: oneHand('sweep') },
    implicit: [pct('guardPierce', 'flat', 30)], drawback: [multi('critMulti', -0.1)],
    maxSockets: [2, 2, 3], pool: 'inc2', equip: 'chain_flail' }),
  def({ id: 'dagger', doc: 11, names: ['Bone Knife', 'Stiletto', 'Whisper Dagger'],
    slot: 'weapon', category: 'w1', slotCode: 'W1', weightClass: null, classLean: ['nightstalker'], grain: 'bone',
    weapon: { hands: 1, factor: 0.48, spread: 0.2, attackSpeed: 1.35, feel: feel(1.7, 50, 1.0, 'thrust', 0, 0.4) },
    implicit: [pct('critChance', 'flat', 4)], drawback: [pct('staggerPower', 'increased', -20)],
    maxSockets: [1, 2, 2], pool: 'inc2', equip: 'bone_knife' }),
  def({ id: 'sickle', doc: 12, names: ['Reaping Sickle', 'Grave Sickle', 'Ossuary Hook'],
    slot: 'weapon', category: 'w1', slotCode: 'W1', weightClass: null, classLean: ['gravebinder'], grain: 'bone',
    weapon: { hands: 1, factor: 0.55, spread: 0.25, attackSpeed: 1.2, feel: oneHand('sweep') },
    implicit: [pct('summonDamage', 'flat', 10)], drawback: [pct('armor', 'increased', -10)],
    maxSockets: [1, 2, 2], pool: 'inc2', equip: 'reaping_sickle' }),
  def({ id: 'talon', doc: 13, names: ['Iron Talon', 'Shade Talon', 'Night Talon'],
    slot: 'weapon', category: 'w1', slotCode: 'W1', weightClass: null, classLean: ['nightstalker'], grain: 'iron',
    weapon: { hands: 1, factor: 0.52, spread: 0.25, attackSpeed: 1.3, feel: oneHand('sweep') },
    implicit: [pct('poisonChance', 'flat', 10)], drawback: [pct('areaOfEffect', 'flat', -10)],
    maxSockets: [1, 2, 2], pool: 'inc2', equip: 'iron_talon' }),
  // ───────────────────────────── Weapons (ranged and caster: "haft" implements) ─────────────────────────────
  def({ id: 'bow', doc: 14, names: ['Hunting Bow', 'Yew Warbow', 'Covenant Longbow'],
    slot: 'weapon', category: 'w2ranged', slotCode: 'W2', weightClass: null, classLean: ['nightstalker'], grain: 'ashwood',
    weapon: { hands: 2, factor: 0.85, spread: 0.3, attackSpeed: 1.1, feel: HAFT },
    implicit: [pct('projectileSpeed', 'flat', 15)],
    maxSockets: [2, 3, 4], pool: 'inc2', equip: 'hunting_bow' }),
  def({ id: 'arbalest', doc: 15, names: ['Arbalest', 'Siege Crossbow', "Iron Saint's Arbalest"],
    slot: 'weapon', category: 'w2ranged', slotCode: 'W2', weightClass: null, classLean: ['nightstalker'], grain: 'iron',
    weapon: { hands: 2, factor: 1.05, spread: 0.15, attackSpeed: 0.8, feel: HAFT },
    implicit: [pct('penPhysical', 'flat', 8), pct('knockback', 'increased', 30)],
    maxSockets: [2, 3, 4], pool: 'inc2', equip: 'arbalest' }),
  def({ id: 'staff', doc: 16, names: ['Ashwood Staff', "Pilgrim's Staff", 'Covenant Staff'],
    slot: 'weapon', category: 'w2caster', slotCode: 'W2', weightClass: null, classLean: ['arcanist'], grain: 'ashwood',
    weapon: { hands: 2, factor: 0.7, spread: 0.2, attackSpeed: 1.0, feel: HAFT },
    implicit: [pct('castSpeed', 'increased', 10), flat('maxResource', 15)], drawback: [pct('armor', 'increased', -15)],
    maxSockets: [3, 4, 5], pool: 'inc2', equip: 'ashwood_staff' }),
  def({ id: 'wand', doc: 17, names: ['Knucklebone Wand', 'Ember Wand', "Saint's Wand"],
    slot: 'weapon', category: 'w1caster', slotCode: 'W1', weightClass: null, classLean: ['arcanist'], grain: 'bone',
    weapon: { hands: 1, factor: 0.45, spread: 0.2, attackSpeed: 1.2, feel: HAFT },
    implicit: [pct('castSpeed', 'increased', 8), pct('projectileSpeed', 'flat', 10)], drawback: [pct('maxPoise', 'increased', -10)],
    maxSockets: [1, 2, 2], pool: 'inc2', equip: 'knucklebone_wand' }),
  def({ id: 'scepter', doc: 18, names: ['Iron Scepter', 'Choir Scepter', 'Throne Scepter'],
    slot: 'weapon', category: 'w1caster', slotCode: 'W1', weightClass: null, classLean: ['arcanist'], grain: 'iron',
    weapon: { hands: 1, factor: 0.55, spread: 0.2, attackSpeed: 1.0, feel: HAFT },
    implicit: [perSec('resourceRegen', 1), pct('penElemental', 'flat', 4)], drawback: [pct('castSpeed', 'increased', -4)],
    maxSockets: [2, 2, 3], pool: 'inc2', equip: 'iron_scepter' }),
  // ───────────────────────────── Off-hands ─────────────────────────────
  def({ id: 'buckler', doc: 19, names: ['Parrying Buckler', "Duelist's Targe", "Saint's Rondache"],
    slot: 'offhand', category: 'shield', slotCode: 'Sh', weightClass: null, classLean: [], grain: 'iron',
    block: { chance: 0.12, reduction: 0.4 }, armor: 4,
    implicit: [pct('dodgeRecharge', 'increased', -8)],
    maxSockets: [1, 2, 2], pool: 'inc2', equip: 'parrying_buckler' }),
  def({ id: 'heater', doc: 20, names: ['Heater', "Knight's Heater", 'Oathkeeper Heater'],
    slot: 'offhand', category: 'shield', slotCode: 'Sh', weightClass: null, classLean: ['revenant'], grain: 'iron',
    block: { chance: 0.2, reduction: 0.55 }, armor: 8,
    implicit: [flat('maxPoise', 10)],
    maxSockets: [2, 2, 3], pool: 'inc2', equip: 'heater' }),
  def({ id: 'pavise', doc: 21, names: ['Pavise', 'Bastion Tower', 'Rampart Tower'],
    slot: 'offhand', category: 'shield', slotCode: 'Sh', weightClass: null, classLean: ['revenant'], grain: 'iron',
    block: { chance: 0.28, reduction: 0.65 }, armor: 12,
    implicit: [flat('maxPoise', 20)], drawback: [pct('moveSpeed', 'increased', -6)],
    maxSockets: [2, 3, 3], pool: 'inc2', equip: 'pavise' }),
  def({ id: 'orb', doc: 22, names: ['Clouded Orb', 'Storm Orb', 'Eclipse Orb'],
    slot: 'offhand', category: 'focus', slotCode: 'Fo', weightClass: null, classLean: ['arcanist'], grain: 'relic',
    implicit: [flat('maxResource', 20), pct('castSpeed', 'increased', 5)],
    maxSockets: [1, 2, 2], pool: 'inc2', equip: 'clouded_orb' }),
  def({ id: 'quiver', doc: 23, names: ['Hide Quiver', "Hunter's Quiver", 'Shade Quiver'],
    slot: 'offhand', category: 'focus', slotCode: 'Fo', weightClass: null, classLean: ['nightstalker'], grain: 'hide',
    implicit: [pct('projectileSpeed', 'flat', 10), pct('critChance', 'flat', 1.5)],
    maxSockets: [1, 2, 2], pool: 'inc2', equip: 'hide_quiver' }),
  def({ id: 'lantern', doc: 24, names: ['Grave Lantern', 'Wailing Lantern', 'Soul Lantern'],
    slot: 'offhand', category: 'focus', slotCode: 'Fo', weightClass: null, classLean: ['gravebinder'], grain: 'bone',
    implicit: [pct('summonLife', 'flat', 15)], drawback: [pct('resVoid', 'flat', -10)],
    maxSockets: [1, 2, 2], pool: 'inc2', equip: 'grave_lantern' }),
  // ───────────────────────────── Helms ─────────────────────────────
  def({ id: 'greathelm', doc: 25, names: ['Bucket Greathelm', 'Great Helm', 'Covenant Greathelm'],
    slot: 'helm', category: 'helm', slotCode: 'He', weightClass: 'heavy', classLean: ['revenant'], grain: 'iron', armor: 10,
    implicit: [flat('maxPoise', 8)], drawback: [pct('dodgeRecharge', 'increased', 6)],
    maxSockets: [1, 2, 2], pool: 'inc1', equip: 'bucket_greathelm' }),
  def({ id: 'kettle_hat', doc: 26, names: ['Kettle Hat', 'Sallet', 'Gravewarden Sallet'],
    slot: 'helm', category: 'helm', slotCode: 'He', weightClass: 'medium', classLean: [], grain: 'iron', armor: 6,
    implicit: [pct('critChance', 'flat', 1)],
    maxSockets: [1, 2, 2], pool: 'inc1', equip: 'kettle_hat' }),
  def({ id: 'hood', doc: 27, names: ['Hollow Hood', 'Shade Cowl', 'Nightveil Cowl'],
    slot: 'helm', category: 'helm', slotCode: 'He', weightClass: 'light', classLean: ['nightstalker'], grain: 'cloth', armor: 3,
    implicit: [pct('dodgeRecharge', 'increased', -6)],
    maxSockets: [1, 1, 2], pool: 'inc1', equip: 'hollow_hood' }),
  def({ id: 'circlet', doc: 28, names: ['Bone Circlet', 'Choir Circlet', 'Ashen Diadem'],
    slot: 'helm', category: 'helm', slotCode: 'He', weightClass: 'caster', classLean: ['arcanist'], grain: 'relic', armor: 2,
    implicit: [pct('cooldownRecovery', 'flat', 5)], drawback: [flat('maxPoise', -5)],
    maxSockets: [1, 1, 2], pool: 'inc1', equip: 'bone_circlet' }),
  // ───────────────────────────── Chests ─────────────────────────────
  def({ id: 'scrap_plate', doc: 29, names: ['Scrap Plate', 'Grave Plate', 'Covenant Plate'],
    slot: 'chest', category: 'chest', slotCode: 'Ch', weightClass: 'heavy', classLean: ['revenant'], grain: 'iron', armor: 18,
    implicit: [flat('maxPoise', 20)], drawback: [pct('moveSpeed', 'increased', -4)],
    maxSockets: [2, 3, 3], pool: 'inc1', equip: 'scrap_plate' }),
  def({ id: 'studded_jack', doc: 30, names: ['Studded Jack', 'Brigandine', "Warden's Brigandine"],
    slot: 'chest', category: 'chest', slotCode: 'Ch', weightClass: 'medium', classLean: [], grain: 'hide', armor: 11,
    implicit: allRes(5), drawback: [pct('moveSpeed', 'increased', -2)],
    maxSockets: [2, 2, 3], pool: 'inc1', equip: 'studded_jack' }),
  def({ id: 'leathers', doc: 31, names: ["Hunter's Leathers", 'Shadowhide', 'Nightweave'],
    slot: 'chest', category: 'chest', slotCode: 'Ch', weightClass: 'light', classLean: ['nightstalker'], grain: 'hide', armor: 6,
    implicit: [pct('dodgeRecharge', 'increased', -10), pct('moveSpeed', 'increased', 3)], drawback: [pct('maxLife', 'increased', -5)],
    maxSockets: [2, 2, 3], pool: 'inc1', equip: 'hunters_leathers' }),
  def({ id: 'robe', doc: 32, names: ['Pilgrim Robe', 'Choir Vestment', 'Covenant Raiment'],
    slot: 'chest', category: 'chest', slotCode: 'Ch', weightClass: 'caster', classLean: ['arcanist'], grain: 'cloth', armor: 3,
    implicit: [perSec('resourceRegen', 1), ...allRes(8)], drawback: [flat('maxPoise', -10)],
    maxSockets: [2, 2, 3], pool: 'inc1', equip: 'pilgrim_robe' }),
  def({ id: 'shroud', doc: 33, names: ['Burial Shroud', "Mourner's Shroud", 'Deathless Shroud'],
    slot: 'chest', category: 'chest', slotCode: 'Ch', weightClass: 'caster', classLean: ['gravebinder'], grain: 'cloth', armor: 4,
    implicit: [flat('lifeOnKill', 5), pct('summonLife', 'flat', 10)], drawback: [pct('resFire', 'flat', -10)],
    maxSockets: [2, 2, 3], pool: 'inc2', equip: 'burial_shroud' }),
  // ───────────────────────────── Gloves ─────────────────────────────
  def({ id: 'gauntlets', doc: 34, names: ['Iron Gauntlets', 'Grave Gauntlets', 'Covenant Gauntlets'],
    slot: 'gloves', category: 'gloves', slotCode: 'Gl', weightClass: 'heavy', classLean: [], grain: 'iron', armor: 7,
    implicit: [pct('staggerPower', 'increased', 8)], drawback: [pct('attackSpeed', 'increased', -3)],
    maxSockets: [1, 1, 1], pool: 'inc1', equip: 'iron_gauntlets' }),
  def({ id: 'bracers', doc: 35, names: ['Leather Bracers', 'Vambraces', "Warden's Vambraces"],
    slot: 'gloves', category: 'gloves', slotCode: 'Gl', weightClass: 'medium', classLean: [], grain: 'hide', armor: 4,
    implicit: [pct('attackSpeed', 'increased', 3)],
    maxSockets: [1, 1, 1], pool: 'inc1', equip: 'leather_bracers' }),
  def({ id: 'wraps', doc: 36, names: ['Linen Wraps', 'Shade Wraps', "Saint's Wraps"],
    slot: 'gloves', category: 'gloves', slotCode: 'Gl', weightClass: 'light', classLean: [], grain: 'cloth', armor: 2,
    implicit: [pct('critChance', 'flat', 1.5), pct('castSpeed', 'increased', 4)],
    maxSockets: [1, 1, 1], pool: 'inc1', equip: 'linen_wraps' }),
  // ───────────────────────────── Boots ─────────────────────────────
  def({ id: 'sabatons', doc: 37, names: ['Iron Sabatons', 'Grave Sabatons', 'Covenant Sabatons'],
    slot: 'boots', category: 'boots', slotCode: 'Bo', weightClass: 'heavy', classLean: [], grain: 'iron', armor: 7,
    implicit: [flat('maxPoise', 10), pct('knockbackTaken', 'increased', -25)], drawback: [pct('moveSpeed', 'increased', -3)],
    maxSockets: [1, 1, 1], pool: 'inc2', equip: 'iron_sabatons' }),
  def({ id: 'riding_boots', doc: 38, names: ['Riding Boots', "Warden's Greaves", "Pilgrim's Greaves"],
    slot: 'boots', category: 'boots', slotCode: 'Bo', weightClass: 'medium', classLean: [], grain: 'hide', armor: 4,
    implicit: [pct('moveSpeed', 'increased', 3)],
    maxSockets: [1, 1, 1], pool: 'inc1', equip: 'riding_boots' }),
  def({ id: 'soft_treads', doc: 39, names: ['Soft Treads', 'Shade Treads', 'Ghost Treads'],
    slot: 'boots', category: 'boots', slotCode: 'Bo', weightClass: 'light', classLean: [], grain: 'cloth', armor: 2,
    implicit: [pct('dodgeRecharge', 'increased', -10)],
    maxSockets: [1, 1, 1], pool: 'inc1', equip: 'soft_treads' }),
  // ───────────────────────────── Belts ─────────────────────────────
  def({ id: 'girdle', doc: 40, names: ['Leather Girdle', 'Plated Girdle', 'Covenant Girdle'],
    slot: 'belt', category: 'belt', slotCode: 'Be', weightClass: 'heavy', classLean: [], grain: 'hide', armor: 3,
    implicit: [flat('maxLife', 10, 30, 60)], drawback: [pct('potionEffect', 'flat', -5)],
    maxSockets: [0, 1, 1], pool: 'inc1', equip: 'leather_girdle' }),
  def({ id: 'sash', doc: 41, names: ['Cord Sash', 'Choir Sash', "Saint's Sash"],
    slot: 'belt', category: 'belt', slotCode: 'Be', weightClass: 'caster', classLean: [], grain: 'cloth', armor: 1,
    implicit: [flat('maxResource', 10, 18, 26)], drawback: [pct('maxLife', 'increased', -5)],
    maxSockets: [0, 1, 1], pool: 'inc1', equip: 'cord_sash' }),
  def({ id: 'bandolier', doc: 42, names: ['Flask Bandolier', "Alchemist's Bandolier", "Martyr's Bandolier"],
    slot: 'belt', category: 'belt', slotCode: 'Be', weightClass: 'medium', classLean: [], grain: 'hide', armor: 2,
    implicit: [pct('potionEffect', 'flat', 15)],
    maxSockets: [0, 1, 1], pool: 'inc1', equip: 'flask_bandolier' }),
  // ───────────────────────────── Jewellery ─────────────────────────────
  def({ id: 'talisman', doc: 43, names: ['Bone Talisman', 'Oath Talisman', 'Covenant Talisman'],
    slot: 'amulet', category: 'amulet', slotCode: 'Am', weightClass: null, classLean: [], grain: 'relic',
    implicit: [pct('resFire', 'flat', 5, 8, 12), pct('resCold', 'flat', 5, 8, 12), pct('resLightning', 'flat', 5, 8, 12)],
    maxSockets: [0, 0, 1], pool: 'inc1', equip: 'bone_talisman' }),
  def({ id: 'locket', doc: 44, names: ['Tin Locket', 'Silver Reliquary', "Saint's Reliquary"],
    slot: 'amulet', category: 'amulet', slotCode: 'Am', weightClass: null, classLean: [], grain: 'relic',
    maxSockets: [1, 1, 1], pool: 'inc1', equip: 'tin_locket' }),
  def({ id: 'band', doc: 45, names: ['Iron Band', 'Silver Band', 'Covenant Band'],
    slot: 'ring', category: 'ring', slotCode: 'Ri', weightClass: null, classLean: [], grain: 'relic',
    implicit: [flat('maxLife', 6, 14, 24)],
    maxSockets: [0, 0, 1], pool: 'inc1', equip: 'iron_band' }),
  def({ id: 'signet', doc: 46, names: ['Wax Signet', 'Oath Signet', "King's Signet"],
    slot: 'ring', category: 'ring', slotCode: 'Ri', weightClass: null, classLean: [], grain: 'relic',
    implicit: [pct('critChance', 'flat', 1, 1.5, 2)], drawback: [perSec('lifeRegen', -0.5)],
    maxSockets: [0, 0, 1], pool: 'inc1', equip: 'wax_signet' }),
];
