/**
 * Browser-platform glue for the game shell: service-worker registration and updates, page lifecycle
 * (hidden / shown) and user-gesture hooks. Each installer returns a disposer.
 *
 * Service-worker update flow (strategy in serviceWorkerSource.ts):
 *   1. registerServiceWorker() after boot: registers ./sw.js, tells the active worker this page has
 *      booted (so it may drop caches no page needs), and re-checks for an update whenever the page
 *      becomes visible again (iOS Home-Screen apps are resumed far more often than relaunched).
 *   2. A new worker installs in the background and WAITS; the running page keeps its build.
 *   3. At the next launch, applyWaitingUpdate() runs before anything else is loaded: it activates the
 *      waiting worker and reloads once into the new build (the boot veil stays up meanwhile).
 */
import { SW_MSG_BOOTED, SW_MSG_SKIP_WAITING } from './serviceWorkerSource';

/** Production PWA builds only: the single-file build and the dev server have no service worker. */
const SW_BUILD = !__SINGLE_FILE__ && import.meta.env.PROD;
/** Minimum time between update checks triggered by the page becoming visible (ms). */
export const SW_UPDATE_INTERVAL_MS = 30 * 60 * 1000;
/** How long boot waits for a waiting worker to take over before giving up (ms). */
const SW_APPLY_TIMEOUT_MS = 3000;
/** A boot-time update reload is not repeated within this window (guards against reload loops). */
const SW_RELOAD_GUARD_MS = 15000;
const SW_RELOAD_KEY = 'hc.swReloadAt';

export interface ServiceWorkerOptions {
  /** Override the build check (tests). */
  enabled?: boolean;
  /** Entry script URL of this build, reported to the worker (default: this module's URL). */
  entry?: string;
  now?: () => number;
}

function swContainer(win: Window, enabled: boolean): ServiceWorkerContainer | null {
  if (!enabled || !win.isSecureContext) return null;
  const nav = win.navigator;
  return 'serviceWorker' in nav ? nav.serviceWorker : null;
}

/**
 * Register the generated precaching service worker (dist/sw.js). Returns a disposer for the
 * visibility listener that drives update checks.
 */
export function registerServiceWorker(win: Window = window, opts: ServiceWorkerOptions = {}): () => void {
  const sw = swContainer(win, opts.enabled ?? SW_BUILD);
  if (!sw) return () => undefined;
  const now = opts.now ?? (() => Date.now());
  const entry = opts.entry ?? import.meta.url;
  let reg: ServiceWorkerRegistration | null = null;
  let lastCheck = now();
  let disposed = false;

  const register = (): void => {
    sw.register('./sw.js', { scope: './' }).then((r) => {
      reg = r;
      // The controlling worker may prune older caches once this (current) page is the only window.
      sw.controller?.postMessage({ type: SW_MSG_BOOTED, entry });
    }).catch((err: unknown) => {
      console.warn('[hc] service worker registration failed', err);
    });
  };
  const onVisible = (): void => {
    if (disposed || win.document.visibilityState !== 'visible' || !reg) return;
    const t = now();
    if (t - lastCheck < SW_UPDATE_INTERVAL_MS) return;
    lastCheck = t;
    reg.update().catch(() => undefined); // offline: try again next time
  };

  if (win.document.readyState === 'complete') register();
  else win.addEventListener('load', register, { once: true });
  win.document.addEventListener('visibilitychange', onVisible);
  return () => {
    disposed = true;
    win.removeEventListener('load', register);
    win.document.removeEventListener('visibilitychange', onVisible);
  };
}

function readReloadMark(win: Window): number {
  try { return Number(win.sessionStorage.getItem(SW_RELOAD_KEY)) || 0; } catch { return 0; }
}

function writeReloadMark(win: Window, t: number): void {
  try { win.sessionStorage.setItem(SW_RELOAD_KEY, String(t)); } catch { /* storage blocked: guard is best-effort */ }
}

/**
 * Boot-time update: if a new service worker is installed and waiting, activate it and reload into
 * the new build. Resolves true when the page is reloading (the caller must not start the game), false
 * otherwise (no worker, nothing waiting, or the worker did not take over within the timeout).
 * Call before loading anything else, so no file of the old build is requested after the switch.
 */
export async function applyWaitingUpdate(win: Window = window, opts: ServiceWorkerOptions & { timeoutMs?: number } = {}): Promise<boolean> {
  const sw = swContainer(win, opts.enabled ?? SW_BUILD);
  if (!sw || !sw.controller) return false; // first visit: the installing worker activates by itself
  const now = opts.now ?? (() => Date.now());
  if (now() - readReloadMark(win) < SW_RELOAD_GUARD_MS) return false;
  let reg: ServiceWorkerRegistration | undefined;
  try {
    reg = await Promise.race([
      sw.getRegistration(),
      new Promise<undefined>((resolve) => { win.setTimeout(() => resolve(undefined), 1000); }),
    ]);
  } catch {
    return false;
  }
  const waiting = reg?.waiting;
  if (!waiting) return false;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (reload: boolean): void => {
      if (settled) return;
      settled = true;
      sw.removeEventListener('controllerchange', onChange);
      win.clearTimeout(timer);
      if (reload) {
        writeReloadMark(win, now());
        win.location.reload();
      }
      resolve(reload);
    };
    const onChange = (): void => finish(true);
    sw.addEventListener('controllerchange', onChange);
    const timer = win.setTimeout(() => finish(false), opts.timeoutMs ?? SW_APPLY_TIMEOUT_MS);
    waiting.postMessage({ type: SW_MSG_SKIP_WAITING });
  });
}

export interface PageLifecycleHandlers {
  /** The page went to the background (tab hidden, app switcher, screen locked, page hide). */
  hidden(): void;
  /** The page is visible again. */
  shown(): void;
}

/** Watch visibilitychange / pagehide / pageshow. `hidden` may be called more than once per hide. */
export function watchPageLifecycle(win: Window, h: PageLifecycleHandlers): () => void {
  const doc = win.document;
  const onVisibility = (): void => { if (doc.visibilityState === 'hidden') h.hidden(); else h.shown(); };
  const onPageHide = (): void => h.hidden();
  const onPageShow = (e: PageTransitionEvent): void => { if (e.persisted || doc.visibilityState === 'visible') h.shown(); };
  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('pagehide', onPageHide);
  win.addEventListener('pageshow', onPageShow);
  return () => {
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('pagehide', onPageHide);
    win.removeEventListener('pageshow', onPageShow);
  };
}

/**
 * Call `fn` on every user-activating input (capture phase, passive). Used to (re)unlock WebAudio:
 * iOS only resumes an AudioContext inside a gesture, and interruptions (calls, Siri) suspend it again.
 */
export function onEveryGesture(win: Window, fn: () => void): () => void {
  const opts: AddEventListenerOptions = { capture: true, passive: true };
  const types = ['pointerdown', 'pointerup', 'touchend', 'keydown'] as const;
  for (const t of types) win.addEventListener(t, fn, opts);
  return () => { for (const t of types) win.removeEventListener(t, fn, opts); };
}
