/**
 * Content ↔ design-doc parity (SPEC §12.2; ROADMAP quality gate 4 "GAME_BALANCE.md numbers match code"). Owner:
 * stream A. M2_PLAN moves the full gate to Inc 2; Inc 1 checks the two tables its data was authored from:
 *
 *  - ITEM_DESIGN §3 (46 bases): row numbers, the tier-I display name (the doc writes shared suffixes once:
 *    "Rusted / Gravesteel / Oathbound Greatsword"), category, slot, weight class, grain, weapon factor / spread /
 *    attack speed, shield block and armour, A1, sockets I/II/III, and the magnitudes of every implicit and drawback
 *    (as sets of |values| over the three tiers; the documented interpretations of src/content/items/bases.ts's
 *    header are the listed exceptions);
 *  - ITEM_DESIGN §4.2 (the 62 M2 families 1–31 and 39–69): name, prefix / suffix, slot codes, weight, group, every
 *    tier range T5…T1 (magnitudes: families that lower a stat store negative ranges), the slot multipliers the
 *    Stat column names, and Fleet's amulet weight.
 *
 *
 * Inc 2 (ruling R16, SPEC §12.2 scope): ITEM_DESIGN §3 formulas, §4.1 tier rules, §4.3 stat additions, §5 currencies and
 * salvage yields, §6 Enhance costs and Marks; GAME_BALANCE §7 (XP curve and table, monster XP, base XP weights, area
 * scaling, Descent and courtyard areas, level growth) and §8.1–§8.3 (the M2 source table, cascade bases, caps,
 * multipliers, gates, the area-40 per-item table, Treasure Find constants and table). The M2 overrides of the original
 * tables are listed in `M2_OVERRIDES` with their doc sections and asserted as overrides. ITEM_DESIGN §6 socket removal /
 * Seal and §7 (glyphs, Verses) stay todo until Inc 4, §8 (named items) until Inc 3.
 *
 * Inc 3 (A-lead): §8 named items — the SPEC §3.7 table (tier-I family, tag, M2 minArea by its formula, anchor) and every
 * ITEM_DESIGN §8.1–8.2 entry (base row, tag, lore, rolled ranges) against src/content/items/named.ts.
 */
import { describe, expect, it } from 'vitest';
import { HERO_LEVEL_CAP, LEVEL_GROWTH, XP_CURVE, cumulativeXp } from '../src/content/classes/revenant';
import { ossuaryArea } from '../src/content/dungeons/ossuary/descents';
import { ENEMIES } from '../src/content/enemies';
import { AFFIXES } from '../src/content/items/affixes';
import { BASES } from '../src/content/items/bases';
import { NAMED } from '../src/content/items/named';
import {
  AFFIX_TIER_UNLOCK, ARMOUR_LEVEL_STEP, BASE_TIER_BANDS, ENHANCE_COSTS, ENHANCE_MAX, ENHANCE_STEP, MARKS, WEAPON_BASE_DAMAGE,
  WEAPON_LEVEL_EXP, WEAPON_LEVEL_STEP,
} from '../src/content/items/rules';
import {
  CASCADE_BASE, CASCADE_CAP, CASCADE_CAP_MAGIC, DISCOVERY_WEIGHT, LEGENDARY_AREAS, LEGENDARY_MIN_AREA, LEGENDARY_MIN_PLAY_SEC,
  MYTHIC_MIN_AREA, RARE_MIN_AREA, RARE_MIN_AREA_BY_AREA, SET_ENABLED, TF_K, URN_MAGIC_RUNS, VIGIL_BONUS_FLOOR, VIGIL_BONUS_FLOOR_D1, VIGIL_FIRST_KILL_TEARS,
} from '../src/content/loot/rules';
import { SOURCES } from '../src/content/loot/sources';
import { ossuaryVigilKey } from '../src/sim/dungeon/keys';
import { rollDrops } from '../src/sim/loot/drops';
import { createLedger } from '../src/sim/loot/ledger';
import type { Drop, LootRollCtx } from '../src/sim/loot/types';
import { SALVAGE } from '../src/meta/inventory';
import { courtyardArea } from '../src/sim/dungeon/courtyard';
import { AREA_TUNING, ELITE_XP_MULT } from '../src/sim/enemies/elites';
import { xpToNext } from '../src/sim/hero/xp';
import { starterWeapon } from '../src/sim/items/roll';
import { itemStatLines } from '../src/sim/items/stats';
import type { BaseDef, SlotCode } from '../src/sim/items/types';
import { tfEff } from '../src/sim/loot/cascade';
import { killXp } from '../src/sim/loot/hero';
import { Stats } from '../src/sim/stats';
import { STAT_IDS } from '../src/sim/types';
import { REPO_ROOT, fs, path } from './helpers/node';

const DOC = fs.readFileSync(path.join(REPO_ROOT, 'ITEM_DESIGN.md'), 'utf8');

/** The markdown table rows (cells trimmed) between two headings, keyed by the header cells of each table. */
function tables(from: string, to: string): Record<string, string>[] {
  const a = DOC.indexOf(from), b = DOC.indexOf(to, a + 1);
  expect(a, from).toBeGreaterThanOrEqual(0);
  const lines = DOC.slice(a, b < 0 ? undefined : b).split('\n');
  const rows: Record<string, string>[] = [];
  let header: string[] | null = null;
  for (const line of lines) {
    if (!line.startsWith('|')) { header = null; continue; }
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (!header) { header = cells; continue; }
    if (cells.every((c) => /^-+$/.test(c))) continue;
    const row: Record<string, string> = {};
    header.forEach((h, i) => { row[h] = cells[i] ?? ''; });
    rows.push(row);
  }
  return rows;
}

