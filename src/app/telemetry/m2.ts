/**
 * Report v3 collector for the M2 modes (SPEC §9; stream F). DOM-free and allocation-light: `observe` and
 * `handleFx` run every rendered frame of a courtyard run (no allocation in steady state); UI metrics, pickups,
 * decisions and the prompt arrive when they happen. A RunTelemetry of kind 'courtyard' / 'expedition' owns one
 * (`RunTelemetry.m2`); the lab and the soak never have one, so their reports are exactly M1's.
 *
 * Live values that only exist outside the recorder (the loot runtime's counters, the profile's save
 * statistics, the renderer's bake statistics, the audio bake) are read through `M2Sources` at report time.
 *
 * Definitions (SPEC §9):
 *  - rooms: in the courtyard one row per encounter (start = the director entering 'fighting', clear = the HUD's
 *    `roomsCleared` incrementing), with kills, damage taken and flasks (deltas of the hero's run stats) and the
 *    items dropped during it by rarity. In an expedition (Inc 2, `enterRoom`) one row per room VISIT — a chamber world,
 *    or a room of the floor-view world — opened when the session launches its world (or the hero crosses into it),
 *    with the floor, room id, role, template, the swap time, the floor bake time of that swap (0 when the bake LRU
 *    reused it) and the resident RT MB after it; `clear s` runs from the encounter's start ('fighting') to the HUD's
 *    clear (from the entry for a room without an encounter) and the row stays open (kills after the clear count)
 *    until the next room, a death ('died') or the end ('left' / 'abandoned');
 *  - pickups by method: walk / gather / tap (label tap) / tap-through (a joystick tap re-emitted for loot, SPEC
 *    §4.10) / nearest (keyboard G, gamepad) / run end (the courtyard's automatic gather, §4.8); currency: the
 *    'currency' pickup FX drained (the courtyard), or `M2Sources.currency` when the session delivers it (an expedition);
 *  - taps bag→equip: taps from the bag press to the Equip that succeeded, both included (M2_PLAN §2.7 C5 "≤ 2
 *    taps from the bag control"): "bag + Equip" with the preselected upgrade is 2 and "bag, select, Equip" is 3.
 *    An inventory opened from the pause menu (no bag press) counts from the first selection (select + Equip = 2);
 *    a second equip of the same visit counts from its own selection. (Inc 1 fixer: the bag press used to be left
 *    out, so a 3-tap flow passed the ≤ 2 gate.)
 *  - dead taps: inventory pointer-downs inside the thumb column that hit no control (E reports them as
 *    `target: null`; the far side's wallet and detail are never reported; a doll square is a tap `doll:<slot>`,
 *    counted like a chip tap inside a bag→equip count, never starting one);
 *  - decisions: E's C7 decision metrics (SPEC §9 r2 definition), ≤ 20 lines; navigation ≤ 20 lines.
 */
import type { ProfileSaveStats } from '../profile/types';
import type { BakeProbeResult } from '../contracts';
import type { DecisionLog, NavigationLog, PromptAnswer, StorageUsage, UiMetric } from '../../ui/types';
import type { FxEvent, Rarity } from '../../sim/types';
import type { LootStats } from '../../sim/loot/state';

/** Lines kept per log (SPEC §9). */
export const MAX_DECISIONS = 20;
export const MAX_NAVIGATION = 20;
const MAX_ROOMS = 64;

export type DropTally = Record<'common' | 'magic' | 'rare' | 'legendary', number>;

export interface RoomLog {
  /** 1-based encounter / room index. */
  index: number;
  label: string;
  result: 'open' | 'cleared' | 'died' | 'abandoned' | 'left';
  /** Sim seconds from the encounter start to its clear. */
  clearSec: number | null;
  kills: number;
  damageTaken: number;
  flasks: number;
  drops: DropTally;
  // ── expedition rows (Inc 2, report v3 Rooms table; absent in the courtyard) ──
  floor?: number;
  roomId?: number;
  role?: string;
  template?: string;
  /** World swap of this visit (ms; 0 for a floor-view room change). */
  swapMs?: number;
  /** Floor bake of this visit's swap (ms; 0 = reused from the bake LRU or none). */
  bakeMs?: number;
  /** Resident floor RenderTexture MB after the swap (null = unknown). */
  rtMB?: number | null;
}

/** One expedition room visit as the session announces it (M2Telemetry.enterRoom). */
export interface RoomVisitInfo { floor: number; roomId: number; role: string; template: string; swapMs: number; bakeMs: number; rtMB: number | null }

/** The expedition's own report fields (report v3 "Run" line). */
export interface ExpeditionReportInfo {
  descent: number;
  floors: number;
  presentation: 'chamber' | 'floor';
  /** Continue: how the RunDoc resumed and the "Chamber N" it resumed in; null for a new expedition. */
  resumed: { kind: 'exact' | 'replan' | 'shifted'; chamber: number } | null;
}

