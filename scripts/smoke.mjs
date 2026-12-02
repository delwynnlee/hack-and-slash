#!/usr/bin/env node
/**
 * Hollow Covenant end-to-end smoke test (Playwright, headless Chromium).
 *
 *   npm run smoke                     build dist/ if missing, serve it with `vite preview` on :5180, test, stop
 *   npm run smoke -- --build          rebuild dist/ first
 *   npm run smoke -- --url <base>     test an already running server instead (e.g. the dev server)
 *   npm run smoke -- --port 5186      serve dist/ on another port (default 5180; one per agent running in parallel)
 *   npm run smoke -- --headed         show the browser
 *   npm run smoke -- --only staged,soak   run only these passes (mobile, staged, soak, rotate, desktop, spoils, ossuary, vigil; development aid)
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
 *      The title shows the build id; the results screen's "Copy playtest report" is read back from
 *      the clipboard (Markdown, build id).
 *   1b. Staged readability moments (one Hollow run, simulation held by the game's own hit-stop while
 *      filming): the Revenant in the north corner (outer zone, dead-black ≤ 20 % of the WebGL frame),
 *      off-screen enemy arrows with ≤ 3 husks left (on the screen-edge track), a husk claw early in its
 *      wind-up, a real perfect dodge through the touch dodge button → Riposte ready (if no attempt
 *      connects, one is injected through the FX contract only so the remaining stills get filmed, and
 *      the riposte checks FAIL), the riposte cleave (must be 'spent' with every hit a crit; an expired
 *      window is retried with another real dodge), a player damage number and a Sundering Slam crack.
 *   1c. `?soak=1&soakMinutes=0.5`: a 30 s performance soak starts at boot, ends by itself and opens
 *      its report (thermal verdict, 60 fps check); soak loops are not lab records.
 *   1d. Rotation: an autoplay run boots in portrait, the viewport turns to landscape, and the light /
 *      darkness overlay must cover the whole new screen (iPhone playtest 2026-11-28).
 *   2. Desktop keyboard + mouse (1280 x 720): WASD + mouse aim + held click, Q/E/R, Space, F, Esc
 *      pause / resume, a (stubbed) gamepad: a dodge tapped inside a hit-stop is kept and an A held
 *      through the pause menu does not attack; then sandbox-summoned elites overwhelm an idle
 *      Revenant → defeat → results screen and persisted records.
 *
 *   3. M2 "spoils" (SPEC §12.5 #1, scripts/smoke/spoils.mjs): Courtyard Spoils with `?devSave=1&courtyardSeed=7&
 *      forceDrop=rare` on the iPhone touch context — the bag control (clear of the arc at scales 0.8 / 1.0 / 1.3), a
 *      forced Rare's beam and label, the in-zone encounter tap that does nothing, the opening urn Magic within 60 s,
 *      the loot filter, a tap-through, a label tap, bag → Equip in ≤ 2 taps, stats changed, report v3, and a reload
 *      that keeps the equipped item.
 *
 *   4. M2 "ossuary" (SPEC §12.5 #2, scripts/smoke/ossuary.mjs; Inc 2): The Ossuary with `?devSave=1&dungeonSeed=50`,
 *      driven by real touch input and B's director — title → Chapel → Descend, walking through a door gap (fade to
 *      black, the swap inside it, tagged transition frames), chamber 1 seals / is fought / opens / gathers, a held-attack
 *      slam reveals the hidden trapdoor, stepping on it and the ladder, the stairs → floor 2 (the one scaffolded exit),
 *      a life marker → reload with no explicit flush → the pagehide flush stored it → Continue → the same chamber with
 *      that life within 2 s, a context loss in a chamber.
 *
 *   5. M2 "vigil" (SPEC §12.5 #3): Legendary and Mythic reveal demos, phase-2 lane, persisted
 *      checkpoint, death and retry, killing blow and gate exit.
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
import { darkFraction, decodePng, meanLuminance } from './smoke/png.mjs';
import { fxSettled, installRecorders, layoutRects, rafRecording, releaseFreeze, snapshot, wantMoments } from './smoke/probe.mjs';
import { ensureBuild, loadPlaywright, startPreview } from './smoke/server.mjs';
import { TouchScreen } from './smoke/touch.mjs';
import { spoilsPass } from './smoke/spoils.mjs';
import { ossuaryPass } from './smoke/ossuary.mjs';
import { vigilPass } from './smoke/vigil.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'test-results', 'smoke');
// --port <n>: the preview port (default 5180; parallel agents use their own, e.g. 5186).
const PORT_DEFAULT = 5180;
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

/** iPhone 17 Pro landscape (CSS points, touch, 3x). */
const MOBILE = { viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 };
/** Title-screen build label: "Build <short git hash>[+] · YYYY-MM-DD HH:MM UTC" ("dev" without git). */
const BUILD_LABEL = /^Build ([0-9a-f]{7,}\+?|dev) · \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/;

