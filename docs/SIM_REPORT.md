# Hollow Covenant — Simulation Report (Milestone 1 combat laboratory)

> **Generated** by `npm run sim` (tests/balance/) on 2026-11-27. Do not edit by hand — rerun the harness.

- Seeds: 1–32 (32 per tier × bot); TTK scenario seeds: 1001–1160; DPS seeds 1–4.
- Runs: 192 full labs (10 waves, real `startLab` + `stepWorld` at 60 Hz, bots drive `InputIntent`). Wall time 23.6 s.
- Times are **simulation** seconds (hit-stop pauses the real-time loop, not the sim). A wave's clear time starts at its banner and includes the ~2.3 s staggered arrival (+0.9 s rise for husks).
- Bots: **naive** walks to the nearest enemy, holds attack, never dodges or uses abilities, drinks < 35 % life. **skilled** dodges/walks out of heavy telegraphs (and stacked light ones when hurt), side-steps bolts, flanks guarded knights, Earthsplitter on guards / lines, Leap onto casters / clusters, Gale into ≥ 3 enemies, drinks < 45 %.

## Feel targets

- Hollow naive defeated in waves 4–8: 28/32 (target: most) ✓; waves 1–2 always cleared: ✓ (W1 32/32, W2 32/32).
- Hollow skilled clears wave 10: 32/32 (target ≥ 50 %) ✓; wave-4 damage taken mean 26 % of life (target ≥ 25 %) ✓.
- Risen skilled victories: 32/32 (target: comfortable) ✓.
- Risen naive reaches wave 8+: 32/32 (target: usually) ✓; victories 32/32.
- Ascendant naive: deaths 0/32 (target 0) ✓; wave 7 cleared in 7.8 s worst case (target < 20 s) ✓.
- Ascendant skilled: deaths 0/32 (target 0) ✓; wave 7 cleared in 9.4 s worst case (target < 20 s) ✓.

## Outcome per tier and bot

| Tier | Bot | Runs | Victories | Defeat waves | Timeouts |
|---|---|---|---|---|---|
| hollow | naive | 32 | 0 (0 %) | 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 10, 10, 10, 10 | 0 |
| hollow | skilled | 32 | 32 (100 %) | — | 0 |
| risen | naive | 32 | 32 (100 %) | — | 0 |
| risen | skilled | 32 | 32 (100 %) | — | 0 |
| ascendant | naive | 32 | 32 (100 %) | — | 0 |
| ascendant | skilled | 32 | 32 (100 %) | — | 0 |

## Per wave

### hollow — naive

