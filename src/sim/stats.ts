// STUB — implemented by the combat-core workstream. Keep these exported signatures.
import type { StatBreakdown, StatId, StatModifier, StatSheet } from './types';
export class Stats implements StatSheet {
  constructor(_base: Partial<Record<StatId, number>> = {}) { throw new Error('TODO stats'); }
  get(_s: StatId): number { throw new Error('TODO'); }
  setBase(_s: StatId, _v: number): void { throw new Error('TODO'); }
  getBase(_s: StatId): number { throw new Error('TODO'); }
  addModifier(_m: StatModifier): void { throw new Error('TODO'); }
  removeBySource(_src: string): void { throw new Error('TODO'); }
  breakdown(_s: StatId): StatBreakdown { throw new Error('TODO'); }
}
