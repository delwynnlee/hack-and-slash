/**
 * Dev-only preview of the UI layer (served at /ui-preview.html; never imported by the game).
 *
 * Paints a stand-in arena behind the real UiManager + HUD, driven by a hand-built World (no wave
 * director), so every screen and HUD state can be inspected and screenshotted on its own.
 *
 * Query parameters
 *   screen   title | pause | settings | howto | victory | defeat | hud   (default title)
 *   life     player life fraction 0..1 (default 0.72); barrier, rage likewise (0..1)
 *   phase    intro | fighting | intermission | victory | defeat (HUD wave counter)
 *   banner   text of an announcement shown on load (style via bstyle=wave|elite|victory|defeat|info)
 *   target   0 hides the target frame; elite=1 makes it elite; dummy=1 targets the training dummy
 *   dps=1    simulate hits on the training dummy;  fps=1 show the FPS counter
 *   left=1   left-handed layout;  island=1 simulate iPhone Dynamic Island safe areas (59 pt; island=62 for 62 pt)
 *   controls=1 mount the real touch controls (checks HUD / control overlap)
 *   install=1 force the iOS install hint;  record=1 results with a new record
 *   animate=1 drive life up and down to show the damage trail;  bare=1 hide the dev toolbar
 *   foes=1   stand-in enemy list for the sandbox while src/content/enemies.ts is still empty
 * M2 (stream E; preview data from ui/previewData.ts: real rollItem items, real compares, a stand-in profile):
 *   screen   inventory | cytitle | cyresults | cydefeat | cyhud | cypause | loot (Settings → Loot) | devtests
 *   bag=N    items in the bag (default 34);  chip=worn|weapons|armour|jewellery;  sel=K select bag cell K
 *   via=pause|bag (inventory; default bag = newest unseen Magic+ preselected);  failing=1 saves failing
 *   icons=0  no icon provider (category silhouettes);  iconDelay=MS  icons arrive late (cold-cache check)
 *   lv=N     hero level (default 6);  nohero=1  title without a hero;  recovered=N  recovered items
 *   toasts=1 (cyhud) sample pickup toasts;  sealed=0 (cyhud) between encounters
 *   fill=rare  every bag item a Courtyard Rare (item level 4–6, every base; weapons compare against the worn Magic)
 *   elitename=…  (cyhud) the targeted elite's name (default "Frenzied Grave Knight")
 * `window.__hcUi` exposes the manager, the world and a log of callbacks for automated checks, and `fitCheck()`
 * (inventory screen): selects every bag item in turn and reports where its last affix row ends against the tooltip's
 * visible bottom less the 18 pt scroll fade (TEST_PLAN tooltip pre-check; fix round 2 UI-2), and `hudCheck()`
 * (cyhud): the horizontal gap between the room label and the target name ink (fix round 2 UI-1).
 */
import type { Settings } from '../app/contracts';
import { InputManager } from '../input/InputManager';
import { applyRun, defaultRecords } from '../persist/records';
import { loadSettings } from '../persist/settings';
import { emptyMap, makeEntity, World } from '../sim/world';
import { ENEMIES } from '../content/enemies';
import type { DirectorState, EnemyBehaviour, EnemyDef, Entity, FxEvent, PlayerState, Rarity, StatusInstance } from '../sim/types';
import { UiManager, type RunSummary } from './UiManager';
import { m2CallbackStubs } from './callbackStubs';
import { previewProfile, PreviewIcons } from './previewData';
import type { PreviewFeatureRow } from '../app/contracts';
import type { DungeonHudState } from '../sim/types';
import '../style.css';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => {
  const v = Number(q.get(k));
  return q.has(k) && Number.isFinite(v) ? v : d;
};
const flag = (k: string): boolean => q.get(k) === '1';

if (q.has('island') && q.get('island') !== '0') {
  // island=1: 59 pt side insets (6.1" class); island=62: the iPhone 17 Pro's 62 pt (SPEC §7.1 reference sizes).
  const side = q.get('island') === '1' ? 59 : num('island', 59);
  const r = document.documentElement.style;
  r.setProperty('--hc-safe-left', `${side}px`);
  r.setProperty('--hc-safe-right', `${side}px`);
  r.setProperty('--hc-safe-bottom', '21px');
}

