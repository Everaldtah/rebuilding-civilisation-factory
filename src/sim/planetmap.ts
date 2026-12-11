// A planet's settlement map (Services/Regions planPlacements + the PLAN.<planet> terrain features + the platform decks),
// generated on the first landing, seeded from the planet id: deterministic.
//
// Port scale: like the Earth regions and the Moon (areas.ts), the world's square (2 x half studs) is drawn on
// AREA_CELLS cells. Terrain height is not simulated: the source's craters, scarps, dunes and maria become material
// tags ("mat:<WORLDS mats key>", "crater") the renderer colours; Titan's methane lakes are liquid ("water" tiles that
// hold no water); Venus' cloud sea and the Sun's open space are "water,void" tiles (nothing stands on them but a
// Colony Platform). Venus and the yard get their decks: the hub deck on the first landmark, a deck on every other
// landmark and a walkway from the hub to each (sizes: docs/SIM.md "Planets").
import type { RegionNodes } from '../data/types';
import type { MapSpec } from './map';
import { planetDef, worldExtras } from './planets';
import { rand, seedRng } from './rng';

export interface PlanetMapOut {
  spec: MapSpec;
  /** node index -> amount */
  amounts: Map<number, number>;
  /** node index -> item it yields */
  items: Map<number, string>;
}

/** Node looks -> base amount per node (Regions AMOUNT; the planets' new looks: 6). */
const LOOK_AMOUNT: Record<string, number> = { boulder: 8, blacksand: 6, ice: 6, pile: 6, crystals: 5, pebbles: 6 };

type Feat =
  | { k: 'crater'; x: number; z: number; r: number; mat?: string }
  | { k: 'patch'; x: number; z: number; r: number; mat: string }
  | { k: 'line'; x1: number; z1: number; x2: number; z2: number; w: number; mat: string }
  | { k: 'lake'; x: number; z: number; r: number };

/** The named features of the source's PLAN.<planet> (positions in local studs), plus scattered craters. */
const FEATS: Record<string, { craters: number; feats: Feat[] }> = {
  mars: {
    craters: 26,
    feats: [
      { k: 'patch', x: -1950, z: -1750, r: 1300, mat: 'extra' }, // Olympus Mons' flank
      { k: 'line', x1: 450, z1: 1180, x2: 1320, z2: 1060, w: 120, mat: 'accent' }, // a Marineris arm
      { k: 'patch', x: 900, z: -680, r: 120, mat: 'ice' }, // the ice scarp
      { k: 'patch', x: -600, z: 700, r: 140, mat: 'extra' },
      { k: 'crater', x: -1000, z: 1100, r: 280, mat: 'dune' },
    ],
  },
  ceres: {
    craters: 42,
    feats: [
      { k: 'crater', x: 900, z: -600, r: 220 }, // Occator
      { k: 'patch', x: 920, z: -580, r: 60, mat: 'salt' }, // the bright spots
      { k: 'patch', x: -1000, z: -700, r: 150, mat: 'salt' }, // Ahuna Mons
      { k: 'patch', x: -900, z: 1100, r: 200, mat: 'accent' }, // the rubble drift
    ],
  },
  jupiter: {
    craters: 4,
    feats: [
      { k: 'line', x1: -1200, z1: -300, x2: 1200, z2: 200, w: 24, mat: 'crack' },
      { k: 'line', x1: -600, z1: -1200, x2: 300, z2: 1200, w: 24, mat: 'crack' },
      { k: 'line', x1: -1200, z1: 900, x2: 1100, z2: -1100, w: 24, mat: 'crack' },
      { k: 'patch', x: 1000, z: -800, r: 260, mat: 'accent' }, // Conamara Chaos
      { k: 'patch', x: -900, z: -700, r: 200, mat: 'crack' }, // Thera Macula
      { k: 'crater', x: -1100, z: 800, r: 120, mat: 'accent' }, // Pwyll
      { k: 'crater', x: 800, z: 1000, r: 40, mat: 'dark' }, // the cryobot shaft
    ],
  },
  mercury: {
    craters: 40,
    feats: [
      { k: 'crater', x: 1700, z: 1500, r: 800, mat: 'scorched' }, // Caloris' edge
      { k: 'crater', x: -1100, z: -1000, r: 110, mat: 'ice' }, // Prokofiev's shadowed ice
      { k: 'crater', x: -900, z: 1000, r: 140 }, // Rachmaninoff
      { k: 'line', x1: 700, z1: -1000, x2: 1250, z2: -760, w: 24, mat: 'extra' }, // the driver rail bed
    ],
  },
  saturn: {
    craters: 0,
    feats: [
      { k: 'patch', x: -900, z: 900, r: 720, mat: 'dune' }, // Shangri-La's dunes
      { k: 'lake', x: 1250, z: -1250, r: 520 }, // Kraken Mare
      { k: 'lake', x: -1150, z: -1050, r: 200 }, // Ligeia Mare
      { k: 'lake', x: 220, z: 170, r: 50 }, // a pond near the landing
      { k: 'crater', x: 600, z: 1100, r: 110, mat: 'accent' }, // Selk
    ],
  },
  uranus: {
    craters: 18,
    feats: [
      { k: 'line', x1: 830, z1: -780, x2: 1250, z2: -1200, w: 60, mat: 'accent' }, // Verona Rupes
      { k: 'patch', x: -900, z: -800, r: 230, mat: 'corona' }, // Inverness corona
      { k: 'patch', x: -1000, z: 900, r: 260, mat: 'corona' }, // Arden corona
      { k: 'crater', x: -200, z: -1150, r: 40, mat: 'accent' }, // the vault pit
    ],
  },
  neptune: {
    craters: 6,
    feats: [
      { k: 'patch', x: -1000, z: -800, r: 360, mat: 'ridge' }, // cantaloupe terrain
      { k: 'patch', x: 950, z: 800, r: 380, mat: 'extra' }, // the geyser field's dark streaks
      { k: 'patch', x: -900, z: 1000, r: 220, mat: 'accent' }, // Leviathan Patera
    ],
  },
  pluto: {
    craters: 10,
    feats: [
      { k: 'patch', x: 1000, z: -1000, r: 620, mat: 'accent' }, // Sputnik Planitia
      { k: 'patch', x: -1000, z: -900, r: 260, mat: 'peak' }, // Tenzing Montes
      { k: 'patch', x: -1100, z: 900, r: 420, mat: 'extra' }, // Cthulhu Macula
      { k: 'patch', x: 1000, z: 1100, r: 200, mat: 'rock' }, // Wright Mons
    ],
  },
};

