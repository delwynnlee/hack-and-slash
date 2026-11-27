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

_No human or physical-iPhone sessions recorded yet._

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