// ───────── stand-in arena backdrop ─────────
const canvas = document.createElement('canvas');
document.getElementById('game')?.appendChild(canvas);
function paintArena(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = window.innerWidth, h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const c = canvas.getContext('2d');
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = '#0d0b0a';
  c.fillRect(0, 0, w, h);
  const tw = 64, th = 32;
  for (let gy = -12; gy < 30; gy++) {
    for (let gx = -12; gx < 30; gx++) {
      const sx = (gx - gy) * tw / 2 + w / 2, sy = (gx + gy) * th / 2 - h * 0.35;
      if (sx < -tw || sx > w + tw || sy < -th || sy > h + th) continue;
      const shade = 28 + ((gx * 7 + gy * 13) % 9) * 2;
      c.fillStyle = `rgb(${shade + 6},${shade + 2},${shade - 2})`;
      c.beginPath();
      c.moveTo(sx, sy); c.lineTo(sx + tw / 2, sy + th / 2); c.lineTo(sx, sy + th); c.lineTo(sx - tw / 2, sy + th / 2);
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.35)';
      c.stroke();
    }
  }
  const glow = (x: number, y: number, r: number, col: string): void => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  };
  glow(w * 0.22, h * 0.3, 160, 'rgba(255,140,60,0.35)');
  glow(w * 0.8, h * 0.62, 180, 'rgba(255,120,50,0.3)');
  glow(w * 0.5, h * 0.5, 120, 'rgba(255,230,200,0.12)');
  const figure = (x: number, y: number, s: number, col: string): void => {
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.beginPath(); c.ellipse(x, y, 16 * s, 7 * s, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = col;
    c.fillRect(x - 7 * s, y - 40 * s, 14 * s, 38 * s);
    c.beginPath(); c.arc(x, y - 46 * s, 7 * s, 0, Math.PI * 2); c.fill();
  };
  figure(w * 0.5, h * 0.55, 1.1, '#6b5f52');
  figure(w * 0.62, h * 0.45, 0.9, '#4a5040');
  figure(w * 0.4, h * 0.62, 0.9, '#4a5040');
  figure(w * 0.66, h * 0.66, 0.9, '#4a5040');
  const v = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.75)');
  c.fillStyle = v; c.fillRect(0, 0, w, h);
}
paintArena();
window.addEventListener('resize', paintArena);

// ───────── stand-in world ─────────
const world = new World(emptyMap(24, 24), 7);
const status = (id: StatusInstance['id'], stacks: number, remaining: number, duration: number): StatusInstance =>
  ({ id, sourceId: null, stacks, remaining, duration, magnitude: 1, tickTimer: 0 });

const playerState: PlayerState = {
  classId: 'revenant', level: 15, powerTier: 'risen', primaryId: 'grave_cleave',
  slots: [null, null, null], comboStep: 0, comboTimer: 0, dodgeCharges: 2, dodgeMax: 2, dodgeRecharge: 0,
  potionCharges: 3, potionMax: 3, potionFill: 0, targetId: null, explicitTargetUntil: 0, buffered: null,
  stats: { kills: 0, damageDealt: 0, damageTaken: 0, highestHit: 0, potionsUsed: 0, dodges: 0 },
};
const maxLife = 420;
const player = world.spawn(makeEntity(world, {
  kind: 'player', team: 'player', name: 'Revenant', pos: { x: 12, y: 12 },
  health: { hp: maxLife * num('life', 0.72), max: maxLife, barrier: maxLife * num('barrier', 0), lastDamagedAt: 0 },
  resource: { kind: 'rage', current: 100 * num('rage', 0.45), max: 100, lastGainAt: 0 },
  player: playerState,
  statuses: q.has('pstatus') ? [status('burn', 1, 1.4, 2)] : [],
}));
const elite = flag('elite');
const foe = world.spawn(makeEntity(world, {
  kind: 'enemy', team: 'enemy', name: elite ? q.get('elitename') ?? 'Frenzied Grave Knight' : 'Grave Knight', pos: { x: 14, y: 12 },
  health: { hp: elite ? 180 : 74, max: elite ? 300 : 120, barrier: 0, lastDamagedAt: 0 },
  statuses: [status('bleed', 3, 2.1, 3), status('vulnerable', 1, 3.2, 4), status('slow', 1, 0.8, 2)],
  vis: { rig: 'grave_knight', anim: 'idle', animStart: 0, animDur: 1, hitFlash: 0, tint: null, scale: 1, elite, equipment: {} },
}));
const dummy = world.spawn(makeEntity(world, {
  kind: 'dummy', team: 'enemy', name: 'Training Dummy', pos: { x: 10, y: 14 },
  health: { hp: Infinity, max: Infinity, barrier: 0, lastDamagedAt: 0 },
}));
playerState.targetId = q.get('target') === '0' ? null : flag('dummy') ? dummy.id : foe.id;
// The target frame only shows the training dummy when the player selected it (see hud/targetRule.ts).
if (flag('dummy')) playerState.explicitTargetUntil = Infinity;

