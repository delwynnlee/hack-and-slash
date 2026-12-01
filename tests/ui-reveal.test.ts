/**
 * Inc 3 reveal banner and toast (SPEC §7.7 "Reveal ceremony (1.2 s)"): the banner "<name>" / "Legendary · <base>" (style
 * 'loot', 2.0 s, the rarity as its tone) for every named fixture, its fallback when the item cannot be looked up, the
 * delay after the reveal FX (beam collapse 0.25 s + bloom 0.4 s), the small in-encounter variant that fades wherever it
 * would cover 3 u around the hero, and the queue carrying tone and size. The Hud and Banner are DOM-bound (innerHTML):
 * their wiring is checked on the source; the logic they call is pure and tested here.
 */
import { describe, expect, it } from 'vitest';
import { RARITY_LABELS } from '../src/content/items/names';
import { baseDef } from '../src/sim/items/catalog';
import { AnnounceQueue, HOLD_SEC } from '../src/ui/hud/announceQueue';
import { bannerCoversArea, bannerCoversBody } from '../src/ui/hud/bannerDuck';
import { REVEAL_BANNER_DELAY_SEC, REVEAL_CLEAR_UNITS, revealAnnouncement } from '../src/ui/hud/reveal';
import { TOAST_SEC, ToastQueue } from '../src/ui/hud/toastQueue';
import { SAMPLE_NAMED_NAMES, sampleNamedItem, veiledNamedItem } from './fixtures/items/sampleNamed';
import { fs, path, REPO_ROOT } from './helpers/node';

describe('reveal banner words (every named fixture)', () => {
  it.each(SAMPLE_NAMED_NAMES.map((n) => [n] as const))('%s: "<name>" over "<Rarity> · <base>", style loot, its rarity as tone', (name) => {
    const item = sampleNamedItem(name);
    const a = revealAnnouncement(item, item.rarity, false);
    const base = baseDef(item.baseId)!.names[item.baseTier - 1];
    expect(a).toEqual({ text: expect.any(String), sub: `${RARITY_LABELS[item.rarity]} · ${base}`, style: 'loot', tone: item.rarity, small: false });
    expect(a.text).not.toBe('Veiled relic');
    expect(a.text.length).toBeGreaterThan(3);
  });

  it('SPEC §7.7 examples: "The Last Bastion" / "Legendary · Pavise"; the Mythic "Armour of the Last Martyr" / "Mythic · <base>"', () => {
    expect(revealAnnouncement(sampleNamedItem('lastBastion'), 'legendary', false)).toMatchObject({ text: 'The Last Bastion', sub: 'Legendary · Pavise' });
    const m = revealAnnouncement(sampleNamedItem('lastMartyr'), 'mythic', true);
    expect(m).toMatchObject({ text: 'Armour of the Last Martyr', style: 'loot', tone: 'mythic', small: true });
    expect(m.sub).toMatch(/^Mythic · /);
  });

  it('the item cannot be found (or is still veiled): the rarity alone, never a wrong name', () => {
    expect(revealAnnouncement(null, 'legendary', false)).toEqual({ text: 'A Legendary relic', style: 'loot', tone: 'legendary', small: false });
    expect(revealAnnouncement(veiledNamedItem('stormSworn'), 'legendary', false).text).toBe('A Legendary relic');
    expect(revealAnnouncement(null, 'mythic', true)).toMatchObject({ text: 'A Mythic relic', tone: 'mythic', small: true });
  });

  it('timing: after the beam collapse (0.25 s) and the bloom (0.4 s); the banner holds 2.0 s (inside the 1.2 s ceremony + label)', () => {
    expect(REVEAL_BANNER_DELAY_SEC).toBeCloseTo(0.25 + 0.4, 9);
    expect(HOLD_SEC.loot).toBe(2.0);
    expect(REVEAL_CLEAR_UNITS).toBe(3);
  });

  it('the queue keeps the tone and the small flag through to the show', () => {
    const q = new AnnounceQueue();
    q.push(revealAnnouncement(sampleNamedItem('lastMartyr'), 'mythic', true));
    const c = q.update(0.01);
    expect(c).toMatchObject({ kind: 'show', item: { text: 'Armour of the Last Martyr', tone: 'mythic', small: true, style: 'loot' } });
  });
});

describe('the small banner never covers 3 u around the hero', () => {
  const rect = { left: 300, top: 60, right: 560, bottom: 100 };
  it('a circle overlapping the banner ducks it; one clear of it does not', () => {
    expect(bannerCoversArea(rect, { x: 430, y: 130 }, 45)).toBe(true);
    expect(bannerCoversArea(rect, { x: 430, y: 160 }, 45)).toBe(false);
    expect(bannerCoversArea(rect, { x: 620, y: 80 }, 45)).toBe(false);
    expect(bannerCoversArea({ left: 0, top: 0, right: 0, bottom: 0 }, { x: 0, y: 0 }, 50)).toBe(false);
    // Stricter than the body rule: the body column of a hero 30 pt under the banner is clear, 3 u around it is not.
    expect(bannerCoversBody(rect, { x: 430, y: 130 }, { x: 430, y: 180 })).toBe(false);
  });

  it('Hud wiring (source): reveal FX queues the banner, the lookup names it, the small one uses the 3 u circle', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/Hud.ts'), 'utf8');
    expect(src).toMatch(/ev\.phase === 'reveal'[\s\S]*?left: REVEAL_BANNER_DELAY_SEC/);
    expect(src).toMatch(/this\.banner\.push\(revealAnnouncement\(item, r\.rarity, small\)\)/);
    expect(src).toMatch(/if \(this\.banner\.small\) \{[\s\S]*?REVEAL_CLEAR_UNITS[\s\S]*?bannerCoversArea/);
    const banner = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/hud/Banner.ts'), 'utf8');
    expect(banner).toMatch(/if \(a\.tone\) this\.el\.dataset\.r = a\.tone;/);
    expect(banner).toMatch(/a\.small \? ' is-small' : ''/);
    const ui = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/UiManager.ts'), 'utf8');
    expect(ui).toMatch(/this\.hud\.setItemLookup\(\(uid\) => this\.findItem\(uid\)\)/);
    const css = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/hud/hud.css'), 'utf8');
    expect(css).toMatch(/\.hc-banner\.is-small\.is-on\.is-ducked \{ opacity: 0; \}/);
    expect(css).toMatch(/\.hc-banner--loot\[data-r='mythic'\]/);
  });
});

describe('the reveal toast (the pickup that follows the reveal)', () => {
  it('names the item in its rarity (colour and shape are set from it), for 2.5 s', () => {
    const q = new ToastQueue();
    q.item('legendary', 'The Last Bastion', '▲');
    q.item('mythic', 'Armour of the Last Martyr', '');
    expect(q.visible.map((t) => [t.kind, t.rarity, t.text, t.mark])).toEqual([
      ['item', 'legendary', 'The Last Bastion', '▲'], ['item', 'mythic', 'Armour of the Last Martyr', ''],
    ]);
    expect(q.visible[0].left).toBe(TOAST_SEC);
  });
});