/** `base` with extra query parameters (e.g. 'noGovernor&startWave=4'). */
const withQuery = (base, query) => `${base}${base.includes('?') ? '&' : '?'}${query}`;

const waitMode = (page, mode, timeout = 15000) =>
  page.waitForFunction((m) => window.__hc && window.__hc.game.mode === m, mode, { timeout });

/**
 * Pause menu → "Quit to title" → "Confirm quit". The second press must land within the armed window
 * (3 s) and no sooner than 400 ms after arming (the double-tap guard, QA Q19). Playwright's locator.tap() first waits for the button to stop animating, which under
 * software WebGL (~4 fps) can outlast that window and re-arm instead of confirming, so both presses
 * are real touches at the button's centre: the second one 450 ms after the first, at the same point (the
 * button does not move). Under heavy CPU load a press can still miss the window; then it is tried again.
 */
async function quitToTitle(page) {
  const btn = page.getByRole('button', { name: 'Quit to title' });
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!(await btn.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false))) break; // left the menu (or slow)
    const b = await btn.boundingBox();
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(450); // a press < 400 ms after arming is a double tap and is ignored (QA Q19)
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    if (await waitMode(page, 'title', 4000).then(() => true, () => false)) return;
  }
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

/**
 * A missed combat photo gets a separate lab run, after the measured runs. Stage the existing
 * training dummy in an open lane, earn the cost with primary attacks and drag the real ability
 * button through the dummy. Only the recorder's emitted fissure impacts can satisfy the photo.
 */
async function filmPracticeFissure(page, url, filmTick) {
  console.log('      staging the missing fissure photograph in a fresh Ascendant target-practice run');
  await openTitle(page, url);
  await page.tap('.hc-tier[data-tier="ascendant"]');
  await page.tap('.hc-title__enter');
  await waitMode(page, 'playing');
  await page.evaluate(installRecorders);
  await page.evaluate(wantMoments, ['fissure']);
  const touch = await TouchScreen.attach(page);
  const device = new TouchDevice(touch, await page.evaluate(layoutRects));
  await page.evaluate(teleportTo, { x: 14, y: 13 });
  await page.evaluate(() => {
    const w = window.__hc.world;
    const dummy = w.entities.find(e => e.kind === 'dummy');
    dummy.pos.x = dummy.prevPos.x = 12.4;
    dummy.pos.y = dummy.prevPos.y = 13;
    w.player().facing = Math.PI;
    w.rebuildSpatial();
  });
  try {
    await page.evaluate(releaseFreeze);
    await device.setAttack(true);
    await touch.flush();
    // Ascendant primary hits earn enough Rage for the 35-point cast in a few swings.
    await page.waitForFunction(() => window.__hc.world.player().resource.current >= 35, null, { timeout: 45000 });
    await device.setAttack(false);
    await touch.flush();
    await page.waitForFunction(() => !window.__hc.world.player().action, null, { timeout: 15000 });
    // Reset the stance after the combo's forward movement; the eight-unit line west from here
    // is clear of the arena pillars, braziers and walls.
    await page.evaluate(teleportTo, { x: 14, y: 13 });
    const aim = await page.evaluate(() => {
      const r = window.__hc.game.renderer;
      const from = r.worldToScreen({ x: 14, y: 13 });
      const to = r.worldToScreen({ x: 12.4, y: 13 });
      const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy);
      return { x: dx / len, y: dy / len };
    });
    await page.evaluate(releaseFreeze);
    await device.ability(2, aim);
    await page.waitForFunction(() => window.__smoke.frozen === 'fissure', null, { timeout: 20000 });
    await filmTick(await page.evaluate(snapshot));
  } catch (err) {
    console.log(`      target-practice fissure capture failed: ${String(err)}`);
  } finally {
    await device.releaseAll();
  }
}

// ───────────────────────── pass 1: iPhone touch ─────────────────────────

