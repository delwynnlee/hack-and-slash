#!/usr/bin/env node
/**
 * Hollow Covenant end-to-end smoke test (Playwright, headless Chromium).
 *
 *   npm run smoke                     build dist/ if missing, serve it with `vite preview` on :5180, test, stop
 *   npm run smoke -- --build          rebuild dist/ first
 *   npm run smoke -- --url <base>     test an already running server instead (e.g. the dev server)
 *   npm run smoke -- --headed         show the browser
 *
 * Passes
 *   1. iPhone landscape (852 x 393 pt, touch, 3x): title → The Hollow → a real fight driven by CDP
 *      multi-touch (joystick held while attack is held, ability taps, Earthsplitter drag-aim, dodge,
 *      potion) for ~25 s of game time → pause menu → quit → The Ascendant for ~18 s (enemies must
 *      die much faster). Asserts damage, kills, wave progress, every control used, movement health,
 *      HUD / controls separation, service worker, and no console errors.
 *   2. Desktop keyboard + mouse (1280 x 720): WASD + mouse aim + held click, Q/E/R, Space, F, Esc
 *      pause / resume, then sandbox-summoned elites overwhelm an idle Revenant → defeat → results
 *      screen and persisted records.
 *
 * Screenshots: test-results/smoke/*.png. Frame-time statistics (rAF deltas and the shell's own
 * per-frame CPU work) are printed; headless Chromium renders WebGL in software (SwiftShader), so
 * frame intervals are far slower than on a phone GPU — the CPU work numbers are the useful part.
 * Exit code 0 = every check passed.
 */
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fight, KeyboardMouseDevice, TouchDevice } from './smoke/bot.mjs';
import { installRecorders, layoutRects, rafRecording, snapshot } from './smoke/probe.mjs';
import { ensureBuild, loadPlaywright, startPreview } from './smoke/server.mjs';
import { TouchScreen } from './smoke/touch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'test-results', 'smoke');
const PORT = 5180;
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────────────────────── checks & reporting ─────────────────────────

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  const d = detail === undefined ? '' : `  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${d}`);
}

function stats(values) {
  if (!values.length) return { n: 0 };
  const v = [...values].sort((a, b) => a - b);
  const q = (p) => v[Math.min(v.length - 1, Math.round((v.length - 1) * p))];
  const r = (x) => Math.round(x * 10) / 10;
  return { n: v.length, p50: r(q(0.5)), p95: r(q(0.95)), max: r(v[v.length - 1]), mean: r(v.reduce((a, b) => a + b, 0) / v.length) };
}

function collectErrors(page, label, sink) {
  page.on('pageerror', (e) => sink.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    sink.push(`[${label}] console.error: ${m.text()}`);
  });
  page.on('requestfailed', (r) => sink.push(`[${label}] request failed: ${r.url()} ${r.failure()?.errorText ?? ''}`));
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file });
  console.log(`      screenshot ${path.relative(ROOT, file)}`);
}

const waitMode = (page, mode, timeout = 15000) =>
  page.waitForFunction((m) => window.__hc && window.__hc.game.mode === m, mode, { timeout });

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

async function openTitle(page, url) {
  await page.goto(url);
  await page.waitForFunction(() => window.__hc && window.__hc.game.mode === 'title' && document.querySelector('.hc-screen--title.is-open'), null, { timeout: 30000 });
  await page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 5000 });
  await sleep(700);
}

/** Kill speed: mean time from the Revenant's first hit on an enemy to its death (game seconds). */
const killSpeed = (s) => {
  const ttk = s.killLog.map((k) => k.ttk);
  const mean = ttk.length ? ttk.reduce((a, b) => a + b, 0) / ttk.length : Infinity;
  return { kills: ttk.length, meanTtk: Math.round(mean * 100) / 100, dps: s.player ? Math.round(s.player.stats.damageDealt / Math.max(1, s.time - 3)) : 0 };
};

// ───────────────────────── pass 1: iPhone touch ─────────────────────────

