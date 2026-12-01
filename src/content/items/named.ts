/**
 * Named items of M2: 14 Legendaries + 1 Mythic (ITEM_DESIGN §8.1–8.2 with the SPEC §3.7 / §3.10 overrides).
 * Owner: stream A. Pure data; the powers themselves are Inc 3 (`sim/items/powers/<powerId>.ts`, one Vitest each).
 *
 * Pool 'inc3': no named item drops before Inc 3, so `ACTIVE_POOL 'inc1'` leaves the Legendary and Mythic checks
 * of the cascade with an empty pool (they are skipped, SPEC §4.3). The loot-roll χ² test passes an explicit pool
 * override to exercise them.
 *
 * M2 rules (SPEC §3.7): every named item rolls on the TIER-I base of its family (`designBaseTier` kept for M3
 * Ascend); `minArea = clamp(round(0.6 × doc gate), 1, 15)`, the Mythic 16; Legendaries carry 2 random affixes and
 * 0 sockets except The Listening Heart (its Tin Locket base's fixed socket); the Mythic's 4 fixed families roll
 * at the highest tier its item level unlocks (T4 at ilvl ≥ 12), not T1. Boss sources other than the Vigil are
 * inert in M2. `PowerSpec.rolls` ranges are [worst, best]; `{name}` in `text` is filled by the tooltip with the
 * rolled value and its range. Lore lines are unchanged from ITEM_DESIGN.
 *
 * Inc 3 A-lead: `power.stats` holds the STATIC part of four powers, applied as item modifiers while worn (sim/items/stats.ts
 * `itemModifiers`; SPEC §3.8 "potionCharges +1 modifier"): Ninefold Hunger bleedChance +25 %, Toll of the Last Vespers
 * staggerPower +25 %, Girdle of the Drowned Monarch + 1 flask charge, Pyre-Penitent's Grasp burnChance = its `burn` roll
 * (combat.ts ITEM_STATUS_CHANCES: Burn 3 s at 15 % of the hit per second, exactly the power text). The power files never
 * add these again; they implement only the triggered parts.
 */
import type { NamedItemDef } from '../../sim/items/types';

const world = (weight = 1) => ({ kind: 'world' as const, weight });
const boss = (bossId: string, weight: number) => ({ kind: 'boss' as const, bossId, weight });
const r = (worst: number, best: number, step = 1) => ({ range: [worst, best] as const, step });

