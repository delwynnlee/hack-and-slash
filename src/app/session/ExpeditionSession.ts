/**
 * An Ossuary expedition as a GameSession (SPEC §2.5, §5.6, §6.1, §6.8–§6.9, §8.4–§8.5; M2_PLAN §3.3 F). Owner: stream F.
 *
 * One session = one expedition from Chapel → Descend (or Continue) until Rest, the expedition's end or the title. It
 * owns the current floor's `DungeonLayout`, the RunDoc checkpoint and the world of the room being played:
 *
 *  - Start (constructor): a new expedition (`ops.begin`, C's `beginExpedition`: the run advance, the first RunDoc at the
 *    floor entry) or a resume (`ops.resume`, C's `resumeExpedition`: 'exact' / 'replan' / 'shifted'; null →
 *    `NoExpeditionToResume`, the shell opens the Chapel with a notice). `ops.enterFloor` at every floor start and after a
 *    resume. Every world is built from the RunDoc: `roomStartOf(doc, layout, presentation)` → `roomMap` (chamber) or
 *    `floorMap` (floor view) → `new World(map, chamberSeed(layout, room, visit, ledger.attempt))` → the hero
 *    (`createHero` at `map.playerSpawn` from `heroSpec(doc.carry)`, R6) → `startDungeonRoom` (places it) → `installLoot`
 *    (the previous world's ledger, R20; the saved ground of that room in the map frame; floor view: GROUND_CAP_FLOOR).
 *    C's start notice (a 'shifted' resume: SHIFTED_NOTICE plus any rescue loss; a new expedition: a replaced
 *    checkpoint's rescue loss) is announced into the first world as 'info' banners of ≤ NOTICE_MAX_CHARS each.
 *  - Exits (`dungeon.exit`, set by B's director, R8): a door / trapdoor / ladder of a chamber is a CHAMBER TRANSITION —
 *    `host.suspend('transition')`, fade out FADE_OUT_MS (CSS opacity, `host.fade`), then at black: `settleLoot` →
 *    `groundSnapshots` (+ origin = FLOOR frame) → `recordRoom` → `enterRoom` (exitTarget) → the next world → `attachWorld`
 *    → `checkpoint(doc, 'transition')` → `launchWorld(w, { clock: 'transition' })` (one SIM_DT, a tagged frame) →
 *    `unsuspend` and fade in FADE_IN_MS (the new world's first frames run under it; the saves pump one document per
 *    frame there). Floor view: doors never exit (the director follows the hero; a room change is a frame-spread
 *    checkpoint, `recordRoom` alone); the trapdoor / ladder call `takeInWorldExit(w)` inside an IN_WORLD_FADE_MS fade
 *    (B's director moves the hero in place; should it ever refuse, the session rebuilds the floor world at the target,
 *    the same as a chamber swap, settled first).
 *  - Stairs (`exit.kind 'stairs'`, floors 1–2): `suspend('stairs')`, `ui.showStairsSummary(summary)` ("Leave it?" first
 *    when Rare+ is left anywhere on the floor; spoils = this floor's only). A pause there (backgrounding, rotation, a
 *    context loss) replaces the summary: `resume()` shows it again. `stairsDescend()` (UiCallbacks.onStairsDescend): `completeFloor` →
 *    `nextFloor` → `enterFloor` → a fade to the next floor's entry with `checkpoint(doc, 'stairs')` and `stairs_descend`.
 *    `rest()` (onRest): the floor left is detached (`attachWorld(null)`), then the same checkpoint at the next floor's
 *    entry, then the session ends ('rest') and the shell opens the Chapel with the Forge highlighted. From `toNextFloor`
 *    on, the floor-1 world is never folded into the floor-2 doc (`fold` judges the world's floor). `leaveIt('goBack')`:
 *    `cancelExit` and play resumes.
 *  - With the Vigil enabled, entering its arena saves phase 1's carry and the 50% transition saves phase 2's.
 *    A death or Continue replays the saved phase from those vitals. Disabling the Vigil moves a saved arena hero to
 *    the antechamber. Its defeat books the kill and unlock once. The open gate ends the expedition in victory.
 *    Either floor-3 end asks "Leave it?" if Rare+ remains anywhere on the floor.
 *  - The sealed Vigil gate (`exit.kind 'runEnd'`, floor 3): `settleLoot` → `completeFloor(d, 3)` (unlocks the next
 *    Descent) → `ops.end('gate', stats)` → expedition results after RESULTS_DELAY_MS. From `ops.end` on, nothing writes
 *    or hands out a checkpoint (`runDoc()` null, onHidden writes nothing): an ended expedition never comes back. Pause →
 *    Abandon during the banner shows the results at once (`abandon()` → 'results').
 *  - Death (R7: director phase 'defeat', exit null), booked in the frame that shows it (`bookDeath`): `attachWorld(null)`
 *    (the detach snapshot of the live ledger), `recordDeath` (the room of death keeps its kills and ground; the checkpoint
 *    at the floor entry, arrival 'respawn', the risen hero's full vitals, deaths + 1), `ops.noteDeath()` (attempt + 1)
 *    and `checkpoint(doc, 'transition')` — so an app kill during the fall cannot undo it (SPEC §5.6, MASTER §9). Then
 *    RISE_DELAY_MS for the fall (visual only: nothing of it is tallied or checkpointed), a fade, and at black the next
 *    world at the floor entry from `runInfo().ledger`, `attachWorld`, `checkpoint(doc, 'transition')`.
 *  - Saves: a `checkpointSeq` increase (every room clear, R12) folds the room into the RunDoc and queues a frame-spread
 *    'roomClear' checkpoint; `pump()` writes one document per frame otherwise. The profile pulls the live checkpoint at
 *    every run write through `ProfileWorldSource.runDoc` (a pagehide mid-encounter saves the live kills and ground).
 *    `onHidden` flushes synchronously. Statistics (ExpeditionStats) are folded at every checkpoint.
 *  - Resume time: `opts.tapAt` (the Continue tap) to the first gameplay frame of the resumed world, both on the shell's
 *    clock (`host.now()`, never the rAF timestamp; not clamped) (`resumeMs`, report v3 "resumed: yes (chamber 6, 1.4 s to
 *    playable)"; smoke asserts ≤ 2 s).
 *  - Report v3: room rows per visit, the fade-in ends (RunTelemetry.fadeInEnded), the expedition's floor times and
 *    secrets (M2Sources.expedition), the navigation log's 'branch' (a room off the main path entered after the exit was
 *    seen) and 'secretDetour' (the trapdoor). Results: flasks, dodges and the highest hit summed over every world.
 *    The Loot section and the pickup counters (M2Sources.loot) are the session's (QA Q9): every world's `lootStats` is
 *    folded into `LootTotals` before the world is discarded (`launch`, `bookDeath`, the gate, `end`), plus the live
 *    world. The pickups line's currency (M2Sources.currency) is what this session's worlds delivered to the wallet,
 *    counted at the loot sink (`tallied`) like ExpeditionStats, the leaving settles' piles included. "Rare+ left"
 *    (M2Sources.rarePlusLeft): the Rare+ items left on the floors this session descended from (the stairs' "Leave it?"
 *    list when Descend / Rest was taken) plus the Rare+ ground of the live checkpoint (every room of this floor, the
 *    live world's included).
 *  - Abandon (pause → Abandon, R21): `abandon()` ends the expedition (`ops.end('abandoned')`); `end(status)` from the
 *    shell (title, a new session) keeps it resumable: the live checkpoint is written first. Every world left for good
 *    (a swap, the stairs, the gate, end, abandon; also the app hidden) is settled with `settleLoot(w, { leaving: true })`
 *    before its ground is snapshotted: the gather completes and EVERY currency pile is banked, those of a room still
 *    being fought included (QA Q11: a transit room is left mid-fight through an open door; its kills stay checkpointed).
 *    A death banks the currency piles only (`currencyOnly`: nothing is picked up), before the detach.
 * Shell hooks beyond GameSession (the CourtyardSession shape): `bagView`, `inventoryChanged`, `refreshLoadout`,
 * `applySettings`, `tapThroughAllowed`, `floorMap` (UiCallbacks.getFloorMap), `report`.
 */