/** Render statistics the renderer reports (render/Renderer BakeStats, structurally). */
export interface M2RenderStats {
  bakes: number; lastMs: number; maxMs: number; recentMs: readonly number[]; residentRtMB: number; lruDrops: number;
  // ── Inc 2 (D's BakeStats; optional so older sources compile) ──
  /** Every floor bake performed (chamber and floor-view entry; BakeStats.seq): a room row's bake happened since the last. */
  seq?: number;
  /** `floorBakeKey` of the bake on screen ('' before the first). */
  key?: string;
  /** 'floor' while the floor view's sparse bake is on screen. */
  presentation?: 'chamber' | 'floor' | null;
  /** Floor view: the entry bake of the floor world on screen (ms). */
  entryBakeMs?: number;
  /** Floor view: chunks streamed since that entry bake and their timings (ms). */
  stream?: { chunks: number; lastMs: number; maxMs: number };
  /** Floor view: frames whose on-screen chunks were rendered at once (a door crossing outran the stream), since that bake. */
  burst?: { frames: number; chunks: number; maxChunks: number; maxMs: number };
}

/**
 * Report v3 "Render" floor-view figures for the whole expedition (SPEC §6.1 gate: streamed chunk ≤ 4 ms, no frame > 50 ms
 * at doors): D's per-bake counters (they restart at every floor world's entry bake) summed over the bakes seen.
 */
export interface FloorViewRender {
  /** Floor-world entry bakes seen and the slowest (ms). */
  bakes: number; entryMaxMs: number;
  stream: { chunks: number; maxMs: number };
  /** "Doors max frame": the worst door-crossing burst frame's chunk work (ms), its frames, chunks and most chunks on one frame. */
  burst: { frames: number; chunks: number; maxChunks: number; maxMs: number };
}

interface FloorSample { key: string; entryMs: number; stream: { chunks: number; maxMs: number }; burst: { frames: number; chunks: number; maxChunks: number; maxMs: number } }

const emptyFloor = (): FloorViewRender => ({ bakes: 0, entryMaxMs: 0, stream: { chunks: 0, maxMs: 0 }, burst: { frames: 0, chunks: 0, maxChunks: 0, maxMs: 0 } });

function addFloor(t: FloorViewRender, c: FloorSample): FloorViewRender {
  return {
    bakes: t.bakes + 1, entryMaxMs: Math.max(t.entryMaxMs, c.entryMs),
    stream: { chunks: t.stream.chunks + c.stream.chunks, maxMs: Math.max(t.stream.maxMs, c.stream.maxMs) },
    burst: {
      frames: t.burst.frames + c.burst.frames, chunks: t.burst.chunks + c.burst.chunks,
      maxChunks: Math.max(t.burst.maxChunks, c.burst.maxChunks), maxMs: Math.max(t.burst.maxMs, c.burst.maxMs),
    },
  };
}

/**
 * Fold one renderer sample into (committed totals, the open bake's latest sample). A new bake — another key, or the same
 * floor rebaked (a rise: D's counters restarted below the open sample's) — commits the open sample first. Pure.
 */
function foldFloor(totals: FloorViewRender, cur: FloorSample | null, r: M2RenderStats | null): { totals: FloorViewRender; cur: FloorSample | null } {
  if (!r || r.presentation !== 'floor' || !r.stream || !r.burst) return { totals, cur };
  const next: FloorSample = {
    key: r.key ?? '', entryMs: r.entryBakeMs ?? 0, stream: { chunks: r.stream.chunks, maxMs: r.stream.maxMs }, burst: { ...r.burst },
  };
  const restarted = !!cur && (cur.key !== next.key || next.stream.chunks < cur.stream.chunks || next.burst.frames < cur.burst.frames
    || (next.entryMs !== cur.entryMs && next.stream.chunks === 0 && next.burst.frames === 0));
  return { totals: cur && restarted ? addFloor(totals, cur) : totals, cur: next };
}

/** Live values read at report time. Every member is optional; a missing one prints "n/a". */
export interface M2Sources {
  loot?(): Readonly<LootStats> | null;
  saves?(): ProfileSaveStats | null;
  storage?(): StorageUsage | null;
  render?(): M2RenderStats | null;
  /** Audio bake work so far (ms; null = unknown) and the run prelude's prepareForRun (ms). */
  audio?(): { bakeMs: number | null; pendingBakes: number; prepareMs: number | null };
  /** The hero's level and XP now. */
  hero?(): { level: number; xp: number; xpToNext: number } | null;
  /**
   * Rare+ items left on the ground: the courtyard's visible ones still on its ground; an expedition's on the floors
   * already left by the stairs plus the live checkpoint's ground (every room of this floor, the live world's included).
   */
  rarePlusLeft?(): number;
  /**
   * Currency this session delivered to the profile so far (an expedition: counted at the worlds' loot sink, so it
   * equals the session's wallet gain, ground-cap conversions included; a Continue counts from 0). When present the
   * pickups line's currency reads it, not the drained 'currency' pickup FX: a leaving settle that swaps the world or
   * closes the recorder in the same call (a chamber swap, Rest, the gate, the end, Abandon) banks its piles into a
   * world whose FX are never drained. Without it (the courtyard) the FX count excludes conversions ('convert' FX).
   */
  currency?(): Readonly<{ ash: number; embers: number; tears: number }>;
  /** Seconds of play (`playSec`) now (firsts, decision times). */
  playSec?(): number;
  /** The hero's lifetime C2 firsts (HeroDoc.firsts via ProfileService.firsts), read when the report is built. */
  heroFirsts?(): Readonly<Partial<Record<HeroFirstKey, { sec: number; mode: 'courtyard' | 'ossuary' }>>> | null;
  /**
   * Expedition (Inc 2): the whole expedition's statistics so far, the live floor included — play seconds per floor
   * (index = floor − 1; report v3 floor times, the C7 evidence) and secrets found.
   */
  expedition?(): { floorSec: readonly number[]; secretsFound: number; layouts?: readonly FloorLayoutLog[] } | null;
}