/** Every number in a text (− and – read as minus only when they lead a number). */
function numbers(text: string): number[] {
  const out: number[] = [];
  const re = /([+−-]?)(\d*\.?\d+)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) out.push(Math.abs(Number(m[2])));
  return out;
}
const uniq = (xs: number[]): number[] => [...new Set(xs.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);

// ───────────────────────────── Bases ─────────────────────────────

const BASE_ROWS = tables('## 3. Base catalogue', '## 4. Affix families').filter((r) => /^\d+$/.test(r['#'] ?? ''));
const baseByDoc = new Map<number, BaseDef>(BASES.map((b) => [b.doc, b]));

const CAT: Record<string, string> = { '2H': 'w2', '1H': 'w1', '2H ranged': 'w2ranged', '2H caster': 'w2caster', '1H caster': 'w1caster', shield: 'shield', focus: 'focus' };
const WT: Record<string, string> = { H: 'heavy', M: 'medium', L: 'light', C: 'caster' };

/** Implicit / drawback texts the code does not turn into stat lines (bases.ts header "Interpretations"). */
const NOT_A_LINE = [/AS ×\s*\d*\.?\d+/g, /no block/g, /low block/g, /no armour/g, /armour low/g, /no stat implicit/g, /\(reference\)/g, /always 1 socket/g];
/** #14 "MS −15 % while attacking" is the haft feel (moveMult 0.30, Inc 2), not a stat line. */
const FEEL_ONLY: Record<number, string> = { 14: 'drawback' };

function docMagnitudes(text: string): number[] {
  let t = text.replace(/\(ignores[^)]*\)/g, '').replace(/\(reach\)/g, '');
  for (const re of NOT_A_LINE) t = t.replace(re, '');
  if (/^\s*—\s*$/.test(t)) return [];
  return uniq(numbers(t));
}
const codeMagnitudes = (lines: BaseDef['implicit']): number[] => uniq(lines.flatMap((l) => l.values.map(Math.abs)));

/** Tier-I name of a doc family cell: "Rusted / Gravesteel / Oathbound Greatsword" → candidates for tier I. */
function tierOneCandidates(cell: string): string[] {
  const parts = cell.split('/').map((s) => s.trim());
  const first = parts[0];
  const out = [first];
  for (const p of parts.slice(1)) {
    const w = p.split(' ');
    for (let k = 1; k < w.length; k++) out.push(`${first} ${w.slice(-k).join(' ')}`);
  }
  return out;
}

describe('ITEM_DESIGN §3 bases ↔ src/content/items/bases.ts', () => {
  it('46 rows, one base per row', () => {
    expect(BASE_ROWS.map((r) => Number(r['#']))).toEqual(Array.from({ length: 46 }, (_, i) => i + 1));
    expect([...baseByDoc.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: 46 }, (_, i) => i + 1));
  });

  it.each(BASE_ROWS.map((r) => [Number(r['#']), r] as const))('#%i', (doc, r) => {
    const b = baseByDoc.get(doc)!;
    // Name (tier I; SPEC §3.10 renames are already written back into the doc).
    expect(tierOneCandidates(r['Family (I / II / III)'])).toContain(b.names[0]);
    expect(r.Grain).toBe(b.grain);
    if (r['Cat.'] !== undefined) expect(CAT[r['Cat.']]).toBe(b.category);
    if (r.Slot !== undefined) expect(r.Slot).toBe(b.slot);
    if (r.Wt !== undefined) expect(WT[r.Wt]).toBe(b.weightClass);
    expect(r.Sockets.split('/').map(Number)).toEqual([...b.maxSockets]);
    if (r.A1 !== undefined) expect(Number(r.A1)).toBe(b.armor);
    const base = r.Base;
    if (base !== undefined && base.startsWith('f ')) {
      const m = /f ([\d.]+), s ([\d.]+), AS ([\d.]+)/.exec(base)!;
      expect(b.weapon).toBeDefined();
      expect([Number(m[1]), Number(m[2]), Number(m[3])]).toEqual([b.weapon!.factor, b.weapon!.spread, b.weapon!.attackSpeed]);
    } else if (base !== undefined && base.startsWith('block')) {
      const m = /block (\d+) % \/ (\d+) %, armour (\d+)/.exec(base)!;
      expect(b.block).toEqual({ chance: Number(m[1]) / 100, reduction: Number(m[2]) / 100 });
      expect(b.armor).toBe(Number(m[3]));
    } else if (base !== undefined) {
      expect(base).toBe('—');
      expect(b.block).toBeUndefined();
      expect(b.armor).toBeUndefined();
    }
    expect(codeMagnitudes(b.implicit), 'implicit').toEqual(docMagnitudes(r['Implicit (+)']));
    if (FEEL_ONLY[doc] === 'drawback') expect(b.drawback).toEqual([]);
    else expect(codeMagnitudes(b.drawback), 'drawback').toEqual(docMagnitudes(r['Drawback (−)']));
  });

  it('class lean (ITEM_DESIGN §3 "Class lean"): Revenant 1–4, 20, 21, 25, 29', () => {
    const rev = BASES.filter((b) => b.classLean.includes('revenant')).map((b) => b.doc).sort((x, y) => x - y);
    expect(rev).toEqual([1, 2, 3, 4, 20, 21, 25, 29]);
    const lean = (c: string): number[] => BASES.filter((b) => b.classLean.includes(c as never)).map((b) => b.doc).sort((x, y) => x - y);
    expect(lean('arcanist')).toEqual([16, 17, 18, 22, 28, 32]);
    expect(lean('nightstalker')).toEqual([6, 11, 13, 14, 15, 23, 27, 31]);
    expect(lean('gravebinder')).toEqual([5, 12, 24, 33]);
  });
});

// ───────────────────────────── Affixes ─────────────────────────────

const AFFIX_ROWS = tables('### 4.2 Table', '### 4.3').filter((r) => /^\d+$/.test(r['#'] ?? ''));
const M2_DOCS = [...Array.from({ length: 31 }, (_, i) => i + 1), ...Array.from({ length: 31 }, (_, i) => i + 39)];

/** "6–10 · 11–17 · …" → [[6,10], …] in T5 → T1 order; "1" → [1,1]; "—" → null; "+1 at all tiers" → five [1,1]. */
function docTiers(cell: string): ([number, number] | null)[] {
  if (/at all tiers/.test(cell)) { const v = numbers(cell)[0]; return [0, 1, 2, 3, 4].map(() => [v, v]); }
  return cell.split('·').map((t) => {
    const s = t.replace(/%/g, '').replace(/\+/g, '').trim();
    if (s === '—') return null;
    const n = numbers(s.replace(/–/g, ' '));
    return n.length === 1 ? [n[0], n[0]] : [n[0], n[1]];
  });
}

