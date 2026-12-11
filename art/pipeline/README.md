# Sprite pipeline (art/pipeline)

Pre-rendered sprites for the 2D game: every building is modelled in 3D by a Python builder, rendered headless in
Blender (Cycles, CPU) through a fixed orthographic oblique camera, and packed into sheets plus `public/sprites/sprites.json`.
Binding rules: `docs/CONTRACT.md` (sprite contract, machine rules) and `docs/ART_DIRECTION.md` (palette, eras, marks,
height caps, belts, terrain).

## Requirements

- **Renders run on Modal** (owner decision 2026-12-09): `modal` CLI logged in (`~/.modal.toml`), see "Render on Modal".
- Local Blender 5.1.2 (on PATH via scoop) is only for single-frame quick looks, always headless and always through
  LoadGuard: `render.sh` runs `~/.loadguard/lg.exe run --slot gpu --mem 8G ...` for you, Cycles on the CPU.
- System Python 3 with Pillow and numpy for packing, previews, terrain tiles and the contact sheet.

## Files

| File | What it does |
|---|---|
| `modal_render.py` | Modal app: renders ids in parallel on Modal, Volume `rc-factory-sprites`, downloads to `art/out/raw/` |
| `render.sh` | Local quick-look wrapper: `lg run --slot gpu --mem 8G --cpu 75 -- blender -b --factory-startup -t 8 -P render.py -- <args>` |
| `render.py` | Blender entry. Loads the builders, renders frames + shadow pass to `art/out/raw/<id>/`, writes `meta.json` |
| `pack.py` | Downsamples (2x box, premultiplied), sharpens, trims to the union bbox (snapped to even px), packs sheets to `public/sprites/<group>/`, updates `sprites.json` under a lock |
| `terrain_tiles.py` | numpy: terrain materials 512 x 512, detail variants, water normal map, transition masks (`_terrain` block) |
| `space_tiles.py` | numpy: `stars_tile`, `body_moon`, `body_earth`, `ship_wake` (voyage group) |
| `planet_bodies.py` | numpy: lane destination discs `body_<dest>` (the giant planet behind its moon), `sky_body_*`, `sun_disc` / `sun_glare`, `warp_streaks`, Venus' `cloud_sea` layers |
| `raid_fx.py` | numpy: the raid arena's `fx_breach` and `fx_sail_strike` one-shots (fx group, writes their `lo` too) |
| `icon_sheet.py` | Item icon review sheet: each icon at 128 (nearest), 64, 32, 16 on dark and light, plus its 16 px silhouette (`--ids`, `--filter`, `--cat`, `--out`) |
| `contact_sheet.py` | `art/out/contact_sheet.png`: every packed sprite with shadow, footprint outline and anchor cross |
| `preview.py` | One sprite on a ground colour, scaled: `art/out/preview/<id>.png` |
| `lo_set.py` | 32 px per cell set (low preset, zoomed out): Lanczos halves every packed sheet to `public/sprites/lo/<group>/`, adds `lo` to each entry |
| `stats.py` | Render times and sizes per id from `meta.json` -> `art/out/render_stats.csv` |
| `full_pass.sh` | Full-quality pass in priority order, in small LoadGuard chunks, then terrain tiles, `lo_set.py`, contact sheet (resumable) |
| `belt_preview.py` | A belt loop with curves + GIF, checks seamless tiling: `art/out/preview/<id>_loop.png` |
| `rc/rig.py` | Camera, lights, render settings, `Frame` (pixel frame, anchor, world->pixel) |
| `rc/mat.py` | Procedural material library (`M.get(name, **params)`, cached); era palettes `PAL`, category colours `CAT` |
| `rc/geo.py` | bmesh primitives (box, cyl, rock, tube, lathe helpers, arc sweeps, groups) |
| `rc/kit.py` | Props and parts: logs, planks, roofs, wheels, gears, chimneys, fire, ground patches, the Dawnhold `mark`, `tier_frame` |
| `rc/specs.py` | Building ids, names, sizes, heights, arcs: parsed from the source repo's `Buildings.luau` (+ Space defs), read-only |
| `rc/registry.py` | `@building(...)` decorator, `Entry` options, `Ctx` passed to builders |
| `rc/b_arc1.py` ... `rc/b_arc5.py`, `rc/b_space.py` | Building builders by arc |
| `rc/b_logistics.py` | Belts, splitter, underground belt, unloader, inserters (base + arm parts), chests, storehouse, poles |
| `rc/b_terrain.py` | Deposits, trees, brush, decoratives (group `terrain`) |
| `rc/b_chars.py` | Characters: placeholder figures or `art/characters/<id>.glb` |
| `rc/b_combat.py` | Combat sheets (art/REQUESTS.md): the raider and story-boss people (`raider`, `corve`, `orrin`, `soren`, `halden`; these override b_chars), creatures (`deer`, `boar`, `lion`), logistics flyers (`drone`, `robot_construction`, `robot_logistic`); the shared 8-facing rig helpers and frame layouts |
| `rc/b_orrery.py` | ORRERY robots (`warden`, `hush_drone`, `harvester_crawler`, `gorgon_walker`, `phalanx`, `lithic_sentinel`, `interceptor`, `stray_bloom`) and the `custodian` |
| `rc/b_mechs.py` | Mech Bay machines (`lancer_rover`, `atlas_frame`, `titan_ward`, `hornet_swarm`) |
| `rc/icons.py` | Item icons: parametric icon families (heap, ingot, sack, fluid vessel, gas cylinder, pack, kit...), the item -> family assignment table, building/block item icons from the building models |
| `rc/icons_parts.py` | Icon families for manufactured parts (gears, plates, circuits, tools, machines...) |

