import { describe, expect, it } from 'vitest';
import { formatBuildStamp, formatDuration, formatInt, formatMultiplier, formatPercent, plural } from '../src/ui/format';
import { tierInfo, TIERS } from '../src/ui/tiers';

const NNBSP = ' ';

describe('formatInt', () => {
  it('groups thousands with a narrow no-break space and rounds', () => {
    expect(formatInt(0)).toBe('0');
    expect(formatInt(999)).toBe('999');
    expect(formatInt(1000)).toBe(`1${NNBSP}000`);
    expect(formatInt(48215.4)).toBe(`48${NNBSP}215`);
    expect(formatInt(1234567)).toBe(`1${NNBSP}234${NNBSP}567`);
  });

  it('handles negatives and non-finite values', () => {
    expect(formatInt(-1500)).toBe(`−1${NNBSP}500`);
    expect(formatInt(-0.2)).toBe('0');
    expect(formatInt(NaN)).toBe('—');
    expect(formatInt(Infinity)).toBe('—');
  });
});

describe('formatDuration', () => {
  it('formats m:ss and h:mm:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(42.9)).toBe('0:42');
    expect(formatDuration(725)).toBe('12:05');
    expect(formatDuration(3723)).toBe('1:02:03');
  });

  it('clamps invalid input to zero', () => {
    expect(formatDuration(-5)).toBe('0:00');
    expect(formatDuration(NaN)).toBe('0:00');
  });
});

describe('small formatters', () => {
  it('percent and multiplier', () => {
    expect(formatPercent(0.8)).toBe('80%');
    expect(formatPercent(1.3)).toBe('130%');
    expect(formatPercent(NaN)).toBe('0%');
    expect(formatMultiplier(1.5)).toBe('1.5×');
    expect(formatMultiplier(2)).toBe('2×');
  });

  it('plural', () => {
    expect(plural(1, 'foe')).toBe('1 foe');
    expect(plural(4, 'foe')).toBe('4 foes');
    expect(plural(0, 'enemy', 'enemies')).toBe('0 enemies');
  });

  it('build stamp', () => {
    expect(formatBuildStamp('2026-11-27T09:31:12.345Z')).toBe('Build 2026-11-27 09:31 UTC');
    expect(formatBuildStamp('not a date')).toBe('Build dev');
    expect(formatBuildStamp(undefined)).toBe('Build dev');
  });
});

describe('tiers', () => {
  it('lists the three laboratory tiers with the spec levels', () => {
    expect(TIERS.map((t) => [t.id, t.name, t.level])).toEqual([
      ['hollow', 'The Hollow', 1],
      ['risen', 'The Risen', 15],
      ['ascendant', 'The Ascendant', 40],
    ]);
    for (const t of TIERS) expect(t.blurb.length).toBeLessThanOrEqual(48);
    expect(tierInfo('risen').name).toBe('The Risen');
    expect(tierInfo(null).id).toBe('hollow');
  });
});
