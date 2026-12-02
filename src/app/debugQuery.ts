/**
 * M2 debug URL parameters (SPEC §8.7; pure, tested in tests/app-session.test.ts). Owner: stream F.
 *
 *  - `?forceDrop=<rarity>`: the first item roll of the next registered source that dies is that rarity
 *    (LootContext.debugForce; gates ignored); `?courtyardSeed=N`: fixed courtyard plans and world seed;
 *    `?heroLevel=N`: the in-memory hero's level. Inc 2: `?dungeonSeed=N` (the expedition's runSeed), `?descent=1..5`
 *    (Descend's default Descent), `?floor=1..3` (start floor), `?revealSecret=1` (the floor's trapdoor starts revealed);
 *    `?bossPhase=1|2` starts a new expedition in that phase of the Vigil arena.
 *  - Any debug parameter runs on an IN-MEMORY hero (profile mode 'debug': nothing is ever written, the owner's
 *    `hc.*` hero is never read), with the "Debug — not saved" banner and the report flag "debug drops: yes".
 *  - `?devSave=1` keeps real persistence under the `hc.dev.` prefix (profile mode 'devSave'), so smoke can
 *    exercise reload; forced drops still flag the report.
 */
import type { Rarity } from '../sim/types';

export interface DebugQuery {
  /** Profile mode: 'normal' (the owner's hc.* hero), 'debug' (in-memory hero) or 'devSave' (hc.dev.* keys). */
  mode: 'normal' | 'debug' | 'devSave';
  forceDrop?: Rarity;
  courtyardSeed?: number;
  heroLevel?: number;
  /** Inc 2 (SPEC §8.7, smoke "ossuary"): the expedition's runSeed, the Descent, the start floor, the trapdoor revealed. */
  dungeonSeed?: number;
  descent?: number;
  floor?: 1 | 2 | 3;
  revealSecret?: boolean;
  bossPhase?: 1 | 2;
  /** The report flag "debug drops: yes". */
  debugDrops: boolean;
}

const FORCEABLE: readonly Rarity[] = ['common', 'magic', 'rare', 'legendary', 'mythic'];
const DEBUG_KEYS = ['forceDrop', 'courtyardSeed', 'heroLevel', 'dungeonSeed', 'descent', 'floor', 'bossPhase', 'revealSecret'];

function param(search: string, key: string): string | null {
  const m = new RegExp(`[?&]${key}=([^&#]*)`).exec(search);
  if (!m) return null;
  // A malformed escape (`?forceDrop=%`, a truncated link) must not throw in the Game constructor (QA LIFE-3). The
  // raw value keeps the key present, so the run stays on the in-memory debug hero; the validators reject it.
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

/** Parse the M2 debug parameters of a location search string ("?a=1&b=2"). */
export function debugFromQuery(search: string): DebugQuery {
  const devSave = param(search, 'devSave') === '1';
  const anyDebug = DEBUG_KEYS.some((k) => param(search, k) !== null);
  const out: DebugQuery = { mode: devSave ? 'devSave' : anyDebug ? 'debug' : 'normal', debugDrops: false };
  const fd = param(search, 'forceDrop');
  if (fd !== null && (FORCEABLE as readonly string[]).includes(fd)) out.forceDrop = fd as Rarity;
  const seed = param(search, 'courtyardSeed');
  if (seed !== null && /^\d{1,10}$/.test(seed)) out.courtyardSeed = Number(seed) >>> 0;
  const lv = param(search, 'heroLevel');
  if (lv !== null && /^\d{1,2}$/.test(lv)) out.heroLevel = Math.max(1, Math.min(20, Number(lv)));
  const ds = param(search, 'dungeonSeed');
  if (ds !== null && /^\d{1,10}$/.test(ds)) out.dungeonSeed = Number(ds) >>> 0;
  const de = param(search, 'descent');
  if (de !== null && /^[1-5]$/.test(de)) out.descent = Number(de);
  const fl = param(search, 'floor');
  if (fl !== null && /^[1-3]$/.test(fl)) out.floor = Number(fl) as 1 | 2 | 3;
  const phase = param(search, 'bossPhase');
  if (phase === '1' || phase === '2') out.bossPhase = phase === '1' ? 1 : 2;
  if (param(search, 'revealSecret') === '1') out.revealSecret = true;
  out.debugDrops = out.mode === 'debug' || out.forceDrop !== undefined;
  return out;
}
