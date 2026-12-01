/**
 * Dev-only preview data for ui-preview.html (never imported by the game; src/ui/preview.ts uses it).
 *
 * An in-memory hero whose items are rolled by A's real `rollItem`, with compares from C's real Strike / Toughness
 * estimate (`sim/items/interesting.ts`) and equip rules from A's `sim/items/equip.ts`, so the inventory can be
 * driven end to end in the browser before C's ProfileService is wired. The view building and the actions below are
 * a PREVIEW STAND-IN for C's ProfileService (meta/view.ts, meta/inventory.ts); salvage amounts are placeholders.
 *
 * `PreviewIcons` loads the generated tier-I PNGs listed in content/items/iconManifest.ts (content is pure data,
 * ui may read it); the game itself uses render/icons (ProceduralIcons / ManifestIcons), injected by the shell.
 */
import type { ItemIconProvider, ItemIconRequest } from '../app/contracts';
import { ITEM_ICON_FILES } from '../content/items/iconManifest';
import { Rng, hash32, hashString64 } from '../core/rng';
import type { CellMarkers, CompareModel, EnhanceQuote, ExpeditionResumeView, LastExpeditionView, ProfileView, ReadOnlyCause, SalvageQuote, SaveHealth } from '../meta/types';
import { ENHANCE_COSTS, ENHANCE_MAX } from '../content/items/rules';
import { BAG_SIZE } from '../meta/types';
import { NAMED_POOL } from '../content/items/pools';
import { baseDef, namedDef } from '../sim/items/catalog';
import { itemTitle } from '../sim/items/describe';
import { applyEquip, displacedBy, equipSlotsFor, isTwoHandedItem, planEquip, planUnequip, refusalText } from '../sim/items/equip';
import { heroSheet } from '../sim/items/estimate';
import { compareDeltas, compareSlot } from '../sim/items/interesting';
import { droppableBases, rollItem, starterWeapon } from '../sim/items/roll';
import type { EquipSlot, ItemInstance, Rarity } from '../sim/items/types';
import type { InventoryActions, OpResult, SpoilsSummary, StairsSummary } from './types';
import { OSSUARY_FLOORS } from '../content/dungeons/ossuary/descents';
import { OSSUARY_FALLBACK_FLOORS } from '../content/dungeons/ossuary/fallback';
import type { FloorMapInput } from './types';
import { groupOf, rarityRank } from './items/grid';

export interface PreviewProfileOptions {
  level: number;
  /** Items in the bag (0..40). */
  bag: number;
  saveHealth?: SaveHealth;
  /** Why a 'readOnly' profile is read only (ProfileView.readOnlyCause; omitted = left out of the view). */
  readOnlyCause?: ReadOnlyCause;
  recovered?: number;
  seed?: number;
  /**
   * Every bag item of this rarity at Courtyard item levels 4–6, every base in turn, no starter weapon (the ui-preview
   * fit check, fix round 2 UI-2: `fill=rare` puts 4-affix two-hander Rares next to the worn Magic weapon).
   */
  fill?: Rarity;
  /**
   * Inc 2 Chapel / Forge members (stand-ins for C's buildProfileView): Descents unlocked (default 2), a saved expedition
   * (default on; `expedition: null` = none, 'entry' = rested at the stairs), the last expedition (default on), Ash.
   */
  ossuary?: { descentsUnlocked?: number; expedition?: 'mid' | 'entry' | 'shifted' | null; last?: boolean; ash?: number; embers?: number };
  /** Inc 3: a named item (NamedItemDef id, e.g. 'last_bastion') rolled into bag cell 0 (`previewNamedItem`). */
  named?: string;
}

/**
 * Inc 3: a named item as the real roller makes it (pool 'inc3', item level max(minArea, 4) + 2, an elite drop in the
 * Ossuary at that area), revealed and seen — the preview's Legendary / Mythic tooltip, reveal banner and best find.
 * Unknown ids give null.
 */
export function previewNamedItem(namedId: string, seed = 0x51a7e): ItemInstance | null {
  const def = namedDef(namedId);
  if (!def) return null;
  const area = Math.min(16, Math.max(def.minArea, 4));
  const descent = Math.min(5, Math.max(1, Math.ceil((area - 1) / 3)));
  const it = rollItem(new Rng(hash32(seed, 777)), {
    uid: hashString64(`preview:named:${namedId}`), rarity: def.rarity, itemLevel: Math.min(19, area + 2), source: 'elite',
    areaId: 'ossuary', areaLevel: area, heroLevel: area + 1, playSec: 2900, descent, floor: Math.min(3, Math.max(1, area - 3 * (descent - 1) - 1)),
    pool: NAMED_POOL, namedId,
  });
  return { ...it, veiled: false, flags: { favourite: false, junk: false, seen: true } };
}

