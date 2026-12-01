# Milestone 2 — First Treasure Hunt: Specification

**Status:** authoritative for M2 (revision r2, 2026-11-28; r2 changes are listed in §16). Like `docs/M1_COMBAT_SPEC.md` for M1, this file
says *what* M2 builds and every number needed to build it. `docs/M2_PLAN.md` says *in what order* and *who owns
which files*.

**Core question:** does loot make you want one more run? (ROADMAP.md M2.)

**How to read**
- Sources are cited as ITEM_DESIGN §n, GAME_BALANCE §n, MASTER §n, ART §n, ROADMAP C*n* (M2 acceptance criterion *n*).
- **[M2 decision]** marks a rule this spec decides because the design docs are missing it or contradict each
  other. Each one has a one-line reason. W0b (Inc 1, days 2–3) writes every [M2 decision] back into the owning doc (§15), so the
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
| Enemy XP in code: husk 4, knight 14, cultist 9, gorehound 11, caller 12, `ELITE_XP_MULT` 3 | src/content/enemies.ts, enemies/elites.ts | Replaced by GAME_BALANCE §7 values in W0 (§5.2). The lab never reads XP. `tests/enemies.test.ts:149` (expects × 3) and `tests/arena.test.ts:393–402` (lab wave-10 names) change in the same W0 commit |
| `EventBus` drops any emit at nesting depth ≥ 8 (`droppedEvents++`); `registerProc` ignores events whose spec has `procDepth ≥ maxDepth` (default 1) and caps 64 firings per step | src/core/events.ts, src/sim/procs.ts | Loot and XP never depend on a single event delivery (§4.2 step 2) |
| `hashString` is 32-bit FNV-1a; there is no `hash32` and no 64-bit hash | src/core/rng.ts | Item uids need two independent 32-bit lanes (§2.7) |
| `ControlLayout` and `CircleControl {x, y, r, hit}` live in `input/math/layout.ts`; `TouchHost` in `input/touch/TouchController.ts`; `ButtonKind` and `ControlId` in `input/types.ts`. `CONTROL_IDS`, `CONTROL_KIND`, `owners` and `controlCircle` are exhaustive over `ControlId` | src/input | The bag control touches all of them (§2.4) |
| `Haptics.press(kind: PressKind)` with `PressKind = 'attack' \| 'ability' \| 'dodge' \| 'potion' \| 'pause'`; reached only through `InputManager.onButton(ButtonKind)`. The iOS switch driver plays one fixed tap; the second pulse of a two-tap pattern runs from a timer and may be dropped | src/audio/Haptics.ts, haptics/drivers.ts | The reveal haptic is a new `'loot'` kind, one best-effort tap (§7.7) |
| `TouchController` assigns `'select'` on pointerdown but commits it in `finish()` on pointerup | src/input/touch/TouchController.ts:227, 312 | Loot hit-testing runs in `onDown` (§4.10) |
| `FONT_LABEL` has no `…`, `·` or `–` | src/render/fx/fonts.ts:26 | World labels truncate with `...` (§7.6) |
| `Renderer.setWorld` bakes synchronously; `MapView.bake` renders every 512-pt chunk of the floor bounds plus the outer ring (MapView.ts:224–238); `outerPlan.ts` and `Renderer.mapBounds` read the live `map.solid` | src/render | Transition frames are tagged (§2.5); every render read of walls goes through `staticSolid` (§6.10); the Inc 1 bake probe never bakes a full floor (§9) |
| `Game.ts` `clearEdges()` resets edge-triggered intent fields between catch-up steps; `stepOnce` feeds `soak.bot.decide(w)` instead of the sampled intent; `pause()` shows the soak pill for a soak; `finishSoak` ends on `ui.endSoak`; `MAX_FRAME` 0.25 s | src/app/Game.ts | The session interface carries all of these (§2.5) |
| The lab director refreshes `enemiesAlive` and `enemiesRemainingInWave` every step; `inLastStand` (enemies/kit.ts:227), the wave counter, offscreen arrows and `combatIntensity` read them | src/sim/arena/director.ts, enemies/kit.ts | The room director sets both every step (§6.8) |
| `SOUNDS` is an exhaustive `Record<BankId, SoundDef>`; `BAKE_ORDER` bakes every sound after unlock, `URGENT` first | src/audio/synth/catalog.ts | New SFX stubs are near-zero length and baked after `URGENT` (§11.3) |
| Existing cross-layer imports beyond ARCHITECTURE.md's three: `ui/UiManager` → `app/soak`, `app/buildInfo`, `persist/*`; `ui/hud/offscreen` → `input/math/layout`; `ui/preview` → `input`, `persist`; `ui/settings/*` → `persist/*` | src/ui | `arch-boundaries` starts from a frozen allowlist of these (§2.1) |
| `createEnemy` copies `maxLife` into `health` at creation; `applyElite(stats, modifier)` never sees the entity | src/sim/enemies/factory.ts:71–117, elites.ts:58 | Area scaling and `rank` are applied inside `createEnemy` through `EnemySpawnOptions` (§5.5) |
| iOS Safari has no `requestIdleCallback`; gameplay frames have no idle time | WebKit | Icon painting is sliced by a frame budget, not by idle callbacks (§11.1) |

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

All session times are **played time** (`playSec`: unpaused gameplay; menus, inventory, Chapel and pause
excluded) unless a row says otherwise. Every guarantee below is reported by `loot.sim` (§4.13) or `dungeon.sim`.

| Session | Shape | Guarantees |
|---|---|---|
| 2 min | Courtyard Spoils packs 1–3, or one Ossuary chamber or two | ≥ 1 item drop and an equippable upgrade (§1.3). Everything saved at every clear |
| 5 min | One Ossuary floor (P50 ≤ 5:00, P90 ≤ 6:30, §1.4) | Autosave after every room; resume to the same chamber within 2 s; ≥ 1 elite and ≥ 1 chest (meaningful drop rolls); a C7 decision candidate (§9 definition) on ≥ 80 % of floors |
| 15 min | Floors 1–2 of an expedition, then **Rest at the Chapel** → Forge (MASTER §9: "a boss or elite cluster, a Forge decision") | ≥ 2 elites (floor 1: 1; floor 2: 1–2, both main-path elites always on the way); the Chapel reached by Rest opens with the Forge button highlighted when an action is available; Salvage needs no currency, so a Forge action is always available (`loot.sim` reports the share of 15-min sessions that can also afford Enhance +1, target ≥ 90 % [est]) |
| 20 min | One full expedition: 3 floors + The Ashen Vigil (from Inc 3) | A boss (first Vigil kill P50 ≈ 16 min of play [est]), a Forge decision, a likely Rare upgrade |
| 30 min | One expedition + Forge + the start of the next (MASTER §9: "a checkpoint, a likely Rare upgrade") | A checkpoint at every room clear; **P(an interesting Rare by 30 min of play) ≥ 0.8** (estimate 0.90, §4.12), reported by `loot.sim` |
| 60 min | About 3.5 expeditions | A Legendary-category window (first Legendary P50 ≈ 52 min [est], C2) |

### 1.3 The 2-minute guarantee: the opening urn [M2 decision]

*Reason: the owner's device sessions are 1–2 minutes; every M2 build must give him a drop and an equip in that time.*
- The first combat encounter cleared in every expedition and every Courtyard Spoils run breaks an **opening urn**
  in that room: 1 item roll (§4.1). The urn breaks **by itself on the clear** (no interaction, no proximity), as
  the first step of the gather cascade; chests are the only interactables that need the hero within 1.2 u (§6.8).
- For a hero's first 5 runs (expeditions + courtyard runs, counted in `HeroDoc.progress.runs`) the urn's item is
  a Magic for a slot that is empty or holds a Common, so its compare shows ▲ (an upgrade). After that it is an
  ordinary roll with no floor. [Inc 1 integration: the floored roll alone compared as ▲ only about a third of the time
  (an empty slot compares against its starter baseline, §4.6), so `rollDrops` keeps it only when it passes and
  otherwise builds the item on keyed streams — one useful prefix and one useful suffix, up to 12 attempts — with a
  margin (best axis ≥ +4 %, worst > −1.5 %) so a level-up before the compare keeps the ▲; `loot-urn-upgrade` pins it.]
- First pack clear is ≈ 40 s into a run [est], so the urn plus walk-over/gather plus the bag button gives
  drop → equip in < 2 min.

### 1.4 The 5-minute floor (beat sheet; generator quotas in §6.2 enforce it)

