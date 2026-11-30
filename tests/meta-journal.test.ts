/**
 * Journal data recording (SPEC §7.10: "Data is recorded from Inc 2; the screen ships in Inc 4"; M2_PLAN §3.3 C). Owner: C.
 * meta/journal.ts (pure) and its two feeds in ProfileService: every item the hero takes (bases, the best affix tier per
 * family, named counts), glyph pickups, and the attached world's kill counts folded into the bestiary as deltas.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createProfileService } from '../src/app/profile/ProfileService';
import { foldBestiary, recordGlyphFound, recordItemFound } from '../src/meta/journal';
import { newAccountDoc } from '../src/meta/profile';
import { createAccountStore } from '../src/persist/account';
import { MemoryStorage } from '../src/persist/storage';
import { rollItem } from '../src/sim/items/roll';
import type { ItemInstance } from '../src/sim/items/types';
import { sampleInc2Item } from './fixtures/items/sampleInc2';

const j0 = () => newAccountDoc().journal;

describe('meta/journal.ts', () => {
  it('an item found: its base, the best (lowest) tier per affix family, named counts; nothing new → the same journal', () => {
    const axe = sampleInc2Item('crownbreakerAxe');
    const amulet = sampleInc2Item('costReductionAmulet');
    let j = recordItemFound(j0(), axe);
    expect(j.bases).toEqual({ great_axe: 1 });
    expect(j.affixBest).toEqual({ crownbreakers: 4, grave_forged: 5, of_the_keen_eye: 5, of_slaughter: 5 });
    j = recordItemFound(j, amulet);
    // crownbreakers T5 on the amulet does not replace the axe's T4.
    expect(j.affixBest.crownbreakers).toBe(4);
    expect(j.affixBest.of_austerity).toBe(5);
    expect(recordItemFound(j, axe)).toBe(j);
    const named: ItemInstance = { ...axe, uid: 'named00000001', namedId: 'some_named_item' };
    const k = recordItemFound(recordItemFound(j, named), { ...named, uid: 'named00000002' });
    expect(k.named).toEqual({ some_named_item: 2 });
    expect(j0().bases).toEqual({});
  });

  it('a glyph found once; the bestiary folds a world\'s cumulative kills as deltas', () => {
    const g = recordGlyphFound(j0(), 'vael');
    expect(g.glyphs).toEqual({ vael: 1 });
    expect(recordGlyphFound(g, 'vael')).toBe(g);
    let f = foldBestiary(j0(), { husk: 3 }, {});
    expect([f.journal.bestiary, f.folded]).toEqual([{ husk: 3 }, { husk: 3 }]);
    f = foldBestiary(f.journal, { husk: 5, gorehound: 1, bad: Number.NaN }, f.folded);
    expect(f.journal.bestiary).toEqual({ husk: 5, gorehound: 1 });
    const same = foldBestiary(f.journal, { husk: 5, gorehound: 1 }, f.folded);
    expect(same.journal).toBe(f.journal);
    // A new world starts at {}: its kills add up.
    expect(foldBestiary(f.journal, { husk: 2 }, {}).journal.bestiary).toEqual({ husk: 7, gorehound: 1 });
  });
});

describe('ProfileService records the journal', () => {
  it('pickups and the world\'s kills reach AccountDoc.journal at the next account write', () => {
    const s = new MemoryStorage();
    const p = createProfileService({ storage: s, now: () => 1, clock: () => 0, seed: () => 4 });
    p.load();
    const info = p.beginRun('courtyard');
    let kills: Record<string, number> = {};
    p.attachWorld({ ledger: () => info.ledger, hero: () => ({ level: 1, xp: 0 }), kills: () => kills });
    const boots = rollItem(new Rng(2), { uid: 'jrnl0000000001', rarity: 'magic', itemLevel: 3, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 1, playSec: 1, baseId: 'riding_boots' });
    p.lootSink().tryTakeItem(boots);
    p.lootSink().addGlyph('morrah');
    kills = { husk: 4, ash_cultist: 1 };
    p.savePoint('roomClear');
    for (let i = 0; i < 4; i++) p.pump();
    const stored = createAccountStore({ storage: s }).load()!.journal;
    expect(stored.bases).toEqual({ riding_boots: 1 });
    expect(Object.keys(stored.affixBest).sort()).toEqual(boots.affixes.map((a) => a.family).sort());
    expect(stored.glyphs).toEqual({ morrah: 1 });
    expect(stored.bestiary).toEqual({ husk: 4, ash_cultist: 1 });
    // Later kills of the same world add only the delta; the next world starts afresh.
    kills = { husk: 6, ash_cultist: 1 };
    p.attachWorld(null);
    p.attachWorld({ ledger: () => info.ledger, hero: () => ({ level: 1, xp: 0 }), kills: () => ({ husk: 1 }) });
    p.savePoint('runEnd');
    expect(createAccountStore({ storage: s }).load()!.journal.bestiary).toEqual({ husk: 7, ash_cultist: 1 });
  });
});
