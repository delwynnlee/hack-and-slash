/**
 * The generated service worker (src/app/serviceWorkerSource.ts) run against fake CacheStorage /
 * Clients / fetch: precache, offline navigation, and the update path — a page still running the
 * previous build must never lose a file it may still request.
 */
import { describe, expect, it } from 'vitest';
import { META_ACTIVE_KEY, META_CACHE, serviceWorkerSource, SW_MSG_BOOTED, SW_MSG_SKIP_WAITING } from '../src/app/serviceWorkerSource';

const ORIGIN = 'https://game.test';
const BASE = `${ORIGIN}/hc/`;
const abs = (u: string): string => new URL(u, BASE).href;
const noSearch = (u: string): string => { const x = new URL(u); x.search = ''; return x.href; };

interface Entry { res: Response; origin: string | null }
type MatchOpts = { ignoreSearch?: boolean; ignoreVary?: boolean };
const reqOf = (req: Request | string): Request => (typeof req === 'string' ? new Request(abs(req)) : req);

/** Cache with URL / search / Vary: Origin semantics like the real Cache API. */
class FakeCache {
  readonly entries = new Map<string, Entry>();
  async match(req: Request | string, opts?: MatchOpts): Promise<Response | undefined> {
    const r = reqOf(req);
    const key = opts?.ignoreSearch ? noSearch(r.url) : r.url;
    for (const [k, v] of this.entries) {
      if ((opts?.ignoreSearch ? noSearch(k) : k) !== key) continue;
      const vary = (v.res.headers.get('vary') ?? '').toLowerCase();
      if (!opts?.ignoreVary && vary.includes('origin') && v.origin !== r.headers.get('origin')) continue;
      return v.res.clone();
    }
    return undefined;
  }
  async put(req: Request | string, res: Response): Promise<void> {
    const r = reqOf(req);
    this.entries.set(r.url, { res, origin: r.headers.get('origin') });
  }
  response(url: string): Response { return this.entries.get(abs(url))!.res; }
}

class FakeCaches {
  readonly stores = new Map<string, FakeCache>();
  async open(name: string): Promise<FakeCache> {
    let c = this.stores.get(name);
    if (!c) { c = new FakeCache(); this.stores.set(name, c); }
    return c;
  }
  async keys(): Promise<string[]> { return [...this.stores.keys()]; }
  async delete(name: string): Promise<boolean> { return this.stores.delete(name); }
  async match(req: Request | string, opts?: MatchOpts): Promise<Response | undefined> {
    for (const c of this.stores.values()) {
      const hit = await c.match(req, opts);
      if (hit) return hit;
    }
    return undefined;
  }
}

/** The web server: path → body. `offline` makes every fetch reject. */
class FakeServer {
  files = new Map<string, string>();
  offline = false;
  readonly modes: string[] = [];
  redirects = new Set<string>();
  readonly fetch = async (input: Request | string): Promise<Response> => {
    const req = typeof input === 'string' ? new Request(abs(input)) : input;
    this.modes.push(req.cache);
    if (this.offline) throw new TypeError('Failed to fetch');
    const body = this.files.get(noSearch(req.url));
    const res = new Response(body ?? 'not found', { status: body === undefined ? 404 : 200, headers: { 'content-type': 'text/plain', vary: 'Origin' } });
    if (this.redirects.has(noSearch(req.url))) Object.defineProperty(res, 'redirected', { value: true });
    return res;
  };
  deploy(files: Record<string, string>): void {
    this.files = new Map(Object.entries(files).map(([k, v]) => [abs(k), v]));
  }
}

type Listener = (e: unknown) => void;

/** One service-worker global evaluated from the generated source. */
class Worker {
  readonly listeners = new Map<string, Listener[]>();
  skipped = 0;
  claimed = 0;
  windows = 1;

