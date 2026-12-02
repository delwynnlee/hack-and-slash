# Milestone 2 — Increment Plan

**Original plan, 2026-11-28.** Revisions are recorded in §10. Companion to `docs/M2_SPEC.md` (the *what*; cited as SPEC §n). This file is the
*order*, the *owners* and the *checks*. ROADMAP criteria are cited C1–C9 (ROADMAP.md M2).

## 0. Summary

**Progress on 2026-12-02.** Increments 1–3 shipped to GitHub Pages. **Forge and Vault** is next, followed by
**One More Run** for balance and verification. The dates, tester windows and device protocols below are the original
plan. The owner waived further human and physical-device sessions and removed the calendar deadlines on 2026-12-01.
The current criterion results and remaining checks are in the [status record](../STATUS.md#m2-acceptance-criteria).

| Inc | Name | Original target | Original budget | Planned delivery | ROADMAP criteria advanced |
|---|---|---|---|---|---|
| 1 | **Courtyard Spoils** | **2026-12-02** | 4 days (11-29 → 12-02) | Loot in the M1 courtyard: Common/Magic from the first run, Rares once the courtyard ripens (hero Lv 5, SPEC §6.11), 25 base families and 51 affix families, ground beams and labels, walk-over and gather, the loot filter, the bag control, inventory with 2-tap equip and compare, XP to Lv 20, hero saves, report v3, the chamber bake probe | C4 (C/M/R), C5, C6 (hero + M1 data), C2 (cascade χ²) |
| 2 | **The Ossuary** | 2026-12-09 | 7 days (12-03 → 12-09) | Descents I–V × 3 generated 5-minute floors (12–13 chambers, 5–6 encounters + 1 secret each; floor 3 ends at the sealed Vigil gate), chamber transitions, stairs, Chapel, resume in ≤ 2 s, all 46 families and 62 affix families with new hit stats, WeaponFeel, Forge Salvage + Enhance, harness v1, the sparse-floor probe | C1, C6, C7 (first evidence), C4 (all randoms), C2 (rates) |
| 3 | **The Ashen Vigil** | 2026-12-16 | 7 days (12-10 → 12-16) | The boss (2 phases), 14 Legendaries + 1 Mythic with veil and reveal, pity and played-time anchors, Tears, harness v2; the floor view becomes default only if its device gate passed | C2, C3 (15 powers), C8, C4 (named) |
| 4 | **Forge and Vault** | 2026-12-22 | 6 days (12-17 → 12-22) | Glyphs depth I, sockets, Verses 1/2/3/10 and Seal, tablets, stash 6 × 48 with search, journal v1, essentials, ash-pit hazards (cut-first), export/import, playtest profiles with the tester protocol | C3 (Verses), C4 (complete), C5 (stash), C6 (stash, export, fixture chain), C9 (tooling) |
| 5 | **One More Run** | 2027-01-08 sign-off (conditional on the tester round, §6.4) | 5 dev days + tester window (12-23 → 01-08, set from Q5) | No new systems: calibration from device data, tuning, 30-min dungeon soak, ≥ 5 testers, docs | C7, C9, C5 (6.1"), C2 re-confirmed, every quality gate |

Every increment merges to `main`, deploys to GitHub Pages and leaves the Laboratory playable and unchanged
(lab golden hashes, all M1 smoke passes, `.hc-title__enter` / `.hc-tier[data-tier]`).

---

## 1. Rules for every increment

### 1.1 Definition of shippable

1. `npm run typecheck`, `npx vitest run` **three consecutive green runs**, `npm run build`, `npm run build:single`.
2. `npm run sim` at the increment's end: M1 TTK 54/54 within ±10 % still holds; the M2 sims of that increment report.
3. `npm run smoke`: every M1 pass plus the M2 passes of that increment (SPEC §12.5).
4. `tests/lab-golden.test.ts` unchanged; `tests/arch-boundaries.test.ts` green; `tests/persist-quota.test.ts` ≤ 2.0 M chars.
5. Every earlier save fixture (`tests/fixtures/saves/m1/`, `inc<N>/`) loads; the integration commits `inc<N>/` fixtures.
6. STATUS.md honest (implemented / auto-tested / simulated / headless browser / iPhone / planned); placeholders labelled.
7. Unfinished modes are behind their feature flag (SPEC §2.6); nothing half-built is reachable from the title.

### 1.2 Streams

| Stream | Scope |
|---|---|
| **L — Lead / W0** | Contracts, shared files, docs, merges, cut calls, owner communication |
| **A — Items & loot** | Item data, rolling, stats, tooltips model, loot pipeline, powers, harness. Splits into A-lead, A1, A2, A3 in Inc 3 |
| **B — Dungeon & enemies** | Templates, generator, room director, encounters, area scaling, boss |
| **C — Hero, meta, persistence** | Hero build, XP, pure profile ops, stores, migrations, reconcile, ProfileService |
| **D — Render** | LootLayer, interactables, Ossuary art, icons, bake probe, floor view |
| **E — UI** | Screens, HUD, tooltip/compare formatters, results prompt |
| **F — Shell, input, audio, telemetry, smoke** | Sessions, transitions, bag control, hit path, SFX, report v3, smoke, CI smoke job |

### 1.3 Contract-first protocol

- Day 1 of every increment is the **W0 delta** (lead, serial): the contract changes for that increment compile
  with no-op stubs (every type and signature a day-2 stream codes against, SPEC §2.9), fixtures exist, and the delta
  is tagged `m2-inc<N>-contracts`. Every stream branches from that tag. Inc 1 splits it: **W0a** (day 1, serial,
  blocking) and **W0b** (days 2–3, the lead in parallel with the streams, blocking nothing; §2.4).
- After W0 a contract module is handed to one owner (tables below). Any later change to `src/sim/types.ts`,
  `src/app/contracts.ts`, `src/sim/step.ts`, `src/input/types.ts`, `src/ui/types.ts` or `src/ui/screens/Screen.ts`
  is a written request to the lead, batched and applied by the lead (additive only).
- Hot single-owner files: `Game.ts` (F, after W0's session extraction), `UiManager.ts` (E), `Renderer.ts` (D),
  `damage.ts` / `combat.ts` / `stats.ts` (A), `enemies/ai.ts` (B), `enemies/factory.ts` (B), `save.ts` (C).
- **One source per rule:** equip rules live only in A's `src/sim/items/equip.ts`; C's `meta/inventory` ops call it
  (2H eviction, rings, level requirement, weapon never empty) and never re-implement a rule.
- Fixtures unblock parallel work on day 2: `tests/fixtures/items/sample.ts` (12 hand-written items: every rarity, a
  ring, a two-hander, a veiled Legendary) [A], `tests/fixtures/profileView.ts` [C], `tests/fixtures/dungeonHud.ts`
  and `tests/fixtures/layouts/*.json` [B].
- New hero code is imported from `src/sim/hero/<module>`, never through the `src/sim/player.ts` barrel
  (`tests/arena.test.ts` mocks it).

### 1.4 Integration and verification (lead, last day of each increment)

1. Merge in the order **W0 tag → A → B → C → D → E → F**. After each merge: `npm run typecheck && npx vitest run && npm run build`.
2. Full gate: `npm run typecheck` → `npx vitest run` ×3 → `npm run build` → `npm run build:single` → `npm run sim`
   (compare `docs/SIM_REPORT.md` with the previous one; read `docs/LOOT_REPORT.md` from Inc 2) → `npm run smoke`.
3. Commit the `tests/fixtures/saves/inc<N>/` fixtures and refresh `tests/fixtures/content-ids.json` (additions only).
4. Update STATUS.md, CHANGELOG.md, ASSET_MANIFEST.json, TEST_PLAN.md (F's part), GAME_BALANCE/ITEM_DESIGN changes.
5. Push `main` → CI (`npm test` blocks the deploy; the smoke job runs) → confirm the Pages build id → message the
   owner with the build id and the playtest steps (§1.5).

### 1.5 Owner playtest protocol (fits 1–2 minute sessions)

- **Updating:** "When I say the build is live: open the app, wait for the title screen, close it from the app
  switcher, open it again. The build id at the bottom of the title must read `<hash>`." (The service worker applies
  an update at the next launch.)
- **Playing:** any session length; 2 minutes is useful. The game records everything (report v3) automatically.
- **After each run:** the results screen asks three optional taps — best find, excitement 1–5, Again / Rest.
- **Once per day played:** Pause or results → "Copy playtest report" → paste it into the chat. The lead condenses it
  into PLAYTEST_LOG.md.
- Each increment adds at most three one-off checks (listed per increment), each under a minute.
- Feel questions are never required; the measured fields and the three taps are the evidence.

### 1.6 M1 closure track (rides along; ROADMAP M1 quality gate 3, criteria 8–10)

The owner waived this proposed device schedule on 2026-12-01. M1 closed on the automated gates with the
132/132 hosted smoke pass for release `2c0ff5a`. [M1 status](../STATUS.md#m1-acceptance-criteria)

| Owner session | Optional M1 task (≤ 5 min of attention) |
|---|---|
| Inc 1 | One Laboratory Risen run and one Ascendant run (any length); start a 30-min Medium soak while the phone charges (Settings → Device tests) |
| Inc 2 | One Risen and one Ascendant run; a 5-min High soak; offline launch once (Airplane Mode, open the app) |
| Inc 3 | One Hollow, Risen and Ascendant run each (completes 3 per tier with earlier sessions) |
| Inc 4 | Repeat any missing item; the lead marks M1 Done when TEST_PLAN §3.2 is complete |

### 1.7 Time budgets and cut policy

- Each increment has a fixed phone date (table §0). At the start of its integration day, any stream not green
  delivers its **cut list in order** (per increment below): cut items stay behind their flag or are reverted
  from the merge; the increment ships on its date. A slip of more than one day is not allowed: the lead cuts.
- Never cut: lab unchanged, save safety and migrations, the 2-tap equip, report v3 evidence, feature flags, CI tests.
- A cut that moves a ROADMAP criterion is recorded in STATUS.md with the increment that now carries it.

### 1.8 Deploy and rollback

- `pages.yml`: `npm ci → typecheck → npm test → build` (W0, Inc 1). A smoke job runs on each push (non-blocking in
  Inc 1, required from Inc 2 if its Inc 1 flake rate was < 1 in 20).
- A bad increment is hidden with a one-line flag commit (`FEATURES.<id> = 'preview'`), never a revert; its saves are
  kept. Preview features reach the phone through Settings → Device tests → Preview features.
- Every build is forward- and backward-safe for saves: Settings stay at version 1; new stores are new keys;
  `hc.records` and `hc.reports` keep their format.

### 1.9 Merge protocol

One branch per stream per increment, rebased on the W0 tag. Each PR lists its contract requests, its tests, its
STATUS lines and its cut-list state. No stream edits another stream's files; a needed change is a request to the
owner. A file not listed in an ownership table belongs to the lead until assigned.

---

## 2. Increment 1 — "Courtyard Spoils" (phone 2026-12-02)

### 2.1 Goal

Answer on the phone, within days: are drops readable and exciting, and are equip and compare one-handed and
≤ 2 taps? Lay the item, hero, save, session and telemetry foundations every later increment uses unchanged.
Capture the device bake/swap baseline that decides the dungeon render architecture.

### 2.2 Content

- **Title:** new card **Courtyard Spoils** (`.hc-title__spoils`, flag `courtyard`: `preview` at the W0 tag, set `on`
  by the lead in the integration commit after the spoils smoke pass, SPEC §2.6) with a hero chip; the lab card unchanged.
- **Mode:** SPEC §6.11 (area `clamp(heroLevel − 1, 2, 4)`, 6 encounters, opening urn after encounter 1, reliquary
  chest after 6, Again in 1 tap).
- **Loot:** Common / Magic / Rare (`ACTIVE_POOL 'inc1'`). Bases: 25 families using existing stats — weapons 1, 3, 4,
  5, 6; helms 25–28; chests 29–32; gloves 34–36; boots 38, 39; belts 40–42; amulets 43, 44; rings 45, 46. Affixes: 51
  families — 1–3, 10–20, 22–31, 39–44, 46–58, 60–63, 65, 67, 68, 69 (43/48 need shields, so they cannot appear yet).
  Rares need area 4 (SPEC §4.3), so natural Rares start when the courtyard ripens at hero Lv 5 (≈ 15–20 min of play
  [est]); the owner message says so, and the smoke pass forces one. TF live; pity counts; anchors drawn and stored
  (they resolve only in the Ossuary). Grave Ash and Oath Embers. **The loot filter** (SPEC §4.11) ships here with its
  two Settings steppers.
- **All 46 base and 62 affix families are authored as data in Inc 1** (pool-gated); `content-docparity` checks them
  from Inc 2 (SPEC §12.2).
- **Hero:** created on first entry; Lv 1–20 XP curve; +12/+2/+1 growth; all four abilities; starter Rusted Greatsword.
- **Inventory:** SPEC §7.4 (thumb-column layout: bag 40 at a 44 pt pitch, tappable doll strip (r2.5), Worn chip, compare,
  markers, Equip / Salvage / Junk / ★ / Junk all, Sort); wallet line "Ash and Embers are spent at the Forge in a
  later build".
- **Saves:** `hc.account`, `hc.hero.<id>`; save-failure UX; reports cap (150 K per slot); frame-spread safe-point
  writes. No run checkpoint yet (a killed courtyard run restarts; everything picked up at the last clear is kept).
- **Report v3** with loot, inventory, C7 decision and navigation logs, saves (incl. `storage.estimate()`), render
  (transition bucket), audio bake, prompt sections; the **chamber bake probe** in Device tests (SPEC §9: synthetic
  28 × 28 chamber, single-chunk timings, extrapolation, 32 MB cap).
- **Icons:** `ProceduralIcons` (drawImage contract, sliced warming); `ManifestIcons` behind flag `manifestIcons`
  (`on`: owner Q1 = yes, 2026-11-28; never in the single-file build, SPEC §11.1).

### 2.3 Systems by stream

| Stream | Inc 1 work |
|---|---|
| L (W0a, W0b) | **W0a (day 1):** SPEC §2.3–2.9 contracts with compiling stubs; session extraction; feature flags; lab rename + XP data with the two broken tests; golden capture; `arch-boundaries` with the frozen allowlist; `content-ids`; M1 save fixtures; the CI test step; Q1, Q2, Q4 and Q5 to the owner. **W0b (days 2–3, parallel):** doc write-backs (SPEC §15); STATUS reconciliation; `content-names` with the denylist; the CI smoke job with pinned Playwright |
| A | All base and affix data (46 + 62, pool-gated), names per SPEC §3.10, `rollItem`, cascade with the area and played-time gates, TF, eligibility, `itemStatLines`, `itemModifiers`, `describe`, equip rules (`equip.ts`, the single source), ledger (`rolledKeys`, `anchorFired`), pity counter, anchor draws, `rollDrops`, loot runtime (registry and step-6a sweep, `killed` via `w.events.on`, ground, scatter, landing, pickup, gather, magnet, **filter**, `pickupId`, `debugForce`, `knownUid` suppression), sample fixtures, harness skeleton |
| B | `spawn.ts` extraction; **`enemies/factory.ts`** (`EnemySpawnOptions.areaLevel` and `rank`, applied inside `createEnemy`); room director v0 (encounter sequence, packs, waves, clear, opening urn on clear, chest interactable, `dungeon` HUD state, `enemiesAlive` / `enemiesRemainingInWave`, `checkpointSeq`); `startCourtyard` and the `courtyardRoom` adapter (area by hero level); courtyard encounter table; `applyAreaLevel`; source registration; template parser + lint skeleton (used from Inc 2); `tests/balance/{bots,runner}.ts` additions for room navigation |
| C | `src/sim/hero/**` (create, derive, loadout, xp, growth), hero parity; **`src/sim/items/{estimate,interesting}.ts`** (Strike/Toughness, `heroSheet`, `isInterestingRare` with the starter baseline); `src/meta/**` (profile, inventory ops calling A's `equip.ts`, wallet, reconcile, `ProfileView`); stores `hc.account`, `hc.hero.<id>`; SaveStore write-path cache; quota guard; reports cap; `src/app/profile/**` (ProfileService, LootSink with `knownUid`, save points with frame spreading, saveHealth); dev namespace |
| D | LootLayer (beams, glints, pips, labels with encounter rules, ASCII `...` truncation, ≤ 12 + "+N", fade near controls), `Renderer.hitLoot`, urn and chest views, level-up and gather FX, `ProceduralIcons` + `ManifestIcons` (bitmap + `onReady` contract, sliced warming), the camera's bag keepout, bake stats + the Inc 1 chamber probe |
| E | InventoryScreen + `ui/items/{tooltip,compare,grid,layout}.ts` (thumb-column layout); HUD RoomLabel, XpBar, LootToasts, LevelBanner; off-screen arrows and target frame clear of the bag; title card + hero chip; courtyard results with the 3-tap prompt; Loot settings tab (with the filter); **Device tests UI** in `ui/settings/DeviceTestsPanel.ts` (probe, preview features, storage) |
| F | `CourtyardSession`; bag control (`ControlLayout.bag: CircleControl`, `CONTROL_IDS`, `CONTROL_KIND`, `owners`, TouchLayer), `hitLoot` in `onDown` + tap-through + `G`/gamepad/`I` (`E` stays Reaping Gale, SPEC §4.10); `ButtonKind`/`PressKind` `'bag'` and `'loot'`; `clearEdges` pickup fields; inventory pause flow; SFX recipes (loot, urn, chest, equip, level, salvage) baked after `URGENT`; combat intensity dungeon branch; telemetry v3 + probe wiring; the `UiCallbacks` behind Device tests (probe, preview features, storage usage, delete old reports, UI metrics); `index.html` and `src/style.css` (layer roots, the `.hc-fade` overlay); smoke "spoils" pass; TEST_PLAN |

### 2.4 W0 — contract-first shared files (W0a day 1, 2026-11-29; W0b days 2–3)

**W0a** is everything a day-2 stream compiles against; it is serial and tagged `m2-inc1-contracts` at the end of
day 1. Every stub compiles and is a no-op (or returns an empty/default value), so streams code against real
signatures from day 2. [r2: *r1 put the docs, the CI smoke job and the denylist on day 1 too, and left several
signatures that day-2 streams needed (ProfileService, RoomStart, interactables, item stats) unstubbed.*]

| W0a file (day 1) | Change | Owner after W0 |
|---|---|---|
| `src/sim/types.ts` | SPEC §2.3 except the Inc 3 delta | L |
| `src/sim/stats.ts` | POOL_STATS / clamp rules for the 24 new ids | A |
| `src/core/rng.ts` | `hash32`, `hashString64` (SPEC §2.3) | L |
| `src/sim/step.ts` | hooks 6a / 7a (no-ops) | L |
| `src/sim/procs.ts` | PARTICIPANT entries for new events | A (from Inc 2) |
| `src/app/contracts.ts` | Settings keys, `ControlsView.bag`, `ItemIconProvider` (bitmap + `onReady` contract) | L |
| `src/input/types.ts` | `ControlId 'bag'`, `ButtonKind += 'bag' \| 'loot'` | L |
| `src/input/math/layout.ts`, `src/input/touch/TouchController.ts`, `src/audio/Haptics.ts` | `ControlLayout.bag: CircleControl` (computed, hidden in the lab), `CONTROL_IDS`, `controlCircle`, `CONTROL_KIND.bag`, `owners.bag`, `TouchHost.hitLoot?` (unused stub), `PressKind += 'bag' \| 'loot'` (single tap) | F |
| `src/ui/screens/Screen.ts`, `src/ui/types.ts` | ScreenId, UiCallbacks (all M2 callbacks incl. `onBakeProbe`, `getStorageUsage`, `deleteOldReports`, `onUiMetric`, stubbed), `UiMetric`, `StorageUsage`, `BakeProbeResult`, InventoryActions, RunSummary fields, `SpoilsSummary`, PromptAnswer | L |
| `src/ui/hud/announceQueue.ts` | HOLD_SEC entries | E |
| `src/persist/settingsSchema.ts`, `src/ui/settings/fields.ts` | rules and fields for the new keys | C / E |
| `src/audio/synth/catalog.ts` | ≈ 10 ms stub recipes for all new `SfxId`s, baked after `URGENT` | F |
| `src/sim/items/types.ts`; `src/sim/items/stats.ts` (`itemStatLines`, `itemModifiers` returning empty); `src/sim/items/estimate.ts` (`estimate`, `heroSheet` returning base-sheet numbers); `src/sim/items/interesting.ts` (`isInterestingRare` → false) | SPEC §3.1, §2.9 | A (types, stats) / C (estimate, interesting) |
| `src/sim/loot/types.ts` (+ `loot/runtime.ts` no-op stub) | SPEC §4.2 incl. `LootRollCtx`, `LootContext.debugForce`, `LootSink.knownUid`, `LoadoutSummary` | A |
| `src/sim/dungeon/types.ts` (+ `dungeon/director.ts` no-op `updateDungeon`, `startCourtyard`, `startDungeonRoom`, `courtyardRoom`, `interactables(w)` returning `[]`) | SPEC §6.5 types, §2.9 `RoomStart`, `CourtyardStart`, `SpawnSocket`, `EncounterPlan`, `InteractableView`, `DungeonExit` | B |
| `src/sim/enemies/factory.ts` | `EnemySpawnOptions += { areaLevel?, rank? }` (ignored by the stub; lab unchanged) | B |
| `src/sim/hero/types.ts` (+ `hero/create.ts` stub calling `createPlayer`) | SPEC §5.1, `weaponFeelOf` signature | C |
| `src/meta/types.ts` | SPEC §8.2 (HeroDoc, AccountDoc, RunDoc, StashDoc), `ProfileView`, `ExpeditionStats` | C |
| `src/app/profile/types.ts` (+ an in-memory `ProfileService` stub returning a starter-kit hero) | SPEC §2.9 `ProfileService`, `SaveHealth`, `SavePointReason` | C |
| `src/app/session/types.ts`, `session/LabSession.ts`, `session/SoakSession.ts`, `src/app/Game.ts` | session interface (SPEC §2.5: `intent`, `afterFrame(now, intervalMs, fx)`, `LaunchOpts`, `beginTelemetry`, `TelemetryMeta`); lab and soak moved out of Game.ts, **no behaviour change, proven by the existing smoke soak pass and every M1 smoke pass**; `clearEdges` gains the pickup fields | F (Game.ts, Lab/Soak sessions) |
| `src/app/features.ts` | `FEATURES`, `hc.preview` opt-in, `FeatureView` | F |
| `src/sim/arena/waves.ts`, `src/sim/arena/director.ts` (victory text), `src/ui/screens/ResultsScreen.ts` (text) | "The Last Watch" / "Watch Captain" | B / B / E |
| `src/content/enemies.ts`, `src/sim/enemies/elites.ts` | XP 3/6/7/7/10, `ELITE_XP_MULT` 4 | B |
| **`tests/enemies.test.ts`** (line 149: `ELITE_XP_MULT` × 3 → × 4), **`tests/arena.test.ts`** (lines 393–402: "The Ashen Vigil" / "Vigil Captain" → "The Last Watch" / "Watch Captain") | updated in the same commit as the rename and XP change | B |
| `tests/lab-golden.test.ts` | captured **after** the rename and XP change | L |
| `tests/arch-boundaries.test.ts` (+ `tests/fixtures/arch-allowlist.json`, the frozen existing cross-layer imports), `tests/content-ids.test.ts` (+ `tests/fixtures/content-ids.json`) | SPEC §2.1, §8.3 | L |
| `tests/fixtures/saves/m1/**` | real M1 settings/records/reports slot strings | L (read-only after) |
| `tests/helpers/**` | additive helpers (`makeDungeonWorld`, fake LootSink, fake storage with fault injection, a 3-step frame driver for `app-loop-edges`) | L |
| `tests/fixtures/items/sample.ts`, `tests/fixtures/profileView.ts`, `tests/fixtures/dungeonHud.ts` | the day-2 fixtures of §1.3, hand-written by the lead (12 items: every M2 rarity, rings, two-handers, a veiled Legendary; a ProfileView from them; courtyard HUD states) | A / C / B |
| `tests/w0-contracts.test.ts` (lead checks only) + one W0 stub file per stream under its own globs (`item-w0-stubs`, `loot-w0-stubs`, `dungeon-w0-stubs`, `hero-w0-stubs`, `persist-w0-settings`, `ui-w0-callbacks`, `app-w0-features`, `input-w0-bag`, `audio-w0-stubs`; in Inc 1 F renamed `app-w0-features` → `app-features` and folded `input-w0-bag` into `input-bag-layout`) | each stub's documented default; a stream that replaces a stub edits only its own file | L / per stream |
| `.github/workflows/pages.yml`, `package.json`, `vite.config.ts`, `vitest.sim.config.ts` | CI test step; sim config includes new sims | L |
| Owner message | Q1, Q2, Q4, Q5 (SPEC §13) in one message | L |
| `public/icons/items/base/**` | only if Q1 = yes (any day before integration): the 46 PNGs moved from `art/` | L |

| W0b file (days 2–3, the lead in parallel; blocks no stream) | Change | Owner after |
|---|---|---|
| Docs | SPEC §15 write-backs (STATUS, ROADMAP except C8, ITEM_DESIGN, GAME_BALANCE, M1_COMBAT_SPEC, ART_DIRECTION, MASTER_DESIGN, ARCHITECTURE); STATUS reconciliation (budget approved, $0.669 spent, icons generated-not-integrated) | L |
| `tests/content-names.test.ts` | charset + denylist + uniqueness (SPEC §3.10); A's content lands against it from day 3 | L |
| `.github/workflows/pages.yml` | the separate smoke job with pinned Playwright (`continue-on-error` in Inc 1) | L |
| `tests/content-docparity.test.ts` | file reserved (skipped); A fills it in Inc 2 (SPEC §12.2) | A |

### 2.5 Workstream file ownership (exclusive writes; Inc 1)

| Stream | Owns |
|---|---|
| L | the W0 rows marked L above; all `*.md` except `TEST_PLAN.md`; `ASSET_MANIFEST.json`; `.github/**`; `package.json`; `vite.config.ts`; `vitest.sim.config.ts`; `tests/helpers/**`; `tests/w0-contracts.test.ts`; `tests/m1-save-fixtures.test.ts`; `tests/arch-boundaries.test.ts`; `tests/fixtures/arch-allowlist.json`; `tests/lab-golden.test.ts`; `tests/content-ids.test.ts`; `tests/content-names.test.ts`; `tests/fixtures/content-ids.json`; `tests/fixtures/saves/m1/**`; `public/icons/**` |
| A | `src/sim/items/**` except `estimate.ts` and `interesting.ts`, `src/sim/loot/**`, `src/sim/stats.ts`, `src/content/items/**` except `iconManifest.ts`, `src/content/loot/**`, `tests/items-*.test.ts`, `tests/item-*.test.ts`, `tests/loot-*.test.ts`, `tests/content-docparity.test.ts`, `tests/fixtures/items/**`, `tests/balance/loot*.ts`. **Inc 1: no edits to `damage.ts`, `combat.ts`, `status.ts`, `abilities/**`, `player/**`** |
| B | `src/sim/dungeon/**`, `src/sim/spawn.ts`, `src/sim/arena/**` (helper move and W0 text only), `src/content/dungeons/**`, `src/content/enemies.ts`, `src/sim/enemies/elites.ts`, **`src/sim/enemies/factory.ts`** (area scaling and `rank` inside `createEnemy`; lab behaviour unchanged), `tests/dungeon-*.test.ts`, `tests/enemies-area.test.ts`, **`tests/enemies.test.ts`**, `tests/fixtures/layouts/**`, `tests/fixtures/dungeonHud.ts`, `tests/arena.test.ts` (mock changes coordinated with C), **`tests/balance/bots.ts`, `tests/balance/runner.ts`** (room navigation; C's `curve.sim` and A's `loot.sim` use them through requests to B) |
| C | `src/sim/hero/**`, **`src/sim/items/estimate.ts`, `src/sim/items/interesting.ts`**, `src/content/classes/**`, `src/meta/**`, `src/persist/**` (including `settingsSchema.ts` after W0's rules land), `src/app/profile/**`, `tests/estimate.test.ts`, `tests/interesting.test.ts`, `tests/hero-*.test.ts`, `tests/xp-*.test.ts`, `tests/meta-*.test.ts`, `tests/persist-*.test.ts`, `tests/save.test.ts`, `tests/settings.test.ts`, `tests/reconcile.test.ts`, `tests/fixtures/profileView.ts`, `tests/fixtures/saves/inc*/**`, `tests/balance/curve.sim.ts`. **Inc 1: `src/sim/player/**` untouched** (the hero wraps `createPlayer`) |
| D | `src/render/**`, `src/content/items/iconManifest.ts`, `render-preview.html`, `tests/render-*.test.ts` |
| E | `src/ui/**` except `src/ui/screens/Screen.ts` and `src/ui/types.ts` (including **`src/ui/settings/DeviceTestsPanel.ts`**: E builds the Device tests UI; F supplies only the `UiCallbacks` behind it); `ui-preview.html`; `tests/ui-*.test.ts` |
| F | `src/app/**` except `contracts.ts`, `session/types.ts` and `profile/**`; `src/main.ts`; **`index.html`, `src/style.css`** (layer roots, the `.hc-fade` overlay; E asks F for token changes); `src/input/**` except `types.ts`; `src/audio/**`; `scripts/**`; `TEST_PLAN.md`; `tests/app-*.test.ts`, `tests/input-*.test.ts`, `tests/audio-*.test.ts`, `tests/telemetry*.test.ts`, `tests/platform-*.test.ts` |

### 2.6 Dependencies and order

- Day 1 (11-29): **W0a** (tag `m2-inc1-contracts`). Q1, Q2, Q4 and Q5 sent to the owner in one message.
- Days 2–3 (11-30, 12-01), in parallel against stubs and fixtures; **W0b** runs beside them (lead):
  - A: data tables → `rollItem` + `itemStatLines` / `itemModifiers` (**by end of day 2: unblocks C's real starter
    kit and E's real tooltips**; until then both use `tests/fixtures/items/sample.ts` and the W0a stubs) →
    `rollDrops` → loot runtime (sweep, filter) → describe.
  - B: spawn extraction → `factory.ts` area/rank options → room director v0 → courtyard adapter and encounters →
    `applyAreaLevel` → source registration.
  - C: hero create/derive/xp against the W0a `itemModifiers` stub and fixture items → `estimate` / `heroSheet` /
    `isInterestingRare` → meta ops (calling A's `equip.ts` once it lands, day 2) → stores, cache, quota →
    ProfileService + LootSink (replacing the W0a in-memory stub).
  - D: LootLayer from fixture ground items → `hitLoot` → icons → chamber probe.
  - E: inventory in `ui-preview.html` at 874 × 402 and 852 × 393 from fixtures → HUD → title/results/prompt →
    Device tests UI.
  - F: CourtyardSession against the W0a stubs (`startCourtyard`, the `ProfileService` stub) → bag control and hit
    path → telemetry v3 → SFX → smoke pass.
- Day 4 (12-02): integration (§1.4), deploy, owner message.
- Critical path: W0a → A roller (day 2) → C ProfileService (day 3) → F session wiring → smoke. Moving `estimate` and
  `isInterestingRare` to C and `content-docparity` to Inc 2 takes ≈ 1 day off A's Inc 1 load.

### 2.7 Acceptance checks (mapped to ROADMAP)

| Check | Criterion | Evidence |
|---|---|---|
| Tooltip snapshots for 40 fixed Common/Magic/Rare items generated from code; values, ranges, tiers exact (`itemStatLines` single source) | C4 (snapshot) | `tests/ui-tooltip.test.ts`, `tests/item-describe.test.ts` |
| **Manual tooltip checklist** (TEST_PLAN, ≈ 15 min, lead, every increment from Inc 1): in `ui-preview.html` at 874 × 402 and 852 × 393, for 10 fixture items (each rarity, a ring, a two-hander, a socketed item, an item above the hero's level) check by eye that every number, range and tier on screen matches the item's `itemStatLines` printout, nothing is clipped, ranges and tiers are readable at 11 pt; result logged in STATUS. In Inc 3 the owner adds one 1-minute check on the phone (§4.8) | C4 (manual) | STATUS / PLAYTEST_LOG entry |
| Equip + compare ≤ 2 taps from the bag control; one-handed layout mirrored; every control in the thumb column | C5 | `ui-inventory-layout` (x ranges at 874 × 402 and 852 × 393, both hands), smoke spoils pass (tap count asserted); report v3 `taps bag→equip p50 ≤ 2`, dead taps; owner device session (6.3"; the 6.1" device check is in the Inc 5 tester round, §6.3) |
| Hero and account survive reload, app kill and an update; M1 settings, records, reports load unchanged; rollback-read of M2 settings by the M1 schema | C6 (part) | `persist-*`, `persist-settings-m1`, `persist-crash` (incl. "hero saved, run write failed, re-kill" from Inc 2), smoke reload; device kill check |
| χ² over 100 k rolls per source matches §8.2 (area 40 with the explicit pool override) | C2 (part) | `tests/loot-roll.test.ts` |
| Filter hides below-threshold Commons/Magics and never a max-socket Common; the steppers act on it | ITEM_DESIGN §9 | `tests/loot-filter.test.ts`; smoke spoils pass sets a stepper and checks a Common is hidden |
| Lab unchanged | quality gate | `lab-golden`, M1 smoke passes (incl. the soak pass after the session extraction) |
| Hero parity (Lv 1 + starter = Hollow) | internal | `tests/hero-parity.test.ts` |
| A 2-minute run yields a drop and an equippable upgrade | SPEC §1.3 | smoke: opening urn Magic ▲ within 60 s of play |
| Chamber bake probe numbers (and the extrapolated sparse-floor cost) in the first owner report, peak RT ≤ 32 MB | SPEC §6.1 gate input | report v3 render section |

### 2.8 Tests added

A: `loot-roll`, `affix-eligibility`, `item-determinism` (10⁶ distinct uids, distinct uids within multi-item drops),
`item-stats`, `item-describe`, `tf`, `loot-runtime` (pickup radius, gather order, magnet, bag full, veiled never
gathered, summons and dummy drop nothing, the step-6a sweep: procDepth-1 kill, dropped `killed` emit,
`rolledKeys`), `loot-filter`, `loot-combat-isolation`. B: `dungeon-courtyard` (sequence, urn on clear, chest, clear
once, area by hero level, `enemiesAlive` set every step), `enemies-area` (area scaling inside `createEnemy`, lab
spawns unchanged), `dungeon-templates` (parser skeleton). C: `hero-parity`, `hero-loadout` (property), `xp-curve`,
`estimate`, `interesting` (starter baseline), `meta-inventory` (via `equip.ts`: 2H evicts off-hand / refuses on full
bag, rings, level requirement, weapon never empty), `persist-hero`, `persist-account`, `persist-crash`,
`persist-quota`, `persist-size`, `persist-settings-m1`, `persist-savestore-cache`, `reconcile`. D:
`render-loot-layout` (exact label strings vs `FONT_LABEL`), `render-icons`, `render-camera-framing` (bag keepout).
E: `ui-tooltip`, `ui-compare`, `ui-inventory-layout`, `ui-first-open` (cold cache), `ui-prompt`, `ui-hud-dungeon`.
F: `input-bag-layout`, `input-tap-through`, `app-session`, `app-loop-edges`, `app-features`, `telemetry-v3`,
`audio-routing-m2`. L: `lab-golden`, `arch-boundaries`, `content-ids`, `content-names`. Smoke: "spoils" pass (SPEC
§12.5 #1). (`content-docparity` moves to Inc 2, A; as built, Inc 1 already checks the §3 bases and the §4.2 affix
families, the rest is `it.todo`.) Integration added `loot-urn-upgrade` (the SPEC §1.3 ▲ guarantee). The fix pass (QA + critic) added
`render-loot-icon-cache`, `loot-uid-salt`, `loot-pickup-fixes`, `persist-profile-fixes` and `meta-item-edges`, plus
cases in `app-session`, `dungeon-courtyard`, `ui-hud-dungeon`, `ui-inventory-layout`, `ui-tooltip`, `ui-compare` and
`telemetry-v3` (TEST_PLAN §2.1).

### 2.9 Owner playtest (from 2026-12-02)

1. Update (§1.5) and check the build id.
2. Play **Courtyard Spoils** whenever you like; 2 minutes is enough. Tap the three answers after each run. (Rares
   start appearing once your hero reaches level 5, about 15–20 minutes of play in total.)
3. Once: Settings → Device tests → **Dungeon bake probe** (≈ 10 s from the menu, keep the phone still).
4. Once: mid-run, swipe the app away from the app switcher, reopen, check your gear is there.
5. Once per day played: Copy playtest report → paste it into the chat.
6. Optional M1 closure (§1.6).

Lead reads: taps bag→equip p50/max, dead taps, pickups by method (walk / gather / tap / tap-through), frame p95
with loot on screen, gather max frame, save max ms per frame, storage estimate, audio boot bake, bake probe ms/MB and
the extrapolated floor cost, prompt answers. Owner answers to Q1, Q2, Q4, Q5 (one line each, in chat).

### 2.10 Cut list (in order)

1. `ManifestIcons` (procedural only). 2. Tap-through (walk-over and gather remain). 3. Label taps (same). 4. Currency
magnet. 5. Junk/★ marks. 6. Level-up FX polish. Never cut: bake probe, 2-tap equip, saves, report v3, flags, CI test.

---

## 3. Increment 2 — "The Ossuary" (phone 2026-12-09)

### 3.1 Goal

The real 5-minute floor: chambers, doors, a secret, stairs, resume within 2 s, area scaling, the full
random-item catalogue and the first Ash sink. Decide the render architecture with device data.

### 3.2 Content

- **Title:** **Descend into the Ossuary** (`.hc-title__descend`, flag `ossuary`) → Chapel (Descend with the
  Descent I–V picker, Continue, Inventory, Forge). Courtyard Spoils stays as a secondary card.
- **Floors:** SPEC §6.1–6.10, **chamber presentation** default; Descents I–V with fixed areas (SPEC §5.5); 12–13
  regular rooms and 5–6 sealed encounters per floor (SPEC §6.2), target P50 ≤ 5:00 / P90 ≤ 6:30 (pinned by
  `dungeon.sim`); floor 3 is a 5 × 4 grid ending at the **sealed Vigil gate** exit template (`GEN_VERSION 1`; honest
  text); completing floor 3 unlocks the next Descent until the Vigil ships.
- **Templates:** 30 (SPEC §6.3: the 29 of r1 plus the sealed-gate exit). Encounters per SPEC §6.7 (flat budget 5).
  Secrets per SPEC §6.9 (reliquary without enemies). Ichor Font, chests, stairs summary with Descend / Rest (Rest
  lands on the Chapel with the Forge highlighted), "Leave it?".
- **Death:** rise at the floor entrance; killed spawns stay dead (SPEC §5.6).
- **Loot (`ACTIVE_POOL 'inc2'`):** + the remaining 21 base families (2, 7–24, 33, 37) and affix families 4–9, 21,
  45, 59, 64 (66 stays unreachable); hand rules; WeaponFeel; new hit stats (SPEC §3.6); `Entity.rank`. Rares from
  Descent I floor 3 (area 4).
- **Forge v1** (Chapel, flag `forge`): Salvage and Enhance (SPEC §7.9).
- **Saves:** `hc.run.<heroId>` checkpoint; resume; genVersion/contentHash fallback and the `ENCOUNTER_VERSION`
  re-plan; RunDoc `run` validated against the ledger; `recovered` items under Worn.
- **Floor view** (`floorView: preview`): D builds the sparse bake, edge walls, culling and room camera bounds
  behind the flag, decided by the SPEC §6.1 gate; the **sparse-floor probe** replaces the Inc 1 extrapolation.
- Journal data recording starts (no screen yet). Floor map in the pause menu (SPEC §7.2 contents).

### 3.3 Systems by stream

| Stream | Inc 2 work |
|---|---|
| L (W0 delta, 12-03) | `ACTIVE_POOL 'inc2'`; flags `ossuary`, `forge`, `floorView`; `RunDoc` final shape; `weaponFeelOf`; `invalidateRoutes`, `roomMap`/`floorMap`, `staticSolid` signatures; `ENCOUNTER_VERSION`; ExpeditionSession skeleton; probe-data review → floor-view go/no-go recorded in STATUS |
| A | Remaining data in pool; added damage, status chances, thorns, cost reduction, potionCharges, guardPierce, knockbackTaken, damageVsElites; WeaponFeel in Grave Cleave (`graveCleave.ts`, `shared.ts`, `tuning.ts`); chest/secret/urn sources; Embers; Enhance math in `itemStatLines`; **`content-docparity`** (SPEC §12.2 scope, moved from Inc 1); harness v1 (`loot.sim.ts`, rates and rolls/h, the §1.2 session guarantees, the C7 proxy, anchors off) and `loot-ci` on 20 committed layouts |
| B | Template parser + lint + coverage; 30 templates; `generateFloor` (R 12–13, the role-allocation order), validate, stamp (`roomMap`, `floorMap`, `wallMask`); director: activation, doors, seal/unseal, transit, exits, interactables (chest, font, trapdoor, ladder, stairs, the sealed gate), secrets; encounters (`ENCOUNTER_VERSION`); `invalidateRoutes`; room + LOS targeting; `rank`; `dungeon.sim.ts` (bots navigate rooms; **floor time P50 ≤ 5:00 / P90 ≤ 6:30 asserted**); `dungeon-gen.sim` role × R histogram; golden layout hashes; `scripts/dungeon-dump.mjs` (also writes the `loot-ci` layouts) |
| C | `hc.run` store; checkpoint build/restore; resume pipeline; version-mismatch fallback to `recovered`; RunDoc ↔ ledger validation; `rolledKeys` persistence; Enhance and salvage ops (account Forge stream); journal recording; Descent progress; death bookkeeping (killed spawns stay dead); `persist-run`, `persist-chain`, the "hero saved, run write failed, re-kill" crash case; carry across swaps (`hero-carry`) |
| D | Ossuary art (tiles, slate, rock plan `OUTER_ZONE_VERSION 4`, props, portcullis, trapdoor, ladder, stairs, chest, font, door markers, unlit treatment); **`staticSolid`** in MapView, bakeKey, decals, buildWalls, `outerPlan.ts` and `Renderer.mapBounds`; bake LRU 2 within the 48 MB chamber budget (→ LRU 1); 6 Revenant rig parts; **floor view** (sparse chunk bake, edge walls, buckets, culling, camera bounds) behind the flag; the sparse-floor probe; room/floor preview scenes |
| E | ChapelScreen, ForgeScreen (Salvage, Enhance), Descent picker, stairs summary, "Leave it?", FloorMapScreen (SPEC §7.2 contents), expedition results with prompt, RoomLabel dungeon mode, recovered items under Worn, "Not saved" seal; all in the thumb-column layout |
| F | ExpeditionSession: chamber transitions (`.hc-fade` CSS opacity fade 160/220 ms, `launchWorld(…, { clock: 'transition' })`: one-SIM_DT stepper reset, transition-tagged frame), stairs/trapdoor/ladder, Rest/Continue, death flow, resume within 2 s, frame-spread save triggers at `checkpointSeq`; floor-view session variant; SFX (doors, trapdoor, stairs, font, forge); telemetry room logs, swap/bake ms, RT MB, transition bucket, resume time; smoke "ossuary" pass; smoke job becomes required if Inc 1 flake rate < 1/20 |

### 3.4 W0 delta — contract-first shared files (12-03)

| File | Change | Owner after |
|---|---|---|
| `src/content/items/pools.ts` | `ACTIVE_POOL = 'inc2'` (one line, lead) | A |
| `src/app/features.ts` | `ossuary: 'preview'` (→ `on` at integration if green), `forge`, `floorView: 'preview'` | F |
| `src/meta/types.ts` | `RunDoc` final (`run` foreign key, no `attempt`, `encounterVersion`, `current.phaseCarry`); `ExpeditionStats` final | C |
| `src/sim/dungeon/types.ts` | `roomMap`, `floorMap`, `dungeonLayout`, `RoomStart` final, `PresentationMode`, `ENCOUNTER_VERSION` | B |
| `src/sim/hero/types.ts` | `weaponFeelOf(e): WeaponFeel` | C |
| `src/sim/enemies/route.ts` | `invalidateRoutes(map)` export (stub) | B |
| `src/render/map/staticSolid.ts` | `staticSolid(map)` (returns `wallMask ?? solid`) | D |
| `src/app/session/ExpeditionSession.ts` | skeleton | F |
| `tests/fixtures/layouts/*.json` | 3 authored floors for D/E/F before B's generator lands (5 × 4 grids; floor 3 with the sealed gate) | B |

[r2.4, as done 2026-11-30 (docs/M2_INC2_HANDOFF.md)] `ENCOUNTER_VERSION` lives in `content/dungeons/ossuary/encounters.ts`
(SPEC §14; `sim/dungeon/types.ts` stays type-only); `roomMap` / `floorMap` in `sim/dungeon/stamp.ts`, `dungeonLayout` and the
other side tables in `sim/dungeon/layout.ts`; `weaponFeelOf` already existed in `sim/hero/feel.ts` (Inc 1; only its type is
in hero/types.ts). The delta also added what the stream scouts needed on day 2: `generateFloor` / `GEN_VERSION` /
`dungeonVersions` (stub), drop keys, `chamberSeed` / `exitTarget`, the area table and floor names, `RoomProgress` and the
director stubs, `refillPotions`, `settleLoot`, `LootInit.groundCap`, the floor ground merge, `enhancePreview`,
`ENHANCE_COSTS`, `meta/expedition.ts` and `meta/forge.ts`, optional ProfileService / ProfileView / SessionHost members, the
UiCallbacks and UiManager stubs for the stairs, "Leave it?", the floor map and the Chapel, `Settings.lastDescent`,
`BakeStats` / `BakeProbeResult.floorGate`, two SFX ids, the authored floors in src (`content/dungeons/ossuary/fallback.ts`),
the loot-ci layout set and per-stream `*-inc2-w0-stubs` tests. The floor-view go/no-go (§3.6) is pending: no device
chamber-probe data before the owner's 12-02 playtest, so the Inc 2 sparse-floor probe decides.

### 3.5 Workstream file ownership (Inc 2; changes from Inc 1 in bold)

| Stream | Owns |
|---|---|
| L | as Inc 1 |
| A | as Inc 1 **plus `src/sim/damage.ts`, `src/sim/combat.ts`, `src/sim/status.ts`, `src/sim/procs.ts`, `src/sim/abilities/**`, `src/sim/player/slots.ts`, `src/sim/player/potion.ts` (potionMax, `potionDrunk`)** |
| B | as Inc 1 **plus `src/sim/enemies/**`, `src/sim/targeting.ts`, `src/sim/physics.ts`, `src/sim/world.ts`, `src/sim/projectiles.ts`, `scripts/dungeon-dump.mjs`, `tests/balance/dungeon*.ts`** |
| C | as Inc 1 **plus `src/sim/player/**` except `slots.ts` and `potion.ts` (only if `refreshDerived` needs a player helper; no barrel exports)** |
| D | as Inc 1 |
| E | as Inc 1 |
| F | as Inc 1 except `scripts/dungeon-dump.mjs` |

### 3.6 Dependencies and order

- Day 1 (12-03): W0 delta. Lead reviews the chamber-probe data from the owner's Inc 1 reports: if the
  **extrapolated** floor-view numbers miss the gate by > 2×, D drops the floor view to M3 now and spends Inc 2 on
  chamber polish; otherwise the Inc 2 sparse-floor probe decides (SPEC §6.1).
- Days 2–6 (12-04 → 12-08):
  - B first: parser/lint (day 2) → generator + C1 tests (days 2–3) → director (days 3–4) → secrets, encounters (day 5).
  - D in parallel from `tests/fixtures/layouts`: rock plan + Ossuary art + interactable views (days 2–4); floor view (days 3–6).
  - A: hit stats (days 2–3; lab golden after each change) → WeaponFeel (day 4) → sources + Enhance math (day 4) → harness v1 (days 5–6, needs B's generator).
  - C: `hc.run` + checkpoint (needs only the W0 `RunDoc`), resume (after B's `roomMap`, day 4), Forge ops.
  - E: Chapel, Forge, summary, floor map from fixtures (days 2–5).
  - F: ExpeditionSession transitions on fixture layouts (days 2–4) → resume and save triggers (day 5) → smoke (day 6).
- Day 7 (12-09): integration, deploy.
- Critical path: B generator → B director → F transitions/resume → smoke.

### 3.7 Acceptance checks

| Check | Criterion | Evidence |
|---|---|---|
| Seeds 1–20 × 3 floors × Descents I and V valid, connected, 12–13 regular rooms, ≥ 5 encounters, exactly 1 secret, reachable only via its trapdoor; 1 000- and 10 000-seed sweeps, 0 fallbacks, role × R histogram within ± 3 points of SPEC §6.2; golden layout hashes | C1 | `dungeon-gen`, `dungeon-gen.sim`, `dungeon-templates` (lint + coverage), `dungeon-secret` |
| Floor time P50 ≤ 5:00 and P90 ≤ 6:30 (bot × 1.3) on Descents I and V; owner floor times from report v3 | C7 (the "5-minute session (one floor)") | `dungeon.sim`; report v3 |
| Resume after app kill, reboot and update returns to the same chamber within 2 s; a resumed room never re-drops; version mismatch falls back safely | C6 | `dungeon-resume`, `persist-run`, `persist-crash`, `persist-chain` (Inc 1 fixtures); smoke reload; device kill + reboot |
| A 5-minute floor offers a decision: an **item or Forge decision** (SPEC §9: mixed deltas, competing upgrades, Rare vs Legendary, a Forge spend with an alternative; navigation never counts); harness proxy (mixed-delta or competing-upgrade candidates only) ≥ 80 % of floors | C7 | report v3 C7 line and decision log from the owner's floors; `loot.sim` proxy |
| All 46 families and 62 affix families roll and show exact tooltips | C4 | `item-describe` snapshots extended; `affix-eligibility` over all categories |
| Rolls/h, Rare/h, Legendary-eligible rates measured from real floors | C2 (part) | `docs/LOOT_REPORT.md` v1 |
| Lab unchanged after the damage pipeline changes | gate | `lab-golden`, `npm run sim` TTK 54/54 |
| Docs match code for bases, affixes, currencies, Forge costs, glyphs, XP and loot rates | quality gate 4 | `content-docparity` (SPEC §12.2 scope) |
| Floor-view gate measured | SPEC §6.1 | report v3 from a preview session |

### 3.8 Tests added

B: `dungeon-gen`, `dungeon-director` (activation, seal when tiles clear, unseal, `roomCleared` once, route cache
invalidated on door change, no live foe outside the active room, `enemiesAlive`/`enemiesRemainingInWave` every
step, last stand in a room), `dungeon-secret`, `dungeon-templates`, `dungeon-resume` (B part, incl. an
`ENCOUNTER_VERSION` change keeping the layout), `targeting-room-los`, `dungeon-gen.sim` (role × R histogram),
`dungeon.sim` (floor-time bounds). A: `hit-added-damage` (no RNG draw), `hit-status-chance` (draws only when > 0),
`thorns`, `cost-reduction`, `potion-charges`, `guard-pierce`, `weapon-feel` (greatsword = M1 numbers exactly),
`content-docparity`, `loot.sim` v1, `loot-ci` (20 committed layouts, ≤ 10 s). C: `persist-run` (RunDoc ↔ ledger
validation), `persist-chain`, `persist-crash` ("hero saved, run write failed, re-kill"), `hero-carry` (vitals,
cooldowns across swaps), `meta-forge` (enhance cost table +1…+10, never fails, +3 %/level; salvage yields). D:
`render-rockplan`, `render-mapkey` (`staticSolid`: a rebake during a sealed fight keeps doors as doors and the same
outer plan and camera bounds; no `.solid[` read outside `staticSolid.ts`), `render-sparse-plan` (≤ 16 live chunks
for 50 seeds), `render-walls`, `render-chamber-budget` (LRU 2 → 1 above 48 MB). E: `ui-chapel`, `ui-forge`,
`ui-floormap` (only visited/seen rooms). F: `app-expedition` (transitions, Rest/Continue, death), `app-transition`
(one SIM_DT after a swap, the tagged frame excluded from frame stats and the governor), `telemetry-rooms`. Smoke:
"ossuary" pass.

### 3.9 Owner playtest (from 2026-12-09)

1. Update and check the build id.
2. Chapel → Descend (Descent I). Play one floor, or more; Rest at the stairs whenever you like.
3. Once: kill the app mid-chamber, reopen, tap Continue: same chamber within ~2 s.
4. Once: reboot the phone, Continue.
5. If offered (Preview features → Floor view): play one floor with it, then turn it off.
6. Copy the report once per day played. Optional M1 closure.

Lead reads: floor times, chamber swap ms, resume seconds, decision log, secret found, frame p95, doors/stairs max frame.

### 3.10 Cut list (in order)

1. Floor view (chamber ships; floor view stays `preview` or moves to M3). 2. 2 × 1 rooms (1 × 1 only). 3. Loops.
4. Per-family WeaponFeel → per-category values. 5. Ichor Font. 6. Floor map. 7. Enhance (moves to Inc 4).

---

## 4. Increment 3 — "The Ashen Vigil" (phone 2026-12-16)

### 4.1 Goal

The payoff: a readable boss, the first Legendaries with their reveal, pity and played-time anchors, and criterion 2
shown by the harness.

### 4.2 Content

- **The Ashen Vigil** (SPEC §6.12): antechamber + boss chamber on floor 3, introduced with **`GEN_VERSION 2`** (floor 3
  becomes 5 × 5 with the reserved 2 × 2 block; CHANGELOG entry and a line in the owner message: "a saved floor 3
  from last week restarts at its entry; nothing you carry is lost"); 2 phases with the absolute attack table; choir;
  ember lanes; boss bar; phase checkpoint with `phaseCarry`; first-kill rewards; the defeat presentation; next
  Descent unlocked by the kill.
- **Named items (`ACTIVE_POOL 'inc3'`, flag `named`):** all 14 Legendaries + Armour of the Last Martyr per SPEC §3.7,
  veiled beams, the reveal ceremony (one `'loot'` haptic tap inside the touch-down), Martyr's Tears.
- **Pity and anchors live** (SPEC §4.5–4.6, `LEGENDARY_ANCHOR_MODE` per Q2); harness v2 tuned to C2 in the SPEC §4.13
  knob order.
- **Device tests → "Try a reveal (not saved)"**: an in-memory hero, one veiled **Legendary or Mythic** drop (player's
  choice), report flag "debug drops".
- Floor view becomes default only if its gate passed in Inc 2 (else it stays `preview` or is cut to M3).

### 4.3 Systems by stream

| Stream | Inc 3 work |
|---|---|
| L (W0 delta, 12-10) | SPEC §2.3 Inc 3 delta (`boss_vigil`, `DamageSpec.fromStatus`, `bossPhase` events), `src/sim/hitHooks.ts` signatures + no-op stub (`Handle`, `HookRegistrar`), `src/sim/items/powers/{index,kit,clock}.ts` types, `fields.ts` / `stealth.ts` stubs, flags `vigil`, `named`, `ACTIVE_POOL 'inc3'`, `GEN_VERSION 2`; ROADMAP C8 reworded **only if** Q2 has been answered (else STATUS says the wording is pending); Q3 confirmation |
| A-lead | `hitHooks.ts` wired into `damage.ts` / `combat.ts` (outgoing, incoming, commit, lethal; preview purity), `fields.ts`, `stealth.ts`, `PowerClock`, `kit.ts`, `installPowers`, ability params in `reapingGale.ts` / `earthsplitter.ts` / `graveCleave.ts`, named-item data + selection, pity, anchors, harness v2 + tuning |
| A1 | Penitent's Coil, Gravewalker's Treads, The Last Bastion, The Sanguine Pact, Pyre-Penitent's Grasp |
| A2 | Ninefold Hunger, Oath of the Storm-Sworn, Mantle of the Ceaseless Gale, The King's Betrayal, Toll of the Last Vespers |
| A3 | Girdle of the Drowned Monarch, The Listening Heart, Reliquary Helm of the Iron Saint, Faultline, Armour of the Last Martyr |
| B | Boss def + `boss_vigil` behaviour with the SPEC §6.12 attack table (absolute area-1 damage), director script (phases, choir, lanes, transition, view-box rule, defeat presentation timing), `GEN_VERSION 2` floor-3 grid with the antechamber + arena templates, phase checkpoint data (`phaseCarry`), `boss-data` (the % of on-curve life bounds, using C's curve.sim hero), `boss.sim` (TTK), AI reads `stealth.isUnseen`, reliquary keeper packs |
| C | Ledger persistence (pity, anchors, firsts), boss phase in `RunDoc`, Tears in the wallet, `powerCooldowns` carry, journal named/boss data, `curve.sim` (Vigil TTK target with growth) |
| D | Boss presentation (crest, cape, ember blade, visScale 1.6), brazier rekindle, lane telegraphs, brazier dimming, veiled beams and reveal FX, power FX (thunder, motes, rift, eruption), floor-view default switch if gated |
| E | BossBar, reveal banner and toast, Legendary tooltip (power text, ranges, cooldowns, lore), Device-tests reveal button, results "best find" |
| F | Boss session flow (seal, phase resume, defeat retry), boss audio (bell, phase, choir), reveal audio + heavy haptic in the tap path, telemetry boss and loot timings, smoke "vigil" pass |

### 4.4 W0 delta — contract-first shared files (12-10)

| File | Change | Owner after |
|---|---|---|
| `src/sim/types.ts` | `EnemyBehaviour 'boss_vigil'`, `DamageSpec.fromStatus` | L |
| `src/sim/hitHooks.ts` | SPEC §3.8 signatures incl. `Handle`, `HookRegistrar` (SPEC §2.9), no-op implementation | A-lead |
| `src/sim/items/powers/{index,kit,clock}.ts` | `PowerImpl`, `PowerInstallCtx`, `PowerClock` types; empty registry | A-lead |
| `src/sim/items/powers/<id>.ts` × 15 | empty `PowerImpl` stubs, one per file | A1 / A2 / A3 per §4.3 |
| `src/sim/fields.ts`, `src/sim/stealth.ts` | stubs | A-lead |
| `src/content/items/pools.ts`, `src/app/features.ts` | `'inc3'`; `vigil`, `named` | A / F |
| `src/sim/dungeon/generate.ts` | `GEN_VERSION = 2` (5 × 5 floor 3 reservation; the generator change itself is B's) | B |
| `src/content/loot/rules.ts` | `LEGENDARY_ANCHOR_MODE` set from Q2 (default `'playedTime'`) | A |

[r2.6, as done 2026-12-01 (docs/M2_INC3_HANDOFF.md)] Two rows were taken differently: `GEN_VERSION` stays 1 at the tag and
B bumps it in the commit that lands the 5 × 5 generator (R1: the bump alone re-seeds every floor and moves the golden
hashes while the Inc 2 generator still runs; it shifts every saved floor, not only floor 3), and `ACTIVE_POOL` stays
'inc2' (R2: 'inc3' would drop named items whose powers are W0 stubs; named drops are gated per world by
`LootContext.pool` from the `named` flag; the lead flips the pool at integration). `LEGENDARY_ANCHOR_MODE` already held
'playedTime' (Q2's default under the owner ruling): record only. The delta also added what the streams need on day 2:
`DungeonHudState.boss`, FxEvents 'boss' / 'power', `bossPhase`, `RoomStart.vigil`, `RoomInstance.vigil`, the boss content
constants, the authored 5 × 5 Vigil floor, `recordBossPhase` / `recordBossDeath` / `vigilKillProgress`,
`ProfileService.recordVigilKill?`, `UiCallbacks.onTryReveal`, `StairsSummary.runEnd`, two stub SFX, the step-6 fields hook,
the PowerClock carry seam, `tests/fixtures/items/sampleNamed.ts`, a frozen Inc 2 floor-3 save and per-stream
`*-inc3-w0-stubs` tests (A1–A3: `tests/powers/<file>.test.ts`). The floor-view default switch (PLAN §4.9 cut 1) is taken:
`floorView` stays `preview` under the owner ruling.

### 4.5 Workstream file ownership (Inc 3; changes in bold)

| Stream | Owns |
|---|---|
| A-lead | as A in Inc 2 except the 15 power files; **plus `src/sim/hitHooks.ts`, `src/sim/fields.ts`, `src/sim/stealth.ts`, `src/sim/items/powers/{index,kit,clock}.ts`, `tests/hit-hooks.test.ts`, `tests/powers-safety.test.ts`** |
| **A1** | `src/sim/items/powers/{penitentsCoil,gravewalkersTreads,lastBastion,sanguinePact,pyrePenitentsGrasp}.ts`, `tests/powers/{same}.test.ts` |
| **A2** | `src/sim/items/powers/{ninefoldHunger,stormSworn,mantleCeaselessGale,kingsBetrayal,tollLastVespers}.ts`, `tests/powers/{same}.test.ts` |
| **A3** | `src/sim/items/powers/{girdleDrownedMonarch,listeningHeart,reliquaryHelm,faultline,lastMartyr}.ts`, `tests/powers/{same}.test.ts` |
| B | as Inc 2 **plus `src/sim/enemies/behaviours/bossVigil.ts`, `tests/boss-*.test.ts`, `tests/balance/boss.sim.ts`** |
| C, D, E, F, L | as Inc 2 |

A power that needs a new seam asks the A-lead; A1–A3 never edit `damage.ts`, `combat.ts`, `hitHooks.ts` or `kit.ts`.

### 4.6 Dependencies and order

- Day 1 (12-10): W0 delta.
- Days 2–3: A-lead lands hooks + clock + kit + `installPowers` (lab golden green after each step); B boss behaviour
  and script on the stub; D/E boss presentation from `tests/fixtures/dungeonHud.ts` boss samples.
- Days 3–6: A1/A2/A3 implement 5 powers each with tests (they start on day 2 against the W0 signatures and rebase
  on the A-lead's day-3 merge); C ledger/phase persistence; F boss flow and reveal path.
- Days 5–6: A-lead harness v2 once powers (eligibility) and the boss source exist; tuning per SPEC §4.13 knob order
  (P10 gates first, then the anchor windows for P90, then the P50 levers). Any knob change is data in
  `content/loot/rules.ts` and is written back to GAME_BALANCE §8 in the same integration.
- Day 7 (12-16): integration, deploy.
- Critical path: hooks → powers → harness tuning.

### 4.7 Acceptance checks

| Check | Criterion | Evidence |
|---|---|---|
| 1 000 simulated players (Ossuary-only gating profile; courtyard-first profile reported): first interesting Rare P50 17–23 min, first Legendary P50 46–62 min, P10/P90 within ±15 %, all in play time; pity < 12 % of Legendaries; anchor fallbacks 0; the §1.2 session guarantees (P(interesting Rare by 30 min) ≥ 0.8) | C2 | `docs/LOOT_REPORT.md` v2, `loot-ci` |
| Each of the 15 powers: trigger, each ICD, ICD across swap/unequip/resume, recursion guard, clean unequip | C3 | `tests/powers/<id>.test.ts` × 15, `powers-safety`, `hit-hooks` |
| Every Vigil attack ≥ 10 damage telegraphed, wind-ups ≥ 0.45 s, heavies ≥ 0.8 s, no heavy outside the view box; lights ≤ 20 % and heavies 25–75 % of on-curve life at Descents I and V (SPEC §6.12 table); the first-kill bonus and the Legendary anchor fire once (`'playedTime'`, or `'firstKill'` if Q2 says so) | C8 (wording per Q2) | `boss-data`, `boss-script`, `anchors`; owner Vigil attempt |
| Named tooltips show power values, ranges, every cooldown, lore | C4 | `item-describe` named snapshots; manual checklist incl. one owner check (§4.8) |
| Vigil TTK 80 ± 20 s skilled bot on-curve | SPEC §6.12 | `boss.sim`, `curve.sim` |

### 4.8 Owner playtest (from 2026-12-16)

1. Update; check the build id. Reply to Q3 (and Q2 / Q5 if still open) in one line each.
2. Play Descent I through to the Vigil whenever you have ~20 minutes, or floor by floor with Rest. (A saved floor 3
   from the previous build restarts at its entry; nothing you carry is lost.)
3. Once: Settings → Device tests → "Try a reveal (not saved)" — pick Legendary or Mythic, tap the veiled relic.
4. Once (≈ 1 minute, C4 manual): open the inventory, tap your best item and say in one line whether every number on
   its card is readable and whether anything is cut off.
5. Copy the report once per day played. Optional M1 closure.

Lead reads: boss phase times, hits taken by attack with telegraph counts, deaths and causes, reveal timing, first-Legendary time.

### 4.9 Cut list (in order)

1. Floor-view default switch (stays preview). 2. Mythic beam and halo art (procedural fallback beam). 3. Power FX
polish for 5 powers (numbers and tests never cut). 4. The Vigil defeat presentation (SPEC §6.12; fallback: elite
death fling + bell). 5. Reliquary keeper packs.

---

## 5. Increment 4 — "Forge and Vault" (phone 2026-12-22)

### 5.1 Goal

Build-crafting and storage: glyphs, sockets, Verses and the seal decision; the stash; the journal; the tester tooling for C9.

### 5.2 Content

- Glyphs depth I drop (SPEC §4.1 rates; type weights per SPEC §3.9: Vael and Kindre 1.5, others 1, Verse-required
  × 2); glyph pouch; socket/unsocket.
- Verses 1, 2, 3, 10 and **Seal** (SPEC §3.9); tablets in secret rooms (the Charred Psalter guaranteed per SPEC
  §3.9); discovery by experimentation; essentials (SPEC §4.7).
- Stash 6 × 48 (+ 7th tab at 50 % journal) with search, one grid at a time (SPEC §7.8); Journal v1 (denominator
  136; banners and Forge visuals deferred to M3, SPEC §7.10). (The loot filter shipped in Inc 1.)
- Ash-pit hazards (SPEC §6.13, cut-first).
- Export/Import save (Device tests); playtest profiles (SPEC §8.1 key layout: Owner unprefixed, Tester 1–3 under
  `hc.p<n>.`, shared settings/records/reports, tester stash 1 tab) with the **tester protocol** (SPEC §9: no prompt
  steps 1–2 on results, `againWithin2Min`, End my session with the single free-text question).
- `ACTIVE_POOL 'inc4'`; flags `glyphs`, `stash`, `journal`.

### 5.3 Systems by stream

| Stream | Inc 4 work |
|---|---|
| L (W0 delta, 12-17) | `StashDoc` final, profile id contract (`ProfileId`, the SPEC §8.1 key layout), `UiCallbacks.onTesterFreeText`, Verse/glyph pool, flags, `ACTIVE_POOL` |
| A | Glyph data and drops, socket bonuses by slot class in `itemStatLines`, Verse eligibility, 4 Verse powers + tests, essentials |
| B | Tablet sockets in secret templates, tablet interactable, Psalter placement rule; cut-first: ash-pit hazards (`h` char, lint, Burn rule, `hazard-data`; SPEC §6.13) |
| C | Stash store and ops, socket/unsocket/seal ops, journal ops and completion (denominator 136), reconcile across stash moves, export/import, profiles namespace and key layout, `persist-stash`, `persist-profiles`, quota over every profile (≤ 2.0 M; ≈ 1.79 M worst case) |
| D | Glyph icons, seal and socket FX, tablet view, rarity frame polish |
| E | StashScreen (one grid, Bag/Stash toggle, search popover; `ui-stash-layout`), Forge Socket/Seal tabs (checks list, irreversible warning), JournalScreen, glyph pouch tab, tester-mode results and the End my session screen |
| F | Wiring (Chapel → stash/journal), export/import (Device tests), profile picker in Device tests, tester telemetry (`againWithin2Min`, the free-text answer into the report), smoke "forge/stash" pass |

### 5.4 W0 delta — contract-first shared files (12-17)

| File | Change | Owner after |
|---|---|---|
| `src/meta/types.ts` | `StashDoc`, journal shapes final, `ProfileId` | C |
| `src/sim/items/types.ts` | `VerseDef`, `GlyphDef` final (already typed) | A |
| `src/ui/types.ts` | `UiCallbacks` export/import + profile picker + `onTesterFreeText` | L |
| `src/content/items/pools.ts`, `src/app/features.ts` | `'inc4'`; `glyphs`, `stash`, `journal` | A / F |

### 5.5 Workstream file ownership (Inc 4)

As Inc 3, with A1–A3 merged back into A (the four Verse files `src/sim/items/verses/**` and `tests/verses/**` are A's).

### 5.6 Dependencies and order

Day 1 W0 delta → days 2–5: C ops (stash, seal) ∥ A glyphs/Verses ∥ E screens from fixtures ∥ B tablets ∥ D icons/FX →
day 5 F wiring → day 6 (12-22) integration, deploy. Critical path: C seal/stash ops → E screens → F wiring.

### 5.7 Acceptance checks

| Check | Criterion | Evidence |
|---|---|---|
| Each Verse: trigger, ICD, recursion guard; seal matrix exhaustive over tier-I bases × glyph pairs | C3 | `tests/verses/*.test.ts`, `meta-forge` seal matrix |
| Socketed and sealed items show exact tooltips | C4 | snapshots |
| Stash usable one-handed: select → To stash/To bag in 2 taps; every control in the thumb column, ≥ 44 pt, one grid at a time | C5 | `ui-stash-layout` (874 × 402 and 852 × 393, both hands); smoke forge/stash pass; owner session |
| Stash, journal survive kill/reboot/update; export → import round-trip; every earlier fixture loads | C6 | `persist-stash`, `persist-chain`, `persist-crash` (stash moves), quota |
| Storage: Owner + 3 tester profiles at worst case + reports at cap ≤ 2.0 M chars | quality gate (saves) | `persist-quota`, `persist-profiles` |
| Tester protocol: results without prompt steps 1–2; End my session shows only the free-text question first; `againWithin2Min` and the answer land in the report | C9 (tooling) | `ui-prompt`, `telemetry-v3`, smoke forge/stash pass |

### 5.8 Owner playtest (from 2026-12-22)

1. Update; check the build id.
2. Once (≈ 5 minutes, one hand): at the Chapel Forge, salvage junk, enhance an item, socket two glyphs, seal a Verse
   if you have the set (the warning is real: sealing cannot be undone in this version), move an item to the stash and back.
3. Confirm the tester list and dates (Q5) if anything changed; the lead sends each tester the install note and their
   profile number with this build.
4. Copy the report. Optional M1 closure.

### 5.9 Cut list (in order)

1. Stash search (tabs only). 2. Journal bestiary tab. 3. Ash-pit hazards. 4. Export/Import UI. 5. 7th stash tab.

---

## 6. Increment 5 — "One More Run" (2026-12-23 → 2027-01-08)

### 6.1 Goal and content

No new systems. Calibrate, tune and validate with people.
- Calibrate `lootPace.ts` from report v3 room/floor times (owner + testers); re-run `loot.sim`, `curve.sim`, `boss.sim`; tune data only.
- 30-min dungeon soak at Medium (soak tooling with an Ossuary autoplay).
- Tester round (testers and dates from Q5; devices from Q4): ≥ 5 testers, a fresh tester profile each (or a fresh
  install on their own phone), 30–45 min un-coached. **Two settings, one rule:**
  - *In person* (on the owner's phone or the tester's, owner present): the observer logs only unprompted "one more
    run" remarks, verbatim, and says nothing about continuing.
  - *Remote* (tester's own iPhone, Home Screen install, no observer): the SPEC §9 tester protocol: no prompt steps
    1–2 on results, `againWithin2Min` logged, and **End my session** asks only "What did you want to do when you
    stopped?" before anything else; the tester then copies the report and sends it (the install note sent with the
    Inc 4 build says exactly this and nothing about "one more run").
  - Both settings feed the same C9 pass rule (SPEC §9): a tester counts if an observer logged an unprompted remark
    or the free-text answer, judged independently by the lead and the owner from the verbatim text, expresses
    wanting to keep playing or start another run (disagreement = no).
- **C5 on a 6.1" iPhone:** if Q5 found a tester with a 6.1" phone, that tester also runs the 1-minute one-handed
  check (bag → Equip, stash move, Chapel Forge) and reports the taps from report v3; otherwise the lead records in
  ROADMAP C5 that the 6.1" check was substituted by the owner's 6.3" phone plus the 852 × 393 layout tests.
- Docs: GAME_BALANCE matches code (M2 profile from measured data), ITEM_DESIGN M2 overrides, ASSET_MANIFEST,
  TEST_PLAN, STATUS; M1 marked Done if §1.6 is complete.
- Stretch only if every criterion is green: Cinder Wretch.

### 6.2 Streams and ownership

A (loot and power data), B (encounters, templates, boss numbers), C (growth, save polish), D (art polish from
playtest notes), E (UI polish), F (Ossuary autoplay soak, tester profiles, report polish) — Inc 4 ownership.
Tuning changes are data-only; any code change goes through the normal gate.

### 6.3 Acceptance checks

| Check | Criterion | Evidence |
|---|---|---|
| ≥ 80 % of logged floors contain a **C7 decision** (SPEC §9: an item or Forge choice with a real alternative; navigation choices are logged apart and never count); harness proxy (mixed-delta or competing-upgrade candidates only) ≥ 80 % | C7 | report v3 C7 lines and decision logs, LOOT_REPORT |
| ≥ 70 % of ≥ 5 testers count under the SPEC §9 pass rule (unprompted remark, or a free-text answer both judges read as wanting to keep playing); `againWithin2Min` reported beside it | C9 | PLAYTEST_LOG tester entries with the verbatim answers and both judgements |
| One-handed on a 6.1" iPhone, or the substitution recorded | C5 | tester report, or the ROADMAP C5 note |
| Loot percentiles still within ±15 % after calibration | C2 | LOOT_REPORT v3 |
| 30-min Medium dungeon soak: no throttling verdict, 60 fps check | perf | soak report |
| Every quality gate (1–6); no open P0/P1 | gate | STATUS |

### 6.4 Schedule and cuts

12-23 → 12-29 calibration and tuning (2 integrations: 12-26, 12-29); tester window **set from Q5's answers** inside
12-23 → 01-07 (the Inc 4 build of 12-22 already has the tester tooling, so remote testers can start on 12-23; the
holiday weeks are the risk, so the lead books each tester's day in Inc 3 rather than assuming the window); 01-08
sign-off **if** ≥ 5 testers have played. Recruitment: Q5 asked on Inc 1 day 1 (11-29); names and dates confirmed by
the Inc 3 integration (12-16); install notes sent with the Inc 4 build (12-22). With fewer than 5 confirmed testers
by 12-16, STATUS says C9 cannot be met by 01-08 and M2 sign-off waits for the tester round; no other work slips.
Cut: the stretch enemy; anything else that is not green moves to M3 with STATUS notes.

---

## 7. Cross-increment parallelism

- While the owner plays Inc N, A and B author Inc N+1 data behind pool gates (Inc 1 → Inc 2 templates and the
  remaining affix consumers; Inc 2 → Inc 3 named-item data and boss templates; Inc 3 → Inc 4 glyph/Verse data).
- D's floor view runs across Inc 2–3 behind its flag; it never blocks an increment.
- C's fixture chain and quota tests grow each increment; the lead runs them at every integration.

## 8. Risks (short register; details in SPEC)

| Risk | Mitigation |
|---|---|
| Loot pacing misses C2 | Real-code harness, ordered knobs (SPEC §4.13), played-time anchors, human "firsts" in the hero save |
| Chamber fades feel disconnected | Door markers, rock corridor stubs, floor map, fast fade; floor view as a measured alternative; owner can choose after Inc 2 |
| Hit-time stats or hooks change the lab | Lab golden hashes after every A merge; `npm run sim` TTK 54/54; preview purity test |
| Item lost or duplicated | Keyed drops with 64-bit uids, `rolledKeys` and `knownUid`, killed spawns, destination-before-source writes, reconcile, fault-injection tests |
| Area scaling makes heavies lethal | +12/+2/+1 growth, curve harness band 25–45 %, elite `damageMore` first lever |
| Storage quota or a failing save | Split docs, reports cap, quota gate, save-failure UX |
| Game.ts bottleneck | Session extraction in W0a; new modes in new files |
| W0 day 1 overload | W0a (contracts, stubs, extraction, golden) on day 1; W0b (docs, CI smoke job, denylist) on days 2–3; estimate/interesting moved to C; docparity moved to Inc 2 |
| Floors longer than 5 minutes | 12–13 rooms, 5–6 encounters, flat budget; `dungeon.sim` bounds from Inc 2; ordered levers (SPEC §1.4) |
| Too few testers over the holidays (C9) | Q5 on Inc 1 day 1; testers booked by 12-16; remote protocol; sign-off waits rather than counting fewer testers |
| Smoke flake blocks deploy | Smoke non-blocking until its flake rate is measured; seeded tests only in `npm test` |
| A bad build on the phone | Flag kill switch, no revert needed; SW second-launch instruction |
| Names resemble other games | One list, denylist and charset tests before content lands |

## 9. Owner questions

See SPEC §13. **Sent together on Inc 1 day 1 (11-29):** Q1 (ship the 46 generated icons? — needed by Inc 1
integration; default no), Q2 (the boss carries the first-Legendary guarantee by play time — needed by Inc 3 W0;
default yes, and ROADMAP C8 is reworded only after an answer), Q4 (testers' devices — needed by Inc 4; both
supported), Q5 (who the ≥ 5 testers are, their dates and whether one has a 6.1" iPhone — names and dates needed by
the Inc 3 integration, 12-16). **Inc 3:** Q3 (named items on tier-I bases with scaled gates — default yes).

## 10. Revision log

| Rev | Date | Change |
|---|---|---|
| r1 | 2026-11-28 | First plan: 5 increments with phone dates and budgets, W0 deltas, per-increment exclusive file ownership, contract-first tables, verification steps, 2-minute-friendly owner protocol, M1 closure track, cut lists |
| r2 | 2026-11-28 | Spec review r2 (SPEC §16). W0 split into W0a (day 1: every contract and stub a day-2 stream needs, incl. `ProfileService`, `RoomStart`/`startCourtyard`, `InteractableView`, item stats/estimate/interesting stubs, UiCallbacks for probe/storage/metrics, `ButtonKind`/`PressKind` `'bag' \| 'loot'`, the two broken tests, the arch allowlist) and W0b (days 2–3: doc write-backs, `content-names`, CI smoke job); `estimate`/`isInterestingRare` moved to C, `content-docparity` to Inc 2 (A); ownership fixed for `enemies/factory.ts` and `tests/enemies.test.ts` (B), `tests/balance/{bots,runner}.ts` (B), `DeviceTestsPanel.ts` (E; F supplies callbacks), `index.html`/`src/style.css` (F), equip rules single-sourced in A's `equip.ts`; the loot filter and its steppers ship together in Inc 1; Inc 2 floors 12–13 rooms with `dungeon.sim` floor-time bounds, 30 templates incl. the sealed Vigil gate, `GEN_VERSION 2` for the 5 × 5 floor 3 in Inc 3 with CHANGELOG and owner note; C7 checks use the item/Forge decision definition; C4 manual tooltip checklist (lead, every increment) plus one owner check in Inc 3; C5 6.1" check in the tester round or a recorded substitution; Q2, Q4 and the new Q5 (testers, dates, 6.1" device) asked on Inc 1 day 1; remote tester protocol and C9 pass rule; tester window booked from Q5 with a conditional sign-off; profiles with key layout and an all-profile quota gate; Vigil defeat presentation, ash pits and glyph weights now defined in the spec |
| r2.1 | 2026-11-28 | W0 verification fixes: each stream's W0 stub expectations moved out of the lead's `w0-contracts` into a file under that stream's own globs; the §1.3 day-2 fixtures seeded by the lead (W0a table); `courtyard` `preview` at the tag, `on` at integration (§2.2); `manifestIcons` on (Q1 = yes); keyboard pickup `G` (F row, SPEC §4.10) |
| r2.3 | 2026-11-29 | Inc 1 fix pass: the fix-pass tests recorded (§2.8); C5's "taps bag→equip" counts the bag press (SPEC §9 r2.3); the courtyard breath and the other write-backs are in SPEC r2.3 |
| r2.2 | 2026-11-28 | Inc 1 integration: `courtyard` on after the spoils smoke pass; renamed F stub tests recorded (§2.4); `loot-urn-upgrade` added and the content-docparity Inc 1 scope noted (§2.8) |
| r2.5 | 2026-12-01 | Owner ruling: no further playtests and no dates; increments run back to back; owner playtest steps (§4.8, §5.8, §6.1 tester round) are dropped; Q2 / Q3 take their defaults; `ossuary` / `forge` `on`, `floorView` `preview`; C5 / C9 recorded as not verifiable (STATUS) |
| r2.4 | 2026-11-30 | Inc 2 W0 delta (started before 12-03 on the owner's request): §3.4 locations as built (`ENCOUNTER_VERSION` in content, `roomMap` / `floorMap` in stamp.ts, side tables in layout.ts, `weaponFeelOf` already in hero/feel.ts) and the scout-driven additions listed under the §3.4 table; floor-view go/no-go deferred to the Inc 2 sparse-floor probe (§3.6); rulings in docs/M2_INC2_HANDOFF.md |
| r2.6 | 2026-12-01 | Inc 3 W0 delta: §4.4 as done (GEN_VERSION and the 'inc3' pool deferred to B's generator commit and to the integration; the day-2 additions listed under the table); owner-ruling decisions assigned (floor-3 "Leave it?" → F / E, trapdoor re-arm → B, floor view stays preview → cut 1 taken); rulings in docs/M2_INC3_HANDOFF.md |
