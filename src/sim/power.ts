// Power networks (Factory rebuildPower / stepPower): poles and generators are nodes; nodes within reach of each other
// join one network; a consumer joins the first node whose supply area covers its footprint. Each tick every network
// sums generation and the demand of consumers that worked last tick; satisfaction = min(1, gen / use) scales every
// consumer's speed (brown-out), and 0 stops them (no_power).
import { footprint } from './db';
import { receiverGen } from './dyson';
import { levelMult, mod, workerBonus } from './mods';
import { stat } from './stats';
import type { BuildingState } from './types';
import { def, setStatus, type PowerNet, type World } from './world';

interface Node {
  b: BuildingState;
  reach: number;
  supply: number;
  net?: PowerNet;
}

export function rebuildPower(w: World): void {
  const nets: PowerNet[] = [];
  const netOf = new Map<string, PowerNet>();
  const poles: BuildingState[] = [];
  const gens: BuildingState[] = [];
  const users: BuildingState[] = [];
  for (const b of w.state.buildings) {
    const d = def(w, b);
    if (d.kind === 'pole') poles.push(b);
    else if (d.kind === 'generator') gens.push(b);
    else if ((d.power ?? 0) > 0) users.push(b);
  }
  const nodes: Node[] = [];
  for (const p of poles) nodes.push({ b: p, reach: def(w, p).reach ?? 7, supply: def(w, p).supply ?? 2 });
  for (const g of gens) nodes.push({ b: g, reach: 4, supply: 3 });
  const parent = nodes.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const cxz = (b: BuildingState): [number, number] => {
    const [fw, fd] = footprint(def(w, b), b.rot);
    return [b.cx + fw / 2, b.cz + fd / 2];
  };
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i]!;
    const [ax, az] = cxz(a.b);
    for (let j = i + 1; j < nodes.length; j++) {
      const c = nodes[j]!;
      if (a.b.world !== c.b.world) continue;
      const [bx, bz] = cxz(c.b);
      if (Math.hypot(ax - bx, az - bz) <= Math.max(a.reach, c.reach)) parent[find(i)] = find(j);
    }
  }
  const byRoot = new Map<number, PowerNet>();
  nodes.forEach((n, i) => {
    const r = find(i);
    let net = byRoot.get(r);
    if (!net) {
      net = { gens: [], users: [], gen: 0, use: 0, sat: 0 };
      byRoot.set(r, net);
      nets.push(net);
    }
    n.net = net;
    if (def(w, n.b).kind === 'generator') net.gens.push(n.b);
    netOf.set(n.b.uid, net);
  });
  for (const u of users) {
    const [fw, fd] = footprint(def(w, u), u.rot);
    for (const n of nodes) {
      if (n.b.world !== u.world) continue;
      const [nx, nz] = cxz(n.b);
      // distance from the node centre to the nearest footprint cell
      const ddx = Math.max(u.cx - nx, 0, nx - (u.cx + fw));
      const ddz = Math.max(u.cz - nz, 0, nz - (u.cz + fd));
      if (Math.max(ddx, ddz) <= n.supply + 0.5) {
        n.net!.users.push(u);
        netOf.set(u.uid, n.net!);
        break;
      }
    }
  }
  w.rt.nets = nets;
  w.rt.netOf = netOf;
  w.rt.powerDirty = false;
}

/** Generators that stop without a worker: worker generators that burn nothing (the crank), not the water wheel. */
export function generatorNeedsWorker(w: World, g: BuildingState): boolean {
  const d = def(w, g);
  return w.state.settings.workers === 'required' && d.worker === true && d.gen !== undefined && !d.fuelled && g.id !== 'water_wheel';
}

export function stepPower(w: World): void {
  if (w.rt.powerDirty) rebuildPower(w);
  const dt = w.db.dt;
  const pmod = 1 + mod(w, 'power');
  for (const net of w.rt.nets) {
    let gen = 0;
    for (const g of net.gens) {
      const d = def(w, g);
      let out = 0;
      if (generatorNeedsWorker(w, g) && !g.worker) {
        setStatus(g, 'no_worker');
      } else if (d.fuelled) {
        if (g.burn <= 0) {
          for (const item of Object.keys(g.fuel).sort()) {
            const n = g.fuel[item] ?? 0;
            if (n > 0) {
              if (n - 1 <= 0) delete g.fuel[item];
              else g.fuel[item] = n - 1;
              const kj = w.db.items.get(item)?.fuel ?? 1000;
              g.burn = kj / (d.gen ?? 1); // seconds at full output
              stat(w, 'cons', item, 1);
              break;
            }
          }
        }
        if (g.burn > 0) {
          out = d.gen ?? 0;
          // burns slower under light load (last tick's use / gen, at least 5%)
          const load = net.sat > 0 ? net.use / Math.max(net.gen, 1) : 0.05;
          g.burn -= dt * Math.min(Math.max(load, 0.05), 1);
          setStatus(g, 'working');
        } else {
          setStatus(g, 'no_input');
        }
      } else {
        // Power Receivers run on the Dyson swarm's energy category (dyson.ts receiverGen); solar arrays: a later wave
        out = g.id === 'power_receiver' ? receiverGen(w, g) : d.gen ?? 0;
        setStatus(g, 'working');
      }
      gen += out * pmod * levelMult(g) * (1 + workerBonus(w, g));
    }
    let use = 0;
    // extra: a Roboport's busy charging pads (robots.ts stepCharge)
    for (const u of net.users) if (u.wants) use += (def(w, u).power ?? 0) + (u.extra ?? 0);
    net.gen = gen;
    net.use = use;
    net.sat = use > 0 ? Math.min(1, gen / use) : gen > 0 ? 1 : 0;
    for (const u of net.users) u.sat = net.sat;
  }
  for (const b of w.state.buildings) {
    if ((def(w, b).power ?? 0) > 0 && !w.rt.netOf.has(b.uid)) b.sat = 0;
  }
}
