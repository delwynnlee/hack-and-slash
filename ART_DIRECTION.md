# Hollow Covenant — Art Direction

The style guide for every asset: hand-made, AI-generated or procedural. The current runtime art is procedural and painted at start-up (`src/render/art/*`, palette in `src/render/art/palette.ts`). Replacement assets must match the conventions below so they drop in without code changes.

---

## 1. Identity and readability

**Look.**
- Painted grit: weathered stone, soot, bone, rust and steel.
- Restrained crimson and gold accents; ember light in deep darkness.
- Heavy, sober, monumental. Never cartoon-bright, never neon.

**Readability hierarchy.** This is the order in which a player must parse a frame. Art must never invert it.

1. **Telegraphs**: ground decals filling 0 → 1, normal `#FF5A1F`, heavy `#D4142A`.
2. **The player**: brightest rim light, crimson cloak accent, ember eyes.
3. **Enemies**: clear silhouettes, lower saturation than the player. Elites get a tint and scale.
4. **Interactables and loot**: beams, glints, brazier light.
5. **Environment**: low contrast, darkest values. Detail lives in mid-tones, never in highlights.

**Rules.**
- Silhouette before texture. An asset must read as a solid black fill at 48 pt.
- No enemy uses the player's crimson-and-gold combination.
- Particles never cover telegraph decals. VFX layers sit above characters but below telegraph outlines for enemy attacks ≥ 10 damage.

## 2. Camera and projection

| Property | Value |
|---|---|
| Projection | 2:1 dimetric ("isometric"). `sx = (x − y)·32`, `sy = (x + y)·16 − z·32` (logical points, zoom 1) |
| Camera elevation | **30°** (sin 30° = 0.5 vertical foreshortening → 2:1 tiles); ground lines slope 26.57° on screen |
| Azimuth | Fixed 45°; the camera never rotates |
| World unit | 1 tile ≈ 1 m. Floor diamond 64 × 32 pt. Vertical: 32 pt per unit of height |
| Texture density | `PAINT_SCALE = 2` → **64 px per world unit** horizontally; tile textures 128 × 64 px |
| Zoom | 0.45–2.4. Default framing 17.5 tiles across the long axis (landscape) |
| On-screen character scale | `CHAR_SCALE 1.12` on top of rig scale |
| 3D bakes (if used) | Orthographic camera, azimuth 45°, elevation 30°, ortho size chosen so 1 m = 64 px across the diamond |

## 3. Lighting

| Light | Direction | Colour | Use |
|---|---|---|---|
| **Key: warm torch** | From screen **upper-left**, about 45° above ground | `#FFB070` to `#FFD08A` | Painted form shading on every asset |
| **Rim: cool moon** | From screen **right/back**, grazing | `#AAC0DC` at 60–90 % (`PAL.rimCool`) | 1–2 px edge highlight on the right-facing silhouette |
| Ambient | Global | `#1A1620` (map ambient) | Darkness pass multiplies the scene |
| Runtime lights | Point, additive into the light map | Ember `#FF7A2A`, hot `#FFC070`, necro `#9FE0C8`, spectral `#A8C8FF` | Torches, braziers, spells, impacts |

**Rules.**
- Bake only form shading (key and rim). Never bake cast shadows; the runtime draws blob shadows.
- Ambient occlusion is allowed in creases and contact areas at ≤ 35 % darkening.
- Metals get specular on upper-left edges only. Cloth, flesh and stone stay matte.
- Emissive parts (eyes, runes, embers) are separate additive glow sprites (`GlowDef`), not baked brights.

## 4. Palettes

### 4.1 Global (`PAL`, `src/render/art/palette.ts`)

