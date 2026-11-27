import { describe, expect, it } from 'vitest';
import { countdownStem, liveSub } from '../src/ui/hud/bannerText';

describe('banner subtitles never show a stale countdown (polish round 2, D8)', () => {
  const intro = 'Wave 1 begins in 3 seconds';
  const inter = 'Wave 2 in 4 seconds';

  it('recognises the director countdown subtitles', () => {
    expect(countdownStem(intro)).toBe('Wave 1 begins');
    expect(countdownStem(inter)).toBe('Wave 2');
    expect(countdownStem('Six husks rise')).toBeNull();
    expect(countdownStem(undefined)).toBeNull();
  });

  it('ticks with the live director countdown (whole seconds, like the wave counter)', () => {
    expect(liveSub(intro, { phase: 'intro', countdown: 3 })).toBe('Wave 1 begins in 3 seconds');
    expect(liveSub(intro, { phase: 'intro', countdown: 2.4 })).toBe('Wave 1 begins in 3 seconds');
    expect(liveSub(intro, { phase: 'intro', countdown: 1.6 })).toBe('Wave 1 begins in 2 seconds');
    expect(liveSub(intro, { phase: 'intro', countdown: 0.3 })).toBe('Wave 1 begins in 1 second');
    expect(liveSub(inter, { phase: 'intermission', countdown: 3.2 })).toBe('Wave 2 in 4 seconds');
    expect(liveSub(inter, { phase: 'intermission', countdown: 0.9 })).toBe('Wave 2 in 1 second');
  });

  it('drops the number once the count is over or without a director', () => {
    expect(liveSub(intro, { phase: 'fighting', countdown: 0 })).toBe('Wave 1 begins');
    expect(liveSub(inter, { phase: 'fighting', countdown: 0 })).toBe('Wave 2 begins');
    expect(liveSub(inter, { phase: 'intermission', countdown: 0 })).toBe('Wave 2 begins');
    expect(liveSub(intro, null)).toBe('Wave 1 begins');
    for (let c = 4; c >= 0; c -= 0.1) expect(liveSub(inter, { phase: 'intermission', countdown: c })).not.toMatch(/\b0 seconds?/);
  });

  it('passes other subtitles through untouched', () => {
    expect(liveSub('Six husks rise', { phase: 'intro', countdown: 2 })).toBe('Six husks rise');
    expect(liveSub(undefined, null)).toBe('');
  });
});
