/**
 * Courtyard Spoils as a GameSession (SPEC §2.5, §6.11; M2_PLAN §2.2). Owner: stream F.
 *
 * One run = one arena world (`createArenaMap()`, unchanged) driven by B's room director, with A's loot runtime
 * installed and C's hero built from the profile:
 *
 *  - constructor: `profile.beginRun('courtyard')` (advances `ledger.run`, counts the run), the area
 *    `clamp(heroLevel − 1, 2, 4)`, the world (seed `hash32(runSeed, 0, 1, 0, 0, ledger.attempt)`, SPEC §2.7), the
 *    hero (`createHero` at the arena spawn from `profile.heroSpec(null)`), `startCourtyard`, then `installLoot`
 *    (area 'courtyard', descent 0, floor 1, the first-runs urn flag, the loot filter and pickup settings, and
 *    `?forceDrop` as `debugForce`).
 *  - start: the profile attaches to the world (every hero write snapshots the runtime's ledger copy, the
 *    hero's level / XP and, Inc 2, the world's bestiary kill counts), the run-start hero write (a 'transition' safe point: inside the screen change), the
 *    world launch ('reset') and a 'courtyard' recorder with the report v3 collector (telemetry/m2.ts).
 *  - afterFrame: played time → `profile.addPlaySec`; a `checkpointSeq` increase (every encounter clear) →
 *    `savePoint('roomClear')` (frame-spread: `pump()` writes one document per frame from the next frame on);
 *    the run end (`dungeon.exit.kind === 'runEnd'`, or the director's 'defeat' phase, lead ruling 3) is handled
 *    on its first frame: items left on the ground go into the bag while space remains (SPEC §4.8) and a
 *    frame-spread save is queued; RESULTS_DELAY_MS later (after the banner) the recorder closes, the remaining
 *    writes are flushed ('runEnd', a menu transition) and the results screen opens with the spoils.
 *  - pause / resume: the shell shows the pause menu (or the inventory); every menu open is a 'menu' safe point
 *    (the shell calls `savePoint`). onHidden: `flushNow('hidden')`. end(status): the recorder closes, the
 *    profile is flushed and detached.
 *
 * Shell hooks beyond GameSession (`CourtyardSession`-specific, used by Game.ts): `bagView()` for the bag control,
 * `refreshLoadout()` after an equip, `applySettings()` for the Loot settings, `tapThroughAllowed()`.
 */
import { hash32 } from '../../core/rng';
import { COURTYARD_MOTIFS } from '../../content/dungeons/courtyard';
import type { ProfileView } from '../../meta/types';
import { createArenaMap } from '../../sim/arena';
import { courtyardPlans } from '../../sim/dungeon/courtyard';
import { courtyardArea, dungeonHud, startCourtyard } from '../../sim/dungeon/director';
import { createHero } from '../../sim/hero/create';
import { worldLootPool } from '../../content/items/pools';
import { syncHeroPowers } from '../../sim/items/powers';
import { applyLoadout } from '../../sim/hero/loadout';
import { itemTitle } from '../../sim/items/describe';
import type { ItemInstance } from '../../sim/items/types';
import { collectGround, dropFrom, installLoot, lootLedger, lootStats, lootView, rarePlusLeft, setLootFilter, setLootOptions } from '../../sim/loot/runtime';
import type { FxEvent, Rarity } from '../../sim/types';
import { World } from '../../sim/world';
import type { RunSummary, SpoilsSummary, StorageUsage } from '../../ui/types';
import type { BakeProbeResult, Settings } from '../contracts';
import type { ProfileService, RunStartInfo } from '../profile/types';
import { M2Telemetry } from '../telemetry/m2';
import type { RunTelemetry } from '../telemetry/RunTelemetry';
import { worldKillCounts } from './killCounts';
import { RESULTS_DELAY_MS } from './LabSession';
import type { GameSession, SessionEnd, SessionHost } from './types';

/** Bag control view (ControlsView.bag): unseen Magic+ count, the best unseen rarity, bag full. */
export interface BagView { badge: number; rarity: Rarity | null; full: boolean }

