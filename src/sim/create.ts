// World creation and save / load. A save is the WorldState as plain JSON; the runtime caches are rebuilt on load.
import type { GameData } from '../data/types';
import { initAreaPlanets } from './areas';
import { placeAuto, register } from './buildings';
import { cs } from './combat';
import { buildDb } from './db';
import { markModsDirty } from './mods';
import { startStory } from './story';
import type { WorldState } from './types';
import {
  defaultData, homeWorld, initialState, newRuntime, resolveMap, type CreateWorldOptions, type World,
} from './world';

/**
 * A new world: the map (ASCII rows, a MapSpec, or the seeded generator), the Dawnhold storehouse at the camp (every
 * Dawnhold owns one), and the main story track started at its first chapter.
 */
export function createWorld(opts: CreateWorldOptions = {}): World {
  const db = buildDb(opts.data ?? defaultData);
  const spec = resolveMap(opts);
  const state = initialState(db, spec, opts);
  const w: World = { state, db, rt: newRuntime(state), events: [] };
  initAreaPlanets(w);
  if (opts.storehouse !== false) {
    const [cx, cz] = opts.storehouse ?? spec.storehouse ?? [Math.floor(spec.width / 2) - 1, Math.floor(spec.height / 2) - 1];
    const r = placeAuto(w, homeWorld(w), 'storehouse', cx, cz, 0);
    if (!r.ok) throw new Error(`createWorld: can't place the storehouse at ${cx},${cz}: ${r.error}`);
  }
  // survival: the vitals, the landmarks' sites and WorldGen's statues (combat.ts)
  if (state.settings.combat !== false) cs(w);
  startStory(w);
  return w;
}

/**
 * Save format version: 2 = areas (Earth regions, the Moon), travel, the ship at sea and rocket flights; 3 = space part
 * 2 (`space`: rockets on pads, the Warpship, the suit, cargo, the Dyson swarm; planet areas); 4 = Versus (`versus`);
 * 5 = store perks (`perks`, set from the account's purchases by the game on every load).
 */
export const SAVE_VERSION = 5;

export interface SaveFile {
  format: 'rc-factory-save';
  version: 1 | 2 | 3 | 4 | 5;
  state: WorldState;
}

/** A deep copy of the state, ready for JSON.stringify. */
export function serialize(w: World): SaveFile {
  return { format: 'rc-factory-save', version: SAVE_VERSION, state: JSON.parse(JSON.stringify(w.state)) as WorldState };
}

/** Rebuilds a world from a save (or a bare WorldState). Buildings whose id no longer exists are dropped. */
export function deserialize(save: SaveFile | WorldState, data: GameData = defaultData): World {
  const raw = 'format' in save ? save.state : save;
  if (raw.version !== 1 && raw.version !== 2 && raw.version !== 3 && raw.version !== 4 && raw.version !== 5) throw new Error(`unsupported save version ${String(raw.version)}`);
  const state = migrate(JSON.parse(JSON.stringify(raw)) as WorldState);
  const db = buildDb(data);
  state.buildings = state.buildings.filter((b) => db.buildings.has(b.id));
  const w: World = { state, db, rt: newRuntime(state), events: [] };
  initAreaPlanets(w);
  for (const b of state.buildings) register(w, b);
  markModsDirty(w);
  return w;
}

/**
 * Version 1 -> 2: a wave-1 save is the home area only (state.map is the Dawnhold's, player.world the home world): no
 * areas, nothing at sea, nothing sailed. Nothing moves; the version goes up.
 * Version 2 -> 3: space part 2 keeps its state in `space`, created on first use; a v2 world has none (no rockets on
 * pads, no Warpship parts). Planet areas are generated on the first landing. Nothing moves.
 * Version 3 -> 4: Versus keeps its state in `versus`, created on first use (opt-in, upgrades, the ledger ring, the
 * outbox); a v3 world never entered Versus. Nothing moves.
 * Version 4 -> 5: store perks live in `perks` (perks.ts), absent = none; the game sets them from the signed-in account
 * on every load, so a v4 world simply has none until then. Nothing moves.
 */
export function migrate(state: WorldState): WorldState {
  if (state.version === 1) state.version = 2;
  if (state.version === 2) state.version = 3;
  if (state.version === 3) state.version = 4;
  if (state.version === 4) state.version = 5;
  return state;
}

export function saveToJson(w: World): string {
  return JSON.stringify(serialize(w));
}

export function loadFromJson(json: string, data: GameData = defaultData): World {
  return deserialize(JSON.parse(json) as SaveFile, data);
}
