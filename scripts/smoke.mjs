#!/usr/bin/env node
/**
 * Hollow Covenant end-to-end smoke test (Playwright, headless Chromium).
 *
 *   npm run smoke                     build dist/ if missing, serve it with `vite preview` on :5180, test, stop
 *   npm run smoke -- --build          rebuild dist/ first
 *   npm run smoke -- --url <base>     test an already running server instead (e.g. the dev server)
 *   npm run smoke -- --headed         show the browser
 *
 * Every page is opened with `?noGovernor` (the renderer's adaptive-resolution governor would otherwise
 * step the resolution down under software WebGL and make screenshots blurry and runs incomparable).
 *
 * Passes
 *   1. iPhone landscape (852 x 393 pt, touch, 3x): title → The Hollow → a real fight driven by CDP
 *      multi-touch (joystick held while attack is held, ability taps, Earthsplitter drag-aim, dodge,
 *      potion) for ~25 s of game time → pause menu → quit → The Ascendant for ~18 s (enemies must
 *      die much faster) → forced WebGL context loss / restore (floor re-baked, run paused) →
 *      `?startWave=4` Hollow run: the Grave Knight fight (heavy telegraph), then defeat → results →
 *      offline relaunch through the service worker (and a run started offline). Asserts damage,
 *      kills, wave progress, every control used, movement health, HUD / controls separation,
 *      banners in the top band, service worker, and no console errors.
 *   2. Desktop keyboard + mouse (1280 x 720): WASD + mouse aim + held click, Q/E/R, Space, F, Esc
 *      pause / resume, a (stubbed) gamepad: a dodge tapped inside a hit-stop is kept and an A held
 *      through the pause menu does not attack; then sandbox-summoned elites overwhelm an idle
 *      Revenant → defeat → results screen and persisted records.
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
import { decodePng, meanLuminance } from './smoke/png.mjs';
import { installRecorders, layoutRects, rafRecording, releaseFreeze, snapshot, wantMoments } from './smoke/probe.mjs';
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
  const buf = await page.screenshot({ path: file });
  console.log(`      screenshot ${path.relative(ROOT, file)}`);
  return buf;
}

/** `base` with extra query parameters (e.g. 'noGovernor&startWave=4'). */
const withQuery = (base, query) => `${base}${base.includes('?') ? '&' : '?'}${query}`;

const waitMode = (page, mode, timeout = 15000) =>
  page.waitForFunction((m) => window.__hc && window.__hc.game.mode === m, mode, { timeout });

/**
 * Pause menu → "Quit to title" → "Confirm quit". The second press must land within the armed window
 * (3 s). Playwright's locator.tap() first waits for the button to stop animating, which under
 * software WebGL (~4 fps) can outlast that window and re-arm instead of confirming, so both presses
 * are real touches at the button's centre, sent as soon as the label is right.
 */
async function quitToTitle(page) {
  const pressButton = async (name) => {
    const btn = page.getByRole('button', { name });
    await btn.waitFor({ state: 'visible', timeout: 5000 });
    const b = await btn.boundingBox();
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  };
  await pressButton('Quit to title');
  await pressButton('Confirm quit');
  await waitMode(page, 'title', 10000);
}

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

/**
 * When a fight loop ends right after an Earthsplitter cast whose fissure has not been filmed yet,
 * fight on for up to 2 s of game time so the eruption happens (and is filmed) before moving on.
 */
async function finishFissure(page, device, r, onTick, taken) {
  if (taken.has('fissure') || r.last.mode !== 'playing') return r;
  const earthAt = await page.evaluate(() => (window.__smoke ? window.__smoke.earthAt : -1));
  if (earthAt < 0 || r.last.time - earthAt > 1.2) return r;
  const more = await fight(page, device, { seconds: 2, onTick, until: () => taken.has('fissure'), usedBefore: r.used });
  return { ...more, travelled: r.travelled + more.travelled, playerStalls: r.playerStalls + more.playerStalls, stuckEnemies: r.stuckEnemies + more.stuckEnemies, used: r.used };
}

// ───────────────────────── pass 1: iPhone touch ─────────────────────────