export interface PreviewProfile {
  view(): ProfileView;
  readonly actions: InventoryActions;
  /** A courtyard run's spoils built from the newest bag items. */
  spoils(): SpoilsSummary;
}

const RARITIES: readonly Rarity[] = ['common', 'magic', 'common', 'rare', 'magic', 'common'];

function roll(seed: number, k: number, rarity: Rarity, ilvl: number, baseId: string, at: number): ItemInstance {
  return rollItem(new Rng(hash32(seed, k)), {
    uid: hashString64(`preview:${seed}:${k}`), rarity, itemLevel: ilvl, source: k % 7 === 0 ? 'elite' : 'kill',
    areaId: 'courtyard', areaLevel: 3, heroLevel: 5, playSec: 40 + 37 * k, baseId,
  });
}

export function previewProfile(o: PreviewProfileOptions): PreviewProfile {
  const seed = o.seed ?? 0x51a7e;
  let level = o.level;
  const bases = droppableBases('inc1');
  const baseOf = (slot: string): string => bases.find((b) => b.slot === slot)?.id ?? bases[0].id;
  const t0 = Date.UTC(2026, 10, 28, 12, 0, 0);
  const equipped: Partial<Record<EquipSlot, ItemInstance>> = {
    weapon: { ...roll(seed, 900, 'magic', 4, baseOf('weapon'), t0), flags: { favourite: false, junk: false, seen: true } },
    helm: { ...roll(seed, 901, 'common', 3, baseOf('helm'), t0), flags: { favourite: false, junk: false, seen: true } },
    ring1: { ...roll(seed, 902, 'magic', 4, baseOf('ring'), t0), flags: { favourite: false, junk: false, seen: true } },
  };
  let bag: (ItemInstance | null)[] = new Array<ItemInstance | null>(BAG_SIZE).fill(null);
  for (let k = 0; k < Math.min(BAG_SIZE, o.bag); k++) {
    const b = o.fill ? bases[k % bases.length] : bases[(k * 7 + 3) % bases.length];
    const ilvl = o.fill ? 4 + (k % 3) : 1 + ((k * 5) % 10);
    const it = roll(seed, k, o.fill ?? RARITIES[k % RARITIES.length], ilvl, b.id, t0 + k * 1000);
    bag[k] = {
      ...it, acquired: { ...it.acquired, at: t0 + k * 1000 },
      flags: { favourite: k === 4, junk: k === 2 || k === 8, seen: k < Math.max(0, o.bag - 5) },
    };
  }
  if (o.bag > 0 && !o.fill) bag[o.bag > 1 ? 1 : 0] = { ...starterWeapon(hashString64(`preview:start:${seed}`)), flags: { favourite: false, junk: false, seen: true } };
  const named = o.named ? previewNamedItem(o.named, seed) : null;
  if (named) bag[0] = named;
  let recovered: ItemInstance[] = [];
  for (let k = 0; k < (o.recovered ?? 0); k++) recovered.push(roll(seed, 500 + k, 'magic', 5, bases[k % bases.length].id, t0));
  const wallet = { ash: o.ossuary?.ash ?? 47, embers: o.ossuary?.embers ?? 2, tears: 0 };
  let version = 1;
  let saveHealth: SaveHealth = o.saveHealth ?? 'ok';
  const area = (): number => Math.max(2, Math.min(4, level - 1));
  const free = (): number => bag.filter((c) => c === null).length;
  const ctx = () => ({ level, equipped, areaLevel: area() });

  const compare = (uid: string, slot?: EquipSlot): CompareModel | null => {
    const item = bag.find((c) => c?.uid === uid) ?? recovered.find((c) => c.uid === uid) ?? null;
    if (!item) return null;
    const slots = equipSlotsFor(item);
    const target = slot && slots.includes(slot) ? slot : compareSlot(item, ctx());
    if (!target) return null;
    const plan = planEquip(equipped, item, { heroLevel: level, bagFree: free(), fromBag: true, slot: target });
    const d = compareDeltas(item, target, ctx());
    const up = Math.max(d.strike, d.toughness) >= 0.03, down = Math.min(d.strike, d.toughness) <= -0.03;
    return {
      uid, slot: target, replaces: displacedBy(equipped, item, target), strikeDelta: d.strike, toughnessDelta: d.toughness,
      // As meta/view.ts compareItem: an off-hand refused under the two-hander is never ▲ / ▲▼.
      verdict: !plan.ok && plan.reason === 'twoHanded' ? 'same'
        : up && !down ? 'upgrade' : up && down ? 'mixed' : down ? 'downgrade' : 'same',
      unequips: target === 'weapon' && isTwoHandedItem(item) && equipped.offhand ? equipped.offhand : null,
      blocked: plan.ok ? null : refusalText(plan),
    };
  };
  const cache = new Map<string, CompareModel | null>();
  const cachedCompare = (uid: string, slot?: EquipSlot): CompareModel | null => {
    const key = `${version}:${uid}:${slot ?? ''}`;
    if (!cache.has(key)) cache.set(key, compare(uid, slot));
    return cache.get(key) ?? null;
  };
  const markers = (uid: string): CellMarkers | null => {
    const item = bag.find((c) => c?.uid === uid) ?? recovered.find((c) => c.uid === uid) ?? Object.values(equipped).find((c) => c?.uid === uid) ?? null;
    if (!item) return null;
    const c = Object.values(equipped).some((e) => e?.uid === uid) ? null : cachedCompare(uid);
    return {
      compare: c?.verdict === 'upgrade' ? 'upgrade' : c?.verdict === 'mixed' ? 'mixed' : null,
      unseen: !item.flags.seen, levelUnmet: item.requiredLevel > level, junk: item.flags.junk, favourite: item.flags.favourite,
    };
  };
  const view = (): ProfileView => {
    const s = heroSheet(level, equipped, area());
    return {
      heroId: 'hero-preview', hero: { level, xp: 120, xpToNext: 390, strike: s.strike, toughness: s.toughness, life: s.life, armour: s.armour },
      equipped: { ...equipped }, bag: bag.slice(), recovered: recovered.slice(), wallet: { ...wallet }, glyphs: {}, stash: null, journal: null,
      saveHealth, ...(saveHealth === 'readOnly' && o.readOnlyCause ? { readOnlyCause: o.readOnlyCause } : {}),
      loadoutVersion: version, isDebug: false, compare: cachedCompare, markers,
      ...(o.ossuary ? ossuaryMembers() : {}),
    };
  };

  // ── Inc 2 stand-ins (C's buildProfileView fills these in the game) ──
  const findItem = (uid: string): ItemInstance | null =>
    bag.find((c) => c?.uid === uid) ?? Object.values(equipped).find((c) => c?.uid === uid) ?? null;
  const salvageGain = (it: ItemInstance): { ash: number; embers: number } =>
    it.rarity === 'rare' ? { ash: 8, embers: 1 } : it.rarity === 'magic' ? { ash: 3, embers: 0 } : { ash: 1, embers: 0 };
  const enhanceQuote = (uid: string): EnhanceQuote | null => {
    const it = findItem(uid);
    if (!it) return null;
    const from = it.enhance ?? 0;
    if (from >= ENHANCE_MAX) return { uid, from, to: from, cost: { ash: 0, embers: 0 }, affordable: false, blocked: `Already +${ENHANCE_MAX}`, after: null };
    const to = from + 1;
    const cost = { ...ENHANCE_COSTS[to - 1] };
    const affordable = wallet.ash >= cost.ash && wallet.embers >= cost.embers;
    const blocked = saveHealth === 'failing' ? 'Saving is failing — Enhance is disabled until it works again'
      : wallet.ash < cost.ash ? `Need ${cost.ash} Grave Ash` : wallet.embers < cost.embers ? `Need ${cost.embers} Oath Embers` : null;
    return { uid, from, to, cost, affordable, blocked, after: { ...it, enhance: to } };
  };
  const salvageQuote = (uids: readonly string[]): SalvageQuote => {
    const ok: string[] = [];
    const refused: { uid: string; reason: string }[] = [];
    const gain = { ash: 0, embers: 0 };
    for (const uid of uids) {
      const it = bag.find((c) => c?.uid === uid) ?? null;
      if (!it) refused.push({ uid, reason: findItem(uid) ? 'Unequip it first' : 'Not in the bag' });
      else if (it.flags.favourite) refused.push({ uid, reason: 'Favourite' });
      else { ok.push(uid); const g = salvageGain(it); gain.ash += g.ash; gain.embers += g.embers; }
    }
    const blocked = saveHealth === 'failing' ? 'Saving is failing — salvage is disabled until it works again' : ok.length === 0 ? 'Nothing to salvage' : null;
    return { uids: ok, refused, gain, glyphs: {}, blocked };
  };
  const ossuaryMembers = (): Partial<ProfileView> => {
    const os = o.ossuary ?? {};
    const e = os.expedition === undefined ? 'mid' : os.expedition;
    const expedition: ExpeditionResumeView | null = e === null ? null : {
      descent: 1, floor: 2, floors: 3, chamber: e === 'mid' ? 6 : 1, roomsCleared: e === 'mid' ? 5 : 0, roomsTotal: 12, areaLevel: 2,
      atFloorEntry: e === 'entry', shifted: e === 'shifted', presentation: 'chamber',
    };
    const last: LastExpeditionView | null = os.last === false ? null : {
      descent: 1, floorReached: 3, roomsCleared: 37, timeSec: 912, deaths: 1, itemsByRarity: { common: 9, magic: 5, rare: 1 },
      bestFind: { name: 'Gravesteel Arming Sword of the Keen Eye', rarity: 'rare' }, end: 'gate', endedAt: t0,
    };
    const forgeAvailable = bag.some((c) => c && !c.flags.favourite) || [...bag, ...Object.values(equipped)].some((c) => c && enhanceQuote(c.uid)?.affordable);
    return {
      progress: { descentsUnlocked: os.descentsUnlocked ?? 2, floorsCleared: 4, runs: 9, deaths: 2 },
      expedition, lastExpedition: last, forgeAvailable, enhanceQuote, salvageQuote,
    };
  };

  const ok: OpResult = { ok: true };
  const fail = (reason: string): OpResult => ({ ok: false, reason });
  const firstFree = (): number => bag.findIndex((c) => c === null);
  const flagged = (uid: string, patch: Partial<ItemInstance['flags']>): void => {
    bag = bag.map((c) => (c && c.uid === uid ? { ...c, flags: { ...c.flags, ...patch } } : c));
  };
  const actions: InventoryActions = {
    equip(uid, slot) {
      const i = bag.findIndex((c) => c?.uid === uid);
      const ri = recovered.findIndex((c) => c.uid === uid);
      const item = i >= 0 ? bag[i]! : ri >= 0 ? recovered[ri] : null;
      if (!item) return fail('Unknown item');
      const plan = planEquip(equipped, item, { heroLevel: level, bagFree: free(), fromBag: i >= 0, slot: slot ?? compareSlot(item, ctx()) ?? undefined });
      if (!plan.ok) return fail(refusalText(plan));
      const next = applyEquip(equipped, plan);
      for (const s of Object.keys(equipped) as EquipSlot[]) delete equipped[s];
      Object.assign(equipped, next);
      if (i >= 0) bag[i] = plan.replaced; else { recovered.splice(ri, 1); if (plan.replaced) bag[firstFree()] = plan.replaced; }
      for (const e of plan.evicted) bag[firstFree()] = e.item;
      bag = bag.slice();
      version++;
      return ok;
    },
    unequip(slot) {
      const plan = planUnequip(equipped, slot, free());
      if (!plan.ok) return fail(refusalText(plan));
      delete equipped[slot];
      bag[firstFree()] = plan.item;
      bag = bag.slice();
      version++;
      return ok;
    },
    salvage(uids) {
      if (saveHealth === 'failing') return fail('Could not save — storage is full or blocked. Nothing was changed.');
      let n = 0;
      bag = bag.map((c) => {
        if (!c || !uids.includes(c.uid) || c.flags.favourite) return c;
        n++;
        const g = salvageGain(c);
        wallet.ash += g.ash;
        wallet.embers += g.embers;
        return null;
      });
      return n > 0 ? ok : fail('Nothing to salvage');
    },
    markJunk(uid, on) { flagged(uid, { junk: on }); return ok; },
    favourite(uid, on) { flagged(uid, on ? { favourite: true, junk: false } : { favourite: false }); return ok; },
    markSeen(uids) { for (const u of uids) flagged(u, { seen: true }); return ok; },
    sort() {
      const items = bag.filter((c): c is ItemInstance => c !== null);
      const order = { weapons: 0, armour: 1, jewellery: 2 } as const;
      items.sort((a, b) => (order[groupOf(a)] - order[groupOf(b)]) || (rarityRank(b.rarity) - rarityRank(a.rarity)) || (b.itemLevel - a.itemLevel)
        || itemTitle(a).localeCompare(itemTitle(b)));
      bag = new Array<ItemInstance | null>(BAG_SIZE).fill(null);
      items.forEach((it, k) => { bag[k] = it; });
      return ok;
    },
    takeRecovered(uid) {
      const i = recovered.findIndex((c) => c.uid === uid);
      if (i < 0) return fail('Unknown item');
      const f = firstFree();
      if (f < 0) return fail('Bag full');
      bag[f] = recovered[i];
      recovered = recovered.filter((_c, k) => k !== i);
      bag = bag.slice();
      return ok;
    },
    enhance(uid) {
      const q = enhanceQuote(uid);
      if (!q || !o.ossuary) return fail('The Forge arrives in a later build');
      if (q.blocked) return fail(q.blocked);
      wallet.ash -= q.cost.ash;
      wallet.embers -= q.cost.embers;
      bag = bag.map((c) => (c && c.uid === uid ? { ...c, enhance: q.to } : c));
      for (const k of Object.keys(equipped) as EquipSlot[]) if (equipped[k]?.uid === uid) { equipped[k] = { ...equipped[k]!, enhance: q.to }; version++; }
      return ok;
    },
    socket: () => fail('Glyphs arrive in a later build'),
    unsocket: () => fail('Glyphs arrive in a later build'),
    seal: () => fail('Verses arrive in a later build'),
    toStash: () => fail('The stash arrives in a later build'),
    toBag: () => fail('The stash arrives in a later build'),
  };
  // Hidden helpers for the preview toolbar.
  Object.assign(actions, {
    __setSaveHealth: (h: SaveHealth): void => { saveHealth = h; },
    __setLevel: (l: number): void => { level = l; version++; },
  });

  const spoils = (): SpoilsSummary => {
    const items = bag.filter((c): c is ItemInstance => c !== null).slice(-6).map((it) => ({
      uid: it.uid, rarity: it.rarity, name: itemTitle(it), upgrade: markers(it.uid)?.compare === 'upgrade',
    }));
    return { items, currency: { ash: 14, embers: 1 }, xp: 412, levelsGained: 1, bestFindUid: null };
  };

  return { view, actions, spoils };
}

