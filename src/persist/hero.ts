/**
 * The hero store `hc.hero.<heroId>` (SPEC §8.1, §8.2; HeroDoc version 1; C). A SaveStore (A/B slots, checksum,
 * newer-build protection, cached write path) whose `validate` repairs a stored document field by field
 * (`sanitizeHeroDoc`): numbers clamped, the bag padded or trimmed to BAG_SIZE (overflow moves to `recovered`),
 * items repaired by persist/items.ts (unknown content kept raw), the ledger repaired, unknown slot keys dropped.
 * A document whose heroId does not match its key, or that is not an object, is rejected (the other slot is tried).
 * `defaults()` is null: ProfileService creates heroes, the store never invents one.
 *
 * Debug runs with `?devSave=1` use the `hc.dev.` prefix (SPEC §8.7): `heroKey(id, 'hc.dev.')`.
 */
import type { CurrencyBatch, HeroDoc, LastExpeditionRecord, LootLedger, Rarity } from '../meta/types';
import { BAG_SIZE, HERO_DOC_VERSION, HERO_LEVEL_MAX, RECOVERED_MAX, ROLLED_KEYS_MAX } from '../meta/types';
import type { EquipSlot, ItemInstance } from '../sim/items/types';
import { bool, int, num, obj, sanitizeItem, str } from './items';
import { SaveStore } from './save';
import type { KeyValueStorage } from './storage';

/** Key prefix of the owner's documents (`hc.`) and of debug saves (`hc.dev.`, SPEC §8.7). */
export type ProfilePrefix = 'hc.' | 'hc.dev.';

export const HERO_SAVE_VERSION = HERO_DOC_VERSION;
const EQUIP_KEYS: readonly EquipSlot[] = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'boots', 'belt', 'amulet', 'ring1', 'ring2'];
/** The M2 ability loadout (content/classes/revenant.ts HERO_PRIMARY / HERO_SLOTS; tests/persist-hero pins them equal). */
export const DEFAULT_LOADOUT: Readonly<HeroDoc['loadout']> = Object.freeze({ primary: 'grave_cleave', slots: Object.freeze(['ruinous_leap', 'reaping_gale', 'earthsplitter']) as unknown as (string | null)[] });
/** Anchor time used when a ledger had to be rebuilt (never reached). */
const ANCHOR_NEVER_SEC = 1e9;

export function heroKey(heroId: string, prefix: ProfilePrefix = 'hc.'): string {
  return `${prefix}hero.${heroId}`;
}

const strList = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-max) : []);
const numList = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number' && Number.isFinite(x)) : []);
/** Longest `progress.vigilKills` kept (one entry per Descent; M2 has 5, room left for later builds). */
const VIGIL_KILLS_MAX = 64;
/**
 * `progress.vigilKills` (Inc 3 repair): POSITIONAL — index = Descent − 1 — so a bad entry reads 0 in place instead of being
 * dropped (dropping it would move every later Descent's count down one Descent); whole counts ≥ 0.
 */
const vigilKillList = (v: unknown): number[] => (Array.isArray(v)
  ? v.slice(0, VIGIL_KILLS_MAX).map((n) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0))
  : []);
const counts = <K extends string>(v: unknown): Partial<Record<K, number>> => {
  const o = obj(v) ?? {};
  const out: Partial<Record<K, number>> = {};
  for (const [k, n] of Object.entries(o)) if (typeof n === 'number' && Number.isFinite(n) && n > 0) out[k as K] = Math.floor(n);
  return out;
};

