// Machines, extractors, labs and specials (Factory stepMachine / stepExtractor / stepLab / stepSpecial).
import { recipeUnlocked } from './buildings';
import { techTier } from './db';
import { towerStep } from './defenses';
import { storeAdd, storeCount, storeTake } from './inventory';
import { pushOutputs } from './logistics';
import { hasFlag, levelMult, mod, workerBonus } from './mods';
import { addXp } from './people';
import { perkResearch } from './perks';
import { addUnits, discover } from './research';
import { randInt } from './rng';
import { stepClinic } from './specials';
import { stat } from './stats';
import { storyEvent } from './story';
import type { BuildingState } from './types';
import { def, setStatus, type World } from './world';

/** Stock Governor: the item a machine's limit counts (its limit item, else the extractor output, else the lowest output id). */
export function governedItem(w: World, b: BuildingState): string | undefined {
  if (b.limit?.item) return b.limit.item;
  const d = def(w, b);
  if (d.kind === 'extractor') return d.out ?? b.deposit;
  const r = b.recipe ? w.db.recipes.get(b.recipe) : undefined;
  if (!r) return undefined;
  return Object.keys(r.out).sort()[0];
}

function governed(w: World, b: BuildingState): boolean {
  const lim = b.limit;
  if (!lim || !lim.n || !hasFlag(w, 'stock_governor')) return false;
  const item = governedItem(w, b);
  if (!item) return false;
  return storeCount(w, b.world, item) + (b.out[item] ?? 0) >= lim.n;
}

function outCount(b: BuildingState): number {
  let n = 0;
  for (const v of Object.values(b.out)) n += v;
  return n;
}

export function stepMachine(w: World, b: BuildingState): void {
  const r = b.recipe ? w.db.recipes.get(b.recipe) : undefined;
  b.wants = false;
  if (!r || !recipeUnlocked(w, r)) {
    setStatus(b, 'idle');
    return;
  }
  if (b.prog <= 0 && governed(w, b)) {
    setStatus(b, 'limited');
    pushOutputs(w, b);
    return;
  }
  // blocked while outputs pile up
  for (const [item, n] of Object.entries(r.out)) {
    if ((b.out[item] ?? 0) >= Math.max(n * 3, 10)) {
      setStatus(b, 'blocked');
      pushOutputs(w, b);
      return;
    }
  }
  if (b.prog <= 0) {
    for (const [item, n] of Object.entries(r.ins)) {
      if ((b.inp[item] ?? 0) < n) {
        setStatus(b, 'no_input');
        pushOutputs(w, b);
        return;
      }
    }
  }
  if (r.cats[0] === 'lightning' && !w.state.env.storm) {
    setStatus(b, 'idle', 'waiting_storm');
    return;
  }
  b.wants = true;
  const d = def(w, b);
  let sat = 1;
  if ((d.power ?? 0) > 0) {
    sat = b.sat;
    if (sat <= 0) {
      setStatus(b, 'no_power');
      return;
    }
  }
  const speed = (d.speed ?? 1) * levelMult(b) * (1 + mod(w, 'machine') + workerBonus(w, b)) * sat;
  b.prog += (w.db.dt * speed) / r.time;
  setStatus(b, 'working');
  if (b.prog >= 1) {
    b.prog = 0;
    for (const [item, n] of Object.entries(r.ins)) {
      const left = (b.inp[item] ?? 0) - n;
      if (left <= 0) delete b.inp[item];
      else b.inp[item] = left;
      stat(w, 'cons', item, n);
    }
    for (const [item, n] of Object.entries(r.out)) {
      b.out[item] = (b.out[item] ?? 0) + n;
      stat(w, 'prod', item, n);
    }
    for (const [item, n] of Object.entries(r.out)) storyEvent(w, 'craft', item, n);
  }
  pushOutputs(w, b);
}

export function stepExtractor(w: World, b: BuildingState): void {
  b.wants = false;
  const d = def(w, b);
  const item = d.out ?? b.deposit;
  if (!item) {
    setStatus(b, 'idle');
    return;
  }
  if (governed(w, b)) {
    setStatus(b, 'limited');
    pushOutputs(w, b);
    return;
  }
  if (outCount(b) >= 20) {
    setStatus(b, 'blocked');
    pushOutputs(w, b);
    return;
  }
  let sat = 1;
  if ((d.power ?? 0) > 0) {
    b.wants = true;
    sat = b.sat;
    if (sat <= 0) {
      setStatus(b, 'no_power');
      return;
    }
  }
  const rate = (d.rate ?? 0.3) * levelMult(b) * (1 + mod(w, 'extract') + workerBonus(w, b)) * sat;
  b.acc += w.db.dt * rate;
  setStatus(b, 'working');
  while (b.acc >= 1) {
    b.acc -= 1;
    b.out[item] = (b.out[item] ?? 0) + 1;
    stat(w, 'prod', item, 1);
    storyEvent(w, 'craft', item, 1);
    if (!w.state.disc[item]) discover(w, item);
  }
  pushOutputs(w, b);
}

