# Art requests: combat

Sprites the combat port draws procedurally today and wants rendered next. Each one follows the character sheet
format of `art/pipeline/rc/b_chars.py` and `docs/CONTRACT.md`: rows = 8 facings (N, NE, E, SE, S, SW, W, NW), columns
= frames, a matching `_shadow` sheet, an `lo` set, and an entry in `public/sprites/sprites.json` with `dirs: 8` and
`anims: { name: [first, last] }`. Palette and marks: `docs/ART_DIRECTION.md` (stone = ash-violet `#7A6C9C`, revival =
amber `#F5B041`, raiders and machines in their own colours, never the Dawnhold amber).

**No code change is needed to use them.** The renderer (`src/render/combat.ts`, `combatActors`) looks a creature up
by its `look` id, else its `kind`, and a machine by its vehicle id; when the id has an 8-direction sheet it is drawn at
its authored size (`cellsW` / `cellsH`) instead of the procedural figure. Animations it plays:

| anim | when | loops |
|---|---|---|
| `idle` | standing, waiting at an arena, stunned | yes |
| `walk` | moving (ground units, machines with a pilot) | yes |
| `fly` | moving flyers (falls back to `walk`) | yes |
| `hit` | the 0.22 s after a blow (the white flash still plays over it) | no, holds the last frame |
| `attack` | reserved: the sim does not report wind-ups per frame yet (telegraph rings show them) | yes |
| `death` | a machine wreck (last frame held, smoke drawn on top) | no, holds the last frame |

