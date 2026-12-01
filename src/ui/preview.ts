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
 *   via=pause|bag (inventory; default bag = newest unseen Magic+ preselected);  failing=1 saves failing;  readonly=1 read-only profile (readonly=tab: changed in another tab)
 *   icons=0  no icon provider (category silhouettes);  iconDelay=MS  icons arrive late (cold-cache check)
 *   lv=N     hero level (default 6);  nohero=1  title without a hero;  recovered=N  recovered items
 *   toasts=1 (cyhud) sample pickup toasts;  sealed=0 (cyhud) between encounters
 *   fill=rare  every bag item a Courtyard Rare (item level 4–6, every base; weapons compare against the worn Magic)
 *   elitename=…  (cyhud) the targeted elite's name (default "Frenzied Grave Knight")
 *   worst=1  (cyresults / cydefeat / victory / defeat) worst-case results content: every rarity found, the longest
 *            best-find title the content can roll, 5-digit numbers, three currencies, levels gained (`worstSpoils`)
 *   owner=1  (cydefeat) the owner's Inc 1 iPhone run: area 2, fallen in encounter 4 of 6, one Magic best find
 *            "Mauling Watch Halberd of the Breaker" (`ownerRunSpoils`)
 * Inc 2 (stream E; the `ossuary` and `forge` preview rows are opted in unless ossuary=0 / forge=0):
 *   screen   chapel (hl=1 Forge highlighted after a Rest; notice=… an arrival line)
 *            xresults (end=gate|abandoned|victory; worst=1 the widest content)
 *            xpause (the expedition pause menu with Floor map) · floormap (floor=1|2|3, visited=0,1,8 …)
 *            stairs (lb=N Rare+ items left → "Leave it?" first; floor=2)
 *            forge (tab=enhance, view=worn, sel=K,K… cells to tap, junk=1 Select junk)
 *   exp=none|entry|shifted  the saved expedition (default mid-floor);  descents=N unlocked (default 2);  last=0 no footer
 *   ash=N embers=N  the wallet (default 260 / 3)
 *   serif=…  override the serif family (e.g. serif=DejaVu%20Serif, wider than the iPhone's Iowan Old Style)
 * Inc 3 (stream E; SPEC §6.12, §7.5, §7.7, §7.11; R5):
 *   screen   boss (the Vigil's boss bar over an arena HUD: phase=1|2, blife=0..1, poise=0..1, broken=1, kneel=1,
 *            dead=1, bstatus=1 boss statuses, target=husk a choir husk targeted (the frame drops under pause / bag),
 *            failing=1 the "Not saved" seal; the toolbar's "Hit boss" / "Break" / "Kneel" drive it; with left=1,
 *            island=59|62, controls=1 for the layout checks at 852 × 393 / 874 × 402)
 *            tooltip (item=<named id>, e.g. item=last_bastion | last_martyr: the inventory with that named item selected)
 *            reveal (rarity=legendary|mythic or item=<named id>; sealed=1 the small in-encounter banner: the reveal FX
 *            and its pickup, the banner after the 0.65 s bloom, the toast)
 *            stairs with runend=victory|gate (floor 3's end: only "Leave it?"; lb=N items left, default 2)
 *            xresults with end=victory (item=<named id> a named best find; saved=1 found before a Rest: resolved
 *            from the profile, not in this session's spoils)
 *            devtests (Try a reveal: Legendary / Mythic; inrun=1 opened from the pause menu: disabled)
 * `window.__hcUi` exposes the manager, the world and a log of callbacks for automated checks, and `fitCheck()`
 * (inventory screen): selects every bag item in turn and reports where its last affix row ends against the tooltip's
 * visible bottom less the 18 pt scroll fade (TEST_PLAN tooltip pre-check; fix round 2 UI-2), and `hudCheck()`
 * (cyhud): the horizontal gap between the room label and the target name ink (fix round 2 UI-1), and `resultsCheck()`
 * (any screen; async): shows every results variant in turn (courtyard victory / defeat / left-handed, each with the
 * preview spoils and with `worstSpoils`, the owner's run, and the lab results) and reports whether each card, its last
 * row and the thumb-column buttons lie inside the safe area, the stats list does not scroll, no stat label wraps, and
 * the best find is shown in full (≤ 2 lines, no clamp) in the page's serif and in the Iowan stand-in: Times metrics at
 * 120 % (Iowan Old Style is ≈ 9 % wider than Liberation / Times, so ≈ 10 % to spare) (owner report after Inc 1: the
 * results card ran under the screen bottom on the iPhone; then the one-line best find cut the owner's own find).
 * `chapelCheck()` (any screen; async; Inc 2 review fix): opens the Chapel with saving failing, both hands, no / one-line /
 * two-line / overlong arrival notices, the preview's and the widest last expedition, and reports whether the "Not saved"
 * seal lies wholly inside the save row and the safe area, the notice is ≤ 2 lines, and the footer shows no line cut
 * at its clipped bottom (optional lines dropped whole instead), in the page's serif and in the Iowan stand-in.
 */
import type { Settings } from '../app/contracts';
import { InputManager } from '../input/InputManager';
import { applyRun, defaultRecords } from '../persist/records';
import { loadSettings } from '../persist/settings';
import { emptyMap, makeEntity, World } from '../sim/world';
import { VIGIL_NAME } from '../content/dungeons/ossuary/boss';
import { itemTitle } from '../sim/items/describe';
import { ENEMIES } from '../content/enemies';
import type { DirectorState, EnemyBehaviour, EnemyDef, Entity, FxEvent, PlayerState, Rarity, StatusInstance } from '../sim/types';
import { UiManager, type RunSummary } from './UiManager';
import { m2CallbackStubs } from './callbackStubs';
import { ownerRunSpoils, previewFloorMap, previewNamedItem, previewProfile, PreviewIcons, previewStairs, worstSpoils } from './previewData';
import type { PreviewFeatureRow } from '../app/contracts';
import type { DungeonHudState } from '../sim/types';
import type { LastExpeditionView, ProfileView } from '../meta/types';
import { WORST_FIND_NAME } from './previewData';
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
// serif=<family>: a different serif in front of the stack (fit checks with a wider face than the device's Iowan).
if (q.get('serif')) document.documentElement.style.setProperty('--hc-serif', `'${(q.get('serif') as string).replace(/['\\]/g, '')}', serif`);
const worst = flag('worst');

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

// Inc 3: the named item of screen=tooltip / reveal / xresults (bag cell 0).
const screenId = q.get('screen') ?? 'title';
const namedId = q.get('item') ?? (screenId === 'reveal' ? (q.get('rarity') === 'mythic' ? 'last_martyr' : 'last_bastion')
  : screenId === 'tooltip' ? 'storm_sworn' : screenId === 'xresults' && q.get('end') === 'victory' ? 'last_bastion' : null);

// M2 preview profile and feature rows.
const profile = previewProfile({
  named: namedId ?? undefined,
  level: num('lv', 6), bag: num('bag', 34), saveHealth: flag('failing') ? 'failing' : flag('readonly') || q.get('readonly') === 'tab' ? 'readOnly' : 'ok', recovered: num('recovered', 0),
  readOnlyCause: q.get('readonly') === 'tab' ? 'otherInstance' : undefined,
  fill: (q.get('fill') as Rarity | null) ?? undefined,
  ossuary: q.get('ossuary') === '0' ? undefined : {
    descentsUnlocked: num('descents', 2),
    expedition: q.get('exp') === 'none' ? null : (q.get('exp') as 'mid' | 'entry' | 'shifted' | null) ?? 'mid',
    last: q.get('last') !== '0', ash: num('ash', 260), embers: num('embers', 3),
  },
});
const noHero = flag('nohero');
/** chapelCheck(): a per-variant edit of the ProfileView (save health, the last expedition). */
let viewPatch: ((v: ProfileView) => ProfileView) | null = null;
let courtyardOptIn = q.get('courtyard') !== '0';
let ossuaryOptIn = q.get('ossuary') !== '0';
let forgeOptIn = q.get('forge') !== '0';
const featureRows = (): PreviewFeatureRow[] => [
  { id: 'courtyard', label: 'Courtyard Spoils', state: 'preview', optedIn: courtyardOptIn, enabled: courtyardOptIn },
  { id: 'ossuary', label: 'The Ossuary', state: 'preview', optedIn: ossuaryOptIn, enabled: ossuaryOptIn },
  { id: 'forge', label: 'The Forge', state: 'preview', optedIn: forgeOptIn, enabled: forgeOptIn },
  { id: 'manifestIcons', label: 'Generated item icons', state: 'on', optedIn: false, enabled: true },
];

const ui = new UiManager(document.getElementById('ui') as HTMLElement, document.getElementById('hud') as HTMLElement, settings, {
  ...m2CallbackStubs(),
  getProfileView: () => (noHero ? null : viewPatch ? viewPatch(profile.view()) : profile.view()),
  inventory: profile.actions,
  getPreviewFeatures: featureRows,
  setPreviewFeature: (id, on) => {
    push('preview', { id, on });
    if (id === 'courtyard') courtyardOptIn = on;
    if (id === 'ossuary') ossuaryOptIn = on;
    if (id === 'forge') forgeOptIn = on;
  },
  onEnterChapel: () => push('enterChapel'),
  onDescend: (d) => push('descend', d),
  onContinueExpedition: () => push('continue'),
  onRest: () => push('rest'),
  onStairsDescend: () => push('stairsDescend'),
  onLeaveIt: (c) => push('leaveIt', c),
  getFloorMap: () => (q.get('screen') === 'floormap' || q.get('screen') === 'xpause'
    ? previewFloorMap((Math.min(3, Math.max(1, num('floor', 2))) as 1 | 2 | 3), q.get('visited')) : null),
  onLeaveChapel: () => push('leaveChapel'),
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
  onTryReveal: (r) => push('tryReveal', r),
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
/** Inc 3: the stand-in Vigil of screen=boss. */
let bossEntity: Entity | null = null;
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

const summary = (outcome: RunSummary['outcome'], w = worst): RunSummary => ({
  outcome, wave: outcome === 'victory' ? 10 : 7, totalWaves: 10, timeSec: outcome === 'victory' ? 702.4 : 388.9,
  kills: outcome === 'victory' ? 143 : 58, damageDealt: outcome === 'victory' ? 48215 : 9120, damageTaken: outcome === 'victory' ? 3870 : 1466,
  highestHit: outcome === 'victory' ? 912 : 141, potionsUsed: outcome === 'victory' ? 6 : 4, dodges: outcome === 'victory' ? 87 : 39,
  tier: outcome === 'victory' ? 'risen' : 'hollow', newRecord: flag('record'),
  ...(w ? { timeSec: 3734, kills: 1204, damageDealt: 148_215, damageTaken: 23_870, highestHit: 4912, potionsUsed: 26, dodges: 287 } : {}),
});

// M2 wiring the shell (F) does in the game.
ui.setFeatures({ enabled: (id) => featureRows().some((r) => r.id === id && r.enabled) });
if (q.get('icons') !== '0') ui.setItemIcons(new PreviewIcons(num('iconDelay', 0)));
ui.setPlaySecSource(() => 600);

const courtyardSummary = (outcome: RunSummary['outcome'], w = worst): RunSummary => (flag('owner') && outcome === 'defeat' && w === worst ? ownerRun() : {
  outcome, wave: outcome === 'victory' ? 6 : 4, totalWaves: 6, timeSec: outcome === 'victory' ? 214.6 : 131.2,
  kills: outcome === 'victory' ? 47 : 26, damageDealt: outcome === 'victory' ? 6120 : 2930, damageTaken: outcome === 'victory' ? 840 : 1210,
  highestHit: 88, potionsUsed: 3, dodges: 22, tier: 'hollow', newRecord: false,
  kind: 'courtyard', spoils: w ? worstSpoils() : profile.spoils(), runId: 'run-preview-1', areaLevel: 3,
  ...(w ? { timeSec: 3734, kills: 1204, damageDealt: 48_215, damageTaken: 12_870, areaLevel: 12 } : {}),
});

/** The owner's Inc 1 iPhone run (their screenshot of the results card): see previewData `ownerRunSpoils`. */
const ownerRun = (): RunSummary => ({
  outcome: 'defeat', wave: 4, totalWaves: 6, encountersCleared: 3, timeSec: 89, kills: 17, damageDealt: 1256, damageTaken: 259,
  highestHit: 61, potionsUsed: 1, dodges: 9, tier: 'hollow', newRecord: false,
  kind: 'courtyard', spoils: ownerRunSpoils(), runId: 'run-owner-inc1', areaLevel: 2,
});

type XEnd = 'gate' | 'abandoned' | 'victory';
/** Inc 2: an expedition's results (worst: the widest content, Descent IV, five-digit numbers). */
/** Inc 3: the spoils of a Vigil victory with the named item as the best find (saved=1: found earlier, not in the spoils). */
const namedSpoils = (): RunSummary['spoils'] => {
  const sp = profile.spoils();
  const named = namedId ? previewNamedItem(namedId) : null;
  if (!named) return sp;
  const find = { uid: named.uid, rarity: named.rarity, name: itemTitle(named), upgrade: false };
  return { ...sp, items: flag('saved') ? sp.items : [find, ...sp.items], bestFindUid: named.uid };
};
const expeditionSummary = (end: XEnd, w: boolean): RunSummary => ({
  outcome: end === 'abandoned' ? 'defeat' : 'victory', wave: end === 'abandoned' ? 2 : 3, totalWaves: 3, timeSec: w ? 3734 : 911.5,
  kills: w ? 1204 : 92, damageDealt: w ? 148_215 : 11_800, damageTaken: w ? 23_870 : 1450, highestHit: 96, potionsUsed: 5, dodges: 31,
  tier: 'hollow', newRecord: false, kind: 'expedition', runId: 'run-preview-x', areaLevel: w ? 15 : 4, encountersCleared: 16,
  spoils: w ? worstSpoils() : end === 'victory' ? namedSpoils() : profile.spoils(),
  expedition: {
    descent: w ? 4 : 1, floorReached: end === 'abandoned' ? 2 : 3, floors: 3, roomsCleared: 37, encountersCleared: 16, deaths: 2, end,
    unlockedDescent: end === 'abandoned' ? null : w ? 5 : 2, gateText: end === 'gate' ? 'The Vigil sleeps. Its door opens in a later build.' : null,
    floorSec: [281.5, 296, 334],
  },
});

const hudState = (): DungeonHudState => {
  const sealed = q.get('sealed') !== '0';
  return {
    areaId: 'courtyard', descent: 0, floor: 1, floors: 1, roomId: 0, roomRole: 'courtyard', roomsCleared: 3, roomsTotal: 6,
    sealed, remaining: sealed ? 5 : 0, areaLevel: 3, checkpointSeq: 3, exit: null,
  };
};

/** Inc 3: the Vigil arena HUD state (Descent I, floor 3, the arena; `boss` set). */
const arenaHud = (bossId: number): DungeonHudState => ({
  areaId: 'ossuary', descent: 1, floor: 3, floors: 3, roomId: 13, roomRole: 'boss', roomsCleared: 12, roomsTotal: 12,
  sealed: true, remaining: 4, areaLevel: 5, checkpointSeq: 12, exit: null,
  boss: { entityId: bossId, name: VIGIL_NAME, phase: num('phase', 1) === 2 ? 2 : 1, phases: 2 },
});

const fx: FxEvent[] = [];
const screen = screenId;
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
  case 'chapel': ui.showChapel({ highlightForge: flag('hl'), notice: q.get('notice') }); break;
  case 'xresults': ui.setRunKind('expedition'); ui.showResults(expeditionSummary((q.get('end') ?? 'gate') as XEnd, worst)); break;
  case 'xpause': ui.setRunKind('expedition'); ui.hideMenus(); ui.showPause(); break;
  case 'floormap': ui.setRunKind('expedition'); ui.hideMenus(); ui.showPause(); (document.querySelector('.hc-pause__map') as HTMLButtonElement | null)?.click(); break;
  case 'stairs': {
    ui.setRunKind('expedition');
    const re = q.get('runend');
    const runEnd = re === 'victory' || re === 'gate' ? re : undefined;
    ui.showStairsSummary(previewStairs(profile.spoils(), num('floor', 1) === 2 ? 2 : 1, num('lb', runEnd ? 2 : 0), runEnd));
    break;
  }
  case 'tooltip': {
    // Inc 3: the inventory with the named item (bag cell 0) selected.
    ui.setRunKind('expedition');
    ui.hideMenus();
    ui.showInventory('pause');
    const root = document.querySelector('.hc-screen--inventory') as HTMLElement;
    const first = profile.view().bag[0];
    const name = first ? itemTitle(first) : '';
    const cells = [...root.querySelectorAll('.hc-cell')] as HTMLButtonElement[];
    (cells.find((c) => (c.getAttribute('aria-label') ?? '').startsWith(`${name},`)) ?? cells[0])?.click();
    break;
  }
  case 'boss': case 'reveal': {
    // Inc 3: an Ossuary arena (boss) or a sealed / cleared room (reveal) with the bag shown.
    ui.setRunKind('expedition');
    playerState.heroId = 'hero-preview';
    playerState.level = 6;
    playerState.xp = 120;
    playerState.xpToNext = 390;
    ui.hud.setBagShown(true);
    if (screen === 'boss') {
      const b = world.spawn(makeEntity(world, {
        kind: 'enemy', team: 'enemy', name: VIGIL_NAME, pos: { x: 13, y: 9 },
        health: { hp: 12_000 * num('blife', 0.74), max: 12_000, barrier: 0, lastDamagedAt: 0 },
        poise: { current: 270 * num('poise', 0.8), max: 270, staggeredUntil: flag('broken') ? Infinity : 0, lastHitAt: 0 },
        invulnerableUntil: flag('kneel') ? Infinity : 0, alive: !flag('dead'),
        statuses: flag('bstatus') ? [status('bleed', 5, 2.4, 3), status('shock', 1, 1.8, 3)] : [],
        vis: { rig: 'grave_knight', anim: 'idle', animStart: 0, animDur: 1, hitFlash: 0, tint: null, scale: 1.6, elite: false, equipment: {} },
      }));
      bossEntity = b;
      Object.assign(world.director, { mode: 'dungeon', phase: 'fighting', dungeon: arenaHud(b.id), enemiesAlive: 4, enemiesRemainingInWave: 4 });
      // target=husk: a choir husk is the target (the frame shows under pause / bag); default: the boss (the frame hides).
      if (q.get('target') === 'husk') foe.name = 'Choir Husk';
      else if (q.get('target') !== '0') playerState.targetId = b.id;
      if (flag('failing')) ui.setSaveHealth('failing');
    } else {
      const sealed = flag('sealed');
      Object.assign(world.director, {
        mode: 'dungeon', phase: sealed ? 'fighting' : 'intermission',
        dungeon: { ...arenaHud(-1), roomId: 6, roomRole: 'elite', roomsCleared: 7, sealed, remaining: sealed ? 3 : 0, boss: undefined },
      });
      const it = profile.view().bag[0];
      if (it) {
        const at = { x: 12, y: 12 };
        fx.push({ type: 'loot', phase: 'reveal', gid: 3, uid: it.uid, rarity: it.rarity, veiled: true, pos: at, method: 'tap' },
          { type: 'loot', phase: 'pickup', gid: 3, uid: it.uid, rarity: it.rarity, veiled: false, pos: at, method: 'tap' });
      }
    }
    ui.hideMenus();
    break;
  }
  case 'forge': {
    ui.showChapel({});
    (document.querySelector('.hc-chapel__forge') as HTMLButtonElement | null)?.click();
    const root = document.querySelector('.hc-screen--forge') as HTMLElement;
    if (q.get('tab') === 'enhance') (root.querySelector('[data-tab="enhance"]') as HTMLButtonElement | null)?.click();
    if (q.get('view') === 'worn') (root.querySelector('[data-view="worn"]') as HTMLButtonElement | null)?.click();
    for (const k of (q.get('sel') ?? '').split(',').filter(Boolean)) (root.querySelector(`.hc-forge__cell[data-i="${k}"]`) as HTMLButtonElement | null)?.click();
    if (flag('junk')) (root.querySelector('.hc-forge__junk') as HTMLButtonElement | null)?.click();
    break;
  }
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
  case 'devtests':
    // inrun=1: opened from the pause menu (the reveal buttons and the probe are disabled there).
    if (flag('inrun')) { ui.setRunKind('courtyard'); ui.hideMenus(); ui.showPause(); } else ui.showTitle();
    ui.openDeviceTests();
    break;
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
  if (screen === 'boss') {
    // Inc 3: drive the boss bar (the lagging chunk, BROKEN for 2 s, the 1.5 s kneel with the rekindle banner).
    add('Hit boss', () => { const hp = bossEntity?.health; if (hp) hp.hp = Math.max(0, hp.hp - 900); });
    add('Break', () => { const p = bossEntity?.poise; if (p) { p.current = 0; p.staggeredUntil = world.time + 2; } });
    add('Kneel', () => {
      const st = world.director.dungeon?.boss;
      if (!bossEntity || !st) return;
      bossEntity.invulnerableUntil = world.time + 1.5;
      st.phase = 2;
      fx.push({ type: 'announce', text: 'The Vigil rekindles', style: 'boss' });
    });
  }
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

/** The resolved safe-area insets (`--hc-safe-*`: env() on a device, the island override here). */
function safeInsets(): { top: number; right: number; bottom: number; left: number } {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;'
    + 'padding:var(--hc-safe-top) var(--hc-safe-right) var(--hc-safe-bottom) var(--hc-safe-left)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const r = { top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0, bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0 };
  probe.remove();
  return r;
}

/** Line boxes a text element's contents occupy (distinct line tops of its client rects). */
function lineCount(el: Element): number {
  const r = document.createRange();
  r.selectNodeContents(el);
  const tops = new Set<number>();
  for (const b of r.getClientRects()) if (b.width > 0) tops.add(Math.round(b.top));
  return tops.size;
}

interface ResultsFitRow {
  variant: string; size: string; insets: string;
  /** Card edges and the safe-area limits (px; viewport coordinates). */
  card: { top: number; bottom: number; left: number; right: number };
  limit: { top: number; bottom: number; left: number; right: number };
  /** Card height against the viewport height less the top inset and max(bottom inset, 21 pt). */
  heightPx: number; maxHeightPx: number;
  /** Stats list scrollHeight − clientHeight (> 0: the default content does not fit without scrolling). */
  listOverflowPx: number;
  /** The last stats row's bottom against the list's and the safe area's bottom (px; ≥ 0 = visible). */
  lastRowSlackPx: number;
  wrappedLabels: string[];
  /** Buttons (thumb column / lab actions) outside the safe area. */
  buttonsOutside: string[];
  /** Courtyard best find (null: no find row): see `findFit`. */
  find: FindFit | null;
  ok: boolean;
}

/**
 * The best find's text against its value box: the lines it needs, and whether any of it is cut (the 2-line clamp or
 * an ellipsis), in the page's serif and in the Iowan stand-in (Times metrics at IOWAN_PROXY × the size; owner report
 * after Inc 1 round 2: the one-line find cut the owner's "Mauling Watch Halberd of the Breaker" on the iPhone).
 */
interface FindFit { text: string; lines: number; clipped: boolean; proxyLines: number; proxyClipped: boolean; widthPx: number }

/**
 * Iowan Old Style (the iPhone's serif) is ≈ 9 % wider than Liberation Serif / Times New Roman (same metrics): the
 * owner's "Mauling Watch Halberd of the Breaker" at 600 13 px is 239.0 pt on their screenshot and 218.7 px in
 * Liberation. 1.2 × Times leaves ≈ 10 % over Iowan.
 */
const IOWAN_PROXY = 1.2;
const TIMES_METRICS = "'Liberation Serif', 'Times New Roman', Tinos, Times, serif";

function findFit(card: Element): FindFit | null {
  const v = card.querySelector('.hc-cy__v--find') as HTMLElement | null;
  if (!v) return null;
  const cut = (): boolean => v.scrollWidth > v.clientWidth + 0.5 || v.scrollHeight > v.clientHeight + 0.5;
  // Lines of the name's text node only (the rarity shape before it is an inline-block with its own box top).
  const name = [...v.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '') ?? v;
  const text = name.textContent ?? '';
  const lineCount = (): number => {
    const r = document.createRange();
    r.selectNodeContents(name);
    return new Set([...r.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top))).size;
  };
  const lines = lineCount(), clipped = cut(), widthPx = Math.round(v.getBoundingClientRect().width * 10) / 10;
  const size = parseFloat(getComputedStyle(v).fontSize);
  v.style.fontFamily = TIMES_METRICS;
  v.style.fontSize = `${size * IOWAN_PROXY}px`;
  const proxyLines = lineCount(), proxyClipped = cut();
  v.style.fontFamily = '';
  v.style.fontSize = '';
  return { text, lines, clipped, proxyLines, proxyClipped, widthPx };
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

/** Measure the open results screen against the safe area. */
function measureResults(variant: string): ResultsFitRow {
  const root = document.querySelector('.hc-screen--results') as HTMLElement;
  const courtyard = root.classList.contains('is-courtyard');
  const ins = safeInsets();
  const W = window.innerWidth, H = window.innerHeight;
  const limit = { top: ins.top, bottom: H - ins.bottom, left: ins.left, right: W - ins.right };
  const card = root.querySelector(courtyard ? '.hc-cy__stats' : '.hc-results__stats') as HTMLElement;
  const list = (courtyard ? card.querySelector('.hc-cy__list') as HTMLElement | null : null) ?? card;
  const cb = card.getBoundingClientRect(), lb = list.getBoundingClientRect();
  const rows = card.querySelectorAll('.hc-cy__row, tr');
  const last = rows.length > 0 ? rows[rows.length - 1].getBoundingClientRect() : null;
  // Clipped by the card (overflow hidden / scrolled) or by the screen: whichever bottom is highest.
  const visBottom = Math.min(lb.bottom, cb.bottom - (parseFloat(getComputedStyle(card).borderBottomWidth) || 0), limit.bottom);
  const lastRowSlackPx = last ? round1(visBottom - last.bottom) : 0;
  const listOverflowPx = Math.max(list.scrollHeight - list.clientHeight, card.scrollHeight - card.clientHeight);
  const wrappedLabels = [...card.querySelectorAll('.hc-cy__k, .hc-stats__label')]
    .filter((el) => lineCount(el) > 1).map((el) => el.textContent ?? '');
  const inside = (b: DOMRect): boolean => b.top >= limit.top - 0.5 && b.bottom <= limit.bottom + 0.5 && b.left >= limit.left - 0.5 && b.right <= limit.right + 0.5;
  const buttonsOutside = [...root.querySelectorAll(courtyard ? '.hc-cy__thumb button' : '.hc-results__verdict button')]
    .filter((b) => !(b as HTMLElement).hidden && b.getBoundingClientRect().width > 0 && !inside(b.getBoundingClientRect()))
    .map((b) => b.textContent ?? '');
  // With insets 0 (a desktop browser) the card must still fit the height less the iPhone's 21 pt home-indicator inset.
  const maxHeight = H - ins.top - Math.max(ins.bottom, 21);
  // The best find is shown in full: no clamp or ellipsis in the page's serif nor in the Iowan stand-in.
  const find = courtyard ? findFit(card) : null;
  const ok = inside(cb) && cb.height <= maxHeight + 0.5 && listOverflowPx <= 1 && lastRowSlackPx >= -0.5 && wrappedLabels.length === 0
    && buttonsOutside.length === 0 && (find === null || (!find.clipped && !find.proxyClipped));
  return {
    variant, size: `${W}x${H}`, insets: `${ins.left}/${ins.right}/${ins.top}/${ins.bottom}`,
    card: { top: round1(cb.top), bottom: round1(cb.bottom), left: round1(cb.left), right: round1(cb.right) },
    limit, heightPx: round1(cb.height), maxHeightPx: maxHeight, listOverflowPx, lastRowSlackPx, wrappedLabels, buttonsOutside, find, ok,
  };
}

/**
 * Every results variant in turn (owner report after Inc 1: the courtyard results card ran under the iPhone's screen
 * bottom): courtyard victory / defeat / left-handed defeat with the preview spoils and with `worstSpoils`, the owner's
 * run (both hands), and the lab victory (new record) / defeat, worst numbers. Waits out the screen's open transition
 * before each measurement.
 */
async function resultsCheck(): Promise<ResultsFitRow[]> {
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 480));
  const s0 = ui.settings;
  const variants: { name: string; lh: boolean; run: () => RunSummary }[] = [
    { name: 'courtyard victory', lh: false, run: () => courtyardSummary('victory', false) },
    { name: 'courtyard defeat', lh: false, run: () => courtyardSummary('defeat', false) },
    { name: 'courtyard victory, worst', lh: false, run: () => courtyardSummary('victory', true) },
    { name: 'courtyard defeat, worst', lh: false, run: () => courtyardSummary('defeat', true) },
    { name: 'courtyard defeat, worst, left-handed', lh: true, run: () => courtyardSummary('defeat', true) },
    { name: "courtyard defeat, owner's run", lh: false, run: ownerRun },
    { name: "courtyard defeat, owner's run, left-handed", lh: true, run: ownerRun },
    { name: 'expedition gate, worst', lh: false, run: () => expeditionSummary('gate', true) },
    { name: 'expedition abandoned, worst, left-handed', lh: true, run: () => expeditionSummary('abandoned', true) },
    { name: 'expedition gate', lh: false, run: () => expeditionSummary('gate', false) },
    { name: 'lab victory, record, worst', lh: false, run: () => ({ ...summary('victory', true), newRecord: true }) },
    { name: 'lab defeat, worst', lh: false, run: () => summary('defeat', true) },
  ];
  const out: ResultsFitRow[] = [];
  for (const v of variants) {
    ui.setSettings({ ...s0, leftHanded: v.lh });
    ui.showResults(v.run());
    await settle();
    out.push(measureResults(v.name));
  }
  ui.setSettings(s0);
  return out;
}

interface ChapelFitRow {
  variant: string; size: string; insets: string;
  noticeLines: number;
  /** Footer scrollHeight − clientHeight after the fit pass (> 1: content still clipped). */
  footerOverflowPx: number;
  /** Visible footer lines whose box runs past the footer's inner bottom (cut mid-line). */
  cutLines: string[];
  /** Optional lines the fit pass dropped. */
  dropped: string[];
  save: { top: number; bottom: number };
  seal: { top: number; bottom: number; left: number; right: number } | null;
  sealVisible: boolean;
  ok: boolean;
}

/** Measure the open Chapel's far side (see `chapelCheck`). */
function measureChapel(variant: string): ChapelFitRow {
  const root = document.querySelector('.hc-screen--chapel') as HTMLElement;
  const footer = root.querySelector('.hc-chapel__footer') as HTMLElement;
  const save = root.querySelector('.hc-chapel__save') as HTMLElement;
  const ins = safeInsets();
  const W = window.innerWidth, H = window.innerHeight;
  const fb = footer.getBoundingClientRect();
  const cs = getComputedStyle(footer);
  const innerBottom = fb.bottom - (parseFloat(cs.borderBottomWidth) || 0) - (parseFloat(cs.paddingBottom) || 0);
  const shown = [...footer.children].filter((c) => !(c as HTMLElement).hidden) as HTMLElement[];
  const cutLines = footer.offsetParent === null ? [] : shown.filter((c) => c.getBoundingClientRect().bottom > innerBottom + 0.5).map((c) => c.textContent ?? '');
  const dropped = [...footer.children].filter((c) => (c as HTMLElement).hidden).map((c) => c.textContent ?? '');
  const notice = footer.querySelector('.hc-chapel__notice');
  const sb = save.getBoundingClientRect();
  const sealEl = save.querySelector('.hc-seal-ns');
  const seal = sealEl ? sealEl.getBoundingClientRect() : null;
  const sealVisible = !!seal && seal.top >= sb.top - 0.5 && seal.bottom <= sb.bottom + 0.5 && seal.left >= sb.left - 0.5 && seal.right <= sb.right + 0.5
    && seal.top >= ins.top - 0.5 && seal.bottom <= H - ins.bottom + 0.5 && seal.left >= ins.left - 0.5 && seal.right <= W - ins.right + 0.5;
  const noticeLines = notice ? Math.round(notice.getBoundingClientRect().height / (parseFloat(getComputedStyle(notice).lineHeight) || 15.6)) : 0;
  const footerOverflowPx = footer.offsetParent === null ? 0 : Math.max(0, footer.scrollHeight - footer.clientHeight);
  const r = (b: DOMRect) => ({ top: round1(b.top), bottom: round1(b.bottom), left: round1(b.left), right: round1(b.right) });
  return {
    variant, size: `${W}x${H}`, insets: `${ins.left}/${ins.right}/${ins.top}/${ins.bottom}`, noticeLines, footerOverflowPx, cutLines, dropped,
    save: { top: round1(sb.top), bottom: round1(sb.bottom) }, seal: seal ? r(seal) : null, sealVisible,
    ok: sealVisible && footerOverflowPx <= 1 && cutLines.length === 0 && noticeLines <= 2,
  };
}

/** The widest last expedition the footer can show: every rarity at 5 digits, long numbers, the longest best find. */
function worstLastExpedition(): LastExpeditionView {
  return {
    descent: 5, floorReached: 3, roomsCleared: 138, timeSec: 5025, deaths: 12,
    itemsByRarity: { common: 12_345, magic: 2_345, rare: 345, legendary: 12, set: 3, mythic: 1 },
    bestFind: { name: WORST_FIND_NAME, rarity: 'legendary' }, end: 'gate', endedAt: Date.UTC(2026, 11, 2, 20, 0, 0),
  };
}

/**
 * The Chapel far side with saving failing (owner-facing SPEC §7.13 seal) for every notice length, both hands, the
 * preview's and the widest last expedition, in the page's serif and in the Iowan stand-in (Times metrics at 120 %).
 */
async function chapelCheck(): Promise<ChapelFitRow[]> {
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 480));
  const s0 = ui.settings;
  const notices: [string, string | null][] = [
    ['no notice', null],
    ['one-line notice', 'Your last expedition could not be resumed.'],
    ['two-line notice', 'Your last expedition could not be resumed: the Ossuary shifted while you were away.'],
    ['overlong notice', 'Your last expedition could not be resumed: the Ossuary shifted while you were away, and every item left on its floors is lost to the dark below the Vigil.'],
  ];
  const out: ChapelFitRow[] = [];
  // The Iowan stand-in: Times metrics at IOWAN_PROXY × each far-side size (12 px lines, 11 px head / save / seal).
  const proxyStyle = document.createElement('style');
  const c = '.hc-screen--chapel';
  proxyStyle.textContent = `${c} .hc-chapel__footer > *, ${c} .hc-chapel__save, ${c} .hc-seal-ns { font-family: ${TIMES_METRICS} !important; }
${c} .hc-chapel__notice, ${c} .hc-chapel__line { font-size: ${12 * IOWAN_PROXY}px !important; }
${c} .hc-chapel__head, ${c} .hc-chapel__save, ${c} .hc-seal-ns { font-size: ${11 * IOWAN_PROXY}px !important; }`;
  for (const proxy of [false, true]) {
    if (proxy) document.head.appendChild(proxyStyle);
    for (const lh of [false, true]) {
      for (const worst of [false, true]) {
        for (const [name, notice] of notices) {
          viewPatch = (v) => ({ ...v, saveHealth: 'failing', ...(worst ? { lastExpedition: worstLastExpedition() } : {}) });
          ui.setSettings({ ...s0, leftHanded: lh });
          ui.showChapel({ notice });
          await settle();
          out.push(measureChapel(`${name}${worst ? ', widest last expedition' : ''}${lh ? ', left-handed' : ''}${proxy ? ', Iowan stand-in' : ''}`));
        }
      }
    }
  }
  proxyStyle.remove();
  viewPatch = null;
  ui.setSettings(s0);
  return out;
}

(window as unknown as { __hcUi: unknown }).__hcUi = { ui, world, player, foe, dummy, log, fx, settings: () => settings, profile, fitCheck, hudCheck, resultsCheck, chapelCheck };
