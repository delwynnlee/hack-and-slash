/**
 * In-page probes (serialised into the page by page.evaluate): read the running game through
 * window.__hc without changing it. The only instrumentation installed is a gameplay-event listener
 * that records ability casts and kills, and a requestAnimationFrame recorder for frame deltas.
 */

/**
 * Install per-page recorders once (rAF timestamps, the moment-freezer) and per-world listeners
 * (casts, kills).
 *
 * Moment-freezer: software WebGL renders a frame every ~250 ms, and a screenshot lands a frame or
 * two after the node side asks for it, so short moments (a 0.45 s wind-up, a spin, a fissure) are
 * usually gone by then. After every simulation step the page checks the moments still wanted
 * (`window.__smoke.want`) and, when one happens, holds the simulation with the game's own hit-stop
 * (world.hitstop, as a heavy blow does) and records its name in `window.__smoke.frozen`; the test
 * takes the screenshot (after fxSettled()), then calls releaseFreeze(). While held, the renderer gets a
 * small budget of frame time (0.1 s by default) and then none, so effects hold too. Nothing else
 * about the run changes.
 */
export function installRecorders() {
  if (!window.__smoke) {
    const s = {
      raf: [], rafOn: false, casts: [], kills: [], hooked: null, want: new Set(), frozen: null, earthAt: -1,
      ripostes: [], riposteTexts: 0, playerHitAt: -1, slamHitAt: -1, frozenAt: -1, cleaveHits: [], fxBudget: 0,
    };
    // A point inside an enemy telegraph's shape (cone / circle / line; approximate for rings).
    const inShape = (t, x, y) => {
      const dx = x - t.pos.x, dy = y - t.pos.y, d = Math.hypot(dx, dy);
      if (t.shape === 'circle' || t.shape === 'ring') return d <= t.radius;
      const ux = Math.cos(t.dir), uy = Math.sin(t.dir);
      if (t.shape === 'cone') {
        if (d > t.radius) return false;
        if (d < 1e-6) return true;
        return (dx * ux + dy * uy) / d >= Math.cos(t.halfAngle ?? Math.PI / 4);
      }
      const along = dx * ux + dy * uy, side = Math.abs(-dx * uy + dy * ux);
      return along >= 0 && along <= (t.length ?? t.radius) && side <= (t.width ?? 1) / 2;
    };
    const huskTele = (w, t) => t.team === 'enemy' && /Husk/.test((w.get(t.ownerId) || {}).name || '');
    const prog = (w, t) => (t.duration > 0 ? (w.time - t.start) / t.duration : 1);
    window.__smoke = s;
    const moments = {
      // A Grave Knight's heavy (crimson) telegraph near the player, early-to-mid wind-up.
      // (Not under the dust of a fresh Earthsplitter or a leap landing, so the decal itself is judged.)
      heavy: (w, p) => !(s.earthWorld === w && w.time - s.earthAt < 2)
        && !(p.action && (/leap|earth/.test(p.action.spec.id) || p.action.spec.anim === 'attack3' || p.action.spec.anim === 'spin'))
        && w.telegraphs.some((t) => t.danger === 'heavy' && /Knight/.test((w.get(t.ownerId) || {}).name || '')
        && Math.hypot(t.pos.x - p.pos.x, t.pos.y - p.pos.y) < 7 && (w.time - t.start) / t.duration > 0.3 && (w.time - t.start) / t.duration < 0.65),
      // Any enemy telegraph threatening the player, mid wind-up.
      tele: (w, p) => w.time > 4 && w.telegraphs.some((t) => t.team === 'enemy' && Math.hypot(t.pos.x - p.pos.x, t.pos.y - p.pos.y) < 3.5
        && (w.time - t.start) / t.duration > 0.3 && (w.time - t.start) / t.duration < 0.75),
      // A lateral Grave Cleave sweep just past its hit marker (0.42–0.45): the slash ribbon is drawn.
      swing: (w, p) => !!p.action && (p.action.spec.anim === 'attack1' || p.action.spec.anim === 'attack2')
        && p.action.t / p.action.duration > 0.5 && p.action.t / p.action.duration < 0.68
        && w.entities.some((e) => e.kind === 'enemy' && e.alive && Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y) < 3),
      leap: (w, p) => !!p.action && p.action.spec.anim === 'leap' && p.action.t / p.action.duration > 0.25 && p.action.t / p.action.duration < 0.55,
      gale: (w, p) => !!p.action && p.action.spec.anim === 'spin' && p.action.t > 0.12,
      // The fissure as its far segments erupt (eruption from 0.5 s, segments over 0.3 s).
      // Only an Earthsplitter that hit something (one cast into a wall leaves almost no fissure).
      // (The eruption marker scales with attack speed — Wrath makes it ~0.42–0.5 s — then 0.3 s of
      // segments.) Only a fissure with room to run: one cast into a nearby wall is a stub.
      fissure: (w, p) => {
        if (s.earthWorld !== w || s.earthAt < 0 || w.time - s.earthAt < 0.62 || w.time - s.earthAt > 0.95) return false;
        const list = p.data['revenant.fissures'];
        return Array.isArray(list) && list.some((f) => f.segLen * 4 >= 3);
      },
      // A wave close-up: two or more foes within reach of the Revenant while fighting.
      // (One foe in reach, another closing in; wave 2 is the fallback when wave 1 never bunches up.)
      close: (w, p) => {
        if (w.director.phase !== 'fighting' || w.director.wave > 2 || w.time < 4.5) return false;
        let reach = 0, near = 0;
        for (const e of w.entities) {
          if (e.kind !== 'enemy' || !e.alive || e.vis.anim === 'rise') continue;
          const d = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y);
          if (d < 2.4) reach++;
          if (d < 5) near++;
        }
        return reach >= 1 && near >= 2;
      },
    };
    // A husk claw in the first frames of its wind-up, near the player (D3: the decal and the on-body
    // pre-tell must read from the first frame).
    moments.huskEarly = (w, p) => w.director.phase === 'fighting' && w.telegraphs.some((t) => huskTele(w, t)
      && prog(w, t) > 0.03 && prog(w, t) < 0.16 && Math.hypot(t.pos.x - p.pos.x, t.pos.y - p.pos.y) < 3.5);
    // A husk claw about to land on the player who could roll through it (staged perfect dodge).
    moments.clawLate = (w, p) => !p.action && p.player.dodgeCharges >= 1 && w.telegraphs.some((t) => huskTele(w, t)
      && prog(w, t) > 0.74 && prog(w, t) < 0.95 && inShape(t, p.pos.x, p.pos.y));
    // A riposte armed a few frames ago (its gold rim / ring / text have started).
    moments.riposte = (w, p) => {
      const r = s.ripostes[s.ripostes.length - 1];
      return !!r && r.world === w && r.phase === 'ready' && w.time - r.t > 0.12 && w.time - r.t < 0.6 && p.data['riposte.until'] > w.time;
    };
    // The riposte cleave just landed (gold slash).
    moments.riposteSpent = (w) => {
      const r = s.ripostes[s.ripostes.length - 1];
      return !!r && r.world === w && r.phase === 'spent' && w.time - r.t > 0.02 && w.time - r.t < 0.25;
    };
    // A blow on the player a moment ago: its red-orange number is rising.
    moments.playerHit = (w) => s.playerHitWorld === w && s.playerHitAt >= 0 && w.time - s.playerHitAt > 0.1 && w.time - s.playerHitAt < 0.3;
    // Sundering Slam landed on something a moment ago: the hot crack web and the dust / shock ring.
    moments.slamCrack = (w) => s.slamHitWorld === w && s.slamHitAt >= 0 && w.time - s.slamHitAt > 0.1 && w.time - s.slamHitAt < 0.3;
    // At Ascendant the sweep usually kills what it hits by the time the ribbon shows: any foe nearby.
    moments.ascSwing = (w, p) => w.director.phase === 'fighting' && !!p.action
      && (p.action.spec.anim === 'attack1' || p.action.spec.anim === 'attack2')
      && p.action.t / p.action.duration > 0.47 && p.action.t / p.action.duration < 0.8;
    // Effect time (s) a held moment still gets before the screenshot: past the first pop of a number /
    // flash; for the slam, past the impact flash so the cooling crack web is what is seen.
    const FX_HOLD = { riposte: 0.15, riposteSpent: 0.12, slamCrack: 0.4 };
    const checkMoments = () => {
      const hc = window.__hc;
      const w = hc && hc.world;
      const p = w && w.player();
      if (!s.want.size || s.frozen || !p || !p.alive || hc.game.mode !== 'playing') return;
      for (const name of s.want) {
        if (!moments[name] || !moments[name](w, p)) continue;
        s.want.delete(name);
        s.frozen = name;
        s.frozenAt = w.time;
        s.fxBudget = FX_HOLD[name] ?? 0.1;
        // The stepper runs no further step this frame; held (up to 20 s of real time) until the test
        // calls releaseFreeze() after its screenshot (a slow software frame plus a DPR-3 screenshot can
        // take several seconds, and a moment must not run on while it is being filmed).
        w.hitstop = Math.max(w.hitstop, 20);
        break;
      }
    };
    // Checked after every simulation step (a software-rendered frame runs ~15 steps, longer than a
    // whole sweep at Ascendant attack speed): wrap the shell's per-step callback, read each frame.
    const g = window.__hc.game;
    const step = g.stepOnce;
    g.stepOnce = () => { step(); checkMoments(); };
    // While a moment is held, effects (numbers, ribbons, rings, particles) are held too: the renderer
    // gets a zero frame time, so the screenshot shows the moment as it was, not effects that faded
    // during the slow software frames and the DPR-3 screenshot.
    const r = g.renderer;
    const render = r.render;
    // (A held moment first gets 0.1 s of effect time, so a just-spawned number or ring is past its
    // initial pop when filmed.)
    r.render = function (world, alpha, dt) {
      if (!s.frozen) return render.call(this, world, alpha, dt);
      const d = Math.max(0, Math.min(dt, 0.1, s.fxBudget)); // (the renderer clamps a frame to 0.1 s)
      s.fxBudget -= d;
      return render.call(this, world, alpha, d);
    };
    const rec = (t) => {
      if (s.rafOn) s.raf.push(t);
      const bannerEl = document.querySelector('.hc-banner.is-on');
      const bannerText = bannerEl ? bannerEl.textContent : null;
      if (bannerText !== s.bannerText) { s.bannerText = bannerText; s.bannerSince = performance.now(); }
      requestAnimationFrame(rec);
    };
    requestAnimationFrame(rec);
  }
  const s = window.__smoke;
  const w = window.__hc && window.__hc.world;
  if (w && s.hooked !== w) {
    s.hooked = w;
    s.casts = [];
    s.kills = [];
    s.earthAt = -1;
    s.earthHitAt = -1;
    s.frozen = null; // a freeze left pending in the previous run belongs to that run
    s.playerHitAt = -1;
    s.slamHitAt = -1;
    // Record riposte FX and the "Riposte" text as the sim emits them (the shell drains them per frame).
    const emit = w.emitFx;
    w.emitFx = function (ev) {
      if (ev && ev.type === 'riposte') s.ripostes.push({ phase: ev.phase, t: w.time, until: ev.until, world: w });
      if (ev && ev.type === 'text' && /^riposte!?$/i.test(ev.text || '')) s.riposteTexts++;
      return emit.call(this, ev);
    };
    const firstHit = new Map();
    w.events.on('abilityCast', (e) => {
      s.casts.push({ id: e.abilityId, t: w.time });
      if (e.abilityId === 'earthsplitter') { s.earthAt = w.time; s.earthWorld = w; }
    });
    w.events.on('hitLanded', (e) => {
      if (e.target.kind === 'player' && e.result && e.result.total > 0) { s.playerHitAt = w.time; s.playerHitWorld = w; }
      if (e.source.kind !== 'player') return;
      if (e.source.action && e.source.action.spec.anim === 'attack3') { s.slamHitAt = w.time; s.slamHitWorld = w; }
      if (e.source.action && /cleave/.test(e.source.action.spec.id)) {
        s.cleaveHits.push({ t: w.time, crit: !!(e.result && e.result.crit), world: w });
        if (s.cleaveHits.length > 64) s.cleaveHits.shift();
      }
      if (!firstHit.has(e.target.id)) firstHit.set(e.target.id, w.time);
      if (s.earthWorld === w && w.time - s.earthAt > 0.3 && w.time - s.earthAt < 0.95) s.earthHitAt = w.time;
    });
    w.events.on('killed', (e) => {
      if (e.target.kind !== 'enemy') return;
      const hit = firstHit.has(e.target.id) ? firstHit.get(e.target.id) : w.time;
      s.kills.push({ name: e.target.name, t: w.time, ttk: w.time - hit });
    });
  }
  return true;
}