/**
 * One `generateFloor` call of the expedition session (SPEC §6.5 step 10: the authored fallback is "logged in the
 * report"; §6.6: generation ms is measured in report v3). Captured right after the call, in the order generated (a
 * Continue regenerates its floor).
 */
export interface FloorLayoutLog {
  floor: number;
  /** `DungeonLayout.hash` (a fallback floor's is 'fallback-f<n>'). */
  hash: string;
  /** The generator returned the authored fallback floor (`generatorStats().lastFallback`). */
  fallback: boolean;
  /** Attempts the generator made (1 = first try; a fallback = 1 + retries). */
  attempts: number;
  /** Wall ms of the call (the shell's clock; null = unknown). */
  genMs: number | null;
}

/** Keys of HeroDoc.firsts (SPEC §8.2). */
export type HeroFirstKey = 'magic' | 'rare' | 'interestingRare' | 'legendary';

export interface VigilPhaseLog {
  phase: number;
  seconds: number;
  outcome: 'rekindled' | 'defeated' | 'hero died' | 'left';
}

export interface M2Report {
  /** Completed or interrupted Vigil phases, including checkpoint retries. Absent in older reports. */
  vigilPhases?: VigilPhaseLog[];
  /** Named items for which this session witnessed both the drop and reveal. */
  revealTiming?: { samples: number; meanSec: number; maxSec: number };
  mode: 'courtyard' | 'expedition';
  areaLevel: number;
  heroLevelStart: number;
  hero: { level: number; xp: number; xpToNext: number } | null;
  debugDrops: boolean;
  rooms: RoomLog[];
  /** Items dropped this run by rarity (FX 'loot' drop). */
  drops: DropTally;
  loot: {
    bySource: { source: string; rolls: number; items: DropTally & { mythic: number }; ash: number; embers: number }[];
    suppressedDuplicates: number; skippedKeys: number; filtered: number; bagFull: number; converted: number;
    xp: number; anchorFallbacks: number; debugForced: number;
  } | null;
  pickups: {
    walk: number; gather: number; tap: number; tapThrough: number; nearest: number; runEnd: number; reveals: number;
    dropToPickupP50: number | null; rarePlusLeft: number | null; currency: { ash: number; embers: number; tears: number };
  };
  /** First pickup of each rarity this run (playSec, or sim seconds when playSec is unknown). */
  firsts: Partial<Record<'magic' | 'rare' | 'legendary', number>>;
  /** The hero's lifetime firsts (HeroDoc.firsts; null when the source is absent). */
  heroFirsts: Partial<Record<HeroFirstKey, { sec: number; mode: 'courtyard' | 'ossuary' }>> | null;
  levelsGained: number;
  inventory: {
    opens: number; viaBag: number; viaPause: number; firstOpenMs: number | null; openSec: number; viewed: number; equips: number;
    tapsToEquip: number[]; tapsP50: number | null; tapsMax: number | null; deadTaps: number; salvaged: number; salvageAsh: number;
  };
  decisions: DecisionLog[];
  droppedDecisions: number;
  navigation: NavigationLog[];
  droppedNavigation: number;
  saves: (ProfileSaveStats & { storageChars: number | null; estimateBytes: number | null; quotaBytes: number | null }) | null;
  render: (M2RenderStats & { swapMaxMs: number | null; bakeP50: number | null; floor: FloorViewRender | null }) | null;
  audio: { bakeMs: number | null; pendingBakes: number; prepareMs: number | null } | null;
  prompt: PromptAnswer | null;
  probe: BakeProbeResult | null;
  /** Expedition only (Inc 2): Descent, presentation, resume (kind, chamber, ms from the Continue tap to playable), the floor and room now. */
  expedition?: ExpeditionReportInfo & {
    resumeMs: number | null; floor: number; roomsCleared: number; roomsTotal: number;
    /** C7 (SPEC §9): decisions per floor played, in play order (a decision belongs to the floor whose play time holds its `at`). */
    floorDecisions: { floor: number; decisions: number }[];
    /** Play seconds per floor of the whole expedition (index = floor − 1; across resumes); null = unknown. */
    floorSec: number[] | null;
    /** Secrets found in the whole expedition; null = unknown. */
    secretsFound: number | null;
    /** Floors generated in this session (hash, fallback, attempts, ms); null = unknown. */
    layouts: FloorLayoutLog[] | null;
  };
}

const zeroTally = (): DropTally => ({ common: 0, magic: 0, rare: 0, legendary: 0 });

