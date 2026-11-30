/**
 * Display words for items (SPEC §7.5 tooltip model; describe.ts builds lines from them). Owner: stream A.
 * Pure data, ASCII only (FONT_LABEL charset), Revenant wording (the only class in M2: the resource is Rage).
 * Item NAMES live with their content (bases.ts `names`, affixes.ts `name`, named.ts `name`); content-names checks
 * those. A Rare is named after its base (the docs define no Rare name generator; M3 may add one).
 */
import type { AffixTarget, BaseCategory, DropSourceKind, Grain, Rarity } from '../../sim/items/types';

/** Rarity labels (tooltip header, toasts). */
export const RARITY_LABELS: Readonly<Record<Rarity, string>> = {
  common: 'Common', magic: 'Magic', rare: 'Rare', legendary: 'Legendary', set: 'Set', mythic: 'Mythic',
};

/** Category words of the tooltip's second line ("Two-handed . Iron . Item level 7 . Requires Lv 4"). */
export const CATEGORY_LABELS: Readonly<Record<BaseCategory, string>> = {
  w1: 'One-handed', w2: 'Two-handed', w2ranged: 'Two-handed ranged', w1caster: 'One-handed caster', w2caster: 'Two-handed caster',
  shield: 'Shield', focus: 'Focus', helm: 'Helm', chest: 'Chest', gloves: 'Gloves', boots: 'Boots', belt: 'Belt', amulet: 'Amulet', ring: 'Ring',
};

export const GRAIN_LABELS: Readonly<Record<Grain, string>> = {
  iron: 'Iron', bone: 'Bone', ashwood: 'Ashwood', hide: 'Hide', cloth: 'Cloth', relic: 'Relic',
};

/** Source words of the provenance line ("Found . Ossuary II, floor 2 . elite . area 6 . Lv 5"). */
export const SOURCE_LABELS: Readonly<Record<DropSourceKind, string>> = {
  kill: 'kill', elite: 'elite', chest: 'chest', urn: 'urn', secret: 'secret', boss: 'the Ashen Vigil', start: 'starting gear', debug: 'device test',
};

/** Stat / target words of a line ("+27% weapon damage (this item)", "+16 maximum life"). */
export const STAT_LABELS: Readonly<Record<AffixTarget, string>> = {
  maxLife: 'maximum life', lifeRegen: 'life per second', armor: 'armour', blockChance: 'block chance', blockReduction: 'block reduction',
  maxPoise: 'poise', resFire: 'fire resistance', resCold: 'cold resistance', resLightning: 'lightning resistance',
  resVoid: 'void resistance', resPoison: 'poison resistance', damageTaken: 'damage taken',
  maxResource: 'maximum Rage', resourceRegen: 'Rage per second', rageOnHit: 'Rage on hit', resourceGen: 'Rage generation',
  weaponMin: 'minimum weapon damage', weaponMax: 'maximum weapon damage', attackSpeed: 'attack speed', castSpeed: 'cast speed',
  critChance: 'critical chance', critMulti: 'critical multiplier', damage: 'damage', physicalDamage: 'physical damage',
  fireDamage: 'fire damage', coldDamage: 'cold damage', lightningDamage: 'lightning damage', voidDamage: 'void damage',
  poisonDamage: 'poison damage', bloodDamage: 'blood damage', meleeDamage: 'melee damage', aoeDamage: 'area damage',
  dotDamage: 'damage over time', damageVsStaggered: 'damage to staggered enemies', staggerPower: 'stagger power',
  knockback: 'knockback', areaOfEffect: 'area of effect', penPhysical: 'physical penetration', penElemental: 'elemental penetration',
  cooldownRecovery: 'cooldown recovery', lifeOnHit: 'life on hit', lifeOnKill: 'life on kill', lifeSteal: 'life steal',
  potionEffect: 'flask effect', moveSpeed: 'movement speed', dodgeCharges: 'dodge charge', dodgeRecharge: 'dodge recharge time',
  treasureFind: 'Treasure Find',
  addedFire: 'fire damage to attacks', addedCold: 'cold damage to attacks', addedLightning: 'lightning damage to attacks',
  addedVoid: 'void damage to attacks', addedPoison: 'poison damage to attacks', addedBlood: 'blood damage to attacks',
  damageVsElites: 'damage to elites and bosses', projectileSpeed: 'projectile speed', bleedChance: 'chance to Bleed',
  burnChance: 'chance to Burn', poisonChance: 'chance to Poison', chillChance: 'chance to Chill', shockChance: 'chance to Shock',
  statusDuration: 'status duration', thorns: 'thorns damage', resourceCostReduction: 'Rage cost reduction',
  potionCharges: 'flask charge', xpGain: 'experience gained', summonDamage: 'summon damage', summonLife: 'summon life',
  trapDamage: 'trap damage', spellDamage: 'spell damage', guardPierce: 'guard pierce', knockbackTaken: 'knockback taken',
  weaponFlat: 'weapon damage', weaponPct: 'weapon damage (this item)', armorFlatLocal: 'armour (this item)',
  armorPctLocal: 'armour (this item)', attackSpeedLocal: 'attack speed (this item)',
  allEleRes: 'fire, cold and lightning resistance', deepFlask: 'flask charge',
};

/** Family 59's tooltip wording (ruling R15): "-4% Rage cost of abilities" (the activation cost only in Inc 2). */
export const RAGE_COST_LABEL = 'Rage cost of abilities';

/** Grey suffix of a line whose stat does nothing for the Revenant (SPEC §3.2). */
export const INERT_NOTE = '(no effect for the Revenant)';
/** Title of a veiled Legendary-class item (ground label and tooltip, SPEC §7.5–7.6). */
export const VEILED_TITLE = 'Veiled relic';
