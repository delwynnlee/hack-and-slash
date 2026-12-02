# Hollow Covenant — Test Plan

**Commands** (project root):

| Command | Purpose |
|---|---|
| `npm run typecheck` | Type-check |
| `npm test` | Vitest, `tests/**/*.test.ts` |
| `npm run build` | PWA build to `dist/` |
| `npm run build:single` | Single-file build to `dist-single/` |
| `npm run smoke` | Eight browser passes in headless Chromium |
| `npm run sim` | Seeded combat, dungeon, progression and loot simulations |

Single test file: `npx vitest run tests/<file>.test.ts`.

**Honesty rule.** STATUS.md records each feature as one of: implemented / auto-tested / manually tested / simulated / tested on iPhone / planned. Never upgrade a status without the matching evidence below.

---

## 1. Principles

- The simulation is deterministic and headless (`src/sim` has no DOM, and all randomness comes from `world.rng`). Gameplay is therefore tested by scripted input, not by eye.
- Every item power and passive gets a Vitest test of three things: its trigger, its internal cooldown, and its recursion guard (`procDepth`).
- Every save schema change gets a migration test that loads a fixture from the previous version.
- Balance numbers are asserted against GAME_BALANCE.md with explicit tolerances. A failing balance test means "update the doc or the code", never "loosen silently".

## 2. Automated

### 2.1 Unit tests (existing files and planned additions)

