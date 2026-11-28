# Milestone 1 — Combat Laboratory Spec (creative director brief)

Goal: fighting is enjoyable **without loot**. Hollow tier = careful fights against three husks. Ascendant tier = annihilate whole waves. Same enemies at all tiers (no level scaling of enemies).

## Feel targets (non-negotiable)
- Input → action start ≤ 1 frame when able; otherwise **input buffer 0.2 s**.
- Every enemy attack dealing ≥ 10 damage has a **ground telegraph**; min wind-up 0.45 s; heavy attacks ≥ 0.8 s. Heavy (ground-telegraphed, ≥ 0.8 s) attacks are the skill test and hit hard; light ones are frequent and modest.
- **Attack tokens**: at most 3 enemies may be in a melee attack/wind-up against the player at once; others circle/wait. Ranged casters: at most 2 simultaneous casts. **Heavy lane:** at most 1 heavy attack (Overhead Cleave, Gorehound charge, Ash Ring) in wind-up or strike against the player at once, so heavy impacts from different attackers land ≥ 0.8 s apart.
- Hit-stop (global): light 0 ms (crit 25 ms; **killing blow of a Grave Cleave sweep 18 ms, at most once per 0.25 s**), heavy 45–80 ms, Riposte +30 ms, cap 120 ms. Camera shake restrained (slam 0.35, leap 0.5) and scaled by settings.
- White hit-flash 0.08 s on every hit. Light enemies flinch (`hit` 0.2 s) when hit but only lose their wind-up when poise breaks.
- Deaths: corpse is flung along hit direction (push), fades after 6 s; overkill ≥ 50 % of max life → burst (`impact` style `bone`/`blood`).
- Damage numbers: white normal, larger gold crits, bright red-orange player damage; every number has a dark outline; can be disabled.
- Dodge i-frames honoured exactly; no enemy hit can land during them.

## Revenant (melee, Rage)
Base (Hollow tier, Lv 1): maxLife 120, lifeRegen 1/s, armor 20, maxPoise 60, Rage max 100, weapon 9–15 (Rusted Greatsword), attackSpeed 1.0, critChance 0.05, critMulti 1.5, moveSpeed 5.0, dodgeCharges 2, dodgeRecharge 1.6 s/charge, rageOnHit 6.
- **Wrath (passive):** each 10 Rage = +2 % attack speed and +2 % damage (max +20 %/+20 %). Rage: +6 per hit landed (+2 per extra target, cap +12 per swing), +1 per 2 % max life lost; decays 8/s after 3 s without dealing/taking damage.

**Primary — Grave Cleave** (hold-to-attack chains automatically)
| Step | Anim | Dur | Hit at | Shape | Coef | Stagger | Knock |
|---|---|---|---|---|---|---|---|
| Rising Sweep | attack1 | 0.48 s | 0.45 | cone r 2.3, half-angle 75° | ×1.00 | 15 | 3 |
| Return Sweep | attack2 | 0.46 s | 0.42 | cone r 2.3, 75° | ×1.05 | 15 | 3 |
| Sundering Slam | attack3 | 0.72 s | 0.55 | circle r 2.0 centred 1.2 ahead | ×1.80 | 45 | 7, hit-stop 70 ms, shake 0.35 |
- Combo resets 0.6 s after an attack ends. Dodge-cancel after hit marker + 0.05. Buffer next attack from 50 % of the swing.
- moveMult 0.25 while swinging; auto-face current target.
- **Melee magnetism:** if target is 2.0–3.5 u away, the swing includes a lunge closing up to 1.5 u.

**Ability — Ruinous Leap** (aim: location, range 7, CD 7 s, no cost, +20 Rage if it hits)
0.70 s action, arc height 1.8, i-frames during flight, lands at 0.65: circle r 2.6, ×2.2, stagger 60, knock 8 outward, hit-stop 80 ms, shake 0.5. Tap = leap onto current target (stop 0.8 u short) or 5 u forward.

