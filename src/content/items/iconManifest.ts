/**
 * Item icon manifest (SPEC §11.1; only because the owner said yes to Q1, 2026-11-28). Owner: stream D.
 * Pure data: icon key (BaseDef.visual.icon, 'base-NN' = ITEM_DESIGN §3 row) → PNG path relative to the page
 * (Vite copies public/, the service worker precaches it; vite.config.ts `base: './'`).
 *
 * The 46 PNGs are GENERATED art (OpenRouter, logged in ASSET_MANIFEST `icons.items.base`): tier I only,
 * 128 × 128 px, keyed transparent. Known issues (ART_DIRECTION §9): #14 Hunting Bow faint, #11 / #17
 * silhouettes close, #24 flame recoloured. File slugs keep the names they were generated under (09 "flanged
 * mace" is the Ridged Mace, 17 "bone wand" the Knucklebone Wand). Tiers II / III, named crests and glyphs have
 * no PNG: render/icons/ManifestIcons falls back to ProceduralIcons per key. The single-file build never loads
 * these (`Features.enabled('manifestIcons')` is false when `__SINGLE_FILE__`).
 *
 * A record of strings (not objects), so the content-ids / content-names scans do not treat it as content.
 */

/** Base tier covered by the PNGs. */
export const ICON_MANIFEST_TIER = 1;

/** Icon key → PNG path (relative). */
export const ITEM_ICON_FILES: Readonly<Record<string, string>> = {
  'base-01': 'icons/items/base/01-rusted-greatsword.png',
  'base-02': 'icons/items/base/02-notched-great-axe.png',
  'base-03': 'icons/items/base/03-grave-maul.png',
  'base-04': 'icons/items/base/04-watch-halberd.png',
  'base-05': 'icons/items/base/05-harvest-scythe.png',
  'base-06': 'icons/items/base/06-hunters-glaive.png',
  'base-07': 'icons/items/base/07-arming-sword.png',
  'base-08': 'icons/items/base/08-hatchet.png',
  'base-09': 'icons/items/base/09-flanged-mace.png',
  'base-10': 'icons/items/base/10-chain-flail.png',
  'base-11': 'icons/items/base/11-bone-knife.png',
  'base-12': 'icons/items/base/12-reaping-sickle.png',
  'base-13': 'icons/items/base/13-iron-talon.png',
  'base-14': 'icons/items/base/14-hunting-bow.png',
  'base-15': 'icons/items/base/15-arbalest.png',
  'base-16': 'icons/items/base/16-ashwood-staff.png',
  'base-17': 'icons/items/base/17-bone-wand.png',
  'base-18': 'icons/items/base/18-iron-scepter.png',
  'base-19': 'icons/items/base/19-parrying-buckler.png',
  'base-20': 'icons/items/base/20-heater.png',
  'base-21': 'icons/items/base/21-pavise.png',
  'base-22': 'icons/items/base/22-clouded-orb.png',
  'base-23': 'icons/items/base/23-hide-quiver.png',
  'base-24': 'icons/items/base/24-grave-lantern.png',
  'base-25': 'icons/items/base/25-bucket-greathelm.png',
  'base-26': 'icons/items/base/26-kettle-hat.png',
  'base-27': 'icons/items/base/27-hollow-hood.png',
  'base-28': 'icons/items/base/28-bone-circlet.png',
  'base-29': 'icons/items/base/29-scrap-plate.png',
  'base-30': 'icons/items/base/30-studded-jack.png',
  'base-31': 'icons/items/base/31-hunters-leathers.png',
  'base-32': 'icons/items/base/32-pilgrim-robe.png',
  'base-33': 'icons/items/base/33-burial-shroud.png',
  'base-34': 'icons/items/base/34-iron-gauntlets.png',
  'base-35': 'icons/items/base/35-leather-bracers.png',
  'base-36': 'icons/items/base/36-linen-wraps.png',
  'base-37': 'icons/items/base/37-iron-sabatons.png',
  'base-38': 'icons/items/base/38-riding-boots.png',
  'base-39': 'icons/items/base/39-soft-treads.png',
  'base-40': 'icons/items/base/40-leather-girdle.png',
  'base-41': 'icons/items/base/41-cord-sash.png',
  'base-42': 'icons/items/base/42-flask-bandolier.png',
  'base-43': 'icons/items/base/43-bone-talisman.png',
  'base-44': 'icons/items/base/44-tin-locket.png',
  'base-45': 'icons/items/base/45-iron-band.png',
  'base-46': 'icons/items/base/46-wax-signet.png',
};
