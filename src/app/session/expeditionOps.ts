/**
 * The expedition side of the profile, as the ExpeditionSession and the shell use it (SPEC §5.6, §8.2–§8.5; Inc 2 W0
 * ProfileService members). Owner: stream F.
 *
 * `expeditionOps(profile)` is a typed view of C's nine Inc 2 ProfileService members (`beginExpedition`,
 * `resumeExpedition`, `expedition`, `checkpoint`, `runInfo`, `noteDeath`, `enterFloor`, `completeFloor`,
 * `endExpedition`): OPTIONAL in the W0 contract (so older fakes compile), REQUIRED here. Integration (Inc 2): C's
 * `createProfileService` implements all nine, so the pre-integration session-local fallback (an in-memory RunDoc on the
 * Inc 1 service) was dead code and is gone; a service without one of the members is refused at construction
 * (`MissingExpeditionMembers`) instead of silently running an expedition that a reload cannot resume.
 */
import type { DungeonVersions, ExpeditionStats, PresentationMode, RunDoc } from '../../meta/types';
import type { LootLedger } from '../../sim/loot/types';
import type { ExpeditionResumeInfo, ExpeditionStartInfo, ProfileService, RunStartInfo, SavePointReason } from '../profile/types';

/** The Inc 2 members, in the contract's order. */
export const EXPEDITION_MEMBERS = [
  'beginExpedition', 'resumeExpedition', 'expedition', 'checkpoint', 'runInfo', 'noteDeath', 'enterFloor', 'completeFloor', 'endExpedition',
] as const;

/** A ProfileService without every Inc 2 expedition member cannot run an expedition. */
export class MissingExpeditionMembers extends Error {
  constructor(readonly missing: readonly string[]) {
    super(`ProfileService lacks the Inc 2 expedition members: ${missing.join(', ')}`);
    this.name = 'MissingExpeditionMembers';
  }
}

/** The ops one expedition needs (ProfileService Inc 2 members, never optional here). */
export interface ExpeditionOps {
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
}

/** The ops of `profile` (see the module doc); throws MissingExpeditionMembers when one is not implemented. */
export function expeditionOps(profile: ProfileService): ExpeditionOps {
  const missing = EXPEDITION_MEMBERS.filter((k) => typeof profile[k] !== 'function');
  if (missing.length > 0) throw new MissingExpeditionMembers(missing);
  const p = profile as ProfileService & Required<Pick<ProfileService, (typeof EXPEDITION_MEMBERS)[number]>>;
  return {
    begin: (descent, v, o) => p.beginExpedition(descent, v, o),
    resume: (v) => p.resumeExpedition(v),
    saved: () => p.expedition(),
    checkpoint: (d, reason) => p.checkpoint(d, reason),
    runInfo: () => p.runInfo(),
    noteDeath: () => p.noteDeath(),
    enterFloor: (descent, floor, area) => { p.enterFloor(descent, floor, area); },
    completeFloor: (descent, floor) => p.completeFloor(descent, floor),
    end: (result, stats) => { p.endExpedition(result, stats); },
  };
}
