/**
 * The expedition side of the profile, as the ExpeditionSession and the shell use it (SPEC §5.6, §8.2–§8.5; Inc 2 W0
 * ProfileService members). Owner: stream F.
 *
 * `expeditionOps(profile)` delegates to C's OPTIONAL ProfileService members (`beginExpedition`, `resumeExpedition`,
 * `expedition`, `checkpoint`, `runInfo`, `noteDeath`, `enterFloor`, `completeFloor`, `endExpedition`) whenever the
 * service implements them, member by member. Until C's service lands (integration), each missing member falls back to
 * a SESSION-LOCAL stand-in that follows the same contract on the Inc 1 service:
 *  - begin: `beginRun('ossuary', area)` (the run advance and its hero write) and `newRunDoc` at the floor entry
 *    (`expeditionSeed` unless a debug seed is given); the RunDoc lives in this adapter only;
 *  - resume: the adapter's RunDoc checked with `checkRunDoc` (so Rest → Chapel → Continue works within one app
 *    session); NOTHING survives a reload — the reload resume needs C's `hc.run` store (labelled "needs integration");
 *  - checkpoint: keeps the doc and queues the profile's own safe point (hero → account);
 *  - runInfo: the run's start info with the latest ledger the session handed over (`noteLedger`);
 *  - noteDeath: `attempt + 1` on that ledger (`syncLedger` copies it into the hero);
 *  - enterFloor: no-op; completeFloor: `{ descentsUnlocked: 1 }` (no Descent progress without C);
 *  - end: forgets the doc.
 * `native` lists the members served by the profile itself (tests and the report read it).
 */
import { ossuaryArea } from '../../content/dungeons/ossuary/descents';
import { checkRunDoc, expeditionSeed, newRunDoc, replanRunDoc, shiftRunDoc } from '../../meta/expedition';
import type { DungeonVersions, ExpeditionStats, PresentationMode, RunDoc } from '../../meta/types';
import { generateFloor } from '../../sim/dungeon/generate';
import type { HeroCarry } from '../../sim/hero/types';
import { cloneLedger } from '../../sim/loot/ledger';
import type { LootLedger } from '../../sim/loot/types';
import { SHIFTED_NOTICE } from '../../content/dungeons/ossuary/descents';
import type { ExpeditionResumeInfo, ExpeditionStartInfo, ProfileService, RunStartInfo, SavePointReason } from '../profile/types';

/** The ops one expedition needs (ProfileService Inc 2 members, never optional here). */
export interface ExpeditionOps {
  /** Members the profile serves itself (the rest are the session-local fallback). */
  readonly native: readonly string[];
  begin(descent: number, v: DungeonVersions, o?: { presentation?: PresentationMode; runSeed?: number; floor?: number }): ExpeditionStartInfo;
  resume(v: DungeonVersions): ExpeditionResumeInfo | null;
  /** The stored checkpoint (unvalidated). */
  saved(): Readonly<RunDoc> | null;
  checkpoint(doc: RunDoc | null, reason: SavePointReason): boolean;
  runInfo(): RunStartInfo;
  noteDeath(): LootLedger;
  enterFloor(descent: number, floor: number, areaLevel: number): void;
  completeFloor(descent: number, floor: number): { descentsUnlocked: number };
  end(result: 'gate' | 'victory' | 'abandoned', stats: ExpeditionStats): void;
  /** Fallback only: the live ledger of the world being left (R20; a no-op when C's runInfo is native). */
  noteLedger(ledger: LootLedger | null): void;
}

/** Full vitals (the fallback's first RunDoc carry; `applyCarry` clamps the charges to the hero's maxima). */
export function fullCarry(): HeroCarry {
  return { lifeFrac: 1, rage: 0, potions: 99, potionFill: 0, dodgeCharges: 99, dodgeRecharge: 0, slotCooldowns: [0, 0, 0], powerCooldowns: {} };
}

/** The ops of `profile` (see the module doc for the fallback). */
export function expeditionOps(profile: ProfileService, now: () => number = () => Date.now()): ExpeditionOps {
  const p = profile;
  const native = (['beginExpedition', 'resumeExpedition', 'expedition', 'checkpoint', 'runInfo', 'noteDeath', 'enterFloor', 'completeFloor', 'endExpedition'] as const)
    .filter((k) => typeof p[k] === 'function');
  // Fallback state.
  let doc: RunDoc | null = null;
  let info: RunStartInfo | null = null;

  const fbBegin = (descent: number, v: DungeonVersions, o: { presentation?: PresentationMode; runSeed?: number; floor?: number } = {}): ExpeditionStartInfo => {
    const floor = o.floor ?? 1;
    const areaLevel = ossuaryArea(descent, floor);
    const run = p.beginRun('ossuary', areaLevel);
    const runSeed = (o.runSeed ?? expeditionSeed(run.ledger.seed, run.run)) >>> 0;
    const layout = generateFloor(runSeed, descent, floor);
    const d = newRunDoc({
      runSeed, run: run.run, descent, floor, versions: v, presentation: o.presentation ?? 'chamber', entryRoomId: layout.entry,
      carry: fullCarry(), playSec: run.playSec, startedAt: now(),
    });
    doc = d;
    info = { ...run, ledger: cloneLedger(run.ledger) };
    return { ...run, runSeed, descent, floor, areaLevel, doc: d };
  };

  const fbResume = (v: DungeonVersions): ExpeditionResumeInfo | null => {
    if (!doc || !info) return null;
    const c = checkRunDoc(doc, info.ledger.run, v);
    if (c.kind === 'none' || c.kind === 'stale') { doc = null; return null; }
    let d = doc;
    if (c.kind === 'shifted') d = shiftRunDoc(d, generateFloor(d.runSeed, d.descent, d.floor), v);
    if (c.kind === 'replan') d = replanRunDoc(d, v);
    doc = d;
    return { ...info, ledger: cloneLedger(info.ledger), playSec: p.playSec(), doc: d, kind: c.kind, notice: c.kind === 'shifted' ? SHIFTED_NOTICE : null };
  };

  return {
    native,
    begin: (descent, v, o) => (p.beginExpedition ? p.beginExpedition(descent, v, o) : fbBegin(descent, v, o)),
    resume: (v) => (p.resumeExpedition ? p.resumeExpedition(v) : fbResume(v)),
    saved: () => (p.expedition ? p.expedition() : doc),
    checkpoint: (d, reason) => {
      if (p.checkpoint) return p.checkpoint(d, reason);
      doc = d;
      return p.savePoint(reason);
    },
    runInfo: () => {
      if (p.runInfo) return p.runInfo();
      if (!info) throw new Error('no expedition run');
      return { ...info, ledger: cloneLedger(info.ledger), playSec: p.playSec() };
    },
    noteDeath: () => {
      if (p.noteDeath) return p.noteDeath();
      if (!info) throw new Error('no expedition run');
      const ledger = { ...cloneLedger(info.ledger), attempt: info.ledger.attempt + 1 };
      info = { ...info, ledger };
      p.syncLedger?.(ledger);
      return cloneLedger(ledger);
    },
    enterFloor: (descent, floor, area) => { p.enterFloor?.(descent, floor, area); },
    completeFloor: (descent, floor) => (p.completeFloor ? p.completeFloor(descent, floor) : { descentsUnlocked: 1 }),
    end: (result, stats) => {
      if (p.endExpedition) { p.endExpedition(result, stats); return; }
      doc = null;
      p.savePoint('runEnd');
    },
    noteLedger: (ledger) => {
      if (p.runInfo || !info || !ledger) return;
      info = { ...info, ledger: cloneLedger(ledger) };
    },
  };
}