**Ability — Reaping Gale** (aim: none, channel, Rage spender, CD 0.5 s, min 15 Rage)
Hold: spin; every 0.25 s (÷ attack speed) hits circle r 2.4 for ×0.55, 35 % chance to Bleed (3 s, 20 % of hit per second). Drains 18 Rage/s, moveMult 0.75, superArmor while spinning. Tap: one 0.45 s spin for ×1.2.

**Ability — Earthsplitter** (aim: direction, range 8, CD 9 s, 35 Rage)
0.60 s slam; at 0.5 a fissure erupts along an 8 u line (half-width 0.9) in 4 segments over 0.3 s; ×2.6, stagger 80, `ignoreGuard`, sideways knock 5, hit-stop 60 ms, shake 0.55, applies Vulnerable (+20 % damage taken, 4 s). The guard-breaker.

**Dodge — Grave Step:** 0.36 s roll, 4.2 u along move direction (else facing), i-frames 0–75 %, 2 charges.

**Riposte (perfect dodge):** when an enemy hit — melee, projectile or area, never a DoT tick — that would deal ≥ 1 damage (after mitigation, no rolls) is negated because the Revenant is inside **Grave Step** i-frames (never Ruinous Leap's), then, once per dodge: **+12 Rage**, FxEvent `riposte` `ready` (`until` = time + 1.2), a gold `text` info "Riposte" on the player (instead of "Evaded"), and a **1.2 s window**: the next Grave Cleave step that lands a hit is a **guaranteed crit with +50 % stagger and +30 ms hit-stop** (World cap 120 ms) on every target of that step, then `riposte` `spent`; unused, `expired`. A new perfect dodge refreshes the window. Gold is the riposte colour. *Negated by the roll* includes a strike that resolves while the roll's i-frames run and whose shape contains the spot where the roll **began** (the roll carries the body out of a claw's reach within ~3 frames, so judging only the current position would make a melee riposte a 5-frame trick); bolts passing over that spot count too. Such a "ghost" evasion never counts as hitting the player: a bolt or a charging Gorehound that passed the start point still hits the real body once the i-frames end, and no "Evaded" text is shown for it. A window still armed when the Revenant dies closes as `expired`.
**Potion — Ichor Flask:** 3 charges; heals 40 % max life (50 % instantly, rest over 1.2 s); 0.35 s `drink`, moveMult 0.6. Kills refill: husk 0.12, others 0.25, elite 1.0 of a charge.

**Power tiers (lab only, to feel the curve)**
| Tier | Lv | Weapon | Life | Armor | AtkSpd | Crit | CritMulti | Other |
|---|---|---|---|---|---|---|---|---|
| Hollow | 1 | 9–15 | 120 | 20 | +0 % | 5 % | 1.5 | — |
| Risen | 15 | 20–32 | 160 | 30 | +20 % | 12 % | 1.8 | CDR 15 %, area +15 %, rageOnHit 8, lifeOnHit 5 |
| Ascendant | 40 | 80–125 | 1300 | 700 | +55 % | 25 % | 2.4 | CDR 35 %, area +40 %, lifeOnHit 6, move +12 % |

## Core formulas (authoritative)
- Attacker scaling per damage type: `amount × (1 + Σ increased pools) × Π(1 + more)`, pools = `damage` + `<type>Damage` + `meleeDamage` (tag melee) + `aoeDamage` (tag aoe) + `dotDamage` (tag dot) + `damageVsStaggered` (target staggered) + Wrath; status `enrage`/`weaken` multiply.
- Crit: chance = critChance + spec.critBonus (DoTs never crit); multiplier = critMulti.
- Armour (physical only): reduction = A / (A + 10 × rawPhysicalHit), capped 0.85 — big hits pierce armour.
- Resistance: multiplier = 1 − (min(res, 0.75) − pen), res ≥ −1.
- Frontal guard: −reduction (knight 80 %) when attacker is within the guard half-angle of the defender's facing, unless `ignoreGuard` or DoT; poise damage halved when guarded.
- Taken multipliers: `damageTaken` stat × Vulnerable (+20 %) × Fortify (−20 %).
- Poise: stagger × attacker staggerPower; at 0 → staggered 1.2 s (player 0.6 s), action interrupted unless superArmor; poise refills after 2.5 s without hits.
- Knockback: impulse / mass, decays (rate 10/s); halved if blocked; ignored by superArmor.
- **M2 pipeline additions** (docs/M2_SPEC.md §3.3, §3.6, §3.8; exactly as GAME_BALANCE.md §2 — the lab is unchanged:
  no lab entity has these stats or hooks, and `tests/lab-golden.test.ts` proves it):
  - added damage per type (`added*`) on attack hits only: `lerp(v/2, v, t) × skill coefficient` (t = the weapon roll's
    own fraction, no extra RNG draw); conversion after added damage and before the type pools (converted damage scales
    only as its new type and keeps the attack / melee / slam tags);
  - `damageVsElites` in the attacker pools when the target's rank is elite or boss; `guardPierce` at the guard step
    (guard reduction × (1 − guardPierce));
  - status chances roll after a landed attack hit (world.rng only when > 0), default magnitudes for Grave Cleave: Bleed
    3 s at 20 %/s of the hit, Burn 3 s at 15 %/s, Poison 3 s at 10 %/s per stack;
  - thorns on the defender side (physical, unscaled, `proc`, depth 1, melee hits that dealt damage only); the
    knockback impulse × `knockbackTaken`;
  - hit-hook order (Inc 3): outgoing conversion 100 → more 200 → crit 300 before attacker scaling; incoming reduce 100
    → defer 200 before the guard step; `lethal` before lethal damage is applied; `commit` after the events; a preview
    (`previewHitTotal`, Riposte) runs the hooks purely: nothing changes and no RNG is drawn.

## Enemies (fixed stats — not scaled to player)
| Enemy | Role | Life | Armor | Speed | Poise | Key behaviour |
|---|---|---|---|---|---|---|
| **Husk** | swarmer | 34 | 5 | 2.4 ±15 % | 35 | Rises from ground. Surrounds (takes a ring slot). Claw lunge: wind-up 0.55 s (cone 1.4; eye flare + claw raise from the wind-up's first frame), 12 dmg, CD 1.6 s. Flinches under sweeps; only a poise break (e.g. sweep + sweep + slam) cancels its wind-up. |
| **Grave Knight** | guardian | 120 | 30 | 1.9 | 90 | Frontal guard (half-angle 70°, −80 %) when not attacking. Slow turn (2.2 rad/s) → flank him. Shield Bash wind-up 0.5 s (cone 1.8) 14 dmg + knock. Overhead Cleave wind-up 1.0 s heavy line 3×1.2, 56 dmg; 0.9 s recovery with guard down. Stagger drops guard 2 s. Shield riposte: for 0.8 s after a blow lands on the raised guard, a ready Bash starts at once against an attacker inside the bash cone (still telegraphed, still needs a melee token). |
| **Ash Cultist** | caster | 55 | 10 (fire res 50 %) | 2.8 | 25 | Keeps 6–9 u away, strafes, backs off < 4 u. Ember Bolt: 0.7 s cast, projectile 9 u/s, 12 fire, burn 2 s. Ash Ring every ~8 s: circle r 1.8 under player, 1.2 s, 18 fire. **Last stand** (see below): keeps 3.5–5 u, casts only within 5 u, never backs off. **Stuck:** no line of fire and no cast for 2 s → Ash Ring if ready (needs no line of fire), else walk to a reachable firing spot (rings 7.5 / 6 / 4.5 / 3.2 u, straight-line-reachable first) or skirt the obstacle. |
| **Gorehound** | charger | 80 | 20 | 3.6 | 40 | Circles at 5–7 u. Charge: wind-up 0.8 s line telegraph, 14 u/s up to 9 u, 18 dmg + knock 9. Hitting a wall/pillar stuns it 1.5 s. Bite 6 dmg in melee. |
| **Bone Caller** | summoner | 70 | 8 | 2.2 | 20 | Stays behind allies, flees when approached. Every 7 s channels 1.2 s (telegraph circles) raising 2 husks (max 6 summoned alive). Staggering it cancels the channel. **Last stand:** no fleeing, walks in to 4.5 u and keeps raising. |
| **Training Dummy** | dummy | ∞ | 0 | 0 | ∞ | Never dies; feeds a 5 s rolling DPS meter. |

**Elites** (wave 6+): +150 % life, +60 % damage, +20 % speed, tinted, name prefix, one modifier: *Ironclad* (+100 % armour, +100 % poise) or *Frenzied* (+35 % attack/move speed).

**Last stand:** when at most 2 enemies are left in the fight (arrivals still due count) and every one is a caster or summoner, they stop backing off / fleeing and press the attack (above), so no wave ends in a long chase.

## Waves (combat laboratory)
1. 3 Husks · 2. 6 Husks · 3. 4 Husks + Ash Cultist · 4. Grave Knight + 3 Husks · 5. 2 Gorehounds + 2 Husks · 6. Bone Caller + 2 Grave Knights + Ash Cultist · 7. 8 Husks + 2 Cultists (elite Husk) · 8. 2 Gorehounds + 2 Cultists + elite Grave Knight · 9. 2 Bone Callers + 2 Knights + 6 Husks · 10. **The Last Watch** (named "The Ashen Vigil" until M2 W0): elite Grave Knight captain ("Watch Captain") + 2 Gorehounds + 2 Cultists + Bone Caller + 4 Husks.
Intro countdown 3 s, intermission 4 s. After wave 10 → victory. Player death → defeat. Results show time, kills, damage dealt/taken, highest hit, potions, dodges.

**Tier delivery** (lab presentation of the power curve; enemy stats are never scaled):
| Tier | Arrivals after the banner | Husk rise | Roster |
|---|---|---|---|
| Hollow | 0.3 s, then evenly over 2.0 s (last at 2.3 s); gates / rise points in rotation | 0.9 s | as listed |
| Risen | 0.3 s, then over 0.9 s (whole wave in ≤ 1.2 s) | 0.9 s | as listed |
| Ascendant | one surge: 0.2 s, then over 0.4 s (≤ 0.6 s), from the 2 arrival points nearest the player (≥ 5 u) | 0.45 s (invulnerable 0.3 s) | plain husks × 2 (elites and others unchanged) |

## Revision log
Numbers here are authoritative; GAME_BALANCE.md §10 holds the harness evidence (`npm run sim` → docs/SIM_REPORT.md).

| Date | Change (before → after) | Why / evidence |
|---|---|---|
| 2026-11-27 | **Husk poise 15 → 35** | Spec intent "light enemies flinch but only lose their wind-up when poise breaks": at 15, every sweep (stagger 15) cancelled the wind-up, so a husk under attack never struck back (Hollow waves 1–2: 0 % life lost, naive and skilled bots). Reverting only this change drops the skilled bot's wave-4 damage from 27 % to 8 %. |
| 2026-11-27 | **Husk claw damage 7 → 12** | "Every husk is a duel": 8.6 % of Hollow life per claw after armour. Without it: wave-4 skilled damage 17 %. |
| 2026-11-27 | **Husk claw wind-up 0.55 → 0.45 s** | At (not below) the 0.45 s fairness floor. Without it: 20 %; claw 13–14 at 0.55 s only reaches 22 %. |
| 2026-11-27 | **Grave Knight Shield Bash damage 10 → 14** | Makes standing in front of the knight costly. Without it: 23 %. |
| 2026-11-27 | **Grave Knight shield riposte (new, 0.8 s)** | Hitting the raised shield is answered by a telegraphed Bash; flanking or Earthsplitter avoid it ("Flank him, or break it"). Without it: 25 %. |
| 2026-11-27 | Result (32 seeds per tier × bot) | Hollow: naive dies in waves 4–8 in 28/32 runs and always clears waves 1–2; skilled clears wave 10 in 32/32 and loses 26 % of its life in wave 4. Risen: both bots 32/32. Ascendant: 0 deaths, wave 7 ≤ 9.4 s. TTK 54/54 within ±10 % of GAME_BALANCE.md §5 (recomputed with roll distributions). |
| 2026-11-27 | Non-numeric: auto-targeting never picks the training dummy while another hostile is within range + 2, acquires nothing between waves unless the player attacks, and forgets a target the moment it dies; damage numbers display whole numbers; an Earthsplitter interrupted before its eruption refunds its 35 Rage (cooldown still runs). | Creative-director notes 5 and 7; integration report. |
| 2026-11-27 | Non-numeric (integration): the training dummy is auto-targeted only within melee reach (3.5 u, the magnetism range), so a tapped Leap between waves goes 5 u forward instead of flying at the dummy (tap-selecting it still works from anywhere); a run is recorded the moment it ends; gamepad buttons held through a menu do not act until released. | QA findings (targeting, records, gamepad). |
| 2026-11-27 | **Polish round 2 — Riposte (new, D2)** | Perfect dodge as specified above (+12 Rage, 1.2 s window, guaranteed crit / +50 % stagger / +30 ms hit-stop on the next landed cleave step; FxEvent `riposte` ready / spent / expired; gold "Riposte" text). "Negated by Grave Step i-frames" includes a strike whose shape holds the roll's start point while the i-frames run (otherwise a melee riposte needs a ~5-frame window). Unit tests: tests/combat-riposte.test.ts. Skill ceiling (duelist probe, Hollow): wave-4 damage 2 % vs 23 % for the skilled bot |
| 2026-11-27 | **Husk claw wind-up 0.45 → 0.55 s** (damage 12) | D3 readability (with an on-body pre-tell and a decal that reads from its first frame). Ablation (64 seeds): at 0.45 s the skilled bot loses 27 % in wave 4 (vs 22 %) and the reactive bot's waves 1–4 damage is 56 % of naive's (vs 52 %); win rates unchanged |
| 2026-11-27 | **Grave Knight Overhead Cleave 26 → 56** (heavy, 1.0 s telegraph unchanged) | The heavy attacks are where a human-like player (reactive bot: 0.25 s latency, 15 % missed reactions, 11 u sight) differs from a perfect one. Without it (64 seeds): Hollow reactive clears wave 10 in 62/64 (target 25–75 %); Risen reactive 10 % (9.6) per wave in waves 4–8 |
| 2026-11-27 | **Elites +30 % → +60 % damage** | Without it: Hollow reactive 55/64 (86 %). At +45 %: reactive 44/64 but skilled 57/64 (89 %, target ≥ 90 %). The elite Vigil Captain's cleave is now 73 % of a Hollow life bar (GAME_BALANCE.md §9 #8) |
| 2026-11-27 | **Risen row: weapon 28–44 → 20–32, attack speed +25 → +20 %, life 420 → 160, armour 220 → 30, lifeOnHit 0 → 5** (crit, crit multi, CDR, area, rageOnHit unchanged) | Critic: Risen lost 0–4 % per wave. Target: reactive 10–25 % per wave in waves 4–8 with naive deaths ≤ 25 %. Each reverted alone (64 seeds): life → reactive 4 %; armour → 8 %; weapon / attack speed → 8 %; lifeOnHit → naive dies in 42/64. GAME_BALANCE.md §5 Risen column recomputed with the independent model (tests/balance/model.ts) |
| 2026-11-27 | **Tier delivery (new, D4)**: Hollow unchanged; Risen whole wave within 1.2 s; Ascendant one surge within 0.6 s from the 2 arrival points nearest the player, husk rise 0.45 s (invulnerable 0.3 s), plain husks × 2 | Enemy stats unscaled. Ascendant without it: engagement median worst of waves 1–7 6.9 s (skilled) / 7.4 s (reactive), target ≤ 6 s; with it 4.4 s / 4.4 s. Tests: tests/director-delivery.test.ts |
| 2026-11-27 | **Last stand + stuck fallback (new, D5)** | ≤ 2 enemies left, all casters / summoners: cultists keep 3.5–5 u and cast only within 5 u without backing off; the Bone Caller walks in to 4.5 u and stops fleeing. A cultist without a line of fire that has not cast for 2 s rings (if ready) or walks to a reachable firing spot (7.5 / 6 / 4.5 / 3.2 u rings) / skirts the obstacle. Tests: tests/ai-laststand.test.ts |
| 2026-11-27 | **Kill hit-stop 18 ms (new, D7)** on a Grave Cleave sweep's killing blow, at most once per 0.25 s; **player slides around round props** (≥ 80 % speed kept) | Tests: tests/revenant-killstop.test.ts, tests/physics-slide.test.ts |
| 2026-11-27 | Result, polish round 2 (32 seeds per tier × bot, docs/SIM_REPORT.md) | Hollow: naive defeated in waves 4–8 in 32/32, waves 1–2 always cleared; reactive clears wave 10 in 15/32 (47 %; 36/64 = 56 % over 64 seeds) with waves 1–4 damage at 49 % of naive's; skilled 29/32 (91 %), wave-4 damage 23 %. Risen: reactive 12 % per wave in waves 4–8, naive 0/32 defeated, skilled 32/32. Ascendant: 0 deaths, engagement median ≤ 4.4 s in waves 1–7 and 6.9 s in wave 10, ≤ 1 % damage per wave. TTK 54/54 within ±10 % of GAME_BALANCE.md §5 |
| 2026-11-27 | **Camera (D1): MAP_OVERHANG 2.6 → 0.6 u** (now measured at the screen-edge midpoints), new 2.5 u centre pull; near walls the bounds clamp wins and the feet may use x 0.22–0.78 W, y 0.30–0.70 H, but the Revenant's body (±0.7 u × 2.2 u) never overlaps a touch control or the 60 pt HUD band; beyond the walls a baked outer zone (ruins, rubble, falloff to #37323e) | Critic: up to 60 % of the screen off-map black near walls. Headless survey (≈ 2 050 samples per side, walls / corners / fights): dead-black mean 25.0 % → 3.8 %, samples > 20 % dead-black 65 % → 0 %, geometric off-map mean 28.8 % → 24.4 %. Smoke: north corner 46 % off-map, 2 % dead-black. Tests: tests/render-camera-framing.test.ts, tests/render-map-outer.test.ts |
| 2026-11-27 | Non-numeric (round 2 presentation): husk claw pre-tell (raised claw + eye flare from the wind-up's first frame); normal telegraphs fill from 40 % with a midpoint pulse and a rim drawn above bodies; connecting swings get a hot core ribbon; Slam / Leap landing leave a cooling crack web + dust / shock ring; additive flashes within 1.5 u of the player are capped; brighter player rim; every damage number outlined, player damage 0xff6a3a; elite nameplates only when targeted or for 1.5 s after spawning; live banner countdown; off-screen arrows when ≤ 3 enemies remain; the wave counter keeps the count at victory / defeat (the banner says the words); a banner the Revenant's head reaches into fades to 0.4 | D3 / D6 / D7 / D8; tests listed in TEST_PLAN.md §2.1; smoke screenshots mobile-16 … 22 |
| 2026-11-27 | Tried and not shipped (round 2) | Gorehound charge 18 → 24–40, Ash Ring 18 → 24–34, knight bash 14 → 12, bolt speed 9 → 13–16, cleave wind-up 0.85–0.9 s, ring delay 1.0 s: no measurable benefit (GAME_BALANCE.md §10) |
| 2026-11-27 | **Fix round — Riposte ghost no longer consumes the hit** (non-numeric rule fix) | QA: the ghost check marked the player as already hit (bolt `hitIds`, charge `met`), so rolling straight along a bolt's path or down a charge lane was full immunity plus a free Riposte (bolt: HEAD took 12, working tree 0; charge: HEAD 16.2, working tree 0). Now tracked apart; ghost evasions show no "Evaded" text and the criterion-5 test counts only real-body evasions. Tests: tests/combat-riposte.test.ts ("the ghost never grants immunity"), tests/sim-acceptance.test.ts criterion 5 |
| 2026-11-27 | **Fix round — heavy lane (new): at most 1 heavy attack in wind-up / strike against the player** (Overhead Cleave, Gorehound charge, Ash Ring; held with the melee / cast token until the strike resolves) | Critic: two Grave Knight cleaves resolved 0.6 s apart (2 × 54 = 90 % of a Hollow life bar), and both his skilled and naive touch bots died in wave 6 that way. 64 seeds, Hollow, with routing: reactive clears wave 10 in 42/64 with the lane vs 33/64 without; skilled 59/64 vs 58/64; naive wave-6 deaths 26 vs 32. Risen reactive per-wave damage W4–W8 3/4/7/11/27 % (mean 10 %). Tests: tests/sim-acceptance.test.ts "heavy lane" (Hollow 6 / 10, Risen 8, Ascendant 10, plus a bot-driven wave 6) |
| 2026-11-27 | **Fix round — enemies route around long walls** (BFS tile path when a wall blocks the straight line; non-numeric) | A 32-seed sim lab (Ascendant reactive, seed 20) timed out: a summoned husk slid against the SE inner wall forever (wall-feeler steering sees 3 u). With routing: 0 timeouts in 576 labs; Hollow waves 1–5 unchanged |
| 2026-11-27 | **Fix round — Ascendant surge spawn spots** (deterministic ring of free spots when every arrival point is crowded; non-numeric) | QA: 91 co-located pairs in 2 496 surge spawns (rising husks popped apart on the next step). Now 0. Tests: tests/director-delivery.test.ts |
| 2026-11-27 | Tried and not shipped (fix round): **Gorehound last stand** (a lone hound / last 2 kiters close in to bite instead of circling) | Critic: Ascendant chase tails with a last Gorehound. In the sim it did not shorten Ascendant engagement (W5 median 3.6 → 3.8 s skilled) and made Hollow wave 8 harder (skilled 71 → 80 %, wins 59 → 57/64, below the ≥ 90 % target). Reverted; needs device evidence first (the critic's tails were partly CDP input latency) |
| 2026-11-27 | **Sim harness default 32 → 64 seeds** | At 32 seeds one seed moves a win rate by 3 pp (skilled 28/32 = 88 % vs 59/64 = 92 % for the same code). Result, fix round (64 seeds, docs/SIM_REPORT.md): Hollow naive defeated in waves 4–8 64/64; reactive 42/64 (66 %), waves 1–4 at 52 % of naive's damage; skilled 59/64 (92 %), wave-4 damage 22 %. Risen reactive 10 % per wave in W4–W8, naive 0/64 defeated, skilled 64/64. Ascendant 0 deaths, engagement median ≤ 4.5 s in W1–7, ≤ 6.7 s in W10, wave 7 ≤ 8.7 s from the banner. TTK 54/54 within ±10 % |
| 2026-11-28 | **M2 W0 — wave 10 renamed** "The Ashen Vigil" / "Vigil Captain" → **"The Last Watch" / "Watch Captain"** (victory text "The Last Watch is broken.") | The M2 Ossuary boss owns the name (docs/M2_SPEC.md §3.10, §6.12). No numeric change; the captain's name is part of the world hash, so `tests/lab-golden.test.ts` was captured after the rename |
| 2026-11-28 | **M2 W0 — enemy XP** husk 4 → 3, Ash Cultist 9 → 6, Bone Caller 12 → 7, Gorehound 11 → 7, Grave Knight 14 → 10; elite XP × 3 → × 4 | GAME_BALANCE.md §7 values (docs/M2_SPEC.md §5.2). The lab never reads XP; the nine 60 s golden runs (waves 1–8) hash identically on the pre-M2 build |
| 2026-11-28 | **M2 pipeline additions** (added damage, conversion, damageVsElites, guardPierce, status chances with default magnitudes, thorns, knockbackTaken, the hit-hook order, the lethal hook and preview purity; see Core formulas) | Lab unchanged: no lab entity has these stats or hooks; `lab-golden` proves it. The 24 stat ids exist from M2 W0; their consumers land in M2 Increment 2 |
