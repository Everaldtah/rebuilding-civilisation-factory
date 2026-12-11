// Space part 2, interplanetary logistics (Services/SpaceOps): cargo rockets from a Launch Pad (capacity, travel time),
// cargo routes between two Cargo Ports on their timetable, the Orbital Dispatch serving a request, ORRERY's automatic
// requests, Interceptors cutting deliveries, story route objectives, and a save / load round trip.
import { describe, expect, it } from 'vitest';
import {
  apply, cargoCapacity, cargoView, createWorld, debug, enterArea, loadFromJson, mapOf, ops, routeCapacity, saveToJson, step, stepSeconds,
  storeCount, storyView, tracked, type World,
} from '../src/sim/index';
import { cs } from '../src/sim/combat';
import { spawnMinion } from '../src/sim/creatures';
import { must } from './helpers';

function world(opts: { story?: boolean; combat?: boolean } = {}): World {
  return createWorld({ seed: 5, settings: { story: opts.story ?? false, storms: false, combat: opts.combat ?? false } });
}

function know(w: World, ...techs: string[]): void {
  for (const t of techs) w.state.research.done[t] = true;
  w.rt.modsDirty = true;
}

/** A free, dry block for a building on the player's area, scanning out from `from`. */
function spot(w: World, id: string, from: [number, number]): [number, number] {
  const d = w.db.buildings.get(id)!;
  const M = mapOf(w)!;
  for (let r = 0; r < 70; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const cx = Math.floor(from[0] + dx);
        const cz = Math.floor(from[1] + dz);
        let free = true;
        for (let z = cz; z < cz + d.size[1] && free; z++) {
          for (let x = cx; x < cx + d.size[0] && free; x++) {
            if (x < 0 || z < 0 || x >= M.width || z >= M.height) free = false;
            else if ((M.tileTypes[M.tiles[z * M.width + x]!] ?? '').startsWith('water')) free = false;
            else if (w.rt.grid.has(z * M.width + x)) free = false;
          }
        }
        if (free) return [cx, cz];
      }
    }
  }
  throw new Error(`no spot for ${id}`);
}

function put(w: World, id: string): string {
  const [cx, cz] = spot(w, id, [w.state.player.x, w.state.player.z]);
  debug.give(w, id, 1);
  return must(apply(w, { type: 'place', id, cx, cz, rot: 0 })) as string;
}

/** Cargo Ports on Earth and Mars (Mars visited, its drive researched); the player ends back home. */
function twoPorts(w: World): void {
  know(w, 'methalox_engines');
  put(w, 'cargo_port');
  enterArea(w, 'mars');
  put(w, 'cargo_port');
  enterArea(w, 'earth');
}

