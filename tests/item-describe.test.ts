/**
 * Tooltip data model (SPEC §7.5; criterion 4, M2_PLAN §2.7 row 1). `describeItem` must show exactly what
 * `itemStatLines` computes (the one source of every number): values, tiers and ranges are compared line by line
 * for 40 fixed Common / Magic / Rare items generated from code (every Inc 1 base, item levels 1–19), and the
 * whole text rendering is pinned in `tests/fixtures/items/describe-40.snap.txt` (regenerate with
 * `npx vitest run tests/item-describe.test.ts -u` after an intended content or wording change, and review the
 * diff). The sample fixtures add the veiled, Legendary, Mythic and junk / favourite cases.
 *
 * Inc 2 extension (M2_PLAN §3.7 "item-describe snapshots extended", C4 "all 46 families and 62 affix families roll and
 * show exact tooltips"): every base of the Inc 2 pool as a Magic and a Rare, and every one of the 62 M2 affix families
 * placed on an eligible base (family 66, unreachable below item level 24, is hand-built at its first tier), checked line
 * by line and pinned in `tests/fixtures/items/describe-inc2.snap.txt`.
 */
import { describe, expect, it } from 'vitest';
import { Rng, hash32, hashString64 } from '../src/core/rng';
import { AFFIXES } from '../src/content/items/affixes';
import { INERT_NOTE, RARITY_LABELS, VEILED_TITLE } from '../src/content/items/names';
import { undrawable } from '../src/render/fx/charset';
import { affixRange, tierDef } from '../src/sim/items/affixes';
import { affixDef, baseDef, namedDef } from '../src/sim/items/catalog';
import { describeItem, fmtNum, itemTitle, rangeText } from '../src/sim/items/describe';
import type { ItemDescription } from '../src/sim/items/describe';
import { droppableBases, rollItem } from '../src/sim/items/roll';
import { itemStatLines } from '../src/sim/items/stats';
import type { ItemInstance, Rarity } from '../src/sim/items/types';
import { SAMPLE, sampleItems } from './fixtures/items/sample';

const SEED = 0x5ee7;
const RARITIES: readonly Rarity[] = ['common', 'magic', 'rare'];
const LEVELS = [1, 4, 7, 12, 15, 19, 9, 18];

/** The 40 fixed items: every Inc 1 base, Common / Magic / Rare in turn, item levels 1–19. */
function fixedItems(): ItemInstance[] {
  const bases = droppableBases('inc1');
  const out: ItemInstance[] = [];
  for (let k = 0; k < 40; k++) {
    const b = bases[k % bases.length];
    out.push(rollItem(new Rng(hash32(SEED, k)), {
      uid: hashString64(`describe:${k}`), rarity: RARITIES[k % 3], itemLevel: LEVELS[k % LEVELS.length], source: 'kill',
      areaId: 'courtyard', areaLevel: 2, heroLevel: 3, playSec: 60 * k, baseId: b.id,
      // Inc 2 W0: pinned to the Inc 1 pool, so these 40 fixed items (and the snapshot) do not move with ACTIVE_POOL.
      pool: 'inc1',
    }));
  }
  return out;
}

