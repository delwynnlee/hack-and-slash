/**
 * Combat-laboratory records (best wave and fastest victory per power tier, lifetime kills and runs),
 * persisted through a SaveStore. `applyRun` is pure; `recordRun` loads, applies and saves.
 */
import type { PowerTierId } from '../sim/types';
import { SaveStore } from './save';
import { POWER_TIER_IDS } from './settingsSchema';
import type { KeyValueStorage } from './storage';

export interface LabRecords {
  bestWave: Record<PowerTierId, number>;
  fastestVictorySec: Record<PowerTierId, number | null>;
  totalKills: number;
  runs: number;
}

/** What the records need to know about a finished run. */
export interface RunRecordInput {
  tier: PowerTierId;
  /** Highest wave reached (the wave being fought at death, or the final wave on victory). */
  wave: number;
  victory: boolean;
  timeSec: number;
  kills: number;
}

export interface RecordUpdate {
  records: LabRecords;
  newRecord: boolean;
  newBestWave: boolean;
  newFastestVictory: boolean;
}

export const RECORDS_KEY = 'hc.records';
export const RECORDS_SAVE_VERSION = 1;

export function defaultRecords(): LabRecords {
  return {
    bestWave: { hollow: 0, risen: 0, ascendant: 0 },
    fastestVictorySec: { hollow: null, risen: null, ascendant: null },
    totalKills: 0,
    runs: 0,
  };
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const seconds = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const record = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {});

/** Repair a parsed records object (negative / non-finite numbers → defaults); null if it is not an object. */
export function validateRecords(raw: unknown): LabRecords | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const best = record(src.bestWave);
  const fastest = record(src.fastestVictorySec);
  const out = defaultRecords();
  for (const tier of POWER_TIER_IDS) {
    out.bestWave[tier] = count(best[tier]);
    out.fastestVictorySec[tier] = seconds(fastest[tier]);
  }
  out.totalKills = count(src.totalKills);
  out.runs = count(src.runs);
  return out;
}

export function createRecordsStore(storage?: KeyValueStorage): SaveStore<LabRecords> {
  return new SaveStore<LabRecords>({
    key: RECORDS_KEY,
    version: RECORDS_SAVE_VERSION,
    defaults: defaultRecords,
    validate: validateRecords,
    legacyKey: null,
    storage,
  });
}

let shared: SaveStore<LabRecords> | null = null;
function storeFor(storage?: KeyValueStorage): SaveStore<LabRecords> {
  if (storage) return createRecordsStore(storage);
  if (!shared) shared = createRecordsStore();
  return shared;
}

export function loadRecords(storage?: KeyValueStorage): LabRecords {
  return storeFor(storage).load();
}

export function saveRecords(records: LabRecords, storage?: KeyValueStorage): boolean {
  return storeFor(storage).save(records);
}

/** Fold a finished run into the records (pure: `records` is not modified). */
export function applyRun(records: LabRecords, run: RunRecordInput): RecordUpdate {
  const next = validateRecords(records) ?? defaultRecords();
  const wave = count(run.wave);
  const newBestWave = wave > next.bestWave[run.tier];
  if (newBestWave) next.bestWave[run.tier] = wave;
  const prevFastest = next.fastestVictorySec[run.tier];
  const time = seconds(run.timeSec);
  const newFastestVictory = run.victory && time !== null && (prevFastest === null || time < prevFastest);
  if (newFastestVictory) next.fastestVictorySec[run.tier] = time;
  next.totalKills += count(run.kills);
  next.runs += 1;
  return { records: next, newRecord: newBestWave || newFastestVictory, newBestWave, newFastestVictory };
}

/** Load, apply `run`, save. The returned update says whether a personal record was set. */
export function recordRun(run: RunRecordInput, storage?: KeyValueStorage): RecordUpdate {
  const update = applyRun(loadRecords(storage), run);
  saveRecords(update.records, storage);
  return update;
}
