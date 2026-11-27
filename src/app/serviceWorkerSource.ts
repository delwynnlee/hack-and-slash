/**
 * Source text of the generated service worker (dist/sw.js). Pure string building, no DOM or Node
 * APIs: vite.config.ts calls it at build time with the precache list, and
 * tests/platform-sw.test.ts runs the result against fake Cache / Clients APIs.
 *
 * Strategy (offline-first PWA with content-hashed assets):
 *  - install: precache every emitted file plus everything in public/ into `hc-<version>`, fetched
 *    with `cache: 'reload'` so a stale HTTP-cached index.html can never be stored next to new assets
 *    (any failure fails the install; the previous worker stays in charge).
 *    The worker does NOT skip waiting: while any page still runs the previous build, the previous
 *    worker keeps serving it from the previous cache (the browser's own lifecycle guarantee).
 *  - A page applies a waiting update only at boot, before it loads anything else (platform.ts
 *    applyWaitingUpdate → message 'hc-skip-waiting' → controllerchange → reload). A run in progress
 *    is never interrupted, and a page never runs one build's HTML against another build's files.
 *  - activate: claim clients; delete old `hc-*` caches EXCEPT the one of the previously active
 *    worker (recorded in the meta cache): a second tab still running that build may need its
 *    lazily imported chunks. It is deleted once a page running the current build reports that it is
 *    the only window ('hc-booted'), or at the next activation.
 *  - fetch (same-origin GET), matched on URL only (ignoreSearch + ignoreVary — preview servers send
 *    'Vary: Origin' and module scripts carry Origin, which would make every script miss offline):
 *    navigations → the current cache's index.html (so ./?perf=1 works offline), network only when it
 *    is missing. Other requests → current cache, then
 *    any older `hc-*` cache (files of a page still running an older build), then the network.
 *    A failed non-navigation request is a network error, never index.html in place of a script.
 */

export interface ServiceWorkerSourceOptions {
  /** Cache name for this build, e.g. 'hc-1a2b3c4d5e6f'. Must start with CACHE_PREFIX. */
  cacheName: string;
  /** URLs to precache, relative to the worker (e.g. './', './index.html', './assets/x.js'). */
  assets: readonly string[];
}

export const CACHE_PREFIX = 'hc-';
/** Meta cache (outside the `hc-` prefix): remembers the cache of the last activated worker. */
export const META_CACHE = 'hcmeta-v1';
export const META_ACTIVE_KEY = './__hc_active_cache__';
/** Messages a page sends to the worker. */
export const SW_MSG_SKIP_WAITING = 'hc-skip-waiting';
export const SW_MSG_BOOTED = 'hc-booted';

export function serviceWorkerSource(o: ServiceWorkerSourceOptions): string {
  if (!o.cacheName.startsWith(CACHE_PREFIX)) throw new Error(`cache name must start with ${CACHE_PREFIX}`);
  const assets = Array.from(new Set(o.assets));
  return `/* Hollow Covenant service worker — generated at build (src/app/serviceWorkerSource.ts) */
'use strict';
const CACHE = ${JSON.stringify(o.cacheName)};
const PREFIX = ${JSON.stringify(CACHE_PREFIX)};
const META = ${JSON.stringify(META_CACHE)};
const META_ACTIVE = ${JSON.stringify(META_ACTIVE_KEY)};
const SHELL = './index.html';
const ASSETS = ${JSON.stringify(assets)};
/** Hashed, immutable assets: match on URL alone. Servers often send 'Vary: Origin' and module
 *  scripts / crossorigin CSS carry an Origin header the precache request did not, so a Vary-aware
 *  match would miss every script offline. The query is ignored too (./?perf=1). */
const MATCH = { ignoreSearch: true, ignoreVary: true };

/**
 * Fetch every asset past the HTTP cache. A redirected response is stored as a plain copy: Safari
 * refuses to answer a navigation with a redirected response from a service worker.
 */
async function precache() {
  const cache = await caches.open(CACHE);
  await Promise.all(ASSETS.map(async (url) => {
    const res = await fetch(new Request(url, { cache: 'reload' }));
    if (!res.ok) throw new Error('precache failed: ' + url + ' ' + res.status);
    const clean = res.redirected
      ? new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers })
      : res;
    await cache.put(url, clean);
  }));
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache());
});

async function readActive() {
  try {
    const meta = await caches.open(META);
    const res = await meta.match(META_ACTIVE);
    return res ? await res.text() : null;
  } catch (err) {
    return null;
  }
}

async function writeActive(name) {
  const meta = await caches.open(META);
  await meta.put(META_ACTIVE, new Response(name, { headers: { 'content-type': 'text/plain' } }));
}

/** Delete old hc-* caches, keeping the current one and (optionally) one more. */
async function prune(keep) {
  const keys = await caches.keys();
  await Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE && k !== keep).map((k) => caches.delete(k)));
}

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const previous = await readActive();
    await prune(previous !== CACHE ? previous : null);
    await writeActive(CACHE);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  const msg = e.data;
  if (!msg || typeof msg.type !== 'string') return;
  if (msg.type === ${JSON.stringify(SW_MSG_SKIP_WAITING)}) {
    self.skipWaiting();
  } else if (msg.type === ${JSON.stringify(SW_MSG_BOOTED)}) {
    // A page finished booting. If it runs this build (its entry script is in the current cache) and
    // it is the only window, no page can need an older cache any more.
    e.waitUntil((async () => {
      if (typeof msg.entry !== 'string') return;
      const cache = await caches.open(CACHE);
      const own = await cache.match(new URL(msg.entry, self.location.href).href, MATCH);
      if (!own) return;
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (windows.length <= 1) await prune(null);
    })());
  }
});

async function respond(request) {
  const cache = await caches.open(CACHE);
  const navigate = request.mode === 'navigate';
  const own = await cache.match(request, MATCH);
  if (own) return own;
  if (navigate) {
    const shell = await cache.match(SHELL, MATCH);
    if (shell) return shell;
  } else {
    // A page still running an older build asks for one of its own hashed files.
    const old = await caches.match(request, MATCH);
    if (old) return old;
  }
  try {
    return await fetch(request);
  } catch (err) {
    if (navigate) {
      const shell = await caches.match(SHELL, MATCH);
      if (shell) return shell;
    }
    return Response.error();
  }
}

self.addEventListener('fetch', (e) => {
  const request = e.request;
  if (request.method !== 'GET') return;
  if (new URL(request.url).origin !== self.location.origin) return;
  e.respondWith(respond(request));
});
`;
}
