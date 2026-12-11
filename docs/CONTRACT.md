# Rebuilding Civilisation: Factory Edition (PC + web) - build contract

Goal: the owner's Roblox game "Rebuilding Civilisation" (source of truth: the Roblox edition repo (local path in `.rc-source`), READ-ONLY, never edit it)
remade as a 2D top-down factory-automation game for PC (Electron later) and web (Vercel later).
Same content: items, recipes, buildings, techs, science packs, arcs, story names. Original IP only (names from
docs/ORIGINAL_EDITION.md in the source repo; never reintroduce any anime/source names).

## Style rule (binding)
Genre conventions of top-down factory games are fine (grid, belts, inserters, oblique pre-rendered machine sprites with
soft shadows, dark industrial UI panels, tech tree). Do NOT copy Factorio's specific look: not its font (Titillium Web),
not its UI skin/colours/icons, not its sprites, names or sounds. RC gets its own identity: "Dawnhold" palette
(warm amber #E8A33D accent, slate/charcoal panels, ash-violet #7A6C9C secondary), stone-age-to-space progression.

## Stack
TypeScript, Vite, Canvas2D/WebGL renderer (wave 2), no framework for the game. Node >= 20, npm. Tests: vitest, headless.
Layout:
  data/            JSON exported 1:1 from the Luau Defs (buildings.json = Buildings.list, items.json, recipes.json,
                   techs.json, sciencepacks.json, ...) + data/SCHEMA.md. tools/export_data.* regenerates it.
  src/sim/         deterministic headless simulation (no DOM): grid, belts, inserters, machines, extractors, power,
                   storehouse, labs/research. Fixed tick 5 Hz like the source (Config.SIM_HZ), render interpolates.
  src/render/, src/ui/   wave 2
  art/pipeline/    sprite build scripts;  public/sprites/  built atlases + public/sprites/sprites.json
  docs/            STYLE_RESEARCH.md, ART_DIRECTION.md, this file

## Sprite contract
1 grid cell = 64 px in the shipped (high-res) sprites; camera: orthographic, oblique top-down (pitch ~55-60 deg from
horizontal, facing north), light from top-left, separate soft shadow layer. Per building id (ids = Buildings.luau ids):
public/sprites/buildings/<id>.png (frame strip/atlas, transparent) and optional <id>_shadow.png.
sprites.json: { [id]: { file, shadow?, frameW, frameH, frames, fps, anchorX, anchorY, cellsW, cellsH, dirs? } }
anchor = pixel in the frame that maps to the footprint's centre on the ground. Belts/inserters: 4 directions.

## Machine rules
Shared PC (Ryzen 5 5500, 32 GB, RTX 3050 6 GB), owner may be using it. NO visible windows, no synthetic input, ever.
Headless only. Heavy jobs (Blender, headless browser) must go through `~/.loadguard/lg.exe run --slot gpu --mem 8G -- <cmd>`
(read ~/.loadguard/README.md). Never kill processes you did not start. Do not commit/push unless told; no deploys.
The home dir is itself a git repo: this project has its own `git init` already.

## Characters (owner decision 2026-12-09)
Final character models will be made by the owner with Tripo (GLB) later. Until then: placeholder characters only, simple
blocky figures in the role colours/outfits of the source game's Characters.luau looks, cheap to produce.
The pipeline must make the swap trivial: art/pipeline renders any character from a model file (GLB or builder) to
public/sprites/characters/<id>.png with 8 directions x (idle, walk, work) frames, entry in sprites.json. Replacing the
placeholder = dropping art/characters/<id>.glb and re-rendering that id. Do not spend effort polishing placeholders.

## Lead decisions 2026-12-09 (after ART_DIRECTION.md)
- docs/ART_DIRECTION.md is accepted and binding for fonts, tokens, chrome, sprite rules.
- sprites.json: the extra fields of ART_DIRECTION 6.12 are accepted as OPTIONAL; the file the pipeline actually writes
  (+ art/pipeline/README.md) is the truth, the renderer must tolerate missing optional fields.
- Belts: straights + curves (+ starts/ends when available); renderer falls back to rotated straights if rows are missing.
- Inserter arms: drawn from rotated parts (base sprite + arm segments), not full pre-rendered swings.
- Accent stays #E8A33D for now (owner may shift it later; keep it a single token).

## Scope decisions (owner, 2026-12-09)
- Target = full parity with the Roblox version: Guide/how-to, characters as workers, cutscenes/voice/music, drones +
  blueprints, combat (creatures, raids, mechs, bosses, fleet), sailing, space (Moon..Dyson), Versus + Alliance Wars, store.
- Port order after UI: Guide + characters -> drones/blueprints -> combat -> sailing + space -> Versus -> store.
- Versus/Alliance Wars online play runs on Zenith.net (the Zenith.net platform: Supabase accounts, friends, parties,
  launcher launch args --zenith-user/--zenith-party/--zenith-role). Sim is deterministic: design for lockstep or
  server-authoritative from that.
- Store: real-money purchases via a payment processor the owner will connect later. Build the catalogue/entitlement
  layer with a provider-agnostic interface and NO live payments until the owner supplies the processor. Nothing paid
  works in Versus (same rule as the source).

## Release decision (owner, 2026-12-10)
No public download yet: the PC installer is not published (no GitHub Release, no website button, no Zenith.net listing)
until more of the game is ported (combat, sailing, space, Versus). Ask the owner again when that point is reached.

## Release and online decisions (owner, 2026-12-11)
- The port is complete. Release channels: a game page with a Download button on the owner's games site, and a listing in
  the Zenith.net launcher. The owner sees a preview link first; nothing goes live (release published, site deployed to
  production, catalogue row added on the live database) before the owner says yes.
- Zenith.net sign-in for Versus and the store (launcher token + server-side check): build it and test it on a STAGING
  copy first (staging database/Redis, Vercel preview). The live site, live database and launcher release are touched
  only after the owner says yes.
- Workshop Boost is not sold on its own (it falls below the payment fee floor): it is bundled into a pack.
- Store prices: the draft USD prices stay until the owner sends their own. Do not present them as final.
- 2026-12-11: the owner approved the release. Version 0.1.0 (commit 46c6567, tag v0.1.0, offline build) is published:
  the installer on the R2 public bucket under rebuilding-civilisation/factory/, the game page with its Download
  button on the games site, and a Zenith.net launcher listing. Versus and the store going live on production is a
  separate owner decision (staging first, as above).