async function mobilePass(browser, baseUrl, errors) {
  console.log('\n== iPhone landscape (852 x 393, touch, 3x) ==');
  const url = withQuery(baseUrl, 'noGovernor');
  const ctx = await browser.newContext(MOBILE);
  // "Copy playtest report" is read back from the clipboard on the results screen.
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseUrl).origin });
  const page = await ctx.newPage();
  collectErrors(page, 'mobile', errors);
  await openTitle(page, url);
  await shot(page, 'mobile-01-title');
  const buildLabel = ((await page.textContent('.hc-build')) ?? '').trim();
  check('title: build id shown in the corner (git hash [+] · build time UTC)', BUILD_LABEL.test(buildLabel), buildLabel);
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
      if (!taken.has(s.frozen) && MOMENT_SHOTS[s.frozen]) { taken.add(s.frozen); await page.evaluate(fxSettled); await shot(page, MOMENT_SHOTS[s.frozen]); }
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
  if (!taken.has('fissure')) await filmPracticeFissure(page, url, filmTick);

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
  // Device-playtest tooling (D9): the results screen copies the run's report with the build id.
  let clip = '';
  try {
    const point = await page.waitForFunction(() => {
      const btn = document.querySelector('.hc-screen--results.is-open .hc-results__copy');
      if (btn?.textContent.trim() !== 'Copy playtest report') return false;
      const r = btn.getBoundingClientRect();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      return btn.contains(document.elementFromPoint(x, y)) && { x, y };
    }, null, { timeout: 15000 }).then(handle => handle.jsonValue());
    await page.touchscreen.tap(point.x, point.y);
    clip = await page.waitForFunction(() => navigator.clipboard.readText(), null, { timeout: 10000 })
      .then(handle => handle.jsonValue());
  } catch (err) {
    clip = `(copy failed: ${err})`;
  }
  const buildId = buildLabel.replace(/^Build /, '');
  check('results: "Copy playtest report" puts the report on the clipboard (Markdown headings, build id)',
    clip.includes('## ') && buildId.length > 0 && clip.includes(buildId) && /\*\*Run\*\* The Hollow/.test(clip),
    { firstLine: clip.split('\n')[0].slice(0, 140), chars: clip.length });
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

// ───────────────────────── pass 1b: staged readability moments ─────────────────────────

/** The arena's north corner (top of the screen): the most off-map framing on this map. */
const CORNER_N = { x: 1.6, y: 1.6 };
const CORNERS = [CORNER_N, { x: 24.4, y: 1.6 }, { x: 24.4, y: 23.6 }, { x: 1.6, y: 23.6 }];

/**
 * In page: hold the simulation with the game's own hit-stop, move the Revenant to (x, y) and snap the
 * camera there as a teleport does (Camera.snapFraming), then let a few frames render.
 */
async function teleportTo({ x, y }) {
  const g = window.__hc.game, w = window.__hc.world, p = w.player();
  const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
  w.hitstop = Math.max(w.hitstop, 60);
  p.pos.x = x; p.pos.y = y; p.prevPos.x = x; p.prevPos.y = y;
  g.renderer.camera.snapFraming(x, y);
  for (let i = 0; i < 4; i++) await raf();
  return { x: p.pos.x, y: p.pos.y };
}

/** In page: share of a 48 × 24 screen grid whose ground point lies off the map, and the feet on screen. */
function framingProbe() {
  const g = window.__hc.game, w = window.__hc.world, p = w.player();
  const W = innerWidth, H = innerHeight;
  let off = 0, n = 0;
  for (let j = 0; j < 24; j++) {
    for (let i = 0; i < 48; i++) {
      const q = g.renderer.screenToWorld({ x: ((i + 0.5) * W) / 48, y: ((j + 0.5) * H) / 24 });
      if (q.x < 0 || q.y < 0 || q.x > w.map.width || q.y > w.map.height) off++;
      n++;
    }
  }
  const f = g.renderer.worldToScreen(p.pos);
  return { offMap: off / n, feet: { x: Math.round((f.x / W) * 100) / 100, y: Math.round((f.y / H) * 100) / 100 } };
}

const nextFrames = (page, n = 2) => page.evaluate((k) => new Promise((r) => {
  const step = (i) => (i <= 0 ? r(true) : requestAnimationFrame(() => step(i - 1)));
  step(k);
}), n);

/** Hide / show the DOM overlays (HUD and touch controls) so a pixel measure sees only the WebGL frame. */
async function setOverlays(page, visible) {
  await page.evaluate((v) => { for (const id of ['hud', 'controls']) document.getElementById(id).style.visibility = v ? '' : 'hidden'; }, visible);
  await nextFrames(page, 2);
}

const unitVec = (x, y) => { const l = Math.hypot(x, y); return l > 1e-6 ? { x: x / l, y: y / l } : null; };