async function mobilePass(browser, baseUrl, errors) {
  console.log('\n== iPhone landscape (852 x 393, touch, 3x) ==');
  const url = withQuery(baseUrl, 'noGovernor');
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
  const gov = await page.evaluate(() => window.__hc.game.renderer.debugStats());
  check('?noGovernor pins full resolution (governor off, scale 1)', gov.governor === false && gov.resolutionScale === 1, { governor: gov.governor, resolutionScale: gov.resolutionScale, resolution: gov.resolution });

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
  check('flask button reads as unusable at full life', await page.evaluate(() => document.querySelector('.hc-ctl--potion').classList.contains('is-unusable')));

  // Banners must stay in the top band, clear of the fight in the middle of the screen.
  const banners = { seen: 0, worst: 0, texts: new Set() };
  const noteBanner = (s) => {
    if (!s.banner) return;
    banners.seen++;
    banners.texts.add(s.banner.text);
    banners.worst = Math.max(banners.worst, s.banner.bottom / s.banner.vh);
  };
  // Moments filmed through the in-page freezer (probe.mjs installRecorders): name → screenshot.
  const MOMENT_SHOTS = {
    close: 'mobile-02-hollow-fight-closeup', swing: 'mobile-03-mid-swing', tele: 'mobile-04-enemy-telegraph',
    fissure: 'mobile-06-fissure', leap: 'mobile-07-leap', gale: 'mobile-08-reaping-gale',
    ascSwing: 'mobile-10-ascendant-swing', heavy: 'mobile-13-knight-heavy-telegraph',
  };
  const taken = new Set();
  const once = async (key, name, cond) => { if (!taken.has(key) && cond) { taken.add(key); await shot(page, name); } };
  /** Shared per-tick work: banner bookkeeping, frozen moments, the combat-banner shot. */
  const filmTick = async (s) => {
    noteBanner(s);
    if (s.frozen) {
      if (!taken.has(s.frozen) && MOMENT_SHOTS[s.frozen]) { taken.add(s.frozen); await shot(page, MOMENT_SHOTS[s.frozen]); }
      await page.evaluate(releaseFreeze);
    }
    // A banner in its hold phase (entered, not yet leaving) while foes are on the field.
    await once('banner', 'mobile-12-banner-combat', s.banner && s.banner.age > 350 && s.banner.age < 1600 && s.phase === 'fighting' && s.alive > 0);
  };
  await page.evaluate(wantMoments, ['close', 'swing', 'tele', 'fissure', 'leap', 'gale']);
  const onTick = async (s, info) => {
    if (info.casting === 'earthsplitter') { await sleep(120); await once('aim', 'mobile-05-earthsplitter-aim', true); return; }
    await filmTick(s);
  };
  const device = new TouchDevice(touch, rects);
  let r = await fight(page, device, { seconds: 25, onTick, tankFirstHit: true });
  const advanced = (x) => x.wave >= 2 || (x.wave === 1 && x.phase === 'intermission');
  const ABILITIES = ['ruinous_leap', 'reaping_gale', 'earthsplitter'];
  const HOLLOW_SHOTS = ['close', 'swing', 'tele', 'banner', 'aim', 'fissure', 'leap', 'gale'];
  // From wave 3 on, only the fissure is still worth waiting for (a slam broken by a stagger erupts
  // no fissure; Rage is refunded and the bot tries again once the cooldown allows).
  const done = (x) => advanced(x) && ABILITIES.every((id) => x.casts.includes(id))
    && (HOLLOW_SHOTS.every((k) => taken.has(k)) || (x.wave >= 3 && taken.has('fissure')));
  if (!done(r.last) && r.last.mode === 'playing') {
    // Software WebGL runs this pass at a few frames per second, so the driver reacts coarsely;
    // give it up to 30 s more to clear the wave, spend Rage on every ability and see wave 2 arrive.
    console.log('      wave not cleared, an ability unused or a moment not yet filmed after 25 s; fighting up to 40 s more');
    const more = await fight(page, device, { seconds: 40, onTick, until: done, usedBefore: r.used });
    r = { ...more, travelled: r.travelled + more.travelled, playerStalls: r.playerStalls + more.playerStalls, stuckEnemies: r.stuckEnemies + more.stuckEnemies, used: r.used };
  }
  // An Earthsplitter cast on the last ticks has not erupted yet: give its fissure a moment.
  r = await finishFissure(page, device, r, onTick, taken);
  // A moment frozen on the fight's last tick is still on screen: film it before moving on.
  await filmTick(await page.evaluate(snapshot));
  const raf = await page.evaluate(rafRecording, false);
  const perf = await page.evaluate(() => window.__hc.game.perf());
  const rstats = await page.evaluate(() => window.__hc.game.renderer.debugStats());
  const s = r.last;
  const st = s.player ? s.player.stats : {};
  console.log(`      state: wave ${s.wave} (${s.phase}), t=${s.time.toFixed(1)} s, life ${s.player ? Math.round(s.player.hp) : 0}/${s.player ? s.player.hpMax : 0}, stats ${JSON.stringify(st)}`);
  console.log(`      renderer ${JSON.stringify(rstats)}`);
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
  check('hollow: the floor was baked once (cache reused across title → run)', rstats.floorBakes === 1, rstats.floorBakes);
  check('banners: shown during the run and never below 30 % of the screen height (centre stays clear)', banners.seen > 0 && banners.worst <= 0.3,
    { seen: banners.seen, worstBottom: Math.round(banners.worst * 1000) / 10 + ' %', texts: [...banners.texts].slice(0, 6) });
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
  await quitToTitle(page);
  check('quit returns to the title', true);

  // The Ascendant: same enemies, far more power.
  await page.tap('.hc-tier[data-tier="ascendant"]');
  await page.tap('.hc-title__enter');
  await waitMode(page, 'playing');
  await page.evaluate(installRecorders);
  // Ability moments the Hollow fight did not catch are filmed here (same names).
  const ascWanted = ['ascSwing', ...['fissure', 'leap', 'gale'].filter((k) => !taken.has(k))];
  await page.evaluate(wantMoments, ascWanted);
  const ascTick = async (x) => {
    await filmTick(x);
    await once('late', 'mobile-11-ascendant-fight', x.time > 12 && x.alive > 0);
  };
  const ascDevice = new TouchDevice(touch, rects);
  let r2 = await fight(page, ascDevice, { seconds: 18, onTick: ascTick });
  const ascDone = () => ascWanted.every((k) => taken.has(k)) && taken.has('late');
  if (!ascDone() && r2.last.mode === 'playing') {
    // Wave 1 can fall to a single slam at this power, leaving nothing to swing at: fight on (wave 2+).
    console.log(`      ascendant moments still missing (${ascWanted.filter((k) => !taken.has(k)).join(', ')}); fighting up to 25 s more`);
    r2 = await fight(page, ascDevice, { seconds: 25, onTick: ascTick, until: ascDone, usedBefore: r2.used });
  }
  r2 = await finishFissure(page, ascDevice, r2, ascTick, taken);
  await filmTick(await page.evaluate(snapshot));
  await page.evaluate(() => { window.__smoke.want.clear(); });
  const s2 = r2.last;
  const ascSpeed = killSpeed(s2);
  console.log(`      ascendant: wave ${s2.wave} (${s2.phase}), stats ${JSON.stringify(s2.player ? s2.player.stats : {})}`);
  check('ascendant: enemies die much faster than at The Hollow', ascSpeed.kills >= 2 && ascSpeed.meanTtk < hollowSpeed.meanTtk * 0.5 && ascSpeed.dps > hollowSpeed.dps * 1.5, { hollow: hollowSpeed, ascendant: ascSpeed });
  check('floor bake reused across runs (no re-bake on the second run)', (await page.evaluate(() => window.__hc.game.renderer.debugStats())).floorBakes === 1);

  // WebGL context loss (iOS memory pressure): the run pauses, and after the restore the baked floor
  // is repainted instead of drawing black.
  if ((await page.evaluate(snapshot)).mode === 'playing') {
    const region = { x0: 0.3, y0: 0.3, x1: 0.7, y1: 0.72 };
    const before = meanLuminance(decodePng(await page.screenshot()), region);
    const bakes0 = (await page.evaluate(() => window.__hc.game.renderer.debugStats())).floorBakes;
    await page.evaluate(() => {
      const c = document.querySelector('#game canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      window.__smokeLoseCtx = gl.getExtension('WEBGL_lose_context');
      window.__smokeLoseCtx.loseContext();
    });
    await sleep(400);
    const pausedOnLoss = (await page.evaluate(snapshot)).mode === 'paused';
    await page.evaluate(() => window.__smokeLoseCtx.restoreContext());
    await sleep(600);
    if (pausedOnLoss) await page.getByRole('button', { name: 'Resume' }).tap();
    await waitMode(page, 'playing');
    await sleep(1200);
    const after = meanLuminance(decodePng(await shot(page, 'mobile-15-context-restored')), region);
    const rs = await page.evaluate(() => window.__hc.game.renderer.debugStats());
    check('context loss pauses the run', pausedOnLoss);
    check('context restore re-bakes the floor (not black)', rs.contextRestores >= 1 && rs.floorBakes > bakes0 && after >= before * 0.6,
      { before: Math.round(before), after: Math.round(after), floorBakes: rs.floorBakes, contextRestores: rs.contextRestores });
  } else check('context-loss check ran (Ascendant run still playing)', false, (await page.evaluate(snapshot)).mode);
  const sw = await page.evaluate(async () => !!(navigator.serviceWorker && (await navigator.serviceWorker.getRegistration())));
  check('service worker registered (production build)', sw);
  await touch.releaseAll();

  // Wave 4 at The Hollow (`?startWave=4`): the Grave Knight's heavy Overhead Cleave telegraph, then
  // the Revenant stops fighting, falls, and the results screen follows.
  await openTitle(page, withQuery(baseUrl, 'noGovernor&startWave=4'));
  const touch4 = await TouchScreen.attach(page);
  await page.tap('.hc-tier[data-tier="hollow"]');
  await page.tap('.hc-title__enter');
  await waitMode(page, 'playing');
  await page.evaluate(installRecorders);
  await page.evaluate(wantMoments, ['heavy']);
  // The Revenant only walks up to the foes here (no swings, abilities, dodges or flasks), so no
  // impact flash or ability dust lies over the knight's decal when it is filmed.
  const passive = new TouchDevice(touch4, rects);
  passive.setAttack = async () => {};
  passive.ability = async () => {};
  passive.dodge = async () => {};
  passive.potion = async () => {};
  const r4 = await fight(page, passive, {
    seconds: 50,
    force: false,
    until: () => taken.has('heavy'),
    onTick: async (x) => { await filmTick(x); },
  });
  await filmTick(await page.evaluate(snapshot));
  console.log(`      wave 4: wave ${r4.last.wave} (${r4.last.phase}), t=${r4.last.time.toFixed(1)} s, stats ${JSON.stringify(r4.last.player ? r4.last.player.stats : {})}`);
  check('wave 4 (startWave=4): a Grave Knight heavy telegraph was shown and filmed', r4.last.wave === 4 && taken.has('heavy'), { wave: r4.last.wave });
  await touch4.releaseAll();
  const t4 = Date.now();
  while (Date.now() - t4 < 150000) {
    const x = await page.evaluate(snapshot);
    noteBanner(x);
    if (x.mode === 'results') break;
    await sleep(300);
  }
  const results = await page.evaluate(() => {
    const el = document.querySelector('.hc-screen--results.is-open');
    return el ? el.textContent : null;
  });
  await sleep(700);
  await shot(page, 'mobile-14-results');
  const rows = ['Time', 'Foes slain', 'Damage dealt', 'Damage taken', 'Highest hit', 'Flasks drunk', 'Dodges'];
  check('mobile: defeat leads to a results screen with time, kills, damage dealt / taken, highest hit, flasks, dodges',
    !!results && rows.every((l) => results.includes(l)), results ? rows.filter((l) => !results.includes(l)) : 'no results screen');
  check('banners stayed in the top band through all mobile runs', banners.worst <= 0.3, Math.round(banners.worst * 1000) / 10 + ' %');
  const wanted = [...Object.keys(MOMENT_SHOTS), 'banner', 'aim', 'late'];
  check('every requested gameplay moment was filmed', wanted.every((k) => taken.has(k)), { missing: wanted.filter((k) => !taken.has(k)) });

  // Offline relaunch from the service worker (Home-Screen launch in airplane mode), and a run.
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller !== null, null, { timeout: 30000 }).catch(() => {});
  const controlled = await page.evaluate(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller));
  const fromNet = [];
  const onResponse = (res) => {
    const u = res.url();
    if (!res.fromServiceWorker() && !u.startsWith('data:') && !u.startsWith('blob:')) fromNet.push(u);
  };
  const errorsBefore = errors.length;
  page.on('response', onResponse);
  await ctx.setOffline(true);
  let offlineOk = false;
  let offlineRun = false;
  try {
    await openTitle(page, url);
    offlineOk = true;
    await page.tap('.hc-tier[data-tier="hollow"]');
    await page.tap('.hc-title__enter');
    await waitMode(page, 'playing');
    await sleep(2500);
    offlineRun = (await page.evaluate(snapshot)).time > 1;
  } catch (err) {
    console.log(`      offline relaunch failed: ${err}`);
  } finally {
    page.off('response', onResponse);
    await ctx.setOffline(false);
  }
  check('offline relaunch: the page was controlled by the service worker', controlled);
  check('offline relaunch: boots to the title with every response from the service worker', offlineOk && fromNet.length === 0 && errors.length === errorsBefore,
    { offlineOk, fromNetwork: fromNet.slice(0, 5), errors: errors.slice(errorsBefore, errorsBefore + 5) });
  check('offline: a run starts and the simulation advances', offlineRun);
  await ctx.close();
  return { raf: stats(raf), perf, hollowSpeed, ascSpeed };
}

