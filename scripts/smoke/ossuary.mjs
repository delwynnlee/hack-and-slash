/**
 * Smoke pass "ossuary" (SPEC §12.5 #2; M2_PLAN §3.7 C6; stream F): The Ossuary on the iPhone-landscape touch context
 * with `?devSave=1&dungeonSeed=7&revealSecret=1` (real persistence under `hc.dev.`, a fixed expedition seed, the
 * floor's trapdoor revealed). The `ossuary` flag is 'preview' until the Inc 2 integration: the pass opts in through
 * localStorage `hc.preview` (as the spoils pass did for `courtyard` in Inc 1).
 *
 *   title → Chapel (E: `.hc-title__descend`, `.hc-screen--chapel`) → Descend into Descent I (`.hc-descent[data-descent="1"]`,
 *   `.hc-chapel__descend`) → the entry chamber plays → a door: the fade reaches black (CSS opacity, screenshot), the
 *   chamber is swapped inside the black (`clock: 'transition'`; the swap frame and the next are transition-tagged in
 *   the report), the next chamber fades in → the revealed trapdoor into the reliquary and the ladder back beside it →
 *   the stairs (E: `.hc-screen--stairs`, `.hc-stairs__descend`) → floor 2's entry → a door into a chamber → reload
 *   mid-chamber → Continue (E: `.hc-title__continue` / `.hc-chapel__continue`) → the same chamber within 2 s → a
 *   forced WebGL context loss in that chamber: the run pauses, the restore re-bakes the same floor (bake key; D).
 *
 * BUILT AGAINST THE W0 STUBS (session 1 of stream F; see the PEND lines it prints): what another stream delivers is
 * detected at run time and the pass falls back to test scaffolding where it is missing, printing one `PEND` line per
 * step that can only fully pass after the merge (never counted as passed):
 *  - E's Chapel / stairs screens: absent → the shell's own UiCallbacks are called (`game.callbacks.onEnterChapel()` …);
 *  - B's director (encounters, seal / unseal, door / trapdoor / ladder / stairs exits from walking): absent → the exit
 *    is set on `world.director.dungeon.exit` exactly as the director would set it (R8), and "clear chamber 1 (doors
 *    open, gather)" is PEND;
 *  - C's `hc.run` store (`ProfileService.resumeExpedition`): absent → the reload resume is PEND and the pass checks the
 *    graceful failure instead (Continue → the Chapel with a notice, no crash);
 *  - D's bake key: '' at W0 → the "same floor after a context loss" comparison is PEND (the pause / restore are checked).
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** In-page: the expedition's state (Game.expeditionDiag) plus the fade overlay's computed opacity and the mode. */
function diag() {
  const g = window.__hc.game;
  const el = document.querySelector('#fade .hc-fade');
  const d = g.expeditionDiag();
  return { mode: g.mode, fadeOpacity: el ? Number(getComputedStyle(el).opacity) : -1, ...(d ? { exp: d } : { exp: null }) };
}

/** In-page: the current chamber's first door (edge id and the room beyond) from the world's interactables. */
function firstDoor() {
  const w = window.__hc.world;
  const info = w && w.director.dungeon;
  if (!w || !info) return null;
  const exp = window.__hc.game.expedition;
  const room = exp.layout.rooms.find((r) => r.id === info.roomId);
  const door = room && room.doors.find((d) => exp.layout.rooms.find((r) => r.id === d.to && r.role !== 'secret'));
  return door ? { id: door.id, to: door.to } : null;
}

/** In-page: set the director's exit (scaffolding for B's director: the exact value it sets, R8). */
function setExit(exit) {
  const d = window.__hc.world.director.dungeon;
  d.exit = exit;
  return true;
}

/**
 * In-page probe (no game code changed): wrap `renderer.setWorld` once so every world swap records the fade overlay's
 * computed opacity at the moment the new chamber is baked (`window.__smokeSwaps`).
 */
