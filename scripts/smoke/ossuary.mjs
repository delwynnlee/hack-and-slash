/**
 * Smoke pass "ossuary" (SPEC §12.5 #2; M2_PLAN §3.7 C6; stream F): The Ossuary on the iPhone-landscape touch context
 * with `?devSave=1&dungeonSeed=120` (real persistence under `hc.dev.`, a fixed expedition seed). The `ossuary` flag is
 * 'preview': the pass opts in through localStorage `hc.preview` (as the spoils pass did for `courtyard` in Inc 1).
 *
 * Seed 120, Descent I, floor 1 (the pass checks it from the session's layout first; a change of GEN_VERSION / the
 * recipe / the templates moves it — the pass then fails that check, never silently): the entry (room 0, one door) → room 1,
 * a sealed combat room (3 Hollow Hounds; the expedition's first sealed encounter, so it holds the opening urn, R13) →
 * room 12, a treasure room without an encounter that hosts the HIDDEN trapdoor into the reliquary (room 13).
 *
 * Everything below is driven through the real game with real touch input (CDP multi-touch: the joystick, the attack
 * button) and the real director; the pass writes `dungeon.exit` only for the stairs (the one scaffolded exit, below):
 *   title: Settings → Loot → walk-over pickup off (so the clear's gather, not a footstep, takes the drops) → Chapel →
 *   Descend into Descent I → the entry chamber → WALK through its door gap (the director sets the door
 *   exit; the fade reaches black, the chamber is swapped inside the black, transition-tagged frames) → chamber 1: the
 *   doors SEAL, the fight (the smoke fight bot), the doors OPEN, the gather cascade → walk through the door into room 12
 *   (the frame loop is held at the black for the fade screenshot) → hold attack beside the hidden trapdoor: the
 *   Sundering Slam (Grave Cleave step 3, a 'slam' strike) reveals it → step onto it: the reliquary → walk onto the
 *   ladder: back in room 12 → the stairs (SCAFFOLDING, below) → the stairs summary → floor 2's entry → walk through a
 *   door → a state no safe point writes (the hero's life set to a marker) → reload with NO explicit flush → the newest
 *   `hc.dev.run.<id>` slot holds the marker (only the shell's pagehide / hidden flush can have written it) → Continue →
 *   the same chamber with the marked life within 2 s → a forced WebGL context loss in that chamber.
 *
 * Remaining test scaffolding, each named where it is used:
 *  - The stairs exit is set on `world.director.dungeon.exit` (the value the director sets on the 2 × 2, R8). Walking to
 *    the stairs means clearing the floor's 7-room main path with the touch bot at a few frames per second under
 *    software WebGL — minutes per floor and a coin-flip of a level-1 hero's death — so the stairs walk stays out of the
 *    smoke; the director's stairs trigger is covered headless (tests/dungeon-director.test.ts, dungeon.sim).
 *  - The fight tops the hero's life up below half (as the spoils pass does): this pass tests the expedition flow, not
 *    survival at ~5 fps.
 *  - The life marker before the reload (Q7): a value no safe point stores, so only the lifecycle flush can save it.
 *    (Mutation-checked: with Game.onHidden's session.onHidden() and flushNow('hidden') removed, the slot keeps the
 *    door checkpoint's life 1 and the check fails.)
 *  - The frame loop is held at the black of one fade for its screenshot (rAF callbacks queued, then replayed).
 *  - In-page probes only read: the exit writes (`watchExits`), the hero's slam strikes, the swap opacity, the trace.
 *  - A title / Settings tap is repeated (≤ 3 times) when its screen does not open: a touch on a freshly loaded title is
 *    sometimes lost under software WebGL (about 1 run in 4; the details print the taps taken).
 *  - A walk that has not moved 0.25 u in 2.5 s lifts the joystick finger and plants it again before a side-step. A walk
 *    stood dead for 45 s once in 11 isolated runs (input on, no joystick track, the hero still); a window 'blur' mid-walk
 *    reproduces exactly that: the input layer releases every control on a focus loss and ignores the moves of a finger
 *    it no longer tracks. A player re-touches the stick; so does the pass. The door checks print `replants`.
 *  - A step the pass cannot reach (no door, no fade, no trapdoor) still prints its checks, as FAILs: N/N never shrinks.
 */
import { fight, TouchDevice } from './bot.mjs';
import { layoutRects } from './probe.mjs';
import { TouchScreen } from './touch.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The expedition seed and its floor-1 rooms (see the header). */
const SEED = 120;
const ROUTE = { entry: 0, chamber1: 1, host: 12, secret: 13 };

/** In-page: the expedition's state (Game.expeditionDiag) plus the fade overlay's computed opacity and the mode. */
function diag() {
  const g = window.__hc.game;
  const el = document.querySelector('#fade .hc-fade');
  const d = g.expeditionDiag();
  return { mode: g.mode, fadeOpacity: el ? Number(getComputedStyle(el).opacity) : -1, ...(d ? { exp: d } : { exp: null }) };
}

