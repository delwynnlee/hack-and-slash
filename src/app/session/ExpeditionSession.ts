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
 *    A resume emits SHIFTED_NOTICE as an 'announce' FxEvent (style 'info') into the resumed world.
 *  - Exits (`dungeon.exit`, set by B's director, R8): a door / trapdoor / ladder of a chamber is a CHAMBER TRANSITION —
 *    `host.suspend('transition')`, fade out FADE_OUT_MS (CSS opacity, `host.fade`), then at black: `settleLoot` →
 *    `groundSnapshots` (+ origin = FLOOR frame) → `recordRoom` → `enterRoom` (exitTarget) → the next world → `attachWorld`
 *    → `checkpoint(doc, 'transition')` → `launchWorld(w, { clock: 'transition' })` (one SIM_DT, a tagged frame) →
 *    `unsuspend` and fade in FADE_IN_MS (the new world's first frames run under it; the saves pump one document per
 *    frame there). Floor view: doors never exit (the director follows the hero; a room change is a frame-spread
 *    checkpoint, `recordRoom` alone); the trapdoor / ladder call `takeInWorldExit(w)` inside an IN_WORLD_FADE_MS fade
 *    (B's stub returns false: the session then rebuilds the floor world at the target, the same as a chamber swap).
 *  - Stairs (`exit.kind 'stairs'`, floors 1–2): `suspend('stairs')`, `ui.showStairsSummary(summary)` ("Leave it?" first
 *    when Rare+ is left anywhere on the floor). `stairsDescend()` (UiCallbacks.onStairsDescend): `completeFloor` →
 *    `nextFloor` → `enterFloor` → a fade to the next floor's entry with `checkpoint(doc, 'stairs')` and `stairs_descend`.
 *    `rest()` (onRest): the same checkpoint at the next floor's entry, then the session ends ('rest') and the shell opens
 *    the Chapel with the Forge highlighted. `leaveIt('goBack')`: `cancelExit` and play resumes.
 *  - The sealed Vigil gate (`exit.kind 'runEnd'`, floor 3): `completeFloor(d, 3)` (unlocks the next Descent) →
 *    `ops.end('gate', stats)` → expedition results after RESULTS_DELAY_MS.
 *  - Death (R7: director phase 'defeat', exit null): RISE_DELAY_MS for the fall, then a fade; at black: `attachWorld(null)`
 *    (the detach snapshot), `recordDeath` (the room of death keeps its kills and ground), `ops.noteDeath()` (attempt + 1),
 *    the next world at the floor entry (arrival 'respawn', full vitals) from `runInfo().ledger`, `attachWorld`,
 *    `checkpoint(doc, 'transition')`.
 *  - Saves: a `checkpointSeq` increase (every room clear, R12) folds the room into the RunDoc and queues a frame-spread
 *    'roomClear' checkpoint; `pump()` writes one document per frame otherwise. The profile pulls the live checkpoint at
 *    every run write through `ProfileWorldSource.runDoc` (a pagehide mid-encounter saves the live kills and ground).
 *    `onHidden` flushes synchronously. Statistics (ExpeditionStats) are folded at every checkpoint.
 *  - Resume time: `opts.tapAt` (the Continue tap) to the first gameplay frame of the resumed world (`resumeMs`, report
 *    v3 "resumed: yes (chamber 6, 1.4 s to playable)"; smoke asserts ≤ 2 s).
 *  - Abandon (pause → Abandon, R21): `abandon()` ends the expedition (`ops.end('abandoned')`); `end(status)` from the
 *    shell (title, a new session) keeps it resumable: the live checkpoint is written first.
 * Shell hooks beyond GameSession (the CourtyardSession shape): `bagView`, `inventoryChanged`, `refreshLoadout`,
 * `applySettings`, `tapThroughAllowed`, `floorMap` (UiCallbacks.getFloorMap), `report`.
 */
import { OSSUARY_FLOORS, SEALED_GATE_TEXT, ossuaryArea } from '../../content/dungeons/ossuary/descents';
import { GROUND_CAP_FLOOR } from '../../content/loot/rules';
import { addStats, enterRoom, nextFloor, recordDeath, recordRoom, roomStartOf } from '../../meta/expedition';
import type { ExpeditionStats, ProfileView, RunDoc } from '../../meta/types';
import { cancelExit, dungeonHud, roomProgress, startDungeonRoom, takeInWorldExit } from '../../sim/dungeon/director';
import { chamberSeed, exitTarget, type ExitTarget } from '../../sim/dungeon/flow';
import { dungeonVersions, generateFloor } from '../../sim/dungeon/generate';
import { mapDungeonInfo } from '../../sim/dungeon/layout';
import { floorMap, roomMap } from '../../sim/dungeon/stamp';
import type { DungeonLayout, PresentationMode, RoomProgress } from '../../sim/dungeon/types';
import { createHero, heroCarry } from '../../sim/hero/create';
import { applyLoadout } from '../../sim/hero/loadout';
import type { HeroCarry } from '../../sim/hero/types';
import { itemTitle } from '../../sim/items/describe';
import type { ItemInstance } from '../../sim/items/types';
import { groundSnapshots, installLoot, lootLedger, lootStats, lootView, rarePlusLeft, setLootFilter, setLootOptions, settleLoot } from '../../sim/loot/runtime';
import { isRarePlus } from '../../sim/loot/snapshots';
import type { GroundSnapshot, LootLedger } from '../../sim/loot/types';
import type { DungeonExit, FxEvent, Rarity } from '../../sim/types';
import { World } from '../../sim/world';
import type { FloorMapInput, RunSummary, SpoilsSummary, StairsSummary, StorageUsage } from '../../ui/types';
import type { BakeProbeResult, Settings } from '../contracts';
import type { ProfileService, ProfileWorldSource, RunResumeKind } from '../profile/types';
import { M2Telemetry } from '../telemetry/m2';
import type { RunTelemetry } from '../telemetry/RunTelemetry';
import { bagViewOf, bestFind, type BagView } from './CourtyardSession';
import { expeditionOps, type ExpeditionOps } from './expeditionOps';
import { RESULTS_DELAY_MS } from './LabSession';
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
  debug?: { floor?: 1 | 2 | 3; revealSecret?: boolean };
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

/** Statistics gathered between two checkpoints (FX of the frames; world counters are read at the fold). */
interface StatsAcc { items: ExpeditionStats['itemsByRarity']; ash: number; embers: number; tears: number; levels: number; elites: number; best: ItemInstance | null }

const emptyAcc = (): StatsAcc => ({ items: { common: 0, magic: 0, rare: 0, legendary: 0, set: 0, mythic: 0 }, ash: 0, embers: 0, tears: 0, levels: 0, elites: 0, best: null });

/** Hero counters of one world at the last fold. */
interface WorldBase { kills: number; dealt: number; taken: number; xp: number; playSec: number }

export class ExpeditionSession implements GameSession {
  readonly kind = 'expedition' as const;
  readonly runSeed: number;
  readonly descent: number;
  readonly presentation: PresentationMode;
  /** How the expedition started: 'new', or the resume kind. */
  readonly startKind: 'new' | RunResumeKind;
  /** Continue: the notice shown in the resumed world (SHIFTED_NOTICE), else null. */
  readonly notice: string | null;
  readonly ops: ExpeditionOps;
  private readonly opts: ExpeditionSessionOptions;
  private readonly profile: ProfileService;
  private layoutValue: DungeonLayout;
  private docValue: RunDoc;
  private worldValue: World;
  private host: SessionHost | null = null;
  private telemetry: RunTelemetry | null = null;
  private m2: M2Telemetry | null = null;
  private phase: Phase = 'play';
  private phaseAt = 0;
  private pending: Pending | null = null;
  private fadeOutMs = FADE_OUT_MS;
  private fadeInMs = FADE_IN_MS;
  private lastCheckpoint = 0;
  private lastTime = 0;
  private lastRoomId = -1;
  private acc: StatsAcc = emptyAcc();
  private base!: WorldBase;
  private firstRuns: boolean;
  private debugForce: Rarity | undefined;
  private ended = false;
  private endStatus: 'victory' | 'defeat' | 'abandoned' = 'abandoned';
  private endResult: 'gate' | 'victory' | 'abandoned' | null = null;
  private unlocked: number | null = null;
  private summaryValue: RunSummary | null = null;
  private readonly startLevel: number;
  private readonly startUids: Set<string>;
  private readonly startWallet: Readonly<Record<string, number>>;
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
    const profile = opts.profile;
    this.profile = profile;
    this.ops = opts.ops ?? expeditionOps(profile);
    this.presentation = opts.presentation;
    this.debugForce = opts.debugForce;
    const before = safeView(profile);
    this.startUids = profileUids(before);
    this.startWallet = { ...(before?.wallet ?? {}) };
    const v = dungeonVersions();
    let doc: RunDoc;
    let ledger: LootLedger;
    if (opts.start.kind === 'new') {
      const info = this.ops.begin(opts.start.descent, v, {
        presentation: opts.presentation,
        ...(opts.runSeed !== undefined ? { runSeed: opts.runSeed } : {}),
        ...(opts.debug?.floor !== undefined ? { floor: opts.debug.floor } : {}),
      });
      doc = info.doc;
      ledger = info.ledger;
      this.firstRuns = info.firstRuns;
      this.startLevel = info.heroLevel;
      this.startKind = 'new';
      this.notice = null;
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
    this.docValue = doc;
    this.layoutValue = generateFloor(doc.runSeed, doc.descent, doc.floor);
    this.ops.enterFloor(doc.descent, doc.floor, this.areaLevel);
    this.worldValue = this.buildWorld(doc, ledger, doc.carry);
    if (this.notice) this.worldValue.emitFx({ type: 'announce', text: this.notice, style: 'info' });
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
    const swap = host.launchWorld(w, { clock: 'reset', reason: this.startKind === 'new' ? 'expedition' : 'expedition resume', ...(this.opts.tapAt !== undefined ? { startedAt: this.opts.tapAt } : {}) });
    host.fade?.(false, FADE_IN_MS);
    this.lastSwapMs = swap;
    const p = w.player()?.player;
    const t = host.beginTelemetry({
      kind: 'expedition', tier: 'hollow', seed: this.runSeed, debugDrops: this.opts.debugDrops,
      ...(p?.heroId ? { heroId: p.heroId } : {}),
    });
    this.telemetry = t;
    const m2 = new M2Telemetry('expedition', this.areaLevel, this.startLevel, this.opts.debugDrops);
    const rep = this.opts.report ?? {};
    m2.setSources({
      loot: () => lootStats(this.worldValue),
      saves: () => this.profile.saveStats?.() ?? null,
      storage: () => rep.storage?.() ?? null,
      render: () => host.renderer.bakeStats(),
      audio: () => ({ bakeMs: host.audio.bakeBusyMs, pendingBakes: host.audio.pendingBakes, prepareMs: rep.prepareMs ?? null }),
      hero: () => {
        const h = this.worldValue.player()?.player;
        return h ? { level: h.level, xp: h.xp ?? 0, xpToNext: h.xpToNext ?? 0 } : null;
      },
      rarePlusLeft: () => rarePlusLeft(this.worldValue),
      playSec: () => this.profile.playSec(),
      heroFirsts: () => this.profile.firsts?.() ?? null,
    });
    m2.setExpedition({
      descent: this.descent, floors: OSSUARY_FLOORS.length, presentation: this.presentation,
      resumed: this.startKind === 'new' ? null : { kind: this.startKind, chamber: this.docValue.rooms.visited.length },
    });
    m2.setProbe(rep.probe?.() ?? null);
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
      this.resumePending = false;
      this.resumeMs = Math.max(0, now - this.opts.tapAt);
      this.m2?.noteResume(this.resumeMs);
    }
    const dt = w.time - this.lastTime;
    this.lastTime = w.time;
    if (dt > 0) this.profile.addPlaySec(dt);
    this.noteFx(fx, w.playerId);
    let saved = false;
    const hud = dungeonHud(w);
    if (hud && hud.checkpointSeq > this.lastCheckpoint) {
      this.lastCheckpoint = hud.checkpointSeq;
      this.commit(this.foldLive(), 'roomClear');
      saved = true;
    }
    if (this.presentation === 'floor' && hud && hud.roomId !== this.lastRoomId && this.phase === 'play') {
      // Floor view: a door crossing is a room change inside the world (R8): recordRoom alone, frame-spread.
      if (!saved) this.commit(this.foldLive(), 'roomClear');
      saved = true;
      this.noteRoom(w, 0);
    }
    if (!saved) this.profile.pump?.();

    switch (this.phase) {
      case 'play': {
        if (w.director.phase === 'defeat') {
          this.phase = 'dying';
          this.phaseAt = now;
          this.m2?.observe(w);
          break;
        }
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
        if (now - this.phaseAt >= this.fadeInMs) this.phase = 'play';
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
  resume(): void { this.bagDirty = true; }

  onHidden(): void {
    // The profile pulls the live checkpoint (ProfileWorldSource.runDoc) at its run write; the fallback keeps it here.
    if (!this.ended && !this.ops.native.includes('checkpoint')) this.ops.checkpoint(this.liveDoc(), 'menu');
    this.profile.flushNow('hidden');
  }

  /**
   * Leave from outside (title, a new session, context loss). The expedition stays resumable: the live checkpoint is
   * written first (C's `checkpoint`, then the profile's flush). `abandon()` is the explicit end.
   */
  end(status: SessionEnd): void {
    if (this.ended) return;
    const host = this.host;
    this.ended = true;
    if (this.endResult === null && this.phase !== 'over') {
      if (this.phase === 'stairs' || this.phase === 'play' || this.phase === 'dying' || this.phase === 'fadeIn') {
        this.commit(this.foldLive(), 'runEnd');
      } else this.ops.checkpoint(this.docValue, 'runEnd');
    }
    this.phase = 'over';
    if (!host) return;
    host.detach(this);
    if (this.telemetry && !this.telemetry.finished) {
      this.m2?.finish(this.worldValue);
      host.closeTelemetry(this.endResult === 'gate' ? 'victory' : status === 'rest' || status === 'completed' || status === 'stopped' ? 'abandoned' : status);
    }
    this.profile.savePoint('runEnd');
    this.profile.attachWorld?.(null);
    host.unsuspend?.();
  }

  summary(): RunSummary | null { return this.summaryValue ?? this.buildSummary(); }

  // ───────────── UI entry points (routed by the shell's UiCallbacks) ─────────────

  /** Stairs summary → Descend (UiCallbacks.onStairsDescend): the next floor's entry chamber. */
  stairsDescend(): void {
    const host = this.host;
    if (!host || this.phase !== 'stairs') return;
    if (this.floor >= OSSUARY_FLOORS.length) return;
    this.toNextFloor();
    host.audio.play?.('stairs_descend', undefined);
    this.beginFade({ kind: 'floor' }, host.now(), host, 'transition');
  }

  /** Stairs summary → Rest at the Chapel (UiCallbacks.onRest): checkpoint at the next floor's entry, then the Chapel. */
  rest(): void {
    const host = this.host;
    if (!host || this.phase !== 'stairs') return;
    if (this.floor < OSSUARY_FLOORS.length) this.toNextFloor();
    this.ops.checkpoint(this.docValue, 'stairs');
    this.endResult = null;
    this.phase = 'over';
    this.end('rest');
    host.enterChapel?.({ highlightForge: true });
  }

  /** "Leave it?" answered (UiCallbacks.onLeaveIt): 'goBack' clears the stairs exit and play resumes. */
  leaveIt(choice: 'leave' | 'goBack'): void {
    const host = this.host;
    if (!host || this.phase !== 'stairs') return;
    if (choice === 'leave') return;
    cancelExit(this.worldValue);
    this.phase = 'play';
    host.unsuspend?.();
  }

  /** Pause → Abandon (R21): the expedition ends (its ground is lost, as items left behind are); the shell opens the Chapel. */
  abandon(): void {
    if (this.ended) return;
    const doc = this.foldLive();
    this.docValue = doc;
    this.endResult = 'abandoned';
    this.ops.end('abandoned', doc.stats);
    this.phase = 'over';
    this.end('abandoned');
  }

  /** Pause → Floor map inputs (UiCallbacks.getFloorMap; E's model applies the "seen" rule, R22). */
  floorMap(): FloorMapInput | null {
    if (this.ended) return null;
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
  }

  applySettings(s: Settings): void {
    setLootFilter(this.worldValue, { commonBelow: s.lootHideCommonBelow, magicBelow: s.lootHideMagicBelow });
    setLootOptions(this.worldValue, { gather: s.lootGather, autoPickup: s.autoPickup });
  }

  /** Tap-through outside an encounter (SPEC §4.10), never during a transition or the stairs. */
  tapThroughAllowed(): boolean {
    const d = this.worldValue.director;
    return !this.ended && this.phase === 'play' && d.phase !== 'fighting' && !d.dungeon?.sealed;
  }

  /** The live checkpoint (pure: nothing is committed). ProfileWorldSource.runDoc returns it at every run write. */
  liveDoc(): RunDoc {
    // Between the stairs and the next floor's world, the committed doc is already the next floor's entry.
    if (this.pending?.kind === 'floor' || this.phase === 'over') return this.docValue;
    return this.fold(false);
  }

  // ───────────── internals: worlds ─────────────

  /** Build the world of the doc's current room (chamber) or floor (floor view). */
  private buildWorld(doc: RunDoc, ledger: LootLedger, carry: HeroCarry | null): World {
    const layout = this.layoutValue;
    const start = roomStartOf(doc, layout, this.presentation);
    const map = this.presentation === 'floor' ? floorMap(layout) : roomMap(layout, start.room.id);
    const w = new World(map, chamberSeed(layout, start.room.id, start.visit, ledger.attempt));
    createHero(w, { x: map.playerSpawn.x, y: map.playerSpawn.y }, this.profile.heroSpec(carry));
    startDungeonRoom(w, start);
    const origin = mapDungeonInfo(map)?.origin ?? { x: 0, y: 0 };
    const saved = this.presentation === 'floor' ? doc.ground : doc.ground.filter((g) => g.roomId === start.room.id);
    const s = this.opts.settings;
    installLoot(w, {
      ledger,
      ctx: {
        areaId: 'ossuary', areaLevel: start.areaLevel, descent: doc.descent, floor: doc.floor, classId: 'revenant',
        playSecAtWorldStart: this.profile.playSec(), knownVerses: [], firstRuns: this.firstRuns,
        ...(this.debugForce ? { debugForce: this.debugForce } : {}),
      },
      sink: this.profile.lootSink(),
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

  /** Attach the profile to `w` (every hero write snapshots its ledger and level; every run write pulls the live doc). */
  private attach(w: World): void {
    const kills: Record<string, number> = {};
    w.events.on('killed', (e) => {
      const t = e.target;
      if (t.kind !== 'enemy') return;
      if (t.rank === 'elite') this.acc.elites++;
      const id = t.ai?.defId ?? 'unknown';
      kills[id] = (kills[id] ?? 0) + 1;
    });
    const src: ProfileWorldSource = {
      ledger: () => lootLedger(w),
      hero: () => {
        const p = w.player()?.player;
        return p ? { level: p.level, xp: p.xp ?? 0 } : null;
      },
      playSec: () => this.profile.playSec(),
      runDoc: () => (this.ended || this.worldValue !== w ? null : this.liveDoc()),
      kills: () => kills,
    };
    this.profile.attachWorld?.(src);
  }

  /** Swap to `next` inside the black (the profile attached BEFORE the checkpoint, C's order). */
  private launch(next: World, reason: string, host: SessionHost, t0: number): void {
    this.worldValue = next;
    this.attach(next);
    this.ops.checkpoint(this.docValue, reason === 'stairs' ? 'stairs' : 'transition');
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
      if (this.floor >= OSSUARY_FLOORS.length) { this.finishGate(now, host); return; }
      this.openStairs(host);
      return;
    }
    if (exit.kind === 'runEnd') { this.finishGate(now, host); return; }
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
      this.docValue = enterRoom(this.foldLive(), p.target.roomId, p.target.arrival, p.target.fromDoor);
      this.launch(this.buildWorld(this.docValue, ledger, this.docValue.carry), 'transition', host, t0);
    } else if (p.kind === 'inWorld') {
      const doc = this.foldLive();
      this.docValue = doc;
      if (takeInWorldExit(old)) {
        this.commit(this.foldLive(), 'transition');
      } else {
        // B's stub (or an exit the world cannot take in place): rebuild the floor world at the target.
        const t = exitTarget(p.exit);
        const ledger = this.leave(old, true);
        if (t.kind === 'room') this.docValue = enterRoom(this.docValue, t.roomId, t.arrival, t.fromDoor);
        this.launch(this.buildWorld(this.docValue, ledger, this.docValue.carry), 'transition', host, t0);
      }
    } else if (p.kind === 'floor') {
      const ledger = this.leave(old, false);
      this.launch(this.buildWorld(this.docValue, ledger, this.docValue.carry), 'stairs', host, t0);
    } else {
      // The rise (SPEC §5.6, R7, R20): detach (the last hero snapshot), fold the room of death, attempt + 1, the entry.
      const live = lootLedger(old);
      this.ops.noteLedger(live);
      const p0 = roomProgress(old);
      const g = this.floorGround(old);
      const hero = old.player();
      const carry = hero ? heroCarry(old, hero) : this.docValue.carry;
      const stats = this.statsDelta(old);
      this.profile.attachWorld?.(null);
      let doc = p0 ? recordDeath(this.docValue, p0, g, this.layoutValue.entry, carry) : this.docValue;
      doc = { ...doc, stats: addStats(doc.stats, stats), floorStats: addStats(doc.floorStats, stats), playSec: this.profile.playSec() };
      this.acc = emptyAcc();
      this.ops.noteDeath();
      const ledger = this.ops.runInfo().ledger;
      this.docValue = doc;
      const next = this.buildWorld(doc, ledger, null);
      const risen = next.player();
      if (risen) this.docValue = { ...this.docValue, carry: heroCarry(next, risen) };
      this.m2?.observe(old);
      this.launch(next, 'rise', host, t0);
    }
    this.phase = 'fadeIn';
    this.phaseAt = now;
    host.unsuspend?.();
    host.fade?.(false, this.fadeInMs);
  }

  /** Leaving `w` for another world: settle its loot (A: not on death), hand its ledger over (R20). */
  private leave(w: World, settle: boolean): LootLedger {
    if (settle) settleLoot(w);
    const ledger = lootLedger(w);
    this.ops.noteLedger(ledger);
    return ledger ?? this.ops.runInfo().ledger;
  }

  /** The current floor done (stairs): fold, completeFloor, nextFloor at the new layout's entry, enterFloor. */
  private toNextFloor(): void {
    const w = this.worldValue;
    settleLoot(w);
    const doc = this.foldLive();
    const hero = w.player();
    const carry = hero ? heroCarry(w, hero) : doc.carry;
    this.ops.completeFloor(doc.descent, doc.floor);
    const layout = generateFloor(doc.runSeed, doc.descent, doc.floor + 1);
    const next = nextFloor(doc, layout, carry);
    this.layoutValue = layout;
    this.docValue = next;
    this.ops.enterFloor(next.descent, next.floor, this.areaLevel);
  }

  private openStairs(host: SessionHost): void {
    const w = this.worldValue;
    settleLoot(w);
    this.phase = 'stairs';
    host.suspend?.('stairs');
    const doc = this.liveDoc();
    const floorName = OSSUARY_FLOORS[doc.floor - 1]?.name ?? '';
    const v = safeView(this.profile);
    const left = doc.ground.filter((g) => isRarePlus(g.item.rarity))
      .map((g) => ({ uid: g.item.uid, rarity: g.item.rarity, name: itemTitle(g.item), roomId: g.roomId }));
    const s: StairsSummary = {
      descent: doc.descent, floor: doc.floor, floors: OSSUARY_FLOORS.length, floorName,
      timeSec: doc.floorStats.floorSec[doc.floor - 1] ?? 0,
      stats: doc.floorStats,
      spoils: this.spoilsOf(v, doc.floorStats),
      leftBehind: left,
    };
    host.ui.showStairsSummary(s);
  }

  /** Floor 3's sealed Vigil gate (R8): the expedition is cleared; results after the banner. */
  private finishGate(now: number, host: SessionHost): void {
    const doc = this.foldLive();
    this.docValue = doc;
    const r = this.ops.completeFloor(doc.descent, doc.floor);
    this.unlocked = r.descentsUnlocked > doc.descent ? doc.descent + 1 : null;
    const done = { ...doc, stats: addStats(doc.stats, { floorsCleared: 1 }) };
    this.docValue = done;
    this.endResult = 'gate';
    this.endStatus = 'victory';
    this.ops.end('gate', done.stats);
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
    this.profile.savePoint('runEnd');
    this.profile.attachWorld?.(null);
    host.unsuspend?.();
    host.ui.showResults(this.summaryValue);
    host.enterResults();
  }

  // ───────────── internals: checkpoint and statistics ─────────────

  /** The world's ground in the FLOOR frame (RunDoc.ground, R1). */
  private floorGround(w: World): GroundSnapshot[] {
    const o = mapDungeonInfo(w.map)?.origin ?? { x: 0, y: 0 };
    return groundSnapshots(w).map((g) => ({ item: g.item, x: g.x + o.x, y: g.y + o.y, roomId: g.roomId }));
  }

  /** Fold the live world into the committed doc (the room, its ground, the carry, statistics, playSec). */
  private fold(commit: boolean): RunDoc {
    const w = this.worldValue;
    const p = roomProgress(w);
    const hero = w.player();
    const carry = hero ? heroCarry(w, hero) : this.docValue.carry;
    let doc = p ? recordRoom(this.docValue, p, this.floorGround(w), carry) : this.docValue;
    const d = this.statsDelta(w, p);
    doc = { ...doc, stats: addStats(doc.stats, d), floorStats: addStats(doc.floorStats, d), playSec: this.profile.playSec() };
    if (commit) {
      this.acc = emptyAcc();
      this.resetBase();
    }
    return doc;
  }

  private foldLive(): RunDoc { return this.fold(true); }

  /** Commit `doc` and queue its checkpoint. */
  private commit(doc: RunDoc, reason: 'roomClear' | 'transition' | 'runEnd'): void {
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
   * Statistics since the last fold of `w` (hero counters, FX tallies, floor time) and against the committed doc: the
   * room's first clear (an encounter room also counts an encounter), chests opened, the secret revealed.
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
      roomsCleared: newlyCleared ? 1 : 0,
      encountersCleared: newlyCleared && room?.encounter ? 1 : 0,
      chestsOpened: p ? p.chestsOpened.filter((id) => !doc.rooms.chestsOpened.includes(id)).length : 0,
      secretsFound: p?.secretRevealed && !doc.rooms.secretRevealed ? 1 : 0,
      elites: a.elites,
      itemsByRarity: { ...a.items },
      ash: a.ash, embers: a.embers, tears: a.tears,
      xp: Math.round(Math.max(0, (lootStats(w)?.xp ?? 0) - b.xp) * 10) / 10,
      levels: a.levels,
      floorSec: Array.from({ length: floorSec.length }, (_, i) => floorSec[i] ?? 0),
      ...(a.best ? { bestFindUid: a.best.uid } : {}),
    };
  }

  /** FX tallies of one frame (pickups by rarity, currency, level-ups, elite kills). */
  private noteFx(fx: readonly FxEvent[], playerId: number): void {
    const a = this.acc;
    for (let i = 0; i < fx.length; i++) {
      const e = fx[i];
      if (e.type === 'loot') {
        if (e.phase === 'pickup' || e.phase === 'bagFull') this.bagDirty = true;
        if (e.phase === 'pickup') {
          a.items[e.rarity]++;
          const it = this.itemOf(e.uid);
          if (it && (!a.best || RARITY_RANK[it.rarity] > RARITY_RANK[a.best.rarity] || (it.rarity === a.best.rarity && it.itemLevel > a.best.itemLevel))) a.best = it;
        }
      } else if (e.type === 'currency' && e.phase === 'pickup') {
        if (e.id === 'ash') a.ash += e.amount;
        else if (e.id === 'embers') a.embers += e.amount;
        else if (e.id === 'tears') a.tears += e.amount;
      } else if (e.type === 'level' && e.entityId === playerId) a.levels++;
    }
  }

  private itemOf(uid: string): ItemInstance | null {
    const v = safeView(this.profile);
    if (!v) return null;
    for (const it of v.bag) if (it && it.uid === uid) return it;
    for (const it of Object.values(v.equipped)) if (it && it.uid === uid) return it;
    return null;
  }

  /** Report v3: a room row opens at every world launch (chamber) or room change (floor view). */
  private noteRoom(w: World, swapMs: number): void {
    const hud = dungeonHud(w);
    const roomId = hud?.roomId ?? this.docValue.current.roomId;
    this.lastRoomId = roomId;
    const room = this.layoutValue.rooms.find((r) => r.id === roomId);
    const bake = this.host?.renderer?.bakeStats?.();
    this.m2?.enterRoom(w, {
      floor: this.docValue.floor, roomId, role: room?.role ?? 'combat', template: room?.templateId ?? '?',
      swapMs: Math.round(swapMs * 10) / 10, bakeMs: bake && !bake.lastCached ? bake.lastMs : 0, rtMB: bake ? bake.residentRtMB : null,
    });
  }

  private spoilsOf(v: ProfileView | null, stats: ExpeditionStats): SpoilsSummary {
    const items = v ? newItems(v, this.startUids) : [];
    const upgrade = (uid: string): boolean => v?.markers(uid)?.compare === 'upgrade';
    const currency: SpoilsSummary['currency'] = {};
    if (v) {
      for (const [id, n] of Object.entries(v.wallet) as [keyof typeof v.wallet, number][]) {
        const gained = n - (this.startWallet[id] ?? 0);
        if (gained > 0) currency[id] = gained;
      }
    }
    return {
      items: items.slice().sort((a, b) => RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity] || b.itemLevel - a.itemLevel)
        .map((it) => ({ uid: it.uid, rarity: it.rarity, name: itemTitle(it), upgrade: upgrade(it.uid) })),
      currency,
      xp: stats.xp,
      levelsGained: stats.levels,
      bestFindUid: bestFind(items, upgrade),
    };
  }

  private buildSummary(): RunSummary {
    const w = this.worldValue;
    const doc = this.docValue;
    const s = doc.stats;
    const st = w.player()?.player?.stats;
    const v = safeView(this.profile);
    return {
      outcome: this.endResult === 'gate' || this.endResult === 'victory' ? 'victory' : 'defeat',
      wave: doc.floor, totalWaves: OSSUARY_FLOORS.length,
      encountersCleared: s.encountersCleared,
      timeSec: s.floorSec.reduce((x, y) => x + y, 0),
      kills: s.kills, damageDealt: s.damageDealt, damageTaken: s.damageTaken,
      highestHit: st?.highestHit ?? 0, potionsUsed: st?.potionsUsed ?? 0, dodges: st?.dodges ?? 0,
      tier: 'hollow', newRecord: false, kind: 'expedition',
      spoils: this.spoilsOf(v, s),
      ...(this.telemetry ? { runId: this.telemetry.meta.id } : {}),
      areaLevel: this.areaLevel,
      expedition: {
        descent: doc.descent, floorReached: doc.floor, floors: OSSUARY_FLOORS.length,
        roomsCleared: s.roomsCleared, encountersCleared: s.encountersCleared, deaths: s.deaths,
        end: this.endResult ?? 'abandoned', unlockedDescent: this.unlocked,
        gateText: this.endResult === 'gate' ? SEALED_GATE_TEXT : null,
        floorSec: [...s.floorSec],
      },
    };
  }
}

// ───────────── helpers ─────────────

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
