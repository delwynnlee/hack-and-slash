/**
 * The Ashen Vigil (SPEC §6.12, §4.1, §5.2; MASTER §5.1): the cross-stream identifiers, texts and presentation timings.
 * OWNER: stream B (M2_PLAN §4.5; SPEC §2.2 lists `content/dungeons/ossuary/boss.ts` as B's). Pure data.
 *
 * Inc 3 W0 delta (lead): only what several streams read before B's boss lands — the ids (bestiary / journal / named-item
 * boss sources / drop key), the display texts (E's BossBar and results, B's banner), the phase structure, the
 * presentation timings D animates from FxEvent 'boss', and the rig look D draws. B adds the boss `EnemyDef`
 * (`VIGIL_DEF_ID`, registered in content/enemies.ts ENEMIES with behaviour 'boss_vigil', rank 'boss'), the SPEC §6.12
 * attack table, the choir and lane cadence and the stats (life 10 × knight × area factor, poise × 3, armour × 1.5, guard
 * half-angle 60° / 50 %) here or beside it; `tests/boss-data.test.ts` (B) recomputes the on-curve percentages from them.
 *
 * Strings are ASCII (FONT_LABEL; tests/content-names.test.ts).
 */
import type { EquipmentVisuals } from '../../../sim/types';

/** `EnemyDef.id` of the Vigil (B registers the def in ENEMIES; the bestiary / AccountDoc.journal.bestiary key). */
export const VIGIL_DEF_ID = 'ashen_vigil';
/**
 * Boss id of the Vigil: `NamedItemDef.sources[].bossId` ('vigil', content/items/named.ts — The Last Bastion × 4), the
 * AccountDoc.journal.bosses key and the last part of its drop key 'o:<run>:d<d>:f3:vigil' (sim/dungeon/keys.ts).
 */
export const VIGIL_BOSS_ID = 'vigil';

/** BossBar / target frame name (SPEC §6.12; the lab's wave 10 was renamed "The Last Watch" so the boss owns it). */
export const VIGIL_NAME = 'The Ashen Vigil';
/** Phases (BossHudState.phases) and the life fraction where phase 2 begins (the bar's marker). */
export const VIGIL_PHASES = 2;
export const VIGIL_PHASE2_AT = 0.5;

/** Banner when the arena seals (announce style 'boss'). */
export const VIGIL_ENTER_TEXT = 'The Ashen Vigil';
/** Banner of the 50 % transition (announce style 'boss', SPEC §6.12). */
export const VIGIL_REKINDLE_TEXT = 'The Vigil rekindles';
/** Results title of a Vigil victory (SPEC §6.12 "Rewards"; ExpeditionResultView.end 'victory'). */
export const VIGIL_BROKEN_TEXT = 'The Ashen Vigil is broken';

/** The 50 % transition: an invulnerable kneel of this long, `VIGIL_BELL_TOLLS` `boss_bell` tolls, the braziers igniting one by one. */
export const VIGIL_TRANSITION_SEC = 1.5;
export const VIGIL_BELL_TOLLS = 3;
/** Rim braziers of the arena template (SPEC §6.12: 6), lit in phase 2 one by one, guttered out at the defeat. */
export const VIGIL_BRAZIERS = 6;
/** The defeat presentation (SPEC §6.12, cut item 4): 2.0 s; the braziers gutter out this far apart; then the loot burst. */
export const VIGIL_DEFEAT_SEC = 2.0;
export const VIGIL_GUTTER_STEP_SEC = 0.25;
/** Decorative brazier light dims by this fraction during any telegraph (SPEC §6.12 readability; STATUS issue 9). */
export const VIGIL_TELEGRAPH_DIM = 0.3;

/** Rig and size (SPEC §6.12 "Body"): the Grave Knight rig at visScale 1.6 (≈ 3 u tall, ≤ 40 % of screen height). */
export const VIGIL_RIG = 'grave_knight' as const;
export const VIGIL_VIS_SCALE = 1.6;
/**
 * The boss look D draws (VisualState.equipment part ids; SPEC §6.12: great-helm crest, banner cape, ember-lit blade).
 * B's factory sets `vis.equipment = { ...VIGIL_EQUIPMENT }` and `vis.scale = VIGIL_VIS_SCALE` on the Vigil; D maps the
 * ids to rig parts (an unknown id falls back to the Grave Knight's own part).
 */