const phase = (q.get('phase') ?? 'fighting') as DirectorState['phase'];
Object.assign(world.director, { phase, wave: phase === 'intro' ? 0 : 4, totalWaves: 10, countdown: 3, enemiesAlive: 4, enemiesRemainingInWave: 4, dummyDps: 0 });

// ───────── sandbox content ─────────
// foes=1 fills an empty ENEMIES table (before the enemies workstream lands) with display-only stand-ins
// so the pause menu's summoning grid can be inspected. Only this dev page does this.
if (flag('foes') && Object.keys(ENEMIES).length === 0) {
  const sample: [string, string, EnemyBehaviour][] = [
    ['husk', 'Husk', 'swarmer'], ['grave_knight', 'Grave Knight', 'guardian'], ['ash_cultist', 'Ash Cultist', 'caster'],
    ['gorehound', 'Gorehound', 'charger'], ['bone_caller', 'Bone Caller', 'summoner'], ['training_dummy', 'Training Dummy', 'dummy'],
  ];
  for (const [id, name, behaviour] of sample) ENEMIES[id] = { id, name, behaviour } as EnemyDef;
}

// ───────── UI ─────────
interface LogEntry { t: number; type: string; detail?: unknown }
const log: LogEntry[] = [];
const push = (type: string, detail?: unknown): void => { log.push({ t: Math.round(performance.now()), type, detail }); };
let settings: Settings = { ...loadSettings() };
if (q.has('left')) settings.leftHanded = flag('left');
if (q.has('fps')) settings.showFps = flag('fps');
if (flag('install')) {
  try { localStorage.removeItem('hc.ui.installHintDismissed'); } catch { /* storage blocked: the hint simply stays hidden */ }
}

// M2 preview profile and feature rows.
const profile = previewProfile({
  level: num('lv', 6), bag: num('bag', 34), saveHealth: flag('failing') ? 'failing' : 'ok', recovered: num('recovered', 0),
  fill: (q.get('fill') as Rarity | null) ?? undefined,
});
const noHero = flag('nohero');
let courtyardOptIn = q.get('courtyard') !== '0';
const featureRows = (): PreviewFeatureRow[] => [
  { id: 'courtyard', label: 'Courtyard Spoils', state: 'preview', optedIn: courtyardOptIn, enabled: courtyardOptIn },
  { id: 'manifestIcons', label: 'Generated item icons', state: 'on', optedIn: false, enabled: true },
];

const ui = new UiManager(document.getElementById('ui') as HTMLElement, document.getElementById('hud') as HTMLElement, settings, {
  ...m2CallbackStubs(),
  getProfileView: () => (noHero ? null : profile.view()),
  inventory: profile.actions,
  getPreviewFeatures: featureRows,
  setPreviewFeature: (id, on) => { push('preview', { id, on }); if (id === 'courtyard') courtyardOptIn = on; },
  onEnterCourtyard: () => push('enterCourtyard'),
  onOpenInventory: () => push('openInventory'),
  onCloseInventory: () => push('closeInventory'),
  onAbandonExpedition: () => push('abandon'),
  onResultsPrompt: (a) => push('prompt', a),
  onUiMetric: (m) => push('metric', m),
  onBakeProbe: () => new Promise((resolve) => setTimeout(() => resolve({
    rows: [
      { label: 'chamber bake', res: 1.5, medianMs: 118.4, maxMs: 141.2 }, { label: 'chamber bake', res: 1.25, medianMs: 86.1, maxMs: 97.5 },
      { label: 'chamber bake', res: 1, medianMs: 61.7, maxMs: 70.2 }, { label: 'single chunk', res: 1.5, medianMs: 6.4, maxMs: 8.8 },
    ], peakRtMB: 21.5, capped: false,
  }), 600)),
  getStorageUsage: () => ({ keys: [{ key: 'hc.hero.hero-preview', chars: 14_210 }, { key: 'hc.reports', chars: 96_400 }, { key: 'hc.account', chars: 1_180 }, { key: 'hc.settings', chars: 702 }], totalChars: 112_492, estimateBytes: 1_153_434, quotaBytes: 1_717_986_918 }),
  deleteOldReports: (keep) => { push('deleteReports', keep); return 4; },
  onStart: (tier) => { push('start', tier); playerState.powerTier = tier; },
  onResume: () => push('resume'),
  onRestart: () => push('restart'),
  onQuit: () => push('quit'),
  onSettingsChanged: (s) => { settings = s; push('settings', s); input?.applySettings(s); },
  onSpawn: (id, isElite) => push('spawn', { id, elite: isElite }),
  onFirstGesture: () => push('firstGesture'),
  onRotateOverlay: (v) => push('rotate', v),
});