/** In-page: the floor's route facts (rooms, roles, sealing, the secret) from the session's layout. */
function routeFacts() {
  const l = window.__hc.game.expedition.layout;
  const R = (id) => l.rooms.find((r) => r.id === id);
  return {
    entry: l.entry, mainPath: l.mainPath, secret: { roomId: l.secret.roomId, hostId: l.secret.hostId },
    rooms: l.rooms.map((r) => ({ id: r.id, role: r.role, enc: !!r.encounter, doors: r.doors.map((d) => d.to) })),
    host: R(l.secret.hostId) ? R(l.secret.hostId).role : null,
  };
}

/** In-page: the interactables of the current world (the renderer's source: B's views) and the HUD. */
function views() {
  const g = window.__hc.game, w = window.__hc.world;
  if (!w || !w.director.dungeon) return null;
  const hud = w.director.dungeon;
  const p = w.player();
  return {
    roomId: hud.roomId, sealed: hud.sealed, cleared: hud.roomsCleared, phase: w.director.phase, time: w.time,
    hero: p ? { x: p.pos.x, y: p.pos.y, hp: p.health.hp, max: p.health.max, alive: p.alive } : null,
    views: g.renderer.interactableSource(w).map((v) => ({ id: v.id, kind: v.kind, state: v.state, roomId: v.roomId, to: v.to ?? null, edge: v.edge ?? null, x: v.pos.x, y: v.pos.y })),
    // Door tiles shut by the seal (map.solid; staticSolid keeps them floor).
    doorSolid: g.renderer.interactableSource(w).filter((v) => v.kind === 'door').map((v) => w.map.solid[Math.floor(v.pos.y) * w.map.width + Math.floor(v.pos.x)]),
  };
}

/**
 * In-page probe (no game code changed): record every write of `dungeon.exit` on the current world's HUD with the
 * hero's position (so the pass can tell the DIRECTOR set a door exit when the hero walked through the gap).
 */
function watchExits() {
  const w = window.__hc.world;
  const hud = w.director.dungeon;
  window.__smokeExits = window.__smokeExits || [];
  if (hud.__smokeWatched) return true;
  let v = hud.exit;
  Object.defineProperty(hud, 'exit', {
    configurable: true, enumerable: true,
    get() { return v; },
    set(x) {
      if (x) { const p = w.player(); window.__smokeExits.push({ ...x, room: hud.roomId, hero: p ? { x: p.pos.x, y: p.pos.y } : null, t: w.time }); }
      v = x;
    },
  });
  hud.__smokeWatched = true;
  return true;
}

/**
 * In-page: one navigation step toward (x, y) on the current chamber map — a tile BFS (8-way, no corner cutting) and the
 * farthest path tile in a clear line for the hero's body — returned as a SCREEN direction for the joystick (the bot's
 * convention). `push` (a door's outside point): once within 0.9 u of (x, y), steer at it instead.
 */
function navStep(a) {
  const g = window.__hc.game, w = window.__hc.world;
  const p = w && w.player();
  if (!p) return { gone: true };
  const m = w.map, W = m.width, H = m.height;
  const walk = (tx, ty) => tx >= 0 && ty >= 0 && tx < W && ty < H && m.solid[ty * W + tx] === 0;
  const R = 0.42;
  const clearAt = (x, y) => {
    for (let ty = Math.floor(y - R); ty <= Math.floor(y + R); ty++) {
      for (let tx = Math.floor(x - R); tx <= Math.floor(x + R); tx++) {
        if (walk(tx, ty)) continue;
        const cx = Math.max(tx, Math.min(x, tx + 1)), cy = Math.max(ty, Math.min(y, ty + 1));
        if ((cx - x) * (cx - x) + (cy - y) * (cy - y) < R * R) return false;
      }
    }
    return true;
  };
  const los = (ax, ay, bx, by) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.2));
    for (let i = 1; i <= n; i++) { const t = i / n; if (!clearAt(ax + (bx - ax) * t, ay + (by - ay) * t)) return false; }
    return true;
  };
  const hp = p.pos;
  const dist = Math.hypot(a.x - hp.x, a.y - hp.y);
  let way = null;
  if (a.push && dist < 0.9) way = a.push;
  else if (los(hp.x, hp.y, a.x, a.y)) way = { x: a.x, y: a.y };
  else {
    const sx = Math.floor(hp.x), sy = Math.floor(hp.y);
    let gx = Math.floor(a.x), gy = Math.floor(a.y);
    if (!walk(gx, gy)) {
      let best = null;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (walk(gx + dx, gy + dy) && !best) best = [gx + dx, gy + dy];
      if (best) [gx, gy] = best;
    }
    const prev = new Int32Array(W * H).fill(-1);
    const start = sy * W + sx, goal = gy * W + gx;
    prev[start] = start;
    const q = [start];
    for (let qi = 0; qi < q.length && prev[goal] < 0; qi++) {
      const c = q[qi], cx = c % W, cy = (c - cx) / W;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (!walk(nx, ny) || prev[ny * W + nx] >= 0) continue;
        if (dx && dy && (!walk(cx + dx, cy) || !walk(cx, cy + dy))) continue;
        prev[ny * W + nx] = c;
        q.push(ny * W + nx);
      }
    }
    if (prev[goal] < 0) return { stuck: true, x: hp.x, y: hp.y, dist };
    const path = [];
    for (let c = goal; c !== start; c = prev[c]) path.push(c);
    path.reverse();
    way = { x: (path[0] % W) + 0.5, y: Math.floor(path[0] / W) + 0.5 };
    for (let i = Math.min(path.length - 1, 10); i >= 0; i--) {
      const t = { x: (path[i] % W) + 0.5, y: Math.floor(path[i] / W) + 0.5 };
      if (los(hp.x, hp.y, t.x, t.y)) { way = t; break; }
    }
  }
  const a0 = g.renderer.worldToScreen(hp), b0 = g.renderer.worldToScreen(way);
  const dx = b0.x - a0.x, dy = b0.y - a0.y, l = Math.hypot(dx, dy);
  return { dir: l > 1e-6 ? { x: dx / l, y: dy / l } : null, dist, x: hp.x, y: hp.y, room: w.director.dungeon ? w.director.dungeon.roomId : -1 };
}