export const VIGIL_EQUIPMENT: Readonly<EquipmentVisuals> = { helm: 'vigil_crest', chest: 'vigil_cape', weapon: 'vigil_ember_blade' };

/** Base XP of the Vigil (SPEC §5.2: 150, × the area XP factor when granted; choir adds give none). */
export const VIGIL_XP = 150;

// ───────────────────────────── Inc 3 (B): the fight (SPEC §6.12; numbers [est], tuned by boss.sim) ─────────────────────────────
//
// Everything below is the single source of the Vigil's fight: B's EnemyDef (content/enemies.ts `ashen_vigil`), its
// behaviour (sim/enemies/behaviours/bossVigil.ts), the director's script (sim/dungeon/vigil.ts) and
// tests/boss-data.test.ts read it here. Damage is ABSOLUTE at area 1 (SPEC §6.12 r2): createEnemy's area scaling (`damage`
// more × (1 + 0.18 (a − 1)), SPEC §5.5) multiplies it; no elite multiplier is applied on top. Seconds at speed 1.0,
// distances in world units (tiles), angles in radians.

const deg = (d: number): number => (d * Math.PI) / 180;

/**
 * Base stats (SPEC §6.12 "Stats"): poise × 3 the Grave Knight's (270), armour × 1.5 (45). LIFE is the SPEC's tuned knob
 * ("[est, tuned by the curve harness to TTK 80 ± 20 s for the skilled bot at on-curve gear]"): its first estimate, 10 × the
 * knight's 120 = 1 200, fell in ≈ 30–35 s with C's on-curve hero (boss.sim; C's stand-in measured 21–25 s), so it is
 * 3 400 (≈ 28 × the knight): boss.sim's skilled bot P50 77 s at Descent I, 75 s at Descent V (16 seeds each).
 * × the area life factor (SPEC §5.5) at spawn: 5 440 at area 5, 11 050 at area 16.
 */
export const VIGIL_STATS = {
  maxLife: 3400,
  armor: 45,
  maxPoise: 270,
  /**
   * The Grave Knight's pace; phase 2 adds `phase2SpeedMore` (SPEC §6.12 "speed + 15 %": MOVE speed — the wind-ups of the
   * attack table are the readability contract and stay exact).
   */
  moveSpeed: 1.9,
  phase2SpeedMore: 0.15,
  /** Body (≈ 1.6 × the knight's 0.55 at visScale 1.6). */
  radius: 0.85,
  mass: 8,
  /** Frontal guard (SPEC §6.12 [M2 decision]: half-angle 60°, reduction 50 %; the knight's 80 % would make it a wall). */
  guardHalfAngle: deg(60),
  guardReduction: 0.5,
  /** Turn rate (rad/s): a little slower than the knight's 2.2, so flanking it pays. */
  turnRate: 2.0,
  /** Distance the Vigil holds while closing in. */
  holdRange: 1.8,
  /** Max facing error at which an attack may start (flanking denies attacks, as with the knight). */
  attackArc: deg(30),
  /** A broken poise keeps it staggered this long: the "BROKEN" punish window of the boss bar (SPEC §6.12). */
  staggerSec: 2.0,
  /** The guard stays down this long after a stagger begins. */
  guardDropAfterStagger: 2.5,
} as const;

export type VigilAttackId = 'bash' | 'cleave' | 'chain' | 'sweep' | 'brand';

/** Shapes of the table (SPEC §6.12): a cone at the Vigil, a line ahead of it, or circles on the ground. */
export type VigilShape =
  | { kind: 'cone'; radius: number; halfAngle: number }
  | { kind: 'line'; length: number; width: number }
  | { kind: 'circles'; radius: number; count: number };

export interface VigilAttackDef {
  id: VigilAttackId;
  name: string;
  phases: readonly (1 | 2)[];
  klass: 'light' | 'heavy';
  /** Wind-up = telegraph seconds; a chain lists one per hit (each hit has its own telegraph). */
  windups: readonly number[];
  shape: VigilShape;
  /** Base damage per hit at area 1. */
  damage: number;
  type: 'physical' | 'fire';
  /** Strike / recovery seconds and the cooldown after the recovery. */
  strike: number;
  recovery: number;
  cooldown: number;
  /** Poise damage to the hero and knockback impulse. */
  stagger: number;
  knockback: number;
  /** A status the hit applies (Ember Brand's Burn: 3 s at 6 / s at area 1, × the area damage factor). */
  burn?: { duration: number; perSecond: number };
  /** Ember Brand: the circles land where the hero stood this many seconds before the cast started (SPEC §6.12). */
  lags?: readonly number[];
}

