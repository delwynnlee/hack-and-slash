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
 * GAME_BALANCE §8.2 (cascade per-item table) is checked by tests/loot-roll.test.ts and §8.3 (TF) by
 * tests/loot-tf.test.ts; XP (GAME_BALANCE §7) by stream C's tests/xp-curve.test.ts. The rest stays todo.
 */
import { describe, expect, it } from 'vitest';
import { AFFIXES } from '../src/content/items/affixes';
import { BASES } from '../src/content/items/bases';
import type { BaseDef, SlotCode } from '../src/sim/items/types';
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

describe('the rest of the gate (Inc 2–4)', () => {
  it.todo('currencies, salvage and Forge costs (ITEM_DESIGN §5–§6) match content data (Forge: Inc 2)');
  it.todo('glyphs and Verses (ITEM_DESIGN §7) match content data (Inc 4)');
  it.todo('named items (ITEM_DESIGN §8 with the SPEC §3.7 overrides) match src/content/items/named.ts (Inc 3)');
  it.todo('loot sources (GAME_BALANCE §8.1 M2 table) match src/content/loot/sources.ts');
});