/**
 * In-page: sample the fade overlay and the session on every rAF (its own loop, on the page's original rAF) into
 * `window.__smokeTrace` until `stopTrace()`.
 */
function startTrace() {
  const orig = window.__smokeRaf0 || (window.__smokeRaf0 = window.requestAnimationFrame.bind(window));
  window.__smokeTrace = [];
  window.__smokeTraceOn = true;
  const loop = () => {
    if (!window.__smokeTraceOn) return;
    const g = window.__hc.game, d = g.expeditionDiag(), el = document.querySelector('#fade .hc-fade');
    window.__smokeTrace.push({ op: el ? Number(getComputedStyle(el).opacity) : -1, tr: d ? d.transitions : -1, st: d ? d.state : '', sus: d ? d.suspended : null, black: d ? d.fadeBlack : false, room: d ? d.roomId : -1 });
    orig(loop);
  };
  orig(loop);
  return true;
}
function stopTrace() { window.__smokeTraceOn = false; return window.__smokeTrace || []; }

/**
 * In-page: arm a hold of the frame loop on the first frame the session fades out with the overlay black (test
 * scaffolding for the fade screenshot: rAF callbacks are queued, so no frame passes unobserved; `releaseHold()`
 * replays them). Runs on the page's original rAF.
 */
function armFadeHold() {
  const orig = window.__smokeRaf0 || (window.__smokeRaf0 = window.requestAnimationFrame.bind(window));
  window.__smokeHeld = false;
  window.__smokeHoldArmed = true;
  const loop = () => {
    if (!window.__smokeHoldArmed) return;
    const d = window.__hc.game.expeditionDiag();
    if (d && d.state === 'fadeOut' && d.fadeBlack) {
      const q = [];
      window.__smokeRafQueue = q;
      window.requestAnimationFrame = (cb) => { q.push(cb); return 0; };
      window.__smokeHeld = true;
      window.__smokeHoldArmed = false;
      return;
    }
    orig(loop);
  };
  orig(loop);
  return true;
}
function releaseHold() {
  if (!window.__smokeHeld) return false;
  window.requestAnimationFrame = window.__smokeRaf0;
  for (const cb of window.__smokeRafQueue.splice(0)) window.requestAnimationFrame(cb);
  window.__smokeHeld = false;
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

/** In-page: the newest `hc.dev.run.<id>` slot (the RunDoc the next Continue reads): its seq, room and carried life. */
function storedRun() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k.startsWith('hc.dev.run.') || !(k.endsWith('.a') || k.endsWith('.b'))) continue;
    const v = localStorage.getItem(k);
    const at = v.indexOf('{');
    if (at < 0) continue;
    try { out.push({ key: k, seq: Number(v.split('|')[1]), doc: JSON.parse(v.slice(at)) }); } catch { /* a torn slot is not the newest */ }
  }
  out.sort((x, y) => y.seq - x.seq);
  const d = out[0] ? out[0].doc : null;
  return d ? { key: out[0].key, seq: out[0].seq, floor: d.floor, room: d.current.roomId, lifeFrac: d.carry ? d.carry.lifeFrac : null } : null;
}

