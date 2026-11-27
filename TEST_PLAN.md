# Hollow Covenant — Test Plan

**Commands** (project root):

| Command | Purpose |
|---|---|
| `npm run typecheck` | Type-check |
| `npm test` | Vitest, `tests/**/*.test.ts` |
| `npm run build` | PWA build to `dist/` |
| `npm run build:single` | Single-file build to `dist-single/` |
| `npm run smoke` | Playwright smoke test |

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
| **Planned M2** | `loot-roll`, `affix-eligibility`, `item-powers`, `forge`, `xp-curve`, `dungeon-gen` | Cascade rarity odds (χ² on 100k rolls), TF formula, pity counter, exclusive groups, tier gates by ilvl, each named power, Mark limits, xpToNext table |

### 2.2 Integration tests (`tests/helpers/combatHarness.ts`)

- **Telegraph rule.** For every enemy def, every attack with damage ≥ 10 spawns a telegraph, with wind-up ≥ 0.45 s (heavy ≥ 0.8 s).
- **Attack tokens.** In wave 9, never more than 3 melee attackers and 2 casts active at once (sampled every step).
- **I-frames.** A scripted dodge through a Knight cleave takes 0 damage. The same timing without the dodge takes the full hit.
- **Buffer.** An attack pressed 0.15 s before a swing ends starts on the first eligible frame; one pressed 0.25 s before is dropped.
- **Determinism.** Two runs with the same seed and input script produce identical entity state hashes at t = 60 s (`tests/sim-acceptance.test.ts`, criterion 11: identical hashes every 10 s over 75 s, a different seed differs, and stepping another world in between every step changes nothing).
- **Run recording.** A finished run is persisted on the frame it ends, before the results delay (`tests/integration.test.ts`).
- **Waves.** A scripted Ascendant bot clears waves 1–10. A Hollow idle bot is defeated in wave 1–2 (proves enemies threaten).

### 2.3 Simulation harness (headless, `tests/balance/`, `npm run sim`)

| Suite | Method | Pass criterion |
|---|---|---|
| TTK | Bot holds Grave Cleave vs each enemy (cold / hot Rage), 160 trials per cell per tier | Mean within ±10 % of GAME_BALANCE.md §5 |
| Survival | Hollow bot with no dodges or flasks vs 3 husks | Median time to die 10.8 s ±20 % (GAME_BALANCE.md §6, after balance pass 1) |
| Full labs | 3 tiers × naive / skilled bots × 32 seeds, 10 waves | Tier feel targets in GAME_BALANCE.md §10 |
| Loot | 1 000 simulated players over the §8.5 activity profiles | P10/P50/P90 within ±15 % of §8.6; pity triggers on < 12 % of Legendaries |
| XP | Pacing model against the §7 table | Cumulative hours at Lv 15/40/60 within ±10 % |
| Sim cost | 60 enemies plus projectiles, 10 000 steps | Mean step ≤ 1.0 ms on the CI runner (headroom for an iPhone at 60 Hz) |

The harness writes `docs/SIM_REPORT.md` (date, seeds, per-wave tables, verdicts; `SIM_OUT=-` writes nothing) and prints a summary. Overrides: `SIM_SEEDS`, `SIM_TIERS`, `SIM_BOTS`, `SIM_TTK_TRIALS`, `SIM_PATCH` (try enemy numbers without editing content). Loot and XP suites are planned for M2. Each milestone report summary is appended to STATUS.md by the lead.

### 2.4 Smoke test (`npm run smoke`, Playwright, headless Chromium)

Serves `dist/` with `vite preview` on port 5180 (`--build` rebuilds first); every page is opened with `?noGovernor`.

1. **iPhone landscape (852 × 393 pt, touch, 3×).** Title → The Hollow: a real fight driven by CDP multi-touch (joystick, held attack, ability taps, Earthsplitter drag-aim, dodge, flask) until wave 1 is cleared and every ability was used. Asserts damage, kills, wave progress, movement health, HUD / controls separation, the flask's unusable state at full life, banners in the top 30 % of the screen, the floor-bake cache, frame pacing, no console errors.
2. Pause → quit → The Ascendant: enemies die much faster. Forced WebGL context loss → the run pauses; restore → the floor is re-baked (luminance check).
3. `?startWave=4` Hollow run: the Revenant walks up without attacking until the Grave Knight's heavy telegraph is filmed, then stands idle and falls → results screen with all M1 fields.
4. Offline relaunch (context offline) → title served entirely by the service worker → a run starts.
5. **Desktop (1280 × 720).** WASD + mouse + held click, Q/E/R, Space, F, Esc pause / resume; stubbed gamepad: a dodge tapped inside a hit-stop is kept, an A held through the pause menu does not attack; sandbox elites → defeat → results → records persisted.