/** The expedition source's floor times and secrets (rounded to 0.1 s), or nulls when it is absent. */
function expeditionLive(s: M2Sources): { floorSec: number[] | null; secretsFound: number | null; layouts: FloorLayoutLog[] | null } {
  const x = s.expedition?.() ?? null;
  if (!x) return { floorSec: null, secretsFound: null, layouts: null };
  const layouts = x.layouts ? x.layouts.slice(0, 16).map((l) => ({ ...l, genMs: l.genMs === null ? null : Math.round(l.genMs * 10) / 10 })) : null;
  return { floorSec: x.floorSec.map((v) => Math.round(v * 10) / 10), secretsFound: x.secretsFound, layouts };
}
const r1 = (v: number): number => Math.round(v * 10) / 10;

/** The chamber bake timings of a sample made since `seen` bakes (the tail of its recent list; a restarted counter: none). */
function newBakes(r: M2RenderStats, seen: number): number[] {
  const d = r.bakes - seen;
  return d > 0 ? r.recentMs.slice(-Math.min(d, r.recentMs.length)) : [];
}

/** Median of a list (null when empty). */
export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function tallyKey(r: Rarity): keyof DropTally {
  return r === 'magic' ? 'magic' : r === 'rare' ? 'rare' : r === 'common' ? 'common' : 'legendary';
}

/** The hero's run statistics (PlayerState.stats), structurally. */
interface StatsLike { kills: number; damageTaken: number; potionsUsed: number }
/** What observe() reads from a world (World satisfies it). */
export interface M2World {
  time: number;
  director: { phase: string; wave: number; dungeon?: { roomsCleared: number; roomsTotal: number; floor?: number } };
  player(): { player?: { stats: StatsLike } } | undefined;
}

export class M2Telemetry {
  private sources: M2Sources = {};
  private readonly rooms: RoomLog[] = [];
  private room: RoomLog | null = null;
  private roomStartT = 0;
  private readonly roomBase = { kills: 0, damageTaken: 0, flasks: 0 };
  private cleared = 0;
  private lastPhase = '';
  private readonly drops = zeroTally();
  private readonly pick = { walk: 0, gather: 0, tap: 0, tapThrough: 0, reveals: 0 };
  private readonly currency = { ash: 0, embers: 0, tears: 0 };
  private readonly throughGids = new Set<number>();
  private readonly firsts: Partial<Record<'magic' | 'rare' | 'legendary', number>> = {};
  private levels = 0;
  private readonly vigilPhases: VigilPhaseLog[] = [];
  private vigilPhase: { phase: number; start: number; bossId: number } | null = null;
  private readonly veiledDrops = new Map<string, number>();
  private timedReveals = 0;
  private revealTotalSec = 0;
  private revealMaxSec = 0;
  private time = 0;
  // inventory
  private opens = 0;
  private viaBag = 0;
  private viaPause = 0;
  private firstOpenMs: number | null = null;
  private openAt = -1;
  private openMs = 0;
  private viewed = 0;
  private equips = 0;
  /** Taps since the bag press (or the first selection), -1 = not counting. */
  private tapCount = -1;
  private countFromSelection = false;
  private pendingEquipTaps = -1;
  private readonly tapsToEquip: number[] = [];
  private deadTaps = 0;
  private salvaged = 0;
  private salvageAsh = 0;
  private readonly decisions: DecisionLog[] = [];
  private droppedDecisions = 0;
  private readonly navigation: NavigationLog[] = [];
  private droppedNavigation = 0;
  private swapMax = -1;
  /** Floor view (Inc 2): D's stream / burst counters of the bakes already left, and the open bake's latest sample. */
  private floorTotals: FloorViewRender = emptyFloor();
  private floorCur: FloorSample | null = null;
  /**
   * Expedition (QA Q16): the renderer's lifetime counters when the expedition began (`setRenderBase`, taken before its
   * first launch), the chamber bake timings since then (folded from every sample) and the bake count folded so far. The
   * Render line prints bakes, LRU drops and bake p50/max since the base: the title / Chapel backdrop and an earlier
   * expedition stay out of this one's report. Null: lifetime counters (the courtyard).
   */
  private renderBase: { bakes: number; lruDrops: number } | null = null;
  private baseBakeMs: number[] = [];
  private baseBakesSeen = 0;
  private prompt: PromptAnswer | null = null;
  private probe: BakeProbeResult | null = null;
  // expedition (Inc 2)
  private expedition: ExpeditionReportInfo | null = null;
  private resumeMs: number | null = null;
  /** Sim time the open room's encounter started (-1 = none yet) and the room was entered. */
  private fightAt = -1;
  private enteredAt = 0;
  private floorNow = 0;
  /** The world of the open expedition row (its hero counters close the row, also after a swap). */
  private roomWorld: M2World | null = null;
  /** Expedition floors in play order with the play time (playSec) each began (C7 per floor). */
  private readonly floorStarts: { floor: number; at: number }[] = [];
  private hudCleared = 0;
  private hudTotal = 0;

