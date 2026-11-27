/**
 * Browser-platform glue for the game shell: service-worker registration, page lifecycle (hidden /
 * shown) and user-gesture hooks. Each installer returns a disposer.
 */

/**
 * Register the generated precaching service worker (dist/sw.js). Only production PWA builds have
 * one: the single-file build and the dev server skip it.
 */
export function registerServiceWorker(win: Window = window): void {
  if (__SINGLE_FILE__ || !import.meta.env.PROD) return;
  const nav = win.navigator;
  if (!('serviceWorker' in nav) || !win.isSecureContext) return;
  const register = (): void => {
    nav.serviceWorker.register('./sw.js', { scope: './' }).catch((err: unknown) => {
      console.warn('[hc] service worker registration failed', err);
    });
  };
  if (win.document.readyState === 'complete') register();
  else win.addEventListener('load', register, { once: true });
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
