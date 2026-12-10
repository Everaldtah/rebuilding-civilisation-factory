// Prebuilt worlds for screenshots and measurements (URL ?demo=1 and ?bench=N). They use only sim commands and the
// sim's sandbox helpers (debug.give / putOnBelt / research / addToStore), never internal state.
import {
  createWorld, debug, generateMap, insert, movePlayer, place, setRecipe, startResearch, type MapSpec, type World,
} from '../sim/index';

function must<T>(r: { ok: true; value: T } | { ok: false; error: string }, what: string): T | undefined {
  if (r.ok) return r.value;
  console.warn(`[demo] ${what}: ${r.error}`);
  return undefined;
}

/** The generated island with the camp surroundings cleared and a small forest stand to the west. */
function demoMap(seed: number): MapSpec {
  const spec = generateMap({ seed });
  const { width } = spec;
  const inRect = (x: number, z: number) => x >= 26 && x <= 54 && z >= 30 && z <= 58;
  spec.nodes = spec.nodes.filter((n) => !inRect(n.cx, n.cz));
  for (let z = 30; z <= 58; z++) {
    for (let x = 26; x <= 54; x++) {
      const c = spec.cells[z * width + x]!;
      if (c[0] !== 'ground') continue;
      spec.cells[z * width + x] = c.filter((t) => t === 'ground' || t.startsWith('deposit:'));
    }
  }
  // a stand of trees just west of the works
  for (let z = 33; z <= 47; z++) {
    for (let x = 19; x <= 25; x++) {
      const c = spec.cells[z * width + x]!;
      if (c[0] !== 'ground') continue;
      if (!c.includes('forest')) c.push('forest');
      const h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
      if (h - Math.floor(h) < 0.5 && !spec.nodes.some((n) => n.cx === x && n.cz === z)) spec.nodes.push({ kind: 'tree', cx: x, cz: z });
    }
  }
  // a few rocks and fibre plants by the path
  for (const [kind, x, z] of [['rock', 30, 50], ['rock', 31, 52], ['fiber', 50, 40], ['fiber', 51, 42], ['rock', 52, 56]] as const) {
    spec.nodes.push({ kind, cx: x, cz: z });
  }
  return spec;
}

const DEMO_BUILDINGS = [
  'stone_quarry', 'log_belt', 'wooden_chest', 'wooden_inserter', 'workbench', 'iron_inserter', 'assembler_2',
  'research_bench', 'steam_engine', 'wooden_pole', 'campfire', 'kiln', 'loom',
];

/**
 * A small working factory by the camp: a stone quarry feeding a belt to the storehouse, wood fed onto it from a chest,
 * inserters into a workbench (stone blocks) and a powered assembler (primitive notes) whose output an inserter hands
 * to a research bench, a steam engine on poles, three fuel-less machines fed from chests, a closed belt loop carrying
 * mixed items, and research running.
 */