let input: InputManager | null = null;
if (flag('controls')) {
  input = new InputManager(document.getElementById('controls') as HTMLElement, settings);
}
if (flag('install')) {
  const hint = document.querySelector('.hc-install') as HTMLElement | null;
  if (hint) hint.hidden = false;
}

const records = applyRun(applyRun(defaultRecords(), { tier: 'hollow', wave: 7, victory: false, timeSec: 412, kills: 61 }).records,
  { tier: 'risen', wave: 10, victory: true, timeSec: 731, kills: 140 }).records;
ui.setRecords(records);

const summary = (outcome: RunSummary['outcome']): RunSummary => ({
  outcome, wave: outcome === 'victory' ? 10 : 7, totalWaves: 10, timeSec: outcome === 'victory' ? 702.4 : 388.9,
  kills: outcome === 'victory' ? 143 : 58, damageDealt: outcome === 'victory' ? 48215 : 9120, damageTaken: outcome === 'victory' ? 3870 : 1466,
  highestHit: outcome === 'victory' ? 912 : 141, potionsUsed: outcome === 'victory' ? 6 : 4, dodges: outcome === 'victory' ? 87 : 39,
  tier: outcome === 'victory' ? 'risen' : 'hollow', newRecord: flag('record'),
});

// M2 wiring the shell (F) does in the game.
ui.setFeatures({ enabled: (id) => featureRows().some((r) => r.id === id && r.enabled) });
if (q.get('icons') !== '0') ui.setItemIcons(new PreviewIcons(num('iconDelay', 0)));
ui.setPlaySecSource(() => 600);

const courtyardSummary = (outcome: RunSummary['outcome']): RunSummary => ({
  outcome, wave: outcome === 'victory' ? 6 : 4, totalWaves: 6, timeSec: outcome === 'victory' ? 214.6 : 131.2,
  kills: outcome === 'victory' ? 47 : 26, damageDealt: outcome === 'victory' ? 6120 : 2930, damageTaken: outcome === 'victory' ? 840 : 1210,
  highestHit: 88, potionsUsed: 3, dodges: 22, tier: 'hollow', newRecord: false,
  kind: 'courtyard', spoils: profile.spoils(), runId: 'run-preview-1', areaLevel: 3,
});

const hudState = (): DungeonHudState => {
  const sealed = q.get('sealed') !== '0';
  return {
    areaId: 'courtyard', descent: 0, floor: 1, floors: 1, roomId: 0, roomRole: 'courtyard', roomsCleared: 3, roomsTotal: 6,
    sealed, remaining: sealed ? 5 : 0, areaLevel: 3, checkpointSeq: 3, exit: null,
  };
};

