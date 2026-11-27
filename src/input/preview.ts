/**
 * Dev-only preview of the input layer (served at /input-preview.html; never imported by the game).
 *
 * A flat isometric floor, a stand-in player that walks with intent.move, a fake ControlsView with
 * Revenant-like cooldowns / Rage / dodge charges / potion charges, and drawings of aim previews,
 * ability casts and target taps. Query params: left=1, scale=0.8..1.3, opacity=0.3..1, island=1
 * (simulates iPhone Dynamic Island insets). `window.__hcInput` exposes a log for automated checks.
 */
import { DEFAULT_SETTINGS, type CameraView, type ControlsView, type ScreenPoint, type Settings } from '../app/contracts';
import type { Vec2 } from '../core/math';
import type { InputIntent } from '../sim/types';
import { InputManager } from './InputManager';
import type { AimPreview } from './types';

const ISO_X = 32, ISO_Y = 16, MAP = 24;

class PreviewCamera implements CameraView {
  x = MAP / 2; y = MAP / 2; zoom = 1.25; w = 852; h = 393;
  worldToScreen(p: Vec2, z = 0): ScreenPoint {
    return {
      x: (p.x - p.y - (this.x - this.y)) * ISO_X * this.zoom + this.w / 2,
      y: ((p.x + p.y - (this.x + this.y)) * ISO_Y - z * 32) * this.zoom + this.h / 2,
    };
  }
  screenToWorld(p: ScreenPoint): Vec2 {
    const a = (p.x - this.w / 2) / (ISO_X * this.zoom) + (this.x - this.y);
    const b = (p.y - this.h / 2) / (ISO_Y * this.zoom) + (this.x + this.y);
    return { x: (a + b) / 2, y: (b - a) / 2 };
  }
  screenDirToWorld(d: ScreenPoint): Vec2 {
    const a = d.x / ISO_X, b = d.y / ISO_Y;
    const wx = (a + b) / 2, wy = (b - a) / 2, l = Math.hypot(wx, wy);
    return l > 1e-9 ? { x: wx / l, y: wy / l } : { x: 0, y: 0 };
  }
  unitsPerPoint(): number { return 1 / (Math.hypot(ISO_X, ISO_Y) * this.zoom); }
}

interface Ability { id: string; name: string; aim: 'none' | 'direction' | 'location'; range: number; cd: number; cost: number; left: number }
interface Mark { kind: 'select' | 'fissure' | 'leap'; at: Vec2; to: Vec2; t: number }
interface LogEntry { t: number; type: string; detail?: unknown }

const params = new URLSearchParams(location.search);
const settings: Settings = {
  ...DEFAULT_SETTINGS,
  leftHanded: params.get('left') === '1',
  controlScale: Number(params.get('scale') ?? DEFAULT_SETTINGS.controlScale),
  controlOpacity: Number(params.get('opacity') ?? DEFAULT_SETTINGS.controlOpacity),
};

const root = document.getElementById('game') as HTMLDivElement;
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
const readout = document.getElementById('readout') as HTMLDivElement;
const menu = document.getElementById('menu') as HTMLDivElement;
const cam = new PreviewCamera();
const input = new InputManager(root, settings);
input.setCamera(cam);

const player = { pos: { x: MAP / 2, y: MAP / 2 }, facing: { x: 1, y: 0 } };
const abilities: Ability[] = [
  { id: 'ruinous_leap', name: 'Ruinous Leap', aim: 'location', range: 7, cd: 7, cost: 0, left: 0 },
  { id: 'reaping_gale', name: 'Reaping Gale', aim: 'none', range: 0, cd: 0.5, cost: 15, left: 0 },
  { id: 'earthsplitter', name: 'Earthsplitter', aim: 'direction', range: 8, cd: 9, cost: 35, left: 0 },
];
const state = { rage: 40, lastRage: 0, swing: 0, dodge: 2, dodgeT: 0, potion: 3, potionFill: 0, time: 0 };
const marks: Mark[] = [];
let preview: AimPreview | null = null;
const log: LogEntry[] = [];
const flags = { simultaneous: false, samples: 0, maxTouchesMove: 0 };
const pushLog = (type: string, detail?: unknown): void => { log.push({ t: Math.round(state.time * 1000), type, detail }); if (log.length > 400) log.shift(); };

