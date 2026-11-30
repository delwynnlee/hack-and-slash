/**
 * Chapel model (SPEC §1.1, §5.5, §7.2; pure, no DOM; tests/ui-chapel.test.ts): what the ChapelScreen and the title's
 * "Descend into the Ossuary" card show, derived from the ProfileView (its Inc 2 optional members, each with the
 * default documented in src/meta/types.ts when absent) and `Settings.lastDescent`.
 *
 *  - Descent picker I–V with the floor area ranges ("Area 5–7"); Descents above `progress.descentsUnlocked` are
 *    sealed (until the Vigil ships, clearing floor 3 unlocks the next Descent). The default is the last chosen one,
 *    floored into 1..unlocked.
 *  - Continue: "Continue · Descent I · Floor 2 · Chamber 6" (R21: the chamber is the count of rooms visited on the
 *    floor, the current one included); after a Rest at the stairs it reads "… · Floor 2 · from the entry".
 *  - Footer: the last expedition (`ProfileView.lastExpedition`) and the save health.
 *  - Forge highlight: Rest (stairs or results) lands on the Chapel with Forge highlighted when a Forge action is
 *    available (`ProfileView.forgeAvailable`, SPEC §1.2, §7.2).
 */
import { OSSUARY_DESCENTS, DESCENT_COUNT, FLOORS_PER_DESCENT } from '../../content/dungeons/ossuary/descents';
import type { ExpeditionResumeView, HeroProgressView, LastExpeditionView, ProfileView, Rarity } from '../../meta/types';
import { formatDuration, formatInt, plural } from '../format';
import { roman } from '../hud/roomText';

/** ProfileView.progress when absent (src/meta/types.ts). */
export const DEFAULT_PROGRESS: Readonly<HeroProgressView> = Object.freeze({ descentsUnlocked: 1, floorsCleared: 0, runs: 0, deaths: 0 });

export function progressOf(view: ProfileView | null): HeroProgressView {
  return view?.progress ?? DEFAULT_PROGRESS;
}

/** Descents unlocked, clamped to 1..5. */
export function unlockedDescents(view: ProfileView | null): number {
  const n = Math.floor(progressOf(view).descentsUnlocked);
  return Number.isFinite(n) ? Math.min(DESCENT_COUNT, Math.max(1, n)) : 1;
}

/** The picker's default: Settings.lastDescent floored into 1..unlocked (a hidden key may hold anything). */
export function defaultDescent(view: ProfileView | null, lastDescent: number): number {
  const d = Math.floor(Number(lastDescent));
  return Math.min(unlockedDescents(view), Math.max(1, Number.isFinite(d) ? d : 1));
}

const DASH = '–';

/** "Area 5–7" (floors 1..3 of a Descent). */
export function areaRange(descent: number): string {
  const d = OSSUARY_DESCENTS[Math.min(DESCENT_COUNT, Math.max(1, Math.floor(descent))) - 1];
  return `Area ${d.areas[0]}${DASH}${d.areas[FLOORS_PER_DESCENT - 1]}`;
}

export interface DescentChoice {
  descent: number;
  roman: string;
  /** "Area 5–7". */
  areas: string;
  /** Not unlocked yet: the button is disabled and reads "Sealed". */
  locked: boolean;
  selected: boolean;
  /** Accessible name: "Descent II, area 5 to 7" / "Descent IV, sealed: clear floor 3 of Descent III". */
  label: string;
}

/** The five picker buttons. */
export function descentChoices(view: ProfileView | null, selected: number): DescentChoice[] {
  const unlocked = unlockedDescents(view);
  return OSSUARY_DESCENTS.map((d) => {
    const locked = d.descent > unlocked;
    return {
      descent: d.descent, roman: d.roman, areas: areaRange(d.descent), locked, selected: !locked && d.descent === selected,
      label: locked
        ? `Descent ${d.roman}, sealed: clear floor ${FLOORS_PER_DESCENT} of Descent ${roman(d.descent - 1)}`
        : `Descent ${d.roman}, area ${d.areas[0]} to ${d.areas[FLOORS_PER_DESCENT - 1]}`,
    };
  });
}

/** Descend button words for the chosen Descent. */
export function descendText(descent: number): { label: string; sub: string } {
  return { label: 'Descend', sub: `Descent ${roman(descent)} · ${FLOORS_PER_DESCENT} floors · ${areaRange(descent)}` };
}