/** The SPEC §6.12 attack table (absolute area-1 damage). */
export const VIGIL_ATTACKS: Readonly<Record<VigilAttackId, VigilAttackDef>> = {
  bash: {
    id: 'bash', name: 'Shield Bash', phases: [1, 2], klass: 'light', windups: [0.5],
    shape: { kind: 'cone', radius: 2.0, halfAngle: deg(45) }, damage: 18, type: 'physical',
    strike: 0.2, recovery: 0.5, cooldown: 2.6, stagger: 20, knockback: 6,
  },
  cleave: {
    id: 'cleave', name: 'Overhead Cleave', phases: [1], klass: 'heavy', windups: [1.0],
    shape: { kind: 'line', length: 3.2, width: 1.2 }, damage: 72, type: 'physical',
    strike: 0.25, recovery: 1.0, cooldown: 4.5, stagger: 45, knockback: 5,
  },
  chain: {
    id: 'chain', name: 'Cleave chain', phases: [2], klass: 'heavy', windups: [1.0, 0.8],
    shape: { kind: 'line', length: 3.2, width: 1.2 }, damage: 44, type: 'physical',
    strike: 0.25, recovery: 1.0, cooldown: 5, stagger: 35, knockback: 4,
  },
  sweep: {
    id: 'sweep', name: 'Vigil Sweep', phases: [1, 2], klass: 'heavy', windups: [0.9],
    shape: { kind: 'cone', radius: 2.6, halfAngle: deg(110) }, damage: 52, type: 'physical',
    strike: 0.25, recovery: 0.9, cooldown: 6, stagger: 40, knockback: 6,
  },
  brand: {
    id: 'brand', name: 'Ember Brand', phases: [2], klass: 'heavy', windups: [1.1],
    shape: { kind: 'circles', radius: 1.4, count: 3 }, damage: 32, type: 'fire',
    strike: 0.2, recovery: 0.6, cooldown: 8, stagger: 20, knockback: 0,
    burn: { duration: 3, perSecond: 6 }, lags: [0, 0.4, 0.8],
  },
};

/** Ember lanes (SPEC §6.12, phase 2): ground damage between two opposite braziers, not the Burn status. */
export const VIGIL_LANE = {
  /** A lane every this many seconds in phase 2 (the first one this long after phase 2 begins). */
  everySec: 8,
  /** Its line telegraph; the field is inert until it ends. */
  telegraphSec: 1.2,
  width: 1.4,
  burnSec: 3,
  /** Fire `dot` damage per second at area 1 (× the area damage factor), in ticks of `tickSec`; no armour, no crit. */
  perSecond: 8,
  tickSec: 0.5,
} as const;

/** The choir (SPEC §6.12): husks rising from the `Q` alcoves; normal husks at the Vigil's area; no loot, no XP. */
export const VIGIL_CHOIR = {
  /** Phase 1: `count` husks every `everySec` seconds, at most `maxAlive` alive (the first choir `everySec` after the start). */
  phase1: { count: 3, everySec: 12, maxAlive: 6 },
  phase2: { count: 2, everySec: 10, maxAlive: 4 },
  /** Each alcove glows (a Telegraph at the alcove) this long before its husk rises. */
  glowSec: 1.0,
  defId: 'husk',
} as const;

/**
 * The view-box rule (SPEC §6.12 readability): no heavy starts while the Vigil is outside ±`halfW` × ±`halfH` u around
 * the hero, measured along the SCREEN axes of the 2:1 isometric view (h = (dx − dy) / √2, v = (dx + dy) / √2; the phone
 * view is wider than this box on both axes, so a heavy always starts on screen).
 */
export const VIGIL_VIEW_BOX = { halfW: 9, halfH: 4.5 } as const;

/** Seconds from the arena seal to the Vigil's first move (the 'enter' banner reads first). */
export const VIGIL_WAKE_SEC = 1.0;
