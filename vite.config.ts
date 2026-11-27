import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { createHash } from 'node:crypto';

/**
 * Generates a precaching service worker (dist/sw.js) listing every emitted asset.
 * Cache name is derived from the asset list hash so each build invalidates the old cache.
 */
function serviceWorkerPlugin(): Plugin {
  return {
    name: 'hc-service-worker',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const assets = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', ...files.map((f) => './' + f)];
      const version = createHash('sha256').update(assets.join('|') + Object.values(bundle).map((b: any) => (b.code ?? '').length).join(',')).digest('hex').slice(0, 12);
      const sw = `/* Hollow Covenant service worker — generated at build */
const CACHE = 'hc-${version}';
const ASSETS = ${JSON.stringify(Array.from(new Set(assets)))};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('hc-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw });
    },
  };
}

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    define: { __SINGLE_FILE__: JSON.stringify(single), __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
    build: {
      outDir: single ? 'dist-single' : 'dist',
      target: 'es2022',
      sourcemap: false,
      assetsInlineLimit: single ? 100_000_000 : 4096,
      chunkSizeWarningLimit: 2000,
    },
    plugins: single ? [viteSingleFile()] : [serviceWorkerPlugin()],
    server: { host: true },
    test: { include: ['tests/**/*.test.ts'], environment: 'node' },
  };
});