const fx: FxEvent[] = [];
const screen = q.get('screen') ?? 'title';
if (screen.startsWith('cy') || screen === 'inventory') ui.setRunKind('courtyard');
switch (screen) {
  case 'inventory': {
    ui.hideMenus();
    if (q.get('via') === 'pause') ui.showPause();
    ui.showInventory(q.get('via') === 'pause' ? 'pause' : 'bag');
    const root = document.querySelector('.hc-screen--inventory') as HTMLElement;
    const chip = q.get('chip');
    if (chip) (root.querySelector(`[data-m="chip:${chip}"]`) as HTMLButtonElement | null)?.click();
    if (q.has('sel')) (root.querySelectorAll('.hc-cell')[num('sel', 0)] as HTMLButtonElement | undefined)?.click();
    break;
  }
  case 'cytitle': ui.showTitle(); break;
  case 'cyresults': ui.showResults(courtyardSummary('victory')); break;
  case 'cydefeat': ui.showResults(courtyardSummary('defeat')); break;
  case 'cypause': ui.showPause(); break;
  case 'cyhud': {
    Object.assign(world.director, { mode: 'dungeon', phase: q.get('sealed') === '0' ? 'intermission' : 'fighting', dungeon: hudState() });
    playerState.heroId = 'hero-preview';
    playerState.level = 6;
    playerState.xp = 120;
    playerState.xpToNext = 390;
    ui.hud.setBagShown(true);
    ui.hideMenus();
    if (flag('toasts')) {
      const v = profile.view();
      const items = v.bag.filter((c): c is NonNullable<typeof c> => c !== null);
      const up = items.find((i) => v.markers(i.uid)?.compare === 'upgrade' && i.rarity !== 'common') ?? items[0];
      const pick = (it: typeof up): FxEvent => ({ type: 'loot', phase: 'pickup', gid: 1, uid: it.uid, rarity: it.rarity, veiled: false, pos: { x: 12, y: 12 }, method: 'walk' });
      const commons = items.filter((i) => i.rarity === 'common').slice(0, 3);
      fx.push(pick(up), ...commons.map(pick), { type: 'currency', phase: 'pickup', gid: 9, id: 'ash', amount: 12, pos: { x: 12, y: 12 } });
    }
    break;
  }
  case 'loot': ui.showTitle(); (document.querySelector('.hc-screen--title .hc-title__row .hc-btn') as HTMLButtonElement | null)?.click();
    (document.querySelectorAll('.hc-screen--settings .hc-tab')[4] as HTMLButtonElement | undefined)?.click(); break;
  case 'devtests': ui.showTitle(); ui.openDeviceTests(); break;
  case 'pause': ui.showPause(); break;
  case 'settings': ui.showTitle(); (document.querySelector('.hc-screen--title .hc-title__row .hc-btn') as HTMLButtonElement | null)?.click(); break;
  case 'howto': ui.showTitle(); (document.querySelectorAll('.hc-screen--title .hc-title__row .hc-btn')[1] as HTMLButtonElement | undefined)?.click(); break;
  case 'victory': ui.showResults(summary('victory')); break;
  case 'defeat': ui.showResults(summary('defeat')); break;
  case 'hud': ui.hideMenus(); break;
  default: ui.showTitle();
}

if (q.has('banner')) {
  fx.push({ type: 'announce', text: q.get('banner') as string, sub: q.get('bsub') ?? undefined, style: (q.get('bstyle') ?? 'wave') as 'wave' });
}

// ───────── frame loop ─────────
let last = performance.now();
let t = 0;
let frames = 0, fpsT = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  t += dt;
  frames++;
  fpsT += dt;
  if (fpsT >= 0.5) { ui.hud.setFps(frames / fpsT); frames = 0; fpsT = 0; }
  if (flag('animate')) {
    const h = player.health as NonNullable<Entity['health']>;
    const phaseT = t % 6;
    h.hp = phaseT < 3 ? maxLife * (0.95 - Math.floor(phaseT * 2) * 0.13) : maxLife * Math.min(0.95, 0.3 + (phaseT - 3) * 0.25);
    (foe.health as NonNullable<Entity['health']>).hp = 120 * (0.9 - (t % 4) * 0.2);
  }
  if (flag('dps')) {
    world.director.dummyDps = 142 + Math.sin(t) * 12;
    if (Math.floor(t * 4) !== Math.floor((t - dt) * 4)) fx.push({ type: 'hit', pos: dummy.pos, targetId: dummy.id, sourceId: player.id, amount: 35, damageType: 'physical', crit: false, blocked: false, killed: false, heavy: false, dir: { x: 1, y: 0 } });
  }
  ui.hud.update(world, dt);
  if (fx.length) { ui.hud.handleFx(fx); fx.length = 0; }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ───────── dev toolbar ─────────
