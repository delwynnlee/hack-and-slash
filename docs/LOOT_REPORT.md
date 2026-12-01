# Loot harness report v1 (M2 Increment 2)

Generated 2026-12-01 by `tests/balance/loot.sim.ts` (`npm run sim`) in 461.3 s.

**What is real:** the game's own `rollDrops` (cascade, gates, TF, floors, keyed streams, the first-runs urn), the hero's
ledger, the game's drop keys, C's `isInterestingRare` / `estimate`, A's equip rules, the XP curve, and the floors:
generateFloor (GEN_VERSION 1, contentHash '1510ouu15z5up8'; 300 cached run seeds × 3 floors × 5 Descents), walked room by room with their encounter rosters, chests, the opening urn and the secret reliquary.
**What is a model:** the clock (per-role seconds: calibrated (dungeon.sim DUNGEON_PACE: bot seconds × humanPace 1.3; combat measured at budget 5.80, the generator sample's mean)), skill (LogNormal 0.25), the secret-find chances
(0.6 first visit, 0.85 later [est]), deaths (5 % of floors × 1.5 time), no bag (items above the hero's level are
discarded; the bag sensitivity keeps them), the highest-Descent policy (the parity sensitivity holds the Descent at the
hero's level), a greedy equip policy, and the C7 decision PROXY (mixed-delta item or two competing Magic+ upgrades for one
slot on a floor; navigation never counts). Inc 2 build: pool `inc2` (no named item exists yet, so no Legendary),
played-time anchors OFF (they go live with Inc 3), no Vigil (floor 3 ends at the sealed gate; completing it unlocks the
next Descent). C2 is decided by harness v2 (Inc 3); these rates are the Inc 2 evidence (rolls/h, Rare/h, Ash/h, the
session guarantees, the C7 proxy).

Pace constants (SPEC §4.13): {"skillSigma":0.25,"combatBase":6,"combatPerBudget":3.5,"combatNoise":0.2,"combatMinFactor":0.6,"combatBudget":6.5,"eliteSec":45,"treasureSec":12,"treasureGuardSec":20,"treasureGuardChance":0.5,"transitSec":8,"transitStragglerSec":2,"transitStragglers":1,"entrySec":4,"exitSec":6,"fontSec":6,"vigilBaseSec":8,"vigilSec":85,"vigilRetryChance":0.15,"vigilRetryMult":1.6,"doorSec":1,"backtrackSec":2.9,"floorSummarySec":6,"secretDetourSec":11,"deathChance":0.05,"deathMult":1.5,"chapelSec":90,"courtyardIntroSec":3,"courtyardBetweenSec":4,"courtyardChestWalkSec":6,"courtyardEndSec":2.5}

## Verdicts (profile `ossuary`, anchors off, Descent highest; generated)

- Floor time P50 2.9 / P90 3.6 min: meets ≤ 5.0 / ≤ 6.5 (pace model; dungeon.sim owns this gate).
- 2-minute guarantee (drop + equipped upgrade ≤ 120 s): 100.0 % — meets every player.
- 5-minute floor, ≥ 1 elite and ≥ 1 chest: 100.0 % — meets every floor.
- C7 decision proxy: 37.9 % of floors — **MISSES** ≥ 80 %.
- 15-minute session: ≥ 2 elites 100.0 %, Enhance +1 from its own Ash 100.0 % — meets (always / ≥ 90 %).
- P(interesting Rare by 30 min): 77.2 % — **MISSES** ≥ 80 % (anchors off; the anchors-on sensitivity below).
- First interesting Rare P50 14.6 min (C2 band 17–23 with anchors, harness v2): **MISSES** the band.
- Items above the hero's level at pickup: 13.1 % of all items (26.7 % of the first-30-min Rares): the highest-Descent policy (a new Descent every expedition in Inc 2) outruns the XP curve, which lowers the upgrade, interesting-Rare and C7 numbers above.
- Grave Ash 860 per hour of play (SPEC §4.12 estimate ≈ 240; the rate is unchanged pending the owner).
- Anchor fallbacks 0 (anchors off); suppressed duplicates: not modelled (the runtime counts them; expected 0).

Sensitivity, anchors on (Inc 3): P(interesting Rare by 30 min) 80.9 %, first interesting Rare P50 14.6 / P90 54.6 min, Rare anchors 244 with 189 fallbacks (target 0).

**Model sensitivities** (is the C7 / 30-minute miss a model artefact?): the same profile with the Descent held at hero-level parity and / or a bag that keeps above-level items and offers them again on level-up.

| Run | C7 proxy (mixed · competing) | P(interesting Rare by 30 min) | first interesting Rare P50 | items above level | median Descent, first 30 min | bag kept / offered per player |
|---|---|---|---|---|---|---|
| Descent highest | 37.9 % (36.0 % · 3.4 %) | 77.2 % | 14.6 min | 13.1 % | 2 | — |
| Descent parity | 43.1 % (40.9 % · 4.2 %) | 72.6 % | 20.7 min | 0.1 % | 1 | — |
| Descent highest + bag | 41.9 % (39.7 % · 4.6 %) | 83.9 % | 14.1 min | 13.1 % | 2 | 68.4 / 68.4 |
| Descent parity + bag | 43.3 % (41.0 % · 4.2 %) | 72.2 % | 20.3 min | 0.1 % | 1 | 0.6 / 0.6 |

Reading (generated): the model variants move the C7 proxy from 37.9 % to at most 43.3 % (Descent parity + bag), still below 80 %: the miss is not the Descent policy or the missing bag alone but the per-floor item stream (8.2 item rolls per floor over 10 slots; mixed-delta items 41.0 %, competing upgrades 4.2 % of floors at best); P(interesting Rare by 30 min) reaches 83.9 % in a model variant.

## Profile `ossuary` · pool `inc2` · anchors off · Descent highest · Vigil none · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.5 | ≤ 2 |
| firstRare | 6.4 | 9.2 | 17.2 | — |
| firstInterestingRare | 7.3 | 14.6 | 59.9 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 (anchors on, harness v2) |
| firstLegendary | > horizon | > horizon | > horizon | C2: 23–31 · **46–62** · 59.5–80.5 (Inc 3) |
| laterLegendary | > horizon | > horizon | > horizon | — |
| level10 | 28.2 | 33.7 | 41.2 | — |
| level20 | 100.4 | 118.8 | 143.6 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 62400 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 37.9 % (mixed 36.0 % · competing 3.4 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 77.2 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| chest | 41.7 |
| elite | 41.0 |
| kill | 48.3 |
| secret | 32.0 |
| urn | 6.8 |
| **all** | **169.9** |

Rarity histogram: common 50.61 % · magic 41.48 % · rare 7.92 %
Rare per hour 13.45 · Legendary per hour 0.00 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 20 min; the pool decides) 152.1
Items above the hero's level at pickup: 13.1 % of all items, 26.7 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.00 (0.0 % of Legendaries; target < 12 %)
Anchors: Rare 0, Legendary 0, fallbacks 0 (target 0)
Grave Ash per hour 860.1 · Oath Embers per hour 18.75 · Martyr's Tears per hour 0.00

## Profile `courtyardFirst` · pool `inc2` · anchors off · Descent highest · Vigil none · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.3 | 0.4 | 0.6 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.3 | 0.4 | 0.6 | ≤ 2 |
| firstRare | 17.6 | 21.6 | 29.4 | — |
| firstInterestingRare | 18.9 | 27.3 | 63.8 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 (anchors on, harness v2) |
| firstLegendary | > horizon | > horizon | > horizon | C2: 23–31 · **46–62** · 59.5–80.5 (Inc 3) |
| laterLegendary | > horizon | > horizon | > horizon | — |
| level10 | 35.8 | 41.5 | 49.4 | — |
| level20 | 108.2 | 125.9 | 151.9 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 58344 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 40.8 % (mixed 39.3 % · competing 3.1 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 57.7 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| chest | 40.5 |
| elite | 39.8 |
| kill | 47.7 |
| secret | 29.8 |
| urn | 7.3 |
| **all** | **165.2** |

Rarity histogram: common 51.33 % · magic 41.07 % · rare 7.60 %
Rare per hour 12.56 · Legendary per hour 0.00 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 20 min; the pool decides) 151.4
Items above the hero's level at pickup: 7.3 % of all items, 0.0 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.00 (0.0 % of Legendaries; target < 12 %)
Anchors: Rare 0, Legendary 0, fallbacks 0 (target 0)
Grave Ash per hour 824.0 · Oath Embers per hour 17.60 · Martyr's Tears per hour 0.00

## Profile `ossuary` · pool `inc2` · anchors on · Descent highest · Vigil none · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.5 | ≤ 2 |
| firstRare | 6.4 | 9.2 | 17.2 | — |
| firstInterestingRare | 7.3 | 14.6 | 54.6 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 (anchors on, harness v2) |
| firstLegendary | > horizon | > horizon | > horizon | C2: 23–31 · **46–62** · 59.5–80.5 (Inc 3) |
| laterLegendary | > horizon | > horizon | > horizon | — |
| level10 | 28.2 | 33.7 | 41.2 | — |
| level20 | 100.4 | 118.8 | 143.6 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 62400 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 37.9 % (mixed 36.0 % · competing 3.4 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 80.9 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| chest | 41.7 |
| elite | 41.0 |
| kill | 48.3 |
| secret | 32.0 |
| urn | 6.8 |
| **all** | **169.9** |

Rarity histogram: common 50.58 % · magic 41.46 % · rare 7.96 %
Rare per hour 13.52 · Legendary per hour 0.00 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 20 min; the pool decides) 152.1
Items above the hero's level at pickup: 13.1 % of all items, 27.9 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.00 (0.0 % of Legendaries; target < 12 %)
Anchors: Rare 244, Legendary 0, fallbacks 189 (target 0)
Grave Ash per hour 860.1 · Oath Embers per hour 18.75 · Martyr's Tears per hour 0.00

## Profile `ossuary` · pool `inc2` · anchors off · Descent parity · Vigil none · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.5 | ≤ 2 |
| firstRare | 6.4 | 13.1 | 23.7 | — |
| firstInterestingRare | 7.3 | 20.7 | 46.3 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 (anchors on, harness v2) |
| firstLegendary | > horizon | > horizon | > horizon | C2: 23–31 · **46–62** · 59.5–80.5 (Inc 3) |
| laterLegendary | > horizon | > horizon | > horizon | — |
| level10 | 33.8 | 40.1 | 48.6 | — |
| level20 | 109.6 | 129.3 | 157.0 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 62469 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 43.1 % (mixed 40.9 % · competing 4.2 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 72.6 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| chest | 41.9 |
| elite | 40.9 |
| kill | 48.3 |
| secret | 32.1 |
| urn | 6.8 |
| **all** | **169.9** |

Rarity histogram: common 50.81 % · magic 41.51 % · rare 7.68 %
Rare per hour 13.04 · Legendary per hour 0.00 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 20 min; the pool decides) 151.6
Items above the hero's level at pickup: 0.1 % of all items, 0.6 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.00 (0.0 % of Legendaries; target < 12 %)
Anchors: Rare 0, Legendary 0, fallbacks 0 (target 0)
Grave Ash per hour 834.9 · Oath Embers per hour 18.77 · Martyr's Tears per hour 0.00

## Profile `ossuary` · pool `inc2` · anchors off · Descent highest + bag · Vigil none · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.5 | ≤ 2 |
| firstRare | 6.4 | 9.2 | 17.2 | — |
| firstInterestingRare | 7.2 | 14.1 | 41.8 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 (anchors on, harness v2) |
| firstLegendary | > horizon | > horizon | > horizon | C2: 23–31 · **46–62** · 59.5–80.5 (Inc 3) |
| laterLegendary | > horizon | > horizon | > horizon | — |
| level10 | 28.2 | 33.7 | 41.2 | — |
| level20 | 100.4 | 118.8 | 143.6 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 62400 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 41.9 % (mixed 39.7 % · competing 4.6 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 83.9 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| chest | 41.7 |
| elite | 41.0 |
| kill | 48.3 |
| secret | 32.0 |
| urn | 6.8 |
| **all** | **169.9** |

Rarity histogram: common 50.61 % · magic 41.48 % · rare 7.90 %
Rare per hour 13.43 · Legendary per hour 0.00 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 20 min; the pool decides) 152.1
Items above the hero's level at pickup: 13.1 % of all items, 26.6 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.00 (0.0 % of Legendaries; target < 12 %)
Anchors: Rare 0, Legendary 0, fallbacks 0 (target 0)
Grave Ash per hour 860.1 · Oath Embers per hour 18.75 · Martyr's Tears per hour 0.00

## Profile `ossuary` · pool `inc2` · anchors off · Descent parity + bag · Vigil none · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.5 | ≤ 2 |
| firstRare | 6.4 | 13.1 | 23.7 | — |
| firstInterestingRare | 7.2 | 20.3 | 46.6 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 (anchors on, harness v2) |
| firstLegendary | > horizon | > horizon | > horizon | C2: 23–31 · **46–62** · 59.5–80.5 (Inc 3) |
| laterLegendary | > horizon | > horizon | > horizon | — |
| level10 | 33.8 | 40.1 | 48.6 | — |
| level20 | 109.6 | 129.3 | 157.0 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 62469 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 43.3 % (mixed 41.0 % · competing 4.2 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 72.2 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| chest | 41.9 |
| elite | 40.9 |
| kill | 48.3 |
| secret | 32.1 |
| urn | 6.8 |
| **all** | **169.9** |

Rarity histogram: common 50.81 % · magic 41.51 % · rare 7.68 %
Rare per hour 13.04 · Legendary per hour 0.00 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 20 min; the pool decides) 151.6
Items above the hero's level at pickup: 0.1 % of all items, 0.6 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.00 (0.0 % of Legendaries; target < 12 %)
Anchors: Rare 0, Legendary 0, fallbacks 0 (target 0)
Grave Ash per hour 834.9 · Oath Embers per hour 18.77 · Martyr's Tears per hour 0.00

