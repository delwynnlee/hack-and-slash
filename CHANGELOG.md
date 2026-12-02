# Changelog

All notable changes to Hollow Covenant. Dates are build dates; "headless" means checked in headless
Chromium with software WebGL, not on an iPhone. Nothing listed here has been tested on a physical
iPhone yet unless it says so.

## 2026-12-02 — The Ashen Vigil

Increment 3 shipped from `main` at `2c0ff5a`. [GitHub Pages deployment](https://github.com/delwynnlee/hack-and-slash/actions/runs/46883212853/job/143467946081)

- The Ossuary's third floor now leads through an antechamber into the two-phase Vigil fight. Death and Continue
  restore the hero's vitals from the start of the phase. The first kill grants two Martyr's Tears. The far gate
  leads to victory and asks before abandoning Rare+ items elsewhere on the floor.
- Fourteen Legendary relics and the Mythic Armour of the Last Martyr have working powers. Equipping and removing
  an item updates combat immediately in the Courtyard and Ossuary. Cooldowns persist through room changes and
  saved expeditions. Settings → Device tests offers Legendary and Mythic reveals with a temporary hero.
- The release enables `vigil` and `named`, selects loot pool `inc3` and uses generator version 2. On Continue,
  an older generator-version checkpoint restarts at the regenerated floor's entry, with eligible rescued drops sent
  to Recovered. Disabling the Vigil returns a saved arena hero to the antechamber.
- Kill receipts handle interrupted saves and repeated kill-booking calls for the same expedition. The expedition
  report records the boss fight, and the presentation adds boss, field and item-reveal sound and feedback.
- The loot simulation met the first-Rare and first-Legendary timing bands. The floor decision proxy measured
  41.6% against its 80% target and carries into Increment 5. [Loot report](docs/LOOT_REPORT.md)

## [m2-inc3 contract step W0] — 2026-12-01 — M2 Increment 3 "The Ashen Vigil", W0 delta

Contracts, documented stubs and fixtures for Increment 3 (docs/M2_PLAN.md §4.4; hand-off docs/M2_INC3_HANDOFF.md, rulings
R1–R18), on top of Inc 2 as merged and the lead's owner-ruling edits of 2026-12-01 (`ossuary` and `forge` on, the floor
view preview). At the W0 revision, `vigil` and `named` were off, the loot pool was `inc2` and the generator version was 1.
The following entries describe that contract step.


### Added
- Sim contract (SPEC §2.3 Inc 3 delta): enemy behaviour `boss_vigil` (a stub that holds its ground), `DamageSpec.fromStatus`,
  the boss bar's `DungeonHudState.boss`, FxEvents `boss` (enter / phase / defeated) and `power` (thunder, mote burst,
  eruption, rift), the `bossPhase` game event, two stub sounds (`boss_choir`, `ember_lane`).
- Legendary power infrastructure (SPEC §3.8): `sim/hitHooks.ts` (hit / cost hooks, ability parameters, the per-power
  registrar — registered but not yet consulted by the damage pipeline), `sim/items/powers/` (the install contract, the
  per-hero PowerClock carried across worlds through `HeroCarry.powerCooldowns`, the helper kit, the registry wired to 15
  power files that install nothing yet), `sim/fields.ts` (ground fields for ember lanes, rifts and motes; listed and
  expired, no damage yet; a no-op step-6 hook) and `sim/stealth.ts` ("unseen"; bosses ignore it).
