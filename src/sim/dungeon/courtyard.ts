/**
 * Courtyard Spoils runtime (M2 Inc 1, SPEC §6.11, §1.3, §6.8; owner: stream B). The M1 arena map
 * (`createArenaMap()`, unchanged) as one room; the lab director never runs in this world.
 *
 * Flow (phase vocabulary of DirectorState):
 *   intro 3 s ('intermission') → encounter 1 ('fighting') → clear → 4 s "The ash stirs" ('intermission') → … →
 *   encounter 6 → clear → the Courtyard Reliquary unlocks ('intermission') → the hero walks within 1.2 u →
 *   it opens (dropFrom) → 2.5 s → `dungeon.exit = { kind: 'runEnd', result: 'cleared' }`, phase 'victory'.
 *   The hero dying at any point: phase 'defeat' (the run is over; items and XP are kept, SPEC §5.6); the exit
 *   stays null (DungeonExit has no defeat variant: the shell reads the phase).
 *
 * Every clear: `roomCleared` { roomId: 0 } (the loot runtime gathers on it, SPEC §4.10), `checkpointSeq++` (the
 * shell's safe point, SPEC §8.4). The FIRST clear breaks the opening urn before the event (SPEC §1.3: it needs no
 * interaction; its first-5-runs Magic-upgrade floor is applied by A's `rollDrops` from `LootContext.firstRuns`
 * and the `'urn'` source kind). Each encounter clears exactly once; the urn breaks once; the reliquary opens once.
 *
 * Drop keys (SPEC §2.7): spawn s (0-based over the encounter's defs) of encounter p (1..6) = `cy:<run>:p<p>:e<s>`;
 * the urn `cy:<run>:urn`; the reliquary `cy:<run>:chest`. Enemies are registered with `registerLootSource` as
 * they spawn ('kill', or 'elite' for the elite); the urn and the chest call `dropFrom`.
 *
 * Plans are drawn from a keyed stream of the run seed (never world.rng), so a run's six encounters depend only
 * on `runSeed` and COURTYARD_ENCOUNTER_VERSION.
 */
import type { Vec2 } from '../../core/math';
import { Rng, hashString } from '../../core/rng';
import {
  COURTYARD_AREA, COURTYARD_BANNERS, COURTYARD_CHEST_ID, COURTYARD_CHEST_POS, COURTYARD_ELITE_WEIGHTS,
  COURTYARD_ENCOUNTER_TABLE, COURTYARD_ENCOUNTER_VERSION, COURTYARD_MOTIFS, COURTYARD_PACING, COURTYARD_URN_ID,
  COURTYARD_URN_POS,
} from '../../content/dungeons/courtyard';
import { arenaLayout } from '../arena/map';
import { heal } from '../combat';
import { rollEliteModifier } from '../enemies/elites';
import { dropFrom } from '../loot/runtime';
import type { ArrivalCursor } from '../spawn';
import type { DungeonHudState, MapData, WorldLike } from '../types';
import { abortEncounter, beginEncounter, buildPlan, livingHostiles, motifUnits, packsOf, stepEncounter, writeEncounterCounts } from './encounters';
import type { EncounterHost, EncounterRuntime } from './encounters';
import type { CourtyardStart, EncounterPlan, InteractableView, RoomInstance, SpawnSocket } from './types';

/** Encounters of a Courtyard Spoils run (SPEC §6.11). */
export const COURTYARD_ENCOUNTER_COUNT = COURTYARD_ENCOUNTER_TABLE.length;
/** The courtyard's single room id (HUD roomId, DropRef.roomId, InteractableView.roomId). */
export const COURTYARD_ROOM_ID = 0;

/** Courtyard area level (SPEC §5.5, §6.11): clamp(heroLevel − 1, 2, 4); fixed for the run at its start. */
export function courtyardArea(heroLevel: number): number {
  const l = Number.isFinite(heroLevel) ? Math.floor(heroLevel) : 1;
  return Math.min(COURTYARD_AREA.max, Math.max(COURTYARD_AREA.min, l - 1));
}