## Render on Modal

`modal_render.py` is a `modal run` app (no deploy; no secrets in the repo). Its image installs the official Blender
5.1.2 Linux build. `render.py`, `rc/*.py`, `data/buildings.json`, the source `Defs/*.luau` and `art/characters/` are
mounted at container start, so a code edit never rebuilds the image. Each container renders **one id** (all
variants, frames and the shadow pass), and `.map()` fans the ids out in parallel (largest first). Raw frames land on
the Modal Volume `rc-factory-sprites` (`raw/<id>/`) and download into `art/out/raw/<id>/`. Packing stays local.

```bash
modal run art/pipeline/modal_render.py --ids kiln,water_wheel     # render if stale, then download
modal run art/pipeline/modal_render.py --arc 3                    # or --group terrain / --group characters / --all
modal run art/pipeline/modal_render.py --all --dry                # print what is stale, render nothing
modal run art/pipeline/modal_render.py --ids kiln --force         # re-render even if up to date
modal run art/pipeline/modal_render.py --all --download-only      # fetch what the volume holds
modal run art/pipeline/modal_render.py --bench cpu,t4,l4 --ids kiln,water_wheel,iron_belt   # time + cost per device
python art/pipeline/pack.py --ids kiln,water_wheel                # then pack locally (no --ids: everything in raw/)
art/pipeline/full_pass.sh                                         # --all on Modal + pack + tiles + lo set + sheet
```

Measured 2026-12-09 with 128 samples and a 64-sample shadow pass. The same three ids were rendered forced on each
device type; each row is the container wall time, priced at Modal list prices:

| id (frames) | CPU, 16 cores | T4 (OptiX) | L4 (OptiX) |
|---|---|---|---|
| kiln (18) | 23 s, $0.005 | 146 s, $0.034 | 140 s, $0.041 |
| water_wheel (26) | 66 s, $0.015 | 166 s, $0.039 | 204 s, $0.060 |
| iron_belt (340) | 97 s, $0.022 | 199 s, $0.047 | 204 s, $0.060 |
| per 1000 frames | $0.11 | $0.31 | $0.42 |

The many-core CPU container is about 3 times faster per sprite and 3 times cheaper. The GPU loses on per-frame
overhead: kernel load, scene sync and denoising, at these small frame sizes. CPU is therefore the default. A full pass on 2026-12-09 rendered 439 stale ids in 325 s wall for about $1.19: every
building, terrain sprite and character after the rig bump, plus 290 icons.