  constructor(
    readonly mode: 'courtyard' | 'expedition',
    readonly areaLevel: number,
    readonly heroLevelStart: number,
    readonly debugDrops: boolean,
    /** Room labels by 1-based index (courtyard: the encounter motifs). */
    private readonly label: (index: number) => string = (i) => `encounter ${i}`,
  ) {}

  setSources(s: M2Sources): void { this.sources = s; }

  // ───────────── per frame ─────────────

  /** Per rendered gameplay frame: encounter starts and clears (no allocation except when a room opens). */
  observe(w: M2World): void {
    this.time = w.time;
    const d = w.director;
    const hud = d.dungeon;
    const stats = w.player()?.player?.stats;
    if (this.expedition) {
      this.observeRoom(w, d.phase, hud, stats);
      return;
    }
    if (hud && hud.roomsCleared > this.cleared) {
      this.cleared = hud.roomsCleared;
      this.closeRoom(stats, 'cleared');
    }
    if (d.phase === 'fighting' && this.lastPhase !== 'fighting' && !this.room && this.rooms.length < MAX_ROOMS) {
      const index = this.rooms.length + 1;
      this.room = { index, label: this.label(index), result: 'open', clearSec: null, kills: 0, damageTaken: 0, flasks: 0, drops: zeroTally() };
      this.rooms.push(this.room);
      this.roomStartT = w.time;
      this.roomBase.kills = stats?.kills ?? 0;
      this.roomBase.damageTaken = stats?.damageTaken ?? 0;
      this.roomBase.flasks = stats?.potionsUsed ?? 0;
    }
    if (d.phase === 'defeat' && this.room) this.closeRoom(stats, 'died');
    this.lastPhase = d.phase;
  }

  /** The run ended or was abandoned: an open room is closed. */
  finish(w: M2World): void {
    if (this.expedition && this.room) {
      this.closeVisit(w.player()?.player?.stats, w.director.phase === 'defeat' ? 'died' : this.room.clearSec !== null ? 'cleared' : 'left');
      return;
    }
    if (this.room) this.closeRoom(w.player()?.player?.stats, w.director.phase === 'defeat' ? 'died' : 'abandoned');
  }

  // ───────────── expedition (Inc 2) ─────────────

  /** This collector belongs to an expedition (room rows per visit, the Run line's fields). */
  setExpedition(info: ExpeditionReportInfo): void { this.expedition = { ...info, resumed: info.resumed ? { ...info.resumed } : null }; }

  /** Continue → first gameplay frame (ms). */
  noteResume(ms: number): void {
    // Raw (never clamped): a negative value would expose a clock mix-up instead of hiding it.
    if (Number.isFinite(ms)) this.resumeMs = r1(ms);
  }

  /**
   * The hero is now in room `info.roomId` of world `w` (a chamber launch, a rise, or a floor-view room change): the
   * open row closes ('cleared' when its clear was seen, else 'left') and a new one opens with `w`'s hero counters as
   * its base. Allocates one row (≤ 64 per run).
   */
  enterRoom(w: M2World, info: RoomVisitInfo): void {
    const stats = w.player()?.player?.stats;
    if (this.room) this.closeVisit((this.roomWorld ?? w).player()?.player?.stats, this.room.clearSec !== null ? 'cleared' : 'left');
    this.roomWorld = w;
    this.time = w.time;
    if (info.floor !== this.floorNow && this.floorStarts.length < 16) this.floorStarts.push({ floor: info.floor, at: this.sources.playSec?.() ?? w.time });
    this.floorNow = info.floor;
    const hud = w.director.dungeon;
    this.hudCleared = hud?.roomsCleared ?? 0;
    this.hudTotal = hud?.roomsTotal ?? 0;
    this.cleared = this.hudCleared;
    this.lastPhase = w.director.phase;
    this.fightAt = w.director.phase === 'fighting' ? w.time : -1;
    this.enteredAt = w.time;
    if (this.rooms.length >= MAX_ROOMS) return;
    const index = this.rooms.length + 1;
    this.room = {
      index, label: `${info.role} ${info.roomId}`, result: 'open', clearSec: null, kills: 0, damageTaken: 0, flasks: 0, drops: zeroTally(),
      floor: info.floor, roomId: info.roomId, role: info.role, template: info.template, swapMs: info.swapMs, bakeMs: info.bakeMs, rtMB: info.rtMB,
    };
    this.rooms.push(this.room);
    this.roomBase.kills = stats?.kills ?? 0;
    this.roomBase.damageTaken = stats?.damageTaken ?? 0;
    this.roomBase.flasks = stats?.potionsUsed ?? 0;
  }

  private observeRoom(w: M2World, phase: string, hud: { roomsCleared: number; roomsTotal: number } | undefined, stats: StatsLike | undefined): void {
    if (phase === 'fighting' && this.lastPhase !== 'fighting' && this.fightAt < 0) this.fightAt = w.time;
    if (hud) {
      this.hudTotal = hud.roomsTotal;
      if (hud.roomsCleared > this.cleared) {
        this.cleared = hud.roomsCleared;
        this.hudCleared = hud.roomsCleared;
        const r = this.room;
        if (r && r.clearSec === null) {
          r.clearSec = r1(Math.max(0, w.time - (this.fightAt >= 0 ? this.fightAt : this.enteredAt)));
          r.result = 'cleared';
        }
      }
    }
    if (phase === 'defeat' && this.room && this.lastPhase !== 'defeat') this.closeVisit(stats, 'died');
    this.lastPhase = phase;
  }