/** Drop key of spawn `spawn` of encounter `encounter` (1-based) in run `run` (SPEC §2.7). */
export function courtyardSpawnKey(run: number, encounter: number, spawn: number): string {
  return `cy:${run}:p${encounter}:e${spawn}`;
}
export function courtyardUrnKey(run: number): string { return `cy:${run}:urn`; }
export function courtyardChestKey(run: number): string { return `cy:${run}:chest`; }

// ───────────────────────────── room adapter ─────────────────────────────

/** True if a body of radius `r` fits at `p` on `map` (tiles only; props checked by callers with a world). */
function tileFree(map: MapData, p: Vec2): boolean {
  const tx = Math.floor(p.x), ty = Math.floor(p.y);
  return tx >= 0 && ty >= 0 && tx < map.width && ty < map.height && map.solid[ty * map.width + tx] === 0;
}

/** The urn / reliquary positions: the authored arena spots, else spots derived from the player spawn. */
export function courtyardInteractablePositions(map: MapData): { urn: Vec2; chest: Vec2 } {
  if (arenaLayout(map)) return { urn: { ...COURTYARD_URN_POS }, chest: { ...COURTYARD_CHEST_POS } };
  const s = map.playerSpawn;
  const urn = { x: s.x, y: s.y - 3 };
  const chest = { x: map.width / 2, y: map.height / 2 };
  return { urn: tileFree(map, urn) ? urn : { x: s.x, y: s.y }, chest: tileFree(map, chest) ? chest : { x: s.x, y: s.y } };
}

/**
 * The M1 arena as the single Courtyard Spoils room (SPEC §6.11): gates (ids 0–2, group 'gate') then rise points
 * (group 'rise') become spawn sockets; the dummy alcove is unused; the reliquary is the room's chest. A map
 * without an arena layout uses its `enemySpawns` as gates. Gates never seal (the map edge is solid): no doors.
 */
export function courtyardRoom(map: MapData): RoomInstance {
  const layout = arenaLayout(map);
  const spawns: SpawnSocket[] = [];
  let id = 0;
  const add = (p: Vec2, group: SpawnSocket['group']): void => { spawns.push({ id: id++, pos: { x: p.x, y: p.y }, group }); };
  if (layout) {
    for (const g of layout.gates) add(g, 'gate');
    for (const r of layout.risePoints) add(r, 'rise');
  } else {
    for (const p of map.enemySpawns) add(p, 'gate');
  }
  const pos = courtyardInteractablePositions(map);
  return {
    id: COURTYARD_ROOM_ID, templateId: 'courtyard', role: 'courtyard', cell: { cx: 0, cy: 0 }, cells: { w: 1, h: 1 }, rot: 0, mirror: false,
    depth: 0, critical: true, tags: [], doors: [], spawns, chests: [{ id: COURTYARD_CHEST_ID, pos: pos.chest }], encounter: null, marker: 'unknown',
  };
}

// ───────────────────────────── plans ─────────────────────────────

/** The keyed planning stream of a run (SPEC §2.7 analogue of the floor stream; never world.rng). */
function planRng(runSeed: number): Rng {
  return new Rng(hashString(`cy:${COURTYARD_ENCOUNTER_VERSION}:${runSeed >>> 0}`));
}

/**
 * The six encounter plans of a run (pure; same seed → same plans). Encounter n draws from
 * `planRng(runSeed).fork('enc:' + n)`: the motif by weight, then (the elite encounter) the elite by
 * COURTYARD_ELITE_WEIGHTS and its modifier, then the socket start.
 */
export function planCourtyard(runSeed: number, sockets: readonly SpawnSocket[]): EncounterPlan[] {
  const root = planRng(runSeed);
  return COURTYARD_ENCOUNTER_TABLE.map((def, i) => {
    const rng = root.fork(`enc:${i + 1}`);
    const choice = rng.weighted(def.motifs, (m) => m.weight);
    const motif = COURTYARD_MOTIFS[choice.motif] ?? COURTYARD_MOTIFS.husk_choir;
    const elite = def.elite
      ? { defId: rng.weighted(COURTYARD_ELITE_WEIGHTS, (e) => e.weight).defId, modifier: rollEliteModifier(rng) }
      : null;
    const units = motifUnits(motif, def.budget);
    return buildPlan(rng, motif.id, def.budget, packsOf(units, def.budget), sockets, elite);
  });
}

