/**
 * The account store `hc.account` (SPEC §8.1, §8.2; AccountDoc version 1; C). A SaveStore whose `validate`
 * repairs the stored document field by field (`sanitizeAccountDoc`): hero list, active hero, wallet and glyph
 * counts (whole, ≥ 0), Forge stream state, journal maps, the `removedUids` ring (≤ 64), stash tabs, records and
 * the banking marks. `defaults()` is null: ProfileService creates the account (meta/profile.ts newAccountDoc).
 * Debug saves (`?devSave=1`) use `hc.dev.account` (SPEC §8.7).
 */
import type { AccountDoc } from '../meta/types';
import { ACCOUNT_DOC_VERSION, REMOVED_UIDS_MAX } from '../meta/types';
import type { ProfilePrefix } from './hero';
import { int, num, obj, str } from './items';
import { SaveStore } from './save';
import type { KeyValueStorage } from './storage';

export const ACCOUNT_SAVE_VERSION = ACCOUNT_DOC_VERSION;

export function accountKey(prefix: ProfilePrefix = 'hc.'): string {
  return `${prefix}account`;
}

const CLASSES = ['revenant', 'arcanist', 'nightstalker', 'gravebinder'] as const;

const countMap = (v: unknown): Record<string, number> => {
  const o = obj(v) ?? {};
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(o)) if (typeof n === 'number' && Number.isFinite(n) && n > 0) out[k] = Math.floor(n);
  return out;
};
const oneMap = (v: unknown): Record<string, 1> => {
  const o = obj(v) ?? {};
  const out: Record<string, 1> = {};
  for (const k of Object.keys(o)) out[k] = 1;
  return out;
};

/** Repaired AccountDoc, or null when the value is not an object. */
export function sanitizeAccountDoc(raw: unknown): AccountDoc | null {
  const o = obj(raw);
  if (!o) return null;
  const heroes: AccountDoc['heroes'] = [];
  const seen = new Set<string>();
  for (const h of Array.isArray(o.heroes) ? o.heroes : []) {
    const ho = obj(h);
    const id = ho ? str(ho.id) : null;
    if (!ho || !id || seen.has(id)) continue;
    seen.add(id);
    heroes.push({ id, classId: CLASSES.includes(ho.classId as typeof CLASSES[number]) ? (ho.classId as AccountDoc['heroes'][number]['classId']) : 'revenant', level: int(ho.level, 1, 1, 100) });
  }
  const active = str(o.activeHero);
  const w = obj(o.wallet) ?? {};
  const j = obj(o.journal) ?? {};
  const verses: AccountDoc['journal']['verses'] = {};
  for (const [k, v] of Object.entries(obj(j.verses) ?? {})) if (v === 'tablet' || v === 'experiment') verses[k] = v;
  const bosses: AccountDoc['journal']['bosses'] = {};
  for (const [k, v] of Object.entries(obj(j.bosses) ?? {})) {
    const b = obj(v);
    if (b) bosses[k] = { kills: int(b.kills, 0, 0, 1e9), firstAtSec: Math.max(0, num(b.firstAtSec, 0)), bestSec: Math.max(0, num(b.bestSec, 0)) };
  }
  const affixBest: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(j.affixBest) ?? {})) if (typeof v === 'number' && Number.isFinite(v)) affixBest[k] = v;
  const rec = obj(o.records) ?? {};
  const fastest = rec.fastestExpeditionSec;
  return {
    heroes,
    activeHero: active && seen.has(active) ? active : (heroes[0]?.id ?? null),
    wallet: { ash: int(w.ash, 0, 0, 1e12), embers: int(w.embers, 0, 0, 1e12), tears: int(w.tears, 0, 0, 1e12) },
    glyphs: countMap(o.glyphs),
    forgeRng: int(o.forgeRng, 0x2f6b9d31, 0, 0xffffffff) >>> 0,
    journal: {
      bases: oneMap(j.bases), affixBest, glyphs: oneMap(j.glyphs), verses,
      named: countMap(j.named), bestiary: countMap(j.bestiary), bosses,
    },
    removedUids: (Array.isArray(o.removedUids) ? o.removedUids.filter((u): u is string => typeof u === 'string' && u.length > 0) : []).slice(-REMOVED_UIDS_MAX),
    stashTabs: int(o.stashTabs, 6, 1, 7),
    records: {
      courtyardRuns: int(rec.courtyardRuns, 0, 0, 1e9), expeditions: int(rec.expeditions, 0, 0, 1e9),
      fastestExpeditionSec: typeof fastest === 'number' && Number.isFinite(fastest) && fastest > 0 ? fastest : null,
      deepestDescent: int(rec.deepestDescent, 0, 0, 5),
    },
    banked: countMap(o.banked),
  };
}

export function createAccountStore(opts: { storage?: KeyValueStorage; prefix?: ProfilePrefix } = {}): SaveStore<AccountDoc | null> {
  return new SaveStore<AccountDoc | null>({
    key: accountKey(opts.prefix),
    version: ACCOUNT_SAVE_VERSION,
    defaults: () => null,
    validate: sanitizeAccountDoc,
    legacyKey: null,
    storage: opts.storage,
    // Two app instances (tabs) on one storage: the stale one is refused instead of overwriting (save.ts).
    refuseExternalWrites: true,
  });
}