/** Planet maps: N x N cells over the world's square. */
export function generatePlanetMap(id: string, N: number): PlanetMapOut {
  const def = planetDef(id);
  const wx = worldExtras(id);
  if (!def || !wx) throw new Error(`unknown planet ${id}`);
  const half = wx.half;
  let seed = 11;
  for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const st = { rng: seedRng(seed) };
  const r = () => rand(st);
  const num = (a: number, b: number) => a + (b - a) * r();
  const k = N / (2 * half);
  const toCell = (x: number, z: number): [number, number] => [(x + half) * k, (z + half) * k];
  const deck = wx.platforms === true;
  const cells: string[][] = [];
  for (let i = 0; i < N * N; i++) cells.push(deck ? ['water', 'void'] : ['ground']);
  const inside = (cx: number, cz: number) => cx >= 0 && cz >= 0 && cx < N && cz < N;
  const tags = (cx: number, cz: number) => cells[cz * N + cx]!;
  const solid = (cx: number, cz: number) => inside(cx, cz) && tags(cx, cz)[0] === 'ground';
  const setMat = (cx: number, cz: number, mat: string) => {
    if (!inside(cx, cz)) return;
    const t = tags(cx, cz);
    if (t[0] !== 'ground') return;
    const i = t.findIndex((s) => s.startsWith('mat:'));
    if (i >= 0) t[i] = `mat:${mat}`;
    else t.push(`mat:${mat}`);
  };
  const disc = (x: number, z: number, rStuds: number, fn: (cx: number, cz: number, d: number) => void) => {
    const [c0, c1] = toCell(x, z);
    const rc = Math.max(0.6, rStuds * k);
    for (let cz = Math.floor(c1 - rc - 1); cz <= c1 + rc + 1; cz++) {
      for (let cx = Math.floor(c0 - rc - 1); cx <= c0 + rc + 1; cx++) {
        if (!inside(cx, cz)) continue;
        const d = Math.hypot(cx + 0.5 - c0, cz + 0.5 - c1) / rc;
        if (d <= 1) fn(cx, cz, d);
      }
    }
  };
  const landmarks = def.landmarks.map((l) => ({ id: l.id, x: l.pos[0], z: l.pos[2], r: l.radius ?? 45 }));
  const lmLocal = (id2: string | undefined) => landmarks.find((l) => l.id === id2);

  // ------------------------------------------------------------------ the decks (Venus, the Sun's yard)
  if (deck) {
    const rect = (x0: number, z0: number, x1: number, z1: number) => {
      for (let cz = Math.max(0, Math.floor(z0)); cz < Math.min(N, Math.ceil(z1)); cz++) {
        for (let cx = Math.max(0, Math.floor(x0)); cx < Math.min(N, Math.ceil(x1)); cx++) cells[cz * N + cx] = ['ground', 'deck'];
      }
    };
    const decks: { cx: number; cz: number; s: number }[] = [];
    landmarks.forEach((lm, i) => {
      const studs = i === 0 ? 220 : lm.id === 'catcher_ring' || lm.id === 'engine_core' ? 110 : 70;
      // port: decks keep room to build on at the compressed scale (hub >= 16 cells, others >= 8)
      const s = Math.max(studs * k, i === 0 ? 16 : 8);
      const [cx, cz] = toCell(lm.x, lm.z);
      rect(cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2);
      decks.push({ cx, cz, s });
    });
    const hub = decks[0]!;
    for (let i = 1; i < decks.length; i++) {
      // a 2-cell walkway from the hub's edge to the deck's
      const d = decks[i]!;
      const L = Math.hypot(d.cx - hub.cx, d.cz - hub.cz);
      for (let t = 0; t <= L; t += 0.5) {
        const x = hub.cx + ((d.cx - hub.cx) * t) / L;
        const z = hub.cz + ((d.cz - hub.cz) * t) / L;
        rect(x - 1, z - 1, x + 1, z + 1);
      }
    }
  } else {
    // ---------------------------------------------------------------- terrain features
    const F = FEATS[id] ?? { craters: 0, feats: [] };
    for (let i = 0; i < F.craters; i++) {
      const x = num(-half + 60, half - 60);
      const z = num(-half + 60, half - 60);
      if (Math.hypot(x, z) < 160) continue; // the landing site stays clear
      const rad = num(20, 90);
      disc(x, z, rad, (cx, cz, d) => {
        if (d > 0.7) setMat(cx, cz, 'accent');
        else if (!tags(cx, cz).includes('crater')) tags(cx, cz).push('crater');
      });
    }
    for (const f of F.feats) {
      if (f.k === 'lake') {
        disc(f.x, f.z, f.r, (cx, cz) => {
          cells[cz * N + cx] = ['water', 'lake'];
        });
      } else if (f.k === 'crater') {
        disc(f.x, f.z, f.r, (cx, cz, d) => {
          if (d > 0.75) setMat(cx, cz, 'accent');
          else {
            if (f.mat) setMat(cx, cz, f.mat);
            if (!tags(cx, cz).includes('crater')) tags(cx, cz).push('crater');
          }
        });
      } else if (f.k === 'patch') {
        disc(f.x, f.z, f.r, (cx, cz, d) => {
          if (d < 0.85 || r() < 0.5) setMat(cx, cz, f.mat);
        });
      } else {
        const L = Math.hypot(f.x2 - f.x1, f.z2 - f.z1);
        for (let t = 0; t <= L; t += 8) {
          const x = f.x1 + ((f.x2 - f.x1) * t) / L;
          const z = f.z1 + ((f.z2 - f.z1) * t) / L;
          disc(x, z, f.w / 2, (cx, cz) => setMat(cx, cz, f.mat));
        }
      }
    }
    // Mercury's terminator: the day side burns, the night side freezes (|x| < band is the shadow line)
    if (wx.terminator) {
      const band = wx.terminator.band;
      for (let cz = 0; cz < N; cz++) {
        for (let cx = 0; cx < N; cx++) {
          const x = (cx + 0.5) / k - half;
          if (x > band) setMat(cx, cz, 'scorched');
          else if (x < -band) setMat(cx, cz, 'frost');
        }
      }
    }
    // the landing site: a clear apron (r 110 studs)
    disc(0, 0, 110, (cx, cz) => {
      const t = tags(cx, cz);
      cells[cz * N + cx] = t[0] === 'water' ? t : ['ground'];
    });
  }

  // ------------------------------------------------------------------ deposits
  const placed: { x: number; z: number; size: number }[] = [];
  const lakes = (FEATS[id]?.feats ?? []).filter((f): f is Extract<Feat, { k: 'lake' }> => f.k === 'lake')
    .sort((a, b) => a.x * a.x + a.z * a.z - (b.x * b.x + b.z * b.z));
  const okSpot = (x: number, z: number, size: number, shore: boolean): boolean => {
    if (Math.abs(x) > half - 50 || Math.abs(z) > half - 50) return false;
    for (const dp of placed) if (Math.hypot(x - dp.x, z - dp.z) < dp.size + 20) return false;
    const [cx, cz] = toCell(x, z).map(Math.floor) as [number, number];
    if (!solid(cx, cz)) return false;
    if (shore) return true;
    if (Math.hypot(x, z) < 70) return false; // the landing site
    if (Math.hypot(x, z + 60) < 45) return false; // the pad zone
    void size;
    return true;
  };
  const firstNear = new Set<string>();
  for (const dp of def.deposits) {
    const dn = wx.depositNear?.[dp.item];
    let near = typeof dn === 'string' ? dn : dn?.near;
    const shore = typeof dn === 'object' && dn.shore === true;
    near ??= dp.near;
    const nearPos = lmLocal(near);
    for (let c = 1; c <= dp.count; c++) {
      for (let tryN = 1; tryN <= 160; tryN++) {
        let x: number;
        let z: number;
        if (shore && lakes.length > 0) {
          // on a lake's shore band (a Methane Lake Pump fits there)
          const lk = lakes[Math.min(c, lakes.length) - 1]!;
          const a = num(0, Math.PI * 2);
          const rr = lk.r + 40 * num(0.35, 0.55) + 2 / k;
          x = lk.x + Math.cos(a) * rr;
          z = lk.z + Math.sin(a) * rr;
        } else if (!deck && !firstNear.has(dp.item) && tryN <= 80) {
          // planets: the first patch of every deposit sits 120..320 studs from the landing site
          const a = num(0, Math.PI * 2);
          const rr = num(120, 320);
          x = Math.cos(a) * rr;
          z = Math.sin(a) * rr;
          if (wx.safeX) x = Math.min(Math.max(x, -(wx.safeX - 40)), wx.safeX - 40);
        } else if (nearPos && dp.spread !== 0) {
          const a = num(0, Math.PI * 2);
          const rr = num(20, dp.spread ?? 160);
          x = nearPos.x + Math.cos(a) * rr;
          z = nearPos.z + Math.sin(a) * rr;
        } else {
          x = num(-half + 60, half - 60);
          z = num(-half + 60, half - 60);
        }
        if (!okSpot(x, z, dp.size, shore)) continue;
        placed.push({ x, z, size: dp.size });
        firstNear.add(dp.item);
        // the patch: at least a 2.5-cell disc so an extractor's footprint finds it at this scale
        const [c0, c1] = toCell(x, z);
        const rad = Math.max(2.5, Math.min(5, (dp.size / 2) * k + 1.5));
        for (let cz = Math.floor(c1 - rad - 1); cz <= c1 + rad + 1; cz++) {
          for (let cx = Math.floor(c0 - rad - 1); cx <= c0 + rad + 1; cx++) {
            if (!solid(cx, cz) || Math.hypot(cx + 0.5 - c0, cz + 0.5 - c1) > rad + (r() - 0.5)) continue;
            const t = tags(cx, cz);
            if (!t.some((s) => s.startsWith('deposit:'))) t.push(`deposit:${dp.item}`);
          }
        }
        break;
      }
    }
  }
  // vent markers (Survival's "vents" hazard: within size / 2 + 30 studs of a plume)
  if (wx.vents) {
    for (const [px, pz] of wx.plumes ?? []) {
      disc(px, pz, wx.vents.size / 2 + 30, (cx, cz) => {
        const t = tags(cx, cz);
        if (t[0] === 'ground' && !t.includes('vent')) t.push('vent');
      });
    }
  }

  // ------------------------------------------------------------------ nodes
  const nodes: MapSpec['nodes'] = [];
  const amounts = new Map<number, number>();
  const items = new Map<number, string>();
  const taken = new Set<number>();
  const specs: RegionNodes[] = wx.nodes ?? [];
  for (const s of specs) {
    const want = Math.max(2, Math.round(s.n * 0.6));
    const nearPos = lmLocal(s.near);
    let got = 0;
    for (let tries = 0; tries < want * 40 && got < want; tries++) {
      let x: number;
      let z: number;
      if (nearPos) {
        const a = num(0, Math.PI * 2);
        const rr = num(8, s.spread ?? 140);
        x = nearPos.x + Math.cos(a) * rr;
        z = nearPos.z + Math.sin(a) * rr;
      } else if (tries <= want * 6 && got < Math.ceil(want / 3)) {
        // a third of each node type near the landing site
        const a = num(0, Math.PI * 2);
        const rr = num(80, 360);
        x = Math.cos(a) * rr;
        z = Math.sin(a) * rr;
        if (wx.safeX) x = Math.min(Math.max(x, -(wx.safeX - 20)), wx.safeX - 20);
      } else {
        x = num(-half + 50, half - 50);
        z = num(-half + 50, half - 50);
      }
      if (Math.abs(x) >= half - 30 || Math.abs(z) >= half - 30) continue;
      if (Math.hypot(x, z) < 34 || Math.hypot(x, z + 60) < 30) continue;
      const [fx, fz] = toCell(x, z);
      const cx = Math.floor(fx);
      const cz = Math.floor(fz);
      if (!solid(cx, cz) || taken.has(cz * N + cx)) continue;
      taken.add(cz * N + cx);
      amounts.set(nodes.length, LOOK_AMOUNT[s.look] ?? 6);
      items.set(nodes.length, s.item);
      nodes.push({ kind: s.look, cx, cz });
      got++;
    }
  }
  const [hx, hz] = toCell(0, 0);
  return { spec: { width: N, height: N, cells, nodes, storehouse: [Math.floor(hx), Math.floor(hz)] }, amounts, items };
}