import { OSSUARY_FLOORS, SEALED_GATE_TEXT, SHIFTED_NOTICE, ossuaryArea } from '../../content/dungeons/ossuary/descents';
import { worldLootPool } from '../../content/items/pools';
import { GROUND_CAP_FLOOR } from '../../content/loot/rules';
import { addStats, enterRoom, nextFloor, recordBossDeath, recordBossPhase, recordDeath, recordRoom, regularRoomIds, roomStartOf, startCarryOf, withoutVigil } from '../../meta/expedition';
import type { ExpeditionStats, ProfileView, RunDoc } from '../../meta/types';
import { cancelExit, dungeonHud, roomProgress, startDungeonRoom, takeInWorldExit, vigilView } from '../../sim/dungeon/director';
import { sealsDoors } from '../../sim/dungeon/encounters';
import { chamberSeed, exitTarget, type ExitTarget } from '../../sim/dungeon/flow';
import { dungeonVersions } from '../../sim/dungeon/generate';
import { ossuaryUrnKey } from '../../sim/dungeon/keys';
import { mapDungeonInfo } from '../../sim/dungeon/layout';
import { floorMap, roomMap } from '../../sim/dungeon/stamp';
import type { DungeonLayout, PresentationMode, RoomProgress } from '../../sim/dungeon/types';
import { createHero, heroCarry } from '../../sim/hero/create';
import { syncHeroPowers } from '../../sim/items/powers';
import { applyLoadout } from '../../sim/hero/loadout';
import type { HeroCarry } from '../../sim/hero/types';
import { itemTitle } from '../../sim/items/describe';
import type { ItemInstance } from '../../sim/items/types';
import { groundSnapshots, installLoot, lootLedger, lootStats, lootView, setLootFilter, setLootOptions, settleLoot } from '../../sim/loot/runtime';
import { isRarePlus, rarePlusCount } from '../../sim/loot/snapshots';
import type { GroundSnapshot, LootLedger, LootSink } from '../../sim/loot/types';
import type { DungeonExit, Entity, FxEvent, Rarity } from '../../sim/types';
import { World } from '../../sim/world';
import type { FloorMapInput, NavigationLog, RunSummary, SpoilsSummary, StairsSummary, StorageUsage } from '../../ui/types';
import type { BakeProbeResult, Settings } from '../contracts';
import type { ProfileService, ProfileWorldSource, RunResumeKind } from '../profile/types';
import { M2Telemetry, type FloorLayoutLog } from '../telemetry/m2';
import type { RunTelemetry } from '../telemetry/RunTelemetry';
import { bagViewOf, bestFind, type BagView } from './CourtyardSession';
import { expeditionOps, type ExpeditionOps } from './expeditionOps';
import { generateFloorLogged } from './floorLayoutLog';
import { worldKillCounts } from './killCounts';
import { RESULTS_DELAY_MS } from './LabSession';
import { LootTotals } from './lootTotals';
import type { GameSession, SessionEnd, SessionHost } from './types';

/** Chamber transition fade (SPEC §6.1): out, swap inside the black, in. */
export const FADE_OUT_MS = 160;
export const FADE_IN_MS = 220;
/** Floor view: the trapdoor / ladder's in-world fade (SPEC §6.9 "0.3 s fade and camera snap"), half out, half in. */
export const IN_WORLD_FADE_MS = 300;
/** The fall before the rise at the floor entry (SPEC §5.6). */
export const RISE_DELAY_MS = 1500;
/** SPEC §8.5 / §10: Continue → first gameplay frame. */
export const RESUME_BUDGET_MS = 2000;
/** One HUD 'info' banner's text at most (an announce holds ≈ 2 s; C's notices are split into banners of this size). */
export const NOTICE_MAX_CHARS = 90;

/** Continue found nothing to resume (none saved, or the saved one was stale and rescued). */
export class NoExpeditionToResume extends Error {
  constructor() { super('No expedition to resume'); this.name = 'NoExpeditionToResume'; }
}

export interface ExpeditionSessionOptions {
  /** Loaded by the shell before construction (as for the courtyard). */
  profile: ProfileService;
  settings: Settings;
  /** Chapel → Descend (a new expedition into Descent 1..5) or Continue (the saved RunDoc). */
  start: { kind: 'new'; descent: number } | { kind: 'continue' };
  /** 'floor' only while `floorView` is enabled on this device (the RunDoc's preference is not a version, R19). */
  presentation: PresentationMode;
  /** `?dungeonSeed=N` (SPEC §8.7). Default: `expeditionSeed(ledger.seed, run)` (C's beginExpedition). */
  runSeed?: number;
  /** `?forceDrop=<rarity>`: LootContext.debugForce of the first world. */
  debugForce?: Rarity;
  /** The report flag "debug drops: yes". */
  debugDrops: boolean;
  /** `?floor=N`, `?revealSecret=1` (SPEC §8.7; smoke "ossuary"). */
  debug?: { floor?: 1 | 2 | 3; revealSecret?: boolean; bossPhase?: 1 | 2 };
  vigilEnabled?: boolean;
  namedEnabled?: boolean;
  /** Report v3 inputs the shell owns (as CourtyardSessionOptions.report). */
  report?: { storage?: () => StorageUsage | null; prepareMs?: number; probe?: () => BakeProbeResult | null };
  /** The profile's expedition ops (default `expeditionOps(profile)`; the shell keeps one per profile). */
  ops?: ExpeditionOps;
  /** `performance.now()` of the Continue / Descend tap: `resumeMs` is measured from it. */
  tapAt?: number;
}

type Phase = 'play' | 'dying' | 'fadeOut' | 'fadeIn' | 'stairs' | 'ending' | 'over';
type Pending =
  | { kind: 'room'; target: Extract<ExitTarget, { kind: 'room' }> }
  | { kind: 'inWorld'; exit: DungeonExit }
  | { kind: 'floor' }
  | { kind: 'rise' };

const RARITY_RANK: Readonly<Record<Rarity, number>> = { common: 0, magic: 1, rare: 2, set: 3, legendary: 4, mythic: 5 };

/**
 * Statistics gathered between two checkpoints: items, the best find and currency as they reach the profile (`tallied`, the
 * worlds' loot sink), level-ups from the frames' FX; world counters are read at the fold.
 */
interface StatsAcc { items: ExpeditionStats['itemsByRarity']; ash: number; embers: number; tears: number; levels: number; elites: number; best: ItemInstance | null }

const emptyAcc = (): StatsAcc => ({ items: { common: 0, magic: 0, rare: 0, legendary: 0, set: 0, mythic: 0 }, ash: 0, embers: 0, tears: 0, levels: 0, elites: 0, best: null });

/** Hero counters of one world at the last fold. */
interface WorldBase { kills: number; dealt: number; taken: number; xp: number; playSec: number }

/** The results' hero counters that ExpeditionStats lacks (flasks, dodges, highest hit), summed over the worlds left. */
interface HeroTotals { potionsUsed: number; dodges: number; highestHit: number }

/** What the profile held when a spoils window opened (the session, or the current floor for the stairs summary). */
interface SpoilsBase { uids: Set<string>; wallet: Readonly<Record<string, number>>; resumed: boolean }

export class ExpeditionSession implements GameSession {
  readonly kind = 'expedition' as const;
  readonly runSeed: number;
  readonly descent: number;
  readonly presentation: PresentationMode;
  /** How the expedition started: 'new', or the resume kind. */
  readonly startKind: 'new' | RunResumeKind;
  /**
   * C's notice for this start, announced in the first world as 'info' banners (`noticeBanners`, each ≤ NOTICE_MAX_CHARS):
   * Continue — SHIFTED_NOTICE, with C's rescue loss appended when `recovered` was full; a new expedition — the loss of a
   * replaced checkpoint's ground (`ExpeditionStartInfo.notice`). Null when there is none.
   */
  readonly notice: string | null;
  readonly ops: ExpeditionOps;
  private readonly opts: ExpeditionSessionOptions;
  /**
   * Settings → Loot as last applied (`applySettings`; the shell hands a NEW object per change): every later world is
   * built with it, so a change made mid-expedition holds past the next door (never `opts.settings`, the start's copy).
   */
  private settings: Settings;
  private readonly profile: ProfileService;
  private layoutValue: DungeonLayout;
  private docValue: RunDoc;
  private worldValue: World;
  private host: SessionHost | null = null;
  private telemetry: RunTelemetry | null = null;
  private m2: M2Telemetry | null = null;
  /** Every floor this session generated: hash, fallback, attempts, ms (report v3 **Layouts**; SPEC §6.5 step 10). */
  private readonly layoutLog: FloorLayoutLog[] = [];
  private phase: Phase = 'play';
  private phaseAt = 0;
  private pending: Pending | null = null;
  private fadeOutMs = FADE_OUT_MS;
  private fadeInMs = FADE_IN_MS;
  private lastCheckpoint = 0;
  private lastTime = 0;
  private lastRoomId = -1;
  /** Report v3: BakeStats.seq at the latest room row or world launch (-1: none; QA Q13). */
  private bakeSeq = -1;
  private acc: StatsAcc = emptyAcc();
  private base!: WorldBase;
  private firstRuns: boolean;
  private debugForce: Rarity | undefined;
  private ended = false;
  /**
   * The hero died and the death is already booked (SPEC §5.6, R7): from the defeat until the risen world launches. The
   * checkpoint is the death checkpoint (the floor entry, full vitals, deaths + 1), so an app kill during the 1.5 s fall
   * or the rise fade cannot undo the death.
   */
  private dead = false;
  /** Captured on the sim step that crosses 50%, before later steps in the same frame can spend vitals. */
  private phaseTwoCarry: HeroCarry | null = null;
  private vigilBooked = false;
  private endResult: 'gate' | 'victory' | 'abandoned' | null = null;
  private unlocked: number | null = null;
  private summaryValue: RunSummary | null = null;
  private readonly startLevel: number;
  /** The expedition results' spoils: what the profile held when this session started. */
  private readonly sessionBase: SpoilsBase;
  /** The stairs summary's spoils ("this floor only"): what the profile held when this floor (or the resume) started. */
  private floorBase: SpoilsBase;
  private heroTotals: HeroTotals = { potionsUsed: 0, dodges: 0, highestHit: 0 };
  /** Report v3 Loot (QA Q9): the loot counters of every world left (each folded once), read with the live world's. */
  private readonly lootTotals = new LootTotals();
  /** Report v3 "Rare+ left": the Rare+ items on the ground of the floors this session left by the stairs. */
  private rareLeftBefore = 0;
  /**
   * Report v3 pickups "currency +N" (M2Sources.currency): every Ash / Ember / Tear this session's worlds delivered to the
   * profile (`tallied`), ground-cap conversions and the leaving settles' piles included (a chamber swap's, Rest's, the
   * gate's, the end's and Abandon's pickup FX go to a world Game never drains again, or after the recorder closed). A
   * Continue is a new session: it counts from 0, as the Loot section (`LootTotals`).
   */
  private readonly delivered = { ash: 0, embers: 0, tears: 0 };
  /** The summary on screen while the session waits at the stairs (re-shown after a pause replaced it). */
  private stairsValue: StairsSummary | null = null;
  private bagCache: BagView = { badge: 0, rarity: null, full: false };
  private bagVersion = -1;
  private bagDirty = true;
  /** Resume: ms from the Continue tap to the first gameplay frame (null until measured or for a new expedition). */
  resumeMs: number | null = null;
  private resumePending: boolean;
  /** Transitions performed (chamber swaps, floor changes, rises) and the last swap time (ms; smoke, report). */
  transitions = 0;
  lastSwapMs = 0;