| Area | Files | Must cover |
|---|---|---|
| Damage pipeline | `damage.test.ts` | Scaling pools, crit, guard (70°/−80 %, halves poise), block, armour formula and 0.85 cap, resist cap 0.75 and pen, taken multipliers, rounding, DoT bypasses armour |
| Stats | `stats.test.ts` | flat/increased/more, pool vs scalar, clamps, breakdown uncapped |
| Statuses | `status.test.ts` | Stacking caps (bleed 5, poison 10), 0.5 s ticks, chill 30 %, shock +10 %, defaults 0.2 |
| Combat | `combat.test.ts` | Barrier → life, stagger 1.2/0.6 s, poise refill, knockback halving, overkill fling, sustain |
| Procs | `procs.test.ts` | Participant filter, depth guard, 64/step budget, ICD before roll |
| Actions / physics / projectiles | `actions.test.ts`, `physics.test.ts`, `projectiles.test.ts` | Markers, cancel windows, i-frames, collision, pierce, explode |
| Input | `input-*.test.ts` | Gesture → intent, joystick dead zones, keyboard and gamepad mapping, layout |
| Render (pure parts) | `render-*.test.ts` | Camera projection round-trip, colour utils, rig maths |
| Audio | `audio-*.test.ts` | DSP, voices, rate limits, routing, spatial, haptic patterns |
| Persistence | `save.test.ts`, `settings.test.ts` | Checksum, A/B slots, corruption recovery, migrations |
| Riposte (D2) | `combat-riposte.test.ts`, `app-riposte.test.ts`, `render-fx-riposte.test.ts` | Grave Step i-frames only (never Leap), melee / projectile / area, no DoT / friendly / < 1 damage, once per dodge, +12 Rage, ghost rule (roll start point), guaranteed crit + 50 % stagger + 30 ms hit-stop on every target of the step, 120 ms cap, ready / spent / expired, no RNG draw; attack-button glow, audio routing, haptic; gold text, slash angle |
| Fix round: ghost, heavy lane, routing, surge spots, telemetry | `combat-riposte.test.ts` (ghost never grants immunity, no "Evaded" for a ghost, expired on death), `sim-acceptance.test.ts` (heavy lane; criterion 5 counts real-body evasions only), `director-delivery.test.ts` (no co-located surge spawns), `ai-route.test.ts` (the seed-20 husk deadlock behind the SE inner wall), `telemetry.test.ts` / `telemetry-report.test.ts` (loop swap, near misses, launch line), `app-soak.test.ts` (one wake lock), `ui-offscreen.test.ts` (edge track, body clear, no allocation), `settings.test.ts` (provenance), `render-numbers.test.ts` (number sides) | A bolt / charge that passed the roll's start point still hits the real body after the i-frames; ≤ 1 heavy wind-up at a time and heavy impacts ≥ 0.8 s apart; 0 overlapping surge spawns; arrows on the screen-edge track |
| Tier delivery, last stand, prop slide, kill hit-stop (D4 / D5 / D7) | `director-delivery.test.ts`, `ai-laststand.test.ts`, `physics-slide.test.ts`, `revenant-killstop.test.ts` | Arrival windows per tier, Ascendant surge from the 2 nearest points and husks × 2, rise 0.45 s; casters / summoners press in when ≤ 2 remain; stuck cultist rings or walks to a reachable firing spot; ≥ 80 % speed kept around round props; 18 ms on a sweep's killing blow at most once per 0.25 s |
| Camera framing and outer zone (D1) | `render-camera-framing.test.ts`, `render-camera.test.ts`, `render-map-outer.test.ts` | Body never under a control or the HUD band (random walks, both hands, two inset sets), clamp wins at walls, continuity into corners, fixed-point settling, stale zones ignored; outer-zone determinism, coverage, camera-side height rule, gate paths, falloff, bake key |
| Combat FX (D3 / D7 / D8) | `render-rig-tell.test.ts`, `render-telegraph.test.ts`, `render-fx-flashcap.test.ts`, `render-fx-struck.test.ts`, `render-numbers-style.test.ts`, `render-entities-nameplate.test.ts` | Husk raised-claw pose and eye-flare curve, telegraph fill from 40 % with a midpoint pulse and an above-bodies outline, flash cap near the player, crack cooling, connecting-swing ribbon, number outline and player-damage contrast, elite nameplate rule |
| HUD (D6 / D8) | `ui-offscreen.test.ts`, `ui-banner-countdown.test.ts`, `ui-banner-duck.test.ts`, `ui-hud.test.ts` | Edge-arrow placement (72 directions, both hands, spacing, clear of controls), live banner countdown, banner fades when the Revenant stands under it, wave counter keeps the count at victory / defeat |
| Playtest tooling (D9) | `telemetry.test.ts`, `telemetry-report.test.ts`, `persist-reports.test.ts`, `app-soak.test.ts` | Histogram percentiles and buckets, timeline, death attribution (telegraphed or not), per-wave logs, report formatting and soak verdicts, recent-report storage (cap 10, corrupt slot, refused writes), soak URL parsing, wake-lock states, the autoplay bot clearing a real wave 10 |
| iPhone playtest fixes (0.1.0-m1.3) | `render-lighting-resize.test.ts`, `render-governor.test.ts`, `telemetry.test.ts`, `telemetry-report.test.ts` | Light overlay covers the viewport after portrait → landscape (fails on the old in-place resize); governor undoes a step that did not cut misses by a quarter and locks above it, keeps one that did, reset clears; fps = frames ÷ played time (16/17 ms Safari timestamps read 60, not 58.8); cpu p95 / max; hitch ≥ 100 ms on the timeline; display callbacks per second (120 Hz); between-waves row |
| **M2 Inc 1 — shell, input, audio, telemetry (F)** | `app-session.test.ts`, `app-loop-edges.test.ts`, `app-features.test.ts`, `input-bag-layout.test.ts`, `input-tap-through.test.ts`, `audio-routing-m2.test.ts`, `audio-w0-stubs.test.ts`, `telemetry-v3.test.ts` | CourtyardSession on the real ProfileService (run start writes the advanced ledger; a full bot run: 6 frame-spread clear saves, the opening urn Magic, run end gathers / flushes / shows the courtyard results with spoils; defeat after the banner; `?forceDrop`; mid-run equip re-applies the loadout; bag view; abandon); the soak extraction (bot intent, pill, report); debug URL parameters; one label tap / G press per sampled intent over a 3-step frame; preview opt-in, side-file features off in the single file, the icon provider; the bag circle clear of the arc / cluster / pause / joystick at scales 0.8–1.3, 874 × 402 and 852 × 393, both hands, its badge; loot hit-test inside pointerdown, the reveal haptic in the touch-down, tap-through (≤ 200 ms, < 8 pt, only outside encounters), mouse loot clicks, G / I / D-pad down / Back; loot FX → sounds (rarity, rising gather cascade, throttled bag full), loot haptics, the dungeon intensity branch (lab unchanged), the Inc 1 recipes and the ≤ +25 % boot-bake budget; report v3 rooms / pickups by method / taps bag→equip / dead taps / decisions ≤ 20 / transition bucket / Markdown sections, lab reports unchanged |
| **M2 Inc 1 — other streams** | A: `loot-*`, `item-*`, `affix-eligibility`, `tf`; B: `dungeon-courtyard`, `enemies-area`, `dungeon-templates`; C: `hero-*`, `xp-curve`, `estimate`, `interesting`, `meta-*`, `persist-*`, `reconcile`; D: `render-loot-layout`, `render-icons`, `render-probe`, `render-camera-framing`; E: `ui-tooltip`, `ui-compare`, `ui-inventory-layout`, `ui-first-open`, `ui-prompt`, `ui-hud-dungeon`; L: `lab-golden`, `arch-boundaries`, `content-ids`, `content-names` | See M2_PLAN §2.8 and each file's header |
| **M2 Inc 1 — fix pass (QA + critic, 2026-11-29)** | `render-loot-icon-cache.test.ts`, `loot-uid-salt.test.ts`, `persist-profile-fixes.test.ts`, `loot-pickup-fixes.test.ts`, `meta-item-edges.test.ts`; additions in `app-session` (quit during the run-end banner), `dungeon-courtyard` (the breath), `ui-hud-dungeon` (allocation-free room key, "Open the reliquary"), `ui-inventory-layout` (▲-first preselection, urn tie-break), `ui-tooltip` (no reach, potency once), `ui-compare`, `telemetry-v3` (bag press counted) | Each QA finding has a test that fails on the integrated build: icon textures of active flights are never destroyed (LRU, retire until landed); uids salted with the ledger seed (re-created hero not suppressed); failed writes retried, no stale ledger after a rollback; a stale second instance is refused (read only); one HeroDoc encode per write; play time accumulates without a doc copy per frame; run-end collection by rarity then newest; bag-full refusals once per item; filter-hidden items leave the gather queue; junk cleared on equip; newer-build item values preserved; unknown-base weapon = no weapon |
| **M2 Inc 2 — shell, audio, telemetry, smoke (F)** | `app-expedition.test.ts`, `app-expedition-settle.test.ts`, `app-expedition-routes.test.ts`, `app-transition.test.ts`, `telemetry-rooms.test.ts`, `app-inc2-w0-stubs.test.ts`, `audio-w0-stubs.test.ts`; smoke pass "ossuary" (`scripts/smoke/ossuary.mjs`) | ExpeditionSession on B's real generator / stamp / director, A's loot runtime and C's real ProfileService (plus a C-contract fake recording the published call orders): a new expedition at the floor entry; door / trapdoor / ladder chamber transitions (suspend, fade out timed from the frame after the toggle, swap at black with clock 'transition', fade in; the doc follows; the ledger carries over; attachWorld before checkpoint); revisits; saved ground back in the map frame (FLOOR frame in the RunDoc); frame-spread checkpoints at `checkpointSeq` and pump otherwise; the live RunDoc pulled by the profile; onHidden flush; title keeps it resumable, Abandon ends it; stairs (summary, Go back, Descend to floor 2 with completeFloor → enterFloor → stairs checkpoint; a pause at the stairs re-shows the summary on resume; spoils this floor's only), Rest → Chapel (Forge highlighted) → Continue (resume ms from the tap on the shell clock, not the rAF timestamp); NoExpeditionToResume; the shifted notice; the death booked in the defeat frame (detach → noteDeath → death checkpoint at the entry, then runInfo → attach → checkpoint at the rise; an app kill or a quit during the fall / the rise fade resumes at the entry with deaths 1 and attempt + 1; nothing of the fall is checkpointed; a death under a fade-in); the floor-3 gate results (after the gate `runDoc()` is null and onHidden writes nothing, Continue finds nothing; Abandon during the banner shows the results once); the results' flasks / dodges / highest hit over every chamber; the best find across checkpoint windows and a mid-floor Continue; navigation 'branch' (after the exit was seen) and 'secretDetour'; a fixed seed reproduces the floor; the floor view (no door exits, room-change checkpoints, the in-world trapdoor fade, R19). Settle order (settleLoot before groundSnapshots at a door, the floor view's rebuilt trapdoor, the gate, end, Abandon; never on a death). Routes (`expeditionRoutes.ts`, what Game spreads into UiCallbacks): every expedition entry point inert while `ossuary` is off or not opted in (a running expedition keeps its controls if the preview is switched off mid-run); Rest / Abandon / Descend routing; the gate banner's Abandon keeps the results; R18 abandons only a validated saved expedition (a stale RunDoc is left for the rescue). SwapTiming (`begin`, `stepDt`, `book` — the very calls Game.frame makes): one SIM_DT after a transition launch, the swap frame and the next in the transition bucket, held (suspended) frames out of FrameStats and played time; "frame after fade-in" = the first frame once the fade-in ended. Report v3 expedition rows (per visit: clear s, kills, swap / bake ms, RT MB), the Ossuary Run line (game time, floor times, secrets found), Saves `run` chars, C7 per floor. The Inc 2 SFX recipes (real, audible, deterministic, ≤ +25 % boot bake). Smoke: Descend, a door (overlay opaque at the bake, a dark fade screenshot, tagged frames), trapdoor / ladder, stairs → floor 2, reload → Continue, a context loss; since the integration the pass drives the real game with no PEND (only the stairs exit is still scaffolded). **Source checks (greps, not behaviour; Game needs a GPU):** `app-transition` "Game.ts wiring" (SwapTiming calls and `book` routing) and `app-expedition-routes` (Game spreads `expeditionCallbacks` and asks `courtyardAbandonsExpedition`) |
| **M2 Inc 2 — streams A–E** | A: `cost-reduction`, `guard-pierce`, `hit-added-damage`, `hit-status-chance`, `hit-strike-resolved`, `item-enhance`, `item-stat-consumers`, `potion-charges`, `thorns`, `weapon-feel`, `loot-sources`, `loot-ci`, `content-docparity`; B: `dungeon-gen`, `dungeon-director`, `dungeon-secret`, `dungeon-resume`, `dungeon-dump`, `dungeon-run`, `dungeon-templates`, `targeting-room-los`; C: `persist-run`, `persist-chain` (frozen `tests/fixtures/saves/inc2/profile.json` + `profile-real.json`), `persist-crash`, `hero-carry`, `meta-forge`, `meta-journal`; D: `render-chamber-budget`, `render-floorview-node`, `render-fx-armored`, `render-ossuary-art`, `render-rig-gear`, `render-rockplan`, `render-sparse-plan`, `render-walls`, `render-mapkey`; E: `ui-chapel`, `ui-floormap`, `ui-flows`, `ui-forge`, `ui-hud-ossuary-label`, `ui-recovered`, `ui-results-expedition`, `ui-stairs` | PLAN §3.8: every Inc 2 stat with a consumer and a test; generator guarantees (seeds 1–20 × 3 floors × D I/V, golden hashes, 1 000 / 10 000-seed sweeps in `dungeon-gen.sim`); director rules (activation, seal when tiles clear, unseal, clear once, route invalidation, no live foe outside the active room, last stand, trapdoor calm-only and re-arm hysteresis); RunDoc ↔ ledger validation, the save chain, crash loops, carry; LRU 2 → 1 within 48 MB, ≤ 16 live chunks, the phone ≤ 300 sorted budget; Chapel / Forge / stairs / floor-map / results layouts at 874 × 402 and 852 × 393, both hands |
| **M2 Inc 2 — QA fix round and final check (2026-12-01)** | `app-expedition-stats` (urn after a straggler transit, reliquary not a chamber, results after Continue, one best find, "Leave it?" offered), `app-report-bakes`, `ui-armed-doubletap` (fake timers + a source scan for new two-press buttons), `ui-inventory-competing`, `persist-savestore-cache`, `render-preview-dungeon`; additions in `app-expedition` / `-settle` (leaving and currency-only settles, Loot settings across doors, the floor ground cap as installed, a chamber restores only its own ground), `app-report-inc2` (whole-expedition loot, Layouts line, probe-part wording), `persist-run` (two tabs: the stale one writes nothing; stale on the run only), `persist-chain` (fixture presence), `save` (seq after remove + invalidate), `physics-slide` (wall-flush and corner props), `dungeon-director` (ladder arrival, trapdoor revealed mid-fight), `dungeon-run` (unplanned trapdoor exits counted); final check: `app-expedition` (Rest at the floor-1 and floor-2 stairs with Continue on a fresh ProfileService, chamber and floor view; the fold guard), `persist-run` (newer-build run slots lock only the expedition; the cause on the run lock), `persist-profile` / `-fixes` (read-only refusal texts by cause), `ui-inventory-readonly`, `ui-forge` (lock texts by cause), `app-report-inc2` (currency = wallet gain over door, gate, Abandon; a Continue counts its own session) | Each QA finding's fix has a regression test that fails without it (mutation-checked by the fixer and again by a skeptic) |
| **M2 Inc 3 — powers and the Vigil** | `tests/powers/*.test.ts`, `powers-safety`, `boss-data`, `boss-script`, `app-expedition`, `persist-vigil` | All 15 named powers, cooldowns, recursion and unequip. The boss suites check attack data, telegraphs, the transition and ember lanes. Session and persistence tests cover retry, partial checkpoint writes, and booking a kill once after a reload. |
| **Planned M2 Inc 4** | Stash tests | Moving items between bag and stash |