describe('cargo rockets (SpaceOps.launch)', () => {
  it('carry up to the capacity from the pad world store and land after the travel time', () => {
    const w = world();
    know(w, 'methalox_engines');
    const pad = put(w, 'launch_pad');
    debug.addToStore(w, 'wood', 400, 'earth');
    expect(apply(w, { type: 'cargoLaunch', pad, to: 'mars', cargo: { wood: 10 } })).toEqual({ ok: false, error: 'Needs a Transfer Rocket in the storehouse' });
    debug.addToStore(w, 'transfer_rocket', 1, 'earth');
    expect(apply(w, { type: 'cargoLaunch', pad, to: 'ceres', cargo: {} })).toEqual({ ok: false, error: "Your rockets can't reach that world yet" });
    expect(apply(w, { type: 'cargoLaunch', pad, to: 'earth', cargo: {} })).toEqual({ ok: false, error: 'Pick another world' });
    expect(apply(w, { type: 'cargoLaunch', pad: 'nope', to: 'mars', cargo: {} })).toEqual({ ok: false, error: 'Pick a Launch Pad' });
    // (200 + 100 (tier - 1)) x (1 + cargo): Earth -> Mars is tier 1
    expect(cargoCapacity(w, 'earth', 'mars')).toBe(200);
    expect(apply(w, { type: 'cargoLaunch', pad, to: 'mars', cargo: { wood: 201 } })).toEqual({ ok: false, error: 'Too heavy: 201 / 200' });
    expect(apply(w, { type: 'cargoLaunch', pad, to: 'mars', cargo: { wood: 500 } })).toEqual({ ok: false, error: 'Not enough Wood' });
    const r = must(apply(w, { type: 'cargoLaunch', pad, to: 'mars', cargo: { wood: 150 } })) as { arrive: number; capacity: number };
    expect(r.capacity).toBe(200);
    expect(r.arrive).toBe(97); // Planets.travel earth -> mars
    expect(storeCount(w, 'earth', 'transfer_rocket')).toBe(0);
    expect(storeCount(w, 'earth', 'wood')).toBe(250);
    expect(ops(w).flights).toHaveLength(1);
    expect(ops(w).flights[0]!.id).toBe('f2');
    step(w, 96 * 5);
    expect(storeCount(w, 'mars', 'wood')).toBe(0);
    expect(cargoView(w).flights[0]!.left).toBeCloseTo(1, 5);
    step(w, 5);
    expect(storeCount(w, 'mars', 'wood')).toBe(150);
    expect(ops(w).flights).toHaveLength(0);
  });

  it('capacity grows with the route tier and mods.cargo; routes add mods.routeCargo', () => {
    const w = world();
    expect(cargoCapacity(w, 'earth', 'jupiter')).toBe(300);
    expect(cargoCapacity(w, 'earth', 'pluto')).toBe(600);
    know(w, 'driver_freight'); // cargo +0.2
    expect(cargoCapacity(w, 'earth', 'jupiter')).toBe(360);
    expect(routeCapacity(w, 'earth', 'jupiter')).toBe(360);
    know(w, 'bulk_freighters'); // routeCargo +0.5
    expect(routeCapacity(w, 'earth', 'jupiter')).toBe(540);
  });
});

