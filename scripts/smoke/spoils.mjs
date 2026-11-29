/**
 * Smoke pass "spoils" (SPEC §12.5 #1; M2_PLAN §2.7; stream F): Courtyard Spoils on the iPhone-landscape touch
 * context with `?devSave=1&courtyardSeed=7&forceDrop=rare` (real persistence under `hc.dev.`, a fixed courtyard
 * plan, the first kill forced to a Rare). The `courtyard` flag is 'on' since the Inc 1 integration (it was
 * 'preview' before, and this pass opted in through localStorage `hc.preview`; no opt-in is needed now).
 *
 *   title (the spoils card and the lab card with its old selectors) → Settings → Loot: gather and walk-over off
 *   (every pickup below is a tap) → Courtyard Spoils: the bag control is shown (and Renderer / Hud know it) and
 *   clear of the ability arc at control scales 0.8 / 1.0 / 1.3 → the CDP multi-touch bot fights → the forced Rare
 *   drops: a beam (loot light) and a label are drawn → while sealed, a tap on loot inside the joystick zone does
 *   nothing → Settings → Loot "Hide Magics below 5" → encounter 1 cleared: the opening urn's Magic drops within
 *   60 s of play, hidden by the filter; Off shows it → between encounters a tap-through (a quick, still
 *   joystick-zone tap) and a label tap (outside the zone) pick items up → the urn Magic compares as an upgrade
 *   (▲, SPEC §1.3) → the bag badge counts the unseen Magic+ → the bag control opens the inventory with the newest
 *   unseen Magic+ preselected → Equip in ≤ 2 taps after the bag → the hero's stat sheet changed (mid-run loadout)
 *   → close resumes → report v3 counts the bag open and the taps → reload: the hero still wears the item.
 *
 * Test scaffolding (no game code is changed for it): the courtyard leaves 4 s of play between encounters and the
 * software-rendered page runs ~5 frames a second, so before each asserted tap the simulation is HELD with the
 * game's own hit-stop and the hero is moved next to the item (the staged pass's teleport technique) so the item
 * sits where the check needs it; the tap itself is a real CDP touch with explicit event timestamps 80 ms apart
 * (`TouchScreen.quickTap`: the gesture rules measure a finger's duration, not the page's acknowledgement delay),
 * and it is simulated when the hold is released.
 */
import { TouchDevice, fight } from './bot.mjs';
import { layoutRects } from './probe.mjs';
import { TouchScreen } from './touch.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Joystick zone share of the width (input/constants JOY_ZONE_FRACTION). */
const ZONE = 0.45;

/** In-page: the ground items with their screen points and label rects, the HUD state and the loot counters. */
function lootState() {
  const g = window.__hc.game;
  const w = window.__hc.world;
  const d = g.lootDiag();
  const hud = w ? w.director.dungeon : null;
  const p = w ? w.player() : null;
  return {
    mode: g.mode, time: w ? w.time : 0, phase: w ? w.director.phase : null,
    hero: p ? { x: p.pos.x, y: p.pos.y, alive: p.alive } : null,
    cleared: hud ? hud.roomsCleared : 0, sealed: hud ? hud.sealed : false,
    ground: d ? d.ground : [], pickups: d && d.stats ? { ...d.stats.pickups } : null, debugForced: d && d.stats ? d.stats.roll.debugForced : 0,
    lights: g.renderer.lootStats() ? g.renderer.lootStats().lights : 0,
    width: innerWidth, height: innerHeight,
  };
}

/** In-page: what the renderer's loot hit-test returns at a client point (the touch layer asks the same). */
function hitAt([x, y]) {
  return window.__hc.game.renderer.hitLoot(x, y);
}

