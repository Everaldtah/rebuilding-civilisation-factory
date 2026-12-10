import { describe, expect, it } from 'vitest';
import {
  apply, Blueprint, bpList, cancelCraft, craft, debug, deconView, drainEvents, getBuilding, ghostsView, insert,
  loadFromJson, logisticsView, machineInfo, mapFromAscii, nearKind, portInfo, powerView, robotsView, saveToJson, sell,
  setFilter, setLimit, setRecipe, startResearch, step, stepSeconds, storeCount, undo, type SimEvent, type World,
} from '../src/sim/index';
import { buildDb } from '../src/sim/db';
import { nearStore } from '../src/sim/inventory';
import { build, flat, must, testWorld } from './helpers';

const db = (w: World) => buildDb(w.db.data);

function events(w: World, type: SimEvent['type']): SimEvent[] {
  return drainEvents(w).filter((e) => e.type === type);
}

// ------------------------------------------------------------------------------------------------ codec
describe('blueprint codes (Shared/Blueprint)', () => {
  it('encode / decode round-trips names, settings and limits, and checks the checksum', () => {
    const w = testWorld();
    const bp = {
      name: 'Smelter row \u2713', w: 4, d: 2,
      list: [
        { id: 'workbench', dx: 0, dz: 0, rot: 0, recipe: 'primitive_notes' },
        { id: 'wooden_inserter', dx: 3, dz: 1, rot: 1, filter: 'wood', limit: { n: 30, item: 'wood' } },
      ],
    };
    const code = Blueprint.encode(bp);
    expect(code.startsWith('DSBP1:')).toBe(true);
    const back = Blueprint.decode(db(w), code);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.bp.name).toBe('Smelter row \u2713');
    expect(back.bp.list).toEqual(bp.list);
    // whitespace from pasting is ignored; a changed character fails the checksum
    expect(Blueprint.decode(db(w), code.slice(0, 20) + '\n ' + code.slice(20)).ok).toBe(true);
    const bad = code.slice(0, -1) + (code.endsWith('0') ? '1' : '0');
    expect(Blueprint.decode(db(w), bad)).toEqual({ ok: false, error: 'That code is damaged or incomplete (checksum mismatch)' });
    expect(Blueprint.decode(db(w), 'hello')).toEqual({ ok: false, error: "That isn't a blueprint code (it should start with DSBP1:)" });
    expect(Blueprint.decode(db(w), '')).toEqual({ ok: false, error: 'Paste a blueprint code' });
    expect(Blueprint.decode(db(w), code.replace('DSBP1', 'DSBP2'))).toEqual({ ok: false, error: 'That code comes from a newer version of the game' });
  });

  it('transform: quarter turns and the mirror move anchors and turns like the source', () => {
    const w = testWorld();
    // any non-square building, a x b at turn 0, in a blueprint one cell wider than it
    const ns = [...w.db.buildings.values()].find((d) => d.size[0] !== d.size[1] && !d.protected)!;
    const [a, b] = ns.size;
    const bp = { w: a + 1, d: b, list: [{ id: ns.id, dx: 0, dz: 0, rot: 0 }] };
    const r0 = Blueprint.transform(db(w), bp, 0)[0]!;
    expect([r0.ax, r0.az, r0.w, r0.d, r0.rot]).toEqual([0, 0, a, b, 0]);
    // one turn: (ax, az, w, d) = (az, W - ax - w, d, w)
    const r1 = Blueprint.transform(db(w), bp, 1)[0]!;
    expect([r1.ax, r1.az, r1.w, r1.d, r1.rot]).toEqual([0, 1, b, a, 1]);
    // mirror: ax = W - ax - w; turns 1 and 3 swap
    const f = Blueprint.transform(db(w), bp, 0, true)[0]!;
    expect([f.ax, f.az, f.rot]).toEqual([1, 0, 0]);
    const odd = Blueprint.transform(db(w), { w: b, d: a, list: [{ id: ns.id, dx: 0, dz: 0, rot: 1 }] }, 0, true)[0]!;
    expect(odd.rot).toBe(3);
    expect(Blueprint.size(bp, 1)).toEqual([b, a + 1]);
  });

  it('sanitize drops unknown and protected buildings; cleanText caps by bytes', () => {
    const w = testWorld();
    const [bp, skipped] = Blueprint.sanitize(db(w), {
      w: 5, d: 5, list: [{ id: 'storehouse', dx: 0, dz: 0, rot: 0 }, { id: 'nope', dx: 1, dz: 1, rot: 0 }, { id: 'wooden_chest', dx: 2, dz: 2, rot: 0 }],
    });
    expect(skipped).toBe(2);
    expect(bp.list.map((e) => e.id)).toEqual(['wooden_chest']);
    expect(Blueprint.cleanText('  a\u0001b\n\n c  ', 32)).toBe('a b c');
    expect(Blueprint.cleanText('\u00e9\u00e9\u00e9\u00e9\u00e9', 5)).toBe('\u00e9\u00e9');
  });
});

