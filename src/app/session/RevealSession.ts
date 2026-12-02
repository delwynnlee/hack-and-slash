import type { Settings } from '../contracts';
import { createProfileService } from '../profile/ProfileService';
import { CourtyardSession } from './CourtyardSession';

/** Device Tests uses the regular pickup, inventory and telemetry paths with a disposable profile. */
export class RevealSession extends CourtyardSession {
  readonly memoryProfile;
  readonly loadReport;

  constructor(rarity: 'legendary' | 'mythic', settings: Settings) {
    const profile = createProfileService({ mode: 'debug', debugHeroLevel: 20 });
    const loadReport = profile.load();
    super({ profile, settings, revealDemo: rarity, debugDrops: true, namedEnabled: true });
    this.memoryProfile = profile;
    this.loadReport = loadReport;
  }
}
