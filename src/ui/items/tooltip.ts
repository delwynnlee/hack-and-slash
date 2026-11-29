/**
 * Tooltip strings (SPEC §7.5; criterion C4). Pure: every number comes from A's `describeItem`, which reads only
 * `itemStatLines` (the one source of what `itemModifiers` applies), so values, ranges and tiers on screen are
 * exact by construction. This module only typesets (en-dash ranges, true minus signs, " · " separators) and
 * groups lines; it never computes a value. tests/ui-tooltip.test.ts snapshots 40 fixed items and checks every
 * value, range and tier against `itemStatLines`.
 *
 * Layout (InventoryScreen renders it; values 13 pt, ranges and tiers 11 pt):
 *   <title>                                         <RARITY> (frame shape)
 *   ───
 *   Grave-forged   T5   +27% weapon damage (this item)   [20–33%]     (affixes first: they are what C4 is about)
 *   ───
 *   <kind line: Two-handed · Iron · Item level 7 · Requires Lv 4>
 *   <base line: Weapon damage 19.6–32.7 (avg 26.2) · 1.00 attacks/s | Armour 34 | Block …>
 *   ───
 *   Implicit  +8% area of effect          Drawback  −5% stagger power
 *   ───
 * The affixes come before the kind and base lines (fix round 2, UI-2): every Inc 1 Rare has 4 affixes, and below the
 * kind and weapon lines the 4th fell under the fold next to a worn item at both reference sizes.
 * A Magic item's ranges already include its ×1.3 potency; the rarity line says so once ("ranges include ×1.3").
 * Weapon reach is not shown in Inc 1: nothing consumes WeaponFeel yet (Grave Cleave keeps 2.3 u for every weapon,
 * SPEC §3.2 "Feel lands in Inc 2"), so a per-base reach would disagree with combat (Inc 1 fixer).
 *   Sockets ○ ○ (no glyphs found yet) · Marks 6/6 · Enhance +0
 *   Found · Ashen Courtyard · kill · area 2 · Lv 3 · 1:00
 */
import { describeItem, fmtNum, type DescribedLine, type ItemDescription } from '../../sim/items/describe';
import type { ItemInstance, Rarity } from '../../sim/items/types';
import { formatDuration } from '../format';

/** Frame shape that always accompanies the rarity colour (ART §4.3, SPEC §7.5). */
export type RarityShape = 'plain' | 'notch' | 'double' | 'flame' | 'halo';

export const RARITY_SHAPE: Readonly<Record<Rarity, RarityShape>> = {
  common: 'plain', magic: 'notch', rare: 'double', set: 'double', legendary: 'flame', mythic: 'halo',
};

/** Rarity colours (ART §4.3); the UI also sets them as CSS custom properties. */
export const RARITY_COLOUR: Readonly<Record<Rarity, string>> = {
  common: '#C8C2B4', magic: '#6F8FD8', rare: '#E3C35A', set: '#E3C35A', legendary: '#E07A2A', mythic: '#E8E0FF',
};

export interface TooltipLine {
  kind: DescribedLine['kind'];
  /** "Implicit", "Drawback" or the affix family name ("Grave-forged"). */
  label: string;
  /** "T5" for affixes, else null. */
  tier: string | null;
  /** The value text, typeset: "+27% weapon damage (this item)", "−5% stagger power", "Adds 2–4 weapon damage". */
  value: string;
  /** "[20–33%]" (for a Magic item already including its ×1.3 potency: `TooltipModel.potency`), null for fixed values. */
  range: string | null;
  /** "(no effect for the Revenant)" or null. */
  note: string | null;
}

export interface TooltipModel {
  uid: string;
  title: string;
  rarity: Rarity;
  rarityLabel: string;
  /** "ranges include ×1.3" when the item's affix ranges carry the Magic potency, else null. */
  potency: string | null;
  shape: RarityShape;
  veiled: boolean;
  /** "Two-handed · Iron · Item level 7 · Requires Lv 4" (empty when veiled). */
  kind: string;
  requiredLevel: number;
  /** Required level above the hero's level (red, Equip disabled). */
  levelUnmet: boolean;
  /** Weapon / armour / block line, or null. */
  base: string | null;
  implicits: TooltipLine[];
  drawbacks: TooltipLine[];
  affixes: TooltipLine[];
  power: { text: string; rolls: string[]; cooldowns: string[]; lore: string } | null;
  /** "Sockets ○ ○ (no glyphs found yet) · Marks 6/6 · Enhance +0". */
  footer: string;
  /** "Found · Ashen Courtyard · kill · area 2 · Lv 3 · 1:00". */
  found: string;
  flags: { favourite: boolean; junk: boolean };
}

const DASH = '–';
const MINUS = '−';
/** The Magic potency note of the rarity line (ranges already include it). */
export const POTENCY_TEXT = 'ranges include ×1.3';