- Loot: `LootContext.pool` and `worldLootPool` gate named drops per world on the `named` flag; the
  `LEGENDARY_ANCHOR_MODE` record (`'playedTime'`, owner Q2's default).
- The Vigil (B): boss ids, texts and presentation timings (`content/dungeons/ossuary/boss.ts`), the 5 × 5 floor-3 grid
  constant and `VIGIL_GEN_VERSION`, `RoomStart.vigil` (the flag; unset = the sealed gate), `RoomInstance.vigil` (boss
  start, choir alcoves), an authored 5 × 5 Vigil floor with the antechamber and the 2 × 2 arena (B's floor-3 fallback).
- Flow (C, E, F): `recordBossPhase`, `recordBossDeath` (a death in the arena retries at the phase start), `vigilKillProgress`,
  the optional `ProfileService.recordVigilKill`; `UiCallbacks.onTryReveal` (Device tests → "Try a reveal", stubbed);
  `StairsSummary.runEnd` (floor 3's end asks "Leave it?" like the stairs — lead decision, owner ruling item 5).
- Fixtures and helpers: 15 named items (one per named def), Vigil HUD states, the Vigil floor JSON, a frozen real Inc 2
  floor-3 save (`tests/fixtures/saves/inc2/profile-floor3.json`), `tests/helpers/powers.ts`. One `*-inc3-w0-stubs` test per
  stream and one `tests/powers/<file>.test.ts` per power pin every documented default.

### Decisions recorded
- `GEN_VERSION` 2 lands with B's 5 × 5 generator, not at W0. **When it lands, a saved expedition from the previous build
  restarts at its floor's entry (any floor, not only floor 3): items left on that floor's ground move to Recovered;
  nothing you carry is lost** (pinned now against the frozen floor-3 save).
- The trapdoor re-arms only after the hero leaves the room (owner ruling item 6; B, Inc 3). The floor view stays preview
  (owner ruling item 7), so the floor-view default switch is cut. ROADMAP C8 gains the played-time *M2 note* (Q2 default).

### Tests changed
- `audio-w0-stubs` (29 M2 sound ids, 6 stubs) and `audio-synth` (the exhaustive SfxId list) for the two new ids;
  `w0-contracts` gains the Inc 3 lead block. No frozen fixture, snapshot or golden hash changed.

### Constants (SPEC §14)
- None bumped: `ACTIVE_POOL` 'inc2', `GEN_VERSION` 1, `ENCOUNTER_VERSION` 1, `FEATURES.vigil` / `named` 'off' (all
  unchanged; `VIGIL_GEN_VERSION` 2 and `NAMED_POOL` 'inc3' introduced as the values they will take).

### Verification
- `tsc` clean; Vitest 231 files, 2 997 tests (6 skipped, 5 todo) on 2 consecutive runs; `npm run build` passes. Lab
  golden and arch-boundaries unedited and green. Not run (not required at W0): `build:single`, `npm run sim`, smoke.

## [m2-inc2 integrated] — 2026-12-01 — M2 Increment 2 "The Ossuary", streams A–F integrated, QA and fix round

The six Inc 2 streams (A items and loot, B dungeon generator and director, C hero / meta / persistence, D render,
E UI, F session shell / audio / telemetry / smoke) built against the W0 contracts, each reviewed and fixed on its own
branch, then merged and wired by the lead, then put through an integrated adversarial QA round (7 reviewers, each
checked by a skeptic: 32 findings confirmed, ~22 distinct, 6 major, none critical), a fix round in which every fix was
verified again by a skeptic, and a final whole-tree check (QA probes re-run, cross-module invariants over 96 walked
expeditions, a cross-branch critic) whose findings were fixed and verified the same way. **The Ossuary, the Forge and the floor view stay `preview`** (Device tests → Preview
features): a normal player sees only the courtyard changes listed below. Merged to `main` and deployed on the owner's
request (2026-12-01); nothing here has been on the iPhone yet. This supersedes the W0 entry's "no effect until stream A's Inc 2 work" sentence: those stats are live now.

### Changed (visible in the courtyard, with the preview flags off)
- **Per-weapon feel:** Grave Cleave takes reach, arc, stagger, move speed and hit-stop from the equipped weapon's family
  (`weaponFeelOf`); the starter greatsword keeps the M1 numbers exactly (lab golden unchanged).
- **The new hit stats work:** added damage, bleed / poison / burn chances, thorns (no attacker sustain from reflected
  hits), Rage cost reduction ("−3% Rage cost of abilities"), guard pierce, damage vs elites, knockback taken, potion
  charges. Each has a consumer and a test.
- **Worn gear on the rig:** the Revenant draws six worn-gear parts from the equipped bases; "armored" metal sparks only
  for iron chests and the tier plates (cloth, hide and rags no longer spark).
- **Title:** the courtyard and Ossuary cards are grouped (`.hc-title__modes`); the Descend card appears only with
  `ossuary` on.
- **Bestiary:** courtyard kills are recorded into the account journal (a save-content addition; no schema change).
- **Two-press confirms ignore a double tap** (fix round): a second press within 400 ms of arming no longer confirms
  (Pause Abandon, Inventory Salvage / Junk all, Settings restore, and the new Chapel / Forge / title cards).
- **Props against walls:** walking along a wall into a solid prop flush against it now rounds the prop on the room side
  instead of stopping dead; a prop wedged in a corner is still a dead end where the hero rests (no shuttling). The plain
  slide is bit-identical to M1 (lab golden and TTK unchanged).

### Added (reachable only with the `ossuary` / `forge` / `floorView` preview flags)
- **Expedition loop:** title → Chapel (Descent I–V picker, Continue, Inventory, Forge, last-expedition footer, save
  health) → Descend → three generated floors → stairs summary ("Leave it?" when Rare+ is left behind) → Descend or Rest
  at the Chapel → floor 3 ends at the sealed Vigil gate (the boss is Inc 3) → expedition results with the 3-tap prompt.
- **Generator (B):** `generateFloor` (SPEC §6.5/§6.6) from 30 Ossuary templates, 12–13 regular rooms, role quotas,
  exactly one secret reliquary reachable only through its trapdoor, the floor-3 gate; 10 000-seed sweep with 0 fallbacks.
- **Room director (B):** activation, seal only once bodies clear the doors, encounters and budgets (`ENCOUNTER_VERSION`
  1), unseal, clear once, the opening urn, bone-coffer chests, the Ichor Font, trapdoor (revealed by a slam) and ladder,
  stairs, gate, death. Room + line-of-sight targeting.
- **Loot (A):** Ossuary drop sources (kills, elites with Embers, chests, the secret's 2 Magic + Ember, the opening urn, the
  Rare gate at area 4), `settleLoot` at every swap, Enhance math (+3 %/level). Played-time anchors stay off in Inc 2.
- **Persistence (C):** the `hc.run.<heroId>` store (A/B slots, checksum fallback, repair, two-instance refusal, newer-
  build protection), expedition resume (exact / replan / shifted / stale with item rescue), frame-spread checkpoints,
  death bookkeeping, Descent progress, Forge Salvage and Enhance (banked wallet only), `HeroDoc.lastExpedition`
  (optional field, no AccountDoc bump).
- **Render (D):** Ossuary tiles, slate, rock plan v4, props, portcullis, trapdoor, ladder, stairs, font, gate (procedural
  art), interactable views keyed `(kind, id, roomId)`, chamber bake LRU 2 within 48 MB, the floor view (sparse chunk bake,
  streaming, culling, unlit rooms) and the sparse-floor probe.
- **UI (E):** Chapel, Forge (Salvage, Enhance with exact quotes), stairs summary and "Leave it?", floor map (seen rooms
  only), expedition results, Ossuary room label, recovered items, the "Not saved" seal.
- **Shell (F):** `ExpeditionSession` (160/220 ms fades with the swap in the black, Rest / Continue, death and rise,
  floor-view variant), expedition routes, transition frame booking, report v3 expedition sections, 8 procedural SFX
  (placeholders), the smoke "ossuary" pass.

### Fixed (integration, the QA fix round and the final check; all on preview devices unless "courtyard" is said)
- **The opening urn** (SPEC §1.3's 2-minute guarantee) was never placed on ~30 % of expeditions: a transit room's 1–2
  stragglers counted as the first sealed-encounter clear. Only sealed encounters count now; a spent urn is never listed
  again after a crash.
- **Rest at the stairs** wrote the floor just left into the next floor's checkpoint, so Continue started floor 2 partly
  cleared (chests open, secret revealed) — or fully cleared in the floor view. Rest now detaches the floor just left
  before the next floor's checkpoint, and the session never folds a world built for another floor into the checkpoint.
- **Expedition numbers:** the reliquary no longer counts as a chamber; results after a Continue (Rest or an app kill)
  count the whole expedition's items and currency; stairs card, results and Chapel footer name the same best find; the
  stats now count loot where it reaches the profile, so Grave Ash banked when a room is left (about 40 % of it) is no
  longer missing.
- **Loot:** currency piles of a room still being fought are banked when the world is left (door, stairs, gate, quit, app
  kill) and on a death; Loot settings changed mid-expedition hold across doors and the rise; an item in flight (gathering)
  is in the saved checkpoint.
- **Saves:** a stale second tab that turned read only kept writing the hero and account and froze the live tab's
  checkpoint — it now writes nothing; a save after a run-slot removal and a refocus keeps the sequence above every record
  another tab has seen; run slots written by a newer build lock only the expedition again (the fix above had briefly made
  them stop every save); a read-only refusal says why ("changed in another tab" vs "a newer version owns this save"), in
  the service's refusals and on the Inventory and Forge locks (`ProfileView.readOnlyCause`, an optional view member).
- **Secret:** after the ladder the hero no longer stands 0.6 u from an armed trapdoor facing through it (walking to the door it
  faced dropped it straight back in on 94 of 360 generated floors); the trapdoor re-arms only past 1.6 u, and only once the room is calm.
- **UI (courtyard too):** a quick double tap no longer confirms an armed two-press button (Pause Abandon / Quit,
  Inventory Salvage / Junk all, Settings restore, Device tests, and the Chapel's Descend over a saved expedition, which
  ended it). The stairs keep their step ("Leave it?" answered) when re-shown after a pause.
- **Report v3 / telemetry:** the Loot section, pickups and "Rare+ left" cover the whole expedition, not the current
  chamber; room rows print a bake only when one happened; floor-view and chamber bake timings are apart; LRU drops count
  chamber pairs only, from the expedition's start; the bake probe's verdict says it is the probe's part of the §6.1 gate;
  each floor's layout hash and generator fallback are logged; C7 decisions now include competing upgrades (also when found one at a time); the currency line counts what reached the
  wallet (piles banked when a room is left were missing).
- Render: floor-view interactables outside the camera view leave the depth sort (phone ≤ 300 holds: 276 with rigs);
  armored sparks only for iron chests and tier plates; the preview's `?scene=floor&room=<id>` shows that room.

### Tests and tools
- New suites since W0 (A–F): `cost-reduction`, `guard-pierce`, `hit-added-damage`, `hit-status-chance`,
  `hit-strike-resolved`, `item-enhance`, `item-stat-consumers`, `potion-charges`, `thorns`, `weapon-feel`, `loot-sources`,
  `loot-ci`; `dungeon-gen`, `dungeon-director`, `dungeon-secret`, `dungeon-resume`, `dungeon-dump`, `dungeon-run`,
  `targeting-room-los`; `persist-run`, `hero-carry`, `meta-forge`, `meta-journal`; `render-chamber-budget`,
  `render-floorview-node`, `render-fx-armored`, `render-ossuary-art`, `render-rig-gear`, `render-rockplan`,
  `render-sparse-plan`, `render-walls`; `ui-chapel`, `ui-floormap`, `ui-flows`, `ui-forge`, `ui-hud-ossuary-label`,
  `ui-recovered`, `ui-results-expedition`, `ui-stairs`; `app-expedition`, `-settle`, `-routes`, `-seams`, `-stats`,
  `app-report-inc2`, `app-transition`, `telemetry-rooms`; fix round: `ui-armed-doubletap`, `ui-inventory-competing`,
  `persist-savestore-cache`, `render-preview-dungeon`, `app-report-bakes`; final check: `ui-inventory-readonly`, and
  additions across the suites above (Rest at the floor-1 and floor-2 stairs with Continue on a fresh profile). Every fix
  carries a regression test that fails without it.
- Frozen saves: `tests/fixtures/saves/inc2/profile.json` (W0-era; resumes 'shifted' with its ground rescued under the
  real generator) and `profile-real.json` (resumes 'exact'); a presence test stops a missing fixture from skipping.
- Harnesses: `npm run sim` now walks B's real floors (dungeon.sim, dungeon-gen.sim) and counts unplanned trapdoor exits;
  loot.sim v1 / LOOT_REPORT on B's committed floor dumps and measured pace; loot-ci re-baselined on those dumps.
- Smoke: the "ossuary" pass drives the real game (door gaps, a sealed fight and clear, the urn, a slam reveal, trapdoor
  and ladder, reload through the real pagehide flush) with no PEND; only the stairs exit is still scaffolded. A walk
  stalled for 2.5 s re-plants the joystick finger, and unreached steps count as FAILs. `--port <n>` (a bare `--port` is
  an error).

### Verification
Lead, on the final merged tree: `npx tsc --noEmit` clean; `CI=true npx vitest run` ×3: 209 files, 2 888 tests passed
(5 skipped, 3 todo) on each run, loot-ci included; `npm run build` and `npm run build:single` (1 827.1 kB, gzip 567.8 kB)
pass; `npm run sim` on the QA fix round's merge (the final-check fixes touch no sim or harness code): TTK 54/54, lab
tables and `lab-golden` unchanged, `dungeon.sim` 128 / 128 floors done, unplanned trapdoor exits 3 / 1 (0 after the
ladder); `npm run smoke` 120/120 (lead, port 5180; "ossuary" 34/34 in 3 of 3 lead runs and 3 of 3 by the final-check skeptic). Nothing here has been on an iPhone.

## [m2-inc2 contract step W0] — 2026-11-30 — M2 Increment 2 "The Ossuary", W0 delta

Contracts, documented stubs and fixtures for Increment 2 (docs/M2_PLAN.md §3.4; hand-off docs/M2_INC2_HANDOFF.md). No
new mode is reachable: `ossuary`, `forge` and `floorView` are `preview` and the title shows nothing new even when opted
in. The lab is unchanged (lab golden hashes, `npm run sim` lab tables). Not on the phone.

### Changed (visible in the courtyard)
- **Loot pool `ACTIVE_POOL 'inc2'`** (SPEC §14 constant bump): Courtyard Spoils can now drop the remaining 21 base families
  (one-handers, bows, staves, wands, scepters, shields, foci, the shroud and the sabatons) and affix families 4–9, 21, 45,
  59 and 64. Several of their stats have no effect until stream A's Inc 2 work (added damage, damage vs elites, thorns,
  cost reduction, bleed / poison / guard-pierce / knockback implicits, per-weapon feel); this build is not deployed.

### Added
- Dungeon contracts (SPEC §6): the floor tile frame and id conventions, final `RoomStart`, `RoomProgress`, `RoomArrival`,
  `PresentationMode`, `DungeonVersions`, `InteractableView` door edge / neighbour / trapdoor tell, the sealed-gate marker;
  Ossuary drop keys, `chamberSeed`, `exitTarget`, the Descent area table, floor names, `ENCOUNTER_VERSION`, `GEN_VERSION`;
  `roomMap` / `floorMap` (a W0 rectangle stamp) with `dungeonLayout` / `mapDungeonInfo` / `roomIdAt` side tables;
  `generateFloor` (W0: the three authored floors); director stubs (HUD state and interactable views for Ossuary rooms,
  `roomProgress`, `cancelExit`, `takeInWorldExit`); `invalidateRoutes`.
- Three authored 5 × 4 Ossuary floors (`content/dungeons/ossuary/fallback.ts`, copied to `tests/fixtures/layouts/`) and the
  20-entry loot-ci layout set.
- Expedition checkpoint: final RunDoc v1 and ExpeditionStats shapes, `meta/expedition.ts` (new doc, checks, room start,
  checkpoint, death, next floor, shift, replan, rescue), `meta/forge.ts` (Enhance costs; Enhance itself still refuses),
  the `hc.run.<id>` key; optional ProfileService and ProfileView members for expeditions, the Chapel and the Forge.
- Loot and items: `LootInit.groundCap`, `settleLoot` (stub), the floor ground merge (`sim/loot/snapshots.ts`),
  `refillPotions`, `enhancePreview`, `ENHANCE_COSTS`; `heroEquipmentVisuals` (stub).
- Render / UI / shell: `staticSolid`, `BakeStats` fields, `BakeProbeResult.floorGate`, `streamChunks` and
  `markTransitionFrame` (stubs); `ScreenId 'stairs'`, `onStairsDescend` / `onLeaveIt` / `getFloorMap` callbacks (stubs),
  `UiManager.showChapel` / `showStairsSummary` (stubs), `Settings.lastDescent` (hidden, additive; settings stay version 1);
  optional SessionHost fade / suspend / Chapel members; the `ExpeditionSession` skeleton; two stub SFX (`trapdoor_hollow`,
  `room_bell`).
- Fixtures and helpers: 11 Inc 2 sample items, sample RunDocs, Chapel / recovered profile views, expedition UI inputs,
  Ossuary HUD states, `makeChamberWorld`. One `*-inc2-w0-stubs` test per stream pins every documented default.
- Architecture rule: `src/meta` may import the pure `sim/loot/snapshots.ts` (purity checked like `ledger.ts`).
- Frozen ids (additions only): storage key `hc.run.<id>`, settings key `lastDescent`.

### Fixed (W0 review, before the tag)
- **Bag compare (visible in the courtyard):** shields and other off-hands, which now drop, showed a green ▲ although Equip
  refuses them under the two-hander every hero wears, and a newer one took the bag preselection from the urn's ▲. An
  off-hand refused under a two-hander now compares as "same" (no marker; deltas and the refusal still shown), and the
  bag control preselects an item Equip accepts before any it refuses (also a newer level-unmet ▲).
- Expedition checkpoint bodies (`meta/expedition.ts`, no behaviour reachable yet): leaving a room uncleared keeps its
  kills (they were lost, so dead stragglers came back); a floor-view checkpoint replaces the saved ground with the floor
  world's (it listed every other room's items twice) and moves the checkpoint to the room the hero is in, with that
  room's kills. `RoomProgress` gains `arrival` / `fromDoor` / `presentation` and its `rooms` lists every room a floor
  world entered.
- Interactable identity is `(kind, id, roomId)`: a floor world lists both sides of a door under one edge id. The
  'interact' FxEvent and the `interacted` event gain an optional `roomId` (additive).
- The authored floor 2's elite room had 7 escort threat (SPEC §6.7: 6) and cost 15 for a budget of 14: one husk removed
  (`fallback.ts`, `tests/fixtures/layouts/floor2.json`).
- Docs: SPEC §8.2 no longer says a stale RunDoc is checked "on every load" (the kill switch), §2.1 lists
  `sim/loot/snapshots.ts`; the hand-off no longer tells stream A to edit E's `ui-tooltip` test.

### Tests changed
- Pool contents, not behaviour: `item-affix-eligibility` "the active pool" now pins Inc 2's contents; the 40 fixed items
  of `item-describe` and `ui-tooltip` roll with `pool: 'inc1'`, so their snapshots are unchanged.
- New contracts: `w0-contracts` (flag values), `audio-synth` and `audio-w0-stubs` (two SFX ids), `reconcile` (the final
  RunDoc literal), `m1-save-fixtures` (`lastDescent` among the M2 settings keys).
- W0 review fixes: `meta-view` (an off-hand under the starter two-hander), `ui-inventory-layout` (the preselection's fixture
  case now expects the older ▲ chest Equip accepts — the fixture's newest ▲ helm requires Lv 9 — plus two new cases);
  `tests/fixtures/profileView.ts` (the shield row follows the rule); the `*-inc2-w0-stubs` files of B and C (identity,
  budgets, kill folding, floor-view checkpoints).

### Constants (SPEC §14)
- `ACTIVE_POOL` 'inc1' → 'inc2'; `GEN_VERSION` 1 and `ENCOUNTER_VERSION` 1 introduced; `FEATURES.ossuary`, `forge`,
  `floorView` 'off' → 'preview'.

### Verification
- `tsc` clean; Vitest 156 files, 1 933 tests (2 skipped, 4 todo) on 3 consecutive runs after the review fixes (1 924
  before them); both builds pass (single file 1 571.4 kB); `npm run sim` (before the review fixes, which touch no sim code)
  reproduces the lab tables of docs/SIM_REPORT.md, TTK 54/54. Smoke not run (not required at W0).

## [Unreleased — owner report 1] — 2026-11-29 — fixes from the first M2 iPhone session

The owner played build 2066288 on the iPhone and reported two bugs; both are fixed and checked headless at the
phone's size and safe-area insets with three serif fonts. Not yet re-checked on the iPhone.

### Fixed
- **Results card spillover** (PT-M2-1): on the iPhone the courtyard results labels wrapped onto two lines and the
  card's bottom edge cut the last row. Every label is now one line, values wrap only between their parts, the best
  find shows its rarity and wraps to at most two lines, and the card fits inside the safe area at both reference
  sizes, including with the longest item name and a wider fallback font. Currency amounts are grouped ("+1 248").
  New checks: `ui-results-fit` tests, `__hcUi.resultsCheck()` in ui-preview and four results-fit smoke checks run
  with the iPhone's insets emulated.
- **Worn items can be tapped** (PT-M2-2): a tap on an equipped item in the doll strip shows its full details and
  offers Unequip, exactly like the Worn tab; a tap on an empty slot filters the bag to items that fit it. The worn
  weapon's "never empty" note is no longer shown in warning red.

### Test tooling
- The spoils smoke pass identified "the urn's Magic" as any Magic on the ground after encounter 1; with walk-over
  and gather off, a Magic dropped by a kill could be tested instead (kill drops carry no first-runs ▲ rule), which
  failed 2 of 6 local runs. It now selects the item whose source is the urn (`lootDiag` reports each ground item's
  source). A probe through the real courtyard session (80 heroes, with and without `?forceDrop`) and 4 000 random
  ledger seeds found no urn item that misses ▲.
- The pass keeps the touch bot's hero above half life (scaffolding: it tests loot, not survival); a slow runner's
  bot died in encounter 1 in 3 of 10 runs and ended the pass early. Diagnostics added to two checks.
- On a slow runner the tap-through check could take a Common and leave the urn's Magic on the ground (CI build
  2066288, 82/83); the tap-through now prefers the urn's Magic once the label tap is done, and the Magic is picked
  up before the ▲ check if neither tap took it.
- "Hide Magics below 5" is set right after the run starts instead of after the forced-Rare and zone checks: on a
  slow runner those outlasted encounter 1, the filter was never set, and the next step timed out (1 of 3 runs).
- The between-encounter tap checks hold the sim the moment a clear is seen and re-hold it after the filter's pause
  round trip; a missed tap-through or label tap is retried once after the next clear (it failed 1 run in 5–6).

## [Unreleased — m2-inc1 fix round 2] — 2026-11-29 — M2 Increment 1: second adversarial QA

A second, independent QA round (4 reviewers, each finding reproduced or refuted by a separate skeptic) found no
critical or major bugs; 10 minor findings were confirmed and fixed, each with a regression test seen failing first
(2 claims were refuted). Not on the phone yet.

### Fixed
- The opening urn's item now shows its **name label** during its 1 s hold and can be tapped or walked over; it turns
  into a gather flight only when the hold ends. An item hidden by the loot filter during its hold is never gathered,
  and the ground cap never converts a Common already queued for gather.
- The breath heal between courtyard encounters shows the heal effect and counts as a heal; a flask refilled to full
  drops its leftover progress.
- Two app instances on one storage: when the account names a hero whose save is missing or unreadable, the second
  instance's first write is refused instead of replacing the first instance's hero.
- Results: dying between encounters or at the reliquary counts every encounter cleared ("encounter 3 of 6" after 2
  clears), matching the defeat banner.
- Report v3 "currency +N" includes the piles banked at run end (they now show their "+N Grave Ash" toast and sound).
- A malformed percent-escape in a debug link no longer stops the app from starting.
- The room label no longer runs under a long elite name in the target frame (the frame reserves the label's width
  in the courtyard; long elite names ellipsize, e.g. "Ironclad Grave K…").
- Rare tooltips: the affix list now comes right after the rarity line and the "vs equipped" line is one row, so all
  4 affixes of every Inc 1 Rare are above the fold next to a worn item at both phone sizes (measured headless).
- A loot label inside a control's touch circle now fades and cannot be tapped (a tap there used to attack).
- No per-frame map clear in the HUD's edge arrows while no Rare is off screen.

## [Unreleased — m2-inc1 fix pass] — 2026-11-29 — M2 Increment 1 "Courtyard Spoils": QA and critic fixes

Every QA finding of the Inc 1 review was verified and fixed, each with a regression test that fails on the
integrated build; the critic's cheap issues were fixed; the rest are listed in STATUS.md. Not on the phone yet.

### Fixed
- **Pickup flights no longer crash the frame** when the gather-flight icon cache fills: the cache is LRU and never
  destroys a texture an active flight still draws (`render/loot/iconCache.ts`). Before, a 17th distinct icon destroyed
  all 16 cached textures mid-flight and every frame threw until the flights landed (forever while paused).
- **Item uids are salted with the hero's ledger seed** (SPEC §2.7 r2.3), so a hero re-created under the kept hero id
  no longer has its drops silently suppressed by its predecessor's salvage; heroes and devices no longer share uids.
- A failed hero or account write stays dirty and is retried at the next safe point ("Not saved" clears once storage
  recovers); a rolled-back operation no longer leaves a stale loot ledger to be saved later.
- Two app instances on one storage (two Safari tabs): the stale one is refused and turns read only instead of
  overwriting the other's pickups and currency (hero and account stores only; settings, records and reports keep M1
  behaviour).
- A newer build's item values (rarity, condition, source, flags) survive a round trip through an older build
  (`item.preserved`); a worn weapon of an unknown base counts as no weapon (never a 0-damage swing).
- The courtyard run end fills the last bag cells with the best items (rarity, then newest): the reliquary's drop is
  no longer lost to encounter-1 Commons.
- A quit or app kill during the victory / defeat banner keeps the run's result in report v3 (was "abandoned").
- Items queued for gather and then hidden by Settings → Loot stay on the ground; report v3 counts each bag-full
  refusal once (was about 60 per second while standing on loot).
- Equipping clears the junk mark (a worn item cannot be junk), so an unequipped item is not in "Junk all".
- The tooltip no longer shows a weapon reach that combat does not use yet (Inc 2).
- No per-frame allocation from the room label's cache key or from counting play time; a hero write encodes the
  document once (its size comes from the store) and the whole write is inside `maxWriteMs`.

### Changed (critic)
- **The breath between encounters:** each courtyard clear before the last refills one flask charge and heals 25 % of
  max life (courtyard only). 24-seed bot runs: naive Lv 1 clears 10 → 16, naive Lv 5 8 → 16, reactive and skilled
  unchanged within noise.
- A fresh drop stays on the ground 1 s before the gather takes it, so the opening urn's item is seen.
- Tooltip: affixes first, each line on one row where it fits; "ranges include ×1.3" once on the rarity line instead
  of "×1.3" on every row; compare deltas under ±3 % are grey; an empty slot reads "… slot is empty · vs starter gear".
- The bag control preselects an unseen ▲ first, then the newest, then the urn's item (not uid order).
- Report v3 "taps bag→equip" counts the bag press (bag + Equip = 2), matching M2_PLAN's "≤ 2 taps from the bag".
- While the reliquary waits, the room label's sub line reads "Open the reliquary".

### Verification (headless; not on a phone)
- typecheck clean; `vitest` ×3: 143 files, 1 781 tests passed; both builds pass; `npm run sim`: lab tables identical,
  TTK 54/54; `npm run smoke`: 83/83 (63 M1 + 20 spoils). The QA icon-crash browser repro: 0 destroyed textures in
  flight, 0 page errors (was 18 TypeErrors).

## [Unreleased — m2-inc1] — 2026-11-28 — M2 Increment 1 "Courtyard Spoils" (streams A–F integrated)

Courtyard Spoils is playable from the title (flag `courtyard` on): a hero is created on the first entry, six
encounters in the courtyard, an opening urn after encounter 1, the Courtyard Reliquary after encounter 6, ground loot
with beams and labels, walk-over / gather / tap / tap-through pickup, the bag control, the inventory with 2-tap equip
and compare, XP to Lv 20, hero and bag saves, courtyard results with the 3-tap prompt and Again, report v3 and the
chamber bake probe. The laboratory is unchanged (lab golden hashes, every M1 smoke check). Not on the phone yet.

### Added
- Items and loot (A): 46 bases and 62 affix families as data (25 bases / 51 families can drop in Inc 1), 15 named
  items (Inc 3), `rollItem`, stat lines, tooltips model, equip rules, cascade, TF, pity, anchors, the loot runtime
  (sweep, ground, scatter, landing, pickup, gather, magnet, filter, ground cap), the loot harness skeleton.
- Dungeon (B): courtyard room director (encounters, packs, urn, reliquary), area scaling and rank in `createEnemy`,
  the spawn helpers extracted from the lab director, the template parser and lint skeleton.
- Hero and saves (C): `createHero` with the starter Rusted Greatsword, level growth, XP curve and level-ups, Strike /
  Toughness estimates, the interesting-Rare rule, inventory ops, reconcile, exactly-once currency banking, the
  `hc.account` and `hc.hero.<id>` stores, the SaveStore write-path cache, quota guard, reports cap, ProfileService.
- Render (D): LootLayer (beams, rings, pips, labels with encounter rules, "+N", fades, tap hit-test, gather flights),
  urn and chest views, level-up pillar, ProceduralIcons and ManifestIcons (the 46 generated icons), bake statistics,
  the chamber bake probe, the camera's bag keepout.
- UI (E): inventory screen, tooltip and compare formatters, room label, XP bar, loot toasts, off-screen Rare+ arrows,
  the title card with the hero chip, courtyard results with the 3-tap prompt, the Loot settings tab, Device tests
  (probe, preview features, storage).
- Shell, input, audio, telemetry (F): CourtyardSession, the bag control, loot taps and tap-through, `G` / gamepad /
  `I` bindings, 15 procedural SFX, report v3, the spoils smoke pass.

### Changed at integration
- The opening urn's first-runs item is rebuilt on keyed streams until it compares as an upgrade (SPEC §1.3); the
  plain floored roll did so only about a third of the time.
- Report v3's Loot section prints the hero's lifetime firsts; a tap reveal's haptic fires once; gathered items drop
  their label at once; template legend bones `u` / candles `v`; test heroes wear the starter weapon; the W0
  in-memory profile stub is deleted; frozen content ids refreshed (additions only).

### Verification (headless; not on a phone)
- typecheck clean; `vitest` ×3: 138 files, 1 753 tests passed; both builds pass; `npm run sim`: lab tables identical,
  TTK 54/54; `npm run smoke`: 83/83 (63 M1 checks + 20 spoils checks).

## [m2-inc1 contract step W0] — 2026-11-28 — M2 Increment 1, contract step W0

Contracts and documented no-op stubs for M2 Increment 1 "Courtyard Spoils" (docs/M2_PLAN.md §2.4). No M2 gameplay
yet; the laboratory is unchanged apart from the two SPEC-mandated changes below. Not on the phone yet.

### Changed (visible in the lab)
- **Lab wave 10 renamed "The Last Watch"** (captain "Watch Captain", victory text "The Last Watch is broken."): the
  M2 Ossuary boss owns "The Ashen Vigil".
- **Enemy XP** set to GAME_BALANCE §7 (husk 3, cultist 6, bone caller 7, gorehound 7, knight 10; elite × 4). The lab
  never reads XP.

### Added
- Sim contract additions (24 stat ids appended to `STAT_IDS`, M2 FX / GameEvents / SFX ids, pickup intent fields,
  dungeon HUD state), `hash32` / `hashString64`, step hooks 6a / 7a (no-ops), item / loot / dungeon / hero / meta /
  profile / session contracts with documented stubs, feature flags (`hc.preview` opt-in), M2 Settings keys (schema
  version stays 1), the bag control in the touch layout (hidden in the lab), 25 stub SFX recipes baked after the M1 sounds.
- The lab run and the soak moved out of `Game.ts` into `src/app/session/{LabSession,SoakSession}.ts` (no behaviour change).
- The 46 generated tier-I base item icons moved to `public/icons/items/base/` (owner Q1 = yes; flag `manifestIcons` on).
- Guard tests: `lab-golden` (captured after the rename and XP change; waves 1–8 hash identically on the pre-M2 build),
  `arch-boundaries` (+ frozen allowlist), `content-ids` (+ snapshot), `content-names` (charset + denylist), the real M1
  save fixtures (`tests/fixtures/saves/m1/`), test helpers (dungeon world, fake loot sink, fault-injecting storage, frame
  driver), `w0-contracts` (lead checks) plus one W0 stub file per stream under its own test globs; `content-docparity`
  reserved for Inc 2. `arch-boundaries` also fails on a relative import that resolves to nothing (no `.js` bypass) and
  scans every sim file for `Math.random`.
- Day-2 test fixtures: 12 hand-written sample items (`tests/fixtures/items/sample.ts`), a ProfileView built from them
  (`tests/fixtures/profileView.ts`) and courtyard HUD states (`tests/fixtures/dungeonHud.ts`).
- Contract additions from the W0 verification (SPEC r2.1): FxEvent `currency` and the item `uid` on FxEvent `loot`,
  `LootView.currency`, `InventoryActions.markSeen`, `Renderer.setBagShown` / `Hud.setBagShown` (stubs), `BakeProbeResult`
  declared in `app/contracts.ts`; render may import content data; keyboard pickup will be `G` (E stays Reaping Gale).
- CI: `pages.yml` runs typecheck and `npm test` before the build (a failing test blocks the deploy) and a separate,
  non-blocking smoke job with pinned Playwright 1.63.0.
- Doc write-backs of docs/M2_SPEC.md §15 (ROADMAP, ITEM_DESIGN §10, GAME_BALANCE, M1_COMBAT_SPEC, ART_DIRECTION,
  MASTER_DESIGN, ARCHITECTURE, STATUS).

### Constants (SPEC §14)
- `FEATURES` introduced (courtyard `preview` at the contract tag, `on` at the Inc 1 integration; manifestIcons on, but
  never in the single-file build; the rest off). `GEN_VERSION`, `ENCOUNTER_VERSION`,
  `ITEM_DATA_VERSION`, `ACTIVE_POOL`, `REPORT_VERSION 3` and `OUTER_ZONE_VERSION 4` arrive with their streams.

### Verification
- `tsc` clean; Vitest 91 files (+1 reserved, skipped), 1 038 tests on 3 consecutive runs; both builds pass (single file
  1,239 kB); `npm run sim` reproduces docs/SIM_REPORT.md (only the date, wall time and ms/step differ); smoke 63/63
  (headless Chromium, including the soak pass that exercises the extracted SoakSession). Not on the phone yet.

## [0.1.0-m1.4] — 2026-11-28 — Stutter fix

### Fixed
- **Stutter on the iPhone (about 3 dropped frames a second).** Report v2 showed the display calling
  back 59.8 times a second while the game rendered only 56.5. The 60 fps cap skipped any callback
  arriving less than 13.3 ms after the last rendered frame; on a 60 Hz display that happened every
  time Safari delivered one callback late and the next on time, and each skip became a 33 ms frame
  (278 of 4 765 frames). The pacer now measures the display's callback interval (median of the last
  15) and only skips callbacks when the display is faster than the cap (a 120 Hz display under a
  60 fps cap), with half a callback of jitter tolerance. A test replaying the iPhone's pattern
  skips nothing (the old rule failed it); a jittery 120 Hz display still renders 57–63 fps with no
  gap over 25 ms.