// ------------------------------------------------------------------------------------------------ libraries + ghosts
function bpWorld(): World {
  const w = testWorld({ map: flat(40, 30) });
  debug.research(w, 'blueprint_logbook');
  return w;
}

describe('Blueprint Logbook', () => {
  it('needs the tech; announces it on research', () => {
    const w = testWorld({ map: flat(40, 30) });
    expect(apply(w, { type: 'bpCopy', x1: 0, z1: 0, x2: 5, z2: 5 })).toEqual({ ok: false, error: 'Research the Blueprint Logbook first' });
    drainEvents(w);
    debug.research(w, 'blueprint_logbook');
    const notes = events(w, 'notify').map((e) => (e as { text: string }).text);
    expect(notes.some((t) => t.startsWith('Blueprint Logbook unlocked!'))).toBe(true);
  });

  it('copy -> paste stamps ghosts (rotated / mirrored); E builds one from the backpack with its recipe', () => {
    const w = bpWorld();
    const bench = build(w, 'workbench', 10, 10);
    must(setRecipe(w, bench, 'primitive_notes'));
    build(w, 'wooden_chest', 13, 10);
    const copy = must(apply(w, { type: 'bpCopy', x1: 9, z1: 9, x2: 14, z2: 12 })) as { count: number; how: string; code: string };
    expect(copy.count).toBe(2);
    expect(copy.how).toBe('copy');
    // the clipboard stamps where it fits; the copy over the original doesn't
    expect(apply(w, { type: 'bpPlace', lib: 'clip', cx: 10, cz: 10, rot: 0 })).toEqual({ ok: false, error: 'Nothing fits there' });
    const pl = must(apply(w, { type: 'bpPlace', lib: 'clip', cx: 10, cz: 20, rot: 0 })) as { placed: number; gids: string[] };
    expect(pl.placed).toBe(2);
    const gh = ghostsView(w);
    expect(gh.map((g) => [g.id, g.cx, g.cz])).toEqual([['workbench', 10, 20], ['wooden_chest', 13, 20]]);
    expect(gh[0]!.recipe).toBe('primitive_notes');
    // ghosts block another stamp on their cells
    expect(apply(w, { type: 'bpPlace', lib: 'clip', cx: 10, cz: 20, rot: 0 }).ok).toBe(false);
    // rotated stamp: the 4 x 2 area turns into 2 x 4
    const rot = must(apply(w, { type: 'bpPlace', lib: 'clip', cx: 30, cz: 5, rot: 1 })) as { placed: number };
    expect(rot.placed).toBe(2);
    // hand build: needs the item
    const gid = gh[0]!.gid;
    expect(apply(w, { type: 'ghostBuild', gid }).ok).toBe(false);
    debug.give(w, 'workbench', 1);
    const uid = must(apply(w, { type: 'ghostBuild', gid })) as string;
    expect(getBuilding(w, uid)!.recipe).toBe('primitive_notes');
    expect(ghostsView(w).find((g) => g.gid === gid)).toBeUndefined();
  });

  it('a building placed over a ghost replaces it and takes its settings (sweep, once a second)', () => {
    const w = bpWorld();
    const bench = build(w, 'workbench', 10, 10);
    must(setRecipe(w, bench, 'primitive_notes'));
    must(apply(w, { type: 'bpCopy', x1: 10, z1: 10, x2: 10, z2: 10 }));
    must(apply(w, { type: 'bpPlace', lib: 'clip', cx: 20, cz: 20, rot: 0 }));
    step(w, 5); // the first sweep only records where it starts
    const uid = build(w, 'workbench', 20, 20);
    step(w, 5);
    expect(ghostsView(w)).toEqual([]);
    expect(getBuilding(w, uid)!.recipe).toBe('primitive_notes');
  });

  it('cut without Construction Bots picks the buildings up; Ctrl+Z puts them back', () => {
    const w = bpWorld();
    build(w, 'wooden_chest', 5, 5);
    build(w, 'wooden_chest', 6, 5);
    const r = must(apply(w, { type: 'bpCopy', x1: 4, z1: 4, x2: 7, z2: 6, cut: true })) as { cut: number; how: string };
    expect(r).toMatchObject({ cut: 2, how: 'picked' });
    expect(w.state.player.bag['wooden_chest']).toBe(2);
    expect(must(undo(w))).toBe('cut');
    expect(w.state.player.bag['wooden_chest'] ?? 0).toBe(0);
    expect(w.state.buildings.filter((b) => b.id === 'wooden_chest').length).toBe(2);
  });

  it('libraries: save, rename, book, duplicate, export / import, list', () => {
    const w = bpWorld();
    build(w, 'wooden_chest', 5, 5);
    expect(apply(w, { type: 'bpSave', name: '   ', x1: 4, z1: 4, x2: 6, z2: 6 })).toEqual({ ok: false, error: 'Name it (1-32 letters)' });
    expect(apply(w, { type: 'bpSave', name: '##', x1: 4, z1: 4, x2: 6, z2: 6 })).toEqual({ ok: false, error: "That name isn't allowed: pick another" });
    expect(must(apply(w, { type: 'bpSave', name: 'Chest', x1: 4, z1: 4, x2: 6, z2: 6 }))).toEqual({ name: 'Chest', count: 1, lib: 'kingdom' });
    expect(must(apply(w, { type: 'bpDup', lib: 'kingdom', name: 'Chest' }))).toEqual({ name: 'Chest copy', lib: 'kingdom' });
    expect(must(apply(w, { type: 'bpDup', lib: 'kingdom', name: 'Chest', toLib: 'personal' }))).toEqual({ name: 'Chest', lib: 'personal' });
    expect(must(apply(w, { type: 'bpDup', lib: 'kingdom', name: 'Chest', toLib: 'personal' }))).toEqual({ name: 'Chest (2)', lib: 'personal' });
    expect(must(apply(w, { type: 'bpRename', lib: 'personal', name: 'Chest (2)', to: 'Store row' }))).toBe('Store row');
    expect(must(apply(w, { type: 'bpBook', lib: 'personal', name: 'Store row', book: 'Storage' }))).toBe('Storage');
    const code = must(apply(w, { type: 'bpExport', lib: 'kingdom', name: 'Chest' })) as string;
    const imp = must(apply(w, { type: 'bpImport', code })) as { lib: string; name: string };
    expect(imp).toMatchObject({ lib: 'personal', name: 'Chest (2)' });
    expect(apply(w, { type: 'bpImport', code: 'DSBP1:zz:x' }).ok).toBe(false);
    expect(bpList(w).map((e) => `${e.lib}:${e.name}${e.book ? `@${e.book}` : ''}`)).toEqual([
      'kingdom:Chest', 'kingdom:Chest copy', 'personal:Chest', 'personal:Chest (2)', 'personal:Store row@Storage',
    ]);
    must(apply(w, { type: 'bpDelete', lib: 'kingdom', name: 'Chest copy' }));
    expect(logisticsView(w).blueprints.map((b) => b.name)).toEqual(['Chest']);
    // a page stamps like any other
    expect((must(apply(w, { type: 'bpPlace', lib: 'personal', name: 'Store row', cx: 20, cz: 20, rot: 0 })) as { placed: number }).placed).toBe(1);
  });
});

