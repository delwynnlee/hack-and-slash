/**
 * The expedition checkpoint store `hc.run.<heroId>` (SPEC §8.1, §8.2, §8.7; Inc 2). Owner: stream C.
 *
 * Inc 2 W0 delta (lead): only the key format and the version exist (the key is frozen in tests/fixtures/content-ids.json,
 * so F's smoke "ossuary" pass and Device tests → Storage can rely on it). C adds `sanitizeRunDoc(raw): RunDoc | null`
 * (caps from meta/types.ts: RUN_GROUND_MAX, RUN_DOC_MAX_CHARS) and `createRunStore(heroId, { storage, prefix })`, a
 * SaveStore<RunDoc | null> with `refuseExternalWrites` like the hero and account stores (two tabs), written in the order
 * hero → run → account. Debug saves (?devSave=1) use the `hc.dev.` prefix: `hc.dev.run.<heroId>`.
 */
import { RUN_DOC_VERSION } from '../meta/types';
import type { ProfilePrefix } from './hero';

/** SaveStore version of the run document (meta/types.ts RUN_DOC_VERSION). */
export const RUN_SAVE_VERSION = RUN_DOC_VERSION;

/** `${prefix}run.${heroId}`: 'hc.run.<id>' (owner), 'hc.dev.run.<id>' (debug saves). */
export function runKey(heroId: string, prefix: ProfilePrefix = 'hc.'): string {
  return `${prefix}run.${heroId}`;
}
