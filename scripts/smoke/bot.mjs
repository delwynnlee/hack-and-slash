/**
 * A simple fight driver for the smoke test. It plays through real input devices only (CDP touch or
 * Playwright keyboard + mouse), deciding from window.__hc snapshots like a player watching the screen:
 * walk at the nearest foe, hold attack in reach, dodge telegraphs, drink when hurt, and use each
 * ability when it makes sense (with a forced first use so every control is exercised).
 *
 * Movement health is tracked on the way: the player must make progress while walking at a foe, and
 * enemies away from the player must not stand frozen.
 */
import { snapshot } from './probe.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const unit = (x, y) => { const l = Math.hypot(x, y); return l > 1e-6 ? { x: x / l, y: y / l } : null; };

/**
 * Touch device: joystick (finger 1), attack (2), ability taps (3) and drags (4), dodge (5),
 * potion (6). Touch events are pipelined (see touch.mjs); the joystick is only re-aimed when the
 * wanted direction turns by more than ~10 degrees, so the event queue never backs up.
 */
export class TouchDevice {
  constructor(touch, rects, opts = {}) {
    this.t = touch;
    this.rects = rects;
    this.joy = opts.joystick ?? { x: 150, y: 290 };
    this.reach = 48;
    this.dir = null;
  }
  async setMove(dir) {
    if (!dir) {
      if (this.t.isDown(1)) this.t.up(1);
      this.dir = null;
      return;
    }
    if (this.t.isDown(1) && this.dir && this.dir.x * dir.x + this.dir.y * dir.y > 0.94) return;
    if (this.t.isDown(1) && this.t.pending > 1) return;
    if (!this.t.isDown(1)) this.t.down(1, this.joy.x, this.joy.y);
    this.t.move(1, this.joy.x + dir.x * this.reach, this.joy.y + dir.y * this.reach);
    this.dir = dir;
  }
  async setAttack(hold) {
    const a = this.rects.attack;
    if (this.t.pending > 2) return;
    if (hold && !this.t.isDown(2)) this.t.down(2, a.cx, a.cy);
    else if (!hold && this.t.isDown(2)) this.t.up(2);
  }
  async ability(slot, aimDir, whileHeld) {
    const b = this.rects.abilities[slot];
    if (aimDir) await this.t.drag(4, b.cx, b.cy, aimDir.x * 72, aimDir.y * 72, { whileHeld });
    else this.t.tap(3, b.cx, b.cy);
  }
  async dodge() { this.t.tap(5, this.rects.dodge.cx, this.rects.dodge.cy); }
  async potion() { this.t.tap(6, this.rects.potion.cx, this.rects.potion.cy); }
  async aimAt() {}
  /** Wait for queued touch events to land before a discrete press (keeps presses timely). */
  async settle() { if (this.t.pending > 1) await this.t.flush(); }
  async releaseAll() {
    await this.t.releaseAll();
    this.dir = null;
  }
}

/** Keyboard + mouse device: WASD, mouse aim and held left button, Q/E/R, Space, F. */
export class KeyboardMouseDevice {
  constructor(page) {
    this.page = page;
    this.keys = new Set();
    this.mouseDown = false;
  }
  async setMove(dir) {
    const want = new Set();
    if (dir) {
      if (dir.x > 0.38) want.add('KeyD');
      if (dir.x < -0.38) want.add('KeyA');
      if (dir.y > 0.38) want.add('KeyS');
      if (dir.y < -0.38) want.add('KeyW');
    }
    for (const k of [...this.keys]) if (!want.has(k)) { await this.page.keyboard.up(k); this.keys.delete(k); }
    for (const k of want) if (!this.keys.has(k)) { await this.page.keyboard.down(k); this.keys.add(k); }
  }
  async aimAt(p) { if (p) await this.page.mouse.move(p.x, p.y); }
  async setAttack(hold) {
    if (hold && !this.mouseDown) { await this.page.mouse.down(); this.mouseDown = true; }
    else if (!hold && this.mouseDown) { await this.page.mouse.up(); this.mouseDown = false; }
  }
  async ability(slot, _aimDir, whileHeld) {
    const code = ['KeyQ', 'KeyE', 'KeyR'][slot];
    await this.page.keyboard.down(code);
    if (whileHeld) await whileHeld();
    await this.page.keyboard.up(code);
  }
  async settle() {}
  async dodge() { await this.page.keyboard.press('Space'); }
  async potion() { await this.page.keyboard.press('KeyF'); }
  async releaseAll() {
    await this.setMove(null);
    await this.setAttack(false);
  }
}