export interface CourtyardSessionOptions {
  profile: ProfileService;
  /** Current settings (the loot filter and pickup toggles at run start). */
  settings: Settings;
  /** `?courtyardSeed=N`: fixed encounter plans and world seed. Default: from the hero's ledger and run. */
  runSeed?: number;
  /** `?forceDrop=<rarity>` (SPEC §8.7): the first item roll of the next source that dies. */
  debugForce?: Rarity;
  namedEnabled?: boolean;
  /** Device Tests uses a quiet world with one named item next to the hero. */
  revealDemo?: 'legendary' | 'mythic';
  /** The report flag "debug drops: yes" (debug hero or forced drops). */
  debugDrops: boolean;
  /** Report v3 inputs the shell owns. */
  report?: { storage?: () => StorageUsage | null; prepareMs?: number; probe?: () => BakeProbeResult | null };
}

const RARITY_RANK: Readonly<Record<Rarity, number>> = { common: 0, magic: 1, rare: 2, set: 3, legendary: 4, mythic: 5 };
const MAGIC_PLUS: Readonly<Record<Rarity, boolean>> = { common: false, magic: true, rare: true, set: true, legendary: true, mythic: true };

/** Every item uid the profile holds (bag, equipped, recovered). */
function profileUids(v: ProfileView): Set<string> {
  const s = new Set<string>();
  for (const it of v.bag) if (it) s.add(it.uid);
  for (const it of Object.values(v.equipped)) if (it) s.add(it.uid);
  for (const it of v.recovered) s.add(it.uid);
  return s;
}

/** Items of `v` not in `before`. */
function newItems(v: ProfileView, before: ReadonlySet<string>): ItemInstance[] {
  const out: ItemInstance[] = [];
  const add = (it: ItemInstance | null | undefined): void => { if (it && !before.has(it.uid)) out.push(it); };
  for (const it of v.bag) add(it);
  for (const it of Object.values(v.equipped)) add(it);
  for (const it of v.recovered) add(it);
  return out;
}

/** The bag control's view from a profile view (pure; SPEC §7.3). */
export function bagViewOf(v: ProfileView | null): BagView {
  if (!v) return { badge: 0, rarity: null, full: false };
  let badge = 0;
  let best: Rarity | null = null;
  let free = 0;
  for (const it of v.bag) {
    if (!it) { free++; continue; }
    if (!it.flags.seen && MAGIC_PLUS[it.rarity]) {
      badge++;
      if (best === null || RARITY_RANK[it.rarity] > RARITY_RANK[best]) best = it.rarity;
    }
  }
  return { badge, rarity: best, full: free === 0 };
}

/** The run's best find: highest rarity, then a clear upgrade, then item level (SPEC §7.11). */
export function bestFind(items: readonly ItemInstance[], upgrade: (uid: string) => boolean): string | null {
  let best: ItemInstance | null = null;
  let bestUp = false;
  for (const it of items) {
    const up = upgrade(it.uid);
    if (!best) { best = it; bestUp = up; continue; }
    const dr = RARITY_RANK[it.rarity] - RARITY_RANK[best.rarity];
    if (dr > 0 || (dr === 0 && up && !bestUp) || (dr === 0 && up === bestUp && it.itemLevel > best.itemLevel)) { best = it; bestUp = up; }
  }
  return best ? best.uid : null;
}

export class CourtyardSession implements GameSession {
  readonly kind = 'courtyard' as const;
  readonly world: World;
  readonly runSeed: number;
  readonly areaLevel: number;
  readonly info: RunStartInfo;
  private readonly profile: ProfileService;
  private readonly opts: CourtyardSessionOptions;
  private host: SessionHost | null = null;
  private telemetry: RunTelemetry | null = null;
  private m2: M2Telemetry | null = null;
  private readonly startUids: Set<string>;
  private readonly startWallet: Readonly<Record<string, number>>;
  private readonly startLevel: number;
  private lastCheckpoint = 0;
  private lastTime = 0;
  /** rAF time of the run end (-1 = still running). */
  private endedAt = -1;
  private endStatus: 'victory' | 'defeat' = 'victory';
  /** The run ended last frame: the recorder closes this frame, once the run-end gather's FX were counted. */
  private closePending = false;
  private ended = false;
  private summaryValue: RunSummary | null = null;
  private bagCache: BagView = { badge: 0, rarity: null, full: false };
  private bagVersion = -1;
  private bagDirty = true;