### 2.2 Integration tests (`tests/helpers/combatHarness.ts`)

- **Telegraph rule.** For every enemy def, every attack with damage ≥ 10 spawns a telegraph, with wind-up ≥ 0.45 s (heavy ≥ 0.8 s).
- **Attack tokens.** In wave 9, never more than 3 melee attackers and 2 casts active at once (sampled every step).
- **I-frames.** A scripted dodge through a Knight cleave takes 0 damage. The same timing without the dodge takes the full hit.
- **Buffer.** An attack pressed 0.15 s before a swing ends starts on the first eligible frame; one pressed 0.25 s before is dropped.
- **Determinism.** Two runs with the same seed and input script produce identical entity state hashes at t = 60 s (`tests/sim-acceptance.test.ts`, criterion 11: identical hashes every 10 s over 75 s, a different seed differs, and stepping another world in between every step changes nothing).
- **Run recording.** A finished run is persisted on the frame it ends, before the results delay (`tests/integration.test.ts`).
- **Waves.** A scripted Ascendant bot clears waves 1–10. A Hollow idle bot is defeated in wave 1–2 (proves enemies threaten).

**Frozen Vigil save.** `tests/app-expedition.test.ts` loads the account, hero and run slots in `tests/fixtures/saves/inc3/profile-vigil.json` and compares them with the recorded values. The fixture has one prior Vigil victory and an equipped Penitent’s Coil. On Continue in Descent II, the boss starts phase 2 at half life. The hero recovers the phase-start life fraction and the Coil’s remaining cooldown. The fixture deliberately records a lower life fraction for the later live checkpoint. A staged kill and exit through the gate must clear the run and preserve the equipped relic, victory record and boss journal. The older Inc 2 floor-3 fixture stays in `tests/persist-chain.test.ts` to check the generator-version change.

