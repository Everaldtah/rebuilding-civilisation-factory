// Deterministic hashes and noise for procedural art (render side only; the sim has its own seeded RNG).

/** 32-bit integer hash of up to three ints -> [0, 1). */
export function hash3(x: number, y: number, z = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** String hash -> 32-bit unsigned int. */
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Periodic 2D value noise: period `per` lattice cells, lattice coordinates (x, y), seed. Returns [0, 1). */
export function valueNoise(x: number, y: number, per: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const m = (v: number) => ((v % per) + per) % per;
  const a = hash3(m(xi), m(yi), seed);
  const b = hash3(m(xi + 1), m(yi), seed);
  const c = hash3(m(xi), m(yi + 1), seed);
  const d = hash3(m(xi + 1), m(yi + 1), seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Periodic fractal noise over a square texture of `size` px: base period `cells` lattice cells across it. */
export function fbm(px: number, py: number, size: number, cells: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let per = cells;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise((px / size) * per, (py / size) * per, per, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    per *= 2;
  }
  return sum / norm;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
}