export const NAMED: readonly NamedItemDef[] = [
  {
    id: 'storm_sworn', name: 'Oath of the Storm-Sworn', rarity: 'legendary', tag: 'build-enabling',
    baseId: 'maul', designBaseTier: 2, powerId: 'storm_sworn',
    power: {
      text: 'Every slam hit calls down Thunder at the impact point (r 2.2) for {thunder}% of weapon average as lightning and Shocks for 3 s. 50% of the physical damage of your slam hits is converted to lightning. Each enemy Shocked by Thunder grants +3 Rage, up to +12 per strike.',
      rolls: { thunder: r(120, 160) }, cooldowns: { thunder: 0.6 }, maxDepth: 1,
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'He swore by a god of storms. The god kept the oath; the man did not.',
    minArea: 7, sources: [world(), boss('bellkeeper', 4)], anchorEligible: false, pool: 'inc3',
  },
  {
    id: 'sanguine_pact', name: 'The Sanguine Pact', rarity: 'legendary', tag: 'build-enabling',
    baseId: 'signet', designBaseTier: 2, powerId: 'sanguine_pact',
    power: {
      text: 'Abilities cost Life instead of Rage or Mana, at {cost}% max life per point of resource. Life-paid abilities deal +{more}% more damage, 30% of it converted to blood, and gain +6% lifeSteal. Costs cannot reduce you below 1 life; an ability you cannot afford does not start.',
      rolls: { cost: r(0.7, 0.5, 0.01), more: r(30, 40) }, cooldowns: {}, maxDepth: 1,
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'Signed in the only ink that never fades.',
    minArea: 5, sources: [world(), boss('widow_of_ash', 4)], anchorEligible: false, pool: 'inc3',
  },
  {
    id: 'last_bastion', name: 'The Last Bastion', rarity: 'legendary', tag: 'universal',
    baseId: 'pavise', designBaseTier: 2, powerId: 'last_bastion',
    power: {
      text: 'When your life drops below 35%, the Bastion rises for 4 s: -60% damage from the front (180 degrees), you cannot be staggered, and melee attackers are knocked back 4. Cooldown {cooldown} s. While the Bastion is ready: blockChance +10%.',
      rolls: { cooldown: r(40, 30) }, cooldowns: { bastion: { roll: 'cooldown' } }, maxDepth: 1,
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'Every wall falls. This one falls last.',
    minArea: 3, sources: [world(), boss('vigil', 4)], anchorEligible: true, pool: 'inc3',
  },
  {
    id: 'kings_betrayal', name: "The King's Betrayal", rarity: 'legendary', tag: 'build-enhancing',
    baseId: 'arming_sword', designBaseTier: 2, powerId: 'kings_betrayal',
    power: {
      text: 'Hits from behind a target (outside its front 120 degrees) are guaranteed critical hits and deal +{more}% more to elites and bosses. Killing an enemy from behind makes you unseen for 1.5 s: enemies lose their target and cancel their wind-ups against you. Bosses ignore this.',
      rolls: { more: r(30, 50) }, cooldowns: { unseen: 8 }, maxDepth: 1,
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'The crown was heavy. The knife was light.',
    minArea: 9, sources: [world(), boss('drowned_monarch', 4)], anchorEligible: false, pool: 'inc3',
  },
  {
    id: 'listening_heart', name: 'The Listening Heart', rarity: 'legendary', tag: 'build-enabling',
    baseId: 'locket', designBaseTier: 2, powerId: 'listening_heart',
    power: {
      text: 'Converts {convert}% of all non-void damage you deal to void. Enemies killed by void damage collapse into a Void Mote: it pulls enemies within 3 u for 0.8 s, then explodes in r 2 for 25% of the killing hit as void (at most 3 motes alive).',
      rolls: { convert: r(35, 50) }, cooldowns: { mote: 0.25 }, maxDepth: 1,
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 1,
    lore: 'It does not beat. It listens.',
    minArea: 12, sources: [world(), boss('deathless_king', 4)], anchorEligible: false, pool: 'inc3',
  },
  {
    id: 'last_vespers', name: 'Toll of the Last Vespers', rarity: 'legendary', tag: 'build-enhancing',
    baseId: 'maul', designBaseTier: 1, powerId: 'last_vespers',
    power: {
      text: 'Every Sundering Slam tolls: enemies within 5 u are Stunned for 0.6 s; bosses are Shocked for 3 s instead. Slam hits deal +{more}% more to Stunned enemies. staggerPower +25%.',
      rolls: { more: r(25, 35) }, cooldowns: { stun: 6 }, maxDepth: 1,
      stats: [{ stat: 'staggerPower', kind: 'increased', value: 0.25 }],
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'The bell rang for the dead. Now it rings for you.',
    minArea: 11, sources: [boss('bellkeeper', 6), world()], anchorEligible: false, pool: 'inc3',
  },
  {
    id: 'ninefold_hunger', name: 'Ninefold Hunger', rarity: 'legendary', tag: 'build-enabling',
    baseId: 'great_axe', designBaseTier: 2, powerId: 'ninefold_hunger',
    power: {
      text: "bleedChance +25%. Each of your Bleed applications onto a target that already has 5 stacks adds +20% to that Bleed's magnitude, up to +80%. Hitting a target at the +80% cap consumes the Bleed: it deals all remaining Bleed damage instantly x{burst}.",
      rolls: { burst: r(1.2, 1.4, 0.01) }, cooldowns: { consume: 1 }, maxDepth: 1,
      stats: [{ stat: 'bleedChance', kind: 'flat', value: 0.25 }],
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'Eight mouths were fed. The ninth is still waiting.',
    minArea: 6, sources: [world(), boss('reliquary_wolves', 4)], anchorEligible: false, pool: 'inc3',
  },
  {
    id: 'faultline', name: 'Faultline', rarity: 'legendary', tag: 'build-enhancing',
    baseId: 'greatsword', designBaseTier: 2, powerId: 'faultline',
    power: {
      text: "Earthsplitter's fissure is 50% longer (8 to 12 u). It leaves a rift for 3 s that deals {rift}% of weapon average as physical per 0.5 s to enemies inside. Kills inside the rift refund 1 s of Earthsplitter's cooldown, up to 3 s per cast.",
      rolls: { rift: r(25, 35) }, cooldowns: {}, maxDepth: 1,
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'The ground remembers every grave. It is tired of holding them.',
    minArea: 15, sources: [boss('iron_saint', 5), world()], anchorEligible: false, pool: 'inc3',
  },
  {
    id: 'ceaseless_gale', name: 'Mantle of the Ceaseless Gale', rarity: 'legendary', tag: 'build-enabling',
    baseId: 'studded_jack', designBaseTier: 2, powerId: 'ceaseless_gale',
    power: {
      text: "When Rage runs out, Reaping Gale keeps channelling by draining 1.5% max life per second (it stops at 10% life). Gale's radius grows +0.15 u per second channelled, up to +0.9 u. Gale's Bleed applications add 2 stacks instead of 1.",
      rolls: {}, cooldowns: {}, maxDepth: 1,
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'She spun until the wind forgot her name.',
    minArea: 8, sources: [world(), boss('unbroken_saint', 3)], anchorEligible: false, pool: 'inc3',
  },
  {
    id: 'pyre_penitent', name: "Pyre-Penitent's Grasp", rarity: 'legendary', tag: 'build-enabling',
    baseId: 'gauntlets', designBaseTier: 2, powerId: 'pyre_penitent',
    power: {
      text: 'Converts 50% of attack physical damage to fire. Attack hits have {burn}% chance to Burn (3 s, 15% of the hit per second). Burning enemies you kill erupt in r 1.8 for 20% of their max life as fire.',
      rolls: { burn: r(20, 30) }, cooldowns: { eruption: 0.3 }, maxDepth: 1,
      stats: [{ stat: 'burnChance', kind: 'flat', value: { roll: 'burn', scale: 0.01 } }],
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'He asked the fire for forgiveness. It answered.',
    minArea: 5, sources: [world(), boss('widow_of_ash', 4)], anchorEligible: false, pool: 'inc3',
  },
  {
    id: 'iron_saint', name: 'Reliquary Helm of the Iron Saint', rarity: 'legendary', tag: 'build-enhancing',
    baseId: 'greathelm', designBaseTier: 2, powerId: 'iron_saint',
    power: {
      text: "When you break an enemy's poise: Fortify for 3 s, and all ability cooldowns recover {recover} s.",
      rolls: { recover: r(0.8, 1.2, 0.1) }, cooldowns: { fortify: 4, recover: 1, recoverBoss: 3 }, maxDepth: 1,
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'Inside: a skull, a nail, and a prayer scratched backwards.',
    minArea: 13, sources: [boss('iron_saint', 6), world()], anchorEligible: false, pool: 'inc3',
  },
  {
    id: 'gravewalkers_treads', name: "Gravewalker's Treads", rarity: 'legendary', tag: 'universal',
    baseId: 'soft_treads', designBaseTier: 2, powerId: 'gravewalkers_treads',
    power: {
      text: 'After you dodge, your next attack or ability within 1.5 s deals +{more}% more damage and +40 stagger, and you gain moveSpeed +15% for 2 s.',
      rolls: { more: r(50, 70) }, cooldowns: {}, maxDepth: 1,
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'Walk where the dead walk, and they will not see you coming.',
    minArea: 2, sources: [world()], anchorEligible: true, pool: 'inc3',
  },
  {
    id: 'drowned_monarch', name: 'Girdle of the Drowned Monarch', rarity: 'legendary', tag: 'universal',
    baseId: 'girdle', designBaseTier: 2, powerId: 'drowned_monarch',
    power: {
      text: "+1 Ichor Flask charge. Drinking grants Barrier equal to {barrier}% of the flask's heal for 6 s, and Fortify for 2 s.",
      rolls: { barrier: r(25, 40) }, cooldowns: {}, maxDepth: 1,
      stats: [{ stat: 'potionCharges', kind: 'flat', value: 1 }],
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'The king drank the sea to save his city. Both were lost.',
    minArea: 11, sources: [boss('drowned_monarch', 6), world()], anchorEligible: false, pool: 'inc3',
  },
  {
    id: 'penitents_coil', name: "Penitent's Coil", rarity: 'legendary', tag: 'universal',
    baseId: 'band', designBaseTier: 1, powerId: 'penitents_coil',
    power: {
      text: 'Penance: every 8 s, the next hit you take is reduced by {reduction}% and grants 15 Rage (or 10% max mana). If that hit would have dealt 20% or more of your max life, the attacker is also Weakened for 4 s.',
      rolls: { reduction: r(40, 60) }, cooldowns: { penance: 8 }, maxDepth: 1,
    },
    fixedAffixes: [], randomAffixes: 2, sockets: 0,
    lore: 'Wear the coil, and every wound becomes a confession.',
    minArea: 1, sources: [world()], anchorEligible: true, pool: 'inc3',
  },
  {
    id: 'last_martyr', name: 'Armour of the Last Martyr', rarity: 'mythic', tag: 'build-defining',
    baseId: 'scrap_plate', designBaseTier: 3, powerId: 'last_martyr',
    power: {
      text: 'Martyrdom: 30% of damage you take is deferred as Martyrdom (cap 100% max life) and bleeds into you over 5 s. Your next ability consumes all Martyrdom: it deals +1% more damage per 1% max life consumed (max +100%), and the consumed Martyrdom is never taken. Last Rite: once per {lastRite} s, lethal damage instead leaves you at 1 life with 2 s of invulnerability and full Martyrdom.',
      rolls: { lastRite: r(120, 90) }, cooldowns: { lastRite: { roll: 'lastRite' } }, maxDepth: 1,
    },
    fixedAffixes: [{ family: 'hale', tier: 1 }, { family: 'iron_bound', tier: 1 }, { family: 'of_the_undying', tier: 1 }, { family: 'unbowed', tier: 1 }],
    randomAffixes: 0, sockets: 1,
    lore: 'She took every blow meant for the city, and kept them.',
    minArea: 16, sources: [world(), boss('deathless_king', 3)], anchorEligible: false, pool: 'inc3',
  },
];