export function buildDemo(seed = 7): World {
  const w = createWorld({ map: demoMap(seed), seed, arc: 4, settings: { story: false, storms: false } });
  for (const id of DEMO_BUILDINGS) debug.give(w, id, 80);
  debug.give(w, 'wood', 4000);
  debug.give(w, 'fiber', 2000);
  debug.give(w, 'stone', 500);
  // everything up to arc 4 is known except the first two techs, which the bench researches live
  for (const t of w.db.techList) if (t.arc <= 4 && t.id !== 'stone_tools' && t.id !== 'woodworking') debug.research(w, t.id);
  const P = (id: string, cx: number, cz: number, rot = 0) => must(place(w, id, cx, cz, rot), `place ${id} ${cx},${cz}`);
  const belt = (x0: number, z0: number, x1: number, z1: number, rot: number) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0));
    const sx = Math.sign(x1 - x0);
    const sz = Math.sign(z1 - z0);
    const out: string[] = [];
    for (let i = 0; i <= n; i++) {
      const u = P('log_belt', x0 + sx * i, z0 + sz * i, rot);
      if (u) out.push(u);
    }
    return out;
  };
  // quarry -> main belt -> storehouse
  P('stone_quarry', 38, 38);
  belt(40, 38, 40, 47, 0);
  const c1 = P('wooden_chest', 42, 39);
  if (c1) must(insert(w, c1, 'wood', 400), 'fill wood chest');
  P('wooden_inserter', 41, 39, 3);
  // west: workbench making stone blocks, output belt round to the storehouse
  P('wooden_inserter', 39, 43, 3);
  const wb = P('workbench', 37, 42);
  if (wb) must(setRecipe(w, wb, 'stone_block'), 'workbench recipe');
  P('wooden_inserter', 36, 43, 3);
  belt(35, 43, 35, 47, 0);
  belt(35, 48, 39, 48, 1);
  // east: powered assembler making notes for the research bench
  P('iron_inserter', 41, 44, 1);
  const asm = P('assembler_2', 42, 43);
  if (asm) must(setRecipe(w, asm, 'primitive_notes'), 'assembler recipe');
  P('iron_inserter', 45, 44, 1);
  P('research_bench', 46, 43);
  // power
  const eng = P('steam_engine', 46, 36);
  if (eng) must(insert(w, eng, 'wood', 10), 'engine fuel');
  P('wooden_inserter', 49, 37, 3);
  const c2 = P('wooden_chest', 50, 37);
  if (c2) must(insert(w, c2, 'wood', 400), 'fuel chest');
  P('wooden_pole', 45, 40);
  P('wooden_pole', 42, 46);
  // fuel-less machines fed from chests
  const feed = (machine: string, recipe: string, item: string, mx: number, mz: number, chest: [number, number], ins: [number, number, number],
    outIns: [number, number, number], outChest: [number, number]) => {
    const c = P('wooden_chest', chest[0], chest[1]);
    if (c) must(insert(w, c, item, 400), `fill ${item}`);
    P('wooden_inserter', ins[0], ins[1], ins[2]);
    const m = P(machine, mx, mz);
    if (m) must(setRecipe(w, m, recipe), `${machine} recipe`);
    P('wooden_inserter', outIns[0], outIns[1], outIns[2]);
    P('wooden_chest', outChest[0], outChest[1]);
  };
  feed('campfire', 'campfire_charcoal', 'wood', 37, 53, [35, 53], [36, 53, 1], [38, 53, 1], [39, 53]);
  feed('kiln', 'charcoal', 'wood', 41, 52, [41, 55], [41, 54, 2], [43, 52, 1], [44, 52]);
  feed('loom', 'cloth', 'fiber', 46, 52, [46, 55], [46, 54, 2], [48, 52, 1], [49, 52]);
  // a closed belt loop with mixed items: all four directions and four corners
  const loop = [
    ...belt(28, 40, 32, 40, 1), ...belt(33, 40, 33, 44, 0), ...belt(33, 45, 29, 45, 3), ...belt(28, 45, 28, 41, 2),
  ];
  const mix = ['wood', 'stone', 'fiber', 'rope', 'clay_pot', 'charcoal', 'cloth', 'primitive_notes'];
  loop.forEach((uid, i) => {
    if (i % 2 === 0) must(debug.putOnBelt(w, uid, mix[(i / 2) % mix.length]!), 'loop item');
  });
  // research: kits in the store plus the assembler's notes
  debug.addToStore(w, 'primitive_notes', 40);
  must(startResearch(w, 'woodworking'), 'research');
  must(movePlayer(w, 44.5, 50.6), 'player');
  return w;
}

/**
 * A render benchmark: `n` x `n` blocks of 8 x 8 cells, each a 20-belt loop with items, two inserters, two chests and
 * a workbench (25 buildings per block; n = 11 gives about 3000 buildings and 1200 belt items).
 */
export function buildBench(n = 11): World {
  const size = Math.max(16, n * 8 + 8);
  const cells: string[][] = Array.from({ length: size * size }, () => ['ground']);
  const spec: MapSpec = { width: size, height: size, cells, nodes: [], storehouse: [1, size - 4] };
  const w = createWorld({ map: spec, seed: 3, arc: 4, settings: { story: false, storms: false } });
  for (const id of ['log_belt', 'wooden_inserter', 'wooden_chest', 'workbench']) debug.give(w, id, 100000);
  debug.give(w, 'stone', 1e6);
  const items = ['stone', 'wood', 'fiber', 'rope', 'clay_pot', 'charcoal'];
  for (let by = 0; by < n; by++) {
    for (let bx = 0; bx < n; bx++) {
      const x0 = 4 + bx * 8;
      const z0 = 2 + by * 8;
      const uids: string[] = [];
      const add = (x: number, z: number, rot: number) => {
        const r = place(w, 'log_belt', x, z, rot);
        if (r.ok) uids.push(r.value);
      };
      for (let x = x0; x < x0 + 5; x++) add(x, z0, 1);
      for (let z = z0; z < z0 + 5; z++) add(x0 + 5, z, 0);
      for (let x = x0 + 5; x > x0; x--) add(x, z0 + 5, 3);
      for (let z = z0 + 5; z > z0; z--) add(x0, z, 2);
      uids.forEach((u, i) => {
        if (i % 2 === 0) debug.putOnBelt(w, u, items[(i + bx + by) % items.length]!);
      });
      place(w, 'wooden_inserter', x0 + 1, z0 + 1, 0);
      place(w, 'wooden_chest', x0 + 1, z0 + 2, 0);
      const c = place(w, 'wooden_chest', x0 + 4, z0 + 3, 0);
      if (c.ok) insert(w, c.value, 'stone', 400);
      place(w, 'wooden_inserter', x0 + 4, z0 + 4, 0);
      place(w, 'workbench', x0 + 2, z0 + 2, 0);
    }
  }
  movePlayer(w, size / 2, size / 2);
  return w;
}