if (!flag('bare')) {
  const bar = document.createElement('div');
  bar.id = 'dev';
  const add = (label: string, fn: () => void): void => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', fn);
    bar.appendChild(b);
  };
  add('Title', () => ui.showTitle());
  add('Pause', () => ui.showPause());
  add('HUD', () => ui.hideMenus());
  add('Win', () => ui.showResults({ ...summary('victory'), newRecord: true }));
  add('Lose', () => ui.showResults(summary('defeat')));
  add('Hit', () => {
    const h = player.health as NonNullable<Entity['health']>;
    h.hp = Math.max(0, h.hp - 60);
    fx.push({ type: 'hit', pos: player.pos, targetId: player.id, sourceId: foe.id, amount: 60, damageType: 'physical', crit: false, blocked: false, killed: false, heavy: true, dir: { x: 1, y: 0 } });
  });
  add('Heal', () => { const h = player.health as NonNullable<Entity['health']>; h.hp = Math.min(maxLife, h.hp + 120); });
  add('Wave', () => fx.push({ type: 'announce', text: 'Wave 5', sub: 'Gorehounds circle the pit', style: 'wave' }));
  add('Elite', () => fx.push({ type: 'announce', text: 'Elite: Ironclad Grave Knight', sub: 'Armour and poise doubled', style: 'elite' }));
  add('Bag', () => ui.showInventory('bag'));
  add('Spoils', () => ui.showResults(courtyardSummary('victory')));
  add('Lv up', () => { fx.push({ type: 'level', entityId: player.id, level: 7 }, { type: 'announce', text: 'Level 7', sub: 'Life restored', style: 'level' }); });
  document.body.appendChild(bar);
}

// ───────── fit pre-checks (fix round 2; automated help for the manual checklist, not a substitute) ─────────

/** Height of the tooltip's sticky scroll fade (inventory.css `.hc-tip::after`). */
const TIP_FADE_PX = 18;

interface FitRow { cell: number; title: string; rarity: string; affixes: number; againstRows: number; slackPx: number | null; ok: boolean }

/** Select every bag item in turn; slackPx = room between the last affix row and the fade (negative = under it). */
function fitCheck(): FitRow[] {
  const root = document.querySelector('.hc-screen--inventory');
  if (!root) return [];
  const rows: FitRow[] = [];
  const cells = [...root.querySelectorAll('.hc-cell')] as HTMLButtonElement[];
  cells.forEach((cell, i) => {
    if (!cell.dataset.r) return;
    cell.click();
    const tip = root.querySelector('.hc-tip') as HTMLElement;
    tip.scrollTop = 0;
    const visBottom = tip.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(tip).borderBottomWidth) || 0);
    const aff = tip.querySelectorAll('.hc-tip__affixes .hc-tip__line');
    const last = aff.length > 0 ? aff[aff.length - 1].getBoundingClientRect() : null;
    const against = root.querySelector('.hc-cmp__against') as HTMLElement | null;
    const lh = against ? parseFloat(getComputedStyle(against).lineHeight) || 16 : 16;
    const slack = last ? Math.round((visBottom - TIP_FADE_PX - last.bottom) * 10) / 10 : null;
    rows.push({
      cell: i, title: tip.querySelector('.hc-tip__title')?.textContent ?? '', rarity: cell.dataset.r, affixes: aff.length,
      againstRows: against ? Math.round(against.getBoundingClientRect().height / lh) : 0, slackPx: slack, ok: slack === null || slack >= 0,
    });
  });
  return rows;
}

/** Room label ink vs target-name ink (cyhud): gapPx > 0 when they do not overlap horizontally. */
function hudCheck(): { label: string; name: string; gapPx: number; nameEllipsized: boolean; frameW: number } | null {
  const label = document.querySelector('.hc-room__label'), name = document.querySelector('.hc-target__name') as HTMLElement | null;
  const frame = document.querySelector('.hc-target');
  if (!label || !name || !frame) return null;
  const ink = (el: Element): DOMRect => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
  const lb = ink(label), nb = ink(name), fb = frame.getBoundingClientRect();
  const left = (lb.left + lb.right) / 2 < (nb.left + nb.right) / 2;
  const gap = left ? Math.max(nb.left, fb.left) - lb.right : lb.left - Math.min(nb.right, fb.right);
  return { label: label.textContent ?? '', name: name.textContent ?? '', gapPx: Math.round(gap * 10) / 10, nameEllipsized: name.scrollWidth > name.clientWidth, frameW: Math.round(fb.width) };
}

(window as unknown as { __hcUi: unknown }).__hcUi = { ui, world, player, foe, dummy, log, fx, settings: () => settings, profile, fitCheck, hudCheck };
