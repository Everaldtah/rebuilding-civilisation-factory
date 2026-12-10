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
