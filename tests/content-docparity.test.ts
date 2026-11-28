/**
 * RESERVED (SPEC §12.2; M2_PLAN §2.4 W0b). Owner: stream A, filled in Inc 2.
 *
 * Will parse ITEM_DESIGN §3/§4 (bases, affixes), §5 (currencies and salvage yields), §6 (Forge costs: Enhance,
 * socket removal, Seal) and §7 (glyph bonuses, Verse requirements), GAME_BALANCE §7 (XP) and §8.1–8.3 (sources,
 * cascade bases and multipliers, TF constants) plus the M2 tables the W0 write-backs put there (SPEC §4.1 into
 * GAME_BALANCE §8.1), and compare every number with content data (≈ 900 numbers), listing each M2 override with
 * its doc section. It is the code side of ROADMAP quality gate 4 ("GAME_BALANCE.md numbers match code").
 */
import { describe, it } from 'vitest';

describe.skip('content ↔ design-doc parity (Inc 2, stream A)', () => {
  it.todo('bases (ITEM_DESIGN §3) match src/content/items/bases.ts');
  it.todo('affix families (ITEM_DESIGN §4) match src/content/items/affixes.ts');
  it.todo('currencies, salvage and Forge costs (ITEM_DESIGN §5–§6) match content data');
  it.todo('glyphs and Verses (ITEM_DESIGN §7) match content data');
  it.todo('XP (GAME_BALANCE §7) and loot sources / cascade / TF (GAME_BALANCE §8.1–8.3) match content data');
});