// ───────────────────────── pass 2: desktop keyboard + mouse ─────────────────────────

async function desktopPass(browser, url, errors) {
  console.log('\n== Desktop keyboard + mouse (1280 x 720) ==');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  collectErrors(page, 'desktop', errors);
  await openTitle(page, withQuery(url, 'noGovernor'));
  await shot(page, 'desktop-01-title');
  await page.click('.hc-tier[data-tier="hollow"]');
  await page.click('.hc-title__enter');
  await waitMode(page, 'playing');
  await page.evaluate(installRecorders);
  await page.mouse.move(640, 300);
  const device = new KeyboardMouseDevice(page);
  let shotDone = false;
  const onTick = async (x) => {
    const a = x.player && x.player.action;
    if (!shotDone && a && a.id.includes('cleave') && x.target && x.target.d < 3 && x.time > 5) { shotDone = true; await shot(page, 'desktop-02-combat'); }
  };
  let r = await fight(page, device, { seconds: 20, tankFirstHit: true, onTick });
  const twoAbilities = (x) => ['ruinous_leap', 'reaping_gale', 'earthsplitter'].filter((id) => x.casts.includes(id)).length >= 2;
  if (!twoAbilities(r.last) && r.last.mode === 'playing') {
    // Rage for Gale / Earthsplitter builds from landed hits; slow software frames may need longer.
    console.log('      fewer than two abilities cast after 20 s; fighting up to 20 s more');
    const more = await fight(page, device, { seconds: 20, onTick, until: twoAbilities, usedBefore: r.used });
    r = { ...more, travelled: r.travelled + more.travelled, used: r.used };
  }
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

  // Gamepad (stubbed navigator.getGamepads): polled every frame, so a dodge tapped entirely inside
  // a hit-stop (no sim step runs) is still performed afterwards.
  await page.evaluate(() => {
    const btn = () => ({ pressed: false, value: 0 });
    const pad = { connected: true, id: 'smoke pad', index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn) };
    window.__smokePad = pad;
    navigator.getGamepads = () => [pad];
    window.dispatchEvent(new Event('gamepadconnected'));
  });
  const padDodge = await page.evaluate(async () => {
    const w = window.__hc.world, p = w.player(), pad = window.__smokePad;
    const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
    const until = performance.now() + 15000;
    while (performance.now() < until && (p.action || p.player.dodgeCharges < 1 || !p.alive)) await raf();
    const dodges0 = p.player.stats.dodges;
    await raf();
    w.hitstop = 2.5; // long enough to span several slow software-rendered frames
    const t0 = w.time;
    await raf();
    pad.buttons[5] = { pressed: true, value: 1 }; // RB = dodge
    await raf(); await raf();
    pad.buttons[5] = { pressed: false, value: 0 };
    await raf();
    const frozen = w.time === t0 && w.hitstop > 0;
    const end = performance.now() + 5000;
    while (performance.now() < end && p.player.stats.dodges === dodges0) await raf();
    return { frozen, dodges0, dodges: p.player.stats.dodges };
  });
  check('gamepad: a dodge tapped during a hit-stop is not lost', padDodge.frozen && padDodge.dodges > padDodge.dodges0, padDodge);

  // An A held while confirming "Resume" on the pause menu must not start a hold-to-attack swing.
  await page.keyboard.press('Escape');
  await waitMode(page, 'paused');
  await sleep(300);
  const padResume = await page.evaluate(async () => {
    const w = window.__hc.world, p = w.player(), pad = window.__smokePad;
    const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
    document.querySelector('.hc-screen--pause .hc-btn--primary').focus();
    await raf();
    pad.buttons[0] = { pressed: true, value: 1 }; // A held: confirms Resume on its press edge
    const until = performance.now() + 5000;
    while (performance.now() < until && window.__hc.game.mode !== 'playing') await raf();
    const resumed = window.__hc.game.mode === 'playing';
    const t0 = w.time;
    let attacked = false;
    const end = performance.now() + 8000;
    while (performance.now() < end && w.time - t0 < 0.8) {
      if (p.action && /cleave/.test(p.action.spec.id)) attacked = true;
      await raf();
    }
    pad.buttons[0] = { pressed: false, value: 0 };
    await raf();
    return { resumed, attacked, ran: Math.round((w.time - t0) * 100) / 100 };
  });
  check('gamepad: an A held through the pause menu does not attack on resume', padResume.resumed && !padResume.attacked && padResume.ran >= 0.5, padResume);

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