| Family | Base / Hi / Lo |
|---|---|
| Soot | `#1C1A1B` / `#3A3532` / `#0D0C0D` |
| Rag | `#3B3129` / `#5E4E3F` / `#1D1814` |
| Leather | `#4A3426` / `#6E5038` / `#24190F` |
| Crimson | `#7A1A1C` / `#B23A30` / `#3A0B0D` |
| Iron | `#4B4D52` / `#8B9098` / `#1F2024` |
| Steel | `#6E7680` / `#C4CCD6` / `#2B3038` |
| Rust | `#6B3A22` / `#A2603A` / `#2E170C` |
| Gold | `#A9802F` / `#F0CF78` / `#4F3812` |
| Bone | `#CFC4A8` / `#F0E8D4` / `#6E644C` |
| Pallid flesh | `#6A6C58` / `#999880` / `#2E3026` |
| Gore | `#5A1413` / `#93281F` / `#2A0707` |
| Ember (light) | `#FF7A2A`, hi `#FFD08A`, core `#FFF2C8` |
| Outline | `rgba(6,5,6,0.92)` |

### 4.2 Gameplay colours (fixed, never reused decoratively)

| Use | Colour |
|---|---|
| Telegraph | normal `#FF5A1F`, heavy `#D4142A` |
| Heal | `#F2C46A` |
| Blood | `#8A0F0F` |
| Frost | `#9FC4FF` |
| Poison | `#9CCC5A` |
| Shock | `#BCD4FF` |
| Necro | `#9FE0C8` |
| Spectral | `#A8C8FF` |
| Crit text | gold `#F0C060` |

### 4.3 Rarity colours and shapes

Each rarity also has a frame shape, so rarity never depends on colour alone.

| Rarity | Colour | Frame shape |
|---|---|---|
| Common | bone grey `#C8C2B4` | plain |
| Magic | grave blue `#6F8FD8` | single notch |
| Rare | tarnished gold `#E3C35A` | double notch |
| Legendary | ember `#E07A2A` | flame crest |
| Set | verdigris `#4FAE6A` | chain link |
| Mythic | pale void `#E8E0FF` with crimson rim `#C2304A` | broken halo |

### 4.4 Regions (dominant 60 % / secondary 30 % / accent 10 %)

| Region | Dominant | Secondary | Accent | Fog / ambient |
|---|---|---|---|---|
| Ashen Marches | soot `#1C1A1B`, ash `#5C5450` | rust `#6B3A22` | ember `#FF7A2A` | `#2A2224` |
| Weeping Cathedral | stone `#4B4D52` | tear white `#E8E2D0` | glass crimson `#B23A30`, candle `#F0CF78` | `#1E2028` |
| Drowned Kingdom | deep teal `#1E3A3E` | brine `#3F6B5A` | pearl `#D8E4DC`, bronze `#7A4E2A` | `#12242A` |
| Iron Sepulchre | iron black `#25232A` | soot `#0D0C0D` | furnace `#FF6A20`, verdigris `#4FAE6A` | `#1A1414` |
| Forest of Broken Saints | moss `#1C2A20` | bark `#3D2A26` | moth-light `#E8E0A8`, sap `#C8862A` | `#141E18` |
| Throne Beneath | void `#0C0B0F` | bone `#CFC4A8` | seal-gold `#A9802F`, death-light `#9FE0C8` | `#0E0C14` |

## 5. Characters

| Rig | Height (u) | Shadow r | Proportion notes |
|---|---|---|---|
| Revenant | 1.9 | 0.42 | Heroic ~7 heads; shoulders 0.55 u; cloak to mid-calf; oversized weapon (greatsword ≈ 1.25 u) |
| Husk | 1.55 | 0.36 | Hunched, long arms, emaciated; head forward of shoulders |
| Grave Knight | 2.1 | 0.50 | Broad plate silhouette, kite shield reads from every facing |
| Ash Cultist | 1.85 | 0.38 | Tall robe cone, hands glow when casting |
| Bone Caller | ~1.8 | ~0.38 | Robed, staff with skull light (necro glow) |
| Gorehound | ~1.1 at shoulder | ~0.5 | Low, long, heavy jaw; profile head for side views |
| Bosses | 3–6 | per design | Must still fit within 40 % of screen height at default zoom |

**Silhouette rules.**
- Every enemy archetype has one unique shape feature: hunch, shield, robe cone, antlers, bell and so on.
- Weapons extend the silhouette by ≥ 30 % of body height.
- Elites use `vis.tint` and scale (+10–15 %), never a new silhouette.

