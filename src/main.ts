// Entry point. URL parameters (all optional):
//   ?demo=1          prebuilt demo factory (no autosave)        ?bench=N   render benchmark, N x N blocks (no autosave)
//   ?seed=N          new game with this seed (also ?new=1 to ignore the autosave)
//   ?x= &z= &zoom=   camera (cells, CSS px per cell)            ?warm=S    run the sim S seconds before the first frame
//   ?ui=0            hide the interface                         ?debug=1   fps / draw-time readout
//   ?title=0         skip the title screen (play mode)
//   ?sprites=0       ignore public/sprites (procedural fallback only)
//   ?versus=http://127.0.0.1:8790&vsuser=Name   Versus on a local node (tools/versus-local.mjs)
// Desktop (Electron) only: saves go to files in app data. No-op in the browser. Keep it the first import.
import './platform/desktop';
import { createWorld, debug, type World } from './sim/index';
import { Icons } from './render/icons';
import { SpriteStore } from './render/sprites';
import { injectCssVariables } from './ui/tokens';
import { buildBench, buildDemo } from './game/demo';
import { Game, type GameMode } from './game/game';
import { readSave } from './game/save';
import { mountUi } from './ui/index';
import type { GameApi } from './game/api';

declare global {
  interface Window {
    /** the running game's API (debugging, tests, the UI pass) */
    rc?: GameApi;
    rcReady?: boolean;
    /** the UI (headless UI tests) and the sim's sandbox helpers (screenshot setups) */
    rcUi?: unknown;
    rcDebug?: typeof debug;
  }
}

async function boot(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const num = (k: string): number | undefined => {
    const v = q.get(k);
    if (v === null || v === '') return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  injectCssVariables();
  const store = new SpriteStore('./');
  if (q.get('sprites') !== '0') {
    await store.init();
    store.watch(8000);
  }
  let mode: GameMode = 'play';
  let world: World;
  let fromSave = false;
  const seed = num('seed');
  if (q.get('demo') === '1') {
    mode = 'demo';
    world = buildDemo(seed ?? 7);
  } else if (q.has('bench')) {
    mode = 'bench';
    world = buildBench(num('bench') ?? 11);
  } else {
    const saved = q.get('new') === '1' || seed !== undefined ? undefined : readSave();
    fromSave = saved !== undefined;
    world = saved ?? createWorld({ seed: seed ?? Math.floor(Math.random() * 1e9) });
  }
  const canvas = document.getElementById('world') as HTMLCanvasElement;
  const icons = new Icons(store, world.db.items);
  const game = new Game(world, canvas, store, icons, { mode, autosave: mode === 'play' ? world.db.data.config.AUTOSAVE : 0 });
  game.attach();
  const warm = num('warm');
  if (warm) game.warm(warm);
  if (mode === 'demo') game.api.camera.set(41, 45, 48);
  if (mode === 'bench') game.api.camera.set(world.state.map.width / 2, world.state.map.height / 2, 24);
  const x = num('x');
  const z = num('z');
  const zoom = num('zoom');
  if (x !== undefined && z !== undefined) game.api.camera.set(x, z, zoom);
  else if (zoom !== undefined) game.cam.setZoom(zoom);
  const hidden = q.get('ui') === '0';
  window.rcUi = mountUi(game.api, document.getElementById('app')!, {
    title: mode === 'play' && !hidden && q.get('title') !== '0',
    fromSave,
    hidden,
    debug: q.get('debug') === '1',
  });
  document.getElementById('boot')?.remove();
  window.rc = game.api;
  window.rcDebug = debug;
  game.start();
  window.rcReady = true;
  // Versus (?versus=<local node>&vsuser=<name>, a saved local node, or Zenith.net's launcher token): in the background
  void game.connectVersus().catch((e: unknown) => console.warn('[versus]', e));
  // the store (?store=mock on a loopback page, Zenith.net once configured; otherwise "not available yet")
  void game.api.store().start().catch((e: unknown) => console.warn('[store]', e));
}

boot().catch((e) => {
  console.error(e);
  const b = document.getElementById('boot');
  if (b) b.textContent = `Failed to start: ${e instanceof Error ? e.message : String(e)}`;
});
