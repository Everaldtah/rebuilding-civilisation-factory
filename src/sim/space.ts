// Space part 2's shared record (WorldState.space) and the small helpers every space module uses.
import { areaMap } from './areas';
import type { SpaceState } from './types';
import type { World } from './world';

/** The space record, created on first use (a v2 save has none). */
export function sp(w: World): SpaceState {
  let s = w.state.space;
  if (!s) {
    s = { rockets: {}, warp: { parts: {}, done: false, flown: false }, note: {} };
    w.state.space = s;
  }
  return s;
}

/** Voyage `reached`: a world landed on (flown) or visited (its map exists). */
export function reachedWorld(w: World, world: string): boolean {
  return w.state.travel?.flown[world] === true || areaMap(w, world) !== undefined;
}

/** Whole sim seconds since the world began (the source's server clock for periodic hazards). */
export function simSeconds(w: World): number {
  return Math.floor(w.state.tick / w.db.hz);
}
