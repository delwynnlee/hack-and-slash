# Hollow Covenant: Status

**Updated:** 2026-11-28, after four iPhone playtests and the fixes they led to (0.1.0-m1.4). M2 design started.
**Milestone:** M1 Combat Laboratory, **In progress**. Its code is complete. Device and human
evidence has started: three short Hollow sessions on the owner's iPhone (PLAYTEST_LOG.md).
**Next milestone:** M2 First Treasure Hunt, Planned.

## How each claim was checked

Each line below says how it was checked. Nothing is marked done unless it was checked.

| Label | Meaning |
|---|---|
| **Implemented** | The code exists and runs. |
| **Auto-tested** | Covered by Vitest unit or integration tests (76 files, 960 tests). |
| **Simulated** | Measured by the headless balance harness (`npm run sim`: 64 seeds × 3 tiers × 3 bots). |
| **Headless browser** | Exercised by `npm run smoke` (Playwright, headless Chromium, software WebGL) or by an automated critic. This is not a frame-rate or feel measurement. |
| **Manually tested** | A person played it: the owner, 4 Hollow sessions of 50–95 s each, waves 1–5. No feel scores yet. |
| **iPhone** | On the owner's physical iPhone (402×874 pt screen, DPR 3; model and iOS not stated), Home Screen app, build c5c35d2. The 0.1.0-m1.3 fixes have **not** been re-checked there yet. |
| **Planned** | Not built. |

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
| Loot, items, inventory, crafting, dungeons, classes 2–4, regions, bosses, endgame | **Planned** (M2–M6) |
| Generated art, icons, music | **Planned.** No OpenRouter asset has been generated, and every visual is procedural. |

## M1 acceptance criteria

The detailed matrix is in ROADMAP.md (M1).
- **Met by automated evidence:** 1, 3, 4, 5, 7, 11, 12.
- **Logic tested, feel not judged:** 2 and 6.
- **Simulated, plus partial human evidence:** 8. Hollow wave 4 cost 74 % and 8 % of life in two
  sessions (careful at least once); 3 sessions per tier are still needed, and Risen / Ascendant are
  untested by a person.
- **Need the iPhone:** 9 and 10.

M1 cannot be marked Done until a person runs TEST_PLAN.md §3.2 on the reference iPhone:
- 3 sessions per tier;
- a 5 min High soak and a 30 min Medium soak;
- the platform steps;

and logs them in PLAYTEST_LOG.md.

## Known issues, most important first

1. **Stutter on the iPhone: cause found and fixed in 0.1.0-m1.4, not yet re-checked on the phone.**
   Report v2 showed 59.8 display callbacks a second but 56.5 rendered frames: the 60 fps cap skipped
   about 3 callbacks a second on a 60 Hz display, each a 33 ms frame. The game's own CPU work is
   3 ms p95. Remaining: a ~110 ms hitch on the first frame of a run.
1b. **Resolution governor selection bias (P3).** The level above a step is measured only in the noisy
   windows that triggered the step, so an undo can still end one level down (session 4 ended at
   ×0.85). With the pacer fixed there should be far fewer misses to trigger it; revisit with data.
2. **Device and human evidence is still thin.** Criteria 2, 6, 8, 9 and 10 need more: feel scores,
   the other two tiers, the soaks, offline launch. Haptics, audio and thermal behaviour unreported.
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

- **Project spend: $0.00.** Only free metadata calls were made (listing models, checking credits).
- **Account on 2026-11-27:** $10.00 credits and $2.627 used, so about $7.37 is available.
  - Usage was $2.37 when the project began.
  - The $0.26 difference is use outside this project.
- **Budget:** US$10 proposed in ASSET_MANIFEST.json; **not yet approved**. No asset will be generated until it is approved.
- **Credentials:** none are stored in the repo, the browser code or the logs.

## Next objective

M2: the first treasure-hunt dungeon (ROADMAP.md M2). Inputs needed from the owner:
- approval of the OpenRouter budget (icon set and style exploration);
- iPhone playtest feedback on M1: feel scores, and a re-test of the 0.1.0-m1.3 build.