/** One plain-text block per item (the snapshot). */
function render(d: ItemDescription): string {
  const out: string[] = [`${d.uid}  ${d.title}  [${d.rarityLabel}]`];
  if (d.kindLine.length > 0) out.push(`  ${d.kindLine.join(' . ')}`);
  if (d.weapon) out.push(`  Weapon damage ${fmtNum(d.weapon.min)}-${fmtNum(d.weapon.max)} (avg ${fmtNum(d.weapon.avg)}) . ${d.weapon.attacksPerSec.toFixed(2)} attacks/s . reach ${fmtNum(d.weapon.reach)} . ${d.weapon.hands}H`);
  if (d.armour !== null) out.push(`  Armour ${fmtNum(d.armour)}`);
  if (d.block) out.push(`  Block ${fmtNum(d.block.chance * 100)}% / ${fmtNum(d.block.reduction * 100)}%`);
  for (const l of d.implicits) out.push(`  Implicit  ${l.text}${l.note ? ' ' + l.note : ''}`);
  for (const l of d.drawbacks) out.push(`  Drawback  ${l.text}${l.note ? ' ' + l.note : ''}`);
  for (const l of d.affixes) out.push(`  ${l.name ?? '?'}  T${l.tier}  ${l.text}  [${l.rangeText}${l.magic ? ' x1.3' : ''}]${l.note ? ' ' + l.note : ''}`);
  if (d.power) {
    out.push(`  Power  ${d.power.text}`);
    for (const r of d.power.rolls) out.push(`    ${r.key} ${fmtNum(r.value)} [${fmtNum(r.range[0])}-${fmtNum(r.range[1])}]`);
    for (const c of d.power.cooldowns) out.push(`    cooldown ${c.key} ${fmtNum(c.seconds)} s`);
  }
  out.push(`  Sockets ${d.sockets.count}/${d.sockets.baseMax} . Marks ${d.marks.left}/${d.marks.max} . Enhance +${d.enhance}`);
  out.push(`  Found . ${d.provenance.sourceLabel} . ${d.provenance.areaId} area ${d.provenance.areaLevel} . Lv ${d.provenance.heroLevel}`);
  return out.join('\n');
}

/** describe(item) shows exactly itemStatLines(item): values, tiers, ranges, inert notes, names, base numbers, header. */
function expectExactLines(item: ItemInstance): void {
    const s = itemStatLines(item);
    const d = describeItem(item);
    const all = [...d.implicits, ...d.drawbacks, ...d.affixes];
    expect(all.length).toBe(s.lines.length);
    for (const l of s.lines) {
      const m = all.find((x) => x.kind === l.kind && x.target === l.target && x.family === l.family);
      expect(m, `${l.kind} ${String(l.target)}`).toBeDefined();
      expect(m!.value).toBe(l.value);
      expect(m!.tier).toBe(l.tier);
      expect(m!.range).toEqual(l.range);
      expect(m!.inert).toBe(l.inert);
      expect(m!.note).toBe(l.inert ? INERT_NOTE : null);
    }
    // Affixes: one line each, in roll order, with the family's name, its tier and the exact roll range.
    expect(d.affixes.map((l) => l.family)).toEqual(item.affixes.map((a) => a.family));
    const base = baseDef(item.baseId)!;
    item.affixes.forEach((a, i) => {
      const fam = affixDef(a.family)!;
      const line = d.affixes[i];
      expect(line.name).toBe(fam.name);
      expect(line.tier).toBe(a.tier);
      expect(line.value).toBe(a.value);
      const range = affixRange(fam, tierDef(fam, a.tier)!, base.slotCode, item.rarity === 'magic');
      expect(line.range).toEqual(range);
      expect(a.value).toBeGreaterThanOrEqual(range[0]);
      expect(a.value).toBeLessThanOrEqual(range[1]);
      expect(line.magic).toBe(item.rarity === 'magic');
      expect(line.rangeText).toBe(rangeText(range, fam.unit));
    });
    // Base numbers.
    if (s.weapon) {
      expect(d.weapon).toMatchObject({ min: s.weapon.min, max: s.weapon.max, attacksPerSec: s.weapon.attacksPerSec, reach: s.weapon.reach, hands: s.weapon.hands });
      expect(d.weapon!.avg).toBe(Math.round(((s.weapon.min + s.weapon.max) / 2) * 10) / 10);
    } else expect(d.weapon).toBeNull();
    expect(d.armour).toBe(s.armour);
    expect(d.block).toEqual(s.block);
    // Header.
    expect(d.title).toBe(itemTitle(item));
    expect(d.rarityLabel).toBe(RARITY_LABELS[item.rarity]);
    expect(d.kindLine.slice(-2)).toEqual([`Item level ${item.itemLevel}`, `Requires Lv ${item.requiredLevel}`]);
    expect(d.sockets).toEqual({ count: item.sockets.max, baseMax: base.maxSockets[0], glyphs: item.sockets.glyphs });
}