Target floor time (full clear, on-curve gear, `playSec`): **P50 ≤ 5:00, P90 ≤ 6:30** (MASTER §9 and C7: "a
5-minute session (one floor)"). The editor's pace-model estimate for the §6.2 recipe is **P50 4.8, P90 6.3 min**
[est] (§4.12). `tests/balance/dungeon.sim.ts` pins it from Inc 2 (dungeon bot × 1.3 for human pace, 64 seeds ×
Descents I and V; fails above either bound), and report v3 floor times replace the bot from Inc 2 on the phone.
If dungeon.sim misses, the levers in order are: (1) R = 12 only; (2) transit stragglers 0–1; (3) elite escorts
budget − 1; (4) treasure guard 50 % → 30 %. The encounter count is never cut below 5 per floor.

| t | Beat | Lever (MASTER §2) |
|---|---|---|
| 0:00 | Fade in at the entry chamber (≤ 1.5 s incl. bake). Braziers ignite one by one; a whisper names the floor (table below) | Dread |
| 0:05–0:35 | Combat chamber 1: doors drop (0.4 s, `door_seal`), husks rise 0.6 s later ≥ 4 u from the hero and the door. On clear: doors lift, the opening urn breaks, loot gathers in a cascade | Mastery, then relief |
| 0:35–2:15 | 2 combat chambers, 1–2 transits. Door markers show what lies beyond | Anticipation, routing |
| ≈ 1:45 | Treasure branch, always off the main path: detour or not? | Decision |
| any | Trapdoor tell: an ash drift, ember motes every 2 s, a hollow footstep within 1.2 u. A slam opens it | Discovery |
| ≈ 3:00 | Elite chamber (main path): the floor's guaranteed meaningful drop roll | Triumph |
| ≈ 4:45 | Stairs: floor summary (items by rarity, XP, best find) and two thumb-zone buttons **Descend** / **Rest at the Chapel**. Rare+ left behind on the floor triggers "Leave it?" first | Respect for time |

**Floor names and whispers** (announce style `floor`, 2.0 s; ASCII, checked by `content-names`, §3.10):

| Floor | Name | Whisper (sub-line) |
|---|---|---|
| 1 | The Charnel Stair | The ash remembers every step. |
| 2 | The Niche Galleries | The dead keep their places here. |
| 3 | The Ember Nave | Something below still keeps watch. |

The HUD room label stays "Ossuary · II · Floor 2 · 7/13" (DOM, so `·` is allowed there); the floor name appears
only in the whisper banner, the floor map title and the stairs summary.

**Per-floor guarantees** (generator tests, §6.6): ≥ 1 elite chamber on the main path, ≥ 1 chest, exactly 1
secret, 5–6 sealed encounters (combat + elite chambers; never fewer than 5), 12–13 regular rooms, an autosave at every room
clear and transition, ≈ 29–32 kills [est] (§6.7).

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
  `src/sim/loot/ledger.ts` (`createLedger` for a new HeroDoc; ledger.ts imports only core, content and sim `types.ts`
  files) [W0 fix], `src/sim/loot/snapshots.ts` (the floor ground merge of `RunDoc.ground`; the same purity rule as
  ledger.ts) [r2.6, Inc 2 W0], `src/sim/hero/types.ts`, `src/sim/dungeon/types.ts` and `src/content/**`. It never imports `sim/world`,
  render, ui, input, audio, app or persist. The hero sheet in `ProfileView` (life, armour, Strike, Toughness) comes
  from `heroSheet(level, equipped)` in `src/sim/items/estimate.ts` (pure; it may use `sim/hero/derive` and
  `sim/stats` internally, a sim → sim import), so meta never imports `sim/hero/derive` or `sim/player` itself.
- `src/persist/**` may import `src/meta/types.ts` (its types and its constants `BAG_SIZE` / `RECOVERED_MAX`: the file
  holds only types, type-only imports and numeric constants) [W0 fix] and `src/sim/items/types.ts` (types only).
- `src/ui/**` never imports `src/render/**`. Icons reach the UI through an `ItemIconProvider` injected by the app (§11.1).
  `src/ui/**` may import `src/meta/types.ts` (types and the same constants) and `src/sim/items/types.ts` (types only).
  **`ProfileView` is declared in `src/meta/types.ts`** (not in `src/app/profile`); `src/app/profile` builds it.
- `src/render/**` may import `src/sim/**` (read-only accessors), `src/content/**` (pure data: the icon manifest, painter
  parameters) and `src/app/contracts.ts` (which therefore declares `BakeProbeResult`, re-exported by `ui/types.ts`)
  [W0 fix].
- `tests/arch-boundaries.test.ts` (W0) parses every import in `src/**` and enforces these rules plus the M1 rules
  (sim imports only core and sim; content imports only sim types; the three allowed cross imports in ARCHITECTURE.md).
  The code already has more cross-layer imports than ARCHITECTURE.md lists (§0: `ui → app/soak`, `ui →
  app/buildInfo`, `ui → persist/*`, `ui/hud/offscreen → input/math/layout`, `ui/preview → input, persist`). W0
  freezes the imports present at the W0 tag in `tests/fixtures/arch-allowlist.json` (file → module pairs); the
  test fails on any cross-layer import that is neither a rule above nor on the list, and on any list entry that no
  longer exists (so the list only shrinks). Adding an entry is a lead change recorded in ARCHITECTURE.md.

### 2.2 New modules (owner stream in brackets; streams in M2_PLAN §1.2)

| Path | Purpose |
|---|---|
| `src/sim/items/types.ts` [W0 → A] | Item contract (§3.1) |
| `src/sim/items/{roll,affixes,eligibility,stats,describe,equip}.ts` [A; `stats.ts` stub in W0] | Rolling, `itemStatLines`, `itemModifiers`, tooltip data model, equip rules (the single source: `meta/inventory` calls `equip.ts`, never re-implements a hand or ring rule) |
| `src/sim/items/{estimate,interesting}.ts` [W0 stub → C] | Strike/Toughness, `heroSheet`, `isInterestingRare` (C owns them in M2: they are hero-sheet maths, and moving them off A shortens A's Inc 1 critical path) |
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
| `src/app/profile/types.ts` [W0 → C], `src/app/profile/{ProfileService,lootSink,savePoints}.ts` [C] | `ProfileService` contract (§2.9); loads, reconciles and saves the profile; implements `LootSink` |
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

interface Entity      { /* … */ rank?: EntityRank }          // absent = normal; set inside createEnemy from EnemySpawnOptions (§5.5)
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
| { type: 'loot'; phase: 'drop' | 'land' | 'pickup' | 'gather' | 'reveal' | 'bagFull'; gid: number; uid: string;
    rarity: Rarity; veiled: boolean; pos: Vec2; method?: 'walk' | 'gather' | 'tap' }   // uid: toasts' ▲ markers [W0 fix]
| { type: 'currency'; phase: 'drop' | 'pickup' | 'convert'; gid: number; id: CurrencyId; amount: number; pos: Vec2 }
    // piles (LootView.currency), magnet pickups ("+12 Grave Ash"), the ground-cap conversion (§4.8) [W0 fix]
| { type: 'interact'; kind: InteractKind; phase: 'seal' | 'open' | 'reveal' | 'use'; id: number; pos: Vec2 }
    // [r2.6, Inc 2 W0] + roomId?: number — (kind, id, roomId) names one interactable (a floor world lists each door per
    // side under its edge id); the Ossuary director always sets it, the courtyard (one room) leaves it out
| { type: 'level'; entityId: EntityId; level: number }
| { type: 'boss'; event: 'enter' | 'phase' | 'defeated'; phase: number; entityId: EntityId }   // Inc 3
// 'announce'.style += 'room' | 'floor' | 'level' | 'loot' | 'boss' | 'secret'   (+ HOLD_SEC entries, §2.4)

// SfxId += (stub recipes in audio/synth/catalog.ts in the same W0 change; F replaces them). The W0 stubs are
// ≤ 10 ms of silence-level audio so the boot bake does not grow; every new id is baked after URGENT (BAKE_ORDER
// unchanged for M1 ids), and F's real recipes keep the catalogue's total boot bake within +25 % of M1's
// (report v3 logs boot and prepareForRun bake ms, §9)
'loot_drop_common' | 'loot_drop_magic' | 'loot_drop_rare' | 'loot_drop_legendary' | 'loot_drop_mythic'
| 'loot_pickup' | 'loot_gather' | 'loot_reveal' | 'currency_pickup' | 'ui_bag_full' | 'ui_equip'
| 'chest_open' | 'urn_break' | 'door_seal' | 'door_open' | 'trapdoor_reveal' | 'stairs_descend' | 'font_drink'
| 'level_up' | 'boss_bell' | 'boss_phase' | 'forge_salvage' | 'forge_enhance' | 'forge_socket' | 'forge_seal'

// GameEvents += (procs.ts PARTICIPANT entries in the same W0 change)
strikeResolved: { source: Entity; abilityId: string; tags: Tag[]; pos: Vec2; hits: number }  // once per swing, even 0 hits
  // [r2.6, Inc 2 W0] one emit per strike resolution: cleave steps 1–2 at the caster, Sundering Slam at its circle centre,
  // Leap at the landing point, Earthsplitter per fissure segment centre, Gale per tick; 'slam' tags reveal trapdoors (§6.9)
potionDrunk:    { entity: Entity; healed: number }
xpGained:       { entity: Entity; amount: number }
levelUp:        { entity: Entity; level: number }
itemDropped:    { gid: number; uid: string; rarity: Rarity; pos: Vec2 }           // participant: null
itemPickedUp:   { entity: Entity; uid: string; rarity: Rarity; method: 'walk' | 'gather' | 'tap' }
roomEntered:    { entity: Entity; roomId: number }
roomCleared:    { roomId: number }                                                // participant: null
interacted:     { entity: Entity; kind: InteractKind; id: number }                // [r2.6] + roomId?: number, as 'interact'
bossPhase:      { boss: Entity; phase: number }                                    // Inc 3

// Inc 3 delta
export type EnemyBehaviour = /* existing */ | 'boss_vigil';
interface DamageSpec { /* … */ fromStatus?: StatusId }   // DoT-tick origin (Psalm of the Vein, Martyrdom)
```

Consumers updated in the same W0 change (compile-driven): `combatIntensity` (dungeon: 'intermission' =
exploring), `WaveCounter` hides in dungeon mode, `RunTelemetry.observe` switches on mode, `isRunOver` /
`RunEndTracker` / `runRecord` lab-only, `offscreen.arrowsWanted` (dungeon: current-room foes only), `inLastStand`
(reads `enemiesRemainingInWave − enemiesAlive`; the room director sets **both** fields every step, §6.8),
`emptyIntent`, `input/intent.ts`, **`Game.ts clearEdges()`** (adds `pickupId = null` and `pickupNearest = false`, so
one pickup press (keyboard G, §4.10) or label tap fires once per sampled intent, not on every catch-up step; `tests/app-loop-edges.test.ts`
asserts it with a 3-step frame), `autoplay.ts`, `FxDirector`, `routeFx`, `Haptics`. New lab-visible fields
(`rank`) are not part of `tests/helpers/simHash.ts`, so lab hashes do not move; the golden test proves it.

`src/core/rng.ts` gains (W0):
- `hash32(...parts: number[]): number`, a uint32 mix of numbers used to seed keyed streams;
- `hashString64(s: string): string`: two independent 32-bit lanes over the UTF-16 code units, lane A = FNV-1a
  (`hashString`), lane B = a murmur3-style mix (`Math.imul` by 0xcc9e2d51 / 0x1b873593, seed 0x9747b28c,
  fmix32 finaliser), each written as 7 base-36 digits zero-padded → a 14-character id with ≈ 64 bits. Item uids
  use it (§2.7).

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
  /** Cache key; one bitmap per key, shared by every cell, the tooltip and toasts. */
  keyOf(req: ItemIconRequest): string;
  /** The cached bitmap (canvas, ImageBitmap or decoded image) to drawImage() into the caller's OWN canvas;
   *  null until painted or loaded. The returned object is never inserted into the DOM (a node can only be
   *  in one place, and cloneNode() does not copy canvas pixels). */
  icon(req: ItemIconRequest): CanvasImageSource | null;    // 40 pt art box = 120 px at DPR 3
  glyph(id: GlyphId): CanvasImageSource | null;
  /** Queue painting/decoding; painted in budgeted slices (§11.1). onReady fires once per key that became ready. */
  warm(reqs: readonly ItemIconRequest[], priority: 'now' | 'idle'): void;
  onReady: ((key: string) => void) | null;
}
```
The UI gives every cell, the doll strip, the tooltip and each toast its own 120 × 120 px `<canvas>` and draws the
shared bitmap into it; while `icon()` is null it draws the category silhouette (a CSS mask) and redraws on
`onReady`. The same contract serves `ManifestIcons` (a decoded `HTMLImageElement` is a `CanvasImageSource`).

**`src/input/types.ts`**: `ControlId += 'bag'`; `ButtonKind += 'bag' | 'loot'` (`'bag'`: the bag control's press;
`'loot'`: a touch-down on a veiled item's label, §7.7). **`src/input/math/layout.ts`** (F): `ControlLayout.bag:
CircleControl` (the existing `{ x, y, r, hit }` type; same size as pause, `PAUSE_MARGIN` beside it on the inner
side, mirrored with `leftHanded`); `CONTROL_IDS` and `controlCircle` include it. **`src/input/touch/TouchController.ts`**
(F): `CONTROL_KIND.bag`, `owners.bag`, and `TouchHost.hitLoot?(clientX: number, clientY: number): { gid: number;
veiled: boolean } | null`, called in `onDown` for a touch that becomes `'select'` (§4.10, §7.7).
**`src/audio/Haptics.ts`** (F): `PressKind += 'bag' | 'loot'`; `'loot'` is a single tap (no timer-driven second
pulse). The bag must also be avoided by everything that already avoids the controls: the camera's control keepouts
(`render/camera.ts`, D), the HUD off-screen arrow track (`ui/hud/offscreen.ts`, E) and the target frame's
`--hud-clear-r` shift (E); `input-bag-layout` and `render-camera-framing` cover it. **Visibility channel** [W0 fix]:
`ControlLayout.bag` is always computed, so those consumers add it only while it is shown; the shell (F) calls
`Renderer.setBagShown(on)` and `Hud.setBagShown(on)` with `ControlsView.bag != null` whenever that changes (W0 stubs
store the flag). The lab never calls them, so its framing and arrows are unchanged (`render-camera-framing` asserts the
lab framing with the bag hidden).

**`src/ui/screens/Screen.ts`**: `ScreenId += 'chapel' | 'inventory' | 'forge' | 'stash' | 'journal' | 'floorMap'`.

**`src/ui/types.ts`**
```ts
interface UiCallbacks { /* M1 unchanged */
  onEnterCourtyard(): void; onEnterChapel(): void; onDescend(descent: number): void; onContinueExpedition(): void;
  onRest(): void; onOpenInventory(): void; onCloseInventory(): void; onAbandonExpedition(): void;
  inventory: InventoryActions; getProfileView(): ProfileView | null; onResultsPrompt(a: PromptAnswer): void;
  setPreviewFeature(id: FeatureId, on: boolean): void;
  onBakeProbe(): Promise<BakeProbeResult>;             // Device tests → Dungeon bake probe (§9); F wires, D measures
  getStorageUsage(): StorageUsage;                     // per key, chars; plus navigator.storage.estimate() when available
  deleteOldReports(keepNewest: number): number;        // returns reports removed
  onUiMetric(ev: UiMetric): void;                      // report v3 UX metrics (taps, dead taps, decisions), §9
  onTesterFreeText?(text: string): void;               // Inc 4 tester profiles only (§9)
}
type UiMetric =
  | { kind: 'tap'; screen: ScreenId; target: string | null; at: number }   // target null = dead tap
  | { kind: 'inventoryOpen'; via: 'bag' | 'pause' | 'chapel'; at: number }
  | { kind: 'decision'; decision: DecisionLog }                            // §9 C7 definition
  | { kind: 'navigation'; choice: NavigationLog };                         // logged apart from C7
interface StorageUsage { keys: { key: string; chars: number }[]; totalChars: number; estimateBytes: number | null; quotaBytes: number | null }
interface BakeProbeResult { rows: { label: string; res: number; medianMs: number; maxMs: number }[]; peakRtMB: number; capped: boolean }
  // declared in app/contracts.ts (render produces it and may not import ui), re-exported here [W0 fix]
interface InventoryActions {     // every op returns { ok: boolean; reason?: string }; the UI re-reads ProfileView
  equip(uid: string, slot?: EquipSlot): OpResult; unequip(slot: EquipSlot): OpResult;
  salvage(uids: readonly string[]): OpResult; markJunk(uid: string, on: boolean): OpResult;
  favourite(uid: string, on: boolean): OpResult; sort(): OpResult; takeRecovered(uid: string): OpResult;
  markSeen(uids: readonly string[]): OpResult;   // sets flags.seen: clears the ember dot and the bag badge (§7.3) [W0 fix]
  enhance(uid: string): OpResult;                                                   // Inc 2
  socket(uid: string, glyph: GlyphId, index: number): OpResult; unsocket(uid: string, index: number): OpResult;
  seal(uid: string, verse: VerseId): OpResult;                                     // Inc 4
  toStash(uid: string, tab: number): OpResult; toBag(uid: string): OpResult;       // Inc 4
}
interface RunSummary { /* M1 fields */ kind?: 'lab' | 'courtyard' | 'expedition'; spoils?: SpoilsSummary }
interface PromptAnswer { runId: string; again: boolean | null; bestFindUid: string | null; excitement: 1 | 2 | 3 | 4 | 5 | null }
```
`ProfileView` (declared in `src/meta/types.ts`; immutable snapshot built by C's `src/app/profile`): hero card
(level, xp, xpToNext, Strike, Toughness, life, armour), equipped, bag, recovered, wallet, glyphs, stash (Inc 4),
journal summary (Inc 4), `saveHealth`, plus a `compare(uid, slot?)` model and per-cell markers.

**`src/ui/hud/announceQueue.ts` HOLD_SEC**: room 1.2, floor 2.0, level 1.6, loot 2.0, boss 2.5, secret 1.6.

### 2.5 Session interface (W0 extracts the lab; `src/app/session/types.ts`)

```ts
export type SessionKind = 'lab' | 'soak' | 'courtyard' | 'expedition';
export type SessionEnd = 'victory' | 'defeat' | 'abandoned' | 'completed' | 'stopped' | 'rest';
export interface LaunchOpts {
  /** 'reset': fresh timing (a new run). 'keep': keep the frame clock so the swap frame counts in the frame stats
   *  (the M1 `nextSoakLoop` behaviour, soak loops only). 'transition': chamber/floor swap (§6.1): the stepper
   *  accumulator is reset to exactly one SIM_DT (no 0.25 s catch-up burst), and the next frame is tagged
   *  'transition' (excluded from frame percentiles, long-frame counts, hitch markers and the governor window;
   *  reported on its own as "transition max frame"). */
  clock: 'reset' | 'keep' | 'transition';
  reason: string;
}
export interface SessionHost {
  launchWorld(world: World, opts: LaunchOpts): number;          // returns swap ms; hud.reset(); telemetry re-attach
  /** Starts a run recorder; the SESSION owns and closes it (a new one per run or soak, as M1's beginTelemetry). */
  beginTelemetry(meta: TelemetryMeta): RunTelemetry;
  readonly ui: UiManager; readonly renderer: Renderer; readonly audio: AudioEngine; readonly stats: FrameStats;
  readonly features: FeatureView; readonly profile: ProfileService | null;            // null for lab and soak
  now(): number;
}
export interface GameSession {
  readonly kind: SessionKind;
  readonly world: World;
  start(host: SessionHost): void;
  /** The intent for one fixed step. Absent = the shell's sampled intent (lab, courtyard, expedition). The soak
   *  returns `bot.decide(w)` (M1 stepOnce behaviour). Called once per step, after clearEdges on catch-up steps. */
  intent?(w: World, sampled: InputIntent): InputIntent;
  /** Once per rendered frame, after stepping, drainFx, render and HUD. `fx` is this frame's drained list (read
   *  only). 'end' = the session has already driven its own end screen through host.ui (results, the soak report
   *  via ui.endSoak, or the title) and the shell drops it. */
  afterFrame(now: number, intervalMs: number, fx: readonly FxEvent[]): 'continue' | 'end';
  /** What the shell shows: 'menu' = the pause menu; 'pill' = the soak pill only (M1 soak pause). */
  pause(reason: string): 'menu' | 'pill';
  resume(): void;
  onHidden(): void;                 // safe-point save (pagehide / visibilitychange), synchronous
  end(status: SessionEnd): void;    // abandon/stop from outside (title, Stop soak, context loss)
  summary(): RunSummary | null;     // null for the soak (it ends on its report, not on results)
}
```
- W0 moves the lab run and the soak out of `Game.ts` into `LabSession.ts` / `SoakSession.ts` with **no behaviour
  change**, proven by the existing smoke soak pass, every M1 smoke pass and the lab golden test. `Game.ts` keeps the
  loop, input, pause, context loss and screens; it holds one `GameSession`. The soak keeps `clock: 'keep'` for its
  loop swaps, its 30-min clock fed from `intervalMs`, its pill on pause and its report screen on finish.
- New modes are new files (`CourtyardSession.ts`, `ExpeditionSession.ts`), so F's integration of a mode never
  serialises on `Game.ts`.
- Chamber transitions use `clock: 'transition'`. The fade is a DOM overlay (`.hc-fade`, in `src/style.css`)
  animated with a CSS `opacity` transition only (compositor-driven), so it keeps running through the frame that
  bakes synchronously inside `Renderer.setWorld`.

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
  smoke and the lead's own device check (when available) pass. Inc 1 [W0 fix]: `courtyard` is `preview` at the
  contract tag (streams merge A → F; nothing half-built is reachable from the title) and the lead sets it `on` in the
  integration commit after the spoils smoke pass; the smoke pass opts in through `hc.preview`. [Done at the Inc 1
  integration: `courtyard` is `on`; the spoils pass no longer opts in.]
- Features that load side files from `public/` (`SIDE_FILE_FEATURES`: `manifestIcons`) are never enabled in the
  single-file build (`__SINGLE_FILE__`), §11.1.
- The service worker installs a new build and applies it at the **next launch** (ARCHITECTURE.md PWA).
  Every playtest instruction says: open the app once, close it from the app switcher, open it again, check the
  build id on the title screen.

### 2.7 RNG streams

| Stream | Seed | Used by | Persisted |
|---|---|---|---|
| `world.rng` | chamber/floor world: `hash32(runSeed, descent, floor, roomId, visit, ledger.attempt)` | combat, AI, proc chances, status chances | no |
| Floor generation | `hashString('oss:' + GEN_VERSION + ':' + runSeed + ':' + descent + ':' + floor)` | generator; `fork('enc:'+roomId)` for packs; `fork('retry:'+k)` | `runSeed` |
| Loot | `new Rng(hash32(ledger.seed, ledger.run, hashString(ref.key), rollIndex))` | every drop roll | ledger |
| Anchor draws | `new Rng(hash32(ledger.seed, 0xA7C4))` once at hero creation | `rareAnchorAtSec`, `legendaryAnchorAtSec` | ledger |
| Anchor item construction | `new Rng(hash32(ledger.seed, ledger.run, hashString(ref.key), rollIndex, 0xA2C1 + k))`, k = 0..7 | the interesting-Rare anchor's rerolls (§4.6) | no |
| Forge | `AccountDoc.forgeRng` (uint32 state) | salvage amounts | account |
| uid | `hashString64(ledger.seed + ':' + ref.key + ':' + rollIndex)` (§2.3; two independent 32-bit lanes, 14 chars; `itemUid` in `sim/loot/drops.ts`) [r2.3: *salted with the hero's ledger seed: without it every hero and device got the same uids, so a hero re-created under the account's kept id re-dropped uids its predecessor had salvaged (`AccountDoc.removedUids`) and they were suppressed silently; multi-hero and the account stash would collide the same way*] | item uids | in the item |

**Drop keys** name a source once per run and never carry the death attempt: `'cy:<run>:p<pack>:e<spawn>'`,
`'o:<run>:d<descent>:f<floor>:r<room>:s<spawn>'`, `'o:<run>:d1:f2:r9:chest1'`, `'o:<run>:d1:f1:urn'`,
`'o:<run>:d1:f3:vigil'`, `'o:<run>:d1:f2:secret'`. `rollIndex` (0, 1, 2 …) numbers the item rolls of one source
and is part of every per-item seed and uid, so the two items of an elite, chest or secret drop never share a uid.
`ledger.attempt` seeds only `world.rng` (the fight after a death plays out differently); it never enters a loot key.

Consequences:
- Loot never shifts the combat sequence; the harness calls exactly the same `rollDrops`. New M2 code draws
  `world.rng` only when its stat or power is non-zero, so the lab stays bit-identical (§12.2).
- **A source rolls at most once per run.** `LootLedger.rolledKeys` (§4.2) records every source key the moment it
  rolls, in the same HeroDoc write as the items it produced; a key already in it rolls nothing and grants no XP.
  So a resumed room re-drops nothing even when the run write failed after the hero write (§8.4), and a re-killed
  spawn never re-rolls against an advanced ledger. `LootSink.knownUid` is a second guard for items.
- A crash **before** the hero write re-creates the same world from the same checkpoint and re-rolls the same
  keys against the same (unadvanced) ledger, so the same items drop again; a crash after it drops nothing twice.
- A death never re-rolls anything (§5.6): spawns killed before it stay dead, and only living spawns re-arm, with
  the keys they always had.

### 2.8 Step order (`src/sim/step.ts`, W0)

0 copy prev → 1 `updatePlayer` → 2 `updateAI` → 3 `updateActions` → 4 `updateProjectiles` → 5 `updatePhysics` →
6 `updateStatuses`, `updateVitals` → **6a `updateLoot(w, intent)`** (the dead-source sweep of §4.2 step 2, then
pickup, gather, magnet, landing) → 7 `updateDirector` (lab) → **7a `updateDungeon(w, dt)`** (room director,
interactables, exits; sets `enemiesAlive` and `enemiesRemainingInWave`) → 8 time, cleanup, spatial rebuild. Both
new hooks are no-ops for worlds without their runtime (the lab). Cleanup at step 8 never removes a registered
source before 6a has swept it (registered corpses stay in the registry until rolled, independent of the 6 s fade).

### 2.9 Contracts W0 must stub (compiling no-op implementations on day 1)

Every type a day-2 stream codes against exists at the W0 tag with a compiling stub, so no stream waits on another
stream's first merge. File owners after W0 are in M2_PLAN §2.4.

```ts
// src/app/profile/types.ts (C)
export type SaveHealth = 'ok' | 'failing' | 'readOnly';
export interface ProfileService {
  load(): ProfileLoadReport;                       // reconcile (§8.4) runs inside
  readonly saveHealth: SaveHealth;
  view(): ProfileView;                             // src/meta/types.ts
  readonly actions: InventoryActions;              // src/ui/types.ts
  lootSink(): LootSink;                            // src/sim/loot/types.ts
  heroSpec(carry: HeroCarry | null): HeroSpec;     // src/sim/hero/types.ts
  playSec(): number;
  addPlaySec(sec: number): void;                   // the session reports unpaused play
  savePoint(reason: SavePointReason): boolean;     // deferred and spread (§8.4); false = a write failed
  flushNow(reason: 'hidden' | 'pagehide'): boolean; // synchronous, every dirty doc
  readonly isDebug: boolean;                       // in-memory hero (§8.7)
  beginRun(mode: 'courtyard' | 'ossuary', areaLevel?: number): RunStartInfo; // W0: advances ledger.run, counts the run
  syncHero(level: number, xp: number): void;       // W0
  // Inc 1 additions (C; OPTIONAL so older fakes compile; createProfileService implements all):
  attachWorld?(src: ProfileWorldSource | null): void; // hero writes snapshot the live ledger and level/XP
  syncLedger?(ledger: LootLedger): void;
  pump?(): void;                                   // one queued safe-point write per frame (§8.4)
  onVisible?(): void;                              // visible again: drop the SaveStore slot caches (§8.8)
  saveStats?(): ProfileSaveStats;                  // report v3 Saves
  storageUsage?(): { keys: StorageKeyUsage[]; totalChars: number }; // Device tests → Storage
  firsts?(): Readonly<HeroDoc['firsts']>;          // Inc 1 integration: lifetime C2 firsts for report v3 (§9)
}
export type SavePointReason = 'roomClear' | 'transition' | 'stairs' | 'bossPhase' | 'menu' | 'chapel' | 'runEnd';

// src/sim/dungeon/types.ts (B) — besides §6.5
export interface RoomStart { layout: DungeonLayout | null; room: RoomInstance; fromDoor: number | null;
  areaLevel: number; cleared: boolean; killedSpawns: readonly number[]; chestsOpened: readonly number[];
  fontsUsed: readonly number[]; secretRevealed: boolean; bossPhase?: 1 | 2; visit: number }
  // [r2.6, Inc 2 W0] FINAL in sim/dungeon/types.ts: + run, arrival (RoomArrival), presentation?, clearedRooms,
  // urnPending, roomKills?; killedSpawns hold PLAN SPAWN INDICES (the drop key's s<n>), not socket ids
export interface CourtyardStart { runSeed: number; run: number; heroLevel: number; areaLevel: number }
export function startCourtyard(w: WorldLike, s: CourtyardStart): void;      // F's CourtyardSession calls it
export function startDungeonRoom(w: WorldLike, s: RoomStart): void;         // F's ExpeditionSession calls it
export function courtyardRoom(map: MapData): RoomInstance;
export interface SpawnSocket { id: number; pos: Vec2; group: 'a' | 'b' | 'c' | 'd' | 'elite' | 'gate' | 'rise' }
export interface EncounterPlan { budget: number; motif: string; packs: { defs: { defId: string; socket: number;
  elite?: EliteModifierId }[]; trigger: 'enter' | { remainingAtMost: number; orAfterSec: number } }[] }
export interface InteractableView { id: number; kind: InteractKind; pos: Vec2; state: 'idle' | 'locked' | 'open' | 'used' | 'hidden'; roomId: number }
  // [r2.6, Inc 2 W0] + edge?, to?, tell?; (kind, id, roomId) names one view (a floor world lists each door per side)
export function interactables(w: WorldLike): readonly InteractableView[];  // D's InteractableLayer reads it

// src/sim/items/{stats,estimate,interesting}.ts (stats: A; estimate, interesting: C)
export function itemStatLines(item: ItemInstance): ItemStatLines;
export function itemModifiers(item: ItemInstance, slot: EquipSlot, out: StatModifier[]): void;
export interface HeroSheetView { level: number; life: number; armour: number; strike: number; toughness: number }
export function heroSheet(level: number, equipped: Readonly<Partial<Record<EquipSlot, ItemInstance>>>, areaLevel: number): HeroSheetView;
export function estimate(level: number, equipped: Readonly<Partial<Record<EquipSlot, ItemInstance>>>, areaLevel: number): { strike: number; toughness: number };
export function isInterestingRare(item: ItemInstance, hero: { level: number; equipped: Readonly<Partial<Record<EquipSlot, ItemInstance>>>; areaLevel: number }): boolean;

// src/sim/loot/types.ts (A) — besides §4.2
export interface LoadoutSummary { weaponHands: 1 | 2; offhand: BaseCategory | null; slotsEmpty: readonly EquipSlot[];
  slotsCommon: readonly EquipSlot[] /* lead ruling on B's request 2 (Inc 1): the opening urn's empty-or-Common rule */ }

// src/meta/types.ts (C) — besides §8.2
export interface ExpeditionStats { kills: number; elites: number; roomsCleared: number; deaths: number; damageDealt: number;
  damageTaken: number; itemsByRarity: Record<Rarity, number>; ash: number; embers: number; xp: number; levels: number; bestFindUid: string | null }

// src/ui/types.ts (L) — besides §2.4
export interface SpoilsSummary { items: { uid: string; rarity: Rarity; name: string; upgrade: boolean }[];
  currency: Partial<Record<CurrencyId, number>>; xp: number; levelsGained: number; bestFindUid: string | null }

// src/app/session/types.ts (L) — besides §2.5
export interface TelemetryMeta { kind: 'run' | 'soak' | 'courtyard' | 'expedition'; tier: PowerTierId; seed: number;
  startWave?: number; soakPlannedMs?: number; heroId?: string; debugDrops: boolean }

// src/sim/hitHooks.ts, src/sim/items/powers/index.ts (A-lead, Inc 3 W0) — besides §3.8
export interface Handle { remove(): void }                     // idempotent
export interface HookRegistrar { proc(def: ProcDef): Handle; hit(h: HitHook): Handle; cost(h: CostHook): Handle;
  param(abilityId: string, key: string, op: { add?: number; mul?: number }): Handle; removeAll(): void }
```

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
| 5 Scythe (see note) | 2.4 | 110 | 0.90 | sweep | 0 | 0.25 |
| 6 Glaive | 2.5 | 90 | 1.00 | spin | 0 | 0.45 |
| 7–10, 12, 13 one-handers | 1.9 | 60 | 1.00 | thrust (7), sweep (8, 10, 12, 13), overhead (9) | 0 | 0.35 |
| 11 Bone Knife | 1.7 | 50 | 1.00 | thrust | 0 | 0.40 |
| 14–18 ranged and caster ("haft") | 1.8 | 70 | 0.80 | sweep | 0 | 0.30 |

Feel lands in Inc 2 (cut line: per-category values for 2H / 1H / haft). The lab hero has no item and reads
the greatsword defaults, so lab numbers are unchanged.

**Scythe arc** [M2 decision: *ITEM_DESIGN's feel column writes the greatsword as "r 2.3, 75°", which is the M1
code's half-angle (`tuning.ts` `halfAngle: 75 * DEG`, M1_COMBAT_SPEC "half-angle 75°"), so the column's degrees
are half-angles; the scythe's "110° arc" is read in the same notation*]. `arcDeg 110` is a 110° half-angle (a
220° sweep around the Revenant). A 55° half-angle would make the "pull-through" scythe narrower than the reference
greatsword, which contradicts its feel text. W0 writes "half-angle" into the ITEM_DESIGN feel column for both rows.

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
   Legendary 0; Mythic 1 [M2 decision: *ITEM_DESIGN says "fixed per item (0–1)" without listing them*]. **Exception:**
   a base whose row says "always 1 socket" (#44 Tin Locket) has exactly 1 socket at every rarity, so The Listening
   Heart has 1 socket [M2 decision: *the base's defining property wins over the rarity rule*].
9. **Marks:** Magic 6, Rare 3, Legendary 2, Mythic 0, Common 0. **Veiled** = rarity ∈ {legendary, mythic}.
10. **Named items:** power rolls uniform in each range, rounded to `step`.
11. **uid** = `hashString64(ledger.seed + ':' + ref.key + ':' + rollIndex)` (§2.7, r2.3); `defVersion = ITEM_DATA_VERSION`.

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
  A `HeroSpec` with **no weapon item** (test helpers, never a saved hero: reconcile refills an empty weapon slot)
  swings the M1 9–15 rather than 0 (`heroStatSheet` fallback; Inc 1, C).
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
| `resourceCostReduction` (59) | `player/slots.ts canAfford/payCost` | Cost × (1 − r), r ≤ 0.8. [r2.6: activation costs only in Inc 2; Reaping Gale's per-second drain is not a cost] |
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
- Legendaries: 2 random affixes, 0 sockets (The Listening Heart: 1, its Tin Locket base's fixed socket, §3.4 step 8).
  Mythic: 4 fixed, 1 socket.
- **The Mythic in M2 is practically out of reach** and is presented that way: area 16 exists only on Descent V
  floor 3 and its Vigil, the base chance is 0.00045, and its expected rate is ≈ 0.06–0.1 per hour of Descent V play
  [est], so its first-drop P50 is ≈ 7–12 h of Descent V play (plus ≈ 1.5 h to unlock Descent V) [est]. STATUS states
  this; the journal does not count it towards completion (§7.10); Device tests → "Try a reveal" offers a Mythic
  (§7.7) so its beam, halo and reveal can be seen on the phone.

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
- **Glyph type weights** when a source drops a glyph (rates in §4.1) [M2 decision: *MASTER §5.1 names Kindre and
  Vael as the Ashen Marches' signature loot; ITEM_DESIGN gives no weights*]: Vael 1.5, Kindre 1.5, Morrah 1,
  Haemra 1, Anvar 1 (`GlyphDef.weight`), then × 2 for a glyph required by a Verse recorded in the journal (§4.7).
  TF never changes them (§4.4).
- Socket: insert free; remove 5 Ash × depth (5 Ash); glyph returned intact.
- **Seal** (Forge): Common or Magic; glyph set matches (order free); grain and category match; socket count =
  glyph count = 2; one Verse per item; cost 30 Ash + 2 Embers; two-press confirm with "Sealing cannot be undone in
  this version" (Unseal is M3). Magic affixes kept; glyph bonuses kept. Salvaging a sealed item destroys its glyphs
  [M2 decision: *implied by §6, now stated*]; the salvage confirmation says so ("The sealed glyphs are lost").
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
| The Ashen Vigil | 4, + 1 bonus roll on the first kill **per Descent** (Descent I: Magic-or-better; II–V: Rare-or-better) | Magic | 1 / 2.5 / 8 (Descent I: 3) / 10 | +2 | 20 + 4 (d − 1) | 1 + ⌊d/2⌋ | 25 % (1) |

Gates (§4.3) apply to every row: no Rare below area 4, no natural Legendary before 20 min of play or outside the
Ossuary, no Mythic below area 16. Courtyard Spoils uses the kill, elite, chest and urn rows at its area (§6.11)
and never rolls Legendary or Mythic.

[M2 decisions in this table]
- Elite Ash, chest/urn/secret Ash, boss currency, chest/secret/boss glyph rates: *missing in the docs*.
- Secret reliquary 2 rolls, Magic floor (doc: 3 rolls, Rare floor): *one per floor would put the first-Rare P50
  at ≈ 6 min* (GAME_BALANCE §8.6 needs 20).
- The Vigil uses **elite-level Rare** and **mini-boss Legendary/Mythic** multipliers (Rare × 2.5, Legendary × 8,
  Mythic × 10; doc boss × 8 / × 16 / × 20): *MASTER §5.1 calls it a mini-boss, and an M2 player kills it ≈ 3.9
  times an hour against the model's 0.6 bosses/h; at Rare × 5 the Vigil alone gave ≈ 4 Rares/h and pulled the
  first interesting Rare P50 to ≈ 15 min (§4.12)*. On Descent I its Legendary multiplier is × 3: *the first Vigil
  kill (P50 ≈ 16 min) must not carry ≈ 10 % of all first Legendaries*.
- First-kill bonus per Descent: *Descents are M2's stand-in for distinct bosses*. Descent I's bonus has a Magic
  floor, not a Rare floor [M2 decision, r2]: *with the Rare floor the hero's first Vigil kill alone puts the first
  interesting Rare P50 at ≈ 16 min, below C2's 17–23 band (§4.12)*. It is the first knob back (§4.13) if the
  harness shows P50 above 23 min.
- **Martyr's Tears:** 2 on the hero's **first Vigil kill only** (not per Descent); no M2 sink (wallet line "kept
  for rites not yet known").
- Set check disabled in M2 (every M2 area < 18). Ruined relics not rolled (Restore is M3).
- Summons (`data[SUMMONER_KEY]`), Vigil choir adds and dummies are never registered as sources: no loot, no XP.
- Glyph type weights: §3.9.

### 4.2 Pipeline and contract (`src/sim/loot/types.ts`)

```ts
export interface LootLedger {           // per hero, persisted in HeroDoc (the only source of run / attempt)
  seed: number; run: number; attempt: number;
  rollsSinceLegendary: number; legendaries: number; mythics: number; pityForced: number;
  rareAnchorAtSec: number; legendaryAnchorAtSec: number;           // drawn once at hero creation (§4.6)
  anchors: { interestingRare: boolean; firstLegendary: boolean; essential2h: boolean };  // C2 metric flags (set at pickup)
  anchorFired: { rare: boolean; legendary: boolean };              // the forced anchor item was rolled (fires once)
  vigilFirstKills: number[];            // Descents whose first-kill bonus is spent
  namedFound: string[]; mythicEligibleSec: number;
  rolledKeys: string[];                 // source keys already rolled this run (≤ 512, cleared when ledger.run advances)
}
/** Fixed for one world; installLoot takes it. */
export interface LootContext { areaId: AreaId; areaLevel: number; descent: number; floor: number; classId: ClassId;
  playSecAtWorldStart: number; knownVerses: readonly VerseId[]; firstRuns: boolean;
  debugForce?: Rarity }                 // ?forceDrop (§8.7): the next registered source's first roll is this rarity
/** Built per roll by the runtime (live values) and passed to the pure rollDrops; the harness builds the same. */
export interface LootRollCtx extends LootContext {
  playSec: number;                      // ctx.playSecAtWorldStart + w.time (deterministic; pause never steps w.time)
  heroLevel: number; tf: number;        // read from the hero entity at roll time (level-ups and equips mid-world count)
  loadout: LoadoutSummary;              // from the hero's equipped items at roll time
}
export interface DropRef { kind: DropSourceKind; key: string; pos: Vec2; roomId: number; descent?: number }
//   key grammar in §2.7 — e.g. 'cy:3:p2:e4' (run 3, pack 2, spawn 4) · 'o:7:d1:f2:r9:s3' · 'o:7:d1:f2:r9:chest1'
export type Drop = { kind: 'item'; item: ItemInstance } | { kind: 'currency'; id: CurrencyId; amount: number } | { kind: 'glyph'; id: GlyphId };
export interface LootSink {
  bagFree(): number; tryTakeItem(item: ItemInstance): boolean; addCurrency(id: CurrencyId, n: number): void; addGlyph(id: GlyphId): void;
  /** True if the uid is in the bag, equipped, recovered, the stash or AccountDoc.removedUids. */
  knownUid(uid: string): boolean;
}
export interface GroundItem { gid: number; item: ItemInstance; pos: Vec2; from: Vec2; landAt: number; roomId: number; hidden: boolean; state: 'ground' | 'gathering' | 'taken' }
export interface GroundSnapshot { item: ItemInstance; x: number; y: number; roomId: number }
export interface LootFilterRule { commonBelow: number; magicBelow: number }   // from Settings
export interface GroundCurrency { gid: number; id: CurrencyId; amount: number; pos: Vec2; from: Vec2; landAt: number; roomId: number }  // [W0 fix]
export interface LootView { readonly ground: readonly GroundItem[]; readonly currency: readonly GroundCurrency[]; readonly version: number }

export function installLoot(w: WorldLike, init: { ledger: LootLedger; ctx: LootContext; sink: LootSink; filter: LootFilterRule;
  gather: boolean; autoPickup: boolean; ground?: readonly GroundSnapshot[] }): void;   // absent = no-op world (the lab)
export function registerLootSource(e: Entity, ref: DropRef): void;                   // B calls it at spawn
export function dropFrom(w: WorldLike, ref: DropRef): void;                          // chests, urns, the boss script
export function updateLoot(w: WorldLike, intent: InputIntent): void;                 // step 6a
export function lootView(w: WorldLike): LootView | null;
export function lootLedger(w: WorldLike): LootLedger | null;                         // the shell saves it at safe points
export function rollDrops(ref: DropRef, ctx: LootRollCtx, ledger: LootLedger, out: Drop[]): void;   // pure; harness = game
```

1. **Register.** The director registers every spawned enemy with a `DropRef` key (per-world registry: a `Set` of
   entities plus a `WeakSet` of rolled ones); chests and urns call `dropFrom` when they open.
2. **Kill.** The runtime subscribes with **`w.events.on('killed', …)`**, never `registerProc` (whose depth guard
   ignores kills from `procDepth ≥ 1` hits and whose 64-per-step budget can saturate). The handler rolls at once
   for a registered, unrolled target. Because `EventBus` silently drops emits nested ≥ 8 deep, the handler is not
   the authority: **step 6a sweeps the registry every step** and rolls every registered source that is dead and not
   yet rolled (≤ 30 sources per chamber; no allocation). Only the hero's side can damage hostiles in M2, so every
   registered death counts. XP (§5.2) is granted on the same two paths with the same rolled-once rule. Tests
   (`loot-runtime`): a kill by a `procDepth 1` power hit drops and grants XP; with the bus forced to drop the
   `killed` emit (nesting 8), the sweep still drops exactly once; a key in `ledger.rolledKeys` drops nothing.
3. **Roll.** `rollDrops`: if `ref.key` is in `ledger.rolledKeys`, nothing; else append it, then item count from the
   source → per item (`rollIndex` 0, 1, …): anchors and pity first, then the cascade, then `rollItem`; currency;
   glyphs (Inc 4). Every item roll increments `rollsSinceLegendary`. The runtime drops any item whose uid
   `sink.knownUid` already knows (and logs it in the report as "suppressed duplicate"; expected 0).
4. **Ground.** Drops scatter on 12 deterministic ring offsets (0.6–1.4 u) snapped to walkable tiles of the same
   room, else the corpse position; FX `loot/drop`. Items are fully rolled at drop time, so the beam already shows
   the rarity; Legendary-class items are veiled ("Veiled relic" label, ember beam). Landing after 0.35 s (FX `land`).
5. **Pickup** (§4.10) → `sink.tryTakeItem` → GameEvent `itemPickedUp`, FX `pickup`; a veiled item plays the reveal (§7.7).
6. **App sink** (C's `src/app/profile/lootSink.ts`): adds to the HeroDoc bag (stamps `acquired.at`), marks dirty,
   saves at the next safe point. The ledger (with `rolledKeys`) is saved in the same HeroDoc write.

### 4.3 Rarity cascade (GAME_BALANCE §8.2)

- Order Mythic → Legendary → (Set: disabled) → Rare → Magic; the first success wins; else Common (Vigil rolls fall
  to Magic). Chance = `base × sourceMult × (1 + TF_eff(r))`, capped 0.5 (Magic 0.7). Bases: Magic 0.27, Rare 0.05,
  Legendary 0.0032, Mythic 0.00045.
- **A check is skipped when its eligible pool is empty** (all gates read `areaLevel`, never item level, so source
  ilvl bonuses cannot open a gate early):
  - **Mythic:** `areaId 'ossuary'`, area ≥ 16, pool `inc3`+.
  - **Legendary (natural):** `areaId 'ossuary'`, `areaLevel ≥ legendaryMinArea` (**4**), `playSec ≥
    legendaryMinPlaySec` (**20 min**), and at least one named item with `minArea ≤ area` in the active pool.
  - **Rare:** `areaLevel ≥ rareMinArea` (**4**: Descent I floor 3 onward; the courtyard from hero Lv 5, §6.11).
  - [M2 decision, r2: *M2 has no awakening tutorial or campaign gating, so these gates stand in for the §8.6
    model's "Rares from min 8" and "Legendary eligible from min 15". r1 gated Rares on item level ≥ 3, which the
    elite/chest/urn +1 bonus reached at area 2 (Descent I floor 1, the courtyard), i.e. from minute 1–3; the
    estimate then put the first interesting Rare P10 at ≈ 7 min and the first Legendary P10 at ≈ 16–19 min,
    both outside their bands (§4.12).* All three are knobs (§4.13).]
  - Anchors and pity bypass the played-time gate but not `areaId` (both fire only in the Ossuary); the
    interesting-Rare anchor bypasses the Rare area gate (it fires on floor ≥ 2, §4.6).
- Rarity floors from the source apply after the cascade.
- **Legendary pick:** weight 1 × source weight (Vigil: Bastion × 4) × 1.5 if not yet found (discovery; GAME_BALANCE
  §8.4 #7 says "the first copy of a named item is always a drop", which M2 implements as this × 1.5 weight; W0 writes
  that reading back). Normal drops may be "wrong-hand" finds; only anchors exclude items unusable with the current
  loadout.
- χ² tests (§12.3) compare against the §8.2 per-item probabilities at area 40 (Set folded into Common) and at M2
  areas. The area-40 test passes an explicit pool override (`pool: 'inc3'`, all named items, every gate open), so
  the Legendary check runs in Inc 1 too, where the active `'inc1'` pool has no named item.

### 4.4 Treasure Find (GAME_BALANCE §8.3; ROADMAP change recorded in §15)

`TF_eff(r) = K_r (1 − e^(−TF/K_r))`, K Magic 4.0, Rare 2.5, Legendary/Set 1.5, Mythic 0.75; TF = hero sheet's final
`treasureFind` (families 68 of Gleaning, 69 Gilded; live from Inc 1). TF never affects quantity, pity, anchors,
glyphs or first-kill guarantees (one test each).

### 4.5 Bad-luck protection (GAME_BALANCE §8.4 #1, #8)

- Legendary pity per hero, hidden: n = item rolls since the last Legendary or Mythic. For n > 150 the Legendary
  chance × (1 + (n − 150)/50). At n ≥ 300 the next elite, chest, secret or Vigil roll **that is Legendary-eligible
  by area** (Ossuary, area ≥ 4) is upgraded to Legendary (`pityForced++`); a roll at area < 4 or in the courtyard
  never upgrades and the upgrade waits. Resets on any Legendary or Mythic. Counts from the hero's first roll
  (courtyard included).
- Mythic soft ramp: after 12 eligible hours (area ≥ 16 play time, `mythicEligibleSec`) × (1 + 0.1 per further hour). No hard pity.

### 4.6 Anchors: played-time aware [M2 decision; owner confirms in Q2]

*Reason: §8.6's anchor times U(22, 32) and U(45, 75) assume 15-minute floors; with 5-minute floors the literal
"floor-2 elite" and "first boss kill" anchors fire at ≈ 5 and ≈ 16 minutes and fail C2.*
- At hero creation draw `rareAnchorAtSec ~ U(22, 32) min` and `legendaryAnchorAtSec ~ U(45, 75) min` (§2.7).
- **`playSec`** counts unpaused gameplay only, in every mode (courtyard and Ossuary; menus, inventory, Chapel and
  pause excluded). **Every C2 time, every `HeroDoc.firsts` entry and every anchor uses `playSec`**; session time is
  never used. Inside a world the runtime computes it as `ctx.playSecAtWorldStart + w.time` (deterministic).
- **First interesting Rare anchor:** the first elite, chest or secret roll on an Ossuary floor ≥ 2 with
  `playSec ≥ rareAnchorAtSec`, `anchorFired.rare = false` and `anchors.interestingRare = false` becomes a Rare that
  **is built to pass `isInterestingRare`**:
  1. Slot: for each slot the hero can use, estimate the gain of a reference Rare of that slot (base by drop
     weight, its first 2 families from the useful list at their tier mean, the item-level unlock) with `estimate()`
     against what is equipped (an empty slot against the starter baseline below); take the largest gain (ties by
     slot order).
  2. Roll: base, 2 useful families, 2 normal families, values, with the anchor-construction stream (§2.7); test
     `isInterestingRare`; up to 8 attempts (k = 0..7). If none passes, keep the attempt with the largest gain and
     log "anchor fallback" in the report (the harness counts these; target 0).
  3. `anchorFired.rare = true` at roll time, so it fires once; `anchors.interestingRare` (the C2 metric) is set when
     an interesting Rare is **picked up** (this one or a natural one). Leaving it behind triggers "Leave it?" (§4.8).
- **First Legendary anchor:** the first **Ossuary elite, chest, secret or Vigil** roll with `playSec ≥
  legendaryAnchorAtSec`, `anchorFired.legendary = false` and no Legendary yet becomes an anchor-eligible Legendary
  usable with the current loadout: Coil 0.40, Treads 0.35, Bastion 0.25 (only with a one-hander equipped). It
  ignores the played-time and area gates. [r2: *r1 waited for the next Vigil kill, up to ≈ 21 min after the
  anchor time, which put the estimated P90 at ≈ 78 min, at the top of the 59.5–80.5 band; firing on the next
  meaningful roll puts it at ≈ 70 min (§4.12)*.]
- **Anchor mode** (`LEGENDARY_ANCHOR_MODE` in `content/loot/rules.ts`): `'playedTime'` (default, above) or
  `'firstKill'` (GAME_BALANCE §8.4 #2 literally: the first Vigil kill on Descent I gives a Legendary if none has
  dropped; the played-time anchor is then off). `'firstKill'` is kept as a tested fallback because the owner has
  not yet confirmed the played-time rule (Q2); with it the first Legendary P50 ≈ the first Vigil kill (≈ 16 min
  [est]) and C2 needs a §8.6 update. **ROADMAP C8 is reworded only after the owner answers Q2** (§15).
- **Every first kill per Descent:** + 1 bonus roll (Descent I: Magic-or-better; II–V: Rare-or-better; §4.1).
- Natural finds also set the flags: `isInterestingRare` at pickup sets `interestingRare`; any Legendary sets
  `firstLegendary` and `anchorFired.legendary`.
- **`isInterestingRare(item, hero)`** (one pure function for anchor, harness, telemetry and UI): Rare;
  `requiredLevel ≤ heroLevel`; ≥ 2 families from the useful list; and Strike or Toughness ≥ +3 % versus the item
  in that slot. **An empty slot is compared against the starter baseline**, not against nothing: a Common
  tier-I item of the slot's baseline family at item level 1 with no affixes (`STARTER_BASELINE` in
  `content/loot/rules.ts`: helm #26 Kettle Hat, chest #30 Studded Jack, gloves #35 Leather Bracers, boots #38
  Riding Boots, belt #40 Leather Girdle, amulet #43 Bone Talisman, rings #45 Iron Band, off-hand #20 Heater). Rings
  compare against the weaker equipped ring. [r2: *r1 counted any Rare in an empty slot as interesting, so ≈ 70 %+
  of early Rares qualified against the §8.6 model's 0.5*.]
- **Revenant useful families** (`content/loot/rules.ts`): 1, 2, 3, 16, 17, 19, 20, 21, 22, 24, 25, 26, 28, 30, 31,
  39, 40, 41, 42, 44, 46, 47, 49, 54, 55, 56, 60, 61, 62, 63, 65, 67.

### 4.7 Essentials (Inc 4)

- Glyphs required by a Verse recorded in the journal weigh × 2.
- [M2 decision: *§8.4 #6's 3-socket two-hander fits no M2 Verse, which needs exactly 2 sockets*] The first Common
  two-hander rolled on floor ≥ 2 of Descent I by a hero who owns no 2-socket iron two-hander is forced to iron
  (families 1–3) with 2 sockets; the Charred Psalter's secret room guarantees one if still missing.

### 4.8 Ground loot rules

- ≤ 24 live ground items per chamber world (floor presentation: ≤ 64 per floor). Beyond the cap the oldest
  Common is converted to a **fixed 2 Grave Ash** (the Common salvage minimum) through `sink.addCurrency('ash', 2)`,
  with a toast. The sim has no access to the account Forge stream (§4.9), so the conversion never draws RNG.
- Unpicked items persist in cleared rooms for the floor (≤ 16 per room, Rare+ first, ≤ 40 per floor in `RunDoc`).
  Leaving a floor with visible Rare+ items unpicked asks "Leave it?" (Leave / Go back); left items are lost.
- Courtyard: items left at run end are gathered automatically into the bag while space remains, then lost. With few
  free cells the best go first: highest rarity, then the newest drop (the reliquary's) [r2.3]. Each banked currency pile
  emits the same `currency` pickup FX as the magnet (toast and sound), so report v3 "currency +N" includes it [r2.4]. The run recorder closes
  with the result on the frame after the run end, so a quit or an app kill during the banner keeps it [r2.3].

### 4.9 Currency and salvage (ITEM_DESIGN §5)

Account wallet (no slots). Salvage: Common 2–4 Ash; Magic 5–8; Rare 8–12 Ash + 1 Ember (50 %: 2); Legendary 25 Ash
+ 4 Embers + 1 Tear; Mythic 40 Ash + 5 Tears; duplicate named item + 1 Tear; socketed glyphs returned. Favourites
cannot be salvaged; equipped items must be unequipped first. Amounts use the account Forge stream.

### 4.10 Pickup (touch-first; no precision taps)

| Route | Rule |
|---|---|
| Walk-over (`autoPickup`, default on) | Within **0.9 u** of the hero's centre, landed, not hidden by the filter |
| Gather on clear (`lootGather`, default on) | On `roomCleared` (courtyard: each pack clear) every visible, non-veiled item in the room is queued and transferred 1 per 3 steps with a rising `loot_gather` cascade; icons fly to the bag control (0.6 s). An item that landed less than `GATHER_HOLD_SEC` = 1 s ago waits on the ground first, so the opening urn's item and the last kill's drop are seen with their beam, ring and label [r2.3]; through the hold it keeps state `ground` (labelled, tappable, walk-over can take it) and turns `gathering` (no label) only when the hold ends [r2.4]. An item the filter hides after it was queued goes back to the ground, leaves the gather queue and is never gathered, even if it is shown again (§4.11) [r2.4]. The ground cap never converts a Common that is queued for gather [r2.4] |
| Currency magnet | Always, within 2.5 u |
| Label tap | `Renderer.hitLoot(clientX, clientY)` in screen space: the label rect inflated to ≥ 44 pt tall, or a 56 pt circle around the item. Only touches that start **outside** the joystick zone (right 55 %). During a sealed encounter only items ≤ 3 u from the hero are hit-testable; outside encounters any item in the current room. `TouchController.onDown` calls `host.hitLoot` when the touch becomes `'select'` (so a veiled hit fires the reveal haptic inside the touch-down, §7.7); the tap commits on pointerup as every select does and sets `intent.pickupId`; the sim validates (exists, not hidden, same room, the encounter rule) |
| Tap-through [M2 decision] | *Reason: the left 45 % starts the joystick.* Outside an encounter, a joystick touch that lifts within 200 ms having moved < 8 pt is re-emitted as a select tap for loot hit-testing only (never targeting). Smoke asserts both the tap-through and that a label tap in the zone during an encounter does nothing |
| Keyboard `G`, gamepad (a free face button chosen by F); both added to How to Play when they work | `pickupNearest`: nearest visible item within 2.5 u. [W0 lead ruling: *r2 said `E`, which is M1's Reaping Gale key (`input/keyboard.ts`); rebinding it would change the lab and break the desktop smoke check "Q / E / R cast abilities", so E stays and pickup takes the free `G`*] |
| Bag full | The item stays; FX `bagFull`, toast "Bag full — open bag" (throttled 5 s), bag badge "!". Report v3 counts each refused item once per full-bag episode (r2.3) |
| Veiled items | Never gathered. Walk-over or tap reveals (§7.7) |

### 4.11 Loot filter (ITEM_DESIGN §9, as written)

Commons with `itemLevel < lootHideCommonBelow` and Magics with `itemLevel < lootHideMagicBelow` are hidden (no
beam, no label, not gathered, not picked up by walking); a max-socket Common is never hidden. Base-tier
thresholds are inert in M2 (all tier I). Settings offer "Set to my level − 3" as a shortcut that writes the value.
The filter and its two Settings steppers **ship together in Inc 1** (A's loot runtime, E's Loot tab, `loot-filter`
test); no build shows a stepper that does nothing.

### 4.12 M2 activity profile (W0 writes it into GAME_BALANCE §8.5) [est]

Per hour of **played time** (`playSec`), full-clear policy, highest unlocked Descent, the r2 floor recipe (§6.2):

| Profile | Area | Kills/min | Elites/h | Chests/h (incl. urns) | Secret chests/h | Vigil kills/h | TF | Item rolls/h |
|---|---|---|---|---|---|---|---|---|
| Ossuary (M2, r2) | 2–16 | ≈ 6 | ≈ 15 | ≈ 20 | ≈ 8.6 | ≈ 3.9 | 0 | ≈ 114 (kill 28 · elite 23 · chest/urn 28 · secret 17 · Vigil 17) |

Derivation [est]: an expedition ≈ 3 floors × 4.9 min (mean) + Vigil ≈ 1.6 min ≈ 15.5 min of play → ≈ 3.9 expeditions
per hour of play (the Chapel's ≈ 1.5 min per expedition is menu time, outside `playSec`: ≈ 17 min wall time). Per
floor: 12.5 regular rooms, 4.1–4.6 combat rooms, 1 elite (floor 1) or 1.5 (floors 2–3), 1.4 treasure chests,
2.9 transits, 0.6 fonts, ≈ 29–32 kills, a secret found with p 0.6 on a first visit and 0.85 later; one urn per
expedition. Kill rolls ≈ 28/h (not 43: r1's "9 kills/min" did not match its own 50 kills per floor).

**Estimated percentiles** [est: the editor's Monte Carlo of this subsection's model, 20 000 players × 3 h, interesting
share 0.5 of Rares; not the harness]:

| Measure (minutes of play) | P10 | P50 | P90 | C2 band (GAME_BALANCE §8.6 ± 15 %) |
|---|---|---|---|---|
| Floor time | — | 4.8 | 6.3 | ≤ 5.0 / ≤ 6.5 (§1.4) |
| First Vigil kill | 13.0 | 16.1 | 20.5 | — |
| First Rare | 10.6 | 15.0 | 25.0 | — |
| **First interesting Rare** | 11.5 | **19.0** | 29.9 | 8.4–11.4 · **17–23** · 24.3–32.9 |
| **First Legendary** | 28.7 | **51.9** | 69.7 | 23–31 · **46–62** · 59.5–80.5 |

- Interesting share sensitivity: 0.4 → first interesting Rare P50 21.4; 0.6 → 17.7. P10 sits at the band's upper
  edge (Rares start on Descent I floor 3, ≈ min 10). P(an interesting Rare by 30 min) ≈ 0.90 (§1.2 needs ≥ 0.8).
- Rates: Rare ≈ 10/h; natural Legendary ≈ 0.9/h (the §8.5 early-campaign model has 7.0 and 0.54: M2's profile is
  denser, so the "later Legendaries" interval is ≈ 0.8 h P50, reported but outside C2's rows 1–2).
- The same model with r1's rules (Rare gate on item level ≥ 3, Vigil Rare × 5 with a Descent-I Rare floor, no
  played-time Legendary gate, anchor only at a Vigil kill) gives a first interesting Rare P10/P50 ≈ 7 / 12 min and a
  first Legendary P10 ≈ 16–21 min and P90 ≈ 75–78 min, which is why r2 changed them.
- A 15-minute session (floors 1–2) collects ≈ 60 Grave Ash [est], so Enhance +1 (10 Ash) is affordable.
  [OPEN, Inc 1 integration (A request 3): the loot harness skeleton, using the §4.1 source table on the §4.12
  activity profile, gives ≈ 540 Grave Ash per hour of Ossuary play (≈ 135 per 15 min), not ≈ 240. Either this
  estimate or the §4.1 Ash rows needs a lead decision before the Inc 2 Forge prices are tuned; nothing changed yet.]

The harness (§4.13) replaces every number in this subsection.

### 4.13 Validating criterion 2 (harness)

- **`tests/balance/loot.sim.ts`** (`npm run sim`; writes `docs/LOOT_REPORT.md`): 1 000 seeded players × 3 h.
  Floors from the real generator (cache of 300 seeds × 3 floors × 5 Descents, built once per sim run); per room the
  real encounter rosters, chests, urn, secret (found p 0.6 first visit per player-floor, 0.85 later [est]); real
  `rollDrops`, real ledger, real `isInterestingRare` with a greedy equip policy on Strike/Toughness; real XP so area
  and hero level move together.
- **Player policy:** the gating profile is **Ossuary-only** (highest unlocked Descent, full clear, never rests;
  resting does not change `playSec`). A **"courtyard first"** sensitivity profile (the first 10 min of play are
  Courtyard Spoils runs at their real area and rates) is reported next to it but does not gate C2. Every C2 time is
  `playSec`; `HeroDoc.firsts` tags each first with its mode (§8.2) so device evidence can be split the same way.
- **Pace model** (`tests/balance/lootPace.ts`, r2 constants): skill s ~ LogNormal(0, 0.25); clear time by role:
  combat (6 + 3.5 × budget) s × s × N(1, 0.2) (≥ 0.6), elite 45 s × s, treasure 12 s (+ 20 s × s with the 50 % guard
  pack), transit 8 s + 2 s per straggler, entry 4 s, exit or antechamber 6 s, font 6 s, Vigil 8 s + 85 s × s
  (15 % need a second attempt, × 1.6); door transitions 1.0 s each, (R − 1) + (R − L) crossings per floor;
  backtracking 2.9 s per branch room; floor summary 6 s; secret detour 11 s; death 5 % per floor (floor time × 1.5);
  Chapel 90 s per expedition (outside `playSec`). Calibrated from `tests/balance/dungeon.sim.ts` (M1 bots + room
  navigation) in Inc 2 and from report v3 room logs in Inc 5; the report prints model constants next to measured values.
- **Outputs:** P10/P50/P90 of floor time, first Rare, first interesting Rare, first Legendary, later Legendary
  intervals; rolls/h by source; rarity histogram; pity triggers per 10 h (< 12 % of Legendaries); anchor fallbacks
  and suppressed duplicates (target 0); Ash/Embers per hour; time to Lv 10 and 20; the session guarantees of §1.2
  (P(interesting Rare by 30 min) ≥ 0.8; share of 15-min sessions with ≥ 2 elites and Enhance +1 affordable);
  **share of floors with a C7 decision candidate** (§9 definition: an item whose compare against the equipped item
  has mixed deltas, one axis ≥ +1 % and the other ≤ −1 %; or two Magic+ items for the same slot found on one floor
  that both beat the equipped item; or a Rare against an equipped Legendary, or the reverse, with mixed deltas. A
  clear upgrade on both axes never counts), target ≥ 80 %.
- **Pass (C2):** §8.6 rows 1–2 within ±15 %: first interesting Rare P50 17–23 min, first Legendary P50 46–62 min,
  P10/P90 within ±15 % of 9.9/28.6 and 27/70 min, or §8.6 updated with reasons (§8.7).
- **CI guard (`loot-ci`, in `npm test`, ≤ 10 s, fixed seed):** 200 players × 2 h on **20 committed layouts**
  (`tests/fixtures/layouts/ci/*.json`, written by `scripts/dungeon-dump.mjs`, refreshed only with `GEN_VERSION`), so
  it never builds the 4 500-floor generator cache; P50 bounds ±25 %.
- **Tuning knobs, in this order** (P10 movers first, then P90 movers, then P50 movers):
  1. P10: `rareMinArea` (4 ↔ 3) and `legendaryMinPlaySec` (20 min ± 5).
  2. P90: the anchor windows (`rareAnchorAtSec` U(22, 32), `legendaryAnchorAtSec` U(45, 75)) and the anchor source set.
  3. P50: the Descent-I first-kill bonus floor (Magic ↔ Rare); 4. the Vigil Rare and Legendary multipliers;
  5. secret reliquary rolls; 6. chests per floor; 7. the useful list / "interesting" threshold;
  8. base chances last, and only with a GAME_BALANCE §8.2 update.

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
- XP is granted where loot rolls (§4.2 step 2: the `killed` listener plus the step-6a sweep, never `registerProc`),
  once per source key per run (`ledger.rolledKeys`), so a kill by a proc hit, a dropped event or a resume after a
  failed run write neither loses nor doubles XP.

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
  Courtyard Spoils: `clamp(heroLevel − 1, 2, 4)`, fixed for the run at its start (§6.11).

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
  `applyScale` in dungeon worlds; the lab never calls it. It runs **inside `createEnemy`** before `maxLife` is copied
  into `health` (`factory.ts`, B from Inc 1): `EnemySpawnOptions += { areaLevel?: number; rank?: EntityRank }`;
  `createEnemy` applies the area modifiers, then the elite modifiers, then sets `entity.rank` (absent options = M1
  behaviour, so lab worlds are unchanged).

| Area | 2 | 5 | 8 | 11 | 14 | 16 |
|---|---|---|---|---|---|---|
| Life × | 1.15 | 1.60 | 2.05 | 2.50 | 2.95 | 3.25 |
| Damage × | 1.18 | 1.72 | 2.26 | 2.80 | 3.34 | 3.70 |
| Armour × | 1.10 | 1.40 | 1.70 | 2.00 | 2.30 | 2.50 |
| XP × | 1.12 | 1.48 | 1.84 | 2.20 | 2.56 | 2.80 |

### 5.6 Death [M2 decision, *MASTER §9: a phone call never costs progress*]

- Ossuary: the hero rises at the floor's entry chamber with full life and flasks; `ledger.attempt + 1` (reseeds
  `world.rng` only); cleared rooms stay cleared; in the room of death, **spawns killed before the death stay dead**
  (`killedSpawns` keeps them) and only the living ones re-arm, with their unchanged keys (they never rolled), so a
  death cannot buy a fresh roll on an elite; ground items stay. Nothing picked up and no XP is lost. At the Vigil:
  resume at the start of the current phase with its phase carry (§6.12); the Vigil's single source key rolls only
  on the kill. [r2: *r1 re-armed every spawn with fresh keys, so dying to an elite's escorts after killing the elite
  re-rolled the elite*.]
- Courtyard: the run ends (defeat results); items and XP kept.

---

## 6. Dungeon: the Ossuary of the Vigil

### 6.1 Structure and presentations

- An **expedition** = Descent d, floors 1 → 3, then the Vigil (Inc 3). Between floors: stairs → summary →
  Descend / Rest. **Rest** checkpoints the expedition at the next floor's entry and returns to the Chapel;
  Continue resumes there.
- **Footprint grid:** cells of 16 × 16 tiles. Floors 1–2: 5 × 4 cells. Floor 3: **Inc 2 (`GEN_VERSION 1`): 5 × 4**,
  ending at an exit room stamped from the **"sealed Vigil gate"** exit template (a stairs-room variant whose exit is
  `runEnd 'cleared'`, text "The Vigil sleeps. Its door opens in a later build."); **Inc 3 (`GEN_VERSION 2`): 5 × 5**
  with the 2 × 2 Vigil block and its antechamber. The `GEN_VERSION` bump is listed in CHANGELOG and in the Inc 3 owner
  message; a saved Inc 2 floor-3 checkpoint takes the version-mismatch path (§8.5: floor regenerated at its entry,
  ground items to `recovered`, nothing else lost). [r2.8, Inc 3 W0 ruling R1] So does a saved floor 1 or 2: the floor
  seed (§2.7) and `contentHash` (§6.6) include GEN_VERSION, so the bump shifts every saved floor, not only floor 3; B
  bumps the constant in the same commit as the 5 × 5 generator (docs/M2_INC3_HANDOFF.md). Rooms occupy 1 × 1 or 2 × 1 cells; the Vigil 2 × 2. A template is
  ≤ its footprint and centred; a 2-wide lane is carved from each used door to the footprint edge. Adjacent
  footprints connect at shared edge centres.
- **Two presentations of the same `DungeonLayout`** (the sim director is identical):

| | **Chamber** (default from Inc 2) | **Floor view** (`floorView` flag) |
|---|---|---|
| World | One small World per room: `roomMap(layout, roomId)` | One World per floor: `floorMap(layout)` |
| Transition | Fade out 160 ms → `launchWorld(…, { clock: 'transition' })` → fade in 220 ms; bake inside the black (CSS opacity overlay, §2.5) | Camera glide; doorways are open arches/doors |
| Render | Existing single-rectangle MapView path (≤ arena size) + ossuary rock surroundings | Sparse chunk bake (§6.10), edge walls bucketed per room, entity culling, room camera bounds |
| Risk | Close to what the phone has run (arena-size bake, soak loop swap); the bake frame itself is tagged and excluded from frame stats (§2.5) | New; must pass the device gate |

- **Device gate for the floor view** (data from the Inc 1 chamber probe's extrapolation, the Inc 2 sparse-floor
  probe and an Inc 2 preview session, report v3, §9):
  floor-entry bake (entry room + neighbours) ≤ 250 ms; any streamed chunk ≤ 4 ms on the frame it bakes; resident
  render textures ≤ 32 MB; frame p95 ≤ lab p95 + 1 ms; draw calls p95 ≤ 30; no frame > 50 ms at doors. Pass → the
  floor view may become default in Inc 3; fail by the Inc 3 integration day → it stays `preview`/`off` and moves to
  M3. The chamber presentation always remains as the fallback.

### 6.2 Room roles and per-floor quotas

| Role | Count per floor | Content |
|---|---|---|
| entry | 1 (main path index 0) | No enemies; arrival point |
| exit | 1 (end of the main path): floors 1–2 stairs; floor 3 Inc 2 the sealed Vigil gate; floor 3 Inc 3 the **antechamber** (unsealed, a font) → the Vigil 2 × 2 | Stairs / gate / antechamber |
| elite | floor 1: 1 on the main path at ≥ 60 % depth; floors 2–3: 1 on the main path at 55–80 % depth, + 1 on a branch with p 0.5 | 1 elite + escorts; sealed |
| combat | **5 − elites** minimum (so every floor has ≥ 5 sealed encounters), plus spare rooms (below) | Sealed encounter (§6.7); 1 per floor tagged `unlit` (dread: ambient −30 %, bell on entry, budget + 2) |
| treasure | 1, + 1 with 40 % (if a spare room is left) | Branch leaves only; 1 chest each; 50 % a sealed guard pack (budget 4) |
| transit | 1–3 | Unsealed; 0–2 husk stragglers rising on entry; never two adjacent on the main path |
| font | 1 with 60 % (if a spare room is left; main path 40–60 % depth) | Ichor Font: refills flasks once |
| secret | exactly 1 (not a regular room) | Reliquary; no doors; trapdoor link (§6.9) |
| Vigil | floor 3 from Inc 3 (not a regular room) | The boss chamber |

**Regular rooms per floor: R = `rng.int(12, 13)`** (inside ROADMAP's 12–15; 2 × 1 rooms count once). R counts entry,
exit (stairs, gate or antechamber), elites, combat, treasure, transit and font rooms; **the secret and the Vigil
chamber are extra**. [r2: *r1's R = 12–15 with ≥ 6 combat rooms, 1.67 elites and its pace constants gave ≈ 6.6 min
floors, above MASTER §9's 5 minutes; 14–15 rooms do not fit a 5-minute floor (§1.4).*]

**Role allocation** (generator step 6, in this fixed order, one `rng` draw per optional role, so the realised
frequencies are exact where R allows):
1. Fixed: entry 1, exit 1, elite E (floor 1: 1; floors 2–3: 1 + Bernoulli(0.5)), treasure 1, transit 1, combat
   5 − E. The fixed total is **9 rooms on every floor** (the second elite replaces a combat room).
2. Spare S = R − 9 = 3–4. Assigned in order while S > 0: font (p 0.6), second treasure (p 0.4), then transits up
   to 3 in total, then combat.
3. Resulting expectation [est] (asserted as a histogram by `dungeon-gen.sim`, ± 3 points): combat 4.6 (floor 1) /
   4.1 (floors 2–3), elites 1 / 1.5, treasure 1.4, transit 2.9, font 0.6. The generator never fails on role counts;
   placement (branch leaves for treasure, depth bands) can fail and retries (§6.5 step 10).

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
| `O` `B` `G` `R` `v` `X` `Y` `u` `n` | pillar, brazier (+light), gravestone, rubble, candles (+light), sarcophagus, statue, bones, banner (bones `u` and candles `v`: lead ruling at Inc 1 integration; `a`–`d` stay the spawn groups) | `k` `f` `i` `*` `p` | bonepile, coffins, niche, light only, random theme prop |
| `h` | ash pit, top-left of 2 × 2 (Inc 4, §6.13) | | |

Counts: Inc 2 ships **30** templates: entry 2, combat 1 × 1 × 9, combat 2 × 1 × 3, elite 3, treasure 3, transit 3,
font 1, exit 2 (stairs) + 1 (the sealed Vigil gate, floor 3 until Inc 3), secret reliquary 3; Inc 3 adds antechamber
1 and Vigil 1 (with `GEN_VERSION 2`, §6.1). With rotation and mirror ≈ 200 variants.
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

1. Seed `hashString('oss:'+GEN_VERSION+':'+runSeed+':'+descent+':'+floor)`. Floor 3 from `GEN_VERSION 2` (Inc 3):
   reserve the 2 × 2 Vigil block in a random corner of the 5 × 5 grid and its antechamber cell beside it.
2. **Main path:** self-avoiding walk of L = `rng.int(7, 9)` rooms from an edge cell; continue straight 40 %, turn
   60 %; depth-first backtracking on dead ends; up to 64 attempts. It ends at the exit room (floor 3 from
   `GEN_VERSION 2`: at the antechamber).
3. **Branches** from main-path indices 1..L−2 (weighted to the middle third), length 1–3, until R = `rng.int(12, 13)`
   regular rooms exist. A room may take 2 cells as it is placed (**merge**: p 0.3 for a non-critical room with a
   free adjacent cell, at most 2 per floor); R counts rooms, not cells.
4. (r1's separate merge pass is folded into step 3, so merging never lowers R.)
5. **Loop:** with p 0.3 one extra edge between adjacent rooms whose graph distance is ≥ 3; never touching entry,
   exit, antechamber, boss or secret.
6. **Roles** by the §6.2 allocation order (fixed roles, then font, second treasure, transits, combat). It cannot
   fail on counts; a placement rule it cannot meet (treasure on a branch leaf, elite depth band) fails validation.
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
[r2.6, Inc 2 W0] Positions in a layout are FLOOR tile coordinates (`floorMap` frame: 16 · cellsW + 2 tiles, a 1-tile
border; cell (cx, cy) starts at 1 + 16 · cx); a chamber map is the footprint + 1 tile, its origin in
`mapDungeonInfo(map)`; `PlacedDoor.id` = `Edge.id`; chest ids unique per floor; an interactable is named by (kind, id,
roomId), since a floor world lists each door once per side under its edge id; `RoomInstance.gate` and marker `'gate'`
for floor 3's sealed gate. `roomMap` / `floorMap` live in `sim/dungeon/stamp.ts`, the side tables in `sim/dungeon/layout.ts`
(docs/M2_INC2_HANDOFF.md R1–R4).

### 6.6 Guarantees and reproducibility (C1)

`tests/dungeon-gen.test.ts` (npm test): named seeds 1–20 × floors 1–3 × Descents I and V. `tests/balance/dungeon-gen.sim.ts`
(npm run sim): 1 000 random seeds, and 10 000 seeds asserting zero fallbacks with the retry histogram. Every floor:
- 12–13 regular rooms (within ROADMAP's 12–15; the secret and the Vigil chamber are extra), **exactly 1 secret**
  (C1 is read per floor; 20 seeds = 20 expeditions × 3 floors), ≥ 5 sealed encounters, ≥ 1 main-path elite, ≥ 1 chest.
  `dungeon-gen.sim` also prints the role × R histogram and asserts the §6.2 expectations (± 3 points).
- Flood fill from the entry with the trapdoor link closed reaches every regular room, every spawn, chest, font and
  stairs socket and the exit, and does **not** reach the secret; with the link open the secret is reachable.
- The trapdoor host is off the main path's first two rooms; main path 7–9; quotas of §6.2 met.
- `roomMap` and `floorMap` succeed for every room; in-room flood fill connects all used sockets.
- Generation < 30 ms per floor in node (≤ 15 ms target on the phone, measured in report v3).
- **Determinism:** two calls give identical JSON. **Golden layout hashes** for seeds 1, 2, 3 × floors 1–3 change
  only with `GEN_VERSION`. Every template is used at least once across the 1 000-seed sweep.
- **`contentHash`** = hash of **only the generator inputs that change layouts**: templates (rows, roles, cells,
  weights, rotate/mirror, minFloor), the floor recipe (grid, L, R, branch, merge, loop and role-allocation
  constants) and the generator constants; computed at boot. A checkpoint whose `genVersion` or `contentHash`
  differs takes the fallback in §8.5. **Encounter tables, budgets, motif weights and tuning constants are versioned
  separately** (`ENCOUNTER_VERSION`, content/dungeons/ossuary/encounters.ts): a checkpoint with another
  `ENCOUNTER_VERSION` keeps its layout, cleared rooms, killed spawns and ground items, and re-plans only the packs
  of uncleared rooms, with no notice [r2.6: the killed-spawn indices of uncleared rooms are dropped on that re-plan —
  re-planned packs renumber their spawns; spawns whose keys already rolled drop nothing]. So Inc 5 tuning commits never send the owner's saved floor to "The Ossuary
  shifted". `tests/dungeon-resume.test.ts` covers both cases.

### 6.7 Encounters (`content/dungeons/ossuary/encounters.ts`)

- **Threat cost:** husk 1, gorehound 2, ash cultist 2, bone caller 3, grave knight 3; an elite adds 6.
- **Budget** per combat room: 1 × 1: **5** on every floor and Descent; 2 × 1: 8; `unlit` + 2. Elite room: 1 elite
  (knight 50 %, cultist 20 %, gorehound 20 %, bone caller 10 %) + escorts of `5 + (f − 1)`. Treasure guard 4.
  Transit 0–2 husks. [r2 decision: *r1's `6 + 2 (f − 1) + ⌊(d − 1)/2⌋` made floor-3 rooms two-pack fights and the
  floor ≈ 6.6 min. Threat grows with area scaling (§5.5), the motif gates and the elite escorts instead; density is
  flat so the 5-minute floor holds on every Descent (§1.4)*.]
- **Motifs** (weighted, floor-gated): husk choir (husks), knight's watch (1 knight + husks), pyre cell (cultists +
  husks, floor ≥ 2 for 2 cultists), hound run (gorehounds + husks), bone rite (caller + husks, floor ≥ 2). At most
  1 knight per room on floor 1, 2 on floor 3.
- **Waves:** budget ≤ 8 → 1 pack; > 8 → 2 packs; pack 2 rises when ≤ 2 foes remain or 12 s after pack 1. Spawns ≥ 4 u
  from the hero and from every door, via `spawn.ts` (`arrivalPoint`, rise styles from `TIER_DELIVERY.hollow`).
- Expected kills per floor [est]: floor 1 ≈ 29, floor 2 ≈ 31, floor 3 ≈ 32 (≈ 92 per expedition plus the choir, which
  drops nothing); `dungeon.sim` reports the measured values.
- Elites use the M1 elite rules (Ironclad/Frenzied, +150 % life, +60 % damage more, +20 % speed) on top of area scaling; `rank = 'elite'`.

### 6.8 Room runtime (`dungeon/director.ts`, B)

- `startDungeonRoom(w, start: RoomStart)` sets `director.mode = 'dungeon'`, places the hero (`entryFor(fromDoor)`,
  1.2 u inside the door, facing inward), installs interactables, restores ground items and killed spawns.
- **Activation:** hero ≥ 1.5 tiles past the doorway into an uncleared encounter room (chamber: on arrival + 0.6 s
  intro) → `roomEntered`; doors seal once their tiles are clear of bodies (0.4 s, `door_seal`, FX `interact/seal`;
  `map.solid = 1` on the door tiles, then `invalidateRoutes(map)`); pack 1 rises 0.6 s later; `phase =
  'fighting'`, `sealed = true`. [r2.7, Inc 2 integration] As built: the seal starts only when no body (hero or foe)
  overlaps a door tile, and the door tiles turn solid at the **start** of the 0.4 s seal (not its end), so nothing can
  slip through or be trapped inside the portcullis. `roomEntered` fires at this activation and only for an uncleared
  encounter room (R8 wording: never for a cleared room, a room without an encounter, or the reliquary). A room
  without an encounter — the entry room, a quiet transit, the reliquary — is `cleared` on its first visit (R12); the
  reliquary and the Vigil never count as regular rooms (HUD, `ExpeditionStats.roomsCleared`, the stairs summary).
- **Every step** `updateDungeon` sets `director.enemiesAlive` (live hostiles of the active encounter) and
  `director.enemiesRemainingInWave` (alive + queued arrivals), as the lab director does, so `inLastStand`
  (pending = remaining − alive), the HUD "5 remain", off-screen arrows and `combatIntensity` work unchanged;
  `dungeon.remaining` mirrors the second. `tests/dungeon-director.test.ts` asserts last stand engages in a room
  whose last two foes are a cultist and a caller, and that queued pack-2 arrivals block it.
- **Clear:** last foe dead and no arrivals queued → `roomCleared` (the opening urn breaks if this is the run's first
  clear, then gather), doors open, chests unlock, `checkpointSeq++`, `phase = 'intermission'`.
- **Re-entry** of a cleared room starts in `intermission` with its ground items.
- **Interactables** (side table `interactables(w)`, read-only for render; not Entities, no collision):
  a chest opens within 1.2 u once the room is calm (`dropFrom`); the opening urn needs no interaction (§1.3); font
  refills flasks once within 1.0 u; stairs
  trigger on stepping onto the 2 × 2 stair tiles; ladder/arrival as stairs; tablet on walk-over (Inc 4).
- **Exits:** stepping 0.6 u past the inner face of an open door gap while moving outward sets
  `dungeon.exit = { kind: 'door', … }`; the shell owns the transition and the checkpoint.
- Combat consumers stay valid because one encounter is active at a time: tokens, heavy lane, last stand.

### 6.9 Secrets

- The host room's `H` becomes a hidden trapdoor: tell = an ash drift decal, ember motes every 2 s, a hollow
  footstep sound within 1.2 u. Any hit carrying the `slam` tag (Sundering Slam, Ruinous Leap, Earthsplitter) whose
  centre is within **1.6 u** reveals it (`trapdoor_reveal`, FX `interact/reveal`, announce style `secret` "A
  hollow beneath the ash"). Stepping on it → `exit: trapdoor` → the reliquary (chamber swap; floor view: 0.3 s fade
  and camera snap). The ladder returns beside the trapdoor. [r2.7, Inc 2 QA] After a ladder arrival (both
  presentations) the trapdoor stays disarmed until the hero has been farther than `hatchRadius` + 1.0 u from it
  (`OSSUARY_ROOM_PACING.hatchRearmMargin`), and the arrival faces away from the hatch; it opens only once the room is
  calm. A hero who walks > 1.6 u away and then back across the open hatch drops in again (open owner question).
  [r2.8, lead decision under the owner ruling of 2026-12-01, item 6; Inc 3, B] A trapdoor the hero has climbed out of
  re-arms only after the hero LEAVES THE ROOM (chamber: not again in that world; floor view: once the hero's room is no
  longer the host), replacing the hysteresis above.
- Reliquary: secret chest (§4.1), a tablet socket (Inc 4), no enemies in Inc 2; from Inc 3 a 3-husk "ossuary
  keepers" pack on floors 2–3.

### 6.10 Mapping onto the existing sim and renderer

- **Doors and walls:** `MapData.wallMask` = the static wall layout (door tiles are floor). Doors toggle `map.solid`
  only (physics, LOS and projectiles read it live). **Every render read of walls goes through one helper,
  `staticSolid(map) = map.wallMask ?? map.solid`** (`render/map/staticSolid.ts`, D): `MapView` (walls, chunk
  bounds), `floorBakeKey`, decal seeds, `buildWalls`, `render/map/outerPlan.ts` (its seed loop and walkable tests)
  and `Renderer.mapBounds`. So a context-loss rebake during a sealed fight bakes the same floor, the same walls and
  the same outer plan as before the seal. `tests/render-mapkey.test.ts` asserts identical bake keys, outer plans and
  camera bounds with doors open and sealed, and a grep-style test forbids `\.solid\[` in `src/render/**` outside
  `staticSolid.ts`. Door visuals come from `InteractableLayer` (bone portcullis).
- **Routing:** `invalidateRoutes(map)` in `enemies/route.ts` clears that map's BFS cache.
- **Targeting:** `selectTarget` filters to the hero's room and LOS (chamber: trivially true).
- **Chamber render:** `roomMap` bounds (footprint + 1-tile rock border): 1 × 1 rooms ≤ 18 × 18 tiles; 2 × 1 rooms
  ≤ 34 × 18 (about the arena's 26 × 26 iso extent, 18–20 chunks at floor res 1.5); the Vigil 2 × 2 ≤ 34 × 34 (the
  only chamber larger than the arena; the Inc 3 probe measures its bake before it ships). `planOuterZone` branches
  on `theme 'ossuary'` to a **rock plan** (`OUTER_ZONE_VERSION` 4; ring 6 u): stacked dark stone, bone and root
  veins, ember cracks, corridor stubs out of every door gap, fade to soot #1C1A1B (also the clear colour).
- **Chamber texture budget:** resident chamber floor RenderTextures ≤ **48 MB** (a near chunk at res 1.5 is 768² px
  × 4 B ≈ 2.36 MB; a far chunk ≈ 0.59 MB). A bake LRU of **2** keys covers backtracking (A → B → A) only while both
  bakes fit the budget; otherwise it drops to LRU **1** for that pair (the older bake is destroyed before the new one
  is created). Report v3 logs resident RT MB per chamber and LRU drops (§9).
- **Floor view render:** sparse chunk set = 512 pt chunks intersecting room rects dilated by 2 tiles, at floor res
  1.25; entry room + neighbours bake behind the floor fade; neighbours of the current room stream at ≤ 1 chunk per
  frame on frames with CPU < 6 ms; LRU of 16 chunks (≤ 26 MB [est]); walls only for wallMask tiles 8-adjacent to
  walkable, bucketed per room, only the current room and neighbours in `sorted` (≤ 300 sprites) [r2.7 as built: walls,
  props and interactables by camera view — `MapView.activateView`, `InteractableLayer` — and the 300 is the PHONE budget:
  874 × 402 measures 252 + rigs ≈ 276; a 4:3 tablet ≈ 347, pinned at 360, iPad not a target device]; `EntityLayer`
  skips rigs outside view + 3 u; camera bounds = current room rect ⊕ 1.5 u, union of both rooms in a door lane
  (the 7.5 u/s spring glides).
- **Theme:** `theme 'ossuary'`, ambient #2A2224 (unlit rooms −30 %), palette soot #1C1A1B / ash #5C5450 / rust
  #6B3A22 / ember #FF7A2A (ART §4.4).

### 6.11 Courtyard Spoils (Inc 1; `content/dungeons/courtyard.ts`, `dungeon/courtyard.ts`)

- The M1 arena map (`createArenaMap()`, unchanged) as one room: `courtyardRoom(map)` adapts `arenaLayout(map)`
  (rise points and gates = spawn sockets; the dummy alcove unused). Gates do not seal (the map edge is solid).
  The lab director never runs in this world.
- **Area = `clamp(heroLevel − 1, 2, 4)`**, fixed at run start: hero Lv 1–3 → area 2, Lv 4 → 3, Lv 5+ → 4 ("the ash
  ripens"; the results screen names the area). [M2 decision, r2: *with the Rare gate at area 4 (§4.3) a fixed area
  2 would never drop a Rare, and Inc 1 is courtyard-only; ripening with the hero gives Rares from Lv 5 (≈ 1 000 XP,
  ≈ 15–20 min of courtyard play [est]), close to the §8.6 model's "Rares from min 8–10". The cap of 4 keeps item
  levels ≤ 5, so the courtyard never competes with the Ossuary as a gear source.*] The courtyard never rolls
  Legendary or Mythic (§4.1) and never fires an anchor.
- Six encounters with budgets 5, 6, 7, elite (1 elite + 5), 8, 9 (≈ 35 kills [est]); 4 s between encounters
  (announce "The ash stirs"); opening urn after encounter 1; the Courtyard Reliquary chest after encounter 6.
  Run time ≈ 3–4 min [est].
- HUD room label "Ashen Courtyard · 3/6". Results: Spoils row, XP, level-ups, the 3-tap prompt, **Again** (1 tap).
- **Spawn distance** (Inc 1, B; recorded at the integration): courtyard arrivals keep the lab's 5 u minimum distance
  from the hero (the courtyard is the lab arena); the Ossuary's 4 u (§6.7) applies to Ossuary rooms only.
- **Defeat** (Inc 1 ruling): `DungeonExit` has no defeat variant; a courtyard defeat is `director.phase === 'defeat'`
  with `exit` null, and the session ends the run on it.
- Measured at the Inc 1 integration (B's `runCourtyard`, the real Lv-scaled hero with the starter weapon, 12 seeds):
  skilled and reactive bots clear 12/12 at Lv 1 and Lv 3; the naive bot clears 2/12 at Lv 1 (mean 2.9 encounters) and
  6/12 at Lv 3; at Lv 5 (area 4) reactive 9/12, naive 3/12. A bot run takes ≈ 100–140 s of play.
- **The breath between encounters** [r2.3, Inc 1 fix pass: *the critic's headless touch play died in encounter 4 (the
  elite) in 7 of 10 Lv-1 starts, at "flasks 0"*]: each clear before the last refills **1 Ichor Flask charge** (capped)
  and heals **25 % of max life** (`COURTYARD_PACING.clearFlaskRefill` / `clearHealFrac`; courtyard only, the lab is
  unchanged). Measured over 24 seeds (`runCourtyard`, Lv-scaled hero, starter weapon), before → after: naive Lv 1
  10/24 → 16/24, naive Lv 5 8/24 → 16/24, reactive Lv 1 23/24 → 24/24, reactive Lv 3 23/24 → 22/24, reactive Lv 5
  21/24 → 23/24, skilled Lv 1 24/24 both; mean run time unchanged (≈ 98–110 s). The naive bot's failures are still
  all in encounter 4. A `curve.sim` target (naive ≥ 6/12 at Lv 1) is proposed for Inc 2. [r2.4] The heal goes
  through combat `heal()`, so it shows the heal FX and fires `healed`; a refill that fills the flask drops its progress
  (`potionFill = 0`). **Owner confirmation of this balance change is pending.**
- While the reliquary waits (6/6 cleared, no exit yet) the room label's sub line reads "Open the reliquary" [r2.3].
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
- **Attacks** (r2: absolute numbers). Base damage is at **area 1**, multiplied only by the area damage factor
  `1 + 0.18 (a − 1)` (§5.5; × 1.72 on Descent I's Vigil at area 5, × 3.70 on Descent V's at area 16); no elite
  multiplier is applied on top. [M2 decision: *r1's "0.6 × cleave" did not say whose cleave; with the captain's
  89.6 the 0.5 s "light" Bash dealt ≈ 54 raw, a heavy's damage on a light's wind-up (GAME_BALANCE §6: lights 4–17 %).*]

| Attack | Phase | Class | Wind-up / telegraph | Shape | Base damage (area 1) | Type | Notes |
|---|---|---|---|---|---|---|---|
| Shield Bash | 1, 2 | light | 0.5 s | cone r 2.0, half-angle 45° | 18 | physical | knockback 6 |
| Overhead Cleave | 1 | heavy | 1.0 s | line 3.2 × 1.2 | 72 | physical | |
| Cleave chain | 2 | heavy | 1.0 s, then 0.8 s (second has its own telegraph) | line 3.2 × 1.2 each | 44 per hit | physical | replaces the Cleave in phase 2 |
| Vigil Sweep | 1, 2 | heavy | 0.9 s | cone r 2.6, half-angle 110° | 52 | physical | |
| Ember lane | 2 | ground hazard | 1.2 s | lane 1.4 wide, burns 3 s | 8 per second (ticks every 0.5 s) | fire, `dot` | ground damage, not the Burn status; no armour, no crit |
| Ember Brand | 2 | heavy | 1.1 s | 3 circles r 1.4 at the hero's positions 0.0 / 0.4 / 0.8 s ago | 32 on impact | fire | + Burn status 3 s at 6 per second; a target is hit by at most one circle per cast |
| Choir husk claw | 1, 2 | light | 0.55 s (M1) | husk claw | 12 (M1) | physical | normal husks at the Vigil's area |

  Share of **on-curve life** [est: the curve harness's hero at level L = a + 1 with best-of-12 gear; Descent I
  Vigil ≈ Lv 6, life ≈ 210, armour ≈ 95, fire res 10 %; Descent V Vigil ≈ Lv 17, life ≈ 400, armour ≈ 210, fire res
  25 %; armour per GAME_BALANCE §2]:

| Attack | Descent I (area 5) | Descent V (area 16) |
|---|---|---|
| Shield Bash | 11 % | 13 % |
| Overhead Cleave | 55 % | 62 % |
| Cleave chain, per hit (both hits) | 32 % (64 %) | 36 % (72 %) |
| Vigil Sweep | 39 % | 43 % |
| Ember Brand, impact + Burn | 24 % + 13 % = 37 % | 22 % + 13 % = 35 % |
| Ember lane, per second inside | 6 % | 6 % |
| Choir husk claw | 7 % | 8 % |
| (reference: M1 knight cleave 56 at the same area) | 42 % | 47 % |

  `tests/boss-data.test.ts` recomputes this table from the boss data and curve.sim's on-curve hero and asserts:
  every light ≤ 20 % of on-curve life; every heavy (impact plus its own DoT) 25–75 %; a full Cleave chain ≤ 75 %;
  ground damage ≤ 8 % of life per second; at both Descent I and Descent V.
- **Phase 1 (100–50 %):** Shield Bash, Overhead Cleave, Vigil Sweep; **Choir:** 3 husks every 12 s, max 6 alive; each
  alcove glows 1.0 s before.
- **Transition at 50 %:** 1.5 s invulnerable kneel, three bell tolls (`boss_bell`), braziers ignite one by one,
  banner "The Vigil rekindles" (style `boss`); choir husks alive at that moment crumble. A breather.
- **Phase 2 (50–0 %):** speed + 15 %; Shield Bash, Cleave chain, Vigil Sweep; **Ember lanes** every 8 s (two opposite
  braziers; gameplay danger palette, hatched edges, not the warm tell hue); **Ember Brand**; choir 2 husks every
  10 s, max 4.
- **Readability rules:** no heavy is started while the boss is outside a ±9 × 4.5 u box around the hero (no
  off-screen one-shots); heavy lane and tokens apply; decorative brazier light dims 30 % during any telegraph
  (STATUS issue 9); every attack ≥ 10 damage has a ground telegraph, wind-up ≥ 0.45 s, heavies ≥ 0.8 s
  (`tests/boss-data.test.ts`).
- **Boss bar:** 360 × 10 pt top centre (replaces the room label): name 13 pt, 50 % marker, lagging chunk
  (`laggingBar.ts`), 3 pt poise sub-bar, "BROKEN" for the 2 s punish window.
- **Checkpoint:** phase start state saved at entry and at the transition in `RunDoc.current.bossPhase` and
  **`RunDoc.current.phaseCarry`** (the hero carry at that phase start; separate from `RunDoc.carry`, which is the
  carry at the last room transition): boss life 100 % or 50 %. App kill or death resumes at the phase start with
  `phaseCarry` (MASTER §9).
- **Defeat presentation** (Inc 3, cut item 4 in M2_PLAN §4.9): 2.0 s; the Vigil sinks to one knee and plants its
  blade, the six braziers gutter out one by one 0.25 s apart, one low bell; the camera holds; the sim keeps running
  and the hero stays controllable (no time scaling, no hit-stop); the loot burst follows the last brazier;
  `reducedFlashes` removes the gutter flashes. Cut fallback: the M1 elite death fling plus the bell.
- **Rewards:** §4.1 Vigil row, Legendary anchor (§4.6), XP 150 × area XP factor, unlocks the next Descent; results
  screen "The Ashen Vigil is broken" with best find.

### 6.13 Ash-pit hazards (Inc 4, cut-first; MASTER §5.1 "smouldering ash-pits")

- Template char `h` marks the top-left tile of a 2 × 2 ash pit; ≤ 2 per room; only in combat and transit templates
  with `minFloor ≥ 2`; lint (§6.4) keeps pits ≥ 2 tiles from door lanes, spawn sockets, chests, stairs, fonts and
  the trapdoor.
- **Always visible** (the telegraph is permanent): ember-lit ash, a hatched danger-palette edge, motes; never the
  warm brazier hue. Pits are floor tiles (walkable, no LOS block); enemies path through them like the hero.
- Any entity standing in a pit takes the **Burn** status, refreshed while inside: 2 s at **4 × area damage factor**
  fire per second (`dot`, unscaled, ticks 0.5 s; ≈ 3 % of on-curve life per second at Descent I and V). It is a
  ground effect, not an attack: it needs no wind-up, but `boss-data`-style `tests/hazard-data.test.ts` asserts it
  stays ≤ 5 % of on-curve life per second and is never placed in the Vigil arena.
- Cut: templates keep `h` as plain floor (lint still passes).

---

## 7. UI and UX (DOM menus; PixiJS world)

### 7.1 Touch rules

- **Reference sizes** (landscape; top inset 0): **874 × 402** (iPhone 17 Pro, the owner's 6.3" phone; insets left
  62 / right 62 / bottom 21 → usable x 62–812, y 0–381) and **852 × 393** (the 6.1" class ROADMAP C5 names; insets
  59 / 59 / 21 → usable x 59–793, y 0–372). Menus keep a 4 pt top margin. Every target ≥ 44 × 44 pt.
- **Grid pitch 44 pt:** a 42 pt cell plus a 2 pt gap; each cell's hit target is its full 44 × 44 pitch square
  (so 8 columns = 352 pt, 5 rows = 220 pt, 6 rows = 264 pt).
- No long-press-only or drag-only actions; no double-tap. Destructive actions use the `armed.ts` two-press.
- `touch-action: manipulation`, `-webkit-touch-callout: none`, `user-select: none` on menus.
- **One-handed:** every interactive element of a menu sits in the **thumb column**, the 380 pt next to the
  thumb-side inset (right-handed: 874 → x 432–812, 852 → x 413–793; mirrored when `leftHanded`: 874 → x 62–442,
  852 → x 59–439). The far side holds read-only content (tooltip, compare, wallet), where a tap does nothing and is
  not counted as a dead tap, plus one exception [r2.5, owner report]: the inventory's 10 doll squares are real
  buttons at the far side's outer edge (≥ 240 pt from the thumb column). They are a two-handed convenience; the
  **Worn** chip stays the one-handed path to worn items.
- Layout logic lives in pure `ui/items/layout.ts`, tested DOM-free (`ui-inventory-layout`, `ui-stash-layout`,
  `ui-chapel`, `ui-forge`: every thumb-column control inside the thumb column (the doll squares are checked by
  `ui-inventory-worn-doll`), ≥ 44 × 44 pt, no overlaps, nothing below
  the usable bottom, at both reference sizes × both hands); DOM is exercised by smoke and `ui-preview.html`.

### 7.2 Title, Chapel and flows

- **Title:** cards per §1.1; a hero chip (Lv, XP bar, bag n/40) once a hero exists; build id footer unchanged.
- **Chapel** (DOM, `ChapelScreen`): hero card on the far side (read-only); thumb column: **Descend / Continue** (56 pt
  primary; the Descent picker I–V with area ranges, default = last chosen), Inventory, Forge (Inc 2), Stash
  (Inc 4), Journal (Inc 4); far-side footer: last expedition summary and `saveHealth`. Mirrored when `leftHanded`.
- **Pause (dungeon/courtyard):** Resume · Inventory · Floor map (Inc 2) · Settings · How to Play · Copy playtest
  report · Abandon (armed). Sandbox and DPS meter hidden. The sim pauses while any menu is open (inventory included).
- **Stairs summary:** floor name, items by rarity, XP gained, best find; **Descend** / **Rest at the Chapel** (thumb
  column, bottom). Rest lands on the Chapel with the Forge button highlighted when a Forge action is available (§1.2).
- **Floor map** (Inc 2, pause menu; read-only, `FloorMapScreen`): the floor name and Descent; one box per room the
  hero has **visited or seen through an open door** (unseen rooms are not drawn), at its grid cell; cleared rooms
  filled, the current room outlined; door markers on seen doors (skull elite, chest treasure, stair, flame font,
  "?" unknown); the stairs once seen; the secret only after its trapdoor is revealed; the Vigil gate on floor 3;
  Rare+ ground loot left in a room shown as a rarity-coloured dot. No route drawing, no fog of war beyond "seen".

### 7.3 HUD (E; `pointer-events: none` except the controls layer)

| Position | Element |
|---|---|
| Top-left | Vitals; a 3 pt XP bar beneath; level seal shows the hero level, pulses on level-up |
| Top-centre | Room label "Ossuary · II · Floor 2 · 7/13" (courtyard "Ashen Courtyard · 3/6"); while sealed a seal icon and "5 remain"; boss bar replaces it in the Vigil |
| Top-right | Target frame (shifted by `--hud-clear-r`), then the **bag control**, then pause. [r2.4] In dungeon mode the frame reserves 106 pt either side of centre (the room label is ≈ 185–192 pt at letter-spacing 0.05em; M1's wave counter needed 80), so with the bag shown long elite names ellipsize ("Ironclad Grave K…"). The Ossuary label (Inc 2, ≈ 218 pt) needs its own budget |
| Under top-centre | Pickup toasts: ≤ 3, 2.5 s, `pointer-events: none`; rarity colour + frame-shape sprite + ▲ / ▲▼; Commons collapse "+3 items"; currency "+12 Grave Ash" |
| Edge arrows | Current-room foes when ≤ 3 remain (M1 rule); after a clear also Rare+ ground loot in the room, in rarity colour |

**Bag control** (input layer, F; `ControlId 'bag'`, `ControlLayout.bag: CircleControl`): a circle the size of
pause, `PAUSE_MARGIN` beside it on the inner side, mirrored; badge = unseen Magic+ count, dot in the best unseen
rarity's colour, "!" when full. Its press reports `ButtonKind 'bag'` (UI click haptic). Tap opens the inventory
(paused) with the newest unseen Magic+ item preselected. A layout test asserts it never overlaps the ability arc,
the joystick ghost or the attack cluster at control scales 0.8–1.3 on 874 × 402 and 852 × 393. Everything that
avoids the controls avoids it too: the camera keepouts (D, `render/camera.ts`), the off-screen arrow track (E,
`ui/hud/offscreen.ts`) and the target frame, whose `--hud-clear-r` grows to clear pause + bag (E).

### 7.4 Inventory (E; `InventoryScreen`)

Right-handed at 874 × 402 (x ranges; 852 × 393 shifts the thumb column to x 413–793 and the far side to x 59–405;
left-handed mirrors everything):

```
far side, read-only (x 62–424)                         | thumb column (x 432–812), every control
 wallet: Ash · Embers · Tears · "Not saved" seal  y 4–48 | row 1 (44 pt, y 4–48): chips All · Weapons · Armour · Jewellery · Worn (5 × 50)
 doll strip 2 × 5 buttons at pitch 44 (88 × 220)   y 52–272|                        · Sort (56) · ✕ (44)                    = 370 pt
 detail 240 pt: tooltip (scrolls) · compare block  y 52–377| bag grid 8 × 5 at pitch 44 (352 × 220)            y 54–274
   (doll strip at the outer edge, detail beside it:        | action bar (52 pt, y 280–332): [Primary 120] [Salvage 60] [Junk 60]
    88 + 10 + 240 = 338 ≤ 362 / 346 pt)                     |                               [★ 60] [Junk all (n) 60]  = 376 pt
```
- **Chip label** (Inc 1, E): the fourth chip reads **Jewels** on screen (id and metric stay `jewellery`): "Jewellery"
  does not fit a 50 pt chip in 12 pt small caps.
- **Primary** is contextual: **Equip** (bag item); for a ring **Ring 1** / **Ring 2** (2 × 58 pt, each labelled with
  its Strike/Toughness delta in a 10 pt sub-label); **Unequip** (a worn item other than the weapon); **Take** (a recovered item). **Junk
  all (n)** salvages every junk-marked item (armed two-press; disabled at n = 0).
- **Two taps:** tap a bag cell → selected, tooltip and compare shown on the far side (tap 1) → **Equip** (tap 2); the
  replaced item takes the vacated cell. Bag control → inventory opens with the newest unseen Magic+ preselected, so a
  fresh upgrade is also bag + Equip [r2.6: an item Equip would accept ranks before any it refuses ("Requires Lv N", a
  shield under a two-hander), then ▲, then ▲▼, then the newest].
- **Worn** (chip) swaps the grid's contents to the 10 worn items (and, when `HeroDoc.recovered` is non-empty, the
  recovered items in the rows below); selecting a worn item filters nothing and offers Unequip; selecting a bag item
  highlights its slot on the doll strip.
- [r2.5, owner report "Cannot tap on equipped item to view details"] The doll squares are buttons labelled
  "<slot>: <item name>". A worn square selects that item exactly as **Worn** does (tooltip, "Worn in <slot>",
  Unequip; the weapon's Unequip is disabled with the neutral note "The weapon slot is never empty"); the chip stays.
  An empty square switches the filter to Weapons, Armour or Jewels, highlights the slot and shows "<Slot> slot is
  empty · n bag items fit it"; a selected bag item that fits stays selected.
- Two-handers compare against weapon + off-hand together and show "Unequips: <off-hand>". [r2.6] An off-hand under a
  worn two-hander is refused ("A two-handed weapon is equipped") and is never ▲ / ▲▼ (verdict 'same'; its deltas still
  show), the rule the opening urn and the interesting-Rare check already follow (off-hands drop from Inc 2's pool).
- Items above the hero's level: red bar, Equip disabled with "Requires Lv N".
- **Grid markers:** ▲ green = clear upgrade (Strike or Toughness ≥ +3 % and neither below −3 %); ▲▼ amber = mixed
  (a decision); ember dot = unseen; red bar = level unmet; skull = junk; ★ = favourite.
- **Strike** (pure, `sim/items/estimate.ts`, no RNG): mean damage per second of the full Grave Cleave combo
  (× 1.00 / 1.05 / 1.80) × attack speed × (weapon average + added average) × the real attacker pools × Wrath at
  50 Rage × crit expectation, against a Grave Knight of the current area (armour 30 × area factor, not staggered,
  resistances 0). **Toughness:** effective life = life ÷ (1 − mitigation), mean of a reference area knight
  Overhead Cleave (physical) and a reference ember bolt (fire). Definitions behind an "i" button in the hero card
  (the hero card is the Inc 2 Chapel's; in Inc 1 the empty detail panel shows the two definitions as text).
- Compare is computed on open, cached by (loadoutVersion, uid); ≤ 0.1 ms per item; first open ≤ 100 ms to an
  interactive screen, later ≤ 30 ms; cells built once and updated in place; no `backdrop-filter`; `MenuNavigator`
  works unchanged (real `<button>`s). Icons never block the open: a cell whose icon is not painted yet draws the
  category silhouette and is redrawn on `onReady` (§2.4, §11.1). `tests/ui-first-open.test.ts` opens the inventory
  with a **cold** icon cache and 40 items and asserts the open itself stays ≤ 100 ms (painting excluded) and that
  no icon is painted synchronously inside it.
- **Recovered items** (only when `HeroDoc.recovered` is non-empty): items saved from a version mismatch (§8.5),
  shown under **Worn**; "Take" moves one to the bag. The **Worn** chip then shows a count badge.
- `ui-inventory-layout` asserts the x ranges above (both sizes, both hands), that the Primary, Salvage, Junk, ★ and
  Junk all buttons and every grid cell are ≥ 44 × 44 pt inside the thumb column, and that the far side's only
  controls are the doll squares (r2.5).

### 7.5 Tooltip (C4; pure model `sim/items/describe.ts` [A], strings `ui/items/tooltip.ts` [E]; snapshot tests)

Layout example (an elite drop at Ossuary II floor 2 = area 6, so item level 7 with the elite's +1, §4.1). The
damage line follows §3.2 (i = 7: average 12 × 1.6^1.15 = 20.60, spread 0.25 → 15.45–25.75; × 1.27 local). The
Strike/Toughness deltas are **illustrative** (they depend on the whole hero sheet): **snapshot fixtures are
generated from code (`describe` + `estimate` over the fixed items), never copied from this text.**
```
Grave-forged Rusted Greatsword of Slaughter          MAGIC (grave blue, single notch) · ranges include ×1.3
Grave-forged      T5   +27 % weapon damage (this item)   [20–33]
of Slaughter      T5   +0.09 critical multiplier         [0.07–0.10]
───
Two-handed · Iron · Item level 7 · Requires Lv 4
Weapon damage 19.6–32.7 (avg 26.2) · 1.00 attacks/s
───
Implicit  Area of effect +8 %        Drawback  Stagger power −5 %
───
Sockets ○ ○ (no glyphs found yet)   Marks 6/6   Enhance +0
vs equipped Rusted Greatsword (Common, item level 5):  Strike +49 %  Toughness +0.0 %  ▲
Found · Ossuary II, floor 2 · elite · area 6 · Lv 5 · 12:41
```
- Values 13 pt; ranges and tiers 11 pt at ≥ 4.5 : 1 contrast; nothing rounded away (decimals follow `step`).
- [r2.3, Inc 1 fix pass; r2.4] The affix list follows the rarity line directly (before the kind and base lines;
  implicits and drawbacks after the base line), each line flows on one row where it fits, and the compare
  "vs equipped …" line is one row with an ellipsis (full text in the DOM and its title). Every Inc 1 Rare has exactly
  4 affixes (below item level 24) and every Inc 1 weapon is two-handed; measured in `ui-preview` at 874 × 402 and
  852 × 393 (Chromium, Liberation Serif), all 150 sampled Courtyard Rares next to a worn Magic keep every affix above
  the fold (≥ 29.9 / 20.9 px to spare). A Rare with 5–6 affixes (item level ≥ 24, beyond Inc 1) may still scroll. A Magic item's ranges already include its ×1.3 potency; the rarity
  line says "ranges include ×1.3" once instead of "×1.3" on every row. **Reach is not shown in Inc 1**: nothing
  consumes `WeaponFeel` yet (Grave Cleave keeps 2.3 u for every weapon), so a per-base reach would disagree with
  combat; it returns with Inc 2's weapon feel. Compare deltas below ±3 % are grey (the ▲ threshold), and an empty
  slot reads "<Slot> slot is empty · vs starter gear".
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
  rgba(12,10,11,0.72) radius 4, ≤ 150 pt wide, anchored 18 pt above the item. Over-long names are truncated with
  the ASCII **`...`** (the font has no `…`, `·` or `–`, §0), keeping the base name first. `tests/render-loot-layout`
  builds the exact label strings `LootLayer` produces for every fixture item and every named item and asserts each
  character is in the installed `FONT_LABEL` set.
- **During a sealed encounter:** only Rare+ labels, compact (shape + base name); Magic and Common only glint/pip.
  After the clear: every unfiltered label.
- Placement in priority order (rarity, then distance), ≤ 3 nudges of label height + 2 pt; ≤ 12 labels, then a
  "+N" badge; recomputed only when `LootView.version` or the camera moved > 4 pt.
- Labels inside control hulls (visual radius + 6 pt, or the control's touch hit radius where larger: attack 1.3×,
  abilities and dodge 1.25×) or HUD bands fade to 30 % and are not hit-testable there [r2.4]; the camera keepouts
  stay visual + 6 pt.
- Beams and glints share one texture page (one batch); ≤ 8 loot lights (inside `MAX_LIGHTS` 160). `reducedFlashes`
  disables pulses. Pooled sprites; no per-frame allocation.

### 7.7 Drop feedback (information is never carried by haptics alone)

| Event | Sound | Haptic | Light / FX |
|---|---|---|---|
| Common / Magic drop | soft clatter / glint (`loot_drop_common/magic`) | — | glint / ring |
| Rare drop | two-note chime | light, best effort | beam + light |
| Legendary/Mythic drop (veiled) | low bell + rising shimmer; ambience ducked −3 dB for 0.6 s | medium, best effort | ember / void beam |
| Gather | `loot_gather` cascade, 1 per 0.05 s, rising pitch | — | icons fly to the bag control (0.6 s), badge pops |
| **Reveal ceremony (1.2 s)** | `loot_reveal` bell + choir swell | **one tap, fired synchronously inside the touch's pointerdown** (tap pickup: `TouchController.onDown` → `host.hitLoot` returns `veiled` → `host.buttonPressed('loot')` → `InputManager.onButton('loot')` → `Haptics.press('loot')`); tap-through fires it on pointerup (still inside the gesture); medium best effort on walk-over. **It is a single best-effort tap**: the iOS switch driver has one fixed strength and a timer-driven second pulse may be dropped, so no two-pulse pattern is used | beam collapses 0.25 s → bloom r 4 u for 0.4 s (capped by `reducedFlashes`) → label unveils → banner "<name> · Legendary · <base>" (style `loot`, 2.0 s; during an encounter a small banner that never covers 3 u around the hero) |
| Level up | `level_up` anvil + chord | medium | banner "Level 5", full heal |

No hit-stop or shake is ever used for loot. The sim never pauses for the ceremony.

**Device tests → "Try a reveal (not saved)"** (Inc 3, E + F): an in-memory hero and one veiled drop next to it;
the player picks **Legendary** or **Mythic** (so the Mythic's beam, halo and reveal can be seen in M2, §3.7); the
report flags "debug drops: yes".

### 7.8 Stash (Inc 4; Chapel only)

6 tabs × 48 slots (ITEM_DESIGN §9), **one grid visible at a time** (r2: *r1 put a 344 pt stash grid, a 316 pt bag
and a 200 pt sheet side by side, ≈ 860 pt against 750 usable, with 40 and 36 pt cells below the 44 pt minimum*).
Right-handed at 874 × 402 (852 × 393 and left-handed as in §7.4):

```
far side, read-only (x 62–424)                  | thumb column (x 432–812)
 wallet · detail 240 pt: tooltip · compare vs    | row 1 (44 pt, y 4–48): [Bag | Stash] 2 × 56 · [◀ 44][Tab 3/6 56][▶ 44] · [Search 52] · [✕ 44] = 364
 equipped (read-only)                            | grid 8 × 6 at pitch 44 (352 × 264, y 52–316): the stash tab, or the 40-slot bag in rows 1–5
                                                 | action bar (48 pt, y 320–368): [To stash | To bag 176] · [Sort 64] · [★ 64]
```
- Select → **To stash** / **To bag** = 2 taps: tap an item (tap 1), tap the move button (tap 2). "To stash" puts a bag
  item into the shown tab's first free cell (or the first tab with room); "To bag" puts a stash item into the bag's
  first free cell; full destination → the button is disabled with the reason.
- **Search** opens a chip popover inside the thumb column over the grid (family, stat, tag) plus a text field;
  matching cells stay lit, others dim.
- A 7th tab unlocks at 50 % journal completion (cosmetic per ITEM_DESIGN §9).
- `tests/ui-stash-layout.test.ts` asserts these x/y ranges and sizes at both reference sizes × both hands
  (bottom 368 ≤ 372 at 852 × 393).

### 7.9 Forge (Chapel; Inc 2 Salvage + Enhance, Inc 4 Socket + Seal)

Tabs Salvage · Enhance · Socket · Seal sharing the item grid; exact before/after values, cost and wallet always
shown on the far side; tabs, grid (8 × 5 at pitch 44) and the action button sit in the thumb column (§7.1 layout;
`ui-forge` asserts it).
- Salvage: "Select junk", "Select all Commons"; armed `Salvage 7 → +31 Ash · +1 Ember`; favourites excluded.
- Enhance +1…+10: cost `10 × n² Ash` plus `(n − 5)` Embers from +6 (+1: 10 · +5: 250 · +10: 1 000 Ash + 5 Embers;
  +0 → +10 total 3 850 Ash + 15 Embers); never fails; +3 % base and implicit per level; +10 adds the Hallowed rim (cosmetic).
- Socket / Seal per §3.9; Seal lists every check (grain, category, sockets = glyphs, rarity) and the irreversible warning.

### 7.10 Journal v1 (Inc 4)

Tabs Bases · Affixes · Glyphs & Verses · Named · Bestiary; silhouettes with source hints until found; affix families
show the best tier seen. **Completion denominator for M2 = 46 bases + 61 families + 5 glyphs + 4 Verses + 14
Legendaries + 6 bestiary entries (5 archetypes + the Vigil) = 136**: every counted entry can be found in M2.
Family 66 (of the Second Step, needs item level ≥ 24) is shown as a silhouette marked "arrives in a later build";
the Mythic is shown as a bonus entry outside the count (§3.7). [r2: *r1's 138 included both, so 100 % was
impossible.*] **Cosmetic rewards:** the 7th stash tab at 50 % (68 entries) ships in Inc 4; ITEM_DESIGN §9's banners
and Forge visuals are **deferred to M3** (recorded in STATUS and ITEM_DESIGN, §15). Data is recorded from Inc 2;
the screen ships in Inc 4.

### 7.11 Results screen and the 3-tap prompt (E; every courtyard run and expedition end)

- Rows: time, rooms/encounters cleared, kills, damage dealt/taken, items by rarity (icons), best find, XP and levels gained.
  [r2.4] "Encounters cleared" counts every clear, also when the hero dies between encounters or at the reliquary
  (`RunSummary.encountersCleared`); the defeat sub-line names encounter min(6, cleared + 1), as the sim's defeat banner does.
  [r2.7, Inc 2 QA] For an EXPEDITION the rows come from `ExpeditionStats` (the whole expedition, across Rest / Continue
  and app kills): items by rarity (`RunSummary.expedition.itemsByRarity`), currency, chambers = regular rooms (the
  reliquary excluded), encounters = sealed encounters; the best find is the saved `ExpeditionStats.bestFindUid` (rarity,
  then item level), the same item on the stairs card, the results and the Chapel footer. The courtyard keeps "highest
  rarity, then a clear upgrade, then item level". The prompt's item choices stay this session's finds plus the saved best
  find (earlier finds would need a RunDoc field).
- **Fit** [r2.5, owner report "End game screen spillover": the stat labels wrapped and the last row was cut by the
  card on the iPhone]: every label is one line; values wrap only between their parts (items by rarity, currency,
  XP); the best find shows its rarity shape and colour and wraps to at most two lines, clamped with an ellipsis only
  beyond that. The owner's run and the longest title the content can roll show in full, and the whole card fits the
  usable area (insets included) at both §7.1 reference sizes with Liberation Serif, DejaVu Serif and an Iowan
  stand-in; the list may scroll inside the card only as a safety net. Checked by `ui-results-fit`,
  `__hcUi.resultsCheck()` in `ui-preview.html` and the spoils smoke's results-fit checks.
- **Prompt (optional, skippable, ≤ 3 taps):** (1) **Best find** — tap one of the 3 best items, or skip; (2)
  **Excitement** — 5 pips 1–5; (3) **Again** / **Rest** — the actual navigation buttons, so "one more run" is
  recorded as behaviour. Stored in the report (§9) as `PromptAnswer`.
- **Tester profiles (Inc 4, C9):** steps 1–2 are **not shown** (no question may prime "one more run"); the results
  screen offers only its navigation (Again / Rest / Title). The report records `againWithin2Min` (a new run started
  within 120 s of the results screen appearing, by any route) and, once per tester session, the free-text answer
  of §9's tester protocol.

### 7.12 Settings additions (data-driven `SETTINGS_GROUPS`, new "Loot" tab)

Labels size; gather on clear; walk-over pickup; hide Commons below ilvl (stepper 0–20, "Set to my level − 3");
hide Magics below ilvl. All five ship in Inc 1 with the filter itself (§4.11). Device tests tab (UI in E's
`ui/settings/DeviceTestsPanel.ts`; F supplies the `UiCallbacks` behind it, §2.4): Preview features (§2.6), Dungeon
bake probe (§9), Storage (usage per key and `navigator.storage.estimate()`, "Delete old playtest reports"), Try a
reveal (Inc 3, §7.7), Export/Import save and the playtest profile picker (Inc 4, §8.1).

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
| `hc.reports` | reports | 1 (unchanged format) | results screen, pause, hidden, copy (never during play, §8.4) | **≤ 150 K per slot** (≤ 300 K across both slots; oldest dropped first; the 3 newest always kept, so ≤ 180 K worst case) |
| `hc.account` | AccountDoc | 1 (Inc 1) | salvage, currency, journal, records; safe points | 20 K |
| `hc.hero.<heroId>` | HeroDoc | 1 (Inc 1) | pickup batches, equip, level, ledger; safe points | **60 K** (70 items + a full ledger of 512 `rolledKeys`; measured 58 750, Inc 1 integration) |
| `hc.run.<heroId>` | RunDoc | 1 (Inc 2) | room clear, door, stairs, boss phase, pause, hidden | **32 K** (`RUN_DOC_MAX_CHARS`, lead ruling after W0; 40 ground items; worst case measured 30.6 K, Inc 2) |
| `hc.stash` | StashDoc | 1 (Inc 4) | stash change (Chapel only) | **220 K** (7 tabs × 48 = 336 items × 650) |
| `hc.p<n>.account`, `hc.p<n>.hero.<heroId>`, `hc.p<n>.run.<heroId>`, `hc.p<n>.stash` (n = 1..3) | tester profiles (Inc 4) | as above | as above | 20 K + 60 K + 30 K + **31 K** (stash capped at 1 tab of 48) = 141 K |

- **Profile key layout (Inc 4, Q4):** the **Owner** profile keeps the unprefixed keys above (so the owner's M2 data
  never moves). Tester profiles 1–3 use the `hc.p<n>.` prefix for their four docs. `hc.settings`, `hc.records` and
  `hc.reports` are **shared** by all profiles (each report is tagged with its profile). A tester profile's stash is
  one tab (the 7th-tab reward does not apply). `hc.dev.` stays the debug namespace (§8.7). The profile picker (Device
  tests) switches profiles only from the title screen.
- **Worst case** (item ≈ 650 chars): one slot = settings 1 K + records 1 K + reports 180 K + Owner 330 K + 3 testers
  × 141 K = 935 K → **≈ 1.87 M chars across both slots** (Owner only: ≈ 1.0 M). [Inc 1 integration: the hero worst case
  rose from 50 K to 60 K (C measured 58 750 chars: 70 items of up to 629 chars plus a full 512-key ledger, ≈ 13 K, which
  r2 did not count), +80 K in total; still ≤ 2.0 M.] [r2: *r1 said 1.2 M with a 190 K
  stash, ignored the second slot of the reports and had no tester profiles; four full profiles plus reports would
  have been ≈ 3 M, above WebKit's ≈ 2.5 M budget.*]

Non-SaveStore keys: `hc.preview` (§2.6), existing `hc.ui.installHintDismissed`, `hc.swReloadAt`, `hc.debug.noGovernor`.

### 8.2 Document schemas (`src/meta/types.ts`)

```ts
interface HeroDoc { heroId: string; classId: 'revenant'; createdAt: number; level: number; xp: number; playSec: number;
  equipped: Partial<Record<EquipSlot, ItemInstance>>; bag: (ItemInstance | null)[] /* 40 */; recovered: ItemInstance[] /* ≤ 20 */;
  loadout: { primary: string; slots: (string | null)[] };   // array, not a tuple: an M4 ultimate fits
  ledger: LootLedger;
  progress: { descentsUnlocked: number; vigilKills: number[] /* per Descent */; floorsCleared: number; runs: number; deaths: number };
  firsts: Partial<Record<'magic' | 'rare' | 'interestingRare' | 'legendary', { sec: number; mode: 'courtyard' | 'ossuary' }>>;
  unbanked: CurrencyBatch[];   // Inc 1 (C): world pickups not yet banked into the account (§8.4)
  lastExpedition?: LastExpeditionRecord }   // [r2.7] Inc 2 (C): the Chapel footer (§7.2) + the ledger run it ended;
  // OPTIONAL (lead ruling after W0): no HeroDoc / AccountDoc version bump, Inc 1 validators tolerate it
  // C2 evidence: playSec of each first and the mode it came from (§4.13)
interface CurrencyBatch { seq: number; currency: Partial<Record<CurrencyId, number>>; glyphs: Partial<Record<GlyphId, number>> }
interface AccountDoc { heroes: { id: string; classId: ClassId; level: number }[]; activeHero: string | null;
  wallet: Record<CurrencyId, number>; glyphs: Partial<Record<GlyphId, number>>; forgeRng: number;
  journal: { bases: Record<string, 1>; affixBest: Record<string, number>; glyphs: Record<string, 1>; verses: Record<string, 'tablet' | 'experiment'>;
             named: Record<string, number>; bestiary: Record<string, number>; bosses: Record<string, { kills: number; firstAtSec: number; bestSec: number }> };
  removedUids: string[] /* ring of 64, for reconcile */; stashTabs: number;
  records: { courtyardRuns: number; expeditions: number; fastestExpeditionSec: number | null; deepestDescent: number };
  banked: Record<string, number> /* Inc 1 (C): per hero id, the last CurrencyBatch.seq already in the wallet (§8.4) */ }
interface RunDoc { dungeonId: 'ossuary'; genVersion: number; contentHash: string; encounterVersion: number;
  presentation: 'chamber' | 'floor';
  runSeed: number;
  run: number;          // foreign key only: must equal HeroDoc.ledger.run, else the RunDoc is stale (below)
  descent: number; floor: number; areaLevels: number[];
  rooms: { cleared: number[]; visited: number[]; chestsOpened: number[]; fontsUsed: number[]; secretRevealed: boolean };
  current: { roomId: number; fromDoor: number | null; killedSpawns: number[]; bossPhase?: 1 | 2; phaseCarry?: HeroCarry };
  ground: GroundSnapshot[]; carry: HeroCarry; stats: ExpeditionStats; playSec: number; startedAt: number }
interface StashDoc { tabs: (ItemInstance | null)[][] }
```
[r2.6, Inc 2 W0] RunDoc v1 is final in `src/meta/types.ts` with these additions: `rooms.killed` (kills of uncleared rooms
other than the current one — the room of a death keeps them, §5.6), `rooms.visits` (per-room visit counts, the world.rng
`visit`), `current.arrival` (entry / door / trapdoor / ladder / respawn), `current.visit`, `floorStats` (the current floor's
ExpeditionStats, for the stairs summary); `ExpeditionStats` gains `encountersCleared`, `floorsCleared`, `secretsFound`,
`chestsOpened`, `tears`, `floorSec`. `ground` positions are floor-frame. `load()` never discards a RunDoc; staleness is
judged on resume / start (kill switch, §2.6).
- **One source of truth for run and attempt:** `HeroDoc.ledger.run` / `.attempt` (§4.2). `RunDoc` has no `attempt`;
  its `run` is a foreign key checked when an expedition is resumed or started [r2.6: never at load — `load()` never
  discards a RunDoc, so a hidden `ossuary` keeps the checkpoint untouched (§2.6); a courtyard start while `ossuary` is
  enabled first abandons the saved expedition (docs/M2_INC2_HANDOFF.md R18)]: a RunDoc whose `run` ≠ `ledger.run`
  belongs to a finished or abandoned run and is discarded then (its ground items move to `recovered`, its other state
  is dropped, logged in the report). Starting an expedition advances `ledger.run` (and clears `rolledKeys`) in the hero
  write that precedes the first RunDoc write.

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
  (no stats), never deleted. A worn weapon of an unknown base counts as no weapon for the hero sheet (the hero swings
  the base sheet's 9–15, never 0).
- **Values from a newer build** [r2.3]: `sanitizeItem` replaces an unknown rarity, condition or acquisition source by
  a safe default in memory and keeps the original in `item.preserved` (`{ rarity?, condition?, source? }`); a build
  that knows the value restores it. Unknown flags are kept beside the three known ones. So a rolled-back build or a
  stale service worker never rewrites a newer build's items for good.
- **Two app instances on one storage** (two Safari tabs; r2.3): the hero and account stores refuse to overwrite a
  record another instance wrote after this one loaded or saved (`SaveStore` `refuseExternalWrites`); the stale
  instance turns read only ("Read only" seal, every action locked) until it is reloaded. The other instance's
  pickups and currency are never lost. Settings, records and reports keep the M1 last-writer-wins behaviour. [r2.4]
  When the account names a hero whose document is missing or unusable, `load()` keeps that hero store's known
  sequence, so a second instance's first hero write is refused instead of replacing the first instance's hero.
- Every new doc schema change bumps its version with a migration (AGENTS.md).

### 8.4 Write order, safe points, reconcile

- **Safe points only:** room clear, door/stairs/trapdoor transition, boss phase start, menu open/close, Chapel
  actions, `pagehide` / `visibilitychange` (always, even mid-encounter). Never inside an encounter frame otherwise.
- **Frame spreading:** a gameplay safe point (room clear, boss phase start) never writes in the frame that raised
  it (that frame already carries `roomCleared`, the door unseal and the start of the gather cascade): the writes are
  queued and run **one document per frame from the next frame on**, in the write order below (hero → run →
  account → stash). Transition safe points write inside the fade's black frames. `pagehide` / `hidden` flush every
  dirty doc **synchronously** in the handler (`ProfileService.flushNow`). A queued write is superseded, not
  duplicated, if the doc changes again before it runs.
- **Reports** are written only from the results screen, the pause menu, `hidden`/`pagehide` and Copy, never during
  play or in the run-end banner frame (a 60 K report encode + write can exceed a frame).
- **Destination before source:** pickup → hero, then run · salvage → account (wallet + `removedUids`), then hero ·
  stash move → stash, then hero · version-mismatch rescue → hero (`recovered`), then run · [r2.6] Enhance → hero (the
  enhanced item), then account (the wallet debit; only the banked wallet is spent). If the destination write
  fails, nothing is written and the in-memory change is rolled back (§7.13).
- **Exactly-once currency** (Inc 1, C; `meta/wallet.ts`): currency and glyphs picked up in a world go into the hero's
  open `CurrencyBatch` (`HeroDoc.unbanked`), written with the ledger whose `rolledKeys` produced them; a successful hero
  write seals the batch; the next account write banks every sealed batch (`wallet += amounts`,
  `AccountDoc.banked[heroId] = seq`) and the hero then drops banked batches; reconcile banks any stored batch whose
  `seq` > `banked[heroId]`. Whichever of the two writes a crash interrupts, every pickup counts once.
- **A new hero is written account-first** (the account lists the hero id, then the hero doc is written); a load keeps
  the account's hero id when its document is missing, so a later hero write never leaves an orphaned hero document.
- **`reconcileProfile(account, hero, stash, run)`** (pure, on every load): a uid in stash and bag/equipped keeps the
  stash copy; a uid in bag/equipped and `run.ground` drops the ground copy; a uid in `removedUids` is removed
  wherever it is; a duplicate inside one doc keeps the first.
- **Re-roll guard:** the hero write carries the ledger, whose `rolledKeys` records every source that already
  rolled (§4.2), so a run write that fails or is skipped after a successful hero write (quota, "Not saved") cannot
  re-roll a spawn on resume: the re-armed spawn's key is in `rolledKeys`, it drops nothing and grants no XP.
  `LootSink.knownUid` suppresses any item whose uid already exists anywhere in the profile.
- **`tests/persist-crash.test.ts`:** fault-injected storage fails after write k for every k and every operation;
  asserts no item lost, no item duplicated, currency and XP counted exactly once. Named case: **"hero saved, run write
  failed, re-kill"**: kill a spawn whose drop is picked up, let the hero write succeed and the run write fail,
  resume, kill the same spawn again → no drop, no currency, no XP, and the bag unchanged.

### 8.5 Resume (C6; MASTER §9 "resume to the same room within 2 s")

- Continue → regenerate the floor from `runSeed` (generation ≤ 15 ms) → `roomMap` → place the hero at
  `current.fromDoor` → killed spawns stay dead, cleared rooms cleared, ground items restored, carry applied.
  Smoke asserts first gameplay frame ≤ 2 s after the tap (headless) and report v3 logs it on the phone.
- **Version mismatch** (`genVersion` or `contentHash` differs): the floor is regenerated fresh at its entry
  chamber with a notice "The Ossuary shifted while you were away"; ground items move to `HeroDoc.recovered`;
  hero, items and ledger are untouched.
- **Version mismatch on encounters only** (`encounterVersion` differs, §6.6): the layout and all room state are kept;
  uncleared rooms re-plan their packs; no notice.
- Keyed loot (§2.7) + `ledger.rolledKeys` + persisted `killedSpawns`: a resumed room never re-drops, whether or not
  the run write after the last hero write succeeded; a crash **before** the hero write re-creates the same world
  and re-rolls the same keys against the same ledger, so the same items drop; a death never re-rolls a source
  that already rolled (§5.6).

### 8.6 Quota and the IndexedDB decision

- `tests/persist-quota.test.ts` gates each increment: **every profile** (from Inc 4: the full Owner profile plus three
  tester profiles, each doc at worst case), both slots, reports at their cap including the 3-newest override,
  ≤ **2.0 M** UTF-16 characters (WebKit's localStorage budget ≈ 2.5 M); worst case ≈ 1.87 M since the Inc 1 integration (§8.1).
- Report v3 logs `navigator.storage.estimate()` (usage and quota, when available) next to the per-key character
  counts, so the phone's real headroom is measured, not assumed.
- **IndexedDB: not in M2** [M2 decision]. *Reasons: worst case ≈ 1.87 M chars fits; the synchronous API fits the
  `pagehide` flush (IndexedDB transactions do not reliably finish during iOS `pagehide`); `SaveStore` is tested.*
  Revisit when any single doc exceeds 512 K chars, the total exceeds 2.0 M, or a measured save exceeds 8 ms on the
  phone; the plan then is an async IndexedDB backend with localStorage kept as the `pagehide` journal.
- `navigator.storage.persist()` is already requested. Safari-tab testers can lose data after 7 days without a visit
  (Home Screen apps are exempt): the install hint and Export (Inc 4) mitigate.

### 8.7 Dev namespace and debug runs

- Debug parameters (`?forceDrop=<rarity>`, `?courtyardSeed=N`, `?dungeonSeed=N`, `?descent=N`, `?floor=N`,
  `?bossPhase=2`, `?heroLevel=N`, `?revealSecret=1`) run on an **in-memory hero** by default, with a "Debug — not
  saved" banner and the report flag "debug drops: yes". `?forceDrop` reaches the sim only through
  `LootContext.debugForce` (§4.2): the first item roll of the next registered source that dies is forced to that
  rarity (gates ignored), then the field clears; `rollDrops` never reads URL state. [r2.4] A malformed percent-escape
  keeps the raw value: the key still counts as present (in-memory debug hero) and the validators reject the value;
  it never throws and never falls back to the owner's hero.
- `?devSave=1` uses real persistence under the key prefix **`hc.dev.`** so smoke can exercise reload and resume.
  The owner's `hc.*` hero is never read or written by a debug run.

### 8.8 SaveStore write path (C)

`SaveStore` caches its slot state (newest seq, target slot, newer-build slots) after the first load and writes one
encoded document per save; it re-reads both slots on `visibilitychange → visible` and after a failed write. Existing
`tests/save.test.ts` stays green; new tests cover the cache, an external edit between saves, and the newer-build rule.

---

## 9. Telemetry and playtest report v3 (F; `REPORT_VERSION 3`)

M1 sections unchanged for lab runs. Added for courtyard and expeditions (≤ 60 000 chars per report; decision log ≤ 20
lines; navigation log ≤ 20 lines):
```
**Run** Ossuary · Descent I · floor 2/3 · area 3 · chamber 9/13 · presentation chamber · hero Lv 4 (812 xp) · resumed: yes (chamber 6, 1.4 s to playable) · debug drops: no · profile Owner
#### Rooms   | floor | room | role | template | clear s | kills | dmg taken | flasks | drops C/M/R/L | swap ms | bake ms | RT MB |
#### Loot    | source | rolls | C | M | R | L | My | Ash | Embers | glyphs |
firsts (play time, mode): Magic 0:41 courtyard · Rare 11:12 ossuary · interesting Rare — · Legendary — · pity n 61 · anchors rare 24:10 / legendary hidden · anchor fallbacks 0 · suppressed duplicates 0
pickups walk 9 · gather 14 · tap 3 · tap-through 1 (reveals 0) · drop→pickup p50 6.2 s · Rare+ left 0 · filtered 4 · bag full 0
#### Inventory  opens 4 (bag 3 · pause 1) · first open 64 ms · open time 1:52 · viewed 11 · equips 3 · taps bag→equip p50 2 / max 4 · dead taps 1 · salvaged 6 (+19 Ash)
C7  floors with a decision 2/3 (floor 1: 2 · floor 2: 1 · floor 3: 0)
Decisions: 12:58 equipped Magic Kettle Hat (ilvl 5) over Rare Hollow Hood (ilvl 4) — Strike −1.2 % · Toughness +6.1 % · mixed
Navigation: 3:40 entered treasure branch after seeing the exit · 4:51 stairs: Descend
#### Saves     autosaves 9 · max write 2.1 ms (spread over 3 frames) · hero 14.2 K · run 3.1 K · account 1.2 K · failures 0 · storage 412 K chars · estimate 1.1 MB / quota 1.6 GB
#### Render    chamber bake p50/max 120/198 ms · swap max 212 ms · resident RT 23 MB (LRU drops 0) · draw calls p95 24 · transition frames 14 (max 236 ms, excluded from frame stats) · frame after fade-in max 18 ms
#### Audio     boot bake 410 ms · prepareForRun 6 ms
#### Prompt    again yes · excitement 4 · best find <name>
```
- **Taps bag→equip:** UI pointer-downs from the bag press (or the first selection) to Equip, **both included** (bag +
  Equip = 2; r2.3: the Inc 1 build left the bag press out, so a 3-tap flow passed "≤ 2"). **Dead taps:** inventory
  pointer-downs that hit no control (read-only far-side areas excluded). A doll tap is a tap `doll:<slot>`, never
  dead; inside a bag→equip count it counts as one tap, never starts a count and is not "viewed" [r2.5].
- **C7 decision** (the only thing that counts for C7; r2 definition): an **item or Forge choice with a real
  alternative**: (a) equipping, keeping or salvaging an item after viewing a compare with **mixed deltas** (one axis
  ≥ +1 %, the other ≤ −1 %); (b) **two competing upgrades** for one slot found on the same floor (both beat the
  equipped item; one is equipped, the other kept or salvaged); (c) a **Rare against a Legendary** (either equipped)
  with mixed deltas; (d) a Forge spend with an alternative: salvaging a Rare+ item, enhancing while another item
  was also affordable to enhance, socketing while another eligible socket existed. A clear upgrade (no axis below
  −1 %) is never a decision.
- **Navigation log** (kept apart, never counted for C7): entering an optional branch after the exit was seen, the
  stairs prompt (Descend vs Rest), a secret detour, "Leave it?" answers.
- **Tester protocol (C9; tester profiles, Inc 4).** Remote testers play on their own iPhones with no observer, so the
  build captures the evidence itself:
  1. Results screens show no prompt steps 1–2 (§7.11); the report logs `againWithin2Min` per run.
  2. The title screen of a tester profile has **End my session**. It first shows exactly one question, with nothing
     else on screen: **"What did you want to do when you stopped?"** (free text, no rating, no mention of another
     run); the answer is stored verbatim (≤ 500 chars, `onTesterFreeText`) before any other screen or question;
     then Copy report.
  3. **C9 pass rule:** a tester counts as "one more run, unprompted" if an observer logged an unprompted remark
     verbatim (in-person sessions), or if the free-text answer expresses wanting to keep playing or start another
     run, judged independently by the lead and the owner from the verbatim text (disagreement = no). C9 passes when
     ≥ 70 % of ≥ 5 testers count. `againWithin2Min` is reported beside it as supporting behaviour, not counted
     (C9 is about what testers say).
- **Bake probe** (Device tests → "Dungeon bake probe", menu only, never during play; D measures, F wires, E shows):
  - **Inc 1 (chamber probe):** a synthetic 28 × 28 chamber `MapData` (built by `render/probe`, not the generator)
    baked through today's `MapView.bake` at floor res 1.5 / 1.25 / 1.0, 3 times each; then N = 16 **single-chunk**
    renders per res (one 512 pt RenderTexture created, rendered, destroyed at once); one world swap. Reports median/max
    ms per row, the per-chunk cost, an **extrapolated** sparse-floor entry bake (chunks of a 13-room floor from the
    committed fixture layouts × per-chunk ms) and **peak RenderTexture MB** under a hard **32 MB cap** (the probe
    stops early and reports `capped` rather than exceed it). It never bakes a whole floor's bounding rect (≈ 40–50
    chunks, ≈ 100 MB at res 1.5 on today's `MapView`). [Inc 1 as built (D): the fixture layouts are Inc 2 and render may
    not import tests, so the extrapolation uses a synthetic, connected 13-room layout from `render/probe/chamber.ts`;
    Inc 2 switches it to the real fixtures. The composition-build row is resolution-independent (`res: 0`) and is
    printed without "@res".]
  - **Inc 2 (sparse-floor probe):** once `sparseBake.ts` exists, the real sparse bake of a fixture 13-room floor under
    the same cap. Both feed the §6.1 gate.
- **Transition frames** (`clock: 'transition'`, §2.5) go to their own bucket: count, max frame and the first frame
  after the fade-in; they are excluded from frame percentiles, long-frame counters, hitch markers and the governor.
- The report says "rates provisional" until the harness passes C2.

---

## 10. Performance budgets (iPhone 17 Pro, 60 Hz; verified through report v3 on the device)

| Measure | Budget | Note |
|---|---|---|
| Frame rate | 60 fps sustained; frames > 25 ms ≤ lab rate (transition-tagged frames excluded and reported apart, §9) | pacer fix 456142f |
| Shell CPU per frame p95 | ≤ 5 ms in dungeon/courtyard (lab ≈ 3 ms) | |
| Sim step p95 | ≤ 1.5 ms (lab ≈ 1.0) | ≤ 20 bodies per chamber |
| Draw calls p95 | ≤ 30 (lab 17) | beams/glints one page; labels one font page |
| Chamber bake | ≤ 250 ms inside the black fade (a tagged transition frame, §2.5) | LRU 2 within the RT budget |
| Resident chamber floor textures | ≤ 48 MB; LRU 2 → 1 when exceeded | §6.10, report v3 |
| Floor view: entry bake / streamed chunk / textures | ≤ 250 ms / ≤ 4 ms per frame / ≤ 32 MB | §6.1 gate |
| Transition max frame (outside the fade) | ≤ 25 ms; no catch-up burst (one SIM_DT after the swap) | §2.5 |
| Floor generation | ≤ 15 ms on the phone (< 30 ms node) | |
| Save at a safe point | ≤ 4 ms per frame: one document per frame from the frame after the safe point; never mid-encounter except `hidden`; reports never during play | §8.4, §8.8 |
| Inventory first open / later | ≤ 100 ms / ≤ 30 ms, cold icon cache included (icons fill in afterwards); compare ≤ 0.1 ms per item | §7.4 |
| Per-frame allocation | none in LootLayer, labels, interactables, HUD, culling (pooled) | |
| Gather cascade max frame | ≤ 25 ms | |
| Icon painting | menu and fade frames: ≤ 4 ms slices; gameplay frames: only after a pickup, ≤ 1 ms slices and only on frames whose CPU work was < 6 ms; cached per key | §11.1 |
| Resume to playable | ≤ 2 s after Continue | |
| Service-worker precache growth | ≤ 1.5 MB (manifest icons, if Q1 = yes) | |
| Audio boot bake | ≤ M1 + 25 % (W0 stubs ≈ 0); `prepareForRun` ≤ 16 ms | §11.3, report v3 |

---

## 11. Art and audio

### 11.1 Icon seam (D)

- **`ProceduralIcons`** (always present; the default unless Q1 = yes): Canvas2D painters per category with
  per-family parameters (blade length, head shape, strap count), grain palette, tier numeral; reuses
  `render/paint/canvas.ts`; painted at 120 px (40 pt at DPR 3) into one cached canvas per `keyOf(req)`, which the UI
  only ever `drawImage()`s into its own canvases (§2.4). Glyph icons (Inc 4) procedural.
- **Warming without idle callbacks** (iOS Safari has none, and gameplay frames have no idle time): a
  BakeScheduler-style slicer paints queued keys **on menu frames and during the black part of fades** in ≤ 4 ms
  slices (title, Chapel and pause: the visible bag first, then the 46 tier-I bases; rarity frames are CSS, so one
  icon per base and named crest); during gameplay
  only keys queued by a pickup are painted, in ≤ 1 ms slices and only on frames whose CPU work was < 6 ms. A key not
  yet painted shows its category silhouette (§7.4).
- **`ManifestIcons`** (flag `manifestIcons`, only after the owner's yes, Q1): the 46 committed tier-I PNGs, moved by
  W0 to `public/icons/items/base/<NN>-<slug>.png` (so the Vite build copies them and the service worker precaches
  them; the contact sheet stays in `art/`), listed in `content/items/iconManifest.ts`. Any missing key, failed load,
  named item crest and glyph fall back to procedural per key. **The single-file build** [W0 fix: *r2 assumed
  `dist-single` has no `public/`; Vite copies it, so `dist-single/icons/items/base/` exists*] never uses ManifestIcons:
  `Features.enabled('manifestIcons')` is false when `__SINGLE_FILE__` is true, so the shared single HTML never depends
  on side files and the app builds ProceduralIcons only.
- **Display size:** the icon art box is **40 pt** everywhere in M2 (120 device px), so 128 px sources are never
  upscaled [M2 decision: *a 64 pt detail icon would upscale the 128 px art*]. Bag cells are 42 pt at a 44 pt pitch
  (art box + frame, §7.1). W0 writes the 40 pt display size into ART_DIRECTION §9 (which says 64 pt) (§15).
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
Every recipe is procedural and listed in ASSET_MANIFEST as `procedural-placeholder`. The 25 new ids bake **after
`URGENT`** (M1's order for its own ids is unchanged); the W0 stubs are ≈ 10 ms long so Inc 1's boot bake does not
grow; F's real recipes keep the total boot bake ≤ M1 + 25 % and `prepareForRun` ≤ 16 ms (a quick first tap on
Courtyard Spoils must not stall). Report v3 logs both (§9).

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
- `tests/arch-boundaries.test.ts` (§2.1, with the frozen allowlist), `tests/content-ids.test.ts`,
  `tests/content-names.test.ts` (W0).
- [r2.6, Inc 2 W0 scope] Inc 2 checks ITEM_DESIGN §3–§5 and the §6 Enhance costs, GAME_BALANCE §7 and §8.1–§8.3; the §6
  socket-removal and Seal costs and §7 (glyphs, Verses) stay `it.todo` until Inc 4, when their data and ops exist.
- `tests/content-docparity.test.ts` (**A, from Inc 2**; W0 only reserves the file): parses ITEM_DESIGN §3/§4 (bases,
  affixes), **§5 (currencies and salvage yields), §6 (Forge costs: Enhance, socket removal, Seal) and §7 (glyph
  bonuses, Verse requirements)**, GAME_BALANCE §7 (XP) and **§8.1–8.3 (sources, cascade bases and multipliers, TF
  constants)** and the M2 tables of this spec that W0 writes back (§4.1 source table into GAME_BALANCE §8.1), and
  compares every number with content data (≈ 900 numbers); each M2 override is listed explicitly with its doc
  section. It is the code side of ROADMAP quality gate 4 ("GAME_BALANCE.md numbers match code") for loot rates and
  currencies as well as stats. It moves to Inc 2 because the data it checks is authored during Inc 1 and W0's day 1
  is already the critical path (M2_PLAN §2.4).

### 12.3 Suite catalogue

| Suite (file) | Owner | Config | Covers |
|---|---|---|---|
| `loot-roll` | A | test (χ² 100 k rolls/source, ≤ 3 s) | cascade vs §8.2 at area 40 (explicit pool override, §4.3) and M2 areas, area and played-time gates, floors |
| `affix-eligibility` | A | test | every category × rarity × ilvl 1–19, 2 000 rolls: no illegal family, groups, caps, tier ranges, steps, Magic × 1.3 |
| `item-determinism`, `item-stats`, `item-describe` | A | test | same key → same JSON; **10⁶ distinct keys give 10⁶ distinct uids; the items of every multi-item drop (elite, chest, secret, Vigil) have distinct uids**; §3 table values at i1/i12/i19 ±0.1; snapshots of 40 fixed items generated from code |
| `estimate`, `interesting` | C | test | no RNG in compare; `heroSheet` matches the hero parity numbers; starter-baseline rule; the anchor item passes |
| `tf`, `pity`, `anchors`, `essentials`, `loot-runtime`, `loot-filter` | A | test | §8.3 table; ramp/hard pity/reset/area-wait; played-time anchors fire once; TF touches nothing else; §4.2 step 2 (procDepth-1 kill, dropped `killed` emit, `rolledKeys`); filter never hides a max-socket Common |
| `powers/<id>` × 15, `powers-safety`, `hit-hooks`, `verses/<id>` × 4 | A | test | §3.8 template |
| `loot.sim` (1 000 players), `loot-ci` (200 players, 20 committed layouts) | A | sim / test | §4.13 |
| `dungeon-templates`, `dungeon-gen`, `dungeon-director`, `dungeon-secret`, `dungeon-resume`, `enemies-area`, `boss-data`, `boss-script`, `hazard-data` | B | test | §6 (incl. last stand in a room, `ENCOUNTER_VERSION` resume, the §6.12 damage table) |
| `dungeon-gen.sim` (1 000 + 10 000 seeds, role × R histogram), `dungeon.sim` (bots through rooms, 64 seeds × Descents I and V, floor time P50 ≤ 5:00 / P90 ≤ 6:30), `boss.sim` | B | sim | §6.6, §1.4, pace calibration, Vigil TTK |
| `hero-parity`, `hero-loadout` (property), `xp-curve`, `hero-carry` | C | test | §3.5, §5 |
| `meta-inventory`, `meta-forge`, `meta-stash`, `meta-journal`, `reconcile`, `persist-*` (hero, account, run, stash, chain, crash incl. "hero saved, run write failed, re-kill", quota over every profile, size, settings-m1, savestore-cache, profiles) | C | test | §8 |
| `curve.sim` | C | sim | §5.3 |
| `render-loot-layout` (incl. exact label strings vs `FONT_LABEL`), `render-rockplan`, `render-sparse-plan`, `render-walls`, `render-icons`, `render-mapkey` (`staticSolid`), `render-camera-framing` (bag keepout) | D | test | label placement, ≤ 12 labels, hit rects ≥ 44 pt; chunk plans; walls and outer plan from `staticSolid` |
| `ui-tooltip`, `ui-compare`, `ui-inventory-layout`, `ui-stash-layout`, `ui-first-open`, `ui-prompt`, `ui-hud-dungeon` | E | test | DOM-free models and layouts at 874 × 402 and 852 × 393, mirrored; cold-cache first open |
| `input-bag-layout`, `input-tap-through`, `app-session` (soak extraction), `app-loop-edges`, `app-features`, `telemetry-v3` (transition bucket, C7/navigation logs, tester fields), `audio-routing-m2` | F | test | §2.5, §2.6, §4.10, §7.3, §9 |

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
4. **Forge/stash** (Inc 4): enhance, socket, seal (two-press), stash move with ≤ 2 taps (select → To stash, then
   select → To bag), export/import, a tester profile's End my session question shown before anything else.

---

## 13. Owner questions (only the blocking ones; each has a default)

| # | Question | Needed by | Default if no answer |
|---|---|---|---|
| Q1 | "May the 46 committed generated item icons (logged, $0.67 of the approved $10) be the M2 inventory icons, labelled as generated, with procedural art as fallback?" — one yes/no | Asked Inc 1 day 1; needed by Inc 1 integration | **No:** procedural icons ship; the PNGs stay unused in `art/` |
| Q2 | "The boss carries the first-Legendary guarantee by play time: after a hidden 45–75 minutes of play, the next elite, chest, secret or boss reward is a Legendary if none has dropped, so the first one lands near the 54-minute target; the literal rule (a Legendary on the very first boss kill, ≈ 16 minutes in) would make Legendaries arrive far earlier than the design's 45–90 minutes. OK?" — one line | **Asked with Q1 on Inc 1 day 1**; needed by Inc 3 W0 (12-10) | **Yes** (§4.6 `'playedTime'`). ROADMAP C8 is reworded **only after an answer**; with no answer by the Inc 3 W0, C8 keeps its text, the build ships `'playedTime'`, STATUS records that C8's wording is pending, and `'firstKill'` stays a one-line switch |
| Q3 | "In M2, named items roll on tier-I bases with area gates scaled into the Ossuary (§3.7), and the Mythic appears only at area 16 with tier-capped fixed affixes. OK?" | Inc 3 content | **Yes** |

[r2.8] Owner ruling of 2026-12-01 (no further playtests): every owner question takes its default — Q2 `'playedTime'` (ROADMAP C8
gains the played-time *M2 note*), Q3 yes; Q4 / Q5 have no testers (STATUS).
| Q4 | "Will the ≥ 5 testers for criterion 9 use their own iPhones (Home Screen install from the Pages URL) or yours?" | Asked Inc 1 day 1 with Q5; needed by Inc 4 | Both supported: playtest profiles (`hc.p<n>.` key prefix, Owner + Tester 1–3) ship in Inc 4; remote testers follow the §9 tester protocol |
| Q5 | "Who are the ≥ 5 testers for criterion 9, and on which days between 12-23 and 01-07 can each play 30–45 minutes? Does any of them have a 6.1-inch iPhone (C5)?" | **Asked Inc 1 day 1**; names and dates needed by the Inc 3 integration (12-16) | The lead plans the tester window from the answer (M2_PLAN §6.4). With fewer than 5 confirmed testers by 12-16, C9 cannot be met by 01-08: STATUS records it and M2 sign-off waits for the tester round; nothing else slips |

Not questions (decided, reported to the owner): all four abilities from Lv 1 (§5.4); the chamber presentation as
the default with the floor view gated by device data (§6.1); TF and bad-luck protection move from M3 into M2 (§15);
5-minute floors of 12–13 rooms (§6.2); the courtyard's area ripening with the hero (§6.11).

---

## 14. Revision-controlled constants (single source in code)

`GEN_VERSION` (dungeon/generate.ts, starts 1; 2 in Inc 3 for the 5 × 5 floor 3), `ENCOUNTER_VERSION`
(content/dungeons/ossuary/encounters.ts, starts 1), `ITEM_DATA_VERSION` (content/items/rules.ts, starts 1),
`ACTIVE_POOL` (content/items/pools.ts, per increment), `LEGENDARY_ANCHOR_MODE` and the loot gates `rareMinArea`,
`legendaryMinArea`, `legendaryMinPlaySec` (content/loot/rules.ts), `REPORT_VERSION 3`, `OUTER_ZONE_VERSION 4`,
`FEATURES` (app/features.ts). Each bump is listed in CHANGELOG.md.

---

## 15. Doc write-backs (W0b of Inc 1, days 2–3, unless marked; M2_PLAN §2.4)

Every [M2 decision] lands in its owning doc, listed here by doc. `content-docparity` (§12.2, Inc 2) then checks the
numeric ones against code.

| Doc | Change |
|---|---|
| STATUS.md | Reconcile the art budget (approved $10, $0.669 spent, 46 icons generated-not-integrated); M2 "In progress"; new rows per increment with honest labels; the Mythic's expected time in M2 (§3.7: ≈ 7–12 h of Descent V play, practically out of reach); journal banners and Forge visuals deferred to M3 (§7.10); the shield not drawn on the rig (§3.2); C8 wording pending Q2 (§13) |
| ROADMAP.md | M2 scope gains Treasure Find, bad-luck protection and the 24 §4.3 stats (removed from M3's list, which keeps "TF/pity tuning for late-game areas" and "all 74 families"); note C1 is read per floor; C7's "meaningful decision" = an item or Forge decision (§9); C9's evidence = the §9 tester protocol; **C8 reworded only after the owner answers Q2** (§13); C5's 6.1" check: on a tester's 6.1" phone if Q5 finds one, else the substitution (owner's 6.3" phone + 852 × 393 layout tests) recorded under C5 |
| ITEM_DESIGN.md | §3.10 rename list; "M2 overrides" section: hand rules; slot drop weights (weapon 16 … ring 16) and the off-lean × 0.5 (§3.2); WeaponFeel table, with the feel column's degrees stated as **half-angles** (greatsword 75°, scythe 110°, §3.2); requiredLevel rule; Magic tier bias; range-family semantics; implicits derived; default status magnitudes for Grave Cleave (Bleed 3 s 20 %/s, Burn 3 s 15 %/s, Poison 3 s 10 %/s per stack, §3.6); the caps resourceCostReduction ≤ 0.8 and potionCharges ≤ 3 (§2.3); multiple cooldowns per power (`PowerSpec.cooldowns`); Legendary 2 random affixes / 0 sockets with The Listening Heart's 1 (Tin Locket, §3.4); Mythic 1 socket, tier-capped fixed affixes, area 16 gate; named items on tier-I bases with scaled gates; secret chest 2 rolls Magic floor; Martyr's Tears only on the hero's first Vigil kill (§5); salvaging a sealed item destroys its glyphs (§6); glyph slot classes and type weights Vael/Kindre × 1.5 (§7); essentials 2-socket rule; Verse 2 = blocking, Verse 3 excludes casters; §9: filter as implemented, journal denominator 136 and the deferred banners/Forge visuals, stash one grid at a time, tester-profile stash 1 tab |
| GAME_BALANCE.md | §1: the 24 new ids by family (pool: damageVsElites, the 5 status chances, statusDuration, xpGain, summonDamage, summonLife, spellDamage, trapDamage, guardPierce, resourceCostReduction, projectileSpeed; scalar: added*, thorns, potionCharges, knockbackTaken), defaults (knockbackTaken 1, all others 0) and clamps (chances 0–1, resourceCostReduction 0–0.8, potionCharges 0–3 integer, knockbackTaken ≥ 0); §2: added damage per type on attack hits, conversion after added damage and before type pools, damageVsElites in the attacker pools for elite/boss targets, guardPierce at the guard step, status chance rolls after a landed attack hit, thorns on the defender side, knockbackTaken on the impulse, the hit-hook order (outgoing conversion 100 → more 200 → crit 300; incoming reduce 100 → defer 200 before the guard step; lethal before lethal damage; commit after events); §6: the Vigil attack rows of §6.12 in the hits-to-die table; §7: XP values in code, Vigil 150, level growth +12/+2/+1, abilities from Lv 1 in M2, fixed Descent areas, the courtyard's area rule; §8.1 M2 source table (§4.1 here, with the Vigil's Rare × 2.5 and Descent-I Legendary × 3); §8.2 the M2 gates (Rare area ≥ 4, Legendary area ≥ 4 and ≥ 20 min of play, Ossuary only); §8.4 played-time anchors on any elite/chest/secret/Vigil roll, the Q2 fallback, pity waiting for an area-eligible roll, per-Descent first kill (Descent I Magic floor), and #7 read as the × 1.5 discovery weight; §8.5 the r2 Ossuary profile (§4.12); §8.6 a note with the r2 estimates and that the harness replaces them |
| docs/M1_COMBAT_SPEC.md | (the [A] source for the damage pipeline) "Core formulas" gains the M2 pipeline additions exactly as in GAME_BALANCE §2 above: added damage, conversion, damageVsElites, guardPierce, status chances with default magnitudes, thorns, knockbackTaken, the hit-hook order, the lethal hook and preview purity; revision-log row "M2 pipeline additions (lab unchanged: no lab entity has these stats or hooks; `lab-golden` proves it)" |
| ART_DIRECTION.md | §9: icons display at **40 pt** in M2 (art box, 120 px at DPR 3; the 128 px source is never upscaled) instead of 64 pt; rarity frames stay CSS; §11/§10: the ash-pit and ember-lane danger palette rule (never the warm tell hue) |
| MASTER_DESIGN.md | §6.1 note: unlock levels apply from M3; §5.1 Vigil described as built (Inc 3); §9: the M2 session shapes as built (2/5/15/20/30/60 min, §1.2) and the M2 death rules (§5.6: rise at the floor entry, killed spawns stay dead, nothing lost; the Vigil resumes at its phase start) |
| ARCHITECTURE.md | `src/meta` layer and import rules (incl. `heroSheet`, `ProfileView` in meta/types, ui → meta/types); the frozen cross-import allowlist; read-only sim accessors; injected icon provider (drawImage contract, no ui → render); session interface with `LaunchOpts` and transition tagging; feature flags; step hooks 6a/7a and the loot sweep; RNG streams, drop keys and `hashString64`; save layout, profile key layout, write order and frame spreading, Settings additive rule; `wallMask` and `staticSolid`; IndexedDB decision |
| TEST_PLAN.md | §2 M2 suites (§12.3), seed/wall-time policy, smoke passes, M2 device playtest protocol (M2_PLAN §1.5), the tester protocol (§9), the manual tooltip checklist (M2_PLAN §2.7) |
| ASSET_MANIFEST.json | New procedural assets per increment; icons status per Q1 |
| CHANGELOG.md | Per increment, including every §14 constant bump (`GEN_VERSION 2` in Inc 3) |

## 16. Revision log

| Rev | Date | Change |
|---|---|---|
| r1 | 2026-11-28 | First authoritative M2 spec. Synthesised from three judged plans: architecture-first base; loot-first grafts (fixed Descent areas, `EquipSlot`, loot/combat isolation test, pool gates, `hc.dev.` namespace, chamber model as default presentation and cut line); player-experience-first grafts (courtyard Inc 1, played-time anchors, bag control, screen-space label hits, combat label rules, gather-on-clear, haptic inside the tap, report v3 UX metrics, beat sheet, Vigil readability). Fixed every judge mustFix: stale HEAD and icon status (§0, §11.1, Q1); joystick-zone pickup (§4.10); device-evidence capture and the 2-minute guarantee (§1.3, §7.11, §9); first-session ability downgrade (§5.4); bake/swap baseline before the render decision (§6.1, §9); deploy flags and SW update note (§2.6); per-increment time budgets (M2_PLAN); one rename list with denylist and charset tests (§3.10); power cooldowns across world swaps (§3.8); Game.ts session extraction (§2.5); save-failure UX and the total-quota gate (§7.13, §8.6); seed and wall-time policy (§12.1); ROADMAP TF/pity change recorded (§15); the pacing contradiction resolved by an M2 activity profile and anchor rule before the floor recipe (§4.6, §4.12); M1 closure scheduled (M2_PLAN §1.6); the ITEM_DESIGN §9 filter (§4.11); invented rules written back (§15) |
| r2 | 2026-11-28 | Spec review (50 gaps; every one verified against code and docs, all real; the scythe gap's premise corrected, see §3.2). **Loot pacing (C2):** Rare and Legendary gates read area level, not item level (Rare ≥ 4; Legendary ≥ 4, ≥ 20 min of play, Ossuary only); the Vigil's Rare multiplier × 2.5 and Descent-I Legendary × 3; Descent I's first-kill bonus has a Magic floor; empty slots compare against a starter baseline; the interesting-Rare anchor is built to pass `isInterestingRare`; the Legendary anchor fires on the next Ossuary elite/chest/secret/Vigil roll; pity waits for an area-eligible roll; every C2 time is `playSec`, `HeroDoc.firsts` tagged by mode, a courtyard-first sensitivity profile; P10/P50/P90 recomputed for both C2 rows by an editor Monte Carlo (§4.12) and the knob order put P10/P90 movers first (§4.13); `LEGENDARY_ANCHOR_MODE` fallback and C8 reworded only after Q2 (asked on Inc 1 day 1). **5-minute floor:** P50 ≤ 5:00 / P90 ≤ 6:30 pinned by dungeon.sim; R = 12–13; 5–6 encounters (second elite on floors 2–3 at 50 %); flat combat budget 5; a fixed role-allocation order with expected frequencies; antechamber counts as a regular room, the Vigil and secret do not; activity profile and kills re-derived. **Sessions:** 15- and 30-min shapes (§1.2). **C7:** decisions are item or Forge choices only; navigation logged apart; the harness proxy counts mixed-delta or competing upgrades only (§9, §4.13). **C9:** remote tester protocol with an unprompted free-text question, `againWithin2Min`, a pass rule; Q5 asks for testers on Inc 1 day 1. **UI:** thumb-column layouts with exact ranges for inventory and stash at both reference sizes (44 pt pitch; doll strip read-only; stash shows one grid at a time); reveal haptic as a single `'loot'` tap from `onDown`; ASCII `...` labels; bag control typed `CircleControl` and avoided by camera, arrows and target frame. **Contracts:** W0 stubs for `ProfileService`, `RoomStart`/`startCourtyard`/`startDungeonRoom`, `InteractableView`, item stats/estimate/interesting, UiCallbacks for probe, storage, metrics, ButtonKind/PressKind `'bag' \| 'loot'`, `LootContext.debugForce`, and every referenced type (§2.9); session interface with `intent`, `afterFrame(now, intervalMs, fx)`, `LaunchOpts` and session-owned telemetry; icon provider returns a bitmap to drawImage; `clearEdges`, `enemiesAlive`, `staticSolid` consumers. **Determinism and saves:** 64-bit uids from `hashString64(key + ':' + rollIndex)`; drop keys without the attempt; `ledger.rolledKeys` and `LootSink.knownUid` against re-rolls after a failed run write; run/attempt only in the ledger; death keeps killed spawns dead; loot and XP via `w.events.on` plus a step-6a sweep; frame-spread safe-point writes; reports written only off-play; tester profile key layout and a quota gate over every profile (≈ 1.79 M worst case); `ENCOUNTER_VERSION` apart from `contentHash`. **Render/perf:** Inc 1 chamber bake probe under a 32 MB cap, sparse-floor probe in Inc 2; tagged transition frames with a one-step stepper reset and a CSS fade; chamber RT budget 48 MB with LRU 2 → 1; icon warming sliced on menu/fade frames; audio stubs baked after `URGENT`. **Content:** absolute Vigil attack table with % of on-curve life and boss-data bounds; Vigil defeat presentation; ash-pit hazards (§6.13); glyph weights; floor names and whispers; floor map contents; The Listening Heart's socket; Mythic presented as out of reach (+ "Try a reveal" Mythic); journal denominator 136 with deferred banners/Forge visuals; tooltip example recomputed and marked illustrative; urn breaks on clear; fixed-amount ground-cap Ash; `phaseCarry`; roomMap bounds. **Docs:** §15 gains M1_COMBAT_SPEC and ART_DIRECTION rows and every omitted decision; `content-docparity` (Inc 2) covers GAME_BALANCE §8.1–8.3 and ITEM_DESIGN §5–§7 |
| r2.1 | 2026-11-28 | W0 verification fixes (contracts only; no gameplay change): render → `content/**` allowed (icon manifest, painter data) and `BakeProbeResult` declared in `app/contracts.ts` (§2.1, §2.4); meta → `sim/loot/ledger.ts` and ui / persist → `meta/types.ts` constants allowed (§2.1); FxEvent `loot.uid`, FxEvent `currency`, `GroundCurrency` and `LootView.currency` (§2.3, §4.2); `InventoryActions.markSeen` (§2.4); the bag visibility channel `Renderer.setBagShown` / `Hud.setBagShown` (§2.4); keyboard pickup is `G` (§4.10); `courtyard` `preview` at the contract tag and side-file features off in the single-file build, whose `public/` copy is now recorded (§2.6, §11.1) |
| r2.2 | 2026-11-28 | Inc 1 integration write-backs: opening-urn ▲ rebuild (§1.3); `LoadoutSummary.slotsCommon` and the optional ProfileService members incl. `firsts` (§2.9); `courtyard` on (§2.6); weaponless HeroSpec fallback (§3.5); open Grave Ash rate question (§4.12); template legend bones `u` / candles `v` (§6.3); courtyard spawn distance, defeat signal and measured bot clear rates (§6.11); inventory chip "Jewels", 10 pt ring sub-labels, definitions "i" deferred (§7.4); hero worst case 60 K, total ≈ 1.87 M (§8.1, §8.6); `HeroDoc.unbanked`, `AccountDoc.banked`, account-first new hero (§8.2, §8.4); Inc 1 probe extrapolation on a synthetic 13-room layout (§9) |
| r2.3 | 2026-11-29 | Inc 1 fix pass (QA + critic): item uid salted with the ledger seed (§2.7, §3.x step 11); gather hold 1 s for fresh drops, filter-hidden items leave the gather queue, bag-full refusals counted once per item (§4.10); the courtyard breath (+1 flask, +25 % life per clear) with 24-seed bot rates, "Open the reliquary" sub line (§6.11); tooltip order, potency note, no reach in Inc 1, grey small deltas, "vs starter gear" (§7.5); `item.preserved` for newer-build values, unknown-base weapon = no weapon, two-instance write refusal (§8.3); taps bag→equip include the bag press (§9) |
| r2.4 | 2026-11-29 | Inc 1 fix round 2 (second adversarial QA, 10 confirmed minor findings): a held fresh drop stays `ground` (labelled, tappable) through `GATHER_HOLD_SEC`, filter-hidden items leave the gather queue, the ground cap skips queued Commons, run-end currency piles emit pickup FX (§4.8, §4.10); the breath heal goes through `heal()` (§6.11); dungeon target frame reserve and room label spacing (§7.3); affixes right after the rarity line, one-row compare line (§7.5); label fade uses the control's touch hit radius (§7.6); encounters cleared on death between encounters (§7.11); the missing-hero-doc two-instance case (§8.3); malformed debug escapes (§8.7) |
| r2.5 | 2026-11-29 | Owner iPhone report 1 (build 2066288): results card fit rules, labels one line, best find up to two lines (§7.11); doll squares are buttons that select worn items, empty squares filter to their chip (§7.1, §7.4); doll taps in the metrics (§9) |
| r2.6 | 2026-11-30 | Inc 2 W0 delta rulings (docs/M2_INC2_HANDOFF.md R1–R23): layout positions are floor-frame, door id = edge id, interactables keyed by (kind, id, roomId) — a floor world lists each door once per side, and the `interact` FX / `interacted` event gain an optional `roomId` —, spawns are plan spawn indices (§6.5, §2.9); `RoomStart` final (+ run, arrival, presentation, clearedRooms, urnPending, roomKills) and RunDoc v1 final (+ rooms.killed, rooms.visits, current.arrival / visit, floorStats; ExpeditionStats + encountersCleared, floorsCleared, secretsFound, chestsOpened, tears, floorSec) (§2.9, §8.2); `ENCOUNTER_VERSION` single source in content (§14); a re-plan drops the kills of uncleared rooms (§6.6); `strikeResolved` per resolution step, Earthsplitter per segment (§2.3, §6.9); `resourceCostReduction` on activation costs only in Inc 2 (§3.6); Enhance writes hero then account from the banked wallet (§8.4); docparity's Inc 2 scope (§12.2); SFX `trapdoor_hollow` and `room_bell`; unlit dimming by the renderer from the room tag (§6.10); courtyard start abandons a saved expedition (§8.2); the kill switch never discards a RunDoc at load (§2.6). W0 review fixes: an off-hand under a worn two-hander is never ▲ and the bag preselection puts items Equip accepts first (§7.4); a room left uncleared keeps its kills, a floor-view checkpoint replaces the ground and follows the hero (`RoomProgress.arrival` / `fromDoor` / `presentation`), and the stale-RunDoc bullet no longer says "checked on every load" (§8.2); `src/sim/loot/snapshots.ts` joins meta's allowed imports (§2.1); the authored fallback floors meet the §6.7 budgets and escorts (§6.5 step 10) |
| r2.7 | 2026-12-01 | Inc 2 integration, QA fix round and final check: the seal starts once bodies clear the doors and the door tiles turn solid at its start; `roomEntered` only at an uncleared encounter room's activation; first-visit clears (R12) never count the reliquary (§6.8); the trapdoor re-arm hysteresis after the ladder (§6.9); the floor-view sorted layer by camera view, 300 = the phone budget (§6.10); expedition results from `ExpeditionStats`, one best-find rule for an expedition (§7.11); `hc.run` budget 32 K (`RUN_DOC_MAX_CHARS`) and the optional `HeroDoc.lastExpedition` (§8.2, §8.x storage table); `encountersCleared` counts sealed encounters only, so the opening urn (§1.3) waits for the first sealed clear |
| r2.8 | 2026-12-01 | Inc 3 W0 delta (docs/M2_INC3_HANDOFF.md R1–R18) and the owner ruling of 2026-12-01: GEN_VERSION stays 1 until B lands the 5 × 5 floor 3, and its bump shifts every saved floor, not only floor 3 (§6.1); named drops gated per world (`LootContext.pool`, `worldLootPool`; ACTIVE_POOL 'inc3' at integration); `RoomStart.vigil` from the `vigil` flag (unset = the sealed gate); floor 3's antechamber = exit (regular), the arena role 'boss' (not regular) with `RoomInstance.vigil` sockets; the arena's open gate ends a Vigil expedition (runEnd 'victory') and a floor-3 run end with Rare+ left asks "Leave it?" (owner ruling item 5); a death in the arena retries there at the phase start (`recordBossDeath`); `recordVigilKill` books the kill (floor 3 cleared, next Descent unlocked); ember lanes, rifts and motes are `sim/fields.ts` fields; the PowerClock carry seam; SfxIds `boss_choir`, `ember_lane`; FxEvent 'power'; the trapdoor re-arms only after leaving the room (§6.9, owner ruling item 6); Q2 / Q3 defaults (§13) |
