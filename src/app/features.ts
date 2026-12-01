/**
 * Feature flags and deploy safety (SPEC §2.6). Owner after W0: stream F (the lead owns the FEATURES values).
 *
 *  - `FEATURES` holds one line per feature. 'on' = everywhere; 'preview' = only on devices that opted in under
 *    Settings → Device tests → Preview features; 'off' = hidden everywhere.
 *  - Kill switch: hiding a bad increment is a one-line commit setting its flag to 'preview' (or 'off'), never a
 *    revert. Hidden features keep their saves untouched: the profile loader never deletes data of a hidden feature.
 *  - The preview opt-in lives in localStorage `hc.preview` (a JSON array of FeatureIds, NOT a SaveStore), so it
 *    works inside the installed Home Screen app, where Safari URL parameters never arrive. Unknown ids and
 *    malformed values are ignored; storage failures degrade to "no opt-ins" (persist/storage never throws).
 *
 * Inc 1 values (M2_PLAN §2.2, owner decision Q1 = yes on 2026-11-28):
 *  - `courtyard` was 'preview' at the contract tag `m2-inc1-contracts` (SPEC §2.6, M2_PLAN §1.1 #7: nothing
 *    half-built is reachable from the title while the streams merge; devices and the smoke spoils pass opted in
 *    through `hc.preview`). It is 'on' since the Inc 1 integration, after the spoils smoke pass (lead ruling r2.1).
 *  - `manifestIcons` 'on' (the 46 generated tier-I base icons; ProceduralIcons stays the per-key fallback and
 *    rarity frames are CSS). Never enabled in the single-file build (`__SINGLE_FILE__`, `SIDE_FILE_FEATURES`):
 *    dist-single does contain public/, but the shared single HTML must not depend on side files (SPEC §11.1).
 *  - everything else 'off' until its increment.
 *
 * Inc 2 W0 delta (lead, M2_PLAN §3.4 row 2): `ossuary`, `forge` and `floorView` are 'preview' (opt-in devices and the
 * smoke "ossuary" pass only; nothing new is reachable from the title otherwise). `ossuary` goes 'on' at the Inc 2
 * integration if green; `forge` with it; `floorView` stays 'preview' until its device gate passes (SPEC §6.1: no Inc 1
 * device chamber-probe data exists before the owner's 2026-12-02 playtest, so the Inc 2 sparse-floor probe and a
 * preview session decide). None of them loads side files, so the single-file build follows the same values (only
 * `SIDE_FILE_FEATURES` are forced off there).
 *
 * Inc 3 W0 delta (lead, M2_PLAN §4.4 row 6; docs/M2_INC3_HANDOFF.md): `vigil` and `named` stay 'off' at the contract tag
 * (nothing of Inc 3 is reachable anywhere, opted in or not, while the streams merge). What each one gates:
 *  - `vigil`: F sets `RoomStart.vigil` from it on floor 3; off → the antechamber's arena door is the sealed Vigil gate
 *    (runEnd 'cleared', the Inc 2 ending), so hiding the Vigil never strands a saved floor 3;
 *  - `named`: F sets `LootContext.pool = worldLootPool(enabled('named'))`; off → no named item drops in that world
 *    (`?forceDrop` and Device tests → "Try a reveal" still show one: they are debug drops on an in-memory hero).
 * Owner ruling 2026-12-01: features land 'on' once their increment is green, so both go 'on' at the Inc 3 integration
 * (with ACTIVE_POOL 'inc3'); tests that need them enabled before then pass their own flag map to `new Features(…)`.
 */
import { defaultStorage, safeGet, safeSet, type KeyValueStorage } from '../persist/storage';
import type { FeatureId, FeatureState, FeatureView, PreviewFeatureRow } from './contracts';

export type { FeatureId, FeatureState, FeatureView, PreviewFeatureRow };

/** Every feature id, in Device-tests display order. */
export const FEATURE_IDS: readonly FeatureId[] = ['courtyard', 'ossuary', 'floorView', 'vigil', 'named', 'forge', 'stash', 'glyphs', 'journal', 'manifestIcons'];

