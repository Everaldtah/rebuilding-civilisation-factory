// The world grid: terrain + resource tags per cell, and the hand-gather nodes standing on it.
// Tags: terrain "ground" | "water" (first), then any of "forest", "brush", "deposit:<item>".
// Maps come from an ASCII picture (tests, hand-made scenarios) or from generateMap (a seeded procedural island).
import { rand, seedRng } from './rng';
import type { MapState } from './types';

export interface MapSpec {
  width: number;
  height: number;
  /** tags per cell, row-major (index = cz * width + cx) */
  cells: string[][];
  nodes: { kind: string; cx: number; cz: number }[];
  /** storehouse anchor cell (its min corner) */
  storehouse?: [number, number];
}

export interface LegendEntry {
  tags: string[];
  node?: string;
  storehouse?: boolean;
}

export const DEFAULT_LEGEND: Record<string, LegendEntry> = {
  '.': { tags: ['ground'] },
  '~': { tags: ['water'] },
  F: { tags: ['water'], node: 'fish' },
  T: { tags: ['ground', 'forest'], node: 'tree' },
  f: { tags: ['ground', 'forest'] },
  ',': { tags: ['ground', 'brush'], node: 'fiber' },
  b: { tags: ['ground', 'brush'] },
  R: { tags: ['ground'], node: 'rock' },
  S: { tags: ['ground', 'deposit:stone'] },
  I: { tags: ['ground', 'deposit:iron_sand'] },
  L: { tags: ['ground', 'deposit:salt'] },
  M: { tags: ['ground', 'deposit:malachite'] },
  U: { tags: ['ground', 'deposit:sulfur'] },
  O: { tags: ['ground', 'deposit:crude_oil'] },
  c: { tags: ['ground'], node: 'clay' },
  s: { tags: ['ground'], node: 'sand' },
  h: { tags: ['ground'], node: 'shells' },
  g: { tags: ['ground'], node: 'grapes' },
  e: { tags: ['ground'], node: 'berries' },
  u: { tags: ['ground'], node: 'sulfur' },
  m: { tags: ['ground'], node: 'malachite' },
  i: { tags: ['ground'], node: 'iron_sand' },
  a: { tags: ['ground'], node: 'salt' },
  G: { tags: ['ground'], node: 'guano' },
  w: { tags: ['ground'], node: 'wolframite' },
  n: { tags: ['ground'], node: 'cotton' },
  '@': { tags: ['ground'], storehouse: true },
};

/** A map from rows of characters (DEFAULT_LEGEND, overridable). Short rows are padded with ground. */
export function mapFromAscii(rows: string[], legend: Record<string, LegendEntry> = DEFAULT_LEGEND): MapSpec {
  const height = rows.length;
  const width = Math.max(...rows.map((r) => r.length));
  const cells: string[][] = [];
  const nodes: MapSpec['nodes'] = [];
  let storehouse: [number, number] | undefined;
  for (let cz = 0; cz < height; cz++) {
    const row = rows[cz] ?? '';
    for (let cx = 0; cx < width; cx++) {
      const ch = row[cx] ?? '.';
      const e = legend[ch];
      if (!e) throw new Error(`map: unknown cell '${ch}' at ${cx},${cz}`);
      cells.push([...e.tags]);
      if (e.node) nodes.push({ kind: e.node, cx, cz });
      if (e.storehouse && !storehouse) storehouse = [cx, cz];
    }
  }
  return storehouse ? { width, height, cells, nodes, storehouse } : { width, height, cells, nodes };
}

/** Compact, JSON-friendly form of the tags. */
export function encodeMap(spec: MapSpec): MapState {
  const tileTypes: string[] = [];
  const index = new Map<string, number>();
  const tiles: number[] = [];
  for (const tags of spec.cells) {
    const key = tags.join(',');
    let i = index.get(key);
    if (i === undefined) {
      i = tileTypes.length;
      tileTypes.push(key);
      index.set(key, i);
    }
    tiles.push(i);
  }
  return { width: spec.width, height: spec.height, tileTypes, tiles };
}

export interface GenerateOptions {
  width?: number;
  height?: number;
  seed?: number;
}