  constructor(opts: ExpeditionSessionOptions) {
    this.opts = opts;
    this.settings = opts.settings;
    const profile = opts.profile;
    this.profile = profile;
    this.ops = opts.ops ?? expeditionOps(profile);
    this.presentation = opts.presentation;
    this.debugForce = opts.debugForce;
    const before = safeView(profile);
    const resumed = opts.start.kind === 'continue';
    this.sessionBase = { uids: profileUids(before), wallet: { ...(before?.wallet ?? {}) }, resumed };
    this.floorBase = this.sessionBase;
    const v = dungeonVersions();
    let doc: RunDoc;
    let ledger: LootLedger;
    if (opts.start.kind === 'new') {
      const floor = opts.vigilEnabled && opts.debug?.bossPhase ? 3 : opts.debug?.floor;
      const info = this.ops.begin(opts.start.descent, v, {
        presentation: opts.presentation,
        ...(opts.runSeed !== undefined ? { runSeed: opts.runSeed } : {}),
        ...(floor !== undefined ? { floor } : {}),
      });
      doc = info.doc;
      ledger = info.ledger;
      this.firstRuns = info.firstRuns;
      this.startLevel = info.heroLevel;
      this.startKind = 'new';
      this.notice = info.notice ?? null;
      this.resumePending = false;
    } else {
      const r = this.ops.resume(v);
      if (!r) throw new NoExpeditionToResume();
      doc = r.doc;
      ledger = r.ledger;
      this.firstRuns = r.firstRuns;
      this.startLevel = r.heroLevel;
      this.startKind = r.kind;
      this.notice = r.notice;
      this.resumePending = opts.tapAt !== undefined;
    }
    if (opts.debug?.revealSecret) doc = { ...doc, rooms: { ...doc.rooms, secretRevealed: true } };
    this.runSeed = doc.runSeed;
    this.descent = doc.descent;
    this.layoutValue = generateFloorLogged(this.layoutLog, doc.runSeed, doc.descent, doc.floor);
    if (!opts.vigilEnabled) doc = withoutVigil(doc, this.layoutValue);
    if (opts.vigilEnabled && opts.start.kind === 'new' && opts.debug?.bossPhase && this.layoutValue.boss !== null) {
      const door = this.layoutValue.edges.find(e => e.kind === 'door' && (e.a === this.layoutValue.boss || e.b === this.layoutValue.boss));
      doc = enterRoom(doc, this.layoutValue.boss, door ? 'door' : 'entry', door?.id ?? null);
      doc = recordBossPhase(doc, opts.debug.bossPhase, doc.carry);
    }
    this.docValue = this.atArenaEntry(doc);
    this.ops.enterFloor(doc.descent, doc.floor, this.areaLevel);
    this.worldValue = this.buildWorld(this.docValue, ledger, startCarryOf(this.docValue));
    if (this.notice) for (const text of noticeBanners(this.notice)) this.worldValue.emitFx({ type: 'announce', text, style: 'info' });
    this.resetBase();
  }

  // ───────────── accessors ─────────────

  get world(): World { return this.worldValue; }
  get layout(): DungeonLayout { return this.layoutValue; }
  /** The last committed checkpoint (the live one is `liveDoc()`). */
  get doc(): Readonly<RunDoc> { return this.docValue; }
  get floor(): number { return this.docValue.floor; }
  get areaLevel(): number { return this.docValue.areaLevels[this.docValue.floor - 1] ?? ossuaryArea(this.descent, this.docValue.floor); }
  /** The session's transition state (smoke, tests). */
  get state(): Phase { return this.phase; }
  /** The report v3 collector (the shell feeds UI metrics into it). */
  get report(): M2Telemetry | null { return this.m2; }
  /** The recorder this session began (null before start). */
  get recorder(): RunTelemetry | null { return this.telemetry; }

  // ───────────── GameSession ─────────────

  start(host: SessionHost): void {
    this.host = host;
    const w = this.worldValue;
    this.attach(w);
    // The run-start writes (hero → run → account) are queued by C's beginExpedition / resume; the first pumps run under
    // the first fade-in. The Inc 1 service writes the hero at once ('transition').
    this.ops.checkpoint(this.docValue, 'transition');
    host.fade?.(true, 0);
    // Report v3 counts bakes / LRU drops from here: the title / Chapel backdrop's bakes are not this expedition's (Q16).
    const renderBase = host.renderer.bakeStats?.() ?? null;
    this.bakeSeq = renderBase?.seq ?? -1;
    const swap = host.launchWorld(w, { clock: 'reset', reason: this.startKind === 'new' ? 'expedition' : 'expedition resume', ...(this.opts.tapAt !== undefined ? { startedAt: this.opts.tapAt } : {}) });
    host.fade?.(false, FADE_IN_MS);
    this.lastSwapMs = swap;
    const p = w.player()?.player;
    const t = host.beginTelemetry({
      kind: 'expedition', tier: 'hollow', seed: this.runSeed, debugDrops: this.opts.debugDrops,
      ...(p?.heroId ? { heroId: p.heroId } : {}),
    });
    this.telemetry = t;
    // "Frame after fade-in" (SPEC §9) is the first frame once the fade-in has ended (afterFrame announces it).
    t.trackFades();
    const m2 = new M2Telemetry('expedition', this.areaLevel, this.startLevel, this.opts.debugDrops);
    const rep = this.opts.report ?? {};
    m2.setSources({
      // The expedition's, not the live chamber's (QA Q9): every world left plus the live one.
      loot: () => this.lootTotals.with(this.worldValue),
      saves: () => this.profile.saveStats?.() ?? null,
      storage: () => rep.storage?.() ?? null,
      render: () => host.renderer.bakeStats(),
      audio: () => ({ bakeMs: host.audio.bakeBusyMs, pendingBakes: host.audio.pendingBakes, prepareMs: rep.prepareMs ?? null }),
      hero: () => {
        const h = this.worldValue.player()?.player;
        return h ? { level: h.level, xp: h.xp ?? 0, xpToNext: h.xpToNext ?? 0 } : null;
      },
      rarePlusLeft: () => this.rareLeftBefore + rarePlusCount(this.liveDoc().ground),
      // Counted where it reaches the wallet (`tallied`), as ExpeditionStats: the drained pickup FX miss the settles' piles.
      currency: () => this.delivered,
      playSec: () => this.profile.playSec(),
      heroFirsts: () => this.profile.firsts?.() ?? null,
      // Report v3 floor times (C7 evidence) and secrets: the expedition's statistics with the live floor folded in.
      expedition: () => {
        const d = this.liveDoc();
        return { floorSec: [...d.stats.floorSec], secretsFound: d.stats.secretsFound, layouts: this.layoutLog };
      },
    });
    m2.setExpedition({
      descent: this.descent, floors: OSSUARY_FLOORS.length, presentation: this.presentation,
      resumed: this.startKind === 'new' ? null : { kind: this.startKind, chamber: this.docValue.rooms.visited.length },
    });
    m2.setProbe(rep.probe?.() ?? null);
    m2.setRenderBase(renderBase);
    t.m2 = m2;
    this.m2 = m2;
    this.noteRoom(w, swap);
    this.lastTime = w.time;
    this.lastCheckpoint = dungeonHud(w)?.checkpointSeq ?? 0;
    this.phase = 'play';
  }

