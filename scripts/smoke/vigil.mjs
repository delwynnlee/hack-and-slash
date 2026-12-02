/**
 * M2 SPEC §12.5 #3. Play the two unsaved reveal demos, start a dev-save phase-2
 * expedition, photograph an ember-lane tell, Continue without the bossPhase
 * shortcut, die, rise from the phase checkpoint and finish the expedition.
 * Staging for software WebGL: protect the observer until the lane, then soften
 * the hero / boss for one real hit apiece. The game books each outcome.
 */
import { readFileSync } from 'node:fs';
import { fight, TouchDevice } from './bot.mjs';
import { layoutRects } from './probe.mjs';
import { TouchScreen } from './touch.mjs';

function savedProgress() {
  return Object.fromEntries(Object.entries(localStorage).filter(([key]) =>
    /^hc\.(?:dev\.)?(?:hero|account|run|stash)(?:\.|$)/.test(key)).sort(([a], [b]) => a.localeCompare(b)));
}

async function reveal(page, rarity, h) {
  const before = await page.evaluate(savedProgress);
  await page.locator('.hc-screen--title').getByRole('button', { name: 'Settings' }).tap();
  await page.getByRole('tab', { name: 'Device tests' }).tap();
  await page.locator(`.hc-dev__reveal[data-rarity="${rarity}"]`).tap();
  await h.waitMode(page, 'playing');
  // Use the renderer's live hit test, just as loot input does. Another stacked
  // label or a reserved control covering the centre must not select another item.
  const drop = await page.waitForFunction((want) => {
    const game = window.__hc.game;
    const item = game.lootDiag()?.ground.find((g) => g.rarity === want && g.landed && g.label);
    if (!item) return null;
    const r = item.label;
    const x = r.x + r.w / 2, y = r.y + r.h / 2;
    const hit = game.renderer.hitLoot(x, y);
    return hit?.gid === item.gid && hit.veiled ? { x, y, uid: item.uid } : null;
  }, rarity, { timeout: 20000 }).then((handle) => handle.jsonValue());
  const debug = await page.evaluate(() => window.__hc.game.runTelemetry?.meta.debugDrops);
  h.check(`vigil: ${rarity} demo has a veiled, tappable relic on a debug run`, !!drop.uid && debug === true);
  await h.shot(page, `vigil-${rarity}-veiled`);
  await page.touchscreen.tap(drop.x, drop.y);
  const banner = page.locator(`.hc-banner--loot.is-on[data-r="${rarity}"]`);
  await banner.waitFor({ timeout: 15000 });
  const name = await banner.locator('.hc-banner__text').textContent();
  const base = await banner.locator('.hc-banner__sub').textContent();
  h.check(`vigil: tapping the ${rarity} names it and its base on the reveal banner`,
    !!name?.trim() && !!base?.toLowerCase().startsWith(rarity + ' · '), { name, base });
  await h.shot(page, `vigil-${rarity}-revealed`);
  const { pause } = await page.evaluate(layoutRects);
  await page.touchscreen.tap(pause.cx, pause.cy);
  await h.waitMode(page, 'paused');
  const abandon = page.locator('.hc-pause__abandon');
  await abandon.tap();
  await page.waitForTimeout(450);
  await abandon.tap();
  await h.waitMode(page, 'title');
  const after = await page.evaluate(savedProgress);
  h.check(`vigil: the ${rarity} demo leaves saved progression intact`, JSON.stringify(before) === JSON.stringify(after));
}

function phaseState() {
  const { game, world: w } = window.__hc;
  const hud = w?.director.dungeon?.boss;
  const boss = hud && w.get(hud.entityId);
  const current = game.expedition?.doc.current;
  return {
    phase: hud?.phase, bossLife: boss?.health && boss.health.hp / boss.health.max,
    carry: current?.phaseCarry, savedPhase: current?.bossPhase,
    room: current?.roomId, floor: game.expedition?.floor, state: game.expeditionDiag()?.state,
    deaths: game.expedition?.doc.stats.deaths ?? 0,
  };
}

const readyBoss = (page) => page.waitForFunction(() => {
  const game = window.__hc.game;
  return game.expeditionDiag()?.state === 'play' && window.__hc.world.director.dungeon?.boss?.phase === 2
    && game.expedition.doc.current.phaseCarry && document.querySelector('.hc-boss[data-phase="2"]');
}, null, { timeout: 30000 });