Item icons are tiny, so they are rendered in batches: `--chunk 24` (the default) joins 24 icon ids into one container
call. 169 icons took 33 s wall and cost about $0.03. Downloads go through server-side tars (`bundle`, 30 ids per call,
calls in parallel; 439 ids / 352 MB in about 4 minutes) because fetching files one by one cost about 17 s per id;
`download_slow` is the old path. A `--force` render always re-downloads what it rendered, even if the hash is the
same (helper-only edits). If a run dies during download, `--download-only` resumes it.

After the last `ok=True` line the client downloads: one `[modal] bundle:` line per tar, then `downloaded`. With
stdout sent to a file this can be quiet for several minutes on a slow line (the app shows one running task, the
bundle); it is not stuck. If a client is stopped anyway, the renders are on the volume: run `--download-only` for the
same ids. `--download-only` skips an id whose local `meta.json` hash matches the volume, so after a `--force` render of
a helper-only edit (same hash), move `art/out/raw/<id>/meta.json` aside first, or the new frames are not fetched.

On Windows set `PYTHONIOENCODING=utf-8 PYTHONUTF8=1` before `modal run`, or the CLI fails with a `charmap` error.

Options: `--device cpu|t4|l4|a10g` (default `cpu`), `--samples 128 --shadow-samples 64`
(the defaults on Modal). Resumable: a cheap `plan` call runs `render.py --plan` against the volume, and only ids
whose hash changed are rendered. The hash covers builder source, `RIG_VERSION`, `LIB_VERSION`, spec, entry options,
samples and the model file. Only ids whose remote hash differs from the local `meta.json` are downloaded, and
`meta.json` is written last, so an interrupted download is simply fetched again. The cost printed per id uses Modal
list prices (constants `PRICE` in the file).

## Quick look locally (one frame)

```bash
art/pipeline/render.sh --ids kiln --quick    # 24 samples, under LoadGuard; marked quick in meta.json
python art/pipeline/preview.py kiln 1 2      # frame 1, 2x -> art/out/preview/kiln.png
python art/pipeline/pack.py --ids kiln       # pack just this id into public/sprites + sprites.json
```

Multi-frame renders belong on Modal. For a single-frame look, set `RC_QUICKLOOK=1`, which the arc 4+ builders honour,
or keep the id's frame count low.

`render.py ... --dry` builds every selected scene (no render) and prints `[dry] N/N built`; run it locally under
LoadGuard before a Modal batch to catch builder errors cheaply.