/**
 * In-page test scaffolding (the staged pass's teleport technique): hold the simulation with the game's own
 * hit-stop, move the hero next to ground item `gid` — to the first walkable spot from which the item (`side`
 * 'zone') sits inside the joystick zone, or its label (`side` 'right') lies outside the zone with the hero ≤ 2 u
 * from it (sealed encounters allow taps only within 3 u) — snap the camera, and let a few frames render. The
 * simulation STAYS HELD: the asserted CDP tap that follows is buffered and simulated on release (`releaseHold`).
 * Resolves with the item's fresh diag row, or null.
 */
async function placeAt({ gid, side, zoneX }) {
  const g = window.__hc.game, w = window.__hc.world, p = w.player();
  const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
  const find = () => { const d = g.lootDiag(); return d ? d.ground.find((x) => x.gid === gid && x.state === 'ground' && !x.hidden) : null; };
  const it = find();
  if (!it || !p) return null;
  w.hitstop = Math.max(w.hitstop, 600);
  const W = innerWidth, H = innerHeight, m = w.map;
  const walkable = (x, y) => x > 1 && y > 1 && x < m.width - 1 && y < m.height - 1 && !m.solid[Math.floor(y) * m.width + Math.floor(x)];
  // 'right': the label is drawn ~18 pt above the item and up to ~75 pt either side of it.
  const ok = (q) => (side === 'zone' ? q.x > 50 && q.x < zoneX - 15 : q.x > zoneX + 30 && q.x < W - 290) && q.y > 90 && q.y < H - 80;
  const radii = side === 'zone' ? [2.5, 3.5, 4.5, 6, 7.5, 9, 11] : [0.9, 1.4, 1.9];
  for (const r of radii) {
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const x = it.x + Math.cos(a) * r, y = it.y + Math.sin(a) * r;
      if (!walkable(x, y)) continue;
      p.pos.x = x; p.pos.y = y; p.prevPos.x = x; p.prevPos.y = y;
      g.renderer.camera.snapFraming(x, y);
      const q = g.renderer.worldToScreen({ x: it.x, y: it.y });
      if (!ok(q)) continue;
      for (let i = 0; i < 4; i++) await raf();
      return find();
    }
  }
  return null;
}

/** Release the hold of placeAt: the buffered input is simulated from the next frame on. */
function releaseHold() {
  window.__hc.world.hitstop = 0;
}

