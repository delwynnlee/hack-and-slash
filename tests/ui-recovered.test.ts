/**
 * Inc 2 "recovered items under Worn" (SPEC §7.4, §8.5; M2_PLAN §3.3 E) on C's fixture `recoveredProfileView` (three Inc 2
 * items rescued from a version mismatch): the Worn view lists the 10 worn slots, then the recovered items from row 3;
 * each offers **Take** (disabled "Bag full" when the bag is full); the Forge never enhances or salvages them.
 */
import { describe, expect, it } from 'vitest';
import { BAG_SIZE } from '../src/meta/types';
import { forgeCells } from '../src/ui/expedition/forge';
import { primaryAction } from '../src/ui/items/compare';
import { gridCells, RECOVERED_FIRST_CELL } from '../src/ui/items/grid';
import { recoveredProfileView } from './fixtures/profileView';

describe('recovered items under Worn', () => {
  const v = recoveredProfileView();

  it('the Worn view lists them from row 3 in order; the bag views never do', () => {
    const cells = gridCells(v, 'worn');
    const rec = cells.filter((c) => c.source === 'recovered');
    expect(rec.map((c) => c.uid)).toEqual(v.recovered.map((i) => i.uid));
    expect(rec[0].index).toBe(RECOVERED_FIRST_CELL);
    expect(gridCells(v, 'all').some((c) => c.source === 'recovered')).toBe(false);
  });

  it('each offers Take; a full bag disables it with the reason', () => {
    for (const it of v.recovered) expect(primaryAction(v, it.uid)).toMatchObject({ kind: 'take', label: 'Take', reason: null });
    const full = { ...v, bag: Array.from({ length: BAG_SIZE }, (_, k) => v.bag[k] ?? v.bag.find((c) => c !== null)!) };
    expect(primaryAction(full, v.recovered[0].uid)).toMatchObject({ kind: 'take', reason: 'Bag full' });
  });

  it('the Forge shows them but never selects them (Take them first)', () => {
    const rec = forgeCells(v, 'enhance', 'worn').filter((c) => c.source === 'recovered');
    expect(rec).toHaveLength(3);
    expect(rec.every((c) => !c.selectable && c.reason === 'Take it from the inventory first')).toBe(true);
    expect(forgeCells(v, 'salvage', 'bag').some((c) => c.source === 'recovered')).toBe(false);
  });
});
