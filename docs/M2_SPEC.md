# Milestone 2 — First Treasure Hunt: Specification

**Status:** authoritative for M2 (revision r1, 2026-11-28). Like `docs/M1_COMBAT_SPEC.md` for M1, this file
says *what* M2 builds and every number needed to build it. `docs/M2_PLAN.md` says *in what order* and *who owns
which files*.

**Core question:** does loot make you want one more run? (ROADMAP.md M2.)

**How to read**
- Sources are cited as ITEM_DESIGN §n, GAME_BALANCE §n, MASTER §n, ART §n, ROADMAP C*n* (M2 acceptance criterion *n*).
- **[M2 decision]** marks a rule this spec decides because the design docs are missing it or contradict each
  other. Each one has a one-line reason. W0 writes every [M2 decision] back into the owning doc (§15), so the
  "docs match code" quality gate holds.
- **[est]** marks an estimate that a harness or a device measurement replaces. Nothing marked [est] may be
  presented as measured.
- Where this spec and an older design doc disagree, this spec wins for M2 until W0 has updated the doc.

**Base and grafts.** The architecture-first plan is the base (state separation, keyed loot streams, crash-safe
saves, single-source tooltips, hook contract). Grafted from the loot-first plan: fixed Descent area bands, the
`EquipSlot` name, a combat-hash-unchanged-by-loot test, pool gates, a `hc.dev.` save namespace, the chamber model
(one World per room). Grafted from the player-experience-first plan: the courtyard first increment, played-time
anchors, the bag as an input control, screen-space label hit-testing, combat label rules, gather-on-clear,
haptics inside the tap, report v3 UX metrics, the floor beat sheet and the Vigil readability rules.

---

## 0. Verified repository facts (base for every decision)

Checked at HEAD **7e622b8** ("Art: 46 tier-I base item icons for Milestone 2 (OpenRouter, logged)"). Every
M2 planner worked from an older HEAD; these facts override what they assumed.

| Fact | Where | Consequence |
|---|---|---|
| ASSET_MANIFEST.json `budget`: proposed 10, **approved 10** (2026-11-28, "Yea approve the budget"), **spentUSD 0.669377**, 60 `generationLog` entries | ASSET_MANIFEST.json | STATUS.md ("not yet approved", "No OpenRouter asset has been generated", "$0.00") and the M2 brief are stale. W0 corrects STATUS.md (§15). |
| 46 tier-I base icons, 128×128 RGBA PNG, 1.4 MB, plus `_contact.png`; asset `icons.items.base`, status **generated-not-integrated**; known issues: #14 Hunting Bow faint, #11/#17 silhouettes close, #24 flame recoloured, no tier II/III | `art/icons/items/base/` | They sit in `art/`, outside the Vite build and the service-worker precache. They ship only through the icon seam, only after the owner's yes (§11.1, Q1). |
| CI deploy runs only `npm ci` + `npm run build` | `.github/workflows/pages.yml` | Failing tests can reach the owner's phone. W0 adds `npm test` (§12.4). |
| Playwright is not a dependency; `scripts/smoke/server.mjs` loads it globally | scripts/smoke | A CI smoke job must install a pinned Playwright itself (§12.4). |
| `STAT_IDS` has 48 ids, none of ITEM_DESIGN §4.3; `treasureFind` has no consumer | src/sim/types.ts | W0 appends the 24 ids (§2.3). |
| `DirectorState.mode` is the literal `'lab'`; `MapData.theme` is the literal `'ashen_crypt'`; `PlayerState.powerTier` is required | src/sim/types.ts | Widened additively (§2.3). |
| `persist/save.ts` exports `SlotId = 'a' \| 'b'` | src/persist/save.ts | The equipment slot type is **`EquipSlot`**, never `SlotId`. |
| `SaveStore.save()` re-reads, decodes and checksums both slots on every call; a slot written by a newer version makes the store read-only | src/persist/save.ts | Write-path cache (§8.8); Settings stay at version 1 (§8.3). |
| A touch that starts in the left 45 % of the screen (`JOY_ZONE_FRACTION`) becomes the joystick; a second one there is `'ignored'`. Only touches outside the zone become `'select'` | src/input/touch/TouchController.ts:221-227 | Label taps cannot work in that zone; walk-over and gather are the primary pickup (§4.10). |
| The iOS haptic driver works reliably only inside a touch-down gesture | src/audio/haptics/drivers.ts | The reveal's heavy haptic fires from the tap (§7.7). |
| `FONT_LABEL` (BitmapText) is ASCII only: `a–z A–Z 0–9 .,:;!?+-%/()'"&` | src/render/fx/fonts.ts | Every displayed content name passes a charset test (§3.10). |
| `registerProc` keeps its ICD `readyAt` in a closure on `world.time` | src/sim/procs.ts | Item powers keep cooldowns in a hero-level `PowerClock` carried across worlds (§3.8). |
| `MapView` derives walls, `floorBakeKey` and decal seeds from the live `map.solid` | src/render/map/MapView.ts, bakeKey.ts | Doors toggle `solid`; rendering reads a static `wallMask` (§6.10). |
| `route.ts` caches BFS fields per `MapData` forever | src/sim/enemies/route.ts | `invalidateRoutes(map)` on door changes (§6.10). |
| `tests/arena.test.ts` `vi.mock`s the `sim/player` barrel | tests/arena.test.ts | New hero code lives in `src/sim/hero/**` and is never exported from the barrel. |
| `Game.ts` is 767 lines and owns the lab lifecycle, soak and telemetry | src/app/Game.ts | W0 extracts a session interface before streams start (§2.5). |
| Telemetry has no bake timing; the only device clue is a 110 ms first-frame hitch | src/app/telemetry, PLAYTEST_LOG.md | Report v3 measures bake ms, swap ms and texture MB from Inc 1 (§9). |
| Owner device sessions so far: 4 Hollow sessions of 50–95 s, waves 1–5, no feel scores | PLAYTEST_LOG.md, STATUS.md | Evidence is captured automatically; a 2-minute session must yield a drop and an equip (§1.3, §7.11). |
| M1 is **In progress**: quality gate 3 and criteria 8–10 still need device sessions | STATUS.md, ROADMAP.md | M1 closure tasks ride along with every M2 owner playtest (M2_PLAN §1.6). |
| Lab wave 10 is titled "The Ashen Vigil" with an elite "Vigil Captain"; results text "The Ashen Vigil is broken" | src/sim/arena/waves.ts, director.ts:223, ui/screens/ResultsScreen.ts:98 | Renamed in W0 before the lab golden hashes are captured (§6.12). |
| Enemy XP in code: husk 4, knight 14, cultist 9, gorehound 11, caller 12, `ELITE_XP_MULT` 3 | src/content/enemies.ts, enemies/elites.ts | Replaced by GAME_BALANCE §7 values in W0 (§5.2). The lab never reads XP. |

---

## 1. Experience targets

### 1.1 Modes on the title screen

| Card | Selector | Arrives | What it is |
|---|---|---|---|
| **Descend into the Ossuary** (primary from Inc 2) | `.hc-title__descend` | Inc 2 | Opens the Chapel (§7.2). A "Continue · Descent I · Floor 2 · Chamber 6" line resumes in one tap |
| **Courtyard Spoils** | `.hc-title__spoils` | Inc 1 | A 3–4 minute loot run in the M1 courtyard (§6.11). Same hero, same bag |
| **Enter the Laboratory** | `.hc-title__enter`, `.hc-tier[data-tier]` (unchanged) | M1 | The M1 combat lab, untouched (golden-hash test §12.2) |

A card whose feature flag is `preview` (§2.6) is shown only on devices that enabled it in Settings → Device
tests → Preview features.

### 1.2 Session shapes (MASTER §9)

| Session | Shape | Guarantees |
|---|---|---|
| 2 min | Courtyard Spoils packs 1–3, or one Ossuary chamber or two | ≥ 1 item drop and an equippable upgrade (§1.3). Everything saved at every clear |
| 5 min | One Ossuary floor | Autosave after every room; resume to the same chamber within 2 s; ≥ 1 elite and ≥ 1 chest (meaningful drop rolls); ≥ 1 decision candidate (C7) |
| 20 min | One full expedition: 3 floors + The Ashen Vigil (from Inc 3) | A boss, a Forge decision, a likely Rare upgrade |
| 60 min | About three expeditions | A Legendary-category window (first Legendary P50 ≈ 54 min, C2) |

### 1.3 The 2-minute guarantee: the opening urn [M2 decision]

*Reason: the owner's device sessions are 1–2 minutes; every M2 build must give him a drop and an equip in that time.*
- The first combat encounter cleared in every expedition and every Courtyard Spoils run breaks an **opening urn**
  in that room: 1 item roll (§4.1).
- For a hero's first 5 runs (expeditions + courtyard runs, counted in `HeroDoc.progress.runs`) the urn's item is
  a Magic for a slot that is empty or holds a Common, so its compare shows ▲ (an upgrade). After that it is an
  ordinary roll with no floor.
- First pack clear is ≈ 40 s into a run [est], so the urn plus walk-over/gather plus the bag button gives
  drop → equip in < 2 min.

### 1.4 The 5-minute floor (beat sheet; generator quotas in §6.2 enforce it)

Target floor time at on-curve gear: **P50 5:30, P90 8:00** [est]; dungeon bot × 1.3, replaced by report v3 floor times.

| t | Beat | Lever (MASTER §2) |
|---|---|---|
| 0:00 | Fade in at the entry chamber (≤ 1.5 s incl. bake). Braziers ignite one by one; a whisper line names the floor | Dread |
| 0:05–0:45 | Combat chamber 1: doors drop (0.4 s, `door_seal`), husks rise 0.6 s later ≥ 4 u from the hero and the door. On clear: doors lift, loot gathers in a cascade, the opening urn breaks | Mastery, then relief |
| 0:45–2:30 | 2–3 combat chambers, 1 transit. Door markers show what lies beyond | Anticipation, routing |
| ≈ 2:00 | Treasure branch, always off the main path: detour or not? | Decision |
| any | Trapdoor tell: an ash drift, ember motes every 2 s, a hollow footstep within 1.2 u. A slam opens it | Discovery |
| ≈ 3:15 | Elite chamber: the floor's guaranteed meaningful drop roll | Triumph |
| ≈ 5:00 | Stairs: floor summary (items by rarity, XP, best find) and two thumb-zone buttons **Descend** / **Rest at the Chapel**. Rare+ left behind on the floor triggers "Leave it?" first | Respect for time |

**Per-floor guarantees** (generator tests, §6.6): ≥ 1 elite chamber, ≥ 1 chest, exactly 1 secret, ≥ 6 combat
chambers, an autosave at every room clear and transition, 40–60 kills [est].

---

## 2. Architecture and contracts

### 2.1 Three kinds of state

| State | Lives in | Lifetime | Serialised |
|---|---|---|---|
| **World** | `src/sim` World + per-world WeakMap side tables | One chamber (chamber presentation) or one floor (floor presentation) | No: rebuilt from a checkpoint |
| **Run checkpoint** (`RunDoc`) | `src/meta` + `src/persist/run.ts` | One expedition | Yes, at safe points (§8.4) |
| **Profile** (`HeroDoc`, `AccountDoc`, `StashDoc`) | `src/meta` + `src/persist` | Forever | Yes |

Rules:
- **The sim never imports the profile or `src/meta`.** Items enter the sim only through `HeroSpec` (§5.1) and
  leave it only through `LootSink` (§4.2). Render and UI read the sim through read-only accessors
  (`lootView(w)`, `interactables(w)`, `dungeonHud(w)` = `w.director.dungeon`).
- **`src/meta` is a new pure layer.** It may import `src/core`, `src/sim/items/**`, `src/sim/loot/types.ts`,
  `src/sim/hero/types.ts`, `src/sim/dungeon/types.ts` and `src/content/**`. It never imports `sim/world`,
  render, ui, input, audio, app or persist.
- `src/persist/**` may import `src/meta/types.ts` and `src/sim/items/types.ts` (types only).
- `src/ui/**` never imports `src/render/**`. Icons reach the UI through an `ItemIconProvider` injected by the app (§11.1).
- `tests/arch-boundaries.test.ts` (W0) parses every import in `src/**` and enforces these rules plus the M1 rules
  (sim imports only core and sim; content imports only sim types; the three allowed cross imports in ARCHITECTURE.md).

### 2.2 New modules (owner stream in brackets; streams in M2_PLAN §1.2)

| Path | Purpose |
|---|---|
| `src/sim/items/types.ts` [W0 → A] | Item contract (§3.1) |
| `src/sim/items/{roll,affixes,eligibility,stats,describe,estimate,equip,interesting}.ts` [A] | Rolling, `itemStatLines`, `itemModifiers`, tooltip data model, Strike/Toughness, equip rules |
| `src/sim/items/powers/{index,kit,clock}.ts`, `powers/<id>.ts` × 15 [A; A1/A2/A3 in Inc 3] | Named-item powers (§3.8) |
| `src/sim/items/verses/{index,cinders,anvil,vein,unbroken}.ts` [A] | Verse powers (Inc 4) |
| `src/sim/loot/types.ts` [W0 → A] | Loot contract (§4.2) |
| `src/sim/loot/{cascade,drops,sources,ground,pickup,ledger,pity,anchors,runtime}.ts` [A] | Drop pipeline |
| `src/sim/hitHooks.ts`, `src/sim/fields.ts`, `src/sim/stealth.ts` [W0 stub in Inc 3 → A] | Hit/cost/parameter hooks, ground damage fields, "unseen" (§3.8) |
| `src/sim/dungeon/types.ts` [W0 → B] | Dungeon contract (§6) |
| `src/sim/dungeon/{template,generate,validate,stamp,layout,director,doors,interact,encounters,secret,boss,courtyard}.ts` [B] | Generator, room director, interactables, boss script |
| `src/sim/spawn.ts` [B] | `arrivalPoint` / `freeSpotNear` / `crowdSpotNear` moved out of `arena/director.ts` (lab behaviour unchanged) |
| `src/sim/hero/types.ts` [W0 → C] | Hero contract (§5.1) |
| `src/sim/hero/{create,derive,loadout,xp,growth}.ts` [C] | Hero built from a `HeroSpec`; never exported via `sim/player.ts` |
| `src/content/items/{bases,affixes,named,glyphs,verses,pools,names,rules}.ts` [A] | Item data |
| `src/content/items/iconManifest.ts` [D] | Icon key → PNG path (only when Q1 = yes) |
| `src/content/loot/{sources,rules}.ts` [A] | Source table, anchor knobs, useful families |
| `src/content/classes/revenant.ts` [C] | Level growth, hero base sheet |
| `src/content/dungeons/courtyard.ts`, `src/content/dungeons/ossuary/{rooms/*.ts,recipe,encounters,descents,boss}.ts` [B] | Templates, floor recipe, packs, the Vigil |
| `src/meta/{types,profile,inventory,forge,stash,journal,wallet,reconcile,expedition}.ts` [W0 types → C] | Pure profile operations |
| `src/persist/{hero,account,stash,run,itemMigrations,quota}.ts` [C] | New SaveStores, item migrations, quota guard |
| `src/app/session/types.ts` [W0], `session/{LabSession,SoakSession}.ts` [W0 extract → F], `session/{CourtyardSession,ExpeditionSession}.ts` [F] | Session lifecycle (§2.5) |
| `src/app/features.ts` [W0 → F] | Feature flags (§2.6) |
| `src/app/profile/{ProfileService,lootSink,savePoints}.ts` [C] | Loads, reconciles and saves the profile; implements `LootSink` |
| `src/render/loot/LootLayer.ts`, `src/render/dungeon/{InteractableLayer,rockPlan,ossuaryArt}.ts`, `src/render/icons/{ProceduralIcons,ManifestIcons,painters}.ts`, `src/render/probe/bakeProbe.ts`, `src/render/map/sparseBake.ts` [D] | Rendering |
| `src/ui/items/{tooltip,compare,grid,layout}.ts`, `src/ui/screens/{ChapelScreen,InventoryScreen,ForgeScreen,StashScreen,JournalScreen,FloorMapScreen}.ts`, `src/ui/hud/{RoomLabel,XpBar,LootToasts,BossBar,LevelBanner}.ts`, `src/ui/results/prompt.ts` [E] | UI |

### 2.3 Additive changes to `src/sim/types.ts` (W0; Inc 1 unless marked)