export async function vigilPass(browser, baseUrl, errors, h) {
  const ctx = await browser.newContext(h.MOBILE);
  try {
    const page = await ctx.newPage();
    h.collectErrors(page, 'vigil', errors);
    await h.openTitle(page, baseUrl);
    const fixture = new URL('../../tests/fixtures/saves/inc3/profile-vigil.json', import.meta.url);
    const { slots } = JSON.parse(readFileSync(fixture, 'utf8'));
    await page.evaluate((slots) => {
      for (const [key, value] of Object.entries(slots)) localStorage.setItem(key, value);
    }, slots);
    for (const rarity of ['legendary', 'mythic']) {
      await h.openTitle(page, baseUrl);
      await reveal(page, rarity, h);
    }
    await h.openTitle(page, h.withQuery(baseUrl, 'devSave=1&bossPhase=2&dungeonSeed=7'));
    await page.locator('.hc-title__descend').tap();
    await page.locator('.hc-chapel__descend').tap();
    await readyBoss(page);
    const start = await page.evaluate(phaseState);
    h.check('vigil: phase-2 shortcut opens the floor-3 boss with half life and a phase checkpoint',
      start.floor === 3 && start.savedPhase === 2 && start.bossLife === 0.5 && !!start.carry, start);

    // Wait in the real arena for the first 8-second lane. Hold an existing
    // wind-up with hit-stop so the delayed software screenshot still shows it.
    await page.evaluate(() => { window.__hc.world.player().invulnerableUntil = Infinity; });
    const lane = await page.waitForFunction(() => {
      const w = window.__hc.world;
      const t = w.telegraphs.find((t) => t.ownerId === w.director.dungeon?.boss?.entityId && t.shape === 'line'
        && t.danger === 'heavy' && t.duration === 1.2 && t.width === 1.4 && w.time >= t.start + 0.15);
      if (t) { w.hitstop = 10; return { duration: t.duration, length: t.length, width: t.width }; }
    }, null, { timeout: 90000 }).then((handle) => handle.jsonValue());
    h.check('vigil: phase 2 draws the heavy ember-lane wind-up', lane.length > 0, lane);
    await h.shot(page, 'vigil-ember-lane-telegraph');

    // A fresh boot with no bossPhase shortcut must reach the same saved phase.
    await h.openTitle(page, h.withQuery(baseUrl, 'devSave=1'));
    await page.locator('.hc-title__continue').tap();
    await readyBoss(page);
    const resumed = await page.evaluate(phaseState);
    h.check('vigil: Continue restores the phase and its carry without a bossPhase query',
      resumed.savedPhase === 2 && resumed.room === start.room && resumed.bossLife === 0.5
      && JSON.stringify(resumed.carry) === JSON.stringify(start.carry), resumed);

    await page.evaluate(() => {
      const w = window.__hc.world, hero = w.player(), boss = w.get(w.director.dungeon.boss.entityId);
      window.__vigilDeathWorld = w;
      hero.health.hp = 1;
      hero.pos.x = boss.pos.x + 1.5; hero.pos.y = boss.pos.y;
      w.rebuildSpatial();
    });
    await page.waitForFunction(() => window.__vigilDeathWorld.player()?.alive === false, null, { timeout: 60000 });
    await page.waitForFunction(() => window.__hc.world !== window.__vigilDeathWorld, null, { timeout: 20000 });
    await readyBoss(page);
    const risen = await page.evaluate(phaseState);
    h.check('vigil: a lethal attack books one death and retries at phase 2 with its recorded carry',
      risen.deaths === resumed.deaths + 1 && risen.room === resumed.room && risen.bossLife === 0.5
      && JSON.stringify(risen.carry) === JSON.stringify(resumed.carry), risen);
    await h.shot(page, 'vigil-phase-retry');

    await page.evaluate(() => {
      const w = window.__hc.world, hero = w.player(), boss = w.get(w.director.dungeon.boss.entityId);
      window.__vigilKillingBlow = null;
      w.events.on('killed', ({ target, killer, spec }) => {
        if (target === boss && killer === hero) window.__vigilKillingBlow = spec?.abilityId || 'attack';
      });
      boss.health.hp = 1;
      hero.pos.x = boss.pos.x - 1.5; hero.pos.y = boss.pos.y; hero.facing = 0;
      hero.invulnerableUntil = Infinity;
      w.rebuildSpatial();
    });
    const touch = await TouchScreen.attach(page);
    const controls = await page.evaluate(layoutRects);
    const bossId = await page.evaluate(() => window.__hc.world.director.dungeon.boss.entityId);
    const device = new TouchDevice(touch, controls);
    await fight(page, device, { seconds: 18, force: false, holdWhenIdle: true,
      until: (snapshot) => snapshot.enemies.every((e) => e.id !== bossId) });
    const killingBlow = await page.evaluate(() => window.__vigilKillingBlow);
    h.check('vigil: a touch attack kills the weakened boss', !!killingBlow, killingBlow);
    // The far gate opens after the last brazier gutters. Walk into its
    // trigger with the joystick so it is the director that ends the run.
    const gate = await page.waitForFunction(() => {
      const { game, world } = window.__hc;
      return game.renderer.interactableSource(world).find((v) => v.kind === 'gate' && v.state === 'open')?.pos;
    }, null, { timeout: 30000 }).then((handle) => handle.jsonValue());
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      const dir = await page.evaluate(({ x, y }) => {
        const { game, world } = window.__hc;
        if (game.expeditionDiag()?.state !== 'play' || !world) return null;
        const p = game.renderer.worldToScreen(world.player().pos);
        const g = game.renderer.worldToScreen({ x, y });
        const dx = g.x - p.x, dy = g.y - p.y, length = Math.hypot(dx, dy);
        return length > 0.05 ? { x: dx / length, y: dy / length } : null;
      }, gate);
      if (!dir) break;
      await device.setMove(dir);
      await page.waitForTimeout(100);
    }
    await device.releaseAll();
    // The clear may ask whether to leave a rare drop. Answer via the real sheet.
    const results = page.locator('.hc-screen--results.is-open');
    const leave = page.locator('.hc-leaveit__leave:visible');
    await results.or(leave).first().waitFor({ timeout: 30000 });
    if (await leave.isVisible()) await leave.tap();
    await results.waitFor({ timeout: 20000 });
    const heading = await results.getByRole('heading', { name: /the ashen vigil is broken/i }).textContent();
    const wallet = await page.evaluate(() => window.__hc.game.profileService.view().wallet);
    h.check('vigil: a real killing blow reaches the Vigil victory results and banks first-kill Tears',
      !!heading && wallet.tears >= 2, { heading, tears: wallet.tears });
    await h.shot(page, 'vigil-victory');
  } finally {
    await ctx.close();
  }
}
