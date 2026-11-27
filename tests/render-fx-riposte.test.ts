import { describe, expect, it } from 'vitest';
import { NUMBER_STYLE } from '../src/render/fx/DamageNumbers';
import { isRiposteText, slashAngle, STRUCK_WINDOW, textKindFor } from '../src/render/fx/FxDirector';
import { crackHeat, HOT_CRACK_LIFE } from '../src/render/fx/ImpactMarks';
import { RIPOSTE_GOLD, RIPOSTE_RIM, PLAYER_RIM } from '../src/render/entities/EntityLayer';

describe('riposte presentation (polish round 2, D2)', () => {
  it("styles the sim's \"Riposte\" info text gold instead of drawing a second one", () => {
    expect(isRiposteText({ kind: 'info', text: 'Riposte' })).toBe(true);
    expect(isRiposteText({ kind: 'info', text: ' riposte! ' })).toBe(true);
    expect(isRiposteText({ kind: 'info', text: 'Evaded' })).toBe(false);
    expect(isRiposteText({ kind: 'damage', text: 'Riposte' })).toBe(false);
    expect(textKindFor({ kind: 'info', text: 'Riposte' })).toBe('riposte');
    expect(textKindFor({ kind: 'crit', text: '42' })).toBe('crit');
    const gold = NUMBER_STYLE.riposte.color;
    expect((gold >> 16) & 255).toBeGreaterThan(0xe0);
    expect((gold >> 8) & 255).toBeGreaterThan(0xa0);
    expect(gold & 255).toBeLessThan(0x80);
    expect(NUMBER_STYLE.riposte.scale).toBeGreaterThan(NUMBER_STYLE.info.scale);
  });

  it('turns the rim gold, brighter and wider than the normal back-light', () => {
    expect(RIPOSTE_RIM.color).toBe(RIPOSTE_GOLD);
    expect(RIPOSTE_RIM.alpha).toBeGreaterThan(PLAYER_RIM.alpha);
    expect(RIPOSTE_RIM.width).toBeGreaterThan(PLAYER_RIM.width);
  });

  it('draws the slash accent across the blow, never flat', () => {
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0.7, -0.7]]) {
      const a = slashAngle(dx, dy);
      const sx = (dx - dy) * 32, sy = (dx + dy) * 16;
      const blow = Math.atan2(sy, sx);
      // Roughly perpendicular to the screen direction of the blow (within 30°).
      const rel = Math.abs(Math.sin(a - blow));
      expect(rel).toBeGreaterThan(Math.cos(Math.PI / 6) - 1e-9);
      expect(Math.abs(Math.sin(a))).toBeGreaterThan(0.15);
    }
  });
});

describe('impact readability (polish round 2, D7)', () => {
  it('a struck ribbon is recognised for hits shortly after the swing (swing marker leads the hit)', () => {
    // Grave Cleave's swing marker leads its hit marker by 0.12 of a 0.46–0.48 s swing (≤ 0.06 s).
    expect(STRUCK_WINDOW).toBeGreaterThanOrEqual(0.06);
    expect(STRUCK_WINDOW).toBeLessThanOrEqual(0.2);
  });

  it('hot cracks cool from gold to dark red and vanish within ~1.5 s', () => {
    expect(HOT_CRACK_LIFE).toBeGreaterThanOrEqual(1.2);
    expect(HOT_CRACK_LIFE).toBeLessThanOrEqual(2);
    const fresh = crackHeat(0.02), mid = crackHeat(0.4), old = crackHeat(0.95);
    const lum = (c: number) => ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11;
    expect(lum(fresh.color)).toBeGreaterThan(lum(mid.color));
    expect(lum(mid.color)).toBeGreaterThan(lum(old.color));
    expect(fresh.alpha).toBeGreaterThan(0.6);
    expect(crackHeat(0.1).alpha).toBeGreaterThan(0.7);
    expect(old.alpha).toBeLessThan(0.15);
    expect(crackHeat(1).alpha).toBe(0);
    let prev = 2;
    for (let t = 0.1; t <= 1; t += 0.05) { const a = crackHeat(t).alpha; expect(a).toBeLessThanOrEqual(prev + 1e-9); prev = a; }
  });
});