/** A repaired ledger (missing fields defaulted; a missing ledger is rebuilt from the heroId with anchors off). */
export function sanitizeLedger(raw: unknown, heroId: string): LootLedger {
  const o = obj(raw) ?? {};
  const an = obj(o.anchors) ?? {};
  const af = obj(o.anchorFired) ?? {};
  let fallbackSeed = 0;
  for (let i = 0; i < heroId.length; i++) fallbackSeed = (Math.imul(fallbackSeed, 31) + heroId.charCodeAt(i)) >>> 0;
  return {
    seed: int(o.seed, fallbackSeed, 0, 0xffffffff) >>> 0,
    run: int(o.run, 0, 0, 1e12), attempt: int(o.attempt, 0, 0, 1e9),
    rollsSinceLegendary: int(o.rollsSinceLegendary, 0, 0, 1e12), legendaries: int(o.legendaries, 0, 0, 1e9),
    mythics: int(o.mythics, 0, 0, 1e9), pityForced: int(o.pityForced, 0, 0, 1e9),
    rareAnchorAtSec: Math.max(0, num(o.rareAnchorAtSec, ANCHOR_NEVER_SEC)),
    legendaryAnchorAtSec: Math.max(0, num(o.legendaryAnchorAtSec, ANCHOR_NEVER_SEC)),
    anchors: { interestingRare: bool(an.interestingRare, false), firstLegendary: bool(an.firstLegendary, false), essential2h: bool(an.essential2h, false) },
    anchorFired: { rare: bool(af.rare, false), legendary: bool(af.legendary, false) },
    vigilFirstKills: numList(o.vigilFirstKills),
    namedFound: strList(o.namedFound, 1000),
    mythicEligibleSec: Math.max(0, num(o.mythicEligibleSec, 0)),
    rolledKeys: strList(o.rolledKeys, ROLLED_KEYS_MAX),
  };
}

function sanitizeBatches(v: unknown): CurrencyBatch[] {
  if (!Array.isArray(v)) return [];
  const out: CurrencyBatch[] = [];
  for (const b of v) {
    const o = obj(b);
    if (!o) continue;
    const seq = int(o.seq, 0, 0, 1e12);
    if (seq <= 0) continue;
    out.push({ seq, currency: counts(o.currency), glyphs: counts(o.glyphs) });
  }
  return out;
}

const LAST_ENDS: readonly LastExpeditionRecord['end'][] = ['gate', 'victory', 'abandoned', 'rest'];
const RARITY_KEYS: readonly Rarity[] = ['common', 'magic', 'rare', 'legendary', 'set', 'mythic'];

/**
 * HeroDoc.lastExpedition (Inc 2, optional): repaired, or undefined when absent or unusable (the Chapel footer is then
 * hidden; nothing else reads it but the ended-run guard of a leftover RunDoc).
 */
export function sanitizeLastExpedition(raw: unknown): LastExpeditionRecord | undefined {
  const o = obj(raw);
  if (!o || typeof o.run !== 'number' || !Number.isFinite(o.run)) return undefined;
  const end = LAST_ENDS.includes(o.end as LastExpeditionRecord['end']) ? (o.end as LastExpeditionRecord['end']) : 'abandoned';
  const ir = obj(o.itemsByRarity) ?? {};
  const itemsByRarity: Partial<Record<Rarity, number>> = {};
  for (const r of RARITY_KEYS) { const n = int(ir[r], 0, 0, 1e9); if (n > 0) itemsByRarity[r] = n; }
  const bf = obj(o.bestFind);
  const bestName = bf ? str(bf.name) : null;
  const bestRarity = bf && RARITY_KEYS.includes(bf.rarity as Rarity) ? (bf.rarity as Rarity) : null;
  return {
    run: int(o.run, 0, 0, 1e12), descent: int(o.descent, 1, 1, 5), floorReached: int(o.floorReached, 1, 1, 9),
    roomsCleared: int(o.roomsCleared, 0, 0, 1e9), timeSec: Math.max(0, num(o.timeSec, 0)), deaths: int(o.deaths, 0, 0, 1e9),
    itemsByRarity,
    bestFind: bestName && bestRarity ? { name: bestName, rarity: bestRarity } : null,
    end, endedAt: Math.max(0, num(o.endedAt, 0)),
  };
}

