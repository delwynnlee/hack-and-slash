# Hollow Covenant — Simulation Report (Milestone 1 combat laboratory)

> **Generated** by `npm run sim` (tests/balance/) on 2026-11-30. Do not edit by hand — rerun the harness.

- Seeds: 1–64 (64 per tier × bot); TTK scenario seeds: 1001–1160; DPS seeds 1–4.
- Runs: 576 full labs (10 waves, real `startLab` + `stepWorld` at 60 Hz, bots drive `InputIntent`). Wall time 51.3 s.
- Times are **simulation** seconds (hit-stop pauses the real-time loop, not the sim). A wave's clear time starts at its banner and includes the tier's arrival (Hollow ~2.3 s trickle + 0.9 s husk rise; Risen ≤ 1.2 s; Ascendant one 0.6 s surge + 0.45 s rise). **Engagement time** runs from the first enemy of the wave becoming active (spawn grace / rise over) to the last kill.
- Bots: **naive** walks to the nearest enemy, holds attack, never dodges or uses abilities, drinks < 35 % life. **skilled** dodges/walks out of heavy telegraphs (and stacked light ones when hurt), side-steps bolts, flanks guarded knights, Earthsplitter on guards / lines, Leap onto casters / clusters, Gale into ≥ 3 enemies, drinks < 45 %; perfect information, no reaction time. **reactive** = the skilled policies seen 0.25 s late, missing 15 % of threat reactions (seeded), blind to foes > 11 u away (walks the arena / follows the HUD edge arrows when ≤ 3 foes remain), and swinging at a foe in reach while a Riposte is armed.

## Feel targets

- Hollow naive defeated in waves 4–8: 64/64 (target ≥ 75 %) ✓; waves 1–2 always cleared: ✓ (W1 64/64, W2 64/64).
- Hollow reactive clears wave 10: 42/64 (target 25–75 %) ✓; waves 1–4 mean damage 22 % vs naive 42 % = 52 % of naive (target ≤ 75 %) ✓.
- Hollow skilled clears wave 10: 59/64 (target ≥ 90 %) ✓; wave-4 damage mean 22 % (target 15–40 %) ✓.
- Risen reactive life lost per wave, waves 4–8: mean 10 % (W4–W8: 3 % / 4 % / 7 % / 11 % / 27 %; target 10–25 %) ✓.
- Risen naive defeated: 0/64 (target ≤ 25 %) ✓.
- Risen skilled victories: 64/64 (target 64/64) ✓.
- Ascendant naive: deaths 0/64 (target 0) ✓; engagement median worst of W1–7 4.2 s (target ≤ 6) ✓, W10 5.1 s (target ≤ 12) ✓; worst per-wave mean damage 1 % (target ≤ 5 %) ✓; wave 7 cleared in 6.5 s worst case from the banner (ROADMAP < 20 s) ✓.
- Ascendant skilled: deaths 0/64 (target 0) ✓; engagement median worst of W1–7 4.3 s (target ≤ 6) ✓, W10 6.0 s (target ≤ 12) ✓; worst per-wave mean damage 0 % (target ≤ 5 %) ✓; wave 7 cleared in 8.7 s worst case from the banner (ROADMAP < 20 s) ✓.
- Ascendant reactive: deaths 0/64 (target 0) ✓; engagement median worst of W1–7 4.5 s (target ≤ 6) ✓, W10 6.7 s (target ≤ 12) ✓; worst per-wave mean damage 1 % (target ≤ 5 %) ✓; wave 7 cleared in 7.4 s worst case from the banner (ROADMAP < 20 s) ✓.

## Tier × bot overview

### Damage taken per wave (mean % of life)