  afterFrame(now: number, _intervalMs: number, fx: readonly FxEvent[]): 'continue' | 'end' {
    const host = this.host;
    if (!host || this.ended) return 'continue';
    const w = this.worldValue;
    if (this.resumePending && this.opts.tapAt !== undefined) {
      // Measured with the shell's clock (performance.now), never the rAF timestamp: Chrome stamps a frame with its
      // vsync time, which can precede the end of the click task that ran the whole synchronous resume. Not clamped.
      this.resumePending = false;
      this.resumeMs = host.now() - this.opts.tapAt;
      this.m2?.noteResume(this.resumeMs);
    }
    const dt = w.time - this.lastTime;
    this.lastTime = w.time;
    if (dt > 0) this.profile.addPlaySec(dt);
    let saved = false;
    if (!this.dead && this.endResult === null && this.opts.vigilEnabled && dungeonHud(w)?.roomRole === 'boss') {
      // The script holds the kill time through the loot presentation, even when the frame's FX buffer fills.
      const fightSec = this.vigilBooked ? null : vigilView(w)?.fightSec ?? null;
      if (fightSec !== null) this.bookVigil(fightSec);
      if (this.phaseTwoCarry || fightSec !== null) {
        this.commit(this.foldLive(), 'bossPhase');
        this.phaseTwoCarry = null;
        saved = true;
      }
    }
    // A death is booked in the frame that shows it (SPEC §5.6, R7): also under a fade-in.
    if (!this.dead && (this.phase === 'play' || this.phase === 'fadeIn') && w.director.phase === 'defeat') {
      this.m2?.observe(w);
      this.bookDeath(w);
      this.phase = 'dying';
      this.phaseAt = now;
    }
    // The fall and the rise fade are visual only: nothing of them is tallied or checkpointed (the death is).
    const live = !this.dead && this.endResult === null;
    if (live) this.noteFx(fx, w.playerId);
    const hud = dungeonHud(w);
    if (live && hud && hud.checkpointSeq > this.lastCheckpoint) {
      this.lastCheckpoint = hud.checkpointSeq;
      if (!saved) this.commit(this.foldLive(), 'roomClear');
      saved = true;
    }
    if (live && this.presentation === 'floor' && hud && hud.roomId !== this.lastRoomId && this.phase === 'play') {
      // Floor view: a door crossing is a room change inside the world (R8): recordRoom alone, frame-spread.
      const from = this.lastRoomId;
      const before = this.docValue;
      if (!saved) this.commit(this.foldLive(), 'roomClear');
      saved = true;
      this.noteBranch(before, from, hud.roomId);
      this.noteRoom(w, 0, undefined, true);
    }
    if (!saved) this.profile.pump?.();

    switch (this.phase) {
      case 'play': {
        const exit = hud?.exit ?? null;
        if (exit) this.onExit(exit, now, host);
        break;
      }
      case 'dying':
        if (now - this.phaseAt >= RISE_DELAY_MS) this.beginFade({ kind: 'rise' }, now, host, 'rise');
        break;
      case 'fadeOut':
        // The CSS transition starts at the style recalc AFTER the frame that toggled the overlay, not at that frame's
        // rAF time: the fade-out is timed from the next frame, so the overlay is fully opaque when the chamber bakes
        // (smoke "ossuary" measured 0.83 opacity at the swap when timed from the toggling frame).
        if (this.phaseAt < 0) this.phaseAt = now;
        else if (now - this.phaseAt >= this.fadeOutMs) this.atBlack(now, host);
        break;
      case 'fadeIn':
        if (now - this.phaseAt >= this.fadeInMs) {
          this.phase = 'play';
          this.telemetry?.fadeInEnded();
        }
        break;
      case 'ending':
        if (now - this.phaseAt >= RESULTS_DELAY_MS) {
          this.finishResults(host);
          return 'end';
        }
        break;
      case 'stairs':
      case 'over':
        break;
    }
    return 'continue';
  }

  pause(_reason: string): 'menu' | 'pill' { return 'menu'; }

  resume(): void {
    this.bagDirty = true;
    // The pause menu (backgrounding, rotation, a context loss) replaced the stairs summary — the UI shows one screen at
    // a time, and the sim is held with input off: show the summary again, or the stairs would be a dead end.
    if (this.phase === 'stairs' && this.stairsValue && this.host && !this.ended) this.host.ui.showStairsSummary(this.stairsValue);
  }

  onHidden(): void {
    // The flush pulls the live checkpoint (ProfileWorldSource.runDoc) at its run write. An item mid-gather (A: state
    // 'gathering') is in neither the bag nor a ground snapshot until it lands, and the OS may kill a backgrounded app: the
    // gather completes first (A's settle: into the bag, or back on the ground with the bag full). Never after a death (A),
    // across the stairs fade (the next floor's entry is already the checkpoint) or once the expedition has ended (the
    // gate, Abandon: nothing is pulled then, and writing a checkpoint would bring it back).
    // Every currency pile is banked too (`leaving`: a pile is not in the ground snapshot, its kill is in the checkpoint).
    if (!this.ended && this.endResult === null && !this.dead && this.pending?.kind !== 'floor') settleLoot(this.worldValue, { leaving: true });
    this.profile.flushNow('hidden');
  }

  /**
   * Leave from outside (title, a new session, context loss). The expedition stays resumable: the live checkpoint is
   * written first (C's `checkpoint`, then the profile's flush). `abandon()` is the explicit end.
   */
  end(status: SessionEnd): void {
    if (this.ended) return;
    const host = this.host;
    if (this.endResult === null && this.phase !== 'over') {
      if (this.dead || this.pending?.kind === 'floor') {
        // The death checkpoint (the fall, the rise fade) or the next floor's entry (the stairs fade) is already the
        // committed doc; the world on screen must not be folded over it.
        this.ops.checkpoint(this.docValue, 'runEnd');
      } else {
        // The live world (play, fade-in, the stairs, a door's fade-out): items mid-gather reach the bag first (A).
        settleLoot(this.worldValue, { leaving: true });
        this.commit(this.foldLive(), 'runEnd');
      }
    }
    this.lootTotals.fold(this.worldValue);
    this.ended = true;
    this.phase = 'over';
    if (!host) return;
    host.detach(this);
    if (this.telemetry && !this.telemetry.finished) {
      this.m2?.finish(this.worldValue);
      host.closeTelemetry(this.endResult === 'gate' || this.endResult === 'victory' ? 'victory' : status === 'rest' || status === 'completed' || status === 'stopped' ? 'abandoned' : status);
    }
    // Detach first (the last hero snapshot), then the safe point: no run write can pull this ended session's runDoc().
    this.profile.attachWorld?.(null);
    this.profile.savePoint('runEnd');
    host.unsuspend?.();
  }

  summary(): RunSummary | null { return this.summaryValue ?? this.buildSummary(); }

  // ───────────── UI entry points (routed by the shell's UiCallbacks) ─────────────

  /** Stairs summary → Descend (UiCallbacks.onStairsDescend): the next floor's entry chamber. */
  stairsDescend(): void {
    const host = this.host;
    if (!host || this.phase !== 'stairs') return;
    if (this.floor >= OSSUARY_FLOORS.length) return;
    this.stairsValue = null;
    this.toNextFloor();
    host.audio.play?.('stairs_descend', undefined);
    this.beginFade({ kind: 'floor' }, host.now(), host, 'transition');
  }

  /** Stairs summary → Rest at the Chapel (UiCallbacks.onRest): checkpoint at the next floor's entry, then the Chapel. */
  rest(): void {
    const host = this.host;
    if (!host || this.phase !== 'stairs' || this.stairsValue?.runEnd) return;
    if (this.floor < OSSUARY_FLOORS.length) {
      this.toNextFloor();
      // No world of the next floor is built before the Chapel: detach the floor just left (its last snapshot: ledger,
      // level, kills) BEFORE the next floor's checkpoint. Attached, it was pulled at that run write
      // (ProfileWorldSource.runDoc, level with the pin) and folded over the next floor's entry: Continue then started
      // floor 2 with floor 1's cleared rooms, opened chests, secret and ground (final QA). C's order is the new world
      // attached before an explicit checkpoint; with no new world, the old one is detached first (as at a death).
      this.profile.attachWorld?.(null);
    }
    this.ops.checkpoint(this.docValue, 'stairs');
    this.stairsValue = null;
    this.endResult = null;
    this.phase = 'over';
    this.end('rest');
    host.enterChapel?.({ highlightForge: true });
  }

  /** "Leave it?" answered (UiCallbacks.onLeaveIt): 'goBack' clears the stairs exit and play resumes. */
  leaveIt(choice: 'leave' | 'goBack'): void {
    const host = this.host;
    if (!host || this.phase !== 'stairs') return;
    if (choice === 'leave') {
      if (this.stairsValue?.runEnd) {
        this.finishGate(host.now(), host, this.stairsValue.runEnd);
        this.stairsValue = null;
        this.finishResults(host);
      }
      return;
    }
    cancelExit(this.worldValue);
    this.stairsValue = null;
    this.phase = 'play';
    host.unsuspend?.();
  }

  /**
   * Pause → Abandon (R21): the expedition ends (its ground is lost, as items left behind are); the shell then opens the
   * Chapel. Returns 'results' when the expedition had already ended at the floor-3 gate (the pause opened during the
   * results banner): nothing is ended twice, its results show at once and the shell must not open the Chapel over them.
   */
  abandon(): 'abandoned' | 'results' {
    if (this.ended) return 'abandoned';
    if (this.endResult !== null) {
      const host = this.host;
      if (host && this.phase === 'ending') { this.finishResults(host); return 'results'; }
      return 'abandoned';
    }
    let doc: RunDoc;
    if (this.dead || this.pending?.kind === 'floor') doc = this.docValue;
    else {
      settleLoot(this.worldValue, { leaving: true });
      doc = this.foldLive();
    }
    this.docValue = doc;
    this.endResult = 'abandoned';
    this.ops.end('abandoned', doc.stats);
    this.phase = 'over';
    this.end('abandoned');
    return 'abandoned';
  }

  /** Pause → Floor map inputs (UiCallbacks.getFloorMap; E's model applies the "seen" rule, R22). */
  floorMap(): FloorMapInput | null {
    if (this.ended || this.endResult !== null) return null;
    const doc = this.liveDoc();
    const visited = doc.rooms.visited.includes(doc.current.roomId) ? [...doc.rooms.visited] : [...doc.rooms.visited, doc.current.roomId];
    const groundRare: { roomId: number; rarity: Rarity }[] = [];
    for (const g of doc.ground) if (isRarePlus(g.item.rarity)) groundRare.push({ roomId: g.roomId, rarity: g.item.rarity });
    return {
      layout: this.layoutValue,
      floorName: OSSUARY_FLOORS[doc.floor - 1]?.name ?? '',
      currentRoomId: dungeonHud(this.worldValue)?.roomId ?? doc.current.roomId,
      visited, cleared: [...doc.rooms.cleared], secretRevealed: doc.rooms.secretRevealed, groundRare,
    };
  }

  // ───────────── shell hooks (the CourtyardSession shape) ─────────────

