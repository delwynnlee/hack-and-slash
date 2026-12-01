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
