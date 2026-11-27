# Hollow Covenant: Status

**Updated:** 2026-11-27, after Milestone 1 polish round 2.
**Milestone:** M1 Combat Laboratory, **In progress**. Its code is complete; the device and human
evidence is missing.
**Next milestone:** M2 First Treasure Hunt, Planned.

## How each claim was checked

Each line below says how it was checked. Nothing is marked done unless it was checked.

| Label | Meaning |
|---|---|
| **Implemented** | The code exists and runs. |
| **Auto-tested** | Covered by Vitest unit or integration tests (75 files, 946 tests). |
| **Simulated** | Measured by the headless balance harness (`npm run sim`: 64 seeds × 3 tiers × 3 bots). |
| **Headless browser** | Exercised by `npm run smoke` (Playwright, headless Chromium, software WebGL) or by an automated critic. This is not a frame-rate or feel measurement. |
| **Manually tested** | A person played it. **Nothing yet.** |
| **iPhone** | Tested on a physical iPhone. **Nothing yet.** |
| **Planned** | Not built. |

## Pipeline (re-run by the lead on the final round-2 code)

- `npx tsc --noEmit`: clean.
- `npx vitest run`: 75 files, 946 tests, all passing on 3 consecutive runs.
- `npm run build`: passes; main chunk 888 kB (291 kB gzip).
- `npm run build:single`: passes; `dist-single/index.html` is 1,228 kB (382 kB gzip).
- `npm run sim`: every target met.
  - TTK is within ±10 % in 54 of 54 cases; DPS is within +5 %; survival is −6 %.
  - Output is identical to the fixer's run apart from the timing lines (deterministic).
- `npm run smoke`: 62/62 checks pass.
  - The run includes a real perfect dodge through the touch dodge button, spent with 3 of 3 crits.
  - The corner check shows 46 % of the frame off-map but only 2 % dead-black.
  - A 30 s soak completes.

## What exists and how it was checked

| Area | Status |
|---|---|
| Deterministic 60 Hz sim, hit-stop, events, procs | Implemented · auto-tested (determinism hashes) · simulated |
| Revenant: Grave Cleave combo, Leap, Gale, Earthsplitter, Grave Step, Ichor Flask, Wrath | Implemented · auto-tested · headless browser |
| **Riposte** (perfect dodge, new this round) | Implemented · auto-tested (ghost rule, spend, expiry, death) · headless browser (a real dodge through the touch button, spent with crits) · **feel and timing on a phone untested** |
| 5 enemy archetypes + dummy, elites, attack tokens, heavy lane, last stand, wall routing | Implemented · auto-tested · simulated |
| 10-wave lab, 3 tiers, tier delivery (Risen arrival, Ascendant surge) | Implemented · auto-tested · simulated · headless browser |
| Camera framing (relaxed at walls, controls and HUD kept clear) | Implemented · auto-tested · headless survey (dead-black mean 25 % → 3.8 %) |
| Outer zone beyond the walls (procedural paint) | Implemented · headless browser · art is a procedural placeholder |
| Telegraphs, husk pre-tell, damage numbers, ribbons, crack decals, rim light, flash cap | Implemented · partly auto-tested · headless screenshots |
| Touch controls, keyboard, mouse, gamepad | Implemented · auto-tested · headless browser (CDP touch) · **not on a real touchscreen** |
| Procedural audio, haptics | Implemented · auto-tested · **not heard or felt on a device** (iOS may drop the riposte haptic, which fires outside a gesture) |
| Settings, saves (dual-slot, checksummed), records | Implemented · auto-tested · headless browser |
| PWA: manifest, service worker, offline relaunch, update at next launch | Implemented · headless browser · **Add to Home Screen not tried on iOS** |
| Resolution governor, perf overlay, context-loss recovery | Implemented · auto-tested · headless browser |
| Device playtest tooling: Copy playtest report, recent reports, performance soak, build id | Implemented · auto-tested · headless browser · **never run on an iPhone** |
| Balance harness (naive, reactive, skilled bots) | Implemented · it is itself the simulation evidence |
| Loot, items, inventory, crafting, dungeons, classes 2–4, regions, bosses, endgame | **Planned** (M2–M6) |
| Generated art, icons, music | **Planned.** No OpenRouter asset has been generated, and every visual is procedural. |

## M1 acceptance criteria

The detailed matrix is in ROADMAP.md (M1).
- **Met by automated evidence:** 1, 3, 4, 5, 7, 11, 12.
- **Logic tested, feel not judged:** 2 and 6.
- **Simulated only:** 8.
- **Need the iPhone:** 9 and 10.

M1 cannot be marked Done until a person runs TEST_PLAN.md §3.2 on the reference iPhone:
- 3 sessions per tier;
- a 5 min High soak and a 30 min Medium soak;
- the platform steps;

and logs them in PLAYTEST_LOG.md.

## Known issues, most important first

1. **No human or iPhone evidence.** Criteria 2, 6, 8, 9 and 10 depend on it. Frame rate, thermal behaviour, haptics, audio, wake lock, outer-zone bake time on a device and memory are all unmeasured.
2. **Risen is a difficulty cliff.**
   - Waves 1–5 are nearly free; waves 6, 8 and 10 spike.
   - In the sim, the reactive bot loses 27 % of its life in wave 8 alone.
   - An elite Grave Knight cleave takes 54 % of Risen life.
   - Proposed fix: a parameter sweep on Risen life, fire resistance and life on hit.
3. **Ascendant chase tails.**
   - In the critic's headless touch runs, a last Gorehound or cultist took 9–15 s to catch; the sim shows ≤ 7 s.
   - The report's new "last 3 foes" column will measure this on a device before the AI changes.
4. **Hollow is at the edge of its target:** the skilled bot wins 59 of 64 runs (92 %) against a ≥ 90 % target.
5. **Corners** still show about 40 % painted, dim outer zone.
6. **Warm enemy tells** share a hue with the braziers (an art-direction call).
7. **Smoke flake:** in 1 of 11 integrator runs, the "every gameplay moment filmed" check missed the fissure. It depends on what the bot does and predates this round.
8. Visual nits:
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
- iPhone playtest feedback on M1.
