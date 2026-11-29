/**
 * Compare block and the contextual Primary action (SPEC §7.4; criterion C5), on the hand-written fixture profile:
 * delta wording, verdict markers, two-hander "Unequips", the ring pair with per-slot deltas, Equip disabled with the
 * reason for items above the hero's level, Unequip / weapon rule, and the SPEC §9 C7 decision rule (mixed at ±1 %).
 */
import { describe, expect, it } from 'vitest';
import type { CompareModel } from '../src/meta/types';
import {
  compareBlock, decisionText, deltaTone, formatDelta, isDecision, primaryAction, ringDeltaLabel, VERDICT_MARK,
} from '../src/ui/items/compare';
import { sampleItem } from './fixtures/items/sample';
import { sampleProfileView } from './fixtures/profileView';

const view = sampleProfileView();
const uidOf = (baseId: string): string => view.bag.find((c) => c?.baseId === baseId)!.uid;
const bagByRarity = (pred: (i: NonNullable<(typeof view.bag)[number]>) => boolean): string => view.bag.find((c) => c && pred(c))!.uid;

describe('delta wording', () => {
  it('one decimal below 10 %, whole numbers from 10 %, true minus, +0.0 % for nothing', () => {
    expect(formatDelta(0.49)).toBe('+49%');
    expect(formatDelta(0.061)).toBe('+6.1%');
    expect(formatDelta(-0.012)).toBe('−1.2%');
    expect(formatDelta(0)).toBe('+0.0%');
    expect(formatDelta(-0.0001)).toBe('+0.0%');
    expect(formatDelta(-0.31)).toBe('−31%');
    expect(formatDelta(Number.NaN)).toBe('+0.0%');
  });

  it('tones and verdict marks', () => {
    expect(deltaTone(0.03)).toBe('up');
    expect(deltaTone(-0.03)).toBe('down');
    expect(deltaTone(0.001)).toBe('flat');
    // below the ▲ threshold a delta is grey, not red / green (Inc 1 fixer)
    expect(deltaTone(-0.006)).toBe('flat');
    expect(deltaTone(0.029)).toBe('flat');
    expect(deltaTone(-0.031)).toBe('down');
    expect(VERDICT_MARK).toEqual({ upgrade: '▲', mixed: '▲▼', downgrade: '▼', same: '' });
  });
});

describe('compare block', () => {
  it('names what it replaces and formats both axes', () => {
    const c = view.compare(bagByRarity((i) => i.rarity === 'rare' && view.compare(i.uid)?.slot === 'weapon'))!;
    const b = compareBlock(c);
    expect(b.against.startsWith('vs equipped ')).toBe(true);
    expect(b.against).toContain('item level');
    expect(b.strike.text).toBe(formatDelta(c.strikeDelta));
    expect(b.toughness.text).toBe(formatDelta(c.toughnessDelta));
    expect(b.mark).toBe(VERDICT_MARK[c.verdict]);
  });

  it('an empty slot says so; a two-hander lists the evicted off-hand', () => {
    const chest = view.compare(bagByRarity((i) => view.compare(i.uid)?.slot === 'chest' && view.compare(i.uid)!.replaces.length === 0))!;
    expect(compareBlock(chest).against).toBe('Chest slot is empty · vs starter gear');
    const shield = sampleItem('bastion');
    const c: CompareModel = { ...chest, slot: 'weapon', unequips: shield, replaces: [sampleItem('magicGreatsword'), shield] };
    const b = compareBlock(c);
    expect(b.unequips).toMatch(/^Unequips: /);
    expect(b.against).toContain(' + ');
  });
});

describe('primary action', () => {
  it('nothing selected: Equip, disabled', () => {
    expect(primaryAction(view, null)).toMatchObject({ kind: 'none', reason: 'Select an item' });
  });

  it('a bag item: Equip, or disabled with the refusal ("Requires Lv N")', () => {
    const free = view.bag.find((c) => c && view.compare(c.uid)?.blocked === null && !['ring1', 'ring2'].includes(view.compare(c.uid)!.slot))!;
    expect(primaryAction(view, uidOf(free.baseId))).toMatchObject({ kind: 'equip', label: 'Equip', reason: null });
    const above = view.bag.find((c) => c && c.requiredLevel > view.hero.level && view.compare(c.uid)?.slot === 'helm')!;
    expect(primaryAction(view, above.uid)).toMatchObject({ kind: 'equip', reason: `Requires Lv ${above.requiredLevel}` });
  });

  it('a ring: the Ring 1 / Ring 2 pair, each labelled with its own deltas', () => {
    const ring = view.bag.find((c) => c && (view.compare(c.uid, 'ring1')?.slot === 'ring1'))!;
    const p = primaryAction(view, ring.uid);
    expect(p.kind).toBe('rings');
    expect(p.rings!.map((r) => r.label)).toEqual(['Ring 1', 'Ring 2']);
    expect(p.rings![0].sub).toBe(ringDeltaLabel(view.compare(ring.uid, 'ring1')));
    expect(p.rings![1].sub).toBe(ringDeltaLabel(view.compare(ring.uid, 'ring2')));
    expect(p.rings![0].sub).not.toBe(p.rings![1].sub);
  });

  it('worn items: Unequip; the weapon never', () => {
    expect(primaryAction(view, view.equipped.weapon!.uid)).toMatchObject({ kind: 'unequip', reason: 'The weapon slot is never empty' });
    expect(primaryAction(view, view.equipped.helm!.uid)).toMatchObject({ kind: 'unequip', reason: null });
  });

  it('recovered items: Take', () => {
    const it = view.bag[0]!;
    const v = { ...view, bag: view.bag.map((c) => (c?.uid === it.uid ? null : c)), recovered: [it] } as typeof view;
    expect(primaryAction(v, it.uid)).toMatchObject({ kind: 'take', label: 'Take', reason: null });
  });
});

describe('C7 decisions (SPEC §9: mixed at ±1 %, a clear upgrade never counts)', () => {
  const base = view.compare(view.bag.find((c) => c && view.compare(c.uid))!.uid)!;
  it('mixed deltas are a decision; clear upgrades and downgrades are not', () => {
    expect(isDecision({ strikeDelta: 0.012, toughnessDelta: -0.011 })).toBe(true);
    expect(isDecision({ strikeDelta: -0.05, toughnessDelta: 0.2 })).toBe(true);
    expect(isDecision({ strikeDelta: 0.2, toughnessDelta: -0.005 })).toBe(false);
    expect(isDecision({ strikeDelta: -0.02, toughnessDelta: -0.01 })).toBe(false);
    expect(isDecision(null)).toBe(false);
  });

  it('a decision line names the item and what it went over', () => {
    const helm = sampleItem('rareHelm');
    const t = decisionText('equip', helm, { ...base, replaces: [sampleItem('maxSocketHelm')] });
    expect(t).toMatch(/^equipped Rare .+ \(ilvl \d+\) over Common .+ \(ilvl \d+\)$/);
    expect(decisionText('salvage', helm, { ...base, replaces: [] })).toMatch(/^salvaged Rare /);
  });
});