## 6. Materials

| Material | Value range | Texture | Edges |
|---|---|---|---|
| Stone | dark–mid | Coarse grain, chips, soot gradients toward the base | Worn, rounded |
| Iron / steel | mid with bright edges | Scratches along the form; rust blooms in recesses | Sharp upper-left specular, cool rim |
| Rust | warm mid | Flaky noise, never uniform | Ragged |
| Bone | light | Porous noise, yellowed recesses | Soft |
| Cloth / rag | dark | Fold lines following gravity, frayed hems | Torn |
| Leather | dark warm | Stitch lines, cracks at joints | Soft |
| Gold | warm mid–high | Tarnish in recesses | Warm rim (`rimWarm`) |
| Flesh (undead) | desaturated mid | Mottled, veined; never pink | Matte |

## 7. Runtime cut-out rigs (current pipeline)

**How rigs work.**
- Characters are 3D skeletons (`src/render/rig/skeleton.ts`, 34 joints) projected each frame.
- Painted part textures hang on bones, so facing is continuous: any angle, not 8 directions.
- Parts have front (`.f`) and back (`.b`) views chosen by facing.
- `squash` (0–1) narrows a part when seen side-on.

**Humanoid part list.** This is the layering contract for visible equipment.

| Part id | Joints (a → b) | Texture key (Revenant) | Equipment slot driving it |
|---|---|---|---|
| cloak | neck → cloakEnd | `rev.cloak.<chest>` (views) | chest |
| thighR / thighL | hip → knee | `rev.thigh.<chest>` | chest (boots/legs, see note) |
| shinR / shinL | knee → foot | `rev.shin.<chest>` | chest (boots, see note) |
| hips | waist → skirtEnd | `rev.hips.<chest>` (views) | chest |
| torso | neck → waist | `rev.torso.<chest>` (views) | chest |
| head | billboard at head | `rev.head.<helm>` (views) | helm |
| uarmR / uarmL | shoulder → elbow | `rev.uarm.<chest>` | chest |
| farmR / farmL | elbow → hand | `rev.farm.<chest>` | chest (gloves, see note) |
| weapon | grip → tip | `rev.weapon.<weapon>` | weapon |
| shield (plate) | billboard at `off`, normal toward `offTip` | `<rig>.shield` | offhand |

**Texture conventions.**
- **Bone parts** are painted vertically. The anchor joint is at the top; the anchor is `(0.5, padTop / h)`. The end joint sits `len × 32 pt` below it.
- Width is in points at `PAINT_SCALE 2`. Padding above and below the joints covers overlap such as pauldrons and boots.
- **Billboards** (heads, shields) have their anchor at the joint, given as a normalised pivot.
- Every part needs a white silhouette twin. The atlas generates it, and it is used for hit flashes and afterimages.
- Variant ids follow `REV_CHESTS / REV_HELMS / REV_WEAPONS`: currently `rags|risen|ascendant`, `hood|risen|ascendant`, `rusted|risen|ascendant`. New items add variant ids, one per base family visual (ITEM_DESIGN.md `visual.equip`).

**Note.** `EquipmentVisuals` currently has weapon, offhand, helm, chest and aura slots. Separate gloves, boots and legs layers would need contract fields (proposed for M3). Until then, chest variants carry arm and leg art.

## 8. Pre-rendered sprites (AI or hand-made alternative)

Use this pipeline when an asset cannot be a cut-out rig: large bosses, effects-heavy creatures, cinematic props.

| Property | Humanoid | Large (≤ 3 u) | Quadruped | Boss (≤ 6 u) |
|---|---|---|---|---|
| Frame canvas | 256 × 256 px | 384 × 384 | 320 × 256 | 768 × 768 |
| Feet anchor (px) | (128, 208) | (192, 320) | (160, 208) | (384, 660) |
| Normalised pivot | (0.5, 0.8125) | (0.5, 0.833) | (0.5, 0.8125) | (0.5, 0.859) |
| Min transparent padding | 8 px on all sides at the widest pose | 12 | 8 | 16 |

