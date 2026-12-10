// Deterministic random numbers (mulberry32). The state lives in WorldState.rng, so saves replay exactly.
import type { WorldState } from './types';

export function seedRng(seed: number): number {
  return (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
}

/** Uniform [0, 1); advances state.rng. */
export function rand(state: { rng: number }): number {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Integer in [a, b] (Luau math.random(a, b)). */
export function randInt(state: Pick<WorldState, 'rng'>, a: number, b: number): number {
  return a + Math.floor(rand(state) * (b - a + 1));
}
