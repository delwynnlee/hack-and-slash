/**
 * Inc 3 (SPEC §7.5, C4; M2_PLAN §4.7 "Named tooltips show power values, ranges, every cooldown, lore"): the Legendary /
 * Mythic tooltip over the 15 named fixtures (tests/fixtures/items/sampleNamed.ts, one per NamedItemDef, frozen from the
 * real roller). Every number on the card is describe's: each rolled value with its range inline where the template names
 * it, every cooldown (a rolled one with its range), the lore; the affix lines are the stat lines as for every item. The
 * whole typeset text is snapshotted (regenerate with `npx vitest run tests/ui-named-tooltip.test.ts -u` after an intended
 * content or wording change and review the diff). A veiled named item shows only "Veiled relic · Legendary".
 */
import { describe, expect, it } from 'vitest';
import { allNamed, namedDef } from '../src/sim/items/catalog';
import { describeItem, fmtNum } from '../src/sim/items/describe';
import { itemStatLines } from '../src/sim/items/stats';
import { COOLDOWN_LABELS, COOLDOWNS_LABEL, RARITY_SHAPE, tooltipModel, tooltipText } from '../src/ui/items/tooltip';
import { SAMPLE_NAMED_NAMES, sampleNamedItem, sampleNamedItems, veiledNamedItem } from './fixtures/items/sampleNamed';

const ITEMS = sampleNamedItems();
const lohi = (r: readonly [number, number]): [string, string] => [fmtNum(Math.min(r[0], r[1])), fmtNum(Math.max(r[0], r[1]))];

describe('named tooltip: the 15 fixtures, every number from describeItem', () => {
  it('the fixtures cover every named def once (14 Legendaries + the Mythic)', () => {
    expect(new Set(ITEMS.map((i) => i.namedId))).toEqual(new Set(allNamed().map((n) => n.id)));
    expect(ITEMS.filter((i) => i.rarity === 'mythic').length).toBe(1);
  });

  it.each(SAMPLE_NAMED_NAMES.map((n) => [n] as const))('%s: power text with every rolled value and its range, every cooldown, lore', (name) => {
    const item = sampleNamedItem(name);
    const d = describeItem(item);
    const m = tooltipModel(item, 20);
    const def = namedDef(item.namedId!)!;
    expect(m.title).toBe(def.name);
    expect(m.shape).toBe(RARITY_SHAPE[item.rarity]);
    expect(m.power).not.toBeNull();
    const p = m.power!;
    // Every roll appears once inline, as "<value><unit> [<lo>–<hi><unit>]"; no roll is left off the card.
    for (const r of d.power!.rolls) {
      const part = p.parts.find((x) => x.roll?.key === r.key);
      const listed = p.rolls.find((x) => x.includes(fmtNum(r.value)));
      expect(part ?? listed, r.key).toBeDefined();
      const [lo, hi] = lohi(r.range);
      if (part) {
        expect(part.roll!.value.startsWith(fmtNum(r.value)), r.key).toBe(true);
        expect(part.roll!.range, r.key).toMatch(new RegExp(`^\\[${lo.replace('.', '\\.')}–${hi.replace('.', '\\.')}( s|%)?\\]$`));
        expect(p.text).toContain(part.text);
      }
    }
    // No placeholder survives; the text is the describe text with ranges added (same words otherwise).
    expect(p.text).not.toMatch(/[{}]/);
    const stripped = p.text.replace(/ \[[^\]]+\]/g, '').replace(/×/g, 'x').replace(/−/g, '-');
    expect(stripped).toBe(d.power!.text);
    // Every cooldown by name with its seconds; a rolled cooldown also with its range.
    expect(p.cooldowns.length).toBe(d.power!.cooldowns.length);
    d.power!.cooldowns.forEach((c, i) => {
      const label = COOLDOWN_LABELS[c.key];
      expect(label, `label for cooldown ${c.key}`).toBeDefined();
      expect(p.cooldowns[i].startsWith(`${label} ${fmtNum(c.seconds)} s`)).toBe(true);
      const spec = def.power.cooldowns[c.key];
      if (typeof spec !== 'number') expect(p.cooldowns[i]).toContain(`[${lohi(def.power.rolls[spec.roll].range).join('–')} s]`);
    });
    expect(p.lore).toBe(def.lore);
    // The affix lines are the item's stat lines, as for every other rarity.
    expect(m.affixes.length).toBe(itemStatLines(item).lines.filter((l) => l.kind === 'affix').length);
    const t = tooltipText(m);
    expect(t).not.toContain('undefined');
    expect(t).not.toContain('NaN');
    if (p.cooldowns.length > 0) expect(t).toContain(`${COOLDOWNS_LABEL} · ${p.cooldowns.join(' · ')}`);
    expect(t).toContain(`"${def.lore}"`);
  });

  it('SPEC §7.5 shapes: "124% [120–160%]" (Thunder), a rolled cooldown "36 s [30–40 s]", "×1.26 [1.2–1.4]"', () => {
    const storm = tooltipModel(sampleNamedItem('stormSworn'), 20).power!;
    expect(storm.text).toContain('for 124% [120–160%] of weapon average as lightning');
    expect(storm.cooldowns).toEqual(['Thunder 0.6 s']);
    const bastion = tooltipModel(sampleNamedItem('lastBastion'), 20).power!;
    expect(bastion.text).toContain('Cooldown 36 s [30–40 s].');
    expect(bastion.text).toContain('−60% damage from the front');
    expect(bastion.cooldowns).toEqual(['Bastion 36 s [30–40 s]']);
    const hunger = tooltipModel(sampleNamedItem('ninefoldHunger'), 20).power!;
    expect(hunger.text).toContain('instantly ×1.26 [1.2–1.4].');
    const martyr = tooltipModel(sampleNamedItem('lastMartyr'), 20);
    expect(martyr.rarityLabel).toBe('Mythic');
    expect(martyr.shape).toBe('halo');
    expect(martyr.power!.cooldowns).toEqual(['Last Rite 117 s [90–120 s]']);
  });

  it('a power with no rolls and no cooldowns (Mantle of the Ceaseless Gale) still shows its text and lore', () => {
    const gale = SAMPLE_NAMED_NAMES.map((n) => sampleNamedItem(n)).find((i) => i.namedId === 'ceaseless_gale')!;
    const p = tooltipModel(gale, 20).power!;
    expect(p.parts.every((x) => !x.roll)).toBe(true);
    expect(p.cooldowns).toEqual([]);
    expect(tooltipText(tooltipModel(gale, 20))).not.toContain(COOLDOWNS_LABEL);
  });

  it('typeset text of the 15 named items (snapshot)', () => {
    expect(ITEMS.map((it) => tooltipText(tooltipModel(it, 12))).join('\n\n')).toMatchSnapshot();
  });
});

describe('named tooltip: veiled', () => {
  it.each(SAMPLE_NAMED_NAMES.map((n) => [n] as const))('%s veiled: only "Veiled relic" and its rarity', (name) => {
    const m = tooltipModel(veiledNamedItem(name), 20);
    expect(m.title).toBe('Veiled relic');
    expect(m.power).toBeNull();
    expect(m.affixes.length + m.implicits.length + m.drawbacks.length).toBe(0);
    expect(tooltipText(m).split('\n')[0]).toMatch(/^Veiled relic {2}\[(LEGENDARY flame|MYTHIC halo)\]$/);
  });
});
