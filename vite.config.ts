import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serviceWorkerSource } from './src/app/serviceWorkerSource.ts';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

/** Output of a git command in the project root, or null when git (or the repository) is unavailable. */
function git(args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).trim();
  } catch {
    return null;
  }
}

/**
 * Build id shown on the title screen, in Settings and in every playtest report:
 * "<short git hash>[+] · YYYY-MM-DD HH:MM UTC". "+" = the project folder had uncommitted changes to
 * tracked files; without git the hash part is "dev".
 */
function buildId(now: Date): string {
  const hash = git(['rev-parse', '--short', 'HEAD']);
  const dirty = hash !== null && (git(['status', '--porcelain', '--untracked-files=no', '--', '.']) ?? '') !== '';
  const p = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())} ${p(now.getUTCHours())}:${p(now.getUTCMinutes())} UTC`;
  return `${hash ?? 'dev'}${dirty ? '+' : ''} · ${stamp}`;
}

/** Every file under `dir` (recursively) as a posix path relative to it; dotfiles are skipped. */
function listFiles(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const ent of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (ent.name.startsWith('.')) continue;
    const child = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) out.push(...listFiles(dir, child));
    else if (ent.isFile()) out.push(child);
  }
  return out;
}

/**
 * Generates the precaching service worker (dist/sw.js; strategy documented in
 * src/app/serviceWorkerSource.ts). The precache list is every emitted file (index.html, hashed
 * chunks and CSS) plus everything in public/ (manifest, every icon incl. apple-touch-icon and
 * favicon.svg). The cache version hashes the CONTENT of all of them, so any change — code, HTML,
 * an icon — produces a new worker, and an unchanged build produces the same one.
 */
function serviceWorkerPlugin(): Plugin {
  let publicDir = '';
  return {
    name: 'hc-service-worker',
    apply: 'build',
    enforce: 'post',
    configResolved(config) { publicDir = config.publicDir; },
    generateBundle: {
      order: 'post',
      handler(_opts, bundle) {
        const hash = createHash('sha256');
        const emitted = Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'sw.js').sort();
        for (const f of emitted) {
          const out = bundle[f];
          hash.update(f);
          hash.update(out.type === 'chunk' ? out.code : out.source);
        }
        const pub = publicDir && existsSync(publicDir) ? listFiles(publicDir).sort() : [];
        for (const f of pub) {
          hash.update(f);
          hash.update(readFileSync(path.join(publicDir, f)));
        }
        const assets = ['./', './index.html', ...pub.map((f) => `./${f}`), ...emitted.map((f) => `./${f}`)];
        const version = hash.digest('hex').slice(0, 12);
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorkerSource({ cacheName: `hc-${version}`, assets }) });
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  const now = new Date();
  return {
    base: './',
    define: {
      __SINGLE_FILE__: JSON.stringify(single),
      __BUILD_TIME__: JSON.stringify(now.toISOString()),
      __BUILD_ID__: JSON.stringify(buildId(now)),
    },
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