describe('cargo routes', () => {
  it('ship i departs at t0 + i x 2T/S + k x 2T, loads then and delivers T later', () => {
    const w = world();
    twoPorts(w);
    debug.addToStore(w, 'wood', 1000, 'earth');
    expect(apply(w, { type: 'routeCreate', from: 'earth', to: 'mars', item: 'wood', perTrip: 50, ships: 2 })).toEqual({ ok: false, error: "Needs 2 Cargo Ship in Earth's storehouse" });
    debug.addToStore(w, 'cargo_ship', 2, 'earth');
    expect(apply(w, { type: 'routeCreate', from: 'earth', to: 'mars', item: 'wood', perTrip: 50, ships: 21 })).toEqual({ ok: false, error: '1-20 ships' });
    expect(apply(w, { type: 'routeCreate', from: 'earth', to: 'moon', item: 'wood', ships: 1 })).toEqual({ ok: false, error: 'Both worlds need a Cargo Port' });
    expect(must(apply(w, { type: 'routeCreate', from: 'earth', to: 'mars', item: 'wood', perTrip: 50, ships: 2 }))).toBe('r1');
    expect(storeCount(w, 'earth', 'cargo_ship')).toBe(0);
    // T = 97: ship 1 leaves at 97 (period 194 / 2 ships), ship 0 at 194; each lands 97 s later
    stepSeconds(w, 96);
    expect(storeCount(w, 'earth', 'wood')).toBe(1000);
    stepSeconds(w, 1);
    expect(storeCount(w, 'earth', 'wood')).toBe(950);
    stepSeconds(w, 96);
    expect(storeCount(w, 'mars', 'wood')).toBe(0);
    stepSeconds(w, 1); // t = 194: ship 1 lands, ship 0 leaves
    expect(storeCount(w, 'mars', 'wood')).toBe(50);
    expect(storeCount(w, 'earth', 'wood')).toBe(900);
    stepSeconds(w, 97); // t = 291: ship 0 lands, ship 1 leaves again
    expect(storeCount(w, 'mars', 'wood')).toBe(100);
    expect(storeCount(w, 'earth', 'wood')).toBe(850);
    expect(ops(w).routes[0]!.delivered).toBe(100);
    // a trip is clamped to the ship's capacity; a Bulk Freighter carries three times as much
    must(apply(w, { type: 'routeEdit', id: 'r1', perTrip: 5000 }));
    expect(ops(w).routes[0]!.perTrip).toBe(200);
    // deleting: ships home, cargo in flight lands at once
    const inflight = ops(w).routes[0]!.inflight.reduce((a, f) => a + f.n, 0);
    must(apply(w, { type: 'routeDelete', id: 'r1' }));
    expect(storeCount(w, 'earth', 'cargo_ship')).toBe(2);
    expect(storeCount(w, 'mars', 'wood')).toBe(100 + inflight);
    debug.addToStore(w, 'bulk_freighter', 1, 'earth');
    must(apply(w, { type: 'routeCreate', from: 'earth', to: 'mars', item: 'wood', perTrip: 5000, ships: 1, ship: 'bulk_freighter' }));
    expect(ops(w).routes[0]!.perTrip).toBe(600);
    expect(ops(w).routes[0]!.id).toBe('r2');
  });

  it('editing the ship count takes or returns ships and restarts the timetable', () => {
    const w = world();
    twoPorts(w);
    debug.addToStore(w, 'cargo_ship', 5, 'earth');
    must(apply(w, { type: 'routeCreate', from: 'earth', to: 'mars', item: 'wood', ships: 2 }));
    stepSeconds(w, 10);
    must(apply(w, { type: 'routeEdit', id: 'r1', ships: 4 }));
    expect(storeCount(w, 'earth', 'cargo_ship')).toBe(1);
    expect(ops(w).routes[0]!.t0).toBe(10);
    expect(apply(w, { type: 'routeEdit', id: 'r1', ships: 6 })).toEqual({ ok: false, error: 'Not enough Cargo Ships' });
    must(apply(w, { type: 'routeEdit', id: 'r1', ships: 1 }));
    expect(storeCount(w, 'earth', 'cargo_ship')).toBe(4);
    expect(apply(w, { type: 'routeEdit', id: 'r9' })).toEqual({ ok: false, error: 'No such route' });
  });

  it('the story counts the routes into a world (route objectives are tracked)', () => {
    const w = world({ story: true });
    twoPorts(w);
    must(debug.chapter(w, 'mars.2'));
    const ch = w.db.chapters.get('mars.2')!;
    const i = ch.objectives.findIndex((o) => o.kind === 'route');
    expect(tracked(w, ch, ch.objectives[i]!)).toBe(true);
    const prog = () => storyView(w).active.find((a) => a.id === 'mars.2')!.objectives[i]!.prog;
    expect(prog()).toBe(0);
    debug.addToStore(w, 'cargo_ship', 1, 'earth');
    must(apply(w, { type: 'routeCreate', from: 'earth', to: 'mars', item: 'orbital_kit', perTrip: 10, ships: 1 }));
    expect(prog()).toBe(1);
    must(apply(w, { type: 'routeDelete', id: 'r1' }));
    expect(prog()).toBe(0);
  });
});