// ───────────────────────────── runtime ─────────────────────────────

export type CourtyardStage = 'intro' | 'between' | 'fighting' | 'chest' | 'ending' | 'done' | 'defeat';

interface CourtyardRuntime {
  readonly start: CourtyardStart;
  readonly room: RoomInstance;
  readonly plans: readonly EncounterPlan[];
  readonly hud: DungeonHudState;
  /** Index (0-based) of the active encounter, or of the next one between encounters. */
  index: number;
  cleared: number;
  enc: EncounterRuntime | null;
  /** Spawn host of the active encounter (built once per encounter, no per-step allocation). */
  encHost: EncounterHost | null;
  stage: CourtyardStage;
  /** Seconds left in 'intro' / 'between' / 'ending'. */
  timer: number;
  readonly cursor: ArrivalCursor;
  readonly urn: InteractableView;
  readonly chest: InteractableView;
  readonly views: readonly InteractableView[];
  roomEntered: boolean;
}

const runtimes = new WeakMap<WorldLike, CourtyardRuntime>();

/** True if `w` runs Courtyard Spoils (startCourtyard ran on it). */
export function isCourtyardWorld(w: WorldLike): boolean {
  return runtimes.has(w);
}

/** The run's encounter plans (read-only; tests, the balance harness, telemetry). */
export function courtyardPlans(w: WorldLike): readonly EncounterPlan[] | null {
  return runtimes.get(w)?.plans ?? null;
}

/** Interactables of a courtyard world (the urn and the reliquary), or null. The views update in place. */
export function courtyardInteractables(w: WorldLike): readonly InteractableView[] | null {
  return runtimes.get(w)?.views ?? null;
}

function announce(w: WorldLike, text: string, sub: string, style: 'room' | 'victory' | 'defeat'): void {
  w.emitFx({ type: 'announce', text, sub, style });
}

/** Start Courtyard Spoils in `w` (F's CourtyardSession; the hero is created by the session with createHero). */
export function startCourtyardRun(w: WorldLike, s: CourtyardStart): void {
  const area = Number.isFinite(s.areaLevel) && s.areaLevel >= 1 ? Math.floor(s.areaLevel) : courtyardArea(s.heroLevel);
  const start: CourtyardStart = { runSeed: s.runSeed, run: s.run, heroLevel: s.heroLevel, areaLevel: area };
  const room = courtyardRoom(w.map);
  const pos = courtyardInteractablePositions(w.map);
  const urn: InteractableView = { id: COURTYARD_URN_ID, kind: 'urn', pos: pos.urn, state: 'idle', roomId: room.id };
  const chest: InteractableView = { id: COURTYARD_CHEST_ID, kind: 'chest', pos: pos.chest, state: 'locked', roomId: room.id };
  const hud: DungeonHudState = {
    areaId: 'courtyard', descent: 0, floor: 1, floors: 1, roomId: room.id, roomRole: 'courtyard',
    roomsCleared: 0, roomsTotal: COURTYARD_ENCOUNTER_COUNT, sealed: false, remaining: 0, areaLevel: area,
    checkpointSeq: 0, exit: null,
  };
  const d = w.director;
  d.mode = 'dungeon';
  d.phase = 'intermission';
  d.countdown = COURTYARD_PACING.introSec;
  d.wave = 0;
  d.totalWaves = COURTYARD_ENCOUNTER_COUNT;
  d.enemiesAlive = 0;
  d.enemiesRemainingInWave = 0;
  d.elapsed = 0;
  d.dungeon = hud;
  runtimes.set(w, {
    start, room, plans: planCourtyard(s.runSeed, room.spawns), hud, index: 0, cleared: 0, enc: null, encHost: null, stage: 'intro',
    timer: COURTYARD_PACING.introSec, cursor: { cursor: 0 }, urn, chest, views: [urn, chest], roomEntered: false,
  });
  announce(w, COURTYARD_BANNERS.intro.title, `Area ${area}. The dead stir in ${COURTYARD_PACING.introSec} seconds.`, 'room');
}