  /** Floor view: every bake's counters with the current sample folded in (null when no floor-view bake was seen). */
  private floorView(render: M2RenderStats): FloorViewRender | null {
    const f = foldFloor(this.floorTotals, this.floorCur, render);
    if (!f.cur) return null;
    const t = addFloor(f.totals, f.cur);
    return { bakes: t.bakes, entryMaxMs: r1(t.entryMaxMs), stream: { chunks: t.stream.chunks, maxMs: r1(t.stream.maxMs) }, burst: { ...t.burst, maxMs: r1(t.burst.maxMs) } };
  }

  /** Close the open expedition row (its counters are deltas from its own base; the clear time is kept). */
  private closeVisit(stats: StatsLike | undefined, result: RoomLog['result']): void {
    const r = this.room;
    if (!r) return;
    r.result = result;
    r.kills = (stats?.kills ?? 0) - this.roomBase.kills;
    r.damageTaken = Math.round((stats?.damageTaken ?? 0) - this.roomBase.damageTaken);
    r.flasks = (stats?.potionsUsed ?? 0) - this.roomBase.flasks;
    this.room = null;
  }

  private closeRoom(stats: StatsLike | undefined, result: RoomLog['result']): void {
    const r = this.room;
    if (!r) return;
    r.result = result;
    if (result === 'cleared') r.clearSec = r1(Math.max(0, this.time - this.roomStartT));
    r.kills = (stats?.kills ?? 0) - this.roomBase.kills;
    r.damageTaken = Math.round((stats?.damageTaken ?? 0) - this.roomBase.damageTaken);
    r.flasks = (stats?.potionsUsed ?? 0) - this.roomBase.flasks;
    this.room = null;
  }

  private endVigilPhase(now: number, outcome: VigilPhaseLog['outcome']): void {
    if (!this.vigilPhase) return;
    if (this.vigilPhases.length >= MAX_ROOMS) this.vigilPhases.shift();
    this.vigilPhases.push({ phase: this.vigilPhase.phase, seconds: r1(Math.max(0, now - this.vigilPhase.start)), outcome });
    this.vigilPhase = null;
  }

  /** A checkpoint retry starts a new world clock. Keep cross-room drop times only with the hero play clock. */
  worldEnded(now: number): void {
    this.endVigilPhase(now, 'left');
    if (!this.sources.playSec) this.veiledDrops.clear();
  }

