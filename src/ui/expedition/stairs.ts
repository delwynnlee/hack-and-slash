/**
 * Stairs summary and "Leave it?" (SPEC §1.4, §4.8, §7.2; pure, no DOM; tests/ui-stairs.test.ts). F builds the
 * `StairsSummary` when the director sets the stairs exit (floors 1–2); E's 'stairs' screen shows:
 *
 *  1. "Leave it?" first when Rare+ items are still on the floor (`leftBehind` non-empty): what is left and where, with
 *     **Go back** (primary: play resumes, the shell clears the stairs exit) and **Leave it** (→ the summary).
 *  2. The floor summary: floor name, items by rarity, XP gained, best find (plus time, chambers, encounters, foes,
 *     currency) with **Descend** (floor + 1) and **Rest at the Chapel** (thumb column, bottom).
 *
 * The rows reuse the results card's row model (`CourtyardRow`, one-line labels, values wrapping between parts).
 *
 * Inc 3 (R5; lead decision, owner ruling 2026-12-01 item 5): floor 3's END asks "Leave it?" like the stairs. With
 * `StairsSummary.runEnd` set ('gate' = the sealed Vigil gate, 'victory' = the Vigil's open gate) the screen shows ONLY
 * "Leave it?" — the words say that leaving ends the expedition, the card names the ending — and no summary, no
 * Descend / Rest: Leave → `onLeaveIt('leave')` (the shell shows the expedition results), Go back → `onLeaveIt('goBack')`.
 */
import { VIGIL_BROKEN_TEXT } from '../../content/dungeons/ossuary/boss';
import { OSSUARY_FLOORS, SEALED_GATE_TEXT } from '../../content/dungeons/ossuary/descents';
import { VEILED_TITLE } from '../../content/items/names';
import type { ExpeditionStats } from '../../meta/types';
import type { CurrencyId, Rarity } from '../../sim/items/types';
import { formatDuration, formatInt, plural } from '../format';
import { CURRENCY_NAMES } from '../hud/toastQueue';
import { roman } from '../hud/roomText';
import type { CourtyardRow } from '../screens/ResultsScreen';
import type { StairsSummary } from '../types';

export type StairsStep = 'leaveIt' | 'summary';

const RARITY_ORDER: readonly Rarity[] = ['common', 'magic', 'rare', 'legendary', 'mythic', 'set'];
const RARITY_WORD: Readonly<Record<Rarity, string>> = { common: 'Common', magic: 'Magic', rare: 'Rare', legendary: 'Legendary', set: 'Set', mythic: 'Mythic' };

/**
 * The steps the screen walks through: "Leave it?" only when Rare+ loot is left on the floor. A run end (Inc 3, R5) is
 * "Leave it?" alone: the shell shows the expedition results after it, never the floor summary.
 */
export function stairsSteps(s: StairsSummary): StairsStep[] {
  if (s.runEnd) return ['leaveIt'];
  return s.leftBehind.length > 0 ? ['leaveIt', 'summary'] : ['summary'];
}

/** Inc 3: the ending a run-end "Leave it?" names on its card (the Vigil broken, or the sealed gate), else null. */
export function runEndLine(s: Pick<StairsSummary, 'runEnd'>): string | null {
  return s.runEnd === 'victory' ? VIGIL_BROKEN_TEXT : s.runEnd === 'gate' ? SEALED_GATE_TEXT : null;
}

/** Inc 3: what leaving at a run end costs (the "Leave it?" note's second line). */
export const RUN_END_LEAVE_TEXT = 'Leaving ends the expedition; what lies on the ground is lost.';

/**
 * The step a show opens on. A repeated show of the SAME summary (the session re-shows it after a pause, backgrounding,
 * rotation or context loss) keeps the step the player had reached, so "Leave it" is not asked twice; a new summary
 * starts at its first step.
 */
export function showStep(prev: { summary: StairsSummary | null; step: StairsStep } | null, s: StairsSummary): StairsStep {
  const steps = stairsSteps(s);
  if (prev && prev.summary === s && steps.includes(prev.step)) return prev.step;
  return steps[0];
}

/** "Descent I · Floor 1 of 3". */
export function floorLine(s: Pick<StairsSummary, 'descent' | 'floor' | 'floors'>): string {
  return `Descent ${roman(s.descent)} · Floor ${s.floor} of ${s.floors}`;
}

export interface LeaveItModel {
  question: string;
  /**
   * "A Rare Heater still lies on this floor." / "3 Rare or better items still lie on this floor."; a named item reads
   * "The Last Bastion (Legendary) still lies …", a veiled one "A veiled Legendary relic still lies …".
   */
  text: string;
  /** Inc 3, a run end only: RUN_END_LEAVE_TEXT; else null. */
  ends: string | null;
  /** Up to 4 items: name and rarity. */
  items: { name: string; rarity: Rarity }[];
  more: number;
  back: string;
  leave: string;
}