Suggested frame layout (24 columns, 8 fps, the people's first 10 frames kept so a shared rig works):
`idle 0-1, walk 2-9, attack 10-15, hit 16-17, death 18-23` (flyers: `fly` in place of `walk`).
Stone and revival are tints the renderer makes from any sheet (grey-scale + ash-violet + cracks; amber glaze), so
no stone variants are needed.

## 1. Home-world creatures (needed now: they appear from chapter 1.1)

| id (sheet key) | what | size (cellsW x cellsH) | anims | notes |
|---|---|---|---|---|
| `deer` | prey, flees | 1.05 x 0.7 (4.2 studs long) | idle, walk, hit, death | pale hide; walk is a bounding run |
| `boar` | prey, flees | 0.9 x 0.55 (3.6 studs) | idle, walk, hit, death | dark bristles, tusks |
| `lion` | night hunter | 1.25 x 0.75 (5 studs) | idle, walk, attack (pounce), hit, death | tawny, no mane variant needed |
| `raider` | human raider (raids, Corve's and Halden's squads) | 0.6 x 0.6 (a person) | idle, walk, attack (spear thrust), hit, death | person rig; red-brown cloak `#8E3B2E`, spear in hand |

## 2. Robots (Grey Tide units; home world from chapter 8, and space)

Sizes from `data/bosses.json` (`size` = scale against a 4-stud robot body; cells below at size 1 = 1 x 1).

| id | role | size | flies | anims | notes |
|---|---|---|---|---|---|
| `warden` | scout drone, calls two more every 20 s | 0.6 | yes | idle, fly, attack (energy bolt), hit, death | small hovering eye |
| `hush_drone` | device summoned four at a time (Hush Bell fights) | ~0.5 | yes | idle, fly, hit, death | tiny and many: keep it simple |
| `harvester_crawler` | six-legged hauler that strips stores | 1 | no | idle, walk, attack, hit, death | low, cargo bed |
| `gorgon_walker` | tripod that charges a stone pulse | 1.2 | no | idle, walk, attack (pulse charge), hit, death | the emitter glows ash-violet while it charges |
| `phalanx` | tracked tank behind a curved shield | 1 | no | idle, walk (tracks), attack, hit, death | the frontal shield is part of the model; hit from the side |
| `lithic_sentinel` | heavy golem | 1.4 | no | idle, walk, attack (slam), hit, death | stone-clad |
| `interceptor` | delta-winged hunter of cargo ships | 0.9 | yes | idle, fly, attack, hit, death | mostly space; low priority |
| `stray_bloom` | a wild Hush Bell that sends stone pulses | 0.7 | no | idle, walk, attack (pulse charge), hit, death | bell shape, ash-violet glow when charging |

Space-only units (`mirror_sentry`, `dust_devil`, `acid_drone`, `rubble_shard`, `ice_mite`, `sun_moth`,
`tholin_crawler`, `nitrogen_wisp`) and the planet bosses (`dust_shepherd` ... `orrery_avatar`) can wait for the
space combat wave: the home world never spawns them.

## 3. Story bosses

| id | sheet | notes |
|---|---|---|
| `orrin`, `soren`, `halden` | exist (placeholder people, `idle/walk/work`) | add `attack 10-15` (a swing / spear thrust / rifle aim), `hit 16-17`, `death 18-23` to the same sheets; they are drawn 1.0-1.15x |
| `corve` | **missing** (falls back to the villager sheet) | a person sheet like the others; robes, staff |
| `custodian` | **missing** (procedural robot) | Moon boss, size 3: a large machine mind; `idle`, `walk`, `attack`, `hit`, `death` |

## 4. Machines (Mech Bay; `data/machines.json` `vehicles`)

Drawn at the footprint from `size` (studs, 4 per cell). Rows = facing; `walk` plays while piloted, `death` is the
wreck pose. Weapon fire is drawn by the effects layer (tracers, beams), so no muzzle frames are needed.

| id | size (studs) | cells | anims | notes |
|---|---|---|---|---|
| `lancer_rover` | 9 | ~2.25 | idle, walk (wheels), hit, death | tracked rover with an arc bumper |
| `atlas_frame` | 9 | ~2.25 | idle, walk, attack (stomp), hit, death | two-legged frame, chain coilgun + missile pods; Dawnhold amber stripe |
| `titan_ward` | 11 | ~2.75 | idle, walk, hit, death | shield walker (the dome is drawn by the renderer) |
| `hornet_swarm` | 2 | ~0.5 | idle, fly, hit, death | the abilities are not playable yet: low priority |
| `grapple_strider`, `tidebreaker`, `kingdom_colossus` | 14 / 12 / 22 | | | later (their worlds and abilities are not in this edition yet) |
| `pathfinder_exo` | 3 | worn | a worn overlay on the player sheet (`idle/walk/work` rows) | low priority: the frame is drawn procedurally |

## 5. Buildings

Every defence building already has a sprite (`palisade`, `watchtower`, `coilgun_turret`, `tesla_coil_tower`,
`shield_dome_generator`, `emp_mine`, `sonic_emitter`, `mech_bay`, `titan_dome`, `clinic`). Nice to have later:

- `coilgun_turret` and `tesla_coil_tower` with 8 facings of the barrel/head (a `variants` row per facing) so they turn
  to their target; today they stand still and the tracer leaves the muzzle.
- `emp_mine` spent / armed variants (`variants: ["armed", "spent"]`).

# Sailing + space part 1

Everything below is drawn procedurally today (`src/render/journey.ts`, `src/render/procedural.ts`,
`src/render/areas.ts`); a sprites.json entry with the id given replaces the fallback once it is wired. Colours per
ART_DIRECTION (era rules; space alloys are era IV). Original looks only.

## 6. Ships and rockets

| id | view | size | anims / rows | notes |
|---|---|---|---|---|
| `ship_lodestar` | top-down, bow up, rotated by the renderer | 96 studs long, 26 beam (sea.json `ship.lodestar`), drawn at least 96 css px | `sails` rows: furled, half, full (the telegraph); a 4-frame pennant flutter | three-masted wooden hull, cream sails, the Dawnhold amber pennant at the stern; era II wood and canvas |
| `ship_wake` | top-down strip | 1 x 4 cells, tileable along its length | 4-frame foam loop | white water behind the hull (today: fading strokes) |
| `rocket_firstlight` | side-on for the pad and lift-off, about 220 css px tall | | `pad` (vapour venting), `ignite`, `climb` | the hand-built Moon Rocket: ceramic `aaa9a0` shell, `c4a050` trim, `ffaa46` exhaust glow (voyages.json MOONSHIP) |
| `rocket_firstlight_rear` | from behind, for the voyage lane | ~92 css px | 4-frame engine glow | four fins, the engine bell glowing |
| `launch_tower` | side-on backdrop | ~260 css px | static | the service tower beside the pad during the countdown |

## 7. Space lane

| id | notes |
|---|---|
| `voyage_gate` | the gold ring the pilot flies through (scaled by distance: one 256 px frame is enough), plus a dimmer `voyage_gate_far` |
| `voyage_rock` | 4 variants of a lane asteroid, lit from the upper left |
| `body_moon`, `body_earth` | discs for the end of the lane (512 px; the Moon from Regions.MOON terrain colours 8a8884 / 4d4c4a / a6a39e) |
| `stars_tile` | a 512 px tileable starfield (today: 260 seeded points) |

## 8. Moon terrain and nodes

| id | notes |
|---|---|
| `_terrain` tiles `regolith`, `regolith_dark`, `mare` | the Moon's ground (procedural today: palette `moon` in `src/render/areas.ts`); no grass materials there |
| `deco_crater_small`, `deco_crater` | Moon accents in place of the cape's ferns, flowers and overgrown rubble (today only `deco_boulder` is drawn there) |
| `node_relay_wreck` | the fallen relay masts round the landing site (8 on the map): titanium struts, ceramic panels, a gold-foil dish, regolith dust; `full` / `empty` rows |
| `node_boulder`, `node_blacksand`, `node_ice` | the Moon's gather nodes (stone, titanium ore, water ice); today pebble heaps in the item colour |
| `player_eva` | the explorer in the sealed suit and helmet (worn automatically off Earth): rows as the `player` sheet |

## 9. Earth regions

The four regions use the cape's materials recoloured by palette (`src/render/areas.ts`). Wanted when there is time:
`_terrain` material sets per region (`cinderkeep`: volcanic island, pale shell beach, turquoise shallows; `america`:
dry golden grass and redwood floor; `amazon`: rainforest floor and brown river water; `india`: red laterite and palm
shade), each with the 8 x 8 cell material + detail variants of section 7.1.

## Space part 2

Drawn procedurally today (`src/render/procedural.ts`, `src/render/terrain.ts`, `src/render/sky.ts`,
`src/render/journey.ts`, palettes in `src/render/areas.ts`); a sprites.json entry with the id given replaces the
fallback once it is wired. Colours from data/planets.json (terrain, deposits, sky) and data/regions.json WORLDS
(colors, mats); land under the 45% saturation cap (ART_DIRECTION 7.2). Era IV alloys. Original looks only.

### 10. Planet nodes

One sheet per look, tinted per planet by the renderer today (the node's item colour); a shipped sheet is drawn as is,
so either neutral greys meant for tinting or one sheet per item (`node_<look>_<item>`, e.g. `node_ice_mars_ice`).
Frame 112 x 104 px at 64 px per cell (anchor 48, 64, like the procedural ones), 4 variants (columns), rows `full` /
`empty`, with a `_shadow` sheet.

| id | what it shows | used on |
|---|---|---|
| `node_ice` | a few angular ice blocks, pale, see-through at the edges, a glint; empty: a thin frost patch | Mars, Ceres, Europa, Mercury, Titan, Miranda, Triton, Pluto, the Moon |
| `node_pile` | a soft heap of loose ground with clods rolled down its sides; empty: a flattened mound | Mars regolith, Ceres clay, Europa salt, Mercury regolith, Titan tholin sand, Pluto red tholin |
| `node_crystals` | 5 to 7 prismatic shards leaning out of the ground, a soft glow; empty: broken stumps | thorium ore, carbonate salt, oxidant frost, mercury sulfide, methane frost |
| `node_pebbles` | spherules scattered over about a cell (Mars' hematite "blueberries"); empty: a few left | hematite, mercury graphite, geyser dust |
| `node_boulder` | a big rock with a smaller one beside it, pitted top | Ceres nickel-iron, Miranda rock, Pluto ice, the Moon's stone |
| `node_blacksand` | a low dark mineral-sand heap, glinting | the Moon's titanium ore |

### 11. Planet terrain

| id | what it shows | size |
|---|---|---|
| `_terrain` material sets per planet: `mars` (`sand`, `dune`, `rock`, `basalt`, `frost`, `ice`), `ceres` (`slate`, `salt`, `rock`, `ice`), `europa` (`glacier`, `ice`, `crack`, `dark`), `mercury` (`slate`, `scorched`, `frost`, `basalt`, `rock`), `titan` (`sand`, `plain`, `dune`, `ice`, `shore`), `miranda` (`glacier`, `slate`, `corona`), `triton` (`snow`, `glacier`, `ridge`, `slate`), `pluto` (`glacier`, `snow`, `peak`, `rock`, `mud`) | tileable ground per `mat:<key>` tile tag | 256 px (4 x 4 cells), 8 x 8 cell material + detail variants of section 7.1 |
| `crater_rim` | a transition set (16 pieces, dual-grid order of `transitions`) for crater bowls: the near wall in shadow, the far wall lit, a raised rim | 64 px pieces, 3 variation rows |
| `deck_plate` | deck plating for Venus' cloud-city decks and the Sun's yard platforms: panels, seams, bolts, the odd hatch (neutral so it takes the deck colour, Venus d8d2c0, the yard cfd8dc) | 256 px tileable (4 x 4 cells) |
| `deck_edge` | the deck's steel trim and its front face over the void (a 16-piece dual-grid set, the south pieces carry the face, about 0.4 cell deep) | 64 px pieces |
| `vent_mouth` | Triton's geyser vent: a dark crack with a soot fan (vents colour 1e1b1c) | 1 x 1 cell, 3 variants |
| `methane_lake` | Titan's lake water material (dark 2a2418, amber glints) and its own `waterAnim` (slow, low ripples) | 256 px + 16-frame normals as `_terrain.waterAnim` |
| `cloud_sea` | Venus' cloud sea far below the decks: two tileable layers (billows; brighter wisps with alpha), pale yellow (f4e6a8, e6d28a) | 512 px each, tileable |

### 12. Colony Platforms

The floor is drawn as one deck (adjacent platforms join, the trim runs round the whole floor), so the platform's
building sprite is used only for the build ghost. Wanted to replace the procedural floor:

| id | what it shows | size |
|---|---|---|
| `platform_plate` | the colony_platform sprite's light panels and grid, without its frame, tileable | 256 px (4 x 4 cells) |
| `platform_edge` | the steel frame as a 16-piece dual-grid set (outer corners with bolts; the south pieces carry a thin slab face, deeper over the void) | 64 px pieces, 3 variation rows |

### 13. Skies, plumes and the swarm

| id | what it shows | size |
|---|---|---|
| `sky_body_phobos`, `sky_body_jupiter`, `sky_body_saturn`, `sky_body_uranus`, `sky_body_neptune`, `sky_body_charon`, `sky_body_earth` | the body hanging in each world's sky past the map edge (Planets `sky.inSky`: Jupiter's bands e8d0b0 / b88a60 / f2e2c8 / a06a48 and spot c0583a, Uranus' rings seen edge-on, Saturn's flat rings), lit from the upper left | 512 px discs (rings in a wider frame) |
| `sun_disc` | the Sun from the yard: granulated disc, limb glow, a few prominences (a 4-frame slow loop) | 512 px |
| `sun_glare` | the glare round it (additive) | 1024 px |
| `plume_vapour`, `plume_geyser` | Europa's white water-vapour plume and Triton's dark nitrogen geyser, a column bent east at the top | about 2 x 7 cells, 8-frame loop |
| `dyson_collector` | one collector panel catching the Sun (3 tints: energy f5d27a, defense ec8f7a, logistics b2a0dc) | 12 x 8 px, 2 frames (glint) |
| `dyson_shell` | the completed swarm round the Sun: a lattice shell, light leaking between the panels | 1024 px, slow 8-frame turn |
| `stars_tile` | (section 7) also used by every airless world past its map edge | 512 px |

### 14. Rockets and the Warpship

Every tier now has its own procedural look (voyages.json ROCKETS shell / glow / trim and scale). Side-on views are
about 220 css px tall times the tier's scale (capped at 1.5); rear views about 92 css px times the scale.

| id | what it shows | rows / anims |
|---|---|---|
| `rocket_pathfinder`, `rocket_pathfinder_rear` | tier 1, methalox: two swept fins, one bell, orange flame (shell e9edf1, trim e07a2f, glow ffb14a) | `pad`, `ignite`, `climb`; rear: 4-frame glow |
| `rocket_torchbearer`, `rocket_torchbearer_rear` | tier 2, nuclear thermal: radiator panels along the lower body, a clear blue jet (d9dee4 / 3f8fd2 / 8fd3ff), scale 1.15 | as above |
| `rocket_longwind`, `rocket_longwind_rear` | tier 3, solar-electric ion: slender, two long solar wings, a thin cyan beam (e2e6ea / 5bc0be / 7af7ff), scale 1.3 | as above |
| `rocket_stormglass`, `rocket_stormglass_rear` | tier 4, magnetoplasma: field coils round the engine, a violet plasma (c9ced6 / 9b6bd6 / d2a6ff), scale 1.5 | as above |
| `rocket_daybreak`, `rocket_daybreak_rear` | tier 5, D-He3 fusion: broad gold radiators, three bells, a long gold torch (f1efe6 / e8b931 / ffe38a), scale 1.7 | as above |
| `rocket_warpship`, `rocket_warpship_rear` | tier 6, the Warpship: a lattice hull inside a warp ring with pulsing nodes, violet glow (e2e4ee / aa6eff) | `pad`, `ignite`, `climb`, `warp` (ring spun up); rear: 8-frame ring pulse |
| `warp_streaks` | the stars streaming past at warp (radial streaks from the vanishing point) | 1024 px, 8-frame loop |
| `body_<planet>` | discs for the end of the lane per destination (`mars`, `venus`, `ceres`, `europa`, `mercury`, `titan`, `miranda`, `triton`, `pluto`, the Sun), with the giant planet behind its moon (Jupiter, Saturn, Uranus, Neptune) | 512 px |

### 15. The Starward Suit (from the suit agent)

| id | what it shows | size |
|---|---|---|
| `starward_suit`, `starward_suit_mk2`, `starward_suit_mk3` | the worn Starward Suit over the player, one sheet per mark | same frame size, facings and rows as the player avatar sheet |
| `suit_thruster` | thruster plume for thrust and glide | about 32 x 32 px, 2-3 frames |
| `suit_escort_drone` | escort drone circling the player, top-down | about 32 x 32 px |
| `suit_deflector` | deflector shimmer ring | about 64 x 64 px |
| `suit_sounder_ping` | sounder ping marker | about 32 x 32 px |
| `suit_recall_flash` | Lifeline / Recall burn flash | about 64 x 64 px, 3-4 frames |
| `suit_dash_trail` | dash trail | about 64 x 16 px |

### 16. Space combat (from the combat agent): planet bosses, space units, machines

They spawn now: planet chapters bring their units, and each boss waits at its landmark on its own world. Bosses with
no sheet are drawn as procedural robots. Same rows as section 2 (8 facings; `idle`, `walk` or `fly`, `attack`,
`hit`, `death`); a frame covers `size` cells.

| id | size (cells) | flies (the combat agent's list) | notes |
|---|---|---|---|
| `dust_shepherd` | 3 | no | Mars: "Dr. Ferrant's Walker" |
| `ferrous_tempest` | 3 | no | Mars: "Storm of Iron Dust" |
| `shroud_serpent` | 3.5 | no | Venus: "Rider of the Superrotation" |
| `cloud_citadel` | 4 | no | Venus: "Dr. Rell's Floating Fortress" |
| `rubble_king` | 4 | no | Ceres: "Crown of the Armada" |
| `abyssal_lantern` | 3.5 | no | Europa: "Light of the Hidden Ocean" |
| `deep_harvester` | 3.5 | no | Europa: "ORRERY's Ocean Drill" |
| `caloris_furnace` | 4 | no | Mercury: "Kade's Reactor Beast" |
| `kraken_frame` | 3.5 | no | Titan: "The Armourer's Submersible Mech" |
| `methane_kraken` | 4.5 | no | Titan: "Keeper of Kraken Mare" |
| `verona_colossus` | 5 | no | Miranda: "The Twins' Shared Body" |
| `geyser_sovereign` | 4.5 | no | Triton: "Holloway's Fortress" |
| `cold_heart` | 5 | no | Pluto: "The Oldest Stray" |
| `stillness_engine` | 5 | no | the Sun's yard: "ORRERY's Green Sun" |
| `orrery_avatar` | 3 | no | the Sun's yard: "Steward of the Perihelion Institute" |
| `wynn_air` | 3 | yes | Wynn in the air (story boss, chapter 6.3) |
| `mirror_sentry` | 1 | no | Mercury unit |
| `dust_devil` | 1 | yes | Mars unit |
| `acid_drone` | 0.8 | yes | Venus unit |
| `rubble_shard` | 1 | no | Ceres unit |
| `ice_mite` | 0.7 | no | Europa unit |
| `sun_moth` | 0.9 | yes | Mercury unit |
| `tholin_crawler` | 1 | no | Titan unit |
| `nitrogen_wisp` | 0.8 | yes | Triton unit |

Also: `corve` (section 3) now fights in Cinderkeep; the machines `grapple_strider` (14 studs), `tidebreaker` (12) and
`kingdom_colossus` (22, now pilotable) from section 4; low priority, a `strike_squad` sheet (5 small walkers) for a
future raid arena.

## Versus

### 17. The raid arena (from the Versus agent)

`src/render/versus.ts` (`drawRaid`) draws the whole arena procedurally today: the plate, the ring, the drop pod, vaults
as hexagons, defences as coloured rings and triangles, guards and fighters as discs with HP bars, and shots / zaps /
blasts as lines and rings. These are wanted next. Using them needs a small lookup in `drawRaid` (by `id` / `kind`,
the way `combatActors` does), so add one line here when a sheet lands and the Versus code will pick it up. Units are
arena studs (1 cell = 4 studs at the home scale); the arena is seen from the top-down camera like the home map.

| id (sheet key) | what | size | anims | notes |
|---|---|---|---|---|
| `raid_plate` | the defender's arena floor, tileable | 64 x 64 studs tile | static | Dawnhold paving with faint grid lines; neutral, so the defender's colours read on top |
| `raid_ring` | the raid boundary marker posts | 6 x 6 studs | idle (slow pulse) | placed every 40 studs on the 450-stud ring; raiders' red `#E05A4A` light |
| `drop_pod` | the raiders' landing pod at the ring's south edge | 36 x 36 studs | idle, open (one-shot), steam | scorched hull, red-brown trim `#8E3B2E`; the respawn point |
| `vault_core` | the core vault (the defender's main storehouse, rebuilt) | storehouse footprint | idle, hit, breached (holds) | amber core light `#F5B041`; breached = cracked, light out |
| `vault` | the other vaults (up to 2 more storehouses) | storehouse footprint | idle, hit, breached | as `vault_core`, smaller light |
| `sentry_drone` | the defender's guard drones (2 + Sentinel Bay) | 3 x 3 studs | fly, attack, hit, death | 8 facings; defender blue `#4A8FE0` |
| `raider_player` | the raider overlay on the player rig (live and async) | a person | uses the people's anims | red team band `#E05A4A` |
| `defender_player` | the live defender overlay | a person | uses the people's anims | blue team band `#4A8FE0` |
| `fx_breach` | a vault breach burst | 24 x 24 studs | one-shot, 10 frames | amber shards |
| `fx_sail_strike` | a defence sail / attack swarm strike from the sky | 10 x 40 studs beam | one-shot, 6 frames | white-gold beam, scorch ring at the foot |

Landed (sprite round 7; Blender builders in `art/pipeline/rc/b_raid.py`, effects in `art/pipeline/raid_fx.py`; drawn by
`src/render/versus.ts`, all lazy under `fx/` / `units/`, each with its `lo` copy):
- `raid_ring` (fx/): a tripod post with red-brown bands and a caged red lamp on a scorch, 8 frames of one slow pulse,
  `points.light` (the arena adds a soft glow there in step with the pulse).
- `drop_pod` (fx/): 24 frames, anims `open` 0-7 (one-shot: four petals fold down), `steam` 8-15, `idle` 16-23, a
  shadow per frame and four `steam` vents in `emit`; open plays as the arena starts, steam while the raiders wait,
  idle in the fight.
- `vault_core`, `vault` (fx/): not new buildings but the vault parts over the real storehouse (`base: "storehouse"`):
  an iron gate in the doorway, the amber core behind its bars, a seal, iron corner straps, and on the core vault a
  lantern on the ridge. Rendered with the storehouse as a holdout, so each frame lines up with the storehouse sheet
  at the same anchor. Anims `idle` 0-7, `hit` 8-11, `breached` 12-15 (held: the gate blown open, the core dark),
  `points.core`.
- `sentry_drone` (units/): the b_combat FULL layout with `fly`, 8 facings, shadow per frame; slate hull, defender
  blue armour, twin fans, twin guns with muzzle flashes on the attack frames.
- `fx_breach` (fx/, numpy): 10 frames, amber shards thrown out and falling, sparks, a dust ring; anchor = the ground
  under the core.
- `fx_sail_strike` (fx/, numpy): 6 frames, a white-gold beam onto the anchor, a flash, a scorch ring with embers.
- `raider_player` / `defender_player`: done at run time instead of as sheets: `drawBand` (src/render/combat.ts)
  recolours a chest strip of whatever sheet the fighter wears in the team colour, keeping its shading. That fits
  the villager, every avatar, the EVA and Starward suits and store suit paints, in every anim and facing, with no
  extra sheets.
- `raid_plate`: not made. The arena floor is the defender's own world ground (`arenaMap`, the area palette), which
  places the raid on the defender's world better than a neutral plate.

The defences themselves (Watchtower, Tesla tower, coilgun turret, sonic emitter, EMP mine, shield dome) and the fleet
units should reuse their home-map / combat sheets; no new variants are needed.

# Store

### 18. Store card art and looks in the world (from the store agent)

The Store window (src/ui/windows/store.ts) uses item icons today: these are the stand-ins.
- `starward_suit`: suit paints.
- `lodestar`: ship liveries.
- `workbench`: building themes and the Workshop Boost.
- `compass`: titles.
- `firework`: trails.
- `satchel`: the Haversack.
- `primitive_notes`: Logbook+.
- `telescope`: the Starward Guild.
- `starward_suit_mk3`: the Founder's Pack.

Colour chips from data/cosmetics.json sit on top. The card art is set per product in `OVERLAY.icon`
(src/store/catalogue.ts); point it at a new sheet key when one lands. Colours are in data/cosmetics.json
(`paint`, `pal`, `theme`, `color`, `c0`/`c1`, "rrggbb").

| id (sheet key) | what | size | anims | notes |
|---|---|---|---|---|
| `store_card_<product key>` | a card illustration per product on sale (docs/STORE.md "Catalogue"; the Guild is `store_card_guild`) | 96 x 96 px UI | static | the look on its object: the suit in the paint, the Lodestar in the livery, a Dawnhold corner in the theme, a trail behind the suit |
| `suit_paint_<id>` | the Starward Suit wearing each paint (5 store, Dawnbreaker, 8 Guild months) | player rig | the player's anims | a palette swap of the suit sheet: `shell`/`trim`/`dark`/`glow` |
| `ship_livery_<id>` | the Lodestar in each livery (3 store, Founder's Gilt) | the ship's sheet | the ship's anims | a palette swap from `pal` |
| `theme_<id>` | building tint sets (Marble & Brass, Frontier Timber, Lunar Ceramic) | (none: a shader / tint) | | per-material `tint` + `amount`; one sample sheet of 3 buildings per theme for review |
| `trail_<id>` | the suit's movement trail (Spark, Aurora, Stardust) | 8 x 32 px ribbon | loop, 6 frames | `c0` -> `c1` gradient, `width` / `life` / `light` from the data |
| `title_plate` | a name-plate backing for titles over the player | 64 x 12 px | static | the title text is drawn in its `color` |

Wiring them into the renderer needs a read of `rc.store().equipped` (src/game/store.ts). It belongs to whoever owns
src/render then: the store does not touch the renderer.