  bagView(): BagView {
    const lv = lootView(this.worldValue);
    const version = lv ? lv.version : 0;
    if (this.bagDirty || version !== this.bagVersion) {
      this.bagDirty = false;
      this.bagVersion = version;
      this.bagCache = bagViewOf(safeView(this.profile));
    }
    return this.bagCache;
  }

  inventoryChanged(loadout: boolean): void {
    this.bagDirty = true;
    if (loadout) this.refreshLoadout();
  }

  refreshLoadout(): void {
    const hero = this.worldValue.player();
    const st = hero?.player;
    if (!hero || !st) return;
    applyLoadout(hero, this.profile.heroSpec(null).equipped, st.level);
    syncHeroPowers(this.worldValue, hero);
  }

  applySettings(s: Settings): void {
    this.settings = s;
    setLootFilter(this.worldValue, { commonBelow: s.lootHideCommonBelow, magicBelow: s.lootHideMagicBelow });
    setLootOptions(this.worldValue, { gather: s.lootGather, autoPickup: s.autoPickup });
  }

  /** Tap-through outside an encounter (SPEC §4.10), never during a transition or the stairs. */
  tapThroughAllowed(): boolean {
    const d = this.worldValue.director;
    return !this.ended && this.phase === 'play' && d.phase !== 'fighting' && !d.dungeon?.sealed;
  }

  /**
   * The live checkpoint (pure: nothing is committed). ProfileWorldSource.runDoc returns it at every run write while
   * the expedition runs (`runDoc()`: null once it has ended).
   */
  liveDoc(): RunDoc {
    // Between the stairs and the next floor's world the committed doc is already the next floor's entry; from a death to
    // the rise it is the death checkpoint; once the expedition has ended nothing live is left to fold. Whatever the
    // phase, a world of another floor than the doc's is never folded (`fold`: the floor just left, from toNextFloor on).
    if (this.pending?.kind === 'floor' || this.phase === 'over' || this.dead || this.endResult !== null) return this.docValue;
    return this.fold(false);
  }

  /** ProfileWorldSource.runDoc: the live checkpoint, or null once the expedition ended (the gate, Abandon) or the session did. */
  runDoc(): RunDoc | null {
    return this.ended || this.endResult !== null ? null : this.liveDoc();
  }

  // ───────────── internals: worlds ─────────────

  /** Build the world of the doc's current room (chamber) or floor (floor view). */
  private buildWorld(doc: RunDoc, ledger: LootLedger, carry: HeroCarry | null): World {
    const layout = this.layoutValue;
    const start = roomStartOf(doc, layout, this.presentation);
    if (doc.floor === 3) start.vigil = !!this.opts.vigilEnabled;
    // R13 belt and braces: a spent urn (its key already rolled, e.g. a crash before the clear's checkpoint) is not listed.
    if (ledger.rolledKeys.includes(ossuaryUrnKey(doc.run, doc.descent))) start.urnPending = false;
    const map = this.presentation === 'floor' ? floorMap(layout) : roomMap(layout, start.room.id);
    const w = new World(map, chamberSeed(layout, start.room.id, start.visit, ledger.attempt));
    const hero = createHero(w, { x: map.playerSpawn.x, y: map.playerSpawn.y }, this.profile.heroSpec(carry));
    syncHeroPowers(w, hero);
    startDungeonRoom(w, start);
    const origin = mapDungeonInfo(map)?.origin ?? { x: 0, y: 0 };
    const saved = this.presentation === 'floor' ? doc.ground : doc.ground.filter((g) => g.roomId === start.room.id);
    const s = this.settings;
    installLoot(w, {
      ledger,
      ctx: {
        pool: worldLootPool(!!this.opts.namedEnabled),
        areaId: 'ossuary', areaLevel: start.areaLevel, descent: doc.descent, floor: doc.floor, classId: 'revenant',
        playSecAtWorldStart: this.profile.playSec(), knownVerses: [], firstRuns: this.firstRuns,
        ...(this.debugForce ? { debugForce: this.debugForce } : {}),
      },
      sink: this.tallied(this.profile.lootSink()),
      filter: { commonBelow: s.lootHideCommonBelow, magicBelow: s.lootHideMagicBelow },
      gather: s.lootGather,
      autoPickup: s.autoPickup,
      ground: saved.map((g) => ({ item: g.item, x: g.x - origin.x, y: g.y - origin.y, roomId: g.roomId })),
      ...(this.presentation === 'floor' ? { groundCap: GROUND_CAP_FLOOR } : {}),
    });
    // `?forceDrop` is the first world's only (LootContext.debugForce clears itself inside that world).
    this.debugForce = undefined;
    return w;
  }

  /**
   * Attach the profile to `w` (every hero write snapshots its ledger and level; every run write pulls the live doc). Called
   * once per world, before it steps (start, every launch): the bestiary counts (`kills`) are that world's cumulative
   * counts (killCounts.ts). A world of death is detached at the defeat and never re-attached: a kill during the fall is
   * not folded.
   */
  private attach(w: World): void {
    this.phaseTwoCarry = null;
    if (this.opts.vigilEnabled && this.floor === 3) {
      w.events.on('bossPhase', ({ phase }) => {
        const hero = w.player();
        if (phase === 2 && hero && this.worldValue === w && this.docValue.current.bossPhase !== 2) {
          this.phaseTwoCarry = heroCarry(w, hero);
        }
      });
    }
    const kills = worldKillCounts(w, (t) => { if (t.rank === 'elite') this.acc.elites++; });
    const src: ProfileWorldSource = {
      ledger: () => lootLedger(w),
      hero: () => {
        const p = w.player()?.player;
        return p ? { level: p.level, xp: p.xp ?? 0 } : null;
      },
      playSec: () => this.profile.playSec(),
      runDoc: () => (this.worldValue !== w ? null : this.runDoc()),
      kills: () => kills,
    };
    this.profile.attachWorld?.(src);
  }

  /** Swap to `next` inside the black (the profile attached BEFORE the checkpoint, C's order). */
  private launch(next: World, reason: string, host: SessionHost, t0: number): void {
    this.addHeroTotals(this.worldValue);
    this.lootTotals.fold(this.worldValue);
    this.worldValue = next;
    this.attach(next);
    this.ops.checkpoint(this.docValue, reason === 'stairs' ? 'stairs' : 'transition');
    // Report v3 floor view: the world left's final stream / burst counters, before the launch's bake restarts them.
    const before = host.renderer.bakeStats?.();
    this.m2?.noteRender(before);
    if (before?.seq !== undefined) this.bakeSeq = before.seq;
    const swap = host.launchWorld(next, { clock: 'transition', reason, startedAt: t0 });
    this.lastSwapMs = swap;
    this.transitions++;
    this.m2?.noteSwap(swap);
    this.noteRoom(next, swap);
    this.lastTime = next.time;
    this.lastCheckpoint = dungeonHud(next)?.checkpointSeq ?? 0;
    this.resetBase();
    this.bagDirty = true;
  }

  private onExit(exit: DungeonExit, now: number, host: SessionHost): void {
    if (exit.kind === 'stairs') {
      if (this.floor >= OSSUARY_FLOORS.length) { this.openStairs(host, 'gate', now); return; }
      this.openStairs(host);
      return;
    }
    if (exit.kind === 'runEnd') { this.openStairs(host, exit.result === 'victory' ? 'victory' : 'gate', now); return; }
    if (exit.kind === 'trapdoor') this.navigate('secretDetour', `secret detour: the trapdoor into the reliquary (floor ${this.floor})`);
    if (this.presentation === 'floor') {
      if (exit.kind === 'door') { cancelExit(this.worldValue); return; }   // R8: never an exit in the floor view
      this.beginFade({ kind: 'inWorld', exit }, now, host, 'transition', IN_WORLD_FADE_MS / 2, IN_WORLD_FADE_MS / 2);
      return;
    }
    const t = exitTarget(exit);
    if (t.kind !== 'room') return;
    this.beginFade({ kind: 'room', target: t }, now, host, 'transition');
  }

  private beginFade(p: Pending, now: number, host: SessionHost, why: 'transition' | 'rise', outMs = FADE_OUT_MS, inMs = FADE_IN_MS): void {
    void now;
    this.pending = p;
    this.phase = 'fadeOut';
    this.phaseAt = -1;
    this.fadeOutMs = outMs;
    this.fadeInMs = inMs;
    host.suspend?.(why);
    host.fade?.(true, outMs);
  }

