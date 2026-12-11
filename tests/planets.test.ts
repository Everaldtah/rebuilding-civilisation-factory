// Space part 2: the planets as areas (maps from planets.json + Regions WORLDS), rocket legs (build at the pad from the
// world's store, fly the course), Transfer Rocket trips, the Warpship, per-planet stores and planetary hazards.
import { describe, expect, it } from 'vitest';
import {
  apply, areaLandmarks, areaMap, createWorld, debug, enterArea, ensureArea, hazardView, legStatus, loadFromJson, mapOf, PLANET_IDS,
  saveToJson, sp, step, stepSeconds, storeCount, travelOptions, tubeInTransit, tubesView, WARP, type World,
} from '../src/sim/index';
import { cs } from '../src/sim/combat';
import { nextStep } from '../src/sim/guide';
import { bossWhere } from '../src/sim/creatures';
import { jumpToChapter } from '../src/sim/story';
import { flyCourse } from './sailbot';
import { must } from './helpers';

function world(combat = false): World {
  return createWorld({ seed: 5, settings: { story: false, storms: false, combat } });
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

function put(w: World, id: string, near?: [number, number]): string {
  const [cx, cz] = spot(w, id, near ?? [w.state.player.x, w.state.player.z]);
  debug.give(w, id, 1);
  return must(apply(w, { type: 'place', id, cx, cz, rot: 0 })) as string;
}

describe('planets: their own maps', () => {
  it('every planet generates the same map every time, with its landmarks, deposits and nodes; arrival is on solid ground', () => {
    for (const id of PLANET_IDS) {
      const a = world();
      const b = world();
      ensureArea(a, id);
      ensureArea(b, id);
      const m = areaMap(a, id)!;
      expect(JSON.stringify(m)).toBe(JSON.stringify(areaMap(b, id)));
      expect(m.width).toBe(128);
      expect(areaLandmarks(a, id).length).toBeGreaterThan(3);
      enterArea(a, id);
      const p = a.state.player;
      const t = m.tileTypes[m.tiles[Math.floor(p.z) * m.width + Math.floor(p.x)]!]!;
      expect(t.startsWith('ground'), `${id} arrival on ${t}`).toBe(true);
      if (id === 'venus' || id === 'sun') {
        // the cloud sea / open space round the decks
        expect(m.tileTypes.some((s) => s.includes('void'))).toBe(true);
        expect(m.tileTypes.some((s) => s.includes('deck'))).toBe(true);
      } else {
        expect(a.state.nodes.length).toBeGreaterThan(10);
      }
    }
  });

  it("the planets' nodes give that planet's items; Titan's methane deposits ring its lakes; Triton has geyser vents", () => {
    const w = world();
    enterArea(w, 'mars');
    const items = new Set(w.state.nodes.map((n) => n.item));
    expect(items.has('mars_regolith')).toBe(true);
    expect(items.has('hematite')).toBe(true);
    const tt = mapOf(w)!.tileTypes;
    expect(tt.some((t) => t.includes('deposit:mars_regolith'))).toBe(true);
    enterArea(w, 'saturn');
    expect(mapOf(w)!.tileTypes.some((t) => t.includes('lake'))).toBe(true);
    expect(mapOf(w)!.tileTypes.some((t) => t.includes('deposit:titan_methane'))).toBe(true);
    enterArea(w, 'neptune');
    expect(mapOf(w)!.tileTypes.some((t) => t.includes('vent'))).toBe(true);
  });
});

describe('rocket legs and world trips', () => {
  function onEarthWithPad(): { w: World; pad: string } {
    const w = world();
    w.state.arc = 10;
    w.state.travel = { sailed: {}, flown: { moon: true }, };
    const pad = put(w, 'launch_pad');
    return { w, pad };
  }

  it('the picker: Mars needs its propulsion, then the first trip is flown; the yard needs the Warpship home', () => {
    const { w } = onEarthWithPad();
    const mars = () => travelOptions(w).find((o) => o.id === 'mars')!;
    expect(mars().ok).toBe(false);
    expect(mars().reason).toMatch(/Research .*Methalox Rockets/);
    know(w, 'methalox_engines');
    expect(mars().reason).toMatch(/First trip: build the Pathfinder at a Launch Pad on Earth/);
    expect(travelOptions(w).find((o) => o.id === 'sun')!.reason).toMatch(/Research|Warpship/);
  });

  it('builds the Pathfinder from the store, flies the course to Mars, and Transfer Rockets fly there afterwards', () => {
    const { w, pad } = onEarthWithPad();
    know(w, 'methalox_engines');
    // the leg's cost comes out of Earth's store
    const st = legStatus(w, 'earth')!;
    expect(st.to).toBe('mars');
    expect(apply(w, { type: 'buildRocket', uid: pad }).ok).toBe(false);
    for (const c of st.cost) debug.addToStore(w, c.item, c.need);
    must(apply(w, { type: 'buildRocket', uid: pad }));
    expect(sp(w).rockets['earth']).toMatchObject({ tier: 1, to: 'mars' });
    for (const c of st.cost) expect(storeCount(w, 'earth', c.item)).toBe(0);
    must(apply(w, { type: 'launch', to: 'mars' }));
    expect(flyCourse(w, 600)).toBe('land');
    expect(w.state.player.world).toBe('mars');
    expect(sp(w).rockets['earth']).toBeUndefined();
    // home is open; back to Mars costs a Transfer Rocket (and needs a pad on the world you leave)
    must(apply(w, { type: 'travel', to: 'earth' }));
    debug.give(w, 'transfer_rocket', 2);
    must(apply(w, { type: 'travel', to: 'mars' }));
    expect(w.state.player.bag['transfer_rocket']).toBe(1);
    expect(travelOptions(w).find((o) => o.id === 'moon')!.reason).toMatch(/Launch Pad on Mars/);
    put(w, 'launch_pad');
    must(apply(w, { type: 'travel', to: 'moon' }));
    expect(w.state.player.bag['transfer_rocket'] ?? 0).toBe(0);
    expect(w.state.player.world).toBe('moon');
  });

  it('the next leg from Mars is Venus (a pad and store on Mars); stores are per planet and the yard keeps Mercury\'s', () => {
    const w = world();
    know(w, 'methalox_engines');
    w.state.travel = { sailed: {}, flown: { moon: true, mars: true } };
    enterArea(w, 'mars');
    debug.addToStore(w, 'mars_regolith', 5);
    expect(storeCount(w, 'mars', 'mars_regolith')).toBe(5);
    expect(storeCount(w, 'earth', 'mars_regolith')).toBe(0);
    expect(legStatus(w, 'mars')!.to).toBe('venus');
    debug.addToStore(w, 'polymer', 3);
    enterArea(w, 'sun');
    expect(storeCount(w, 'sun', 'polymer')).toBe(0);
    debug.addToStore(w, 'polymer', 4);
    expect(storeCount(w, 'mercury', 'polymer')).toBe(4);
  });

  it('the Warpship: parts from Pluto\'s store at the Warp Cradle, then the flight home opens the Dyson yard', () => {
    const w = world();
    w.state.arc = 20;
    w.state.travel = { sailed: {}, flown: { moon: true, pluto: true } };
    enterArea(w, 'pluto');
    const cradle = put(w, WARP.cradle);
    expect(apply(w, { type: 'warpInstall', uid: cradle }).ok).toBe(false);
    for (const pt of WARP.parts.slice(0, 3)) debug.addToStore(w, pt.id, pt.n);
    must(apply(w, { type: 'warpInstall', uid: cradle }));
    expect(sp(w).warp.done).toBe(false);
    expect(apply(w, { type: 'launch', to: 'earth' }).ok).toBe(false);
    for (const pt of WARP.parts) debug.addToStore(w, pt.id, pt.n);
    must(apply(w, { type: 'warpInstall', uid: cradle }));
    expect(sp(w).warp.done).toBe(true);
    must(apply(w, { type: 'launch', to: 'earth' }));
    expect(w.state.voyage!.warp).toBe(true);
    expect(flyCourse(w, 900)).toBe('land');
    expect(w.state.player.world).toBe('earth');
    expect(sp(w).warp.flown).toBe(true);
    know(w, 'ion_drive');
    const sun = travelOptions(w).find((o) => o.id === 'sun')!;
    expect(sun.reason ?? '').not.toMatch(/Warpship/);
  });

  it('a world on a planet saves and loads (the area, the rocket on the pad, the store)', () => {
    const w = world();
    know(w, 'methalox_engines');
    w.state.travel = { sailed: {}, flown: { moon: true, mars: true } };
    enterArea(w, 'mars');
    debug.addToStore(w, 'mars_ice', 7);
    sp(w).rockets['mars'] = { tier: 1, to: 'venus', pad: 'x' };
    step(w, 10);
    const back = loadFromJson(saveToJson(w));
    expect(back.state.player.world).toBe('mars');
    expect(storeCount(back, 'mars', 'mars_ice')).toBe(7);
    expect(back.state.space!.rockets['mars']!.to).toBe('venus');
    step(back, 10);
    step(w, 10);
    expect(JSON.stringify(back.state)).toBe(JSON.stringify(w.state));
  });
});

describe('planetary hazards (Survival stepHazards)', () => {
  it('Mars hurts outdoors without a suit (with a note); a Pressure Suit keeps the air and cold off; a habitat shelters', () => {
    const w = world(true);
    enterArea(w, 'mars');
    const c = cs(w);
    c.hp = 100;
    c.hunger = 100;
    stepSeconds(w, 3);
    expect(c.hp).toBeLessThan(100);
    const lost = 100 - c.hp;
    expect(hazardView(w).find((h) => h.id === 'thin_air')!.safe).toBe(false);
    // thin air 4 + cold 2 + radiation 0.5 (+ the dust storm in its first minute): per second
    expect(lost).toBeGreaterThan(3 * 6.4);
    debug.give(w, 'pressure_suit', 1);
    c.hp = 100;
    stepSeconds(w, 3);
    const v = hazardView(w);
    expect(v.find((h) => h.id === 'thin_air')!.safe).toBe(true);
    expect(v.find((h) => h.id === 'radiation')!.safe).toBe(false);
    expect(100 - c.hp).toBeLessThan(lost);
    // inside a shelter's footprint + 4 cells: nothing outdoors reaches you
    put(w, 'surface_habitat');
    const hab = w.state.buildings.find((b) => b.id === 'surface_habitat')!;
    w.state.player.x = hab.cx + 2.5;
    w.state.player.z = hab.cz + 2.5;
    c.hp = 100;
    w.state.tick = 200 * w.db.hz; // outside the dust storm's minute
    stepSeconds(w, 3);
    expect(c.hp).toBe(100);
  });

  it("Mercury's day side burns, the shadow line is safe from it; Triton's geysers only blow near the vents", () => {
    const w = world(true);
    enterArea(w, 'mercury');
    const day = hazardView;
    w.state.player.x = 120;
    expect(day(w).find((h) => h.id === 'day_heat')!.active).toBe(true);
    w.state.player.x = 64;
    expect(day(w).find((h) => h.id === 'day_heat')!.active).toBe(false);
    expect(day(w).find((h) => h.id === 'night_cold')!.active).toBe(false);
    enterArea(w, 'neptune');
    expect(hazardView(w).find((h) => h.id === 'geyser')!.active).toBe(false);
  });

  it('Venus: off the deck over the cloud sea the furnace takes you', () => {
    const w = world(true);
    enterArea(w, 'venus');
    expect(hazardView(w).length).toBe(3);
    w.state.player.x = 2;
    w.state.player.z = 2;
    expect(hazardView(w).find((h) => h.id === 'surface_furnace')!.active).toBe(true);
    enterArea(w, 'venus');
    expect(hazardView(w).find((h) => h.id === 'surface_furnace')!.active).toBe(false);
  });
});

describe('colony platforms (a floor layer)', () => {
  it('the first platform goes on the deck, not over the cloud sea; the next reaches out over it; buildings stand on them', () => {
    const w = world();
    w.state.settings.enforceReach = false;
    enterArea(w, 'venus');
    const M = mapOf(w)!;
    const tag = (x: number, z: number) => M.tileTypes[M.tiles[z * M.width + x]!]!;
    // a deck edge: the last deck cell going east from the arrival point
    let x = Math.floor(w.state.player.x);
    const z = Math.floor(w.state.player.z);
    while (tag(x + 1, z).includes('deck')) x++;
    debug.give(w, 'colony_platform', 3);
    // out over the void with no deck next to it: refused
    const far = apply(w, { type: 'place', id: 'colony_platform', cx: x + 10, cz: z, rot: 0 });
    expect(far.ok).toBe(false);
    if (!far.ok) expect(far.error).toMatch(/first platform on solid ground/);
    // half on the deck, half over the void: fine (a first platform needs ground or water under it, not all of it void)
    must(apply(w, { type: 'place', id: 'colony_platform', cx: x - 1, cz: z, rot: 0 }));
    // touching it, wholly over the void: fine
    must(apply(w, { type: 'place', id: 'colony_platform', cx: x + 3, cz: z, rot: 0 }));
    expect(apply(w, { type: 'place', id: 'colony_platform', cx: x + 4, cz: z, rot: 0 }).ok).toBe(false); // overlap
    expect(tag(x + 4, z + 1)).toContain('void');
    // a building on the platform over the void
    debug.give(w, 'wooden_chest', 1);
    must(apply(w, { type: 'place', id: 'wooden_chest', cx: x + 4, cz: z + 1, rot: 0 }));
    // the platform stays while something stands on it
    const plat = w.state.buildings.find((b) => b.id === 'colony_platform' && b.cx === x + 3)!;
    expect(apply(w, { type: 'remove', uid: plat.uid }).ok).toBe(false);
    // the floor survives a save
    const back = loadFromJson(saveToJson(w));
    expect(back.rt.floors?.get('venus')?.size).toBe(32);
  });
});

describe('transit tubes and balloon hops', () => {
  it('two terminals link; the bots lay the segments; a route moves items through pods', () => {
    const w = world();
    know(w, 'transit_tubes', 'terraform_bots');
    w.state.travel = { sailed: {}, flown: { moon: true } };
    // a terminal on Earth and on the Moon, each with a powered bay and bots
    const t1 = put(w, 'tube_terminal');
    enterArea(w, 'moon');
    const t2 = put(w, 'tube_terminal');
    expect(apply(w, { type: 'tubeLink', uid: t2, world: 'mars' }).ok).toBe(false);
    must(apply(w, { type: 'tubeLink', uid: t2, world: 'earth' }));
    const T = w.state.space!.tubes!;
    expect(T.links['earth|moon']).toMatchObject({ need: 30, have: 0, built: false });
    // bots: deliver by hand here (the terraform pool is covered by the slipway tests)
    T.links['earth|moon']!.have = 30;
    T.acc = 0;
    stepSeconds(w, 1);
    T.acc = 0;
    expect(T.links['earth|moon']!.built).toBe(true);
    debug.addToStore(w, 'stone', 100);
    must(apply(w, { type: 'tubeRoute', from: 'moon', to: 'earth', item: 'stone', rate: 10 }));
    // a pod of rate x 3 s leaves every 3 s; the Earth-Moon hop takes max(8, 0.15 x 30 s) = 8 s
    stepSeconds(w, 3);
    expect(storeCount(w, 'moon', 'stone')).toBe(70);
    expect(storeCount(w, 'earth', 'stone')).toBe(0);
    expect(tubesView(w).pods.length).toBe(1);
    stepSeconds(w, 30);
    expect(storeCount(w, 'moon', 'stone')).toBe(0);
    expect(storeCount(w, 'earth', 'stone') + tubeInTransit(w, 'earth', 'stone')).toBe(100);
    expect(storeCount(w, 'earth', 'stone')).toBeGreaterThanOrEqual(60);
    void t1;
  });

  it('balloon hops: with Hot Air Balloons and a balloon, hop across the home island', () => {
    const w = world();
    expect(travelOptions(w).some((o) => o.id.startsWith('hop:'))).toBe(false);
    know(w, 'hot_air_balloon');
    const hop = () => travelOptions(w).find((o) => o.id === 'hop:oil_seep')!;
    expect(hop().ok).toBe(false);
    debug.give(w, 'hot_air_balloon', 1);
    expect(hop().ok).toBe(true);
    must(apply(w, { type: 'travel', to: 'hop:oil_seep' }));
    const M = mapOf(w)!;
    const p = w.state.player;
    expect(M.tileTypes[M.tiles[Math.floor(p.z) * M.width + Math.floor(p.x)]!]).toContain('crude_oil');
  });
});

describe('the Guide for the planets', () => {
  it('mars.1 "land on Mars": research the drive, fill the store, build the Pathfinder at the pad, launch, land', () => {
    const w = createWorld({ seed: 5, settings: { story: true, storms: false, combat: false } });
    w.state.travel = { sailed: {}, flown: { moon: true } };
    w.state.story.done['9.9'] = true;
    must(jumpToChapter(w, 'mars.1'));
    w.state.story.tracks['main']!.done = true; // the Guide follows the main track first
    // everything up to the space age is researched (the Launch Pad, the Stellar Map ...), but not the methalox drive
    for (const t of w.db.techs.values()) if ((t.arc ?? 1) <= 10 && t.id !== 'methalox_engines') w.state.research.done[t.id] = true;
    w.rt.modsDirty = true;
    const seen: string[] = [];
    for (let i = 0; i < 12 && w.state.player.world !== 'mars'; i++) {
      const s = nextStep(w);
      if (!s || s.chapterId !== 'mars.1') break;
      seen.push(s.how);
      if (!w.state.research.done['methalox_engines']) {
        // the Guide plans the research (science first); the test researches it outright
        expect((s.plan ?? []).some((p) => /^Research/.test(p.text))).toBe(true);
        know(w, 'methalox_engines');
      }
      else if (!w.state.buildings.some((b) => b.id === 'launch_pad')) {
        // the Guide plans the pad (its parts, then place it); the test places one
        expect((s.plan ?? []).some((p) => p.text === 'Place the Launch Pad')).toBe(true);
        put(w, 'launch_pad');
      }
      else if (legStatus(w, 'earth')!.cost.some((c) => c.have < c.need) && !sp(w).rockets['earth']) {
        // the Guide plans the missing parts (crafting chains); the test fills the store instead
        expect(s.plan?.length ?? 0).toBeGreaterThan(0);
        for (const c of legStatus(w, 'earth')!.cost) debug.addToStore(w, c.item, c.need);
      } else if (s.act?.kind === 'rocket') {
        // from another area of Earth the Guide goes back to the pad rather than build a second one
        enterArea(w, 'america');
        expect(nextStep(w)!.act).toMatchObject({ kind: 'travel', to: 'earth' });
        enterArea(w, 'earth');
        must(apply(w, { type: 'buildRocket', uid: s.act.uid }));
      } else if (s.act?.kind === 'launch') {
        must(apply(w, { type: 'launch', to: s.act.to }));
        expect(flyCourse(w, 600)).toBe('land');
      } else break;
    }
    if (w.state.player.world !== 'mars') console.log(seen.join('\n'));
    expect(seen.join(' | ') + ' @ ' + w.state.player.world).toMatch(/Pathfinder.* @ mars$/);
    expect(w.state.story.tracks['mars']!.prog[0]).toBe(1);
    // the landmark objective walks to it on Mars (by its name); from Earth the Guide sends you back first
    const T = w.state.story.tracks['mars']!;
    const objs = w.db.chapters.get('mars.1')!.objectives;
    const ri = objs.findIndex((o) => o.kind === 'reach');
    for (let i = 0; i < ri; i++) T.prog[i] = objs[i]!.n ?? 1;
    const r = nextStep(w)!;
    expect(r.kind).toBe('reach');
    expect(r.find).toEqual({ landmark: 'ice_scarp' });
    expect(r.label).not.toBe('ice_scarp');
    enterArea(w, 'earth');
    // ... the trip waits on a Transfer Rocket: the Guide plans one
    const tr = nextStep(w)!;
    expect(tr.how).toMatch(/Transfer Rocket/);
    expect(tr.plan?.length ?? 0).toBeGreaterThan(0);
    debug.give(w, 'transfer_rocket', 1);
    expect(nextStep(w)!.act).toMatchObject({ kind: 'travel', to: 'mars' });
  });
});

describe('the Guide for cargo routes', () => {
  it('mars.2 "open a cargo route to Mars": ports on both worlds, a Cargo Ship in the store, then the route', () => {
    const w = createWorld({ seed: 5, settings: { story: true, storms: false, combat: false } });
    w.state.travel = { sailed: {}, flown: { moon: true, mars: true } };
    for (const t of w.db.techs.values()) if ((t.arc ?? 1) <= 11) w.state.research.done[t.id] = true;
    w.rt.modsDirty = true;
    must(jumpToChapter(w, 'mars.2'));
    w.state.story.tracks['main']!.done = true;
    const ch = w.db.chapters.get('mars.2')!;
    const ri = ch.objectives.findIndex((o) => o.kind === 'route');
    const T = w.state.story.tracks['mars']!;
    for (let i = 0; i < ri; i++) T.prog[i] = ch.objectives[i]!.n ?? 1;
    const step = () => nextStep(w)!;
    expect(step().index).toBe(ri);
    // a Cargo Port here (Earth), then one on Mars
    expect((step().plan ?? []).some((p) => p.text === 'Place the Cargo Port')).toBe(true);
    put(w, 'cargo_port');
    // the quick trips: a Launch Pad on each world and Transfer Rockets
    put(w, 'launch_pad');
    debug.give(w, 'transfer_rocket', 2);
    expect(step().act).toMatchObject({ kind: 'travel', to: 'mars' });
    must(apply(w, { type: 'travel', to: 'mars' }));
    put(w, 'cargo_port');
    put(w, 'launch_pad');
    // the ship waits in Earth's store
    expect(step().act).toMatchObject({ kind: 'travel', to: 'earth' });
    must(apply(w, { type: 'travel', to: 'earth' }));
    debug.give(w, 'cargo_ship', 1);
    expect(step().act).toMatchObject({ kind: 'storePut', item: 'cargo_ship' });
    must(apply(w, { type: 'storePut', item: 'cargo_ship', n: 1 }));
    const a = step().act!;
    expect(a).toMatchObject({ kind: 'route', from: 'earth', to: 'mars' });
    if (a.kind !== 'route') throw new Error('route');
    must(apply(w, { type: 'routeCreate', from: a.from, to: a.to, item: a.item }));
    stepSeconds(w, 2);
    expect(T.prog[ri]).toBe(1);
  });
});

describe('the Guide for planet fights', () => {
  it('a defeat objective of a planet chapter sends the player to that world first', () => {
    const w = createWorld({ seed: 5, settings: { story: true, storms: false, combat: true } });
    w.state.travel = { sailed: {}, flown: { moon: true, mars: true } };
    for (const t of w.db.techs.values()) if ((t.arc ?? 1) <= 11) w.state.research.done[t.id] = true;
    w.rt.modsDirty = true;
    must(jumpToChapter(w, 'mars.1'));
    w.state.story.tracks['main']!.done = true;
    const objs = w.db.chapters.get('mars.1')!.objectives;
    const di = objs.findIndex((o) => o.kind === 'defeat');
    const T = w.state.story.tracks['mars']!;
    // (counted objectives are recounted from the world on every check: mark the earlier ones done each time)
    const upTo = () => {
      for (let i = 0; i < di; i++) T.prog[i] = objs[i]!.n ?? 1;
    };
    put(w, 'launch_pad');
    debug.give(w, 'transfer_rocket', 1);
    upTo();
    const s = nextStep(w)!;
    expect(s.kind).toBe('defeat');
    expect(s.act).toMatchObject({ kind: 'travel', to: 'mars' });
    must(apply(w, { type: 'travel', to: 'mars' }));
    upTo();
    expect(nextStep(w)!.kind).toBe('defeat');
    expect(nextStep(w)!.act?.kind).not.toBe('travel');
  });
});

describe('the Guide for bosses abroad', () => {
  it('7.3 Halden: the Guide sends the player to the boss\'s own area first, then marks its landmark', () => {
    const w = createWorld({ seed: 5, settings: { story: true, storms: false, combat: true } });
    w.state.travel = { sailed: { cinderkeep: true, america: true, amazon: true }, flown: { america: true, amazon: true } };
    for (const f of ['sea_travel', 'air_travel']) w.state.story.flags[f] = true;
    debug.addToStore(w, 'lodestar', 1);
    debug.addToStore(w, 'airplane', 1);
    w.rt.modsDirty = true;
    must(jumpToChapter(w, '7.3'));
    const s = nextStep(w)!;
    expect(s.kind).toBe('defeat');
    const where = bossWhere(w, 'halden')!;
    expect(where.area).not.toBe('earth');
    expect(s.act).toMatchObject({ kind: 'travel', to: where.area });
    must(apply(w, { type: 'travel', to: where.area }));
    const t = nextStep(w)!;
    expect(t.act?.kind).not.toBe('travel');
    expect(t.find).toBeDefined();
  });
});
