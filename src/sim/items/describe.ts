/**
 * Tooltip data model (SPEC §7.5; C4). Owner: stream A. Pure: every number comes from `itemStatLines` (the one
 * source), so the tooltip shows exactly what `itemModifiers` applies. E's `ui/items/tooltip.ts` turns this model
 * into DOM strings (styles, separators, colours); compare / Strike / Toughness come from C's estimate.
 *
 * Shape: title + rarity, the kind line (hands / category · grain · item level · required level), weapon damage
 * (min–max, average, attacks per second, reach) or armour / block, implicits, drawbacks, affixes (name, tier,
 * value, exact range, the Magic × 1.3 marker), the named power (template filled with the rolled values, every
 * roll with its [worst, best] range, every cooldown, lore), sockets, marks, enhance, provenance and flags.
 * A VEILED item shows only "Veiled relic" and its rarity (SPEC §7.5).
 * `text` fields are ASCII (`-` for ranges); E may typeset them differently.
 */
import {
  CATEGORY_LABELS, GRAIN_LABELS, INERT_NOTE, RAGE_COST_LABEL, RARITY_LABELS, SOURCE_LABELS, STAT_LABELS, VEILED_TITLE,
} from '../../content/items/names';
import { affixDef, baseDef, namedDef } from './catalog';
import { itemStatLines } from './stats';
import type { AffixTierN, AffixTarget, ItemInstance, ItemStatLine, ItemStatLineKind, Rarity, ValueUnit } from './types';

export interface DescribedLine {
  kind: ItemStatLineKind;
  /** Affix family name ("Grave-forged"), or null for implicits / drawbacks. */
  name: string | null;
  family: string | null;
  tier: AffixTierN | null;
  target: AffixTarget;
  value: number;
  unit: ValueUnit;
  /** "+27% weapon damage (this item)", "Adds 2-4 weapon damage", "-5% stagger power". */
  text: string;
  /** Exact roll range in display units, null for fixed values. */
  range: readonly [number, number] | null;
  /** "20-33%" (with unit; a fixed tier "1"; a lowering family as magnitudes "4-6%"), null for fixed values. */
  rangeText: string | null;
  /** Magic potency applied (× 1.3). */
  magic: boolean;
  /** No effect for the Revenant: `note` holds the grey suffix. */
  inert: boolean;
  note: string | null;
}

export interface DescribedPower {
  id: string;
  /** The template with every {roll} replaced by its rolled value. */
  text: string;
  rolls: { key: string; value: number; range: readonly [number, number] }[];
  cooldowns: { key: string; seconds: number }[];
  lore: string;
  tag: string;
}

export interface ItemDescription {
  uid: string;
  title: string;
  rarity: Rarity;
  rarityLabel: string;
  veiled: boolean;
  baseId: string;
  /** Tier-I base name (null when veiled). */
  baseName: string | null;
  namedId: string | null;
  /** ["Two-handed", "Iron", "Item level 7", "Requires Lv 4"] (empty when veiled). */
  kindLine: string[];
  itemLevel: number;
  requiredLevel: number;
  weapon: { min: number; max: number; avg: number; attacksPerSec: number; reach: number; hands: 1 | 2 } | null;
  armour: number | null;
  block: { chance: number; reduction: number } | null;
  implicits: DescribedLine[];
  drawbacks: DescribedLine[];
  affixes: DescribedLine[];
  power: DescribedPower | null;
  /** Sockets on the item, the base maximum, and the glyphs in them. */
  sockets: { count: number; baseMax: number; glyphs: readonly (string | null)[] };
  marks: { left: number; max: number };
  enhance: number;
  provenance: ItemInstance['acquired'] & { sourceLabel: string };
  flags: ItemInstance['flags'];
}

/** A number in display form: at most 2 decimals (every M2 step is ≥ 0.01), trailing zeros trimmed. */
export function fmtNum(v: number): string {
  const s = (Object.is(v, -0) ? 0 : v).toFixed(2);
  return s.replace(/\.?0+$/, '');
}

const unitSuffix = (u: ValueUnit): string => (u === 'pct' ? '%' : '');
const signed = (v: number, u: ValueUnit): string => `${v < 0 ? '-' : '+'}${fmtNum(Math.abs(v))}${unitSuffix(u)}`;

function lineText(l: ItemStatLine): string {
  const label = STAT_LABELS[l.target] ?? String(l.target);
  if (l.target === 'weaponFlat') return `Adds ${fmtNum(Math.round(l.value / 2))}-${fmtNum(l.value)} weapon damage`;
  if (typeof l.target === 'string' && l.target.startsWith('added')) return `Adds ${fmtNum(l.value / 2)}-${fmtNum(l.value)} ${label}`;
  // Ruling R15: family 59 reads as what it does to the activation cost ("-4% Rage cost of abilities").
  if (l.target === 'resourceCostReduction') return `${signed(-l.value, l.unit)} ${RAGE_COST_LABEL}`;
  return `${signed(l.value, l.unit)} ${label}`;
}