/**
 * One Hollow run with staged moments the bot fight cannot be relied on to produce on camera:
 *   - the Revenant teleported into the north corner during the intro: the outer zone must fill the
 *     off-map part of the frame (dead-black share of the WebGL frame ≤ 20 %);
 *   - wave 1 (3 husks), the Revenant teleported to the corner farthest from them: one edge arrow per
 *     off-screen enemy, clear of the touch controls;
 *   - walking at the husks without attacking: a husk claw early in its wind-up; a claw about to land
 *     on the Revenant is rolled through with the real dodge button (a real perfect dodge → Riposte;
 *     injected through the FX contract only if no attempt connects); a blow on the Revenant (player
 *     damage number); then the riposte cleave (gold slash) and a Sundering Slam (crack decal).
 * The simulation is held with the game's own hit-stop while a moment is filmed (probe.mjs). Life is
 * topped up between attempts so the staging never ends in a defeat.
 */
async function stagedPass(browser, baseUrl, errors) {
  console.log('\n== Staged readability moments (852 x 393, touch, 3x) ==');
  const ctx = await browser.newContext(MOBILE);
  const page = await ctx.newPage();
  collectErrors(page, 'staged', errors);
  await openTitle(page, withQuery(baseUrl, 'noGovernor'));
  await page.tap('.hc-tier[data-tier="hollow"]');
  await page.tap('.hc-title__enter');
  await waitMode(page, 'playing');
  await page.evaluate(installRecorders);
  const touch = await TouchScreen.attach(page);
  const rects = await page.evaluate(layoutRects);
  const ctrls = [rects.attack, ...rects.abilities, rects.dodge, rects.potion, rects.pause];

  // 1. Arena corner (D1): the outer zone instead of a black void.
  const at = await page.evaluate(teleportTo, CORNER_N);
  const geo = await page.evaluate(framingProbe);
  await setOverlays(page, false);
  const dead = darkFraction(decodePng(await page.screenshot()), 6, 3);
  await setOverlays(page, true);
  await shot(page, 'mobile-16-arena-corner');
  check('corner: the frame sees beyond the walls and the outer zone paints it (dead-black ≤ 20 % of the WebGL frame)',
    Math.hypot(at.x - CORNER_N.x, at.y - CORNER_N.y) < 0.3 && geo.offMap > 0.1 && dead <= 0.2,
    { player: at, offMap: `${Math.round(geo.offMap * 1000) / 10} %`, deadBlack: `${Math.round(dead * 1000) / 10} %`, feet: geo.feet });
  // The camera frames with the touch layer's real layout (InputManager.onLayout → Renderer), and the
  // Revenant's body box stays clear of every control zone and of the top HUD band even here.
  const zones = await page.evaluate(() => {
    const g = window.__hc.game, cam = g.renderer.camera, z = cam.controlZones, p = window.__hc.world.player();
    if (!z) return null;
    const f = g.renderer.worldToScreen(p.pos), b = cam.bodyBox();
    const box = { x0: f.x - b.halfWidth, x1: f.x + b.halfWidth, y0: f.y - b.up, y1: f.y + b.down };
    const hit = z.circles.filter((c) => {
      const dx = Math.max(box.x0 - c.x, 0, c.x - box.x1), dy = Math.max(box.y0 - c.y, 0, c.y - box.y1);
      return Math.hypot(dx, dy) < c.r;
    }).length;
    return { size: [z.width, z.height], first: z.circles[0], hit, top: Math.round(box.y0), hudBottom: z.hudBottom };
  });
  const attackOk = !!zones && Math.hypot(zones.first.x - rects.attack.cx, zones.first.y - rects.attack.cy) < 1.5;
  check('camera: framing zones come from the touch layer\'s real layout; the Revenant\'s body is clear of every control and the HUD band in the corner',
    !!zones && attackOk && zones.size[0] === 852 && zones.hit === 0 && zones.top >= zones.hudBottom - 0.5,
    zones ? { attackZone: [Math.round(zones.first.x), Math.round(zones.first.y)], attackButton: [Math.round(rects.attack.cx), Math.round(rects.attack.cy)], overlaps: zones.hit, bodyTop: zones.top, hudBottom: zones.hudBottom } : 'no zones');
  await page.evaluate(releaseFreeze);

  // 2. Wave 1 arrives (3 husks, all risen), then the Revenant is moved far away from them (D6).
  let s = await page.evaluate(snapshot);
  const arriveBy = Date.now() + 90000;
  while (Date.now() < arriveBy) {
    s = await page.evaluate(snapshot);
    if (s.mode !== 'playing') break;
    if (s.player && s.player.hp < s.player.hpMax * 0.6) await page.evaluate(() => { const q = window.__hc.world.player(); q.health.hp = q.health.max; });
    if (s.phase === 'fighting' && s.wave === 1 && s.enemies.length === 3 && s.enemies.every((e) => e.anim !== 'rise')) break;
    await sleep(150);
  }
  let arrows = null;
  if (s.phase === 'fighting' && s.enemies.length >= 1 && s.enemies.length <= 3) {
    const far = CORNERS.map((c) => ({ c, d: Math.min(...s.enemies.map((e) => Math.hypot(e.x - c.x, e.y - c.y))) })).sort((a, b) => b.d - a.d)[0].c;
    await page.evaluate(teleportTo, far);
    await sleep(700);
    arrows = await page.evaluate(() => {
      const g = window.__hc.game, w = window.__hc.world;
      let offscreen = 0;
      for (const e of w.entities) {
        if (e.kind !== 'enemy' || !e.alive) continue;
        const q = g.renderer.worldToScreen(e.pos, 0.9);
        if (q.x < 6 || q.y < 6 || q.x > innerWidth - 6 || q.y > innerHeight - 6) offscreen++; // HUD rule: OFFSCREEN_MARGIN 6 pt
      }
      const on = [...document.querySelectorAll('.hc-edge__arrow.is-on')].map((el) => {
        const b = el.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      });
      return { offscreen, remaining: w.director.enemiesRemainingInWave, on };
    });
    await shot(page, 'mobile-20-offscreen-arrows');
    // An arrow (28 pt, rotated) must not sit on a control: its centre stays outside every control's
    // visual circle plus 6 pt (the HUD keeps 14 pt from the larger hit circles), and on screen.
    const clash = arrows.on.filter((a) => ctrls.some((c) => Math.hypot(a.x + a.w / 2 - c.cx, a.y + a.h / 2 - c.cy) < Math.min(c.w, c.h) / 2 + 6));
    const inView = arrows.on.every((a) => a.x + a.w / 2 >= 0 && a.y + a.h / 2 >= 0 && a.x + a.w / 2 <= 852 && a.y + a.h / 2 <= 393);
    check('off-screen indicators: ≤ 3 enemies left and off screen → one edge arrow each, on screen, clear of the touch controls',
      arrows.offscreen >= 1 && arrows.on.length === Math.min(3, arrows.offscreen) && clash.length === 0 && inView,
      { offscreen: arrows.offscreen, remaining: arrows.remaining, arrows: arrows.on.length, clash: clash.length, inView });
    await page.evaluate(releaseFreeze);
  } else check('off-screen indicators: wave 1 arrived with ≤ 3 husks', false, { phase: s.phase, wave: s.wave, enemies: s.enemies.length });

  // 3. Husk claw, riposte, player damage, slam.
  const FILM = {
    huskEarly: 'mobile-17-husk-claw-early', riposte: 'mobile-18-riposte-ready', riposteSpent: 'mobile-19-riposte-spent',
    playerHit: 'mobile-21-player-damage', slamCrack: 'mobile-22-slam-crack',
  };
  const filmed = new Set();
  const device = new TouchDevice(touch, rects);
  let stage = 'riposte'; // riposte → spend → slam
  let attempts = 0;
  let clawRetryAt = 0;
  let readyInfo = null;
  let injected = false;
  let spentOrExpired = null;
  /** 'ready' events seen before the current attempt (an expired window sends the pass back for another try). */
  let readyBase = 0;
  let expiredRetries = 0;
  await page.evaluate(wantMoments, ['huskEarly', 'clawLate', 'playerHit']);
  const deadline = Date.now() + 200000;
  while (Date.now() < deadline) {
    s = await page.evaluate(snapshot);
    if (s.mode !== 'playing' || !s.player) break;
    const p = s.player;
    if (p.hp < p.hpMax * 0.5) await page.evaluate(() => { const q = window.__hc.world.player(); q.health.hp = q.health.max; });
    if (s.frozen) {
      const name = s.frozen;
      if (process.env.SMOKE_DEBUG) console.log(`      [debug] frozen ${name} at t=${s.time.toFixed(2)} stage ${stage} want ${JSON.stringify(await page.evaluate(() => [...window.__smoke.want]))} rips ${JSON.stringify(await page.evaluate(() => window.__smoke.ripostes.map((r) => [r.phase, r.t.toFixed(2)])))}`);
      if (name === 'clawLate') {
        // A husk claw is about to land on the Revenant: roll through it with the real dodge button.
        attempts++;
        await device.setMove(null);
        await device.setAttack(false);
        await device.dodge();
        await touch.flush();
        await sleep(80);
        await page.evaluate(wantMoments, ['riposte']);
        clawRetryAt = s.time + 1.2;
        await page.evaluate(releaseFreeze);
        continue;
      }
      if (name === 'riposte') {
        readyInfo = await page.evaluate(() => {
          const w = window.__hc.world, p = w.player(), r = window.__smoke.ripostes.filter((x) => x.world === w && x.phase === 'ready').pop();
          return {
            glow: document.querySelector('.hc-ctl--attack').classList.contains('is-riposte'),
            texts: window.__smoke.riposteTexts,
            window: r && r.until !== undefined ? Math.round((r.until - r.t) * 100) / 100 : null,
            armed: p.data['riposte.until'] > w.time,
          };
        });
        await page.evaluate(fxSettled);
        await shot(page, FILM.riposte);
        filmed.add('riposte');
        stage = 'spend';
        // Press attack while the moment is held, as a player would right after the roll: the swing
        // starts on the first step after the release.
        if (s.target && s.target.d < 3.3 && !touch.isDown(2)) { touch.down(2, rects.attack.cx, rects.attack.cy); await touch.flush(); }
        await page.evaluate(() => { window.__smoke.want.delete('clawLate'); });
        await page.evaluate(wantMoments, ['riposteSpent']);
        await page.evaluate(releaseFreeze);
        continue;
      }
      if (FILM[name] && !filmed.has(name)) { filmed.add(name); await page.evaluate(fxSettled); await shot(page, FILM[name]); }
      await page.evaluate(releaseFreeze);
      continue;
    }
    const rips = await page.evaluate(() => window.__smoke.ripostes.filter((x) => x.world === window.__hc.world).map((x) => x.phase));
    if (stage === 'riposte' && rips.filter((x) => x === 'ready').length <= readyBase) {
      // Re-arm the next attempt (in page, and only while nothing is frozen: a freeze may have happened
      // since the snapshot, and its moment must not be re-added before it is handled).
      if (s.time > clawRetryAt) await page.evaluate(() => { const k = window.__smoke; if (!k.frozen) k.want.add('clawLate'); });
      // No connecting attempt: arm one through the FX contract so the remaining stills are still
      // filmed. This FAILS the riposte checks below (the real perfect-dodge path did not run).
      if (!injected && (attempts >= 10 || Date.now() > deadline - 120000)) {
        injected = true;
        await page.evaluate(() => {
          const w = window.__hc.world, p = w.player(), pos = { x: p.pos.x, y: p.pos.y };
          p.data['riposte.until'] = w.time + 1.2;
          w.emitFx({ type: 'riposte', entityId: p.id, phase: 'ready', pos, until: w.time + 1.2 });
          w.emitFx({ type: 'text', pos, text: 'Riposte', kind: 'info', color: 0xffc94a, entityId: p.id });
        });
        await page.evaluate(wantMoments, ['riposte']);
      }
    }
    if (stage === 'spend') {
      const end = rips.slice(rips.lastIndexOf('ready') + 1).find((x) => x === 'spent' || x === 'expired');
      if (end === 'expired' && !injected && expiredRetries < 3 && Date.now() < deadline - 60000) {
        // The swing did not land inside the 1.2 s window: try another real perfect dodge.
        expiredRetries++;
        readyBase = rips.filter((x) => x === 'ready').length;
        stage = 'riposte';
        clawRetryAt = s.time;
        if (touch.isDown(2)) touch.up(2);
        await page.evaluate(() => { window.__smoke.want.delete('riposteSpent'); });
      } else if (end) {
        spentOrExpired = end;
        stage = 'slam';
        await page.evaluate(() => { window.__smoke.want.delete('clawLate'); });
        await page.evaluate(wantMoments, ['slamCrack']);
      }
    }
    // Walk at the nearest foe; attack only once the riposte is armed (held at once: the swing turns to
    // the target and lunges up to 1.5 u, so the roll's 4.2 u can still be closed inside 1.2 s) and for
    // the slam.
    const tg = s.target;
    const dir = tg && tg.d > (stage === 'spend' ? 2.2 : 1.0) ? unitVec(tg.s.x - p.s.x, tg.s.y - p.s.y) : null;
    await device.setMove(dir);
    if (stage === 'spend') {
      // Straight to the touch layer (the device skips presses while touch events are queued).
      const hold = !!tg && tg.d < 3.3;
      if (hold && !touch.isDown(2)) touch.down(2, rects.attack.cx, rects.attack.cy);
      else if (!hold && touch.isDown(2)) touch.up(2);
    } else await device.setAttack(stage === 'slam' && !!tg && tg.d < 3);
    if (process.env.SMOKE_DEBUG && stage === 'spend') console.log(`      [debug] spend t=${s.time.toFixed(2)} d=${tg ? tg.d.toFixed(2) : '-'} action=${p.action ? p.action.id : '-'}`);
    const need = ['huskEarly', 'riposte', 'playerHit', 'slamCrack'];
    if (need.every((k) => filmed.has(k)) && (filmed.has('riposteSpent') || spentOrExpired)) break;
    await sleep(50);
  }
  await device.releaseAll();
  await page.evaluate(() => { window.__smoke.want.clear(); });
  if (s.frozen) await page.evaluate(releaseFreeze);
  const rips = await page.evaluate(() => window.__smoke.ripostes.filter((x) => x.world === window.__hc.world).map((x) => x.phase));
  console.log(`      staged: wave ${s.wave} (${s.phase}), riposte attempts ${attempts}, expired windows retried ${expiredRetries}${injected ? ' (none connected: INJECTED, riposte checks fail)' : ''}, riposte events ${JSON.stringify(rips)}`);
  check('husk claw filmed early in its wind-up (decal + on-body pre-tell from the first frames)', filmed.has('huskEarly'));
  check('riposte ready from a real perfect dodge through the touch dodge button (never injected): gold "Riposte" text, attack button glows gold, 1.2 s window',
    !injected && filmed.has('riposte') && !!readyInfo && readyInfo.glow && readyInfo.texts >= 1 && readyInfo.armed && readyInfo.window === 1.2,
    { attempts, injected, ...readyInfo });
  // Spent: the cleave hits of that step must all be crits (guaranteed crit). Expired: the window closed unused.
  const spend = await page.evaluate(() => {
    const k = window.__smoke, w = window.__hc.world;
    const spent = k.ripostes.filter((x) => x.world === w && x.phase === 'spent').pop();
    if (!spent) return null;
    const hits = k.cleaveHits.filter((h) => h.world === w && Math.abs(h.t - spent.t) < 1e-9);
    return { hits: hits.length, crits: hits.filter((h) => h.crit).length };
  });
  check('riposte spent by the next landed cleave step, every hit of that step a guaranteed crit (a real riposte, not injected)',
    !injected && spentOrExpired === 'spent' && !!spend && spend.hits >= 1 && spend.crits === spend.hits,
    { end: spentOrExpired, expiredRetries, spentFilmed: filmed.has('riposteSpent'), ...spend });
  check('player damage number frame filmed (a blow just landed on the Revenant)', filmed.has('playerHit'));
  check('Sundering Slam crack decal filmed', filmed.has('slamCrack'));
  await touch.releaseAll();
  await ctx.close();
}