// ------------------------------------------------------------------------------------------------ drone hubs
/** A powered Drone Hub (solar array beside it) and the logistics flag. */
function hubWorld(): { w: World; hub: string } {
  const w = testWorld({ map: flat(48, 32) });
  debug.research(w, 'logistics_drones');
  build(w, 'solar_array', 10, 10);
  const hub = build(w, 'drone_hub', 13, 10);
  return { w, hub };
}

describe('Drone Hub logistics', () => {
  it('drones fill a machine from the store and fly its outputs back', () => {
    const { w, hub } = hubWorld();
    debug.addToStore(w, 'wood', 50);
    debug.addToStore(w, 'stone', 50);
    const bench = build(w, 'workbench', 20, 12);
    must(setRecipe(w, bench, 'primitive_notes'));
    stepSeconds(w, 1);
    expect(machineInfo(w, bench)!.served).toBe(hub);
    const b = getBuilding(w, bench)!;
    const r = w.db.recipes.get('primitive_notes')!;
    for (const [item, need] of Object.entries(r.ins)) expect(b.inp[item]).toBe(need * 2);
    const hops = events(w, 'drone');
    expect(hops.length).toBeGreaterThan(0);
    expect(hops.length).toBeLessThanOrEqual(12);
    stepSeconds(w, 30);
    expect(storeCount(w, 'earth', 'primitive_notes')).toBeGreaterThan(0);
    expect(b.out['primitive_notes'] ?? 0).toBe(0);
  });

  it('out of range, unpowered or without the tech nothing moves', () => {
    const w = testWorld({ map: flat(60, 32) });
    debug.addToStore(w, 'wood', 50);
    debug.addToStore(w, 'stone', 50);
    build(w, 'solar_array', 10, 10);
    build(w, 'drone_hub', 13, 10);
    const bench = build(w, 'workbench', 20, 12);
    must(setRecipe(w, bench, 'primitive_notes'));
    stepSeconds(w, 3);
    expect(getBuilding(w, bench)!.inp).toEqual({}); // no logistics flag
    debug.research(w, 'logistics_drones');
    const far = build(w, 'workbench', 50, 12); // 36 cells away: out of the 24-cell square
    must(setRecipe(w, far, 'primitive_notes'));
    stepSeconds(w, 6);
    expect(Object.keys(getBuilding(w, bench)!.inp).length).toBeGreaterThan(0);
    expect(getBuilding(w, far)!.inp).toEqual({});
    expect(machineInfo(w, far)!.served).toBeUndefined();
  });

  it('labs get the kits of the current research; fuelled generators their fuel', () => {
    const { w } = hubWorld();
    debug.addToStore(w, 'primitive_notes', 20);
    debug.addToStore(w, 'wood', 30);
    debug.research(w, 'stone_tools');
    must(startResearch(w, 'woodworking'));
    const lab = build(w, 'research_bench', 18, 6);
    const engine = build(w, 'steam_engine', 18, 14);
    stepSeconds(w, 1);
    // 12 moves this second: 4 kits, then 8 wood (the budget is shared round the hub's list)
    expect(getBuilding(w, lab)!.inp['primitive_notes']).toBe(4);
    expect(getBuilding(w, engine)!.fuel['wood']).toBe(8);
    stepSeconds(w, 1);
    expect(getBuilding(w, engine)!.fuel['wood']).toBeGreaterThanOrEqual(9);
  });

  it('a hub moves drones x 1.5 items a second', () => {
    const { w } = hubWorld();
    debug.addToStore(w, 'wood', 500);
    debug.addToStore(w, 'stone', 500);
    const benches: string[] = [];
    for (let i = 0; i < 8; i++) {
      const b = build(w, 'workbench', 17 + (i % 4) * 3, 14 + Math.floor(i / 4) * 3);
      must(setRecipe(w, b, 'primitive_notes'));
      benches.push(b);
    }
    stepSeconds(w, 1);
    let moved = 0;
    for (const uid of benches) for (const n of Object.values(getBuilding(w, uid)!.inp)) moved += n;
    expect(moved).toBe(12); // 8 drones x 1.5 = 12 moves in the first second
  });
});

