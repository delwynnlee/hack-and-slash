/**
 * Documented no-op implementations of every M2 UiCallbacks member (SPEC §2.4), so the shell (Game.ts) and the
 * dev preview (ui/preview.ts) compile and behave exactly as in M1 until stream F wires the real ones. Owner
 * after W0: stream E (F replaces the spread in Game.ts callback by callback).
 *
 * Defaults: navigation callbacks do nothing; every inventory action returns `{ ok: false, reason: STUB_REASON }`;
 * `getProfileView` → null (no hero); `getPreviewFeatures` → []; `onBakeProbe` → an empty, uncapped result;
 * `getStorageUsage` → no keys and no estimate; `deleteOldReports` → 0; metrics and prompt answers are dropped.
 * Inc 2 W0 delta: `onStairsDescend` and `onLeaveIt` do nothing; `getFloorMap` → null (no expedition).
 * Inc 3 W0 delta: `onTryReveal` does nothing (F wires the in-memory reveal world).
 */
import type { InventoryActions, OpResult, UiCallbacks } from './types';

/** The M2 members of UiCallbacks. */
export type M2CallbackKeys =
  | 'onEnterCourtyard' | 'onEnterChapel' | 'onDescend' | 'onContinueExpedition' | 'onRest' | 'onOpenInventory'
  | 'onCloseInventory' | 'onAbandonExpedition' | 'inventory' | 'getProfileView' | 'onResultsPrompt'
  | 'setPreviewFeature' | 'getPreviewFeatures' | 'onBakeProbe' | 'getStorageUsage' | 'deleteOldReports' | 'onUiMetric'
  // Inc 2 W0 delta
  | 'onStairsDescend' | 'onLeaveIt' | 'getFloorMap'
  // Inc 3 W0 delta
  | 'onTryReveal';

/** Reason returned by every stubbed inventory action. */
export const STUB_REASON = 'Not available in this build';

const notAvailable = (): OpResult => ({ ok: false, reason: STUB_REASON });

/** Inventory actions that refuse everything (no profile yet). */
export function stubInventoryActions(): InventoryActions {
  return {
    equip: notAvailable, unequip: notAvailable, salvage: notAvailable, markJunk: notAvailable, favourite: notAvailable,
    markSeen: notAvailable, sort: notAvailable, takeRecovered: notAvailable, enhance: notAvailable,
    socket: notAvailable, unsocket: notAvailable, seal: notAvailable, toStash: notAvailable, toBag: notAvailable,
  };
}

/** A fresh set of no-op M2 callbacks (see module doc). */
export function m2CallbackStubs(): Pick<UiCallbacks, M2CallbackKeys> {
  const noop = (): void => undefined;
  return {
    onEnterCourtyard: noop, onEnterChapel: noop, onDescend: noop, onContinueExpedition: noop, onRest: noop,
    onOpenInventory: noop, onCloseInventory: noop, onAbandonExpedition: noop,
    inventory: stubInventoryActions(),
    getProfileView: () => null,
    onResultsPrompt: noop,
    setPreviewFeature: noop,
    getPreviewFeatures: () => [],
    onBakeProbe: () => Promise.resolve({ rows: [], peakRtMB: 0, capped: false }),
    getStorageUsage: () => ({ keys: [], totalChars: 0, estimateBytes: null, quotaBytes: null }),
    deleteOldReports: () => 0,
    onUiMetric: noop,
    onStairsDescend: noop,
    onLeaveIt: noop,
    getFloorMap: () => null,
    onTryReveal: noop,
  };
}