/** Lead-owned values (one line per feature; a bad increment is hidden by editing one line). */
export const FEATURES: Readonly<Record<FeatureId, FeatureState>> = {
  courtyard: 'on', // Inc 1: Courtyard Spoils (title card .hc-title__spoils); 'on' since the Inc 1 integration
  ossuary: 'on', // Inc 2: Descend into the Ossuary + Chapel; 'on' after the Inc 2 integration (owner ruling 2026-12-01: no device playtests)
  floorView: 'preview', // Inc 2 preview: floor presentation; its SPEC §6.1 device gate cannot be measured (no device playtests), so it stays opt-in
  vigil: 'off', // Inc 3: The Ashen Vigil ('off' at the Inc 3 W0 tag; 'on' at the Inc 3 integration if green)
  named: 'off', // Inc 3: Legendaries and the Mythic ('off' at the Inc 3 W0 tag; 'on' with ACTIVE_POOL 'inc3' at integration)
  forge: 'on', // Inc 2: Forge Salvage + Enhance (Socket + Seal in Inc 4); 'on' with the Ossuary after the Inc 2 integration
  stash: 'off', // Inc 4
  glyphs: 'off', // Inc 4
  journal: 'off', // Inc 4
  manifestIcons: 'on', // Inc 1: owner Q1 = yes; ProceduralIcons stays the per-key fallback
};

/** Labels for Settings → Device tests → Preview features. */
export const FEATURE_LABELS: Readonly<Record<FeatureId, string>> = {
  courtyard: 'Courtyard Spoils', ossuary: 'The Ossuary', floorView: 'Floor view (whole floor in one world)',
  vigil: 'The Ashen Vigil', named: 'Legendary relics', forge: 'The Forge', stash: 'Stash', glyphs: 'Glyphs and Verses',
  journal: 'Journal', manifestIcons: 'Generated item icons',
};

/** localStorage key of the preview opt-ins (a JSON array of FeatureIds). Frozen in tests/fixtures/content-ids.json. */
export const PREVIEW_KEY = 'hc.preview';

/** Features that load files from public/ at run time: never enabled in the single-file build. */
export const SIDE_FILE_FEATURES: readonly FeatureId[] = ['manifestIcons'];

/** True in `npm run build:single` (vite define `__SINGLE_FILE__`); false in the PWA build, dev and Vitest. */
export const SINGLE_FILE_BUILD: boolean = typeof __SINGLE_FILE__ === 'boolean' && __SINGLE_FILE__;

const isFeatureId = (v: unknown): v is FeatureId => typeof v === 'string' && (FEATURE_IDS as readonly string[]).includes(v);

/** The preview opt-ins stored on this device (unknown ids and malformed JSON are ignored). */
export function readPreviewOptIns(storage: KeyValueStorage = defaultStorage()): Set<FeatureId> {
  const raw = safeGet(storage, PREVIEW_KEY);
  const out = new Set<FeatureId>();
  if (raw === null) return out;
  try {
    const list: unknown = JSON.parse(raw);
    if (Array.isArray(list)) for (const v of list) if (isFeatureId(v)) out.add(v);
  } catch {
    /* malformed: no opt-ins */
  }
  return out;
}

/** Store the opt-ins (sorted in FEATURE_IDS order). Returns false when storage refused the write. */
export function writePreviewOptIns(ids: ReadonlySet<FeatureId>, storage: KeyValueStorage = defaultStorage()): boolean {
  return safeSet(storage, PREVIEW_KEY, JSON.stringify(FEATURE_IDS.filter((id) => ids.has(id))));
}

/** The app's FeatureView: flag values plus this device's preview opt-ins (read once, updated by setPreview). */
export class Features implements FeatureView {
  private readonly optIns: Set<FeatureId>;

  constructor(
    private readonly flags: Readonly<Record<FeatureId, FeatureState>> = FEATURES,
    private readonly storage: KeyValueStorage = defaultStorage(),
    /** The single-file build (default: this build): `SIDE_FILE_FEATURES` are never enabled in it. */
    private readonly singleFile: boolean = SINGLE_FILE_BUILD,
  ) {
    this.optIns = readPreviewOptIns(storage);
  }

  /** 'on', or 'preview' and opted in on this device; never a side-file feature in the single-file build. */
  enabled(id: FeatureId): boolean {
    if (this.singleFile && SIDE_FILE_FEATURES.includes(id)) return false;
    const s = this.flags[id];
    return s === 'on' || (s === 'preview' && this.optIns.has(id));
  }

  state(id: FeatureId): FeatureState { return this.flags[id]; }

  /** Opt this device in / out of a preview feature (persisted at once; takes effect on the next title visit). */
  setPreview(id: FeatureId, on: boolean): boolean {
    if (!isFeatureId(id)) return false;
    if (on) this.optIns.add(id);
    else this.optIns.delete(id);
    return writePreviewOptIns(this.optIns, this.storage);
  }

  /** Rows for Settings → Device tests → Preview features (only features whose flag is 'preview' are toggleable). */
  rows(): PreviewFeatureRow[] {
    return FEATURE_IDS.map((id) => ({ id, label: FEATURE_LABELS[id], state: this.flags[id], optedIn: this.optIns.has(id), enabled: this.enabled(id) }));
  }
}