// ------------------------------------------------------------------------------------------------ roboports
/** A Roboport (4x4) powered by two solar arrays, Construction Bots researched, robots in the store. */
function portWorld(map = flat(70, 50)): { w: World; port: string } {
  const w = testWorld({ map });
  debug.research(w, 'logistics_drones');
  debug.research(w, 'construction_drones');
  build(w, 'solar_array', 10, 20);
  build(w, 'solar_array', 10, 23);
  const port = build(w, 'roboport', 13, 20);
  debug.addToStore(w, 'construction_bot', 10);
  debug.addToStore(w, 'logistic_bot', 4);
  return { w, port };
}

describe('Roboports and construction robots', () => {
  it('a roboport docks robots from the store, 5 a second, up to its target', () => {
    const { w, port } = portWorld();
    stepSeconds(w, 1);
    expect(getBuilding(w, port)!.inp['construction_bot']).toBe(5);
    stepSeconds(w, 2);
    const info = portInfo(w, port)!;
    expect(info.bots.construction).toMatchObject({ owned: 10, docked: 10, slots: 25 });
    expect(info.bots.logistic.owned).toBe(4);
    must(apply(w, { type: 'portTarget', uid: port, kind: 'construction', n: 6 }));
    stepSeconds(w, 1);
    expect(getBuilding(w, port)!.inp['construction_bot']).toBe(6);
    expect(storeCount(w, 'earth', 'construction_bot')).toBe(4);
  });

  it('construction robots build ghosts from the store, then fly home', () => {
    const { w } = portWorld();
    debug.addToStore(w, 'wooden_chest', 2);
    stepSeconds(w, 2);
    must(apply(w, { type: 'ghost', id: 'wooden_chest', cx: 30, cz: 30, rot: 0 }));
    must(apply(w, { type: 'ghost', id: 'wooden_chest', cx: 32, cz: 30, rot: 0 }));
    // a ghost with nothing in the store waits ("missing materials")
    must(apply(w, { type: 'ghost', id: 'workbench', cx: 36, cz: 30, rot: 0 }));
    expect(ghostsView(w).find((g) => g.id === 'workbench')!.missing).toBe(true);
    drainEvents(w);
    stepSeconds(w, 1);
    expect(robotsView(w).length).toBe(2);
    stepSeconds(w, 8);
    const built = events(w, 'botbuild');
    expect(built.length).toBe(2);
    expect(storeCount(w, 'earth', 'wooden_chest')).toBe(0);
    expect(ghostsView(w).map((g) => g.id)).toEqual(['workbench']);
    stepSeconds(w, 10);
    expect(robotsView(w).length).toBe(0);
    expect(logisticsView(w).bots.construction).toMatchObject({ total: 10, busy: 0 });
  });

  it('marked buildings and trees are taken down into a Bot Crate, else the store', () => {
    const map = flat(70, 50);
    map[30] = '.'.repeat(40) + 'TTT' + '.'.repeat(27);
    const { w } = portWorld(map);
    const chest = build(w, 'wooden_chest', 30, 30);
    debug.give(w, 'stone', 5);
    must(insert(w, chest, 'stone', 5));
    stepSeconds(w, 2);
    must(apply(w, { type: 'deconMark', x1: 29, z1: 29, x2: 31, z2: 31 }));
    expect(deconView(w).uids).toEqual([chest]);
    stepSeconds(w, 10);
    expect(getBuilding(w, chest)).toBeUndefined();
    expect(storeCount(w, 'earth', 'wooden_chest')).toBe(1);
    expect(storeCount(w, 'earth', 'stone')).toBe(5);
    // with a Bot Crate in range the loot goes there
    const crate = build(w, 'bot_crate', 25, 25);
    stepSeconds(w, 1);
    const trees = w.state.nodes.filter((n) => n.kind === 'tree');
    expect(trees.length).toBe(3);
    const r = must(apply(w, { type: 'deconMark', x1: 40, z1: 30, x2: 42, z2: 30 })) as { nodes: number };
    expect(r.nodes).toBe(3);
    stepSeconds(w, 15);
    expect(trees.every((n) => n.left === 0)).toBe(true);
    expect(getBuilding(w, crate)!.inp['wood']).toBeGreaterThan(0);
    expect(deconView(w).nodes).toEqual([]);
  });

  it('logistic robots keep a Request Crate stocked; they serve machines in the logistic area', () => {
    const { w } = portWorld();
    debug.addToStore(w, 'stone', 100);
    debug.addToStore(w, 'wood', 100);
    const rc = build(w, 'request_crate', 20, 28);
    expect(apply(w, { type: 'insert', uid: rc })).toEqual({ ok: false, error: 'Pick the item this crate requests first' });
    must(setFilter(w, rc, 'stone'));
    must(setLimit(w, rc, 25));
    const bench = build(w, 'workbench', 22, 22);
    must(setRecipe(w, bench, 'primitive_notes'));
    stepSeconds(w, 20);
    expect(getBuilding(w, rc)!.inp['stone']).toBe(25);
    expect(machineInfo(w, bench)!.served).toMatch(/^net:/);
    expect(Object.keys(getBuilding(w, bench)!.inp).length).toBeGreaterThan(0);
  });

  it('charging pads draw 30 kW each; take pulls the docked robots out', () => {
    const { w, port } = portWorld();
    stepSeconds(w, 3);
    // drain every docked robot: they queue for the 4 pads
    for (const st of Object.values(w.state.logistics!.ports)) for (const b of st.dock.construction) b.e = 0.1;
    step(w, 2);
    const info = portInfo(w, port)!;
    expect(info.charging).toBe(4);
    const net = powerView(w).find((n) => n.consumers.includes(port))!;
    expect(net.use).toBe(80 + 4 * 30);
    expect(machineInfo(w, port)!.power.need).toBe(200);
    const before = w.state.player.bag['construction_bot'] ?? 0;
    const got = must(apply(w, { type: 'take', uid: port })) as number;
    expect(got).toBe(14);
    expect(w.state.player.bag['construction_bot']).toBe(before + 10);
  });

  it('a save mid-flight continues tick-identically', () => {
    const { w } = portWorld();
    debug.addToStore(w, 'wooden_chest', 6);
    stepSeconds(w, 3);
    for (let i = 0; i < 6; i++) must(apply(w, { type: 'ghost', id: 'wooden_chest', cx: 40 + i * 2, cz: 40, rot: 0 }));
    stepSeconds(w, 2.4);
    expect(robotsView(w).length).toBeGreaterThan(0);
    const w2 = loadFromJson(saveToJson(w));
    step(w, 60);
    step(w2, 60);
    expect(saveToJson(w2)).toEqual(saveToJson(w));
    expect(w.state.buildings.filter((b) => b.id === 'wooden_chest').length).toBe(6);
  });
});