describe('40 fixed Common / Magic / Rare items: describe = itemStatLines, line by line', () => {
  const items = fixedItems();

  it('covers every Inc 1 base, all three rarities and item levels 1 to 19', () => {
    expect(new Set(items.map((i) => i.baseId)).size).toBe(droppableBases('inc1').length);
    expect(new Set(items.map((i) => i.rarity))).toEqual(new Set(RARITIES));
    expect(Math.min(...items.map((i) => i.itemLevel))).toBe(1);
    expect(Math.max(...items.map((i) => i.itemLevel))).toBe(19);
    expect(items.some((i) => i.affixes.some((a) => a.tier === 4))).toBe(true);
  });

  it.each(fixedItems().map((it, k) => [k, it] as const))('item %i: values, tiers and ranges are exactly the stat lines', (_k, item) => {
    expectExactLines(item);
  });

  it('titles: Common and Rare use the tier-I base name; Magic is "<prefix> <base> <suffix>"', () => {
    for (const item of items) {
      const base = baseDef(item.baseId)!.names[0];
      if (item.rarity !== 'magic') { expect(itemTitle(item)).toBe(base); continue; }
      const p = item.affixes.map((a) => affixDef(a.family)!).find((f) => f.kind === 'prefix');
      const s = item.affixes.map((a) => affixDef(a.family)!).find((f) => f.kind === 'suffix');
      expect(itemTitle(item)).toBe([p?.name, base, s?.name].filter(Boolean).join(' '));
    }
  });

  it('every displayed string is drawable by FONT_LABEL (ASCII; ranges use "-")', () => {
    for (const item of items) {
      const d = describeItem(item);
      const strings = [d.title, d.rarityLabel, ...d.kindLine, ...[...d.implicits, ...d.drawbacks, ...d.affixes].flatMap((l) => [l.text, l.rangeText ?? '', l.note ?? '', l.name ?? ''])];
      for (const s of strings) expect(undrawable(s), s).toEqual([]);
    }
  });

  it('local lines read as the SPEC §7.5 wording', () => {
    const item = SAMPLE.magicGreatsword;
    const d = describeItem(item as ItemInstance);
    expect(d.title).toBe('Grave-forged Rusted Greatsword of Slaughter');
    expect(d.kindLine).toEqual(['Two-handed', 'Iron', 'Item level 7', 'Requires Lv 4']);
    expect(d.weapon).toMatchObject({ min: 19.6, max: 32.7, avg: 26.2, attacksPerSec: 1, reach: 2.3 });
    expect(d.affixes.map((l) => [l.name, l.tier, l.text, l.rangeText])).toEqual([
      ['Grave-forged', 5, '+27% weapon damage (this item)', '20-33%'],
      ['of Slaughter', 5, '+0.09 critical multiplier', '0.07-0.1'],
    ]);
    expect(d.implicits.map((l) => l.text)).toEqual(['+8% area of effect']);
    expect(d.drawbacks.map((l) => l.text)).toEqual(['-5% stagger power']);
  });

  it('range text: "20-33%", a fixed tier "1", a lowering family as magnitudes "4-6%"', () => {
    expect(rangeText([20, 33], 'pct')).toBe('20-33%');
    expect(rangeText([0.07, 0.1], 'multi')).toBe('0.07-0.1');
    expect(rangeText([1, 1], 'flat')).toBe('1');
    expect(rangeText([-6, -4], 'pct')).toBe('4-6%');
  });

  it('is pure: describing twice gives the same model and never mutates the item', () => {
    for (const item of items) {
      const before = JSON.stringify(item);
      expect(describeItem(item)).toEqual(describeItem(item));
      expect(JSON.stringify(item)).toBe(before);
    }
  });

  it('matches the committed text snapshot (tests/fixtures/items/describe-40.snap.txt)', async () => {
    const text = items.map((i) => render(describeItem(i))).join('\n\n') + '\n';
    await expect(text).toMatchFileSnapshot('./fixtures/items/describe-40.snap.txt');
  });
});