function host(rt: CourtyardRuntime): EncounterHost {
  const run = rt.start.run, p = rt.index + 1;
  return {
    areaLevel: rt.start.areaLevel, roomId: rt.room.id, sockets: rt.room.spawns, cursor: rt.cursor,
    dropKey: (spawn) => courtyardSpawnKey(run, p, spawn),
  };
}

function beginNext(w: WorldLike, rt: CourtyardRuntime): void {
  const d = w.director;
  const plan = rt.plans[rt.index];
  rt.stage = 'fighting';
  d.phase = 'fighting';
  d.countdown = 0;
  d.wave = rt.index + 1;
  const hero = w.player();
  if (!rt.roomEntered && hero) {
    rt.roomEntered = true;
    w.events.emit('roomEntered', { entity: hero, roomId: rt.room.id });
  }
  rt.encHost = host(rt);
  rt.enc = beginEncounter(w, plan, rt.encHost);
  const name = COURTYARD_MOTIFS[plan.motif]?.name ?? COURTYARD_BANNERS.between.title;
  announce(w, name, `Encounter ${rt.index + 1} of ${COURTYARD_ENCOUNTER_COUNT}`, 'room');
  w.emitFx({ type: 'sfx', id: 'wave_start' });
}

function onClear(w: WorldLike, rt: CourtyardRuntime): void {
  const d = w.director;
  rt.cleared++;
  rt.hud.roomsCleared = rt.cleared;
  rt.hud.checkpointSeq++;
  rt.enc = null;
  rt.encHost = null;
  if (rt.cleared === 1 && rt.urn.state === 'idle') {
    // SPEC §1.3: the opening urn breaks by itself on the first clear, as the first step of the gather cascade.
    rt.urn.state = 'open';
    w.emitFx({ type: 'interact', kind: 'urn', phase: 'open', id: rt.urn.id, pos: { x: rt.urn.pos.x, y: rt.urn.pos.y } });
    w.emitFx({ type: 'sfx', id: 'urn_break', pos: { x: rt.urn.pos.x, y: rt.urn.pos.y } });
    dropFrom(w, { kind: 'urn', key: courtyardUrnKey(rt.start.run), pos: { x: rt.urn.pos.x, y: rt.urn.pos.y }, roomId: rt.room.id });
  }
  w.events.emit('roomCleared', { roomId: rt.room.id });
  w.emitFx({ type: 'sfx', id: 'wave_clear' });
  d.phase = 'intermission';
  if (rt.cleared < COURTYARD_ENCOUNTER_COUNT) {
    breath(w);
    rt.index++;
    rt.stage = 'between';
    rt.timer = COURTYARD_PACING.betweenSec;
    d.countdown = rt.timer;
    announce(w, COURTYARD_BANNERS.between.title, `${rt.cleared} of ${COURTYARD_ENCOUNTER_COUNT} cleared`, 'room');
  } else {
    rt.stage = 'chest';
    rt.timer = 0;
    d.countdown = 0;
    rt.chest.state = 'idle';
    announce(w, COURTYARD_BANNERS.reliquary.title, 'Open it on the ritual circle.', 'room');
  }
}

/**
 * Between encounters: refill flask charges and heal a little (COURTYARD_PACING.clearFlaskRefill / clearHealFrac).
 * The heal goes through combat `heal()`, so it is seen (FX 'heal': motes, flash, light) and fires 'healed'; a refill
 * that fills the flask drops its progress, as addPotionFill does (fix 2, QA LOOT-V2-3).
 */