/** The longest item title the content can roll (Magic; tests/ui-results-fit.test.ts recomputes it from content). */
export const WORST_FIND_NAME = 'Exsanguinating Gravesteel Greatsword of the Keen Eye';

/**
 * Worst-case courtyard spoils for the results fit check (owner report, iPhone results card overflow): every rarity in
 * "Items found" (3 Common · 2 Magic · Rare · Legendary · Mythic · Set), the longest best-find title the content can
 * roll (a Magic "<longest prefix> <longest base> <longest suffix>"; tests/ui-results-fit keeps it the longest), all
 * three currencies and two levels gained. Item uids are not in the preview profile, so the find tiles show silhouettes.
 */
export function worstSpoils(): SpoilsSummary {
  const it = (uid: string, rarity: Rarity, name: string, upgrade = false): SpoilsSummary['items'][number] => ({ uid, rarity, name, upgrade });
  return {
    items: [
      it('worst-l', 'legendary', 'Reliquary Helm of the Iron Saint', true),
      it('worst-y', 'mythic', 'Covenant-Breaker Ossuary Warplate of the Hollow'),
      it('worst-s', 'set', "Vigil-Keeper's Penitent Gauntlets"),
      it('worst-r', 'rare', 'Mauling Watch Halberd of the Breaker', true),
      it('worst-m1', 'magic', WORST_FIND_NAME, true),
      it('worst-m2', 'magic', 'Grave Maul of the Ossuary'),
      it('worst-c1', 'common', 'Kettle Hat'),
      it('worst-c2', 'common', 'Riding Boots'),
      it('worst-c3', 'common', 'Iron Signet'),
    ],
    currency: { ash: 1248, embers: 37, tears: 12 },
    xp: 12_480, levelsGained: 2, bestFindUid: 'worst-m1',
  };
}