describe('sample fixtures (veiled, named, flags)', () => {
  const samples = sampleItems();

  it('a veiled relic shows only "Veiled relic" and its rarity (SPEC §7.5)', () => {
    const v = samples.find((i) => i.veiled)!;
    const d = describeItem(v);
    expect(d.title).toBe(VEILED_TITLE);
    expect(d.rarityLabel).toBe('Legendary');
    expect(d).toMatchObject({ veiled: true, baseName: null, namedId: null, kindLine: [], weapon: null, armour: null, block: null, implicits: [], drawbacks: [], affixes: [], power: null });
    expect(itemTitle(v)).toBe(VEILED_TITLE);
  });

  it('named items: the power template is filled with the rolled values; every roll carries its range; lore and cooldowns', () => {
    for (const item of samples.filter((i) => i.namedId && !i.veiled)) {
      const n = namedDef(item.namedId!)!;
      const d = describeItem(item);
      expect(d.title).toBe(n.name);
      expect(d.power).not.toBeNull();
      expect(d.power!.text).not.toMatch(/\{\w+\}/);
      expect(d.power!.rolls.map((r) => r.key).sort()).toEqual(Object.keys(n.power.rolls).sort());
      for (const r of d.power!.rolls) {
        expect(r.range).toEqual(n.power.rolls[r.key].range);
        expect(r.value).toBe(item.powerRolls?.[r.key] ?? n.power.rolls[r.key].range[0]);
      }
      expect(d.power!.cooldowns.map((c) => c.key).sort()).toEqual(Object.keys(n.power.cooldowns).sort());
      expect(d.power!.lore).toBe(n.lore);
      expect(undrawable(d.title)).toEqual([]);
    }
  });

  it('flags and provenance pass through unchanged', () => {
    for (const item of samples) {
      const d = describeItem(item);
      expect(d.flags).toEqual(item.flags);
      expect(d.marks).toEqual(item.marks);
      expect(d.provenance).toMatchObject(item.acquired);
      expect(d.itemLevel).toBe(item.itemLevel);
      expect(d.requiredLevel).toBe(item.requiredLevel);
    }
  });

  it('an inert stat carries the grey note (Linen Wraps: cast speed)', () => {
    const wraps = rollItem(new Rng(3), { uid: 'inertnote00001', rarity: 'common', itemLevel: 3, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 2, playSec: 0, baseId: 'wraps' });
    const d = describeItem(wraps);
    const cs = d.implicits.find((l) => l.target === 'castSpeed')!;
    expect(cs.inert).toBe(true);
    expect(cs.note).toBe(INERT_NOTE);
    expect(d.implicits.find((l) => l.target === 'critChance')!.note).toBeNull();
  });
});

// ───────────────────────────── Inc 2: all 46 bases and all 62 M2 affix families ─────────────────────────────

const SEED_INC2 = 0x1c2d;

/** The eligible base for a forced family: the first Inc 2 base whose slot code the family allows. */
function baseForFamily(familyId: string): string {
  const f = affixDef(familyId)!;
  return droppableBases('inc2').find((b) => f.slots.includes(b.slotCode))!.id;
}