```ts
// STAT_IDS: append, never reorder (ITEM_DESIGN §4.3). Consumers arrive in Inc 2 (§3.6).
'addedFire','addedCold','addedLightning','addedVoid','addedPoison','addedBlood',
'damageVsElites','projectileSpeed','bleedChance','burnChance','poisonChance','chillChance','shockChance',
'statusDuration','thorns','resourceCostReduction','potionCharges','xpGain','summonDamage','summonLife',
'trapDamage','spellDamage','guardPierce','knockbackTaken',
// stats.ts in the same W0 change: POOL_STATS += damageVsElites, the 5 status chances, statusDuration, xpGain,
// summonDamage, summonLife, spellDamage, trapDamage, guardPierce, resourceCostReduction, projectileSpeed.
// Scalars: added* (flat), thorns, potionCharges (integer floor), knockbackTaken (default 1, ≥ 0).
// clampFinal: chances 0..1, resourceCostReduction 0..0.8, potionCharges 0..3.

export type Rarity = 'common' | 'magic' | 'rare' | 'legendary' | 'set' | 'mythic';
export type EntityRank = 'normal' | 'elite' | 'boss';
export type MapTheme = 'ashen_crypt' | 'ossuary';
export type AreaId = 'courtyard' | 'ossuary';
export type RoomRole = 'entry' | 'combat' | 'elite' | 'treasure' | 'transit' | 'font' | 'exit' | 'secret'
  | 'antechamber' | 'boss' | 'courtyard';
export type InteractKind = 'door' | 'chest' | 'urn' | 'trapdoor' | 'ladder' | 'stairs' | 'font' | 'tablet' | 'gate';

interface Entity      { /* … */ rank?: EntityRank }          // absent = normal; set by applyElite and the boss
interface PlayerState { /* … */ heroId?: string; xp?: number; xpToNext?: number }  // absent in the lab
interface MapData     { /* … */ theme: MapTheme; wallMask?: Uint8Array }  // static walls for rendering; absent = solid
export type PropKind = /* existing 9 */ | 'bonepile' | 'coffins' | 'niche' | 'altar';   // static décor only

export type DungeonExit =
  | { kind: 'door'; doorId: number; to: number } | { kind: 'stairs' } | { kind: 'trapdoor'; to: number }
  | { kind: 'ladder'; to: number } | { kind: 'runEnd'; result: 'cleared' | 'victory' };
export interface DungeonHudState {
  areaId: AreaId; descent: number;         // 0 in the courtyard
  floor: number; floors: number;           // courtyard: 1 / 1
  roomId: number; roomRole: RoomRole; roomsCleared: number; roomsTotal: number;
  sealed: boolean; remaining: number;      // foes left in the active encounter (incl. queued arrivals)
  areaLevel: number;
  checkpointSeq: number;                   // the shell saves when it increments (a safe point, §8.4)
  exit: DungeonExit | null;                // set by the director; the shell owns the transition
  boss?: { entityId: EntityId; name: string; phase: number; phases: number };   // Inc 3
}
interface DirectorState { mode: 'lab' | 'dungeon'; /* phases unchanged */ dungeon?: DungeonHudState }
// Phase vocabulary is kept so every exhaustive switch still compiles: 'fighting' = an encounter is active,
// 'intermission' = exploring, 'victory' = expedition/run won, 'defeat' = the hero fell (courtyard: run over).

interface InputIntent { /* … */ pickupId: number | null; pickupNearest: boolean }   // emptyIntent: null / false

// FxEvent +=
| { type: 'loot'; phase: 'drop' | 'land' | 'pickup' | 'gather' | 'reveal' | 'bagFull'; gid: number; rarity: Rarity;
    veiled: boolean; pos: Vec2; method?: 'walk' | 'gather' | 'tap' }
| { type: 'interact'; kind: InteractKind; phase: 'seal' | 'open' | 'reveal' | 'use'; id: number; pos: Vec2 }
| { type: 'level'; entityId: EntityId; level: number }
| { type: 'boss'; event: 'enter' | 'phase' | 'defeated'; phase: number; entityId: EntityId }   // Inc 3
// 'announce'.style += 'room' | 'floor' | 'level' | 'loot' | 'boss' | 'secret'   (+ HOLD_SEC entries, §2.4)

// SfxId += (stub recipes in audio/synth/catalog.ts in the same W0 change; F replaces them)
'loot_drop_common' | 'loot_drop_magic' | 'loot_drop_rare' | 'loot_drop_legendary' | 'loot_drop_mythic'
| 'loot_pickup' | 'loot_gather' | 'loot_reveal' | 'currency_pickup' | 'ui_bag_full' | 'ui_equip'
| 'chest_open' | 'urn_break' | 'door_seal' | 'door_open' | 'trapdoor_reveal' | 'stairs_descend' | 'font_drink'
| 'level_up' | 'boss_bell' | 'boss_phase' | 'forge_salvage' | 'forge_enhance' | 'forge_socket' | 'forge_seal'

// GameEvents += (procs.ts PARTICIPANT entries in the same W0 change)
strikeResolved: { source: Entity; abilityId: string; tags: Tag[]; pos: Vec2; hits: number }  // once per swing, even 0 hits
potionDrunk:    { entity: Entity; healed: number }
xpGained:       { entity: Entity; amount: number }
levelUp:        { entity: Entity; level: number }
itemDropped:    { gid: number; uid: string; rarity: Rarity; pos: Vec2 }           // participant: null
itemPickedUp:   { entity: Entity; uid: string; rarity: Rarity; method: 'walk' | 'gather' | 'tap' }
roomEntered:    { entity: Entity; roomId: number }
roomCleared:    { roomId: number }                                                // participant: null
interacted:     { entity: Entity; kind: InteractKind; id: number }
bossPhase:      { boss: Entity; phase: number }                                    // Inc 3

// Inc 3 delta
export type EnemyBehaviour = /* existing */ | 'boss_vigil';
interface DamageSpec { /* … */ fromStatus?: StatusId }   // DoT-tick origin (Psalm of the Vein, Martyrdom)
```