/**
 * The owner's run from the Inc 1 iPhone report ("end game screen spillover"): area 2, fallen in encounter 4 of 6
 * after 1:29, 17 foes, 1 256 dealt, 259 taken, one Magic ("Mauling Watch Halberd of the Breaker", the best find),
 * +8 Grave Ash, +78 XP. On the device (Iowan Old Style) the name is 239 pt wide at 13 px 600.
 */
export function ownerRunSpoils(): SpoilsSummary {
  return {
    items: [{ uid: 'owner-find', rarity: 'magic', name: 'Mauling Watch Halberd of the Breaker', upgrade: false }],
    currency: { ash: 8 }, xp: 78, levelsGained: 0, bestFindUid: 'owner-find',
  };
}

/**
 * Preview stand-in for the render/icons providers: loads the generated tier-I PNG of each base (content/items/
 * iconManifest.ts) and reports it ready; null (silhouette) until loaded or when a base has no PNG.
 */
export class PreviewIcons implements ItemIconProvider {
  readonly source = 'manifest' as const;
  onReady: ((key: string) => void) | null = null;
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly ready = new Set<string>();

  constructor(private readonly delayMs = 0) {}

  keyOf(req: ItemIconRequest): string {
    return baseDef(req.baseId)?.visual.icon ?? req.baseId;
  }

