/**
 * An Ossuary expedition as a GameSession (SPEC §2.5, §6.1, §8.4–8.5; M2_PLAN §3.3 F). Owner: stream F.
 *
 * Inc 2 W0 delta (lead): a SKELETON that implements GameSession and the CourtyardSession shell hooks without gameplay,
 * so Game.ts can branch on the "loot session" shape and F fills it from day 2. It is NOT reachable: Game.ts never
 * constructs it until F wires `onDescend` / `onContinueExpedition` behind the `ossuary` flag (UiCallbacks stubs today).
 *
 * W0 behaviour: the constructor builds the entry world of Descent `start.descent` (Continue: Descent I), floor
 * `debug.floor ?? 1`, from the W0 generator stub (`generateFloor`) — a chamber (`roomMap`) or, for presentation 'floor',
 * the floor world (`floorMap`) — seeded `chamberSeed(layout, entry, 1, 0)`, the hero from `profile.heroSpec(null)` at
 * `map.playerSpawn`, then `startDungeonRoom` (arrival 'entry', run 0). It never calls `beginRun` / `beginExpedition`,
 * installs no loot, writes nothing, handles no exit, stairs, death or resume. `start` launches the world ('reset') and
 * begins an 'expedition' recorder; `afterFrame` continues; `end` closes the recorder.
 *
 * F's Inc 2 work (SPEC §6.1, §8.4): `profile.beginExpedition` / `resumeExpedition` (C), `installLoot` per world with the
 * previous world's ledger, chamber transitions (`host.fade` 160 / 220 ms around `launchWorld(…, { clock:
 * 'transition' })`, `exitTarget` + C's `recordRoom` / `enterRoom` / `roomStartOf`, `settleLoot` before the swap),
 * stairs (`host.suspend('stairs')`, `ui.showStairsSummary`, onStairsDescend / onRest), trapdoor and ladder, the death
 * rise (`noteDeath`, `recordDeath`), Rest / Continue, frame-spread saves at `checkpointSeq`, `ProfileWorldSource.runDoc`
 * for the pagehide flush, report v3 room logs, and the floor-view variant (`floorMap`, LootInit.groundCap 64; its
 * checkpoints call `recordRoom` alone with the whole floor's ground — the recipe in meta/expedition.ts's header).
 */
import type { BagView } from './CourtyardSession';
import { chamberSeed } from '../../sim/dungeon/flow';
import { generateFloor } from '../../sim/dungeon/generate';
import { startDungeonRoom } from '../../sim/dungeon/director';
import { floorMap, roomMap } from '../../sim/dungeon/stamp';
import type { DungeonLayout, PresentationMode, RoomStart } from '../../sim/dungeon/types';
import { createHero } from '../../sim/hero/create';
import type { FxEvent, Rarity } from '../../sim/types';
import { World } from '../../sim/world';
import type { FloorMapInput, RunSummary, StorageUsage } from '../../ui/types';
import type { BakeProbeResult, Settings } from '../contracts';
import type { ProfileService } from '../profile/types';
import type { M2Telemetry } from '../telemetry/m2';
import type { RunTelemetry } from '../telemetry/RunTelemetry';
import type { GameSession, SessionEnd, SessionHost } from './types';

export interface ExpeditionSessionOptions {
  /** Loaded by the shell before construction (as for the courtyard). */
  profile: ProfileService;
  settings: Settings;
  /** Chapel → Descend (a new expedition into Descent 1..5) or Continue (the saved RunDoc). */
  start: { kind: 'new'; descent: number } | { kind: 'continue' };
  /** 'floor' only while `floorView` is enabled on this device (the RunDoc's preference is not a version). */
  presentation: PresentationMode;
  /** `?dungeonSeed=N` (SPEC §8.7). Default (F, Inc 2): `expeditionSeed(ledger.seed, run)` via beginExpedition. */
  runSeed?: number;
  /** `?forceDrop=<rarity>`: LootContext.debugForce of the first chamber. */
  debugForce?: Rarity;
  /** The report flag "debug drops: yes". */
  debugDrops: boolean;
  /** `?floor=N`, `?revealSecret=1` (SPEC §8.7; smoke "ossuary"). */
  debug?: { floor?: 1 | 2 | 3; revealSecret?: boolean };
  /** Report v3 inputs the shell owns (as CourtyardSessionOptions.report). */
  report?: { storage?: () => StorageUsage | null; prepareMs?: number; probe?: () => BakeProbeResult | null };
}

