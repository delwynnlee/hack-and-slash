/**
 * Displayed content names (SPEC §3.10, the lead's single name list). Every displayed content string — bases
 * (tier I), affixes, named items, glyphs, Verses, tablets, the boss, room and floor names, enemies and the lab's
 * wave titles —
 *  (a) uses only the bitmap-font charset (`FONT_LABEL`, render/fx/charset.ts: a–z A–Z 0–9 and ` .,:;!?+-%/()'"&`;
 *      no "…", "·" or "–", SPEC §0),
 *  (b) contains no denylisted term (case-insensitive, whole words / phrases): the externally resembling
 *      originals renamed for M2 plus well-known item and rune names from other games. The internal-clash rows
 *      (Ruinous, Hallowed, the lab's "Ashen Vigil") are renamed but NOT denylisted;
 *  (c) is unique within its kind.
 * Sources: the current content modules, the SPEC's fixed M2 names (so the lead list itself is checked before
 * content is authored), and every M2 content module streams add (tests/helpers/contentScan.ts). The denylist is
 * lead-maintained: add terms here, never remove one to let a name through.
 */
import { describe, expect, it } from 'vitest';
import { ENEMIES } from '../src/content/enemies';
import { undrawable } from '../src/render/fx/charset';
import { LAB_WAVES } from '../src/sim/arena/waves';
import { ELITE_MODIFIERS } from '../src/sim/enemies/elites';
import { contentKinds, displayedStrings } from './helpers/contentScan';

/** Lead-maintained denylist (SPEC §3.10). Whole words / phrases, case-insensitive. */
export const DENYLIST: readonly string[] = [
  // ITEM_DESIGN originals renamed for M2 because they resemble external names (SPEC §3.10)
  'Honed', 'Cruel', 'Jagged', 'Brutal', 'Kingslayer', 'Sturdy', 'of the Furnace', 'of Fortune', 'Thunder God',
  'Heart of the Void', 'Bone Wand', 'Flanged Mace',
  // Diablo II runes
  'El', 'Eld', 'Tir', 'Nef', 'Eth', 'Ith', 'Tal', 'Ral', 'Ort', 'Thul', 'Amn', 'Sol', 'Shael', 'Dol', 'Hel', 'Io', 'Lum',
  'Ko', 'Fal', 'Lem', 'Pul', 'Um', 'Mal', 'Ist', 'Gul', 'Vex', 'Ohm', 'Lo', 'Sur', 'Ber', 'Jah', 'Cham', 'Zod',
  // Diablo II runewords (distinctive ones)
  'Enigma', 'Heart of the Oak', 'Call to Arms', 'Breath of the Dying', 'Chains of Honor', 'Last Wish',
  'Hand of Justice', 'Crescent Moon',
  // Diablo uniques and sets
  'Windforce', 'Stormshield', 'Shako', 'Harlequin Crest', 'Stone of Jordan', 'Grandfather', 'Doombringer',
  'Azurewrath', 'Arachnid Mesh', 'Kaleidoscope', "Tyrael's Might", "Griffon's Eye", "Death's Fathom",
  "Andariel's Visage", 'Herald of Zakarum', "Highlord's Wrath", 'Buriza', 'Eaglehorn', 'Lightsabre',
  "Titan's Revenge", 'Thunderstroke', 'Bul-Kathos', 'Tal Rasha', 'Immortal King', 'Natalya', 'Trang-Oul',
  'Griswold', 'Annihilus', 'Hellfire Torch', 'Nagelring', 'Manald', 'Gheed', 'Echoing Fury', 'Skorn',
  "Messerschmidt's Reaver", 'Blackthorne',
  // Path of Exile uniques
  'Headhunter', 'Mageblood', 'Kaom', 'Shavronne', 'Tabula Rasa', 'Goldrim', 'Wanderlust', 'Lifesprig', 'Starkonja',
  'Inpulsa', "Voll's Devotion", 'Soul Taker', 'Atziri', 'Doryani', 'Starforge', 'Voidforge', 'Lightning Coil',
  'Belly of the Beast',
  // Other well-known game items
  'Frostmourne', 'Ashbringer', 'Thunderfury', 'Shadowmourne', 'Sulfuras', 'Moonveil', 'Rivers of Blood',
  'Blasphemous Blade', 'Moonlight Greatsword', 'Dragonslayer', 'Mjolnir', 'Gjallarhorn', 'Leviathan Axe',
  'Blades of Chaos', 'Keyblade', 'Master Sword', 'Buster Sword', 'Soul Edge', 'Soul Calibur',
];

