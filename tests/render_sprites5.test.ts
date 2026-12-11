// Sprite round 5 wiring that runs without a canvas: the flyers' heading rows, the combat units' anim choice (death >
// attack > hit > move), the shore atlas' corner order, turret head rows by bearing, which sheets load lazily, the
// journey sheet ids and the planets' ore patches staying off green.
import { describe, expect, it } from 'vitest';
import { AREA_PALETTES } from '../src/render/areas';
import { DYING_SECS, unitAnim } from '../src/render/combat';
import { bodySheetId, rocketSheetId } from '../src/render/journey';
import { headingRow } from '../src/render/logistics';
import { headRow, standKey } from '../src/render/renderer';
import { lazySheet, loopCell, type Sprite, type SpriteEntry } from '../src/render/sprites';
import { pipelineIndex } from '../src/render/terrain';

const ROWS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function unitSprite(anims: Record<string, [number, number]>, frames = 24, extra: Partial<SpriteEntry> = {}): Sprite {
  return {
    id: 'u', procedural: false, rowOf: new Map(ROWS.map((r, i) => [r, i])),
    e: { file: 'units/u.png', frameW: 100, frameH: 100, frames, fps: 8, anchorX: 50, anchorY: 80, cellsW: 1, cellsH: 1, rows: ROWS,
      dirs: 8, anims, ...extra },
  } as unknown as Sprite;
}
const FULL: Record<string, [number, number]> = { idle: [0, 1], walk: [2, 9], attack: [10, 15], hit: [16, 17], death: [18, 23], fly: [2, 9] };
const NOATK: Record<string, [number, number]> = { idle: [0, 1], walk: [2, 9], hit: [10, 11], death: [12, 17] };
type UnitState = Parameters<typeof unitAnim>[1];
const st = (o: Partial<UnitState>): UnitState => ({ moving: false, flying: false, ...o });

describe('combat unit anims', () => {
  it('ranks death over attack over hit over moving', () => {
    const sp = unitSprite(FULL);
    expect(unitAnim(sp, st({ dyingAgo: 0.2, attackAgo: 0.1, hitAgo: 0, moving: true }), 5)).toEqual(['death', 0.2]);
    expect(unitAnim(sp, st({ attackAgo: 0.3, hitAgo: 0, moving: true }), 5)).toEqual(['attack', 0.3]);
    expect(unitAnim(sp, st({ attackAgo: 0.76, hitAgo: 0.1, moving: true }), 5)[0]).toBe('hit'); // the swing is over at 6/8 s
    expect(unitAnim(sp, st({ moving: true }), 5)).toEqual(['walk', 5]);
    expect(unitAnim(sp, st({ moving: true, flying: true }), 5)).toEqual(['fly', 5]);
    expect(unitAnim(sp, st({}), 5)).toEqual(['idle', 5]);
  });

  it('never swings a sheet without an attack, and falls only with a death', () => {
    const sp = unitSprite(NOATK, 18);
    expect(unitAnim(sp, st({ attackAgo: 0.1 }), 2)[0]).toBe('idle');
    const noDeath = unitSprite({ idle: [0, 1], walk: [2, 9] }, 10);
    expect(unitAnim(noDeath, st({ dyingAgo: 0.1, moving: true }), 2)[0]).toBe('walk');
    expect(DYING_SECS).toBeGreaterThan(6 / 8); // the 6-frame fall plays out before the body fades
  });
});

describe('flyer heading rows', () => {
  it('maps a heading (radians, 0 = east, y down) to the nearest of N..NW', () => {
    expect(headingRow(-Math.PI / 2)).toBe('N');
    expect(headingRow(0)).toBe('E');
    expect(headingRow(Math.PI / 2)).toBe('S');
    expect(headingRow(Math.PI)).toBe('W');
    expect(headingRow(-Math.PI / 4)).toBe('NE');
    expect(headingRow((3 * Math.PI) / 4)).toBe('SW');
  });
});

describe('dual-grid shore atlas', () => {
  it('swaps the bottom corners from TL1 TR2 BL4 BR8 to the pipeline TL1 TR2 BR4 BL8', () => {
    expect(pipelineIndex(0)).toBe(0);
    expect(pipelineIndex(1)).toBe(1);
    expect(pipelineIndex(2)).toBe(2);
    expect(pipelineIndex(4)).toBe(8);
    expect(pipelineIndex(8)).toBe(4);
    expect(pipelineIndex(15)).toBe(15);
    const seen = new Set<number>();
    for (let c = 0; c < 16; c++) seen.add(pipelineIndex(c));
    expect(seen.size).toBe(16);
  });
});

