// The game layer's logistics presentation (src/game/logistics.ts): drone hops placed by sim time with the Roblox
// edition's WorldFx shape, the 24-drone cap, logistic robots' level legs, robots from the sim's flights, and the
// blueprint stamp preview. Pure TypeScript (no DOM).
import { describe, expect, it } from 'vitest';
import { apply, debug, setRecipe, type SimEvent } from '../src/sim/index';
import { LogiFx, stampPreview } from '../src/game/logistics';
import { build, flat, must, testWorld } from './helpers';

const hop = (from: [number, number], to: [number, number], style?: 'logistic'): Extract<SimEvent, { type: 'drone' }> => {
  const e: Extract<SimEvent, { type: 'drone' }> = { type: 'drone', world: 'earth', from, to, item: 'wood' };
  if (style) e.style = style;
  return e;
};

describe('drone hops (WorldFx drone shape on sim time)', () => {
  it('arcs from A to B: 3 studs up at the ends, 3 + lift at the middle, gone after clamp(dist / 28, 0.8, 4) s', () => {
    const w = testWorld({ map: flat(40, 30) });
    const C = w.db.data.config.CELL;
    const fx = new LogiFx();
    fx.onEvent(w, hop([2, 5], [12, 5]), 10); // 10 cells = 40 studs: 1.43 s, lift clamp(10, 4, 14) = 10
    const dur = Math.min(4, Math.max(0.8, (10 * C) / 28));
    const [a] = fx.flyers(w, 10);
    expect(a!.kind).toBe('drone');
    expect(a!.x).toBeCloseTo(2);
    expect(a!.h).toBeCloseTo(3 / C);
    const [m] = fx.flyers(w, 10 + dur / 2);
    expect(m!.x).toBeCloseTo(7);
    expect(m!.h).toBeCloseTo((3 + 10) / C);
    expect(fx.flyers(w, 10 + dur + 0.01)).toEqual([]);
  });

  it('keeps at most 24 hub drones in the air; logistic robot legs fly level and do not count', () => {
    const w = testWorld({ map: flat(40, 30) });
    const fx = new LogiFx();
    for (let i = 0; i < 30; i++) fx.onEvent(w, hop([1, 1], [9, 9]), 0);
    fx.onEvent(w, hop([1, 1], [11, 1], 'logistic'), 0);
    const f = fx.flyers(w, 0.5);
    expect(f.filter((x) => x.kind === 'drone')).toHaveLength(24);
    const lg = f.find((x) => x.kind === 'logistic')!;
    expect(lg.h).toBeCloseTo(3 / w.db.data.config.CELL);
    // drones on another world are not drawn
    fx.clear();
    fx.onEvent(w, { ...hop([1, 1], [9, 9]), world: 'moon' }, 0);
    expect(fx.flyers(w, 0.5)).toEqual([]);
  });
});

describe('stamp preview', () => {
  it('centres the blueprint on the cursor and checks each building like the build ghost', () => {
    const w = testWorld({ map: flat(40, 30) });
    debug.research(w, 'blueprint_logbook');
    const bench = build(w, 'workbench', 10, 10);
    must(setRecipe(w, bench, 'primitive_notes'));
    must(apply(w, { type: 'bpCopy', x1: 10, z1: 10, x2: 10, z2: 10 }));
    const d = w.db.buildings.get('workbench')!;
    const pv = stampPreview(w, { mode: 'stamp', lib: 'clip', name: 'Clipboard', rot: 0, flip: false }, [20, 20]);
    expect(pv.cells).toHaveLength(1);
    expect([pv.cx, pv.cz]).toEqual([20 - Math.floor(d.size[0] / 2), 20 - Math.floor(d.size[1] / 2)]);
    expect(pv.cells[0]!.ok).toBe(true);
    // over the bench itself it does not fit
    const over = stampPreview(w, { mode: 'stamp', lib: 'clip', name: 'Clipboard', rot: 0, flip: false }, [10 + Math.floor(d.size[0] / 2), 10 + Math.floor(d.size[1] / 2)]);
    expect(over.cells[0]!.ok).toBe(false);
    expect(over.reason).toBe('Nothing fits there');
    // stamping at the preview's anchor places the ghost there
    const r = must(apply(w, { type: 'bpPlace', lib: 'clip', cx: pv.cx, cz: pv.cz, rot: 0 })) as { placed: number };
    expect(r.placed).toBe(1);
  });
});