  constructor(src: string, caches: FakeCaches, server: FakeServer) {
    const self = {
      location: new URL('sw.js', BASE),
      addEventListener: (type: string, fn: Listener) => { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); },
      skipWaiting: () => { this.skipped++; return Promise.resolve(); },
      clients: {
        claim: async () => { this.claimed++; },
        matchAll: async () => Array.from({ length: this.windows }, (_, i) => ({ id: String(i) })),
      },
    };
    // Relative URLs resolve against the worker's location, as in a real ServiceWorkerGlobalScope.
    const Req = class extends Request {
      constructor(input: string | Request, init?: RequestInit) { super(typeof input === 'string' ? abs(input) : input, init); }
    };
    new Function('self', 'caches', 'fetch', 'Request', 'Response', 'URL', src)(self, caches, server.fetch, Req, Response, URL);
  }

  private async dispatch(type: string, extra: Record<string, unknown>): Promise<unknown> {
    const waits: Promise<unknown>[] = [];
    let responded: Promise<Response> | null = null;
    const ev = { ...extra, waitUntil: (p: Promise<unknown>) => { waits.push(p); }, respondWith: (p: Promise<Response>) => { responded = p; } };
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
    await Promise.all(waits);
    return responded;
  }

  install(): Promise<unknown> { return this.dispatch('install', {}); }
  activate(): Promise<unknown> { return this.dispatch('activate', {}); }
  message(data: unknown): Promise<unknown> { return this.dispatch('message', { data }); }

  /** A page request: navigations, or module-script style requests that carry an Origin header. */
  async fetch(url: string, navigate = false): Promise<Response | null> {
    const real = new Request(abs(url), navigate ? {} : { headers: { origin: ORIGIN } });
    const request = { url: real.url, method: 'GET', mode: navigate ? 'navigate' : 'cors', headers: real.headers };
    const r = (await this.dispatch('fetch', { request })) as Promise<Response> | null;
    return r ? await r : null;
  }
}

const V1 = {
  './': '<html>v1</html>', './index.html': '<html>v1</html>', './manifest.webmanifest': '{}',
  './icons/apple-touch-icon.png': 'png', './icons/favicon.svg': 'svg',
  './assets/index-1.js': 'main v1', './assets/lazy-1.js': 'lazy v1',
};
const V2 = {
  './': '<html>v2</html>', './index.html': '<html>v2</html>', './manifest.webmanifest': '{}',
  './icons/apple-touch-icon.png': 'png', './icons/favicon.svg': 'svg',
  './assets/index-2.js': 'main v2', './assets/lazy-2.js': 'lazy v2',
};

const text = async (r: Response | null): Promise<string> => (r ? await r.text() : '<no response>');

async function installed(version: string, files: Record<string, string>, caches: FakeCaches, server: FakeServer): Promise<Worker> {
  const w = new Worker(serviceWorkerSource({ cacheName: `hc-${version}`, assets: Object.keys(files) }), caches, server);
  await w.install();
  return w;
}

