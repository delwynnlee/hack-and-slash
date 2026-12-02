# Hollow Covenant — Roadmap

**Statuses:** Done · In progress · Planned.

Day-to-day state lives in `STATUS.md` (lead-owned). This file defines **what "done" means** for each milestone.

**Every milestone's quality gate**
1. `npm run typecheck && npm test && npm run build` are green.
2. The smoke test passes (`npm run smoke`).
3. A physical-iPhone playtest is logged in PLAYTEST_LOG.md (TEST_PLAN.md §3.2), with no open P0/P1 issues.
4. Docs are updated: GAME_BALANCE.md numbers match code, and ASSET_MANIFEST.json matches assets.
5. Saves from the previous milestone load (migration test).
6. Nothing is presented as finished while it is a placeholder.

**Owner ruling, 2026-12-01.** The remaining roadmap proceeds without further human or physical-device playtests.
Gate 3 and the parts of criteria that require human or device evidence are recorded as waived. Milestones still require gates 1, 2, 4, 5 and 6
and their automated criteria. The original calendar dates have been superseded. [Decision and evidence](STATUS.md#owner-ruling-2026-12-01-no-further-playtests)

**Progress as of 2026-12-02**

| M | Name | Status | Core question |
|---|---|---|---|
| 0 | Pre-production | **Done** | Can we build it, and how? |
| 1 | Combat Laboratory | **Done** under the owner’s device and human testing waiver | Is fighting fun without loot? |
| 2 | First Treasure Hunt | **In progress** · increments 1–3 of 5 live | Does loot make you want one more run? |
| 3 | Deep Systems | Planned | Do builds emerge? |
| 4 | Classes | Planned | Do four classes feel distinct? |
| 5 | Campaign | Planned | Does the world pull you through 12–15 h? |
| 6 | Endgame | Planned | Is there a reason to play hour 25? |
| 7 | Polish and launch | Planned | Is it premium? |

---

## M0 — Pre-production (Done)

Delivered:
- Architecture decisions (PWA, PixiJS 8, deterministic 60 Hz sim) in ARCHITECTURE.md.
- Simulation contract (`src/sim/types.ts`) and presentation contract (`src/app/contracts.ts`).
- Seeded RNG and event bus (`src/core`).
- Creative brief `docs/M1_COMBAT_SPEC.md`.
- Build scripts (PWA and single-file).
- Design bible (this document set).

## M1 — Combat Laboratory (Done under the owner waiver)

**Scope**
- One arena, the Revenant, 4 abilities plus dodge and flask, 5 enemy archetypes plus a dummy, 10 waves, elites.
- Three power tiers (Hollow, Risen, Ascendant).
- Touch, keyboard/mouse and gamepad controls.
- Procedural art and audio, settings, results screen.

**Acceptance criteria**

| # | Criterion | Verified by |
|---|---|---|
| 1 | Every number in `docs/M1_COMBAT_SPEC.md` is implemented as authored (GAME_BALANCE.md §1–4) | Unit tests (damage, stats, status, combat, procs, actions) |
| 2 | Input → action start ≤ 1 frame when able; 0.2 s buffer otherwise | Integration test plus manual |
| 3 | Every enemy attack ≥ 10 damage has a ground telegraph; wind-up ≥ 0.45 s, heavy ≥ 0.8 s | Data test over enemy defs |
| 4 | ≤ 3 melee attackers and ≤ 2 casters active against the player | Integration test (wave 9) |
| 5 | Dodge i-frames honoured exactly; no hit lands inside them | Integration test |
| 6 | Hit-stop, flash, shake, flinch, death fling and overkill burst per spec; damage numbers can be disabled | Manual feel checklist (TEST_PLAN.md §3.1) |
| 7 | TTKs within ±10 % of GAME_BALANCE.md §5 at all three tiers | Simulation harness |
| 8 | Hollow: wave 4 is a careful fight. Ascendant: wave 7 cleared in < 20 s | Playtest log, at least 3 sessions per tier (in-game "Copy playtest report"; TEST_PLAN.md §3.2 B) |
| 9 | 60 fps sustained on the reference iPhone at "high" effects in wave 10; 30 min without thermal throttling at "medium" | Device playtest: in-game performance soak, 5 min High + 30 min Medium (TEST_PLAN.md §3.2 C) |
| 10 | Installs via Add to Home Screen; landscape; offline launch; pauses on background; settings persist | Device playtest (TEST_PLAN.md §3.2 A, D) |
| 11 | Deterministic: the same seed and input script give the same results | Integration test |
| 12 | Results screen shows time, kills, damage dealt/taken, highest hit, potions and dodges | Manual |

**Status on 2026-12-02.** The ten-wave lab is live at all three tiers. Automated evidence covers criteria 1, 3–5,
7, 11 and 12, including all 54 time-to-kill checks. Criteria 2 and 6 have logic and presentation coverage.
Earlier iPhone sessions covered some Hollow waves, Home Screen launch and backgrounding. The owner waived the
remaining human and device verification, including full evidence for criteria 8–10. The hosted release run for
`2c0ff5a` passed all 132 combined browser checks, closing gate 2. Sustained iPhone frame rate and thermal
behaviour remain unmeasured. Risen difficulty spikes and end-of-wave chases remain documented balance issues.
[Hosted smoke results](https://github.com/delwynnlee/hack-and-slash/actions/runs/46883212853/job/143467461374#step:6:1) · [Verification record](STATUS.md)

## M2 — First Treasure Hunt (In progress; most important)

**Three of five increments are live.** Courtyard Spoils introduced loot and inventory. The Ossuary added generated
floors and the Forge's Salvage and Enhance actions. The Ashen Vigil added the two-phase boss and all 15 named relic
powers. **Increment 4, Forge and Vault, is next** for glyphs, sockets, Verses, stash and journal. Increment 5,
**One More Run**, covers tuning and final verification. The share of simulated floors offering a mixed item comparison
or competing upgrades is 41.6% against the 80% target. [Criterion status](STATUS.md#m2-acceptance-criteria) · [Increment plan](docs/M2_PLAN.md)

**Scope**
- **One polished dungeon:** the Ossuary of the Vigil, 3 floors.
- **Procedural room assembly:** hand-authored room templates with sockets for doors, spawns, props and secrets, assembled by a seeded graph. 12–15 rooms per floor, 1 secret room per floor.
- **Boss:** The Ashen Vigil.
- **Loot:**
  - Random items: all 46 base families at base tier I; affix families 1–31 and 39–69. These need the additive stat ids in ITEM_DESIGN.md §4.3 — **the 24 ids are part of M2** (added to the sim contract in the M2 W0 step).
  - **14 Legendaries and 1 Mythic** (Armour of the Last Martyr).
  - Glyphs of depth I and Verses 1, 2, 3 and 10.
  - **Treasure Find and bad-luck protection** (Legendary pity, played-time anchors) — moved from M3 into M2 (SPEC §4.4–4.6), because criterion 2's percentiles depend on them.
- **Systems:** inventory, shared stash, Forge (salvage, enhance, socket, seal), journal v1, saves (versioned localStorage SaveStores; IndexedDB is **not** used in M2, SPEC §8.6), XP and levels to 20, area scaling.
- *M2 note:* floors have 12–13 regular rooms (inside the 12–15 above) so a floor takes ≈ 5 minutes (SPEC §6.2); the secret room and the boss chamber are extra.

**Acceptance criteria**

| # | Criterion | Verified by |
|---|---|---|
| 1 | Dungeon is replayable: 20 seeds produce valid, fully connected layouts, each with 1 secret room | Generation test (*M2 note:* read per floor — 20 seeds × 3 floors, exactly 1 secret on every floor) |
| 2 | Loot percentiles within ±15 % of GAME_BALANCE.md §8.6: first interesting Rare P50 ≈ 20 min, first Legendary P50 ≈ 54 min | Simulation harness (1 000 players) |
| 3 | Each Legendary/Mythic power has a passing Vitest test covering trigger, ICD and recursion guard | Unit tests |
| 4 | Item tooltips show exact values, ranges and tiers | Manual plus snapshot test |
| 5 | Inventory and stash usable one-handed on a 6.1" iPhone; equip and compare in ≤ 2 taps | Device playtest (*M2 note:* on a tester's 6.1" phone if Q5 finds one; otherwise the recorded substitution — the owner's 6.3" phone plus the 852 × 393 layout tests, SPEC §7.1) |
| 6 | Saves survive app kill, reboot and update; M1 settings migrate | Save tests plus device |
| 7 | A 5-minute session (one floor) produces at least one meaningful decision | Playtest log (*M2 note:* a "meaningful decision" is an **item or Forge decision** with a real alternative, SPEC §9: mixed-delta equip / keep / salvage, competing upgrades, Rare vs Legendary, a Forge spend with an alternative; navigation choices are logged apart and do not count) |
| 8 | Boss attacks are readable and all heavies are telegraphed. The first Legendary is guaranteed by played time. The Vigil grants a first-kill bonus roll per Descent and two Martyr's Tears on the hero's first Vigil kill. | Under the Q2 decision, after a hidden 45–75 minutes of play the next eligible Ossuary elite, chest, secret or Vigil reward grants a Legendary if none has dropped. Boss data, script and anchor tests cover these rules. Human readability assessment was waived. [M2 spec](docs/M2_SPEC.md) |
| 9 | ≥ 70 % of playtesters say "one more run" unprompted | Playtest log (≥ 5 testers; *M2 note:* evidence = the SPEC §9 tester protocol — no prompt on the results screen, one unprompted free-text question when a tester ends a session, judged independently by the lead and the owner) |

## M3 — Deep Systems (Planned)

**Scope**
- All 74 affix families (the §4.3 stat contract extension itself already lands in M2).
- Full Forge: Temper, Reforge with Marks, Bore, Ascend Base, Restore, Unseal.
- Glyph depths II–III; 14 Verses; Sets; TF / pity tuning for late-game areas (Treasure Find and bad-luck protection themselves ship in M2); Hunt prototype.
- Levels to 60, passives, and equipment visual layers (gloves, boots, legs).

**Acceptance criteria**
- Loot, XP and TF models validated by the harness.
- 10 distinct Revenant builds reach the M3 benchmark (area 40, wave-10-equivalent density) in simulation.
- No single affix family appears on > 60 % of best-in-slot sims.

## M4 — Classes (Planned)

**Scope**
- Arcanist, Nightstalker and Gravebinder: 12 actives, 3 Transformations each, 20 passives.
- Revenant completed to 12 actives.
- Ultimate slot (contract request).
- Mythics: Crown of the Forgotten God and The Unwritten Second.

**Acceptance criteria**
- Each class clears the M2 dungeon at Hollow-equivalent power within ±15 % of the Revenant's time.
- Blind testers identify each class from 10 s of footage.

## M5 — Campaign (Planned)

**Scope**
- Six regions, 40 enemy archetypes, 12 bosses, lore tablets, the ending choice.
- Region soundscapes and hazards.

**Acceptance criteria**
- Median first playthrough 12–15 h (playtest plus harness pacing model).
- Every region has ≥ 3 secrets.
- Every boss has ≥ 2 phases and a readable kit.
- Level at campaign end 43–47.

## M6 — Endgame (Planned)

**Scope**
- The Abyss, Nightmare Contracts, The Forgotten Gods, The Reliquary (Echo), endgame Forge (Exalt), The Hunt.
- Named items to 100–120.

**Acceptance criteria**
- Lv 60 reached at 28–32 h median.
- Any specific discovered Legendary is obtainable in ≤ 6 h of targeted play (Hunt plus Echo).
- No system requires daily login.

## M7 — Polish and launch (Planned)

**Scope**
- Art replacement per ART_DIRECTION.md (within the approved budget).
- Audio mastering, accessibility pass, performance and battery tuning, localisation-ready strings.
- Store-quality PWA icons and splash, final balance pass.

**Acceptance criteria**
- 60 fps p95 on the device matrix.
- ≤ 12 % battery per 30 min at default settings.
- Zero P0/P1 bugs.
- 30 h harness and playtest balance sign-off.