### 2.3 Simulation harness (headless, `tests/balance/`, `npm run sim`)

| Suite | Method | Pass criterion |
|---|---|---|
| TTK | Bot holds Grave Cleave vs each enemy (cold / hot Rage), 160 trials per cell per tier | Mean within ±10 % of GAME_BALANCE.md §5 |
| Survival | Hollow bot with no dodges or flasks vs 3 husks | Median time to die 10.8 s ±20 % (GAME_BALANCE.md §6, after balance pass 1) |
| Full labs | 3 tiers × naive / skilled / reactive bots × 64 seeds, 10 waves (reactive = skilled seen 0.25 s late, 15 % missed reactions, blind beyond 11 u); per-wave damage and engagement time (first enemy active → last kill) | Tier feel targets in GAME_BALANCE.md §10 |
| Loot (`loot.sim.ts`) | 1 000 simulated players per profile across three hours of play. Uses generated floors, real drop rolls and modelled fight durations | `docs/LOOT_REPORT.md` records the M2 C2 percentile verdict, pity rate and sensitivity runs |
| Ashen Vigil (`boss.sim.ts`) | Full arena fights at Descents I and V with on-curve gear, 16 seeds per Descent for each of the skilled and reactive bots by default | Every skilled run wins and the skilled median time from arena seal to defeat is 60–100 s at each Descent. The report also prints reactive outcomes, deaths and timeouts |
| XP through level 60 (planned) | Pacing model against the §7 table | Cumulative hours at Lv 15/40/60 within ±10 % |
| Sim cost | 60 enemies plus projectiles, 10 000 steps | Mean step ≤ 1.0 ms on the CI runner (headroom for an iPhone at 60 Hz) |

The harness writes `docs/SIM_REPORT.md` (date, seeds, per-wave tables, verdicts; `SIM_OUT=-` writes nothing) and prints a summary. Overrides: `SIM_SEEDS`, `SIM_TIERS`, `SIM_BOTS`, `SIM_TTK_TRIALS`, `SIM_PATCH` (try enemy numbers without editing content). Each milestone report summary is appended to STATUS.md by the lead.