/** The SPEC's fixed M2 names, checked before any of them is authored as content. */
const SPEC_NAMES: Readonly<Record<string, readonly string[]>> = {
  'SPEC §3.10 affix renames': ['Whetted', 'Grave-forged', 'Sawtoothed', 'Mauling', 'Dire', "Crownbreaker's", 'Hale', 'Shriven', 'of Cinderward', 'of Gleaning'],
  'SPEC §3.7 named items': [
    'Oath of the Storm-Sworn', 'The Sanguine Pact', 'The Last Bastion', "The King's Betrayal", 'The Listening Heart',
    'Toll of the Last Vespers', 'Ninefold Hunger', 'Faultline', 'Mantle of the Ceaseless Gale', "Pyre-Penitent's Grasp",
    'Reliquary Helm of the Iron Saint', "Gravewalker's Treads", 'Girdle of the Drowned Monarch', "Penitent's Coil",
    'Armour of the Last Martyr',
  ],
  'SPEC §3.10 base renames': ['Knucklebone Wand', 'Ridged Mace'],
  'SPEC §1.4 floor names': ['The Charnel Stair', 'The Niche Galleries', 'The Ember Nave'],
  'SPEC §1.4 floor whispers': ['The ash remembers every step.', 'The dead keep their places here.', 'Something below still keeps watch.'],
  'SPEC §3.9 tablets': ['The Charred Psalter', 'The Anvil Litany Slab', 'The Vein-Psalm Tile', 'The Unbroken Credo Stone'],
  'SPEC §6.12 boss and lab': ['The Ashen Vigil', 'The Last Watch', 'Watch Captain'],
  'SPEC §6.9 secret': ['A hollow beneath the ash'],
};

/** kind → displayed strings. */
function displayedByKind(): Record<string, string[]> {
  const out: Record<string, string[]> = {
    'content/enemies.ts#ENEMIES': Object.values(ENEMIES).map((d) => d.name),
    'sim/enemies/elites.ts#ELITE_MODIFIERS': Object.values(ELITE_MODIFIERS).map((m) => m.name),
    'sim/arena/waves.ts#LAB_WAVES titles': LAB_WAVES.map((w) => w.title),
    'sim/arena/waves.ts#LAB_WAVES entry titles': LAB_WAVES.flatMap((w) => w.entries.map((e) => e.title).filter((t): t is string => !!t)),
  };
  for (const [k, v] of Object.entries(SPEC_NAMES)) out[k] = [...v];
  for (const k of contentKinds()) {
    const strings = k.objects.flatMap(displayedStrings);
    if (strings.length > 0) out[k.kind] = strings;
  }
  return out;
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DENY: readonly { term: string; re: RegExp }[] = DENYLIST.map((term) => ({
  term,
  re: new RegExp(`(^|[^a-z0-9])${escape(term.toLowerCase())}($|[^a-z0-9])`),
}));

/** Denylisted terms found in `s` (case-insensitive, whole words / phrases). */
export function denied(s: string): string[] {
  const low = s.toLowerCase();
  return DENY.filter((d) => d.re.test(low)).map((d) => d.term);
}

const kinds = displayedByKind();

describe('content names (SPEC §3.10)', () => {
  it('the denylist matches whole words, case-insensitively', () => {
    expect(denied('Honed Rusted Greatsword')).toEqual(['Honed']);
    expect(denied('of the furnace')).toEqual(['of the Furnace']);
    expect(denied("Kingslayer's Edge")).toEqual(['Kingslayer']);
    expect(denied('Elite Grave Knight')).toEqual([]); // 'El' is a whole-word rune name only
    expect(denied('Ruinous Leap')).toEqual([]); // renamed for an internal clash, not denylisted
    expect(denied('The Ashen Vigil')).toEqual([]);
  });

  for (const [kind, names] of Object.entries(kinds)) {
    it(`${kind}: drawable with FONT_LABEL, nothing denylisted, unique`, () => {
      expect(names.length).toBeGreaterThan(0);
      for (const n of names) {
        expect(n.trim(), `${kind}: empty name`).not.toBe('');
        expect(undrawable(n), `${kind}: "${n}" has characters FONT_LABEL cannot draw`).toEqual([]);
        expect(denied(n), `${kind}: "${n}" contains a denylisted term`).toEqual([]);
      }
      const dup = names.filter((n, i) => names.indexOf(n) !== i);
      expect(dup, `${kind}: duplicate names`).toEqual([]);
    });
  }
});