### Verification
- `tsc` clean; 960/960 tests; build OK; smoke: see STATUS.md. Not yet re-checked on the iPhone.

## [0.1.0-m1.3] — 2026-11-28 — Fixes from the first iPhone playtests

The first three sessions on a physical iPhone (PLAYTEST_LOG.md) found these. Checked headless (typecheck,
Vitest, both builds, smoke); the fixes themselves have not yet been re-checked on the iPhone.

### Fixed
- **Half the screen shaded after rotating (P1):** when the app opened in portrait and was turned to
  landscape, the darkness / light overlay kept its portrait size and covered only the left 402 pt of
  the 874 pt screen, leaving the rest unlit. The light map now gets a fresh texture on every size
  change. A unit test and a new smoke pass (boot in portrait, turn to landscape) both fail on the old
  code.
- **Report fps was wrong on iPhone:** fps was 1000 ÷ median frame time, and Safari reports frame
  times in whole milliseconds, so a steady 60 fps read as "58.4". Fps is now frames ÷ played time.
  This also affected the soak's 60 fps check, which would have failed on every iPhone.
- **Flasks drunk between waves** now appear on a "between waves" row instead of in no row.

### Changed
- **Resolution governor undoes steps that do not help.** On the iPhone it dropped to ×0.70 within
  10 s and stayed there, but the share of slow frames was the same at ×0.70 as at ×1.0 and the same
  at Medium effects as at High: lowering the resolution only blurred the picture. Once a lower level
  has been measured for 8 s, the governor compares the slow-frame rate with the level above; unless
  it fell by at least a quarter, it steps back up and does not go below that level again in the
  session.
