# Hollow Covenant — Playtest Log

One entry per session or performance soak, newest first. The procedure is in TEST_PLAN.md §3.2.

**How to add an entry**
1. In the game: results screen or pause menu → **Copy playtest report** (soak: **Copy** on the soak
   report; an older session: Settings → Device tests → Recent playtest reports → Copy).
2. Paste it under "Log" below. It starts with `### <date> — <tester> — …` and already holds every
   measured field (build, device, settings, frame times per minute, timeline, waves, hits taken,
   deaths with their causes).
3. Replace every `<…>` in it (tester, iPhone model, iOS version from Settings → General → About,
   Low Power Mode, battery, room, feel scores, notes). Write "n/a" rather than leaving one.
4. File issues with a severity (TEST_PLAN.md §5) and list their ids in the entry.

Never edit the measured fields. If a value looks wrong, say so in the notes and file an issue.

---

## Template

The in-game report has this shape (abridged; values are placeholders, not a session):

```
### YYYY-MM-DD HH:MM — <tester> — <tier> · <victory/defeat> — build <hash>[+] · <build time UTC>

> Generated in-game (report v1). Measured fields are filled in; complete the `<…>` fields by hand.

**Run** <tier> (Lv n) · **<result>** · wave n/10 · game time m:ss · wall m:ss · seed n · started <local time>
**Stats** kills · damage dealt · taken · highest hit · flasks · dodges · ripostes
**Device** iPhone · iOS <UA version> · Safari · Home Screen app: <yes/no> · orientation · DPR · screen · viewport · cores
**Settings** effects · resolution · fps cap · aim · shake · hit-stop · numbers · haptics · flashes · hand · controls · volume

#### Performance (gameplay frames, per minute of played time)
| window | frames | fps | p50 ms | p95 ms | p99 ms | max ms | >25 ms | >50 ms | sim p95 ms |
draw calls · resolution governor · Timeline (pause / hidden / shown / context lost / audio / governor)

#### Waves
| wave | result | clear s | damage taken | flasks | dodges | ripostes (landed) |

#### Hits taken by attack
| attacker | attack | hits | damage | telegraphed |

#### Deaths
1. wave n at m:ss — attacker (definition) · attack id · damage with life left · telegraphed: yes/NO · dodge charges · flasks

#### Tester (fill in)
- Tester <name> · iPhone <model> · iOS <version> · Low Power Mode <on/off> · battery <start> % → <end> % · room <cool/warm> · charging <yes/no>
- Feel 1–5: combat weight <n> · responsiveness <n> · clarity <n> · fun <n>
- Criterion 8: Hollow wave 4 a careful fight? <…> · Ascendant wave 7 cleared in < 20 s? <…>
- Deaths fair and readable? <…> · Perfect dodges (Riposte) felt <…>
- Touch / multi-touch <…> · Readability <…> · Audio / haptics <…> · Backgrounding / settings persistence <…>
- Emotional beats, quotes <…>
- Issues filed <P0–P3 ids>
```

A performance soak's report replaces Waves / Hits with `**Soak**` (played time, loops), `**Thermal**`
(STABLE / DRIFT / THROTTLED: first vs last 5 minutes), `**60 fps**` (PASS / FAIL) and `**Wave 10
clears**`, and its tester section asks when the phone felt warm.

**Platform checks (criterion 10)** — add one entry per build in this form:

```
### YYYY-MM-DD — <tester> — platform checks — build <id from the title screen>

Device: iPhone <model>, iOS <version>
Install via Add to Home Screen, full screen: <ok / issue>
Portrait overlay / landscape: <ok / issue>
Offline launch (Airplane Mode, app swiped away): <ok / issue>
Background 10 s / 5 min / lock / Control Centre → paused, nothing lost: <ok / issue>
Settings kept after app kill / after reboot: <ok / issue>
Audio unlock, silent switch, sliders: <ok / issue> · Haptics: <ok / issue>
Update to a new build keeps settings, records and reports: <ok / issue / not tested>
Issues filed: <P0–P3 ids>
```

---

## Log

