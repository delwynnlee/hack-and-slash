/**
 * FROZEN copy of the Inc 1 build's HeroDoc validator (`sanitizeHeroDoc` / `sanitizeLedger` of src/persist/hero.ts at the
 * m2-inc2-contracts tag, commit a52e741; last changed in 712ec63). Owner: stream C. Do not edit: it stands for an Inc 1
 * build (rolled back, or a cached service worker) reading a hero slot this build wrote, the way
 * tests/fixtures/saves/m1/settingsSchema.m1.json stands for the M1 settings schema. tests/persist-run.test.ts uses it to
 * prove the lead's ruling: an optional HeroDoc field (Inc 2's `lastExpedition`) keeps HeroDoc at version 1 only because
 * the Inc 1 validator tolerates it. The shared field / item helpers (src/persist/items.ts) are imported: they are the same
 * functions in both builds (C owns them; a change there must keep accepting what Inc 1 accepted).
 */
import type { CurrencyBatch, HeroDoc, LootLedger } from '../../../../src/meta/types';
import { BAG_SIZE, HERO_LEVEL_MAX, RECOVERED_MAX, ROLLED_KEYS_MAX } from '../../../../src/meta/types';
import { bool, int, num, obj, sanitizeItem, str } from '../../../../src/persist/items';
import type { EquipSlot, ItemInstance } from '../../../../src/sim/items/types';

const EQUIP_KEYS: readonly EquipSlot[] = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'boots', 'belt', 'amulet', 'ring1', 'ring2'];
const DEFAULT_LOADOUT: Readonly<HeroDoc['loadout']> = Object.freeze({ primary: 'grave_cleave', slots: Object.freeze(['ruinous_leap', 'reaping_gale', 'earthsplitter']) as unknown as (string | null)[] });
const ANCHOR_NEVER_SEC = 1e9;

const strList = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-max) : []);
const numList = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number' && Number.isFinite(x)) : []);
const counts = <K extends string>(v: unknown): Partial<Record<K, number>> => {
  const o = obj(v) ?? {};
  const out: Partial<Record<K, number>> = {};
  for (const [k, n] of Object.entries(o)) if (typeof n === 'number' && Number.isFinite(n) && n > 0) out[k as K] = Math.floor(n);
  return out;
};

function sanitizeLedger(raw: unknown, heroId: string): LootLedger {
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

/** The Inc 1 `sanitizeHeroDoc`, verbatim. */
export function sanitizeHeroDocInc1(raw: unknown, expectHeroId?: string, dropped?: { items: number }): HeroDoc | null {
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
      descentsUnlocked: int(pr.descentsUnlocked, 1, 1, 5), vigilKills: numList(pr.vigilKills).map((n) => Math.max(0, Math.floor(n))),
      floorsCleared: int(pr.floorsCleared, 0, 0, 1e9), runs: int(pr.runs, 0, 0, 1e9), deaths: int(pr.deaths, 0, 0, 1e9),
    },
    firsts,
    unbanked: sanitizeBatches(o.unbanked),
  };
  if (dropped) dropped.items += lost;
  return doc;
}
