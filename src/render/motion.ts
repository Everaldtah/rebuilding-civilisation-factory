// Reduce motion for the world renderer (ART_DIRECTION 9): ambient loops (water ripples, the oil sheen) hold still
// when the player turns on Settings > Reduce motion or the OS asks for reduced motion. Machine and belt animation
// shows game state and keeps running.
//
// The UI applies its setting as the `rm` class on #ui (src/ui/index.ts applyMotion, which already folds in the OS
// preference); without the UI (ui=0, tests) the OS preference alone decides. `setReduceMotion` overrides both, so the
// game can also push the setting directly.

let forced: boolean | undefined;
let cached = false;
let checkedAt = -Infinity;
/** how often (ms) the DOM / media query is re-read */
const RECHECK_MS = 500;

/** Forces reduce motion on or off for the renderer; `undefined` goes back to following the UI / OS setting. */
export function setReduceMotion(on: boolean | undefined): void {
  forced = on;
  checkedAt = -Infinity;
}

/** True when ambient world animation should hold still. Cheap to call every frame (re-reads twice a second). */
export function reduceMotion(): boolean {
  if (forced !== undefined) return forced;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - checkedAt < RECHECK_MS) return cached;
  checkedAt = now;
  cached = read();
  return cached;
}

function read(): boolean {
  if (typeof document === 'undefined') return false;
  const ui = document.getElementById('ui');
  if (ui) return ui.classList.contains('rm');
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
