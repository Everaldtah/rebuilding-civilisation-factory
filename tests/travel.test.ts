// Sailing + space part 1: areas (Earth regions, the Moon), stores per planet, the Lodestar, rocket flights, the Moon's
// first chapter pieces (lunar regolith, relay wreckage, the Lunar Slipway) and saves across areas.
import { describe, expect, it } from 'vitest';
import {
  apply, areaInfo, areaLandmarks, areaMap, available, createWorld, debug, enterArea, ensureArea, laneOf, launchGate, legOf,
  loadFromJson, mapOf, nearKind, noGo, portOf, projectOf, route, sailGate, saveToJson, step, stepSeconds, storeCount, travelOptions,
  WRECK_KIND, type World,
} from '../src/sim/index';
import { runAct } from '../src/sim/ghosts';
import { jumpToChapter } from '../src/sim/story';
import { lstate } from '../src/sim/logstate';
import { flyCourse, sailTo } from './sailbot';
import { must } from './helpers';

function world(story = false): World {
  return createWorld({ seed: 5, settings: { story, storms: false, combat: false } });
}

/** Research done instantly (test setup). */
function know(w: World, ...techs: string[]): void {
  for (const t of techs) w.state.research.done[t] = true;
  w.rt.modsDirty = true;
}

/** A free cell block on the player's area for a building (scan from the arrival point). */
function spot(w: World, id: string, from: [number, number]): [number, number] {
  const d = w.db.buildings.get(id)!;
  for (let r = 0; r < 60; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const cx = Math.floor(from[0] + dx);
        const cz = Math.floor(from[1] + dz);
        let free = true;
        for (let z = cz; z < cz + d.size[1] && free; z++) {
          for (let x = cx; x < cx + d.size[0] && free; x++) {
            const M = mapOf(w)!;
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

function put(w: World, id: string, near: [number, number]): string {
  const [cx, cz] = spot(w, id, near);
  debug.give(w, id, 1);
  return must(apply(w, { type: 'place', id, cx, cz, rot: 0 })) as string;
}

describe('areas: Earth regions and the Moon as their own maps', () => {
  it('a region map comes from its data: land and sea by its chart, its deposits, landmarks and nodes; the same every time', () => {
    const a = world();
    const b = world();
    ensureArea(a, 'cinderkeep');
    ensureArea(b, 'cinderkeep');
    const ma = areaMap(a, 'cinderkeep')!;
    expect(JSON.stringify(ma)).toBe(JSON.stringify(areaMap(b, 'cinderkeep')));
    expect(ma.width).toBe(128);
    // an island: sea at the corners, land in the middle
    const tag = (x: number, z: number) => ma.tileTypes[ma.tiles[z * ma.width + x]!]!;
    expect(tag(1, 1).startsWith('water')).toBe(true);
    expect(tag(64, 64).startsWith('ground')).toBe(true);
    expect(ma.tileTypes.some((t) => t.includes('deposit:platinum'))).toBe(true);
    const lms = areaLandmarks(a, 'cinderkeep').map((l) => l.id);
    expect(lms).toContain('ck_launch_site');
    expect(lms).toContain('island_palace');
    expect(areaInfo(a, 'cinderkeep')!.planet).toBe('earth');
    expect(areaInfo(a, 'moon')!.planet).toBe('moon');
  });

  it('travel swaps the maps; buildings stay on their own area; every Earth region shares the Earth store', () => {
    const w = world();
    debug.addToStore(w, 'stone', 50);
    const homeCells = mapOf(w)!.width;
    enterArea(w, 'america');
    expect(w.state.player.world).toBe('america');
    expect(mapOf(w)!.width).toBe(128);
    expect(available(w, 'stone')).toBe(50); // the Earth store, from North America
    const bench = put(w, 'workbench', [w.state.player.x, w.state.player.z]);
    expect(w.state.buildings.find((b) => b.uid === bench)!.world).toBe('america');
    enterArea(w, 'earth');
    expect(mapOf(w)!.width).toBe(homeCells);
    // the bench is still registered on America's grid while the player is home
    const b = w.state.buildings.find((x) => x.uid === bench)!;
    expect(w.rt.grids!.get('america')!.get(b.cz * 128 + b.cx)).toBe(b);
    expect(nearKind).toBeDefined();
  });

  it('the Moon has its own store: off Earth it needs Telephone and a Radio Tower; relay wreckage lies round the landing', () => {
    const w = world();
    debug.addToStore(w, 'stone', 30);
    enterArea(w, 'moon');
    expect(available(w, 'stone')).toBe(0);
    debug.addToStore(w, 'stone', 7); // the player's world store: the Moon's
    expect(storeCount(w, 'moon', 'stone')).toBe(7);
    expect(storeCount(w, 'earth', 'stone')).toBe(30);
    expect(available(w, 'stone')).toBe(0); // no Radio Tower yet
    w.state.story.flags['remote_store'] = true;
    know(w, 'telephone');
    put(w, 'radio_tower', [w.state.player.x + 3, w.state.player.z]);
    expect(available(w, 'stone')).toBeGreaterThanOrEqual(7);
    const wrecks = w.state.nodes.filter((n) => n.kind === WRECK_KIND);
    expect(wrecks.length).toBe(8);
    const r = apply(w, { type: 'gather', node: wrecks[0]!.id });
    expect(r.ok).toBe(false);
  });

  it('saves keep every visited area, its buildings and the player on the Moon', () => {
    const w = world();
    enterArea(w, 'cinderkeep');
    const uid = put(w, 'workbench', [w.state.player.x, w.state.player.z]);
    enterArea(w, 'moon');
    const back = loadFromJson(saveToJson(w));
    expect(back.state.player.world).toBe('moon');
    expect(Object.keys(back.state.areas!).sort()).toEqual(['cinderkeep', 'earth']);
    const b = back.state.buildings.find((x) => x.uid === uid)!;
    expect(back.rt.grids!.get('cinderkeep')!.get(b.cz * 128 + b.cx)).toBe(b);
    step(back, 10);
    step(w, 10);
    expect(JSON.stringify(back.state)).toBe(JSON.stringify(w.state));
  });
});

describe('sailing: the Lodestar on the chart', () => {
  it('the sea chart: lanes join every port, land is land, the ports are in open water', () => {
    for (const p of ['japan', 'cinderkeep', 'america', 'amazon', 'india']) expect(portOf(p)).toBeDefined();
    expect(noGo(0, 0)).toBe(true); // the Dawnhold itself (Japan's chart land)
    expect(noGo(5000, 0)).toBe(false); // the open Pacific
    const r = route(portOf('japan')!.x, portOf('japan')!.z, 'india');
    expect(r[r.length - 1]!.port).toBe('india');
    expect(r.some((p) => p.name === 'Strait of Malacca')).toBe(true);
  });

  it('the launch gate says what is missing; with Shipbuilding and the Lodestar the ship sails from the home harbour', () => {
    const w = world();
    expect(sailGate(w)).toBe('Research Shipbuilding first');
    w.state.story.flags['sea_travel'] = true;
    know(w, 'shipbuilding');
    expect(sailGate(w)).toBe('Build the Lodestar first (storehouse or a backpack)');
    debug.addToStore(w, 'lodestar', 1);
    expect(sailGate(w)).toBeUndefined();
    const opts = travelOptions(w);
    expect(opts.find((o) => o.id === 'cinderkeep')!.reason).toMatch(/^Sail there first/);
    must(apply(w, { type: 'sail', dest: 'cinderkeep' }));
    expect(w.state.sea).toBeDefined();
    expect(storeCount(w, 'earth', 'lodestar')).toBe(1); // never used up
  });

  it.each([['cinderkeep', 300], ['america', 700]])('sails from Japan to %s along the lanes; landfall charts the route (fast sail opens)', (dest, max) => {
    const w = world();
    w.state.story.flags['sea_travel'] = true;
    debug.addToStore(w, 'lodestar', 1);
    must(apply(w, { type: 'sail', dest }));
    const secs = sailTo(w, dest, max);
    expect(secs).toBeGreaterThan(0);
    expect(w.state.player.world).toBe(dest);
    expect(w.state.travel!.sailed[dest]).toBe(true);
    const back = travelOptions(w).find((o) => o.id === 'earth')!;
    expect(back.ok).toBe(true);
    must(apply(w, { type: 'travel', to: 'earth' }));
    const again = travelOptions(w).find((o) => o.id === dest)!;
    expect(again.ok).toBe(true);
    must(apply(w, { type: 'travel', to: dest }));
    expect(w.state.player.world).toBe(dest);
  });

  it('sails on from Cinderkeep to India through the Strait of Malacca', () => {
    const w = world();
    w.state.story.flags['sea_travel'] = true;
    debug.addToStore(w, 'lodestar', 1);
    enterArea(w, 'cinderkeep');
    must(apply(w, { type: 'sail', dest: 'india' }));
    const secs = sailTo(w, 'india', 900);
    expect(secs).toBeGreaterThan(0);
    expect(w.state.player.world).toBe('india');
  });

  it('the story: 5.1 "Sail to Cinderkeep" completes on landfall; 8.3 home "by sea" ignores the quick trip', () => {
    const w = world(true);
    w.state.story.flags['sea_travel'] = true;
    debug.addToStore(w, 'lodestar', 1);
    must(jumpToChapter(w, '5.1'));
    let tr = w.state.story.tracks['main']!;
    const i51 = w.db.chapters.get('5.1')!.objectives.findIndex((o) => o.kind === 'travel');
    expect(tr.prog[i51] ?? 0).toBe(0);
    must(apply(w, { type: 'sail', dest: 'cinderkeep' }));
    expect(sailTo(w, 'cinderkeep', 300)).toBeGreaterThan(0);
    expect(tr.ch !== '5.1' || (tr.prog[i51] ?? 0) === 1).toBe(true);
    must(jumpToChapter(w, '8.3'));
    tr = w.state.story.tracks['main']!;
    const i83 = w.db.chapters.get('8.3')!.objectives.findIndex((o) => o.kind === 'travel');
    must(apply(w, { type: 'travel', to: 'earth' }));
    expect(tr.prog[i83] ?? 0).toBe(0); // the quick trip home doesn't count
    must(apply(w, { type: 'sail', dest: 'cinderkeep' }));
    expect(sailTo(w, 'cinderkeep', 300)).toBeGreaterThan(0);
    must(apply(w, { type: 'sail', dest: 'japan' }));
    expect(sailTo(w, 'japan', 300)).toBeGreaterThan(0);
    expect(w.state.player.world).toBe('earth');
    tr = w.state.story.tracks['main']!;
    expect(tr.ch !== '8.3' || (tr.prog[i83] ?? 0) === 1).toBe(true);
  });
});

describe('space part 1: the first Moon flight', () => {
  function readyAtCinderkeep(): World {
    const w = world(true);
    w.state.story.flags['sea_travel'] = true;
    w.state.story.flags['launch'] = true;
    know(w, 'moon_landing');
    debug.addToStore(w, 'lodestar', 1);
    w.state.travel = { sailed: { cinderkeep: true }, flown: {} };
    enterArea(w, 'cinderkeep');
    return w;
  }

  it('the launch gate: a pad on this world, Moon Landing, the Moon Rocket', () => {
    const w = readyAtCinderkeep();
    expect(launchGate(w, 'moon')).toBe('Build a Launch Pad here first');
    put(w, 'launch_pad', [w.state.player.x, w.state.player.z]);
    expect(launchGate(w, 'moon')).toMatch(/^Needs 1 Moon Rocket/);
    debug.give(w, 'moon_rocket', 1);
    expect(launchGate(w, 'moon')).toBeUndefined();
    expect(launchGate(w, 'mars')).toBeDefined();
  });

  it('the course: 6 gates for the Firstlight, rocks never in a gate, the same every time', () => {
    const leg = legOf('earth', 'moon')!;
    const a = laneOf(leg);
    expect(a.gates.length).toBe(6);
    expect(a.length).toBe(7500);
    expect(a.gates[5]!.x).toBe(0);
    for (const r of a.rocks) for (const g of a.gates) expect(Math.hypot(g.x - r.x, g.y - r.y, g.d - r.d)).toBeGreaterThanOrEqual(g.r + r.r + 14);
  });

  it('flies the gates to the Moon: lands at the landing site, finds lunar regolith, the rocket stays', () => {
    const w = readyAtCinderkeep();
    put(w, 'launch_pad', [w.state.player.x, w.state.player.z]);
    debug.give(w, 'moon_rocket', 1);
    must(apply(w, { type: 'launch', to: 'moon' }));
    expect(flyCourse(w, 400)).toBe('land');
    expect(w.state.player.world).toBe('moon');
    expect(w.state.disc['lunar_regolith']).toBe(true);
    expect(w.state.player.bag['moon_rocket']).toBe(1);
    // home is always open; the Moon by Transfer Rocket after the first landing
    const home = travelOptions(w).find((o) => o.id === 'earth')!;
    expect(home.ok).toBe(true);
    must(apply(w, { type: 'travel', to: 'earth' }));
    expect(w.state.player.world).toBe('earth');
  });

  it('relay wreckage: construction bots salvage it (loot in order, counted for the story) and it never grows back', () => {
    const w = world();
    enterArea(w, 'moon');
    const wreck = w.state.nodes.find((n) => n.kind === WRECK_KIND)!;
    lstate(w).deconNodes[wreck.id] = 'moon';
    runAct(w, { world: 'moon' } as never, { a: 'decon_node', node: wreck.id } as never);
    expect(wreck.left).toBe(0);
    expect(storeCount(w, 'moon', 'aluminium')).toBe(24);
    stepSeconds(w, 3600);
    expect(wreck.left).toBe(0);
  });

  it('the Lunar Slipway: terraform bots bring the parts from the store, the gantry builds a Cargo Ship', () => {
    const w = world();
    enterArea(w, 'moon');
    const p: [number, number] = [w.state.player.x, w.state.player.z];
    const gen = put(w, 'steam_engine', [p[0] + 6, p[1] - 4]);
    debug.give(w, 'wood', 50);
    must(apply(w, { type: 'insert', uid: gen, item: 'wood', n: 50 }));
    // the bay right beside the engine (a generator powers 3 cells round it)
    const g = w.state.buildings.find((x) => x.uid === gen)!;
    let bay = '';
    for (const [dx, dz] of [[3, 0], [-6, 0], [0, 3], [0, -6]]) {
      debug.give(w, 'terraform_bay', 1);
      const r = apply(w, { type: 'place', id: 'terraform_bay', cx: g.cx + dx!, cz: g.cz + dz!, rot: 0 });
      if (r.ok) {
        bay = r.value as string;
        break;
      }
    }
    const slip = put(w, 'lunar_slipway', [p[0] - 14, p[1] + 2]);
    debug.addToStore(w, 'terraform_bot', 6);
    debug.addToStore(w, 'hull_ring', 6);
    debug.addToStore(w, 'methalox_engine', 2);
    debug.addToStore(w, 'guidance_chip', 2);
    must(apply(w, { type: 'setDesign', uid: slip, design: 'cargo_ship' }));
    stepSeconds(w, 5);
    const b = w.state.buildings.find((x) => x.uid === bay)!;
    expect(b.sat).toBeGreaterThan(0);
    stepSeconds(w, 195);
    expect(storeCount(w, 'moon', 'cargo_ship')).toBe(1);
    expect(projectOf(w.state.buildings.find((x) => x.uid === slip)!).built).toBe(1);
  });
});