/**
 * A seeded starting island in the spirit of the source's Still World: forest with trees, brush with fibre, a river
 * and a lake (water, fish, clay, grapes), a beach (sand, shells, iron sand, salt), rocks, the hot-spring sulfur, the
 * malachite hills and extractor deposits for every early extractor. The storehouse anchor is near the middle.
 */
export function generateMap(opts: GenerateOptions = {}): MapSpec {
  const width = opts.width ?? 96;
  const height = opts.height ?? 96;
  const st = { rng: seedRng(opts.seed ?? 1) };
  const r = () => rand(st);
  const cells: string[][] = Array.from({ length: width * height }, () => ['ground']);
  const nodes: MapSpec['nodes'] = [];
  const at = (cx: number, cz: number) => cells[cz * width + cx]!;
  const inside = (cx: number, cz: number) => cx >= 0 && cz >= 0 && cx < width && cz < height;
  const occupied = new Set<number>();
  const addNode = (kind: string, cx: number, cz: number) => {
    if (!inside(cx, cz) || occupied.has(cz * width + cx)) return;
    const water = at(cx, cz)[0] === 'water';
    if (water !== (kind === 'fish')) return;
    occupied.add(cz * width + cx);
    nodes.push({ kind, cx, cz });
  };
  const blob = (x0: number, z0: number, rad: number, fn: (cx: number, cz: number) => void) => {
    for (let cz = Math.floor(z0 - rad - 2); cz <= z0 + rad + 2; cz++) {
      for (let cx = Math.floor(x0 - rad - 2); cx <= x0 + rad + 2; cx++) {
        if (!inside(cx, cz)) continue;
        const d = Math.hypot(cx - x0, cz - z0);
        if (d <= rad + (r() - 0.5) * 1.5) fn(cx, cz);
      }
    }
  };

  // the sea along the east edge, a river into it and a lake in the north-west
  const coast = (cz: number) => Math.floor(width - 6 - 2 * Math.sin(cz / 9));
  for (let cz = 0; cz < height; cz++) for (let cx = coast(cz); cx < width; cx++) at(cx, cz)[0] = 'water';
  const riverX = (cz: number) => Math.floor(width * 0.62 + 4 * Math.sin(cz / 7));
  for (let cz = 0; cz < Math.floor(height * 0.7); cz++) {
    for (let k = 0; k < 2; k++) at(riverX(cz) + k, cz)[0] = 'water';
  }
  const riverMouth = Math.floor(height * 0.7);
  for (let cx = riverX(riverMouth); cx < coast(riverMouth); cx++) at(cx, riverMouth)[0] = 'water';
  const lake: [number, number] = [Math.floor(width * 0.2), Math.floor(height * 0.15)];
  blob(lake[0], lake[1], 5, (cx, cz) => { at(cx, cz)[0] = 'water'; });

  const ground = (cx: number, cz: number) => inside(cx, cz) && at(cx, cz)[0] === 'ground';
  const tag = (cx: number, cz: number, t: string) => {
    if (ground(cx, cz) && !at(cx, cz).includes(t)) at(cx, cz).push(t);
  };
  const storehouse: [number, number] = [Math.floor(width * 0.42), Math.floor(height * 0.5)];
  const nearCamp = (cx: number, cz: number) => Math.abs(cx - storehouse[0] - 1) < 7 && Math.abs(cz - storehouse[1] - 1) < 7;

  // forests (west and south-west) with trees; brush on the plains
  const forests: [number, number, number][] = [
    [width * 0.16, height * 0.45, 10], [width * 0.3, height * 0.78, 9], [width * 0.45, height * 0.22, 6],
    [storehouse[0] - 9, storehouse[1] + 2, 4],
  ];
  for (const [x, z, rad] of forests) {
    blob(x, z, rad, (cx, cz) => {
      if (nearCamp(cx, cz)) return;
      tag(cx, cz, 'forest');
      if (ground(cx, cz) && r() < 0.45) addNode('tree', cx, cz);
    });
  }
  const brush: [number, number, number][] = [
    [width * 0.35, height * 0.5, 6], [width * 0.52, height * 0.62, 6], [width * 0.28, height * 0.3, 5],
    [storehouse[0] + 6, storehouse[1] - 7, 3],
  ];
  for (const [x, z, rad] of brush) {
    blob(x, z, rad, (cx, cz) => {
      if (nearCamp(cx, cz) || at(cx, cz).includes('forest')) return;
      tag(cx, cz, 'brush');
      if (ground(cx, cz) && r() < 0.35) addNode('fiber', cx, cz);
    });
  }

  // extractor deposits (square patches, as WorldGen's flat ore patches)
  const patch = (item: string, x0: number, z0: number, size: number) => {
    for (let cz = z0; cz < z0 + size; cz++) for (let cx = x0; cx < x0 + size; cx++) tag(cx, cz, `deposit:${item}`);
  };
  patch('stone', storehouse[0] - 4, storehouse[1] - 12, 6);
  patch('stone', Math.floor(width * 0.1), Math.floor(height * 0.7), 6);
  patch('iron_sand', coast(Math.floor(height * 0.35)) - 7, Math.floor(height * 0.35), 5);
  patch('salt', coast(Math.floor(height * 0.85)) - 6, Math.floor(height * 0.85), 5);
  patch('malachite', Math.floor(width * 0.4), Math.floor(height * 0.06), 5);
  patch('sulfur', Math.floor(width * 0.08), Math.floor(height * 0.08), 4);
  patch('crude_oil', Math.floor(width * 0.08), Math.floor(height * 0.9), 4);

  // hand-gather nodes
  const scatter = (kind: string, n: number, pick: () => [number, number]) => {
    for (let k = 0, tries = 0; k < n && tries < n * 30; tries++) {
      const [cx, cz] = pick();
      if (!inside(cx, cz) || nearCamp(cx, cz)) continue;
      const before = nodes.length;
      addNode(kind, cx, cz);
      if (nodes.length > before) k++;
    }
  };
  const anywhere = (): [number, number] => [Math.floor(r() * width), Math.floor(r() * height)];
  const near = (x: number, z: number, rad: number) => (): [number, number] => {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * rad;
    return [Math.floor(x + Math.cos(a) * d), Math.floor(z + Math.sin(a) * d)];
  };
  const byRiver = (min: number, max: number) => (): [number, number] => {
    const cz = Math.floor(r() * height * 0.7);
    const side = r() < 0.5 ? -1 : 1;
    return [riverX(cz) + (side > 0 ? 2 : -1) + side * Math.floor(min + r() * (max - min)), cz];
  };
  const byCoast = (min: number, max: number) => (): [number, number] => {
    const cz = Math.floor(r() * height);
    return [coast(cz) - 1 - Math.floor(min + r() * (max - min)), cz];
  };
  scatter('rock', Math.floor(width * height / 260), anywhere);
  scatter('rock', 6, near(storehouse[0] + 8, storehouse[1] + 6, 5));
  scatter('tree', 6, near(storehouse[0] - 8, storehouse[1] - 6, 4));
  scatter('fiber', 6, near(storehouse[0] + 8, storehouse[1] - 4, 4));
  scatter('berries', Math.floor(width * height / 900), anywhere);
  scatter('grapes', 12, byRiver(1, 5));
  scatter('clay', 10, byRiver(0, 2));
  scatter('sand', 10, byCoast(0, 3));
  scatter('shells', 8, byCoast(0, 2));
  scatter('iron_sand', 6, byCoast(0, 3));
  scatter('salt', 4, byCoast(0, 3));
  scatter('sulfur', 6, near(width * 0.1, height * 0.1, 5));
  scatter('malachite', 6, near(width * 0.42, height * 0.08, 5));
  scatter('guano', 4, near(width * 0.05, height * 0.55, 3));
  scatter('wolframite', 3, near(width * 0.5, height * 0.04, 3));
  scatter('fish', 6, () => {
    const cz = Math.floor(r() * height * 0.7);
    return [riverX(cz), cz];
  });
  scatter('fish', 3, near(lake[0], lake[1], 3));
  return { width, height, cells, nodes, storehouse };
}