  icon(req: ItemIconRequest): CanvasImageSource | null {
    const key = this.keyOf(req);
    return this.ready.has(key) ? this.images.get(key) ?? null : null;
  }

  glyph(): CanvasImageSource | null { return null; }

  warm(reqs: readonly ItemIconRequest[]): void {
    for (const r of reqs) {
      const key = this.keyOf(r);
      if (this.images.has(key)) continue;
      const file = ITEM_ICON_FILES[key];
      if (!file) continue;
      const img = new Image();
      this.images.set(key, img);
      img.onload = () => {
        const done = (): void => { this.ready.add(key); this.onReady?.(key); };
        if (this.delayMs > 0) setTimeout(done, this.delayMs); else done();
      };
      img.src = `./${file}`;
    }
  }
}

/** Inc 2: a stairs summary for ui-preview (screen=stairs; `left` Rare+ items left on the floor → "Leave it?" first). */
export function previewStairs(spoils: SpoilsSummary, floor: 1 | 2 | 3, left: number, runEnd?: 'gate' | 'victory'): StairsSummary {
  const best = spoils.items[spoils.items.length - 1] ?? null;
  return {
    // Inc 3: `runEnd` = floor 3's end (only "Leave it?", R5).
    ...(runEnd ? { runEnd } : {}),
    descent: 1, floor: runEnd ? 3 : floor, floors: 3, floorName: OSSUARY_FLOORS[(runEnd ? 3 : floor) - 1].name, timeSec: 281.5,
    stats: {
      kills: 26, elites: 1, roomsCleared: 12, encountersCleared: 5, floorsCleared: 0, secretsFound: 1, chestsOpened: 2, deaths: 0,
      damageDealt: 3100, damageTaken: 370, itemsByRarity: { common: 4, magic: 3, rare: 1, legendary: 0, set: 0, mythic: 0 },
      ash: 42, embers: 1, tears: 0, xp: 570, levels: 1, bestFindUid: best?.uid ?? null, floorSec: [281.5],
    },
    spoils: { ...spoils, bestFindUid: best?.uid ?? null },
    leftBehind: Array.from({ length: left }, (_, k) => ({ uid: `left-${k}`, rarity: k === 0 ? 'legendary' as const : 'rare' as const, name: k === 0 ? 'Veiled relic' : `Gravesteel Heater ${k}`, roomId: 3 + k })),
  };
}

/**
 * Inc 2: floor map inputs on the authored fallback floors (screen=floormap; as tests/fixtures/expeditionUi.ts
 * sampleFloorMapInput): floor 2 mid-floor (secret revealed, a Rare left in room 10) or a floor at its entry.
 */
export function previewFloorMap(floor: 1 | 2 | 3, visitedCsv: string | null): FloorMapInput {
  const layout = OSSUARY_FALLBACK_FLOORS[floor - 1];
  const visited = visitedCsv ? visitedCsv.split(',').map(Number).filter((n) => Number.isFinite(n)) : floor === 2 ? [0, 1, 8, 12, 2, 9, 10, 3] : [layout.entry];
  const current = visited[visited.length - 1];
  return {
    layout, floorName: OSSUARY_FLOORS[floor - 1].name, currentRoomId: current, visited,
    cleared: visited.filter((id) => id !== current && id !== layout.secret.roomId),
    secretRevealed: visited.includes(layout.secret.roomId),
    groundRare: floor === 2 ? [{ roomId: 10, rarity: 'rare' }, { roomId: 9, rarity: 'legendary' }] : [],
  };
}
