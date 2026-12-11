# Rebuilding Civilisation: Factory Edition

A 2D top-down factory-automation game for PC and the web. Rebuild a stilled world from the first campfire to a Dyson
swarm: gather by hand, then automate with belts, inserters, machines, power networks, labs and drones.

This is the PC/web edition of the Roblox game *Rebuilding Civilisation*, with the same content (129 buildings,
474 items, 429 recipes, 250 technologies, 13 science packs, 20 story arcs) and its own pre-rendered art.

**Status:** early access. Version 0.1.0 for Windows was released on 2026-12-11 (tag `v0.1.0`). It runs offline:
Versus and store purchases need Zenith.net sign-in, which comes in a later update.

## What works today
- Deterministic simulation at 5 ticks a second: belts, splitters, underground belts, inserters, unloaders, chests,
  the storehouse, machines, extractors, fuelled and crewed generators, power poles with brown-outs, labs and research.
- Canvas renderer with pre-rendered sprites, soft shadows, animated machines and belts, interpolated belt items and
  inserter arms, chunk-cached terrain, 60 fps with about 3,000 buildings.
- Full UI: HUD, quickbar, minimap, inventory and hand-crafting, storehouse, machine windows, build menu, Knowledge
  (tech tree), map, save/load slots, settings, title screen.
- Guide and Handbook, story chapters and dialogue, recruitable characters who walk to and work at buildings.
- Drones, Roboport networks, blueprints and ghosts; combat (creatures, raiders, defences, mechs, bosses); sailing;
  space (the Moon, the planets, the suit, platforms, the Warpship, the Dyson swarm and the fleet).
- Versus raids and Alliance Wars (tested against a local stand-in server), and the store (cosmetics and
  conveniences; looks drawn in the world; no live payments yet).
- Windows desktop app (Electron): NSIS installer and portable zip, see `desktop/README.md`.

Everything from the Roblox edition is ported. Characters are placeholders until their final models arrive.

## Run it
```sh
npm ci
npx vite           # dev server on http://localhost:5173
npm run typecheck
npm test
npm run build      # static web build in dist/
```
URL options: `?demo=1` loads a demo factory, `?seed=N&new=1` starts a new world, `?title=0` skips the title screen.

Controls: WASD walk, wheel zoom, 1-0 quickbar, R rotate, Q pipette, left click place (drag for belts), right click
remove, E inventory, B build, T knowledge, M map, G guide, H handbook, P people, Esc menu.

## Layout
| Path | What |
|---|---|
| `src/sim/` | headless, deterministic simulation (no DOM, no wall clock) |
| `src/render/` | canvas renderer |
| `src/ui/` | DOM interface |
| `src/game/` | game loop, input, camera, `GameApi` |
| `data/` | game content as JSON (`data/SCHEMA.md`) |
| `art/pipeline/` | Blender sprite pipeline, renders headless locally or on Modal (`art/pipeline/README.md`) |
| `public/sprites/` | packed sprites and `sprites.json` |
| `desktop/` | Electron packaging for Windows |
| `docs/` | `ART_DIRECTION.md`, `SIM.md`, `CONTRACT.md` |

`npm run export-data` regenerates `data/` from the Roblox edition's source; it needs that repo locally (put its path
in a `.rc-source` file at the project root). The committed `data/` is enough to build and play.

## Fonts
Bitter, Atkinson Hyperlegible Next and Atkinson Hyperlegible Mono, under the SIL Open Font License
(`public/fonts/*/OFL.txt`).

## Licence
Copyright (c) 2026 EveraldTah. All rights reserved. The source is public to read; no licence to copy, modify or
redistribute the code, data or art is granted.
