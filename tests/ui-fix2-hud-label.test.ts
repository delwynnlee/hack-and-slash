/**
 * Fix round 2, UI-1 (SPEC §7.3): in a courtyard run with the bag control shown, a long elite name in the target frame
 * ("Ironclad Grave Knight") was drawn over the top-centre room label "ASHEN COURTYARD · 3/6" (13–17 px in Chromium at
 * 874 × 402 / 62 and 852 × 393 / 59). The frame reserved 80 pt either side of the centre (M1's wave counter is about
 * 112 pt wide), but the room label is 177–226 pt. Dungeon mode now reserves 106 pt and the label is set at 0.05em.
 *
 * Headless Chromium and Node cannot render the device's Iowan Old Style, so this budget check models the label with
 * the AFM advance widths of the stack's bold faces that set these capitals widest (Palatino-Bold, 2nd in
 * `--hc-serif` and on iOS; Times-Bold, the metrics of the Chromium fallback) and the CSS numbers parsed from
 * hud.css / style.css. The target name is right-aligned with max-width 100% and an ellipsis, so its ink never starts
 * left of the frame's left edge: the label's right edge must stay left of it. Browser numbers are in the fix report;
 * the owner's iPhone still needs a look (Iowan Old Style).
 */
import { describe, expect, it } from 'vitest';
import { fs, path, REPO_ROOT } from './helpers/node';
import { roomView } from '../src/ui/hud/roomText';
import { courtyardHud } from './fixtures/dungeonHud';

const hudCss = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/hud/hud.css'), 'utf8');
const styleCss = fs.readFileSync(path.join(REPO_ROOT, 'src/style.css'), 'utf8');

/** AFM advance widths (1/1000 em) of the label's characters: Palatino-Bold (pplb8a) and Times-Bold (ptmb8a). */
const AFM: Record<string, Record<string, number>> = {
  'Palatino-Bold': {
    ' ': 250, '·': 250, '/': 296, '0': 500, '1': 500, '2': 500, '3': 500, '4': 500, '5': 500, '6': 500,
    A: 778, C: 722, D: 833, E: 611, H: 833, N: 833, O: 833, R: 722, S: 611, T: 667, U: 778, Y: 667,
  },
  'Times-Bold': {
    ' ': 250, '·': 250, '/': 278, '0': 500, '1': 500, '2': 500, '3': 500, '4': 500, '5': 500, '6': 500,
    A: 722, C: 722, D: 722, E: 667, H: 778, N: 722, O: 778, R: 722, S: 556, T: 667, U: 722, Y: 722,
  },
};

const SIZES = [
  { width: 874, safeRight: 62 },
  { width: 852, safeRight: 59 },
] as const;
/** Visible gap kept between the label ink and the frame edge (the halo is ~2 px). */
const MIN_GAP = 6;

function rule(css: string, selector: string): string | null {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`).exec(css);
  return m ? m[1] : null;
}

/** `width: clamp(MINpx, calc(50vw - RESERVEpx - var(--hc-edge-right) - var(--hud-clear-r)), MAXpx)` of a rule. */
function frameWidthRule(body: string): { min: number; reserve: number; max: number } {
  const m = /width:\s*clamp\(\s*(\d+)px,\s*calc\(50vw\s*-\s*(\d+)px\s*-\s*var\(--hc-edge-right\)\s*-\s*var\(--hud-clear-r\)\),\s*(\d+)px\)/.exec(body);
  expect(m, `target width rule: ${body}`).not.toBeNull();
  return { min: Number(m![1]), reserve: Number(m![2]), max: Number(m![3]) };
}

function labelStyle(): { px: number; spacingEm: number } {
  const body = rule(hudCss, '.hc-room__label');
  expect(body).not.toBeNull();
  const font = /font:\s*\d+\s+(\d+(?:\.\d+)?)px/.exec(body!);
  const ls = /letter-spacing:\s*(\d+(?:\.\d+)?)em/.exec(body!);
  expect(font && ls).toBeTruthy();
  expect(body).toMatch(/text-transform:\s*uppercase/);
  return { px: Number(font![1]), spacingEm: Number(ls![1]) };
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

describe('UI-1: the room label and the target frame do not overlap (courtyard, bag shown)', () => {
  const base = frameWidthRule(rule(hudCss, '.hc-target')!);
  const dungeonBody = rule(hudCss, '.hc-hud.hc-hud--dungeon .hc-target');
  const dungeon = dungeonBody ? frameWidthRule(dungeonBody) : base;
  const bagClear = Number(/--hud-clear-r:\s*(\d+)px/.exec(rule(hudCss, '.hc-hud.hc-hud--bag') ?? '')?.[1]);
  const edgeMin = Number(/--hc-edge-right:\s*max\(var\(--hc-safe-right\),\s*(\d+)px\)/.exec(styleCss)?.[1]);

  it('the CSS numbers the model reads are present (lab frame unchanged: 80 pt reserve)', () => {
    expect(base).toEqual({ min: 150, reserve: 80, max: 240 });
    expect(bagClear).toBe(112);
    expect(edgeMin).toBe(12);
  });

  const labels = [0, 3, 6].map((cleared) => roomView(courtyardHud({ cleared, areaLevel: 3 })).label);

  for (const face of Object.keys(AFM)) for (const s of SIZES) {
    it(`${face} metrics, ${s.width} pt wide / ${s.safeRight} pt inset: "${labels[1]}" ends ≥ ${MIN_GAP} pt left of the frame`, () => {
      const { px, spacingEm } = labelStyle();
      const edgeRight = Math.max(s.safeRight, edgeMin);
      const frameW = Math.min(dungeon.max, Math.max(dungeon.min, s.width / 2 - dungeon.reserve - edgeRight - bagClear));
      const frameLeft = s.width - edgeRight - bagClear - frameW;
      for (const text of labels) {
        const labelRight = s.width / 2 + labelWidth(face, text, px, spacingEm) / 2;
        expect(frameLeft - labelRight, `${text}: label right ${labelRight.toFixed(1)} vs frame left ${frameLeft.toFixed(1)}`).toBeGreaterThanOrEqual(MIN_GAP);
      }
    });
  }

  it('left-handed (clear-r 0) keeps the full 240 pt frame at both sizes', () => {
    for (const s of SIZES) {
      const edgeRight = Math.max(s.safeRight, edgeMin);
      expect(Math.min(dungeon.max, Math.max(dungeon.min, s.width / 2 - dungeon.reserve - edgeRight - 0))).toBe(240);
    }
  });
});
