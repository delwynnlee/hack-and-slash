# Milestone 2 — Increment Plan

**Status:** r1, 2026-11-28. Companion to `docs/M2_SPEC.md` (the *what*; cited as SPEC §n). This file is the
*order*, the *owners* and the *checks*. ROADMAP criteria are cited C1–C9 (ROADMAP.md M2).

## 0. Summary

| Inc | Name | On the owner's phone | Budget | The phone build delivers | ROADMAP criteria advanced |
|---|---|---|---|---|---|
| 1 | **Courtyard Spoils** | **2026-12-02** | 4 days (11-29 → 12-02) | Loot in the M1 courtyard: Common/Magic/Rare from 25 base families and 51 affix families, ground beams and labels, walk-over and gather, the bag control, inventory with 2-tap equip and compare, XP to Lv 20, hero saves, report v3, the bake probe | C4 (C/M/R), C5, C6 (hero + M1 data), C2 (cascade χ²) |
| 2 | **The Ossuary** | 2026-12-09 | 7 days (12-03 → 12-09) | Descents I–V × 3 generated floors (12–15 chambers + 1 secret each), chamber transitions, stairs, Chapel, resume in ≤ 2 s, all 46 families and 62 affix families with new hit stats, WeaponFeel, Forge Salvage + Enhance, harness v1 | C1, C6, C7 (first evidence), C4 (all randoms), C2 (rates) |
| 3 | **The Ashen Vigil** | 2026-12-16 | 7 days (12-10 → 12-16) | The boss (2 phases), 14 Legendaries + 1 Mythic with veil and reveal, pity and played-time anchors, Tears, harness v2; the floor view becomes default only if its device gate passed | C2, C3 (15 powers), C8, C4 (named) |
| 4 | **Forge and Vault** | 2026-12-22 | 6 days (12-17 → 12-22) | Glyphs depth I, sockets, Verses 1/2/3/10 and Seal, tablets, stash 6 × 48 with search, journal v1, loot filter, essentials, export/import, playtest profiles | C3 (Verses), C4 (complete), C5 (stash), C6 (stash, export, fixture chain) |
| 5 | **One More Run** | 2027-01-08 sign-off | 5 dev days + tester window (12-23 → 01-08) | No new systems: calibration from device data, tuning, 30-min dungeon soak, ≥ 5 testers, docs | C7, C9, C2 re-confirmed, every quality gate |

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
  with no-op stubs, fixtures exist, and the delta is tagged `m2-inc<N>-contracts`. Every stream branches from that tag.
- After W0 a contract module is handed to one owner (tables below). Any later change to `src/sim/types.ts`,
  `src/app/contracts.ts`, `src/sim/step.ts`, `src/input/types.ts`, `src/ui/types.ts` or `src/ui/screens/Screen.ts`
  is a written request to the lead, batched and applied by the lead (additive only).