input.onAimPreview = (p) => {
  const before = preview;
  preview = p ? { ...p, origin: { ...p.origin }, dir: { ...p.dir } } : null;
  // Log starts, ends and valid/cancel flips (not every move).
  if (!p) pushLog('preview-end');
  else if (!before || before.valid !== p.valid) pushLog('preview', { shape: p.shape, valid: p.valid, length: +p.length.toFixed(2) });
};
input.onButton = (kind) => pushLog('button', kind);
input.onPause = () => { pushLog('pause'); setPaused(true); };

function setPaused(p: boolean): void {
  menu.classList.toggle('open', p);
  input.setEnabled(!p);
}
(document.getElementById('resume') as HTMLButtonElement).addEventListener('click', () => setPaused(false));

const view: ControlsView = {
  slots: abilities.map((a) => ({ abilityId: a.id, icon: a.id, name: a.name, cooldownFrac: 0, cooldownLeft: 0, usable: true, aim: a.aim, range: a.range })) as ControlsView['slots'],
  dodge: { charges: 2, max: 2, rechargeFrac: 0 },
  potion: { charges: 3, max: 3, fill: 0 },
  resourceFrac: 0,
};

const round = (v: Vec2 | null): Vec2 | null => (v ? { x: +v.x.toFixed(3), y: +v.y.toFixed(3) } : null);

/** Log every edge exactly as sample() reported it (before any fake-game rules such as cooldowns). */
function logEdges(intent: InputIntent): void {
  if (intent.attackPressed) pushLog('attack');
  for (let i = 0; i < 3; i++) if (intent.abilityPressed[i]) pushLog('ability', { slot: i, aim: round(intent.abilityAim[i]) });
  if (intent.dodgePressed) pushLog('dodge');
  if (intent.potionPressed) pushLog('potion');
  if (intent.selectAt) pushLog('select', round(intent.selectAt));
}

function applyIntent(intent: InputIntent, dt: number): void {
  logEdges(intent);
  player.pos.x = Math.min(MAP - 1, Math.max(1, player.pos.x + intent.move.x * 5 * dt));
  player.pos.y = Math.min(MAP - 1, Math.max(1, player.pos.y + intent.move.y * 5 * dt));
  const face = intent.aim ?? (Math.hypot(intent.move.x, intent.move.y) > 0.05 ? intent.move : null);
  if (face) { const l = Math.hypot(face.x, face.y); player.facing = { x: face.x / l, y: face.y / l }; }

  if (intent.attackPressed || intent.attackHeld) {
    state.swing -= dt;
    if (intent.attackPressed || state.swing <= 0) { state.swing = 0.48; state.rage = Math.min(100, state.rage + 6); state.lastRage = state.time; }
  } else state.swing = 0;
  if (state.time - state.lastRage > 3) state.rage = Math.max(0, state.rage - 8 * dt);

  abilities.forEach((a, i) => {
    a.left = Math.max(0, a.left - dt);
    if (intent.abilityPressed[i] && a.left <= 0 && state.rage >= a.cost) {
      state.rage -= a.id === 'reaping_gale' ? 0 : a.cost;
      a.left = a.cd;
      const aim = intent.abilityAim[i];
      const dir = aim && Math.hypot(aim.x, aim.y) > 1e-6 ? aim : null;
      if (a.id === 'ruinous_leap') {
        const dist = dir ? Math.hypot(dir.x, dir.y) * a.range : 5;
        const d = dir ? { x: dir.x / Math.hypot(dir.x, dir.y), y: dir.y / Math.hypot(dir.x, dir.y) } : player.facing;
        const from = { ...player.pos };
        player.pos = { x: Math.min(MAP - 1, Math.max(1, from.x + d.x * dist)), y: Math.min(MAP - 1, Math.max(1, from.y + d.y * dist)) };
        marks.push({ kind: 'leap', at: from, to: { ...player.pos }, t: state.time });
      } else if (a.id === 'earthsplitter') {
        const d = dir ?? player.facing;
        marks.push({ kind: 'fissure', at: { ...player.pos }, to: { x: player.pos.x + d.x * a.range, y: player.pos.y + d.y * a.range }, t: state.time });
      }
      pushLog('cast', { slot: i });
    }
  });
  if (intent.abilityHeld[1] && state.rage > 0) state.rage = Math.max(0, state.rage - 18 * dt);

  if (intent.dodgePressed && state.dodge > 0) {
    state.dodge--;
    const d = Math.hypot(intent.move.x, intent.move.y) > 0.1 ? intent.move : player.facing;
    const l = Math.hypot(d.x, d.y);
    player.pos.x = Math.min(MAP - 1, Math.max(1, player.pos.x + (d.x / l) * 4.2));
    player.pos.y = Math.min(MAP - 1, Math.max(1, player.pos.y + (d.y / l) * 4.2));
  }
  if (state.dodge < 2) { state.dodgeT += dt / 1.6; if (state.dodgeT >= 1) { state.dodge++; state.dodgeT = 0; } } else state.dodgeT = 0;
  if (intent.potionPressed && state.potion > 0) state.potion--;
  if (state.potion < 3) { state.potionFill += dt * 0.08; if (state.potionFill >= 1) { state.potion++; state.potionFill = 0; } }
  if (intent.selectAt) marks.push({ kind: 'select', at: intent.selectAt, to: intent.selectAt, t: state.time });
}