| Wave | Reached | Cleared | Clear time median (min–max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|
| 1 | 32 | 32 | 8.4 (7.7–9.8) | 25 % (17 %–26 %) | 79 % | 0.00 | 0 |
| 2 | 32 | 32 | 9.7 (8.6–10.7) | 36 % (17 %–51 %) | 55 % | 0.00 | 0 |
| 3 | 32 | 32 | 10.3 (7.6–12.4) | 45 % (17 %–75 %) | 30 % | 0.91 | 0 |
| 4 | 32 | 32 | 10.7 (7.6–12.6) | 42 % (19 %–56 %) | 33 % | 0.72 | 0 |
| 5 | 32 | 32 | 9.7 (8.7–11.6) | 24 % (8 %–52 %) | 46 % | 0.28 | 0 |
| 6 | 32 | 32 | 18.7 (14.6–26.4) | 108 % (57 %–156 %) | 24 % | 2.16 | 0 |
| 7 | 32 | 32 | 15.6 (12.2–18.1) | 94 % (29 %–148 %) | 26 % | 1.94 | 0 |
| 8 | 32 | 4 | 25.7 (25.4–25.9) | 162 % (69 %–223 %) | 2 % | 2.22 | 28 |
| 9 | 4 | 4 | 20.4 (18.8–22.6) | 83 % (68 %–92 %) | 15 % | 1.75 | 0 |
| 10 | 4 | 0 | — | 144 % (115 %–186 %) | 0 % | 1.75 | 4 |

### hollow — skilled

| Wave | Reached | Cleared | Clear time median (min–max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|
| 1 | 32 | 32 | 8.5 (7.8–9.1) | 24 % (17 %–26 %) | 79 % | 0.00 | 0 |
| 2 | 32 | 32 | 9.3 (8.0–11.5) | 28 % (17 %–51 %) | 61 % | 0.00 | 0 |
| 3 | 32 | 32 | 9.5 (6.7–13.2) | 23 % (9 %–47 %) | 52 % | 0.25 | 0 |
| 4 | 32 | 32 | 10.9 (8.2–15.8) | 26 % (17 %–38 %) | 51 % | 0.41 | 0 |
| 5 | 32 | 32 | 11.1 (6.7–13.6) | 16 % (4 %–31 %) | 62 % | 0.03 | 0 |
| 6 | 32 | 32 | 16.9 (12.8–21.8) | 26 % (0 %–60 %) | 55 % | 0.22 | 0 |
| 7 | 32 | 32 | 13.3 (10.2–18.7) | 35 % (9 %–72 %) | 50 % | 0.53 | 0 |
| 8 | 32 | 32 | 25.0 (20.6–34.3) | 64 % (21 %–102 %) | 43 % | 0.97 | 0 |
| 9 | 32 | 32 | 17.6 (13.7–28.0) | 35 % (0 %–63 %) | 51 % | 0.50 | 0 |
| 10 | 32 | 32 | 27.7 (23.3–39.0) | 90 % (44 %–149 %) | 36 % | 1.47 | 0 |

### risen — naive

| Wave | Reached | Cleared | Clear time median (min–max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|
| 1 | 32 | 32 | 6.5 (5.1–7.1) | 1 % (0 %–2 %) | 99 % | 0.00 | 0 |
| 2 | 32 | 32 | 7.2 (6.3–8.1) | 0 % (0 %–2 %) | 100 % | 0.00 | 0 |
| 3 | 32 | 32 | 6.9 (5.6–8.1) | 2 % (0 %–5 %) | 98 % | 0.00 | 0 |
| 4 | 32 | 32 | 6.5 (5.3–7.8) | 1 % (0 %–3 %) | 98 % | 0.00 | 0 |
| 5 | 32 | 32 | 7.0 (5.6–8.7) | 1 % (0 %–4 %) | 98 % | 0.00 | 0 |
| 6 | 32 | 32 | 8.4 (7.3–9.7) | 4 % (0 %–12 %) | 96 % | 0.00 | 0 |
| 7 | 32 | 32 | 7.8 (7.1–9.5) | 4 % (0 %–8 %) | 95 % | 0.00 | 0 |
| 8 | 32 | 32 | 10.5 (8.1–12.9) | 13 % (5 %–26 %) | 85 % | 0.00 | 0 |
| 9 | 32 | 32 | 9.5 (7.4–11.5) | 2 % (0 %–7 %) | 85 % | 0.00 | 0 |
| 10 | 32 | 32 | 12.0 (8.8–17.1) | 13 % (4 %–36 %) | 77 % | 0.00 | 0 |

### risen — skilled

| Wave | Reached | Cleared | Clear time median (min–max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|
| 1 | 32 | 32 | 6.5 (5.1–7.6) | 1 % (0 %–2 %) | 99 % | 0.00 | 0 |
| 2 | 32 | 32 | 7.3 (6.2–8.0) | 0 % (0 %–2 %) | 100 % | 0.00 | 0 |
| 3 | 32 | 32 | 6.4 (5.0–8.3) | 0 % (0 %–4 %) | 100 % | 0.00 | 0 |
| 4 | 32 | 32 | 7.0 (5.9–9.1) | 0 % (0 %–2 %) | 100 % | 0.00 | 0 |
| 5 | 32 | 32 | 7.1 (5.7–10.2) | 0 % (0 %–2 %) | 100 % | 0.00 | 0 |
| 6 | 32 | 32 | 9.2 (7.1–11.2) | 1 % (0 %–4 %) | 99 % | 0.00 | 0 |
| 7 | 32 | 32 | 8.5 (7.1–13.3) | 2 % (0 %–5 %) | 98 % | 0.00 | 0 |
| 8 | 32 | 32 | 11.3 (7.4–16.3) | 3 % (0 %–10 %) | 97 % | 0.00 | 0 |
| 9 | 32 | 32 | 9.6 (7.2–12.4) | 0 % (0 %–1 %) | 98 % | 0.00 | 0 |
| 10 | 32 | 32 | 12.3 (9.3–22.7) | 4 % (0 %–13 %) | 96 % | 0.00 | 0 |

### ascendant — naive

| Wave | Reached | Cleared | Clear time median (min–max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|
| 1 | 32 | 32 | 5.7 (4.6–6.2) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 2 | 32 | 32 | 6.7 (5.7–6.9) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 3 | 32 | 32 | 6.3 (5.1–7.1) | 1 % (0 %–1 %) | 99 % | 0.00 | 0 |
| 4 | 32 | 32 | 5.9 (4.5–6.5) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 5 | 32 | 32 | 5.9 (4.8–7.2) | 0 % (0 %–1 %) | 100 % | 0.00 | 0 |
| 6 | 32 | 32 | 6.4 (5.5–7.7) | 1 % (0 %–1 %) | 99 % | 0.00 | 0 |
| 7 | 32 | 32 | 7.0 (6.2–7.8) | 1 % (0 %–2 %) | 99 % | 0.00 | 0 |
| 8 | 32 | 32 | 6.6 (5.7–8.2) | 1 % (0 %–3 %) | 99 % | 0.00 | 0 |
| 9 | 32 | 32 | 7.7 (5.9–8.9) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 10 | 32 | 32 | 8.3 (5.8–10.3) | 1 % (0 %–3 %) | 99 % | 0.00 | 0 |

### ascendant — skilled

| Wave | Reached | Cleared | Clear time median (min–max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|
| 1 | 32 | 32 | 5.7 (4.6–6.8) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 2 | 32 | 32 | 6.7 (6.1–7.1) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 3 | 32 | 32 | 6.1 (4.3–9.1) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 4 | 32 | 32 | 5.8 (4.8–8.0) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 5 | 32 | 32 | 5.9 (5.0–7.6) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 6 | 32 | 32 | 7.8 (4.9–9.9) | 0 % (0 %–1 %) | 100 % | 0.00 | 0 |
| 7 | 32 | 32 | 7.3 (5.7–9.4) | 0 % (0 %–1 %) | 100 % | 0.00 | 0 |
| 8 | 32 | 32 | 7.0 (4.9–9.9) | 0 % (0 %–2 %) | 100 % | 0.00 | 0 |
| 9 | 32 | 32 | 7.8 (6.0–10.8) | 0 % (0 %–1 %) | 100 % | 0.00 | 0 |
| 10 | 32 | 32 | 9.1 (6.3–11.9) | 0 % (0 %–2 %) | 100 % | 0.00 | 0 |

## Time to kill vs GAME_BALANCE.md §5 (±10 % target)

Controlled scenario: one stationary enemy 1.5 u in front of the Revenant (flanked cases face away and never turn; frontal cases face the player with the guard cycling), held Grave Cleave from the first swing, Rage pinned at 0 (cold) or 100 (hot). Mean of 160 seeded trials per cell; crits included. "Model" is tests/balance/model.ts (spec formulas only, no sim code); §5 lists the model's values.

### hollow

| Enemy | §5 hits / cold s | Measured hits / cold s | Δ cold | §5 hot s | Measured hot s | Δ hot | Model cold / hot (live) |
|---|---|---|---|---|---|---|---|
| Husk (34/5) | 3.0 / 1.33 | 3.0 / 1.33 | +0 % ✓ | 1.06 | 1.06 | -0 % ✓ | 1.33 / 1.06 |
| Ash Cultist (55/10) | 4.4 / 2.07 | 4.4 / 2.08 | +1 % ✓ | 1.38 | 1.37 | -1 % ✓ | 2.07 / 1.38 |
| Bone Caller (70/8) | 5.6 / 2.73 | 5.6 / 2.74 | +0 % ✓ | 1.80 | 1.79 | -1 % ✓ | 2.73 / 1.80 |
| Gorehound (80/20) | 6.3 / 3.15 | 6.3 / 3.17 | +0 % ✓ | 2.28 | 2.27 | -0 % ✓ | 3.15 / 2.28 |
| Grave Knight, flanked (120/30) | 9.7 / 5.01 | 9.7 / 5.07 | +1 % ✓ | 3.47 | 3.45 | -1 % ✓ | 5.01 / 3.47 |
| Grave Knight, frontal (guard cycles) | 21.4 / 11.49 | 21.5 / 11.69 | +2 % ✓ | 7.27 | 7.31 | +1 % ✓ | 11.49 / 7.27 |
| Knight, Earthsplitter opener then frontal | 12.7 / 6.68 | 12.8 / 6.77 | +1 % ✓ | 3.21 | 3.27 | +2 % ✓ | 6.68 / 3.21 |
| Elite Husk (85/5) | 6.1 / 3.07 | 6.1 / 3.09 | +1 % ✓ | 2.24 | 2.18 | -3 % ✓ | 3.07 / 2.24 |
| Elite Ironclad Knight (300/60), flanked | 26.8 / 14.49 | 26.9 / 14.73 | +2 % ✓ | 9.61 | 9.63 | +0 % ✓ | 14.49 / 9.61 |

### risen

| Enemy | §5 hits / cold s | Measured hits / cold s | Δ cold | §5 hot s | Measured hot s | Δ hot | Model cold / hot (live) |
|---|---|---|---|---|---|---|---|
| Husk (34/5) | 1.4 / 0.30 | 1.3 / 0.30 | -1 % ✓ | 0.16 | 0.15 | -9 % ✓ | 0.30 / 0.16 |
| Ash Cultist (55/10) | 1.9 / 0.50 | 1.9 / 0.52 | +4 % ✓ | 0.43 | 0.42 | -2 % ✓ | 0.50 / 0.43 |
| Bone Caller (70/8) | 2.2 / 0.68 | 2.2 / 0.69 | +1 % ✓ | 0.44 | 0.43 | -2 % ✓ | 0.68 / 0.44 |
| Gorehound (80/20) | 2.7 / 0.92 | 2.7 / 0.95 | +3 % ✓ | 0.55 | 0.55 | -0 % ✓ | 0.92 / 0.55 |
| Grave Knight, flanked (120/30) | 3.1 / 1.12 | 3.1 / 1.15 | +2 % ✓ | 0.87 | 0.89 | +3 % ✓ | 1.12 / 0.87 |
| Grave Knight, frontal (guard cycles) | 9.1 / 3.76 | 9.1 / 3.88 | +3 % ✓ | 3.21 | 3.27 | +2 % ✓ | 3.76 / 3.21 |
| Knight, Earthsplitter opener then frontal | 3.4 / 1.33 | 3.5 / 1.40 | +5 % ✓ | 0.79 | 0.81 | +3 % ✓ | 1.33 / 0.79 |
| Elite Husk (85/5) | 2.8 / 0.94 | 2.8 / 0.97 | +3 % ✓ | 0.59 | 0.59 | +0 % ✓ | 0.94 / 0.59 |
| Elite Ironclad Knight (300/60), flanked | 7.4 / 2.98 | 7.5 / 3.09 | +4 % ✓ | 2.10 | 2.16 | +3 % ✓ | 2.98 / 2.10 |

### ascendant

| Enemy | §5 hits / cold s | Measured hits / cold s | Δ cold | §5 hot s | Measured hot s | Δ hot | Model cold / hot (live) |
|---|---|---|---|---|---|---|---|
| Husk (34/5) | 1.0 / 0.14 | 1.0 / 0.13 | -5 % ✓ | 0.12 | 0.12 | -3 % ✓ | 0.14 / 0.12 |
| Ash Cultist (55/10) | 1.0 / 0.14 | 1.0 / 0.13 | -5 % ✓ | 0.12 | 0.12 | -3 % ✓ | 0.14 / 0.12 |
| Bone Caller (70/8) | 1.0 / 0.14 | 1.0 / 0.13 | -5 % ✓ | 0.12 | 0.12 | -3 % ✓ | 0.14 / 0.12 |
| Gorehound (80/20) | 1.0 / 0.15 | 1.0 / 0.15 | -2 % ✓ | 0.12 | 0.12 | -3 % ✓ | 0.15 / 0.12 |
| Grave Knight, flanked (120/30) | 1.7 / 0.35 | 1.7 / 0.35 | -0 % ✓ | 0.22 | 0.21 | -3 % ✓ | 0.35 / 0.22 |
| Grave Knight, frontal (guard cycles) | 4.3 / 1.30 | 4.4 / 1.33 | +3 % ✓ | 0.95 | 0.99 | +4 % ✓ | 1.30 / 0.95 |
| Knight, Earthsplitter opener then frontal | 1.0 / 0.30 | 1.0 / 0.28 | -6 % ✓ | 0.30 | 0.28 | -6 % ✓ | 0.30 / 0.30 |
| Elite Husk (85/5) | 1.1 / 0.17 | 1.1 / 0.16 | -7 % ✓ | 0.12 | 0.12 | -3 % ✓ | 0.17 / 0.12 |
| Elite Ironclad Knight (300/60), flanked | 2.6 / 0.69 | 2.6 / 0.70 | +2 % ✓ | 0.57 | 0.58 | +2 % ✓ | 0.69 / 0.57 |

## Sustained DPS vs GAME_BALANCE.md §5

Held Grave Cleave on the training dummy (armour 0) for 20 s, Rage pinned.

| Tier | §5 cold | Measured cold | Δ | §5 hot | Measured hot | Δ |
|---|---|---|---|---|---|---|
| hollow | 28.5 | 29.2 | +3 % ✓ | 41.1 | 42.5 | +3 % ✓ |
| risen | 114.4 | 115.2 | +1 % ✓ | 159.2 | 165.1 | +4 % ✓ |
| ascendant | 497.4 | 510.0 | +3 % ✓ | 674 | 673.4 | -0 % ✓ |

## Survival vs GAME_BALANCE.md §6 (TEST_PLAN.md §2.3)

Idle Hollow Revenant, no flask charges, three husks already in their ring slots; seconds from the first claw that lands to death, 64 seeds.

| §6 model | Measured median | Min–max | Δ (±20 % target) |
|---|---|---|---|
| 10.8 s | 10.2 s | 10.2–10.2 s | -5 % ✓ |

## Simulation cost (TEST_PLAN.md §2.3)

60 mixed enemies (+ projectiles and summons, peak 100 entities) around an idle Revenant, 10 000 steps: **0.403 ms per step** on the machine that generated this report (target ≤ 1.0 ms on the CI runner; not an iPhone measurement).
