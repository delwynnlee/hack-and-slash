/**
 * Page side of the service-worker update flow (src/app/platform.ts): boot-time activation of a
 * waiting worker with exactly one reload, the reload-loop guard, the 'hc-booted' report and the
 * visibility-driven update checks.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyWaitingUpdate, registerServiceWorker, SW_UPDATE_INTERVAL_MS } from '../src/app/platform';
import { SW_MSG_BOOTED, SW_MSG_SKIP_WAITING } from '../src/app/serviceWorkerSource';

type Fn = () => void;

function fakeWindow(opts: { controller?: boolean; waiting?: boolean; takesOver?: boolean } = {}) {
  const swListeners = new Map<string, Fn[]>();
  const docListeners = new Map<string, Fn[]>();
  const posted: unknown[] = [];
  const store = new Map<string, string>();
  let reloads = 0;
  let updates = 0;
  const sw = {
    controller: opts.controller === false ? null : { postMessage: (m: unknown) => posted.push(m) },
    addEventListener: (t: string, f: Fn) => swListeners.set(t, [...(swListeners.get(t) ?? []), f]),
    removeEventListener: (t: string, f: Fn) => swListeners.set(t, (swListeners.get(t) ?? []).filter((x) => x !== f)),
    getRegistration: async () => reg,
    register: async () => reg,
  };
  const waiting = {
    postMessage: (m: { type: string }) => {
      posted.push(m);
      if (m.type === SW_MSG_SKIP_WAITING && opts.takesOver !== false) setTimeout(() => { for (const f of swListeners.get('controllerchange') ?? []) f(); }, 50);
    },
  };
  const reg = { waiting: opts.waiting ? waiting : null, update: async () => { updates++; } };
  const doc = {
    readyState: 'complete',
    visibilityState: 'visible',
    addEventListener: (t: string, f: Fn) => docListeners.set(t, [...(docListeners.get(t) ?? []), f]),
    removeEventListener: (t: string, f: Fn) => docListeners.set(t, (docListeners.get(t) ?? []).filter((x) => x !== f)),
  };
  const win = {
    isSecureContext: true,
    navigator: { serviceWorker: sw },
    document: doc,
    location: { reload: () => { reloads++; } },
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } },
    setTimeout: (f: Fn, ms: number) => setTimeout(f, ms),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    addEventListener() {},
    removeEventListener() {},
  } as unknown as Window;
  return {
    win, posted, sw, doc,
    reloads: () => reloads, updates: () => updates,
    swListenerCount: () => [...swListeners.values()].reduce((n, l) => n + l.length, 0),
    docListenerCount: () => [...docListeners.values()].reduce((n, l) => n + l.length, 0),
    fireVisibility: () => { for (const f of docListeners.get('visibilitychange') ?? []) f(); },
  };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('applyWaitingUpdate', () => {
  it('does nothing on a first visit or when no worker is waiting', async () => {
    expect(await applyWaitingUpdate(fakeWindow({ controller: false, waiting: true }).win, { enabled: true })).toBe(false);
    const f = fakeWindow({ waiting: false });
    expect(await applyWaitingUpdate(f.win, { enabled: true })).toBe(false);
    expect(f.reloads()).toBe(0);
    expect(await applyWaitingUpdate(fakeWindow({ waiting: true }).win, { enabled: false })).toBe(false);
  });

  it('activates a waiting worker and reloads exactly once, then the guard holds', async () => {
    const f = fakeWindow({ waiting: true });
    let t = 1_000_000;
    const p = applyWaitingUpdate(f.win, { enabled: true, now: () => t });
    await vi.advanceTimersByTimeAsync(100);
    expect(await p).toBe(true);
    expect(f.posted).toContainEqual({ type: SW_MSG_SKIP_WAITING });
    expect(f.reloads()).toBe(1);
    expect(f.swListenerCount()).toBe(0);
    // Same tab boots again within the guard window with another worker waiting: no second reload.
    t += 1000;
    expect(await applyWaitingUpdate(f.win, { enabled: true, now: () => t })).toBe(false);
    expect(f.reloads()).toBe(1);
  });

  it('gives up (boots the current build) when the worker does not take over in time', async () => {
    const f = fakeWindow({ waiting: true, takesOver: false });
    const p = applyWaitingUpdate(f.win, { enabled: true, timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(600);
    expect(await p).toBe(false);
    expect(f.reloads()).toBe(0);
    expect(f.swListenerCount()).toBe(0);
  });
});

describe('registerServiceWorker', () => {
  it('reports the booted build and checks for updates when shown again, throttled', async () => {
    const f = fakeWindow();
    let t = 0;
    const dispose = registerServiceWorker(f.win, { enabled: true, entry: 'https://x.test/assets/index-abc.js', now: () => t });
    await vi.advanceTimersByTimeAsync(0);
    expect(f.posted).toContainEqual({ type: SW_MSG_BOOTED, entry: 'https://x.test/assets/index-abc.js' });
    f.fireVisibility();
    expect(f.updates()).toBe(0); // checked at launch already
    t += SW_UPDATE_INTERVAL_MS + 1;
    f.fireVisibility();
    f.fireVisibility();
    expect(f.updates()).toBe(1);
    dispose();
    expect(f.docListenerCount()).toBe(0);
  });

  it('is inert outside production PWA builds', () => {
    const f = fakeWindow();
    registerServiceWorker(f.win, { enabled: false })();
    expect(f.docListenerCount()).toBe(0);
  });
});