  constructor(opts: CourtyardSessionOptions) {
    this.opts = opts;
    const profile = opts.profile;
    this.profile = profile;
    const before = profile.view();
    this.startUids = profileUids(before);
    this.startWallet = { ...before.wallet };
    const info = profile.beginRun('courtyard');
    this.info = info;
    this.startLevel = info.heroLevel;
    this.areaLevel = courtyardArea(info.heroLevel);
    this.runSeed = (opts.runSeed ?? hash32(info.ledger.seed, info.run, 0xc0a7)) >>> 0;
    const w = new World(createArenaMap(), hash32(this.runSeed, 0, 1, 0, 0, info.ledger.attempt));
    this.world = w;
    const hero = createHero(w, { x: w.map.playerSpawn.x, y: w.map.playerSpawn.y }, profile.heroSpec(null));
    syncHeroPowers(w, hero);
    if (opts.revealDemo) w.director.mode = 'dungeon';
    else startCourtyard(w, { runSeed: this.runSeed, run: info.run, heroLevel: info.heroLevel, areaLevel: this.areaLevel });
    const s = opts.settings;
    installLoot(w, {
      ledger: info.ledger,
      ctx: {
        areaId: 'courtyard', areaLevel: this.areaLevel, descent: 0, floor: 1, classId: 'revenant',
        playSecAtWorldStart: info.playSec, knownVerses: [], firstRuns: info.firstRuns,
        pool: worldLootPool(opts.namedEnabled ?? false),
        debugForce: opts.revealDemo ?? opts.debugForce,
      },
      sink: profile.lootSink(),
      filter: { commonBelow: s.lootHideCommonBelow, magicBelow: s.lootHideMagicBelow },
      gather: s.lootGather,
      autoPickup: opts.revealDemo ? false : s.autoPickup,
    });
    if (opts.revealDemo) {
      dropFrom(w, { kind: 'kill', key: 'demo:reveal', pos: { x: hero.pos.x + 1.8, y: hero.pos.y }, roomId: 0 });
    }
  }

  start(host: SessionHost): void {
    this.host = host;
    const w = this.world;
    const info = this.info;
    // The bestiary (SPEC §7.10, recorded from Inc 2): the world's cumulative kill counts, counted before its first step.
    const kills = worldKillCounts(w);
    this.profile.attachWorld?.({
      ledger: () => lootLedger(w),
      hero: () => {
        const p = w.player()?.player;
        return p ? { level: p.level, xp: p.xp ?? 0 } : null;
      },
      playSec: () => info.playSec + w.time,
      kills: () => kills,
    });
    // The run-start hero write (ledger.run advanced, rolledKeys cleared) before the run's first world plays.
    this.profile.savePoint('transition');
    const swap = host.launchWorld(w, { clock: 'reset', reason: 'courtyard run' });
    const t = host.beginTelemetry({
      kind: 'courtyard', tier: 'hollow', seed: this.runSeed, debugDrops: this.opts.debugDrops,
      ...(w.player()?.player?.heroId ? { heroId: w.player()?.player?.heroId as string } : {}),
    });
    this.telemetry = t;
    const plans = courtyardPlans(w);
    const m2 = new M2Telemetry('courtyard', this.areaLevel, info.heroLevel, this.opts.debugDrops,
      (i) => COURTYARD_MOTIFS[plans?.[i - 1]?.motif ?? '']?.name ?? `encounter ${i}`);
    const rep = this.opts.report ?? {};
    m2.setSources({
      loot: () => lootStats(w),
      saves: () => this.profile.saveStats?.() ?? null,
      storage: () => rep.storage?.() ?? null,
      render: () => host.renderer.bakeStats(),
      audio: () => ({ bakeMs: host.audio.bakeBusyMs, pendingBakes: host.audio.pendingBakes, prepareMs: rep.prepareMs ?? null }),
      hero: () => {
        const p = w.player()?.player;
        return p ? { level: p.level, xp: p.xp ?? 0, xpToNext: p.xpToNext ?? 0 } : null;
      },
      rarePlusLeft: () => rarePlusLeft(w),
      playSec: () => info.playSec + w.time,
      heroFirsts: () => this.profile.firsts?.() ?? null,
    });
    m2.noteSwap(swap);
    m2.setProbe(rep.probe?.() ?? null);
    t.m2 = m2;
    this.m2 = m2;
    this.lastTime = w.time;
    this.lastCheckpoint = dungeonHud(w)?.checkpointSeq ?? 0;
  }

