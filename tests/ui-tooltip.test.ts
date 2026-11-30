/**
 * Tooltip strings (SPEC §7.5; criterion C4, M2_PLAN §2.7 row 1): for 40 fixed Common / Magic / Rare items generated
 * from code (every Inc 1 base, item levels 1–19; the same generator as tests/item-describe.test.ts), every value,
 * range and tier the tooltip shows is checked against `itemStatLines` (the one source of what `itemModifiers`
 * applies), and the whole typeset text is snapshotted (tests/__snapshots__/ui-tooltip.test.ts.snap; regenerate with
 * `npx vitest run tests/ui-tooltip.test.ts -u` after an intended content or wording change and review the diff).
 */
import { describe, expect, it } from 'vitest';
import { Rng, hash32, hashString64 } from '../src/core/rng';
import { fmtNum, rangeText } from '../src/sim/items/describe';
import { droppableBases, rollItem } from '../src/sim/items/roll';
import { itemStatLines } from '../src/sim/items/stats';
import type { ItemInstance, Rarity } from '../src/sim/items/types';
import { POTENCY_TEXT, RARITY_SHAPE, tooltipModel, tooltipText, typeset } from '../src/ui/items/tooltip';
import { sampleItem, sampleItems } from './fixtures/items/sample';
import { sampleInc2Items } from './fixtures/items/sampleInc2';

const SEED = 0x5ee7;
const RARITIES: readonly Rarity[] = ['common', 'magic', 'rare'];
const LEVELS = [1, 4, 7, 12, 15, 19, 9, 18];

/** The 40 fixed items (identical to tests/item-describe.test.ts fixedItems). */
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

const ITEMS = fixedItems();

describe('tooltip: 40 fixed items, every number from itemStatLines', () => {
  it('the set covers every Inc 1 base, all three rarities and item levels 1 to 19', () => {
    expect(new Set(ITEMS.map((i) => i.baseId)).size).toBe(droppableBases('inc1').length);
    expect(new Set(ITEMS.map((i) => i.rarity))).toEqual(new Set(RARITIES));
    expect(Math.min(...ITEMS.map((i) => i.itemLevel))).toBe(1);
    expect(Math.max(...ITEMS.map((i) => i.itemLevel))).toBe(19);
  });

  it.each(ITEMS.map((it, k) => [k, it] as const))('item %i: values, ranges and tiers are exactly the stat lines', (_k, item) => {
    const s = itemStatLines(item);
    const m = tooltipModel(item, 20);
    const magic = item.rarity === 'magic';
    const shown = { implicit: m.implicits, drawback: m.drawbacks, affix: m.affixes } as const;
    for (const kind of ['implicit', 'drawback', 'affix'] as const) {
      const src = s.lines.filter((l) => l.kind === kind);
      const lines = shown[kind];
      expect(lines.length, kind).toBe(src.length);
      src.forEach((l, i) => {
        const t = lines[i];
        // The value is on screen with no rounding away (decimals follow the family step).
        const shownValue = l.target === 'weaponFlat' ? fmtNum(l.value) : fmtNum(Math.abs(l.value));
        expect(t.value, `${kind} ${String(l.target)}`).toContain(shownValue);
        if (l.value < 0 && l.target !== 'weaponFlat') expect(t.value.startsWith('−')).toBe(true);
        if (l.value > 0 && l.unit !== 'flat') expect(t.value.startsWith('+')).toBe(true);
        expect(t.tier).toBe(l.tier === null ? null : `T${l.tier}`);
        // Magic ranges already include the ×1.3 potency: noted once on the rarity line, not per row (Inc 1 fixer).
        expect(t.range).toBe(l.range === null ? null : `[${typeset(rangeText(l.range, l.unit))}]`);
        expect(t.note !== null).toBe(l.inert);
      });
    }
    expect(m.potency).toBe(magic && s.lines.some((l) => l.kind === 'affix' && l.range !== null) ? POTENCY_TEXT : null);
    if (s.weapon) {
      for (const part of [fmtNum(s.weapon.min), fmtNum(s.weapon.max), s.weapon.attacksPerSec.toFixed(2)]) expect(m.base).toContain(part);
      // No reach in Inc 1: Grave Cleave keeps one radius for every weapon until WeaponFeel lands (Inc 2).
      expect(m.base).not.toContain('reach');
    }
    if (s.armour !== null) expect(m.base).toContain(`Armour ${fmtNum(s.armour)}`);
    if (!s.weapon && s.armour === null && !s.block) expect(m.base).toBeNull();
    expect(m.kind).toContain(`Item level ${item.itemLevel}`);
    expect(m.kind).toContain(`Requires Lv ${item.requiredLevel}`);
    expect(m.shape).toBe(RARITY_SHAPE[item.rarity]);
    expect(m.found).toContain('Ashen Courtyard');
  });

  it('typeset text of the 40 items (snapshot)', () => {
    expect(ITEMS.map((it) => tooltipText(tooltipModel(it, 3))).join('\n\n')).toMatchSnapshot();
  });
});