  /** The overlay is black: perform the pending swap, then fade in. */
  private atBlack(now: number, host: SessionHost): void {
    const p = this.pending;
    this.pending = null;
    const t0 = host.now();
    const old = this.worldValue;
    if (!p) { this.phase = 'play'; host.unsuspend?.(); return; }
    if (p.kind === 'room') {
      const ledger = this.leave(old, true);
      const before = this.docValue;
      this.docValue = this.atArenaEntry(enterRoom(this.foldLive(), p.target.roomId, p.target.arrival, p.target.fromDoor));
      this.noteBranch(before, before.current.roomId, p.target.roomId);
      this.launch(this.buildWorld(this.docValue, ledger, this.docValue.carry), 'transition', host, t0);
    } else if (p.kind === 'inWorld') {
      if (takeInWorldExit(old)) {
        // The floor world took the exit in place: recordRoom alone (the hero's new room is `current`). The room's report
        // row opens now (the director's HUD follows at its next step; the play-phase check then sees no change).
        const from = this.lastRoomId;
        const before = this.docValue;
        this.commit(this.foldLive(), 'transition');
        const to = this.docValue.current.roomId;
        if (to !== from) {
          this.noteBranch(before, from, to);
          this.noteRoom(old, 0, to, true);
        }
      } else {
        // Defensive (B's director takes every floor-view trapdoor / ladder in place; this runs only if it refuses one):
        // rebuild the floor world at the target, as a chamber swap. A's recipe: settle the loot BEFORE the ground
        // snapshot (an item caught mid-gather with a full bag returns to the ground).
        const t = exitTarget(p.exit);
        const ledger = this.leave(old, true);
        this.docValue = this.foldLive();
        if (t.kind === 'room') this.docValue = enterRoom(this.docValue, t.roomId, t.arrival, t.fromDoor);
        this.launch(this.buildWorld(this.docValue, ledger, this.docValue.carry), 'transition', host, t0);
      }
    } else if (p.kind === 'floor') {
      const ledger = this.leave(old, false);
      this.launch(this.buildWorld(this.docValue, ledger, this.docValue.carry), 'stairs', host, t0);
    } else {
      // The rise (SPEC §5.6, R7, R20): the death was booked at the defeat (bookDeath: detach, recordDeath, noteDeath,
      // the death checkpoint); the next world at the floor entry with full vitals from runInfo().ledger.
      this.acc = emptyAcc();
      const ledger = this.ops.runInfo().ledger;
      const next = this.buildWorld(this.docValue, ledger, this.docValue.current.roomId === this.layoutValue.boss ? startCarryOf(this.docValue) : null);
      const risen = next.player();
      if (risen) this.docValue = { ...this.docValue, carry: heroCarry(next, risen) };
      this.dead = false;
      this.launch(next, 'rise', host, t0);
    }
    this.phase = 'fadeIn';
    this.phaseAt = now;
    host.unsuspend?.();
    host.fade?.(false, this.fadeInMs);
  }

  /**
   * The hero died (R7: director 'defeat'): book the death at once, in the frame that shows it, so the persisted state
   * says "died" whenever the app is killed afterwards (SPEC §5.6, MASTER §9). C's order: `attachWorld(null)` (the detach
   * snapshot: the live ledger, level / XP), `recordDeath` (the room of death keeps its kills and ground; the checkpoint
   * moves to the floor entry with arrival 'respawn' and the risen hero's full vitals; deaths + 1),
   * `noteDeath()` (attempt + 1), then the death checkpoint. Before the detach the world's currency piles are banked
   * (`settleLoot` `currencyOnly`, QA Q11: their kills stay dead, a pile is not in the ground snapshot); nothing is picked
   * up — the gather in progress stays on the room of death's ground (A). The 1.5 s fall and the rise
   * fade that follow are visual only: a DoT kill during the fall is neither recorded nor tallied, and its roll, ground
   * and XP are dropped with the world (consistent: the spawn re-arms with its key unrolled, so nothing is lost or doubled).
   */
  private bookDeath(w: World): void {
    settleLoot(w, { leaving: true, currencyOnly: true });
    // Report v3 Loot: the world of death counts as it stands now (a roll during the fall is dropped with it).
    this.lootTotals.fold(w);
    const p0 = roomProgress(w);
    const g = this.floorGround(w);
    const hero = w.player();
    const stats = this.statsDelta(w, p0);
    const best = this.betterOf(this.docValue, this.acc.best);
    this.profile.attachWorld?.(null);
    const carry = risenCarry(hero, this.docValue.carry);
    let doc = this.docValue;
    if (p0) {
      doc = this.opts.vigilEnabled && p0.roomId === this.layoutValue.boss
        ? recordBossDeath(doc, p0, g) : recordDeath(doc, p0, g, this.layoutValue.entry, carry);
    }
    doc = { ...doc, stats: addStats(doc.stats, stats), floorStats: addStats(doc.floorStats, stats), playSec: this.profile.playSec() };
    doc = withBest(doc, best);
    this.acc = emptyAcc();
    this.resetBase();
    this.ops.noteDeath();
    this.dead = true;
    this.commit(doc, 'transition');
  }

  /** Leaving `w` for another world: settle its loot (every pile banked: `leaving`), hand its ledger over (R20). */
  private leave(w: World, settle: boolean): LootLedger {
    if (settle) settleLoot(w, { leaving: true });
    return lootLedger(w) ?? this.ops.runInfo().ledger;
  }

  /** The current floor done (stairs): fold, completeFloor, nextFloor at the new layout's entry, enterFloor. */
  private toNextFloor(): void {
    const w = this.worldValue;
    settleLoot(w, { leaving: true });
    const doc = this.foldLive();
    // Report v3 "Rare+ left": this floor's Rare+ ground (the "Leave it?" list) is left for good.
    this.rareLeftBefore += rarePlusCount(doc.ground);
    const hero = w.player();
    const carry = hero ? heroCarry(w, hero) : doc.carry;
    this.ops.completeFloor(doc.descent, doc.floor);
    const layout = generateFloorLogged(this.layoutLog, doc.runSeed, doc.descent, doc.floor + 1);
    const next = nextFloor(doc, layout, carry);
    this.layoutValue = layout;
    this.docValue = next;
    this.ops.enterFloor(next.descent, next.floor, this.areaLevel);
    // The stairs summary's spoils are this floor's only: the next floor counts from here.
    const v = safeView(this.profile);
    this.floorBase = { uids: profileUids(v), wallet: { ...(v?.wallet ?? {}) }, resumed: false };
  }

  private openStairs(host: SessionHost, runEnd?: 'gate' | 'victory', now = host.now()): void {
    const w = this.worldValue;
    // Not `leaving`: Go back returns to this world (Descend and Rest settle it for good in toNextFloor).
    settleLoot(w);
    const doc = this.liveDoc();
    if (runEnd && rarePlusCount(doc.ground) === 0) {
      this.finishGate(now, host, runEnd);
      return;
    }
    this.phase = 'stairs';
    host.suspend?.('stairs');
    const floorName = OSSUARY_FLOORS[doc.floor - 1]?.name ?? '';
    const v = safeView(this.profile);
    const left = doc.ground.filter((g) => isRarePlus(g.item.rarity))
      .map((g) => ({ uid: g.item.uid, rarity: g.item.rarity, name: itemTitle(g.item), roomId: g.roomId }));
    const s: StairsSummary = {
      descent: doc.descent, floor: doc.floor, floors: OSSUARY_FLOORS.length, floorName,
      timeSec: doc.floorStats.floorSec[doc.floor - 1] ?? 0,
      stats: doc.floorStats,
      spoils: this.spoilsOf(v, doc.floorStats, this.floorBase),
      leftBehind: left, ...(runEnd ? { runEnd } : {}),
    };
    this.stairsValue = s;
    host.ui.showStairsSummary(s);
  }

  private bookVigil(fightSec: number): void {
    const info = this.profile.recordVigilKill?.(this.descent, fightSec);
    if (info?.firstOnDescent && info.descentsUnlocked > this.descent) this.unlocked = this.descent + 1;
    this.vigilBooked = true;
  }

  /** Finish the floor at its sealed gate or at the open gate after the Vigil's defeat. */
  private finishGate(now: number, host: SessionHost, result: 'gate' | 'victory'): void {
    // The world is left for good: items mid-gather reach the bag first (A's settle, as at every swap).
    settleLoot(this.worldValue, { leaving: true });
    this.lootTotals.fold(this.worldValue);
    const doc = this.foldLive();
    this.docValue = doc;
    const arenaCleared = this.layoutValue.boss !== null && doc.rooms.cleared.includes(this.layoutValue.boss);
    if (result === 'victory' && !this.vigilBooked && arenaCleared) {
      // A Continue after the boss fell reads the original unlock from the profile's per-run kill receipt.
      this.bookVigil(0);
    }
    if (result === 'gate' && !arenaCleared) {
      const r = this.ops.completeFloor(doc.descent, doc.floor);
      this.unlocked = r.descentsUnlocked > doc.descent ? doc.descent + 1 : null;
    }
    const done = { ...doc, stats: addStats(doc.stats, { floorsCleared: 1 }) };
    this.docValue = done;
    this.endResult = result;
    this.ops.end(result, done.stats);
    this.phase = 'ending';
    this.phaseAt = now;
    host.suspend?.('stairs');
    this.m2?.finish(this.worldValue);
    if (this.telemetry && !this.telemetry.finished) {
      this.telemetry.observe(this.worldValue);
      host.closeTelemetry('victory');
    }
  }

  private finishResults(host: SessionHost): void {
    this.summaryValue = this.buildSummary();
    this.ended = true;
    this.phase = 'over';
    host.detach(this);
    // Detach first (the last hero snapshot), then the safe point: no run write can pull this ended session's runDoc().
    this.profile.attachWorld?.(null);
    this.profile.savePoint('runEnd');
    host.unsuspend?.();
    host.ui.showResults(this.summaryValue);
    host.enterResults();
  }

  // ───────────── internals: checkpoint and statistics ─────────────

  /** Keep the starting vitals on initial entry and across later checkpoints in the same arena. */
  private atArenaEntry(doc: RunDoc): RunDoc {
    if (!this.opts.vigilEnabled || doc.current.roomId !== this.layoutValue.boss || doc.rooms.cleared.includes(doc.current.roomId)) return doc;
    if (this.phaseTwoCarry) return recordBossPhase(doc, 2, this.phaseTwoCarry);
    return doc.current.phaseCarry ? doc : recordBossPhase(doc, doc.current.bossPhase ?? 1, doc.carry);
  }