| Tier | Bot | Wins | Defeat waves | W1 | W2 | W3 | W4 | W5 | W6 | W7 | W8 | W9 | W10 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hollow | naive | 0/64 | W4 ×11, W6 ×26, W7 ×1, W8 ×26 | 25 % | 36 % | 43 % | 65 % | 23 % | 118 % | 86 % | 124 % | — | — |
| hollow | skilled | 59/64 | W8 ×1, W9 ×1, W10 ×3 | 24 % | 25 % | 19 % | 22 % | 13 % | 27 % | 35 % | 71 % | 30 % | 87 % |
| hollow | reactive | 42/64 | W8 ×12, W10 ×10 | 16 % | 21 % | 22 % | 28 % | 13 % | 35 % | 37 % | 87 % | 31 % | 111 % |
| risen | naive | 64/64 | — | 0 % | 1 % | 7 % | 23 % | 5 % | 49 % | 16 % | 91 % | 48 % | 98 % |
| risen | skilled | 64/64 | — | 0 % | 1 % | 1 % | 2 % | 4 % | 5 % | 7 % | 17 % | 4 % | 21 % |
| risen | reactive | 64/64 | — | 0 % | 0 % | 3 % | 3 % | 4 % | 7 % | 11 % | 27 % | 10 % | 30 % |
| ascendant | naive | 64/64 | — | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 1 % | 1 % | 0 % | 1 % |
| ascendant | skilled | 64/64 | — | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % |
| ascendant | reactive | 64/64 | — | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 1 % | 1 % | 0 % | 1 % |

### Wave engagement time (median s, first enemy active → last kill)

| Tier | Bot | Wins | Defeat waves | W1 | W2 | W3 | W4 | W5 | W6 | W7 | W8 | W9 | W10 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hollow | naive | 0/64 | W4 ×11, W6 ×26, W7 ×1, W8 ×26 | 6.7 | 8.1 | 8.6 | 9.0 | 8.6 | 14.3 | 12.2 | — | — | — |
| hollow | skilled | 59/64 | W8 ×1, W9 ×1, W10 ×3 | 6.7 | 7.6 | 7.6 | 8.9 | 9.4 | 14.7 | 11.4 | 24.4 | 16.2 | 25.1 |
| hollow | reactive | 42/64 | W8 ×12, W10 ×10 | 6.9 | 7.9 | 8.1 | 9.5 | 9.2 | 16.1 | 11.8 | 24.0 | 16.5 | 25.2 |
| risen | naive | 64/64 | — | 4.6 | 5.4 | 5.2 | 4.9 | 5.6 | 8.1 | 7.0 | 10.7 | 8.9 | 12.8 |
| risen | skilled | 64/64 | — | 4.7 | 5.6 | 4.7 | 5.6 | 6.1 | 8.5 | 6.5 | 11.4 | 9.3 | 11.6 |
| risen | reactive | 64/64 | — | 5.2 | 6.1 | 5.3 | 5.4 | 6.6 | 8.2 | 7.8 | 11.6 | 9.5 | 11.8 |
| ascendant | naive | 64/64 | — | 3.1 | 2.2 | 2.6 | 2.8 | 3.2 | 3.0 | 4.2 | 4.2 | 4.0 | 5.1 |
| ascendant | skilled | 64/64 | — | 3.0 | 2.1 | 2.9 | 3.4 | 3.6 | 3.4 | 4.3 | 4.8 | 4.7 | 6.0 |
| ascendant | reactive | 64/64 | — | 2.6 | 2.7 | 3.3 | 3.4 | 4.2 | 3.5 | 4.5 | 5.9 | 5.0 | 6.7 |

## Outcome per tier and bot

| Tier | Bot | Runs | Victories | Defeat waves | Timeouts |
|---|---|---|---|---|---|
| hollow | naive | 64 | 0 (0 %) | 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 7, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8 | 0 |
| hollow | skilled | 64 | 59 (92 %) | 8, 9, 10, 10, 10 | 0 |
| hollow | reactive | 64 | 42 (66 %) | 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10 | 0 |
| risen | naive | 64 | 64 (100 %) | — | 0 |
| risen | skilled | 64 | 64 (100 %) | — | 0 |
| risen | reactive | 64 | 64 (100 %) | — | 0 |
| ascendant | naive | 64 | 64 (100 %) | — | 0 |
| ascendant | skilled | 64 | 64 (100 %) | — | 0 |
| ascendant | reactive | 64 | 64 (100 %) | — | 0 |

## Per wave

### hollow — naive