/** Every Inc 2 base as a Magic and a Rare, then one Rare per M2 affix family with that family placed first. */
function inc2Items(): ItemInstance[] {
  const out: ItemInstance[] = [];
  const bases = droppableBases('inc2');
  bases.forEach((b, k) => {
    (['magic', 'rare'] as const).forEach((rarity, j) => {
      out.push(rollItem(new Rng(hash32(SEED_INC2, k, j)), {
        uid: hashString64(`describe-inc2:${b.id}:${rarity}`), rarity, itemLevel: LEVELS[(k + j) % LEVELS.length], source: 'chest',
        areaId: 'ossuary', areaLevel: 4, heroLevel: 6, playSec: 600 + 30 * k, descent: 1, floor: 3, baseId: b.id, pool: 'inc2',
      }));
    });
  });
  for (const f of AFFIXES) {
    if (f.doc === 66) continue; // below item level 24 it never rolls: hand-built below
    out.push(rollItem(new Rng(hash32(SEED_INC2, f.doc, 7)), {
      uid: hashString64(`describe-inc2:family:${f.id}`), rarity: 'rare', itemLevel: 19, source: 'elite', areaId: 'ossuary',
      areaLevel: 16, heroLevel: 18, playSec: 5400, descent: 5, floor: 3, baseId: baseForFamily(f.id), pool: 'inc2', affixFamilies: [f.id],
    }));
  }
  // Family 66 (of the Second Step): its lowest tier (T3) unlocks at item level 24, so it is built by hand there.
  const boots = rollItem(new Rng(hash32(SEED_INC2, 66)), {
    uid: hashString64('describe-inc2:family:of_the_second_step'), rarity: 'magic', itemLevel: 19, source: 'debug', areaId: 'ossuary',
    areaLevel: 16, heroLevel: 18, playSec: 5400, baseId: baseForFamily('of_the_second_step'), pool: 'inc2',
  });
  out.push({ ...boots, itemLevel: 24, requiredLevel: 21, affixes: [{ family: 'of_the_second_step', tier: 3, value: 1 }] });
  return out;
}

describe('Inc 2: every base and every M2 affix family shows an exact tooltip (C4)', () => {
  const items = inc2Items();

  it('covers all 46 bases (Magic and Rare) and all 62 M2 affix families', () => {
    expect(droppableBases('inc2')).toHaveLength(46);
    expect(new Set(items.map((i) => i.baseId)).size).toBe(46);
    const fams = new Set(items.flatMap((i) => i.affixes.map((a) => a.family)));
    expect(AFFIXES).toHaveLength(62);
    for (const f of AFFIXES) expect(fams.has(f.id), f.id).toBe(true);
    // Each forced family landed first on its item (affixFamilies places it first when eligible).
    for (const f of AFFIXES) expect(items.some((i) => i.affixes[0]?.family === f.id), f.id).toBe(true);
  });

  it.each(inc2Items().map((it) => [`${it.baseId} ${it.rarity} ${it.affixes[0]?.family ?? ''}`, it] as const))('%s: describe = itemStatLines', (_n, item) => {
    expectExactLines(item);
  });

  it('every displayed string is drawable (FONT_LABEL)', () => {
    for (const item of items) {
      const d = describeItem(item);
      const strings = [d.title, ...d.kindLine, ...[...d.implicits, ...d.drawbacks, ...d.affixes].flatMap((l) => [l.text, l.rangeText ?? '', l.note ?? '', l.name ?? ''])];
      for (const s of strings) expect(undrawable(s), s).toEqual([]);
    }
  });

  it('the Inc 2 lines read as written: added damage, thorns, cost reduction, damage vs elites, flask charge, inert hafts', () => {
    const text = (id: string): string => describeItem(items.find((i) => i.affixes[0]?.family === id)!).affixes[0].text;
    expect(text('smouldering')).toMatch(/^Adds \d+(\.\d+)?-\d+ fire damage to attacks$/);
    expect(text('thorned')).toMatch(/^\+\d+ thorns damage$/);
    expect(text('of_austerity')).toMatch(/^-\d+% Rage cost of abilities$/);
    expect(text('crownbreakers')).toMatch(/^\+\d+% damage to elites and bosses$/);
    expect(text('of_the_deep_flask')).toBe('+1 flask charge');
    const bow = describeItem(items.find((i) => i.baseId === 'bow')!);
    expect(bow.implicits.find((l) => l.target === 'projectileSpeed')!.note).toBe(INERT_NOTE);
    const axe = describeItem(items.find((i) => i.baseId === 'great_axe')!);
    expect(axe.implicits.map((l) => l.text)).toEqual(['+0.2 critical multiplier', '+10% chance to Bleed']);
    expect(axe.implicits.every((l) => l.note === null)).toBe(true);
  });

  it('matches the committed text snapshot (tests/fixtures/items/describe-inc2.snap.txt)', async () => {
    const text = items.map((i) => render(describeItem(i))).join('\n\n') + '\n';
    await expect(text).toMatchFileSnapshot('./fixtures/items/describe-inc2.snap.txt');
  });
});