export async function spoilsPass(browser, baseUrl, errors, h) {
  const { check, shot, withQuery, MOBILE, collectErrors, openTitle, waitMode } = h;
  console.log('\n== Courtyard Spoils (852 x 393, touch, 3x; ?devSave=1&courtyardSeed=7&forceDrop=rare) ==');
  const url = withQuery(baseUrl, 'noGovernor&devSave=1&courtyardSeed=7&forceDrop=rare');
  const ctx = await browser.newContext(MOBILE);
  const page = await ctx.newPage();
  collectErrors(page, 'spoils', errors);
  await openTitle(page, url);

  // ── Title: the spoils card, and the lab card with the M1 selectors.
  const title = await page.evaluate(() => ({
    spoils: !!document.querySelector('.hc-title__spoils:not([hidden])'),
    enter: !!document.querySelector('.hc-title__enter'),
    tiers: document.querySelectorAll('.hc-tier[data-tier]').length,
  }));
  check('spoils: the title shows Courtyard Spoils (flag on, no opt-in) and the lab card with its old selectors', title.spoils && title.enter && title.tiers === 3, title);
  await shot(page, 'spoils-01-title');

  // ── Settings → Loot: gather on clear and walk-over off, so every pickup below is a tap.
  const setLootSwitches = async (want) => {
    for (const [name, on] of Object.entries(want)) {
      const sw = page.getByRole('switch', { name });
      if ((await sw.getAttribute('aria-checked')) !== String(on)) await sw.tap();
    }
  };
  await page.getByRole('button', { name: 'Settings' }).first().tap();
  await page.getByRole('tab', { name: 'Loot' }).tap();
  await setLootSwitches({ 'Gather on clear': false, 'Walk-over pickup': false });
  const sw = await page.evaluate(() => [...document.querySelectorAll('.is-open [role=switch]')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => b.getAttribute('aria-checked')));
  check('spoils: Settings → Loot shows the gather and walk-over switches, both turned off', sw.length >= 2 && sw.every((v) => v === 'false'), sw);
  await page.locator('.is-open .hc-back').first().tap();

  // ── Courtyard Spoils.
  await page.tap('.hc-title__spoils');
  await waitMode(page, 'playing');
  await sleep(600);
  const run = await page.evaluate(() => {
    const g = window.__hc.game;
    const bag = document.querySelector('.hc-ctl--bag');
    return {
      courtyard: !!g.courtyard, mode: window.__hc.world.director.mode, room: g.ui.hud.roomText,
      bagShown: !!bag && !bag.classList.contains('is-hidden') && bag.getBoundingClientRect().width > 0,
      cameraKeepout: g.renderer.bagControlShown, hudKeepout: g.ui.hud.bagControlShown,
    };
  });
  check('spoils: the run is a courtyard session in a dungeon-mode world (room label "Ashen Courtyard")', run.courtyard && run.mode === 'dungeon' && /Ashen Courtyard/.test(run.room), run);
  check('spoils: the bag control is shown, and the camera and the HUD know it (setBagShown)', run.bagShown && run.cameraKeepout && run.hudKeepout, run);

  // ── The bag clears the ability arc and the attack cluster at control scales 0.8 / 1.0 / 1.3.
  const clear = await page.evaluate(() => {
    const g = window.__hc.game;
    const base = { ...g.ui.settings };
    const out = [];
    for (const s of [0.8, 1, 1.3]) {
      g.input.applySettings({ ...base, controlScale: s });
      const l = g.input.controlLayout;
      const gap = (c) => Math.hypot(c.x - l.bag.x, c.y - l.bag.y) - c.hit - l.bag.hit;
      const r = (el) => el.getBoundingClientRect();
      const bagR = r(document.querySelector('.hc-ctl--bag'));
      const domOverlap = [...document.querySelectorAll('.hc-ctl--ability, .hc-ctl--attack, .hc-ctl--dodge, .hc-ctl--potion, .hc-ctl--pause')]
        .some((el) => { const b = r(el); return bagR.left < b.right && b.left < bagR.right && bagR.top < b.bottom && b.top < bagR.bottom; });
      out.push({ scale: s, minGap: Math.round(Math.min(...[...l.abilities, l.attack, l.dodge, l.potion].map(gap))), domOverlap });
    }
    g.input.applySettings(base);
    return out;
  });
  check('spoils: the bag circle is clear of the ability arc and the cluster at control scales 0.8 / 1.0 / 1.3', clear.every((c) => c.minGap > 0 && !c.domOverlap), clear);

  const touch = await TouchScreen.attach(page);
  const rects = await page.evaluate(layoutRects);
  const device = new TouchDevice(touch, rects);
  let st = await page.evaluate(lootState);
  const W = st.width;
  const zoneX = W * ZONE;

  /** Hold the sim and bring item `gid` to the wanted side of the screen (placeAt); release with `release()`. */
  const placeItem = async (gid, side) => page.evaluate(placeAt, { gid, side, zoneX });
  const release = async () => { await page.evaluate(releaseHold); await sleep(700); };

  // ── Fight until the forced Rare drops (the first kill), then film its beam and label.
  let rare = null;
  await fight(page, device, {
    seconds: 45, tickMs: 60, until: () => !!rare,
    onTick: async () => { if (!rare) rare = (await page.evaluate(lootState)).ground.find((g) => g.rarity === 'rare' && g.landed && !g.hidden) ?? null; },
  });
  await device.releaseAll();
  st = await page.evaluate(lootState);
  // mode / phase / time / hero tell a failure under a loaded runner (6 fps) apart from a loot fault.
  check('spoils: ?forceDrop=rare: the first kill dropped a Rare', !!rare && st.debugForced === 1,
    { rare: rare && rare.gid, debugForced: st.debugForced, ground: st.ground.length, mode: st.mode, phase: st.phase, time: Math.round(st.time * 10) / 10, heroAlive: st.hero ? st.hero.alive : null });
  if (rare) {
    await sleep(300);
    st = await page.evaluate(lootState);
    const r = st.ground.find((g) => g.gid === rare.gid);
    check('spoils: the Rare is drawn with a beam (a loot light) and a label', !!r && r.label !== null && st.lights >= 1, { label: r && r.label, lights: st.lights });
    await shot(page, 'spoils-02-rare-beam');
  }

  // ── While sealed: a tap on loot inside the joystick zone does nothing (tap-through is off in encounters). The
  // sim is held, the hero placed so a visible item sits in the zone, the tap sent, then the sim released.
  let zoneChecked = false;
  const zoneTap = async () => {
    const s = await page.evaluate(lootState);
    if (!s.sealed || s.mode !== 'playing') return;
    await device.releaseAll();
    let it = null;
    for (const c of s.ground.filter((g) => g.state === 'ground' && !g.hidden && g.landed)) {
      it = await placeItem(c.gid, 'zone');
      if (it) break;
    }
    if (!it) { await release(); return; }
    const tapsBefore = s.pickups ? s.pickups.tap : 0;
    touch.quickTap(7, it.screen.x, it.screen.y);
    await touch.flush();
    await release();
    const after = await page.evaluate(lootState);
    const still = after.ground.find((g) => g.gid === it.gid);
    check('spoils: during an encounter a tap on loot inside the joystick zone does nothing', !!still && still.state === 'ground' && after.pickups.tap === tapsBefore,
      { gid: it.gid, state: still && still.state, sealed: after.sealed });
    zoneChecked = true;
  };

  await zoneTap();

  // ── The loot filter, part 1 (inside encounter 1): Settings → Loot "Hide Magics below 5" — the urn's Magic (item
  // level ≤ 4) must drop hidden: no beam, no label, not tappable.
  const pauseAndOpenLoot = async () => {
    const p = rects.pause;
    touch.tap(8, p.cx, p.cy);
    await touch.flush();
    await waitMode(page, 'paused');
    await page.getByRole('button', { name: 'Settings' }).first().tap();
    await page.getByRole('tab', { name: 'Loot' }).tap();
  };
  const stepMagic = async (label, n) => {
    const group = page.getByRole('group', { name: 'Hide Magics below' });
    for (let i = 0; i < n; i++) await group.getByRole('button', { name: label }).tap();
  };
  const backAndResume = async () => {
    await page.locator('.is-open .hc-back').first().tap();
    await page.getByRole('button', { name: 'Resume' }).tap();
    await waitMode(page, 'playing');
  };
  if ((await page.evaluate(lootState)).cleared === 0) {
    await pauseAndOpenLoot();
    await stepMagic('Increase', 5);
    await backAndResume();
  }

  // ── Clear encounter 1: the opening urn breaks into a Magic within 60 s of play (SPEC §1.3), dropped hidden.
  let magic = null;
  await fight(page, device, {
    seconds: 60, tickMs: 50, until: () => !!magic,
    onTick: async () => {
      if (magic) return;
      const s = await page.evaluate(lootState);
      if (s.cleared >= 1) magic = s.ground.find((g) => g.rarity === 'magic') ?? null;
      if (!magic) return;
      magic.at = s.time;
      // Hold the sim at once: the between-encounter window (4 s of play) is spent only on the taps themselves.
      await page.evaluate(() => { window.__hc.world.hitstop = 600; });
    },
  });
  await device.releaseAll();
  check('spoils: encounter 1 cleared and the opening urn dropped a Magic within 60 s of play', !!magic && magic.at <= 60, magic ? { gid: magic.gid, at: Math.round(magic.at * 10) / 10 } : null);
  check('spoils: Settings → Loot "Hide Magics below 5" dropped the Magic hidden (no beam, no label)', !!magic && magic.hidden && magic.label === null, magic ? { hidden: magic.hidden, label: magic.label } : null);
  // Part 2 (paused: no play time passes): Off shows it again.
  if (magic) {
    await pauseAndOpenLoot();
    await stepMagic('Decrease', 5);
    await backAndResume();
    const m = (await page.evaluate(lootState)).ground.find((g) => g.gid === magic.gid);
    check('spoils: setting the filter back to Off shows the Magic again', !!m && !m.hidden, m ? { hidden: m.hidden } : null);
  }

  // ── Between encounters (4 s of play each; slow motion trims the CDP overhead): a tap-through on the visible item
  // nearest to the joystick zone, then a label tap outside the zone on another (the urn Magic preferred). A window
  // that runs out is retried at the next clear (the bot fights the encounter in between).
  const need = (g, h) => {
    if (!g.screen) return Infinity;
    const x = g.screen.x, y = g.screen.y;
    return Math.max(0, x - (zoneX - 60)) + Math.max(0, 60 - x) + Math.max(0, 90 - y) + Math.max(0, y - (h - 70));
  };
  let throughOk = false, labelOk = false;
  let throughInfo = null, labelInfo = null;
  const visible = (s) => s.ground.filter((g) => g.state === 'ground' && !g.hidden && g.landed);
  const tryTapThrough = async () => {
    let s = await page.evaluate(lootState);
    if (s.sealed || s.mode !== 'playing') return;
    // Any item the camera can bring into the zone (the arena's camera bounds can keep an edge item out of it); the
    // urn Magic last, so it stays for the label tap when another item can take the tap-through.
    const cands = visible(s).sort((a, b) => (magic && a.gid === magic.gid ? 1 : 0) - (magic && b.gid === magic.gid ? 1 : 0));
    let pick = null, it = null;
    for (const c of cands) {
      it = await placeItem(c.gid, 'zone');
      if (it) { pick = c; break; }
    }
    if (!pick) { await release(); throughInfo = { candidates: cands.map((c) => c.gid), placed: false }; return; }
    const before = await page.evaluate(() => window.__hc.game.runTelemetry.report().m2.pickups.tapThrough);
    touch.quickTap(9, it.screen.x, it.screen.y);
    await touch.flush();
    await release();
    s = await page.evaluate(lootState);
    const after = await page.evaluate(() => window.__hc.game.runTelemetry.report().m2.pickups.tapThrough);
    const gone = !s.ground.some((g) => g.gid === pick.gid && g.state === 'ground');
    throughInfo = { gid: pick.gid, rarity: pick.rarity, at: it.screen, gone, tapThrough: after };
    throughOk = gone && after > before;
  };
  const tryLabelTap = async () => {
    let s = await page.evaluate(lootState);
    if (s.mode !== 'playing') return;
    const cands = visible(s);
    const pick = cands.find((g) => magic && g.gid === magic.gid) ?? cands[0];
    if (!pick) return;
    const it = await placeItem(pick.gid, 'right');
    if (!it || !it.screen) { await release(); labelInfo = { gid: pick.gid, placed: !!it }; return; }
    // The label rect (≥ 44 pt tall) when one is drawn, else the 56 pt circle around the item (SPEC §4.10).
    const cx = it.label ? it.label.x + it.label.w / 2 : it.screen.x;
    const cy = it.label ? it.label.y + it.label.h / 2 : it.screen.y;
    const hit = await page.evaluate(hitAt, [cx, cy]);
    const tapsBefore = s.pickups ? s.pickups.tap : 0;
    touch.quickTap(10, cx, cy);
    await touch.flush();
    await release();
    s = await page.evaluate(lootState);
    const gone = !s.ground.some((g) => g.gid === pick.gid && g.state === 'ground');
    labelInfo = { gid: pick.gid, rarity: pick.rarity, at: [Math.round(cx), Math.round(cy)], onLabel: !!it.label, hitTest: hit, gone, taps: s.pickups ? s.pickups.tap - tapsBefore : 0 };
    labelOk = gone && cx > zoneX && !!s.pickups && s.pickups.tap > tapsBefore;
  };
  const waitSealed = async () => { for (let i = 0; i < 80 && !(await page.evaluate(lootState)).sealed; i++) await sleep(100); };
  if (magic && zoneChecked) {
    // Encounter 1 gave the in-zone check: window 1 takes the tap-through (the Rare first) and the label tap.
    await tryTapThrough();
    await tryLabelTap();
  } else if (magic) {
    // No item could be brought into the zone during encounter 1 (the arena camera stops at the map bounds): the
    // label tap takes the Rare now, encounter 2 gives the in-zone check on the urn Magic (near the centre), the bot
    // fights encounter 2, and window 2 takes the tap-through on the Magic.
    const keep = magic.gid;
    const cands = visible(await page.evaluate(lootState)).filter((g) => g.gid !== keep);
    if (cands.length > 0) {
      const saved = magic;
      magic = cands[0];
      await tryLabelTap();
      magic = saved;
    }
    await waitSealed();
    await zoneTap();
    let cleared = 0;
    await fight(page, device, { seconds: 70, tickMs: 50, until: () => cleared >= 2, onTick: async () => { cleared = (await page.evaluate(lootState)).cleared; } });
    await device.releaseAll();
    if ((await page.evaluate(lootState)).mode === 'playing') {
      await page.evaluate(() => { window.__hc.world.hitstop = 600; });
      await tryTapThrough();
      if (!labelOk) await tryLabelTap();
    }
  }
  check('spoils: tap-through (a quick joystick-zone tap outside an encounter) picked an item up', throughOk, throughInfo);
  check('spoils: a label tap (or the item circle) outside the joystick zone picked an item up', labelOk, labelInfo);
  if (!zoneChecked) check('spoils: during an encounter a tap on loot inside the joystick zone does nothing', false, 'the fight never left a visible item in the zone');
  await shot(page, 'spoils-03-picked-up');
  const magicUid = magic ? magic.uid : null;
  const mark = await page.evaluate((uid) => {
    const v = window.__hc.game.profileService.view();
    const item = uid ? v.bag.find((x) => x && x.uid === uid) : null;
    const c = item ? v.compare(uid) : null;
    return {
      inBag: !!item, compare: item ? v.markers(uid)?.compare ?? null : null, base: item && item.baseId, slot: c && c.slot,
      strike: c && Math.round(c.strikeDelta * 1000) / 10, toughness: c && Math.round(c.toughnessDelta * 1000) / 10, verdict: c && c.verdict,
      affixes: item && item.affixes ? item.affixes.map((a) => a.familyId ?? a.family ?? a.id) : null,
    };
  }, magicUid);
  check('spoils: the opening urn Magic is in the bag and compares as an upgrade (▲) for the first runs', mark.inBag && mark.compare === 'upgrade', mark);

  // ── Bag control → inventory (preselected) → Equip in ≤ 2 taps → the hero's stats changed.
  if ((await page.evaluate(lootState)).mode !== 'playing') {
    check('spoils: the run is still playing for the bag → equip steps', false, 'the hero fell or the run ended');
    await ctx.close();
    return;
  }
  const badge = await page.evaluate(() => window.__hc.game.input.bagButton.bagBadgeText);
  check('spoils: the bag badge counts the unseen Magic+ items', /^[1-9]/.test(badge), badge);
  const before = await page.evaluate(() => JSON.stringify(window.__hc.world.player().stats));
  const bagR = await page.evaluate(() => { const b = document.querySelector('.hc-ctl--bag').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  touch.tap(11, bagR.x, bagR.y);
  await touch.flush();
  await waitMode(page, 'paused');
  await page.waitForFunction(() => window.__hc.game.ui.inventoryOpen, null, { timeout: 5000 });
  await sleep(400);
  await shot(page, 'spoils-04-inventory');
  // The equip target: the preselected item (newest unseen Magic+) when it can be equipped, else the urn Magic.
  let taps = 0;
  const pre = await page.evaluate(() => window.__hc.game.ui.inventory.selectedUid);
  const equipButton = async () => {
    const primary = page.locator('.hc-inv__primary');
    if (await primary.isVisible() && await primary.isEnabled()) return primary;
    const ring = page.locator('.hc-inv__ring:not([hidden])').first();
    if (await ring.count() > 0 && await ring.isVisible() && await ring.isEnabled()) return ring;
    return null;
  };
  let target = pre;
  let btn = pre ? await equipButton() : null;
  if (!btn && magicUid && pre !== magicUid) {
    const idx = await page.evaluate((uid) => window.__hc.game.ui.inventory.model.findIndex((c) => c.uid === uid), magicUid);
    if (idx >= 0) {
      await page.locator(`.hc-inv [data-m="cell"][data-i="${idx}"]`).tap();
      taps++;
      target = magicUid;
      btn = await equipButton();
    }
  }
  if (btn) {
    await btn.tap();
    taps++;
  }
  await sleep(300);
  const eq = await page.evaluate((uid) => {
    const v = window.__hc.game.profileService.view();
    return { equipped: !!uid && Object.values(v.equipped).some((x) => x && x.uid === uid) };
  }, target);
  const after = await page.evaluate(() => JSON.stringify(window.__hc.world.player().stats));
  check('spoils: Equip took ≤ 2 taps after the bag (the preselected item, or a selected one, then Equip)', eq.equipped && taps <= 2, { taps, preselected: target === pre, urnMagic: target === magicUid, ...eq });
  check('spoils: the hero\'s stat sheet changed with the equip (mid-run loadout)', before !== after);
  await shot(page, 'spoils-05-equipped');
  await page.locator('.hc-inv__close').tap();
  await waitMode(page, 'playing');
  const m2 = await page.evaluate(() => window.__hc.game.runTelemetry.report().m2);
  check('spoils: report v3 counts the inventory open via the bag and taps bag→equip ≤ 2', m2.inventory.viaBag >= 1 && m2.inventory.tapsToEquip.length >= 1 && m2.inventory.tapsMax <= 2,
    { viaBag: m2.inventory.viaBag, tapsToEquip: m2.inventory.tapsToEquip, firstOpenMs: m2.inventory.firstOpenMs });
  const reportText = await page.evaluate(() => window.__hc.game.reportText());
  check('spoils: the playtest report is v3 with the Loot, Inventory, Saves and Render sections', /report v3/.test(reportText) && ['#### Loot', '#### Inventory', '#### Saves', '#### Render'].every((x) => reportText.includes(x)));

  // ── Reload (hc.dev. persistence): the hero still wears the item.
  await page.reload();
  await page.waitForFunction(() => window.__hc && window.__hc.game.mode === 'title', null, { timeout: 30000 });
  await sleep(800);
  const equippedUid = eq.equipped ? target : null;
  const kept = await page.evaluate((uid) => {
    const v = window.__hc.game.profileService.view();
    return { equipped: Object.values(v.equipped).some((x) => x && x.uid === uid), level: v.hero.level, chip: (document.querySelector('.hc-title__spoils')?.textContent ?? '').trim().slice(0, 80) };
  }, equippedUid);
  check('spoils: after a reload the hero still wears the equipped item (hc.dev. saves)', !!equippedUid && kept.equipped, kept);
  await shot(page, 'spoils-06-reload-title');
  await ctx.close();
}
