// Production statistics (Factory stat / stepStats): 12 buckets of 5 s, published as items per minute.
import type { World } from './world';
import { def } from './world';

export function stat(w: World, kind: 'prod' | 'cons', item: string, n: number): void {
  const b = w.rt.stats.bucket[kind];
  b[item] = (b[item] ?? 0) + n;
}

export function stepStats(w: World): void {
  const s = w.rt.stats;
  s.t += w.db.dt;
  if (s.t < w.db.data.config.STATS_EVERY - 1e-9) return;
  s.t = 0;
  s.buckets.push(s.bucket);
  if (s.buckets.length > 12) s.buckets.shift();
  s.bucket = { prod: {}, cons: {} };
  const prod: Record<string, number> = {};
  const cons: Record<string, number> = {};
  const span = (s.buckets.length * 5) / 60;
  for (const bk of s.buckets) {
    for (const [k, n] of Object.entries(bk.prod)) prod[k] = (prod[k] ?? 0) + n;
    for (const [k, n] of Object.entries(bk.cons)) cons[k] = (cons[k] ?? 0) + n;
  }
  for (const k of Object.keys(prod)) prod[k] = Math.floor((prod[k]! / span) * 10 + 0.5) / 10;
  for (const k of Object.keys(cons)) cons[k] = Math.floor((cons[k]! / span) * 10 + 0.5) / 10;
  const power = w.rt.nets.map((n) => ({ gen: Math.floor(n.gen), use: Math.floor(n.use), sat: Math.floor(n.sat * 100) / 100 }));
  const machines: Record<string, number> = { working: 0, no_input: 0, blocked: 0, no_power: 0, no_worker: 0, idle: 0 };
  for (const b of w.state.buildings) {
    const k = def(w, b).kind;
    if (k === 'machine' || k === 'lab' || k === 'extractor' || k === 'generator') machines[b.status] = (machines[b.status] ?? 0) + 1;
  }
  s.view = { prod, cons, power, machines };
}