Short moments (a wind-up, a sweep, a spin, a fissure) are filmed through an in-page "moment freezer" (scripts/smoke/probe.mjs): after every simulation step it checks the wanted moments and, when one happens, holds the simulation with the game's own hit-stop until the screenshot is taken. Software WebGL renders ~4 fps, so without it a screenshot lands too late.

Screenshots (`test-results/smoke/`): mobile-01-title, 02-hollow-fight-closeup (wave 1, else 2), 03-mid-swing, 04-enemy-telegraph, 05-earthsplitter-aim, 06-fissure, 07-leap, 08-reaping-gale, 09-pause, 10-ascendant-swing, 11-ascendant-fight, 12-banner-combat, 13-knight-heavy-telegraph, 14-results, 15-context-restored; desktop-01-title, 02-combat, 03-pause, 04-defeat, 05-results.

## 3. Manual

### 3.1 Feel checklist (each build touching combat)

| Check | Expected |
|---|---|
| Light swings | 0 ms hit-stop |
| Crit | +25 ms hit-stop, gold number |
| Sundering Slam | 70 ms hit-stop, shake 0.35 |
| Leap | 80 ms hit-stop, shake 0.5 |
| Hit flash | 0.08 s on every hit |
| Husk flinch | Flinches but keeps its wind-up unless poise breaks |
| Corpses | Fling along the hit, fade after 6 s; overkill bursts |
| Damage numbers | White normal, gold crit, red player; can be turned off |
| Grave Knight | Guard visibly blocks from the front; flanking or Earthsplitter opens it |
| Telegraphs | No hit lands without a visible telegraph (≥ 10 damage) |

### 3.2 Physical iPhone playtest procedure

**Setup**
1. Build with `npm run build`. Host `dist/` on HTTPS: a static host, or a LAN HTTPS tunnel. The service worker needs a secure context.
2. On the iPhone, open the URL in **Safari** → Share → **Add to Home Screen** → launch from the icon (full screen, no Safari chrome).
3. Hold in **landscape**. Rotation lock off; portrait must show the rotate prompt.
4. Note the device model, iOS version, battery %, Low Power Mode state and room temperature in the log.

| Area | Checklist |
|---|---|
| Touch | Joystick appears where the thumb lands; attack-hold chains the combo; ability drag-aim shows range; tap-to-target selects; dodge and flask respond on first tap |
| Multi-touch | Move + hold attack + drag an ability at once; three-finger presses do not drop inputs; releasing one thumb never cancels the other's action |
| Readability | Telegraphs, damage numbers and HUD legible at arm's length, in a dim room and outdoors; nothing under the Dynamic Island or home indicator (safe areas) |
| Performance | FPS overlay on (`showFps`). 60 fps steady in waves 1–10 at "high"; note the lowest value in wave 10. Repeat at "low" |
| Thermal | 30 min continuous play at default settings. Note when the device feels warm and any frame-rate drop. Repeat with `maxPixelRatio` 1 |
| Battery | % drop over 30 min (target ≤ 12 %) |
| Audio and haptics | Sound unlocks on the first tap; the silent switch is respected; volume sliders work. Haptics: note support (iOS web vibration is limited) |
| Save persistence | Change settings → force-quit → relaunch → settings kept. Reboot the phone → kept. Install an update → kept |
| Backgrounding | Home gesture mid-wave → the game pauses. Return after 10 s and after 5 min → resumes paused, nothing lost. Lock screen, incoming call and Control Centre swipe behave the same |
| Offline | Airplane mode → launch from the icon → plays |
| Comfort | Hand strain, accidental touches near the edges, left-handed layout, control scale and opacity |

Record every session in PLAYTEST_LOG.md using its template. File a P0/P1 for any crash, lost progress, a hit without a telegraph, or a sustained drop below 50 fps.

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
