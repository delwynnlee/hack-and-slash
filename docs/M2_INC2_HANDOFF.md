# M2 Increment 2 "The Ossuary" — W0 delta hand-off

**Status:** W0 delta of 2026-11-30 (lead; PLAN §3.6 scheduled it for 12-03 — started early on the owner's "Start on
increment 2 now"), on top of build 21f871f (Inc 1 merged). Every stream branches from the
`m2-inc2-contracts` tag that the orchestrator puts on this commit. Plan: docs/M2_PLAN.md §3 (cited PLAN §n); spec:
docs/M2_SPEC.md (cited SPEC §n). Rulings below are recorded as SPEC r2.6 / PLAN r2.4 in the revision logs.

What W0 is (PLAN §1.3): every contract a day-2 stream codes against exists and compiles, as a documented stub or, where
the SPEC fixes the behaviour completely, as the final helper. Each stub's default is pinned in a test under the OWNING
stream's globs (`<area>-inc2-w0-stubs.test.ts`); a stream that replaces a stub edits only its own file. Nothing new is
reachable from the title unless a device opts in (`ossuary`, `forge`, `floorView` are `preview`). The lab is unchanged
(`lab-golden` untouched and green).

---

## 1. Cross-stream rulings (decided at W0)

| # | Ruling | Why / SPEC |
|---|---|---|
| R1 | **Floor frame.** Every position in a `DungeonLayout` / `RoomInstance` is in FLOOR tile coordinates (the frame of `floorMap`): the floor is `16 · cellsW + 2` tiles wide (a 1-tile rock border), cell (cx, cy)'s footprint starts at tile `1 + 16 · cx`. A chamber map `roomMap(layout, id)` is the footprint plus one tile per side; its (0, 0) is floor tile `mapDungeonInfo(map).origin`. World-exposed positions (entities, `InteractableView.pos`, `GroundItem.pos`) are in the world's map frame. `RunDoc.ground` (`GroundSnapshot`) is FLOOR-frame: F adds / subtracts the origin. `PlacedDoor.tiles` are integer tile indices; every other position is a point in tile units (tile centre = index + 0.5). | SPEC §6.5 left the frame open; a floor-view checkpoint must resume as chambers and back |
| R2 | **Ids.** `PlacedDoor.id === Edge.id` (both sides share it): `RoomStart.fromDoor` and `DungeonExit.doorId` are edge ids. Chest ids are unique per floor; font, stairs, gate, trapdoor, ladder (and the courtyard urn) are named by their room id. Interactables are identified by **`(kind, id, roomId)`** — D keys its view pool by all three; the FxEvent `interact` and the `interacted` event carry an optional `roomId` (additive, `sim/types.ts`) that B's director always sets in Ossuary worlds. A floor world lists each door **once per side**: the same edge id under the two rooms' ids, each side with its own `pos`, `edge`, `to` and state (two portcullises 3 tiles apart; a sealing room drops only its own, SPEC §6.8). In a chamber world (one room) `(kind, id)` is already unique. | SPEC §6.5, §6.8; a pool keyed by id alone collides across kinds, by `(kind, id)` alone across the two sides of a door in the floor view (review fix) |
| R3 | **Spawn identity.** A "spawn" in `killedSpawns`, `RoomProgress`, `RunDoc.rooms.killed` and the drop key `s<n>` is the PLAN SPAWN INDEX (0-based over the room's EncounterPlan defs in pack order), never a socket id (one socket can host defs of several packs). The old `RoomStart` doc ("socket ids") was wrong and is fixed. | SPEC §2.7, §5.6 |
| R4 | **`ENCOUNTER_VERSION` lives in `src/content/dungeons/ossuary/encounters.ts`** (SPEC §14), not `sim/dungeon/types.ts` (PLAN §3.4): types.ts stays type-only and meta may import content. `roomMap` / `floorMap` live in `sim/dungeon/stamp.ts`, `dungeonLayout` / `mapDungeonInfo` / `roomIdAt` in `sim/dungeon/layout.ts` (functions cannot live in a types file). `weaponFeelOf` already exists in `sim/hero/feel.ts` (Inc 1; `WeaponFeelOf` type in hero/types.ts): no second copy. | PLAN §3.4 vs SPEC §14 |
| R5 | **Replan drops kills.** On an `encounterVersion` mismatch the layout, cleared rooms, chests, fonts, the secret and the ground stay; the killed-spawn indices of uncleared rooms are dropped (re-planned packs renumber their spawns). Re-armed spawns whose keys already rolled drop nothing. `meta/expedition.ts replanRunDoc`. | SPEC §6.6, §8.5 |
| R6 | **Hero placement.** The session creates the hero (`createHero` at `map.playerSpawn`) BEFORE `startDungeonRoom`, which places it from `RoomStart.arrival` / `fromDoor` (door: 1.2 u inside, facing inward). No separate arrival helper. | SPEC §6.8 |
| R7 | **Death.** An Ossuary death is director `phase 'defeat'` with `exit` null and the world left intact; the session performs the rise (SPEC §5.6: `profile.noteDeath()` → `recordDeath` → a new world at the entry with arrival `'respawn'`, full vitals). No defeat exit kind (as the courtyard). | SPEC §5.6, Inc 1 ruling |
| R8 | **Exits by presentation.** Chamber: doors, stairs, trapdoor, ladder and the sealed gate set `dungeon.exit`. Floor view: doors never set an exit (the director moves `dungeon.roomId` and raises `roomEntered`); the trapdoor / ladder do, and F calls `takeInWorldExit(w)` inside a 0.3 s fade. Floor 3's gate exit is `{ kind: 'runEnd', result: 'cleared' }`. | SPEC §6.1, §6.8, §6.9 |
| R9 | **Sounds.** The director emits `{ type: 'sfx', id }` beside each 'interact' FX (door_seal, door_open, trapdoor_reveal, font_drink, chest_open, urn_break), `trapdoor_hollow` (the hero's step within 1.2 u of a hidden trapdoor, ≤ once per 1.2 s) and `room_bell` (entering an unlit room). `stairs_descend` is the shell's, at the transition. Two new SfxIds (`trapdoor_hollow`, `room_bell`) have ≈ 10 ms stub recipes. No new FxEvent phase ('hint' rejected: the tell is state-driven, see R10). | SPEC §6.2, §6.9, §11.3 |
| R10 | **The trapdoor tell is state.** A hidden trapdoor is LISTED in `interactables(w)` with `state 'hidden'` and `tell: true`; D draws the ash drift and the 2 s ember motes from it. | SPEC §6.9 |
| R11 | **Unlit rooms.** `roomMap` / `floorMap` set `ambientColor = OSSUARY_THEME.ambient` for every room; the renderer applies `× 0.7` from the room's `'unlit'` tag (so the floor view can dim one room). B never pre-dims. | SPEC §6.2, §6.10 |
| R12 | **HUD semantics.** `roomsTotal` = the floor's regular rooms R (12–13; secret and Vigil excluded); `roomsCleared` = regular rooms cleared on this floor; a room without an encounter counts as cleared on its first visit; `checkpointSeq++` at every room clear. | SPEC §7.3 |
| R13 | **The opening urn.** Key `ossuaryUrnKey(run, descent)` = `'o:<run>:d<d>:f1:urn'`: it breaks on the expedition's first sealed-encounter clear, always on floor 1. `RoomStart.urnPending` = no sealed encounter cleared yet (`RunDoc.stats.encountersCleared === 0`); a resume after a crash may repeat it — the key is then in `rolledKeys` and drops nothing. | SPEC §1.3, §2.7 |
| R14 | **`strikeResolved` carries** one emit per strike resolution, also with 0 hits: Grave Cleave steps 1–2 once per swing at the caster; Sundering Slam at its circle centre; Ruinous Leap at the landing point; Earthsplitter once PER FISSURE SEGMENT at the segment centre; Reaping Gale once per damage tick at the caster. `tags` = the strike's own tags ('slam' on Slam, Leap, Earthsplitter); `hits` = targets damaged. B's reveal: any `strikeResolved` with 'slam' whose `pos` is within 1.6 u of the trapdoor. A emits it (and `potionDrunk`) from Inc 2; with no listener the lab stays bit-identical. | SPEC §2.3, §3.8, §6.9 |
| R15 | **`resourceCostReduction` (family 59) in Inc 2** reduces activation costs paid through `player/slots.ts canAfford / payCost` only (SPEC §3.6 as written); Reaping Gale's per-second Rage drain is not a cost in Inc 2 (the Inc 3 Mantle's "the drain is a cost" belongs to its CostHook, decided with the hook contract). Tooltip: "−N% Rage cost of abilities". | SPEC §3.6 ambiguity raised by A |
| R16 | **`content-docparity` Inc 2 scope:** ITEM_DESIGN §3–§5 and §6 **Enhance** (`ENHANCE_COSTS`), GAME_BALANCE §7 and §8.1–§8.3. ITEM_DESIGN §6 socket-removal and Seal costs and §7 (glyph bonuses, Verse requirements) stay `it.todo` until Inc 4 (their data and ops arrive then). | SPEC §12.2 |
| R17 | **Enhance write order:** hero first (the destination: the enhanced item), account second (the source: the wallet debit); a crash between keeps the enhance without the debit — never a loss. Enhance spends the BANKED wallet only (bank sealed batches first; never spend unbanked currency); refused while saveHealth is 'failing'. | SPEC §8.4 has no Enhance row |
| R18 | **Courtyard vs a saved expedition.** `beginRun('courtyard')` advances `ledger.run`, which makes a saved RunDoc stale. So while `ProfileView.expedition != null` (and `ossuary` is enabled), starting Courtyard Spoils first asks to abandon the expedition (E: an armed confirm on the courtyard card; F: `endExpedition('abandoned')` then `beginRun('courtyard')`). With `ossuary` hidden the courtyard starts normally; a stale RunDoc is rescued later (ground → `recovered`). | SPEC §8.2 |
| R19 | **Kill switch.** `ProfileService.load()` never discards or rescues `hc.run.<heroId>`; a stale RunDoc is discarded (ground → `recovered`) only by `resumeExpedition` / `beginExpedition`; a courtyard start abandons a saved expedition first while `ossuary` is enabled (R18) and otherwise only makes it stale. A hidden `ossuary` keeps the checkpoint untouched. A RunDoc saved with presentation 'floor' resumes as chambers when `floorView` is off (a view choice, not a mismatch; its chamber worlds report no `RoomProgress.presentation`, so their checkpoints merge per room). | SPEC §2.6, §8.2 (r2.6 rewrote its "checked on every load" bullet) |
| R20 | **Transition saves.** A 'transition' safe point queues hero → run → account one document per frame from the frame AFTER the swap (the new world's first frames run under the 220 ms fade-in); all three land inside the fade-in (≤ 13 frames). On a swap F passes `lootLedger(oldWorld)` (or `profile.runInfo().ledger` after the detach snapshot) to the next `installLoot`; on a death: detach, `noteDeath()`, then build the next world from `runInfo().ledger`. | SPEC §8.4 |
| R21 | **"Chamber 6"** on the Continue line = rooms visited on this floor, the current one included (`RunDoc.rooms.visited.length`), not a room id. Results **Again** = a new expedition into the same Descent (Settings.lastDescent); **Rest** = the Chapel. Pause → **Abandon** in an expedition ends it (`endExpedition('abandoned')`; its ground is lost like any item left behind) and opens the Chapel. | SPEC §1.1, §7.2, §7.11 |
| R22 | **The floor map's "seen" rule is E's** (`ui-floormap`, PLAN §3.8): a room is drawn when visited or a door-edge neighbour of a visited room (derived, never saved; the secret only once revealed, through its 'secretLink'). F hands E the inputs (`UiCallbacks.getFloorMap(): FloorMapInput`). | SPEC §7.2 |
| R23 | **The single-file build** forces off only `SIDE_FILE_FEATURES` (`manifestIcons`); `ossuary`, `forge` and `floorView` load no side files and follow their flag values there too. | SPEC §2.6, §11.1 |

---

## 2. Per stream

### A — Items & loot (owns `tests/loot-inc2-w0-stubs.test.ts`)
- **Pool flip:** `ACTIVE_POOL = 'inc2'` (all 46 bases, affix families 4–9, 21, 45, 59, 64; 66 stays unreachable below
  item level 24). The courtyard drops the new content from now on (see §3 for what has no consumer yet).
- **New / changed contracts:** `LootInit.groundCap?` (default `GROUND_CAP` 24; F passes `GROUND_CAP_FLOOR` 64 in a floor
  world; wired in `ground.ts enforceCap`) · `settleLoot(w)` **STUB** (zeros; you implement the swap settle: gathering
  items to the sink or back to 'ground', piles of cleared rooms banked) · `sim/loot/snapshots.ts` FINAL pure helpers
  `mergeFloorGround`, `groundOfRoom`, `rarePlusCount`, `isRarePlus` (meta may import this file; keep it pure) ·
  `content/loot/rules.ts GROUND_SAVED_PER_ROOM` 16 / `GROUND_SAVED_PER_FLOOR` 40 (`snapshotGround` reads them) ·
  `player/potion.ts refillPotions(w, e, charges = 'full')` FINAL (B's font calls it) · `items/stats.ts enhancePreview(item,
  to?)` FINAL · `content/items/rules.ts ENHANCE_COSTS` (data; C, E and your docparity read it).
- **Rulings for you:** R14 (`strikeResolved` emitter, nothing emits it yet — the stub test pins that), R15, R16.
- **Fixtures:** `tests/fixtures/items/sampleInc2.ts` (11 legal items: 1H + shield, haft weapons, added damage, thorns,
  deep flask, damage vs elites, cost reduction, Enhance +3 / +10), checked in your stub test.
- **Replace:** the `settleLoot` and "no emitter" cases; keep the pool / helper / fixture pins or move them to your suites.
- **Also:** the 40-item snapshot of `item-describe` now passes `pool: 'inc1'` (§3); extend it with inc2 items (PLAN §3.7
  "item-describe snapshots extended"). `tests/ui-tooltip.test.ts` is E's (`tests/ui-*`, PLAN §2.5 / §3.5): do not edit
  it; ask E if your tooltip lines need its snapshot re-taken. loot-ci uses `tests/fixtures/layouts/ci` (`CI_LAYOUT_SET`, 20
  entries; `ciLayouts()` falls back to the generator stub until B's dump lands — re-baseline then).

### B — Dungeon & enemies (owns `tests/dungeon-inc2-w0-stubs.test.ts`)
- **Types (`sim/dungeon/types.ts`):** header conventions R1–R3 · `RoomInstance.gate?`, marker `'gate'` ·
  `PresentationMode` · `RoomArrival` ('entry' | 'door' | 'trapdoor' | 'ladder' | 'respawn') · `DungeonVersions` ·
  **`RoomStart` final** (+ `run`, `arrival`, `presentation?`, `clearedRooms`, `urnPending`, `roomKills?`) · `RoomProgress`
  (`arrival` / `fromDoor` = how the hero entered `roomId` — in a floor world the door it last crossed; `presentation:
  'floor'` from a floor world's RoomStart; `rooms` = every room a floor world ENTERED or changed, full kill lists) ·
  `InteractableView` + `edge?`, `to?`, `tell?` and the state table.
- **Functions:** `generate.ts GEN_VERSION = 1`, `dungeonVersions()` (contentHash 'w0'), `generateFloor` **STUB** (the
  authored fallback with seed / Descent / area substituted) · `stamp.ts roomMap / floorMap` **STUB** rectangle stamp
  (frames, sizes, wallMask, side tables are final) · `layout.ts` FINAL side tables and geometry (`dungeonLayout`,
  `mapDungeonInfo`, `roomIdAt`, `roomFootprint`, `roomOrigin`, `floorSize`, `registerDungeonMap`) · `keys.ts` FINAL drop
  keys · `flow.ts` FINAL `chamberSeed`, `exitTarget` · `director.ts` **STUBS** `startDungeonRoom` (HUD + interactable views,
  no spawns, no hero move), `roomProgress` (echo), `cancelExit` (clears the exit), `takeInWorldExit` (false) ·
  `enemies/route.ts invalidateRoutes(map)` FINAL.
- **Content:** `ossuary/descents.ts` FINAL (area table, floor names and whispers, `SEALED_GATE_TEXT`, `SHIFTED_NOTICE`) ·
  `encounters.ts ENCOUNTER_VERSION = 1` · `recipe.ts OSSUARY_GRID` · `theme.ts OSSUARY_THEME`, `UNLIT_TAG` · `rooms/index.ts
  OSSUARY_ROOMS = []` (fill it) · `fallback.ts OSSUARY_FALLBACK_FLOORS` / `fallbackLayout` (the three authored floors =
  your SPEC §6.5 step-10 fallback).
- **Fixtures:** `tests/fixtures/layouts/floor{1,2,3}.json` + `index.ts` (`fixtureLayout`, `FIXTURE_LAYOUTS`; drift-pinned to
  the fallback), `layouts/ci/index.ts` (`CI_LAYOUT_SET`; your `scripts/dungeon-dump.mjs` writes `ci/01.json … 20.json` — plain
  node cannot import TS and no tsx is installed: an env-gated Vitest writer called by the .mjs, like `HC_IDS_OUT`, is the
  suggested route), `tests/fixtures/dungeonHud.ts ossuaryHud*`, `tests/helpers/dungeonWorld.ts makeChamberWorld` (lead).
- **Rulings:** R1–R13. Every 'interact' FxEvent and `interacted` event of an Ossuary world carries `roomId` (R2; pin it
  in your director tests). Keep the golden layout hash and `contentHash` free of encounter data (SPEC §6.6). Everything
  you newly own (targeting, physics, world, projectiles, enemies/**) must stay a no-op without `dungeonLayout(map)` (lab
  golden).
- **Replace:** the generator / stamp / director stub cases; keep the fixture-quota, §6.7 budget, identity (R2), drift,
  keys and area pins.

### C — Hero, meta, persistence (owns `tests/meta-inc2-w0-stubs.test.ts`)
- **`meta/types.ts`:** **`RunDoc` v1 final** (+ `rooms.killed`, `rooms.visits`, `current.arrival`, `current.visit`,
  `floorStats`; typed `presentation`) · **`ExpeditionStats` final** (+ `encountersCleared`, `floorsCleared`, `secretsFound`,
  `chestsOpened`, `tears`, `floorSec`) · `RUN_DOC_VERSION` 1, `RUN_DOC_MAX_CHARS` 30 000, `RUN_GROUND_MAX` 40 · re-exports
  `GroundSnapshot`, `RoomArrival`, `PresentationMode`, `DungeonVersions` · OPTIONAL `ProfileView` members `progress`,
  `expedition` (`ExpeditionResumeView`), `lastExpedition`, `forgeAvailable`, `enhanceQuote()`, `salvageQuote()` (absent =
  the default documented on each; you fill them in `buildProfileView`).
- **`meta/expedition.ts`** (W0 bodies follow the rules; refine them): `expeditionSeed`, `emptyExpeditionStats`, `addStats`,
  `newRunDoc`, `checkRunDoc`, `roomStartOf`, `enterRoom`, `recordRoom`, `recordDeath`, `nextFloor`, `shiftRunDoc`,
  `replanRunDoc`, `rescueGround`. **`meta/forge.ts`:** `enhanceCost`, `canEnhance` FINAL; `enhanceItem` **STUB** (refuses).
  Review-fix rules pinned in your stub test: `enterRoom` moves the kills of an uncleared room being left into
  `rooms.killed` (they return when the hero does); kill lists only accumulate; a floor world's `recordRoom`
  (`p.presentation === 'floor'`, never `doc.presentation`, R19) REPLACES `ground` with the world's whole floor and moves
  `current` to `p.roomId` with `p.arrival` / `p.fromDoor`; `recordDeath` = `recordRoom` + `enterRoom(entry, 'respawn')`.
- **`persist/run.ts`:** `runKey` (frozen `hc.run.<id>`), `RUN_SAVE_VERSION`; you add `sanitizeRunDoc` and `createRunStore`
  (`refuseExternalWrites`, hero → run → account).
- **`app/profile/types.ts`:** OPTIONAL `beginExpedition`, `resumeExpedition`, `expedition`, `checkpoint`, `runInfo`,
  `noteDeath`, `enterFloor`, `completeFloor`, `endExpedition`; `ExpeditionStartInfo`, `ExpeditionResumeInfo`, `RunResumeKind`;
  `ProfileWorldSource.runDoc? / kills?`, `ProfileLoadReport.run?`, `ProfileSaveStats.runChars?`.
- **`sim/hero/loadout.ts heroEquipmentVisuals`** **STUB** (Hollow look); make it real and call it from `applyLoadout`
  (`e.vis.equipment`; `vis` is outside the lab hash) so D's 6 rig parts appear.
- **Rulings:** R5, R7, R13, R17–R21. Open: where `lastExpedition` persists (§6).
- **Fixtures:** `tests/fixtures/runDoc.ts` (`sampleRunDoc`, `sampleRunDoc({ deathInRoom })`, `restRunDoc`; a stale /
  shifted / replan doc is `{ ...sampleRunDoc(), run: 4 }` / `contentHash: 'x'` / `encounterVersion: 2`),
  `tests/fixtures/profileView.ts chapelProfileView`, `recoveredProfileView`.
- **Budget:** a RunDoc with 40 sample ground items is ≈ 24.5 K chars (pinned < 30 K); 40 items at the 650-char worst case
  are ≈ 28.5 K — tight; persist-size should assert it.

### D — Render (owns `tests/render-inc2-w0-stubs.test.ts`)
- `render/map/staticSolid.ts staticSolid(map)` FINAL (`wallMask ?? solid`, same array). Migrate every wall read (MapView
  walls / chunk bounds / the floor Rng seed `m.solid.reduce`, `floorBakeKey` incl. its `m.solid.length` loop, decal seeds,
  buildWalls, `outerPlan.ts`, `Renderer.mapBounds`), then add the render-mapkey guard: it must target MapData reads
  (`.solid[`, `.solid.reduce`, `.solid.length`), not entity `.solid` (render/preview sets `e.solid`).
- `Renderer`: `BakeStats` + `key`, `presentation`, `lastCached`, `residentFloors`, `stream`, `entryBakeMs`, `liveChunks`
  (W0 values documented) · `streamChunks(frameWorkMs)` **STUB** (0; `FLOOR_STREAM_WORK_CAP_MS` 6) · `markTransitionFrame()`
  **STUB** (flag only; consume it in `governFrame`) · `MapView.bakedKey`. `ProbeOptions.layout?` (ignored by the Inc 1 probe).
  `app/contracts.ts BakeProbeResult.floorGate?: FloorGateResult` (your sparse-floor probe fills it).
- You read: the W0 stamp's maps (theme 'ossuary', wallMask, `mapDungeonInfo` rects and origin), `OSSUARY_THEME` (R11),
  `interactables(w)` views with `edge` / `to` / `tell` (R2, R10), `OSSUARY_FALLBACK_FLOORS` for the probe and previews
  (render may not import tests), `makeChamberWorld({ sealed: true })` for render-mapkey.
- Key the InteractableLayer's view pool by `(kind, id, roomId)` (R2): the Inc 1 layer keys urn / chest by `id` alone,
  which holds only in the one-room courtyard. A floor world lists both sides of every door under the same edge id;
  place 'interact' FX by `pos` and match a view by its `roomId` when you need one.
- Must-do before F's floor-view variant goes live: refuse a full `MapView.bake` of a floor map (presentation 'floor'), or
  the device bakes ≈ 40–50 chunks (≈ 100 MB). The LRU must not survive a context loss.
- **Replace:** the BakeStats / streamChunks / markTransitionFrame cases.

### E — UI (owns `tests/ui-inc2-w0-stubs.test.ts`)
- `ScreenId += 'stairs'` · `UiCallbacks.onStairsDescend`, `onLeaveIt`, `getFloorMap` (stubs no-op / null),
  `onLeaveChapel?` · `FloorMapInput`, `StairsSummary`, `ExpeditionResultView` (`RunSummary.expedition`), `ChapelOpenOpts` ·
  `UiManager.setRunKind('expedition')`, `showChapel(opts)` **STUB** (title), `showStairsSummary(s)` **STUB** (no-op) ·
  `Settings.lastDescent` (hidden key 1..5; floor it when reading) · optional ProfileView members (C) and their view types.
- **Selectors** (fixed for F's smoke "ossuary" pass): `.hc-title__descend`, `.hc-title__continue`, `.hc-screen--chapel`,
  `.hc-chapel__descend`, `.hc-chapel__continue`, `.hc-descent[data-descent="1..5"]`, `.hc-chapel__forge`, `.hc-screen--forge`,
  `.hc-forge__tab[data-tab="salvage|enhance"]`, `.hc-screen--stairs`, `.hc-leaveit__leave`, `.hc-leaveit__back`,
  `.hc-stairs__descend`, `.hc-stairs__rest`, `.hc-pause__map`, `.hc-screen--floorMap`. The Descend card exists only while
  `ossuary` is enabled; the M1 selectors stay untouched.
- **Rulings:** R18 (armed confirm on the courtyard card), R21, R22 (the "seen" rule is yours). Enhance costs for a cost
  ladder come from `content/items/rules.ts ENHANCE_COSTS` (ui may not import meta/forge); exact quotes come through
  ProfileView.
- **Fixtures:** `tests/fixtures/expeditionUi.ts` (stairs summary, floor-map inputs, expedition results),
  `tests/fixtures/profileView.ts chapelProfileView / recoveredProfileView`, `tests/fixtures/dungeonHud.ts ossuaryHud*`.
- **Also:** your `tests/ui-tooltip.test.ts` 40-item snapshot now passes `pool: 'inc1'` (§3, lead's W0 edit). Extending it
  with inc2 items (A's new stat lines, the returning reach line) is yours, after A's `item-describe` extension lands; A
  requests a re-take through you, never edits the file.

### F — Shell, input, audio, telemetry, smoke (owns `tests/app-inc2-w0-stubs.test.ts`)
- `app/session/ExpeditionSession.ts` **SKELETON** (entry world from the generator stub, no profile use beyond
  `heroSpec`, no loot / saves / exits; not constructed by Game.ts) · OPTIONAL `SessionHost.fade`, `fadeBlack`, `suspend`,
  `unsuspend`, `enterChapel` (implement them in Game.ts) · flags `ossuary` / `forge` / `floorView` 'preview' ·
  `trapdoor_hollow` and `room_bell` stub recipes (replace them with the door / trapdoor / stairs / font / forge recipes;
  `tests/audio-w0-stubs.test.ts` now counts 27 M2 ids, 12 stubs).
- You call: `generateFloor`, `roomMap` / `floorMap`, `chamberSeed`, `exitTarget`, `startDungeonRoom`, `roomProgress`,
  `cancelExit`, `takeInWorldExit` (B) · `settleLoot`, `groundSnapshots`, `lootLedger`, `installLoot({ groundCap })` (A) ·
  C's `meta/expedition` ops (the checkpoint recipe is in its header: a chamber transition is `recordRoom` → `enterRoom`; a
  floor world checkpoints with `recordRoom` alone and the whole floor's `groundSnapshots`, also around
  `takeInWorldExit`; a death is `recordDeath`) and the optional ProfileService members (feature-detect until C lands) ·
  `ui.showChapel`, `ui.showStairsSummary`, `ui.setRunKind('expedition')` (E) · `renderer.streamChunks`,
  `markTransitionFrame`, `bakeStats()` (D) · `ProbeOptions.layout` for the sparse-floor probe.
- **Rulings:** R6–R9, R18–R21. `getProfileView()` must load (and create on first entry) the hero when `ossuary` is enabled
  BEFORE the Chapel reads it (today it returns null unless `courtyard` is on and a hero exists). The shell's courtyard-keyed
  paths (`SessionHost.profile`, loot taps, tap-through, bag control, inventory wraps, `savePoint('menu')`, onHidden) must
  cover the expedition. A Chapel Forge op has no session to pump saves: call `savePoint('chapel')` after it. The in-game
  "The Ossuary shifted while you were away" notice is an FxEvent `announce` (style 'info') emitted into the resumed world.
- Run `npm run smoke` early (day 2): the pool flip may change what the spoils pass's forced Rare is (§3).

---

## 3. The pool flip (`ACTIVE_POOL 'inc1' → 'inc2'`)

Full suite with the flip alone: 3 failures, all pinning pool CONTENTS, none behaviour:

| Test | Change | Why |
|---|---|---|
| `tests/item-affix-eligibility.test.ts` "the active pool (inc1)" | now "the active pool (inc2)": bases and families ≤ inc2, both pools present, off-hands droppable (docs 19–24); the inc1 no-off-hand fact kept | it asserted the active pool's identity |
| `tests/item-describe.test.ts` (40 fixed items, snapshot) | `rollItem` gets `pool: 'inc1'`; the snapshot is unchanged | its 40 Inc 1 bases rolled affixes from the default pool, so the flip changed a third of them |
| `tests/ui-tooltip.test.ts` (same 40 items, snapshot) | same `pool: 'inc1'`; snapshot unchanged | identical generator |

Behaviour held: `loot-urn-upgrade` (900 first-runs urn items, all ▲, default pool — the urn already skips the off-hand
under a two-hander), `lab-golden`, every courtyard / loot runtime / pickup / filter / determinism suite.

**Exposed by the flip and fixed in the W0 delta (review):** off-hands now drop from kills and chests, and every Inc 1
weapon is two-handed, so the bag compare showed a green ▲ on shields Equip refuses ("A two-handed weapon is equipped"),
and the newest such shield took the bag preselection from the urn's real ▲ (the C5 bag → Equip flow then ended in a
refusal). Now `meta/view.ts compareItem` gives an off-hand refused under the two-hander verdict `'same'` (no marker; its
deltas and `blocked` stay — the rule of `isInterestingRare` and the urn), and `ui/items/grid.ts preselectUid` ranks an
item Equip accepts before any it refuses (a level-unmet ▲ included), then ▲ / ▲▼ / newest as before. Tests:
`meta-view` (a heater under the starter greatsword), `ui-inventory-layout` (the preselection rule — its fixture case now
expects the older ▲ chest, since the fixture's newest unseen ▲ helm requires Lv 9 — and a heater found after the urn's
▲); `ui/previewData.ts` and the `sampleProfileView` bastion row follow the rule. C owns `meta/view.ts`, E `grid.ts`.

**Drops whose stats have no consumer yet** (stream A adds them in Inc 2; the W0 tag is not deployed): added damage
(families 4–9), damage vs elites (21), thorns (45), resource cost reduction (59), the bleed / poison implicits (Great
Axe #2, Hatchet #8, Iron Talon #13), guard pierce (Chain Flail #10), knockback taken (Iron Sabatons #37), and per-weapon
WeaponFeel (every weapon still swings with the greatsword's reach and arc). Already consumed: potion charges (64, C's
derive), shield block (damage.ts). Inert by design (tooltip note): cast speed, projectile speed, summon stats.

---

## 4. Scout needs rejected or folded (with reasons)

| Need (stream) | Decision |
|---|---|
| FxEvent `interact` phase 'hint' (B) | Rejected: the tell is state (R10) and the footstep an `sfx` event (R9); a new phase would force every exhaustive consumer to change |
| `FloorProgress` type (B) | Folded: `RoomStart.clearedRooms` (HUD) and `roomKills` (floor view); the floor map reads `FloorMapInput` |
| `FloorMapView` + `floorMapView()` in sim (B, C, F) | Rejected for `FloorMapInput` + E's model (R22; PLAN §3.8 gives `ui-floormap` to E) |
| `roomStartFor` (B) | Rejected: one builder, C's `roomStartOf(doc, layout, presentation)`; B's dungeon.sim shares `chamberSeed` / `exitTarget` |
| `roomArrival(map, …)` (F) | Rejected: placement is the director's (R6) |
| `FloorStart` + `startDungeonFloor` (F) | Folded into `RoomStart.presentation: 'floor'` + `roomKills` (one director entry point, SPEC §6.1) |
| `RoomArrival 'resume'` (F) | Rejected: a resume reuses the saved arrival (exact placement) |
| `RunDoc.rooms.seen` (C) | Rejected: derivable from the layout and `visited` (R22) |
| `ProfileService.ledger()` (C), `run()` / `setRun()` / `recordDeath()` / `recordFloorCleared()` / `rescueGround()` (F) | Folded into `runInfo()`, `expedition()` / `checkpoint()`, `noteDeath()`, `completeFloor()`, and the rescue inside `resumeExpedition` / `beginExpedition` |
| `ExpeditionVersions` (C) | Same shape as `DungeonVersions`: one name, re-exported from meta/types |
| Required ProfileView members + `buildProfileView` stub fields (E) | Made OPTIONAL instead: no change to every ProfileView constructor (view.ts, previewData, InventoryScreen, fixtures, two E tests) |
| `UiManager.showLeaveIt` (F) | Folded into `showStairsSummary` (`leftBehind` non-empty → "Leave it?" first) |
| `UiManager.showNotice` (F) | Rejected: the in-game notice is an `announce` FxEvent; the Chapel's is `ChapelOpenOpts.notice` |
| `SOCKET_REMOVE_ASH_PER_DEPTH`, `SEAL_COST` (A) | Deferred to Inc 4 with their ops (R16) |
| `RoomStart.runSeed` (F) | Not needed: `RoomStart.layout.runSeed` |
| Separate BakeStats names `lruHits`, `lastSwap` (F) | D's names: `lastCached`, `residentFloors`, `stream`, `entryBakeMs`, `liveChunks` |
| `BakeProbeResult.floor` / `.sparse` (E, F) | One name: `floorGate: FloorGateResult` (`source` 'extrapolated' / 'sparse') |
| `tests/helpers/ossuaryWorld.ts` (D) | `makeChamberWorld` in tests/helpers/dungeonWorld.ts (with `sealed`) |
| urn key with a floor (A) | `ossuaryUrnKey(run, descent)` (R13) |

---

## 5. Floor-view go/no-go

**Pending.** The owner's Inc 1 iPhone playtest (chamber bake probe) is on 2026-12-02 and its report is not in yet, so
there is no device chamber-probe data to apply PLAN §3.6's "> 2× over the gate → drop the floor view to M3 now" test.
`floorView` stays `preview`; the Inc 2 sparse-floor probe (D, `BakeProbeResult.floorGate`) and an Inc 2 preview session
(report v3) decide against SPEC §6.1. The chamber presentation remains the default and the fallback; the floor view is
cut-list item 1 (PLAN §3.10). If the 12-02 report shows the extrapolated entry bake > 500 ms or > 64 MB, the lead cuts it
to M3 on receipt.

## 6. Open questions

1. **Grave Ash rate** (SPEC §4.12): the harness says ≈ 540 / h vs the spec's ≈ 240. Owner / lead decision before the
   Enhance prices and the "Enhance +1 affordable in a 15-min session" guarantee are reported.
2. **`lastExpedition` persistence** (C): AccountDoc v1 has no field for the Chapel footer. Options: session-only (lost on
   reload), or an AccountDoc v2 with a migration (a rolled-back Inc 1 build then reads the account read-only). C proposes,
   the lead rules before E finalises the footer.
3. **dungeon.sim → lootPace calibration format** (A / B): A needs measured per-role clear seconds in an importable form
   (not hand-copied constants). Suggested: dungeon.sim exports them from `tests/balance/dungeon*.ts` as a typed object.
4. The courtyard breath and the Grave Ash rate still await the owner (SPEC §6.11 r2.3 / §4.12).
5. Smoke was not run for the W0 delta (not required); the spoils pass's forced Rare under the Inc 2 pool may now be an
   off-hand or a one-hander — F re-checks on day 2.

## 7. Review fixes folded into the W0 delta (2026-11-30, before the tag)

An adversarial review of the delta confirmed nine findings; all are fixed in this commit (each pinned by a test that
fails without the fix, apart from the doc-only ones).

| Finding | Fix | Pinned by |
|---|---|---|
| Floor view lists both sides of a door under one `(kind, id)` | Identity is `(kind, id, roomId)` (R2); optional `roomId` on the `interact` FxEvent and `interacted` (`sim/types.ts`, additive) | `dungeon-inc2-w0-stubs` "identity (R2)" (tsc fails without the field), "a door once per side" |
| `recordRoom` duplicated every other room's ground in a floor world | `RoomProgress.presentation` (from the world's RoomStart, never `RunDoc.presentation`, R19); a floor world's ground replaces `RunDoc.ground` | `meta-inc2-w0-stubs` "floor world … replaced, never listed twice" |
| A floor-view checkpoint kept the old room as `current` and dropped the new room's kills | `current` follows `p.roomId` with `RoomProgress.arrival` / `fromDoor` (new, required: how the hero entered); the room left keeps its kills; `rooms` = every room the world entered or changed | `meta-inc2-w0-stubs` "floor world: `current` follows the hero" |
| `enterRoom` lost the kills of an uncleared room left behind (×2 lenses) | `enterRoom` moves them to `rooms.killed`; `recordDeath` = `recordRoom` + `enterRoom` | `meta-inc2-w0-stubs` "a room left uncleared keeps its kills"; the corrected `enterRoom` pin |
| A told to extend E's `ui-tooltip` snapshot | A: `item-describe` only; E: the `ui-tooltip` extension | this document (§2 A, E) |
| Shields ▲ and winning the bag preselection under the two-hander | `compareItem` 'same' on a `twoHanded` refusal; `preselectUid` ranks items Equip accepts first | `meta-view`, `ui-inventory-layout` (§3) |
| Fallback floor 2's elite room: escorts 7, cost 15 vs budget 14 | One husk removed; `floor2.json` regenerated (floors 1 and 3 byte-identical) | `dungeon-inc2-w0-stubs` "encounter budgets follow SPEC §6.7" |
| SPEC §8.2 "checked on every load" vs the kill switch; §2.1 without `snapshots.ts`; the "RunDoc stale: discarded" note | §8.2 bullet rewritten (r2.6), §2.1 lists `sim/loot/snapshots.ts`, `ProfileLoadReport.notes` example fixed, R19 aligned with R18 | docs (`arch-boundaries` already allowed the import) |

## 8. Integration outcomes (2026-12-01, lead)

The streams merged in order A → F, the seams were wired by the lead, then an integrated QA round (32 confirmed findings),
a fix round and a final whole-tree check followed; ARCHITECTURE.md "Milestone 2 Increment 2 — integration and QA fix
round" records what changed. Status of §6:
1. **Grave Ash rate:** still open for the owner; the harness on real floors now measures ≈ 860 / h (docs/LOOT_REPORT.md).
2. **`lastExpedition`:** ruled — an OPTIONAL `HeroDoc.lastExpedition` (no HeroDoc / AccountDoc version bump; Inc 1
   validators tolerate it). SPEC §8.2 r2.7.
3. **dungeon.sim → loot pace:** resolved — `tests/balance/dungeonPace.ts` is generated by `npm run sim` and imported by
   the loot harness.
4. Courtyard breath: unchanged, still the owner's.
5. Smoke: the "ossuary" pass drives the real game (no PEND; the stairs exit is still scaffolded).

Seams as built (they supersede the W0 wording above where they differ):
- **Settle:** `settleLoot(w, { leaving: true })` on every world left for good (doors, the floor view's rebuilt in-world
  exit, stairs Descend and Rest, the gate, end, abandon, onHidden); a death banks the currency only
  (`{ leaving: true, currencyOnly: true }`) before the detach and picks nothing up. ("never on a death" no longer holds.)
- **Stats (R12 / R13):** `roomsCleared` = regular rooms (the reliquary never); `encountersCleared` = sealed encounters
  only, so the urn waits for the first sealed clear; the session also skips a spent urn after a crash.
- **Loot tally:** items and currency are counted where they reach the profile (the session's sink wrapper), not from FX;
  report v3 currency, ExpeditionStats and the wallet agree (for a session that began the expedition).
- **Rest:** the next floor's checkpoint is written with the old floor's world detached, so nothing of the floor just
  left is folded into it.
- **Read only:** another instance's write (or newer-build hero / account slots) refuses every document; newer-build run
  slots lock only the expedition. `ProfileView.readOnlyCause?` (`'otherInstance' | 'newerBuild'`, optional view member,
  no save field) lets the Inventory and the Forge say which ("changed in another tab" vs "a newer version").
- **Report currency:** in an expedition 'currency +N' is this session's wallet gain (a Continue starts at 0) and includes
  ground-cap conversions; the courtyard's excludes them.
- **R8 wording:** `roomEntered` fires at the activation of an uncleared encounter room only (both presentations).
