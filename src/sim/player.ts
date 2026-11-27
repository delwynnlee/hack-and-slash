/**
 * The Revenant player character (public entry point of the player workstream).
 *
 *  - createPlayer: builds and spawns the Revenant for a power tier (see player/create.ts).
 *  - updatePlayer: step 1 of the fixed simulation step — intent → targeting, input buffer, Grave
 *    Cleave combo, abilities, Grave Step, Ichor Flask, cooldowns (see player/controller.ts).
 *  - POWER_TIERS: the laboratory tiers Hollow / Risen / Ascendant (see player/tiers.ts).
 *
 * Implementation modules live in ./player/*.ts; abilities in ./abilities/revenant/*.ts; targeting in
 * ./targeting.ts. Numbers follow docs/M1_COMBAT_SPEC.md.
 */
export type { PowerTierDef } from './player/tiers';
export { POWER_TIERS, createRevenantStats, tierDef, tierEquipment, tierSource } from './player/tiers';
export { createPlayer, setPowerTier } from './player/create';
export { updatePlayer } from './player/controller';
export { abilityInSlot, canAfford, effectiveCooldown, slotUsable } from './player/slots';
export { potionHealAmount, potionRefillFor, potionUsable } from './player/potion';
export { isRevenant, subscribeRevenantEvents, syncWrath, unsubscribeRevenantEvents } from './player/rage';
export { isAbilityHeld } from './player/runtime';
export * from './player/constants';