The four sessions below are the first on a physical iPhone. Each is the owner's in-game report,
condensed: measured fields kept, the empty tester template dropped. The owner sent no feel scores
yet; "Notes" are the lead's reading of the measured fields, not the tester's words unless quoted.

### 2026-11-29 15:29 — owner — Courtyard Spoils · defeat (encounter 4/6) — build 2066288 · 2026-11-29 02:17 UTC (report v3)
First M2 session on the phone. iPhone, iOS 18.7 (UA), Home Screen app, viewport 874×402, DPR 3, 4 cores, effects **medium**; save slot a #7.
**Run** game time 1:29 · wall 2:36 · hero Lv 1 (95/200 xp) · 17 kills · 1256 damage dealt · 259 taken · highest hit 54 · **0 flasks used** · 13 dodges · ripostes 1 (1 landed)

| window | frames | fps | p50 ms | p95 ms | p99 ms | max ms | >25 ms | >50 ms | sim p95 ms | cpu p95 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| whole run | 5392 | 59.5 | 17.1 | 21.1 | 30.1 | 391.0 | 166 | 4 | 1.01 | 3.01 |
| 0:00–1:00 | 3561 | 59.3 | 17.1 | 20.1 | 31.1 | 391.0 | 108 | 4 | 1.01 | 3.01 |
| 1:00–2:00 | 1831 | 59.9 | 17.1 | 21.1 | 30.1 | 43.0 | 58 | 0 | 1.01 | 3.01 |

draw calls p95 17 · cpu max 29 ms · display callbacks 59.5/s · hitches 391 ms and 121 ms at 0:00 (cpu 1 ms, first frames) · governor: 0:02 ×1.00 → ×0.85 · 0:15 → ×0.70 · 0:23 → ×0.85 (undo) · 0:29 → ×1.00 · 1:12 → ×0.85 · 1:17 → ×1.00 (undo); final ×1.00.

| # | encounter | result | clear s | kills | damage taken | flasks | drops C/M/R/L |
|---:|---|---|---:|---:|---:|---:|---|
| 1 | Pyre Cell | cleared | 16.9 | 4 | 31 | 0 | 0/1/0/0 (the urn) |
| 2 | Hound Run | cleared | 25.8 | 4 | 57 | 0 | 0/0/0/0 |
| 3 | Hound Run | cleared | 20.3 | 5 | 30 | 0 | 0/0/0/0 |
| 4 | Husk Choir | died | – | 4 | 141 | 0 | 0/0/0/0 |

Loot: 17 kill rolls → 0 items, 5 Ash; urn → 1 Magic + 3 Ash. Pickups: gather 1, drop→pickup 1.4 s. Inventory: opened 2 (bag 1, pause 1), first open 30 ms, open 1:01 in total, 10 items viewed, 2 equips, **taps bag→equip p50 5.5 / max 9**, dead taps 0. Saves: 8 autosaves, max write 2.0 ms, failures 0, storage 54.8 K chars. Render: chamber bake 77 ms, resident RT 27.0 MB. Audio boot bake 344 ms. Prompt not answered.
Hits taken: Ironclad Grave Knight cleave 1 (104, telegraphed) · Gorehound charge 3 (58) · husk claw 3 (37) · Grave Knight bash 1 (25) · Gorehound bite 3 (17) · ember bolt 1 (14) · burn 4 (4); every hit telegraphed.
Death: encounter 4 at 1:29 — elite Ironclad Grave Knight bash, 24.6 damage at 9.8/120 life, **3 flasks unused**, dodge charges 2/2.
**Tester:** "End game screen spillover. Cannot tap on equipped item to view details." (screenshot: the results card's labels wrap to two lines and the Experience row is cut by the card's bottom edge.)
**Notes (lead):** two UI bugs, both fixed in the next build (issues PT-M2-1 results card overflow, P2; PT-M2-2 worn items not tappable, P2). Headless checks missed PT-M2-1 because they run with no safe-area insets and Liberation Serif; the fix adds a fit check with the iPhone's insets and a wider worst-case font. Frame pacing is good: 59.5 fps, p95 21 ms (was 29 ms in the M1 session before the pacer fix). The elite cleave (104 of 120 life) dominated the death; the 3 unused flasks suggest the flask is easy to forget under pressure. Loot was thin: 17 kills gave no items (8 % kill chance), so the run's only item was the urn's. The bag→equip taps (5.5) are far over the ≤ 2 target; with 10 items viewed in a minute of browsing this looks like exploration, partly the worn items that could not be tapped.