- **Playtest report v2:**
  - a `cpu p95 ms` column (the game's own work per frame: simulation plus drawing commands);
  - `display callbacks N/s` (about 120 means a 120 Hz display behind the 60 fps cap);
  - every frame of 100 ms or more is listed on the timeline as a `hitch`, with its CPU time;
  - a governor undo is named on the timeline.

### Verification
- `tsc` clean. 957/957 tests (76 files) on 3 consecutive runs. Both builds OK.
- Smoke 62/63: the miss was the known fissure-filming flake; the mobile pass re-run gave 39/39.
  The rotation pass fails on the previous code (overlay 394 pt wide after
  turning to landscape) and passes on this build.
- `npm run sim` was not re-run: no simulation code changed.

## [0.1.0-m1.2] — 2026-11-27 — Milestone 1 polish round 2

Integrated and checked headless (typecheck, Vitest, both builds, `npm run sim`, `npm run smoke`).
Nothing here has been tested on a physical iPhone.

### Added
- **Riposte (perfect dodge):** rolling through an enemy blow with Grave Step i-frames gives +12 Rage,
  a gold "Riposte", and 1.2 s in which the next Grave Cleave step that lands is a guaranteed crit
  with +50 % stagger and +30 ms hit-stop. Gold rim / ring / slash, a metallic ring sound, a medium
  haptic (best-effort) and a gold attack-button glow. The smoke test performs a real one through
  the touch dodge button and checks the spending hit is a crit.
- **Beyond the walls:** a baked outer zone (ruined enclosure, rubble, column stumps, roots, chains,
  haze lights, embers, fog, falloff) instead of a black void.
- **Off-screen arrows** at the screen edge when ≤ 3 enemies remain, clear of the touch controls.
- **Device playtest tooling:** "Copy playtest report" (pause menu, results screen), the last 10
  reports under Settings → Device tests, a 5 / 15 / 30 min performance soak with a thermal verdict,
  run telemetry (frame-time percentiles per minute, timeline, per-wave clears, hits taken by attack,
  each death with its cause), the build id on the title screen. `?soak=1`, `?soakMinutes=N`.
- **Last stand:** when ≤ 2 casters / summoners are left they press in instead of fleeing; a cultist
  without a line of fire rings or walks to a firing spot instead of idling.
- **Kill hit-stop** 18 ms on a Grave Cleave sweep's killing blow (at most once per 0.25 s); the
  Revenant slides around round props instead of stopping dead.
- **Tier delivery:** Risen waves arrive within 1.2 s; Ascendant waves arrive as one 0.6 s surge
  with a 0.45 s husk rise and twice the husks (enemy stats are never scaled).
- Balance harness: a reactive bot (0.25 s late, 15 % missed reactions, 11 u sight) and wave
  engagement time.

### Changed
- **Camera:** near walls the map bounds win (overhang 2.6 → 0.6 u); the feet may move to
  x 0.22–0.78 W, y 0.30–0.70 H there, but the Revenant's body never goes under a control or the
  HUD band. The real touch layout is passed to the camera and the HUD. Headless survey: dead-black
  share of the screen 25.0 % → 3.8 % (mean).
- **Husk claw** wind-up 0.45 → 0.55 s with an on-body pre-tell (raised claw, eye flare); normal
  telegraphs read from the first frame (40 % fill, midpoint pulse, rim drawn above bodies).
- **Balance:** Grave Knight Overhead Cleave 26 → 56; elites +30 % → +60 % damage; Risen tier
  weapon 20–32, life 160, armour 30, attack speed +20 %, life on hit 5. Evidence in
  `docs/M1_COMBAT_SPEC.md` (revision log) and `docs/SIM_REPORT.md`.
- **Impact:** stronger ribbon on connecting swings, crack web + dust / shock ring on Slam and Leap
  landing, impact flashes near the Revenant capped (a Leap's shock front landing on him is dimmed
  too), a brighter rim light.
- **Readability:** every damage number has a dark outline; player damage is brighter red-orange;
  elite nameplates only for the targeted elite or briefly after spawning; the banner countdown
  ticks live; a banner fades when the Revenant stands under it; the wave counter keeps the count
  at victory / defeat instead of repeating the banner.
- Pause sandbox says elites deal +60 % damage; How to Play mentions the Riposte.

### Fixed (fix round after QA and the critic's second playtest)
- **Riposte ghost no longer grants immunity:** a bolt or a Gorehound charge that crossed the spot
  where the roll began was marked as having hit the player, so rolling straight along a bolt's path
  or down a charge lane was full immunity plus a free Riposte. The real body now stays hittable once
  the i-frames end; a ghost evasion shows no "Evaded" text over the Revenant.
- **Heavy lane:** at most one heavy attack (Overhead Cleave, Gorehound charge, Ash Ring) winds up
  against the Revenant at a time, so two heavies never land 0.6 s apart (the critic's Hollow wave-6
  deaths). 64-seed sim: Hollow reactive clears wave 10 in 42/64 (was 33/64 without it).
- **Enemies route around long walls** (tile path when a wall blocks the straight line) instead of
  sliding against them forever (a sim lab timed out with a husk stuck behind the SE wall).
- **Ascendant surges** never spawn two bodies on the same spot (91 co-located pairs in a 2 496-spawn
  survey → 0).
- A riposte window still armed when the Revenant dies closes as "expired" (report counts add up).
- Off-screen arrows sit on the screen edge (just below the top HUD band) instead of a track 0.33 H
  down the screen, and keep clear of the Revenant; the Revenant's own damage numbers start left of
  his head so they no longer touch the numbers he deals; pillars fade over a wider band when he is
  behind them; the results screen says "courtyard" like the defeat banner.
- Device tooling: the soak's loop world swap is timed and counted in the frame stats; the wake lock
  can no longer leak a second lock (and a URL-started soak retries it on the first tap); the report
  is stored once when backgrounding; reports show the launch mode (offline from the service-worker
  cache or online), where the settings were loaded from, riposte near misses and each wave's chase
  tail (seconds from ≤ 3 foes left to the clear); STABLE at the
  frame cap is flagged as not ruling out throttling.
- Smoke: an injected riposte now fails the riposte checks; the spend check requires a crit.
- Per-frame allocations removed from the camera bounds clamp, the HUD arrows / banner duck and the
  banner countdown.
- `npm run sim` defaults to 64 seeds (at 32, one seed moved a win rate by 3 pp).

### Verification
- `tsc` clean. 946/946 tests (75 files) on 3 consecutive runs. Both builds OK (single file 1,228 kB).
- `npm run sim` at 64 seeds: every target met; TTK 54/54 within ±10 %. A second run gave identical
  results apart from the timing lines.
- Smoke 62/62 (re-run independently by the lead). The run includes a real perfect dodge through the
  touch dodge button on the first attempt, spent with 3/3 crits.
- Not verified: anything on an iPhone or by a human player. See STATUS.md.
- Two independent automated reviews ran before the fix round: an adversarial QA pass (9 findings,
  all fixed with regression tests) and a headless critic (see PLAYTEST_LOG.md, automated section).
  Open items are listed in STATUS.md.

## [0.1.0-m1.1] — 2026-11-27 — Milestone 1 polish round 1 (`c88a90c`)

### Changed
- **Camera:** 16 tile diamonds across the long axis. The standing Revenant is about 54 pt tall
  (brief: 45–55 pt). The camera leans toward the shown target and is clamped to the map's floor
  bounds. The player's feet stay inside a safe rectangle, clear of the joystick, the buttons and
  the HUD band. The movement lead follows the player's actual motion.
- **Readability:**
  - The player carries a warm light and has a back-light rim.
  - Banners sit in the top band, so the centre of the fight stays clear.
  - Damage numbers are whole numbers, anchored at the head, and stack into columns.
  - The world target ring and the HUD target frame share one rule: no stale target and no
    training dummy between waves.
- **Telegraphs:** normal attacks are ember orange; heavy attacks are crimson with a double rim and
  a halo. The fill grows toward impact and each telegraph lights its own patch of floor.
- **Balance (Hollow):**
  - Husk poise 15 → 35, so sweeps no longer cancel the wind-up.
  - Husk claw damage 7 → 12, wind-up 0.55 → 0.45 s.
  - Knight Shield Bash damage 10 → 14.
  - New knight shield riposte: hitting the raised shield is answered by a telegraphed Bash.
  - Evidence is in `docs/M1_COMBAT_SPEC.md` (revision log) and `docs/SIM_REPORT.md`.
- **Targeting:** auto-target ignores the training dummy outside melee reach and between waves, and
  forgets a target the moment it dies.
- **Earthsplitter:** refunds its Rage if interrupted before the eruption.

### Added
- **`npm run sim`:** a headless balance harness with naive and skilled bots, 3 tiers × 32 seeds.
  It checks TTK and DPS against an independent model and writes `docs/SIM_REPORT.md`.
- **Acceptance tests:** criteria 3, 4, 5 and 11 (telegraphs and wind-up floors, attack tokens,
  dodge i-frames, determinism).
- **Resolution governor:** steps through ×1 → ×0.85 → ×0.7 of the pixel ratio when frames run long.
  Pin it with `?noGovernor`.
- **Perf overlay:** `?perf=1`, or Settings → Show performance stats.
- **Floor bake cache:** a second run re-binds in a few ms instead of re-baking for ~80 ms.
- **WebGL context loss:** the run pauses and the floor is re-baked after restore.
- **Service worker:** precaches every file; updates wait and apply at the next launch; offline
  launch works (headless).
- **Flask button:** dims when the flask would be refused (full life).
- **Audio:** the engine recovers after an interruption. Sounds are converted before a run starts,
  so nothing bakes mid-fight.
- **Haptics:** control-press haptics fire synchronously inside the touch gesture (the iOS
  requirement).
- **Saves:** a slot written by a newer build is never overwritten by an older build. A run is
  recorded on the frame it ends.
- **Debug parameters:** `?startWave=N`. Gamepad is polled during hit-stop. Height (z) is
  interpolated for 120 Hz.

### Fixed
- Flaky audio test: per-play variation is now seedable.
- Integration-test order dependency.
- A gamepad button held through a menu no longer attacks.

### Verification
- `tsc` clean; 766/766 tests on 3 consecutive runs; both builds OK; `npm run sim` green.
- Smoke 48/48 (re-run independently by the lead).
- An independent critic playtested it headlessly (see `PLAYTEST_LOG.md`, automated section).

## [0.1.0-m1] — 2026-11-27 — Milestone 1: combat laboratory (`243b068`)

### Added
- **Engine:** deterministic simulation at a fixed 60 Hz (`src/sim`), with global hit-stop,
  interpolated rendering and a typed event bus with a proc system.
- **Revenant:**
  - Grave Cleave three-step combo with melee magnetism.
  - Abilities: Ruinous Leap, Reaping Gale, Earthsplitter.
  - Grave Step dodge (2 charges, i-frames) and Ichor Flask.
  - Wrath passive.
- **Enemies:** Husk, Grave Knight (frontal guard), Ash Cultist, Gorehound, Bone Caller and the
  Training Dummy. Elites (Ironclad, Frenzied); attack tokens; every attack is telegraphed.
- **Combat laboratory:** 10 waves ending with "The Ashen Vigil"; three power tiers (Hollow, Risen,
  Ascendant); a results screen and personal records.
- **Presentation:**
  - Procedurally painted cut-out rigs with two-bone IK.
  - Isometric arena with lighting (darkness texture plus light sprites).
  - Particles, swing trails, telegraph decals and damage numbers.
- **Controls:** DOM touch controls with joystick, attack, three abilities, dodge and flask, plus
  aim previews. Keyboard, mouse and gamepad are also supported.
- **Audio:** procedural WebAudio sound effects and ambience. Haptics use the iOS switch trick.
- **Menus:** title, how-to, pause (with sandbox), settings and results. Rotate and install hints.
- **PWA:** manifest, icons, service worker, single-file build.
- **Tests:** 642 unit/integration tests and a Playwright smoke test (iPhone landscape and desktop).

## [0.0.1] — 2026-11-27 — Scaffold (`97727e8`)
- Project scaffold, simulation contracts, architecture, M1 combat spec and design documents.