describe('turret heads', () => {
  const turret = { file: 'buildings/t.png', frames: 1, fps: 0, anchorX: 0, anchorY: 0, frameW: 64, frameH: 64, aim: true } as unknown as SpriteEntry;
  const rb = (e: SpriteEntry, rows: string[]) => ({
    gx: 10.5, gz: 10.5, row: 0, sprite: { id: 't', e, procedural: false, rowOf: new Map(rows.map((r, i) => [r, i])) },
  }) as unknown as Parameters<typeof headRow>[0];

  it('turns the head to the row of its target bearing', () => {
    const b = rb(turret, ROWS);
    expect(headRow(b, { aim: [10.5, 2] } as never)).toBe(0); // north
    expect(headRow(b, { aim: [20, 10.5] } as never)).toBe(2); // east
    expect(headRow(b, { aim: [10.5, 20] } as never)).toBe(4); // south
    expect(headRow(b, { aim: [2, 2] } as never)).toBe(7); // north-west
    expect(headRow(b, {} as never)).toBe(0); // no target yet: its rotation row
  });

  it("shows an EMP mine's spent row once it has gone off", () => {
    const mine = rb({ ...turret, aim: undefined } as unknown as SpriteEntry, ['armed', 'spent']);
    expect(headRow(mine, {} as never)).toBe(0);
    expect(headRow(mine, { spent: true } as never)).toBe(1);
  });
});

describe('lazy sheets and loops', () => {
  it('loads the units, voyage and fx folders on first use only', () => {
    const e = (file: string) => ({ file }) as SpriteEntry;
    expect(lazySheet(e('units/cold_heart.png'))).toBe(true);
    expect(lazySheet(e('voyage/rocket_daybreak.png'))).toBe(true);
    expect(lazySheet(e('fx/suit_thruster.png'))).toBe(true);
    expect(lazySheet(e('buildings/assembler.png'))).toBe(false);
    expect(lazySheet(e('characters/orrin.png'))).toBe(false);
  });

  it('loops a sheet row at its fps, or holds its last frame once', () => {
    const sp = unitSprite({}, 6, { fps: 10 });
    expect(loopCell(sp, 0)).toEqual([0, 0]);
    expect(loopCell(sp, 0.25, 2)).toEqual([2, 2]);
    expect(loopCell(sp, 0.65)).toEqual([0, 0]);
    expect(loopCell(sp, 3, 0, true)).toEqual([5, 0]);
  });
});

describe('journey sheets', () => {
  it('names each rocket tier, side and rear', () => {
    expect(rocketSheetId({ name: 'Firstlight', tier: 0 }, false)).toBe('rocket_firstlight');
    expect(rocketSheetId({ name: 'Pathfinder' }, false)).toBe('rocket_pathfinder');
    expect(rocketSheetId({ name: 'x', tier: 5 }, true)).toBe('rocket_daybreak_rear');
    expect(rocketSheetId({ name: 'Warpship' }, false)).toBe('rocket_warpship');
  });

  it("lands on the giant planets' moons", () => {
    expect(bodySheetId('mars')).toBe('body_mars');
    expect(bodySheetId('jupiter')).toBe('body_europa');
    expect(bodySheetId('saturn')).toBe('body_titan');
    expect(bodySheetId('sun')).toBe('body_sun');
  });
});

describe('planet ore patches', () => {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
  it("lays no green patch on Mars' red ground (thorium's olive pebbles)", () => {
    const mars = AREA_PALETTES['mars']!;
    expect(Object.keys(mars.deposits ?? {}).length).toBeGreaterThan(0);
    for (const [item, pal] of Object.entries(mars.deposits ?? {})) {
      // the base and the light tone cover the patch: neither may lean green
      for (const c of [pal[0], pal[1], pal[2]]) {
        const [r, g, b] = rgb(c);
        expect(g > r + 4 && g > b + 4, `${item} ${c} is green`).toBe(false);
      }
    }
  });
});

describe('people inside a footprint', () => {
  it('draws someone standing inside a building in front of it; flat pieces and their own row stay as they were', () => {
    expect(standKey(10.5)).toBeCloseTo(10.7);
    // a 3x3 placed over the player (rows 9-11, front edge 12) sorts before the body, not over it
    expect(standKey(10.5, { sortZ: 12, flat: false })).toBeGreaterThan(12);
    // belts stay under the feet; a footprint ending in the player's own row changes nothing
    expect(standKey(10.5, { sortZ: 12, flat: true })).toBeCloseTo(10.7);
    expect(standKey(10.9, { sortZ: 11, flat: false })).toBeCloseTo(11.1);
  });
});