### 2026-11-28 16:22 — owner — The Hollow · in progress (wave 5/10, paused) — build ee2352e · 2026-11-28 08:20 UTC (report v2)
**Run** game time 1:20 · 22 kills · 1210 damage dealt · 82 taken · highest hit 41 · 0 flasks · 12 dodges · ripostes 1 (0 landed, 1 expired) · near misses 1 early / 0 late
**Device / settings** as below (Home Screen app, viewport 874×402), effects **medium**

| window | frames | fps | p50 ms | p95 ms | p99 ms | max ms | >25 ms | >50 ms | sim p95 ms | cpu p95 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| whole run | 4765 | 56.5 | 17.1 | 29.1 | 31.1 | 110.0 | 278 | 2 | 1.01 | 3.01 |
| 0:00–1:00 | 3399 | 56.6 | 17.1 | 27.1 | 31.1 | 110.0 | 185 | 2 | 1.01 | 3.01 |
| 1:00–2:00 (partial) | 1366 | 56.0 | 17.1 | 30.1 | 31.1 | 43.0 | 93 | 0 | 1.00 | 3.01 |

cpu max 19 ms · display callbacks 59.8/s · draw calls p95 17 · hitch 110 ms at 0:00 (cpu 1 ms, first frame) · governor: 0:02 ×1.00 → ×0.85 · 0:08 → ×0.70 · 0:16 → ×0.85 (undo) · 0:22 → ×1.00 · 0:24 → ×0.85, kept.

| wave | clear s | last 3 foes s | damage taken | dodges | ripostes (landed) |
|---:|---:|---:|---:|---:|---|
| 1 | 12.8 | 12.8 | 31 | 1 | 0 (0) |
| 2 | 12.3 | 0.5 | 10 | 5 | 0 (0) |
| 3 | 10.1 | 2.3 | 26 | 1 | 0 (0) |
| 4 | 12.1 | 7.9 | 0 | 4 | 0 (0) |
| 5 | 15.3 | 12.0 | 15 | 1 | 1 (0) |

Hits taken: husk claw 6 (62, 6/6) · ember bolt 1 (12, 1/1) · Gorehound bite 1 (5, 1/1) · burn 4 (4).
**Tester:** asked to continue to Milestone 2. No complaint about the shaded half this time (the rotation fix shipped in this build).
**Notes (lead):** report v2 found the stutter's cause. The display called back 59.8 times a second but
the game rendered 56.5: the frame pacer skipped about 3.3 callbacks a second (≈ 280 over the run),
and each skip is a 33 ms frame — 278 frames over 25 ms. The game's own CPU work is 3 ms p95, so it
was never load. Fixed in 0.1.0-m1.4 (the pacer only skips on displays faster than the cap). The
governor's undo worked once, but it ended at ×0.85: the level above was measured only in the noisy
windows that triggered the steps (selection bias; noted in STATUS).

### 2026-11-28 16:00 — owner — The Hollow · in progress (wave 5/10, paused) — build c5c35d2 · 2026-11-28 03:16 UTC
**Run** game time 1:22 · 22 kills · 1238 damage dealt · 146 taken · highest hit 43 · 0 flasks · 17 dodges · ripostes 2 (2 landed) · near misses 2 early / 1 late
**Device** iPhone (screen 402×874, DPR 3 → iPhone 16 Pro / 17 Pro class; model not stated) · iOS as UA "18.7" (frozen; real version not stated) · Home Screen app · viewport 874×402 · service worker controlling
**Settings** effects **medium** · resolution ≤2× · 60 fps cap · otherwise defaults