// ───────────────────────── pass 1c: performance soak (device playtest tooling) ─────────────────────────

/** `?soak=1&soakMinutes=0.5`: a 30 s autoplay soak starts at boot, ends by itself and shows its report. */
async function soakPass(browser, baseUrl, errors) {
  console.log('\n== Performance soak (?soak=1&soakMinutes=0.5) ==');
  const ctx = await browser.newContext(MOBILE);
  const page = await ctx.newPage();
  collectErrors(page, 'soak', errors);
  const t0 = Date.now();
  // Observe the boot while assets are still loading. A slow load can otherwise return after the 30 s run ends.
  await page.goto(withQuery(baseUrl, 'noGovernor&soak=1&soakMinutes=0.5'), { waitUntil: 'commit' });
  const started = await page.waitForFunction(() => window.__hc?.game.soakActive, null, { timeout: 60000, polling: 100 })
    .then(() => true, () => false);
  check('soak: ?soak=1 starts a performance soak at boot', started);
  const done = await page.waitForFunction(() => window.__hc.game.mode === 'results' && !window.__hc.game.soakActive
    && document.querySelector('.hc-screen--report') && document.querySelector('.hc-screen--report').classList.contains('is-open'),
  null, { timeout: 300000, polling: 500 }).then(() => true, () => false);
  await sleep(900);
  await shot(page, 'mobile-23-soak-report');
  const text = done ? await page.evaluate(() => document.querySelector('.hc-report__text').value) : '';
  const records = await page.evaluate(() => localStorage.getItem('hc.records.a') ?? localStorage.getItem('hc.records.b'));
  check('soak: completes by itself and opens its report (thermal verdict, 60 fps check, loops)',
    done && /\*\*Thermal\*\* (STABLE|DRIFT|THROTTLED|TOO SHORT)/.test(text) && text.includes('**60 fps**') && /\d+ loops?/.test(text),
    { seconds: Math.round((Date.now() - t0) / 1000), lines: text.split('\n').filter((l) => /Thermal|60 fps|loops?/.test(l)).slice(0, 3).map((l) => l.slice(0, 120)) });
  check('soak: loops are not written to the lab records', records === null || !/"runs":[1-9]/.test(records), records ? records.slice(0, 80) : null);
  // Loop world swaps are timed (timeline + summary) once there is more than one loop; the launch line is present.
  const loops = Number((/(\d+) loops?/.exec(text) ?? [])[1] ?? 0);
  const swapLine = (/loop swap max [\d.]+ ms, mean [\d.]+ ms/.exec(text) ?? [null])[0];
  check('soak: each loop swap is timed in the report (loop swap max / mean, timeline "swap N ms"); report shows the launch mode',
    done && (loops < 2 || (!!swapLine && /loop \d+ · swap \d+ ms/.test(text))) && /launch: /.test(text),
    { loops, swapLine, launch: (/launch: [^·\n]+/.exec(text) ?? [null])[0] });
  await ctx.close();
}