// ------------------------------------------------------------------------------------------------ specials, undo, crafting
describe('home-world specials', () => {
  it('Market: sell from the backpack for Sols, with the market modifier', () => {
    const w = testWorld({ map: flat(40, 30) });
    debug.give(w, 'rope', 10);
    expect(sell(w, 'rope', 5)).toEqual({ ok: false, error: 'Go to a Market' });
    build(w, 'market', 20, 20);
    expect(sell(w, 'nope', 1)).toEqual({ ok: false, error: 'Nobody buys that' });
    expect(must(sell(w, 'rope', 4))).toBe(8);
    debug.research(w, 'capitalism'); // +10%
    expect(must(sell(w, 'rope', 6))).toBe(Math.floor(2 * 6 * 1.1));
    expect(w.state.player.sols).toBe(8 + 13);
    expect(sell(w, 'rope', 1)).toEqual({ ok: false, error: 'You have none' });
    // reach is checked when the sim enforces reach
    w.state.settings.enforceReach = true;
    w.state.player.x = 1;
    w.state.player.z = 1;
    debug.give(w, 'rope', 1);
    expect(nearKind(w, 'earth', 'market', 40)).toBe(false);
    expect(sell(w, 'rope', 1)).toEqual({ ok: false, error: 'Go to a Market' });
  });

  it('Radio Tower + Telephone: the store is in reach anywhere on its world', () => {
    const w = testWorld({ map: flat(80, 30), settings: { storeAlwaysNear: false } });
    w.state.player.x = 70;
    w.state.player.z = 20;
    expect(nearStore(w)).toBe(false);
    build(w, 'radio_tower', 40, 20);
    expect(nearStore(w)).toBe(false);
    debug.research(w, 'telephone');
    expect(nearStore(w)).toBe(true);
  });

  it('Clinic: a heal for the player standing near it every 2 s', () => {
    const w = testWorld({ map: flat(40, 30) });
    build(w, 'clinic', 10, 10);
    w.state.player.x = 12;
    w.state.player.z = 12;
    drainEvents(w);
    stepSeconds(w, 4);
    expect(events(w, 'heal').length).toBe(2);
    w.state.player.x = 35;
    stepSeconds(w, 4);
    expect(events(w, 'heal').length).toBe(0);
  });
});