**Directions.** There are 8 directions in screen space, ordered **S, SW, W, NW, N, NE, E, SE** (S = toward the camera). E/SE/NE may be mirrored from W/SW/NW only for symmetric designs; the Revenant's weapon hand forbids mirroring.

**Frame counts.**
- One-shots are authored at a nominal 20 fps and stretched by the renderer to `vis.animDur` (the action duration divided by speed).
- **Hit/contact frames must sit at the sim marker time**: contact frame = round(hitAt × frames).

| Anim | Frames | Loop | Contact frame (0-based) | Notes |
|---|---|---|---|---|
| idle | 12 | yes | — | Breathing, cloak sway |
| run | 10 | yes | — | Feet planted on frames 0 and 5 (stride 1.4 u) |
| attack1 | 10 | no | 4 (hitAt 0.45) | Anticipation 0–3, snap 4, follow-through 5–9 |
| attack2 | 10 | no | 4 (0.42) | Mirror sweep |
| attack3 | 14 | no | 8 (0.55) | Overhead slam; frames 9–13 recovery |
| slam | 12 | no | 6 (0.50) | Earthsplitter |
| leap | 14 | no | 9 (0.65) | Arc carried by the sim's z; sprite shows the tuck pose |
| spin | 8 | yes | every 2 | Reaping Gale; superArmor glow |
| cast | 12 | no | 7 | Hands glow (separate glow sprite) |
| shout | 10 | no | 4 | |
| dodge | 8 | no | — | Roll; frames 0–5 i-frame visual (ghost trail) |
| hit | 4 | no | — | 0.2 s flinch |
| stagger | 10 | no | — | 1.2 s enemy / 0.6 s player |
| death | 16 | no | — | Ends on the ground pose; the corpse persists 6 s |
| windup | 8 | hold last | — | Holds until the attack; tremble is runtime |
| charge | 8 | yes | — | Gorehound charge |
| block | 4 | hold | — | Guard raised |
| summon | 14 | no | 9 | Bone Caller channel (1.2 s) |
| rise | 16 | no | — | Emerges from the ground; sink handled by the sim |
| recover | 8 | no | — | Post-heavy recovery (guard down) |
| drink | 8 | no | 5 | 0.35 s flask |

**Unsupported anims.** Any `AnimName` a rig does not author falls back to `idle`. It must still be listed in the asset's manifest entry as "fallback".

## 9. Equipment icons

| Rule | Value |
|---|---|
| Source | **128 × 128 px PNG**, RGBA, sRGB, straight alpha. **M2: the UI displays icons at 40 pt** (the art box: 120 px at DPR 3), everywhere (bag cells, doll strip, tooltip, toasts), so the 128 px source is never upscaled; bag cells are 42 pt at a 44 pt pitch (art box + frame). The earlier 64 pt (2×) size is dropped (docs/M2_SPEC.md §11.1) |
| Framing | The object fills 80–88 % of the canvas diagonal. Optical centre at (64, 66) |
| Orientation | Weapons on the 45° diagonal, grip lower-left → tip upper-right. Armour in three-quarter front view facing left. Rings and amulets centred at 70 % size, slightly tilted |
| Lighting | Key from upper-left (warm), rim from right (cool). Same as world assets |
| Background | Fully transparent. No baked rarity frame, glow, beam, text, drop shadow or vignette (the UI adds the rarity frame). **Rarity frames stay CSS** (shape + colour, §4.3); named items in M2 = base icon + a CSS crest |
| Outline | Optional 1 px `rgba(6,5,6,0.9)` outer line, consistent within a family |
| Consistency | One scale class per slot (two-handers largest, rings smallest), so icons compare at a glance |
| Variants | Base tier I/II/III share a silhouette and escalate material: rust → steel → gilded/engraved |
| M2 set | The 46 generated tier-I base icons (ASSET_MANIFEST `icons.items.base`, OpenRouter, logged) ship from `public/icons/items/base/` behind the `manifestIcons` flag (owner Q1 = yes); procedural Canvas2D icons remain the per-key fallback and the single-file build's only icons (`dist-single` does copy `public/`, but `Features.enabled('manifestIcons')` is false when `__SINGLE_FILE__` is true, so the shared single HTML never loads side files). Known issues: #14 Hunting Bow faint, #11 / #17 silhouettes close, #24 flame recoloured; no tier II/III |