describe('ITEM_DESIGN §4.2 affix families ↔ src/content/items/affixes.ts', () => {
  it('74 rows; the 62 M2 families (1–31, 39–69) are authored, 32–38 and 70–74 are not', () => {
    expect(AFFIX_ROWS.length).toBe(74);
    expect(AFFIXES.map((f) => f.doc).sort((a, b) => a - b)).toEqual(M2_DOCS);
  });

  it.each(AFFIX_ROWS.filter((r) => M2_DOCS.includes(Number(r['#']))).map((r) => [Number(r['#']), r] as const))('#%i', (doc, r) => {
    const f = AFFIXES.find((x) => x.doc === doc)!;
    expect(f.name).toBe(r.Family);
    expect(f.kind).toBe(r['P/S'] === 'P' ? 'prefix' : 'suffix');
    expect([...f.slots].sort()).toEqual(r.Slots.split(/\s+/).map((s) => s.replace(/[cr]$/, '')).sort() as SlotCode[]);
    expect(f.weight).toBe(Number(r.Wt));
    expect(f.group).toBe(r.Group === '—' ? null : r.Group);
    // Tiers T5 → T1 (magnitudes).
    const want = docTiers(r['T5 · T4 · T3 · T2 · T1']);
    expect(want.length).toBe(5);
    want.forEach((range, i) => {
      const tier = (5 - i) as 1 | 2 | 3 | 4 | 5;
      const t = f.tiers.find((x) => x.tier === tier);
      if (range === null) { expect(t, `T${tier}`).toBeUndefined(); return; }
      expect(t, `T${tier}`).toBeDefined();
      const got = [Math.abs(t!.min), Math.abs(t!.max)].sort((a, b) => a - b);
      expect(got, `T${tier}`).toEqual(range);
    });
    // Slot multipliers named in the Stat column ("W2 × 1.6", "Ch/Sh × 1.4", "Ch × 1.5").
    const mult = /([A-Za-z0-9/]+) × ([\d.]+)/.exec(r.Stat);
    if (mult && !/weight/.test(r.Stat)) {
      for (const code of mult[1].split('/')) expect(f.slotMult?.[code as SlotCode], `${code} mult`).toBe(Number(mult[2]));
    }
    // "(Am at weight 100)".
    const sw = /\((\w+) at weight (\d+)\)/.exec(r.Stat);
    if (sw) expect(f.slotWeight?.[sw[1] as SlotCode]).toBe(Number(sw[2]));
  });
});

// ───────────────────────────── Inc 2 scope (ruling R16, SPEC §12.2) ─────────────────────────────
// ITEM_DESIGN §3 formulas, §4.1 tier rules, §4.3 stat additions, §5 currencies and salvage, §6 Enhance and Marks;
// GAME_BALANCE §7 (XP, area scaling) and §8.1–§8.3 (sources, cascade, Treasure Find). Every M2 override is listed in
// M2_OVERRIDES with its doc section, and asserted as the override (never silently skipped).

const BAL = fs.readFileSync(path.join(REPO_ROOT, 'GAME_BALANCE.md'), 'utf8');

/** The text between two headings of a doc. */
function section(doc: string, from: string, to: string): string {
  const a = doc.indexOf(from);
  expect(a, from).toBeGreaterThanOrEqual(0);
  const b = doc.indexOf(to, a + from.length);
  return doc.slice(a, b < 0 ? undefined : b);
}

/** Markdown table rows of a text block: { header cells → cell }. */
function tableRows(block: string): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  let header: string[] | null = null;
  for (const line of block.split('\n')) {
    if (!line.startsWith('|')) { header = null; continue; }
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (!header) { header = cells; continue; }
    if (cells.every((c) => /^-+$/.test(c))) continue;
    const row: Record<string, string> = {};
    header.forEach((h, i) => { row[h] = cells[i] ?? ''; });
    rows.push(row);
  }
  return rows;
}

/** Numbers of a cell, signs kept (− / – / - before a digit is a minus), thousands separators dropped. */
function signedNumbers(text: string): number[] {
  const out: number[] = [];
  const re = /([−-]?)(\d[\d,]*\.?\d*)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) out.push((m[1] ? -1 : 1) * Number(m[2].replace(/,/g, '')));
  return out;
}

/**
 * M2 overrides of the design docs, each with the section it overrides and the M2 value the code carries (SPEC §12.2:
 * "each M2 override is listed explicitly with its doc section").
 */
/** A Vigil roll context (Descent d's Vigil area, SPEC §5.5) for the Tears check. */
const VIGIL_CTX = (descent: number): LootRollCtx => ({
  areaId: 'ossuary', areaLevel: 4 + 3 * descent, descent, floor: 3, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false,
  playSec: 3600, heroLevel: 10, tf: 0, loadout: { weaponHands: 2, offhand: null, slotsEmpty: [], slotsCommon: [] },
});

const M2_OVERRIDES = {
  secretReliquary: { doc: 'GAME_BALANCE §8.1 (secret chest: 3 rolls, floor Rare)', m2: { fixed: 2, floor: 'magic' } },
  bossMult: { doc: 'GAME_BALANCE §8.2 Boss × 1 / 8 / 16 / 12 / 20', m2: { magic: 1, rare: 2.5, legendary: 8, mythic: 10, legendaryDescent1: 3 } },
  mythicArea: { doc: 'GAME_BALANCE §8.2 Mythic (area ≥ 35)', m2: 16 },
  bossFirstKill: { doc: 'GAME_BALANCE §8.1 boss first kill: +1 Rare-or-better', m2: 'Descent I Magic-or-better, II–V Rare-or-better' },
  tears: { doc: 'ITEM_DESIGN §5 Bosses (first kill 2)', m2: '2 on the first Vigil kill only' },
} as const;