describe('generated service worker', () => {
  it('precaches every asset past the HTTP cache, incl. icons, and serves the app offline', async () => {
    const caches = new FakeCaches(), server = new FakeServer();
    server.deploy(V1);
    const w = await installed('v1', V1, caches, server);
    expect(server.modes.every((m) => m === 'reload')).toBe(true);
    expect(w.skipped).toBe(0);
    await w.activate();
    expect(w.claimed).toBe(1);
    const store = caches.stores.get('hc-v1')!;
    expect(store.entries.has(abs('./icons/apple-touch-icon.png'))).toBe(true); // public/ files
    expect(store.entries.has(abs('./icons/favicon.svg'))).toBe(true);

    server.offline = true;
    expect(await text(await w.fetch('./', true))).toBe('<html>v1</html>');
    expect(await text(await w.fetch('./?perf=1', true))).toBe('<html>v1</html>');
    expect(await text(await w.fetch('./assets/lazy-1.js'))).toBe('lazy v1');
    // A missing script is a network error, never the HTML shell.
    const miss = await w.fetch('./assets/nope.js');
    expect(miss?.type).toBe('error');
  });

  it('fails the install (keeping the old worker) when an asset is missing', async () => {
    const caches = new FakeCaches(), server = new FakeServer();
    server.deploy({ ...V1, './icons/favicon.svg': undefined as unknown as string });
    server.files.delete(abs('./icons/favicon.svg'));
    await expect(installed('v1', V1, caches, server)).rejects.toThrow(/precache failed/);
  });

  it('stores redirected responses as plain copies (Safari rejects redirected navigations)', async () => {
    const caches = new FakeCaches(), server = new FakeServer();
    server.deploy(V1);
    server.redirects.add(abs('./'));
    await installed('v1', V1, caches, server);
    const res = caches.stores.get('hc-v1')!.response('./');
    expect(res.redirected).toBe(false);
    expect(await res.clone().text()).toBe('<html>v1</html>');
  });

  it('an update never strands a page still running the previous build', async () => {
    const caches = new FakeCaches(), server = new FakeServer();
    server.deploy(V1);
    const w1 = await installed('v1', V1, caches, server);
    await w1.activate();
    // Junk from an install that never activated.
    await caches.open('hc-v0');

    // Deploy v2: the server no longer has v1's hashed files.
    server.deploy(V2);
    const w2 = await installed('v2', V2, caches, server);
    expect(w2.skipped).toBe(0); // waits: the v1 page keeps v1's worker
    server.offline = true;
    expect(await text(await w1.fetch('./assets/lazy-1.js'))).toBe('lazy v1');

    // Next launch: the page asks the waiting worker to take over, then reloads.
    await w2.message({ type: SW_MSG_SKIP_WAITING });
    expect(w2.skipped).toBe(1);
    w2.windows = 2; // a second tab still runs v1
    await w2.activate();
    expect([...caches.stores.keys()].sort()).toEqual(['hc-v1', 'hc-v2', META_CACHE].sort());
    expect(await text(caches.stores.get(META_CACHE)!.response(META_ACTIVE_KEY).clone())).toBe('hc-v2');
    // The v1 tab (now controlled by w2) can still lazily import its chunk, offline too.
    expect(await text(await w2.fetch('./assets/lazy-1.js'))).toBe('lazy v1');
    // Navigations get the NEW shell, never the older cache's.
    expect(await text(await w2.fetch('./', true))).toBe('<html>v2</html>');
    expect(await text(await w2.fetch('./index.html?x=1', true))).toBe('<html>v2</html>');

    // A v1 page reporting in does not prune; a v2 page with company does not either.
    await w2.message({ type: SW_MSG_BOOTED, entry: './assets/index-1.js' });
    await w2.message({ type: SW_MSG_BOOTED, entry: './assets/index-2.js' });
    expect(caches.stores.has('hc-v1')).toBe(true);
    // The v1 tab closed: the only window runs v2 → the previous cache goes.
    w2.windows = 1;
    await w2.message({ type: SW_MSG_BOOTED, entry: `${BASE}assets/index-2.js` });
    expect(caches.stores.has('hc-v1')).toBe(false);
    expect(caches.stores.has('hc-v2')).toBe(true);
    expect(await text(await w2.fetch('./assets/lazy-2.js'))).toBe('lazy v2');
  });

  it('drops the previous cache at the following activation at the latest', async () => {
    const caches = new FakeCaches(), server = new FakeServer();
    server.deploy(V1);
    await (await installed('v1', V1, caches, server)).activate();
    server.deploy(V2);
    await (await installed('v2', V2, caches, server)).activate();
    const V3 = { ...V2, './index.html': '<html>v3</html>', './': '<html>v3</html>' };
    server.deploy(V3);
    await (await installed('v3', V3, caches, server)).activate();
    expect([...caches.stores.keys()].filter((k) => k.startsWith('hc-')).sort()).toEqual(['hc-v2', 'hc-v3']);
  });

  it('ignores other origins and non-GET requests', async () => {
    const caches = new FakeCaches(), server = new FakeServer();
    server.deploy(V1);
    const w = await installed('v1', V1, caches, server);
    expect(await w.fetch('https://cdn.example/x.js')).toBeNull();
  });

  it('rejects cache names outside the hc- prefix', () => {
    expect(() => serviceWorkerSource({ cacheName: 'game-1', assets: [] })).toThrow();
  });
});
