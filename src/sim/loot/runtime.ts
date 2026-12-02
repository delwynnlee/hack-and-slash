/**
 * Loot runtime (SPEC §4.2). Owner: stream A. A world becomes a loot world through `installLoot`; every other
 * world (the M1 laboratory) is a no-op world: `updateLoot` costs one WeakMap lookup and changes nothing.
 *
 *  1. Register: `registerLootSource(e, ref)` (B, at spawn; never summons, choir adds or dummies) records the ref
 *     in an entity side table; step 6a adopts registered entities of the world into its registry (≤ 30).
 *  2. Kill: `w.events.on('killed', …)` rolls a registered, unrolled target at once (never registerProc, whose
 *     depth guard and 64-per-step budget can drop kills). The listener is not the authority: step 6a SWEEPS the
 *     registry every step and rolls every registered source that is dead and not yet rolled, so a `killed` emit
 *     dropped by the EventBus (nesting ≥ 8) still drops exactly once. XP is granted on the same two paths (C's
 *     `grantXp`, amount `killXp`), with the same rule: a key already in `ledger.rolledKeys` drops nothing and
 *     grants no XP.
 *  3. Roll: `rollDrops` (pure, keyed streams); items whose uid the sink already knows are dropped ("suppressed
 *     duplicate", counted in `lootStats`). `debugForce` applies to the next rolled source only.
 *  4. Ground / 5. Pickup: ground.ts, pickup.ts. Order inside step 6a: adopt, sweep, landing, pickup (gather, tap,
 *     nearest, walk-over), currency magnet.
 * The runtime owns a COPY of the ledger it was given; the shell saves `lootLedger(w)` at safe points.
 * Loot never draws `world.rng`, so combat is identical with and without the runtime (loot-combat-isolation).
 */
import { vigilArea } from '../../content/dungeons/ossuary/descents';
import { GROUND_CAP } from '../../content/loot/rules';
import { grantXp } from '../hero/xp';
import type { Entity, InputIntent, WorldLike } from '../types';
import { emptyRollReport, rollDrops } from './drops';
import { refilter, restoreGround, snapshotGround, spawnDrops } from './ground';
import { heroEquipped, heroLoadout, killXp } from './hero';
import { cloneLedger } from './ledger';
import { collectAll, settleAll, updateLanding, updatePickup, type SettleOptions } from './pickup';
import { REGISTRY, WORLDS, emptyLootStats } from './state';
import type { LootState, LootStats } from './state';
import type { Drop, DropRef, GroundSnapshot, LootFilterRule, LootInit, LootLedger, LootRollCtx, LootView } from './types';

export { HERO_EQUIPPED_KEY, killXp } from './hero';
export type { LootStats } from './state';
export type { SettleOptions } from './pickup';

/** Make `w` a loot world (replaces an earlier installation of the same world). */
export function installLoot(w: WorldLike, init: LootInit): void {
  const old = WORLDS.get(w);
  if (old) for (const u of old.unsubscribe) u();
  const st: LootState = {
    w, ledger: cloneLedger(init.ledger), ctx: { ...init.ctx }, sink: init.sink,
    filter: { commonBelow: init.filter.commonBelow, magicBelow: init.filter.magicBelow },
    gather: init.gather, autoPickup: init.autoPickup, groundCap: init.groundCap ?? GROUND_CAP, debugForce: init.ctx.debugForce,
    sources: new Set(), rolled: new WeakSet(),
    view: { ground: [], currency: [], version: 0 },
    nextGid: 1, landed: new WeakSet(), droppedAt: new Map(),
    gatherPending: [], gatherQueue: [], gatherStep: 0, lastBagFullAt: -Infinity, bagFullRefused: new Set(),
    stats: emptyLootStats(emptyRollReport()), unsubscribe: [],
  };
  delete st.ctx.debugForce;
  WORLDS.set(w, st);
  st.unsubscribe.push(w.events.on('killed', ({ target }) => {
    const ref = REGISTRY.get(target);
    if (ref && !st.rolled.has(target)) rollSource(st, target, ref);
  }));
  st.unsubscribe.push(w.events.on('roomCleared', ({ roomId }) => {
    if (st.gather) st.gatherPending.push(roomId);
  }));
  if (init.ground && init.ground.length > 0) restoreGround(st, init.ground);
}

/** Register a spawned enemy as a drop source (B calls it at spawn; the key names the source once per run). */
export function registerLootSource(e: Entity, ref: DropRef): void {
  REGISTRY.set(e, { kind: ref.kind, key: ref.key, pos: { x: ref.pos.x, y: ref.pos.y }, roomId: ref.roomId, ...(ref.descent !== undefined ? { descent: ref.descent } : {}) });
}

/** The roll context of this instant (live hero values, SPEC §4.2). */
function rollCtx(st: LootState): LootRollCtx {
  const w = st.w;
  const hero = w.player();
  const ctx: LootRollCtx = {
    ...st.ctx,
    playSec: st.ctx.playSecAtWorldStart + w.time,
    heroLevel: hero?.player?.level ?? 1,
    tf: hero?.stats?.get('treasureFind') ?? 0,
    loadout: hero ? heroLoadout(hero) : heroLoadout({ data: {} } as Entity),
  };
  const eq = hero ? heroEquipped(hero) : undefined;
  if (eq) ctx.equipped = eq;
  if (st.debugForce) { ctx.debugForce = st.debugForce; st.debugForce = undefined; }
  return ctx;
}