function updateView(): void {
  abilities.forEach((a, i) => {
    const s = view.slots[i];
    s.cooldownLeft = a.left;
    s.cooldownFrac = a.cd > 0 ? a.left / a.cd : 0;
    s.usable = a.left <= 0 && state.rage >= a.cost;
  });
  view.resourceFrac = state.rage / 100;
  view.dodge.charges = state.dodge;
  view.dodge.rechargeFrac = state.dodgeT;
  view.potion.charges = state.potion;
  view.potion.fill = state.potionFill;
}

function groundPath(c: Vec2, r: number): void {
  ctx.beginPath();
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const p = cam.worldToScreen({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  }
}

function draw(): void {
  const w = cam.w, h = cam.h;
  ctx.fillStyle = '#0b0a0d';
  ctx.fillRect(0, 0, w, h);
  for (let ty = 0; ty < MAP; ty++) for (let tx = 0; tx < MAP; tx++) {
    const c = [cam.worldToScreen({ x: tx, y: ty }), cam.worldToScreen({ x: tx + 1, y: ty }), cam.worldToScreen({ x: tx + 1, y: ty + 1 }), cam.worldToScreen({ x: tx, y: ty + 1 })];
    ctx.beginPath(); ctx.moveTo(c[0].x, c[0].y); for (let i = 1; i < 4; i++) ctx.lineTo(c[i].x, c[i].y); ctx.closePath();
    ctx.fillStyle = (tx + ty) % 2 ? '#24211f' : '#2a2623'; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.stroke();
  }
  for (const m of marks) {
    const age = state.time - m.t, a = Math.max(0, 1 - age / 1.2);
    if (m.kind === 'select') { groundPath(m.at, 0.6); ctx.strokeStyle = `rgba(240,207,120,${a})`; ctx.lineWidth = 2; ctx.stroke(); }
    else { const p = cam.worldToScreen(m.at), q = cam.worldToScreen(m.to); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y);
      ctx.strokeStyle = m.kind === 'fissure' ? `rgba(255,122,42,${a})` : `rgba(184,212,255,${a})`; ctx.lineWidth = m.kind === 'fissure' ? 6 : 2; ctx.stroke(); }
  }
  ctx.lineWidth = 2;
  if (preview) {
    const p = preview;
    ctx.fillStyle = p.valid ? 'rgba(240,207,120,0.16)' : 'rgba(160,30,30,0.18)';
    ctx.strokeStyle = p.valid ? 'rgba(240,207,120,0.9)' : 'rgba(220,60,50,0.9)';
    if (p.shape === 'circle') {
      groundPath({ x: p.origin.x + p.dir.x * p.length, y: p.origin.y + p.dir.y * p.length }, p.radius); ctx.fill(); ctx.stroke();
    } else {
      const nx = -p.dir.y * p.radius, ny = p.dir.x * p.radius, e = { x: p.origin.x + p.dir.x * p.length, y: p.origin.y + p.dir.y * p.length };
      const q = [{ x: p.origin.x + nx, y: p.origin.y + ny }, { x: e.x + nx, y: e.y + ny }, { x: e.x - nx, y: e.y - ny }, { x: p.origin.x - nx, y: p.origin.y - ny }].map((v) => cam.worldToScreen(v));
      ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); for (let i = 1; i < 4; i++) ctx.lineTo(q[i].x, q[i].y); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
  const ps = cam.worldToScreen(player.pos), head = cam.worldToScreen(player.pos, 1.6);
  groundPath(player.pos, 0.45); ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill();
  ctx.strokeStyle = '#8b9098'; ctx.lineWidth = 10; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(ps.x, ps.y - 4); ctx.lineTo(head.x, head.y); ctx.stroke();
  const f = cam.worldToScreen({ x: player.pos.x + player.facing.x * 1.2, y: player.pos.y + player.facing.y * 1.2 });
  ctx.strokeStyle = '#b23a30'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ps.x, ps.y); ctx.lineTo(f.x, f.y); ctx.stroke();
}

