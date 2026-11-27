/**
 * Smoke-test infrastructure: locating Playwright, making sure a production build exists, and
 * running `vite preview` on it for the duration of the test (killed on exit, also on Ctrl-C).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

/**
 * Playwright is not a project dependency (no browser download in CI images); resolve it from the
 * project, then NODE_PATH entries, then the global npm root.
 */
export function loadPlaywright(projectRoot) {
  const candidates = [projectRoot, ...(process.env.NODE_PATH ?? '').split(path.delimiter).filter(Boolean)];
  const npmRoot = spawnSync('npm', ['root', '-g'], { encoding: 'utf8' });
  if (npmRoot.status === 0 && npmRoot.stdout.trim()) candidates.push(npmRoot.stdout.trim());
  for (const dir of candidates) {
    try {
      const req = createRequire(path.join(dir, 'noop.js'));
      return req('playwright');
    } catch {
      // try the next location
    }
  }
  throw new Error('Playwright not found. Install it (npm i -g playwright) or set NODE_PATH to a folder that contains it.');
}

/** Build dist/ when it is missing (or when forced). */
export function ensureBuild(projectRoot, force) {
  if (!force && existsSync(path.join(projectRoot, 'dist', 'index.html'))) return;
  console.log('[smoke] building dist/ …');
  const r = spawnSync(path.join(projectRoot, 'node_modules', '.bin', 'vite'), ['build'], { cwd: projectRoot, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('vite build failed');
}

async function waitForHttp(url, timeoutMs) {
  const until = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`server at ${url} did not come up: ${lastErr}`);
}

/**
 * Start `vite preview --port <port> --strictPort` on dist/. Resolves with { url, stop() } once it
 * answers. The server runs in its own process group so stop() also ends any child it spawned.
 */
export async function startPreview(projectRoot, port) {
  const vite = path.join(projectRoot, 'node_modules', '.bin', 'vite');
  // --bypass-lock: Vite 8 refuses a second preview per project; ours has its own strict port.
  const child = spawn(vite, ['preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], {
    cwd: projectRoot, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  let exited = false;
  child.on('exit', () => { exited = true; });
  const stop = () => {
    if (exited) return;
    try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
  };
  const onSignal = () => { stop(); process.exit(130); };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  process.once('exit', stop);
  const url = `http://127.0.0.1:${port}/`;
  try {
    await Promise.race([
      waitForHttp(url, 20000),
      new Promise((_, reject) => child.once('exit', (code) => reject(new Error(`vite preview exited (${code}):\n${output}`)))),
    ]);
  } catch (err) {
    stop();
    throw err;
  }
  return { url, stop };
}