export function stepLab(w: World, b: BuildingState): void {
  b.wants = false;
  const cur = w.state.research.current;
  const t = cur ? w.db.techs.get(cur) : undefined;
  if (!cur || !t) {
    setStatus(b, 'idle');
    return;
  }
  const d = def(w, b);
  if (techTier(w.db, cur) > (d.tier ?? 1) || (t.lab && t.lab !== d.id)) {
    // too primitive for the kits, or the tech belongs to one named lab (the Convergence Lab)
    setStatus(b, 'idle', 'tier_too_low');
    return;
  }
  // where this lab finds a kit: its own world's store, or (def.allWorlds) any world's store
  const kitWorld = (p: string): string | undefined => {
    if (storeCount(w, b.world, p) >= 1) return b.world;
    if (d.allWorlds) {
      for (const wid of Object.keys(w.state.stores)) if (wid !== b.world && storeCount(w, wid, p) >= 1) return wid;
    }
    return undefined;
  };
  if (b.unitFor !== cur) {
    b.unit = 0;
    b.unitFor = cur;
    b.loaded = false;
  }
  if (!b.loaded) {
    // one of each kit for the next unit: the lab's own kits first, then the store
    for (const p of t.cost.p) {
      if ((b.inp[p] ?? 0) < 1 && !kitWorld(p)) {
        setStatus(b, 'no_input');
        return;
      }
    }
    for (const p of t.cost.p) {
      if ((b.inp[p] ?? 0) >= 1) {
        const left = (b.inp[p] ?? 0) - 1;
        if (left <= 0) delete b.inp[p];
        else b.inp[p] = left;
      } else {
        storeTake(w, kitWorld(p) ?? b.world, p, 1);
      }
      stat(w, 'cons', p, 1);
    }
    b.loaded = true;
  }
  b.wants = true;
  let sat = 1;
  if ((d.power ?? 0) > 0) {
    sat = b.sat;
    if (sat <= 0) {
      setStatus(b, 'no_power');
      return;
    }
  }
  let bonus = 0;
  // a camera or computer in the lab speeds research
  if ((b.inp['camera'] ?? 0) > 0) bonus += 0.1;
  if ((b.inp['computer'] ?? 0) > 0) bonus += 0.25;
  let discBoost = mod(w, `research_${t.disc}`);
  discBoost += d.discBonus?.[t.disc] ?? 0; // specialist labs (Mathematics Institute: COMP / AERO)
  const speed = (d.speed ?? 1) * levelMult(b) * (1 + mod(w, 'research') + perkResearch(w) + discBoost + workerBonus(w, b) + bonus) * sat;
  b.unit = (b.unit ?? 0) + (w.db.dt * speed) / t.cost.t;
  setStatus(b, 'working');
  if (b.unit >= 1) {
    b.unit = 0;
    b.loaded = false;
    addUnits(w, cur, 1);
  }
}

const SPECIAL_EVERY = 20;

/** Raw materials an expedition can bring back at this arc (World.expeditionFind's pool). */
function expeditionFind(w: World): string | undefined {
  const pool = w.db.data.items.filter((it) => it.cat === 'raw' && it.arc <= w.state.arc && it.id !== 'water').map((it) => it.id);
  if (pool.length === 0) return undefined;
  return pool[randInt(w.state, 1, pool.length) - 1];
}

export function stepSpecial(w: World, b: BuildingState): void {
  const d = def(w, b);
  const needWorker = w.state.settings.workers === 'required';
  const dt = w.db.dt;
  if (b.id === 'expedition_camp') {
    if (needWorker && !b.worker) {
      setStatus(b, 'no_worker');
      return;
    }
    b.acc += dt * (1 + workerBonus(w, b) * 2);
    setStatus(b, 'working');
    if (b.acc >= SPECIAL_EVERY) {
      b.acc = 0;
      const found = expeditionFind(w);
      if (found) {
        const n = randInt(w.state, 2, 4);
        storeAdd(w, b.world, found, n);
        stat(w, 'prod', found, n);
        discover(w, found);
        if (b.worker && b.worker !== 'villager') addXp(w, b.worker, 10);
      }
    }
  } else if (b.id === 'clinic') {
    // heals the player near it every 2 s (specials.ts: player health in combat.ts)
    const staffed = b.worker !== undefined || !needWorker;
    setStatus(b, staffed ? 'working' : 'no_worker');
    stepClinic(w, b, staffed);
  } else if (b.id === 'watchtower') {
    // a staffed tower shoots the nearest hostile (Survival.towerShot; defenses.ts)
    const staffed = b.worker !== undefined || !needWorker;
    setStatus(b, staffed ? 'working' : 'no_worker');
    if (staffed) towerStep(w, b, workerBonus(w, b));
  } else if ((d.power ?? 0) > 0) {
    b.wants = true;
    setStatus(b, b.sat > 0 ? 'working' : 'no_power');
  } else {
    setStatus(b, 'working');
  }
}