Other selections: `--ids a,b,c`, `--arc 3`, `--group terrain`, `--all`, `--list` (also prints building ids that have
no builder yet). Renders are resumable: an id whose `meta.json` hash matches and whose files exist is skipped, so a
killed batch can simply be re-run. The hash covers the builder function's source, `RIG_VERSION`, `LIB_VERSION`, the
spec and the entry options; after changing shared code in `kit.py` / `mat.py`, or a helper function in a builder
module (only the decorated builder's own source is hashed), either bump `registry.LIB_VERSION` or use `--force` for
the ids you care about. Building item icons hash the wrapped builder too, so force them along with the building.

Full pass: `art/pipeline/full_pass.sh` (Modal render of everything stale, then local pack, terrain tiles, 32 px set,
contact sheet, stats).

## Add a building

1. Pick the module for its arc (`rc/b_arcN.py`; logistics in `rc/b_logistics.py`).
2. Write a builder and register it with the id from `Buildings.luau`:

```python
@building("my_machine", frames=16, fps=12, idle=True)
def my_machine(ctx):
    skirt(ctx)                                      # integration ground patch
    body = geo.box((1.6, 1.2, 0.9), (0, 0.2, 0.45), (0, 0, 0), M.get('brick', tone='brick'), 0.02)
    wheel = kit.spoked_wheel((0.6, -0.5, 0.4), 0.3, 0.05, 8, M.get('wood', tone='dark'))
    kit.mark(ctx, -0.6, -0.41, 0.5)                 # Dawnhold mark, front-left of the south face
    w0 = tuple(wheel.rotation_euler)

    def anim(i, n):                                 # frame i of n; must loop (i = n == i = 0)
        wheel.rotation_euler = (w0[0], w0[1] + 2 * math.pi * i / n, w0[2])

    def idle():                                     # frame 0: machine stopped (fires out, lamps off)
        pass
    return dict(anim=anim, idle=idle, emit=[(0.3, 0.5, 1.4, "coalsmoke")], points={"output": (0, -1.0, 0.2)})
```

World units are cells: x east, y north, z up; the footprint centre is the origin. Footprint size and height come
from the spec (`ctx.w`, `ctx.d`, `ctx.h`; height = studs / 4). Respect ART_DIRECTION: solid mass at most 2.25 cells
tall (thin chimneys, masts, frames may be taller), overhang within ~12 px, era materials (`kit.era_of(arc)`), the
category mark, no outlines, no mirrored rotations (directional buildings are re-rendered per direction by rotating
`geo.ROOT`).

`@building` options: `frames`, `fps`, `idle` (adds a static frame 0), `variants` (sheet rows, e.g. `["N","E","S","W"]`),
`pad` (px), `extra` (l, t, r, b px), `shadow`, `shadow_frames` (one shadow per frame), `size`/`h` (for ids not in the
building list), `samples`, `kind`, `group` (output folder), `meta` (extra keys copied into the sprites.json entry), `ppc`
(px per cell; inserter arm parts use 128).

Return keys: `anim(i, n)`, `idle()`, `emit` = list of `(x, y, z, type)` world points (ART_DIRECTION 6.10 types:
`woodsmoke`, `embers`, `coalsmoke`, `steam`, `process`, `arc_sparks`, `vent_vapour`; `sparks` is accepted as an alias),
`points` = `{name: (x, y, z)}` (e.g. inserter pivot, pole wire anchors, lamp light).

3. `render.sh --ids my_machine --quick`, `pack.py --ids my_machine`, `preview.py my_machine 1 2`, look at the PNG,
   iterate, then render without `--quick`.

## Camera and lighting (rc/rig.py, ART_DIRECTION 6.1)

- Orthographic, facing north, pitch asin(1/1.2) = 56.44 deg, with the scene parented to a projection empty scaled
  (1, 1.2, 1). Result: 1 cell = 64 x 64 px on the ground plane exactly (ground rotation is exact on screen),
  height 1 cell = 35.4 px up (K = cos(pitch) = 0.5528). `sx = 64 x`, `sy = 64 (y + z K)`.
- Rendered at 2x (128 px per cell) and box-downsampled; film transparent; 8-bit PNG.
- Key sun 55 deg elevation from the top-left (shadows fall to the lower right, azimuth -22.5 deg), angle 3 deg,
  strength 4; fill sun 30 deg from the south, no shadow, 1.2; sky #9AA3B5 at 0.35; Standard view, exposure -0.35.
- Cycles CPU, 64 samples (shadow pass 48), OpenImageDenoise, adaptive sampling; `--quick` uses 24 / 16.
- Shadow pass: objects invisible to the camera but still casting; a 60 x 60 ground plane becomes the shadow catcher;
  local lights (fires) off. Packed as black (10, 8, 18) with alpha x0.82 after a 0.035 floor and 1.5 px blur.

Glass (`M.get('glass', tint=..., trans=0.88)`) is transmissive, and the rig sets `film_transparent_glass`, so a pane
over nothing stays see-through in the sprite and a pane in front of a lit interior shows the interior. Use `trans`
lower (0.4-0.6) for dirty or frosted glass; `glow` adds a lamp-lit tint.

## Output and the sprites.json shape actually written

`public/sprites/<group>/<id>.png` (groups: `buildings`, `terrain`, `characters`, `units`) and `<id>_shadow.png`.
Sheet layout: one row per variant (direction), one column per frame; frame 0 is the idle frame when `idle` is set.
A row wider than 4096 px wraps (`cols`). Frames are trimmed to the union bounding box of all frames and shadows of
the id, so the anchor is identical for every frame; this replaces ART_DIRECTION's fixed `64 w + 32` frame formula,
which would clip long shadows.

```jsonc
"kiln": {
  "file": "buildings/kiln.png", "shadow": "buildings/kiln_shadow.png",
  "frameW": 218, "frameH": 234, "frames": 9, "fps": 10,
  "anchorX": 109, "anchorY": 150,          // frame px of the footprint centre on the ground
  "cellsW": 2, "cellsH": 2,
  "idle": [0, 0], "work": [1, 8],          // optional: idle frame range, working loop range
  "emit": [{"x": 108.5, "y": 31.0, "type": "woodsmoke"}],     // optional emitter anchors (frame px)
  "points": {"pivot": [53.0, 40.1]},       // optional named points (frame px)
  "rowPoints": {"N": {"muzzle": [70.2, 18.0]}, ...},  // optional: the same points per row (multi-row ids)
  "rows": ["N", "E", "S", "W"], "dirs": 4, // directional ids
  "cols": 24,                              // only when a row wraps
  "shadowFrames": 32,                      // only when the shadow sheet has one shadow per frame
  "ppc": 128,                              // only when not 64 (arm parts)
  "lo": {"file": "lo/buildings/kiln.png", "shadow": "lo/buildings/kiln_shadow.png", "frameW": 109, "frameH": 117,
         "anchorX": 54.5, "anchorY": 75, "ppc": 32}   // 32 px per cell set, same grid (lo_set.py)
}
```

- Large buildings (4 x 4 and up, ART_DIRECTION 6.13): when the moving region is at most half the frame, the body
  sheet is static (`frames: 1`, one frame per row) and the animation ships as `overlay: {file, x, y, frameW, frameH,
  frames, fps, cols?, idle?, work?}`. Draw the body frame, then the overlay frame at (x, y) inside it. `idle` and
  `work` then live in `overlay`.

Overlay splitting compares premultiplied colour between frames. An animated emissive material changes the noise
of the whole frame unless its `emission_sampling` is `'NONE'` (see `set_emit` in `rc/b_space3.py`); without that, a
large building ships as a full animated sheet.

The trimmed frame starts on an even px and has an even width and height, and the overlay box is snapped to even px
too, so `lo_set.py` halves frames, anchors and overlay offsets exactly (an odd offset used to put the 32 px overlay
half a pixel off its base). `lo_set.py` pads an odd frame with a transparent px instead of stretching it.

For the `lo` set, halve the full-size `points` and `emit` values. Arm parts (`ppc: 128`) have no `lo` copy: draw them
from the same sheet at 1/4 scale.

- Belts (`log_belt`, `iron_belt`, `fast_belt`): 20 rows `N, E, S, W` (straights), `N-E, N-W, E-S, E-N, S-W, S-E, W-N,
  W-S` (a curve `A-B` enters travelling A and leaves travelling B), `N-start .. W-start` (rows 12-15, the surface
  comes out of a drum at the back) and `N-end .. W-end` (rows 16-19, it rolls under at the front); 16 frames = one
  16 px period; frame index from the sim clock:
  `frame = floor(t * speedPx / 1) mod 16` (log 106.7 px/s, iron 160, express 320). `fps` is given for convenience.
- Splitter (`rows` N/E/S/W, `outputs`), underground belt (`rows` `in_N..in_W, out_N..out_W`, `reach`), unloader (N/E/S/W).
- Inserters: base `<id>` with 4 dirs, `points.pivot` = the arm shoulder, `arm` = `<id>_arm`, `reach`.
  Arm parts `<id>_arm` (lead decision: arms are drawn from rotated parts): rows `upper, fore, hand_open, hand_closed`,
  `ppc: 128` (draw at 0.5 scale), `parts: {upper: {row, pivot: [x, y], end: [x, y]}, ...}`. Each part points north
  (+Y, up the screen) from its pivot; rotate it in 2D about `pivot`, then attach the next part's pivot at `end`.
- Characters: `public/sprites/characters/<id>.png`, rows = 8 facings `N, NE, E, SE, S, SW, W, NW`, `anims:
  {idle: [0, 1], walk: [2, 9], work: [10, 15]}`, `dirs: 8`, `model`: the GLB path that replaces the placeholder.
- Combat sheets (rc/b_combat.py, b_orrery.py, b_mechs.py): rows = the 8 facings, one shadow per frame
  (`shadowFrames`), `dirs: 8`, `anims` at 8 fps. Layouts: full `idle 0-1, walk 2-9, attack 10-15, hit 16-17, death
  18-23`; without an attack `idle 0-1, walk 2-9, hit 10-11, death 12-17`; story bosses who are also crowd workers
  (`orrin`, `soren`, `halden`) keep `work 10-15` and add `attack 16-21, hit 22-23, death 24-29`. Flyers carry `fly` and
  `walk` (same range) and `flying: true`. Loops: idle, walk/fly, work, attack; `hit` and `death` play once and hold the
  last frame (`death` = lying body / wreck). People go to `characters/`, everything else to `units/`. Drawn at the
  authored size (`cellsW` x `cellsH`).
- Logistics flyers `drone`, `robot_construction`, `robot_logistic` (`units/`): rows = 8 headings, 4 frames of the rotor
  loop at 16 fps, no shadow sheet (the renderer draws the ground shadow), the anchor is the body centre (lift it to
  flight height), `rowPoints.<row>.cargo` = where the carried item hangs, `rowPoints.<row>.light` = status light.
- Turrets `coilgun_turret`, `tesla_coil_tower`: rows `N, NE, E, SE, S, SW, W, NW` = the heading of the barrel /
  striker (pick the row nearest the target bearing; the base is identical in every row, `rows` still contains N/E/S/W
  so rotation lookups keep working), `rowPoints.<row>.muzzle` / `.striker` = where the tracer or arc leaves.
  `emp_mine`: rows `armed`, `spent`.
- Terrain resources (group `terrain`): deposits `deposit_<type>` with 24 rows `s<stage>_<k>` (4 richness stages x 6
  variations, stage-major), trees `tree_<species>` (3 rows; maple row 2 is the red one), `brush` (4 rows),
  `deco_*` decoratives.
- `_terrain` block (written by `terrain_tiles.py`): `tiles.<type> = {file, size: 512, variants: {file, v1, v2, v4
  rects}, base, map, hard, water, priority}`, `transitions = {file, lip, foam, shore, size: 64, pieces: 16,
  variations: 2, index: "TL*1 + TR*2 + BR*4 + BL*8", priority}`, `waterNormal`. Material textures are sampled by world position:
  cell (cx, cy) uses the 64 px square at ((cx*64) mod 512, (cy*64) mod 512).
- Per-area material sets live beside `tiles`, not in it, so the default load stays small: `regionTiles.<name>` (same
  shape, plus `area` and `layer` / `layers`) and `regions.<area> = {<layer or "mat:<key>">: <regionTiles name>}` for
  the Earth regions (cinderkeep, america, amazon, india: `<region>_<meadow|forest|brush|sand|shallow_water|
  deep_water>`), the Moon (`regolith`, `regolith_dark`, `mare`) and the planets (`<area>_<material>` in the colour
  `src/render/areas.ts materialColor` gives, from data/planets.json + data/regions.json WORLDS). The brush ground
  material is `terrain/brush_ground.png` (`terrain/brush.png` is the brush bush sheet).

## Flat views (`rig="view"`)

Lane and launch art (b_voyage) is not on the ortho world camera: `rig.reset_view(view, world, k)` sets a top or side
ortho camera with its own lights, `rig.ViewFrame` fits the union box of every variant and pose (prefit) at the
entry's `ppu` (px per world unit), and a builder may return `anchor` (a world point) for the sheet anchor. Meta keys
the renderer scales by: `hullPx`, `bodyPx`, `rocketX`, `radiusPx`, `ppu`.

## Item icons

Every item in `data/items.json` (and the space items) gets a real pre-rendered icon: `public/sprites/items/<id>.png`
(64 x 64), with hand-tuned mips `items/32/<id>.png` and `items/16/<id>.png`, plus a packed atlas
`items/_atlas.png` (32 columns of 64 px cells). Icons are registered as ids `item_<id>` (group `items`, rig `icon`):
a fixed 3/4 camera (pitch 35, yaw -30), key + fill + rim light, no ground or shadow, rendered at 256 px and packed down.

- `rc/icons.py` holds the families. An item is resolved by the `ASSIGN` table first (`A("family", "id1 id2", **params)`),
  then by `RULES` (name/id patterns), then by the category default. To restyle an item, change its `A(...)` line;
  to add a look, add a parameter to a family rather than writing a one-off. ART_DIRECTION icon rules apply: the
  silhouette comes first, every icon must read at 32 and 16 px, and two items may not share a silhouette and differ
  only in colour. Fluids, gases, dusts, ices and ingots therefore use different vessel and piece forms.
- Science packs and kits are shape-coded: each of the 13 discipline packs has its own object, tier kits have their
  own case, and each planet kit has its own case shape and a globe with one readable feature (bands, polar cap,
  storm, craters, rings).
- Building and block items reuse the building model (frame 0 of the working loop; inserters get their arm posed in).
- `pack.py` handles `rig: icon` entries: 4x downsample, value normalisation (mean L* 48-66), a 1 px 35 % dark contour,
  and mips from the 128 px stage (premultiplied Lanczos, firmed alpha, unsharp, +18 % / +30 % colour, contour).
- Review: `python art/pipeline/icon_sheet.py --cat raw` (or `--ids a,b`, `--filter ingot`) -> `art/out/icon_sheet.png`.

```jsonc
"item_iron_ingot": {"file": "items/iron_ingot.png", "frameW": 64, "frameH": 64, "frames": 1, "fps": 0,
  "anchorX": 32, "anchorY": 32, "cellsW": 1, "cellsH": 1, "item": "iron_ingot",
  "mips": {"32": "items/32/iron_ingot.png", "16": "items/16/iron_ingot.png"}},
"_itemAtlas": {"file": "items/_atlas.png", "size": 64, "cols": 32, "index": {"iron_ingot": 17, ...}}
```

## Water and deposits

- `terrain_tiles.py` also writes `terrain/water_anim.png`: 16 frames of 256 px tangent-space ripple normals in a 4 x 4
  grid. They tile in space and loop in time (integer wave vectors and integer phase cycles), plus
  `terrain/water_height.png` (same layout, 0-1 height for crest glints). It also writes `terrain/transitions_shore.png`
  and `terrain/transitions_foam.png` (same 16 x 2 piece layout as `transitions.png`): the shore pieces are the land
  coverage of a water / land pair (one smooth contour per piece, 2-3 px edge, no specks: the noise that bends the
  contour has a smaller gradient than the corner field), the water layer takes `1 - shore` of the land index; the foam
  pieces are cut for those masks (a band hugging the sand plus a broken wave line ~10 px out, water side only). These
  are described in `_terrain.waterAnim` and `_terrain.transitions.shore` / `.foam`. `--transitions-only` rewrites just
  the transition atlases and the `_terrain` block.
- `deposit_crude_oil_sheen`: an emission-only mask of the oil pools in every crude-oil variation (same rows and anchor
  as `deposit_crude_oil`). The renderer can tint it with a slowly cycling hue at about 20 % to make the oil shimmer.
  Deposits use a stable seed (`registry.hash_str`), so the mask always lines up with the body.

## Characters

`rc/b_chars.py` reads ids and role colours from the source `Characters.luau` (plus `villager`). Without a model file
each renders as a blocky placeholder. To swap in the owner's model: drop `art/characters/<id>.glb`, then
`render.sh --ids <id>` (the model file is part of the render hash) and `pack.py --ids <id>`. Animations named
`idle` / `walk` / `work` in the GLB are used when present, otherwise the model is posed statically with a bob.