  /** The world's ground in the FLOOR frame (RunDoc.ground, R1). */
  private floorGround(w: World): GroundSnapshot[] {
    const o = mapDungeonInfo(w.map)?.origin ?? { x: 0, y: 0 };
    return groundSnapshots(w).map((g) => ({ item: g.item, x: g.x + o.x, y: g.y + o.y, roomId: g.roomId }));
  }

  /**
   * Fold the live world into the committed doc (the room, its ground, the carry, statistics, playSec). A world built for
   * another floor than the doc's — the floor just left, from `toNextFloor` until the next floor's world launches (or the
   * session ends at Rest) — has nothing of that floor: the doc is returned as committed, never the old floor's rooms,
   * chests, secret, ground and statistics folded over the next floor's entry (final QA: a Rest wrote them).
   */
  private fold(commit: boolean): RunDoc {
    const w = this.worldValue;
    if (!this.worldOnDocFloor()) return this.docValue;
    const p = roomProgress(w);
    const hero = w.player();
    const carry = hero ? heroCarry(w, hero) : this.docValue.carry;
    let doc = p ? this.atArenaEntry(recordRoom(this.docValue, p, this.floorGround(w), carry)) : this.docValue;
    const d = this.statsDelta(w, p);
    doc = { ...doc, stats: addStats(doc.stats, d), floorStats: addStats(doc.floorStats, d), playSec: this.profile.playSec() };
    doc = withBest(doc, this.betterOf(this.docValue, this.acc.best));
    if (commit) {
      this.acc = emptyAcc();
      this.resetBase();
    }
    return doc;
  }

  private foldLive(): RunDoc { return this.fold(true); }

  /** The live world was built for the committed doc's floor (its map's layout; an unregistered map is not judged). */
  private worldOnDocFloor(): boolean {
    const l = mapDungeonInfo(this.worldValue.map)?.layout;
    return !l || l.floor === this.docValue.floor;
  }

  /** Commit `doc` and queue its checkpoint. */
  private commit(doc: RunDoc, reason: 'roomClear' | 'transition' | 'runEnd' | 'bossPhase'): void {
    this.docValue = doc;
    this.ops.checkpoint(doc, reason);
  }

  private resetBase(): void {
    const st = this.worldValue.player()?.player?.stats;
    this.base = {
      kills: st?.kills ?? 0, dealt: st?.damageDealt ?? 0, taken: st?.damageTaken ?? 0, xp: lootStats(this.worldValue)?.xp ?? 0,
      playSec: this.profile.playSec(),
    };
  }

  /**
   * Statistics since the last fold of `w` (hero counters; the window's items and currency tallied at the loot sink,
   * `tallied`, and its level-ups from FX; floor time) and against the committed doc: the room's first clear (a regular
   * room counts a room, R12; a sealed one also counts an encounter, R13), chests opened, the secret revealed.
   */
  private statsDelta(w: World, p: Readonly<RoomProgress> | null = roomProgress(w)): Partial<ExpeditionStats> {
    const st = w.player()?.player?.stats;
    const b = this.base;
    const a = this.acc;
    const doc = this.docValue;
    const room = p ? this.layoutValue.rooms.find((r) => r.id === p.roomId) : undefined;
    const newlyCleared = !!p && p.cleared && !doc.rooms.cleared.includes(p.roomId);
    const floorSec: number[] = [];
    floorSec[this.docValue.floor - 1] = Math.max(0, this.profile.playSec() - b.playSec);
    return {
      kills: Math.max(0, (st?.kills ?? 0) - b.kills),
      damageDealt: Math.max(0, Math.round((st?.damageDealt ?? 0) - b.dealt)),
      damageTaken: Math.max(0, Math.round((st?.damageTaken ?? 0) - b.taken)),
      // R12: regular rooms only (the HUD's count; the reliquary clears on its first visit but is no chamber of R).
      roomsCleared: newlyCleared && room && regularRoomIds(this.layoutValue).includes(room.id) ? 1 : 0,
      // R13 / ExpeditionStats: SEALED encounters only — a transit's stragglers never seal, never hold the opening urn,
      // and must not end `urnPending` (QA Q2).
      encountersCleared: newlyCleared && room && sealsDoors(room.role, room.encounter) ? 1 : 0,
      chestsOpened: p ? p.chestsOpened.filter((id) => !doc.rooms.chestsOpened.includes(id)).length : 0,
      secretsFound: p?.secretRevealed && !doc.rooms.secretRevealed ? 1 : 0,
      elites: a.elites,
      itemsByRarity: { ...a.items },
      ash: a.ash, embers: a.embers, tears: a.tears,
      xp: Math.round(Math.max(0, (lootStats(w)?.xp ?? 0) - b.xp) * 10) / 10,
      levels: a.levels,
      floorSec: Array.from({ length: floorSec.length }, (_, i) => floorSec[i] ?? 0),
    };
  }

  /**
   * The best find of the expedition and of the floor once `cand` (this checkpoint window's best pickup) is weighed
   * against the ones already saved (addStats alone would let a later, lesser window's best replace them).
   */
  private betterOf(doc: Readonly<RunDoc>, cand: ItemInstance | null): { stats: string | null; floor: string | null } {
    if (!cand) return { stats: doc.stats.bestFindUid, floor: doc.floorStats.bestFindUid };
    return { stats: this.better(doc.stats.bestFindUid, cand), floor: this.better(doc.floorStats.bestFindUid, cand) };
  }

  private better(uid: string | null, cand: ItemInstance): string {
    if (!uid || uid === cand.uid) return cand.uid;
    const cur = this.itemOf(uid);
    return !cur || beats(cand, cur) ? cand.uid : uid;
  }

  /** Fold the results' hero counters of a world being left (every new world builds a hero whose counters start at 0). */
  private addHeroTotals(w: World): void {
    const st = w.player()?.player?.stats;
    if (!st) return;
    const t = this.heroTotals;
    this.heroTotals = { potionsUsed: t.potionsUsed + (st.potionsUsed ?? 0), dodges: t.dodges + (st.dodges ?? 0), highestHit: Math.max(t.highestHit, st.highestHit ?? 0) };
  }

  /** Report v3 navigation log (SPEC §9: never counted for C7). */
  private navigate(choice: NavigationLog['choice'], detail: string): void {
    this.m2?.uiMetric({ kind: 'navigation', choice: { at: this.profile.playSec(), choice, detail } });
  }

  /**
   * SPEC §9 navigation "entering an optional branch after the exit was seen": the first entry into a room off the main
   * path (not critical, not the reliquary) from a main-path room, once the floor's exit room is seen (R22: visited, or
   * a door-edge neighbour of a visited room). `before` = the checkpoint before the move.
   */
  private noteBranch(before: Readonly<RunDoc>, fromId: number, toId: number): void {
    const layout = this.layoutValue;
    const from = layout.rooms.find((r) => r.id === fromId);
    const to = layout.rooms.find((r) => r.id === toId);
    if (!from || !to || to.critical || to.role === 'secret' || !from.critical) return;
    if (before.rooms.visited.includes(toId) || !exitSeen(layout, before.rooms.visited)) return;
    this.navigate('branch', `entered ${to.role} branch after seeing the exit (floor ${before.floor})`);
  }

  /**
   * The profile's loot sink as this session's worlds use it: what reaches the profile is tallied into the checkpoint
   * window (items by rarity, the best find, Ash / Embers / Tears). Counting deliveries rather than pickup FX also counts
   * what A's `settleLoot` banks when a world is left (a chamber swap, the gate, the end): those FX go to a world that is
   * discarded or no longer tallied, so about 40 % of an expedition's Ash and some items were missing from ExpeditionStats
   * (the stairs, results and Chapel rows; QA fix round, F1 verifier). Report v3's pickups currency reads the same
   * deliveries (`delivered`, M2Sources.currency). A dead hero picks nothing up and the rise resets
   * the window; once the expedition has ended nothing is folded any more.
   */
  private tallied(sink: LootSink): LootSink {
    return {
      bagFree: () => sink.bagFree(),
      tryTakeItem: (item) => {
        if (!sink.tryTakeItem(item)) return false;
        const a = this.acc;
        a.items[item.rarity]++;
        if (!a.best || beats(item, a.best)) a.best = item;
        return true;
      },
      addCurrency: (id, n) => {
        sink.addCurrency(id, n);
        this.acc[id] += n;
        this.delivered[id] += n;
      },
      addGlyph: (id) => sink.addGlyph(id),
      knownUid: (uid) => sink.knownUid(uid),
    };
  }

  /** FX of one frame: level-ups, the bag control's refresh (items and currency are tallied at the sink, `tallied`). */
  private noteFx(fx: readonly FxEvent[], playerId: number): void {
    for (let i = 0; i < fx.length; i++) {
      const e = fx[i];
      if (e.type === 'loot') {
        if (e.phase === 'pickup' || e.phase === 'bagFull') this.bagDirty = true;
      } else if (e.type === 'level' && e.entityId === playerId) this.acc.levels++;
    }
  }

  private itemOf(uid: string, v: ProfileView | null = safeView(this.profile)): ItemInstance | null {
    if (!v) return null;
    for (const it of v.bag) if (it && it.uid === uid) return it;
    for (const it of Object.values(v.equipped)) if (it && it.uid === uid) return it;
    for (const it of v.recovered) if (it.uid === uid) return it;
    return null;
  }