export async function ossuaryPass(browser, baseUrl, errors, h) {
  const { check, shot, withQuery, MOBILE, collectErrors, openTitle, waitMode } = h;
  const ctx = await browser.newContext(MOBILE);
  await ctx.addInitScript(() => {
    try { localStorage.setItem('hc.preview', JSON.stringify(['ossuary', 'forge'])); } catch { /* private mode */ }
  });
  const page = await ctx.newPage();
  collectErrors(page, 'ossuary', errors);
  const url = withQuery(baseUrl, `devSave=1&dungeonSeed=${SEED}`);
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
  const state = () => page.evaluate(diag);
  const waitExp = (pred, arg, timeout = 15000) => page.waitForFunction(pred, arg, { timeout }).then(() => true, () => false);
  const waitPlayAfter = (n, timeout = 15000) => waitExp((k) => { const d = window.__hc.game.expeditionDiag(); return d && d.transitions > k && d.state === 'play'; }, n, timeout);

  await openTitle(page, url);
  await page.evaluate(installSwapProbe);

  /**
   * Tap `sel` until `effect` (an in-page predicate) holds, up to three taps: a touch can be lost while a freshly loaded
   * title is still settling under software WebGL (seen in about 1 run in 4). Returns the taps it took (0 = never).
   */
  const tapUntil = async (sel, effect, timeout = 4000) => {
    for (let i = 1; i <= 3; i++) {
      if (await tapSel(sel, 2500) && await waitExp(effect, undefined, timeout)) return i;
    }
    return 0;
  };
  const openScreens = () => page.evaluate(() => ({ mode: window.__hc.game.mode, open: [...document.querySelectorAll('.hc-screen.is-open')].map((e) => e.className) }));

  // ── 1. Title: Settings → Loot → walk-over pickup off (every pickup below is then the clear's gather) ──
  const lootTab = page.getByRole('tab', { name: 'Loot' });
  for (let i = 0; i < 3 && !(await lootTab.isVisible()); i++) {
    await page.getByRole('button', { name: 'Settings' }).first().tap();
    await lootTab.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  }
  await lootTab.tap();
  const walkOver = page.getByRole('switch', { name: 'Walk-over pickup' });
  if ((await walkOver.getAttribute('aria-checked')) !== 'false') await walkOver.tap();
  check('ossuary: Settings → Loot: walk-over pickup off, gather on clear on',
    (await walkOver.getAttribute('aria-checked')) === 'false' && (await page.getByRole('switch', { name: 'Gather on clear' }).getAttribute('aria-checked')) === 'true');
  await page.locator('.is-open .hc-back').first().tap();
  await waitExp(() => window.__hc.game.mode === 'title' && !!document.querySelector('.hc-screen--title.is-open'), undefined, 5000);

  // ── 2. Title → Chapel → Descend ──
  const chapelTaps = await tapUntil('.hc-title__descend', () => !!document.querySelector('.hc-screen--chapel.is-open'));
  check('ossuary: the title Descend card opens the Chapel', chapelTaps > 0, { taps: chapelTaps, screens: await openScreens() });
  await shot(page, 'ossuary-00-chapel');
  await tapSel('.hc-descent[data-descent="1"]', 1500);
  const descendStart = await tapUntil('.hc-chapel__descend', () => window.__hc.game.mode === 'playing' || !!window.__hc.game.expedition, 6000);
  check('ossuary: the Chapel Descend button starts the expedition', descendStart > 0, { taps: descendStart });
  await waitMode(page, 'playing', 20000);
  await waitExp(() => { const d = window.__hc.game.expeditionDiag(); return d && d.state === 'play'; });
  let s = await state();
  check('ossuary: Descend starts an expedition in the floor-1 entry chamber', s.exp && s.exp.floor === 1 && s.exp.role === 'entry' && s.exp.presentation === 'chamber', s.exp);
  check('ossuary: the run recorder is an expedition (report v3)', await page.evaluate(() => window.__hc.game.runTelemetry && window.__hc.game.runTelemetry.meta.kind === 'expedition'));
  const facts = await page.evaluate(routeFacts);
  const room = (id) => facts.rooms.find((r) => r.id === id);
  const routeOk = facts.entry === ROUTE.entry && facts.mainPath[1] === ROUTE.chamber1 && room(ROUTE.chamber1)?.role === 'combat' && room(ROUTE.chamber1)?.enc
    && facts.secret.hostId === ROUTE.host && facts.secret.roomId === ROUTE.secret && room(ROUTE.chamber1)?.doors.includes(ROUTE.host) && room(ROUTE.host)?.enc === false;
  check(`ossuary: ?dungeonSeed=${SEED} gives the floor this pass walks (entry → sealed combat room 1 → room 12 hosting the hidden trapdoor)`, routeOk,
    { entry: facts.entry, main1: facts.mainPath[1], secret: facts.secret, chamber1: room(ROUTE.chamber1), host: room(ROUTE.host) });
  await sleep(600);
  await shot(page, 'ossuary-01-entry');

  const touch = await TouchScreen.attach(page);
  const rects = await page.evaluate(layoutRects);
  const device = new TouchDevice(touch, rects);
  const keepAlive = async () => page.evaluate(() => {
    const p = window.__hc.world && window.__hc.world.player();
    if (p && p.alive && p.health && p.health.hp < p.health.max * 0.5) p.health.hp = p.health.max;
  });

  /**
   * Walk the hero with the joystick toward (x, y) (navStep) until `done(step)` or `timeoutMs`; the joystick is released
   * at the end. A hero that has not moved 0.25 u in 2.5 s side-steps for a moment (a prop corner, a body).
   */
  const walkTo = async (target, done, timeoutMs = 30000, { pulseWithin = 0 } = {}) => {
    const t0 = Date.now();
    let mark = null;
    let st = null;
    let replants = 0;
    while (Date.now() - t0 < timeoutMs) {
      st = await page.evaluate(navStep, target);
      if (await done(st)) break;
      if (!st || st.gone || st.stuck || !st.dir) { await device.setMove(null); await sleep(80); continue; }
      if (st.dist < pulseWithin) {
        // Close in with short joystick pulses: at a few frames per second a held stick overshoots a small target.
        await device.setMove(st.dir);
        await touch.flush();
        await sleep(90);
        await device.setMove(null);
        await touch.flush();
        await sleep(250);
        continue;
      }
      if (!mark || Math.hypot(st.x - mark.x, st.y - mark.y) > 0.25) mark = { x: st.x, y: st.y, at: Date.now() };
      else if (Date.now() - mark.at > 2500) {
        // Lift the joystick finger and plant it again: the input layer releases every control on a focus loss
        // (window blur → InputManager.releaseEverything) and ignores the moves of a finger it no longer tracks, so a
        // finger held through one stays dead for the rest of the walk (the header's 45 s stall). The side-step below
        // then starts with a fresh touch-down, as a player would re-touch the stick.
        await device.setMove(null);
        await touch.flush();
        await sleep(120);
        replants++;
        await device.setMove({ x: -st.dir.y, y: st.dir.x });
        await sleep(350);
        mark = null;
        continue;
      }
      await device.setMove(st.dir);
      await sleep(60);
    }
    await device.setMove(null);
    await touch.flush();
    return st ? { ...st, replants } : st;
  };

  /** A door view of the hero's room leading to `to`, with its outside point (0.9 u past the door tiles' centre). */
  const doorTo = async (to) => {
    const v = await page.evaluate(views);
    const d = v && v.views.find((x) => x.kind === 'door' && x.roomId === v.roomId && x.to === to);
    if (!d) return null;
    const out = { n: { x: 0, y: -1 }, s: { x: 0, y: 1 }, w: { x: -1, y: 0 }, e: { x: 1, y: 0 } }[d.edge];
    return { ...d, push: { x: d.x + out.x * 0.9, y: d.y + out.y * 0.9 } };
  };

  /** Walk through the door gap into room `to`; the director sets the exit. Returns what the fade and the swap did. */
  const walkDoor = async (to, { hold = false } = {}) => {
    const door = await doorTo(to);
    if (!door) return null;
    const before = await state();
    const t0 = before.exp.transitions;
    const swaps0 = await page.evaluate(() => window.__smokeSwaps.length);
    await page.evaluate(watchExits);
    const exits0 = await page.evaluate(() => window.__smokeExits.length);
    if (hold) await page.evaluate(armFadeHold);
    else await page.evaluate(startTrace);
    const last = await walkTo({ x: door.x, y: door.y, push: door.push }, async () => {
      const d = await page.evaluate(() => ({ e: window.__hc.game.expeditionDiag(), held: !!window.__smokeHeld }));
      return d.held || (d.e && (d.e.transitions > t0 || d.e.state !== 'play'));
    }, 45000);
    // Disarm a hold that never fired (else it would freeze the next fade-out).
    if (hold) await page.evaluate(() => { window.__smokeHoldArmed = false; });
    const exit = await page.evaluate((n) => window.__smokeExits[n] ?? null, exits0);
    if (hold) return { door, before, exit, last, held: await page.evaluate(() => !!window.__smokeHeld) };
    await waitPlayAfter(t0);
    const samples = await page.evaluate(stopTrace);
    const swapAt = samples.findIndex((x) => x.tr > t0);
    const beforeSwap = swapAt < 0 ? samples : samples.slice(0, swapAt);
    const after = await state();
    const swap = await page.evaluate((n) => window.__smokeSwaps[n] ?? null, swaps0);
    return { door, before, exit, last, after, samples, swapAt, beforeSwap, swap };
  };

  /** The director set the door exit while the hero walked through the gap (`watchExits`), not the pass. */
  const exitByWalking = (r, label) => check(`ossuary: walking the hero through a door gap sets the exit (${label})`,
    !!r && !!r.exit && r.exit.kind === 'door' && r.exit.doorId === r.door.id && r.exit.to === r.door.to && !!r.exit.hero
      && Math.hypot(r.exit.hero.x - r.door.x, r.exit.hero.y - r.door.y) < 1.6,
    r ? { exit: r.exit, door: { id: r.door.id, to: r.door.to, x: r.door.x, y: r.door.y }, replants: r.last ? r.last.replants : null, ...(r.exit ? {} : { lastStep: r.last }) } : 'no door');

  /** Checks of a step the pass could not reach still count, as failures (the N/N total never shrinks). */
  const unreached = (labels, why) => { for (const l of labels) check(l, false, `not reached: ${why}`); };

  // ── 2. The entry's door: walk the gap → fade out → swap at black → fade in ──
  const D1_CHECKS = ['ossuary: a door suspends the sim and fades out first', 'ossuary: the chamber is swapped (baked) inside the black: the overlay is opaque at the swap',
    "ossuary: the next chamber is the door's room, played after the fade-in", 'ossuary: the swap frame and the frame after it are transition-tagged (report v3 bucket)'];
  const d1 = await walkDoor(ROUTE.chamber1);
  exitByWalking(d1, 'entry → chamber 1');
  if (d1) {
    check(D1_CHECKS[0], d1.beforeSwap.some((x) => x.sus === 'transition') && d1.beforeSwap.some((x) => x.black),
      { first: d1.samples[0], n: d1.samples.length });
    check(D1_CHECKS[1], d1.swap && d1.swap.op >= 0.9, d1.swap);
    check(D1_CHECKS[2], d1.after.exp && d1.after.exp.roomId === d1.door.to && d1.after.exp.state === 'play' && d1.after.exp.suspended === null,
      { room: d1.after.exp && d1.after.exp.roomId, want: d1.door.to, swapMs: d1.after.exp && d1.after.exp.lastSwapMs });
    const tr = await page.evaluate(() => window.__hc.game.runTelemetry.report().transitions);
    check(D1_CHECKS[3], tr && tr.count >= 2, tr);
  } else unreached(D1_CHECKS, 'no door from the entry to chamber 1');

  // ── 3. Chamber 1: the doors seal, the fight, the doors open, the gather cascade (B's director, A's loot) ──
  const sealed = await waitExp(() => { const w = window.__hc.world; return !!w && w.director.dungeon.sealed; }, undefined, 8000);
  let v = await page.evaluate(views);
  const doors1 = v ? v.views.filter((x) => x.kind === 'door') : [];
  check('ossuary: chamber 1 seals its doors once the hero is inside (HUD sealed, doors locked, door tiles solid)',
    sealed && doors1.length > 0 && doors1.every((x) => x.state === 'locked') && v.doorSolid.every((x) => x === 1), { sealed, doors: doors1.map((x) => x.state), solid: v && v.doorSolid });
  await sleep(500);
  await shot(page, 'ossuary-02-chamber-1-sealed');
  const cleared0 = v ? v.cleared : 0;
  let fought = false;
  const r1 = await fight(page, device, {
    seconds: 120, tickMs: 60, holdWhenIdle: true,
    until: (x) => { if (x.phase === 'fighting') fought = true; return fought && x.phase !== 'fighting'; },
    onTick: keepAlive,
  });
  v = await page.evaluate(views);
  check('ossuary: the fight in chamber 1 is won (real touch combat; the room clears)', fought && v && v.cleared > cleared0 && !v.sealed,
    { fought, cleared: v && v.cleared, was: cleared0, phase: v && v.phase, kills: r1.last.player ? r1.last.player.stats.kills : null, gameSec: Math.round((r1.last.time - r1.startTime) * 10) / 10 });
  const doorsOpen = v ? v.views.filter((x) => x.kind === 'door') : [];
  check('ossuary: the clear opens the doors (doors open, door tiles floor again)', doorsOpen.length > 0 && doorsOpen.every((x) => x.state === 'open') && v.doorSolid.every((x) => x === 0),
    { doors: doorsOpen.map((x) => x.state), solid: v && v.doorSolid });
  const urn = v ? v.views.find((x) => x.kind === 'urn') : null;
  const gathered = await waitExp(() => { const d = window.__hc.game.lootDiag(); return !!d && d.stats.pickups.gather > 0; }, undefined, 8000);
  const loot = await page.evaluate(() => { const d = window.__hc.game.lootDiag(); return d ? { gather: d.stats.pickups.gather, ground: d.ground.length, urn: d.stats.bySource.urn || null } : null; });
  check('ossuary: the gather cascade: the clear (and the opening urn it breaks, R13) gathers the drops to the hero',
    gathered && !!loot && !!loot.urn && loot.urn.sources >= 1, { loot, urnView: urn && urn.state });
  await shot(page, 'ossuary-03-chamber-1-cleared');

  // ── 4. Into room 12 through its door; the frame loop is held at the black for the fade screenshot ──
  const d2 = await walkDoor(ROUTE.host, { hold: true });
  exitByWalking(d2, 'chamber 1 → room 12');
  check('ossuary: the session fades out before the swap (frame loop held for the screenshot)', !!d2 && d2.held);
  if (d2 && d2.held) {
    await sleep(400);   // the CSS opacity transition completes while the frame loop is held
    const shotBuf = await shot(page, 'ossuary-04-fade-black');
    await page.evaluate(releaseHold);
    const dark = h.darkFraction ? h.darkFraction(h.decodePng(shotBuf)) : 1;
    check('ossuary: the fade screenshot is dark (the overlay covers the chamber)', dark > 0.5, { darkFraction: Math.round(dark * 100) / 100 });
  } else unreached(['ossuary: the fade screenshot is dark (the overlay covers the chamber)'], 'the walk into room 12 never faded out');
  await waitPlayAfter(d2 ? d2.before.exp.transitions : 0);
  s = await state();
  check('ossuary: room 12 (the treasure room hosting the trapdoor) is reached', s.exp && s.exp.roomId === ROUTE.host, s.exp);

  // ── 5. The hidden trapdoor: a slam beside it reveals it; stepping on it → the reliquary; the ladder → back ──
  v = await page.evaluate(views);
  let trap = v ? v.views.find((x) => x.kind === 'trapdoor') : null;
  check('ossuary: the trapdoor starts hidden (no ?revealSecret)', !!trap && trap.state === 'hidden', trap);
  const TRAP_CHECKS = ['ossuary: a slam beside the hidden trapdoor reveals it (held attack → Sundering Slam)', 'ossuary: stepping onto the revealed trapdoor drops into the reliquary',
    'ossuary: walking onto the ladder climbs back to the host room'];
  if (trap) {
    // Keep the host world's trapdoor view (B updates it in place) and record the hero's slam strikes (in-page probe).
    await page.evaluate(() => {
      const w = window.__hc.world;
      window.__smokeTrap = window.__hc.game.renderer.interactableSource(w).find((x) => x.kind === 'trapdoor');
      window.__smokeSlams = [];
      w.events.on('strikeResolved', (ev) => {
        if (!ev.tags.includes('slam') || ev.source !== w.player()) return;
        const t = window.__smokeTrap;
        window.__smokeSlams.push({ d: Math.round(Math.hypot(ev.pos.x - t.pos.x, ev.pos.y - t.pos.y) * 100) / 100 });
      });
    });
    // Stop 2 u short of it, facing it (the slam lands 1.2 u ahead; the reveal needs it within 1.6 u).
    const approach = await walkTo({ x: trap.x, y: trap.y }, async (st) => !!st && st.dist <= 2.0, 30000, { pulseWithin: 3.5 });
    let t = (await state()).exp.transitions;
    // Hold the attack button: Grave Cleave's third step, the Sundering Slam, is a 'slam' strike (SPEC §6.9).
    await device.setAttack(true);
    const revealed = await waitExp(() => window.__smokeTrap.state !== 'hidden', undefined, 12000);
    await device.setAttack(false);
    await touch.flush();
    const slams = await page.evaluate(() => window.__smokeSlams);
    // A slam that lands on the spot reveals it AND may stand the hero on it: the trapdoor is then taken at once.
    check(TRAP_CHECKS[0], revealed && slams.some((x) => x.d <= 1.6),
      { trap: await page.evaluate(() => window.__smokeTrap.state), slams, approach: approach && Math.round(approach.dist * 100) / 100 });
    await sleep(500);
    await shot(page, 'ossuary-05-trapdoor-revealed');
    if ((await state()).exp.transitions === t) {
      await walkTo({ x: trap.x, y: trap.y }, async () => { const d = await page.evaluate(() => window.__hc.game.expeditionDiag()); return d.transitions > t || d.state !== 'play'; }, 20000, { pulseWithin: 2 });
    }
    await waitPlayAfter(t);
    s = await state();
    check(TRAP_CHECKS[1], s.exp.roomId === ROUTE.secret && s.exp.role === 'secret', s.exp);
    await sleep(400);
    await shot(page, 'ossuary-06-reliquary');
    v = await page.evaluate(views);
    const ladder = v ? v.views.find((x) => x.kind === 'ladder') : null;
    t = s.exp.transitions;
    if (ladder) await walkTo({ x: ladder.x, y: ladder.y }, async () => { const d = await page.evaluate(() => window.__hc.game.expeditionDiag()); return d.transitions > t || d.state !== 'play'; }, 20000, { pulseWithin: 2 });
    await waitPlayAfter(t);
    s = await state();
    check(TRAP_CHECKS[2], !!ladder && s.exp.roomId === ROUTE.host, { ladder: !!ladder, exp: s.exp });
  } else unreached(TRAP_CHECKS, 'no trapdoor in the room reached');

  // ── 6. The stairs → floor 2 (SCAFFOLDING: the stairs exit is set as the director sets it, see the header) ──
  await page.evaluate(() => { window.__hc.world.director.dungeon.exit = { kind: 'stairs' }; });
  const atStairs = await waitExp(() => window.__hc.game.expeditionDiag().state === 'stairs', undefined, 5000);
  s = await state();
  // The label says the exit is scaffolded, so the printed results never read as a walked stairs trigger.
  check('ossuary: the stairs (exit written by the pass: scaffolding, see the header) hold the sim (suspended) for the summary', atStairs && s.exp.suspended === 'stairs', s.exp);
  const stairsShown = await visible('.hc-screen--stairs', 3000);
  if (stairsShown) await shot(page, 'ossuary-07-stairs');
  // Descend; a Rare+ left on the floor asks "Leave it?" first (E's StairsScreen), answered Leave it.
  const descendTaps = stairsShown ? await tapUntil('.hc-stairs__descend', () => {
    const d = window.__hc.game.expeditionDiag();
    return (d && d.state !== 'stairs') || !!document.querySelector('.hc-leaveit__leave:not([hidden])');
  }) : 0;
  if (await visible('.hc-leaveit__leave', 500)) await tapUntil('.hc-leaveit__leave', () => window.__hc.game.expeditionDiag().state !== 'stairs');
  check('ossuary: the stairs summary screen descends (.hc-stairs__descend)', descendTaps > 0, { taps: descendTaps, screens: await openScreens() });
  const floor2 = await waitExp(() => { const d = window.__hc.game.expeditionDiag(); return d.floor === 2 && d.state === 'play'; });
  s = await state();
  check("ossuary: Descend at the stairs reaches floor 2's entry", floor2 && s.exp.role === 'entry', s.exp);

  // ── 7. Floor 2: walk a door, change what no safe point writes, reload with NO explicit flush → Continue ──
  const f2 = await page.evaluate(routeFacts);
  const d3 = await walkDoor(f2.mainPath[1]);
  exitByWalking(d3, 'floor 2 entry → its first room');
  const roomBefore = d3 && d3.after.exp ? d3.after.exp.roomId : -1;
  const savedBefore = await page.evaluate(storedRun);
  // A life no safe point stores (the door's checkpoint stored the life the hero walked in with).
  const marker = savedBefore && savedBefore.lifeFrac !== null && Math.abs(savedBefore.lifeFrac - 0.37) < 0.1 ? 0.81 : 0.37;
  const live = await page.evaluate((m) => {
    const p = window.__hc.world.player();
    p.health.hp = Math.max(1, p.health.max * m);
    return { frac: p.health.hp / p.health.max, phase: window.__hc.world.director.phase };
  }, marker);
  // No flushNow here: only the shell's own pagehide / visibilitychange path (Game.onHidden → session.onHidden →
  // settleLoot + flushNow) can write the marker before the page goes away.
  await page.reload();
  await page.waitForFunction(() => window.__hc && window.__hc.game.mode === 'title' && document.querySelector('.hc-screen--title.is-open'), null, { timeout: 30000 });
  const saved = await page.evaluate(storedRun);
  check('ossuary: the reload stored the live expedition through the pagehide flush (newest hc.dev.run slot holds the life marker)',
    // Regeneration (1 life/s) only raises it between the marker and the flush: the window is the resume check's (+0.05
    // covers a slow frame under load); a slot the flush never wrote holds the door's life, ≥ 0.1 from the marker.
    !!saved && saved.floor === 2 && saved.room === roomBefore && saved.lifeFrac !== null && saved.lifeFrac >= marker - 0.01 && saved.lifeFrac <= marker + 0.05,
    { saved, before: savedBefore, marker, live });
  // The boot veil covers the title until the game is ready (as openTitle waits for it).
  await page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 10000 }).catch(() => undefined);
  await sleep(700);
  await page.evaluate(installSwapProbe);
  // The title's one-tap Continue line (E: `.hc-title__continue`; the Chapel's is the same callback).
  const continueTaps = await tapUntil('.hc-title__continue', () => window.__hc.game.mode !== 'title' || !!window.__hc.game.expedition);
  check('ossuary: the title offers Continue after the reload and it starts the expedition', continueTaps > 0, { taps: continueTaps, screens: await openScreens() });
  const resumed = await waitExp(() => { const d = window.__hc.game.expeditionDiag(); return d && d.state === 'play' && d.resumeMs !== null; }, undefined, 10000);
  s = await state();
  const lifeNow = await page.evaluate(() => { const p = window.__hc.world && window.__hc.world.player(); return p ? p.health.hp / p.health.max : null; });
  check('ossuary: reload → Continue resumes the same chamber with the marked life', resumed && s.exp.roomId === roomBefore && s.exp.floor === 2 && lifeNow !== null && lifeNow >= marker - 0.01 && lifeNow <= marker + 0.05,
    { room: s.exp && s.exp.roomId, want: roomBefore, life: lifeNow, marker });
  check('ossuary: Continue → first gameplay frame within 2 s (headless)', resumed && s.exp.resumeMs <= 2000, { resumeMs: s.exp && s.exp.resumeMs });
  await shot(page, 'ossuary-08-resumed');

  // ── 8. A forced context loss inside a chamber ──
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
  check('ossuary: the restore re-bakes the same chamber (bake key unchanged)', !!key0 && key1 === key0, { key0, key1 });
  await shot(page, 'ossuary-09-context-restored');

  await ctx.close();
  return { pending: [] };
}