## 10. Environment tiles and props

| Asset | Spec |
|---|---|
| Floor tile | Diamond 128 × 64 px (64 × 32 pt). Seamless along all four edges. Variants ≥ 4 per region. No baked lighting beyond ±8 % value noise |
| Floor decals | ash, blood, crack, moss, pebbles. Alpha-blended, ≤ 256 × 128 px, edges fade over ≥ 12 px |
| Walls | Full height 1.6 u (102 px), short 0.42 u (27 px), plus top cap. Anchor at the footprint's bottom vertex. Cliff and AO strips per side |
| Props | Anchor at the footprint centre on the ground plane. Collision radius in the manifest (`PropDef.radius`). Flame/glow points as separate coordinates (e.g. brazier flame at (0, −27) pt) |
| Atlases | Sprite pages 2048², a floor atlas and one FX page (ParticleContainer requirement). Keep each region's set within one 2048² page |

## 11. VFX

- Particles are small and additive: embers, sparks, dust, smoke and ash flakes from the FX atlas.
- Effects budgets per settings level (`EFFECTS_BUDGETS`): low 260, medium 560, high 1000 particles.
- Swing trails are ribbons in the weapon's colour.
- **`reducedFlashes`**: no full-screen flashes; hit flash stays on the target only, ≤ 0.08 s.
- Damage numbers: white for normal, larger gold for crits, red for damage to the player.
- **Ground hazards (M2: the Vigil's ember lanes, the Ossuary's ash pits):** drawn in the **gameplay danger palette**
  (§4.2) with hatched edges and ember motes, **never in the warm brazier / enemy-tell hue** (STATUS issue 9: warm tells
  already share a hue with the braziers). Ash pits are always visible (their telegraph is permanent); ember lanes get a
  1.2 s ground telegraph before they burn. `reducedFlashes` removes their pulses (docs/M2_SPEC.md §6.12, §6.13).

## 12. Prompt templates (image models)

Never reference existing games, studios, artists or franchises in prompts. Log every generation in `ASSET_MANIFEST.json` (`generationLog`) with model, prompt, seed, size, cost and date before use.

**Equipment icon**
```
Single {item noun}, {material + wear: e.g. "rusted iron with cracked leather grip"}, dark fantasy relic,
painterly texture, muted palette of soot, bone, rust and steel with a {accent} accent,
warm torchlight from the upper left, thin cool moonlight rim on the right edge,
object on a 45-degree diagonal, centred, filling most of the frame,
plain flat #FF00FF background, no text, no border, no glow, no shadow, 1:1, 1024x1024
```
Downscale to 128 × 128 after chroma-key removal. Magenta keying is used because most models cannot output alpha.

**Pipeline in use (2026-11-28 style exploration, `art/exploration/2026-11-28/contact.png`).** Model:
`microsoft/mai-image-2.7-flash` (about $0.0105 per 1024 px image). It won a 7-image comparison on
the brief (painterly brushwork, palette and lighting), and it returns images inline. Models that
return a signed `openrouter.ai` URL cannot be downloaded from the build sessions until they run in
an environment that allows that host (the "Hollow Covenant game" environment does). The image tool
cannot request a transparent background, so the magenta template above is used, then
`python3 -I scripts/art/keyicon.py in.png out.png` keys it (border-median background, soft key,
magenta despill), crops and fits it to 128 × 128 at 84 % diagonal fill. Measured: no fringe on
black, white or magenta; 9–26 KB per icon. Jewellery needs a smaller fill (70 %) than the default.

**Character part (cut-out rig)**
```
Orthographic flat texture of a {part: torso | upper arm | shin | cloak | head} of a {character},
{material}, painted, front view, no perspective, no background scene, plain #FF00FF background,
even lighting from upper left, cool rim on right, vertical orientation, no text
```