- Hot single-owner files: `Game.ts` (F, after W0's session extraction), `UiManager.ts` (E), `Renderer.ts` (D),
  `damage.ts` / `combat.ts` / `stats.ts` (A), `enemies/ai.ts` (B), `save.ts` (C).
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

- **Title:** new card **Courtyard Spoils** (`.hc-title__spoils`, flag `courtyard: on`) with a hero chip; the lab
  card unchanged.
- **Mode:** SPEC §6.11 (area 2, 6 encounters, opening urn after encounter 1, reliquary chest after 6, Again in 1 tap).
- **Loot:** Common / Magic / Rare (`ACTIVE_POOL 'inc1'`). Bases: 25 families using existing stats — weapons 1, 3, 4,
  5, 6; helms 25–28; chests 29–32; gloves 34–36; boots 38, 39; belts 40–42; amulets 43, 44; rings 45, 46. Affixes: 51
  families — 1–3, 10–20, 22–31, 39–44, 46–58, 60–63, 65, 67, 68, 69 (43/48 need shields, so they cannot appear yet).
  TF live; pity counts; anchors drawn and stored (they resolve only in the Ossuary). Grave Ash and Oath Embers.
- **All 46 base and 62 affix families are authored as data in Inc 1** (pool-gated), so the doc-parity test checks
  every number from day one.
- **Hero:** created on first entry; Lv 1–20 XP curve; +12/+2/+1 growth; all four abilities; starter Rusted Greatsword.
- **Inventory:** SPEC §7.4 (bag 40, doll 10, compare, markers, Equip / Salvage / Junk / ★, Sort, Salvage junk);
  wallet line "Ash and Embers are spent at the Forge in a later build".
- **Saves:** `hc.account`, `hc.hero.<id>`; save-failure UX; reports cap. No run checkpoint yet (a killed courtyard
  run restarts; everything picked up at the last clear is kept).
- **Report v3** with loot, inventory, decisions, saves, render, prompt sections; **Dungeon bake probe** in Device tests.
- **Icons:** `ProceduralIcons`; `ManifestIcons` behind flag `manifestIcons` (default `off`; `on` only if Q1 = yes).

### 2.3 Systems by stream

| Stream | Inc 1 work |
|---|---|
| L (W0) | SPEC §2.3–2.8 contracts with stubs; session extraction; feature flags; lab rename + XP data; golden capture; boundary, content-ids, content-names tests; M1 save fixtures; CI; doc write-backs (SPEC §15); Q1 to the owner |
| A | All base and affix data (46 + 62, pool-gated), names per SPEC §3.10, `rollItem`, cascade, TF, eligibility gates, `itemStatLines`, `itemModifiers`, `describe`, `estimate` (Strike/Toughness), equip rules, `isInterestingRare`, ledger, pity counter, anchor draws, `rollDrops`, loot runtime (sources, ground, scatter, landing, pickup, gather, magnet, filter, `pickupId`), sample fixtures, harness skeleton |
| B | `spawn.ts` extraction; room director v0 (encounter sequence, packs, waves, clear, opening urn, chest interactable, `dungeon` HUD state, `checkpointSeq`); `courtyardRoom` adapter; courtyard encounter table; `applyAreaLevel`; source registration; template parser + lint skeleton (used from Inc 2) |
| C | `src/sim/hero/**` (create, derive, loadout, xp, growth), hero parity; `src/meta/**` (profile, inventory ops, wallet, reconcile); stores `hc.account`, `hc.hero.<id>`; SaveStore write-path cache; quota guard; reports cap; `src/app/profile/**` (ProfileService, LootSink, save points, saveHealth); dev namespace |
| D | LootLayer (beams, glints, pips, labels with encounter rules, ≤ 12 + "+N", fade near controls), `Renderer.hitLoot`, urn and chest views, level-up and gather FX, `ProceduralIcons` + `ManifestIcons`, bake stats + probe |
| E | InventoryScreen + `ui/items/{tooltip,compare,grid,layout}.ts`; HUD RoomLabel, XpBar, LootToasts, LevelBanner; title card + hero chip; courtyard results with the 3-tap prompt; Loot settings tab |
| F | `CourtyardSession`; bag control (layout, TouchLayer, controller), `hitLoot` path + tap-through + `E`/gamepad/`I`; inventory pause flow; SFX recipes (loot, urn, chest, equip, level, salvage); combat intensity dungeon branch; telemetry v3 + probe wiring; Device tests additions (probe, preview features, storage); smoke "spoils" pass; CI smoke job; TEST_PLAN |

### 2.4 W0 — contract-first shared files (lands first, day 1, 2026-11-29)

| File | W0 change | Owner after W0 |
|---|---|---|
| `src/sim/types.ts` | SPEC §2.3 except the Inc 3 delta | L |
| `src/sim/stats.ts` | POOL_STATS / clamp rules for the 24 new ids | A |
| `src/core/rng.ts` | `hash32` export | L |
| `src/sim/step.ts` | hooks 6a / 7a (no-ops) | L |
| `src/sim/procs.ts` | PARTICIPANT entries for new events | A (from Inc 2) |
| `src/app/contracts.ts` | Settings keys, `ControlsView.bag`, `ItemIconProvider` | L |
| `src/input/types.ts` | `ControlId 'bag'`, `ControlLayout.bag`, `hitLoot?` | L |
| `src/ui/screens/Screen.ts`, `src/ui/types.ts` | ScreenId, UiCallbacks (all M2 callbacks, stubbed), InventoryActions, RunSummary fields, PromptAnswer | L |
| `src/ui/hud/announceQueue.ts` | HOLD_SEC entries | E |
| `src/persist/settingsSchema.ts`, `src/ui/settings/fields.ts` | rules and fields for the new keys | C / E |
| `src/audio/synth/catalog.ts` | stub recipes for all new `SfxId`s | F |
| `src/sim/items/types.ts`, `src/sim/loot/types.ts` (+ `loot/runtime.ts` no-op stub) | SPEC §3.1, §4.2 | A |
| `src/sim/dungeon/types.ts` (+ `dungeon/director.ts` no-op `updateDungeon`) | SPEC §6.5 types, `RoomStart`, `DungeonExit` | B |
| `src/sim/hero/types.ts` (+ `hero/create.ts` stub calling `createPlayer`) | SPEC §5.1, `weaponFeelOf` signature | C |
| `src/meta/types.ts` | SPEC §8.2 (HeroDoc, AccountDoc, RunDoc, StashDoc), ProfileView | C |
| `src/app/session/types.ts`, `session/LabSession.ts`, `session/SoakSession.ts`, `src/app/Game.ts` | session interface; lab and soak moved out of Game.ts, no behaviour change | F (Game.ts, Lab/Soak sessions) |
| `src/app/features.ts` | `FEATURES`, `hc.preview` opt-in, `FeatureView` | F |
| `src/sim/arena/waves.ts`, `src/sim/arena/director.ts` (victory text), `src/ui/screens/ResultsScreen.ts` (text) | "The Last Watch" / "Watch Captain" | B / B / E |
| `src/content/enemies.ts`, `src/sim/enemies/elites.ts` | XP 3/6/7/7/10, `ELITE_XP_MULT` 4 | B |
| `tests/lab-golden.test.ts` | captured **after** the rename and XP change | L |
| `tests/arch-boundaries.test.ts`, `tests/content-ids.test.ts` (+ `tests/fixtures/content-ids.json`), `tests/content-names.test.ts` | SPEC §2.1, §8.3, §3.10 | L |
| `tests/fixtures/saves/m1/**` | real M1 settings/records/reports slot strings | L (read-only after) |
| `tests/helpers/**` | additive helpers (`makeDungeonWorld`, fake LootSink, fake storage with fault injection) | L |
| `.github/workflows/pages.yml`, `package.json`, `vite.config.ts`, `vitest.sim.config.ts` | CI test step + smoke job; sim config includes new sims | L |
| Docs | SPEC §15 write-backs; STATUS reconciliation (budget approved, $0.669 spent, icons generated-not-integrated) | L |
| `public/icons/items/base/**` | only if Q1 = yes: the 46 PNGs moved from `art/` | L |

### 2.5 Workstream file ownership (exclusive writes; Inc 1)

| Stream | Owns |
|---|---|
| L | the W0 rows marked L above; all `*.md` except `TEST_PLAN.md`; `ASSET_MANIFEST.json`; `.github/**`; `package.json`; `vite.config.ts`; `vitest.sim.config.ts`; `tests/helpers/**`; `tests/arch-boundaries.test.ts`; `tests/lab-golden.test.ts`; `tests/content-ids.test.ts`; `tests/content-names.test.ts`; `tests/fixtures/content-ids.json`; `tests/fixtures/saves/m1/**`; `public/icons/**` |
| A | `src/sim/items/**`, `src/sim/loot/**`, `src/sim/stats.ts`, `src/content/items/**` except `iconManifest.ts`, `src/content/loot/**`, `tests/items-*.test.ts`, `tests/loot-*.test.ts`, `tests/content-docparity.test.ts`, `tests/fixtures/items/**`, `tests/balance/loot*.ts`. **Inc 1: no edits to `damage.ts`, `combat.ts`, `status.ts`, `abilities/**`, `player/**`** |
| B | `src/sim/dungeon/**`, `src/sim/spawn.ts`, `src/sim/arena/**` (helper move and W0 text only), `src/content/dungeons/**`, `src/content/enemies.ts`, `src/sim/enemies/elites.ts`, `tests/dungeon-*.test.ts`, `tests/enemies-area.test.ts`, `tests/fixtures/layouts/**`, `tests/fixtures/dungeonHud.ts`, `tests/arena.test.ts` (mock changes coordinated with C) |
| C | `src/sim/hero/**`, `src/content/classes/**`, `src/meta/**`, `src/persist/**` (including `settingsSchema.ts` after W0's rules land), `src/app/profile/**`, `tests/hero-*.test.ts`, `tests/xp-*.test.ts`, `tests/meta-*.test.ts`, `tests/persist-*.test.ts`, `tests/save.test.ts`, `tests/settings.test.ts`, `tests/reconcile.test.ts`, `tests/fixtures/profileView.ts`, `tests/fixtures/saves/inc*/**`, `tests/balance/curve.sim.ts`. **Inc 1: `src/sim/player/**` untouched** (the hero wraps `createPlayer`) |
| D | `src/render/**`, `src/content/items/iconManifest.ts`, `render-preview.html`, `tests/render-*.test.ts` |
| E | `src/ui/**` except `src/ui/screens/Screen.ts` and `src/ui/types.ts`; `ui-preview.html`; `tests/ui-*.test.ts` |
| F | `src/app/**` except `contracts.ts`, `session/types.ts` and `profile/**`; `src/main.ts`; `src/input/**` except `types.ts`; `src/audio/**`; `scripts/**`; `TEST_PLAN.md`; `tests/app-*.test.ts`, `tests/input-*.test.ts`, `tests/audio-*.test.ts`, `tests/telemetry*.test.ts`, `tests/platform-*.test.ts` |

### 2.6 Dependencies and order

- Day 1 (11-29): W0. Q1 sent to the owner.
- Days 2–3 (11-30, 12-01), in parallel against stubs and fixtures:
  - A: data tables → `rollItem` + `itemStatLines` / `itemModifiers` (**by end of day 2: unblocks C's starter kit
    and E's real tooltips**) → `rollDrops` → loot runtime → describe/estimate.
  - B: spawn extraction → room director v0 → courtyard adapter and encounters → `applyAreaLevel` → source registration.
  - C: hero create/derive/xp (needs only A's `itemModifiers` signature from W0) → meta ops → stores, cache, quota →
    ProfileService + LootSink.
  - D: LootLayer from fixture ground items → `hitLoot` → icons → probe.
  - E: inventory in `ui-preview.html` at 874 × 402 from fixtures → HUD → title/results/prompt.
  - F: CourtyardSession against stubs → bag control and hit path → telemetry v3 → SFX → smoke pass.
- Day 4 (12-02): integration (§1.4), deploy, owner message.
- Critical path: W0 → A roller → C hero/ProfileService → F session → smoke.

### 2.7 Acceptance checks (mapped to ROADMAP)

| Check | Criterion | Evidence |
|---|---|---|
| Tooltip snapshots for 40 fixed Common/Magic/Rare items; values, ranges, tiers exact (`itemStatLines` single source) | C4 | `tests/ui-tooltip.test.ts`, `tests/item-describe.test.ts` |
| Equip + compare ≤ 2 taps from the bag control; one-handed layout mirrored | C5 | smoke spoils pass (tap count asserted); report v3 `taps bag→equip p50 ≤ 2`, dead taps; owner device session |
| Hero and account survive reload, app kill and an update; M1 settings, records, reports load unchanged; rollback-read of M2 settings by the M1 schema | C6 (part) | `persist-*`, `persist-settings-m1`, `persist-crash`, smoke reload; device kill check |
| χ² over 100 k rolls per source matches §8.2 | C2 (part) | `tests/loot-roll.test.ts` |
| Lab unchanged | quality gate | `lab-golden`, M1 smoke passes |
| Hero parity (Lv 1 + starter = Hollow) | internal | `tests/hero-parity.test.ts` |
| A 2-minute run yields a drop and an equippable upgrade | SPEC §1.3 | smoke: opening urn Magic ▲ within 60 s of play |
| Bake probe numbers in the first owner report | SPEC §6.1 gate input | report v3 render section |

### 2.8 Tests added

A: `loot-roll`, `affix-eligibility`, `item-determinism`, `item-stats`, `item-describe`, `estimate`, `tf`,
`interesting`, `loot-runtime` (pickup radius, gather order, magnet, filter, bag full, veiled never gathered, summons
and dummy drop nothing), `loot-combat-isolation`, `content-docparity`. B: `dungeon-courtyard` (sequence, urn, chest,
clear once), `enemies-area`, `dungeon-templates` (parser skeleton). C: `hero-parity`, `hero-loadout` (property),
`xp-curve`, `meta-inventory` (2H evicts off-hand / refuses on full bag, rings, level requirement, weapon never
empty), `persist-hero`, `persist-account`, `persist-crash`, `persist-quota`, `persist-size`, `persist-settings-m1`,
`persist-savestore-cache`, `reconcile`. D: `render-loot-layout`, `render-icons`. E: `ui-tooltip`, `ui-compare`,
`ui-inventory-layout`, `ui-prompt`, `ui-hud-dungeon`. F: `input-bag-layout`, `input-tap-through`, `app-session`,
`app-features`, `telemetry-v3`, `audio-routing-m2`. L: `lab-golden`, `arch-boundaries`, `content-ids`, `content-names`.
Smoke: "spoils" pass (SPEC §12.5 #1).

### 2.9 Owner playtest (from 2026-12-02)

1. Update (§1.5) and check the build id.
2. Play **Courtyard Spoils** whenever you like; 2 minutes is enough. Tap the three answers after each run.
3. Once: Settings → Device tests → **Dungeon bake probe** (≈ 10 s, keep the phone still).
4. Once: mid-run, swipe the app away from the app switcher, reopen, check your gear is there.
5. Once per day played: Copy playtest report → paste it into the chat.
6. Optional M1 closure (§1.6).

Lead reads: taps bag→equip p50/max, dead taps, pickups by method (walk / gather / tap / tap-through), frame p95
with loot on screen, gather max frame, save max ms, bake probe ms/MB, prompt answers.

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
- **Floors:** SPEC §6.1–6.10, **chamber presentation** default; Descents I–V with fixed areas (SPEC §5.5); floor 3
  ends at the sealed Vigil gate (honest text); completing floor 3 unlocks the next Descent until the Vigil ships.
- **Templates:** 29 (SPEC §6.3). Encounters per SPEC §6.7. Secrets per SPEC §6.9 (reliquary without enemies).
  Ichor Font, chests, stairs summary with Descend / Rest, "Leave it?".
- **Death:** rise at the floor entrance (SPEC §5.6).
- **Loot (`ACTIVE_POOL 'inc2'`):** + the remaining 21 base families (2, 7–24, 33, 37) and affix families 4–9, 21,
  45, 59, 64 (66 stays unreachable); hand rules; WeaponFeel; new hit stats (SPEC §3.6); `Entity.rank`.
- **Forge v1** (Chapel, flag `forge`): Salvage and Enhance (SPEC §7.9).
- **Saves:** `hc.run.<heroId>` checkpoint; resume; genVersion/contentHash fallback; `recovered` row.
- **Floor view** (`floorView: preview`): D builds the sparse bake, edge walls, culling and room camera bounds
  behind the flag, decided by the SPEC §6.1 gate.
- Journal data recording starts (no screen yet). Floor map in the pause menu.

### 3.3 Systems by stream

| Stream | Inc 2 work |
|---|---|
| L (W0 delta, 12-03) | `ACTIVE_POOL 'inc2'`; flags `ossuary`, `forge`, `floorView`; `RunDoc` final shape; `weaponFeelOf`; `invalidateRoutes` and `roomMap`/`floorMap` signatures; ExpeditionSession skeleton; probe-data review → floor-view go/no-go recorded in STATUS |
| A | Remaining data in pool; added damage, status chances, thorns, cost reduction, potionCharges, guardPierce, knockbackTaken, damageVsElites; WeaponFeel in Grave Cleave (`graveCleave.ts`, `shared.ts`, `tuning.ts`); chest/secret/urn sources; Embers; Enhance math in `itemStatLines`; harness v1 (`loot.sim.ts`, rates and rolls/h, anchors off) and `loot-ci` |
| B | Template parser + lint + coverage; 29 templates; `generateFloor`, validate, stamp (`roomMap`, `floorMap`, `wallMask`); director: activation, doors, seal/unseal, transit, exits, interactables (chest, font, trapdoor, ladder, stairs), secrets; encounters; `invalidateRoutes`; room + LOS targeting; `rank`; `dungeon.sim.ts` (bots navigate rooms); golden layout hashes; `scripts/dungeon-dump.mjs` |
| C | `hc.run` store; checkpoint build/restore; resume pipeline; version-mismatch fallback to `recovered`; Enhance and salvage ops (account Forge stream); journal recording; Descent progress; death bookkeeping; `persist-run`, `persist-chain`; carry across swaps (`hero-carry`) |
| D | Ossuary art (tiles, slate, rock plan `OUTER_ZONE_VERSION 4`, props, portcullis, trapdoor, ladder, stairs, chest, font, door markers, unlit treatment); `wallMask` in MapView/bakeKey; bake LRU 2; 6 Revenant rig parts; **floor view** (sparse chunk bake, edge walls, buckets, culling, camera bounds) behind the flag; room/floor preview scenes |
| E | ChapelScreen, ForgeScreen (Salvage, Enhance), Descent picker, stairs summary, "Leave it?", FloorMapScreen, expedition results with prompt, RoomLabel dungeon mode, recovered row, "Not saved" seal |
| F | ExpeditionSession: chamber transitions (fade 160/220 ms, `launchWorld` keeping the clock), stairs/trapdoor/ladder, Rest/Continue, death flow, resume within 2 s, save triggers at `checkpointSeq`; floor-view session variant; SFX (doors, trapdoor, stairs, font, forge); telemetry room logs, swap/bake ms, resume time; smoke "ossuary" pass; smoke job becomes required if Inc 1 flake rate < 1/20 |

### 3.4 W0 delta — contract-first shared files (12-03)

| File | Change | Owner after |
|---|---|---|
| `src/content/items/pools.ts` | `ACTIVE_POOL = 'inc2'` (one line, lead) | A |
| `src/app/features.ts` | `ossuary: 'preview'` (→ `on` at integration if green), `forge`, `floorView: 'preview'` | F |
| `src/meta/types.ts` | `RunDoc` final; `ExpeditionStats` | C |
| `src/sim/dungeon/types.ts` | `roomMap`, `floorMap`, `dungeonLayout`, `RoomStart`, `PresentationMode` | B |
| `src/sim/hero/types.ts` | `weaponFeelOf(e): WeaponFeel` | C |
| `src/sim/enemies/route.ts` | `invalidateRoutes(map)` export (stub) | B |
| `src/app/session/ExpeditionSession.ts` | skeleton | F |
| `tests/fixtures/layouts/*.json` | 3 authored floors for D/E/F before B's generator lands | B |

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

- Day 1 (12-03): W0 delta. Lead reviews the bake-probe data from the owner's Inc 1 reports: if the floor-view
  numbers miss the gate by > 2×, D drops the floor view to M3 now and spends Inc 2 on chamber polish.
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
| Seeds 1–20 × 3 floors × Descents I and V valid, connected, exactly 1 secret, reachable only via its trapdoor; 1 000- and 10 000-seed sweeps, 0 fallbacks; golden layout hashes | C1 | `dungeon-gen`, `dungeon-gen.sim`, `dungeon-templates` (lint + coverage), `dungeon-secret` |
| Resume after app kill, reboot and update returns to the same chamber within 2 s; a resumed room never re-drops; version mismatch falls back safely | C6 | `dungeon-resume`, `persist-run`, `persist-crash`, `persist-chain` (Inc 1 fixtures); smoke reload; device kill + reboot |
| A 5-minute floor offers a decision; harness proxy ≥ 80 % of floors have a decision candidate | C7 | report v3 decision log from the owner's floors; `loot.sim` proxy |
| All 46 families and 62 affix families roll and show exact tooltips | C4 | `item-describe` snapshots extended; `affix-eligibility` over all categories |
| Rolls/h, Rare/h, Legendary-eligible rates measured from real floors | C2 (part) | `docs/LOOT_REPORT.md` v1 |
| Lab unchanged after the damage pipeline changes | gate | `lab-golden`, `npm run sim` TTK 54/54 |
| Floor-view gate measured | SPEC §6.1 | report v3 from a preview session |

### 3.8 Tests added

B: `dungeon-gen`, `dungeon-director` (activation, seal when tiles clear, unseal, `roomCleared` once, route cache
invalidated on door change, no live foe outside the active room), `dungeon-secret`, `dungeon-templates`,
`dungeon-resume` (B part), `targeting-room-los`, `dungeon-gen.sim`, `dungeon.sim`. A: `hit-added-damage` (no RNG
draw), `hit-status-chance` (draws only when > 0), `thorns`, `cost-reduction`, `potion-charges`, `guard-pierce`,
`weapon-feel` (greatsword = M1 numbers exactly), `loot.sim` v1, `loot-ci`. C: `persist-run`, `persist-chain`,
`hero-carry` (vitals, cooldowns across swaps), `meta-forge` (enhance cost table +1…+10, never fails, +3 %/level;
salvage yields). D: `render-rockplan`, `render-mapkey` (wallMask: a rebake during a sealed fight keeps doors as
doors), `render-sparse-plan` (≤ 16 live chunks for 50 seeds), `render-walls`. E: `ui-chapel`, `ui-forge`,
`ui-floormap`. F: `app-expedition` (transitions, Rest/Continue, death), `telemetry-rooms`. Smoke: "ossuary" pass.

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

- **The Ashen Vigil** (SPEC §6.12): antechamber + boss chamber on floor 3; 2 phases; choir; ember lanes; boss bar;
  phase checkpoint; first-kill rewards; next Descent unlocked by the kill.
- **Named items (`ACTIVE_POOL 'inc3'`, flag `named`):** all 14 Legendaries + Armour of the Last Martyr per SPEC §3.7,
  veiled beams, the reveal ceremony (heavy haptic inside the tap), Martyr's Tears.
- **Pity and anchors live** (SPEC §4.5–4.6); harness v2 tuned to C2.
- **Device tests → "Try a Legendary reveal (not saved)"**: an in-memory hero, one veiled drop, report flag "debug drops".
- Floor view becomes default only if its gate passed in Inc 2 (else it stays `preview` or is cut to M3).

### 4.3 Systems by stream

| Stream | Inc 3 work |
|---|---|
| L (W0 delta, 12-10) | SPEC §2.3 Inc 3 delta (`boss_vigil`, `DamageSpec.fromStatus`, `bossPhase` events), `src/sim/hitHooks.ts` signatures + no-op stub, `src/sim/items/powers/{index,kit,clock}.ts` types, `fields.ts` / `stealth.ts` stubs, flags `vigil`, `named`, `ACTIVE_POOL 'inc3'`; Q2/Q3 confirmations |
| A-lead | `hitHooks.ts` wired into `damage.ts` / `combat.ts` (outgoing, incoming, commit, lethal; preview purity), `fields.ts`, `stealth.ts`, `PowerClock`, `kit.ts`, `installPowers`, ability params in `reapingGale.ts` / `earthsplitter.ts` / `graveCleave.ts`, named-item data + selection, pity, anchors, harness v2 + tuning |
| A1 | Penitent's Coil, Gravewalker's Treads, The Last Bastion, The Sanguine Pact, Pyre-Penitent's Grasp |
| A2 | Ninefold Hunger, Oath of the Storm-Sworn, Mantle of the Ceaseless Gale, The King's Betrayal, Toll of the Last Vespers |
| A3 | Girdle of the Drowned Monarch, The Listening Heart, Reliquary Helm of the Iron Saint, Faultline, Armour of the Last Martyr |
| B | Boss def + `boss_vigil` behaviour, director script (phases, choir, lanes, transition, view-box rule), antechamber + arena templates, phase checkpoint data, boss data test, `boss.sim` (TTK), AI reads `stealth.isUnseen`, reliquary keeper packs |
| C | Ledger persistence (pity, anchors, firsts), boss phase in `RunDoc`, Tears in the wallet, `powerCooldowns` carry, journal named/boss data, `curve.sim` (Vigil TTK target with growth) |
| D | Boss presentation (crest, cape, ember blade, visScale 1.6), brazier rekindle, lane telegraphs, brazier dimming, veiled beams and reveal FX, power FX (thunder, motes, rift, eruption), floor-view default switch if gated |
| E | BossBar, reveal banner and toast, Legendary tooltip (power text, ranges, cooldowns, lore), Device-tests reveal button, results "best find" |
| F | Boss session flow (seal, phase resume, defeat retry), boss audio (bell, phase, choir), reveal audio + heavy haptic in the tap path, telemetry boss and loot timings, smoke "vigil" pass |

### 4.4 W0 delta — contract-first shared files (12-10)

| File | Change | Owner after |
|---|---|---|
| `src/sim/types.ts` | `EnemyBehaviour 'boss_vigil'`, `DamageSpec.fromStatus` | L |
| `src/sim/hitHooks.ts` | SPEC §3.8 signatures, no-op implementation | A-lead |
| `src/sim/items/powers/{index,kit,clock}.ts` | `PowerImpl`, `PowerInstallCtx`, `PowerClock` types; empty registry | A-lead |
| `src/sim/items/powers/<id>.ts` × 15 | empty `PowerImpl` stubs, one per file | A1 / A2 / A3 per §4.3 |
| `src/sim/fields.ts`, `src/sim/stealth.ts` | stubs | A-lead |
| `src/content/items/pools.ts`, `src/app/features.ts` | `'inc3'`; `vigil`, `named` | A / F |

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
- Days 5–6: A-lead harness v2 once powers (eligibility) and the boss source exist; tuning per SPEC §4.13 knob order.
- Day 7 (12-16): integration, deploy.
- Critical path: hooks → powers → harness tuning.

### 4.7 Acceptance checks

| Check | Criterion | Evidence |
|---|---|---|
| 1 000 simulated players: first interesting Rare P50 17–23 min, first Legendary P50 46–62 min, P10/P90 within ±15 %; pity < 12 % of Legendaries | C2 | `docs/LOOT_REPORT.md` v2, `loot-ci` |
| Each of the 15 powers: trigger, each ICD, ICD across swap/unequip/resume, recursion guard, clean unequip | C3 | `tests/powers/<id>.test.ts` × 15, `powers-safety`, `hit-hooks` |
| Every Vigil attack ≥ 10 damage telegraphed, wind-ups ≥ 0.45 s, heavies ≥ 0.8 s, no heavy outside the view box; first-kill Rare anchor and the Legendary anchor fire once | C8 | `boss-data`, `boss-script`, `anchors`; owner Vigil attempt |
| Named tooltips show power values, ranges, every cooldown, lore | C4 | `item-describe` named snapshots |
| Vigil TTK 80 ± 20 s skilled bot on-curve | SPEC §6.12 | `boss.sim`, `curve.sim` |

### 4.8 Owner playtest (from 2026-12-16)

1. Update; check the build id. Reply to Q2/Q3 if not yet answered (one line each).
2. Play Descent I through to the Vigil whenever you have ~20 minutes, or floor by floor with Rest.
3. Once: Settings → Device tests → "Try a Legendary reveal (not saved)" — tap the veiled relic.
4. Copy the report once per day played. Optional M1 closure.

Lead reads: boss phase times, hits taken by attack with telegraph counts, deaths and causes, reveal timing, first-Legendary time.

### 4.9 Cut list (in order)

1. Floor-view default switch (stays preview). 2. Mythic beam and halo art (procedural fallback beam). 3. Power FX
polish for 5 powers (numbers and tests never cut). 4. Boss death cinematic. 5. Reliquary keeper packs.

---

## 5. Increment 4 — "Forge and Vault" (phone 2026-12-22)

### 5.1 Goal

Build-crafting and storage: glyphs, sockets, Verses and the seal decision; the stash; the journal; the filter.

### 5.2 Content

- Glyphs depth I drop (SPEC §4.1 rates; Kindre/Vael × 1.5, Verse-required × 2); glyph pouch; socket/unsocket.
- Verses 1, 2, 3, 10 and **Seal** (SPEC §3.9); tablets in secret rooms (the Charred Psalter guaranteed per SPEC
  §3.9); discovery by experimentation; essentials (SPEC §4.7).
- Stash 6 × 48 (+ 7th tab at 50 % journal) with search; Journal v1 (denominator 138); loot filter (SPEC §4.11).
- Export/Import save (Device tests); playtest profiles `hc.p<n>.` (Owner + Tester 1–3) for Q4.
- `ACTIVE_POOL 'inc4'`; flags `glyphs`, `stash`, `journal`.

### 5.3 Systems by stream

| Stream | Inc 4 work |
|---|---|
| L (W0 delta, 12-17) | `StashDoc` final, profile id contract (`ProfileId`, key prefix rule), Verse/glyph pool, flags, `ACTIVE_POOL` |
| A | Glyph data and drops, socket bonuses by slot class in `itemStatLines`, Verse eligibility, 4 Verse powers + tests, essentials |
| B | Tablet sockets in secret templates, tablet interactable, Psalter placement rule; cut-first: ash-pit hazard tiles |
| C | Stash store and ops, socket/unsocket/seal ops, journal ops and completion, reconcile across stash moves, export/import, profiles namespace, `persist-stash`, quota with the stash |
| D | Glyph icons, seal and socket FX, tablet view, rarity frame polish |
| E | StashScreen (search chips), Forge Socket/Seal tabs (checks list, irreversible warning), JournalScreen, filter settings UI, glyph pouch tab |
| F | Wiring (Chapel → stash/journal), export/import (Device tests), profile picker in Device tests, smoke "forge/stash" pass |

### 5.4 W0 delta — contract-first shared files (12-17)

| File | Change | Owner after |
|---|---|---|
| `src/meta/types.ts` | `StashDoc`, journal shapes final, `ProfileId` | C |
| `src/sim/items/types.ts` | `VerseDef`, `GlyphDef` final (already typed) | A |
| `src/ui/types.ts` | `UiCallbacks` export/import + profile picker | L |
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
| Stash usable one-handed: select → To stash/To bag in 2 taps | C5 | smoke forge/stash pass; owner session |
| Stash, journal survive kill/reboot/update; export → import round-trip; every earlier fixture loads | C6 | `persist-stash`, `persist-chain`, `persist-crash` (stash moves), quota |
| Filter never hides a max-socket Common | ITEM_DESIGN §9 | `loot-filter` |

### 5.8 Owner playtest (from 2026-12-22)

1. Update; check the build id.
2. Once (≈ 5 minutes, one hand): at the Chapel Forge, salvage junk, enhance an item, socket two glyphs, seal a Verse
   if you have the set (the warning is real: sealing cannot be undone in this version), move an item to the stash and back.
3. Answer Q4 (testers' devices) if not yet answered.
4. Copy the report. Optional M1 closure.

### 5.9 Cut list (in order)

1. Stash search (tabs only). 2. Journal bestiary tab. 3. Ash-pit hazards. 4. Export/Import UI. 5. 7th stash tab.

---

## 6. Increment 5 — "One More Run" (2026-12-23 → 2027-01-08)

### 6.1 Goal and content

No new systems. Calibrate, tune and validate with people.
- Calibrate `lootPace.ts` from report v3 room/floor times (owner + testers); re-run `loot.sim`, `curve.sim`, `boss.sim`; tune data only.
- 30-min dungeon soak at Medium (soak tooling with an Ossuary autoplay).
- Tester round: ≥ 5 testers (Q4), fresh profile each, 30–45 min un-coached; the observer logs only unprompted
  "one more run" remarks, verbatim; report v3 records prompt answers and "chose Again".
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
| ≥ 80 % of logged floors contain a decision; harness proxy ≥ 80 % | C7 | report v3 decision logs, LOOT_REPORT |
| ≥ 70 % of ≥ 5 testers say "one more run" unprompted | C9 | PLAYTEST_LOG tester entries |
| Loot percentiles still within ±15 % after calibration | C2 | LOOT_REPORT v3 |
| 30-min Medium dungeon soak: no throttling verdict, 60 fps check | perf | soak report |
| Every quality gate (1–6); no open P0/P1 | gate | STATUS |

### 6.4 Schedule and cuts

12-23 → 12-29 calibration and tuning (2 integrations: 12-26, 12-29); 12-30 → 01-07 tester window; 01-08 sign-off.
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
| Item lost or duplicated | Keyed drops, killed spawns, destination-before-source writes, reconcile, fault-injection tests |
| Area scaling makes heavies lethal | +12/+2/+1 growth, curve harness band 25–45 %, elite `damageMore` first lever |
| Storage quota or a failing save | Split docs, reports cap, quota gate, save-failure UX |
| Game.ts bottleneck | Session extraction in W0; new modes in new files |
| Smoke flake blocks deploy | Smoke non-blocking until its flake rate is measured; seeded tests only in `npm test` |
| A bad build on the phone | Flag kill switch, no revert needed; SW second-launch instruction |
| Names resemble other games | One list, denylist and charset tests before content lands |

## 9. Owner questions

See SPEC §13: Q1 (ship the 46 generated icons? — by Inc 1 integration; default no), Q2 (Vigil carries the
first-Legendary guarantee after 45–75 min — by Inc 3; default yes), Q3 (named items on tier-I bases with scaled
gates — by Inc 3; default yes), Q4 (testers' devices — by Inc 4; both supported).

## 10. Revision log

| Rev | Date | Change |
|---|---|---|
| r1 | 2026-11-28 | First plan: 5 increments with phone dates and budgets, W0 deltas, per-increment exclusive file ownership, contract-first tables, verification steps, 2-minute-friendly owner protocol, M1 closure track, cut lists |