describe('the Orbital Dispatch', () => {
  it('serves a request from the visited world with the shortest trip, keeping 100 above its own minimum', () => {
    const w = world();
    twoPorts(w);
    expect(apply(w, { type: 'setRequest', world: 'mars', item: 'wood', min: 300 })).toEqual({ ok: false, error: 'Build an Orbital Dispatch first' });
    put(w, 'orbital_dispatch');
    debug.addToStore(w, 'wood', 1000, 'earth');
    expect(must(apply(w, { type: 'setRequest', world: 'mars', item: 'wood', min: 300 }))).toBe(300);
    stepSeconds(w, 1);
    // one ship of min(capacity 200, 1000 - 100, 300 - 0)
    const f = ops(w).flights;
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ kind: 'dispatch', from: 'earth', to: 'mars', cargo: { wood: 200 }, label: 'Wood x200' });
    expect(storeCount(w, 'earth', 'wood')).toBe(800);
    stepSeconds(w, 9); // the next round, 10 s later: 300 - (0 + 200 in flight) = 100 more
    expect(ops(w).flights).toHaveLength(1);
    stepSeconds(w, 1);
    expect(ops(w).flights.map((x) => x.cargo['wood'])).toEqual([200, 100]);
    stepSeconds(w, 97);
    expect(storeCount(w, 'mars', 'wood')).toBe(300);
    expect(storeCount(w, 'earth', 'wood')).toBe(700);
    // a world never gives below its own minimum + 100
    must(apply(w, { type: 'setRequest', world: 'earth', item: 'wood', min: 650 }));
    must(apply(w, { type: 'setRequest', world: 'mars', item: 'wood', min: 600 }));
    stepSeconds(w, 10);
    expect(ops(w).flights).toHaveLength(0);
    must(apply(w, { type: 'setRequest', world: 'mars', item: 'wood', min: null }));
    expect(ops(w).requests['mars']).toBeUndefined();
  });

  it('after the finale (ORRERY) every world requests 200 of each input its machines consume', () => {
    const w = world();
    const uid = put(w, 'workbench');
    const recipe = [...w.db.recipes.values()].find((r) => r.cats.includes('craft') && Object.keys(r.ins).length > 0)!;
    w.state.buildings.find((b) => b.uid === uid)!.recipe = recipe.id;
    expect(cargoView(w).requests).toHaveLength(0);
    w.state.story.flags['orrery_rewritten'] = true;
    const v = cargoView(w);
    expect(v.dispatches).toBe(4);
    expect(v.maxBusy).toBe(10);
    expect(v.requests.map((r) => [r.world, r.item, r.min, r.auto])).toEqual(Object.keys(recipe.ins).sort().map((it) => ['earth', it, 200, true]));
  });
});

describe('Interceptors', () => {
  it('take a quarter of the cargo landing on their world', () => {
    const w = world();
    know(w, 'methalox_engines');
    const pad = put(w, 'launch_pad');
    debug.addToStore(w, 'transfer_rocket', 1, 'earth');
    debug.addToStore(w, 'wood', 100, 'earth');
    cs(w); // the creature list (survival is off: nothing moves)
    spawnMinion(w, 'interceptor', 10, 10, 'mars');
    must(apply(w, { type: 'cargoLaunch', pad, to: 'mars', cargo: { wood: 100 } }));
    w.events.length = 0;
    stepSeconds(w, 97);
    expect(storeCount(w, 'mars', 'wood')).toBe(75);
    expect(w.events.some((e) => e.type === 'notify' && e.text === 'Interceptors are raiding cargo bound for Mars! Shoot them down.')).toBe(true);
  });
});

describe('save / load', () => {
  it('flights, routes and requests continue identically after a load', () => {
    const w = world();
    twoPorts(w);
    put(w, 'orbital_dispatch');
    const pad = put(w, 'launch_pad');
    debug.addToStore(w, 'wood', 2000, 'earth');
    debug.addToStore(w, 'cargo_ship', 3, 'earth');
    debug.addToStore(w, 'transfer_rocket', 1, 'earth');
    must(apply(w, { type: 'routeCreate', from: 'earth', to: 'mars', item: 'wood', perTrip: 40, ships: 3 }));
    must(apply(w, { type: 'setRequest', world: 'mars', item: 'wood', min: 500 }));
    must(apply(w, { type: 'cargoLaunch', pad, to: 'mars', cargo: { wood: 120 } }));
    stepSeconds(w, 61);
    const b = loadFromJson(saveToJson(w));
    stepSeconds(w, 250);
    stepSeconds(b, 250);
    expect(JSON.stringify(b.state)).toBe(JSON.stringify(w.state));
    expect(storeCount(w, 'mars', 'wood')).toBeGreaterThan(500);
  });
});