/** Ask the page to freeze on these moments (see installRecorders). */
export function wantMoments(names) {
  for (const n of names) window.__smoke.want.add(n);
  return [...window.__smoke.want];
}

/** Resolves once a held moment has used its effect-time budget (see installRecorders), max ~4 s. */
export async function fxSettled() {
  const until = performance.now() + 4000;
  while (window.__smoke && window.__smoke.fxBudget > 1e-6 && performance.now() < until) {
    await new Promise((r) => requestAnimationFrame(() => r()));
  }
  await new Promise((r) => requestAnimationFrame(() => r()));
  return true;
}

/** End a freeze after its screenshot (the simulation resumes on the next frame). */
export function releaseFreeze() {
  const s = window.__smoke;
  const w = window.__hc && window.__hc.world;
  s.frozen = null;
  if (w) w.hitstop = 0;
  return true;
}

/** Start / stop recording rAF timestamps; stop returns the deltas (ms). */
export function rafRecording(on) {
  const s = window.__smoke;
  if (on) { s.raf = []; s.rafOn = true; return []; }
  s.rafOn = false;
  const d = [];
  for (let i = 1; i < s.raf.length; i++) d.push(s.raf[i] - s.raf[i - 1]);
  return d;
}

/** Compact snapshot of the run for the bot and the assertions. */
export function snapshot() {
  const hc = window.__hc;
  const g = hc.game;
  const w = hc.world;
  const base = { mode: g.mode, scheme: g.input.scheme };
  if (!w) return base;
  const p = w.player();
  const toS = (pos) => { const s = g.renderer.worldToScreen(pos); return { x: s.x, y: s.y }; };
  const d = w.director;
  const out = {
    ...base,
    time: w.time, phase: d.phase, wave: d.wave, alive: d.enemiesAlive, remaining: d.enemiesRemainingInWave,
    telegraphs: w.telegraphs.length, hitstop: w.hitstop,
    casts: window.__smoke ? window.__smoke.casts.map((c) => c.id) : [],
    frozen: window.__smoke ? window.__smoke.frozen : null,
    killLog: window.__smoke ? window.__smoke.kills.slice() : [],
  };
  if (!p) return out;
  let nearest = null;
  let nd = Infinity;
  let close = 0;
  const enemies = [];
  for (const e of w.entities) {
    if (e.kind !== 'enemy' || !e.alive || e.remove) continue;
    const dist = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y);
    enemies.push({ id: e.id, x: e.pos.x, y: e.pos.y, anim: e.vis.anim });
    if (dist < 2.8) close++;
    if (dist < nd) { nd = dist; nearest = e; }
  }
  // The player's telegraph danger: any enemy telegraph whose centre is within 3 u.
  let danger = false;
  const teles = [];
  for (const t of w.telegraphs) {
    const d = Math.hypot(t.pos.x - p.pos.x, t.pos.y - p.pos.y);
    if (t.team === 'enemy' && d < 3) danger = true;
    if (t.team !== 'enemy') continue;
    const owner = w.get(t.ownerId);
    teles.push({ danger: t.danger, prog: t.duration > 0 ? (w.time - t.start) / t.duration : 1, d, owner: owner ? owner.name : '' });
  }
  const st = p.player;
  const a = p.action;
  return {
    ...out,
    player: {
      x: p.pos.x, y: p.pos.y, s: toS(p.pos), alive: p.alive, hp: p.health.hp, hpMax: p.health.max,
      rage: p.resource ? p.resource.current : 0, potions: st.potionCharges, dodgeCharges: st.dodgeCharges,
      action: a ? { id: a.spec.id, anim: a.spec.anim, prog: a.duration > 0 && Number.isFinite(a.duration) ? a.t / a.duration : 0 } : null,
      slots: st.slots.map((sl) => (sl ? { id: sl.abilityId, cd: sl.cooldown } : null)),
      stats: { ...st.stats },
      targetId: st.targetId,
    },
    target: nearest ? { id: nearest.id, name: nearest.name, x: nearest.pos.x, y: nearest.pos.y, s: toS(nearest.pos), d: nd } : null,
    centre: toS({ x: 13, y: 13 }),
    close, danger, enemies, teles,
    // Inlined (page.evaluate serialises this function alone): the shown announcement banner.
    banner: (() => {
      const el = document.querySelector('.hc-banner.is-on');
      if (!el) return null;
      const b = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (b.height <= 0 || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return null;
      const age = window.__smoke && window.__smoke.bannerSince ? performance.now() - window.__smoke.bannerSince : 0;
      return { text: (el.textContent || '').trim().slice(0, 60), top: b.top, bottom: b.bottom, vh: innerHeight, age };
    })(),
  };
}

