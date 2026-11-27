/**
 * In-page probes (serialised into the page by page.evaluate): read the running game through
 * window.__hc without changing it. The only instrumentation installed is a gameplay-event listener
 * that records ability casts and kills, and a requestAnimationFrame recorder for frame deltas.
 */

/** Install per-page recorders once (rAF timestamps) and per-world listeners (casts, kills). */
export function installRecorders() {
  if (!window.__smoke) {
    const s = { raf: [], rafOn: false, casts: [], kills: [], hooked: null };
    window.__smoke = s;
    const rec = (t) => { if (s.rafOn) s.raf.push(t); requestAnimationFrame(rec); };
    requestAnimationFrame(rec);
  }
  const s = window.__smoke;
  const w = window.__hc && window.__hc.world;
  if (w && s.hooked !== w) {
    s.hooked = w;
    s.casts = [];
    s.kills = [];
    const firstHit = new Map();
    w.events.on('abilityCast', (e) => s.casts.push({ id: e.abilityId, t: w.time }));
    w.events.on('hitLanded', (e) => { if (e.source.kind === 'player' && !firstHit.has(e.target.id)) firstHit.set(e.target.id, w.time); });
    w.events.on('killed', (e) => {
      if (e.target.kind !== 'enemy') return;
      const hit = firstHit.has(e.target.id) ? firstHit.get(e.target.id) : w.time;
      s.kills.push({ name: e.target.name, t: w.time, ttk: w.time - hit });
    });
  }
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
  for (const t of w.telegraphs) if (t.team === 'enemy' && Math.hypot(t.pos.x - p.pos.x, t.pos.y - p.pos.y) < 3) danger = true;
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
    close, danger, enemies,
  };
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
