/**
 * The shell's expedition routes (SPEC §7.2, R18, R21; stream F), DOM-free so tests/app-expedition-routes.test.ts drives
 * the very functions Game.ts wires (Game constructs a renderer and cannot run under Vitest).
 *
 *  - `expeditionCallbacks(host)`: the UiCallbacks of the Chapel / Ossuary flow. Every ENTRY point is inert while the
 *    `ossuary` feature is not enabled on this device (M2_PLAN §1.1 #7: nothing new is reachable without the flag):
 *    Chapel, Descend, Continue and the results' Rest do nothing. The stairs, Leave it?, Rest at the stairs, the floor map
 *    and Abandon act only on a running expedition — which only the flag can start — and keep working if the preview is
 *    switched off mid-run (Device tests), so the stairs never strand the player. Pause → Abandon of a run that is not an
 *    expedition returns to the title as before.
 *  - `courtyardAbandonsExpedition`: R18 — a courtyard start abandons a saved expedition only while `ossuary` is enabled
 *    AND the profile shows a VALIDATED one (`ProfileView.expedition`, the same value E's armed confirm keys on). A stale
 *    RunDoc (its run advanced) is left for C's rescue in `resumeExpedition` / `beginExpedition` (R19: its ground goes to
 *    `recovered`; abandoning it would lose the ground and record a bogus abandoned expedition).
 *  - `abandonSavedExpedition`: the shell's side of both armed confirms — E's courtyard card (R18) and E's Chapel Descend
 *    while an expedition is saved ("Tap again: your saved expedition ends", R21) — `endExpedition('abandoned')` BEFORE the
 *    new run starts (`beginRun('courtyard')` / `beginExpedition`), under the same rule. Without it C's `beginExpedition`
 *    takes its fallback: the replaced expedition is recorded abandoned but its ground is rescued to `recovered`, which is
 *    not what the player confirmed (an abandoned expedition's ground is lost, as items left behind).
 */
import type { ExpeditionResumeView, ProfileView } from '../../meta/types';
import type { ExpeditionOps } from './expeditionOps';
import type { ChapelOpenOpts, FloorMapInput, UiCallbacks } from '../../ui/types';

/** The expedition session as the routes use it (ExpeditionSession; a structural type so tests can fake it). */
export interface ExpeditionControls {
  abandon(): 'abandoned' | 'results';
  rest(): void;
  stairsDescend(): void;
  leaveIt(choice: 'leave' | 'goBack'): void;
  floorMap(): FloorMapInput | null;
}

/** What the routes need from the shell (Game.ts implements it). */
export interface ExpeditionRouteHost {
  /** `features.enabled('ossuary')`, read at every call (a preview toggle takes effect at once). */
  ossuaryEnabled(): boolean;
  /** The running expedition, or null. */
  expedition(): ExpeditionControls | null;
  /** End any running session and open the Chapel (Game.enterChapel). */
  enterChapel(opts?: ChapelOpenOpts): void;
  /** Start an expedition (Game.startExpedition: a new one into `descent`, or Continue). */
  startExpedition(start: { kind: 'new'; descent: number } | { kind: 'continue' }): void;
  /** The `?descent=N` debug override of the Descent picker (SPEC §8.7), if any. */
  debugDescent(): number | undefined;
  /** End the running run and show the title (pause → Abandon outside an expedition). */
  quitToTitle(): void;
}

export type ExpeditionCallbacks = Pick<UiCallbacks,
  'onAbandonExpedition' | 'onEnterChapel' | 'onDescend' | 'onContinueExpedition' | 'onRest' | 'onStairsDescend' | 'onLeaveIt' | 'getFloorMap'>;

/** The Chapel / Ossuary UiCallbacks (see the module doc). */
export function expeditionCallbacks(h: ExpeditionRouteHost): ExpeditionCallbacks {
  const exp = (): ExpeditionControls | null => h.expedition();
  return {
    // Pause → Abandon (R21): an expedition ends and the Chapel opens — unless it had already ended at the floor-3 gate
    // (the pause opened during the results banner): then its results show and the Chapel must not cover them.
    onAbandonExpedition: () => {
      const e = exp();
      if (!e) { h.quitToTitle(); return; }
      if (e.abandon() === 'results') return;
      h.enterChapel();
    },
    onEnterChapel: () => { if (h.ossuaryEnabled()) h.enterChapel(); },
    onDescend: (descent) => { if (h.ossuaryEnabled()) h.startExpedition({ kind: 'new', descent: h.debugDescent() ?? descent }); },
    onContinueExpedition: () => { if (h.ossuaryEnabled()) h.startExpedition({ kind: 'continue' }); },
    onRest: () => {
      const e = exp();
      if (e) e.rest();
      else if (h.ossuaryEnabled()) h.enterChapel({ highlightForge: true });   // results → Rest (the expedition already ended)
    },
    onStairsDescend: () => { exp()?.stairsDescend(); },
    onLeaveIt: (choice) => { exp()?.leaveIt(choice); },
    getFloorMap: () => exp()?.floorMap() ?? null,
  };
}

/** R18: does a courtyard start abandon the saved expedition first? (See the module doc.) */
export function courtyardAbandonsExpedition(ossuaryEnabled: boolean, view: { readonly expedition?: ExpeditionResumeView | null } | Pick<ProfileView, 'expedition'> | null): boolean {
  return ossuaryEnabled && !!view && view.expedition != null;
}

/**
 * A new run (Chapel → Descend, or a courtyard start) is about to begin: end a VALIDATED saved expedition first
 * (`endExpedition('abandoned')` with its saved statistics), the rule of `courtyardAbandonsExpedition`. Returns true when it
 * ended one. A stale checkpoint is left for C's rescue (R19).
 */
export function abandonSavedExpedition(
  ossuaryEnabled: boolean, view: Parameters<typeof courtyardAbandonsExpedition>[1], ops: Pick<ExpeditionOps, 'saved' | 'end'>,
): boolean {
  if (!courtyardAbandonsExpedition(ossuaryEnabled, view)) return false;
  const saved = ops.saved();
  if (!saved) return false;
  ops.end('abandoned', saved.stats);
  return true;
}