export class ExpeditionSession implements GameSession {
  readonly kind = 'expedition' as const;
  readonly world: World;
  readonly layout: DungeonLayout;
  readonly runSeed: number;
  readonly descent: number;
  readonly presentation: PresentationMode;
  private readonly opts: ExpeditionSessionOptions;
  private host: SessionHost | null = null;
  private telemetry: RunTelemetry | null = null;
  private ended = false;

  constructor(opts: ExpeditionSessionOptions) {
    this.opts = opts;
    this.descent = opts.start.kind === 'new' ? opts.start.descent : 1;
    this.presentation = opts.presentation;
    this.runSeed = (opts.runSeed ?? 0) >>> 0;
    const layout = generateFloor(this.runSeed, this.descent, opts.debug?.floor ?? 1);
    this.layout = layout;
    const map = this.presentation === 'floor' ? floorMap(layout) : roomMap(layout, layout.entry);
    const w = new World(map, chamberSeed(layout, layout.entry, 1, 0));
    this.world = w;
    createHero(w, { x: map.playerSpawn.x, y: map.playerSpawn.y }, opts.profile.heroSpec(null));
    const room = layout.rooms.find((r) => r.id === layout.entry) ?? layout.rooms[0];
    const start: RoomStart = {
      layout, room, run: 0, fromDoor: null, arrival: 'entry', presentation: this.presentation, areaLevel: layout.areaLevel,
      cleared: false, killedSpawns: [], chestsOpened: [], fontsUsed: [], secretRevealed: opts.debug?.revealSecret === true,
      clearedRooms: [], urnPending: true, visit: 1,
    };
    startDungeonRoom(w, start);
  }

  start(host: SessionHost): void {
    this.host = host;
    host.launchWorld(this.world, { clock: 'reset', reason: 'expedition' });
    this.telemetry = host.beginTelemetry({ kind: 'expedition', tier: 'hollow', seed: this.runSeed, debugDrops: this.opts.debugDrops });
  }

  /** W0: no exits, saves or played time yet (F). */
  afterFrame(_now: number, _intervalMs: number, _fx: readonly FxEvent[]): 'continue' | 'end' {
    return 'continue';
  }

  pause(_reason: string): 'menu' | 'pill' { return 'menu'; }
  resume(): void { /* W0: nothing to refresh */ }
  /** W0: writes nothing (F: `profile.flushNow('hidden')` with the live RunDoc pulled through ProfileWorldSource.runDoc). */
  onHidden(): void { /* W0 */ }

  end(status: SessionEnd): void {
    if (this.ended) return;
    this.ended = true;
    const host = this.host;
    if (!host) return;
    host.detach(this);
    host.closeTelemetry(status === 'rest' ? 'abandoned' : status);
  }

  /** W0: null (F builds the expedition results with `RunSummary.expedition`). */
  summary(): RunSummary | null { return null; }

  // ───────────── shell hooks (the CourtyardSession shape; W0 defaults) ─────────────

  /** The report v3 collector (W0: none). */
  get report(): M2Telemetry | null { return null; }
  /** The bag control's view (W0: an empty badge). */
  bagView(): BagView { return { badge: 0, rarity: null, full: false }; }
  inventoryChanged(_loadout: boolean): void { /* W0 */ }
  refreshLoadout(): void { /* W0 */ }
  applySettings(_s: Settings): void { /* W0 */ }
  /** W0: false (F: outside an encounter, SPEC §4.10). */
  tapThroughAllowed(): boolean { return false; }
  /** Pause → Floor map inputs (UiCallbacks.getFloorMap). W0: null. */
  floorMap(): FloorMapInput | null { return null; }
  /** The recorder this session began (null before start). */
  get recorder(): RunTelemetry | null { return this.telemetry; }
}