describe('undo (port addition)', () => {
  it('place, remove and rotate undo in order', () => {
    const w = testWorld({ map: flat(40, 30) });
    debug.give(w, 'wooden_chest', 1);
    debug.give(w, 'wooden_inserter', 1);
    const chest = must(apply(w, { type: 'place', id: 'wooden_chest', cx: 5, cz: 5, rot: 0 })) as string;
    const ins = must(apply(w, { type: 'place', id: 'wooden_inserter', cx: 7, cz: 5, rot: 0 })) as string;
    must(apply(w, { type: 'rotate', uid: ins }));
    must(apply(w, { type: 'remove', uid: chest }));
    expect(must(undo(w))).toBe('remove Wooden Chest');
    expect(w.state.buildings.some((b) => b.id === 'wooden_chest' && b.cx === 5)).toBe(true);
    must(undo(w));
    expect(getBuilding(w, ins)!.rot).toBe(0);
    must(undo(w));
    expect(getBuilding(w, ins)).toBeUndefined();
    expect(w.state.player.bag['wooden_inserter']).toBe(1);
    must(undo(w));
    expect(undo(w)).toEqual({ ok: false, error: 'Nothing to undo' });
  });

  it('a stamp undoes as one step', () => {
    const w = bpWorld();
    build(w, 'wooden_chest', 5, 5);
    build(w, 'wooden_chest', 7, 5);
    must(apply(w, { type: 'bpCopy', x1: 4, z1: 4, x2: 8, z2: 6 }));
    must(apply(w, { type: 'bpPlace', lib: 'clip', cx: 20, cz: 20, rot: 0 }));
    expect(ghostsView(w).length).toBe(2);
    must(undo(w));
    expect(ghostsView(w).length).toBe(0);
  });
});

describe('crafting queue cancel', () => {
  it('cancelling a queued entry refunds every craft in it (Crafting.cancel: n x e.n)', () => {
    const w = testWorld();
    debug.give(w, 'fiber', 30);
    must(craft(w, 'rope', 3));
    must(craft(w, 'rope', 2)); // merges into the same entry: 5 ropes
    expect(w.state.player.craft).toHaveLength(1);
    expect(w.state.player.craft[0]!.n).toBe(5);
    const per = w.db.recipes.get('rope')!.ins['fiber']!;
    expect(w.state.player.bag['fiber']).toBe(30 - 5 * per);
    must(cancelCraft(w, 0));
    expect(w.state.player.bag['fiber']).toBe(30);
    expect(w.state.player.craft).toHaveLength(0);
  });
});

void mapFromAscii;
