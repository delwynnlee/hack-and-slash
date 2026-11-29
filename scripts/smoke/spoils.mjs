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
 *   First, in a context of its own, the results fit check (`resultsFitPass`; owner report after Inc 1: the courtyard
 *   results card ran under the iPhone's screen bottom): worst-case results and the owner's own run shown through the
 *   game's UiManager with the smoke's own Liberation Serif and with DejaVu Serif (wider than the iPhone's Iowan), at
 *   insets 0 (the card must still fit in the height less a 21 pt home-indicator inset) and at emulated 59 / 59 / 0 /
 *   21 pt insets; the best find must be shown in full there and in an Iowan stand-in (Times metrics at 120 %).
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

/** The longest item title the content can roll (= src/ui/previewData.ts WORST_FIND_NAME; tests/ui-results-fit). */
const LONGEST_TITLE = 'Exsanguinating Gravesteel Greatsword of the Keen Eye';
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

/**
 * In-page (owner report after Inc 1; the ui-preview twin is `__hcUi.resultsCheck`): show results variants through
 * the game's UiManager with worst-case content (every rarity found, the longest title the content can roll as the
 * best find — previewData `WORST_FIND_NAME`, kept longest by tests/ui-results-fit —, 4–6 digit numbers, three
 * currencies, levels gained) and with the owner's own run, and measure each card against the safe area: inside it,
 * at most the height less a 21 pt bottom inset tall (the smoke runs with insets 0), the stats list not scrolling, its
 * last row visible, no stat label on two lines, the thumb-column / lab buttons inside, and the best find shown in
 * full (no clamp or ellipsis) in the page's serif and in an Iowan stand-in: Times metrics at 120 % (Iowan Old Style
 * is ≈ 9 % wider than Liberation; round 2: the one-line find cut the owner's "Mauling Watch Halberd of the Breaker").
 * `serif` and `insets` override `--hc-serif` and `--hc-safe-*` (the ui-preview island technique) for the run.
 */
async function resultsFitInPage({ serif, insets, LONGEST_TITLE }) {
  const ui = window.__hc.game.ui;
  const st = document.documentElement.style;
  if (serif) st.setProperty('--hc-serif', `'${serif}', serif`);
  if (insets) for (const [k, v] of Object.entries(insets)) st.setProperty(`--hc-safe-${k}`, `${v}px`);
  await document.fonts.ready;
  const settle = () => new Promise((r) => setTimeout(r, 480));
  const r1 = (v) => Math.round(v * 10) / 10;
  const it = (uid, rarity, name, upgrade = false) => ({ uid, rarity, name, upgrade });
  const spoils = () => ({
    items: [
      it('fit-l', 'legendary', 'Reliquary Helm of the Iron Saint', true), it('fit-y', 'mythic', 'Covenant-Breaker Ossuary Warplate of the Hollow'),
      it('fit-s', 'set', "Vigil-Keeper's Penitent Gauntlets"), it('fit-r', 'rare', 'Mauling Watch Halberd of the Breaker', true),
      it('fit-m1', 'magic', LONGEST_TITLE, true), it('fit-m2', 'magic', 'Grave Maul of the Ossuary'),
      it('fit-c1', 'common', 'Kettle Hat'), it('fit-c2', 'common', 'Riding Boots'), it('fit-c3', 'common', 'Iron Signet'),
    ],
    currency: { ash: 1248, embers: 37, tears: 12 }, xp: 12480, levelsGained: 2, bestFindUid: 'fit-m1',
  });
  const base = { timeSec: 3734, kills: 1204, damageDealt: 48215, damageTaken: 12870, highestHit: 4912, potionsUsed: 26, dodges: 287, tier: 'hollow', newRecord: false };
  const courtyard = (outcome) => ({
    ...base, outcome, wave: outcome === 'victory' ? 6 : 4, totalWaves: 6, encountersCleared: outcome === 'victory' ? 6 : 3,
    kind: 'courtyard', spoils: spoils(), runId: 'smoke-fit', areaLevel: 12,
  });
  const lab = (outcome) => ({ ...base, outcome, wave: outcome === 'victory' ? 10 : 7, totalWaves: 10, damageDealt: 148215, tier: 'risen', newRecord: outcome === 'victory' });
  // The owner's Inc 1 iPhone run (their screenshot): area 2, fallen in encounter 4 of 6, one Magic best find.
  const owner = {
    outcome: 'defeat', wave: 4, totalWaves: 6, encountersCleared: 3, timeSec: 89, kills: 17, damageDealt: 1256, damageTaken: 259, highestHit: 61,
    potionsUsed: 1, dodges: 9, tier: 'hollow', newRecord: false, kind: 'courtyard', runId: 'smoke-owner', areaLevel: 2,
    spoils: { items: [it('owner-find', 'magic', 'Mauling Watch Halberd of the Breaker')], currency: { ash: 8 }, xp: 78, levelsGained: 0, bestFindUid: 'owner-find' },
  };
  const variants = [
    { name: 'courtyard victory', lh: false, run: courtyard('victory') },
    { name: 'courtyard defeat', lh: false, run: courtyard('defeat') },
    { name: 'courtyard defeat, left-handed', lh: true, run: courtyard('defeat') },
    { name: "courtyard defeat, owner's run", lh: false, run: owner },
    { name: 'lab victory, record', lh: false, run: lab('victory') },
    { name: 'lab defeat', lh: false, run: lab('defeat') },
  ];
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:var(--hc-safe-top) var(--hc-safe-right) var(--hc-safe-bottom) var(--hc-safe-left)';
  document.body.appendChild(probe);
  const pcs = getComputedStyle(probe);
  const ins = { top: parseFloat(pcs.paddingTop) || 0, right: parseFloat(pcs.paddingRight) || 0, bottom: parseFloat(pcs.paddingBottom) || 0, left: parseFloat(pcs.paddingLeft) || 0 };
  probe.remove();
  const lines = (el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return new Set([...r.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top))).size;
  };
  // The best find: lines of its name and whether any of it is cut, in the page's serif and in the Iowan stand-in.
  const findFit = (card) => {
    const v = card.querySelector('.hc-cy__v--find');
    if (!v) return null;
    const name = [...v.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim() !== '') || v;
    const cut = () => v.scrollWidth > v.clientWidth + 0.5 || v.scrollHeight > v.clientHeight + 0.5;
    const res = { lines: lines(name), cut: cut() };
    const size = parseFloat(getComputedStyle(v).fontSize);
    v.style.fontFamily = "'Liberation Serif', 'Times New Roman', Tinos, Times, serif";
    v.style.fontSize = `${size * 1.2}px`;
    Object.assign(res, { proxyLines: lines(name), proxyCut: cut() });
    v.style.fontFamily = '';
    v.style.fontSize = '';
    return res;
  };
  const W = innerWidth, H = innerHeight;
  const limit = { top: ins.top, bottom: H - ins.bottom, left: ins.left, right: W - ins.right };
  const inside = (b) => b.top >= limit.top - 0.5 && b.bottom <= limit.bottom + 0.5 && b.left >= limit.left - 0.5 && b.right <= limit.right + 0.5;
  const s0 = ui.settings;
  const out = [];
  for (const v of variants) {
    ui.setSettings({ ...s0, leftHanded: v.lh });
    ui.showResults(v.run);
    await settle();
    const root = document.querySelector('.hc-screen--results');
    const cy = root.classList.contains('is-courtyard');
    const card = root.querySelector(cy ? '.hc-cy__stats' : '.hc-results__stats');
    const list = (cy && card.querySelector('.hc-cy__list')) || card;
    const cb = card.getBoundingClientRect(), lb = list.getBoundingClientRect();
    const rows = card.querySelectorAll('.hc-cy__row, tr');
    const last = rows.length ? rows[rows.length - 1].getBoundingClientRect() : null;
    const visBottom = Math.min(lb.bottom, cb.bottom - (parseFloat(getComputedStyle(card).borderBottomWidth) || 0), limit.bottom);
    const lastRowSlack = last ? r1(visBottom - last.bottom) : 0;
    const overflow = Math.max(list.scrollHeight - list.clientHeight, card.scrollHeight - card.clientHeight);
    const maxH = H - ins.top - Math.max(ins.bottom, 21);
    const wrapped = [...card.querySelectorAll('.hc-cy__k, .hc-stats__label')].filter((el) => lines(el) > 1).map((el) => el.textContent);
    const outside = [...root.querySelectorAll(cy ? '.hc-cy__thumb button' : '.hc-results__verdict button')]
      .filter((b) => !b.hidden && b.getBoundingClientRect().width > 0 && !inside(b.getBoundingClientRect())).map((b) => b.textContent);
    const find = cy ? findFit(card) : null;
    out.push({
      variant: v.name, card: [r1(cb.left), r1(cb.top), r1(cb.right), r1(cb.bottom)], height: r1(cb.height), maxH, overflow, lastRowSlack, wrapped, outside, find,
      ok: inside(cb) && cb.height <= maxH + 0.5 && overflow <= 1 && lastRowSlack >= -0.5 && wrapped.length === 0 && outside.length === 0
        && (!find || (!find.cut && !find.proxyCut)),
    });
  }
  ui.setSettings(s0);
  const fontAvailable = serif ? document.fonts.check(`13px "${serif}"`) : true;
  st.removeProperty('--hc-serif');
  for (const k of ['top', 'right', 'bottom', 'left']) st.removeProperty(`--hc-safe-${k}`);
  return { insets: ins, serif: serif || 'default', fontAvailable, rows: out };
}

/**
 * The results fit check (owner report after Inc 1), in a context of its own so the courtyard flow below is untouched:
 * Liberation Serif (the smoke's serif) and DejaVu Serif, each at insets 0 and at emulated 59 / 59 / 0 / 21 pt.
 */
export async function resultsFitPass(browser, baseUrl, errors, h) {
  const { check, shot, withQuery, MOBILE, collectErrors, openTitle } = h;
  const ctx = await browser.newContext(MOBILE);
  const page = await ctx.newPage();
  collectErrors(page, 'results-fit', errors);
  await openTitle(page, withQuery(baseUrl, 'noGovernor&devSave=1'));
  const island = { left: 59, right: 59, top: 0, bottom: 21 };
  for (const cfg of [{ serif: null, insets: null }, { serif: 'DejaVu Serif', insets: null }, { serif: null, insets: island }, { serif: 'DejaVu Serif', insets: island }]) {
    const r = await page.evaluate(resultsFitInPage, { ...cfg, LONGEST_TITLE });
    const bad = r.rows.filter((x) => !x.ok);
    const tag = `${r.serif}${r.fontAvailable ? '' : ' (not installed)'}, insets ${r.insets.left}/${r.insets.right}/${r.insets.top}/${r.insets.bottom}`;
    check(`spoils: results fit (${tag}): every courtyard / lab results card fits the safe area and ≤ height − 21 pt, no scroll, last row visible, labels on one line, best find in full (also in the Iowan stand-in)`,
      bad.length === 0, bad.length ? bad : r.rows.map((x) => `${x.variant} ${x.card[1]}-${x.card[3]} h${x.height}/${x.maxH}${x.find ? ` find ${x.find.lines}/${x.find.proxyLines} lines` : ''}`));
    if (cfg.serif && cfg.insets) {
      await page.evaluate(({ serif, insets }) => {
        const st = document.documentElement.style;
        st.setProperty('--hc-serif', `'${serif}', serif`);
        for (const [k, v] of Object.entries(insets)) st.setProperty(`--hc-safe-${k}`, `${v}px`);
      }, cfg);
      await page.evaluate((LONGEST_TITLE) => window.__hc.game.ui.showResults({
        outcome: 'defeat', wave: 4, totalWaves: 6, encountersCleared: 3, timeSec: 3734, kills: 1204, damageDealt: 48215, damageTaken: 12870, highestHit: 4912,
        potionsUsed: 26, dodges: 287, tier: 'hollow', newRecord: false, kind: 'courtyard', runId: 'smoke-fit', areaLevel: 12,
        spoils: {
          items: ['magic', 'mythic', 'set', 'rare', 'legendary', 'common'].map((r, i) => ({ uid: `fit-${i}`, rarity: r, name: i === 0 ? LONGEST_TITLE : `Fit ${r}`, upgrade: false })),
          currency: { ash: 1248, embers: 37, tears: 12 }, xp: 12480, levelsGained: 2, bestFindUid: 'fit-0',
        },
      }), LONGEST_TITLE);
      await sleep(500);
      await shot(page, 'spoils-00-results-fit-dejavu-island');
    }
  }
  await ctx.close();
}

export async function spoilsPass(browser, baseUrl, errors, h) {
  const { check, shot, withQuery, MOBILE, collectErrors, openTitle, waitMode } = h;
  console.log('\n== Courtyard results fit (852 x 393, 3x; Liberation / DejaVu Serif; insets 0 and 59 / 59 / 0 / 21) ==');
  await resultsFitPass(browser, baseUrl, errors, h);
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
  // Scaffolding: this pass tests the loot flow, not survival (the lab passes test combat). The touch bot at a few
  // frames per second sometimes died in encounter 1, which ended the pass early; below half life it is topped up.
  const keepAlive = async () => page.evaluate(() => {
    const p = window.__hc.world && window.__hc.world.player();
    if (p && p.alive && p.health && p.health.hp < p.health.max * 0.5) p.health.hp = p.health.max;
  });

  // ── The loot filter, part 1 (in the run, before the first fight): Settings → Loot "Hide Magics below 5" — the urn's
  // Magic (item level ≤ 4) must drop hidden: no beam, no label, not tappable. Set at once: on a slow runner the
  // forced-Rare and zone checks below could outlast encounter 1, and a filter set after the clear tested nothing.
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
  await pauseAndOpenLoot();
  await stepMagic('Increase', 5);
  await backAndResume();

  // ── Fight until the forced Rare drops (the first kill), then film its beam and label.
  let rare = null;
  await fight(page, device, {
    seconds: 45, tickMs: 60, until: () => !!rare,
    onTick: async () => { await keepAlive(); if (!rare) rare = (await page.evaluate(lootState)).ground.find((g) => g.rarity === 'rare' && g.landed && !g.hidden) ?? null; },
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


  // ── Clear encounter 1: the opening urn breaks into a Magic within 60 s of play (SPEC §1.3), dropped hidden.
  let magic = null;
  await fight(page, device, {
    seconds: 60, tickMs: 50, until: () => !!magic,
    onTick: async () => {
      await keepAlive();
      if (magic) return;
      const s = await page.evaluate(lootState);
      // The urn's own item (source 'urn'): a Magic dropped by an encounter-1 kill can lie on the ground too (walk-over
      // and gather are off here), and kill drops carry no first-runs ▲ rule.
      if (s.cleared >= 1) magic = s.ground.find((g) => g.rarity === 'magic' && g.source === 'urn') ?? null;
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
    // Any item the camera can bring into the zone (the arena's camera bounds can keep an edge item out of it). Until
    // the label tap is done the urn Magic goes last, so it stays for the label tap; once the label tap has taken
    // another item (the slow path: no zone item in encounter 1), the urn Magic goes first, so it reaches the bag
    // for the ▲ check below (a CI runner at 3 fps once took a Common here and left the Magic on the ground).
    const isMagic = (g) => (magic && g.gid === magic.gid ? 1 : 0);
    const cands = visible(s).sort((a, b) => (labelOk ? isMagic(b) - isMagic(a) : isMagic(a) - isMagic(b)));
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
    // Encounter 1 gave the in-zone check: window 1 takes the tap-through (the Rare first) and the label tap. The
    // filter's pause round trip above can use up the 4 s window on a slow runner (1 of 6 runs: encounter 2 sealed
    // before the tap-through ran), so re-hold the sim first, and retry a missed tap once after encounter 2 clears.
    if ((await page.evaluate(lootState)).mode === 'playing') await page.evaluate(() => { window.__hc.world.hitstop = 600; });
    await tryTapThrough();
    await tryLabelTap();
    if (!throughOk || !labelOk) {
      let cleared = (await page.evaluate(lootState)).cleared;
      const target = cleared + 1;
      await fight(page, device, {
        seconds: 70, tickMs: 50, until: () => cleared >= target,
        onTick: async () => {
          await keepAlive();
          cleared = (await page.evaluate(lootState)).cleared;
          if (cleared >= target) await page.evaluate(() => { window.__hc.world.hitstop = 600; });
        },
      });
      await device.releaseAll();
      if ((await page.evaluate(lootState)).mode === 'playing') {
        if (!throughOk) await tryTapThrough();
        if (!labelOk) await tryLabelTap();
      }
    }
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
    // Hold the sim the moment encounter 2 clears (as encounter 1 does): on a slow runner the fight loop noticed the
    // clear late and the 4 s window had sealed encounter 3 before the tap-through ran (1 of 5 runs).
    await fight(page, device, {
      seconds: 70, tickMs: 50, until: () => cleared >= 2,
      onTick: async () => {
        await keepAlive();
        cleared = (await page.evaluate(lootState)).cleared;
        if (cleared >= 2) await page.evaluate(() => { window.__hc.world.hitstop = 600; });
      },
    });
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
  // Safety net, not a check: if neither tap took the urn Magic (both windows went to other items), pick it up with a
  // label tap now, as a player would, so the ▲ check below tests the item and not the scaffolding's tap order.
  if (magic && (await page.evaluate(lootState)).ground.some((g) => g.gid === magic.gid && g.state === 'ground')) {
    const saved = { labelOk, labelInfo };
    await page.evaluate(() => { window.__hc.world.hitstop = 600; });
    await tryLabelTap();
    ({ labelOk, labelInfo } = saved);
  }
  const magicUid = magic ? magic.uid : null;
  const mark = await page.evaluate((uid) => {
    const v = window.__hc.game.profileService.view();
    const item = uid ? v.bag.find((x) => x && x.uid === uid) : null;
    const c = item ? v.compare(uid) : null;
    return {
      inBag: !!item, compare: item ? v.markers(uid)?.compare ?? null : null, base: item && item.baseId, slot: c && c.slot,
      strike: c && Math.round(c.strikeDelta * 1000) / 10, toughness: c && Math.round(c.toughnessDelta * 1000) / 10, verdict: c && c.verdict,
      affixes: item && item.affixes ? item.affixes.map((a) => a.familyId ?? a.family ?? a.id) : null,
      // Diagnostics for a miss: the first-runs flag and urn rebuild counters of this run, the hero's run count.
      firstRuns: window.__hc.game.courtyard ? window.__hc.game.courtyard.info.firstRuns : null,
      run: window.__hc.game.courtyard ? window.__hc.game.courtyard.info.run : null,
      urn: (() => { const d = window.__hc.game.lootDiag(); const r = d && d.stats && d.stats.roll; return r ? { rebuilt: r.urnRebuilt, fallbacks: r.urnFallbacks, forced: r.debugForced } : null; })(),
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
