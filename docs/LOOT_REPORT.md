# Loot harness report v2 (M2 Increment 3)

Generated 2026-12-02 by `tests/balance/loot.sim.ts` (`npm run sim`) in 1011.5 s.

**What is real:** the game's own `rollDrops` (cascade, gates, TF, floors, keyed streams, the first-runs urn, the
played-time anchors, pity, the named pick with its discovery weight, the Vigil's first-kill bonus and Tears), the hero's
ledger, the game's drop keys, C's `isInterestingRare` / `estimate`, A's equip rules, the XP curve, and the floors:
generateFloor (GEN_VERSION 2, contentHash '1qni2rt1rxxjar'; 300 cached run seeds × 3 floors × 5 Descents), walked room by room with their encounter rosters, chests, the opening urn and the secret reliquary.
**What is a model:** the clock (per-role seconds: calibrated (dungeon.sim DUNGEON_PACE: bot seconds × humanPace 1.3; combat measured at budget 5.80, the generator sample's mean)), skill (LogNormal 0.25), the secret-find chances
(0.6 first visit, 0.85 later [est]), deaths (5 % of floors × 1.5 time), no bag (items above the hero's level are
discarded; the bag sensitivity keeps them), the highest-Descent policy (the parity sensitivity holds the Descent at the
hero's level), a greedy equip policy, the C7 decision PROXY (mixed-delta item or two competing Magic+ upgrades for one
slot on a floor; navigation never counts), and **the Ashen Vigil**: fought after floor 3 (8 s + 85 s × skill, 15 % need
a second attempt × 1.6) at area min(16, area(d, 3) + 1); its drops are the game's (`ossuaryVigilKey`, source `boss`); its
first kill per Descent unlocks the next one. The floor-3 antechamber counts as a regular room. The arena is timed once,
as the Vigil fight. Discovered reliquaries pay their authored keeper XP and kill drops before the chest.
The clock budgets 11 seconds for the whole secret detour, including these fights. Choir summons give no loot or XP.
Named powers do not change this model’s combat times. The build and harness can select loot pools independently.

Pace constants (SPEC §4.13): {"skillSigma":0.25,"combatBase":6,"combatPerBudget":3.5,"combatNoise":0.2,"combatMinFactor":0.6,"combatBudget":6.5,"eliteSec":45,"treasureSec":12,"treasureGuardSec":20,"treasureGuardChance":0.5,"transitSec":8,"transitStragglerSec":2,"transitStragglers":1,"entrySec":4,"exitSec":6,"fontSec":6,"vigilBaseSec":8,"vigilSec":85,"vigilRetryChance":0.15,"vigilRetryMult":1.6,"doorSec":1,"backtrackSec":2.9,"floorSummarySec":6,"secretDetourSec":11,"deathChance":0.05,"deathMult":1.5,"chapelSec":90,"courtyardIntroSec":3,"courtyardBetweenSec":4,"courtyardChestWalkSec":6,"courtyardEndSec":2.5}

## C2 (M2_PLAN §4.7): profile `ossuary` · pool `inc3` · anchors live · Vigil modelled · 1000 players × 3 h — **PASS**

| Measure (min of play) | P10 | P50 | P90 | Band P10 · P50 · P90 (± 15 %) | In band |
|---|---|---|---|---|---|
| First interesting Rare | 11.3 | 20.1 | 30.0 | 8.4–11.4 · 17–23 · 24.3–32.9 | yes |
| First Legendary | 29.2 | 48.0 | 66.1 | 23–31 · 46–62 · 59.5–80.5 | yes |

- Pity triggers: 0.4 % of Legendaries (0.06 per 10 h) — meets < 12 %.
- Anchor fallbacks 0 of 297 interesting-Rare anchors (target 0); Legendary anchors 373 (players 1000).
- P(an interesting Rare by 30 min of play): 89.8 % — meets ≥ 80 % (SPEC §1.2).
- Courtyard-first sensitivity (reported, does not gate C2): first interesting Rare 21.8 / 26.7 / 31.7 min, first Legendary 30.1 / 49.4 / 68.0 min, P(interesting Rare by 30 min) 79.0 %.

### Tuning record (SPEC §4.13 knob order: P10 movers, then P90, then P50)

| Step | Knob | Change | First interesting Rare P10 / P50 / P90 | First Legendary P10 / P50 / P90 | Anchor fallbacks |
|---|---|---|---|---|---|
| r2 values | — | anchors live, Vigil modelled, pool inc3 (before any knob) | 7.3 / 15.7 / 29.9 | 24.4 / 45.5 / 65.2 | 14 |
| anchor build (not a knob) | interesting-Rare anchor construction | item level ≤ hero level + 3; bases able to reach +3 %; 8th attempt on the best reference | 7.3 / 15.7 / 29.7 | 24.4 / 45.5 / 65.2 | 0 |
| 1 (P10) | rareMinArea (Ossuary) | 4 → 5 (the courtyard keeps 4) | 11.1 / 19.0 / 30.3 | 24.3 / 45.5 / 65.2 | 0 |
| 1 (P10) | legendaryMinPlaySec | 20 → 25 min | 11.1 / 19.0 / 30.4 | 28.8 / 48.2 / 65.5 | 0 |

Measured on: the A-lead's tuning runs (tests/balance/loot.sim.ts TUNING: 1 000 players, seeds 1–1 000, 2.5 h, the gating profile, C7 off); each row after its step, in the SPEC §4.13 order. Knobs live in src/content/loot/rules.ts and are written back to GAME_BALANCE §8.

## Other verdicts (SPEC §1.2 session guarantees, C7 proxy, rates)

### Verdicts (profile `ossuary`, anchors on, Descent highest; generated)

- Floor time P50 2.9 / P90 3.7 min: meets ≤ 5.0 / ≤ 6.5 (pace model; dungeon.sim owns this gate).
- 2-minute guarantee (drop + equipped upgrade ≤ 120 s): 100.0 % — meets every player.
- 5-minute floor, ≥ 1 elite and ≥ 1 chest: 100.0 % — meets every floor.
- C7 decision proxy: 41.6 % of floors — **MISSES** ≥ 80 %.
- 15-minute session: ≥ 2 elites 100.0 %, Enhance +1 from its own Ash 100.0 % — meets (always / ≥ 90 %).
- P(interesting Rare by 30 min): 89.8 % — meets ≥ 80 %.
- First interesting Rare P50 20.1 min (C2 band 17–23): meets the band.
- Items above the hero's level at pickup: 7.9 % of all items (36.3 % of the first-30-min Rares): the highest-Descent policy (a new Descent after every first Vigil kill) outruns the XP curve, which lowers the upgrade, interesting-Rare and C7 numbers above.
- Grave Ash 913 per hour of play (SPEC §4.12 estimate ≈ 240; calibration scheduled for Increment 5).
- Anchor fallbacks 0; suppressed duplicates: not modelled (the runtime counts them; expected 0).

Sensitivity, anchors off: P(interesting Rare by 30 min) 73.8 %, first interesting Rare P10 / P50 / P90 11.3 / 20.1 / 49.2 min, first Legendary 29.2 / 50.2 / 92.6 min, pity 0.7 % of Legendaries, Rare anchors 0 with 0 fallbacks.

**Sensitivity of the C7 proxy and first-Rare timing**: the same profile with the Descent held at hero-level parity and / or a bag that keeps above-level items and offers them again on level-up.

| Run | C7 proxy (mixed · competing) | P(interesting Rare by 30 min) | first interesting Rare P50 | items above level | median Descent, first 30 min | bag kept / offered per player |
|---|---|---|---|---|---|---|
| Descent highest | 41.6 % (39.0 % · 4.6 %) | 89.8 % | 20.1 min | 7.9 % | 2 | — |
| Descent parity | 42.2 % (39.8 % · 4.3 %) | 81.6 % | 25.7 min | 1.8 % | 1 | — |
| Descent highest + bag | 42.6 % (40.3 % · 4.9 %) | 94.4 % | 16.3 min | 8.0 % | 2 | 40.9 / 40.9 |
| Descent parity + bag | 42.2 % (40.0 % · 4.0 %) | 85.9 % | 24.1 min | 1.8 % | 1 | 9.1 / 9.1 |

Reading (generated): the model variants move the C7 proxy from 41.6 % to at most 42.6 % (Descent highest + bag), still below 80 %: the miss is not the Descent policy or the missing bag alone but the per-floor item stream (9.6 item rolls per floor over 10 slots; mixed-delta items 40.3 %, competing upgrades 4.9 % of floors at best); P(interesting Rare by 30 min) reaches 94.4 % in a model variant.

## Profile `ossuary` · pool `inc3` · anchors on · Descent highest · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.7 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.6 | ≤ 2 |
| firstRare | 9.2 | 11.9 | 19.0 | — |
| firstInterestingRare | 11.3 | 20.1 | 30.0 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 29.2 | 48.0 | 66.1 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.9 | 22.8 | 69.8 | — |
| level10 | 27.0 | 32.5 | 40.1 | — |
| level20 | 91.4 | 109.8 | 135.6 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 52050 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 41.6 % (mixed 39.0 % · competing 4.6 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.8 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 89.8 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 24.1 |
| chest | 35.5 |
| elite | 33.4 |
| kill | 41.7 |
| secret | 26.2 |
| urn | 5.6 |
| **all** | **166.4** |

Rarity histogram: common 43.36 % · magic 46.76 % · rare 8.93 % · legendary 0.88 % · mythic 0.07 %
Rare per hour 14.86 · Legendary per hour 1.47 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.2
Items above the hero's level at pickup: 7.9 % of all items, 36.3 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.06 (0.4 % of Legendaries; target < 12 %)
Anchors: Rare 297, Legendary 373, fallbacks 0 (target 0)
Grave Ash per hour 913.3 · Oath Embers per hour 30.83 · Martyr's Tears per hour 0.65

## Profile `courtyardFirst` · pool `inc3` · anchors on · Descent highest · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.7 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.3 | 0.4 | 0.6 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.3 | 0.4 | 0.6 | ≤ 2 |
| firstRare | 20.5 | 24.0 | 28.9 | — |
| firstInterestingRare | 21.8 | 26.7 | 31.7 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 30.1 | 49.4 | 68.0 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.5 | 22.1 | 70.3 | — |
| level10 | 35.0 | 41.1 | 50.0 | — |
| level20 | 100.5 | 118.7 | 146.0 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 48651 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 42.6 % (mixed 40.8 % · competing 3.4 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.8 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 79.0 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 22.6 |
| chest | 34.7 |
| elite | 32.8 |
| kill | 41.5 |
| secret | 24.2 |
| urn | 6.2 |
| **all** | **162.1** |

Rarity histogram: common 44.34 % · magic 46.00 % · rare 8.69 % · legendary 0.91 % · mythic 0.07 %
Rare per hour 14.08 · Legendary per hour 1.47 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.2
Items above the hero's level at pickup: 3.6 % of all items, 0.0 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.06 (0.4 % of Legendaries; target < 12 %)
Anchors: Rare 554, Legendary 436, fallbacks 0 (target 0)
Grave Ash per hour 871.2 · Oath Embers per hour 28.70 · Martyr's Tears per hour 0.65

## Profile `ossuary` · pool `inc3` · anchors off · Descent highest · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.7 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.6 | ≤ 2 |
| firstRare | 9.2 | 11.9 | 19.0 | — |
| firstInterestingRare | 11.3 | 20.1 | 49.2 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 29.2 | 50.2 | 92.6 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.9 | 22.4 | 68.8 | — |
| level10 | 27.0 | 32.5 | 40.1 | — |
| level20 | 91.4 | 109.8 | 135.6 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 52050 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 41.7 % (mixed 39.1 % · competing 4.5 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.8 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 73.8 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 24.1 |
| chest | 35.5 |
| elite | 33.4 |
| kill | 41.7 |
| secret | 26.2 |
| urn | 5.6 |
| **all** | **166.4** |

Rarity histogram: common 43.39 % · magic 46.81 % · rare 8.89 % · legendary 0.84 % · mythic 0.07 %
Rare per hour 14.79 · Legendary per hour 1.40 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.2
Items above the hero's level at pickup: 8.0 % of all items, 37.4 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.10 (0.7 % of Legendaries; target < 12 %)
Anchors: Rare 0, Legendary 0, fallbacks 0 (target 0)
Grave Ash per hour 913.3 · Oath Embers per hour 30.83 · Martyr's Tears per hour 0.65

## Profile `ossuary` · pool `inc3` · anchors on · Descent parity · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.7 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.6 | ≤ 2 |
| firstRare | 9.2 | 14.9 | 26.4 | — |
| firstInterestingRare | 19.5 | 25.7 | 31.9 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 29.8 | 49.9 | 67.1 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.6 | 22.6 | 68.0 | — |
| level10 | 30.6 | 36.9 | 45.9 | — |
| level20 | 97.5 | 116.7 | 145.2 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 52080 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 42.2 % (mixed 39.8 % · competing 4.3 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.8 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 81.6 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 24.1 |
| chest | 35.5 |
| elite | 33.5 |
| kill | 41.7 |
| secret | 26.2 |
| urn | 5.6 |
| **all** | **166.6** |

Rarity histogram: common 43.47 % · magic 46.96 % · rare 8.63 % · legendary 0.88 % · mythic 0.06 %
Rare per hour 14.37 · Legendary per hour 1.46 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.1
Items above the hero's level at pickup: 1.8 % of all items, 15.9 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.03 (0.2 % of Legendaries; target < 12 %)
Anchors: Rare 481, Legendary 424, fallbacks 0 (target 0)
Grave Ash per hour 893.1 · Oath Embers per hour 30.13 · Martyr's Tears per hour 0.65

## Profile `ossuary` · pool `inc3` · anchors on · Descent highest + bag · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.7 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.6 | ≤ 2 |
| firstRare | 9.2 | 11.9 | 19.0 | — |
| firstInterestingRare | 9.9 | 16.3 | 27.4 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 29.2 | 47.9 | 66.1 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.8 | 22.8 | 69.8 | — |
| level10 | 27.0 | 32.5 | 40.1 | — |
| level20 | 91.4 | 109.8 | 135.6 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 52050 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 42.6 % (mixed 40.3 % · competing 4.9 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.8 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 94.4 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 24.1 |
| chest | 35.5 |
| elite | 33.4 |
| kill | 41.7 |
| secret | 26.2 |
| urn | 5.6 |
| **all** | **166.4** |

Rarity histogram: common 43.33 % · magic 46.79 % · rare 8.92 % · legendary 0.88 % · mythic 0.07 %
Rare per hour 14.85 · Legendary per hour 1.47 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.2
Items above the hero's level at pickup: 8.0 % of all items, 36.8 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.06 (0.4 % of Legendaries; target < 12 %)
Anchors: Rare 153, Legendary 370, fallbacks 0 (target 0)
Grave Ash per hour 913.3 · Oath Embers per hour 30.83 · Martyr's Tears per hour 0.65

## Profile `ossuary` · pool `inc3` · anchors on · Descent parity + bag · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.7 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.6 | ≤ 2 |
| firstRare | 9.2 | 14.9 | 26.4 | — |
| firstInterestingRare | 10.1 | 24.1 | 31.3 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 29.7 | 49.8 | 67.1 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.7 | 22.7 | 67.9 | — |
| level10 | 30.6 | 36.9 | 45.9 | — |
| level20 | 97.5 | 116.7 | 145.2 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 52080 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 42.2 % (mixed 40.0 % · competing 4.0 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.8 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 85.9 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 24.1 |
| chest | 35.5 |
| elite | 33.5 |
| kill | 41.7 |
| secret | 26.2 |
| urn | 5.6 |
| **all** | **166.6** |

Rarity histogram: common 43.47 % · magic 46.98 % · rare 8.61 % · legendary 0.88 % · mythic 0.06 %
Rare per hour 14.35 · Legendary per hour 1.46 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.1
Items above the hero's level at pickup: 1.8 % of all items, 16.2 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.03 (0.2 % of Legendaries; target < 12 %)
Anchors: Rare 379, Legendary 422, fallbacks 0 (target 0)
Grave Ash per hour 893.1 · Oath Embers per hour 30.13 · Martyr's Tears per hour 0.65