/** Repaired HeroDoc, or null when it cannot be one (see module doc). `dropped` counts unidentifiable items. */
export function sanitizeHeroDoc(raw: unknown, expectHeroId?: string, dropped?: { items: number }): HeroDoc | null {
  const o = obj(raw);
  if (!o) return null;
  const heroId = str(o.heroId);
  if (!heroId || (expectHeroId !== undefined && heroId !== expectHeroId)) return null;
  let lost = 0;
  const item = (v: unknown): ItemInstance | null => {
    if (v === null || v === undefined) return null;
    const it = sanitizeItem(v);
    if (!it) lost++;
    return it;
  };
  const eqRaw = obj(o.equipped) ?? {};
  const equipped: Partial<Record<EquipSlot, ItemInstance>> = {};
  for (const s of EQUIP_KEYS) { const it = item(eqRaw[s]); if (it) equipped[s] = it; }
  const bagRaw = Array.isArray(o.bag) ? o.bag : [];
  const bag: (ItemInstance | null)[] = new Array<ItemInstance | null>(BAG_SIZE).fill(null);
  const overflow: ItemInstance[] = [];
  bagRaw.forEach((c, i) => { const it = item(c); if (!it) return; if (i < BAG_SIZE) bag[i] = it; else overflow.push(it); });
  const recRaw = Array.isArray(o.recovered) ? o.recovered : [];
  const recovered = [...recRaw.map(item).filter((x): x is ItemInstance => !!x), ...overflow].slice(0, RECOVERED_MAX);
  const lo = obj(o.loadout);
  const slotsRaw = lo && Array.isArray(lo.slots) ? lo.slots : null;
  const loadout = lo && str(lo.primary) && slotsRaw
    ? { primary: lo.primary as string, slots: slotsRaw.map((x) => (typeof x === 'string' ? x : null)) }
    : { primary: DEFAULT_LOADOUT.primary, slots: [...DEFAULT_LOADOUT.slots] };
  const pr = obj(o.progress) ?? {};
  const fi = obj(o.firsts) ?? {};
  const firsts: HeroDoc['firsts'] = {};
  for (const k of ['magic', 'rare', 'interestingRare', 'legendary'] as const) {
    const f = obj(fi[k]);
    if (f) firsts[k] = { sec: Math.max(0, num(f.sec, 0)), mode: f.mode === 'ossuary' ? 'ossuary' : 'courtyard' };
  }
  const level = int(o.level, 1, 1, HERO_LEVEL_MAX);
  const doc: HeroDoc = {
    heroId, classId: 'revenant', createdAt: Math.max(0, num(o.createdAt, 0)),
    level, xp: level >= HERO_LEVEL_MAX ? 0 : Math.max(0, num(o.xp, 0)), playSec: Math.max(0, num(o.playSec, 0)),
    equipped, bag, recovered, loadout,
    ledger: sanitizeLedger(o.ledger, heroId),
    progress: {
      descentsUnlocked: int(pr.descentsUnlocked, 1, 1, 5), vigilKills: vigilKillList(pr.vigilKills),
      floorsCleared: int(pr.floorsCleared, 0, 0, 1e9), runs: int(pr.runs, 0, 0, 1e9), deaths: int(pr.deaths, 0, 0, 1e9),
    },
    firsts,
    unbanked: sanitizeBatches(o.unbanked),
  };
  const kill = obj(o.lastVigilKill);
  const boss = obj(kill?.journal);
  if (kill && boss && Number.isSafeInteger(kill.run) && Number.isInteger(kill.descent)
    && typeof kill.run === 'number' && kill.run >= 0 && kill.run <= doc.ledger.run
    && typeof kill.descent === 'number' && kill.descent >= 1 && kill.descent <= 5
    && Number.isSafeInteger(boss.kills) && typeof boss.kills === 'number' && boss.kills > 0) {
    doc.lastVigilKill = {
      run: kill.run, descent: kill.descent, firstOnDescent: kill.firstOnDescent === true, firstEver: kill.firstEver === true,
      journal: { kills: boss.kills, firstAtSec: Math.max(0, num(boss.firstAtSec, 0)), bestSec: Math.max(0, num(boss.bestSec, 0)) },
    };
  }
  const last = sanitizeLastExpedition(o.lastExpedition);
  if (last) doc.lastExpedition = last;
  if (dropped) dropped.items += lost;
  return doc;
}

/** `SaveStore` of one hero. `defaults()` is null (no hero stored). */
export function createHeroStore(heroId: string, opts: { storage?: KeyValueStorage; prefix?: ProfilePrefix } = {}): SaveStore<HeroDoc | null> {
  return new SaveStore<HeroDoc | null>({
    key: heroKey(heroId, opts.prefix),
    version: HERO_SAVE_VERSION,
    defaults: () => null,
    validate: (data) => sanitizeHeroDoc(data, heroId),
    legacyKey: null,
    storage: opts.storage,
    // Two app instances (tabs) on one storage: the stale one is refused instead of overwriting (save.ts).
    refuseExternalWrites: true,
  });
}