| window | frames | fps* | p50 ms | p95 ms | p99 ms | max ms | >25 ms | >50 ms | sim p95 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| whole run | 4884 | 58.4 | 17.1 | 29.1 | 31.1 | 365.0 | 288 | 2 | 1.01 |
| 0:00–1:00 | 3396 | 58.4 | 17.1 | 26.1 | 31.1 | 365.0 | 176 | 2 | 1.01 |
| 1:00–2:00 (partial) | 1488 | 58.4 | 17.1 | 30.1 | 31.1 | 43.0 | 112 | 0 | 1.01 |

Draw calls p95 17 · sim max 7 ms · governor ×0.70 for the whole run (carried over from the previous run).

| wave | clear s | last 3 foes s | damage taken | dodges | ripostes (landed) |
|---:|---:|---:|---:|---:|---|
| 1 | 9.7 | 9.7 | 21 | 0 | 0 (0) |
| 2 | 10.1 | 3.1 | 10 | 2 | 0 (0) |
| 3 | 12.7 | 5.2 | 59 | 3 | 0 (0) |
| 4 | 11.0 | 4.2 | 10 | 3 | 1 (1) |
| 5 | 21.6 | 16.1 | 46 | 9 | 1 (1) |

Hits taken: husk claw 5 (52, 5/5 telegraphed) · Gorehound charge 2 (32, 2/2) · ember bolt 2 (24, 2/2) · Ash Ring 1 (18, 1/1) · Gorehound bite 3 (14, 3/3) · burn 7 (7).
**Tester:** "There is a shaded portion on the left half that obscure everything."
**Notes:** the shaded half is the light-map rotation bug (P1, fixed in 0.1.0-m1.3: the darkness
overlay kept its portrait size after the app was turned to landscape). Stutter is the same at Medium
as at High and at ×0.70 resolution as at ×1.0, so it is not pixel or effects cost (open, P2).
*fps here is 1000 / p50 and misreads Safari's whole-millisecond timer: true rate ≈ 4884 frames /
82 s ≈ 59.6 fps.

### 2026-11-28 15:57 — owner — The Hollow · in progress (wave 6/10, paused) — build c5c35d2 · 2026-11-28 03:16 UTC
**Run** game time 1:35 · 22 kills · 1155 damage dealt · 130 taken · highest hit 39 · 1 flask · 18 dodges · ripostes 1 (1 landed) · near misses 0 early / 1 late
**Device / settings** as above, effects **high**, viewport 874×402 · screenshot sent: lit left 46 % of the screen, unlit right side

| window | frames | fps* | p50 ms | p95 ms | p99 ms | max ms | >25 ms | >50 ms | sim p95 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| whole run | 5676 | 58.4 | 17.1 | 26.1 | 31.1 | 308.0 | 291 | 1 | 1.01 |
| 0:00–1:00 | 3430 | 58.4 | 17.1 | 24.1 | 31.1 | 308.0 | 146 | 1 | 1.01 |
| 1:00–2:00 | 2246 | 58.4 | 17.1 | 29.1 | 31.1 | 43.0 | 145 | 0 | 1.00 |

Governor: 0:08 ×1.00 → ×0.85 · 0:09 → ×0.70 · 0:53 → ×0.85 · 0:58 → ×0.70.

| wave | clear s | last 3 foes s | damage taken | dodges | ripostes (landed) |
|---:|---:|---:|---:|---:|---|
| 1 | 12.2 | 12.3 | 21 | 2 | 0 (0) |
| 2 | 12.3 | 0.9 | 0 | 3 | 1 (1) |
| 3 | 10.2 | 2.9 | 0 | 2 | 0 (0) |
| 4 | 24.9 | 16.0 | 89 | 6 | 0 (0) |
| 5 | 15.9 | 12.0 | 21 | 5 | 0 (0) |

Hits taken: Grave Knight Overhead Cleave 1 (54, 1/1) · husk claw 5 (52, 5/5) · Shield Bash 2 (25, 2/2).
**Notes:** first Riposte landed by a human on a phone. Wave 4 cost 74 % of life (one cleave = 45 %);
end-of-wave chases 16 s (wave 4) and 12 s (wave 5). The flask was drunk between waves (the report
did not show it in any wave row; fixed in 0.1.0-m1.3).

