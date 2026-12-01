/**
 * Named-item powers: the install contract and the registry (SPEC §3.8; M2_PLAN §4.4). OWNER: the A-lead (M2_PLAN §4.5).
 *
 * Inc 3 W0 delta (lead). FINAL: `PowerInstallCtx`, `PowerImpl`, the registry `POWER_IMPLS` (all 15 power files wired by
 * `NamedItemDef.powerId`, so A1–A3 only ever edit their own `<id>.ts`), `powerImpl` and `powerInstallCtx`. W0 STUB:
 * `installPowers` installs nothing and `installedPowers` lists nothing — the A-lead implements them (day 2–3):
 *  - `installPowers(w, hero, equipped)` runs at world creation (every swap, after `createHero`) and after every equip
 *    change (the inventory flow: after `applyLoadout`); it uninstalls the registrars of items no longer worn and installs
 *    each worn named item's power once (`POWER_IMPLS[named.powerId].install(powerInstallCtx(w, hero, item))`), keyed by
 *    item uid. The clock is the hero's (`heroPowerClock`), so cooldowns survive unequip / re-equip and swaps.
 *  - A veiled item never reaches the hero (pickup reveals it), so no veil check is needed here.
 * The 15 power files are A1 / A2 / A3's (M2_PLAN §4.5); they import this file for TYPES only (`import type`), so the
 * registry's imports below never form a runtime cycle.
 */
import { namedDef } from '../catalog';
import type { EquipSlot, ItemInstance } from '../types';
import type { Entity, WorldLike } from '../../types';
import { createHookRegistrar, type HookRegistrar } from '../../hitHooks';
import { heroPowerClock, type PowerClock } from './clock';
import { faultline } from './faultline';
import { girdleDrownedMonarch } from './girdleDrownedMonarch';
import { gravewalkersTreads } from './gravewalkersTreads';
import { kingsBetrayal } from './kingsBetrayal';
import { lastBastion } from './lastBastion';
import { lastMartyr } from './lastMartyr';
import { listeningHeart } from './listeningHeart';
import { mantleCeaselessGale } from './mantleCeaselessGale';
import { ninefoldHunger } from './ninefoldHunger';
import { penitentsCoil } from './penitentsCoil';
import { pyrePenitentsGrasp } from './pyrePenitentsGrasp';
import { reliquaryHelm } from './reliquaryHelm';
import { sanguinePact } from './sanguinePact';
import { stormSworn } from './stormSworn';
import { tollLastVespers } from './tollLastVespers';

/** What a power's `install` gets (SPEC §3.8; FINAL). */
export interface PowerInstallCtx {
  w: WorldLike;
  /** The hero wearing the item. */
  owner: Entity;
  /** The item's uid (the clock key prefix: `powerKey(uid, name)`, clock.ts). */
  uid: string;
  /** The item's power rolls (ItemInstance.powerRolls; keys of PowerSpec.rolls, values in [worst, best]). */
  rolls: Readonly<Record<string, number>>;
  /** The hero's PowerClock (per hero, keyed by uid; carried across swaps and resume). */
  clock: PowerClock;
  /** Procs, hit / cost hooks and ability params; everything registered here is removed together on uninstall. */
  hooks: HookRegistrar;
}

/** One power (SPEC §3.8; FINAL). `id` = `NamedItemDef.powerId`. */
export interface PowerImpl {
  id: string;
  install(ctx: PowerInstallCtx): void;
}

/** Every M2 power by `NamedItemDef.powerId` (content/items/named.ts). File stems per M2_PLAN §4.5. */
export const POWER_IMPLS: Readonly<Record<string, PowerImpl>> = Object.freeze({
  penitents_coil: penitentsCoil,
  gravewalkers_treads: gravewalkersTreads,
  last_bastion: lastBastion,
  sanguine_pact: sanguinePact,
  pyre_penitent: pyrePenitentsGrasp,
  ninefold_hunger: ninefoldHunger,
  storm_sworn: stormSworn,
  ceaseless_gale: mantleCeaselessGale,
  kings_betrayal: kingsBetrayal,
  last_vespers: tollLastVespers,
  drowned_monarch: girdleDrownedMonarch,
  listening_heart: listeningHeart,
  iron_saint: reliquaryHelm,
  faultline,
  last_martyr: lastMartyr,
});

/** The power of `powerId`, or undefined. */
export function powerImpl(powerId: string): PowerImpl | undefined {
  return Object.prototype.hasOwnProperty.call(POWER_IMPLS, powerId) ? POWER_IMPLS[powerId] : undefined;
}

/** Registrar source of an item's power ('pw:<uid>'): labels its ability-param ops. */
export const powerSource = (uid: string): string => `pw:${uid}`;

/**
 * The install context of `item`'s power on `owner` in `w` (FINAL): a fresh registrar ('pw:<uid>'), the hero's clock,
 * the item's rolls. Tests of a single power build their ctx with it; `installPowers` does too.
 */
export function powerInstallCtx(w: WorldLike, owner: Entity, item: Pick<ItemInstance, 'uid' | 'powerRolls'>): PowerInstallCtx {
  return {
    w, owner, uid: item.uid, rolls: { ...(item.powerRolls ?? {}) },
    clock: heroPowerClock(w, owner), hooks: createHookRegistrar(w, owner, powerSource(item.uid)),
  };
}

/** The power of a worn item, or undefined (not named, unknown named id, no impl). */
export function powerOfItem(item: Pick<ItemInstance, 'namedId'>): PowerImpl | undefined {
  const n = item.namedId ? namedDef(item.namedId) : undefined;
  return n ? powerImpl(n.powerId) : undefined;
}

/**
 * Install the powers of `equipped` on `hero` in `w` (see the module doc). W0 STUB: installs nothing (named items have no
 * effect until the A-lead lands it).
 */
export function installPowers(w: WorldLike, hero: Entity, equipped: Readonly<Partial<Record<EquipSlot, ItemInstance>>>): void {
  void w; void hero; void equipped;
}

/** Uids of the items whose power is installed on `hero` in `w` (tests, report). W0 STUB: always empty. */
export function installedPowers(w: WorldLike, hero: Entity): readonly string[] {
  void w; void hero;
  return [];
}