export function leaveItModel(s: StairsSummary): LeaveItModel {
  const n = s.leftBehind.length;
  const sorted = [...s.leftBehind].sort((a, b) => RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity));
  const first = sorted[0];
  const text = n === 1 && first ? `${oneItem(first.name, first.rarity)} still lies on this floor.`
    : n === 0 ? 'Nothing of note is left on this floor.'
      : `${n} Rare or better items still lie on this floor.`;
  return {
    question: 'Leave it?', text, ends: s.runEnd ? RUN_END_LEAVE_TEXT : null,
    items: sorted.slice(0, 4).map((l) => ({ name: l.name, rarity: l.rarity })), more: Math.max(0, n - 4),
    back: 'Go back', leave: n <= 1 ? 'Leave it' : 'Leave them',
  };
}

/** One left-behind item in words: "A Rare Heater", "The Last Bastion (Legendary)", "A veiled Legendary relic". */
function oneItem(name: string, rarity: Rarity): string {
  const word = RARITY_WORD[rarity];
  if (name === VEILED_TITLE) return `A veiled ${word} relic`;
  if (rarity === 'legendary' || rarity === 'mythic') return `${name} (${word})`;
  return `${/^[aeiou]/i.test(word) ? 'An' : 'A'} ${word} ${name}`;
}

/** The next floor's name ("The Niche Galleries"), or null on the last floor. */
export function nextFloorName(s: Pick<StairsSummary, 'floor' | 'floors'>): string | null {
  return s.floor < s.floors ? OSSUARY_FLOORS[s.floor]?.name ?? null : null;
}

/** The summary's buttons. */
export function stairsButtons(s: StairsSummary): { descend: string; descendSub: string; rest: string; restSub: string } {
  const next = nextFloorName(s);
  return {
    descend: `Descend to floor ${Math.min(s.floors, s.floor + 1)}`,
    descendSub: next ?? '',
    rest: 'Rest at the Chapel',
    restSub: `Continue later from floor ${Math.min(s.floors, s.floor + 1)}'s entry`,
  };
}

const one = (label: string, text: string): CourtyardRow => ({ label, kind: 'stat', parts: [{ text }] });

/** Items by rarity from the floor's stats (rarity order, zero counts left out). */
export function rarityParts(st: ExpeditionStats): { text: string; rarity: Rarity }[] {
  return RARITY_ORDER.filter((r) => (st.itemsByRarity[r] ?? 0) > 0).map((r) => ({ text: `${formatInt(st.itemsByRarity[r] ?? 0)} ${RARITY_WORD[r]}`, rarity: r }));
}

/** The floor summary rows (SPEC §7.2: items by rarity, XP gained, best find; plus time and the floor's counts). */
export function stairsRows(s: StairsSummary): CourtyardRow[] {
  const st = s.stats;
  const rows: CourtyardRow[] = [one('Time', formatDuration(s.timeSec)), one('Chambers cleared', formatInt(st.roomsCleared))];
  rows.push(one('Encounters', formatInt(st.encountersCleared)));
  rows.push({ label: 'Foes slain', kind: 'list', parts: [{ text: formatInt(st.kills) }, ...(st.elites > 0 ? [{ text: plural(st.elites, 'elite') }] : [])] });
  const extra: string[] = [];
  if (st.chestsOpened > 0) extra.push(plural(st.chestsOpened, 'chest'));
  if (st.secretsFound > 0) extra.push(st.secretsFound === 1 ? 'the secret' : plural(st.secretsFound, 'secret'));
  if (extra.length > 0) rows.push({ label: 'Opened', kind: 'list', parts: extra.map((text) => ({ text })) });
  const items = rarityParts(st);
  rows.push(items.length > 0 ? { label: 'Items found', kind: 'rarity', parts: items } : one('Items found', 'None'));
  const cur: { id: CurrencyId; n: number }[] = [{ id: 'ash', n: st.ash }, { id: 'embers', n: st.embers }, { id: 'tears', n: st.tears }];
  const got = cur.filter((c) => c.n > 0);
  if (got.length > 0) rows.push({ label: 'Currency', kind: 'list', parts: got.map((c) => ({ text: `+${formatInt(c.n)} ${CURRENCY_NAMES[c.id]}` })) });
  const bestUid = s.spoils.bestFindUid ?? st.bestFindUid;
  const best = bestUid ? s.spoils.items.find((i) => i.uid === bestUid) : undefined;
  if (best) rows.push({ label: 'Best find', kind: 'find', parts: [{ text: best.name, rarity: best.rarity }] });
  const xp = [{ text: `+${formatInt(st.xp)} XP` }];
  if (st.levels > 0) xp.push({ text: `${plural(st.levels, 'level')} gained` });
  rows.push({ label: 'Experience', kind: 'list', parts: xp });
  if (st.deaths > 0) rows.push(one('Deaths', formatInt(st.deaths)));
  return rows;
}

/** The NavigationLog detail of a stairs choice (report v3, SPEC §9); a run end adds "end <runEnd>". */
export function navDetail(s: StairsSummary): string {
  return `d${s.descent} f${s.floor} ${Math.round(s.timeSec)}s left ${s.leftBehind.length}${s.runEnd ? ` end ${s.runEnd}` : ''}`;
}