### 2.4 Smoke test (`npm run smoke`, Playwright, headless Chromium)

The default runner serves `dist/` through Vite on port 5180. Pass `--build` to rebuild first. The eight browser passes are `mobile`, `staged`, `soak`, `rotate`, `desktop`, `spoils`, `ossuary` and `vigil`. The first four checks below belong to the single `mobile` pass. The lab passes use `?noGovernor` for consistent rendering.

1. **iPhone landscape (852 × 393 pt, touch, 3×).** Title (build id `Build <hash>[+] · <date> UTC` in the corner) → The Hollow: a real fight driven by CDP multi-touch (joystick, held attack, ability taps, Earthsplitter drag-aim, dodge, flask) until wave 1 is cleared and every ability was used. Asserts damage, kills, wave progress, movement health, HUD / controls separation, the flask's unusable state at full life, banners in the top 30 % of the screen, the floor-bake cache, frame pacing, no console errors.
2. Pause → quit → The Ascendant: enemies die much faster. Forced WebGL context loss → the run pauses; restore → the floor is re-baked (luminance check).
3. `?startWave=4` Hollow run: the Revenant walks up without attacking until the Grave Knight's heavy telegraph is filmed, then stands idle and falls → results screen with all M1 fields → **Copy playtest report** (clipboard permission granted) is read back: Markdown headings, `**Run** The Hollow`, the build id.
4. Offline relaunch (context offline) → title served entirely by the service worker → a run starts.
5. **Staged readability moments** (one Hollow run; the simulation is held by the game's own hit-stop while a moment is filmed, and the renderer gets a small effect-time budget so effects show as they were):
   - the Revenant teleported into the north corner during the intro: the frame sees beyond the walls (off-map share > 10 %, ~46 %) and the WebGL frame's dead-black share (Rec. 709 luma < 6/255, HUD hidden) is ≤ 20 % (~2 %);
   - wave 1 (3 husks), the Revenant moved to the corner farthest from them: one edge arrow per off-screen enemy, centres on screen and off every control;
   - a husk claw 3–16 % into its wind-up (decal + raised claw + eye flare);
   - a husk claw about to land on the Revenant (74–95 % of its wind-up, Revenant inside the shape) is rolled through with the **touch dodge button**: a real perfect dodge → Riposte ready (gold text emitted, attack button `is-riposte`, 1.2 s window); attack is then pressed and the riposte must be spent by a cleave step whose hits are all crits (an expired window is retried with another real dodge, up to 3 times). If 10 attempts never connect, ready is injected through the FX contract only so the remaining stills get filmed, and both riposte checks FAIL;
   - a blow on the Revenant (player damage number) and a Sundering Slam hit (crack decal + dust ring).
   Life is topped up during the staging so it never ends in a defeat.
6. **Performance soak** `?soak=1&soakMinutes=0.5`: starts at boot, ends by itself after 30 s of played time and opens its report (thermal verdict, 60 fps check, loops); soak loops are not lab records.
7. **Rotation:** an autoplay run boots in portrait (393 × 852), the viewport turns to landscape, and the light / darkness overlay must cover the whole new screen (iPhone playtest 2026-11-28: it stayed at portrait size).
8. **Desktop (1280 × 720).** WASD + mouse + held click, Q/E/R, Space, F, Esc pause / resume; stubbed gamepad: a dodge tapped inside a hit-stop is kept, an A held through the pause menu does not attack; sandbox elites → defeat → results → records persisted.

9. **Courtyard Spoils (M2 Inc 1, `scripts/smoke/spoils.mjs`)**, iPhone landscape touch with `?devSave=1&courtyardSeed=7&forceDrop=rare` (the `courtyard` flag is 'on' since the Inc 1 integration, so no `hc.preview` opt-in): title shows the spoils card and the lab card with the M1 selectors → Settings → Loot: gather and walk-over off → the run is a courtyard session; the bag control is shown (Renderer / Hud `bagControlShown`) and clear of the ability arc and cluster at control scales 0.8 / 1.0 / 1.3 → the forced Rare drops with a beam and a label → while sealed, a tap on loot inside the joystick zone does nothing → "Hide Magics below 5": the opening urn's Magic drops hidden within 60 s of play; Off shows it → between encounters a tap-through and a label tap (or the item's 56 pt circle) outside the zone pick items up → the urn Magic compares as an upgrade (▲, SPEC §1.3) → bag badge → bag control → inventory with the unseen ▲ (else the newest unseen Magic+) preselected → Equip, ≤ 2 taps from the bag control with the bag press counted → the hero's stats changed → close resumes → report v3 counts the bag open and taps bag→equip (bag + Equip = 2) → reload: the hero still wears the item (`hc.dev.`). Before each asserted tap the simulation is held with the game's own hit-stop and the hero moved next to the item (the staged pass's teleport technique); the tap is a real CDP touch with explicit event timestamps 80 ms apart (`TouchScreen.quickTap`). Screenshots spoils-01-title, 02-rare-beam, 03-picked-up, 04-inventory, 05-equipped, 06-reload-title.

10. **The Ossuary (M2 Inc 2, `scripts/smoke/ossuary.mjs`)**, iPhone landscape touch with the `hc.preview` opt-in (`ossuary`, `forge`) and `?devSave=1&dungeonSeed=50` on generator version 2: title Descend card → Chapel → Descend; a tile-BFS joystick walk through door gaps (the director sets each door exit); chamber 1 seals, the fight is won with the smoke bot, the doors open, the clear and the opening urn's gather cascade fire; a held attack (Sundering Slam) beside the hidden trapdoor reveals it (slam distance ≤ 1.6 u recorded), stepping on it enters the reliquary and the ladder returns; the stairs summary → Descend to floor 2 (the stairs exit itself is still set by scaffolding, reason in the header); after a door on floor 2 the hero's life is set to a marker and the page reloads with NO explicit flush: the newest `hc.dev.run` slot holds the marker (the real pagehide flush) and Continue resumes the same chamber with that life within 2 s; a forced WebGL context loss in that chamber pauses the run, play resumes after the restore, and the restore re-bakes the same chamber (bake key unchanged).

11. **The Ashen Vigil (M2 Inc 3, `scripts/smoke/vigil.mjs`).** In the iPhone-sized touch context, load the six saved slots from the Increment 3 hero and use the default feature flags. Open each Device Tests reveal demo, tap the veiled Legendary or Mythic, read the named rarity/base banner and return to title through Pause → Abandon. The pass compares saved progression before and after each demo. Start a dev-save expedition with `?devSave=1&bossPhase=2&dungeonSeed=7`, check the half-life boss and checkpoint, and photograph the live 1.2 s ember-lane telegraph. Reopen the game with only `?devSave=1` and Continue. A lethal enemy attack must record exactly one death and return the hero to the same phase with the saved carry. The touch bot then kills the Vigil, walks through the open far gate and checks the results heading and the first-kill reward of two Tears.

   The browser pass protects the hero while waiting for the lane, stages the hero at 1 HP for the death check and stages the boss at 1 HP for the killing blow. Full-health fights and time-to-kill measurements run in `boss.sim.ts` (§2.3). The seven `vigil-*.png` screenshots cover both relics before and after reveal, the lane, the retry and victory.

Run selected passes with `npm run smoke -- --only staged,soak`. The `--port <n>` option selects another preview port, and `SMOKE_DEBUG=1` logs the staged moments. To use an existing preview, run `node scripts/smoke.mjs --url http://127.0.0.1:<port>/ --only vigil`.

**Touch Earthsplitter capture.** The mobile pass records the drag aim separately from the eruption. After a real Earthsplitter cast, the probe sums the lengths of the fissure’s emitted impact segments in that world. Once they span at least 3 world units, it can freeze the effect within 0.15 s of a segment and take `mobile-06-fissure.png`. A staggered wind-up or a cast directly into a wall may yield no usable image. The driver lets a late cast finish, retries on cooldown if the fight continues, and carries a missing shot forward to the Ascendant run. If both live fights miss the eruption, a fresh practice run places the training dummy in an open lane. Real touch attacks earn the 35 Rage and a drag on the Earthsplitter button triggers the filmed fissure. The practice run comes after the performance and combat measurements.

Short moments (a wind-up, a sweep, a spin, a fissure) are filmed through an in-page "moment freezer" (scripts/smoke/probe.mjs): after every simulation step it checks the wanted moments and, when one happens, holds the simulation with the game's own hit-stop until the screenshot is taken. Software WebGL renders ~4 fps, so without it a screenshot lands too late.

Screenshots (`test-results/smoke/`): mobile-01-title, 02-hollow-fight-closeup (wave 1, else 2), 03-mid-swing, 04-enemy-telegraph, 05-earthsplitter-aim, 06-fissure, 07-leap, 08-reaping-gale, 09-pause, 10-ascendant-swing, 11-ascendant-fight, 12-banner-combat, 13-knight-heavy-telegraph, 14-results, 15-context-restored, 16-arena-corner, 17-husk-claw-early, 18-riposte-ready, 19-riposte-spent, 20-offscreen-arrows, 21-player-damage, 22-slam-crack, 23-soak-report, 24-after-rotation; desktop-01-title, 02-combat, 03-pause, 04-defeat, 05-results.

## 3. Manual

### 3.1 Feel checklist (each build touching combat)

| Check | Expected |
|---|---|
| Light swings | 0 ms hit-stop; a killing blow from Grave Cleave steps 1–2 gets 18 ms (at most one per 0.25 s) |
| Crit | +25 ms hit-stop, gold number |
| Sundering Slam | 70 ms hit-stop, shake 0.35, crack decal and dust ring |
| Leap | 80 ms hit-stop, shake 0.5, crack decal and dust ring |
| Riposte (perfect dodge) | Rolling through a blow that would hit: gold "Riposte" text, a bright metallic ring, a medium haptic (best-effort), the attack button glows gold for 1.2 s; the next cleave hit is a crit with +30 ms hit-stop |
| Hit flash | 0.08 s on every hit |
| Husk flinch | Flinches but keeps its wind-up unless poise breaks |
| Corpses | Fling along the hit, fade after 6 s; overkill bursts |
| Damage numbers | White normal, gold crit, red-orange player (dark outline); can be turned off |
| Grave Knight | Guard visibly blocks from the front; flanking or Earthsplitter opens it |
| Telegraphs | No hit lands without a visible telegraph (≥ 10 damage) |

### 3.2 Physical iPhone playtest (criteria 8, 9 and 10)

The owner waived further physical-device and human playtests on 2026-12-01. Record M1 criteria 8–10 and subsequent device-only criteria as **not verifiable — waived by the owner**. The earlier device observations remain in PLAYTEST_LOG.md. Inc 3’s Chromium smoke covers touch routing, visible banners, screenshots and game outcomes. Physical haptic strength, Safari audio timing, thermal behaviour and on-device frame rate have no new measurements.

The reference iPhone protocol and its tools are retained below.

- **Copy playtest report** (pause menu and results screen): the run as Markdown, measured fields
  filled in (frame-time percentiles per minute, long frames, governor steps, audio / background /
  context-loss events, per-wave clears, hits taken by attack, every death with its cause and whether
  it was telegraphed). It pastes straight into PLAYTEST_LOG.md.
- **Settings → Device tests**: the **performance soak** (5 / 15 / 30 min of autoplay on Ascendant
  wave 10 at the current effects setting, with a thermal verdict at the end), the **last ten
  reports** (kept across app kills, each with Copy / View) and the **build id**.
- **Build id** in the title screen's bottom-left corner: `<git hash>[+] · <build time UTC>`; `+`
  means the build had uncommitted changes. Every report repeats it.

If Copy is ever blocked, the report opens as selected text: use the iOS Copy menu. To get a report
off the phone: paste into Notes / Mail / Messages and send it to the computer.

**A. Install (once per build) — criterion 10**
1. On the computer: `npm run build`, then serve `dist/` over HTTPS (a static host, or an HTTPS
   tunnel to `npm run preview`). The service worker needs HTTPS.
2. On the iPhone in **Safari**: open the URL → Share → **Add to Home Screen** → launch from the icon.
   Expect full screen with no Safari bars. A report says `Home Screen app: yes` when launched this way.
3. Hold it in portrait: the "turn your iPhone" overlay appears. Landscape: the game.
4. Note the build id from the title screen.
5. Write down what the browser cannot report: model and iOS version (Settings → General → About;
   Safari's user agent freezes the version), battery %, Low Power Mode (off for every test), room
   temperature, charging or not.

**B. Play sessions — criterion 8 (3 sessions × 3 tiers)**
1. Title → choose the tier → **Enter the Laboratory**. Play as a player would, to victory or death.
2. On the results screen tap **Copy playtest report**, paste it into PLAYTEST_LOG.md and fill in the
   `<…>` fields (feel scores, whether wave 4 felt careful on Hollow, whether deaths felt fair).
3. Ascendant: the report's Waves table gives wave 7's clear time (target < 20 s).
4. Repeat until each of Hollow, Risen and Ascendant has 3 logged sessions.
5. A session cut short (call, app killed): Settings → Device tests → Recent playtest reports → Copy.

**C. Performance — criterion 9**
1. Settings → Display: Visual effects **High**, Resolution and Frame rate at their defaults.
   Settings → Device tests → **5 min** → **Start soak**. Put the phone down, unplugged; do not touch it.
2. When the soak report opens: **Copy**, paste into the log. Pass: `60 fps PASS`.
3. Let the phone cool for at least 10 minutes.
4. Settings → Display: Visual effects **Medium**. Device tests → **30 min** → **Start soak**.
   Note when the phone feels warm.
5. Copy the report. Pass: `Thermal STABLE` (fps of the last 5 minutes within 3 % of the first 5,
   no p95 rise over 25 %, no resolution-governor step down in the second half). `DRIFT` or
   `THROTTLED`: file a P1 with the report.
6. The soak keeps the screen awake through the Screen Wake Lock. If the report's timeline shows
   `wakeLock (failed …)` or `(unsupported)`, set Settings → Display & Brightness → Auto-Lock → Never
   for the test and repeat. Backgrounding or a call pauses the soak (played time only counts while
   it runs): tap **Resume** on the pill.

**D. Platform — criterion 10**
1. Offline: after one online run, turn on Airplane Mode, swipe the app away, launch it from the
   icon → the title appears and a run starts.
2. Background: mid-wave, swipe home; return after 10 s and again after 5 min → the run is paused on
   the pause menu, nothing lost. Repeat with the lock button and with Control Centre. Copy the report
   from the pause menu: its timeline lists `hidden`, `pause (background)` and `shown`.
3. Settings persistence: set Control size 120 %, Left-handed on, Visual effects Medium → swipe the
   app away → relaunch → all three kept. Reboot the phone → still kept. Restore defaults afterwards.
4. Audio and haptics: the first tap unlocks sound; the silent switch mutes it; the volume sliders
   work. A perfect dodge (roll through a husk claw as it lands) gives the Riposte ring and a tick.
5. Update: deploy a new build, launch the app twice → the new build id shows; settings, records and
   recent reports are kept.

**E. Also note during sessions**

| Area | Look for |
|---|---|
| Touch | Joystick appears where the thumb lands; held attack chains the combo; ability drag-aim shows range; dodge and flask respond on the first tap |
| Multi-touch | Move + hold attack + drag an ability at once; releasing one thumb never cancels the other's action |
| Readability | Telegraphs, damage numbers and HUD legible at arm's length, in a dim room and outdoors; nothing under the Dynamic Island or home indicator |
| Comfort | Hand strain, accidental touches near the edges, control size and opacity |

Log every session and soak in PLAYTEST_LOG.md (one entry each: the pasted report plus the tester
fields). File a P0/P1 (§5) for any crash, lost progress, a hit without a telegraph (a report's
death line says `telegraphed: NO`), or a sustained drop below 50 fps. Criterion 8 closes with three
logged sessions per tier, criterion 9 with both soak reports passing, criterion 10 with every step
of D ok.

### 3.3 Accessibility pass

Check that each setting behaves as described:
- `reducedFlashes`: no full-screen flashes.
- Screen shake 0: no camera motion.
- Hit-stop off.
- Damage numbers off.
- Left-handed: mirrored controls.
- Control scale 0.8–1.3.
- Aim assist off/standard/strong.

Check that colour-blind players can tell rarity frames apart by shape alone (ART_DIRECTION.md §4.3).

### 3.4 M2 Inc 1 manual checks ("Courtyard Spoils")

**Manual tooltip checklist** (lead, ≈ 15 min, every increment from Inc 1; M2_PLAN §2.7, ROADMAP C4). In `ui-preview.html` at 874 × 402 and at 852 × 393, for 10 fixture items (each rarity, a ring, a two-hander, a socketed item, an item above the hero's level): every number, range and tier on screen matches the item's `itemStatLines` printout; nothing is clipped; ranges and tiers are readable at 11 pt. Log the result in STATUS.md. Since fix round 2 the affixes follow the rarity line (before the kind and base lines) and the "vs equipped" line is one row; "nothing clipped" means the affix block is fully above the fold without scrolling (kind, base, implicit, drawback, sockets and provenance may need a scroll). Automated pre-check (not a substitute): `ui-preview.html?screen=inventory&lv=5` at both sizes (`island=62` / `island=59`), run `window.__hcUi.fitCheck()` on the stock bag and on `&fill=rare&bag=40` (40 Courtyard Rares, weapons against the worn Magic): every item's last affix ends above the fade (fix round 2: 34/34 and 40/40 at both sizes, Chromium with Liberation Serif). Room label vs target name: `ui-preview.html?screen=cyhud&elite=1&elitename=Ironclad%20Grave%20Knight&island=62` (and `island=59`), `window.__hcUi.hudCheck()` must report a gap ≥ 0. Fix round 2 regression tests: `ui-fix2-hud-arrows`, `ui-fix2-hud-label`, `ui-fix2-tooltip-order`, `render-fix2-label-hit`, `loot-fix2-hold`, plus new cases in `loot-pickup-fixes`, `dungeon-courtyard`, `persist-profile-fixes`, `app-session` and `loot-runtime`; the `ui-tooltip` snapshot changed order only.

**Results card fit and worn items** (owner report 1, 2026-11-29; PT-M2-1, PT-M2-2). Automated: `tests/ui-results-fit.test.ts`, `tests/ui-inventory-worn-doll.test.ts`, the doll block in `ui-first-open`, and the spoils smoke's results-fit checks (worst-case courtyard victory / defeat / left-handed and lab results at 852 × 393, Liberation and DejaVu Serif, insets 0 and 59 / 59 / 0 / 21; screenshot `spoils-00-results-fit-dejavu-island.png`). Pre-check in `ui-preview.html?screen=cydefeat&owner=1&island=62` (or `island=59`, add `&serif=DejaVu%20Serif` for the wide case, `&worst=1` for worst-case content): `await window.__hcUi.resultsCheck()` must report no failures. On the iPhone (Iowan Old Style cannot be tested headless): one courtyard results screen, every row visible, labels on one line; in the inventory, tap a worn item on the doll strip and an empty slot.

**Owner playtest** (from 2026-12-02; M2_PLAN §2.9):
1. Update (open the app once, close it from the app switcher, open it again) and check the build id on the title.
2. Play **Courtyard Spoils** whenever you like; 2 minutes is enough. Tap the three answers after each run. Rares start appearing once the hero reaches level 5 (about 15–20 minutes of play in total).
3. Once: Settings → Device tests → **Dungeon bake probe** (≈ 10 s from the menu, keep the phone still). The result also appears under Recent playtest reports ("Dungeon bake probe · peak … MB") and in the next run's report (Render section).
4. Once: mid-run, swipe the app away from the app switcher, reopen, check the gear is there (a killed courtyard run restarts; everything picked up at the last clear is kept).
5. Once per day played: Copy playtest report → paste it into the chat.

**What the lead reads in report v3** (SPEC §9): taps bag→equip p50 / max and dead taps; pickups by method (walk / gather / tap / tap-through / nearest / run end); frame p95 with loot on screen; save max ms per frame and failures; storage chars and `navigator.storage.estimate()`; audio boot bake and prepareForRun; the bake probe rows, peak RT MB and the extrapolated floor cost; prompt answers. "Rates provisional" stays until the harness passes C2.

**Desktop and gamepad** (manual until a smoke covers them): G picks up the nearest item within 2.5 u, I opens the inventory (only while the bag control is shown), a mouse click on a label picks it up; gamepad D-pad down = pickup, Back / Select = inventory (every face button is taken by M1).

## 4. Device matrix

| Device | Why |
|---|---|
| iPhone SE (3rd gen) | Smallest screen (4.7"), oldest supported GPU class |
| iPhone 13 mini | Small screen with a notch |
| iPhone 15 / 16 | Reference device (6.1", Dynamic Island) |
| iPhone 15 Pro / 16 Pro | ProMotion 120 Hz (`frameRateCap` 120), thermal behaviour |

## 5. Bug severity

| Level | Meaning |
|---|---|
| P0 | Crash, save loss, or the game cannot be played |
| P1 | Unfair death (no telegraph, i-frame violation), stuck state, or < 50 fps sustained |
| P2 | Wrong number vs the docs, visual or audio defect |
| P3 | Polish |

Every report includes the build, device, steps and seed where possible.