async function mobilePass(browser, url, errors) {
  console.log('\n== iPhone landscape (852 x 393, touch, 3x) ==');
  const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const page = await ctx.newPage();
  collectErrors(page, 'mobile', errors);
  await openTitle(page, url);
  await shot(page, 'mobile-01-title');
  const title = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const enter = r('.hc-title__enter'), logo = r('.hc-logo'), tiers = r('.hc-title__tiers');
    return { enterBelowLogo: enter.top >= logo.bottom - 1, enterLeftOfTiers: enter.right <= tiers.left + 1, inView: enter.bottom <= innerHeight && enter.top >= 0 };
  });
  check('title: Enter button laid out under the logotype, left of the tiers, on screen', title.enterBelowLogo && title.enterLeftOfTiers && title.inView, title);

  await page.tap('.hc-tier[data-tier="hollow"]');
  await page.tap('.hc-title__enter');
  await waitMode(page, 'playing');
  await page.evaluate(installRecorders);
  await page.evaluate(rafRecording, true);
  const touch = await TouchScreen.attach(page);
  const rects = await page.evaluate(layoutRects);
  const ctrls = [rects.attack, ...rects.abilities, rects.dodge, rects.potion, rects.pause];
  const clashes = [];
  for (const [name, r] of Object.entries(rects.hud)) for (const c of ctrls) if (overlaps(r, c)) clashes.push(name);
  check('HUD panels and touch controls do not overlap', clashes.length === 0 && Object.keys(rects.hud).length >= 2, { clashes, hud: Object.keys(rects.hud) });
  check('scheme is touch and the touch controls are shown', (await page.evaluate(snapshot)).scheme === 'touch');
  await sleep(400);
  await shot(page, 'mobile-02-wave-intro');

  const taken = new Set();
  let fissureAt = null;
  const once = async (key, name, cond) => { if (!taken.has(key) && cond) { taken.add(key); await shot(page, name); } };
  const onTick = async (s, info) => {
    const a = s.player && s.player.action;
    if (info.casting === 'earthsplitter') { await sleep(120); await once('aim', 'mobile-05-earthsplitter-aim', true); return; }
    if (info.acted === 'earth') fissureAt = s.time;
    await once('swing', 'mobile-03-mid-swing', a && a.id.includes('cleave') && a.prog > 0.3 && a.prog < 0.75 && s.target && s.target.d < 3 && s.time > 4);
    await once('tele', 'mobile-04-enemy-telegraph', s.telegraphs > 0 && s.danger && s.time > 4);
    await once('fissure', 'mobile-06-fissure', fissureAt !== null && s.time - fissureAt > 0.35);
    await once('leap', 'mobile-07-leap', a && a.anim === 'leap');
    await once('gale', 'mobile-08-reaping-gale', a && a.anim === 'spin');
  };
  const device = new TouchDevice(touch, rects);
  let r = await fight(page, device, { seconds: 25, onTick, tankFirstHit: true });
  const advanced = (x) => x.wave >= 2 || (x.wave === 1 && x.phase === 'intermission');
  const ABILITIES = ['ruinous_leap', 'reaping_gale', 'earthsplitter'];
  const done = (x) => advanced(x) && ABILITIES.every((id) => x.casts.includes(id));
  if (!done(r.last) && r.last.mode === 'playing') {
    // Software WebGL runs this pass at a few frames per second, so the driver reacts coarsely;
    // give it up to 25 s more to clear the wave and spend Rage on every ability.
    console.log('      wave not cleared or an ability unused after 25 s; fighting up to 25 s more');
    const more = await fight(page, device, { seconds: 25, onTick, until: done, usedBefore: r.used });
    r = { ...more, travelled: r.travelled + more.travelled, playerStalls: r.playerStalls + more.playerStalls, stuckEnemies: r.stuckEnemies + more.stuckEnemies, used: r.used };
  }
  const raf = await page.evaluate(rafRecording, false);
  const perf = await page.evaluate(() => window.__hc.game.perf());
  const s = r.last;
  const st = s.player ? s.player.stats : {};
  console.log(`      state: wave ${s.wave} (${s.phase}), t=${s.time.toFixed(1)} s, life ${s.player ? Math.round(s.player.hp) : 0}/${s.player ? s.player.hpMax : 0}, stats ${JSON.stringify(st)}`);
  check('hollow: the Revenant dealt damage', st.damageDealt > 0, st.damageDealt);
  check('hollow: enemies died', st.kills >= 1, { kills: st.kills, log: s.killLog.map((k) => `${k.name}@${k.t.toFixed(1)}s ttk ${k.ttk.toFixed(1)}s`) });
  check('hollow: the wave advanced', advanced(s), { wave: s.wave, phase: s.phase });
  for (const id of ABILITIES) check(`hollow: ${id} cast from its touch button`, s.casts.includes(id), s.casts);
  check('hollow: Grave Step dodge used', st.dodges >= 1, st.dodges);
  check('hollow: Ichor Flask drunk', st.potionsUsed >= 1, st.potionsUsed);
  check('hollow: the player moved under joystick control', r.travelled > 4, Math.round(r.travelled * 10) / 10);
  check('hollow: the husks landed a blow (enemy attacks connect)', st.damageTaken > 0, st.damageTaken);
  check('hollow: every CDP touch event was accepted', touch.errors.length === 0, touch.errors.slice(0, 3));
  check('hollow: no stalls while walking at a foe', r.playerStalls === 0, r.playerStalls);
  check('hollow: no enemy frozen away from the player', r.stuckEnemies === 0, r.stuckEnemies);
  const hollowSpeed = killSpeed(s);
  console.log(`      rAF deltas (ms) ${JSON.stringify(stats(raf))}`);
  console.log(`      shell perf ${JSON.stringify(perf)}`);
  check('hollow: frames kept coming (no main-thread stalls > 1 s)', raf.length > 20 && Math.max(...raf) < 1000, stats(raf));
  check('hollow: shell CPU work per frame p95 < 16 ms', perf.workP95 < 16, { p50: perf.workP50, p95: perf.workP95 });

  // Pause menu from the touch pause button, then quit to the title (two-step confirm).
  await touch.tap(7, rects.pause.cx, rects.pause.cy);
  await waitMode(page, 'paused');
  await sleep(450);
  await shot(page, 'mobile-09-pause');
  check('pause button opens the pause menu', await page.evaluate(() => !!document.querySelector('.hc-screen--pause.is-open')));
  await page.getByRole('button', { name: 'Quit to title' }).tap();
  await page.getByRole('button', { name: 'Confirm quit' }).tap();
  await waitMode(page, 'title');
  check('quit returns to the title', true);

  // The Ascendant: same enemies, far more power.
  await page.tap('.hc-tier[data-tier="ascendant"]');
  await page.tap('.hc-title__enter');
  await waitMode(page, 'playing');
  await page.evaluate(installRecorders);
  const taken2 = new Set();
  const r2 = await fight(page, new TouchDevice(touch, rects), {
    seconds: 18,
    onTick: async (x) => {
      const a = x.player && x.player.action;
      if (!taken2.has('swing') && a && a.id.includes('cleave') && a.prog > 0.35 && x.target && x.target.d < 3) { taken2.add('swing'); await shot(page, 'mobile-10-ascendant-swing'); }
      if (!taken2.has('late') && x.time > 12) { taken2.add('late'); await shot(page, 'mobile-11-ascendant-fight'); }
    },
  });
  const s2 = r2.last;
  const ascSpeed = killSpeed(s2);
  console.log(`      ascendant: wave ${s2.wave} (${s2.phase}), stats ${JSON.stringify(s2.player ? s2.player.stats : {})}`);
  check('ascendant: enemies die much faster than at The Hollow', ascSpeed.kills >= 2 && ascSpeed.meanTtk < hollowSpeed.meanTtk * 0.5 && ascSpeed.dps > hollowSpeed.dps * 1.5, { hollow: hollowSpeed, ascendant: ascSpeed });
  const sw = await page.evaluate(async () => !!(navigator.serviceWorker && (await navigator.serviceWorker.getRegistration())));
  check('service worker registered (production build)', sw);
  await ctx.close();
  return { raf: stats(raf), perf, hollowSpeed, ascSpeed };
}

