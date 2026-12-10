import { createWorld, place, type CreateWorldOptions, type Result, type World } from '../src/sim/index';
import { debug } from '../src/sim/index';

/** A flat ground map of w x h cells. */
export function flat(w: number, h: number): string[] {
  return Array.from({ length: h }, () => '.'.repeat(w));
}

/** A quiet test world: story and storms off unless asked for, storehouse at a corner. */
export function testWorld(opts: CreateWorldOptions = {}): World {
  return createWorld({
    map: flat(24, 16),
    storehouse: [0, 0],
    ...opts,
    settings: { story: false, storms: false, ...opts.settings },
  });
}

export function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

/** Gives the building item and places it (the real player path). */
export function build(w: World, id: string, cx: number, cz: number, rot = 0): string {
  debug.give(w, id, 1);
  return must(place(w, id, cx, cz, rot));
}