const GALE_COST = 15;
const EARTH_COST = 35;

/**
 * Drive `device` for `seconds` of game time (world.time), or until `until(snapshot)` holds.
 * `onTick(snapshot, info)` may take screenshots; `info.casting` names an ability being aimed. `holdWhenIdle`: with no
 * foe alive, stand still instead of walking to the lab arena's centre (an Ossuary chamber: that point can be a door).
 * Returns a report with movement health and the last snapshot.
 */
export async function fight(page, device, { seconds, onTick, until, force = true, tankFirstHit = false, tickMs = 50, usedBefore, holdWhenIdle = false }) {
  let s = await page.evaluate(snapshot);
  const startTime = s.time ?? 0;
  const lastUse = { leap: -99, gale: -99, earth: -99, dodge: -99, potion: -99 };
  const used = { leap: false, gale: false, earth: false, dodge: false, potion: false, ...usedBefore };
  const enemyTrack = new Map();
  let walkStart = null;
  let worstWalk = 0;
  let stuckEnemies = 0;
  let travelled = 0;
  let prev = null;
  let attacking = false;
  const checkedEnemies = new Set();

  while (s.mode === 'playing' && s.time - startTime < seconds && !(until && until(s))) {
    const p = s.player;
    if (!p || !p.alive) {
      await device.releaseAll();
      await sleep(tickMs);
      s = await page.evaluate(snapshot);
      continue;
    }
    const t = s.time - startTime;
    // "Used" means the game actually performed it (a press can be dropped at a few frames per
    // second, e.g. while a swing cannot be cancelled); until then a forced use is retried.
    if (s.casts.includes('ruinous_leap')) used.leap = true;
    if (s.casts.includes('reaping_gale')) used.gale = true;
    if (s.casts.includes('earthsplitter')) used.earth = true;
    if (p.stats.dodges > 0) used.dodge = true;
    if (p.stats.potionsUsed > 0) used.potion = true;
    if (prev) travelled += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = { x: p.x, y: p.y };

    // Enemy movement health: an enemy far from the player should not stay frozen for 6 s.
    for (const e of s.enemies) {
      const tr = enemyTrack.get(e.id);
      if (!tr) { enemyTrack.set(e.id, { x: e.x, y: e.y, t: s.time, moved: 0 }); continue; }
      tr.moved = Math.max(tr.moved, Math.hypot(e.x - tr.x, e.y - tr.y));
      const far = Math.hypot(e.x - p.x, e.y - p.y) > 3.5;
      if (!checkedEnemies.has(e.id) && far && s.time - tr.t > 6 && tr.moved < 0.3 && e.anim !== 'rise') {
        checkedEnemies.add(e.id);
        stuckEnemies++;
      }
    }

    const tg = s.target;
    let dir = null;
    if (tg) {
      const v = unit(tg.s.x - p.s.x, tg.s.y - p.s.y);
      if (tg.d > 1.7) dir = v;
    } else if (s.centre && !holdWhenIdle) {
      const dx = s.centre.x - p.s.x, dy = s.centre.y - p.s.y;
      if (Math.hypot(dx, dy) > 70) dir = unit(dx, dy);
    }
    // Player movement health: walking at a distant foe must close the distance — or at least move
    // the Revenant (a retreating Ash Cultist can keep its distance; a body pinned in place cannot).
    if (tg && dir && !p.action) {
      if (!walkStart || walkStart.id !== tg.id) walkStart = { id: tg.id, t: s.time, d: tg.d, x: p.x, y: p.y };
      else if (s.time - walkStart.t > 2.5) {
        const progress = walkStart.d - tg.d;
        const moved = Math.hypot(p.x - walkStart.x, p.y - walkStart.y);
        if (progress < 0.5 && moved < 1) {
          worstWalk++;
          console.log(`      stall: walking at ${tg.name} #${tg.id} (d ${walkStart.d.toFixed(2)} → ${tg.d.toFixed(2)}), moved ${moved.toFixed(2)} u, player (${p.x.toFixed(2)}, ${p.y.toFixed(2)}), t=${s.time.toFixed(1)}`);
        }
        walkStart = { id: tg.id, t: s.time, d: tg.d, x: p.x, y: p.y };
      }
    } else {
      walkStart = null;
    }

    // Optionally hold still until a foe lands the first blow (exercises telegraphs, hurt feedback
    // and makes the flask drinkable), then fight.
    const tanking = tankFirstHit && p.hp >= p.hpMax - 1e-6 && p.stats.damageTaken === 0 && t < 20;
    if (tanking && tg && tg.d < 2.2) dir = null;
    await device.aimAt(tg ? tg.s : null);
    await device.setMove(dir);
    attacking = !tanking && !!tg && (attacking ? tg.d < 3.6 : tg.d < 3.0);
    await device.setAttack(attacking);

    const cd = (i) => (p.slots[i] ? p.slots[i].cd : 99);
    const since = (k) => t - lastUse[k];
    let acted = null;
    if (tanking) acted = null;
    else if (p.potions > 0 && since('potion') > 2 && p.hp < p.hpMax - 1 && (p.hp / p.hpMax < 0.5 || (force && !used.potion))) acted = 'potion';
    else if (p.dodgeCharges > 0 && since('dodge') > 1.5 && ((s.danger && t > 4) || (force && !used.dodge && t > 7))) acted = 'dodge';
    else if (tg && cd(2) <= 0 && p.rage >= EARTH_COST && tg.d < 7 && since('earth') > 1) acted = 'earth';
    // After one forced Gale, Rage is saved for the first Earthsplitter.
    else if (cd(1) <= 0 && p.rage >= GALE_COST && s.close >= 1 && (s.close >= 3 || p.rage > 60 || (force && !used.gale))
      && (!force || !used.gale || used.earth) && since('gale') > 1) acted = 'gale';
    else if (tg && cd(0) <= 0 && since('leap') > 1 && ((tg.d >= 2.6 && tg.d <= 7) || (force && !used.leap && t > 10))) acted = 'leap';

    if (acted) {
      // Let queued touches land, then re-check the choice against a fresh snapshot: on slow
      // software-rendered frames the state may have moved on (Rage spent, foe dead or moved).
      await device.settle();
      s = await page.evaluate(snapshot);
      const q = s.player;
      const g = s.target;
      const fresh = q && q.alive && s.mode === 'playing';
      const qcd = (i) => (q && q.slots[i] ? q.slots[i].cd : 99);
      const ok = fresh && (
        acted === 'potion' ? q.potions > 0 && q.hp < q.hpMax - 1
          : acted === 'dodge' ? q.dodgeCharges > 0
            : acted === 'earth' ? !!g && qcd(2) <= 0 && q.rage >= EARTH_COST
              : acted === 'gale' ? qcd(1) <= 0 && q.rage >= GALE_COST
                : !!g && qcd(0) <= 0);
      if (!ok) acted = null;
    }
    if (acted) {
      const q = s.player;
      const g = s.target;
      lastUse[acted] = t;
      if (acted === 'potion') await device.potion();
      else if (acted === 'dodge') {
        // Roll sideways relative to the foe (keeps the fight going, leaves the telegraph).
        if (g) {
          const v = unit(g.s.x - q.s.x, g.s.y - q.s.y);
          if (v) await device.setMove({ x: -v.y, y: v.x });
          await sleep(20);
        }
        await device.dodge();
      } else if (acted === 'earth') {
        const v = unit(g.s.x - q.s.x, g.s.y - q.s.y);
        await device.ability(2, v, onTick ? () => onTick(s, { casting: 'earthsplitter' }) : undefined);
      } else if (acted === 'gale') await device.ability(1, null);
      else if (acted === 'leap') await device.ability(0, null);
    }
    if (onTick) await onTick(s, { acted });
    await sleep(tickMs);
    s = await page.evaluate(snapshot);
  }
  await device.releaseAll();
  return { last: s, startTime, travelled, playerStalls: worstWalk, stuckEnemies, used };
}