/** The HUD announcement banner while it is shown: its text and rectangle (CSS points), else null. */
export function bannerRect() {
  const el = document.querySelector('.hc-banner.is-on');
  if (!el) return null;
  const b = el.getBoundingClientRect();
  if (b.height <= 0 || getComputedStyle(el).visibility === 'hidden' || Number(getComputedStyle(el).opacity) < 0.05) return null;
  return { text: (el.textContent || '').trim().slice(0, 60), top: b.top, bottom: b.bottom, left: b.left, right: b.right, vh: innerHeight };
}

/** Centres of the on-screen controls (touch layer) and HUD rectangles, in CSS points. */
export function layoutRects() {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, cx: b.left + b.width / 2, cy: b.top + b.height / 2 }; };
  const q = (sel) => document.querySelector(sel);
  const abilities = [...document.querySelectorAll('.hc-ctl--ability')].map(r);
  const hud = {};
  for (const sel of ['.hc-vitals', '.hc-wave', '.hc-target', '.hc-dps']) {
    const el = q(sel);
    if (el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden') hud[sel] = r(el);
  }
  return {
    attack: r(q('.hc-ctl--attack')), abilities, dodge: r(q('.hc-ctl--dodge')), potion: r(q('.hc-ctl--potion')), pause: r(q('.hc-ctl--pause')),
    usable: [...document.querySelectorAll('.hc-ctl--ability')].map((el) => !el.classList.contains('is-unusable') && !el.classList.contains('is-empty')),
    hud,
  };
}