function resize(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cam.w = root.clientWidth; cam.h = root.clientHeight;
  canvas.width = Math.round(cam.w * dpr); canvas.height = Math.round(cam.h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const fmt = (v: Vec2 | null): string => (v ? `${v.x.toFixed(2)},${v.y.toFixed(2)}` : '-');
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.time += dt;
  input.setPlayerAnchor(player.pos);
  input.setPlayerScreenPos(cam.worldToScreen(player.pos));
  const intent = input.sample();
  flags.samples++;
  const moving = Math.hypot(intent.move.x, intent.move.y) > 0.05;
  if (moving && intent.attackHeld && preview) flags.simultaneous = true;
  applyIntent(intent, dt);
  cam.x += (player.pos.x - cam.x) * Math.min(1, dt * 6);
  cam.y += (player.pos.y - cam.y) * Math.min(1, dt * 6);
  updateView();
  input.updateControls(view);
  draw();
  readout.textContent = `scheme ${input.scheme}  move ${fmt(intent.move)}  aim ${fmt(intent.aim)}  atk ${intent.attackHeld ? 'HELD' : '-'}  ` +
    `hold ${intent.abilityHeld.map((b) => (b ? 1 : 0)).join('')}  rage ${state.rage.toFixed(0)}\n` +
    `preview ${preview ? `${preview.shape} ${preview.valid ? 'valid' : 'CANCEL'} len ${preview.length.toFixed(1)}` : '-'}  last ${log.length ? log[log.length - 1].type : '-'}`;
  (window as unknown as { __hcInput: unknown }).__hcInput = { log, flags, intent, preview, scheme: input.scheme, player: { ...player.pos }, state };
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ── dev toolbar (outside the game layer) ──
const dev = document.getElementById('dev') as HTMLDivElement;
function button(label: string, onClick: (b: HTMLButtonElement) => void, pressed?: () => boolean): void {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  const sync = (): void => { if (pressed) b.setAttribute('aria-pressed', String(pressed())); };
  b.addEventListener('click', () => { onClick(b); sync(); });
  sync();
  dev.appendChild(b);
}
let island = params.get('island') === '1';
function applyIsland(): void {
  for (const [k, v] of [['--hc-safe-left', '59px'], ['--hc-safe-right', '59px'], ['--hc-safe-bottom', '21px']]) {
    if (island) root.style.setProperty(k, v); else root.style.removeProperty(k);
  }
  input.applySettings(settings);
}
applyIsland();
button('LH', () => { settings.leftHanded = !settings.leftHanded; input.applySettings(settings); }, () => settings.leftHanded);
button('S-', () => { settings.controlScale = Math.max(0.8, +(settings.controlScale - 0.1).toFixed(2)); input.applySettings(settings); });
button('S+', () => { settings.controlScale = Math.min(1.3, +(settings.controlScale + 0.1).toFixed(2)); input.applySettings(settings); });
button('Op', () => { settings.controlOpacity = settings.controlOpacity > 0.5 ? 0.4 : 0.85; input.applySettings(settings); });
button('Island', () => { island = !island; applyIsland(); }, () => island);
button('Menu', () => setPaused(true));