/** Typeset an ASCII describe string: digit-hyphen-digit → en dash; a leading or spaced "-<digit>" → minus sign. */
export function typeset(s: string): string {
  return s
    .replace(/(\d)-(?=\d)/g, `$1${DASH}`)
    .replace(/(^|[\s([])-(?=\d)/g, `$1${MINUS}`);
}

function line(l: DescribedLine, label: string): TooltipLine {
  const range = l.rangeText === null ? null : `[${typeset(l.rangeText)}]`;
  return { kind: l.kind, label, tier: l.tier === null ? null : `T${l.tier}`, value: typeset(l.text), range, note: l.note };
}

const pct = (v: number): string => `${fmtNum(Math.round(v * 1000) / 10)}%`;

/** The base line of a weapon, an armour piece or a shield (exact describe values), or null. */
export function baseLine(d: ItemDescription): string | null {
  const parts: string[] = [];
  if (d.weapon) {
    const w = d.weapon;
    // No reach until Inc 2 consumes WeaponFeel (module doc).
    parts.push(`Weapon damage ${fmtNum(w.min)}${DASH}${fmtNum(w.max)} (avg ${fmtNum(w.avg)})`, `${w.attacksPerSec.toFixed(2)} attacks/s`);
  }
  if (d.armour !== null) parts.push(`Armour ${fmtNum(d.armour)}`);
  if (d.block) parts.push(`Block ${pct(d.block.chance)}`, `reduces ${pct(d.block.reduction)}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** "Ashen Courtyard" / "Ossuary II, floor 2". */
export function areaLabel(a: ItemInstance['acquired']): string {
  if (a.areaId === 'courtyard') return 'Ashen Courtyard';
  const roman = ['', 'I', 'II', 'III', 'IV', 'V'][a.descent ?? 0] ?? String(a.descent);
  return a.descent ? `Ossuary ${roman}${a.floor ? `, floor ${a.floor}` : ''}` : 'Ossuary';
}

function footer(d: ItemDescription): string {
  const parts: string[] = [];
  const n = d.sockets.count;
  if (n > 0) {
    const filled = d.sockets.glyphs.filter((g) => g !== null).length;
    parts.push(`Sockets ${Array.from({ length: n }, (_, i) => (d.sockets.glyphs[i] ? '●' : '○')).join(' ')}${filled === 0 ? ' (no glyphs found yet)' : ''}`);
  } else parts.push('No sockets');
  if (d.marks.max > 0) parts.push(`Marks ${d.marks.left}/${d.marks.max}`);
  parts.push(`Enhance +${d.enhance}`);
  return parts.join(' · ');
}

function found(d: ItemDescription): string {
  const p = d.provenance;
  if (p.source === 'start') return 'Starting gear';
  return ['Found', areaLabel(p), p.sourceLabel, `area ${p.areaLevel}`, `Lv ${p.heroLevel}`, formatDuration(p.playSec)].join(' · ');
}

/** The tooltip of one item. `heroLevel` marks an unmet required level. */
export function tooltipModel(item: ItemInstance, heroLevel: number | null = null): TooltipModel {
  const d = describeItem(item);
  const base = {
    uid: d.uid, title: d.title, rarity: d.rarity, rarityLabel: d.rarityLabel, shape: RARITY_SHAPE[d.rarity], veiled: d.veiled,
    potency: !d.veiled && d.affixes.some((l) => l.magic && l.rangeText !== null) ? POTENCY_TEXT : null,
    requiredLevel: d.requiredLevel, levelUnmet: heroLevel !== null && d.requiredLevel > heroLevel,
    flags: { favourite: d.flags.favourite, junk: d.flags.junk },
  };
  if (d.veiled) {
    return { ...base, kind: '', base: null, implicits: [], drawbacks: [], affixes: [], power: null, footer: '', found: found(d) };
  }
  return {
    ...base,
    kind: d.kindLine.join(' · '),
    base: baseLine(d),
    implicits: d.implicits.map((l) => line(l, 'Implicit')),
    drawbacks: d.drawbacks.map((l) => line(l, 'Drawback')),
    affixes: d.affixes.map((l) => line(l, l.name ?? '?')),
    power: d.power ? {
      text: typeset(d.power.text),
      rolls: d.power.rolls.map((r) => `${r.key} ${fmtNum(r.value)} [${fmtNum(r.range[0])}${DASH}${fmtNum(r.range[1])}]`),
      cooldowns: d.power.cooldowns.map((c) => `cooldown ${fmtNum(c.seconds)} s`),
      lore: d.power.lore,
    } : null,
    footer: footer(d),
    found: found(d),
  };
}

/** Plain-text rendering, in the screen's line order (the snapshot of tests/ui-tooltip.test.ts; also the screen reader label). */
export function tooltipText(m: TooltipModel): string {
  const out: string[] = [`${m.title}  [${m.rarityLabel.toUpperCase()} ${m.shape}]${m.potency ? `  (${m.potency})` : ''}`];
  if (m.veiled) {
    out.push(`  ${m.found}`);
    return out.join('\n');
  }
  for (const l of m.affixes) out.push(`  ${l.label}  ${l.tier ?? ''}  ${l.value}  ${l.range ?? ''}${l.note ? ` ${l.note}` : ''}`);
  out.push(`  ${m.kind}${m.levelUnmet ? '  (level unmet)' : ''}`);
  if (m.base) out.push(`  ${m.base}`);
  for (const l of [...m.implicits, ...m.drawbacks]) out.push(`  ${l.label}  ${l.value}${l.note ? ` ${l.note}` : ''}`);
  if (m.power) {
    out.push(`  Power  ${m.power.text}`);
    for (const r of m.power.rolls) out.push(`    ${r}`);
    for (const c of m.power.cooldowns) out.push(`    ${c}`);
    if (m.power.lore) out.push(`    "${m.power.lore}"`);
  }
  out.push(`  ${m.footer}`);
  out.push(`  ${m.found}`);
  return out.join('\n');
}
