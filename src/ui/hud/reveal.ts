/**
 * The reveal banner (SPEC §7.7 "Reveal ceremony (1.2 s)"; Inc 3; pure, tests/ui-reveal.test.ts). When a veiled Legendary
 * or Mythic is revealed (FxEvent 'loot' phase 'reveal'), D collapses the beam (0.25 s), blooms (0.4 s) and unveils the
 * label; THEN the HUD shows the banner "<name> · Legendary · <base>" (style 'loot', 2.0 s, `HOLD_SEC.loot`): the name on
 * the first line, "Legendary · <base>" under it, in the rarity colour with its frame shape's accent. During an encounter
 * (the room is sealed) it is the small banner, which fades out wherever it would cover 3 u around the hero
 * (Hud.updateBannerDuck, `bannerCoversArea`). The pickup toast that follows names the item too, so nothing is carried
 * by the banner alone (§7.7: information is never carried by one channel).
 */
import { RARITY_LABELS } from '../../content/items/names';
import { describeItem } from '../../sim/items/describe';
import type { ItemInstance, Rarity } from '../../sim/items/types';
import type { Announcement } from './announceQueue';

/** Seconds from the reveal FX to the banner: the beam collapse (0.25 s) plus the bloom (0.4 s), then the label unveils. */
export const REVEAL_BANNER_DELAY_SEC = 0.65;
/** World units around the hero the small (in-encounter) banner never covers (SPEC §7.7). */
export const REVEAL_CLEAR_UNITS = 3;

/**
 * The banner of a revealed item. `item` is the revealed instance (looked up in the profile by the FX's uid), or null
 * when it cannot be found (then the rarity alone: "A Legendary relic"). `small`: the in-encounter variant.
 */
export function revealAnnouncement(item: ItemInstance | null, rarity: Rarity, small: boolean): Announcement {
  const label = RARITY_LABELS[item?.rarity ?? rarity];
  const r = item?.rarity ?? rarity;
  if (!item || item.veiled) return { text: `A ${label} relic`, style: 'loot', tone: r, small };
  const d = describeItem(item);
  return { text: d.title, sub: d.baseName ? `${label} · ${d.baseName}` : label, style: 'loot', tone: r, small };
}