describe('tooltip: special cases', () => {
  it('ranges use en dashes and negatives a true minus; words keep their hyphens', () => {
    expect(typeset('Adds 2-4 weapon damage')).toBe('Adds 2–4 weapon damage');
    expect(typeset('-5% stagger power')).toBe('−5% stagger power');
    expect(typeset('20-33%')).toBe('20–33%');
    expect(typeset('Two-handed')).toBe('Two-handed');
    expect(typeset('[0.07-0.1]')).toBe('[0.07–0.1]');
  });

  it('marks an unmet required level', () => {
    const it = ITEMS.find((i) => i.requiredLevel > 3)!;
    expect(tooltipModel(it, 3).levelUnmet).toBe(true);
    expect(tooltipModel(it, it.requiredLevel).levelUnmet).toBe(false);
  });

  it('a veiled item shows only "Veiled relic" and its rarity', () => {
    const veiled = sampleItems().find((i) => i.veiled)!;
    const m = tooltipModel(veiled, 6);
    expect(m.title).toBe('Veiled relic');
    expect(m.rarityLabel).toBe('Legendary');
    expect(m.affixes.length + m.implicits.length + m.drawbacks.length).toBe(0);
    expect(m.base).toBeNull();
    expect(m.power).toBeNull();
  });

  it('the starter kit reads as starting gear; sockets and marks are listed', () => {
    expect(tooltipModel(sampleItem('starter'), 1).found).toBe('Starting gear');
    const helm = tooltipModel(sampleItem('maxSocketHelm'), 6);
    expect(helm.footer).toContain('Sockets ○ (no glyphs found yet)');
    const magic = tooltipModel(sampleItem('magicGreatsword'), 6);
    expect(magic.footer).toContain('Marks 6/6');
  });

  it('every sample fixture renders (Legendary and Mythic included)', () => {
    for (const it of sampleItems()) {
      const t = tooltipText(tooltipModel(it, 6));
      expect(t.length).toBeGreaterThan(10);
      expect(t).not.toContain('undefined');
      expect(t).not.toContain('NaN');
    }
  });
});

// ───────────── Inc 2 (hand-off §2 E): the 11 Inc 2 sample items (tests/fixtures/items/sampleInc2.ts) ─────────────
// One-hander + shield, haft weapons, added damage, thorns, deep flask, damage vs elites, cost reduction and Enhance
// +3 / +10, all found in the Ossuary. Every line is checked against itemStatLines like the 40 above, and the text is
// snapshotted. Re-take after A's Inc 2 tooltip lines land (`npx vitest run tests/ui-tooltip.test.ts -u`), reviewing that
// only these items' new stat wording / the returning reach line moved.
describe('tooltip: Inc 2 items (Ossuary finds, new stats, Enhance)', () => {
  const INC2 = sampleInc2Items();

  it.each(INC2.map((it) => [it.uid, it] as const))('%s: every line is a stat line, no undefined / NaN, Ossuary provenance', (_uid, item) => {
    const s = itemStatLines(item);
    const m = tooltipModel(item, 20);
    expect(m.implicits.length).toBe(s.lines.filter((l) => l.kind === 'implicit').length);
    expect(m.affixes.length).toBe(s.lines.filter((l) => l.kind === 'affix').length);
    expect(m.drawbacks.length).toBe(s.lines.filter((l) => l.kind === 'drawback').length);
    if (s.weapon) for (const part of [fmtNum(s.weapon.min), fmtNum(s.weapon.max)]) expect(m.base).toContain(part);
    if (s.armour !== null) expect(m.base).toContain(`Armour ${fmtNum(s.armour)}`);
    expect(m.footer).toContain(`Enhance +${item.enhance}`);
    expect(m.found).toMatch(/^Found · Ossuary [IV]+, floor \d/);
    const t = tooltipText(m);
    expect(t).not.toContain('undefined');
    expect(t).not.toContain('NaN');
  });

  it('Enhance raises the base line (+3 % per level): +3 vs the same item at +0', () => {
    const e3 = INC2.find((i) => i.enhance === 3)!;
    const s0 = itemStatLines({ ...e3, enhance: 0 }).weapon!, s3 = itemStatLines(e3).weapon!;
    expect(s3.max).toBeGreaterThan(s0.max);
    expect(tooltipModel(e3, 6).base).toContain(fmtNum(s3.max));
  });

  it('typeset text of the 11 Inc 2 items (snapshot)', () => {
    expect(INC2.map((it) => tooltipText(tooltipModel(it, 8))).join('\n\n')).toMatchSnapshot();
  });
});