describe('ITEM_DESIGN §3 formulas and §4.1 tier rules ↔ content/items/rules.ts', () => {
  const formulas = section(DOC, '### Formulas', '### Weapons');

  it('weapon average 12 × factor × (1 + 0.1 (i − 1))^1.15, armour A1 × (1 + 0.12 (i − 1)), bands I/II/III, Lv 1 / 20 / 40', () => {
    const w = /`(\d+) × factor × \(1 \+ ([\d.]+) \(i − 1\)\)\^([\d.]+)`/.exec(formulas)!;
    expect([Number(w[1]), Number(w[2]), Number(w[3])]).toEqual([WEAPON_BASE_DAMAGE, WEAPON_LEVEL_STEP, WEAPON_LEVEL_EXP]);
    expect(Number(/`A1 × \(1 \+ ([\d.]+) \(i − 1\)\)`/.exec(formulas)![1])).toBe(ARMOUR_LEVEL_STEP);
    const bands = /I = (\d+)–(\d+), II = (\d+)–(\d+), III = (\d+)–(\d+)/.exec(formulas)!.slice(1).map(Number);
    expect(bands).toEqual(BASE_TIER_BANDS.flat());
    const req = /Lv (\d+) \/ (\d+) \/ (\d+)/.exec(formulas)!.slice(1).map(Number);
    for (const b of BASES) expect([...b.reqLevel], b.id).toEqual(req);
    // "Rusted Greatsword (factor 1.00, spread 0.25) at i = 1 is **9–15**".
    const ref = /at i = 1 is \*\*(\d+)–(\d+)\*\*/.exec(formulas)!;
    const gs = itemStatLines({ ...starterWeapon('docparity00001'), affixes: [] }).weapon!;
    expect([gs.min, gs.max]).toEqual([Number(ref[1]), Number(ref[2])]);
  });

  it('tiers unlock at item level T5 1 · T4 12 · T3 24 · T2 36 · T1 48; the exclusive groups are the six named', () => {
    const tier = section(DOC, '### 4.1 Tier rules', '### 4.2 Table');
    const m = /T5 (\d+) · T4 (\d+) · T3 (\d+) · T2 (\d+) · T1 (\d+)/.exec(tier)!.slice(1).map(Number);
    expect(m).toEqual([AFFIX_TIER_UNLOCK[5], AFFIX_TIER_UNLOCK[4], AFFIX_TIER_UNLOCK[3], AFFIX_TIER_UNLOCK[2], AFFIX_TIER_UNLOCK[1]]);
    const groups = [...tier.matchAll(/`([A-Z]+)`:/g)].map((g) => g[1]).sort();
    expect(groups).toEqual(['ADDED', 'CLASS', 'MOBILITY', 'STATUS', 'SUSTAIN', 'TF']);
    // STATUS (families 33–37) is not in M2 (32–38 are not authored): the M2 groups are the other five.
    const m2 = [...new Set(AFFIXES.map((f) => f.group).filter((g): g is NonNullable<typeof g> => g !== null))].sort();
    expect(m2).toEqual(groups.filter((g) => g !== 'STATUS'));
    expect(AFFIX_ROWS.filter((r) => r.Group === 'STATUS').map((r) => Number(r['#']))).toEqual([33, 34, 35, 36, 37]);
    for (const f of AFFIXES) for (const t of f.tiers) expect(t.minIlvl, `${f.id} T${t.tier}`).toBe(AFFIX_TIER_UNLOCK[t.tier]);
  });

  it('§4.3: the M2 stat additions are the appended STAT_IDS, with the documented caps', () => {
    const add = section(DOC, '### 4.3 Stat additions', '## 5. Currencies');
    const list = /`(addedFire[^`]+)`/.exec(add)![1].split(',').map((s) => s.trim());
    expect(STAT_IDS.slice(STAT_IDS.length - list.length)).toEqual(list);
    const cap = Number(/`resourceCostReduction` ≤ ([\d.]+)/.exec(add)![1]);
    const [lo, hi] = /`potionCharges` (\d+)–(\d+)/.exec(add)!.slice(1).map(Number);
    const s = new Stats({ resourceCostReduction: 5, potionCharges: 9 });
    expect([s.get('resourceCostReduction'), s.get('potionCharges')]).toEqual([cap, hi]);
    expect(new Stats({ potionCharges: -4 }).get('potionCharges')).toBe(lo);
  });
});

describe('ITEM_DESIGN §5 currencies ↔ salvage yields (meta/inventory.ts SALVAGE) and the source table', () => {
  const rows = tableRows(section(DOC, '## 5. Currencies', '## 6. Crafting'));
  const row = (name: string): Record<string, string> => rows.find((r) => r.Currency.includes(name))!;

  it('Grave Ash: salvage Common 2–4, Magic 5–8, Rare 8–12, Legendary/Set 25, Mythic 40; 25 % of kills', () => {
    const src = row('Grave Ash').Source;
    const rng = (k: string): number[] => new RegExp(`${k} (\\d+)(?:–(\\d+))?`).exec(src)!.slice(1).filter((x) => x !== undefined).map(Number);
    expect(rng('Common')).toEqual(SALVAGE.common.ash);
    expect(rng('Magic')).toEqual(SALVAGE.magic.ash);
    expect(rng('Rare')).toEqual(SALVAGE.rare.ash);
    expect(rng('Legendary/Set')).toEqual([SALVAGE.legendary.ash[0]]);
    expect(SALVAGE.set).toEqual(SALVAGE.legendary);
    expect(rng('Mythic')).toEqual([SALVAGE.mythic.ash[0]]);
    expect(Number(/(\d+) % of kills/.exec(src)![1]) / 100).toBe(SOURCES.kill.currency.find((c) => c.id === 'ash')!.chance);
  });

  it('Oath Embers: Rare 1 (50 % chance of 2), Legendary/Set 4; Elites 10 %', () => {
    const src = row('Oath Embers').Source;
    const rare = /Rare \((\d+), (\d+) % chance of (\d+)\)/.exec(src)!.slice(1).map(Number);
    expect([rare[0], rare[1] / 100, rare[2]]).toEqual([SALVAGE.rare.embers, SALVAGE.rare.embersTwoChance, SALVAGE.rare.embers + 1]);
    expect(Number(/Legendary\/Set \((\d+)\)/.exec(src)![1])).toBe(SALVAGE.legendary.embers);
    expect(Number(/Elites (\d+) %/.exec(src)![1]) / 100).toBe(SOURCES.elite.currency.find((c) => c.id === 'embers')!.chance);
  });

  it('Martyr\'s Tears: Legendary/Set 1, Mythic 5; boss first kill 2 (M2: the first Vigil kill only)', () => {
    const src = row("Martyr's Tears").Source;
    expect(Number(/Legendary\/Set \((\d+)\)/.exec(src)![1])).toBe(SALVAGE.legendary.tears);
    expect(Number(/Mythic \((\d+)\)/.exec(src)![1])).toBe(SALVAGE.mythic.tears);
    expect(Number(/first kill (\d+)/.exec(src)![1])).toBe(VIGIL_FIRST_KILL_TEARS);
    // The M2 override (M2_OVERRIDES.tears) as the code rolls it: Tears are no row of the Vigil's currency, only the
    // hero's FIRST Vigil kill (of any Descent) adds them; a later Descent's first kill and a repeat kill add none.
    expect(SOURCES.boss.currency.some((c) => (c.id as string) === 'tears')).toBe(false);
    const ledger = createLedger(5);
    const tearsOf = (run: number, descent: number): number => {
      const out: Drop[] = [];
      rollDrops({ kind: 'boss', key: ossuaryVigilKey(run, descent), pos: { x: 0, y: 0 }, roomId: 0, descent }, VIGIL_CTX(descent), ledger, out);
      return out.reduce((a, d) => a + (d.kind === 'currency' && d.id === 'tears' ? d.amount : 0), 0);
    };
    expect([tearsOf(1, 1), tearsOf(2, 2), tearsOf(3, 1), tearsOf(4, 3)]).toEqual([VIGIL_FIRST_KILL_TEARS, 0, 0, 0]);
    expect(ledger.vigilFirstKills).toEqual([1, 2, 3]);
  });
});

describe('ITEM_DESIGN §6 Forge: Enhance and Marks ↔ content/items/rules.ts', () => {
  const rows = tableRows(section(DOC, '## 6. Crafting', '## 7. Glyphs'));
  const op = (name: string): Record<string, string> => rows.find((r) => r.Operation.includes(name))!;

  it('Enhance +1…+10: 10 × n² Ash, Embers from +6 (n − 5), max +10, +3 % per level (+30 % at +10)', () => {
    const e = op('Enhance');
    expect(Number(/\+1…\+(\d+)/.exec(e.Operation)![1])).toBe(ENHANCE_MAX);
    const k = Number(/(\d+) × n² Ash/.exec(e.Cost)![1]);
    const from = Number(/Embers from \+(\d+) \(n − (\d+)\)/.exec(e.Cost)![1]);
    const minus = Number(/Embers from \+(\d+) \(n − (\d+)\)/.exec(e.Cost)![2]);
    ENHANCE_COSTS.forEach((c, i) => {
      const n = i + 1;
      expect(c.ash, `+${n}`).toBe(k * n * n);
      expect(c.embers, `+${n}`).toBe(n >= from ? n - minus : 0);
    });
    expect(Number(/Max \+(\d+)/.exec(e.Limit)![1])).toBe(ENHANCE_MAX);
    const [per, at10] = /\+(\d+) % per level \(\+(\d+) % at \+10\)/.exec(e.Effect)!.slice(1).map(Number);
    expect(per / 100).toBe(ENHANCE_STEP);
    expect(at10 / 100).toBeCloseTo(ENHANCE_STEP * ENHANCE_MAX, 12);
  });

  it('Marks per rarity: Magic 6, Rare 3, Legendary 2, Set 2, Mythic 0 (Common: none)', () => {
    const m = op('Marks').Limit;
    for (const [r, label] of [['magic', 'Magic'], ['rare', 'Rare'], ['legendary', 'Legendary'], ['set', 'Set'], ['mythic', 'Mythic']] as const) {
      expect(Number(new RegExp(`${label} (\\d+)`).exec(m)![1]), r).toBe(MARKS[r]);
    }
    expect(MARKS.common).toBe(0);
  });

  it.todo('socket removal (5 Ash × glyph depth) and Seal (30 Ash + 2 Embers) match their ops (Inc 4, ruling R16)');
});

describe('GAME_BALANCE §7 levelling ↔ content/classes/revenant.ts, enemies, area scaling', () => {
  const lv = section(BAL, '## 7. Levelling', '## 8. Loot-rate model');

  it('xpToNext(L) = round10(50 × T(L) × (1 + 0.12 (L − 1))), T(L) = 3.9 + 0.044 L + 0.0212 L²: every table row', () => {
    const f = /round10\((\d+) × T\(L\) × \(1 \+ ([\d.]+) \(L − 1\)\)\)/.exec(lv)!;
    expect([Number(f[1]), Number(f[2])]).toEqual([XP_CURVE.base, XP_CURVE.perLevel]);
    const t = /T\(L\) = ([\d.]+) \+ ([\d.]+) L \+ ([\d.]+) L²/.exec(lv)!;
    expect([Number(t[1]), Number(t[2]), Number(t[3])]).toEqual([XP_CURVE.t0, XP_CURVE.t1, XP_CURVE.t2]);
    const curve = (L: number): number => Math.round((XP_CURVE.base * (XP_CURVE.t0 + XP_CURVE.t1 * L + XP_CURVE.t2 * L * L) * (1 + XP_CURVE.perLevel * (L - 1))) / XP_CURVE.roundTo) * XP_CURVE.roundTo;
    const rows = tableRows(lv).filter((r) => /^\d+$/.test(r.Lv ?? ''));
    expect(rows.length).toBeGreaterThanOrEqual(14);
    for (const r of rows) {
      const L = Number(r.Lv);
      if (r['XP to next'] !== '—') expect(curve(L), `Lv ${L}`).toBe(signedNumbers(r['XP to next'])[0]);
      if (L < HERO_LEVEL_CAP) expect(xpToNext(L), `Lv ${L}`).toBe(curve(L));
      if (L <= HERO_LEVEL_CAP) expect(cumulativeXp(L), `Lv ${L} cumulative`).toBe(signedNumbers(r['Cumulative XP'])[0]);
    }
  });

  it('monster XP = base × (1 + 0.12 (a − 1)) × gap; base weights husk 3, cultist 6, bone caller 7, gorehound 7, knight 10, elite × 4', () => {
    const f = /`baseXp × \(1 \+ ([\d.]+) \(a − 1\)\) × gap`, with `gap = max\(([\d.]+), 1 − ([\d.]+) × max\(0, \|L − a\| − (\d+)\)\)`/.exec(lv)!;
    const [per, floor, slope, free] = f.slice(1).map(Number);
    for (const [L, a] of [[1, 1], [5, 2], [12, 4], [3, 16], [20, 2]]) {
      const gap = Math.max(floor, 1 - slope * Math.max(0, Math.abs(L - a) - free));
      expect(killXp(10, L, a), `L ${L} a ${a}`).toBeCloseTo(10 * (1 + per * (a - 1)) * gap, 10);
    }
    const w = /husk (\d+), cultist (\d+), bone caller (\d+), gorehound (\d+), knight (\d+)\. Elite × (\d+)/.exec(lv)!.slice(1).map(Number);
    expect([ENEMIES.husk.xp, ENEMIES.ash_cultist.xp, ENEMIES.bone_caller.xp, ENEMIES.gorehound.xp, ENEMIES.grave_knight.xp, ELITE_XP_MULT]).toEqual(w);
  });

  it('area scaling: life × (1 + 0.15 (a − 1)), damage 0.18, armour 0.10, resistances +1 % per 3 levels max 25 %; Descent areas; courtyard area', () => {
    const rows = tableRows(lv);
    const k = (stat: string): number => Number(/\(1 \+ ([\d.]+) \(a − 1\)\)/.exec(rows.find((r) => r.Stat === stat)!.Scaling)![1]);
    expect([k('Life'), k('Damage'), k('Armour')]).toEqual([AREA_TUNING.life, AREA_TUNING.damage, AREA_TUNING.armour]);
    const res = /\+(\d+) % per (\d+) levels, max (\d+) %/.exec(rows.find((r) => r.Stat === 'Resistances')!.Scaling)!.slice(1).map(Number);
    expect([res[0] / 100, res[2] / 100]).toEqual([AREA_TUNING.resistPer3, AREA_TUNING.resistMax]);
    expect(res[1]).toBe(3);
    const area = /`area\(d, f\) = (\d+) \(d − 1\) \+ f \+ (\d+)`/.exec(lv)!.slice(1).map(Number);
    for (let d = 1; d <= 5; d++) for (let f = 1; f <= 3; f++) expect(ossuaryArea(d, f)).toBe(area[0] * (d - 1) + f + area[1]);
    const cy = /`clamp\(heroLevel − (\d+), (\d+), (\d+)\)`/.exec(lv)!.slice(1).map(Number);
    for (let L = 1; L <= 20; L++) expect(courtyardArea(L), `Lv ${L}`).toBe(Math.min(cy[2], Math.max(cy[1], L - cy[0])));
    const growth = /\+(\d+) maxLife, \+(\d+) armour, \+(\d+) maxPoise/.exec(lv)!.slice(1).map(Number);
    expect([LEVEL_GROWTH.maxLife, LEVEL_GROWTH.armor, LEVEL_GROWTH.maxPoise]).toEqual(growth);
  });
});

describe('GAME_BALANCE §8.1 M2 source table ↔ content/loot/sources.ts', () => {
  const rows = tableRows(section(BAL, '**M2 source table**', '### 8.2'));
  const row = (name: string): Record<string, string> => rows.find((r) => r.Source.startsWith(name))!;
  const mults = (cell: string): number[] => signedNumbers(cell.replace(/\(Descent I: \d+\)/, ''));

  it('six rows: kill, elite, chest, urn, secret reliquary, the Vigil', () => {
    expect(rows.map((r) => r.Source.split(' ')[0])).toEqual(['Normal', 'Elite', 'Chest', 'Opening', 'Secret', 'The']);
  });

  it('item rolls, floors, multipliers, ilvl bonus, Ash, Embers and glyph chances per row', () => {
    const k = row('Normal kill');
    expect(signedNumbers(k['Item rolls'])[0] / 100).toBe(SOURCES.kill.chance);
    expect(mults(k['Mults Magic / Rare / Legendary / Mythic'])).toEqual([1, 1, 1, 1].map((v, i) => [SOURCES.kill.mult.magic, SOURCES.kill.mult.rare, SOURCES.kill.mult.legendary, SOURCES.kill.mult.mythic][i] * v));
    const kAsh = signedNumbers(k['Grave Ash']);
    const kc = SOURCES.kill.currency[0];
    expect([kAsh[0] / 100, kAsh[1], kAsh[2], kAsh[3]]).toEqual([kc.chance, kc.min, kc.min, kc.perArea]);
    for (const [name, src] of [['Elite', SOURCES.elite], ['Chest', SOURCES.chest]] as const) {
      const r = row(name);
      const roll = signedNumbers(r['Item rolls']);
      expect([roll[0], roll[1] / 100], name).toEqual([src.fixed, src.extraChance]);
      expect(mults(r['Mults Magic / Rare / Legendary / Mythic']), name).toEqual([src.mult.magic, src.mult.rare, src.mult.legendary, src.mult.mythic]);
      expect(signedNumbers(r['ilvl bonus'])[0], name).toBe(src.ilvlBonus);
      const ash = src.currency.find((c) => c.id === 'ash')!;
      expect(signedNumbers(r['Grave Ash']), name).toEqual([ash.min, ash.max]);
      expect(signedNumbers(r['Glyph (Inc 4)'])[0] / 100, name).toBe(src.glyphChance);
    }
    expect(signedNumbers(row('Elite')['Oath Embers'])).toEqual([10, 1]);
    expect(SOURCES.elite.currency.find((c) => c.id === 'embers')).toMatchObject({ chance: 0.1, min: 1, max: 1 });
    expect(row('Chest')['Oath Embers']).toBe('—');
    const urn = row('Opening urn');
    expect(signedNumbers(urn['Item rolls'])[0]).toBe(SOURCES.urn.fixed);
    expect(urn.Floor).toContain('Magic for the hero\'s first 5 runs');
    expect([SOURCES.urn.firstRunsFloor, URN_MAGIC_RUNS]).toEqual(['magic', 5]);
    expect(urn['Mults Magic / Rare / Legendary / Mythic']).toBe('chest');
    expect(SOURCES.urn.mult).toEqual(SOURCES.chest.mult);
    expect(signedNumbers(urn['ilvl bonus'])[0]).toBe(SOURCES.urn.ilvlBonus);
    expect(signedNumbers(urn['Grave Ash'])).toEqual([SOURCES.urn.currency[0].min, SOURCES.urn.currency[0].max]);
    const sec = row('Secret reliquary');
    expect(signedNumbers(sec['Item rolls'])[0]).toBe(SOURCES.secret.fixed);
    expect(sec.Floor.toLowerCase()).toBe(SOURCES.secret.floor);
    expect(SOURCES.secret.mult).toEqual(SOURCES.chest.mult);
    expect(signedNumbers(sec['ilvl bonus'])[0]).toBe(SOURCES.secret.ilvlBonus);
    const sAsh = SOURCES.secret.currency.find((c) => c.id === 'ash')!;
    expect(signedNumbers(sec['Grave Ash'])).toEqual([sAsh.min, sAsh.max]);
    expect(signedNumbers(sec['Oath Embers'])[0]).toBe(SOURCES.secret.currency.find((c) => c.id === 'embers')!.min);
    expect(signedNumbers(sec['Glyph (Inc 4)'])[0] / 100).toBe(SOURCES.secret.glyphChance);
    const vig = row('The Ashen Vigil');
    const vRolls = signedNumbers(vig['Item rolls']);
    expect([vRolls[0], vRolls[1]]).toEqual([SOURCES.boss.fixed, 1]);
    expect(vig.Floor.toLowerCase()).toBe(SOURCES.boss.floor);
    expect(signedNumbers(vig['Mults Magic / Rare / Legendary / Mythic'])).toEqual([SOURCES.boss.mult.magic, SOURCES.boss.mult.rare, SOURCES.boss.mult.legendary, SOURCES.boss.legendaryMultDescent1, SOURCES.boss.mult.mythic]);
    expect(signedNumbers(vig['ilvl bonus'])[0]).toBe(SOURCES.boss.ilvlBonus);
    const vAsh = SOURCES.boss.currency.find((c) => c.id === 'ash')!;
    expect(signedNumbers(vig['Grave Ash']).slice(0, 2)).toEqual([vAsh.min, vAsh.perDescent]);
    expect(vig['Oath Embers']).toContain('⌊d/2⌋');
    expect(SOURCES.boss.currency.find((c) => c.id === 'embers')).toMatchObject({ min: 1, max: 1, halfDescent: true });
    expect(signedNumbers(vig['Glyph (Inc 4)'])[0] / 100).toBe(SOURCES.boss.glyphChance);
    expect([VIGIL_BONUS_FLOOR_D1, VIGIL_BONUS_FLOOR]).toEqual(['magic', 'rare']);
  });

  it('M2 overrides of the original §8.1 table are the code: secret 2 rolls Magic floor (not 3 / Rare)', () => {
    const orig = tableRows(section(BAL, '### 8.1 Sources', '**M2 source table**'));
    expect(orig.find((r) => r.Source === 'Chest')!.Notes).toContain('3 rolls, floor Rare');
    expect({ fixed: SOURCES.secret.fixed, floor: SOURCES.secret.floor }).toEqual(M2_OVERRIDES.secretReliquary.m2);
    expect(M2_OVERRIDES.bossFirstKill.m2).toContain('Descent I Magic');
  });
});

describe('GAME_BALANCE §8.2 cascade ↔ content/loot/rules.ts', () => {
  const casc = section(BAL, '### 8.2 Rarity roll', '### 8.3');
  const rows = tableRows(casc);
  const r = (label: string): number[] => {
    const row = rows.find((x) => x[''] === label)!;
    return ['Magic', 'Rare', 'Legendary', 'Set (area ≥ 18)', 'Mythic (area ≥ 35)'].map((h) => signedNumbers(row[h])[0]);
  };

  it('base chances 0.27 / 0.05 / 0.0032 / 0.0026 / 0.00045, caps 0.5 (Magic 0.7), Set disabled in M2', () => {
    expect(r('Base chance')).toEqual([CASCADE_BASE.magic, CASCADE_BASE.rare, CASCADE_BASE.legendary, CASCADE_BASE.set, CASCADE_BASE.mythic]);
    const caps = /capped at ([\d.]+) \(Magic ([\d.]+)\)/.exec(casc)!.slice(1).map(Number);
    expect(caps).toEqual([CASCADE_CAP, CASCADE_CAP_MAGIC]);
    expect(SET_ENABLED).toBe(false);
  });

  it('elite and chest multipliers; the boss row is an M2 override (the Vigil: elite Rare, mini-boss Legendary / Mythic)', () => {
    expect(r('Elite ×')).toEqual([SOURCES.elite.mult.magic, SOURCES.elite.mult.rare, SOURCES.elite.mult.legendary, SOURCES.elite.mult.mythic, SOURCES.elite.mult.mythic]);
    expect(r('Chest ×')).toEqual([SOURCES.chest.mult.magic, SOURCES.chest.mult.rare, SOURCES.chest.mult.legendary, SOURCES.chest.mult.legendary, SOURCES.chest.mult.mythic]);
    expect(r('Boss ×')).toEqual([1, 8, 16, 12, 20]);
    const o = M2_OVERRIDES.bossMult.m2;
    expect([SOURCES.boss.mult.magic, SOURCES.boss.mult.rare, SOURCES.boss.mult.legendary, SOURCES.boss.mult.mythic, SOURCES.boss.legendaryMultDescent1]).toEqual([o.magic, o.rare, o.legendary, o.mythic, o.legendaryDescent1]);
  });

  it('M2 gates: Rare area ≥ 5 in the Ossuary and 4 in the courtyard, Legendary area ≥ 4 and 25 min of play in the Ossuary, Mythic area ≥ 16; discovery × 1.5', () => {
    expect(Number(/in the Ossuary `rareMinArea` = \*\*(\d+)\*\*/.exec(casc)![1])).toBe(RARE_MIN_AREA_BY_AREA.ossuary);
    expect(Number(/in Courtyard Spoils `rareMinArea` = \*\*(\d+)\*\*/.exec(casc)![1])).toBe(RARE_MIN_AREA);
    expect(Object.keys(RARE_MIN_AREA_BY_AREA)).toEqual(['ossuary']);
    expect(Number(/legendaryMinArea` = \*\*(\d+)\*\*/.exec(casc)![1])).toBe(LEGENDARY_MIN_AREA);
    expect(Number(/legendaryMinPlaySec` =\s*\*\*(\d+) min\*\*/.exec(casc)![1]) * 60).toBe(LEGENDARY_MIN_PLAY_SEC);
    expect(Number(/\*\*Mythic:\*\* Ossuary only, area ≥ (\d+)/.exec(casc)![1])).toBe(MYTHIC_MIN_AREA);
    expect(MYTHIC_MIN_AREA).toBe(M2_OVERRIDES.mythicArea.m2);
    expect([...LEGENDARY_AREAS]).toEqual(['ossuary']);
    expect(Number(/× ([\d.]+) if not yet found/.exec(casc)![1])).toBe(DISCOVERY_WEIGHT);
  });

  it('the per-item probability table at area 40 follows from the bases and multipliers (within each printed cell\'s precision)', () => {
    const per = tableRows(section(BAL, '**Resulting per-item probabilities**', '**M2 gates**'));
    const cascade = (m: { magic: number; rare: number; legendary: number; set: number; mythic: number }, bossFloor: boolean): number[] => {
      let rest = 1;
      const out: Record<string, number> = {};
      // Order Mythic → Legendary → Set → Rare → Magic (§8.2); the first success wins.
      for (const k of ['mythic', 'legendary', 'set', 'rare', 'magic'] as const) {
        const p = Math.min(k === 'magic' ? CASCADE_CAP_MAGIC : CASCADE_CAP, CASCADE_BASE[k] * m[k]);
        out[k] = rest * p;
        rest -= out[k];
      }
      if (bossFloor) { out.magic += rest; rest = 0; }
      return [rest, out.magic, out.rare, out.legendary, out.set, out.mythic].map((v) => v * 100);
    };
    const want: Record<string, number[]> = {
      'Kill (per dropped item)': cascade({ magic: 1, rare: 1, legendary: 1, set: 1, mythic: 1 }, false),
      Elite: cascade({ magic: 1.5, rare: 2.5, legendary: 3, set: 3, mythic: 3 }, false),
      Chest: cascade({ magic: 1, rare: 1.5, legendary: 1.5, set: 1.5, mythic: 1.5 }, false),
      Boss: cascade({ magic: 1, rare: 8, legendary: 16, set: 12, mythic: 20 }, true),
    };
    for (const row of per) {
      const got = want[row.Source];
      expect(got, row.Source).toBeDefined();
      ['Common', 'Magic', 'Rare', 'Legendary', 'Set', 'Mythic'].forEach((h, i) => {
        if (row[h] === '—') return;
        const printed = signedNumbers(row[h])[0];
        const digits = (row[h].split('.')[1] ?? '').replace(/\D/g, '').length;
        // Half a unit of the last printed digit (54.7 → ± 0.05 pp, 0.045 → ± 0.0005 pp); 1e-9 absorbs float error only.
        expect(Math.abs(got[i] - printed), `${row.Source} ${h}: code ${got[i]} vs printed ${row[h]}`).toBeLessThanOrEqual(0.5 * 10 ** -digits + 1e-9);
      });
    }
  });
});

describe('GAME_BALANCE §8.3 Treasure Find ↔ TF_K and tfEff', () => {
  const tf = section(BAL, '### 8.3 Treasure Find', '### 8.4');

  it('K = Magic 4.0, Rare 2.5, Legendary/Set 1.5, Mythic 0.75, and every table cell (rounded %)', () => {
    const k = /Magic (\d+(?:\.\d+)?), Rare (\d+(?:\.\d+)?), Legendary\/Set (\d+(?:\.\d+)?), Mythic (\d+(?:\.\d+)?)/.exec(tf)!.slice(1).map(Number);
    expect(k).toEqual([TF_K.magic, TF_K.rare, TF_K.legendary, TF_K.mythic]);
    expect(TF_K.set).toBe(TF_K.legendary);
    const rows = tableRows(tf);
    expect(rows).toHaveLength(5);
    for (const r of rows) {
      const raw = signedNumbers(r['Raw TF'])[0] / 100;
      const cells = ['Magic', 'Rare', 'Legendary/Set', 'Mythic'].map((h) => signedNumbers(r[h])[0]);
      const got = (['magic', 'rare', 'legendary', 'mythic'] as const).map((x) => Math.round(tfEff(x, raw) * 100));
      expect(got, `TF ${raw}`).toEqual(cells);
    }
  });
});

describe('named items (ITEM_DESIGN §8 with the SPEC §3.7 overrides) ↔ src/content/items/named.ts (Inc 3, A-lead)', () => {
  const SPEC = fs.readFileSync(path.join(REPO_ROOT, 'docs/M2_SPEC.md'), 'utf8');
  const rows = tableRows(section(SPEC, '### 3.7 Named items in M2', '### 3.8'));
  const byName = new Map(NAMED.map((n) => [n.name, n]));

  it('SPEC §3.7: every named item once; its tier-I family; tag; minArea = clamp(round(0.6 × gate), 1, 15), the Mythic 16; anchor', () => {
    expect(rows.map((r) => r['Item (M2 name)'].replace(/ \(Mythic\)$/, '')).sort()).toEqual(NAMED.map((n) => n.name).sort());
    for (const r of rows) {
      const name = r['Item (M2 name)'].replace(/ \(Mythic\)$/, '');
      const n = byName.get(name)!;
      const fam = /#(\d+) (.+)$/.exec(r['Family (tier-I base)'])!;
      const base = BASES.find((b) => b.id === n.baseId)!;
      // The row number decides; the SPEC abbreviates one tier-I name ("#25 Bucket helm" = Bucket Greathelm): first word only.
      expect([base.doc, base.names[0].split(' ')[0]], name).toEqual([Number(fam[1]), fam[2].split(' ')[0]]);
      expect(n.tag, name).toBe(r.Tag);
      const [gate, m2] = r['Doc gate → M2 minArea'].split('→').map((x) => Number(x.trim()));
      expect(n.minArea, name).toBe(m2);
      expect(m2, `${name}: the SPEC's own formula`).toBe(n.rarity === 'mythic' ? MYTHIC_MIN_AREA : Math.min(15, Math.max(1, Math.round(0.6 * gate))));
      expect(n.anchorEligible, name).toBe(r.Anchor.startsWith('yes'));
      expect(n.pool, name).toBe('inc3');
    }
    expect(NAMED.filter((n) => n.rarity === 'legendary')).toHaveLength(14);
    expect(NAMED.filter((n) => n.rarity === 'mythic').map((n) => n.id)).toEqual(['last_martyr']);
  });

  it('ITEM_DESIGN §8.1–8.2: each entry (by M2 name) gives the same base row, tag, lore line and every rolled range', () => {
    const block = section(DOC, '### 8.1 Legendaries (14)', '**Crown of the Forgotten God**');
    const entries = block.split(/\n(?=\*\*[^*]+\*\*\n)/).filter((e) => /^\*\*[^*]+\*\*\n/.test(e));
    expect(entries.map((e) => /^\*\*([^*]+)\*\*/.exec(e)![1]).sort()).toEqual(NAMED.map((n) => n.name).sort());
    for (const e of entries) {
      const name = /^\*\*([^*]+)\*\*/.exec(e)![1];
      const n = byName.get(name)!;
      expect(Number(/\*\*Base:\*\* [^(]*\(#(\d+)\)/.exec(e)![1]), name).toBe(BASES.find((b) => b.id === n.baseId)!.doc);
      expect(/\*\*Tag:\*\* ([a-z-]+)/.exec(e)![1], name).toBe(n.tag);
      expect(/\*\*Lore:\*\* \*"(.+)"\*/.exec(e)![1], name).toBe(n.lore);
      const docRanges = [...e.matchAll(/\[(\d*\.?\d+)–(\d*\.?\d+)\]/g)].map((m) => [Number(m[1]), Number(m[2])].sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
      const codeRanges = Object.values(n.power.rolls).map((x) => [...x.range].sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
      expect(codeRanges, name).toEqual(docRanges);
    }
  });

  it('M2 overrides: tier-I bases, 2 random affixes and 0 sockets (the Locket 1), the Mythic 4 fixed families and 1 socket', () => {
    for (const n of NAMED) {
      if (n.rarity === 'legendary') {
        expect([n.randomAffixes, n.fixedAffixes.length, n.sockets], n.id).toEqual([2, 0, n.baseId === 'locket' ? 1 : 0]);
      } else {
        expect([n.randomAffixes, n.fixedAffixes.map((f) => f.family), n.sockets]).toEqual([0, ['hale', 'iron_bound', 'of_the_undying', 'unbowed'], 1]);
      }
    }
  });
});

describe('the rest of the gate (Inc 4)', () => {
  it.todo('glyphs and Verses (ITEM_DESIGN §7) match content data (Inc 4)');
});