// ───────────────────────── pass 1d: rotation (portrait launch, then landscape) ─────────────────────────

/**
 * Playtest 2026-11-28: the Home Screen app launched in portrait and was turned to landscape; the
 * light map kept its portrait size and darkened only the left 402 pt of the screen. Boot an autoplay
 * run in portrait (so frames are drawn at that size), turn to landscape, and require the light
 * overlay to cover the whole new viewport.
 */
async function rotatePass(browser, baseUrl, errors) {
  console.log('\n== Rotation (portrait launch → landscape) ==');
  const ctx = await browser.newContext({ ...MOBILE, viewport: { width: 393, height: 852 } });
  const page = await ctx.newPage();
  collectErrors(page, 'rotate', errors);
  await page.goto(withQuery(baseUrl, 'noGovernor&soak=1&soakMinutes=0.5'));
  await page.waitForFunction(() => window.__hc && window.__hc.game.soakActive, null, { timeout: 30000 });
  await sleep(2500);
  const lightRect = () => page.evaluate(() => {
    const b = window.__hc.game.renderer.sys.lighting.sprite.getBounds();
    return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), vw: innerWidth, vh: innerHeight };
  });
  const before = await lightRect();
  await page.setViewportSize({ width: 852, height: 393 });
  await sleep(2500);
  const after = await lightRect();
  await shot(page, 'mobile-24-after-rotation');
  const covers = (r) => r.x <= 1 && r.y <= 1 && r.x + r.w >= r.vw - 1 && r.y + r.h >= r.vh - 1;
  check('rotation: portrait → landscape, the light / darkness overlay covers the whole new screen', covers(before) && covers(after), { before, after });
  await ctx.close();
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
    // A bare trailing --port must not fall back to the default (5180 is the lead's port).
    const portArg = argv.includes('--port') ? option('--port') : String(PORT_DEFAULT);
    const port = Number(portArg);
    if (portArg === undefined || !Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`--port: not a port: ${portArg}`);
    server = await startPreview(ROOT, port);
    url = server.url;
  }
  console.log(`[smoke] testing ${url}`);
  const browser = await chromium.launch({ headless: !flag('--headed') });
  const errors = [];
  let summary = null;
  try {
    const only = (option('--only') ?? 'mobile,staged,soak,rotate,desktop,spoils,ossuary,vigil').split(',');
    if (only.includes('mobile')) summary = await mobilePass(browser, url, errors);
    if (only.includes('staged')) await stagedPass(browser, url, errors);
    if (only.includes('soak')) await soakPass(browser, url, errors);
    if (only.includes('rotate')) await rotatePass(browser, url, errors);
    if (only.includes('desktop')) await desktopPass(browser, url, errors);
    if (only.includes('spoils')) await spoilsPass(browser, url, errors, { check, shot, withQuery, MOBILE, collectErrors, openTitle, waitMode });
    if (only.includes('ossuary')) await ossuaryPass(browser, url, errors, { check, shot, withQuery, MOBILE, collectErrors, openTitle, waitMode, darkFraction, decodePng });
    if (only.includes('vigil')) await vigilPass(browser, url, errors, { check, shot, withQuery, MOBILE, collectErrors, openTitle, waitMode });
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
