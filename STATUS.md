# Hollow Covenant: Status

**Updated 2026-12-02.** M2 Increment 3, **The Ashen Vigil**, shipped to GitHub Pages from `main` at `2c0ff5a`.
The published game opened the Ossuary Chapel under emulated touch controls. The floor-three boss and all 15
named relic powers are enabled by default. The whole-floor view remains opt-in. [Play Hollow Covenant](https://delwynnlee.github.io/hack-and-slash/) · [Release workflow](https://github.com/delwynnlee/hack-and-slash/actions/runs/46883212853)

M0 is complete. M1's ten-wave Combat Laboratory is complete under the owner's human and device testing waiver.
M2 has shipped three of five increments. M3 through M7 are planned. [Milestone roadmap](ROADMAP.md)

### Increment 3 verification

- On release commit `2c0ff5a`, GitHub Actions passed typecheck, all 3,342 active unit tests and the production
  build. The Pages deployment succeeded. The separate hosted smoke command passed **132/132 checks**, with
  shell CPU work at 5.6 ms p95. That result satisfies roadmap quality gate 2 for this release.
  [Hosted build](https://github.com/delwynnlee/hack-and-slash/actions/runs/46883212853/job/143467461622) · [Deployment](https://github.com/delwynnlee/hack-and-slash/actions/runs/46883212853/job/143467946081) · [Smoke log](https://github.com/delwynnlee/hack-and-slash/actions/runs/46883212853/job/143467461374#step:6:1)
- On Node 22, three consecutive unit-suite runs each passed 3,342 tests across 245 files, with seven skips and two
  todos. TypeScript, the production PWA build and the single-file HTML build passed.
- Session tests cover the arena door, both phase checkpoints, retries and Continue with saved vitals. They cover
  the open gate, the “Leave it?” prompt for Rare+ drops, victory and first-kill Tears. Fault-injection tests cover
  repeated kill booking and recovery from interrupted profile writes. Each named power has combat tests.
- The isolated Vigil browser pass completed **13/13 checks** in headless Chromium. It exercised Legendary and
  Mythic pickup, phase-two lane telegraphs, Continue, death and retry, and a killing blow through the victory screen.
- The final local eight-pass Chromium run on clean build `eadf30d` passed **130/132 checks**. All gameplay checks passed,
  including the touch-cast Earthsplitter screenshot, playtest-report copy, offline relaunch and both reveal demos
  with an existing saved hero. The run produced no browser errors or failed requests.
- The two local misses measured the combat lab's frame timing. With software WebGL on this host, the final
  run had a maximum frame interval of 2.50 s (limit 1 s) and p95 shell CPU work of 19.8 ms (limit 16 ms).
  An isolated mobile and soak run passed **43/43** with the same CPU allocation (517 ms maximum, 8.6 ms p95).
- In `boss.sim` the skilled bot won 16/16 fights on each of Descents I and V. Median kill times were 77.2 s and
  74.6 s respectively, within the 60–100 s band. The reactive bot won 14/16 and 12/16. The growth curve passed its
  four checks. The combat laboratory passed all 54 time-to-kill checks.
- Generator simulation built 30,000 floors with zero fallbacks. The dungeon traversal simulation finished 128/128
  floors with no stuck runs. Its human-paced median floor times were 153.8 s and 157.3 s on Descents I and V
  (bot time × 1.3).
- **C2 passed** for 1,000 simulated Ossuary players over three hours each. First interesting Rare P10/P50/P90
  were 11.3/20.1/30.0 minutes, and first Legendary 29.2/48.0/66.1. **C7 remains open**.
  A mixed item comparison or two competing upgrades occurred on 41.6% of floors against an 80% target. Increment 5
  owns calibration. [Loot report](docs/LOOT_REPORT.md)
- The hosted software-rendered soak reported 2.1 fps against the device-style 60 fps target. Earlier physical
  sessions cover the laboratory and Courtyard Spoils. Physical frame rate and thermal behaviour for the Vigil
  release remain unmeasured under the waiver below.

## M2 acceptance criteria

| Criterion | Status at Increment 3 | Evidence or outstanding work |
|---|---|---|
| C1 · Replayable dungeon | Passed in generation tests and simulation | The seeded three-floor generator validates connectivity and one secret per floor. The larger simulation produced 30,000 floors with zero fallbacks. |
| C2 · Loot pacing | Passed in the Ossuary simulation | Across 1,000 simulated players, median play times were 20.1 minutes for the first interesting Rare and 48.0 for the first Legendary. [Loot report](docs/LOOT_REPORT.md) |
| C3 · Named powers | Passed in combat tests | Each of the 14 Legendaries and the Mythic has power tests. Cross-item tests cover cooldown persistence and cleanup when unequipped. [Power tests](tests/powers/) |
| C4 · Exact item tooltips | Covered for current items | Random and named item snapshots cover values, ranges and tiers where applicable. Socketed items and sealed Verses arrive in Increment 4. Human readability checks were waived. |
| C5 · One-handed inventory and stash | Partial | The bag-to-equip flow passed the two-tap browser check. Increment 4 adds the stash. The physical 6.1-inch check was waived. |
| C6 · Save continuity | Covered through Increment 3 | Migration, interrupted writes and checkpoint tests cover older saves and the Vigil. Stash saves and export/import remain in Increment 4. Physical reboot testing was waived. |
| C7 · Meaningful choices per floor | Below target | The simulator found mixed item comparisons or competing upgrades on 41.6% of floors against an 80% target. Increment 5 owns tuning. [Loot report](docs/LOOT_REPORT.md) |
| C8 · Boss telegraphs and rewards | Passed in automated checks | Attack data and scripts cover telegraphs. Tests cover the played-time Legendary guarantee, the first-kill bonus per Descent and first-kill Tears. Human readability checks were waived. |
| C9 · Unprompted “one more run” | Human criterion waived | No tester percentage is available for the 70% target. |

## Owner ruling (2026-12-01): no further playtests

The owner asked the lead to finish the whole roadmap without any further playtests and to ignore the plan's dates.
Consequences, applied from M2 Increment 3 on:
- **No device or human evidence will be added.** ROADMAP quality gate 3 (a logged iPhone playtest) and every
  criterion verified only by a device or by people (M1 C8–C10; M2 C5 on a 6.1" phone, C9 testers; M4 blind testers;
  M5 median playthrough; M7 device matrix and battery) are recorded as **not verifiable — waived by the owner**, never
  as met. Milestones close on gates 1, 2, 4, 5 and 6 with that note.
- Owner questions take their SPEC defaults (Q2 `'playedTime'`, Q3 yes; Q4 / Q5 have no testers). The lead decides the
  open design questions and records each decision here.
- Increments are integrated, verified headless (tests ×3, builds, sim, smoke) and merged to `main` (Pages deploy),
  as Inc 2 was on the owner's request. Features land `on` once their increment is green; anything that needs a device
  gate stays `preview`.
- Everything stays labelled honestly: "headless", "simulated", "not on iPhone".

## How each claim was checked

Each line below says how it was checked. Nothing is marked done unless it was checked.

| Label | Meaning |
|---|---|
| **Implemented** | The code exists and runs. |
| **Auto-tested** | Covered by Vitest unit or integration tests (245 files, 3,342 tests passed at the Increment 3 release; 231 files, 2 997 tests after the M2 Inc 3 W0 delta; 209 files, 2 888 tests after the M2 Inc 2 integration, QA fix round and final check; 156 / 1 933 after the M2 Inc 2 W0 delta and its review fixes; 150 / 1 847 at Inc 1's end; 143 / 1 781 after the M2 Inc 1 fix pass; 138 / 1 753 after the integration; 91 / 1 038 after W0; M1 ended at 76 files, 960 tests). |
| **Simulated** | Measured by the headless balance harness (`npm run sim`: 64 seeds × 3 tiers × 3 bots). |
| **Headless browser** | Exercised by `npm run smoke` (Playwright, headless Chromium, software WebGL) or by an automated critic. This is not a frame-rate or feel measurement. |
| **Manually tested** | A person played it: the owner, 4 Hollow sessions of 50–95 s each, waves 1–5. No feel scores yet. |
| **iPhone** | On the owner's physical iPhone (402×874 pt screen, DPR 3; model and iOS not stated), Home Screen app, build c5c35d2. The 0.1.0-m1.3 fixes have **not** been re-checked there yet. |
| **Planned** | Not built. |

## Historical pipeline at the M2 Increment 3 W0 contract step (2026-12-01)

- `npx tsc --noEmit`: clean.
- `CI=true npx vitest run` ×2 (4 shared CPUs): 231 files, 2 997 tests passed, 6 skipped, 5 todo, on each run (22 new
  files: 15 `tests/powers/*`, 7 `*-inc3-w0-stubs`; the 6th skip is the env-gated writer of the frozen floor-3 save, the
  two new todos are B's open Inc 3 cases).
- `npm run build`: pass. `npm run build:single`, `npm run sim`, `npm run smoke`: **not run** (not required at W0; the
  delta changes no gameplay reachable in the build — the lab golden hashes and the lab are unchanged).
- `tests/lab-golden.test.ts` and `tests/arch-boundaries.test.ts`: unedited, green. No frozen save fixture, snapshot or
  golden hash changed; one frozen save was ADDED (`tests/fixtures/saves/inc2/profile-floor3.json`).

## Pipeline (M2 Inc 2 integration, QA fix round and final check, lead, 2026-12-01)

Run by the lead on the final merged tree (the session branch head), not by the fixers:
- `npx tsc --noEmit`: clean.
- `CI=true npx vitest run` ×3: 209 files, 2 888 tests passed, 5 skipped, 3 todo, on each run.
- `npm run build` and `npm run build:single` (1 827.1 kB, gzip 567.8 kB; 1 571.4 kB at W0): pass.
- `npm run sim` on the QA fix round's merge (5c830fe; the final-check fixes since then touch only app, meta and UI code
  and the smoke script, none of the sim or the harnesses): TTK 54/54, lab tables unchanged; `dungeon.sim` 128 / 128
  floors done, 0 stuck, unplanned trapdoor exits 3 (I) / 1 (V), 0 after the ladder; loot.sim v1 → docs/LOOT_REPORT.md.
- `tests/lab-golden.test.ts` and `tests/arch-boundaries.test.ts`: unchanged since the W0 tag (`m2-inc2-contracts`), green.
- `npm run smoke` (port 5180): 120/120 (the "ossuary" pass 34/34; Inc 1's desktop elite check passed this time), then
  `--only ossuary` 34/34 twice more. The final-check skeptic, on its own branch: "ossuary" 34/34 in 3 of 3 runs, full
  120/120 (port 5187). Headless Chromium with software WebGL: the soak's "60 fps FAIL" line (4.6 fps) is the software
  renderer, not a device measurement.

## Pipeline (M2 Inc 2 W0 delta, lead, 2026-11-30)

- `npx tsc --noEmit`: clean.
- `CI=true npx vitest run` ×3 (after the review fixes, hand-off §7): 156 files, 1 933 tests passed, 2 skipped, 4 todo, on
  each run (6 new `*-inc2-w0-stubs` files; 3 Inc 1 tests changed for the pool flip, 4 for the new contracts, and for the
  review fixes 9 new tests plus 3 corrected pins — `enterRoom`'s kills, `roomProgress`'s echo, the bag preselection's
  fixture case —, all listed in docs/M2_INC2_HANDOFF.md §3 / §7 and the CHANGELOG). Before the review fixes: 1 924.
- `npm run build` and `npm run build:single` (1 571.4 kB): pass.
- `npm run sim` (before the review fixes, which touch no sim or balance code): lab tables identical to
  `docs/SIM_REPORT.md` apart from the date, wall time and per-step cost; TTK 54/54. The loot harness skeleton (pool
  `inc4`, unaffected by the flip) reproduces the Inc 1 numbers. `docs/SIM_REPORT.md` was not rewritten.
- `npm run smoke`: **not run** for the W0 delta (not required); stream F re-runs it on day 2 (the spoils pass now rolls
  from the Inc 2 pool).

## Pipeline (M2 Inc 1 fix round 2, lead verification, 2026-11-29)

Run by the lead on the final tree, not by the fixers:
- `npx tsc --noEmit`: clean.
- `CI=true npx vitest run` ×3 (CI mode: snapshots are not written): 148 files, 1 815 tests passed, 2 skipped, 4 todo,
  on each run.
- `npm run build` and `npm run build:single` (1 566.8 kB): pass.
- `npm run sim`: lab tables identical to `docs/SIM_REPORT.md` apart from the date, wall time and per-step cost;
  TTK 54/54.
- `npm run smoke`: 83/83 (63 M1 checks plus 20 spoils checks). An earlier full run during the second QA round gave
  68/70: the forced-Rare check timed out while other agents' browsers loaded the machine (6 fps); that pass then gave
  21/21 three times on its own, and the check now logs mode, phase, game time and hero state if it fails again.
- Second adversarial QA round (4 reviewers, each finding reproduced or refuted by a separate skeptic with a probe):
  no critical or major findings; 10 minor confirmed and fixed (fix round 2), 2 refuted.

## Pipeline (M2 Inc 1 fix pass, 2026-11-29)

- `npx tsc --noEmit`: clean.
- `npx vitest run` ×3: 143 files, 1 781 tests passed, 2 skipped, 4 todo, on each run.
- `npm run build` (46 icons in `dist/icons/items/base/`) and `npm run build:single` (1 565.8 kB): pass.
- `npm run sim`: lab tables identical to `docs/SIM_REPORT.md` (only the date, wall time and per-step cost differ);
  TTK 54/54. `docs/SIM_REPORT.md` was not rewritten.
- `npm run smoke`: 83/83 (all 63 M1 checks plus the 20 spoils checks). Spoils: the urn Magic dropped at 40.4 s of
  play and compared ▲; bag + Equip with the preselected item; report v3 "taps bag→equip" now reads 2 (the bag press
  is counted); the inventory screenshot shows the helm's affix, implicit and drawback without scrolling.
- The QA browser repro of the icon-texture crash (16 flights cached, a 17th icon mid-flight) now gives 0 destroyed
  textures in flight and 0 page errors (was 18 TypeErrors).
- Tooltip fit, measured in `ui-preview` (34 bag items × 874 × 402 and 852 × 393): every Magic's affixes are above the
  fold; one 6-affix Rare greatsword still needs a scroll for its last affix. The manual checklist is still not run.

## Pipeline (M2 Inc 1 integration, 2026-11-28)

- `npx tsc --noEmit`: clean.
- `npx vitest run` ×3: 138 files, 1 753 tests passed, 2 skipped, 4 todo, on each run.
- `npm run build` (46 icons in `dist/icons/items/base/`, precached) and `npm run build:single` (1 561.7 kB): pass.
- `npm run sim`: lab tables identical to `docs/SIM_REPORT.md` (only the wall time differs); TTK within ±10 % in 54 of
  54 cases. The loot harness is a labelled SKELETON (Ossuary floors are stand-ins until Inc 2): first interesting Rare
  P10/P50/P90 12.3 / 20.4 / 31.1 min, first Legendary 28.9 / 51.6 / 68.9 min, P(interesting Rare by 30 min) 85 %;
  these do not validate C2.
- `npm run smoke`: 83/83 (all 63 M1 checks with the courtyard card now on the title, plus the 20 spoils checks).
- An integrator end-to-end browser run (fresh device, normal mode, walk-over and gather on): hero created on first
  entry, urn at 11–15 s of play, six clears → reliquary → results (victory) and a defeat path, the 3-tap prompt stored
  with the report, Again in 1 tap, Lv 2 during run 2, hero / bag / level kept across reload, no console errors.

## Pipeline (0.1.0-m1.3)

- `npx tsc --noEmit`: clean.
- `npx vitest run`: 76 files, 957 tests, all passing on 3 consecutive runs.
- `npm run build` and `npm run build:single`: pass.
- `npm run sim`: not re-run for 0.1.0-m1.3 (no simulation code changed). Last run (round 2): every
  target met; TTK within ±10 % in 54 of 54 cases; deterministic.
- `npm run smoke`: 62/63 on the full run. The miss was the known fissure-filming flake (item 10); a re-run of
  the mobile pass gave 39/39 with the fissure filmed.
  - New rotation pass: boots in portrait, turns to landscape, requires the light overlay to cover the screen.
  - The run includes a real perfect dodge through the touch dodge button, spent with 3 of 3 crits.
  - The corner check shows 46 % of the frame off-map but only 2 % dead-black.
  - A 30 s soak completes.

## What exists and how it was checked

| Area | Status |
|---|---|
| Deterministic 60 Hz sim, hit-stop, events, procs | Implemented · auto-tested (determinism hashes) · simulated |
| Revenant: Grave Cleave combo, Leap, Gale, Earthsplitter, Grave Step, Ichor Flask, Wrath | Implemented · auto-tested · headless browser |
| **Riposte** (perfect dodge) | Implemented · auto-tested · headless browser · **iPhone: landed 3 times by the owner** (sessions 2–3), 4 near misses. How it feels: not yet reported |
| 5 enemy archetypes + dummy, elites, attack tokens, heavy lane, last stand, wall routing | Implemented · auto-tested · simulated |
| 10-wave lab, 3 tiers, tier delivery (Risen arrival, Ascendant surge) | Implemented · auto-tested · simulated · headless browser |
| Camera framing (relaxed at walls, controls and HUD kept clear) | Implemented · auto-tested · headless survey (dead-black mean 25 % → 3.8 %) |
| Outer zone beyond the walls (procedural paint) | Implemented · headless browser · art is a procedural placeholder |
| Telegraphs, husk pre-tell, damage numbers, ribbons, crack decals, rim light, flash cap | Implemented · partly auto-tested · headless screenshots |
| Touch controls, keyboard, mouse, gamepad | Implemented · auto-tested · headless browser · **iPhone touch: played through waves 1–5** (17–18 dodges per session). Comfort not yet reported |
| Procedural audio, haptics | Implemented · auto-tested · **not heard or felt on a device** (iOS may drop the riposte haptic, which fires outside a gesture) |
| Settings, saves (dual-slot, checksummed), records | Implemented · auto-tested · headless browser |
| PWA: manifest, service worker, offline relaunch, update at next launch | Implemented · headless browser · **iPhone: installed from GitHub Pages, launches from the Home Screen, service worker controlling.** Offline launch and update not yet tried on the phone |
| Resolution governor, perf overlay, context-loss recovery | Implemented · auto-tested · headless browser · iPhone: the governor dropped resolution without reducing stutter → now undoes such steps (0.1.0-m1.3, not yet re-checked on the phone) |
| Lighting (light map, darkness) after rotation | Fixed in 0.1.0-m1.3 (iPhone bug: left 46 % lit, rest unlit) · unit test + smoke rotation pass · **not yet re-checked on the phone** |
| Device playtest tooling: Copy playtest report, recent reports, performance soak, build id | Implemented · auto-tested · headless browser · **iPhone: Copy playtest report works** (3 reports pasted). Soak not yet run on the phone |
| Backgrounding | iPhone: the run stayed paused through a 41-minute background; audio resumed within 2 s |
| Balance harness (naive, reactive, skilled bots) | Implemented · it is itself the simulation evidence |
| Loot, inventory, Forge, dungeons and named powers (M2) | Courtyard Spoils, the Ossuary, Forge Salvage/Enhance and the Ashen Vigil are live on Pages. Stash, glyphs, Verses and journal screens are planned for Increment 4. |
| Classes 2–4, regions, endgame | **Planned** (M3–M6) |
| Generated item icons | **Generated (OpenRouter, logged), shipped with the Inc 1 build (2026-11-29), not yet seen on the iPhone.** 46 tier-I base icons (ASSET_MANIFEST `icons.items.base`) in `public/icons/items/base/`, drawn by ManifestIcons behind flag `manifestIcons` (on, owner Q1 = yes) in the inventory, results and gather flights; procedural icons (placeholders) are the per-key fallback and the only icons in the single-file build. Seen in headless screenshots only. Known issues: #14 Hunting Bow faint, #11 / #17 silhouettes close, #24 flame recoloured, no tier II/III |
| Other generated art, music | **Planned.** Every other visual and every sound is procedural. |

## M1 acceptance criteria

M1 closed on release `2c0ff5a`. The production build, automated combat and save tests, balance simulation and
full hosted smoke passed. The balance data and asset manifest are documented, and procedural placeholders
remain labelled. [M1 acceptance criteria](ROADMAP.md#m1--combat-laboratory-done-under-the-owner-waiver)
- **Met by automated evidence:** 1, 3, 4, 5, 7, 11, 12.
- **Logic tested, feel not judged:** 2 and 6.
- **Simulated, plus partial human evidence:** 8. Hollow wave 4 cost 74 % and 8 % of life in two
  sessions (careful at least once). Only Hollow has recorded human evidence.
- **Device and human criteria.** C8–C10 are recorded as **not verifiable — waived by the owner**. Existing sessions
  remain the evidence for the device observations above. The owner ruling supersedes the original playtest schedule.

## Known issues, most important first

1. **Stutter on the iPhone: cause found and fixed in 0.1.0-m1.4, not yet re-checked on the phone.**
   Report v2 showed 59.8 display callbacks a second but 56.5 rendered frames: the 60 fps cap skipped
   about 3 callbacks a second on a 60 Hz display, each a 33 ms frame. The game's own CPU work is
   3 ms p95. Remaining: a ~110 ms hitch on the first frame of a run.
1b. **Resolution governor selection bias (P3).** The level above a step is measured only in the noisy
   windows that triggered the step, so an undo can still end one level down (session 4 ended at
   ×0.85). With the pacer fixed there should be far fewer misses to trigger it; revisit with data.
2. **Device evidence is limited.** The owner waived further human assessment for the feel, tier and device
   criteria. Haptics, audio and thermal behaviour have no new physical measurements.
3. **Hollow wave 4 can be harsh by hand:** one Grave Knight Overhead Cleave took 45 % of life (session
   2, 74 % lost in the wave). Revisit after more sessions.
4. **End-of-wave chases confirmed by a human:** the last 3 foes took 12–16 s in Hollow waves 4–5.
5. **Risen is a difficulty cliff.**
   - Waves 1–5 are nearly free; waves 6, 8 and 10 spike.
   - In the sim, the reactive bot loses 27 % of its life in wave 8 alone.
   - An elite Grave Knight cleave takes 54 % of Risen life.
   - Proposed fix: a parameter sweep on Risen life, fire resistance and life on hit.
6. **Ascendant chase tails.**
   - In the critic's headless touch runs, a last Gorehound or cultist took 9–15 s to catch; the sim shows ≤ 7 s.
   - The report's new "last 3 foes" column will measure this on a device before the AI changes.
7. **Hollow is at the edge of its target:** the skilled bot wins 59 of 64 runs (92 %) against a ≥ 90 % target.
8. **Corners** still show about 40 % painted, dim outer zone.
9. **Warm enemy tells** share a hue with the braziers (an art-direction call).
10. **Smoke flake:** in 1 of 11 integrator runs, the "every gameplay moment filmed" check missed the fissure. It depends on what the bot does and predates this round.
11. Visual nits:
   - crit sparks briefly cover the Revenant at Ascendant;
   - the "Riposte" text pops over his body for about 0.1 s;
   - at the east gate, framing is 3 points worse.

## External API (OpenRouter)

- **Budget: US$10, approved by the owner on 2026-11-28** ("Yea approve the budget"). More needs a new approval; M2 plans
  no further spend (dungeon art, beams, labels, props, rig parts and the boss are procedural, docs/M2_SPEC.md §11.1).
- **Project spend: $0.669377** (≈ $0.67 of $10), 60 logged generations in ASSET_MANIFEST.json `generationLog`: 7 for
  the model comparison / style exploration and 53 icon generations, from which the 46 tier-I base item icons were kept
  (microsoft/mai-image-2.7-flash, ≈ $0.0105 per image).
- **Account:** tracked per generation in the manifest, not from the account total (the account also has use outside
  this project; see ASSET_MANIFEST `budget.accountBalanceNote`).
- **Credentials:** none are stored in the repo, the browser code or the logs.

## M2 progress

### Historical Increment 3 W0 contract snapshot (2026-12-01)

The table records the starting contracts and stubs at W0. At that revision `vigil` and `named` were off,
`ACTIVE_POOL` was `inc2` and `GEN_VERSION` was 1. Current branch behavior and verification are at the top of this file.


| Area | Status |
|---|---|
| Sim contract (SPEC §2.3 Inc 3): `boss_vigil`, `DamageSpec.fromStatus`, `DungeonHudState.boss`, FxEvents `boss` / `power`, `bossPhase`, SFX `boss_choir` / `ember_lane` | Implemented (types; the two SFX are ≈ 10 ms stubs) · auto-tested (`w0-contracts`, `dungeon-inc3-w0-stubs`, `audio-w0-stubs`) |
| Hit hooks, registrar, ability params (`sim/hitHooks.ts`), PowerClock + its carry seam, power registry, kit, stealth | Implemented as FINAL helpers · auto-tested (`powers-inc3-w0-stubs`) · **not yet consulted by the damage pipeline** (A-lead wires it in Inc 3) |
| The 15 named powers (`sim/items/powers/<file>.ts`), `installPowers`, `tempMore`, field damage | **W0 stubs** (no effect) · each pinned in its stream's test (`tests/powers/<file>.test.ts`, `powers-inc3-w0-stubs`) |
| Ground fields (`sim/fields.ts`; step-6 hook) | Listing and expiry implemented · auto-tested · damage ticks and pull **planned** (A-lead) |
| Named drops gated per world (`LootContext.pool`, `worldLootPool`; R2) | Implemented (wired in the loot runtime) · auto-tested (`loot-inc3-w0-stubs`: a hard-pity elite roll is a Legendary only in an 'inc3' world) · not used yet (F sets it) |
| `GEN_VERSION` decision (R1): stays 1 until B's 5 × 5 generator; the bump shifts every saved floor | Pinned against a frozen real Inc 2 floor-3 save (`meta-inc3-w0-stubs`: 'exact' now; 'shifted' to the Vigil floor's entry under a simulated GEN_VERSION 2, ground to Recovered, nothing else lost) |
| The Vigil content, floor-3 conventions, `RoomStart.vigil` / `RoomInstance.vigil`, an authored 5 × 5 Vigil floor (antechamber + 2 × 2 arena) | Implemented as content / fixtures · auto-tested (`dungeon-inc3-w0-stubs`: quotas, budgets, stamps, flood fill, drift) · the boss itself, its script and the generator change are **planned** (B) |
| Vigil RunDoc ops (`recordBossPhase`, `recordBossDeath`, `vigilKillProgress`), `ProfileService.recordVigilKill?` | W0 bodies follow the SPEC rules · auto-tested (`meta-inc3-w0-stubs`) · the service member is **planned** (C) |
| UI seams: `onTryReveal`, `StairsSummary.runEnd` | Types + no-op stub · auto-tested (`ui-inc3-w0-stubs`); the BossBar, reveal button and "Leave it?" for a run end are **planned** (E / F) |
| Fixtures: 15 named items, Vigil HUD states, the Vigil floor JSON, `tests/helpers/powers.ts` | Implemented · legality and drift auto-tested |
| Lab | Unchanged: `lab-golden` unedited and green |

**Lead decisions assigned at the W0** (owner ruling 2026-12-01): item 5 (floor-3 "Leave it?") → F's flow + E's screen via
`StairsSummary.runEnd` (R5); item 6 (trapdoor re-arm only after leaving the room) → B (R16, SPEC §6.9 r2.8); item 7 (floor
view stays preview) → PLAN §4.9 cut 1 taken (R17); Q2 / Q3 defaults → ROADMAP C8 *M2 note* (R18).

### Increment 2 "The Ossuary" — streams A–F integrated, QA and fix round (2026-12-01, lead)

Built by six streams against the W0 contracts (docs/M2_INC2_HANDOFF.md), each reviewed and fixed on its branch, merged and
wired by the lead, then an integrated adversarial QA round (7 reviewers, each checked by a skeptic: 32 findings
confirmed, ~22 distinct, 6 major), a fix round (7 fixers, each re-verified by a skeptic that also repaired what it found),
and a final whole-tree check (73 QA probes re-run, cross-module invariants over 96 walked expeditions, a cross-branch
critic) whose findings were fixed and verified the same way. At that integration, Ossuary, Forge and floor view were preview features. The owner subsequently enabled Ossuary and Forge. Floor view remains opt-in.

| Area | Status |
|---|---|
| Expedition loop: title Descend card → Chapel (Descent I–V, Continue, Inventory, Forge, last expedition, save health) → three generated floors → stairs ("Leave it?" for Rare+ left, summary, Descend / Rest) → floor-3 sealed gate → results with the 3-tap prompt | Implemented · auto-tested (`app-expedition*`, `ui-flows`, `ui-chapel`, `ui-stairs`, `ui-results-expedition`) · walked headless by bots (96 expeditions, final check) · **headless smoke** ("ossuary" pass 34/34 in 6 of 6 runs — 3 by the lead, 3 by the final-check skeptic; full smoke 120/120 twice) · not on iPhone |
| Generator (B): 30 templates, `generateFloor` SPEC §6.5/§6.6, R 12–13, role quotas, one secret behind its trapdoor, floor-3 gate | Implemented · auto-tested (`dungeon-gen` seeds 1–20 × 3 floors × D I/V, golden hashes, `dungeon-templates`, `dungeon-secret`) · simulated (`dungeon-gen.sim` 1 000 + 10 000 seeds: 1 000 + 10 000 seeds × 3 floors, 0 fallbacks, 30 / 30 templates, role × R within ± 3 points of SPEC §6.2, R split 0.510 / 0.503) |
| Room director (B): activation, seal once bodies clear the doors, encounters, clear once, urn, chests, font, trapdoor (slam reveal, calm only, re-arm past 1.6 u after the ladder) / ladder, stairs, gate, death | Implemented · auto-tested (`dungeon-director`, `dungeon-resume`, `targeting-room-los`) · simulated (`dungeon.sim` 64 seeds × Descents I and V: 128 / 128 floors done, 0 stuck; unplanned trapdoor exits 3 (I) / 1 (V), 0 after the ladder) · headless smoke (seal → fight → clear → urn, slam reveal, trapdoor, ladder) |
| Loot (A): Ossuary sources (kills, elites + Embers, chests, secret, opening urn, Rare gate area 4), every Inc 2 stat with a consumer, `settleLoot` (leaving / currencyOnly), Enhance math; anchors OFF | Implemented · auto-tested (per-stat suites, `item-stat-consumers`, `loot-sources`, `loot-ci`) · simulated (loot.sim v1 on real floors, below) |
| Persistence (C): `hc.run.<id>` store, resume exact / replan / shifted / stale (rescue), frame-spread checkpoints, Rest writes the next floor fresh, two-tab read only (stale tab writes nothing; Inventory and Forge say "changed in another tab"), newer-build run slots lock only the expedition, Forge Salvage / Enhance | Implemented · auto-tested (`persist-run`, `persist-chain` incl. frozen Inc 2 saves, `persist-crash`, `meta-forge`, `save`) · headless smoke (reload → Continue through the real pagehide flush, same chamber ≤ 2 s) · **device kill / reboot / update: not yet** |
| Render (D): Ossuary procedural art, interactables, chamber bake LRU 2 within 48 MB, six Revenant gear parts, floor view (sparse bake, streaming, culling, unlit rooms), sparse-floor probe | Implemented · auto-tested · headless (SwiftShader screenshots; visual quality judged only there) · art is procedural (placeholder) |
| UI (E): Chapel, Forge, stairs + "Leave it?", floor map, expedition results, Ossuary room label, recovered items, Not saved seal; 400 ms double-tap guard on every two-press | Implemented · auto-tested (layouts at 874 × 402 / 852 × 393, both hands) · headless browser |
| Shell / audio / telemetry (F): ExpeditionSession (fades, Rest / Continue, death and rise, floor-view variant), routes, report v3 expedition sections (Loot over the whole expedition, room rows, Layouts, C7 per floor), 8 procedural SFX | Implemented · auto-tested · headless smoke · SFX are procedural placeholders, not heard on a device |
| Floor view (`floorView` preview; chamber is the default) | Implemented · auto-tested · headless only; phone sorted-layer budget ≤ 300 holds (252 + rigs ≈ 276); the SPEC §6.1 gate needs a preview session's report v3 on the phone |
| Courtyard (Inc 1) changes visible with the flags off | Per-weapon feel, the new hit stats, worn-gear rig parts, metal sparks by chest material, title card grouping, bestiary recording, the double-tap guard, the prop-slide fix · auto-tested · headless smoke (Inc 1 passes) · not on iPhone |
| Lab | Unchanged: `lab-golden` identical, `npm run sim` TTK 54/54 |

**PLAN §3.7 acceptance on the integrated build**

| Check | Result | Evidence |
|---|---|---|
| C1 generator validity, sweeps, histogram, golden hashes | **Met (simulated)** | 1 000 + 10 000 seeds × 3 floors, 0 fallbacks, 30 / 30 templates, role × R within ± 3 points of SPEC §6.2, R split 0.510 / 0.503 |
| C7 floor time P50 ≤ 5:00 / P90 ≤ 6:30 (bot × 1.3) | **Within the bounds but short:** human-paced P50 150.5 s / 156.2 s and P90 170.9 s / 193.5 s (Descents I / V; all floors 2:34 P50) — floors are ~2× shorter than the 5-minute target; owner floor times pending | `dungeon.sim`, dungeonPace.ts |
| C6 resume after kill / reboot / update, no re-drop, safe version fallback | **Auto-tested + headless smoke**; device kill / reboot / update **not yet** (owner playtest step) | `persist-run`, `persist-chain`, `persist-crash`, `dungeon-resume`, smoke reload |
| C7 a floor offers a decision; harness proxy ≥ 80 % | **Not met in the harness: 37.9 % of floors** (owner decision: proxy definition / carried by report v3 decision logs from real floors, Inc 3–5) | `loot.sim`; report v3 C7 line (game now logs mixed, competing and Forge decisions) |
| C4 all 46 / 62 roll with exact tooltips | **Met (auto-tested)** | `item-describe`, `affix-eligibility` |
| C2 (part) rates measured from real floors | **Measured (simulated)**: 169.9 item rolls / h, Rare 13.45 / h, Grave Ash 860 / h, Oath Embers 18.8 / h (Legendary is Inc 3) | docs/LOOT_REPORT.md v1 |
| Lab unchanged | **Met** | `lab-golden`, sim TTK 54/54 |
| Docs match code (quality gate 4) | **Met (auto-tested)** for the SPEC §12.2 Inc 2 scope | `content-docparity` |
| Floor-view gate measured (SPEC §6.1) | **Not yet**: the probe's part passes headless only; frame p95 / draw calls / door frames need a preview session on the phone | sparse-floor probe; report v3 |

**Decisions (owner ruling 2026-12-01: no further playtests, the lead decides with defaults and the harness)**
1. **C7 decision proxy** 37.9 % of floors vs ≥ 80 %: the proxy definition stays; C7 is judged by the harness alone
   (there will be no human decision logs). Inc 5 tunes data levers against it; if it stays below 80 % it is recorded
   as not met.
2. **Grave Ash rate** 860 / h vs the SPEC §4.12 estimate ≈ 240 / h: re-measured and tuned in the Inc 5 calibration
   (data only); unchanged until then.
3. **Floor length** (bot × 1.3 P50 2:34 vs the 5-minute target): decided in the Inc 5 calibration with `dungeon.sim`;
   unchanged until then.
4. **P(interesting Rare by 30 min)** 77.2 %: re-measured with the anchors live (Inc 3).
5. **Floor-3 gate "Leave it?"**: yes, the same rule as the stairs (Inc 3, where the gate leads to the Vigil). Assigned at the
   Inc 3 W0: F + E (`StairsSummary.runEnd`, hand-off R5).
6. **Trapdoor re-arm:** a trapdoor the hero has climbed out of re-arms only after the hero leaves the room (Inc 3, B).
   Assigned at the Inc 3 W0: B (hand-off R16; SPEC §6.9 r2.8).
7. **Ossuary and Forge flags:** `on` from 2026-12-01; the floor view stays `preview` (its SPEC §6.1 device gate cannot
   be measured).
8. **Newer build's expedition lock:** kept as built.
9. Lead notes: SPEC §6.10 300-sprite budget recorded as phone-only (4:3 tablet ≈ 347, pinned at 360); Inc 3 audio boot-bake headroom 480 samples; smoke stays non-blocking (Inc 1 flake).

**Known Inc 2 issues**
- An app kill in the one-frame window between the hero write and the run write leaves the saved expedition stats a few
  pickups short of the wallet / bag (display counters only; 7 of 26 sampled windows in a probe, 0 of 2 039 random kill
  points).
- A preview expedition saved before this build keeps its old counters (a lost urn stays lost; an inflated chamber count
  stays) — no migration can tell the cases apart.
- On a death, each banked currency pile plays a pickup chime and motes (cosmetic; many at once in the floor view).
- Piles of a fight still active in the stairs room are banked at Descend / Rest and count toward the next floor's stats.
- Two desktop windows running frames at once can still interleave inside one checkpoint spread (not reachable on iPhone,
  where one tab runs).
- The QA results prompt lists only items found since the last Continue (the rows count the whole expedition); listing
  earlier finds needs a RunDoc field (deferred).
- Courtyard report v3 keeps lifetime bake / LRU counters (as Inc 1).
- C7 'competing' approximations: a 900 s play-time window stands in for a run id; session-local record.
- During an expedition locked by a newer build the HUD shows nothing ('Not saved' is only for failing storage); the
  Chapel / Inventory seal appears once it ends.
- `meta/forge.ts` quotes give "Saving is failing" as the `blocked` reason on a read-only profile (no screen shows it; the
  screens check read only first).
- In an expedition, report v3's 'currency +N' already includes the ground-cap conversions ('converted to Ash N'); in the
  courtyard it does not — do not add them twice when reading a report.
- Abandon inside the 160 ms Descend fade records `lastExpedition.floorReached` as the floor left (practically unreachable).
- After a focus loss (blur, an iOS interruption) a finger still on the stick is dropped; the player lifts and re-touches
  (same rule as rotation; not checked on an iPhone).
- Walked bot sweep: the reactive bot can death-loop in one floor-3 elite room (Descent V seed 5, floor view; the fight
  replays identically after each rise) — bot strength, not a save fault.
- Smoke: the stairs exit is still set by scaffolding; Inc 1's desktop "summoned elites joined the fight" check flakes
  under load (passes alone).

### Increment 2 "The Ossuary" — W0 delta (2026-11-30, lead; docs/M2_INC2_HANDOFF.md)

The W0 record, kept as written: every "W0 stub" below has since been replaced by the streams' work (section above).


| Area | Status |
|---|---|
| Loot pool `ACTIVE_POOL 'inc2'`: all 46 bases and the affix families 4–9, 21, 45, 59, 64 drop (66 stays unreachable) | Implemented · auto-tested (`loot-inc2-w0-stubs`, `item-affix-eligibility`; the urn ▲ guarantee re-checked by `loot-urn-upgrade`, 900 rolls). **Courtyard drops now include stats with no consumer yet** (added damage, damage vs elites, thorns, cost reduction, bleed / poison / guard-pierce / knockback implicits, per-weapon feel): stream A adds them in Inc 2; the W0 tag is not deployed |
| Flags: `ossuary`, `forge`, `floorView` → `preview` (Device tests opt-in only; nothing new on the title even then) | Implemented · auto-tested (`w0-contracts`) |
| Dungeon contracts (B): final `RoomStart`, `RoomProgress`, `RoomArrival`, `PresentationMode`, `DungeonVersions`, floor frame and id conventions, `InteractableView` additions, drop keys, `chamberSeed` / `exitTarget`, area table, `ENCOUNTER_VERSION`, `invalidateRoutes` | Implemented (types and final helpers) · auto-tested (`dungeon-inc2-w0-stubs`) |
| `generateFloor`, `roomMap` / `floorMap`, the Ossuary branch of the room director | **W0 stubs** (the authored floors; a rectangle stamp; HUD state and interactable views only, no spawns, seals or exits) · auto-tested. The real generator, templates and director are stream B's Inc 2 work |
| Three authored 5 × 4 floors (12–13 rooms, 5–6 encounters, 1 secret behind its trapdoor, floor 3 ending at the sealed Vigil gate) in src (`content/dungeons/ossuary/fallback.ts`) and as `tests/fixtures/layouts/floor<N>.json`, plus the 20-entry loot-ci layout set | Implemented as **fixtures** (placeholder template ids, rectangle interiors) · quotas and JSON drift auto-tested · not playable |
| RunDoc v1 and ExpeditionStats final shapes; `meta/expedition.ts` ops; `meta/forge.ts` costs; the `hc.run.<id>` key | Types final · ops implemented as simple W0 bodies (stream C refines them) · auto-tested (`meta-inc2-w0-stubs`) · **no run store, resume or Forge op yet** (C) |
| Loot helpers: `LootInit.groundCap`, `refillPotions`, the floor ground merge, `enhancePreview`, `ENHANCE_COSTS`; `settleLoot` | Helpers implemented · auto-tested · `settleLoot` is a **W0 stub** (no-op) |
| Render, UI, shell contracts: `staticSolid`, `BakeStats` additions, `BakeProbeResult.floorGate`, `ScreenId 'stairs'`, new UiCallbacks, `UiManager.showChapel` / `showStairsSummary`, `Settings.lastDescent`, optional SessionHost members, the `ExpeditionSession` skeleton, 2 stub SFX ids | `staticSolid` final; the rest **W0 stubs or skeletons** (documented defaults) · auto-tested (`render-` / `ui-` / `app-inc2-w0-stubs`, `audio-w0-stubs`) · the skeleton is not reachable from the title |
| W0 review fixes (9 confirmed findings, hand-off §7): interactables named by `(kind, id, roomId)` (both sides of a door in the floor view) with an optional `roomId` on the `interact` FX; kills of a room left uncleared kept; floor-view checkpoints replace the ground and follow the hero (`RoomProgress.arrival` / `fromDoor` / `presentation`); shields under the two-hander no longer show ▲ or take the bag preselection; fallback floor 2's elite room at its §6.7 budget; SPEC §8.2 / §2.1 and hand-off ownership text | Implemented · auto-tested (each code fix by a test that fails without it: `dungeon-` / `meta-inc2-w0-stubs`, `meta-view`, `ui-inventory-layout`) · the bag-compare fix is visible in the courtyard (headless only; smoke not run) |
| Floor-view go/no-go (PLAN §3.6) | **Pending device data.** The owner's Inc 1 iPhone playtest (chamber bake probe) is 2026-12-02; no report yet, so the "> 2× over the gate" early cut cannot be applied. `floorView` stays `preview`; the Inc 2 sparse-floor probe (D) and a preview session decide (SPEC §6.1). Chamber presentation is the default and the fallback |

### Increment 1 "Courtyard Spoils" — streams A–F integrated (2026-11-28)

| Area | Status |
|---|---|
| Courtyard Spoils end to end: title card (flag `courtyard` **on**) → hero created on first entry → six encounters → opening urn after encounter 1 → reliquary after encounter 6 → results with the 3-tap prompt → Again in 1 tap; hero and bag persist across reload | Implemented · auto-tested (`app-session` full bot run) · **headless browser**: spoils smoke pass, plus an integrator end-to-end run from a fresh device in normal mode (victory and defeat paths, Again, reload, level-up in run 2) · **iPhone: not yet** |
| Items and loot (A): 46 bases / 62 affix families as data (25 / 51 drop in Inc 1), `rollItem`, stat lines, describe, equip rules, cascade, TF, pity, anchors, loot runtime (sweep, ground, landing, pickup, gather, magnet, filter, ground cap) | Implemented · auto-tested (incl. 40-item tooltip snapshot, combat isolation, doc parity for bases and affixes) |
| Opening urn's first-runs ▲ guarantee (SPEC §1.3) | Implemented at integration (keyed rebuild until the compare shows ▲) · auto-tested (`loot-urn-upgrade`, 900 rolls all ▲) · headless browser (spoils pass; e2e: maul +47.6 % Strike, bracers +17.6 %) |
| Dungeon (B): courtyard room director v0, encounter table, area scaling and rank, spawn extraction, template parser + lint skeleton | Implemented · auto-tested · simulated (bot runs; real Lv-scaled hero: skilled / reactive 12/12 at Lv 1, naive 2/12) |
| Hero, XP, estimate, interesting-Rare rule, meta inventory ops, stores `hc.account` / `hc.hero.<id>`, write-path cache, quota, reports cap, ProfileService | Implemented · auto-tested (incl. fault-injected crash runs and the M1 + Inc 1 fixture chain) · headless browser (create, save, reload) |
| Ground loot (LootLayer: beams, rings, pips, labels with encounter rules, "+N", fades, tap hit-test, gather flights), urn and chest views, level-up FX | Implemented · auto-tested (pure parts) · headless browser (render-preview with A's runtime, smoke, e2e) · device pending. Art is procedural (placeholder) |
| ProceduralIcons | Procedural placeholder · auto-tested |
| ManifestIcons (46 generated tier-I PNGs, OpenRouter, logged) | Integrated behind `manifestIcons` (on) · headless browser · known issues #14, #11 / #17, #24 |
| Chamber bake probe (Device tests) | Implemented · headless SwiftShader numbers only (indicative); the sparse-floor numbers are extrapolated from a synthetic 13-room layout · **device run is the owner's playtest step** |
| UI (E): inventory (thumb column, 2-tap equip, compare, markers, Salvage / Junk / ★ / Junk all, Sort, Worn), room label, XP bar, toasts, Rare+ arrows, title card + hero chip, courtyard results + prompt, Loot settings tab, Device tests (probe, preview features, storage) | Implemented · auto-tested (layout ranges at 874 × 402 / 852 × 393 both hands, tooltip snapshot, compare, first open ≤ 100 ms with a cold icon cache) · headless browser · manual tooltip checklist (TEST_PLAN §3.4): **not yet run** |
| Shell, input, audio, telemetry (F): CourtyardSession, bag control, loot taps + tap-through, `G` / gamepad / `I`, 15 procedural SFX (placeholders), report v3, spoils smoke pass | Implemented · auto-tested · headless browser · haptics and audio not heard or felt on a device |
| Lab | Unchanged: lab golden hashes · every M1 smoke check (see Pipeline) · `npm run sim` TTK 54/54 with identical lab tables |

### Owner report 1 (first M2 iPhone session, 2026-11-29)

| Area | Status |
|---|---|
| Courtyard Spoils on the iPhone (build 2066288): one run, defeat in encounter 4, 59.5 fps, p95 21 ms, saves ok, chamber bake 77 ms, RT 27 MB | **iPhone: played once by the owner** (PLAYTEST_LOG). Prompt not answered; no feel scores |
| PT-M2-1 results card spillover (labels wrapped, last row cut) | **Fixed** · auto-tested (`ui-results-fit`, smoke results-fit with emulated insets, ui-preview `resultsCheck`) · headless browser at both sizes with insets, Liberation / DejaVu / an Iowan stand-in · **not yet re-checked on the iPhone** |
| PT-M2-2 worn items not tappable (doll strip was read-only by SPEC §7.4) | **Fixed**: doll squares select worn items like the Worn chip; empty squares filter the bag · auto-tested (`ui-inventory-worn-doll`, `ui-first-open`) · headless browser both sizes and hands · **not yet re-checked on the iPhone** |
| Spoils smoke reliability (the pass tested a kill's Magic as the urn's; the bot died in encounter 1; filter and tap windows ran out on slow runs; CI build 2066288 gave 82/83) | **Fixed in the test scaffolding** (the game was not at fault: a probe of 80 real courtyard sessions and 4 000 ledger seeds found no urn item missing ▲) · local: 8 of 8 isolated spoils passes 25/25 and the full smoke 87/87 |

### Increment 1 fix round 2 (second adversarial QA, 2026-11-29)

| Area | Status |
|---|---|
| 10 minor findings: urn item label during the gather hold, breath heal FX, missing-hero-doc two-instance write, encounters cleared on death between encounters, run-end currency in report v3, malformed debug escapes, room label vs elite name, Rare tooltip fit, label fade by touch hit radius, HUD arrow map clear | **Fixed** · auto-tested (each with a regression test seen failing first) · headless browser for the label hold, the tooltip fit (150 Rares, both sizes) and the room label geometry (Chromium with Liberation Serif, not the iPhone's Iowan Old Style) |

### Increment 1 fix pass (QA + critic, 2026-11-29)

| Area | Status |
|---|---|
| 14 QA findings (2 major, 12 minor): pickup-flight texture crash, uid salt, save retry + stale ledger, two tabs, newer-build item values, unknown-base weapon, run-end collection order, banner quit, filter vs gather, bag-full count, junk on equip, tooltip reach, per-frame allocations, double encode | **Fixed** · auto-tested (each with a test that fails on the integrated build; the two allocation fixes are checked by reading the code and by behaviour tests, not by a heap measurement) · headless browser (the icon crash repro) |
| The breath between courtyard encounters (+1 flask charge, +25 % life after each clear but the last) | Implemented · auto-tested · simulated (24 seeds: naive Lv 1 clears 10 → 16, naive Lv 5 8 → 16; reactive / skilled unchanged within noise) · **feel not judged; a lead balance decision to confirm** |
| Gather hold (a fresh drop stays 1 s before the gather), "Open the reliquary" sub line, ▲-first preselection, grey deltas under ±3 %, "vs starter gear", tooltip affixes first / potency once / no reach, taps bag→equip with the bag press | Implemented · auto-tested · headless browser (smoke) · not on a device |

**Inc 1 known issues after the fix pass, most important first:**
1. No device evidence for anything in Inc 1 (frame rate with loot, haptics, audio, the bake probe, thumb reach).
2. The elite encounter (4) is still where weak play dies: with the breath the naive bot clears 16/24 at Lv 1 and all
   its failures are in encounter 4. A level gate or a softer area-2 elite is the next lever (`curve.sim`, Inc 2).
3. Tooltip: since fix round 2 all 4 affixes of every Inc 1 Rare fit above the fold at both sizes (headless
   measurement); 5–6 affix Rares (item level ≥ 24, beyond Inc 1) may still scroll; kind, base, implicit, drawback,
   sockets and provenance may need a scroll; the kind line can wrap leaving "1" of "Requires Lv 1" alone on a line.
   The manual tooltip checklist (TEST_PLAN §3.4) has not been run. With the bag shown, long elite names in the
   target frame ellipsize ("Ironclad Grave K…"). The long "vs equipped …" name ellipsizes (rarity and level hidden).
4. Grave Ash rate (≈ 540 / h in the harness vs ≈ 240 in SPEC §4.12): lead decision.
5. No off-screen arrow to the reliquary (the sub line names it); no level-up in a first 2-minute session (by design);
   the room label counts cleared encounters ("1/6" while fighting the second).
6. The starter weapon's uid is still `start:<heroId>:<k>` (no seed): a hero re-created under a kept id starts with its
   predecessor's starter uid. Low impact: if the predecessor salvaged it, reconcile removes it on load and re-issues
   the next starter (`k + 1`), so the hero always holds a weapon.
7. A stale second tab shows "Read only" with no explanation of why; reloading it fixes it.
7b. From the owner's session: 3 flasks unused at death (the flask may be easy to forget under pressure); 17 kills
   gave no items (8 % kill chance), so the urn's Magic was the run's only item; taps bag→equip p50 5.5 against the
   ≤ 2 target while browsing 10 items. Inventory chips "Weapons" / "Armour" may touch their 50 pt borders in Iowan
   (≈ 1 pt, estimated; fine in Liberation).
8. While an off-screen Rare's edge arrow is shown, the HUD arrow path still allocates about 565 B per frame (M1
   pattern); the no-arrow case is allocation-free since fix round 2.
9. A quit during the run-end banner before the next frame does not count that run's banked currency in report v3.

### Increment 1 "Courtyard Spoils" — W0 contract step (2026-11-28)

| Area | Status |
|---|---|
| Sim contract (SPEC §2.3): 24 stat ids with pool / clamp rules, rarity / rank / area / room / interact types, `DungeonHudState`, pickup intent fields, FX `loot` (with the item uid) / `currency` / `interact` / `level`, 25 SFX ids, 9 GameEvents with proc participants, `hash32` / `hashString64` | Implemented · auto-tested (tests/w0-contracts.test.ts, content-ids) |
| Step hooks 6a `updateLoot` / 7a `updateDungeon` | Implemented as **no-op stubs** · lab unchanged (tests/lab-golden.test.ts) |
| Item, loot, dungeon, hero, meta, profile contracts | Types implemented; functions are **documented W0 stubs** (no gameplay): stat lines empty, no drops, no XP, `createHero` = the Hollow Revenant + hero fields, in-memory ProfileService stub. Each stub's documented default is pinned in a test file of the stream that replaces it (`item-w0-stubs`, `loot-w0-stubs`, `dungeon-w0-stubs`, `hero-w0-stubs`, `persist-w0-settings`, `ui-w0-callbacks`, `app-w0-features`, `input-w0-bag`, `audio-w0-stubs`) |
| Day-2 fixtures (M2_PLAN §1.3): 12 hand-written sample items (every M2 rarity, two rings, two-handers, a veiled Legendary), a ProfileView built from them, courtyard HUD states | Implemented as **test fixtures** (not game content; ids are aligned with A's data when it lands) · shape auto-tested |
| Session interface; lab run and soak moved out of Game.ts | Implemented · headless browser (smoke 63/63 including the soak pass, in the W0 verification run and again after the W0 fixes) · **no unit test yet** (`app-session` is stream F's) |
| Feature flags + `hc.preview` opt-in (`courtyard` is `preview` at the contract tag and goes `on` at the Inc 1 integration; `manifestIcons` on, never in the single-file build); Settings keys (version 1, additive) with rules and (hidden) Loot fields | Implemented · auto-tested (incl. the real M1 save fixtures) |
| Bag control in the layout (hidden and not hit-testable in the lab), `ButtonKind` / `PressKind` 'bag' and 'loot'; visibility channel `Renderer.setBagShown` / `Hud.setBagShown` | Layout implemented · auto-tested; the two `setBagShown` methods are **W0 stubs** (store the flag; D and E use it, F calls it) |
| M2 SFX | **Stub recipes** (≈ 10 ms quiet ticks, baked after every M1 sound); real recipes are stream F's |
| Lab wave 10 renamed "The Last Watch" / "Watch Captain"; enemy XP 3/6/7/7/10, elite × 4 | Implemented · auto-tested · lab golden hashes captured after both |
| Guards: lab golden hashes, architecture boundaries (19-entry frozen allowlist; every relative import must resolve, so a `.js` spelling cannot hide an edge; `Math.random` scanned in every sim file), content ids (incl. the `hc.preview` key), content names (charset + denylist) | Auto-tested |
| CI: `pages.yml` runs typecheck → `npm test` → build; a separate non-blocking smoke job with pinned Playwright 1.63.0 | Implemented · **not yet run on GitHub** |
| Doc write-backs (SPEC §15): ROADMAP (C8 untouched, pending Q2), ITEM_DESIGN §10, GAME_BALANCE, M1_COMBAT_SPEC, ART_DIRECTION, MASTER_DESIGN, ARCHITECTURE (planned M2 behaviour labelled with its increment and stream); W0 verification fixes recorded as SPEC r2.1 / M2_PLAN r2.1 (keyboard pickup `G`, `markSeen`, currency FX, render → content rule) | Done |

### Recorded M2 facts and decisions (SPEC §15)
- **The Mythic is practically out of reach in M2:** Armour of the Last Martyr needs area 16 (Descent V floor 3 and its
  Vigil); expected first drop ≈ 7–12 h of Descent V play [est]. The journal does not count it; Device tests → "Try a
  reveal" (Inc 3) shows its beam and reveal.
- **Journal banners and Forge visuals are deferred to M3**; the 7th stash tab at 50 % journal completion ships in Inc 4.
- **The shield is not drawn on the Revenant rig in M2** (shields block passively).
- **ROADMAP C8:** Q2 took its default under the owner ruling (2026-12-01), so C8 carries the played-time *M2 note* (Inc 3
  W0); the build ships `'playedTime'` with `'firstKill'` as a one-line fallback; C8's playtest half is "not verifiable —
  waived by the owner".
- Project-level vocabulary outside the M2 name list ("Hollow", "Covenant", "Poise", "Riposte", flask) is flagged here
  for a later naming review (SPEC §3.10).
- The lab's old names "The Ashen Vigil" / "Vigil Captain" now belong to the M2 boss.

## Next objective

The next gameplay increment is **M2 Increment 4, Forge and Vault**. Start with the save and content contracts for
depth-I glyphs, sockets, sealed Verses, the shared stash and journal. **Increment 5, One More Run**, owns the
C7 decision rate, Grave Ash calibration and final automated verification. [M2 plan](docs/M2_PLAN.md)