Consumers updated in the same W0 change (compile-driven): `combatIntensity` (dungeon: 'intermission' =
exploring), `WaveCounter` hides in dungeon mode, `RunTelemetry.observe` switches on mode, `isRunOver` /
`RunEndTracker` / `runRecord` lab-only, `offscreen.arrowsWanted` (dungeon: current-room foes only), `inLastStand`
(reads `enemiesRemainingInWave`, which the room director sets to the encounter's remaining count),
`emptyIntent`, `input/intent.ts`, `autoplay.ts`, `FxDirector`, `routeFx`, `Haptics`. New lab-visible fields
(`rank`) are not part of `tests/helpers/simHash.ts`, so lab hashes do not move; the golden test proves it.

`src/core/rng.ts` gains `hash32(...parts: number[]): number` (W0), a uint32 mix used by every keyed stream.

### 2.4 Changes to presentation contracts (W0)

**`src/app/contracts.ts`**
```ts
interface Settings {            // version stays 1: additive keys, filled from defaults by sanitizeSettings (§8.3)
  /* M1 keys unchanged */
  lootLabels: 'standard' | 'large';     // 'standard' (12 pt) | 15 pt
  lootGather: boolean;                  // true: gather on room clear (§4.10)
  autoPickup: boolean;                  // true: walk-over pickup
  lootHideCommonBelow: number;          // 0 = off; 1..20 item level (ITEM_DESIGN §9)
  lootHideMagicBelow: number;           // 0 = off
  lastMode: 'lab' | 'courtyard' | 'ossuary';   // 'ossuary' (title highlight only)
}
interface ControlsView { /* … */ bag: { badge: number; rarity: Rarity | null; full: boolean } | null }  // null hides it (lab)

export interface ItemIconRequest { baseId: string; baseTier: 1 | 2 | 3; category: string; grain: string; rarity: Rarity; namedId?: string }
export interface ItemIconProvider {     // implemented in render/icons, injected into UiManager by the app
  readonly source: 'procedural' | 'manifest';
  icon(req: ItemIconRequest): HTMLCanvasElement | HTMLImageElement;   // 40 pt art box (120 px at DPR 3)
  glyph(id: string): HTMLCanvasElement | HTMLImageElement;
  warm(reqs: readonly ItemIconRequest[]): Promise<void>;              // paints in ≤ 4 ms slices while idle
}
```

**`src/input/types.ts`**: `ControlId += 'bag'`; `ControlLayout.bag: { x; y; r; hitR }` (same size as pause,
`PAUSE_MARGIN` beside it, mirrored with `leftHanded`); `TouchHost.hitLoot?(clientX: number, clientY: number):
{ gid: number; veiled: boolean } | null`.

**`src/ui/screens/Screen.ts`**: `ScreenId += 'chapel' | 'inventory' | 'forge' | 'stash' | 'journal' | 'floorMap'`.

**`src/ui/types.ts`**
```ts
interface UiCallbacks { /* M1 unchanged */
  onEnterCourtyard(): void; onEnterChapel(): void; onDescend(descent: number): void; onContinueExpedition(): void;
  onRest(): void; onOpenInventory(): void; onCloseInventory(): void; onAbandonExpedition(): void;
  inventory: InventoryActions; getProfileView(): ProfileView | null; onResultsPrompt(a: PromptAnswer): void;
  setPreviewFeature(id: FeatureId, on: boolean): void;
}
interface InventoryActions {     // every op returns { ok: boolean; reason?: string }; the UI re-reads ProfileView
  equip(uid: string, slot?: EquipSlot): OpResult; unequip(slot: EquipSlot): OpResult;
  salvage(uids: readonly string[]): OpResult; markJunk(uid: string, on: boolean): OpResult;
  favourite(uid: string, on: boolean): OpResult; sort(): OpResult; takeRecovered(uid: string): OpResult;
  enhance(uid: string): OpResult;                                                   // Inc 2
  socket(uid: string, glyph: GlyphId, index: number): OpResult; unsocket(uid: string, index: number): OpResult;
  seal(uid: string, verse: VerseId): OpResult;                                     // Inc 4
  toStash(uid: string, tab: number): OpResult; toBag(uid: string): OpResult;       // Inc 4
}
interface RunSummary { /* M1 fields */ kind?: 'lab' | 'courtyard' | 'expedition'; spoils?: SpoilsSummary }
interface PromptAnswer { runId: string; again: boolean | null; bestFindUid: string | null; excitement: 1 | 2 | 3 | 4 | 5 | null }
```
`ProfileView` (immutable snapshot built by C's `src/app/profile`): hero card (level, xp, xpToNext, Strike,
Toughness, life, armour), equipped, bag, recovered, wallet, glyphs, stash (Inc 4), journal summary (Inc 4),
`saveHealth`, plus a `compare(uid, slot?)` model and per-cell markers.

**`src/ui/hud/announceQueue.ts` HOLD_SEC**: room 1.2, floor 2.0, level 1.6, loot 2.0, boss 2.5, secret 1.6.

### 2.5 Session interface (W0 extracts the lab; `src/app/session/types.ts`)

```ts
export type SessionKind = 'lab' | 'soak' | 'courtyard' | 'expedition';
export type SessionEnd = 'victory' | 'defeat' | 'abandoned' | 'completed' | 'stopped' | 'rest';
export interface SessionHost {
  launchWorld(world: World, opts?: { keepClock: boolean; reason: string }): number;   // returns swap ms
  readonly ui: UiManager; readonly renderer: Renderer; readonly audio: AudioEngine; readonly telemetry: RunTelemetry;
  readonly features: FeatureView; readonly profile: ProfileService | null;            // null for lab and soak
  now(): number;
}
export interface GameSession {
  readonly kind: SessionKind;
  readonly world: World;
  start(host: SessionHost): void;
  /** After stepping and drainFx, once per rendered frame. Returns what the shell should do next. */
  afterFrame(now: number): 'continue' | 'results' | 'title';
  pause(reason: string): void;
  resume(): void;
  onHidden(): void;                 // safe-point save (pagehide / visibilitychange)
  end(status: SessionEnd): void;
  summary(): RunSummary;
}
```
- W0 moves the lab run and the soak out of `Game.ts` into `LabSession.ts` / `SoakSession.ts` with **no behaviour
  change** (all M1 smoke passes and the lab golden test stay green). `Game.ts` keeps the loop, input, pause,
  context loss and screens; it holds one `GameSession`.
- New modes are new files (`CourtyardSession.ts`, `ExpeditionSession.ts`), so F's integration of a mode never
  serialises on `Game.ts`.
- `launchWorld` is the existing `Game.launchWorld` plus the `nextSoakLoop` behaviour (keeps the frame clock,
  `hud.reset()`, `telemetry.attach(world, swapMs)`). Chamber transitions use it.

### 2.6 Feature flags and deploy safety (`src/app/features.ts`)

```ts
export type FeatureId = 'courtyard' | 'ossuary' | 'floorView' | 'vigil' | 'named' | 'forge' | 'stash' | 'glyphs' | 'journal' | 'manifestIcons';
export type FeatureState = 'off' | 'preview' | 'on';
export const FEATURES: Record<FeatureId, FeatureState>;       // one line per feature, lead-owned values
export interface FeatureView { enabled(id: FeatureId): boolean }   // 'on', or 'preview' and opted in on this device
```
- **Preview opt-in** lives in localStorage `hc.preview` (a JSON array of ids, not a SaveStore), toggled in
  Settings → Device tests → Preview features. It works inside the installed Home Screen app, where URL
  parameters from Safari never arrive.
- **Kill switch:** hiding a bad increment is a one-line commit setting its flag to `preview` (or `off`), not a
  revert. Hidden features keep their saves untouched; the profile loader never deletes data of a hidden feature.
- Each increment ships its new modes as `preview` first if the lead judges them risky; a mode becomes `on` once
  smoke and the lead's own device check (when available) pass.
- The service worker installs a new build and applies it at the **next launch** (ARCHITECTURE.md PWA).
  Every playtest instruction says: open the app once, close it from the app switcher, open it again, check the
  build id on the title screen.

### 2.7 RNG streams

| Stream | Seed | Used by | Persisted |
|---|---|---|---|
| `world.rng` | chamber/floor world: `hash32(runSeed, descent, floor, roomId, visit, ledger.attempt)` | combat, AI, proc chances, status chances | no |
| Floor generation | `hashString('oss:' + GEN_VERSION + ':' + runSeed + ':' + descent + ':' + floor)` | generator; `fork('enc:'+roomId)` for packs; `fork('retry:'+k)` | `runSeed` |
| Loot | `new Rng(hash32(ledger.seed, ledger.run, ledger.attempt, hashString(ref.key), rollIndex))` | every drop roll | ledger |
| Anchor draws | `new Rng(hash32(ledger.seed, 0xA7C4))` once at hero creation | `rareAnchorAtSec`, `legendaryAnchorAtSec` | ledger |
| Forge | `AccountDoc.forgeRng` (uint32 state) | salvage amounts | account |
| uid | `base36(hash32(key, 1)) + base36(hash32(key, 2))` of the drop key (64 bits, 13–14 chars) | item uids | in the item |

Consequences: loot never shifts the combat sequence; a resumed room re-drops nothing (killed spawns persist, §8.5);
a death re-attempt (`attempt + 1`) rolls fresh loot; the harness calls exactly the same `rollDrops`. New M2 code
draws `world.rng` only when its stat or power is non-zero, so the lab stays bit-identical (§12.2).

### 2.8 Step order (`src/sim/step.ts`, W0)

0 copy prev → 1 `updatePlayer` → 2 `updateAI` → 3 `updateActions` → 4 `updateProjectiles` → 5 `updatePhysics` →
6 `updateStatuses`, `updateVitals` → **6a `updateLoot(w, intent)`** (pickup, gather, magnet, landing) → 7
`updateDirector` (lab) → **7a `updateDungeon(w, dt)`** (room director, interactables, exits) → 8 time, cleanup,
spatial rebuild. Both new hooks are no-ops for worlds without their runtime (the lab).

---

## 3. Items

### 3.1 Item contract (`src/sim/items/types.ts`)

```ts
import type { ModifierKind, Rarity, StatId, AreaId } from '../types';
export type EquipSlot = 'weapon' | 'offhand' | 'helm' | 'chest' | 'gloves' | 'boots' | 'belt' | 'amulet' | 'ring1' | 'ring2';
export type BaseSlot = Exclude<EquipSlot, 'ring1' | 'ring2'> | 'ring';
export type BaseCategory = 'w1' | 'w2' | 'w2ranged' | 'w1caster' | 'w2caster' | 'shield' | 'focus'
  | 'helm' | 'chest' | 'gloves' | 'boots' | 'belt' | 'amulet' | 'ring';
export type SlotCode = 'W1' | 'W2' | 'Sh' | 'Fo' | 'He' | 'Ch' | 'Gl' | 'Bo' | 'Be' | 'Am' | 'Ri';
export type Grain = 'iron' | 'bone' | 'ashwood' | 'hide' | 'cloth' | 'relic';
export type ClassId = 'revenant' | 'arcanist' | 'nightstalker' | 'gravebinder';
export type ItemTag = 'build-enabling' | 'build-enhancing' | 'universal';
export type BaseTier = 1 | 2 | 3;
export type AffixTierN = 1 | 2 | 3 | 4 | 5;
export type GlyphId = 'vael' | 'morrah' | 'kindre' | 'haemra' | 'anvar';
export type VerseId = 'cinders' | 'anvil' | 'vein' | 'unbroken';
export type CurrencyId = 'ash' | 'embers' | 'tears';
export type DropSourceKind = 'kill' | 'elite' | 'chest' | 'urn' | 'secret' | 'boss' | 'start' | 'debug';
export type ValueUnit = 'flat' | 'pct' | 'perSec' | 'multi';   // display unit; toStatValue() converts once (pct ÷ 100)
export type LootPoolId = 'inc1' | 'inc2' | 'inc3' | 'inc4';

export interface WeaponFeel { reach: number; arcDeg: number; staggerMult: number; swing: 'sweep' | 'thrust' | 'overhead' | 'spin'; hitstopMs: number; moveMult: number }
export interface TieredLine { stat: StatId; kind: ModifierKind; values: readonly [number, number, number]; unit: ValueUnit }
export interface BaseDef {
  id: string;                         // frozen family slug ('greatsword'); one def per family, tiers inside
  doc: number;                        // ITEM_DESIGN §3 row 1–46 (doc-parity test only)
  names: readonly [string, string, string];
  slot: BaseSlot; category: BaseCategory; slotCode: SlotCode;
  weightClass: 'heavy' | 'medium' | 'light' | 'caster' | null;
  classLean: readonly ClassId[]; grain: Grain; reqLevel: readonly [number, number, number];
  weapon?: { hands: 1 | 2; factor: number; spread: number; attackSpeed: number; feel: WeaponFeel };
  armor?: number;                     // A1 at i = 1
  block?: { chance: number; reduction: number };
  implicit: readonly TieredLine[]; drawback: readonly TieredLine[];
  maxSockets: readonly [number, number, number];
  dropWeight: number;                 // within its slot, default 1
  pool: LootPoolId;                   // first increment whose drops may roll it
  visual: { icon: string; equip: string };   // icon key ('base-01'); EquipmentVisuals id (fallback = Hollow look)
}
export interface AffixTierDef { tier: AffixTierN; minIlvl: number; min: number; max: number }
export type AffixTarget = StatId | 'weaponFlat' | 'weaponPct' | 'armorFlatLocal' | 'armorPctLocal' | 'attackSpeedLocal' | 'allEleRes' | 'deepFlask';
export interface AffixFamilyDef {
  id: string; doc: number; name: string; kind: 'prefix' | 'suffix';
  target: AffixTarget; modKind: ModifierKind; unit: ValueUnit; step: number;
  slots: readonly SlotCode[]; slotMult?: Partial<Record<SlotCode, number>>; slotWeight?: Partial<Record<SlotCode, number>>;
  classOnly?: ClassId; weight: number; group: 'ADDED' | 'STATUS' | 'SUSTAIN' | 'TF' | 'MOBILITY' | 'CLASS' | null;
  tiers: readonly AffixTierDef[]; pool: LootPoolId;
}
export interface AffixRoll { family: string; tier: AffixTierN; value: number; reforged?: true }
export interface PowerSpec {
  text: string;                                   // "reduced by {reduction}%" — the tooltip fills value [range]
  rolls: Record<string, { range: readonly [number, number]; step: number }>;   // [worst, best]
  cooldowns: Record<string, number | { roll: string }>;   // several per power (Reliquary Helm, Last Bastion)
  maxDepth: number;                               // default 1
}
export interface NamedItemDef {
  id: string; name: string; rarity: 'legendary' | 'mythic'; tag: ItemTag;
  baseId: string; designBaseTier: BaseTier;       // M2 rolls on base tier I (§3.7)
  powerId: string; power: PowerSpec;
  fixedAffixes: readonly { family: string; tier: AffixTierN }[]; randomAffixes: number; sockets: number;
  lore: string; minArea: number;                  // M2 gate (§3.7)
  sources: readonly ({ kind: 'world'; weight: number } | { kind: 'boss'; bossId: string; weight: number })[];
  anchorEligible: boolean; pool: LootPoolId;
}
export interface ItemInstance {                   // persisted as is (§8.2)
  uid: string; defVersion: number;                // ITEM_DATA_VERSION at roll time
  baseId: string; baseTier: BaseTier; namedId?: string; rarity: Rarity;
  itemLevel: number; requiredLevel: number;
  affixes: AffixRoll[];                           // implicits are NOT stored: derived from BaseDef × baseTier
  powerRolls?: Record<string, number>;
  sockets: { max: number; glyphs: (GlyphId | null)[]; bored: boolean };
  verse?: { id: VerseId; sealed: true };
  enhance: number;                                // 0..10
  marks: { left: number; max: number };           // stored for M3 Temper/Reforge
  condition: 'sound';                             // 'ruined' and `lost` reserved for M3 (Restore)
  veiled: boolean;
  acquired: { at: number; playSec: number; source: DropSourceKind; areaId: AreaId; areaLevel: number; heroLevel: number; descent?: number; floor?: number };
  flags: { favourite: boolean; junk: boolean; seen: boolean };
}
export interface GlyphDef { id: GlyphId; name: string; sign: string; depth: 1; weight: number;
  bonus: Record<'weapon' | 'armour' | 'jewellery', readonly { stat: StatId; kind: ModifierKind; value: number }[]> }
export interface VerseDef { id: VerseId; doc: 1 | 2 | 3 | 10; name: string; glyphs: readonly GlyphId[];
  categories: readonly BaseCategory[]; grains: readonly Grain[]; powerId: string; power: PowerSpec; tabletId: string }
```

[M2 decision] ITEM_DESIGN §2's `implicit: AffixRoll[]` is dropped from the persisted item: implicits are derived
from the base and its tier. *Reason: balance patches reach existing items, saves are smaller, and no stored value
can drift from the data.* Rolled values (affixes, power rolls) are frozen in the item.

### 3.2 Bases (ITEM_DESIGN §3)

- **Formulas (unchanged):** weapon average `12 × factor × (1 + 0.1 (i − 1))^1.15`; min/max = avg × (1 ∓ spread);
  armour `A1 × (1 + 0.12 (i − 1))`; `i` = item level clamped to the band I 1–19, II 20–39, III 40–60. Enhance
  multiplies base damage, armour and implicit by `1 + 0.03 × enhance`.
- **Base tier:** every M2 drop is base tier I (ROADMAP). Named items too (§3.7).
- **Drop weights:** slot weights weapon 16, offhand 6, helm 10, chest 10, gloves 9, boots 9, belt 8, amulet 8,
  ring 16 [M2 decision: *the docs give none; rings and weapons weighted up because each has two uses or is the
  most decisive slot*]. Within a slot, family `dropWeight` (1) × class lean 1.5 for Revenant families 1–4, 20,
  21, 25, 29 × 0.5 for off-lean weapon categories (`w1caster`, `w2caster`, `w2ranged`) [M2 decision: *keeps
  useless-to-Revenant weapons rare without forbidding them*].
- **Hand rules** [M2 decision: *ITEM_DESIGN leaves them undefined; these keep every drop usable*]:
  - Every item is equippable by the Revenant ("class lean never restricts use").
  - A two-hander (`w2`, `w2ranged`, `w2caster`) blocks the off-hand slot. Equipping one moves the off-hand item
    to the bag; with a full bag the equip is refused with the reason.
  - A one-hander allows a shield or focus (focus = orb, quiver, lantern). No dual wielding: the off-hand slot
    never takes a weapon.
  - Ranged and caster weapons are swung by Grave Cleave as "haft" melee implements with their own damage numbers.
  - Shields block passively through the existing `blockChance` / `blockReduction` roll in `damage.ts`. The
    Revenant rig does not draw a shield in M2; STATUS says so.
- **Weapon slot:** never empty. It can be swapped but not unequipped or salvaged while equipped [M2 decision:
  *no unarmed code path*].
- **Stats with no Revenant consumer** (castSpeed, projectileSpeed, summonDamage, summonLife, spellDamage,
  trapDamage) are real stats; their tooltip line is followed by a grey "(no effect for the Revenant)".
- **WeaponFeel** [M2 decision: *ITEM_DESIGN gives partial feel words; these are the numbers*]. `arcDeg` is the
  cleave cone **half-angle** (M1 greatsword: 75°). Grave Cleave steps 1–2 use `reach`/`arcDeg`; step 3 (Sundering
  Slam) uses radius `2.0 × reach / 2.3`, centred `1.2 × reach / 2.3` ahead; poise damage × `staggerMult`; step 3
  hit-stop + `hitstopMs`; move multiplier while swinging = `moveMult`; melee magnetism range × `reach / 2.3`.
  Attack speed comes from the base AS (the "AS ×0.95/×0.85/×0.80" drawbacks are already in the AS column and are
  **not** applied twice).

| Families | reach | arcDeg | staggerMult | swing | hitstopMs | moveMult |
|---|---|---|---|---|---|---|
| 1 Greatsword (reference, = M1) | 2.3 | 75 | 1.00 | sweep | 0 | 0.25 |
| 2 Great Axe | 2.3 | 70 | 1.05 | sweep | 5 | 0.25 |
| 3 Maul | 2.1 | 65 | 1.00 | overhead | 15 | 0.20 |
| 4 Halberd | 2.7 | 60 | 1.00 | thrust | 0 | 0.25 |
| 5 Scythe | 2.4 | 110 | 0.90 | sweep | 0 | 0.25 |
| 6 Glaive | 2.5 | 90 | 1.00 | spin | 0 | 0.45 |
| 7–10, 12, 13 one-handers | 1.9 | 60 | 1.00 | thrust (7), sweep (8, 10, 12, 13), overhead (9) | 0 | 0.35 |
| 11 Bone Knife | 1.7 | 50 | 1.00 | thrust | 0 | 0.40 |
| 14–18 ranged and caster ("haft") | 1.8 | 70 | 0.80 | sweep | 0 | 0.30 |

Feel lands in Inc 2 (cut line: per-category values for 2H / 1H / haft). The lab hero has no item and reads
the greatsword defaults, so lab numbers are unchanged.

### 3.3 Affixes (ITEM_DESIGN §4)

- **Tier rules (unchanged):** T5 ilvl 1 · T4 12 · T3 24 · T2 36 · T1 48. M2 item levels reach 18 (§4.1), so only
  T5 and T4 roll and Rares have exactly 4 affixes. A family appears at most once per item; exclusive groups
  ADDED (4–9), STATUS (33–37), SUSTAIN (60/61), TF (68/69), MOBILITY (65/66), CLASS (55).
- **M2 families:** 1–31 and 39–69 (62). 66 (of the Second Step) is in data but unreachable (ilvl ≥ 24).
- **Local modifiers** apply to the item's own base only: weapon damage % (2), flat weapon damage (3), armour flat
  (40) and % (41), attack speed on weapons (22).
- **Range families** [M2 decision: *ITEM_DESIGN gives one range per tier with no roll semantics*]: families 3
  (flat weapon damage) and 4–9 (added damage) roll **one value v** inside the tier (× slotMult: W2 × 1.6).
  - Family 3 adds `round(v/2)` to weapon min and `v` to weapon max (local). Tooltip: "Adds 2–4 weapon damage".
  - Families 4–9 add `lerp(v/2, v, t) × skill coefficient` of their type per attack hit, where `t` is the weapon
    roll's own fraction (no extra RNG draw). Tooltip: "Adds 3–7 fire damage to attacks".
- **Magic potency** (ITEM_DESIGN §1): a Magic affix value = rolled value × 1.3, rounded to `step`; its tooltip range
  is the tier range × 1.3.
- **Magic tier bias** [M2 decision: *"tier +1 bias (up to T1)" contradicts "tiers unlock at item level"*]: the
  highest unlocked tier gets × 2 weight for Magic items; a Magic never exceeds the item-level unlock.

### 3.4 Rolling an item (`rollItem(rng, req)`, pure, A)

1. **Rarity** from the cascade (§4.3), unless forced by an anchor, pity or a floor.
2. **Base:** slot by weight (§3.2), then family, restricted to `pool ≤ ACTIVE_POOL` (content/items/pools.ts).
3. **Item level** = `min(19, areaLevel + ilvlBonus[source])` (bonuses in §4.1). **Required level** =
   `max(base.reqLevel[tier − 1], itemLevel − 3, 1)` [M2 decision: *the docs only give base-tier requirements;
   ilvl − 3 keeps fresh drops equippable within a few levels*].
4. **Affix count:** Common 0; Magic 1 (55 %) or 2 (45 %), ≤ 1 prefix and ≤ 1 suffix; Rare 4 (≤ 3 prefixes,
   ≤ 3 suffixes); Legendary `randomAffixes` = 2; Mythic its 4 fixed families. [M2 decision: *ITEM_DESIGN says
   Legendary "2–3"; 2 mirrors the Rare's ilvl < 24 count*]
5. **Families:** drawn by weight without replacement from the eligible pool (slot code, `classOnly`, groups,
   once per item, a tier unlocked at this ilvl, `pool`), honouring the prefix/suffix caps.
6. **Tier:** uniform over unlocked tiers (Rare, Legendary); Magic per §3.3.
7. **Value:** uniform inside the tier (× slotMult), rounded to the family's `step` at roll time, so display =
   effect. Magic × 1.3 after rounding the base roll, then rounded again.
8. **Sockets:** Common: max with 55 %, else uniform 0…max−1; Magic uniform 0…max−1; Rare uniform 0…max(0, max−2);
   Legendary 0; Mythic 1 [M2 decision: *ITEM_DESIGN says "fixed per item (0–1)" without listing them*].
9. **Marks:** Magic 6, Rare 3, Legendary 2, Mythic 0, Common 0. **Veiled** = rarity ∈ {legendary, mythic}.
10. **Named items:** power rolls uniform in each range, rounded to `step`.
11. **uid** from the drop key (§2.7); `defVersion = ITEM_DATA_VERSION`.

### 3.5 Item stats: one source for tooltip, modifiers and compare

- `itemStatLines(item): ItemStatLines` computes every number shown: local base (weapon min/max after families
  2 and 3 and enhance; armour after 40, 41 and enhance; AS after 22), implicits and drawbacks for the base tier,
  affixes, glyph bonuses by slot class, power rolls; each line with value, tier and range.
- `itemModifiers(item, slot, out: StatModifier[])` turns exactly those lines into modifiers with source
  `eq:<slot>`. Nothing else produces item modifiers. Criterion 4 is exact by construction.
- **Hero base sheet** (`content/classes/revenant.ts`): `REVENANT_BASE_STATS` with `weaponMin = weaponMax = 0`;
  everything else (life 120, armour 20, poise 60, crit 5 % / 1.5, move 5, dodge 2 / 1.6 s, rageOnHit 6) unchanged.
  The weapon item adds flat weaponMin/Max. Weapon AS becomes `more attackSpeed = AS_weapon × (1 + local AS%) − 1`;
  AS% from non-weapon items is `increased`.
- **Starter kit:** one Common Rusted Greatsword, i1 (9–15), 0 sockets, `source 'start'`. All other slots empty.
- **Hero parity test** (C): a fresh Lv 1 hero with the starter kit has life, armour, poise, Rage and weapon 9–15
  identical to the Hollow tier; estimated combo DPS within ±5 % (only the greatsword's +8 % area implicit and
  −5 % stagger drawback differ).
- **Applying a loadout:** for each changed slot `removeBySource('eq:'+slot)`, add its modifiers, then
  `refreshDerived(e)` (life / poise / Rage maxima keeping their fractions, `dodgeMax` from `dodgeCharges`,
  `potionMax = 3 + potionCharges`, slot cooldown maxima, Wrath sync). About 80 modifiers; runs only on equip or
  level-up (≤ 0.2 ms), never per frame.
- **Property test:** random equip/unequip sequences return every stat's `breakdown()` to identical values.

### 3.6 New stats and their consumers (Inc 2, A)

| Stat | Consumer | Rule |
|---|---|---|
| `added*` (6) | `abilities/revenant/shared.ts strikeOne` | Attack hits only, × skill coefficient, `lerp(v/2, v, t)` (§3.3). Converted damage scales only as its new type |
| `damageVsElites` | `damage.ts` attacker pools | Pool, applies when `target.rank` is elite or boss |
| `bleedChance`, `poisonChance` (implicits #2, #8, #13), `burnChance` (Kindre, Inc 4) | `combat.dealDamage` after a landed attack hit | Draws `world.rng` only if chance > 0. Default magnitudes [M2 decision, *ITEM_DESIGN: "default status magnitude of the skill", which Grave Cleave lacks*]: Bleed 3 s at 20 %/s of the hit (Gale's), Burn 3 s at 15 %/s, Poison 3 s at 10 %/s per stack |
| `thorns` (family 45) | `combat.dealDamage` defender side | Physical, unscaled, `proc` tag, depth 1; only against melee hits that dealt damage |
| `resourceCostReduction` (59) | `player/slots.ts canAfford/payCost` | Cost × (1 − r), r ≤ 0.8 |
| `potionCharges` (64) | `refreshDerived` | `potionMax = 3 + n` |
| `guardPierce` (#10) | `damage.ts` guard step | Guard reduction × (1 − guardPierce) |
| `knockbackTaken` (#37) | `combat.dealDamage` knockback | Impulse × knockbackTaken |
| projectileSpeed, summon*, spellDamage, trapDamage, statusDuration, xpGain | none for the Revenant in M2 | Displayed with "(no effect for the Revenant)"; xpGain has no M2 source |

### 3.7 Named items in M2 (ITEM_DESIGN §8)

[M2 decision: *12 of 14 Legendaries sit on tier-II bases (Lv 20) and the Mythic on tier III (Lv 40), and most
area gates and boss sources do not exist in M2; Q3 confirms*]:
- Every named item rolls on the **tier-I base of its family**, base stats at `i = clamp(ilvl, 1, 19)`, with its
  power, rolls, tag and lore unchanged. `designBaseTier` is kept for M3 Ascend.
- **Area gate** `minArea = clamp(round(0.6 × gate), 1, 15)`. The Mythic is eligible at area ≥ 16.
- Boss sources that do not exist in M2 are inert; the Vigil keeps The Last Bastion × 4.
- **Mythic fixed affixes** roll at the highest tier unlocked by item level (T4 at ilvl ≥ 12), not T1
  [M2 decision: *T1 at ilvl ≤ 18 is ~5× the tier-capped values and would trivialise the only dungeon*].
- Legendaries: 2 random affixes, 0 sockets. Mythic: 4 fixed, 1 socket.

| Item (M2 name) | Family (tier-I base) | Tag | Doc gate → M2 minArea | Anchor |
|---|---|---|---|---|
| Oath of the Storm-Sworn | #3 Grave Maul | build-enabling | 12 → 7 | — |
| The Sanguine Pact | #46 Wax Signet | build-enabling | 8 → 5 | — |
| The Last Bastion | #21 Pavise | universal | 5 → 3 | yes (needs a one-hander) |
| The King's Betrayal | #7 Arming Sword | build-enhancing | 15 → 9 | — |
| The Listening Heart | #44 Tin Locket | build-enabling | 20 → 12 | — |
| Toll of the Last Vespers | #3 Grave Maul | build-enhancing | 18 → 11 | — |
| Ninefold Hunger | #2 Notched Great Axe | build-enabling | 10 → 6 | — |
| Faultline | #1 Rusted Greatsword | build-enhancing | 25 → 15 | — |
| Mantle of the Ceaseless Gale | #30 Studded Jack | build-enabling | 14 → 8 | — |
| Pyre-Penitent's Grasp | #34 Iron Gauntlets | build-enabling | 8 → 5 | — |
| Reliquary Helm of the Iron Saint | #25 Bucket helm | build-enhancing | 22 → 13 | — |
| Gravewalker's Treads | #39 Soft Treads | universal | 3 → 2 | yes |
| Girdle of the Drowned Monarch | #40 Leather Girdle | universal | 18 → 11 | — |
| Penitent's Coil | #45 Iron Band | universal | 1 → 1 | yes |
| Armour of the Last Martyr (Mythic) | #29 Scrap Plate | build-defining | 35 → 16 | — |

Power texts, rolls, ICDs and lore lines are ITEM_DESIGN §8.1–8.2, with the two renamed items' lore unchanged.
All Legendaries are also gated by `legendaryMinArea` (§4.3).

### 3.8 Legendary power pattern (A; Inc 3; signatures land in the Inc 3 W0 delta)

```ts
// src/sim/hitHooks.ts
export interface HitCtx {              // one reused scratch object per world; valid only during the call
  readonly source: Entity | null; readonly target: Entity; readonly spec: DamageSpec; readonly preview: boolean;
  base: Float64Array;                  // per DAMAGE_TYPES; conversion edits this before attacker scaling
  more: number;                        // extra attacker multiplier (vs Stunned, vs elites, Gravewalker's)
  critBonus: number;                   // added to spec.critBonus (King's Betrayal)
  takenMult: number;                   // defender side (Bastion, Coil, Martyrdom deferral)
  preTotal: number;                    // filled before the incoming hooks run
}
export interface HitHook {
  id: string; order: number;           // outgoing: conversion 100, more 200, crit 300 · incoming: reduce 100, defer 200
  outgoing?(w: WorldLike, owner: Entity, c: HitCtx): void;       // pure: may read state, must not change it or draw RNG
  incoming?(w: WorldLike, owner: Entity, c: HitCtx): void;       // pure
  commit?(w: WorldLike, owner: Entity, c: HitCtx, r: DamageResult): void;   // after the hit; never in preview
  lethal?(w: WorldLike, owner: Entity, c: HitCtx, r: DamageResult): boolean; // true = survive at 1 life (Last Rite)
}
export function addHitHook(w: WorldLike, owner: Entity, h: HitHook): Handle;
export interface CostHook { id: string; resolve(w: WorldLike, owner: Entity, def: AbilityDef, cost: { kind: CostKind; amount: number }): void }
export function addCostHook(w: WorldLike, owner: Entity, h: CostHook): Handle;
export function abilityParam(e: Entity, abilityId: string, key: string, base: number): number;
export function setAbilityParam(e: Entity, abilityId: string, key: string, op: { add?: number; mul?: number }, source: string): Handle;

// src/sim/items/powers/clock.ts — per HERO, not per world
export interface PowerClock {
  ready(key: string, now: number): boolean;
  arm(key: string, now: number, seconds: number): void;
  export(now: number): Record<string, number>;          // key → remaining seconds (> 0 only)
  import(remaining: Record<string, number>, now: number): void;   // readyAt = now + remaining
}
export interface PowerInstallCtx { w: WorldLike; owner: Entity; uid: string; rolls: Readonly<Record<string, number>>;
  clock: PowerClock; hooks: HookRegistrar /* procs, hit, cost, params; removes all on uninstall */ }
export interface PowerImpl { id: string; install(ctx: PowerInstallCtx): void }
// powers/kit.ts: PerTargetCooldown (Map<EntityId, readyAt>, pruned on 'killed'), dealPowerDamage(w, owner, target,
// base, tags, depth) (always adds 'proc' and sets procDepth = depth), tempMore, fortify, addBarrier, isBehind, weaponAverage
```

Rules:
- Hook lists live in a `WeakMap<Entity, HookList>` sorted by (order, registration). Entities without hooks take a
  fast path of one map lookup per hit.
- `computeHitImpl`: outgoing hooks (conversion, more, crit) → attacker scaling → incoming hooks before the guard
  step. `dealDamage` calls `lethal` before applying lethal damage and `commit` after the events.
- `previewHitTotal` runs hooks with `preview = true`: Riposte sees Coil and Bastion reductions, but nothing
  changes and no RNG is drawn (test).
- **Conversion** happens after added damage, before type pools; converted damage scales only as its new type and
  keeps the attack/melee/slam tags (GAME_BALANCE §2 gets this line).
- **Cooldowns:** item powers never use `registerProc`'s `icd` field (it is per registration and per world). They
  set `icd: 0`, check `clock.ready(uid+':'+name)` in `condition` and `arm` in the effect. The clock is keyed by
  item uid, so unequip/re-equip does not reset it, and `HeroCarry.powerCooldowns` (remaining seconds) carries it
  across chamber swaps, floor swaps and resume.
- **Installation:** `installPowers(w, hero, equipped)` on world creation (every swap) and on every equip change.
- **Recursion:** every power-spawned hit carries `proc` and `procDepth = depth`; default `maxDepth 1`; no power
  spawns a hit with its own trigger tag; proc budget 64 per step and EventBus depth 8 unchanged.

| Power | Seams |
|---|---|
| Oath of the Storm-Sworn | conversion hook on `slam` + proc on `strikeResolved` (slam), Thunder ICD 0.6 s |
| The Sanguine Pact | cost hook (life at [0.5–0.7] % max life per Rage point; never below 1 life; unaffordable = not started) + `more`/conversion hook + temporary lifeSteal |
| The Last Bastion | `damageTaken` proc with a life check, rolled cooldown [40–30] s; frontal reduction hook while active; blockChance +10 % while ready |
| The King's Betrayal | crit hook (`isBehind`) + `more` vs elite/boss; kill from behind → `stealth.setUnseen` 1.5 s, ICD 8 s; enemy AI reads `isUnseen`, bosses ignore |
| The Listening Heart | conversion hook; `killed` proc on `byType.void > 0`; motes in `fields.ts`, max 3, ICD 0.25 s, mote kills flagged |
| Toll of the Last Vespers | `strikeResolved` (Sundering Slam) Stun via `PerTargetCooldown` 6 s; `more` vs Stunned hook; staggerPower +25 % |
| Ninefold Hunger | `statusApplied` (bleed, 5 stacks) magnitude ramp; consume on `hitLanded`, per-target ICD 1 s; unscaled `dot` burst |
| Faultline | `setAbilityParam('earthsplitter','length',{add:4})` + rift field; refund counted per cast (max 3 s) |
| Mantle of the Ceaseless Gale | params `lifeDrainWhenEmpty`, `radiusGrowth`, `bleedStacks` read by `reapingGale.ts`; the drain is a cost |
| Pyre-Penitent's Grasp | conversion hook (attacks) + chance burn proc + eruption on `killed` of a burning target, ICD 0.3 s |
| Reliquary Helm of the Iron Saint | `staggered` proc, two cooldowns (Fortify 4 s; cooldown recovery 1 s, bosses 3 s) |
| Gravewalker's Treads | `dodged` arms 1.5 s; outgoing `more` + stagger hook consumed on the next `strikeResolved` |
| Girdle of the Drowned Monarch | `potionCharges +1` modifier + `potionDrunk` proc (Barrier [25–40] % of the heal with normal decay, Fortify 2 s) |
| Penitent's Coil | incoming reduce hook + commit (ICD 8 s, +15 Rage, Weaken 4 s if pre-reduction ≥ 20 % max life) |
| Armour of the Last Martyr | incoming defer hook (× 0.7, pool ≤ 100 % life), unscaled `dot` drain with `fromStatus`, next-ability `more`; Last Rite via `lethal`, own cooldown [120–90] s |

Interpretations [M2 decision, *undefined in ITEM_DESIGN*]: "next attack or ability" includes the primary (Grave
Cleave); Pact, Martyrdom and Reliquary Helm cover slotted abilities only; Girdle barrier uses normal 10 %/s decay
(no 6 s timer); Gravewalker's and Riposte stack multiplicatively; Coil's Rage and Riposte's +12 Rage add.

**Every power test (C3), `tests/powers/<id>.test.ts`:** trigger fires on the right event and condition; each
ICD holds (two triggers inside it give one effect); **ICD survives world swap, unequip/re-equip and resume**;
recursion guard (proc tag, procDepth, no self-retrigger, budget); unequip leaves no handler or modifier (entity
hash returns to baseline); rolls stay in range; RNG draws counted for determinism. Plus `tests/powers-safety.test.ts`:
all powers installed together for 60 s of scripted combat → `EventBus.droppedEvents = 0`, budget never saturated,
every power spec carries `proc` and `procDepth ≥ 1`, observed gaps ≥ ICD.

### 3.9 Glyphs and Verses (Inc 4; ITEM_DESIGN §7)

- Depth-I glyphs Vael, Morrah, Kindre, Haemra, Anvar with the §7 bonuses. Slot classes [M2 decision: *§7 does not
  cover off-hands*]: weapon slots → weapon; helm, chest, gloves, boots, belt and shield → armour; amulet, rings
  and foci → jewellery.
- Socket: insert free; remove 5 Ash × depth (5 Ash); glyph returned intact.
- **Seal** (Forge): Common or Magic; glyph set matches (order free); grain and category match; socket count =
  glyph count = 2; one Verse per item; cost 30 Ash + 2 Embers; two-press confirm with "Sealing cannot be undone in
  this version" (Unseal is M3). Magic affixes kept; glyph bonuses kept. Salvaging a sealed item destroys its glyphs
  [M2 decision: *implied by §6, now stated*].
- Verses 1 Cinders, 2 Anvil, 3 Vein, 10 Unbroken with §7 numbers. Verse 2's "guarding or blocking" means
  **blocking** in M2 (the Revenant has no guard). Verse 3's "any melee weapon" excludes caster categories.
- **Discovery:** (a) lore tablets in secret rooms: the Charred Psalter (Verse of Cinders) is guaranteed in the
  floor-2 secret of the hero's first Descent I expedition after Inc 4 ships; tablets for 2, 3, 10 appear in later
  secrets (floor 2–3, one per expedition, first-found order 2 → 10 → 3); (b) experimentation: socketing a valid
  set into a valid base records the Verse in the journal and offers "Seal?".
- Tablet names (original, lead review): The Charred Psalter (1), The Anvil Litany Slab (2), The Vein-Psalm Tile (3),
  The Unbroken Credo Stone (10).

### 3.10 Names (one list, fixed before content is authored)

[M2 decision: *the three plans proposed different lists; this is the single lead list*]. W0 applies it to
ITEM_DESIGN, and `tests/content-names.test.ts` (W0) enforces it.

| Kind | ITEM_DESIGN name | M2 name | Reason |
|---|---|---|---|
| Affix 1 | Honed | **Whetted** | PoE mod tier, same concept |
| Affix 2 | Cruel | **Grave-forged** | D2/PoE prefix, same concept |
| Affix 3 | Jagged | **Sawtoothed** | D2 prefix |
| Affix 16 | Brutal | **Mauling** | D2 prefix |
| Affix 20 | Ruinous | **Dire** | clashes with Ruinous Leap |
| Affix 21 | Kingslayer's | **Crownbreaker's** | D2 runeword |
| Affix 39 | Sturdy | **Hale** | D2 prefix |
| Affix 44 | Hallowed | **Shriven** | clashes with the Hallowed rim |
| Affix 49 | of the Furnace | **of Cinderward** | PoE suffix tier |
| Affix 68 | of Fortune | **of Gleaning** | D2 magic-find suffix, same concept |
| Legendary | Oath of the Thunder God | **Oath of the Storm-Sworn** | echoes a D2 unique |
| Legendary | Heart of the Void | **The Listening Heart** (from its own lore) | echoes a D2 runeword |
| Base #17 (tier I) | Bone Wand | **Knucklebone Wand** | exact D2 base |
| Base #9 (tier I) | Flanged Mace | **Ridged Mace** | exact D2 base |
| Lab wave 10 | The Ashen Vigil / Vigil Captain | **The Last Watch / Watch Captain** | the M2 boss owns the name |

- Generic historical nouns stay (Arbalest, Hatchet, Pavise, Buckler, Glaive, Circlet, Vambraces). Tier II/III
  names (Siege Crossbow, Bearded Axe, Great Helm, Stiletto, Sallet, Diadem…) are not displayed in M2 and are
  reviewed before M3.
- `tests/content-names.test.ts`: every displayed content string (bases tier I, affixes, named items, glyphs,
  Verses, tablets, boss, room and floor names) (a) uses only the `FONT_LABEL` charset, (b) contains no denylisted
  term (case-insensitive; the lead-maintained list starts with the externally resembling originals above — Honed,
  Cruel, Jagged, Brutal, Kingslayer, Sturdy, of the Furnace, of Fortune, Thunder God, Heart of the Void, Bone Wand,
  Flanged Mace — plus well-known item and rune names from other games; the internal-clash rows Ruinous, Hallowed
  and the lab names are renamed but not denylisted), (c) is unique within its kind.
- Project-level vocabulary ("Hollow", "Covenant", "Poise", "Riposte", flask) is outside M2; flagged in STATUS only.

---

## 4. Loot

### 4.1 Sources (M2 values; GAME_BALANCE §8.1 plus [M2 decision]s)

| Source | Item rolls | Floor | Mults Magic / Rare / Legendary / Mythic | ilvl bonus | Ash | Embers | Glyph (Inc 4) |
|---|---|---|---|---|---|---|---|
| Normal kill | 8 % chance of 1 | — | 1 / 1 / 1 / 1 | 0 | 25 %: U{1, 1 + ⌊a/4⌋} | — | 0.4 % |
| Elite | 1 + 50 % second | — | 1.5 / 2.5 / 3 / 3 | +1 | U{3, 6} | 10 %: 1 | 5 % |
| Chest (treasure room, courtyard reliquary) | 1 + 50 % second | — | 1 / 1.5 / 1.5 / 1.5 | +1 | U{4, 8} | — | 3 % |
| Opening urn (§1.3) | 1 | Magic for the first 5 runs, then — | chest | +1 | U{2, 4} | — | — |
| Secret reliquary chest | 2 | Magic | chest | +2 | U{8, 14} | 1 | 100 % (1) |
| The Ashen Vigil | 4, + 1 Rare-or-better on the first kill **per Descent** | Magic | 1 / 5 / 8 / 10 | +2 | 20 + 4 (d − 1) | 1 + ⌊d/2⌋ | 25 % (1) |

[M2 decisions in this table]
- Elite Ash, chest/urn/secret Ash, boss currency, chest/secret/boss glyph rates: *missing in the docs*.
- Secret reliquary 2 rolls, Magic floor (doc: 3 rolls, Rare floor): *one per floor would put the first-Rare P50
  at ≈ 6 min* (GAME_BALANCE §8.6 needs 20).
- The Vigil uses **mini-boss** multipliers (Rare × 5, Legendary × 8, Mythic × 10; doc boss × 8 / × 16 / × 20):
  *MASTER §5.1 calls it a mini-boss, and an M2 player kills it ≈ 3 times an hour against the model's 0.6 bosses/h*.
- First-kill Rare-or-better per Descent (I–V): *Descents are M2's stand-in for distinct bosses*.
- **Martyr's Tears:** 2 on the hero's first Vigil kill only; no M2 sink (wallet line "kept for rites not yet known").
- Set check disabled in M2 (every M2 area < 18). Ruined relics not rolled (Restore is M3).
- Summons (`data[SUMMONER_KEY]`), Vigil choir adds and dummies are never registered as sources: no loot, no XP.

### 4.2 Pipeline and contract (`src/sim/loot/types.ts`)

```ts
export interface LootLedger {           // per hero, persisted in HeroDoc
  seed: number; run: number; attempt: number;
  rollsSinceLegendary: number; legendaries: number; mythics: number; pityForced: number;
  rareAnchorAtSec: number; legendaryAnchorAtSec: number;           // drawn once at hero creation (§4.6)
  anchors: { interestingRare: boolean; firstLegendary: boolean; essential2h: boolean };
  vigilFirstKills: number[];            // Descents whose first-kill bonus is spent
  namedFound: string[]; mythicEligibleSec: number;
}
export interface LootContext { areaId: AreaId; areaLevel: number; descent: number; floor: number; heroLevel: number;
  classId: ClassId; tf: number; playSec: number; loadout: LoadoutSummary; knownVerses: readonly VerseId[]; firstRuns: boolean }
export interface DropRef { kind: DropSourceKind; key: string; pos: Vec2; roomId: number; descent?: number }
//   key examples: 'cy:3:p2:e4' (run 3, pack 2, spawn 4) · 'o:7:a0:f2:r9:s3' (run 7, attempt 0, floor 2, room 9, spawn 3) · 'o:7:a0:f2:r9:chest1'
export type Drop = { kind: 'item'; item: ItemInstance } | { kind: 'currency'; id: CurrencyId; amount: number } | { kind: 'glyph'; id: GlyphId };
export interface LootSink { bagFree(): number; tryTakeItem(item: ItemInstance): boolean; addCurrency(id: CurrencyId, n: number): void; addGlyph(id: GlyphId): void }
export interface GroundItem { gid: number; item: ItemInstance; pos: Vec2; from: Vec2; landAt: number; roomId: number; hidden: boolean; state: 'ground' | 'gathering' | 'taken' }
export interface GroundSnapshot { item: ItemInstance; x: number; y: number; roomId: number }
export interface LootFilterRule { commonBelow: number; magicBelow: number }   // from Settings
export interface LootView { readonly ground: readonly GroundItem[]; readonly version: number }

export function installLoot(w: WorldLike, init: { ledger: LootLedger; ctx: LootContext; sink: LootSink; filter: LootFilterRule;
  gather: boolean; autoPickup: boolean; ground?: readonly GroundSnapshot[] }): void;   // absent = no-op world (the lab)
export function registerLootSource(e: Entity, ref: DropRef): void;                   // B calls it at spawn
export function dropFrom(w: WorldLike, ref: DropRef): void;                          // chests, urns, the boss script
export function updateLoot(w: WorldLike, intent: InputIntent): void;                 // step 6a
export function lootView(w: WorldLike): LootView | null;
export function lootLedger(w: WorldLike): LootLedger | null;                         // the shell saves it at safe points
export function rollDrops(ref: DropRef, ctx: LootContext, ledger: LootLedger, out: Drop[]): void;   // pure; harness = game
```

1. **Register.** The director registers every spawned enemy with a `DropRef` key; chests and urns register on interaction.
2. **Kill.** A `killed` handler (participant `'any'`) rolls when the target is registered and the killer is on the player team.
3. **Roll.** `rollDrops`: item count from the source → per item: anchors and pity first, then the cascade,
   then `rollItem`; currency; glyphs (Inc 4). Every item roll increments `rollsSinceLegendary`.
4. **Ground.** Drops scatter on 12 deterministic ring offsets (0.6–1.4 u) snapped to walkable tiles of the same
   room, else the corpse position; FX `loot/drop`. Items are fully rolled at drop time, so the beam already shows
   the rarity; Legendary-class items are veiled ("Veiled relic" label, ember beam). Landing after 0.35 s (FX `land`).
5. **Pickup** (§4.10) → `sink.tryTakeItem` → GameEvent `itemPickedUp`, FX `pickup`; a veiled item plays the reveal (§7.7).
6. **App sink** (C's `src/app/profile/lootSink.ts`): adds to the HeroDoc bag (stamps `acquired.at`), marks dirty,
   saves at the next safe point.

### 4.3 Rarity cascade (GAME_BALANCE §8.2)

- Order Mythic → Legendary → (Set: disabled) → Rare → Magic; the first success wins; else Common (Vigil rolls fall
  to Magic). Chance = `base × sourceMult × (1 + TF_eff(r))`, capped 0.5 (Magic 0.7). Bases: Magic 0.27, Rare 0.05,
  Legendary 0.0032, Mythic 0.00045.
- **A check is skipped when its eligible pool is empty:** Mythic needs area ≥ 16 and pool `inc3`+; Legendary
  needs `areaLevel ≥ legendaryMinArea` (**4**) and at least one named item with `minArea ≤ area` in the active
  pool; Rare needs `itemLevel ≥ rareMinIlvl` (**3**). [M2 decision: *M2 has no awakening tutorial, so these two
  gates stand in for the §8.6 model's "Rares from min 8" and "Legendary eligible from min 15"*; both are knobs.]
- Rarity floors from the source apply after the cascade.
- **Legendary pick:** weight 1 × source weight (Vigil: Bastion × 4) × 1.5 if not yet found (discovery). Normal drops
  may be "wrong-hand" finds; only anchors exclude items unusable with the current loadout.
- χ² tests (§12.3) compare against the §8.2 per-item probabilities at area 40 (Set folded into Common) and at M2 areas.

### 4.4 Treasure Find (GAME_BALANCE §8.3; ROADMAP change recorded in §15)

`TF_eff(r) = K_r (1 − e^(−TF/K_r))`, K Magic 4.0, Rare 2.5, Legendary/Set 1.5, Mythic 0.75; TF = hero sheet's final
`treasureFind` (families 68 of Gleaning, 69 Gilded; live from Inc 1). TF never affects quantity, pity, anchors,
glyphs or first-kill guarantees (one test each).

### 4.5 Bad-luck protection (GAME_BALANCE §8.4 #1, #8)

- Legendary pity per hero, hidden: n = item rolls since the last Legendary or Mythic. For n > 150 the Legendary
  chance × (1 + (n − 150)/50). At n ≥ 300 the next elite, chest, secret or Vigil roll is upgraded to Legendary
  (`pityForced++`). Resets on any Legendary or Mythic. Counts from the hero's first roll (courtyard included).
- Mythic soft ramp: after 12 eligible hours (area ≥ 16 play time, `mythicEligibleSec`) × (1 + 0.1 per further hour). No hard pity.

### 4.6 Anchors: played-time aware [M2 decision; owner confirms in Q2]

*Reason: §8.6's anchor times U(22, 32) and U(45, 75) assume 15-minute floors; with 5-minute floors the literal
"floor-2 elite" and "first boss kill" anchors fire at ≈ 6 and ≈ 18 minutes and fail C2.*
- At hero creation draw `rareAnchorAtSec ~ U(22, 32) min` and `legendaryAnchorAtSec ~ U(45, 75) min` (§2.7).
  `playSec` counts unpaused play only (menus, inventory and pause excluded).
- **First interesting Rare:** the first elite or chest roll on an Ossuary floor ≥ 2 with `playSec ≥
  rareAnchorAtSec` and `anchors.interestingRare = false` becomes a Rare: slot chosen uniformly from the hero's
  usable slots, its first 2 families drawn from the useful list (below), the other 2 normally.
- **First Legendary:** the first Vigil kill with `playSec ≥ legendaryAnchorAtSec` and no Legendary yet replaces one
  boss roll with an anchor-eligible Legendary usable with the current loadout: Coil 0.40, Treads 0.35, Bastion 0.25
  (only with a one-hander equipped).
- **Every first kill per Descent:** + 1 Rare-or-better (§4.1). The Vigil therefore "carries" the first-Legendary
  anchor (C8 reworded in ROADMAP by W0: "has a first-kill Rare anchor and carries the first-Legendary anchor").
- Natural finds also set the flags: `isInterestingRare` at pickup sets `interestingRare`; any Legendary sets `firstLegendary`.
- **`isInterestingRare(item, hero)`** (one pure function for anchor, harness, telemetry and UI): Rare;
  `requiredLevel ≤ heroLevel`; ≥ 2 families from the useful list; and Strike or Toughness ≥ +3 % versus the item
  in that slot (an empty slot counts as an upgrade).
- **Revenant useful families** (`content/loot/rules.ts`): 1, 2, 3, 16, 17, 19, 20, 21, 22, 24, 25, 26, 28, 30, 31,
  39, 40, 41, 42, 44, 46, 47, 49, 54, 55, 56, 60, 61, 62, 63, 65, 67.

### 4.7 Essentials (Inc 4)

- Glyphs required by a Verse recorded in the journal weigh × 2.
- [M2 decision: *§8.4 #6's 3-socket two-hander fits no M2 Verse, which needs exactly 2 sockets*] The first Common
  two-hander rolled on floor ≥ 2 of Descent I by a hero who owns no 2-socket iron two-hander is forced to iron
  (families 1–3) with 2 sockets; the Charred Psalter's secret room guarantees one if still missing.

### 4.8 Ground loot rules

- ≤ 24 live ground items per chamber world (floor presentation: ≤ 64 per floor). Beyond the cap the oldest
  Common is converted to its salvage Ash with a toast.
- Unpicked items persist in cleared rooms for the floor (≤ 16 per room, Rare+ first, ≤ 40 per floor in `RunDoc`).
  Leaving a floor with visible Rare+ items unpicked asks "Leave it?" (Leave / Go back); left items are lost.
- Courtyard: items left at run end are gathered automatically into the bag while space remains, then lost.

### 4.9 Currency and salvage (ITEM_DESIGN §5)

Account wallet (no slots). Salvage: Common 2–4 Ash; Magic 5–8; Rare 8–12 Ash + 1 Ember (50 %: 2); Legendary 25 Ash
+ 4 Embers + 1 Tear; Mythic 40 Ash + 5 Tears; duplicate named item + 1 Tear; socketed glyphs returned. Favourites
cannot be salvaged; equipped items must be unequipped first. Amounts use the account Forge stream.

### 4.10 Pickup (touch-first; no precision taps)

| Route | Rule |
|---|---|
| Walk-over (`autoPickup`, default on) | Within **0.9 u** of the hero's centre, landed, not hidden by the filter |
| Gather on clear (`lootGather`, default on) | On `roomCleared` (courtyard: each pack clear) every visible, non-veiled item in the room is queued and transferred 1 per 3 steps with a rising `loot_gather` cascade; icons fly to the bag control (0.6 s) |
| Currency magnet | Always, within 2.5 u |
| Label tap | `Renderer.hitLoot(clientX, clientY)` in screen space: the label rect inflated to ≥ 44 pt tall, or a 56 pt circle around the item. Only touches that start **outside** the joystick zone (right 55 %). During a sealed encounter only items ≤ 3 u from the hero are hit-testable; outside encounters any item in the current room. Sets `intent.pickupId`; the sim validates (exists, not hidden, same room, the encounter rule) |
| Tap-through [M2 decision] | *Reason: the left 45 % starts the joystick.* Outside an encounter, a joystick touch that lifts within 200 ms having moved < 8 pt is re-emitted as a select tap for loot hit-testing only (never targeting). Smoke asserts both the tap-through and that a label tap in the zone during an encounter does nothing |
| Keyboard `E`, gamepad (a free face button chosen by F, shown in How to Play) | `pickupNearest`: nearest visible item within 2.5 u |
| Bag full | The item stays; FX `bagFull`, toast "Bag full — open bag" (throttled 5 s), bag badge "!" |
| Veiled items | Never gathered. Walk-over or tap reveals (§7.7) |

### 4.11 Loot filter (ITEM_DESIGN §9, as written)

Commons with `itemLevel < lootHideCommonBelow` and Magics with `itemLevel < lootHideMagicBelow` are hidden (no
beam, no label, not gathered, not picked up by walking); a max-socket Common is never hidden. Base-tier
thresholds are inert in M2 (all tier I). Settings offer "Set to my level − 3" as a shortcut that writes the value.

### 4.12 M2 activity profile (W0 writes it into GAME_BALANCE §8.5) [est]

| Profile | Area | Kills/min | Elites/h | Chests/h | Secret chests/h | Vigil kills/h | TF | Item rolls/h |
|---|---|---|---|---|---|---|---|---|
| Ossuary (M2) | 2–16 | 9 | 14 | 15 | 5 | 2.8 | 0 | ≈ 108 |

Derivation [est]: an expedition ≈ 3 floors × 5.5 min + Vigil 1.5 min + transitions and summaries 1.5 min + Chapel
1.5 min ≈ 21 min → 2.85 expeditions/h; ≈ 50 kills, 1.67 elites, 1.4 treasure chests and 0.6 secrets found per
floor, plus one urn per expedition. Expected rates [est]: Rare ≈ 10/h, Legendary ≈ 0.78/h. First interesting Rare
P50 ≈ 15–19 min natural, anchor U(22, 32) caps the tail; first Legendary P50 ≈ 55–60 min (natural from area 4 plus
the anchor at the first Vigil kill after U(45, 75)). The harness (§4.13) replaces every number in this subsection.

### 4.13 Validating criterion 2 (harness)

- **`tests/balance/loot.sim.ts`** (`npm run sim`; writes `docs/LOOT_REPORT.md`): 1 000 seeded players × 3 h.
  Floors from the real generator (cache of 300 seeds × 3 floors × 5 Descents); per room the real encounter
  rosters, chests, urn, secret (found p 0.6 first visit per player-floor, 0.85 later [est]); real `rollDrops`,
  real ledger, real `isInterestingRare` with a greedy equip policy on Strike/Toughness; real XP so area and hero
  level move together.
- **Pace model** (`tests/balance/lootPace.ts`): skill s ~ LogNormal(0, 0.25); room clear time by role: combat
  N(32, 8) s × s, elite 45 s, treasure 15 s, transit 10 s, entry 5 s, Vigil 85 s; walking path length / 5 u/s ×
  1.2; transition 1.5 s each; floor summary 6 s; Chapel 90 s per expedition; death 5 % per floor (floor time × 1.5).
  Calibrated from `tests/balance/dungeon.sim.ts` (M1 bots + room navigation) in Inc 2 and from report v3 room logs
  in Inc 5; the report prints model constants next to measured values.
- **Outputs:** P10/P50/P90 of first Rare, first interesting Rare, first Legendary, later Legendary intervals;
  rolls/h by source; rarity histogram; pity triggers per 10 h (< 12 % of Legendaries); Ash/Embers per hour; time
  to Lv 10 and 20; **share of floors with a decision candidate** (an item with mixed compare deltas, or ≥ +5 % on
  one axis): the C7 proxy, target ≥ 80 %.
- **Pass (C2):** §8.6 rows 1–2 within ±15 %: first interesting Rare P50 17–23 min, first Legendary P50 46–62 min,
  P10/P90 within ±15 % of 9.9/28.6 and 27/70 min, or §8.6 updated with reasons (§8.7).
- **CI guard:** a 200-player × 2 h variant with ±25 % bounds runs in `npm test` (≤ 10 s, fixed seed).
- **Tuning knobs, in this order:** (1) `rareMinIlvl` 3 → 4; (2) secret reliquary rolls; (3) Vigil multipliers;
  (4) `legendaryMinArea`; (5) chests per floor; (6) the useful list / "interesting" threshold; (7) base chances
  last, and only with a GAME_BALANCE §8.2 update.

---

## 5. Hero, XP, levels, area scaling

### 5.1 Hero contract (`src/sim/hero/types.ts`)

```ts
export interface HeroCarry {
  lifeFrac: number; rage: number; potions: number; potionFill: number;
  dodgeCharges: number; dodgeRecharge: number;            // seconds of recharge progress
  slotCooldowns: [number, number, number];                // remaining seconds
  powerCooldowns: Record<string, number>;                 // PowerClock export, remaining seconds
}
export interface HeroSpec {                               // built by meta from the profile
  heroId: string; level: number; xp: number;
  equipped: Readonly<Partial<Record<EquipSlot, ItemInstance>>>;
  carry: HeroCarry | null;                                // null = full vitals
}
export function createHero(w: WorldLike, pos: Vec2, spec: HeroSpec): Entity;   // createPlayer(…,'hollow') + base sheet + loadout + growth
export function applyLoadout(e: Entity, equipped: HeroSpec['equipped'], level: number): void;
export function refreshDerived(e: Entity): void;
export function heroCarry(w: WorldLike, e: Entity): HeroCarry;
export function grantXp(w: WorldLike, hero: Entity, amount: number): number;  // levels gained; emits xpGained / levelUp
```
- Carried across worlds: vitals, Rage, flasks, dodge charges and recharge, slot cooldowns, power cooldowns. Dropped
  at a swap: statuses, barrier, riposte window [M2 decision: *doors open only after a clear, so nothing hostile
  is lost; keeps the carry small*].
- `PlayerState.powerTier` stays `'hollow'` for the hero (required field); the HUD shows "Revenant · Lv N" when
  `heroId` is set.

### 5.2 XP (GAME_BALANCE §7)

- `xpToNext(L) = round10(50 × T(L) × (1 + 0.12 (L − 1)))`, `T(L) = 3.9 + 0.044 L + 0.0212 L²`. Cap Lv 20; XP stops.
- Monster XP = `baseXp × (1 + 0.12 (a − 1)) × gap`, `gap = max(0.25, 1 − 0.08 × max(0, |L − a| − 3))`.
- **Base XP (code changes to these in W0):** husk 3, ash cultist 6, bone caller 7, gorehound 7, grave knight 10;
  elite × 4 (`ELITE_XP_MULT`); **The Ashen Vigil 150** (mini-boss, MASTER §5.1); summons, choir adds, dummy 0.
  A data test pins them; the lab never reads XP.

| Lv | XP to next | Cumulative | Lv | XP to next | Cumulative |
|---|---|---|---|---|---|
| 1 | 200 | 0 | 11 | 760 | 3 950 |
| 2 | 230 | 200 | 12 | 870 | 4 710 |
| 3 | 260 | 430 | 13 | 980 | 5 580 |
| 4 | 300 | 690 | 14 | 1 110 | 6 560 |
| 5 | 340 | 990 | 15 | 1 250 | 7 670 |
| 6 | 390 | 1 330 | 16 | 1 400 | 8 920 |
| 7 | 450 | 1 720 | 17 | 1 570 | 10 320 |
| 8 | 520 | 2 170 | 18 | 1 760 | 11 890 |
| 9 | 590 | 2 690 | 19 | 1 960 | 13 650 |
| 10 | 670 | 3 280 | 20 | — | 15 610 |

### 5.3 Level growth and level-up [M2 decision]

*Reason: no per-level growth exists, and area damage scaling makes knight cleaves lethal (79 % of base life at
area 5); +12 life per level holds the knight cleave near the M1 Hollow 45 % band across Descents.*
- Per level above 1 (modifier source `lvl`): **+12 maxLife, +2 armour, +1 maxPoise**. Lv 20: 348 base life.
- Level-up: full life, `level_up` sound and banner, `refreshDerived`. No flask refill.
- **Curve harness** (`tests/balance/curve.sim.ts`, C): hero at level L with real-roller gear at ilvl L (best of 12
  by the estimator), against area a = L − 1: a Grave Knight Overhead Cleave takes **25–45 %** of life, an elite
  cleave **≤ 75 %**, the skilled bot clears a combat-room pack with ≥ 90 % success, the Vigil TTK 80 ± 20 s.
  Growth values are data and may be tuned by this harness only.

### 5.4 Abilities [M2 decision]

*Reason: MASTER §6.1 unlocks Gale at Lv 3 and Earthsplitter at Lv 5 (≈ 17 min); the owner uses all four in every
lab run, so gating them would make his first M2 sessions a downgrade.* In M2 the hero has Grave Cleave, Ruinous
Leap, Reaping Gale and Earthsplitter from Lv 1. MASTER §6.1 unlock levels apply from M3 (passives and the campaign
awakening exist then); W0 records the deviation.

### 5.5 Area levels and enemy scaling

[M2 decision: *fixed bands keep upgrades feeling like upgrades and stay inside the Ashen Marches area 1–16 (MASTER
§5.1); hero-matched areas would dilute gear progress*]
- `area(d, f) = 3 (d − 1) + f + 1` for Descent d ∈ 1..5, floor f ∈ 1..3; the Vigil chamber = `min(16, area(d, 3) + 1)`.
  Courtyard Spoils: area 2.

| Descent | Floor 1 | Floor 2 | Floor 3 | Vigil | Unlocked by |
|---|---|---|---|---|---|
| I | 2 | 3 | 4 | 5 | — |
| II | 5 | 6 | 7 | 8 | first Vigil kill on I |
| III | 8 | 9 | 10 | 11 | first Vigil kill on II |
| IV | 11 | 12 | 13 | 14 | first Vigil kill on III |
| V | 14 | 15 | 16 | 16 | first Vigil kill on IV |

Until the Vigil ships (Inc 3), completing floor 3 of a Descent unlocks the next one.
- `applyAreaLevel(stats, a)` (B, `enemies/elites.ts`), source `area`, `more` modifiers: life × (1 + 0.15 (a − 1)),
  damage × (1 + 0.18 (a − 1)), armour × (1 + 0.10 (a − 1)); all resistances + ⌊a/3⌋ %, max 25 %. It replaces
  `applyScale` in dungeon worlds; the lab never calls it.

| Area | 2 | 5 | 8 | 11 | 14 | 16 |
|---|---|---|---|---|---|---|
| Life × | 1.15 | 1.60 | 2.05 | 2.50 | 2.95 | 3.25 |
| Damage × | 1.18 | 1.72 | 2.26 | 2.80 | 3.34 | 3.70 |
| Armour × | 1.10 | 1.40 | 1.70 | 2.00 | 2.30 | 2.50 |
| XP × | 1.12 | 1.48 | 1.84 | 2.20 | 2.56 | 2.80 |

### 5.6 Death [M2 decision, *MASTER §9: a phone call never costs progress*]

- Ossuary: the hero rises at the floor's entry chamber with full life and flasks; `ledger.attempt + 1`; cleared
  rooms stay cleared; the room of death re-arms all its spawns (fresh loot keys); ground items stay. Nothing picked
  up and no XP is lost. At the Vigil: resume at the start of the current phase (§6.12).
- Courtyard: the run ends (defeat results); items and XP kept.

---

## 6. Dungeon: the Ossuary of the Vigil

### 6.1 Structure and presentations

- An **expedition** = Descent d, floors 1 → 3, then the Vigil (Inc 3). Between floors: stairs → summary →
  Descend / Rest. **Rest** checkpoints the expedition at the next floor's entry and returns to the Chapel;
  Continue resumes there.
- **Footprint grid:** cells of 16 × 16 tiles. Floors 1–2: 5 × 4 cells; floor 3: 5 × 5 (the 2 × 2 Vigil block).
  Rooms occupy 1 × 1 or 2 × 1 cells; the Vigil 2 × 2. A template is ≤ its footprint and centred; a 2-wide lane is
  carved from each used door to the footprint edge. Adjacent footprints connect at shared edge centres.
- **Two presentations of the same `DungeonLayout`** (the sim director is identical):

| | **Chamber** (default from Inc 2) | **Floor view** (`floorView` flag) |
|---|---|---|
| World | One small World per room: `roomMap(layout, roomId)` | One World per floor: `floorMap(layout)` |
| Transition | Fade out 160 ms → `launchWorld` → fade in 220 ms; bake inside the black | Camera glide; doorways are open arches/doors |
| Render | Existing single-rectangle MapView path (≤ arena size) + ossuary rock surroundings | Sparse chunk bake (§6.10), edge walls bucketed per room, entity culling, room camera bounds |
| Risk | Proven on the phone (arena-size bake, `nextSoakLoop` swap) | New; must pass the device gate |

- **Device gate for the floor view** (data from the Inc 1 bake probe and an Inc 2 preview session, report v3):
  floor-entry bake (entry room + neighbours) ≤ 250 ms; any streamed chunk ≤ 4 ms on the frame it bakes; resident
  render textures ≤ 32 MB; frame p95 ≤ lab p95 + 1 ms; draw calls p95 ≤ 30; no frame > 50 ms at doors. Pass → the
  floor view may become default in Inc 3; fail by the Inc 3 integration day → it stays `preview`/`off` and moves to
  M3. The chamber presentation always remains as the fallback.

### 6.2 Room roles and per-floor quotas

| Role | Count per floor | Content |
|---|---|---|
| entry | 1 (main path index 0) | No enemies; arrival point |
| combat | ≥ 6 | Sealed encounter (§6.7); 1 per floor tagged `unlit` (dread: ambient −30 %, bell on entry, budget + 2) |
| elite | floor 1: 1 (main path ≥ 60 % depth); floors 2–3: 2 (one on the main path at 55–80 % depth, one on a branch) | 1 elite + escorts; sealed |
| treasure | 1, + 1 with 40 % | Branch leaves only; 1 chest each; 50 % a sealed guard pack (budget 4) |
| transit | 1–3 | Unsealed; 0–3 husk stragglers rising on entry; never two adjacent on the main path |
| font | 1 with 60 % (main path 40–60 % depth) | Ichor Font: refills flasks once |
| exit | floors 1–2: 1 (end of the main path) | Stairs |
| antechamber + boss | floor 3 (Inc 3): end of the main path | Antechamber (unsealed, a font) → the Vigil 2 × 2 |
| secret | exactly 1 | Reliquary; no doors; trapdoor link (§6.9) |

Regular rooms per floor: **12–15** (2 × 1 rooms count once; the secret is extra). Floor 3 before Inc 3: the exit is
the sealed Vigil gate ("The Vigil sleeps. Its door opens in a later build.").

### 6.3 Room template format (`src/content/dungeons/ossuary/rooms/*.ts`)

```ts
export interface RoomTemplateSrc {
  id: string;                       // 'oss.combat.crypt_a' (frozen, content-ids snapshot)
  roles: readonly RoomRole[]; cells: { w: 1 | 2; h: 1 | 2 };
  rows: readonly string[];          // even width and height, ≤ 16 × cells
  weight: number; minFloor: 1 | 2 | 3; rotate: boolean; mirror: boolean;
  tags?: readonly ('unlit' | 'ritual')[]; encounters?: readonly string[];
}
```

| Char | Meaning | Char | Meaning |
|---|---|---|---|
| `#` | wall / rock | `.` | floor (variants 1–4, seeded) |
| `,` | ritual slate (variant 5) | ` ` | outside: solid rock (never 4-adjacent to floor) |
| `D` | door socket: exactly the 2 centre tiles of an edge | `a`–`d` | pack spawn group |
| `E` | elite anchor | `C` | chest |
| `H` | trapdoor candidate (centre tile) | `F` | Ichor Font |
| `S` | stairs | `L` | ladder |
| `A` | secret arrival | `T` | tablet socket (Inc 4) |
| `@` | entry fallback | `Q` / `K` | choir alcove / boss start (Vigil) |
| `O` `B` `G` `R` `c` `X` `Y` `b` `n` | pillar, brazier (+light), gravestone, rubble, candles, sarcophagus, statue, bones, banner | `k` `f` `i` `*` `p` | bonepile, coffins, niche, light only, random theme prop |

Counts: Inc 2 ships **29** templates: entry 2, combat 1 × 1 × 9, combat 2 × 1 × 3, elite 3, treasure 3, transit 3,
font 1, exit 2, secret reliquary 3; Inc 3 adds antechamber 1 and Vigil 1. With rotation and mirror ≈ 200 variants.
Interior sizes for 1 × 1 cells: 10 × 10, 12 × 12 or 14 × 14.

### 6.4 Template lint and coverage (`tests/dungeon-templates.test.ts`, B)

For every template × rotation × mirror: rectangular rows, even dimensions, legal characters; door sockets are the
two centre tiles of an edge; one connected walkable region; every door pair connected; every socket on floor;
spawns ≥ 4 u from every door socket and ≥ 1.8 u from solid props; elite anchor ≥ 4 tiles from doors; chest,
trapdoor and stairs outside the door lanes (2 wide × 2 deep); ≥ 1 light (`B` or `*`); combat, transit and treasure
templates have ≥ 1 `H`; no outside tile 4-adjacent to floor; ASCII names. **Coverage:** every role × door-shape
class (dead end, straight, corner, T, cross) that the generator can request has ≥ 2 eligible (template,
orientation) choices (boss excluded).

### 6.5 Floor generation (`generateFloor(runSeed, descent, floor): DungeonLayout`, B)

1. Seed `hashString('oss:'+GEN_VERSION+':'+runSeed+':'+descent+':'+floor)`. Floor 3: reserve the 2 × 2 Vigil block
   in a random corner and its antechamber cell beside it.
2. **Main path:** self-avoiding walk of L = `rng.int(7, 9)` rooms from an edge cell; continue straight 40 %, turn
   60 %; depth-first backtracking on dead ends; up to 64 attempts. Floor 3 ends at the antechamber.
3. **Branches** from main-path indices 1..L−2 (weighted to the middle third), length 1–3, until R =
   `rng.int(12, 15)` regular rooms exist.
4. **Merges:** adjacent non-critical pairs become a 2 × 1 room with p 0.3, at most 2 per floor.
5. **Loop:** with p 0.3 one extra edge between adjacent rooms whose graph distance is ≥ 3; never touching entry,
   exit, antechamber, boss or secret.
6. **Roles** per §6.2. Fail if fewer than 6 combat rooms remain.
7. **Secret:** host = a combat, transit or treasure room with an `H` socket, not main-path index 0–1, a branch room
   with 70 %; the reliquary goes into a free cell (adjacency not required) with no door edges.
8. **Templates:** required door edges from the graph; pick by role, size and weight a (template, orientation)
   whose door-capable edges ⊇ required; ≤ 2 uses per floor; never the same template as a graph neighbour; unused
   sockets walled.
9. **Encounters** per room (§6.7) from `fork('enc:'+roomId)`.
10. **Validate** (§6.6); on failure retry with `fork('retry:'+k)` up to 20 times, then an authored fallback layout
    for that floor index (logged in the report). The sweep asserts 0 fallbacks.

```ts
export interface DungeonLayout {
  dungeonId: 'ossuary'; runSeed: number; descent: number; floor: number; areaLevel: number;
  genVersion: number; contentHash: string; hash: string;      // hash = golden layout hash
  cellsW: number; cellsH: number; rooms: RoomInstance[]; edges: Edge[];
  entry: number; exit: number; antechamber: number | null; boss: number | null; mainPath: number[];
  secret: { roomId: number; hostId: number; trapdoor: Vec2; arrival: Vec2; ladder: Vec2 };
}
export interface RoomInstance { id: number; templateId: string; role: RoomRole; cell: { cx: number; cy: number };
  cells: { w: number; h: number }; rot: 0 | 1 | 2 | 3; mirror: boolean; depth: number; critical: boolean;
  tags: readonly string[]; doors: PlacedDoor[]; spawns: SpawnSocket[]; elite?: Vec2; chests: { id: number; pos: Vec2 }[];
  font?: Vec2; stairs?: Vec2; tablet?: Vec2; encounter: EncounterPlan | null; marker: 'elite' | 'treasure' | 'stairs' | 'font' | 'boss' | 'unknown' }
export interface PlacedDoor { id: number; edge: 'n' | 'e' | 's' | 'w'; tiles: readonly [Vec2, Vec2]; to: number; sealable: boolean }
export interface Edge { id: number; a: number; b: number; kind: 'door' | 'secretLink' }
export function roomMap(layout: DungeonLayout, roomId: number): MapData;   // chamber presentation (+ dungeonLayout side table)
export function floorMap(layout: DungeonLayout): MapData;                  // floor presentation
export function dungeonLayout(map: MapData): DungeonLayout | undefined;    // WeakMap, like arenaLayout
```

### 6.6 Guarantees and reproducibility (C1)

`tests/dungeon-gen.test.ts` (npm test): named seeds 1–20 × floors 1–3 × Descents I and V. `tests/balance/dungeon-gen.sim.ts`
(npm run sim): 1 000 random seeds, and 10 000 seeds asserting zero fallbacks with the retry histogram. Every floor:
- 12–15 regular rooms, **exactly 1 secret** (C1 is read per floor; 20 seeds = 20 expeditions × 3 floors).
- Flood fill from the entry with the trapdoor link closed reaches every regular room, every spawn, chest, font and
  stairs socket and the exit, and does **not** reach the secret; with the link open the secret is reachable.
- The trapdoor host is off the main path's first two rooms; main path 7–9; quotas of §6.2 met.
- `roomMap` and `floorMap` succeed for every room; in-room flood fill connects all used sockets.
- Generation < 30 ms per floor in node (≤ 15 ms target on the phone, measured in report v3).
- **Determinism:** two calls give identical JSON. **Golden layout hashes** for seeds 1, 2, 3 × floors 1–3 change
  only with `GEN_VERSION`. Every template is used at least once across the 1 000-seed sweep.
- **`contentHash`** = hash of templates, recipe, encounter tables and generator constants, computed at boot.
  A checkpoint whose `genVersion` or `contentHash` differs from the running build takes the fallback in §8.5.

### 6.7 Encounters (`content/dungeons/ossuary/encounters.ts`)

- **Threat cost:** husk 1, gorehound 2, ash cultist 2, bone caller 3, grave knight 3; an elite adds 6.
- **Budget** per combat room: 1 × 1: `6 + 2 (f − 1) + ⌊(d − 1)/2⌋`; 2 × 1: × 1.6 rounded; `unlit` + 2. Elite room:
  1 elite (knight 50 %, cultist 20 %, gorehound 20 %, bone caller 10 %) + escorts of `5 + (f − 1)`. Treasure guard 4.
  Transit 0–3 husks.
- **Motifs** (weighted, floor-gated): husk choir (husks), knight's watch (1 knight + husks), pyre cell (cultists +
  husks, floor ≥ 2 for 2 cultists), hound run (gorehounds + husks), bone rite (caller + husks, floor ≥ 2). At most
  1 knight per room on floor 1, 2 on floor 3.
- **Waves:** budget ≤ 8 → 1 pack; > 8 → 2 packs; pack 2 rises when ≤ 2 foes remain or 12 s after pack 1. Spawns ≥ 4 u
  from the hero and from every door, via `spawn.ts` (`arrivalPoint`, rise styles from `TIER_DELIVERY.hollow`).
- Expected kills per floor [est]: floor 1 ≈ 40, floor 2 ≈ 50, floor 3 ≈ 60.
- Elites use the M1 elite rules (Ironclad/Frenzied, +150 % life, +60 % damage more, +20 % speed) on top of area scaling; `rank = 'elite'`.

### 6.8 Room runtime (`dungeon/director.ts`, B)

- `startDungeonRoom(w, start: RoomStart)` sets `director.mode = 'dungeon'`, places the hero (`entryFor(fromDoor)`,
  1.2 u inside the door, facing inward), installs interactables, restores ground items and killed spawns.
- **Activation:** hero ≥ 1.5 tiles past the doorway into an uncleared encounter room (chamber: on arrival + 0.6 s
  intro) → `roomEntered`; doors seal once their tiles are clear of bodies (0.4 s, `door_seal`, FX `interact/seal`;
  `map.solid = 1` on the door tiles, then `invalidateRoutes(map)`); pack 1 rises 0.6 s later; `phase =
  'fighting'`, `sealed = true`, `remaining` and `enemiesRemainingInWave` set.
- **Clear:** last foe dead and no arrivals queued → `roomCleared` (gather, opening urn if first), doors open,
  chests unlock, `checkpointSeq++`, `phase = 'intermission'`.
- **Re-entry** of a cleared room starts in `intermission` with its ground items.
- **Interactables** (side table `interactables(w)`, read-only for render; not Entities, no collision):
  chest/urn open within 1.2 u once the room is calm (`dropFrom`); font refills flasks once within 1.0 u; stairs
  trigger on stepping onto the 2 × 2 stair tiles; ladder/arrival as stairs; tablet on walk-over (Inc 4).
- **Exits:** stepping 0.6 u past the inner face of an open door gap while moving outward sets
  `dungeon.exit = { kind: 'door', … }`; the shell owns the transition and the checkpoint.
- Combat consumers stay valid because one encounter is active at a time: tokens, heavy lane, last stand.

### 6.9 Secrets

- The host room's `H` becomes a hidden trapdoor: tell = an ash drift decal, ember motes every 2 s, a hollow
  footstep sound within 1.2 u. Any hit carrying the `slam` tag (Sundering Slam, Ruinous Leap, Earthsplitter) whose
  centre is within **1.6 u** reveals it (`trapdoor_reveal`, FX `interact/reveal`, announce style `secret` "A
  hollow beneath the ash"). Stepping on it → `exit: trapdoor` → the reliquary (chamber swap; floor view: 0.3 s fade
  and camera snap). The ladder returns beside the trapdoor.
- Reliquary: secret chest (§4.1), a tablet socket (Inc 4), no enemies in Inc 2; from Inc 3 a 3-husk "ossuary
  keepers" pack on floors 2–3.

### 6.10 Mapping onto the existing sim and renderer

- **Doors and walls:** `MapData.wallMask` = the static wall layout (door tiles are floor). Doors toggle `map.solid`
  only (physics, LOS and projectiles read it live). `MapView`, `floorBakeKey`, decal seeds and `buildWalls` read
  `wallMask` when present, so a context-loss rebake during a sealed fight never bakes doors as walls. Door visuals
  come from `InteractableLayer` (bone portcullis).
- **Routing:** `invalidateRoutes(map)` in `enemies/route.ts` clears that map's BFS cache.
- **Targeting:** `selectTarget` filters to the hero's room and LOS (chamber: trivially true).
- **Chamber render:** `roomMap` is ≤ 28 × 28 tiles (≤ arena bake, 18–20 chunks at floor res 1.5). `planOuterZone`
  branches on `theme 'ossuary'` to a **rock plan** (`OUTER_ZONE_VERSION` 4; ring 6 u): stacked dark stone, bone and
  root veins, ember cracks, corridor stubs out of every door gap, fade to soot #1C1A1B (also the clear colour).
  An LRU of 2 bake keys covers backtracking (A → B → A).
- **Floor view render:** sparse chunk set = 512 pt chunks intersecting room rects dilated by 2 tiles, at floor res
  1.25; entry room + neighbours bake behind the floor fade; neighbours of the current room stream at ≤ 1 chunk per
  frame on frames with CPU < 6 ms; LRU of 16 chunks (≤ 26 MB [est]); walls only for wallMask tiles 8-adjacent to
  walkable, bucketed per room, only the current room and neighbours in `sorted` (≤ 300 sprites); `EntityLayer`
  skips rigs outside view + 3 u; camera bounds = current room rect ⊕ 1.5 u, union of both rooms in a door lane
  (the 7.5 u/s spring glides).
- **Theme:** `theme 'ossuary'`, ambient #2A2224 (unlit rooms −30 %), palette soot #1C1A1B / ash #5C5450 / rust
  #6B3A22 / ember #FF7A2A (ART §4.4).

### 6.11 Courtyard Spoils (Inc 1; `content/dungeons/courtyard.ts`, `dungeon/courtyard.ts`)

- The M1 arena map (`createArenaMap()`, unchanged) as one room: `courtyardRoom(map)` adapts `arenaLayout(map)`
  (rise points and gates = spawn sockets; the dummy alcove unused). Gates do not seal (the map edge is solid).
  The lab director never runs in this world.
- Area 2. Six encounters with budgets 5, 6, 7, elite (1 elite + 5), 8, 9 (≈ 35 kills [est]); 4 s between encounters
  (announce "The ash stirs"); opening urn after encounter 1; the Courtyard Reliquary chest after encounter 6.
  Run time ≈ 3–4 min [est].
- HUD room label "Ashen Courtyard · 3/6". Results: Spoils row, XP, level-ups, the 3-tap prompt, **Again** (1 tap).
- From Inc 2 it remains on the title as a secondary card (a short-session mode).

### 6.12 The Ashen Vigil (Inc 3; MASTER §5.1)

- **Lab rename first (W0, Inc 1):** lab wave 10 "The Ashen Vigil" → **"The Last Watch"**, its captain "Vigil
  Captain" → **"Watch Captain"**, victory text "The Last Watch is broken." Done before the lab golden hashes are captured.
- **Arena:** 2 × 2 footprint; template 26 × 26 interior: 6 rim braziers, 3 choir alcoves (`Q`), boss start (`K`).
  Entered from the antechamber; doors seal on entry.
- **Body:** Grave Knight rig, boss visuals (great-helm crest, banner cape, ember-lit blade), `visScale` 1.6
  (≈ 3 u tall, ≤ 40 % of screen height, ART §5); `rank 'boss'`; behaviour `boss_vigil`.
- **Stats [est, tuned by the curve harness to TTK 80 ± 20 s for the skilled bot at on-curve gear]:** life 10 ×
  knight life (1 200) × area life factor; poise × 3 (270); armour × 1.5 (45) × area armour factor; frontal guard
  half-angle 60°, reduction 50 % [M2 decision: *the knight's 80 % would make a 2-minute fight a wall*]; immune to
  Stun (Toll shocks instead), King's Betrayal "unseen" ignored.
- **Phase 1 (100–50 %):**
  - Shield Bash: light, 0.5 s wind-up, cone r 2.0, half-angle 45°, 0.6 × cleave damage.
  - Overhead Cleave: heavy, 1.0 s wind-up, line 3.2 × 1.2, knight cleave × 1.6 (elite captain).
  - Vigil Sweep: heavy, 0.9 s, half-angle 110°, r 2.6, 0.8 × cleave.
  - Choir: 3 husks every 12 s, max 6 alive; each alcove glows 1.0 s before.
- **Transition at 50 %:** 1.5 s invulnerable kneel, three bell tolls (`boss_bell`), braziers ignite one by one,
  banner "The Vigil rekindles" (style `boss`); choir husks alive at that moment crumble. A breather.
- **Phase 2 (50–0 %):** speed + 15 %; Overhead Cleave becomes a 2-hit chain (0.8 s apart, each telegraphed);
  **Ember lanes:** every 8 s two opposite braziers fill a lane 1.4 wide with a 1.2 s telegraph (gameplay danger
  palette, hatched edges, not the warm tell hue), burning ground 3 s (0.5 × cleave per second as fire, `dot`);
  **Ember Brand:** heavy, 1.1 s, 3 circles r 1.4 at the hero's positions 0.0 / 0.4 / 0.8 s ago, Burn 3 s; choir 2
  husks every 10 s, max 4.
- **Readability rules:** no heavy is started while the boss is outside a ±9 × 4.5 u box around the hero (no
  off-screen one-shots); heavy lane and tokens apply; decorative brazier light dims 30 % during any telegraph
  (STATUS issue 9); every attack ≥ 10 damage has a ground telegraph, wind-up ≥ 0.45 s, heavies ≥ 0.8 s
  (`tests/boss-data.test.ts`).
- **Boss bar:** 360 × 10 pt top centre (replaces the room label): name 13 pt, 50 % marker, lagging chunk
  (`laggingBar.ts`), 3 pt poise sub-bar, "BROKEN" for the 2 s punish window.
- **Checkpoint:** phase start state (boss life 100 % or 50 %, hero carry at phase start) saved at entry and at the
  transition; app kill or death resumes at the phase start (MASTER §9).
- **Rewards:** §4.1 Vigil row, Legendary anchor (§4.6), XP 150 × area XP factor, unlocks the next Descent; results
  screen "The Ashen Vigil is broken" with best find.

---

## 7. UI and UX (DOM menus; PixiJS world)

### 7.1 Touch rules

- Reference 874 × 402 pt landscape, insets 62 / 62 / 21 → usable ≈ 750 × 370 pt. Every target ≥ 44 pt.
- No long-press-only or drag-only actions; no double-tap. Destructive actions use the `armed.ts` two-press.
- `touch-action: manipulation`, `-webkit-touch-callout: none`, `user-select: none` on menus.
- One-handed: everything in select → compare → act sits in the right ≈ 380 pt (mirrored when `leftHanded`); the
  left side is read-only.
- Layout logic lives in pure `ui/items/layout.ts`, tested DOM-free; DOM is exercised by smoke and `ui-preview.html`.

### 7.2 Title, Chapel and flows

- **Title:** cards per §1.1; a hero chip (Lv, XP bar, bag n/40) once a hero exists; build id footer unchanged.
- **Chapel** (DOM, `ChapelScreen`): hero card left (read-only); right column: **Descend / Continue** (56 pt
  primary; the Descent picker I–V with area ranges, default = last chosen), Inventory, Forge (Inc 2), Stash
  (Inc 4), Journal (Inc 4); footer: last expedition summary and `saveHealth`.
- **Pause (dungeon/courtyard):** Resume · Inventory · Floor map (Inc 2) · Settings · How to Play · Copy playtest
  report · Abandon (armed). Sandbox and DPS meter hidden. The sim pauses while any menu is open (inventory included).
- **Stairs summary:** items by rarity, XP gained, best find; **Descend** / **Rest at the Chapel** (bottom right).

### 7.3 HUD (E; `pointer-events: none` except the controls layer)

| Position | Element |
|---|---|
| Top-left | Vitals; a 3 pt XP bar beneath; level seal shows the hero level, pulses on level-up |
| Top-centre | Room label "Ossuary · II · Floor 2 · 7/14" (courtyard "Ashen Courtyard · 3/6"); while sealed a seal icon and "5 remain"; boss bar replaces it in the Vigil |
| Top-right | Target frame (shifted by `--hud-clear-r`), then the **bag control**, then pause |
| Under top-centre | Pickup toasts: ≤ 3, 2.5 s, `pointer-events: none`; rarity colour + frame-shape sprite + ▲ / ▲▼; Commons collapse "+3 items"; currency "+12 Grave Ash" |
| Edge arrows | Current-room foes when ≤ 3 remain (M1 rule); after a clear also Rare+ ground loot in the room, in rarity colour |

**Bag control** (input layer, F; `ControlId 'bag'`): a circle the size of pause, `PAUSE_MARGIN` beside it on the
inner side, mirrored; badge = unseen Magic+ count, dot in the best unseen rarity's colour, "!" when full. Tap opens
the inventory (paused) with the newest unseen Magic+ item preselected. A layout test asserts it never overlaps the
ability arc, the joystick ghost or the attack cluster at control scales 0.8–1.3 on 874 × 402 and 852 × 393.

### 7.4 Inventory (E; `InventoryScreen`)

```
| doll 2×5 (44 pt cells) | bag 8×5 (44 pt cells, 4 pt gaps ≈ 380 × 236) | detail 240 pt: tooltip ↑ · vs equipped · [EQUIP 140×52] [Salvage] [Junk] [★] |
 header 40 pt: wallet (Ash · Embers · Tears) · filter chips All / Weapons / Armour / Jewellery / New · Sort · Salvage junk (n) · ✕ (44 pt)
```
- **Two taps:** tap a bag cell → selected, tooltip and compare shown (tap 1) → **Equip** (tap 2); the replaced item
  takes the vacated cell. Bag control → inventory opens with the newest unseen Magic+ preselected, so a fresh
  upgrade is also bag + Equip.
- Rings: Equip replaces the ring with the lower Strike + Toughness; a secondary "Other ring" button; compare shows both.
- Two-handers compare against weapon + off-hand together and show "Unequips: <off-hand>".
- Doll slot tap → selects the equipped item (Unequip appears, except the weapon) and filters the bag to that slot.
- Items above the hero's level: red bar, Equip disabled with "Requires Lv N".
- **Grid markers:** ▲ green = clear upgrade (Strike or Toughness ≥ +3 % and neither below −3 %); ▲▼ amber = mixed
  (a decision); ember dot = unseen; red bar = level unmet; skull = junk; ★ = favourite.
- **Strike** (pure, `sim/items/estimate.ts`, no RNG): mean damage per second of the full Grave Cleave combo
  (× 1.00 / 1.05 / 1.80) × attack speed × (weapon average + added average) × the real attacker pools × Wrath at
  50 Rage × crit expectation, against a Grave Knight of the current area (armour 30 × area factor, not staggered,
  resistances 0). **Toughness:** effective life = life ÷ (1 − mitigation), mean of a reference area knight
  Overhead Cleave (physical) and a reference ember bolt (fire). Definitions behind an "i" button in the hero card.
- Compare is computed on open, cached by (loadoutVersion, uid); ≤ 0.1 ms per item; first open ≤ 100 ms, later
  ≤ 30 ms; cells built once and updated in place; no `backdrop-filter`; `MenuNavigator` works unchanged (real `<button>`s).
- **Recovered row** (only when `HeroDoc.recovered` is non-empty): items saved from a version mismatch (§8.5);
  "Take" moves one to the bag.

### 7.5 Tooltip (C4; pure model `sim/items/describe.ts` [A], strings `ui/items/tooltip.ts` [E]; snapshot tests)

```
Grave-forged Rusted Greatsword of Slaughter                    MAGIC (grave blue, single notch)
Two-handed · Iron · Item level 6 · Requires Lv 3
Weapon damage 13–22 (avg 17.5) · 1.00 attacks/s · reach 2.3
Implicit  Area of effect +8 %        Drawback  Stagger power −5 %
───
Grave-forged      T5   +27 % weapon damage (this item)   [20–33 ×1.3]
of Slaughter      T5   +0.09 critical multiplier         [0.07–0.10 ×1.3]
───
Sockets ○ ○ (no glyphs found yet)   Marks 6/6   Enhance +0
vs equipped Rusted Greatsword:  Strike +11.2 %  Toughness +0.0 %  ▲
Found · Ossuary II, floor 2 · elite · area 6 · Lv 5 · 12:41
```
- Values 13 pt; ranges and tiers 11 pt at ≥ 4.5 : 1 contrast; nothing rounded away (decimals follow `step`).
- Legendary power text with rolled values and ranges "Thunder deals 142 % [120–160]", every cooldown, lore in
  italics. Veiled items show only "Veiled relic · Legendary".
- Rarity colours (ART §4.3): Common #C8C2B4 plain; Magic #6F8FD8 single notch; Rare #E3C35A double notch;
  Legendary #E07A2A flame crest; Mythic #E8E0FF with rim #C2304A, broken halo. Shape always accompanies colour.

### 7.6 Ground loot presentation (D; `render/loot/LootLayer.ts`)

| Rarity | Ground | Light | Label |
|---|---|---|---|
| Common | Icon pip | — | after a clear only |
| Magic | 0.5 u blue ground-ring pulse | — | after a clear only |
| Rare | 1.8 u gold beam, double-notch cap | r 1.6 | compact during encounters |
| Legendary (veiled) | 3.6 u ember beam, flame crest, 1.2 s pulse | r 2.6 | "Veiled relic" |
| Mythic (veiled) | 4.0 u pale-void beam, crimson rim, broken-halo cap | r 3.2 | "Veiled relic" |

- Labels: BitmapText `FONT_LABEL` 12 pt (Large 15 pt), rarity colour, 10 pt frame-shape sprite, plate
  rgba(12,10,11,0.72) radius 4, ≤ 150 pt wide (ellipsis, base name first), anchored 18 pt above the item.
- **During a sealed encounter:** only Rare+ labels, compact (shape + base name); Magic and Common only glint/pip.
  After the clear: every unfiltered label.
- Placement in priority order (rarity, then distance), ≤ 3 nudges of label height + 2 pt; ≤ 12 labels, then a
  "+N" badge; recomputed only when `LootView.version` or the camera moved > 4 pt.
- Labels inside control hulls or HUD bands fade to 30 % and are not hit-testable there.
- Beams and glints share one texture page (one batch); ≤ 8 loot lights (inside `MAX_LIGHTS` 160). `reducedFlashes`
  disables pulses. Pooled sprites; no per-frame allocation.

### 7.7 Drop feedback (information is never carried by haptics alone)

| Event | Sound | Haptic | Light / FX |
|---|---|---|---|
| Common / Magic drop | soft clatter / glint (`loot_drop_common/magic`) | — | glint / ring |
| Rare drop | two-note chime | light, best effort | beam + light |
| Legendary/Mythic drop (veiled) | low bell + rising shimmer; ambience ducked −3 dB for 0.6 s | medium, best effort | ember / void beam |
| Gather | `loot_gather` cascade, 1 per 0.05 s, rising pitch | — | icons fly to the bag control (0.6 s), badge pops |
| **Reveal ceremony (1.2 s)** | `loot_reveal` bell + choir swell | **heavy, fired synchronously inside the tap's pointerdown** (tap pickup; `TouchController` → `host.hitLoot` returns `veiled` → `haptics.press('heavy')`); medium best effort on walk-over | beam collapses 0.25 s → bloom r 4 u for 0.4 s (capped by `reducedFlashes`) → label unveils → banner "<name> · Legendary · <base>" (style `loot`, 2.0 s; during an encounter a small banner that never covers 3 u around the hero) |
| Level up | `level_up` anvil + chord | medium | banner "Level 5", full heal |

No hit-stop or shake is ever used for loot. The sim never pauses for the ceremony.

### 7.8 Stash (Inc 4; Chapel only)

6 tabs × 48 (8 × 6 cells of 40 pt = 344 × 260) beside a compact bag (8 × 5 of 36 pt) and a 200 pt detail
sheet; select → "To stash" / "To bag" (bottom right) = 2 taps. Search chips: family, stat, tag, plus a text field.
A 7th tab unlocks at 50 % journal completion (cosmetic per ITEM_DESIGN §9).

### 7.9 Forge (Chapel; Inc 2 Salvage + Enhance, Inc 4 Socket + Seal)

Tabs Salvage · Enhance · Socket · Seal sharing the item grid; exact before/after values, cost and wallet always
shown; button bottom right.
- Salvage: "Select junk", "Select all Commons"; armed `Salvage 7 → +31 Ash · +1 Ember`; favourites excluded.
- Enhance +1…+10: cost `10 × n² Ash` plus `(n − 5)` Embers from +6 (+1: 10 · +5: 250 · +10: 1 000 Ash + 5 Embers;
  +0 → +10 total 3 850 Ash + 15 Embers); never fails; +3 % base and implicit per level; +10 adds the Hallowed rim (cosmetic).
- Socket / Seal per §3.9; Seal lists every check (grain, category, sockets = glyphs, rarity) and the irreversible warning.

### 7.10 Journal v1 (Inc 4)

Tabs Bases · Affixes · Glyphs & Verses · Named · Bestiary; silhouettes with source hints until found; affix families
show the best tier seen. Completion denominator for M2 = 46 bases + 62 families + 5 glyphs + 4 Verses + 15 named
items + 6 bestiary entries (5 archetypes + the Vigil) = **138**. Data is recorded from Inc 2; the screen ships in Inc 4.

### 7.11 Results screen and the 3-tap prompt (E; every courtyard run and expedition end)

- Rows: time, rooms/encounters cleared, kills, damage dealt/taken, items by rarity (icons), best find, XP and levels gained.
- **Prompt (optional, skippable, ≤ 3 taps):** (1) **Best find** — tap one of the 3 best items, or skip; (2)
  **Excitement** — 5 pips 1–5; (3) **Again** / **Rest** — the actual navigation buttons, so "one more run" is
  recorded as behaviour. Stored in the report (§9) as `PromptAnswer`.

### 7.12 Settings additions (data-driven `SETTINGS_GROUPS`, new "Loot" tab)

Labels size; gather on clear; walk-over pickup; hide Commons below ilvl (stepper 0–20, "Set to my level − 3");
hide Magics below ilvl. Device tests tab: Preview features (§2.6), Dungeon bake probe (§9), Storage (usage per key,
"Delete old playtest reports"), Export/Import save (Inc 4).

### 7.13 Save-failure UX

`SaveStore.save()` returns false on quota, private mode or a refused write. Then (`ProfileService.saveHealth =
'failing'`):
- a small "Not saved" seal on the HUD top band, the Chapel footer and the inventory header (non-blocking);
- the operation whose **destination** write failed is rolled back in memory and a toast says "Could not save —
  storage is full or blocked. Nothing was changed." (§8.4 write order makes this exact);
- irreversible operations (salvage, seal) are disabled with that reason while failing;
- every safe point retries; on success the seal clears; Device tests → Storage offers to delete old reports.

---

## 8. Persistence

### 8.1 Stores (all `SaveStore`: A/B slots, checksum, migrations)

| Key | Doc | Version | Written | Worst case (chars, one slot) |
|---|---|---|---|---|
| `hc.settings` | Settings | **1** (additive keys) | debounced 400 ms (unchanged) | 1 K |
| `hc.records` | LabRecords | 1 (unchanged) | lab run end | 1 K |
| `hc.reports` | reports | 1 (unchanged format) | run end, pause, hidden, copy | **≤ 300 K total** (oldest dropped first; the 3 newest always kept) |
| `hc.account` | AccountDoc | 1 (Inc 1) | salvage, currency, journal, records; safe points | 20 K |
| `hc.hero.<heroId>` | HeroDoc | 1 (Inc 1) | pickup batches, equip, level, ledger; safe points | 50 K (70 items) |
| `hc.run.<heroId>` | RunDoc | 1 (Inc 2) | room clear, door, stairs, boss phase, pause, hidden | 30 K (40 ground items) |
| `hc.stash` | StashDoc | 1 (Inc 4) | stash change (Chapel only) | 190 K (336 items) |

Worst-case item ≈ 650 chars; total worst case ≈ 1.2 M chars across both slots. Non-SaveStore keys: `hc.preview`
(§2.6), existing `hc.ui.installHintDismissed`, `hc.swReloadAt`, `hc.debug.noGovernor`.

### 8.2 Document schemas (`src/meta/types.ts`)

```ts
interface HeroDoc { heroId: string; classId: 'revenant'; createdAt: number; level: number; xp: number; playSec: number;
  equipped: Partial<Record<EquipSlot, ItemInstance>>; bag: (ItemInstance | null)[] /* 40 */; recovered: ItemInstance[] /* ≤ 20 */;
  loadout: { primary: string; slots: (string | null)[] };   // array, not a tuple: an M4 ultimate fits
  ledger: LootLedger;
  progress: { descentsUnlocked: number; vigilKills: number[] /* per Descent */; floorsCleared: number; runs: number; deaths: number };
  firsts: { magicSec?: number; rareSec?: number; interestingRareSec?: number; legendarySec?: number } }  // C2 evidence
interface AccountDoc { heroes: { id: string; classId: ClassId; level: number }[]; activeHero: string | null;
  wallet: Record<CurrencyId, number>; glyphs: Partial<Record<GlyphId, number>>; forgeRng: number;
  journal: { bases: Record<string, 1>; affixBest: Record<string, number>; glyphs: Record<string, 1>; verses: Record<string, 'tablet' | 'experiment'>;
             named: Record<string, number>; bestiary: Record<string, number>; bosses: Record<string, { kills: number; firstAtSec: number; bestSec: number }> };
  removedUids: string[] /* ring of 64, for reconcile */; stashTabs: number;
  records: { courtyardRuns: number; expeditions: number; fastestExpeditionSec: number | null; deepestDescent: number } }
interface RunDoc { dungeonId: 'ossuary'; genVersion: number; contentHash: string; presentation: 'chamber' | 'floor';
  runSeed: number; run: number; attempt: number; descent: number; floor: number; areaLevels: number[];
  rooms: { cleared: number[]; visited: number[]; chestsOpened: number[]; fontsUsed: number[]; secretRevealed: boolean };
  current: { roomId: number; fromDoor: number | null; killedSpawns: number[]; bossPhase?: 1 | 2 };
  ground: GroundSnapshot[]; carry: HeroCarry; stats: ExpeditionStats; playSec: number; startedAt: number }
interface StashDoc { tabs: (ItemInstance | null)[][] }
```

### 8.3 Migrations and compatibility

- **Settings stay at SaveStore version 1** [M2 decision: *SaveStore treats a higher version as written by a newer
  build, so a v2 slot would put a cached or rolled-back M1 build into read-only defaults*]. New keys are additive;
  `sanitizeSettings` fills them from `DEFAULT_SETTINGS` and drops unknown keys. This *is* the M1 → M2 settings
  migration (C6 "M1 settings migrate"), recorded in ARCHITECTURE.md with the rule "additive Settings keys never bump
  the version; a breaking change bumps to 2". Tests: real M1 slot strings load with every M1 value preserved and new
  keys defaulted; a frozen copy of the M1 schema reading an M2-written slot keeps every M1 value (rollback).
- **Fixtures:** W0 captures real M1 `hc.settings` / `hc.records` / `hc.reports` slot strings
  (`tests/fixtures/saves/m1/`). Each increment's integration commits `tests/fixtures/saves/inc<N>/` (every store at
  worst case and at a typical state); every later build loads all earlier fixtures (`tests/persist-chain.test.ts`).
- **Items:** content changes bump `ITEM_DATA_VERSION` with a pure migration in `persist/itemMigrations.ts`. Content
  ids are frozen by `tests/fixtures/content-ids.json` (`tests/content-ids.test.ts`): removing or renaming an id
  without a migration fails. An unknown base, family or named id is preserved raw and shown as "Unrecognised relic"
  (no stats), never deleted.
- Every new doc schema change bumps its version with a migration (AGENTS.md).

### 8.4 Write order, safe points, reconcile

- **Safe points only:** room clear, door/stairs/trapdoor transition, boss phase start, menu open/close, Chapel
  actions, `pagehide` / `visibilitychange` (always, even mid-encounter). Never inside an encounter frame otherwise.
- **Destination before source:** pickup → hero, then run · salvage → account (wallet + `removedUids`), then hero ·
  stash move → stash, then hero · version-mismatch rescue → hero (`recovered`), then run. If the destination write
  fails, nothing is written and the in-memory change is rolled back (§7.13).
- **`reconcileProfile(account, hero, stash, run)`** (pure, on every load): a uid in stash and bag/equipped keeps the
  stash copy; a uid in bag/equipped and `run.ground` drops the ground copy; a uid in `removedUids` is removed
  wherever it is; a duplicate inside one doc keeps the first.
- **`tests/persist-crash.test.ts`:** fault-injected storage fails after write k for every k and every operation;
  asserts no item lost, no item duplicated, currency counted exactly once.

### 8.5 Resume (C6; MASTER §9 "resume to the same room within 2 s")

- Continue → regenerate the floor from `runSeed` (generation ≤ 15 ms) → `roomMap` → place the hero at
  `current.fromDoor` → killed spawns stay dead, cleared rooms cleared, ground items restored, carry applied.
  Smoke asserts first gameplay frame ≤ 2 s after the tap (headless) and report v3 logs it on the phone.
- **Version mismatch** (`genVersion` or `contentHash` differs): the floor is regenerated fresh at its entry
  chamber with a notice "The Ossuary shifted while you were away"; ground items move to `HeroDoc.recovered`;
  hero, items and ledger are untouched.
- Keyed loot (§2.7) + persisted `killedSpawns` + the `attempt` counter: a resumed room never re-drops; a crash
  before a checkpoint re-drops exactly the same items (same keys); a death rolls fresh ones.

### 8.6 Quota and the IndexedDB decision

- `tests/persist-quota.test.ts` gates each increment: all stores at worst case, both slots, reports at their cap,
  ≤ **2.0 M** UTF-16 characters (WebKit's localStorage budget ≈ 2.5 M).
- **IndexedDB: not in M2** [M2 decision]. *Reasons: worst case ≈ 1.2 M chars fits; the synchronous API fits the
  `pagehide` flush (IndexedDB transactions do not reliably finish during iOS `pagehide`); `SaveStore` is tested.*
  Revisit when any single doc exceeds 512 K chars, the total exceeds 2.0 M, or a measured save exceeds 8 ms on the
  phone; the plan then is an async IndexedDB backend with localStorage kept as the `pagehide` journal.
- `navigator.storage.persist()` is already requested. Safari-tab testers can lose data after 7 days without a visit
  (Home Screen apps are exempt): the install hint and Export (Inc 4) mitigate.

### 8.7 Dev namespace and debug runs

- Debug parameters (`?forceDrop=<rarity>`, `?courtyardSeed=N`, `?dungeonSeed=N`, `?descent=N`, `?floor=N`,
  `?bossPhase=2`, `?heroLevel=N`, `?revealSecret=1`) run on an **in-memory hero** by default, with a "Debug — not
  saved" banner and the report flag "debug drops: yes".
- `?devSave=1` uses real persistence under the key prefix **`hc.dev.`** so smoke can exercise reload and resume.
  The owner's `hc.*` hero is never read or written by a debug run.

### 8.8 SaveStore write path (C)

`SaveStore` caches its slot state (newest seq, target slot, newer-build slots) after the first load and writes one
encoded document per save; it re-reads both slots on `visibilitychange → visible` and after a failed write. Existing
`tests/save.test.ts` stays green; new tests cover the cache, an external edit between saves, and the newer-build rule.

---

## 9. Telemetry and playtest report v3 (F; `REPORT_VERSION 3`)

M1 sections unchanged for lab runs. Added for courtyard and expeditions (≤ 60 000 chars per report; decision log ≤ 20 lines):
```
**Run** Ossuary · Descent I · floor 2/3 · area 3 · chamber 9/14 · presentation chamber · hero Lv 4 (812 xp) · resumed: yes (chamber 6, 1.4 s to playable) · debug drops: no
#### Rooms   | floor | room | role | template | clear s | kills | dmg taken | flasks | drops C/M/R/L | swap ms | bake ms |
#### Loot    | source | rolls | C | M | R | L | My | Ash | Embers | glyphs |
firsts: Magic 0:41 · Rare 3:12 · interesting Rare — · Legendary — · pity n 61 · anchors rare 24:10 / legendary hidden
pickups walk 9 · gather 14 · tap 3 · tap-through 1 (reveals 0) · drop→pickup p50 6.2 s · Rare+ left 0 · filtered 4 · bag full 0
#### Inventory  opens 4 (bag 3 · pause 1) · open time 1:52 · viewed 11 · equips 3 · taps bag→equip p50 2 / max 4 · dead taps 1 · salvaged 6 (+19 Ash)
Decisions: 2:58 equipped Rare Kettle Hat (ilvl 3) over Magic Hollow Hood — Strike +0.0 % · Toughness +6.1 % · mixed
#### Saves     autosaves 9 · max write 2.1 ms · hero 14.2 K · run 3.1 K · account 1.2 K · failures 0
#### Render    floor/chamber bake p50/max 120/198 ms · swap max 212 ms · textures ≈ 23 MB · draw calls p95 24 · transition max frame 31 ms
#### Prompt    again yes · excitement 4 · best find <name>
```
- **Taps bag→equip:** UI pointer-downs from the bag press (or the first selection) to Equip. **Dead taps:** inventory
  pointer-downs that hit no control.
- **Decision logged when:** an equip or dismiss follows viewing mixed deltas; the hero enters an optional branch after
  the exit was seen; the hero salvages a Rare+, enhances or sockets; the stairs prompt is answered Descend vs Rest.
- **Bake probe** (Inc 1, Device tests → "Dungeon bake probe", D + F, ≈ 10 s): bakes a 28 × 28 chamber and an
  80 × 64 sparse 13-room floor at floor res 1.5 / 1.25 / 1.0, 3 times each, plus one world swap; reports ms
  (median/max) and estimated RenderTexture MB into the next report. It feeds the §6.1 gate.
- The report says "rates provisional" until the harness passes C2.

---

## 10. Performance budgets (iPhone 17 Pro, 60 Hz; verified through report v3 on the device)

| Measure | Budget | Note |
|---|---|---|
| Frame rate | 60 fps sustained; frames > 25 ms ≤ lab rate | pacer fix 456142f |
| Shell CPU per frame p95 | ≤ 5 ms in dungeon/courtyard (lab ≈ 3 ms) | |
| Sim step p95 | ≤ 1.5 ms (lab ≈ 1.0) | ≤ 20 bodies per chamber |
| Draw calls p95 | ≤ 30 (lab 17) | beams/glints one page; labels one font page |
| Chamber bake | ≤ 250 ms inside the black fade | LRU 2 |
| Floor view: entry bake / streamed chunk / textures | ≤ 250 ms / ≤ 4 ms per frame / ≤ 32 MB | §6.1 gate |
| Transition max frame (outside the fade) | ≤ 25 ms | |
| Floor generation | ≤ 15 ms on the phone (< 30 ms node) | |
| Save at a safe point | ≤ 4 ms measured; never mid-encounter except `hidden` | §8.8 |
| Inventory first open / later | ≤ 100 ms / ≤ 30 ms; compare ≤ 0.1 ms per item | |
| Per-frame allocation | none in LootLayer, labels, interactables, HUD, culling (pooled) | |
| Gather cascade max frame | ≤ 25 ms | |
| Icon painting | lazy, ≤ 4 ms slices while idle; cached | |
| Resume to playable | ≤ 2 s after Continue | |
| Service-worker precache growth | ≤ 1.5 MB (manifest icons, if Q1 = yes) | |

---

## 11. Art and audio

### 11.1 Icon seam (D)

- **`ProceduralIcons`** (always present; the default unless Q1 = yes): Canvas2D painters per category with
  per-family parameters (blade length, head shape, strap count), grain palette, tier numeral; reuses
  `render/paint/canvas.ts`; painted lazily at 120 px (40 pt at DPR 3) and cached. Glyph icons (Inc 4) procedural.
- **`ManifestIcons`** (flag `manifestIcons`, only after the owner's yes, Q1): the 46 committed tier-I PNGs, moved by
  W0 to `public/icons/items/base/<NN>-<slug>.png` (so the Vite build copies them and the service worker precaches
  them; the contact sheet stays in `art/`), listed in `content/items/iconManifest.ts`. Any missing key, failed load,
  named item crest, glyph and the single-file build (`dist-single` has no `public/`) fall back to procedural per key.
- **Display size:** the icon art box is **40 pt** everywhere in M2 (120 device px), so 128 px sources are never
  upscaled [M2 decision: *a 64 pt detail icon would upscale the 128 px art*]. Bag cells are 44 pt (art box + frame).
- **Rarity frames** are CSS (shape + colour, §7.5), never baked into icons. Named items in M2 = base icon + CSS crest.
- **Honesty:** STATUS lists procedural icons as "procedural placeholder" and manifest icons as "generated
  (OpenRouter, logged), integrated in M2, known issues: …". ASSET_MANIFEST status moves to `integrated` only when shipped.
- **No new OpenRouter spend in M2** without a new explicit owner approval; dungeon art, beams, labels, props, rig
  parts and the boss are procedural.

### 11.2 Procedural art workload (D)

- Inc 1: LootLayer (beams, glints, pips, labels, gather flight), urn and courtyard chest views, level-up FX, icons, bake probe.
- Inc 2: Ossuary floor tiles (≥ 4 variants + slate), rock plan, props (bonepile, coffins, niche, altar + existing),
  bone portcullis door, trapdoor, ladder, stairs, chest, font, door markers (skull elite, chest treasure, stair, flame
  font, "?" unknown), unlit-room treatment; rig parts for the Revenant: Grave Maul, Watch Halberd, Scrap Plate,
  Studded Jack, Bucket helm, Kettle Hat (other items keep the Hollow look; STATUS says so).
- Inc 3: Vigil presentation (crest, banner cape, ember blade), brazier rekindle, ember lanes, veil and reveal FX, power FX.
- Inc 4: glyph icons, seal FX, Forge visuals.

### 11.3 Audio (F)

Recipes for every new `SfxId` (§2.3) in `audio/synth/recipes/{loot,dungeon,forge,boss}.ts`; `combatIntensity` dungeon
branch (exploring vs encounter); ambience reuses the crypt bed with `amb_bell` tolls in unlit rooms and the Vigil.
Every recipe is procedural and listed in ASSET_MANIFEST as `procedural-placeholder`.

---

## 12. Tests, determinism and CI

### 12.1 Seed and wall-time policy

- Every statistical test uses a **pinned seed** and a fixed tolerance, so it is deterministic (pass or fail, never flaky).
- `npm test` (vitest.config in vite.config.ts) total wall time ≤ **120 s** on CI; any single M2 test ≤ 10 s. Long
  sweeps live in `vitest.sim.config.ts` (`npm run sim`), which never gates a deploy.
- Integration runs `npx vitest run` **three times** consecutively; any flake is a P1.

### 12.2 Lab and boundary guards (W0)

- `tests/lab-golden.test.ts`: lab world hashes (`tests/helpers/simHash.ts worldHash`) at 10 / 30 / 60 s for seeds
  1, 2, 3 × Hollow / Risen / Ascendant with a fixed scripted bot, captured after the W0 rename and XP data change. Any
  change must be justified in its PR and re-captured by the lead only.
- `tests/loot-combat-isolation.test.ts`: a dungeon world with and without the loot runtime gives an identical combat
  hash and `world.rng.state` (hero without status-chance stats).
- `tests/arch-boundaries.test.ts` (§2.1), `tests/content-ids.test.ts`, `tests/content-names.test.ts`,
  `tests/content-docparity.test.ts` (parses ITEM_DESIGN §3/§4 tables and GAME_BALANCE §7 and compares ≈ 700 numbers
  with content data; M2 overrides listed explicitly).

### 12.3 Suite catalogue

| Suite (file) | Owner | Config | Covers |
|---|---|---|---|
| `loot-roll` | A | test (χ² 100 k rolls/source, ≤ 3 s) | cascade vs §8.2 at area 40 and M2 areas, eligibility gates, floors |
| `affix-eligibility` | A | test | every category × rarity × ilvl 1–19, 2 000 rolls: no illegal family, groups, caps, tier ranges, steps, Magic × 1.3 |
| `item-determinism`, `item-stats`, `item-describe`, `estimate` | A | test | same key → same JSON; 10⁶ keys unique; §3 table values at i1/i12/i19 ±0.1; snapshots of 40 fixed items; no RNG in compare |
| `tf`, `pity`, `anchors`, `interesting`, `essentials` | A | test | §8.3 table; ramp/hard pity/reset; played-time anchors fire once; TF touches nothing else |
| `powers/<id>` × 15, `powers-safety`, `hit-hooks`, `verses/<id>` × 4 | A | test | §3.8 template |
| `loot.sim` (1 000 players), `loot-ci` (200 players) | A | sim / test | §4.13 |
| `dungeon-templates`, `dungeon-gen`, `dungeon-director`, `dungeon-secret`, `dungeon-resume`, `enemies-area`, `boss-data`, `boss-script` | B | test | §6 |
| `dungeon-gen.sim` (1 000 + 10 000 seeds), `dungeon.sim` (bots through rooms, 64 seeds × Descent), `boss.sim` | B | sim | §6.6, pace calibration, Vigil TTK |
| `hero-parity`, `hero-loadout` (property), `xp-curve`, `hero-carry` | C | test | §3.5, §5 |
| `meta-inventory`, `meta-forge`, `meta-stash`, `meta-journal`, `reconcile`, `persist-*` (hero, account, run, stash, chain, crash, quota, size, settings-m1, savestore-cache) | C | test | §8 |
| `curve.sim` | C | sim | §5.3 |
| `render-loot-layout`, `render-rockplan`, `render-sparse-plan`, `render-walls`, `render-icons` | D | test | label placement, ≤ 12 labels, hit rects ≥ 44 pt; chunk plans; walls from wallMask |
| `ui-tooltip`, `ui-compare`, `ui-inventory-layout`, `ui-prompt`, `ui-hud-dungeon` | E | test | DOM-free models and layouts at 874 × 402 and 852 × 393, mirrored |
| `input-bag-layout`, `input-tap-through`, `app-session`, `app-features`, `telemetry-v3`, `audio-routing-m2` | F | test | §2.5, §2.6, §4.10, §7.3, §9 |

### 12.4 CI (W0)

- `.github/workflows/pages.yml` build job: `npm ci` → `npm run typecheck` → **`npm test`** → `npm run build` → upload.
  A failing test blocks the deploy.
- A separate `smoke` job (pinned Playwright Chromium installed in the job, `NODE_PATH` set) runs `npm run smoke` on
  every push to main; `continue-on-error: true` in Inc 1; it becomes a required predecessor of deploy from Inc 2 if
  its Inc 1 runs showed < 1 flake in 20.

### 12.5 Smoke additions (F; all M1 passes unchanged)

1. **Spoils** (iPhone landscape touch, `?devSave=1&courtyardSeed=7&forceDrop=rare`): title → Courtyard Spoils →
   kill → a beam and a label are drawn → label tap (right zone) picks up → bag control → Equip with ≤ 2 taps after
   the bag → `player.stats` changed → reload → item still equipped; tap-through and in-zone encounter tap assertions;
   bag circle clear of the arc at scales 0.8 / 1.0 / 1.3; lab pass with the old selectors.
2. **Ossuary** (Inc 2, `?devSave=1&dungeonSeed=7`): Descend → clear chamber 1 (doors open, gather) → walk a door
   (fade screenshots) → `?revealSecret=1` trapdoor → ladder back → stairs → reload mid-chamber → Continue → same
   chamber id within 2 s → forced context loss in a chamber (rebake keeps doors as doors).
3. **Vigil** (Inc 3, `?devSave=1&bossPhase=2`): phase 2 reached, ember lane telegraph filmed, death → phase-start resume.
4. **Forge/stash** (Inc 4): enhance, socket, seal (two-press), stash move, export/import.

---

## 13. Owner questions (only the blocking ones; each has a default)

| # | Question | Needed by | Default if no answer |
|---|---|---|---|
| Q1 | "May the 46 committed generated item icons (logged, $0.67 of the approved $10) be the M2 inventory icons, labelled as generated, with procedural art as fallback?" — one yes/no | Inc 1 integration | **No:** procedural icons ship; the PNGs stay unused in `art/` |
| Q2 | "The Vigil carries the first-Legendary guarantee: it fires at the first Vigil kill after a hidden 45–75 minutes of play, so the first Legendary lands near the 54-minute target; every first kill still gives a Rare-or-better. OK?" — one-line confirmation | Inc 3 tuning | **Yes** (as specified in §4.6) |
| Q3 | "In M2, named items roll on tier-I bases with area gates scaled into the Ossuary (§3.7), and the Mythic appears only at area 16 with tier-capped fixed affixes. OK?" | Inc 3 content | **Yes** |
| Q4 | "Will the ≥ 5 testers for criterion 9 use their own iPhones (Home Screen install from the Pages URL) or yours?" | Inc 4 | Both supported: playtest profiles (`hc.p<n>.` key prefix, Owner + Tester 1–3) ship in Inc 4 |

Not questions (decided, reported to the owner): all four abilities from Lv 1 (§5.4); the chamber presentation as
the default with the floor view gated by device data (§6.1); TF and bad-luck protection move from M3 into M2 (§15).

---

## 14. Revision-controlled constants (single source in code)

`GEN_VERSION` (dungeon/generate.ts, starts 1), `ITEM_DATA_VERSION` (content/items/rules.ts, starts 1),
`ACTIVE_POOL` (content/items/pools.ts, per increment), `REPORT_VERSION 3`, `OUTER_ZONE_VERSION 4`, `FEATURES`
(app/features.ts). Each bump is listed in CHANGELOG.md.

---

## 15. Doc write-backs (W0 of Inc 1 unless marked)

| Doc | Change |
|---|---|
| STATUS.md | Reconcile the art budget (approved $10, $0.669 spent, 46 icons generated-not-integrated); M2 "In progress"; new rows per increment with honest labels |
| ROADMAP.md | M2 scope gains Treasure Find, bad-luck protection and the 24 §4.3 stats (removed from M3's list, which keeps "TF/pity tuning for late-game areas" and "all 74 families"); C8 reworded per §4.6; note C1 is per floor |
| ITEM_DESIGN.md | §3.10 rename list; "M2 overrides" section: hand rules, WeaponFeel table, requiredLevel rule, Magic tier bias, range-family semantics, implicits derived, multiple cooldowns per power (`PowerSpec.cooldowns`), Legendary 2 random affixes/0 sockets, Mythic 1 socket and tier-capped fixed affixes, named items on tier-I bases with scaled gates, secret chest 2 rolls Magic floor, essentials 2-socket rule, glyph slot classes, Verse 2 = blocking, Verse 3 excludes casters, §9 filter as implemented |
| GAME_BALANCE.md | §7: XP values in code, Vigil 150, level growth +12/+2/+1, abilities from Lv 1 in M2, fixed Descent areas; §8.1 M2 source table (§4.1 here); §8.4 played-time anchors and per-Descent first kill; §8.5 the Ossuary profile (§4.12); §2 conversion ordering |
| MASTER_DESIGN.md | §6.1 note: unlock levels apply from M3; §5.1 Vigil described as built (Inc 3) |
| ARCHITECTURE.md | `src/meta` layer and import rules; read-only sim accessors; injected icon provider (no ui → render); session interface; feature flags; step hooks 6a/7a; RNG streams; save layout, write order, Settings additive rule; wallMask; IndexedDB decision |
| TEST_PLAN.md | §2 M2 suites (§12.3), seed/wall-time policy, smoke passes, M2 device playtest protocol (M2_PLAN §1.5) |
| ASSET_MANIFEST.json | New procedural assets per increment; icons status per Q1 |
| CHANGELOG.md | Per increment |

---

## 16. Revision log

| Rev | Date | Change |
|---|---|---|
| r1 | 2026-11-28 | First authoritative M2 spec. Synthesised from three judged plans: architecture-first base; loot-first grafts (fixed Descent areas, `EquipSlot`, loot/combat isolation test, pool gates, `hc.dev.` namespace, chamber model as default presentation and cut line); player-experience-first grafts (courtyard Inc 1, played-time anchors, bag control, screen-space label hits, combat label rules, gather-on-clear, haptic inside the tap, report v3 UX metrics, beat sheet, Vigil readability). Fixed every judge mustFix: stale HEAD and icon status (§0, §11.1, Q1); joystick-zone pickup (§4.10); device-evidence capture and the 2-minute guarantee (§1.3, §7.11, §9); first-session ability downgrade (§5.4); bake/swap baseline before the render decision (§6.1, §9); deploy flags and SW update note (§2.6); per-increment time budgets (M2_PLAN); one rename list with denylist and charset tests (§3.10); power cooldowns across world swaps (§3.8); Game.ts session extraction (§2.5); save-failure UX and the total-quota gate (§7.13, §8.6); seed and wall-time policy (§12.1); ROADMAP TF/pity change recorded (§15); the pacing contradiction resolved by an M2 activity profile and anchor rule before the floor recipe (§4.6, §4.12); M1 closure scheduled (M2_PLAN §1.6); the ITEM_DESIGN §9 filter (§4.11); invented rules written back (§15) |