**Floor tile**
```
Top-down seamless {region material: ash-strewn flagstones}, dark fantasy, muted {region palette},
low contrast, no directional shadows, tileable, square, no text
```
Then project to a 128 × 64 diamond and check seams in a 4 × 4 tiling.

**Prop / boss concept**
```
{subject}, isometric view from 30 degrees elevation, 45 degree azimuth, dark fantasy,
painterly, {region palette}, warm torch key light from upper left, cool rim light from right,
full body in frame, plain #FF00FF background, no text
```

**Negative list:** text, watermark, signature, logo, UI, frame, border, photograph, 3D render look, glossy plastic, neon, cartoon, chibi, anime, gore close-up, modern objects, recognisable likeness.

## 13. QA checklist for generated or new assets

| # | Check | Pass criterion |
|---|---|---|
| 1 | **Anchor alignment** | Feet/pivot within ±1 px across all frames and directions; billboard pivots on the joint |
| 2 | **Frame consistency** | Scale drift ≤ 2 %; limb lengths constant; palette drift ΔE ≤ 5 between frames |
| 3 | **Contact frames** | The hit frame matches the sim `hitAt` (§8). Verify in `render-preview.html` |
| 4 | **Transparency halos** | No magenta or white fringe. Inspect on black, white and `#FF00FF`. Semi-transparent pixels only within 2 px of edges. Premultiplied output after keying |
| 5 | **Padding** | ≥ the §8 minimum at the widest pose; nothing touches the canvas edge |
| 6 | **Silhouette readability** | Identifiable as a black fill at 48 pt; distinct from every other archetype; readable on the region's floor colours |
| 7 | **Lighting** | Key upper-left, rim right. No baked cast shadows. No light from below |
| 8 | **Palette** | ≥ 90 % of pixels within the region/global palette families; gameplay colours (§4.2) unused decoratively |
| 9 | **Player primacy** | Enemy assets do not use the crimson-and-gold combination or a brighter rim than the player |
| 10 | **Icon framing** | 80–88 % diagonal fill, 45° weapons, transparent, no baked frame |
| 11 | **Seams** | Floor tiles tile 4 × 4 without visible edges |
| 12 | **Budget** | Fits the atlas page plan; icon ≤ 40 KB PNG; sprite sheets ≤ 2048² |
| 13 | **Provenance** | Manifest entry with source, model, prompt, seed and licence. No resemblance to existing IP. No text or watermark |
| 14 | **On device** | Viewed on an iPhone at default zoom in both dark and bright rooms (TEST_PLAN.md §3) |

## 14. Beyond the walls (outer zone)

The courtyard never ends in a black void: everything the camera can see past the walls is painted
world, baked into the floor chunks (`src/render/map/outerPlan.ts` layout, `outerArt.ts` painters,
`outerZone.ts` build; bake key `o<OUTER_ZONE_VERSION>`).

- **Reads second.** Cooler, darker and less saturated than the playfield (cool tint, shade 0.82 → 0.55
  with distance; lit only by ambient, a dim cool haze ring and two smouldering heaps), so the fight
  always reads first.
- **Behind the back walls** (top of the screen): a collapsed outer enclosure ~3.5 u out, a broken
  colonnade 1.8 u out, an old graveyard, rubble heaps — silhouetted depth over sunken paving.
- **Beyond the camera-side walls**: low only (rubble, heaps, a broken kerb of the lowest wall blocks
  4 u out, roots, chains, bones), each kind at least `0.6 + 2 × height` units from the wall so nothing
  baked into the floor overlaps a short wall stub or a body standing at the wall.
- **Gates continue** as paved passages that fade out; no tall object within 1.5 u of a passage.
- **Darkness falloff**: a wall-foot shadow, then a smooth fade to `OUTER_FAR_COLOR` (#37323e) at 9 u,
  which is also the renderer's clear colour — the world fades into murk, it never stops at an edge.
  Keep that colour above dead black after the ambient multiply (luma × 0.235 > 9).
- Same painting rules as §10: key light upper left, 0.7-pt dark outlines, coursed stone, moss specks.
