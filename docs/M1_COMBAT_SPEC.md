# Milestone 1 — Combat Laboratory Spec (creative director brief)

Goal: fighting is enjoyable **without loot**. Hollow tier = careful fights against three husks. Ascendant tier = annihilate whole waves. Same enemies at all tiers (no level scaling of enemies).

## Feel targets (non-negotiable)
- Input → action start ≤ 1 frame when able; otherwise **input buffer 0.2 s**.
- Every enemy attack dealing ≥ 10 damage has a **ground telegraph**; min wind-up 0.45 s; heavy attacks ≥ 0.8 s.
- **Attack tokens**: at most 3 enemies may be in a melee attack/wind-up against the player at once; others circle/wait. Ranged casters: at most 2 simultaneous casts.
- Hit-stop (global): light 0 ms (crit 25 ms), heavy 45–80 ms, cap 120 ms. Camera shake restrained (slam 0.35, leap 0.5) and scaled by settings.
- White hit-flash 0.08 s on every hit. Light enemies flinch (`hit` 0.2 s) when hit but only lose their wind-up when poise breaks.
- Deaths: corpse is flung along hit direction (push), fades after 6 s; overkill ≥ 50 % of max life → burst (`impact` style `bone`/`blood`).
- Damage numbers: white normal, larger gold crits, red player damage; can be disabled.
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
**Potion — Ichor Flask:** 3 charges; heals 40 % max life (50 % instantly, rest over 1.2 s); 0.35 s `drink`, moveMult 0.6. Kills refill: husk 0.12, others 0.25, elite 1.0 of a charge.

**Power tiers (lab only, to feel the curve)**
| Tier | Lv | Weapon | Life | Armor | AtkSpd | Crit | CritMulti | Other |
|---|---|---|---|---|---|---|---|---|
| Hollow | 1 | 9–15 | 120 | 20 | +0 % | 5 % | 1.5 | — |
| Risen | 15 | 28–44 | 420 | 220 | +25 % | 12 % | 1.8 | CDR 15 %, area +15 %, rageOnHit 8 |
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

## Enemies (fixed stats — not scaled to player)
| Enemy | Role | Life | Armor | Speed | Poise | Key behaviour |
|---|---|---|---|---|---|---|
| **Husk** | swarmer | 34 | 5 | 2.4 ±15 % | 35 | Rises from ground. Surrounds (takes a ring slot). Claw lunge: wind-up 0.45 s (cone 1.4), 12 dmg, CD 1.6 s. Flinches under sweeps; only a poise break (e.g. sweep + sweep + slam) cancels its wind-up. |
| **Grave Knight** | guardian | 120 | 30 | 1.9 | 90 | Frontal guard (half-angle 70°, −80 %) when not attacking. Slow turn (2.2 rad/s) → flank him. Shield Bash wind-up 0.5 s (cone 1.8) 14 dmg + knock. Overhead Cleave wind-up 1.0 s heavy line 3×1.2, 26 dmg; 0.9 s recovery with guard down. Stagger drops guard 2 s. Shield riposte: for 0.8 s after a blow lands on the raised guard, a ready Bash starts at once against an attacker inside the bash cone (still telegraphed, still needs a melee token). |
| **Ash Cultist** | caster | 55 | 10 (fire res 50 %) | 2.8 | 25 | Keeps 6–9 u away, strafes, backs off < 4 u. Ember Bolt: 0.7 s cast, projectile 9 u/s, 12 fire, burn 2 s. Ash Ring every ~8 s: circle r 1.8 under player, 1.2 s, 18 fire. |
| **Gorehound** | charger | 80 | 20 | 3.6 | 40 | Circles at 5–7 u. Charge: wind-up 0.8 s line telegraph, 14 u/s up to 9 u, 18 dmg + knock 9. Hitting a wall/pillar stuns it 1.5 s. Bite 6 dmg in melee. |
| **Bone Caller** | summoner | 70 | 8 | 2.2 | 20 | Stays behind allies, flees when approached. Every 7 s channels 1.2 s (telegraph circles) raising 2 husks (max 6 summoned alive). Staggering it cancels the channel. |
| **Training Dummy** | dummy | ∞ | 0 | 0 | ∞ | Never dies; feeds a 5 s rolling DPS meter. |

**Elites** (wave 6+): +150 % life, +30 % damage, +20 % speed, tinted, name prefix, one modifier: *Ironclad* (+100 % armour, +100 % poise) or *Frenzied* (+35 % attack/move speed).

## Waves (combat laboratory)
1. 3 Husks · 2. 6 Husks · 3. 4 Husks + Ash Cultist · 4. Grave Knight + 3 Husks · 5. 2 Gorehounds + 2 Husks · 6. Bone Caller + 2 Grave Knights + Ash Cultist · 7. 8 Husks + 2 Cultists (elite Husk) · 8. 2 Gorehounds + 2 Cultists + elite Grave Knight · 9. 2 Bone Callers + 2 Knights + 6 Husks · 10. **The Ashen Vigil**: elite Grave Knight captain + 2 Gorehounds + 2 Cultists + Bone Caller + 4 Husks.
Intro countdown 3 s, intermission 4 s. After wave 10 → victory. Player death → defeat. Results show time, kills, damage dealt/taken, highest hit, potions, dodges.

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