/**
 * "20-33%" for a range; a fixed tier ("1-1") reads "1"; a range of a family that LOWERS a stat (stored negative,
 * e.g. of the Restless −6…−4) reads as magnitudes "4-6%", since the line's own text already carries the sign.
 */
export function rangeText(range: readonly [number, number], unit: ValueUnit): string {
  let [lo, hi] = range;
  if (lo <= 0 && hi <= 0) [lo, hi] = [-hi, -lo];
  return (lo === hi ? fmtNum(lo) : `${fmtNum(lo)}-${fmtNum(hi)}`) + unitSuffix(unit);
}

function describeLine(l: ItemStatLine, magic: boolean): DescribedLine {
  const fam = l.family ? affixDef(l.family) : undefined;
  return {
    kind: l.kind, name: fam?.name ?? null, family: l.family, tier: l.tier, target: l.target, value: l.value, unit: l.unit,
    text: lineText(l), range: l.range,
    rangeText: l.range ? rangeText(l.range, l.unit) : null,
    magic: magic && l.kind === 'affix', inert: l.inert, note: l.inert ? INERT_NOTE : null,
  };
}

/** Title: named name · Magic "<prefix> <base> <suffix>" · Common / Rare base name · veiled "Veiled relic". */
export function itemTitle(item: ItemInstance): string {
  if (item.veiled) return VEILED_TITLE;
  const named = item.namedId ? namedDef(item.namedId) : undefined;
  if (named) return named.name;
  const base = baseDef(item.baseId);
  const baseName = base ? base.names[item.baseTier - 1] : item.baseId;
  if (item.rarity !== 'magic') return baseName;
  let prefix = '', suffix = '';
  for (const a of item.affixes) {
    const f = affixDef(a.family);
    if (!f) continue;
    if (f.kind === 'prefix' && !prefix) prefix = f.name;
    if (f.kind === 'suffix' && !suffix) suffix = f.name;
  }
  return [prefix, baseName, suffix].filter((s) => s.length > 0).join(' ');
}

function describePower(item: ItemInstance): DescribedPower | null {
  const n = item.namedId ? namedDef(item.namedId) : undefined;
  if (!n) return null;
  const rolls = Object.keys(n.power.rolls).sort().map((key) => {
    const r = n.power.rolls[key];
    return { key, value: item.powerRolls?.[key] ?? r.range[0], range: r.range };
  });
  let text = n.power.text;
  for (const r of rolls) text = text.split(`{${r.key}}`).join(fmtNum(r.value));
  const cooldowns = Object.keys(n.power.cooldowns).sort().map((key) => {
    const c = n.power.cooldowns[key];
    return { key, seconds: typeof c === 'number' ? c : item.powerRolls?.[c.roll] ?? n.power.rolls[c.roll]?.range[0] ?? 0 };
  });
  return { id: n.powerId, text, rolls, cooldowns, lore: n.lore, tag: n.tag };
}

/** The tooltip model of one item (pure; deterministic). */
export function describeItem(item: ItemInstance): ItemDescription {
  const rarityLabel = RARITY_LABELS[item.rarity];
  const provenance = { ...item.acquired, sourceLabel: SOURCE_LABELS[item.acquired.source] };
  const base = baseDef(item.baseId);
  const baseMax = base ? base.maxSockets[item.baseTier - 1] : item.sockets.max;
  const common = {
    uid: item.uid, rarity: item.rarity, rarityLabel, baseId: item.baseId, itemLevel: item.itemLevel, requiredLevel: item.requiredLevel,
    sockets: { count: item.sockets.max, baseMax, glyphs: item.sockets.glyphs }, marks: { ...item.marks }, enhance: item.enhance,
    provenance, flags: { ...item.flags },
  };
  if (item.veiled) {
    return {
      ...common, title: VEILED_TITLE, veiled: true, baseName: null, namedId: null, kindLine: [], weapon: null, armour: null,
      block: null, implicits: [], drawbacks: [], affixes: [], power: null,
    };
  }
  const s = itemStatLines(item);
  const magic = item.rarity === 'magic';
  const kindLine: string[] = [];
  if (base) {
    kindLine.push(CATEGORY_LABELS[base.category], GRAIN_LABELS[base.grain]);
  }
  kindLine.push(`Item level ${item.itemLevel}`, `Requires Lv ${item.requiredLevel}`);
  const lines = s.lines.map((l) => describeLine(l, magic));
  return {
    ...common,
    title: itemTitle(item), veiled: false, baseName: base ? base.names[item.baseTier - 1] : null, namedId: item.namedId ?? null,
    kindLine,
    weapon: s.weapon ? { ...s.weapon, avg: Math.round(((s.weapon.min + s.weapon.max) / 2) * 10) / 10 } : null,
    armour: s.armour, block: s.block,
    implicits: lines.filter((l) => l.kind === 'implicit'),
    drawbacks: lines.filter((l) => l.kind === 'drawback'),
    affixes: lines.filter((l) => l.kind === 'affix'),
    power: describePower(item),
  };
}
