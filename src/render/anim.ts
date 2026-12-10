// Frame math shared by the renderer's animated layers (pure, no canvas; covered by tests/render_anim.test.ts):
// - building overlays (sprites.json `overlay`, art/pipeline README "Large buildings"): the moving region of a large
//   building plays its own frames / fps / cols with its own idle and work ranges over a static body;
// - animated water normals (sprites.json `_terrain.waterAnim`): frame floor(t * fps) mod n, cross-faded to the next,
//   sampled by world position (cell (cx, cy) -> ((cx * 64) mod size, (cy * 64) mod size));
// - the crude-oil sheen (sprites.json `deposit_crude_oil_sheen`): a slowly cycling hue, split over a few pre-tinted
//   copies of the mask so a frame costs two plain draws per cell.

/** The overlay fields the frame math needs (sprites.json `overlay`; the `lo` copy inherits frames / cols / ranges). */
export interface OverlayAnim {
  frames: number;
  fps: number;
  cols?: number;
  idle?: [number, number];
  work?: [number, number];
}

/** Overlay frame at render time `t` (seconds): its working loop while working, its idle loop (or frame 0) otherwise. */
export function overlayFrame(ov: OverlayAnim, working: boolean, t: number): number {
  const n = Math.max(1, Math.floor(ov.frames));
  if (n <= 1) return 0;
  const fps = ov.fps || 12;
  const [a0, b0] = working ? ov.work ?? [0, n - 1] : ov.idle ?? [0, 0];
  const a = Math.max(0, Math.min(n - 1, a0));
  const b = Math.max(a, Math.min(n - 1, b0));
  const len = b - a + 1;
  if (len <= 1) return a;
  const k = Math.floor(Math.max(0, t) * fps) % len;
  return a + k;
}

/** Column / row of overlay frame `f` for direction row `r` (a row wraps after `cols` frames, like body sheets). */
export function overlayCell(ov: OverlayAnim, f: number, r: number): [number, number] {
  const n = Math.max(1, Math.floor(ov.frames));
  const cols = ov.cols && ov.cols > 0 && ov.cols < n ? ov.cols : n;
  const perRow = Math.ceil(n / cols);
  return [f % cols, r * perRow + Math.floor(f / cols)];
}

/** Frames of a looping animation at time `t`: the current one, the next one and how far to cross-fade towards it. */
export interface LoopFrames {
  f0: number;
  f1: number;
  /** 0 = all f0, 1 = all f1 */
  mix: number;
}

/**
 * Water frames at render time `t` (seconds): frame floor(t * fps) mod n cross-faded to the next frame. With
 * `still` (reduce motion) the loop stops on frame 0.
 */
export function waterFrames(t: number, fps: number, n: number, still = false): LoopFrames {
  const m = Math.max(1, Math.floor(n));
  if (still || m <= 1 || !(fps > 0)) return { f0: 0, f1: m > 1 ? 1 : 0, mix: 0 };
  const ft = Math.max(0, t) * fps;
  const i = Math.floor(ft);
  const f0 = i % m;
  return { f0, f1: (f0 + 1) % m, mix: ft - i };
}

/** Texture px of the animated water normals sampled at the north-west corner of cell (cx, cy). */
export function waterTexel(cx: number, cy: number, size: number, perCell: number): [number, number] {
  const m = (v: number) => ((v % size) + size) % size;
  return [m(cx * perCell), m(cy * perCell)];
}

/**
 * Pattern matrix (a, b, c, d, e, f as in DOMMatrix) that maps water texture px onto a target whose world (0, 0) lies
 * at (wx, wy) and that has `cellPx` target px per cell: texture px u lands on world cell u / perCell, so cell (cx, cy)
 * samples texel ((cx * perCell) mod size, ...) once the pattern repeats.
 */
export function waterMatrix(wx: number, wy: number, cellPx: number, perCell: number): [number, number, number, number, number, number] {
  const k = cellPx / perCell;
  return [k, 0, 0, k, wx, wy];
}

/** Hue anchors of the oil sheen (degrees): an oil-film rainbow, the tint cycles through them. */
export const SHEEN_HUES = [300, 250, 195, 140, 55, 20] as const;
/** seconds for one full hue cycle */
export const SHEEN_PERIOD = 14;
/** strength of the tint over the pools */
export const SHEEN_ALPHA = 0.2;

/**
 * The two hue anchors to draw for a sheen cell at (x, z) at time `t` and their alphas (summing to SHEEN_ALPHA): the
 * cycle runs SHEEN_PERIOD seconds and drifts across a patch so neighbouring pools differ. `still` freezes the cycle.
 */
export function sheenMix(t: number, x: number, z: number, still = false): [number, number, number, number] {
  const n = SHEEN_HUES.length;
  const time = still ? 0 : Math.max(0, t) / SHEEN_PERIOD;
  let u = (time + x * 0.071 + z * 0.047) % 1;
  if (u < 0) u += 1;
  const p = u * n;
  const i = Math.floor(p) % n;
  const f = p - Math.floor(p);
  return [i, (i + 1) % n, SHEEN_ALPHA * (1 - f), SHEEN_ALPHA * f];
}
