/**
 * Inc 2 RoomLabel, Ossuary mode (SPEC §7.3 r2.4: "The Ossuary label (Inc 2, ≈ 218 pt) needs its own budget"). The label
 * "Ossuary · IV · Floor 2 · 13/13" is wider than the courtyard's, so in an Ossuary room the HUD sets `.hc-hud--ossuary`:
 * the label at 13 px / 0.02em and a target frame that reserves 124 pt from the centre (min 140 pt). As
 * tests/ui-fix2-hud-label.test.ts (fix round 2, UI-1), the check models the label with the AFM advance widths of the
 * widest bold faces of the stack (Palatino-Bold, Times-Bold) and the numbers parsed from hud.css / style.css: the label's
 * right edge stays ≥ 6 pt left of the frame with the bag shown, at 874 × 402 / 62 and 852 × 393 / 59, for every Descent
 * I–V, floor 1–3 and the widest room counts. The labels themselves come from `roomView` (pure).
 */
import { describe, expect, it } from 'vitest';
import { roomView } from '../src/ui/hud/roomText';
import { ossuaryHud, ossuaryHudGate, ossuaryHudSealed, ossuaryHudStairs } from './fixtures/dungeonHud';
import { fs, path, REPO_ROOT } from './helpers/node';

const hudCss = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/hud/hud.css'), 'utf8');
const styleCss = fs.readFileSync(path.join(REPO_ROOT, 'src/style.css'), 'utf8');

const AFM: Record<string, Record<string, number>> = {
  'Palatino-Bold': {
    ' ': 250, '·': 250, '/': 296, '0': 500, '1': 500, '2': 500, '3': 500, '4': 500, '5': 500, '6': 500, '7': 500, '8': 500, '9': 500,
    A: 778, F: 556, I: 389, L: 611, O: 833, R: 722, S: 611, U: 778, V: 778, Y: 667,
  },
  'Times-Bold': {
    ' ': 250, '·': 250, '/': 278, '0': 500, '1': 500, '2': 500, '3': 500, '4': 500, '5': 500, '6': 500, '7': 500, '8': 500, '9': 500,
    A: 722, F: 611, I: 389, L: 667, O: 778, R: 722, S: 556, U: 722, V: 722, Y: 722,
  },
};
const SIZES = [{ width: 874, safeRight: 62 }, { width: 852, safeRight: 59 }] as const;
const MIN_GAP = 6;

function rule(css: string, selector: string): string | null {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`).exec(css);
  return m ? m[1] : null;
}

function labelWidth(face: string, text: string, px: number, spacingEm: number): number {
  let w = 0;
  for (const ch of text.toUpperCase()) {
    const adv = AFM[face][ch];
    expect(adv, `${face} has no width for "${ch}"`).toBeDefined();
    w += (adv * px) / 1000 + spacingEm * px;
  }
  return w;
}

describe('Ossuary room label vs the target frame (bag shown)', () => {
  const target = rule(hudCss, '.hc-hud.hc-hud--ossuary .hc-target');
  const label = rule(hudCss, '.hc-hud.hc-hud--ossuary .hc-room__label');
  const m = /width:\s*clamp\(\s*(\d+)px,\s*calc\(50vw\s*-\s*(\d+)px\s*-\s*var\(--hc-edge-right\)\s*-\s*var\(--hud-clear-r\)\),\s*(\d+)px\)/.exec(target ?? '');
  const font = /font:\s*\d+\s+(\d+(?:\.\d+)?)px/.exec(label ?? '');
  const ls = /letter-spacing:\s*(\d+(?:\.\d+)?)em/.exec(label ?? '');
  const bagClear = Number(/--hud-clear-r:\s*(\d+)px/.exec(rule(hudCss, '.hc-hud.hc-hud--bag') ?? '')?.[1]);
  const edgeMin = Number(/--hc-edge-right:\s*max\(var\(--hc-safe-right\),\s*(\d+)px\)/.exec(styleCss)?.[1]);

  it('the CSS rules exist (ossuary frame and label)', () => {
    expect(m).not.toBeNull();
    expect(font && ls).toBeTruthy();
    expect(label).toMatch(/text-transform:\s*uppercase/);
    expect(bagClear).toBe(112);
  });

  const labels: string[] = [ossuaryHudSealed(), ossuaryHudStairs(), ossuaryHudGate()].map((d) => roomView(d).label);
  for (let d = 1; d <= 5; d++) for (let f = 1; f <= 3; f++) labels.push(roomView(ossuaryHud({ descent: d, floor: f, cleared: 13, total: 13 })).label);

  it('labels read "Ossuary · <Descent> · Floor <n> · cleared/total"', () => {
    expect(roomView(ossuaryHudSealed()).label).toBe('Ossuary · II · Floor 2 · 7/13');
    expect(labels).toContain('Ossuary · IV · Floor 3 · 13/13');
  });

  for (const face of Object.keys(AFM)) for (const s of SIZES) {
    it(`${face}, ${s.width} pt / ${s.safeRight} pt inset: every label ends ≥ ${MIN_GAP} pt left of the frame`, () => {
      const [min, reserve, max] = [Number(m![1]), Number(m![2]), Number(m![3])];
      const px = Number(font![1]), em = Number(ls![1]);
      const edgeRight = Math.max(s.safeRight, edgeMin);
      const frameW = Math.min(max, Math.max(min, s.width / 2 - reserve - edgeRight - bagClear));
      const frameLeft = s.width - edgeRight - bagClear - frameW;
      for (const text of labels) {
        const right = s.width / 2 + labelWidth(face, text, px, em) / 2;
        expect(frameLeft - right, `${text}: ${right.toFixed(1)} vs ${frameLeft.toFixed(1)}`).toBeGreaterThanOrEqual(MIN_GAP);
      }
      expect(frameW).toBeGreaterThanOrEqual(140);
    });
  }

  it('left-handed (clear-r 0) keeps a full 240 pt frame', () => {
    const [min, reserve, max] = [Number(m![1]), Number(m![2]), Number(m![3])];
    for (const s of SIZES) expect(Math.min(max, Math.max(min, s.width / 2 - reserve - Math.max(s.safeRight, edgeMin)))).toBe(240);
  });
});