function roll(st: LootState, ref: DropRef, origin: { x: number; y: number }): boolean {
  if (st.ledger.rolledKeys.includes(ref.key)) { st.stats.skippedKeys++; return false; }
  const out: Drop[] = [];
  // Inc 3 W0: the world's pool (LootContext.pool, F sets it from the `named` flag via worldLootPool); absent = ACTIVE_POOL.
  const ctx = rollCtx(st);
  if (ref.kind === 'boss' && ctx.areaId === 'ossuary') ctx.areaLevel = vigilArea(ref.descent ?? ctx.descent);
  rollDrops(ref, ctx, st.ledger, out, st.ctx.pool ? { report: st.stats.roll, pool: st.ctx.pool } : { report: st.stats.roll });
  spawnDrops(st, out, origin, ref.roomId, ref.key, ref.kind);
  return true;
}

function rollSource(st: LootState, e: Entity, ref: DropRef): void {
  st.rolled.add(e);
  st.sources.delete(e);
  if (!roll(st, ref, e.pos)) return;
  const hero = st.w.player();
  if (!hero) return;
  const amount = killXp(e.xp, hero.player?.level ?? 1, st.ctx.areaLevel);
  if (amount > 0) {
    st.stats.xp += amount;
    grantXp(st.w, hero, amount);
  }
}

/** Roll and scatter the drops of a chest / urn / boss script source at `ref.pos` (no XP). */
export function dropFrom(w: WorldLike, ref: DropRef): void {
  const st = WORLDS.get(w);
  if (!st) return;
  roll(st, ref, ref.pos);
}

/** Step 6a (sim/step.ts): adopt, sweep, landing, pickup, magnet. A no-op for worlds without installLoot. */
export function updateLoot(w: WorldLike, intent: InputIntent): void {
  const st = WORLDS.get(w);
  if (!st) return;
  for (const e of w.entities) {
    if (!st.sources.has(e) && !st.rolled.has(e) && REGISTRY.has(e)) st.sources.add(e);
  }
  for (const e of st.sources) {
    if (!e.alive) { const ref = REGISTRY.get(e); if (ref) rollSource(st, e, ref); else st.sources.delete(e); }
  }
  updateLanding(st);
  updatePickup(st, w, intent);
}

/** Ground loot (items and currency piles) of a loot world, or null (the lab). */
export function lootView(w: WorldLike): LootView | null {
  return WORLDS.get(w)?.view ?? null;
}

/** The (advanced) ledger of a loot world, or null (the lab). The shell saves it at safe points. */
export function lootLedger(w: WorldLike): LootLedger | null {
  return WORLDS.get(w)?.ledger ?? null;
}

// ───────────────────────────── A additions for the integrator (additive; SPEC §4.8, §4.11, §9) ─────────────────────────────

/** Counters for report v3's Loot section, or null (the lab). */
export function lootStats(w: WorldLike): Readonly<LootStats> | null {
  return WORLDS.get(w)?.stats ?? null;
}

/** Apply new filter steppers mid-run (Settings → Loot); hidden flags are recomputed at once. */
export function setLootFilter(w: WorldLike, rule: LootFilterRule): void {
  const st = WORLDS.get(w);
  if (!st) return;
  st.filter = { commonBelow: rule.commonBelow, magicBelow: rule.magicBelow };
  refilter(st);
}

/** Apply the gather / walk-over toggles mid-run (Settings → Loot). */
export function setLootOptions(w: WorldLike, o: { gather?: boolean; autoPickup?: boolean }): void {
  const st = WORLDS.get(w);
  if (!st) return;
  if (o.gather !== undefined) st.gather = o.gather;
  if (o.autoPickup !== undefined) st.autoPickup = o.autoPickup;
}

/** Courtyard run end (SPEC §4.8): gather every live item into the bag while space remains, then lose the rest. */
export function collectGround(w: WorldLike): { taken: number; lost: number; currency: number } {
  const st = WORLDS.get(w);
  return st ? collectAll(st) : { taken: 0, lost: 0, currency: 0 };
}

/**
 * Settle a world's loot before the session leaves it (a chamber / floor swap, SPEC §4.8, §4.10, §6.8 exits; Inc 2, A):
 * the gather in progress completes at once — every item queued by a room clear goes to the sink, or back to 'ground'
 * when the bag is full (so `groundSnapshots` keeps it) — and every currency pile outside an active encounter (i.e. of a
 * cleared room) is banked with FX `currency` 'pickup'. `{ leaving: true }` (the world is left for good, or the app is
 * hidden) banks every pile, an active encounter's included; `{ currencyOnly: true }` (a death) leaves the gather alone.
 * Draws no RNG. F's ExpeditionSession calls it right before `groundSnapshots(w)` and `launchWorld`. Zeros for a world
 * without loot (the lab). Details: pickup.ts `settleAll`, `SettleOptions`.
 */
export function settleLoot(w: WorldLike, opts: SettleOptions = {}): { taken: number; returned: number; currency: number } {
  const st = WORLDS.get(w);
  return st ? settleAll(st, opts) : { taken: 0, returned: 0, currency: 0 };
}

/** Unpicked items as RunDoc snapshots (Inc 2 resume): Rare+ first, ≤ 16 per room, ≤ 40 in all. */
export function groundSnapshots(w: WorldLike): GroundSnapshot[] {
  const st = WORLDS.get(w);
  return st ? snapshotGround(st) : [];
}

/** Visible Rare+ items still on the ground ("Leave it?" prompt, report "Rare+ left"). */
export function rarePlusLeft(w: WorldLike): number {
  const st = WORLDS.get(w);
  if (!st) return 0;
  let n = 0;
  for (const g of st.view.ground) if (g.state !== 'taken' && !g.hidden && (g.item.rarity === 'rare' || g.item.rarity === 'legendary' || g.item.rarity === 'mythic')) n++;
  return n;
}
