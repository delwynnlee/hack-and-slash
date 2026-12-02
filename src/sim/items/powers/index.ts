/**
 * Named-item powers: the install contract and the registry (SPEC §3.8; M2_PLAN §4.4). OWNER: the A-lead (M2_PLAN §4.5).
 *
 * Inc 3 W0 delta (lead). FINAL: `PowerInstallCtx`, `PowerImpl`, the registry `POWER_IMPLS` (all 15 power files wired by
 * `NamedItemDef.powerId`, so A1–A3 only ever edit their own `<id>.ts`), `powerImpl` and `powerInstallCtx`. Implemented by
 * the A-lead (Inc 3; was the W0 stub), as the lead's plan said:
 *  - `installPowers(w, hero, equipped)` runs at world creation (every swap, after `createHero`) and after every equip
 *    change (the inventory flow: after `applyLoadout`); it uninstalls the registrars of items no longer worn and installs
 *    each worn named item's power once (`POWER_IMPLS[named.powerId].install(powerInstallCtx(w, hero, item))`), keyed by
 *    item uid. The clock is the hero's (`heroPowerClock`), so cooldowns survive unequip / re-equip and swaps.
 *  - A veiled item never reaches the hero (pickup reveals it), so no veil check is needed here.
 *  - State: `hero.data['powers.installed']` (uid → the power's registrar), per world (a new world's hero is a new entity).
 *    Uninstall = the registrar's `removeAll()` (procs, hit / cost hooks, params) + kit's `clearPowerState` (temp-mores,
 *    `addPowerModifier` modifiers and `after` / `every` timers). Installing the same map twice registers nothing new (keyed by uid).
 *  - It always creates the hero's PowerClock (`heroPowerClock`), so carried cooldowns import at world start (time 0) and
 *    keep decaying in every world it runs in, worn named item or not (R9).
 *  - `syncHeroPowers(w, hero)` = `installPowers(w, hero, <the hero's published equipped map>)` (C's `applyLoadout` publishes
 *    it in `hero.data['hero.equipped']`): the one call the shell makes after `createHero` and after every mid-run
 *    `applyLoadout` (F's sessions; the in-memory reveal world).
 * The 15 power files are A1 / A2 / A3's (M2_PLAN §4.5); they import this file for TYPES only (`import type`), so the
 * registry's imports below never form a runtime cycle.
 */
import { namedDef, powerRollValue } from '../catalog';
import type { EquipSlot, ItemInstance } from '../types';
import type { Entity, WorldLike } from '../../types';
import { createHookRegistrar, type HookRegistrar } from '../../hitHooks';
import { heroPowerClock, type PowerClock } from './clock';
import { clearPowerState } from './kit';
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
export function powerInstallCtx(w: WorldLike, owner: Entity, item: Pick<ItemInstance, 'uid' | 'powerRolls' | 'namedId'>): PowerInstallCtx {
  const named = item.namedId ? namedDef(item.namedId) : undefined;
  const rolls = { ...item.powerRolls };
  if (named) {
    for (const key of Object.keys(named.power.rolls)) rolls[key] = powerRollValue(item, named, key);
  }
  return {
    w, owner, uid: item.uid, rolls,
    clock: heroPowerClock(w, owner), hooks: createHookRegistrar(w, owner, powerSource(item.uid)),
  };
}

/** The power of a worn item, or undefined (not named, unknown named id, no impl). */
export function powerOfItem(item: Pick<ItemInstance, 'namedId'>): PowerImpl | undefined {
  const n = item.namedId ? namedDef(item.namedId) : undefined;
  return n ? powerImpl(n.powerId) : undefined;
}

/** `entity.data` key of the installed powers (uid → record; this module's). */
export const POWERS_INSTALLED_KEY = 'powers.installed';
/** `entity.data` key of the equipped map C's `applyLoadout` publishes (sim/loot/hero.ts HERO_EQUIPPED_KEY; one value). */
const HERO_EQUIPPED_KEY = 'hero.equipped';

interface InstalledPower { uid: string; powerId: string; hooks: HookRegistrar; w: WorldLike }

function installedMap(hero: Entity, create: boolean): Map<string, InstalledPower> | undefined {
  let m = hero.data[POWERS_INSTALLED_KEY] as Map<string, InstalledPower> | undefined;
  if (!m && create) { m = new Map(); hero.data[POWERS_INSTALLED_KEY] = m; }
  return m;
}

function uninstall(hero: Entity, rec: InstalledPower): void {
  rec.hooks.removeAll();
  clearPowerState(hero, rec.uid, rec.w);
}

/**
 * Install the powers of `equipped` on `hero` in `w` (see the module doc): uninstall the powers of items no longer worn,
 * install each newly worn named item's power once. Deterministic (by slot order); draws no RNG itself.
 */
export function installPowers(w: WorldLike, hero: Entity, equipped: Readonly<Partial<Record<EquipSlot, ItemInstance>>>): void {
  heroPowerClock(w, hero);
  const want = new Map<string, ItemInstance>();
  for (const item of Object.values(equipped)) {
    if (item && powerOfItem(item) && !want.has(item.uid)) want.set(item.uid, item);
  }
  const map = installedMap(hero, want.size > 0);
  if (map) {
    for (const [uid, rec] of [...map]) {
      if (want.has(uid) && rec.w === w) continue;
      uninstall(hero, rec);
      map.delete(uid);
    }
  }
  for (const [uid, item] of want) {
    if (map!.has(uid)) continue;
    const impl = powerOfItem(item)!;
    const ctx = powerInstallCtx(w, hero, item);
    map!.set(uid, { uid, powerId: impl.id, hooks: ctx.hooks, w });
    impl.install(ctx);
  }
}

/** Uids of the items whose power is installed on `hero` in `w`, in install order (tests, report). */
export function installedPowers(w: WorldLike, hero: Entity): readonly string[] {
  const m = installedMap(hero, false);
  if (!m) return [];
  const out: string[] = [];
  for (const rec of m.values()) if (rec.w === w) out.push(rec.uid);
  return out;
}

/** `installPowers` with the equipped map the hero publishes (C's `applyLoadout`); none published = nothing worn. */
export function syncHeroPowers(w: WorldLike, hero: Entity): void {
  const eq = hero.data[HERO_EQUIPPED_KEY] as Partial<Record<EquipSlot, ItemInstance>> | undefined;
  installPowers(w, hero, eq ?? {});
}