  /** The report v3 collector of this run (the shell feeds UI metrics into it). */
  get report(): M2Telemetry | null { return this.m2; }

  afterFrame(now: number, _intervalMs: number, fx: readonly FxEvent[]): 'continue' | 'end' {
    const host = this.host;
    if (!host || this.ended) return 'continue';
    const w = this.world;
    // Played time: the sim seconds this frame stepped (pause and menus never step the world).
    const dt = w.time - this.lastTime;
    this.lastTime = w.time;
    if (dt > 0) this.profile.addPlaySec(dt);
    for (let i = 0; i < fx.length; i++) {
      const e = fx[i];
      if (e.type === 'loot' && (e.phase === 'pickup' || e.phase === 'bagFull')) this.bagDirty = true;
    }
    const hud = dungeonHud(w);
    if (hud && hud.checkpointSeq > this.lastCheckpoint) {
      this.lastCheckpoint = hud.checkpointSeq;
      this.profile.savePoint('roomClear');
    } else this.profile.pump?.();
    if (this.endedAt < 0) {
      const over = hud?.exit?.kind === 'runEnd' ? 'victory' : w.director.phase === 'defeat' ? 'defeat' : null;
      if (over) this.recordEnd(over, now);
      return 'continue';
    }
    // Close the recorder on the frame after the run end (its FX — the run-end gather — are counted by then), not
    // after the banner: a quit or an app kill during the banner must not turn a finished run into 'abandoned'.
    if (this.closePending) { this.closePending = false; this.closeRecorder(host); }
    if (now - this.endedAt < RESULTS_DELAY_MS) return 'continue';
    this.finishRun(host);
    return 'end';
  }

  pause(_reason: string): 'menu' | 'pill' { return 'menu'; }
  resume(): void { this.bagDirty = true; }

  onHidden(): void {
    this.profile.flushNow('hidden');
  }

  end(status: SessionEnd): void {
    if (this.ended) return;
    this.ended = true;
    const host = this.host;
    if (!host) return;
    host.detach(this);
    // Quit during the run-end banner: the run already ended; its result stands (Game ignores a second close).
    host.closeTelemetry(this.endedAt >= 0 ? this.endStatus : status === 'rest' ? 'abandoned' : status);
    this.profile.savePoint('runEnd');
    this.profile.attachWorld?.(null);
  }

  summary(): RunSummary | null {
    return this.summaryValue ?? this.buildSummary();
  }

  // ───────────── shell hooks ─────────────

  /** The bag control's view (recomputed only after a pickup, a bag-full refusal or an inventory change). */
  bagView(): BagView {
    const lv = lootView(this.world);
    const version = lv ? lv.version : 0;
    if (this.bagDirty || version !== this.bagVersion) {
      this.bagDirty = false;
      this.bagVersion = version;
      this.bagCache = bagViewOf(this.safeView());
    }
    return this.bagCache;
  }

  /** The inventory changed (equip, unequip, salvage, seen marks): the bag control and the hero update. */
  inventoryChanged(loadout: boolean): void {
    this.bagDirty = true;
    if (loadout) this.refreshLoadout();
  }

  /** Re-apply the profile's equipped items to the hero entity (mid-run equip, SPEC §7.4; C's loadout.ts doc). */
  refreshLoadout(): void {
    const hero = this.world.player();
    const st = hero?.player;
    if (!hero || !st) return;
    applyLoadout(hero, this.profile.heroSpec(null).equipped, st.level);
    syncHeroPowers(this.world, hero);
  }