  /**
   * Report v3: a room row opens at every world launch (chamber) or room change (floor view). `inPlace`: the row opens
   * without a launch (a floor-view door crossing or an in-world exit), so it has no bake of its own.
   */
  private noteRoom(w: World, swapMs: number, at?: number, inPlace = false): void {
    const roomId = at ?? dungeonHud(w)?.roomId ?? this.docValue.current.roomId;
    this.lastRoomId = roomId;
    const room = this.layoutValue.rooms.find((r) => r.id === roomId);
    const bake = this.host?.renderer?.bakeStats?.();
    this.m2?.noteRender(bake);
    // The row's bake: the one its launch performed (BakeStats.seq advanced since the launch began; QA Q13), else none. A
    // row opened in place bakes nothing, even when the floor was re-baked in the room before it (a context-loss restore
    // or a resolution change: that bake is not this room's; the "Floor view" line counts it). A floor-view bake is its
    // entry bake (lastMs holds chamber bakes only).
    const seq = bake?.seq;
    const baked = !inPlace && !!bake && (seq !== undefined && this.bakeSeq >= 0 ? seq > this.bakeSeq : !bake.lastCached);
    if (seq !== undefined) this.bakeSeq = seq;
    const bakeMs = !bake || !baked ? 0 : bake.presentation === 'floor' ? bake.entryBakeMs ?? bake.lastMs : bake.lastMs;
    this.m2?.enterRoom(w, {
      floor: this.docValue.floor, roomId, role: room?.role ?? 'combat', template: room?.templateId ?? '?',
      swapMs: Math.round(swapMs * 10) / 10, bakeMs, rtMB: bake ? bake.residentRtMB : null,
    });
  }

  /**
   * Spoils since `base` (the session start for the results, the floor start for the stairs summary). After a mid-floor
   * Continue the items found before the resume are unknown to this session, so the saved best find (`stats.bestFindUid`,
   * still owned) joins the list. The best find is the saved one (`beats`: rarity, then item level), the item the Chapel
   * footer names too (one rule for the stairs, the results and the footer, QA Q18); none when it is no longer held;
   * `bestFind` only when nothing was recorded.
   */
  private spoilsOf(v: ProfileView | null, stats: ExpeditionStats, base: SpoilsBase): SpoilsSummary {
    const items = v ? newItems(v, base.uids) : [];
    if (v && base.resumed && stats.bestFindUid && !items.some((it) => it.uid === stats.bestFindUid)) {
      const saved = this.itemOf(stats.bestFindUid, v);
      if (saved) items.push(saved);
    }
    const upgrade = (uid: string): boolean => v?.markers(uid)?.compare === 'upgrade';
    const currency: SpoilsSummary['currency'] = {};
    if (v) {
      for (const [id, n] of Object.entries(v.wallet) as [keyof typeof v.wallet, number][]) {
        const gained = n - (base.wallet[id] ?? 0);
        if (gained > 0) currency[id] = gained;
      }
    }
    return {
      items: items.slice().sort((a, b) => RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity] || b.itemLevel - a.itemLevel)
        .map((it) => ({ uid: it.uid, rarity: it.rarity, name: itemTitle(it), upgrade: upgrade(it.uid) })),
      currency,
      xp: stats.xp,
      levelsGained: stats.levels,
      bestFindUid: stats.bestFindUid ? (items.some((it) => it.uid === stats.bestFindUid) ? stats.bestFindUid : null) : bestFind(items, upgrade),
    };
  }

  private buildSummary(): RunSummary {
    const w = this.worldValue;
    const doc = this.docValue;
    const s = doc.stats;
    const st = w.player()?.player?.stats;
    const t = this.heroTotals;
    const v = safeView(this.profile);
    // Items found and currency are the WHOLE expedition's (RunDoc stats, as the stairs summary and the Chapel footer):
    // after a Continue this session's profile delta holds only what was picked up since (QA Q18). The item list (the
    // prompt's choices) stays this session's, with the saved best find.
    const spoils = this.spoilsOf(v, s, this.sessionBase);
    const currency: SpoilsSummary['currency'] = {};
    if (s.ash > 0) currency.ash = s.ash;
    if (s.embers > 0) currency.embers = s.embers;
    if (s.tears > 0) currency.tears = s.tears;
    const itemsByRarity: Partial<Record<Rarity, number>> = {};
    for (const [r, n] of Object.entries(s.itemsByRarity) as [Rarity, number][]) if (n > 0) itemsByRarity[r] = n;
    return {
      outcome: this.endResult === 'gate' || this.endResult === 'victory' ? 'victory' : 'defeat',
      wave: doc.floor, totalWaves: OSSUARY_FLOORS.length,
      encountersCleared: s.encountersCleared,
      timeSec: s.floorSec.reduce((x, y) => x + y, 0),
      kills: s.kills, damageDealt: s.damageDealt, damageTaken: s.damageTaken,
      // Every world the session played (the worlds left are in heroTotals; ExpeditionStats has no such fields).
      highestHit: Math.max(t.highestHit, st?.highestHit ?? 0), potionsUsed: t.potionsUsed + (st?.potionsUsed ?? 0), dodges: t.dodges + (st?.dodges ?? 0),
      tier: 'hollow', newRecord: false, kind: 'expedition',
      spoils: { ...spoils, currency },
      ...(this.telemetry ? { runId: this.telemetry.meta.id } : {}),
      areaLevel: this.areaLevel,
      expedition: {
        descent: doc.descent, floorReached: doc.floor, floors: OSSUARY_FLOORS.length,
        roomsCleared: s.roomsCleared, encountersCleared: s.encountersCleared, deaths: s.deaths,
        end: this.endResult ?? 'abandoned', unlockedDescent: this.unlocked,
        gateText: this.endResult === 'gate' ? SEALED_GATE_TEXT : null,
        floorSec: [...s.floorSec],
        itemsByRarity,
      },
    };
  }
}

// ───────────── helpers ─────────────

/**
 * C's start notice as HUD 'info' banners of ≤ NOTICE_MAX_CHARS: SHIFTED_NOTICE and the rescue loss C appends to it
 * ("… while you were away 3 items left in the Ossuary could not be recovered: …", ≈ 110 chars) become two banners;
 * anything else is split at sentence ends, then at word breaks.
 */
export function noticeBanners(notice: string): string[] {
  const out: string[] = [];
  let rest = notice.trim();
  if (rest.startsWith(SHIFTED_NOTICE) && rest.length > SHIFTED_NOTICE.length) {
    out.push(SHIFTED_NOTICE);
    rest = rest.slice(SHIFTED_NOTICE.length).replace(/^[\s.:;,—-]+/, '');
  }
  for (const sentence of rest.split(/(?<=[.!?])\s+/)) {
    let s = sentence.trim();
    while (s.length > NOTICE_MAX_CHARS) {
      const cut = s.lastIndexOf(' ', NOTICE_MAX_CHARS);
      const at = cut > 0 ? cut : NOTICE_MAX_CHARS;
      out.push(s.slice(0, at).trim());
      s = s.slice(at).trim();
    }
    if (s) out.push(s);
  }
  return out;
}

/** `a` ranks above `b` as a find (rarity, then item level). */
function beats(a: ItemInstance, b: ItemInstance): boolean {
  return RARITY_RANK[a.rarity] > RARITY_RANK[b.rarity] || (a.rarity === b.rarity && a.itemLevel > b.itemLevel);
}

function withBest(doc: RunDoc, best: { stats: string | null; floor: string | null }): RunDoc {
  if (doc.stats.bestFindUid === best.stats && doc.floorStats.bestFindUid === best.floor) return doc;
  return { ...doc, stats: { ...doc.stats, bestFindUid: best.stats }, floorStats: { ...doc.floorStats, bestFindUid: best.floor } };
}

/**
 * The carry of the hero who rises at the floor entry (SPEC §5.6: full life and flasks): what `createHero` gives a hero
 * with this loadout (its maxima are the dead hero's; Rage, cooldowns and the dodge recharge reset).
 */
function risenCarry(dead: Entity | null | undefined, fallback: HeroCarry): HeroCarry {
  const st = dead?.player;
  if (!st) return { ...fallback, lifeFrac: 1, rage: 0, potionFill: 0, dodgeRecharge: 0, slotCooldowns: [0, 0, 0], powerCooldowns: {} };
  return { lifeFrac: 1, rage: 0, potions: st.potionMax, potionFill: 0, dodgeCharges: st.dodgeMax, dodgeRecharge: 0, slotCooldowns: [0, 0, 0], powerCooldowns: {} };
}

/** R22's "seen" rule for the floor's exit room: visited, or a door-edge neighbour of a visited room. */
function exitSeen(layout: DungeonLayout, visited: readonly number[]): boolean {
  if (visited.includes(layout.exit)) return true;
  for (const e of layout.edges) {
    if (e.kind !== 'door') continue;
    if ((e.a === layout.exit && visited.includes(e.b)) || (e.b === layout.exit && visited.includes(e.a))) return true;
  }
  return false;
}

function safeView(p: ProfileService): ProfileView | null {
  try { return p.view(); } catch { return null; }
}

function profileUids(v: ProfileView | null): Set<string> {
  const s = new Set<string>();
  if (!v) return s;
  for (const it of v.bag) if (it) s.add(it.uid);
  for (const it of Object.values(v.equipped)) if (it) s.add(it.uid);
  for (const it of v.recovered) s.add(it.uid);
  return s;
}

function newItems(v: ProfileView, before: ReadonlySet<string>): ItemInstance[] {
  const out: ItemInstance[] = [];
  const add = (it: ItemInstance | null | undefined): void => { if (it && !before.has(it.uid)) out.push(it); };
  for (const it of v.bag) add(it);
  for (const it of Object.values(v.equipped)) add(it);
  for (const it of v.recovered) add(it);
  return out;
}