  /** FX of one frame, with the world time of the step that produced the batch. */
  handleFx(events: readonly FxEvent[], playerId: number, now = this.time): void {
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type === 'boss') {
        if (e.event === 'enter') {
          this.endVigilPhase(now, 'left');
          this.vigilPhase = { phase: e.phase, start: now, bossId: e.entityId };
        } else if (this.vigilPhase?.bossId === e.entityId) {
          this.endVigilPhase(now, e.event === 'phase' ? 'rekindled' : 'defeated');
          if (e.event === 'phase') this.vigilPhase = { phase: e.phase, start: now, bossId: e.entityId };
        }
      } else if (e.type === 'death' && e.entityId === playerId) {
        this.endVigilPhase(now, 'hero died');
      } else if (e.type === 'loot') {
        if (e.phase === 'drop') {
          if (e.veiled && !this.veiledDrops.has(e.uid)) {
            if (this.veiledDrops.size >= 128) this.veiledDrops.delete(this.veiledDrops.keys().next().value!);
            this.veiledDrops.set(e.uid, this.sources.playSec?.() ?? now);
          }
          const k = tallyKey(e.rarity);
          this.drops[k]++;
          if (this.room) this.room.drops[k]++;
        } else if (e.phase === 'pickup') {
          const m = e.method ?? 'walk';
          if (this.throughGids.delete(e.gid)) this.pick.tapThrough++;
          else if (m === 'tap') this.pick.tap++;
          else if (m === 'gather') this.pick.gather++;
          else this.pick.walk++;
          this.noteFirst(e.rarity);
        } else if (e.phase === 'gather') {
          // 'gather' = an item flies to the bag (the pickup itself is counted by its 'pickup' event).
        } else if (e.phase === 'reveal') {
          this.pick.reveals++;
          const at = this.veiledDrops.get(e.uid);
          if (at !== undefined) {
            this.veiledDrops.delete(e.uid);
            const seconds = Math.max(0, (this.sources.playSec?.() ?? now) - at);
            this.revealTotalSec += seconds;
            this.timedReveals++;
            this.revealMaxSec = Math.max(this.revealMaxSec, seconds);
          }
        }
      } else if (e.type === 'currency' && e.phase === 'pickup') {
        this.currency[e.id] += e.amount;
      } else if (e.type === 'level' && e.entityId === playerId) {
        this.levels++;
      }
    }
  }

  private noteFirst(r: Rarity): void {
    const k = r === 'magic' ? 'magic' : r === 'rare' ? 'rare' : r === 'legendary' || r === 'mythic' || r === 'set' ? 'legendary' : null;
    if (!k || this.firsts[k] !== undefined) return;
    const sec = this.sources.playSec?.() ?? this.time;
    this.firsts[k] = r1(sec);
  }

  /** The input layer committed a loot tap (`how` 'through' = a tap-through, matched to its pickup by gid). */
  lootTap(how: 'label' | 'through' | 'mouse', gid: number): void {
    if (how === 'through') this.throughGids.add(gid);
  }

  noteSwap(ms: number): void {
    if (Number.isFinite(ms) && ms >= 0) this.swapMax = Math.max(this.swapMax, ms);
  }

  /**
   * The renderer's bake statistics now. The expedition session calls it right BEFORE every world launch (the launch bakes
   * the new world synchronously and restarts D's floor counters, so the world left's final stream / burst counters are
   * kept) and at every room row it opens; `report()` folds the current sample too.
   */
  noteRender(r: M2RenderStats | null | undefined): void {
    const f = foldFloor(this.floorTotals, this.floorCur, r ?? null);
    this.floorTotals = f.totals;
    this.floorCur = f.cur;
    if (r && this.renderBase) {
      this.baseBakeMs.push(...newBakes(r, this.baseBakesSeen));
      this.baseBakesSeen = r.bakes;
    }
  }

  /**
   * Expedition: the renderer's bake statistics right BEFORE the expedition's first world launch (QA Q16). From then on the
   * report's bakes, LRU drops and chamber bake p50/max count from this base, not over the renderer's lifetime.
   */
  setRenderBase(r: M2RenderStats | null | undefined): void {
    this.renderBase = r ? { bakes: r.bakes, lruDrops: r.lruDrops } : null;
    this.baseBakeMs = [];
    this.baseBakesSeen = r ? r.bakes : 0;
  }

  /** The report's render statistics: since the expedition's base when one was set, else the renderer's lifetime. */
  private renderSince(r: M2RenderStats): M2RenderStats & { bakeP50: number | null } {
    const b = this.renderBase;
    if (!b) return { ...r, recentMs: r.recentMs.slice(), bakeP50: median(r.recentMs) };
    const ms = [...this.baseBakeMs, ...newBakes(r, this.baseBakesSeen)];
    return {
      ...r, bakes: Math.max(0, r.bakes - b.bakes), lruDrops: Math.max(0, r.lruDrops - b.lruDrops),
      maxMs: ms.length ? Math.max(...ms) : 0, recentMs: ms.slice(-32), bakeP50: median(ms),
    };
  }

  // ───────────── UI metrics (SPEC §9) ─────────────

  uiMetric(ev: UiMetric): void {
    switch (ev.kind) {
      case 'inventoryOpen':
        this.opens++;
        if (ev.via === 'bag') this.viaBag++;
        else if (ev.via === 'pause') this.viaPause++;
        this.openAt = ev.at;
        this.tapCount = ev.via === 'bag' ? 1 : -1;   // the bag press is tap 1
        this.countFromSelection = ev.via !== 'bag';
        this.pendingEquipTaps = -1;
        break;
      case 'tap': {
        if (ev.screen !== 'inventory') break;
        if (ev.target === null) {
          this.deadTaps++;
          if (this.tapCount >= 0) this.tapCount++;
          break;
        }
        const target = ev.target.replace(/:disabled$/, '');
        if (target === 'cell') {
          this.viewed++;
          if (this.tapCount < 0 && this.countFromSelection) this.tapCount = 0;
        }
        if (this.tapCount >= 0) this.tapCount++;
        if ((target === 'equip' || target === 'ring1' || target === 'ring2') && !ev.target.endsWith(':disabled')) this.pendingEquipTaps = this.tapCount;
        break;
      }
      case 'decision':
        if (this.decisions.length < MAX_DECISIONS) this.decisions.push({ ...ev.decision });
        else this.droppedDecisions++;
        break;
      case 'navigation':
        if (this.navigation.length < MAX_NAVIGATION) this.navigation.push({ ...ev.choice });
        else this.droppedNavigation++;
        break;
    }
  }

  /** The inventory's first open took `ms` (E's InventoryScreen.lastOpenMs; only the first one is kept). */
  inventoryOpened(ms: number): void {
    if (this.firstOpenMs === null && Number.isFinite(ms) && ms >= 0) this.firstOpenMs = r1(ms);
  }

  /** The inventory closed at `at` (performance.now ms): its open time counts. */
  inventoryClosed(at: number): void {
    if (this.openAt >= 0 && at >= this.openAt) this.openMs += at - this.openAt;
    this.openAt = -1;
    this.tapCount = -1;
  }

  /** An equip succeeded (the shell's wrapped InventoryActions.equip). */
  equipped(): void {
    this.equips++;
    if (this.pendingEquipTaps > 0) this.tapsToEquip.push(this.pendingEquipTaps);
    this.pendingEquipTaps = -1;
    // The next equip of the same visit counts from its own selection.
    this.tapCount = -1;
    this.countFromSelection = true;
  }

  /** A salvage succeeded: `items` salvaged for `ash` Grave Ash. */
  salvagedItems(items: number, ash: number): void {
    this.salvaged += Math.max(0, items);
    this.salvageAsh += Math.max(0, ash);
  }

  setPrompt(a: PromptAnswer): void { this.prompt = { ...a }; }
  setProbe(p: BakeProbeResult | null): void { this.probe = p; }

  // ───────────── report ─────────────

  report(): M2Report {
    const s = this.sources;
    const ls = s.loot?.() ?? null;
    const taps = this.tapsToEquip.slice();
    const saves = s.saves?.() ?? null;
    const storage = s.storage?.() ?? null;
    const render = s.render?.() ?? null;
    const audio = s.audio?.() ?? null;
    let loot: M2Report['loot'] = null;
    if (ls) {
      loot = {
        bySource: Object.entries(ls.bySource).map(([source, b]) => ({
          source, rolls: b.sources,
          items: { common: b.items.common, magic: b.items.magic, rare: b.items.rare, legendary: b.items.legendary + b.items.set, mythic: b.items.mythic },
          ash: b.ash, embers: b.embers,
        })),
        suppressedDuplicates: ls.suppressedDuplicates, skippedKeys: ls.skippedKeys, filtered: ls.filtered, bagFull: ls.bagFull,
        converted: ls.converted, xp: Math.round(ls.xp * 10) / 10, anchorFallbacks: ls.roll.anchorFallbacks, debugForced: ls.roll.debugForced,
      };
    }
    const d2p = ls ? median(ls.dropToPickupSec) : null;
    return {
      mode: this.mode,
      ...(this.vigilPhases.length ? { vigilPhases: this.vigilPhases.map(p => ({ ...p })) } : {}),
      ...(this.timedReveals ? { revealTiming: { samples: this.timedReveals, meanSec: r1(this.revealTotalSec / this.timedReveals), maxSec: r1(this.revealMaxSec) } } : {}),
      areaLevel: this.areaLevel,
      heroLevelStart: this.heroLevelStart,
      hero: s.hero?.() ?? null,
      debugDrops: this.debugDrops,
      rooms: this.rooms.map((r) => ({ ...r, drops: { ...r.drops } })),
      drops: { ...this.drops },
      loot,
      pickups: {
        // The loot runtime's counters are authoritative; FX counts are the fallback. Tap-throughs are the taps
        // whose gid the input layer reported as a joystick tap-through.
        walk: ls ? ls.pickups.walk : this.pick.walk,
        gather: ls ? ls.pickups.gather : this.pick.gather,
        tap: Math.max(0, (ls ? ls.pickups.tap : this.pick.tap + this.pick.tapThrough) - this.pick.tapThrough),
        tapThrough: this.pick.tapThrough,
        nearest: ls ? ls.pickups.nearest : 0,
        reveals: ls ? ls.reveals : this.pick.reveals,
        runEnd: ls ? ls.pickups.runEnd : 0,
        dropToPickupP50: d2p === null ? null : r1(d2p),
        rarePlusLeft: s.rarePlusLeft ? s.rarePlusLeft() : null,
        currency: s.currency ? { ...s.currency() } : { ...this.currency },
      },
      firsts: { ...this.firsts },
      heroFirsts: s.heroFirsts ? { ...(s.heroFirsts() ?? {}) } : null,
      levelsGained: this.levels,
      inventory: {
        opens: this.opens, viaBag: this.viaBag, viaPause: this.viaPause, firstOpenMs: this.firstOpenMs,
        openSec: r1(this.openMs / 1000), viewed: this.viewed, equips: this.equips,
        tapsToEquip: taps, tapsP50: median(taps), tapsMax: taps.length ? Math.max(...taps) : null, deadTaps: this.deadTaps,
        salvaged: this.salvaged, salvageAsh: this.salvageAsh,
      },
      decisions: this.decisions.map((x) => ({ ...x })),
      droppedDecisions: this.droppedDecisions,
      navigation: this.navigation.map((x) => ({ ...x })),
      droppedNavigation: this.droppedNavigation,
      saves: saves ? { ...saves, storageChars: storage ? storage.totalChars : null, estimateBytes: storage ? storage.estimateBytes : null, quotaBytes: storage ? storage.quotaBytes : null } : null,
      render: render ? {
        ...this.renderSince(render), swapMaxMs: this.swapMax >= 0 ? r1(this.swapMax) : null,
        floor: this.floorView(render),
      } : null,
      audio,
      prompt: this.prompt ? { ...this.prompt } : null,
      probe: this.probe,
      ...(this.expedition ? {
        expedition: {
          ...this.expedition, resumed: this.expedition.resumed ? { ...this.expedition.resumed } : null, resumeMs: this.resumeMs,
          ...expeditionLive(s),
          floor: this.floorNow, roomsCleared: this.hudCleared, roomsTotal: this.hudTotal,
          floorDecisions: this.floorStarts.map((f, i) => {
            const end = i + 1 < this.floorStarts.length ? this.floorStarts[i + 1].at : Infinity;
            return { floor: f.floor, decisions: this.decisions.filter((d) => d.at >= f.at && d.at < end).length };
          }),
        },
      } : {}),
    };
  }
}