| Wave | Reached | Cleared | Clear time median (min–max) s | Engagement median (max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|---|
| 1 | 64 | 64 | 8.4 (7.7–9.8) | 6.7 (8.1) | 25 % (17 %–26 %) | 80 % | 0.00 | 0 |
| 2 | 64 | 64 | 9.8 (8.7–11.1) | 8.1 (9.4) | 36 % (17 %–51 %) | 55 % | 0.00 | 0 |
| 3 | 64 | 64 | 10.3 (7.7–11.9) | 8.6 (10.2) | 43 % (17 %–75 %) | 34 % | 0.70 | 0 |
| 4 | 64 | 53 | 10.7 (7.9–13.3) | 9.0 (11.6) | 65 % (19 %–81 %) | 13 % | 1.06 | 11 |
| 5 | 53 | 53 | 10.2 (8.8–13.1) | 8.6 (11.4) | 23 % (4 %–48 %) | 42 % | 0.43 | 0 |
| 6 | 53 | 27 | 15.1 (13.4–19.9) | 14.3 (19.1) | 118 % (45 %–189 %) | 7 % | 1.62 | 26 |
| 7 | 27 | 26 | 13.9 (11.0–16.3) | 12.2 (14.6) | 86 % (37 %–136 %) | 25 % | 1.67 | 1 |
| 8 | 26 | 0 | — | — | 124 % (77 %–184 %) | 0 % | 1.00 | 26 |
| 9 | 0 | — | — | — | — | — | — | — |
| 10 | 0 | — | — | — | — | — | — | — |

### hollow — skilled

| Wave | Reached | Cleared | Clear time median (min–max) s | Engagement median (max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|---|
| 1 | 64 | 64 | 8.4 (7.8–9.2) | 6.7 (7.5) | 24 % (9 %–26 %) | 80 % | 0.00 | 0 |
| 2 | 64 | 64 | 9.3 (8.0–11.3) | 7.6 (9.6) | 25 % (9 %–43 %) | 64 % | 0.00 | 0 |
| 3 | 64 | 64 | 9.3 (7.5–12.3) | 7.6 (10.6) | 19 % (9 %–47 %) | 57 % | 0.17 | 0 |
| 4 | 64 | 64 | 10.6 (6.5–16.0) | 8.9 (14.3) | 22 % (0 %–46 %) | 56 % | 0.25 | 0 |
| 5 | 64 | 64 | 11.1 (8.3–14.2) | 9.4 (12.5) | 13 % (0 %–26 %) | 64 % | 0.05 | 0 |
| 6 | 64 | 64 | 15.5 (12.1–22.5) | 14.7 (21.7) | 27 % (0 %–70 %) | 57 % | 0.30 | 0 |
| 7 | 64 | 64 | 13.1 (9.3–16.8) | 11.4 (15.1) | 35 % (9 %–109 %) | 53 % | 0.42 | 0 |
| 8 | 64 | 63 | 25.2 (18.3–31.0) | 24.4 (30.2) | 71 % (21 %–125 %) | 39 % | 1.13 | 1 |
| 9 | 63 | 62 | 17.9 (12.7–26.6) | 16.2 (24.9) | 30 % (0 %–100 %) | 54 % | 0.30 | 1 |
| 10 | 62 | 59 | 26.8 (19.7–36.6) | 25.1 (34.9) | 87 % (21 %–220 %) | 36 % | 1.39 | 3 |

### hollow — reactive

| Wave | Reached | Cleared | Clear time median (min–max) s | Engagement median (max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|---|
| 1 | 64 | 64 | 8.6 (7.1–9.3) | 6.9 (7.6) | 16 % (0 %–26 %) | 86 % | 0.00 | 0 |
| 2 | 64 | 64 | 9.6 (7.9–11.6) | 7.9 (10.0) | 21 % (0 %–34 %) | 75 % | 0.00 | 0 |
| 3 | 64 | 64 | 9.7 (7.0–13.5) | 8.1 (11.8) | 22 % (0 %–63 %) | 65 % | 0.08 | 0 |
| 4 | 64 | 64 | 11.2 (8.1–15.8) | 9.5 (14.1) | 28 % (9 %–74 %) | 55 % | 0.30 | 0 |
| 5 | 64 | 64 | 10.9 (6.5–14.8) | 9.2 (13.1) | 13 % (0 %–27 %) | 63 % | 0.06 | 0 |
| 6 | 64 | 64 | 16.9 (12.5–20.9) | 16.1 (20.1) | 35 % (0 %–97 %) | 51 % | 0.44 | 0 |
| 7 | 64 | 64 | 13.5 (9.9–19.5) | 11.8 (17.8) | 37 % (0 %–83 %) | 51 % | 0.53 | 0 |
| 8 | 64 | 52 | 24.8 (18.1–31.1) | 24.0 (30.4) | 87 % (21 %–192 %) | 32 % | 1.19 | 12 |
| 9 | 52 | 52 | 18.2 (12.8–21.8) | 16.5 (20.1) | 31 % (0 %–136 %) | 51 % | 0.42 | 0 |
| 10 | 52 | 42 | 26.9 (19.0–36.5) | 25.2 (34.8) | 111 % (38 %–197 %) | 27 % | 1.58 | 10 |

### risen — naive

| Wave | Reached | Cleared | Clear time median (min–max) s | Engagement median (max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|---|
| 1 | 64 | 64 | 6.3 (5.5–7.2) | 4.6 (5.5) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 2 | 64 | 64 | 7.1 (6.2–7.8) | 5.4 (6.1) | 1 % (0 %–6 %) | 99 % | 0.00 | 0 |
| 3 | 64 | 64 | 6.9 (5.7–8.2) | 5.2 (6.5) | 7 % (0 %–27 %) | 95 % | 0.00 | 0 |
| 4 | 64 | 64 | 6.6 (5.1–7.6) | 4.9 (5.9) | 23 % (0 %–33 %) | 77 % | 0.00 | 0 |
| 5 | 64 | 64 | 7.0 (5.4–9.5) | 5.6 (8.1) | 5 % (0 %–12 %) | 85 % | 0.00 | 0 |
| 6 | 64 | 64 | 8.9 (6.7–11.3) | 8.1 (10.5) | 49 % (0 %–102 %) | 63 % | 0.02 | 0 |
| 7 | 64 | 64 | 8.5 (6.9–10.2) | 7.0 (8.8) | 16 % (0 %–47 %) | 80 % | 0.00 | 0 |
| 8 | 64 | 64 | 11.4 (8.9–16.2) | 10.7 (15.4) | 91 % (33 %–160 %) | 44 % | 0.30 | 0 |
| 9 | 64 | 64 | 10.3 (8.5–14.8) | 8.9 (13.4) | 48 % (0 %–73 %) | 57 % | 0.05 | 0 |
| 10 | 64 | 64 | 13.9 (10.0–17.6) | 12.8 (16.4) | 98 % (20 %–161 %) | 43 % | 0.34 | 0 |

### risen — skilled

| Wave | Reached | Cleared | Clear time median (min–max) s | Engagement median (max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|---|
| 1 | 64 | 64 | 6.4 (5.7–7.0) | 4.7 (5.3) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 2 | 64 | 64 | 7.3 (6.2–7.7) | 5.6 (6.0) | 1 % (0 %–6 %) | 99 % | 0.00 | 0 |
| 3 | 64 | 64 | 6.3 (4.8–8.7) | 4.7 (7.1) | 1 % (0 %–10 %) | 99 % | 0.00 | 0 |
| 4 | 64 | 64 | 7.3 (4.9–9.7) | 5.6 (8.0) | 2 % (0 %–7 %) | 98 % | 0.00 | 0 |
| 5 | 64 | 64 | 7.5 (5.5–10.0) | 6.1 (8.6) | 4 % (0 %–18 %) | 97 % | 0.00 | 0 |
| 6 | 64 | 64 | 9.2 (6.9–11.9) | 8.5 (11.2) | 5 % (0 %–48 %) | 96 % | 0.00 | 0 |
| 7 | 64 | 64 | 8.0 (6.2–11.7) | 6.5 (10.2) | 7 % (0 %–39 %) | 95 % | 0.00 | 0 |
| 8 | 64 | 64 | 12.2 (6.2–17.7) | 11.4 (16.9) | 17 % (0 %–49 %) | 89 % | 0.00 | 0 |
| 9 | 64 | 64 | 10.7 (7.2–15.0) | 9.3 (13.6) | 4 % (0 %–14 %) | 96 % | 0.00 | 0 |
| 10 | 64 | 64 | 12.8 (8.3–23.3) | 11.6 (22.1) | 21 % (0 %–95 %) | 88 % | 0.03 | 0 |

### risen — reactive

| Wave | Reached | Cleared | Clear time median (min–max) s | Engagement median (max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|---|
| 1 | 64 | 64 | 6.9 (5.0–7.6) | 5.2 (6.0) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 2 | 64 | 64 | 7.8 (6.5–10.0) | 6.1 (8.3) | 0 % (0 %–6 %) | 100 % | 0.00 | 0 |
| 3 | 64 | 64 | 7.0 (5.1–11.1) | 5.3 (9.4) | 3 % (0 %–35 %) | 98 % | 0.00 | 0 |
| 4 | 64 | 64 | 7.1 (5.6–11.1) | 5.4 (9.4) | 3 % (0 %–39 %) | 97 % | 0.00 | 0 |
| 5 | 64 | 64 | 8.0 (6.2–10.4) | 6.6 (9.1) | 4 % (0 %–19 %) | 96 % | 0.00 | 0 |
| 6 | 64 | 64 | 9.0 (6.1–11.0) | 8.2 (10.2) | 7 % (0 %–43 %) | 94 % | 0.00 | 0 |
| 7 | 64 | 64 | 9.2 (6.7–12.3) | 7.8 (10.8) | 11 % (0 %–42 %) | 92 % | 0.00 | 0 |
| 8 | 64 | 64 | 12.4 (7.9–19.0) | 11.6 (18.3) | 27 % (0 %–109 %) | 83 % | 0.02 | 0 |
| 9 | 64 | 64 | 10.9 (8.1–15.6) | 9.5 (14.2) | 10 % (0 %–40 %) | 88 % | 0.00 | 0 |
| 10 | 64 | 64 | 13.0 (9.6–22.5) | 11.8 (21.4) | 30 % (0 %–106 %) | 83 % | 0.05 | 0 |

### ascendant — naive

| Wave | Reached | Cleared | Clear time median (min–max) s | Engagement median (max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|---|
| 1 | 64 | 64 | 4.2 (3.3–4.7) | 3.1 (3.5) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 2 | 64 | 64 | 3.4 (1.9–5.1) | 2.2 (4.0) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 3 | 64 | 64 | 3.7 (2.4–5.1) | 2.6 (4.1) | 0 % (0 %–1 %) | 100 % | 0.00 | 0 |
| 4 | 64 | 64 | 3.9 (2.7–5.8) | 2.8 (4.7) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 5 | 64 | 64 | 4.2 (3.3–6.3) | 3.2 (5.2) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 6 | 64 | 64 | 3.7 (2.7–6.1) | 3.0 (5.5) | 0 % (0 %–1 %) | 100 % | 0.00 | 0 |
| 7 | 64 | 64 | 5.2 (3.5–6.5) | 4.2 (5.5) | 1 % (0 %–2 %) | 99 % | 0.00 | 0 |
| 8 | 64 | 64 | 4.9 (3.6–7.2) | 4.2 (6.5) | 1 % (0 %–5 %) | 99 % | 0.00 | 0 |
| 9 | 64 | 64 | 5.0 (3.2–7.5) | 4.0 (6.5) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 10 | 64 | 64 | 6.0 (4.0–8.6) | 5.1 (7.7) | 1 % (0 %–5 %) | 99 % | 0.00 | 0 |

### ascendant — skilled

| Wave | Reached | Cleared | Clear time median (min–max) s | Engagement median (max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|---|
| 1 | 64 | 64 | 4.2 (3.4–4.8) | 3.0 (3.7) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 2 | 64 | 64 | 3.2 (1.3–4.8) | 2.1 (3.7) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 3 | 64 | 64 | 4.0 (2.0–5.8) | 2.9 (4.7) | 0 % (0 %–1 %) | 100 % | 0.00 | 0 |
| 4 | 64 | 64 | 4.5 (1.8–6.9) | 3.4 (5.8) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 5 | 64 | 64 | 4.6 (2.9–7.5) | 3.6 (6.5) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 6 | 64 | 64 | 4.1 (2.6–8.2) | 3.4 (7.5) | 0 % (0 %–1 %) | 100 % | 0.00 | 0 |
| 7 | 64 | 64 | 5.3 (3.4–8.7) | 4.3 (7.7) | 0 % (0 %–2 %) | 100 % | 0.00 | 0 |
| 8 | 64 | 64 | 5.4 (2.4–10.6) | 4.8 (9.9) | 0 % (0 %–2 %) | 100 % | 0.00 | 0 |
| 9 | 64 | 64 | 5.7 (3.0–9.0) | 4.7 (8.0) | 0 % (0 %–2 %) | 100 % | 0.00 | 0 |
| 10 | 64 | 64 | 6.9 (2.6–10.3) | 6.0 (9.4) | 0 % (0 %–2 %) | 100 % | 0.00 | 0 |

### ascendant — reactive

| Wave | Reached | Cleared | Clear time median (min–max) s | Engagement median (max) s | Damage taken, % life: mean (min–max) | Lowest life mean | Potions mean | Deaths |
|---|---|---|---|---|---|---|---|---|
| 1 | 64 | 64 | 3.7 (3.5–4.2) | 2.6 (3.1) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 2 | 64 | 64 | 3.9 (3.0–5.2) | 2.7 (4.0) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 3 | 64 | 64 | 4.4 (2.9–5.9) | 3.3 (4.8) | 0 % (0 %–1 %) | 100 % | 0.00 | 0 |
| 4 | 64 | 64 | 4.4 (3.2–6.6) | 3.4 (5.6) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 5 | 64 | 64 | 5.2 (3.2–8.6) | 4.2 (7.6) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 6 | 64 | 64 | 4.1 (2.2–8.0) | 3.5 (7.3) | 0 % (0 %–1 %) | 100 % | 0.00 | 0 |
| 7 | 64 | 64 | 5.6 (4.1–7.4) | 4.5 (6.4) | 1 % (0 %–2 %) | 99 % | 0.00 | 0 |
| 8 | 64 | 64 | 6.6 (3.6–9.6) | 5.9 (8.9) | 1 % (0 %–4 %) | 99 % | 0.00 | 0 |
| 9 | 64 | 64 | 6.0 (3.5–8.5) | 5.0 (7.5) | 0 % (0 %–0 %) | 100 % | 0.00 | 0 |
| 10 | 64 | 64 | 7.6 (4.9–11.5) | 6.7 (10.6) | 1 % (0 %–5 %) | 99 % | 0.00 | 0 |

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
| Husk (34/5) | 1.9 / 0.52 | 1.9 / 0.51 | -3 % ✓ | 0.36 | 0.36 | +1 % ✓ | 0.52 / 0.36 |
| Ash Cultist (55/10) | 2.6 / 0.87 | 2.6 / 0.86 | -1 % ✓ | 0.51 | 0.52 | +2 % ✓ | 0.87 / 0.51 |
| Bone Caller (70/8) | 2.9 / 1.03 | 2.9 / 1.03 | +0 % ✓ | 0.80 | 0.81 | +1 % ✓ | 1.03 / 0.80 |
| Gorehound (80/20) | 3.0 / 1.10 | 3.0 / 1.10 | -0 % ✓ | 0.88 | 0.89 | +1 % ✓ | 1.10 / 0.88 |
| Grave Knight, flanked (120/30) | 4.3 / 1.66 | 4.4 / 1.69 | +2 % ✓ | 1.17 | 1.19 | +2 % ✓ | 1.66 / 1.17 |
| Grave Knight, frontal (guard cycles) | 10.3 / 4.46 | 10.4 / 4.47 | +0 % ✓ | 3.55 | 3.60 | +1 % ✓ | 4.46 / 3.55 |
| Knight, Earthsplitter opener then frontal | 4.0 / 1.63 | 4.1 / 1.68 | +3 % ✓ | 1.36 | 1.40 | +3 % ✓ | 1.63 / 1.36 |
| Elite Husk (85/5) | 3.0 / 1.11 | 3.0 / 1.09 | -1 % ✓ | 0.88 | 0.89 | +1 % ✓ | 1.11 / 0.88 |
| Elite Ironclad Knight (300/60), flanked | 10.3 / 4.46 | 10.5 / 4.51 | +1 % ✓ | 3.13 | 3.23 | +3 % ✓ | 4.46 / 3.13 |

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
| risen | 79.3 | 83.2 | +5 % ✓ | 111 | 113.8 | +2 % ✓ |
| ascendant | 497.4 | 510.0 | +3 % ✓ | 674 | 673.4 | -0 % ✓ |

## Survival vs GAME_BALANCE.md §6 (TEST_PLAN.md §2.3)

Idle Hollow Revenant, no flask charges, three husks already in their ring slots; seconds from the first claw that lands to death, 64 seeds.

| §6 model | Measured median | Min–max | Δ (±20 % target) |
|---|---|---|---|
| 11.3 s | 10.6 s | 10.6–10.6 s | -6 % ✓ |

## Simulation cost (TEST_PLAN.md §2.3)

60 mixed enemies (+ projectiles and summons, peak 100 entities) around an idle Revenant, 10 000 steps: **0.324 ms per step** on the machine that generated this report (target ≤ 1.0 ms on the CI runner; not an iPhone measurement).
