// Pure renderer helpers (no canvas): character facings and animation frames, the Guide's edge arrow geometry, emitter
// type mapping, gather-node richness stages and the deposit pad keying.
import { describe, expect, it } from 'vitest';
import { emitterKind } from '../src/render/fx';
import { edgePoint, insideInset } from '../src/render/guide';
import { charFrame, charRow, facingDir } from '../src/render/people';
import { nodeStage } from '../src/render/scene';
import { keyOutPad } from '../src/render/terrain';
import type { Sprite } from '../src/render/sprites';

const ROWS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function charSprite(): Sprite {
  return {
    id: 'aldric', procedural: false, rowOf: new Map(ROWS.map((r, i) => [r, i])),
    e: { file: 'x.png', frameW: 91, frameH: 102, frames: 16, fps: 8, anchorX: 29, anchorY: 69, cellsW: 0.6, cellsH: 0.6, rows: ROWS, dirs: 8,
      anims: { idle: [0, 1], walk: [2, 9], work: [10, 15] } },
  } as unknown as Sprite;
}

describe('characters', () => {
  it('maps a facing (radians clockwise from north) to the nearest of 8 rows', () => {
    expect(facingDir(0)).toBe(0);
    expect(facingDir(Math.PI / 2)).toBe(2); // east
    expect(facingDir(Math.PI)).toBe(4); // south
    expect(facingDir(-Math.PI / 2)).toBe(6); // west
    expect(facingDir((7 * Math.PI) / 4 + 0.1)).toBe(7);
    expect(facingDir(Math.PI * 2 - 0.1)).toBe(0);
    expect(facingDir(Math.PI / 8 + 0.01)).toBe(1);
  });

  it('plays each anim inside its frame range at the sheet fps', () => {
    const sp = charSprite();
    for (let t = 0; t < 3; t += 0.05) {
      const w = charFrame(sp, 'walk', t);
      expect(w).toBeGreaterThanOrEqual(2);
      expect(w).toBeLessThanOrEqual(9);
      const k = charFrame(sp, 'work', t);
      expect(k).toBeGreaterThanOrEqual(10);
      expect(k).toBeLessThanOrEqual(15);
      expect(charFrame(sp, 'idle', t)).toBeLessThanOrEqual(1);
    }
    expect(charFrame(sp, 'walk', 0)).toBe(2);
    expect(charFrame(sp, 'walk', 1 / 8)).toBe(3);
    expect(charRow(sp, 4)).toBe(4);
    expect(charRow(sp, -1)).toBe(7);
  });
});

describe('guide edge arrow', () => {
  const inset = { top: 100, right: 70, bottom: 150, left: 70 };
  it('puts the arrow on the inset rect, on the side facing the target', () => {
    const [x, y, , side] = edgePoint(5000, 400, 1600, 900, inset);
    expect(side).toBe('right');
    expect(x).toBeCloseTo(1600 - 70);
    expect(y).toBeGreaterThan(100);
    expect(y).toBeLessThan(750);
    const [, y2, , side2] = edgePoint(800, -4000, 1600, 900, inset);
    expect(side2).toBe('top');
    expect(y2).toBeCloseTo(100);
    expect(insideInset(800, 400, 1600, 900, inset)).toBe(true);
    expect(insideInset(20, 400, 1600, 900, inset)).toBe(false);
  });
});

describe('emitters and nodes', () => {
  it('maps every emitter type to something drawable', () => {
    expect(emitterKind('arc_sparks')).toBe('arc_sparks');
    expect(emitterKind('vent_vapour')).toBe('vapour');
    expect(emitterKind('steam')).toBe('steam');
    expect(emitterKind('embers')).toBe('embers');
    expect(emitterKind('something_new')).toBe('woodsmoke');
  });

  it('turns node richness into stages 1..4 (0 = empty)', () => {
    expect(nodeStage(0, 40)).toBe(0);
    expect(nodeStage(1, 40)).toBe(1);
    expect(nodeStage(10, 40)).toBe(1);
    expect(nodeStage(11, 40)).toBe(2);
    expect(nodeStage(40, 40)).toBe(4);
    expect(nodeStage(80, 40)).toBe(4);
  });
});

describe('deposit pad keying', () => {
  it('removes the ground pad and keeps the stone, frame by frame', () => {
    const fw = 40;
    const fh = 40;
    const w = fw * 2;
    const px = new Uint8ClampedArray(w * fh * 4);
    for (let f = 0; f < 2; f++) {
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          const i = (y * w + f * fw + x) * 4;
          const r = Math.hypot(x - 20, y - 20);
          if (r > 17) continue; // outside the pad: transparent
          const stone = r < 6 + f * 3;
          const noise = ((x * 7 + y * 13) % 5) - 2;
          px[i] = stone ? 60 : 120 + noise;
          px[i + 1] = stone ? 62 : 170 + noise;
          px[i + 2] = stone ? 66 : 110 + noise;
          px[i + 3] = 255;
        }
      }
    }
    keyOutPad(px, w, fh, fw, fh);
    const alpha = (f: number, x: number, y: number) => px[(y * w + f * fw + x) * 4 + 3];
    expect(alpha(0, 20, 20)).toBe(255); // stone
    expect(alpha(1, 27, 20)).toBe(255); // the bigger stone of frame 2
    expect(alpha(0, 20, 6)).toBe(0); // pad
    expect(alpha(0, 30, 28)).toBe(0);
    expect(alpha(1, 20, 35)).toBe(0);
  });
});