function breath(w: WorldLike): void {
  const hero = w.player();
  const st = hero?.player;
  if (!hero || !st || !hero.alive) return;
  st.potionCharges = Math.min(st.potionMax, st.potionCharges + COURTYARD_PACING.clearFlaskRefill);
  if (st.potionCharges >= st.potionMax) st.potionFill = 0;
  const h = hero.health;
  if (h && COURTYARD_PACING.clearHealFrac > 0) heal(w, hero, h.max * COURTYARD_PACING.clearHealFrac);
}

function openChest(w: WorldLike, rt: CourtyardRuntime): void {
  const hero = w.player();
  rt.chest.state = 'open';
  const at = { x: rt.chest.pos.x, y: rt.chest.pos.y };
  w.emitFx({ type: 'interact', kind: 'chest', phase: 'open', id: rt.chest.id, pos: at });
  w.emitFx({ type: 'sfx', id: 'chest_open', pos: at });
  if (hero) w.events.emit('interacted', { entity: hero, kind: 'chest', id: rt.chest.id });
  dropFrom(w, { kind: 'chest', key: courtyardChestKey(rt.start.run), pos: at, roomId: rt.room.id });
  rt.stage = 'ending';
  rt.timer = COURTYARD_PACING.runEndDelaySec;
}

function defeat(w: WorldLike, rt: CourtyardRuntime): void {
  const d = w.director;
  if (rt.enc) abortEncounter(rt.enc);
  rt.stage = 'defeat';
  d.phase = 'defeat';
  d.countdown = 0;
  const n = Math.min(COURTYARD_ENCOUNTER_COUNT, Math.max(1, rt.index + 1));
  announce(w, COURTYARD_BANNERS.defeat.title, `The courtyard claims you in encounter ${n} of ${COURTYARD_ENCOUNTER_COUNT}.`, 'defeat');
  w.emitFx({ type: 'sfx', id: 'defeat' });
}

/** Step 7a for a courtyard world. Sets enemiesAlive / enemiesRemainingInWave and the HUD state every step. */
export function updateCourtyard(w: WorldLike, dt: number): boolean {
  const rt = runtimes.get(w);
  if (!rt) return false;
  const d = w.director;
  const over = rt.stage === 'done' || rt.stage === 'defeat';
  if (!over) {
    const hero = w.player();
    if (hero && !hero.alive) defeat(w, rt);
  }
  switch (rt.stage) {
    case 'intro':
    case 'between':
      rt.timer = Math.max(0, rt.timer - dt);
      d.countdown = rt.timer;
      if (rt.timer <= 1e-9) beginNext(w, rt);
      break;
    case 'fighting':
      if (rt.enc && rt.encHost && stepEncounter(w, rt.enc, rt.encHost)) onClear(w, rt);
      break;
    case 'chest': {
      const hero = w.player();
      if (hero && hero.alive && livingHostiles(w) === 0
        && Math.hypot(hero.pos.x - rt.chest.pos.x, hero.pos.y - rt.chest.pos.y) <= COURTYARD_PACING.chestRadius + 1e-9) openChest(w, rt);
      break;
    }
    case 'ending':
      rt.timer = Math.max(0, rt.timer - dt);
      if (rt.timer <= 1e-9) {
        rt.stage = 'done';
        rt.hud.exit = { kind: 'runEnd', result: 'cleared' };
        d.phase = 'victory';
        announce(w, COURTYARD_BANNERS.victory.title, `${COURTYARD_ENCOUNTER_COUNT} of ${COURTYARD_ENCOUNTER_COUNT} cleared. The reliquary is yours.`, 'victory');
      }
      break;
    default:
      break;
  }
  if (d.phase === 'fighting' || d.phase === 'intermission') d.elapsed += dt;
  rt.hud.remaining = writeEncounterCounts(w, rt.stage === 'fighting' ? rt.enc : null);
  rt.hud.sealed = rt.stage === 'fighting';
  d.dungeon = rt.hud;
  return true;
}

/** Test / harness accessor: the runtime stage of a courtyard world (null for any other world). */
export function courtyardStage(w: WorldLike): CourtyardStage | null {
  return runtimes.get(w)?.stage ?? null;
}