// ───────────────────────── pass 2: desktop keyboard + mouse ─────────────────────────

async function desktopPass(browser, url, errors) {
  console.log('\n== Desktop keyboard + mouse (1280 x 720) ==');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  collectErrors(page, 'desktop', errors);
  await openTitle(page, url);
  await shot(page, 'desktop-01-title');
  await page.click('.hc-tier[data-tier="hollow"]');
  await page.click('.hc-title__enter');
  await waitMode(page, 'playing');
  await page.evaluate(installRecorders);
  await page.mouse.move(640, 300);
  const device = new KeyboardMouseDevice(page);
  let shotDone = false;
  const r = await fight(page, device, {
    seconds: 20,
    tankFirstHit: true,
    onTick: async (x) => {
      const a = x.player && x.player.action;
      if (!shotDone && a && a.id.includes('cleave') && x.target && x.target.d < 3 && x.time > 5) { shotDone = true; await shot(page, 'desktop-02-combat'); }
    },
  });
  const s = r.last;
  console.log(`      state: wave ${s.wave} (${s.phase}), stats ${JSON.stringify(s.player ? s.player.stats : {})}`);
  check('desktop: keyboard + mouse scheme active (touch controls hidden)', s.scheme === 'kbm', s.scheme);
  check('desktop: WASD moved the Revenant', r.travelled > 3, Math.round(r.travelled * 10) / 10);
  check('desktop: held mouse button dealt damage', s.player && s.player.stats.damageDealt > 0);
  check('desktop: Q / E / R cast abilities', ['ruinous_leap', 'reaping_gale', 'earthsplitter'].filter((id) => s.casts.includes(id)).length >= 2, s.casts);
  check('desktop: Space dodged, F drank', s.player && s.player.stats.dodges >= 1 && s.player.stats.potionsUsed >= 1, s.player && s.player.stats);

  // Esc pauses and resumes.
  await page.keyboard.press('Escape');
  await waitMode(page, 'paused');
  await sleep(450);
  await shot(page, 'desktop-03-pause');
  await page.keyboard.press('Escape');
  await waitMode(page, 'playing');
  check('desktop: Esc pauses and resumes', true);

  // Sandbox: summon elites, stand still, fall → results.
  await page.keyboard.press('Escape');
  await waitMode(page, 'paused');
  await page.click('.hc-sandbox__switch');
  for (const id of ['gorehound', 'gorehound', 'grave_knight', 'grave_knight', 'gorehound']) await page.click(`.hc-sandbox__foe[data-enemy="${id}"]`);
  await page.click('.hc-screen--pause .hc-btn--primary');
  await waitMode(page, 'playing');
  const before = await page.evaluate(snapshot);
  check('sandbox: summoned elites joined the fight', before.alive >= 5, before.alive);
  const t0 = Date.now();
  let defeatShot = false;
  while (Date.now() - t0 < 120000) {
    const x = await page.evaluate(snapshot);
    if (x.mode === 'results') break;
    if (!defeatShot && x.phase === 'defeat') { defeatShot = true; await sleep(300); await shot(page, 'desktop-04-defeat'); }
    await sleep(250);
  }
  const resultsOpen = await page.evaluate(() => !!document.querySelector('.hc-screen--results.is-open'));
  check('defeat leads to the results screen', resultsOpen);
  await sleep(600);
  await shot(page, 'desktop-05-results');
  const records = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hc.records')).length);
  check('records persisted to localStorage', records > 0, records);
  await ctx.close();
}

// ───────────────────────── main ─────────────────────────

async function main() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const { chromium } = loadPlaywright(ROOT);
  let server = null;
  let url = option('--url');
  if (!url) {
    ensureBuild(ROOT, flag('--build'));
    server = await startPreview(ROOT, PORT);
    url = server.url;
  }
  console.log(`[smoke] testing ${url}`);
  const browser = await chromium.launch({ headless: !flag('--headed') });
  const errors = [];
  let summary = null;
  try {
    summary = await mobilePass(browser, url, errors);
    await desktopPass(browser, url, errors);
  } catch (err) {
    check('smoke run completed without exceptions', false, String(err && err.stack ? err.stack : err));
  } finally {
    await browser.close();
    server?.stop();
  }
  check('no console errors, page errors or failed requests', errors.length === 0, errors.slice(0, 10));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n[smoke] ${results.length - failed.length}/${results.length} checks passed`);
  if (summary) console.log(`[smoke] frame intervals (ms) ${JSON.stringify(summary.raf)} · shell CPU/frame p50 ${summary.perf.workP50} ms p95 ${summary.perf.workP95} ms`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