/** "Descent I · Floor 2 · Chamber 6" (R21), "… · from the entry" after a Rest, "… · a new floor" when shifted. */
export function continueWhere(e: ExpeditionResumeView): string {
  const at = e.shifted ? 'a new floor' : e.atFloorEntry ? 'from the entry' : `Chamber ${Math.max(1, Math.floor(e.chamber))}`;
  return `Descent ${roman(e.descent)} · Floor ${e.floor} · ${at}`;
}

/** The title line and the Chapel button: "Continue · Descent I · Floor 2 · Chamber 6". */
export function continueLine(e: ExpeditionResumeView): string {
  return `Continue · ${continueWhere(e)}`;
}

/** The saved expedition, or null (absent member = null). */
export function savedExpedition(view: ProfileView | null): ExpeditionResumeView | null {
  return view?.expedition ?? null;
}

/** Rest landed here and a Forge action is available (absent forgeAvailable = false). */
export function forgeHighlighted(view: ProfileView | null, highlight: boolean | undefined): boolean {
  return !!highlight && !!view?.forgeAvailable;
}

const RARITY_WORD: Readonly<Record<Rarity, string>> = { common: 'Common', magic: 'Magic', rare: 'Rare', legendary: 'Legendary', set: 'Set', mythic: 'Mythic' };
const RARITY_ORDER: readonly Rarity[] = ['common', 'magic', 'rare', 'legendary', 'set', 'mythic'];
const END_TEXT: Readonly<Record<LastExpeditionView['end'], string>> = {
  gate: 'Ended at the sealed Vigil gate',
  victory: 'The Vigil fell',
  abandoned: 'Abandoned',
  rest: 'Rested at the Chapel',
};

/** The footer's last expedition, as lines (null member or absent → no lines). */
export function lastExpeditionLines(l: LastExpeditionView | null | undefined): { head: string; lines: string[]; items: { text: string; rarity: Rarity }[]; best: { name: string; rarity: Rarity } | null } | null {
  if (!l) return null;
  const items = RARITY_ORDER.filter((r) => (l.itemsByRarity[r] ?? 0) > 0).map((r) => ({ text: `${formatInt(l.itemsByRarity[r] ?? 0)} ${RARITY_WORD[r]}`, rarity: r }));
  return {
    head: `Last expedition · Descent ${roman(l.descent)}`,
    lines: [
      `${END_TEXT[l.end]} · floor ${l.floorReached} of ${FLOORS_PER_DESCENT}`,
      `${plural(l.roomsCleared, 'room')} cleared · ${formatDuration(l.timeSec)} · ${plural(l.deaths, 'death')}`,
    ],
    items,
    best: l.bestFind,
  };
}

/** Save health words for the far side ("Not saved" seal while failing, SPEC §7.13). */
export function saveHealthText(view: ProfileView | null): { text: string; seal: boolean } {
  if (!view) return { text: '', seal: false };
  if (view.isDebug) return { text: 'Debug, not saved', seal: true };
  if (view.saveHealth === 'failing') return { text: 'Not saved', seal: true };
  if (view.saveHealth === 'readOnly') return { text: 'Read only', seal: true };
  return { text: 'Progress saved at every room', seal: false };
}

/** Hero card lines (far side, read-only). */
export function heroCardLines(view: ProfileView): { title: string; stats: string; wallet: string; progress: string } {
  const c = view.hero;
  const p = progressOf(view);
  const wallet = [`Grave Ash ${formatInt(view.wallet.ash)}`, `Oath Embers ${formatInt(view.wallet.embers)}`];
  if (view.wallet.tears > 0) wallet.push(`Martyr's Tears ${formatInt(view.wallet.tears)}`);
  const unlocked = unlockedDescents(view);
  return {
    title: `Revenant · Level ${c.level}`,
    stats: `Strike ${(Math.round(c.strike * 10) / 10).toFixed(1)} · Toughness ${Math.round(c.toughness)} · Life ${Math.round(c.life)} · Armour ${Math.round(c.armour)}`,
    wallet: wallet.join(' · '),
    progress: `${unlocked > 1 ? `Descents I${DASH}${roman(unlocked)}` : 'Descent I'} open · ${plural(p.floorsCleared, 'floor')} cleared · ${plural(p.runs, 'run')}`,
  };
}

/** Strike / Toughness definitions (SPEC §7.4; read-only text on the hero card, no "i" button on the far side). */
export const STRIKE_TOUGHNESS_NOTE = 'Strike: damage per second of the Grave Cleave combo. Toughness: effective life against a knight\'s cleave and an ember bolt.';