  /** Settings → Loot changed mid-run: the filter and the pickup toggles apply at once. */
  applySettings(s: Settings): void {
    setLootFilter(this.world, { commonBelow: s.lootHideCommonBelow, magicBelow: s.lootHideMagicBelow });
    setLootOptions(this.world, { gather: s.lootGather, autoPickup: s.autoPickup });
  }

  /** Tap-through is allowed outside an encounter (SPEC §4.10). */
  tapThroughAllowed(): boolean {
    const d = this.world.director;
    return !this.ended && d.phase !== 'fighting' && !d.dungeon?.sealed;
  }

  // ───────────── internals ─────────────

  private safeView(): ProfileView | null {
    try { return this.profile.view(); } catch { return null; }
  }

  /** First frame of the run end: gather what is left on the ground into the bag (SPEC §4.8) and queue a save. */
  private recordEnd(status: 'victory' | 'defeat', now: number): void {
    this.endedAt = now;
    this.endStatus = status;
    collectGround(this.world);
    this.bagDirty = true;
    this.telemetry?.observe(this.world);
    this.closePending = true;
    this.profile.savePoint('roomClear');
  }

  /** Close the run recorder with the run's result (once; Game.closeTelemetry ignores a finished recorder). */
  private closeRecorder(host: SessionHost): void {
    const t = this.telemetry;
    if (t && !t.finished) {
      t.observe(this.world);
      host.closeTelemetry(this.endStatus);
    }
  }

  /** After the banner: close the recorder (if still open), flush the saves, show the results. */
  private finishRun(host: SessionHost): void {
    this.ended = true;
    this.closeRecorder(host);
    this.profile.savePoint('runEnd');
    this.summaryValue = this.buildSummary();
    this.profile.attachWorld?.(null);
    host.ui.showResults(this.summaryValue);
    host.enterResults();
  }

  private buildSummary(): RunSummary {
    const w = this.world;
    const d = w.director;
    const s = w.player()?.player?.stats;
    const hud = dungeonHud(w);
    const victory = this.endedAt >= 0 ? this.endStatus === 'victory' : hud?.exit?.kind === 'runEnd';
    const v = this.safeView();
    const items = v ? newItems(v, this.startUids) : [];
    const upgrade = (uid: string): boolean => v?.markers(uid)?.compare === 'upgrade';
    const currency: SpoilsSummary['currency'] = {};
    if (v) {
      for (const [id, n] of Object.entries(v.wallet) as [keyof typeof v.wallet, number][]) {
        const gained = n - (this.startWallet[id] ?? 0);
        if (gained > 0) currency[id] = gained;
      }
    }
    const level = w.player()?.player?.level ?? this.startLevel;
    const spoils: SpoilsSummary = {
      items: items
        .slice()
        .sort((a, b) => RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity] || b.itemLevel - a.itemLevel)
        .map((it) => ({ uid: it.uid, rarity: it.rarity, name: itemTitle(it), upgrade: upgrade(it.uid) })),
      currency,
      xp: Math.round((lootStats(w)?.xp ?? 0) * 10) / 10,
      levelsGained: Math.max(0, level - this.startLevel),
      bestFindUid: bestFind(items, upgrade),
    };
    return {
      outcome: victory ? 'victory' : 'defeat',
      wave: victory ? d.totalWaves : Math.max(1, d.wave),
      totalWaves: d.totalWaves,
      // d.wave is the last encounter begun, so a death after a clear needs the real count (QA LIFE-1).
      encountersCleared: hud?.roomsCleared ?? Math.max(0, d.wave - 1),
      timeSec: d.elapsed,
      kills: s?.kills ?? 0,
      damageDealt: s?.damageDealt ?? 0,
      damageTaken: s?.damageTaken ?? 0,
      highestHit: s?.highestHit ?? 0,
      potionsUsed: s?.potionsUsed ?? 0,
      dodges: s?.dodges ?? 0,
      tier: 'hollow',
      newRecord: false,
      kind: 'courtyard',
      spoils,
      ...(this.telemetry ? { runId: this.telemetry.meta.id } : {}),
      areaLevel: this.areaLevel,
    };
  }
}