function installSwapProbe() {
  if (window.__smokeSwaps) return true;
  window.__smokeSwaps = [];
  const r = window.__hc.game.renderer;
  const orig = r.setWorld.bind(r);
  r.setWorld = (w) => {
    const el = document.querySelector('#fade .hc-fade');
    window.__smokeSwaps.push({ op: el ? Number(getComputedStyle(el).opacity) : -1, at: performance.now() });
    return orig(w);
  };
  return true;
}

/** In-page: call one of the shell's UiCallbacks (scaffolding for E's screens). */
function callback([name, args]) {
  const g = window.__hc.game;
  // The UiManager hides its menus before it calls a navigation callback (ui/types.ts UiCallbacks doc); do the same.
  if (name !== 'onEnterChapel') g.ui.hideMenus();
  g.callbacks[name](...args);
  return true;
}

export async function ossuaryPass(browser, baseUrl, errors, h) {
  const { check, shot, withQuery, MOBILE, collectErrors, openTitle, waitMode } = h;
  const pend = [];
  const PEND = (what, needs) => {
    pend.push(`${what} — needs ${needs}`);
    console.log(`PEND  ${what}  — needs ${needs} (integration)`);
  };
  const ctx = await browser.newContext(MOBILE);
  await ctx.addInitScript(() => {
    try { localStorage.setItem('hc.preview', JSON.stringify(['ossuary', 'forge'])); } catch { /* private mode */ }
  });
  const page = await ctx.newPage();
  collectErrors(page, 'ossuary', errors);
  const url = withQuery(baseUrl, 'devSave=1&dungeonSeed=7&revealSecret=1');
  const tapSel = async (sel, timeout = 2500) => {
    const el = await page.waitForSelector(sel, { state: 'visible', timeout }).catch(() => null);
    if (!el) return false;
    const b = await el.boundingBox();
    if (!b) return false;
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    return true;
  };
  /** A visibility check that never taps (tapping a screen's centre would press whatever control sits there). */
  const visible = (sel, timeout = 2500) => page.waitForSelector(sel, { state: 'visible', timeout }).then(() => true, () => false);
  const cb = (name, ...args) => page.evaluate(callback, [name, args]);
  const state = () => page.evaluate(diag);
  const waitExp = (pred, arg, timeout = 15000) => page.waitForFunction(pred, arg, { timeout }).then(() => true, () => false);

  await openTitle(page, url);
  await page.evaluate(installSwapProbe);

  // ── 1. Title → Chapel → Descend ──
  if (await tapSel('.hc-title__descend')) {
    const chapel = await page.waitForSelector('.hc-screen--chapel', { state: 'visible', timeout: 5000 }).then(() => true, () => false);
    check('ossuary: the title Descend card opens the Chapel', chapel);
    await shot(page, 'ossuary-00-chapel');
    await tapSel('.hc-descent[data-descent="1"]', 1500);
    if (!(await tapSel('.hc-chapel__descend'))) { PEND('Chapel Descend button', 'E ChapelScreen'); await cb('onDescend', 1); }
  } else {
    PEND('title Descend card → Chapel → Descend (selectors .hc-title__descend, .hc-chapel__descend)', 'E ChapelScreen');
    await cb('onEnterChapel');
    await cb('onDescend', 1);
  }
  await waitMode(page, 'playing', 20000);
  await waitExp(() => { const d = window.__hc.game.expeditionDiag(); return d && d.state === 'play'; });
  let s = await state();
  check('ossuary: Descend starts an expedition in the floor-1 entry chamber', s.exp && s.exp.floor === 1 && s.exp.role === 'entry' && s.exp.presentation === 'chamber', s.exp);
  check('ossuary: the run recorder is an expedition (report v3)', await page.evaluate(() => window.__hc.game.runTelemetry && window.__hc.game.runTelemetry.meta.kind === 'expedition'));
  await sleep(600);
  await shot(page, 'ossuary-01-entry');

  // ── 2. Chamber 1 (B) ──
  const enemies = await page.evaluate(() => window.__hc.world.entities.filter((e) => e.kind === 'enemy' && e.alive).length);
  if (enemies === 0) PEND('clear chamber 1: doors seal, the fight, doors open, the gather cascade', "B's director (W0 stub spawns nothing)");

  // ── 3. A door: fade out → swap at black → fade in ──
  const walkDoor = async (label) => {
    const door = await page.evaluate(firstDoor);
    if (!door) { check(`ossuary: ${label}: the chamber has a door`, false); return null; }
    const before = await state();
    const t0 = before.exp.transitions;
    const swaps0 = await page.evaluate(() => window.__smokeSwaps.length);
    // Set the exit and sample the overlay and the session every rAF (one evaluate: no frame runs unobserved) until the
    // swap is done and the session plays again.
    const samples = await page.evaluate(async ([t, exit]) => {
      window.__hc.world.director.dungeon.exit = exit;
      const out = [];
      const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
      for (let i = 0; i < 240; i++) {
        await raf();
        const g = window.__hc.game, d = g.expeditionDiag(), el = document.querySelector('#fade .hc-fade');
        out.push({ op: Number(getComputedStyle(el).opacity), tr: d ? d.transitions : -1, st: d ? d.state : '', sus: d ? d.suspended : null, black: d ? d.fadeBlack : false });
        if (d && d.transitions > t && d.state === 'play') break;
      }
      return out;
    }, [t0, { kind: 'door', doorId: door.id, to: door.to }]);
    const swapAt = samples.findIndex((x) => x.tr > t0);
    const beforeSwap = swapAt < 0 ? samples : samples.slice(0, swapAt);
    const after = await state();
    const swap = await page.evaluate((n) => window.__smokeSwaps[n] ?? null, swaps0);
    return { door, before, after, samples, swapAt, beforeSwap, swap };
  };
  PEND('walking the hero through a door gap sets the exit', "B's director (the exit is set by the scaffolding)");
  const d1 = await walkDoor('door 1');
  if (d1) {
    check('ossuary: a door suspends the sim and fades out first', d1.beforeSwap.some((x) => x.sus === 'transition') && d1.beforeSwap.some((x) => x.black),
      { first: d1.samples[0] });
    check('ossuary: the chamber is swapped (baked) inside the black: the overlay is opaque at the swap', d1.swap && d1.swap.op >= 0.9, d1.swap);
    check("ossuary: the next chamber is the door's room, played after the fade-in", d1.after.exp && d1.after.exp.roomId === d1.door.to && d1.after.exp.state === 'play' && d1.after.exp.suspended === null,
      { room: d1.after.exp && d1.after.exp.roomId, want: d1.door.to, swapMs: d1.after.exp && d1.after.exp.lastSwapMs });
    await sleep(500);
    await shot(page, 'ossuary-02-chamber-2');
    const tr = await page.evaluate(() => window.__hc.game.runTelemetry.report().transitions);
    check('ossuary: the swap frame and the frame after it are transition-tagged (report v3 bucket)', tr && tr.count >= 2, tr);
  }
  // A fade screenshot: start another door and film the black.
  const door2 = await page.evaluate(firstDoor);
  if (door2) {
    // Film the black: the exit is set and, on the first frame the session is fading out, the frame loop is held (rAF
    // callbacks queued; test scaffolding) — all inside one evaluate, so no CDP round trip lets the swap and the fade-in
    // pass unobserved — and the slow software screenshot is taken once the CSS fade has completed; then released.
    const held = await page.evaluate(async (exit) => {
      const orig = window.requestAnimationFrame.bind(window);
      window.__hc.world.director.dungeon.exit = exit;
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => orig(() => r()));
        const d = window.__hc.game.expeditionDiag();
        if (d && d.state === 'fadeOut' && d.fadeBlack) {
          const q = [];
          window.__smokeRafQueue = q;
          window.__smokeRafOrig = orig;
          window.requestAnimationFrame = (cb) => { q.push(cb); return 0; };
          return true;
        }
      }
      return false;
    }, { kind: 'door', doorId: door2.id, to: door2.to });
    check('ossuary: the session fades out before the swap (frame loop held for the screenshot)', held);
    await sleep(400);   // the CSS opacity transition completes while the frame loop is held
    const shotBuf = await shot(page, 'ossuary-03-fade-black');
    await page.evaluate(() => {
      if (!window.__smokeRafOrig) return;
      window.requestAnimationFrame = window.__smokeRafOrig;
      for (const cb of window.__smokeRafQueue.splice(0)) window.requestAnimationFrame(cb);
    });
    const dark = h.darkFraction ? h.darkFraction(h.decodePng(shotBuf)) : 1;
    const opAfter = await page.evaluate(() => Number(getComputedStyle(document.querySelector('#fade .hc-fade')).opacity));
    check('ossuary: the fade screenshot is dark (the overlay covers the chamber)', dark > 0.5, { darkFraction: Math.round(dark * 100) / 100, opacityAfterShot: opAfter });
    await waitExp(() => { const d = window.__hc.game.expeditionDiag(); return d.state === 'play' && !d.fadeBlack; });
  }

  // ── 4. The trapdoor (revealed by ?revealSecret=1) and the ladder back ──
  const secret = await page.evaluate(() => { const l = window.__hc.game.expedition.layout; return { roomId: l.secret.roomId, hostId: l.secret.hostId }; });
  let t = (await state()).exp.transitions;
  await page.evaluate(setExit, { kind: 'trapdoor', to: secret.roomId });
  await waitExp((n) => { const d = window.__hc.game.expeditionDiag(); return d.transitions > n && d.state === 'play'; }, t);
  s = await state();
  check('ossuary: the revealed trapdoor leads into the reliquary', s.exp.roomId === secret.roomId && s.exp.role === 'secret', s.exp);
  await sleep(400);
  await shot(page, 'ossuary-04-reliquary');
  t = s.exp.transitions;
  await page.evaluate(setExit, { kind: 'ladder', to: secret.hostId });
  await waitExp((n) => { const d = window.__hc.game.expeditionDiag(); return d.transitions > n && d.state === 'play'; }, t);
  s = await state();
  check('ossuary: the ladder returns to the host room', s.exp.roomId === secret.hostId, s.exp);
  PEND('a slam reveals the hidden trapdoor; stepping on it / the ladder sets the exit', "B's director");

  // ── 5. The stairs → floor 2 ──
  await page.evaluate(setExit, { kind: 'stairs' });
  const atStairs = await waitExp(() => window.__hc.game.expeditionDiag().state === 'stairs', undefined, 5000);
  s = await state();
  check('ossuary: the stairs hold the sim (suspended) for the summary', atStairs && s.exp.suspended === 'stairs', s.exp);
  if (await visible('.hc-screen--stairs', 1500)) {
    await shot(page, 'ossuary-05-stairs');
    if (await page.$('.hc-leaveit__leave')) await tapSel('.hc-leaveit__leave');
    if (!(await tapSel('.hc-stairs__descend'))) { PEND('stairs Descend button', 'E StairsScreen'); await cb('onStairsDescend'); }
  } else {
    PEND('stairs summary screen (.hc-screen--stairs, .hc-stairs__descend)', 'E StairsScreen');
    await cb('onStairsDescend');
  }
  const floor2 = await waitExp(() => { const d = window.__hc.game.expeditionDiag(); return d.floor === 2 && d.state === 'play'; });
  s = await state();
  check("ossuary: Descend at the stairs reaches floor 2's entry", floor2 && s.exp.role === 'entry', s.exp);

  // ── 6. Reload mid-chamber → Continue → the same chamber within 2 s ──
  const d3 = await walkDoor('floor 2 door');
  const roomBefore = d3 && d3.after.exp ? d3.after.exp.roomId : -1;
  const hasRunStore = await page.evaluate(() => typeof window.__hc.game.profileService.resumeExpedition === 'function');
  await page.evaluate(() => { window.__hc.game.profileService.flushNow('pagehide'); });
  await page.reload();
  await page.evaluate(() => undefined);
  await page.waitForFunction(() => window.__hc && window.__hc.game.mode === 'title' && document.querySelector('.hc-screen--title.is-open'), null, { timeout: 30000 });
  await sleep(500);
  await page.evaluate(installSwapProbe);
  if (!(await tapSel('.hc-title__continue', 1500))) {
    if (await tapSel('.hc-title__descend', 1000)) {
      if (!(await tapSel('.hc-chapel__continue', 2000))) await cb('onContinueExpedition');
    } else {
      PEND('title / Chapel Continue line (.hc-title__continue, .hc-chapel__continue)', 'E ChapelScreen');
      await cb('onEnterChapel');
      await cb('onContinueExpedition');
    }
  }
  if (hasRunStore) {
    const resumed = await waitExp(() => { const d = window.__hc.game.expeditionDiag(); return d && d.state === 'play' && d.resumeMs !== null; }, undefined, 10000);
    s = await state();
    check('ossuary: reload → Continue resumes the same chamber', resumed && s.exp.roomId === roomBefore && s.exp.floor === 2, { room: s.exp && s.exp.roomId, want: roomBefore });
    check('ossuary: Continue → first gameplay frame within 2 s (headless)', resumed && s.exp.resumeMs <= 2000, { resumeMs: s.exp && s.exp.resumeMs });
    await shot(page, 'ossuary-06-resumed');
  } else {
    PEND('reload → Continue → the same chamber within 2 s', "C's hc.run store (ProfileService.resumeExpedition)");
    await sleep(800);
    s = await state();
    check('ossuary: without a saved run, Continue falls back to the Chapel (no expedition, no crash)', s.exp === null && s.mode === 'title', s);
    // Start again so the context-loss check runs in a chamber.
    await cb('onDescend', 1);
    await waitMode(page, 'playing', 20000);
    await waitExp(() => { const d = window.__hc.game.expeditionDiag(); return d && d.state === 'play'; });
    await walkDoor('door after the fallback');
  }

  // ── 7. A forced context loss inside a chamber ──
  const key0 = await page.evaluate(() => window.__hc.game.renderer.bakeStats().key);
  await page.evaluate(() => {
    const c = document.querySelector('#game canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    window.__smokeLoseCtx = gl.getExtension('WEBGL_lose_context');
    window.__smokeLoseCtx.loseContext();
  });
  await sleep(400);
  const pausedOnLoss = (await state()).mode === 'paused';
  await page.evaluate(() => window.__smokeLoseCtx.restoreContext());
  await sleep(700);
  if (pausedOnLoss) await page.getByRole('button', { name: 'Resume' }).tap().catch(() => undefined);
  const back = await waitMode(page, 'playing', 8000).then(() => true, () => false);
  await sleep(800);
  const key1 = await page.evaluate(() => window.__hc.game.renderer.bakeStats().key);
  check('ossuary: a context loss in a chamber pauses the run and play resumes after the restore', pausedOnLoss && back);
  if (key0) check('ossuary: the restore re-bakes the same chamber (bake key unchanged)', key1 === key0, { key0, key1 });
  else PEND('the context-loss rebake keeps doors as doors (same bake key while sealed)', "D's bake key + B's sealed doors");
  await shot(page, 'ossuary-07-context-restored');

  console.log(`[smoke] ossuary: ${pend.length} step(s) pending integration`);
  await ctx.close();
  return { pending: pend };
}