### 2026-11-28 11:18 — owner — The Hollow · in progress (wave 4/10, paused) — build c5c35d2 · 2026-11-28 03:16 UTC
**Run** game time 0:50 · 14 kills · 681 damage dealt · 88 taken · highest hit 41 · 1 flask · 2 dodges · ripostes 0
**Device / settings** as above, effects **high**, viewport **874×340** (62 pt short; not seen again)
**Frames** 3070 · p50 17.1 · p95 24.1 · p99 32.1 · max 162 ms · >25 ms 138 · >50 ms 3 · sim p95 1.01 ms · governor ×1.00 → ×0.70 by 0:22
**Waves** 1: 10.2 s, 21 damage · 2: 9.3 s, 31 · 3: 15.4 s (last 3 foes 9.4 s), 37
**Hits taken** husk claw 7 (72, 7/7) · ember bolt 1 (12, 1/1) · burn 4 (4)
**Platform** paused on the menu, backgrounded twice (once ~41 min): stayed paused, audio resumed in 2 s each time.

---

## Automated critiques (headless; not a human, not an iPhone)

These are **not playtests** in the sense of TEST_PLAN.md §3.2 and close no acceptance criterion that
needs a person or a device. An independent agent drove the game with scripted touch bots in headless
Chromium (SwiftShader WebGL, 3–15 fps, 0.05–0.8 s of input-dispatch lag), read the in-game playtest
reports and judged screenshots. Frame rate, hit-stop, shake, haptics, audio and input feel cannot be
judged this way. They are logged here because their findings drove changes.

### 2026-11-27 — automated critic, round 2 — build 48e2266+ (polish round 2, before the fix round)
- **Runs:** 10 touch runs (skilled-ish with riposte attempts, naive, wall-hugging and patrol bots)
  over Hollow, Risen and Ascendant, a 30 s soak, and a 1 075-frame pixel survey.
- **Hollow:** tense and readable; every hit and every death telegraphed. Skill shows early (waves
  1–2: 9 / 9 % life lost vs 26 / 17 % for the naive bot). Both bots died in wave 6; the skilled one
  to two Grave Knight cleaves 0.6 s apart → **fixed** in the fix round (one heavy wind-up at a time).
- **Risen:** trivial in waves 1–5, cliffs at waves 6 / 8 / 10; died in wave 8 twice (an elite
  cleave took 54 % of life) → **open** (sim: reactive bot within its target band on average, but
  wave 8 alone costs 27 %).
- **Ascendant:** clearly its own tier (one surge, one-shot kills, waves 1–7 in 6.6–11 s); chase tails
  of 15–30 s when a Gorehound or cultist is last (partly harness lag; sim ≤ 7 s) → **open**, measure
  on a device with the report's "last 3 foes" column.
- **Presentation:** black void gone (near-black ≤ 5.6 % in every frame); corners still ~40 % dim
  outer zone; off-screen arrows floated mid-screen → **fixed**; pillars hid the Revenant →
  fade band widened; location name mismatch → **fixed**.
- **Tooling:** Copy playtest report and soak work; report gaps (launch mode, settings source,
  near misses, chase tails) → **fixed**.

### 2026-11-27 — automated critic, round 1 — build c88a90c (polish round 1)
- **Hollow:** pressure was real (dodging bot died in wave 6), but the husk exchange was a damage race
  at the 0.45 s wind-up floor with a faint early decal → round 2 added the 0.55 s claw with an
  on-body pre-tell and the Riposte.
- **Risen:** 0–7 % life per wave through wave 6, "Ascendant-lite" → round 2 retuned Risen and tier
  delivery.
- **Ascendant:** big numbers, but pacing set by staggered spawns; wave 7 took 31.5 s (inflated by
  lag) → round 2: one 0.6 s surge.
- **Readability:** black void at walls and corners (> 25 % of the screen in 27 % of samples), red
  player numbers on red floor, light-looking hits, static banner countdown, elite plate clutter →
  all addressed in round 2 (see CHANGELOG.md).
