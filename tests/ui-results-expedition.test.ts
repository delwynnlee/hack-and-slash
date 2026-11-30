/**
 * Inc 2 expedition results (SPEC §7.11, R21; tests/fixtures/expeditionUi.ts): the rows (time, depth, encounters, foes,
 * damage, items, currency, best find, XP: never more rows than the courtyard card, which ui-results-fit sizes) and the
 * words for the sealed Vigil gate (its text and the Descent unlocked) and an abandoned expedition. The 3-tap
 * prompt is the courtyard's (ui-prompt); Again / Rest are routed by the UiManager's MenuFlows (a new expedition into the
 * Descent just finished / the Chapel), tested in ui-flows.
 */
import { describe, expect, it } from 'vitest';
import { SEALED_GATE_TEXT } from '../src/content/dungeons/ossuary/descents';
import { formatInt } from '../src/ui/format';
import { courtyardRows, expeditionRows, expeditionText } from '../src/ui/screens/ResultsScreen';
import { expeditionRunSummary } from './fixtures/expeditionUi';

/** formatInt's digit group separator (ui/format.ts). */
const G = formatInt(1000).charAt(1);

describe('expedition results', () => {
  it('rows: SPEC §7.11 contents in one row fewer than the courtyard card', () => {
    const s = expeditionRunSummary('gate');
    const rows = expeditionRows(s);
    expect(rows.map((r) => r.label)).toEqual(['Time', 'Cleared', 'Foes slain', 'Damage', 'Items found', 'Currency', 'Experience']);
    const by = Object.fromEntries(rows.map((r) => [r.label, r.parts.map((p) => p.text).join(' · ')]));
    expect(by).toMatchObject({
      Time: '15:11', Cleared: '37 chambers · 16 encounters', 'Foes slain': '92',
      Damage: `11${G}800 dealt · 1${G}450 taken`, Currency: '+131 Grave Ash · +2 Oath Embers', Experience: `+1${G}720 XP · 2 levels gained`,
    });
    expect(rows.length).toBe(courtyardRows({ ...s, kind: 'courtyard' }).length - 1);
    expect(rows.every((r) => r.label.length <= 18)).toBe(true);
  });

  it('the sealed Vigil gate: its honest text and the Descent it unlocked', () => {
    const t = expeditionText(expeditionRunSummary('gate'));
    expect(t.eyebrow).toBe('Descent I · Area 4');
    expect(t.heading).toBe('Descent I complete');
    expect(t.sub).toBe(`${SEALED_GATE_TEXT} Descent II unlocked.`);
  });

  it('abandoned: the floor reached, the ground left is lost, no unlock', () => {
    const t = expeditionText(expeditionRunSummary('abandoned'));
    expect(t.heading).toBe('Expedition abandoned');
    expect(t.sub).toBe('Floor 2 of 3. Everything you carried is kept; what lay on the ground is lost.');
    const rows = expeditionRows(expeditionRunSummary('abandoned'));
    expect(rows.find((r) => r.label === 'Cleared')?.parts.map((p) => p.text)).toEqual(['19 chambers', '8 encounters']);
  });

  it('a best find shows with its rarity (shape and colour)', () => {
    const base = expeditionRunSummary('gate');
    const s = {
      ...base, expedition: { ...base.expedition!, deaths: 0 },
      spoils: { ...base.spoils!, items: [{ uid: 'u1', rarity: 'rare' as const, name: 'Gravesteel Heater', upgrade: true }], bestFindUid: 'u1' },
    };
    const best = expeditionRows(s).find((r) => r.label === 'Best find');
    expect(best).toMatchObject({ kind: 'find', parts: [{ text: 'Gravesteel Heater', rarity: 'rare' }] });
  });
});
