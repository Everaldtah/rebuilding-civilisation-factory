// Renderer frame math (no canvas): building overlay frame selection, animated water frames and world-position
// sampling, the oil sheen hue mix, the held-item path of inserter arms and reduce motion without a DOM.
import { describe, expect, it } from 'vitest';
import {
  overlayCell, overlayFrame, SHEEN_ALPHA, SHEEN_HUES, SHEEN_PERIOD, sheenMix, waterFrames, waterMatrix, waterTexel,
} from '../src/render/anim';
import { handHeight, handPos, heldItemPos, Interp } from '../src/render/interp';
import { reduceMotion, setReduceMotion } from '../src/render/motion';
import { BELT_ITEM_H, HAND_H } from '../src/render/projection';

describe('building overlays', () => {
  // sprites.json asteroid_tug overlay: 17 frames at 12 fps, idle [0, 0], work [1, 16]
  const ov = { frames: 17, fps: 12, idle: [0, 0] as [number, number], work: [1, 16] as [number, number] };

  it('holds the idle frame while not working', () => {
    for (let t = 0; t < 4; t += 0.13) expect(overlayFrame(ov, false, t)).toBe(0);
  });

  it('plays the work range at the overlay fps and loops it', () => {
    expect(overlayFrame(ov, true, 0)).toBe(1);
    expect(overlayFrame(ov, true, 1 / 12 + 1e-6)).toBe(2);
    expect(overlayFrame(ov, true, 15 / 12 + 1e-6)).toBe(16);
    expect(overlayFrame(ov, true, 16 / 12 + 1e-6)).toBe(1); // 16 frames in the loop
    const seen = new Set<number>();
    for (let t = 0; t < 3; t += 1 / 48) {
      const f = overlayFrame(ov, true, t);
      expect(f).toBeGreaterThanOrEqual(1);
      expect(f).toBeLessThanOrEqual(16);
      seen.add(f);
    }
    expect(seen.size).toBe(16);
  });

  it('uses its own fps, not the body sheet fps', () => {
    const slow = { ...ov, fps: 6 };
    expect(overlayFrame(slow, true, 1 / 12 + 1e-6)).toBe(1);
    expect(overlayFrame(slow, true, 1 / 6 + 1e-6)).toBe(2);
  });

  it('plays an idle loop and tolerates missing ranges', () => {
    const idleLoop = { frames: 9, fps: 10, idle: [0, 3] as [number, number], work: [4, 8] as [number, number] };
    expect(overlayFrame(idleLoop, false, 0.25)).toBe(2);
    expect(overlayFrame(idleLoop, false, 0.45)).toBe(0);
    expect(overlayFrame({ frames: 8, fps: 8 }, true, 0.5)).toBe(4); // no work range: the whole strip
    expect(overlayFrame({ frames: 8, fps: 8 }, false, 0.5)).toBe(0); // no idle range: frame 0
    expect(overlayFrame({ frames: 1, fps: 12 }, true, 3)).toBe(0);
    // ranges past the strip are clamped
    expect(overlayFrame({ frames: 5, fps: 10, work: [1, 9] }, true, 0.75)).toBeLessThanOrEqual(4);
  });

  it('wraps frames into rows after `cols` and stacks direction rows', () => {
    // orbital_shipyard: 13 frames, cols 10 -> 2 sheet rows per direction
    const ship = { frames: 13, fps: 12, cols: 10 };
    expect(overlayCell(ship, 0, 0)).toEqual([0, 0]);
    expect(overlayCell(ship, 9, 0)).toEqual([9, 0]);
    expect(overlayCell(ship, 10, 0)).toEqual([0, 1]);
    expect(overlayCell(ship, 12, 0)).toEqual([2, 1]);
    expect(overlayCell(ship, 3, 2)).toEqual([3, 4]);
    // no cols: one row per direction
    expect(overlayCell(ov, 16, 0)).toEqual([16, 0]);
    expect(overlayCell(ov, 5, 3)).toEqual([5, 3]);
    // cols >= frames means no wrap
    expect(overlayCell({ frames: 6, fps: 8, cols: 6 }, 5, 1)).toEqual([5, 1]);
  });
});

describe('animated water', () => {
  it('picks floor(t * 8) mod 16 and cross-fades to the next frame', () => {
    expect(waterFrames(0, 8, 16)).toEqual({ f0: 0, f1: 1, mix: 0 });
    const a = waterFrames(0.3, 8, 16); // 2.4 frames
    expect(a.f0).toBe(2);
    expect(a.f1).toBe(3);
    expect(a.mix).toBeCloseTo(0.4, 6);
    const b = waterFrames(1.99, 8, 16); // 15.92 frames
    expect(b.f0).toBe(15);
    expect(b.f1).toBe(0); // the loop wraps to frame 0
    expect(b.mix).toBeCloseTo(0.92, 6);
    const c = waterFrames(2 + 0.3, 8, 16); // two seconds = one full loop later
    expect(c.f0).toBe(2);
    expect(c.mix).toBeCloseTo(0.4, 6);
    for (let t = 0; t < 5; t += 0.037) {
      const w = waterFrames(t, 8, 16);
      expect(w.f0).toBe(Math.floor(t * 8) % 16);
      expect(w.mix).toBeGreaterThanOrEqual(0);
      expect(w.mix).toBeLessThan(1);
    }
  });

  it('holds frame 0 with no fade when motion is reduced', () => {
    for (const t of [0, 0.3, 7.77]) expect(waterFrames(t, 8, 16, true)).toEqual({ f0: 0, f1: 1, mix: 0 });
  });

  it('samples the normals by world position: cell (cx, cy) -> ((cx * 64) mod 256, (cy * 64) mod 256)', () => {
    expect(waterTexel(0, 0, 256, 64)).toEqual([0, 0]);
    expect(waterTexel(3, 5, 256, 64)).toEqual([192, 64]);
    expect(waterTexel(4, 9, 256, 64)).toEqual([0, 64]);
    expect(waterTexel(-1, -6, 256, 64)).toEqual([192, 128]);
    // the pattern matrix puts texel (cx * 64) of the repeating tile on world cell cx, whatever the camera does
    for (const [wx, wy, cellPx] of [[0, 0, 64], [-517.25, 233.5, 24], [1033, -88, 12.5]] as const) {
      const [a, , , d, e, f] = waterMatrix(wx, wy, cellPx, 64);
      for (const [cx, cy] of [[0, 0], [3, 5], [17, 2], [-2, 9]] as const) {
        // screen px of the cell's corner -> texture px (inverse of the matrix), then into the 256 px tile
        const u = ((wx + cx * cellPx) - e) / a;
        const v = ((wy + cy * cellPx) - f) / d;
        const [tu, tv] = waterTexel(cx, cy, 256, 64);
        expect((((u % 256) + 256) % 256)).toBeCloseTo(tu, 6);
        expect((((v % 256) + 256) % 256)).toBeCloseTo(tv, 6);
      }
    }
  });
});

describe('oil sheen', () => {
  it('splits ~20% between two neighbouring hue anchors and cycles slowly', () => {
    for (let t = 0; t < 30; t += 0.7) {
      const [i, j, ai, aj] = sheenMix(t, 4, 9);
      expect(j).toBe((i + 1) % SHEEN_HUES.length);
      expect(ai + aj).toBeCloseTo(SHEEN_ALPHA, 9);
      expect(ai).toBeGreaterThanOrEqual(0);
      expect(aj).toBeGreaterThanOrEqual(0);
    }
    // one full period later the same mix comes back
    const a = sheenMix(3.1, 2, 7);
    const b = sheenMix(3.1 + SHEEN_PERIOD, 2, 7);
    expect(b[0]).toBe(a[0]);
    expect(b[2]).toBeCloseTo(a[2], 6);
    // slow: a tenth of a second moves the hue by well under one anchor step
    const c = sheenMix(3.2, 2, 7);
    const pos = (m: number[]) => m[0]! + m[3]! / SHEEN_ALPHA;
    expect(Math.abs(pos(c) - pos(a))).toBeLessThan(0.1);
    // neighbouring cells are a little apart, so a patch does not flash one colour
    expect(sheenMix(0, 0, 0)).not.toEqual(sheenMix(0, 3, 0));
  });

  it('stops cycling under reduce motion', () => {
    expect(sheenMix(0, 5, 5, true)).toEqual(sheenMix(12.3, 5, 5, true));
  });
});

describe('inserter held items', () => {
  it('rides the swing at hand height and arcs up mid-swing', () => {
    expect(handHeight(0)).toBeCloseTo(HAND_H, 9);
    expect(handHeight(Math.PI)).toBeCloseTo(HAND_H, 9);
    expect(handHeight(Math.PI / 2)).toBeGreaterThan(HAND_H);
    const [x, z, h] = heldItemPos(5, 5, 0, 1, Math.PI / 2);
    const [hx, hz] = handPos(5, 5, 0, 1, Math.PI / 2);
    expect([x, z]).toEqual([hx, hz]);
    expect(h).toBeCloseTo(handHeight(Math.PI / 2), 9);
  });

  it('starts at the picked item, then eases onto the swing path', () => {
    const pick = { x: 5.62, z: 3.71, h: BELT_ITEM_H, w: 1 };
    // rot 0 picks from the north cell (5, 4) and drops south
    const at0 = heldItemPos(5, 5, 0, 1, 0, pick);
    expect(at0[0]).toBeCloseTo(pick.x, 9);
    expect(at0[1]).toBeCloseTo(pick.z, 9);
    expect(at0[2]).toBeCloseTo(BELT_ITEM_H, 9);
    const far = heldItemPos(5, 5, 0, 1, 1.5, pick);
    const path = heldItemPos(5, 5, 0, 1, 1.5);
    expect(far).toEqual(path);
    // continuous: small angle steps move the item by small amounts
    let prev = heldItemPos(5, 5, 0, 1, 0, pick);
    for (let a = 0.02; a <= Math.PI; a += 0.02) {
      const p = heldItemPos(5, 5, 0, 1, a, pick);
      expect(Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2])).toBeLessThan(0.08);
      prev = p;
    }
    // weight 0 = no pull at all
    expect(heldItemPos(5, 5, 0, 1, 0, { ...pick, w: 0 })).toEqual(heldItemPos(5, 5, 0, 1, 0));
  });

  it('does not jump when an inserter picks an item off a belt', () => {
    const ip = new Interp();
    const arm = { uid: 'i1', cx: 5, cz: 5, rot: 0 as const, reach: 1, status: 'working' as const, progress: 0, angle: 0,
      handX: 0, handZ: 0, ticks: 3 };
    const belt = { tok: 7, item: 'stone', uid: 'b1', x: 5.5, z: 4.38, progress: 0.4 };
    ip.push({ tick: 1, belts: [belt], arms: [{ ...arm }], buildings: [] });
    ip.push({ tick: 2, belts: [{ ...belt, z: 4.6, progress: 0.6 }], arms: [{ ...arm }], buildings: [] });
    // tick 3: the arm takes the item (progress 0, angle 0)
    ip.push({ tick: 3, belts: [], arms: [{ ...arm, holding: 'stone', tok: 7 }], buildings: [] });
    const pick: { x: number; z: number; h: number }[] = [];
    const out = ip.arms(1, [], pick as never);
    // the item waits on the belt where it was, and the hand has reached it by the end of the tick
    expect(pick.length).toBe(1);
    const end = heldItemPos(out[0]!.cx, out[0]!.cz, out[0]!.rot, out[0]!.reach, out[0]!.angle, out[0]!.pick);
    expect(end[0]).toBeCloseTo(pick[0]!.x, 6);
    expect(end[1]).toBeCloseTo(pick[0]!.z, 6);
    expect(end[2]).toBeCloseTo(pick[0]!.h, 6);
    // the hand starts the tick on its own path (no snap towards the item)
    const start = ip.arms(0, [], [])[0]!;
    expect(start.pick?.w ?? 0).toBeCloseTo(0, 6);
    // tick 4: held, a third of the swing; at blend 0 the item is still exactly where the belt left it
    ip.push({ tick: 4, belts: [], arms: [{ ...arm, holding: 'stone', tok: 7, progress: 1 / 3, angle: Math.PI / 3 }], buildings: [] });
    const held = ip.arms(0, [], [])[0]!;
    expect(held.item).toBe('stone');
    const p0 = heldItemPos(held.cx, held.cz, held.rot, held.reach, held.angle, held.pick);
    expect(p0[0]).toBeCloseTo(pick[0]!.x, 6);
    expect(p0[1]).toBeCloseTo(pick[0]!.z, 6);
    expect(p0[2]).toBeCloseTo(pick[0]!.h, 6);
  });

  it('drops from where the hand held the item', () => {
    const ip = new Interp();
    const arm = { uid: 'i1', cx: 5, cz: 5, rot: 0 as const, reach: 1, status: 'working' as const, progress: 0, angle: 0,
      handX: 0, handZ: 0, ticks: 3 };
    ip.push({ tick: 1, belts: [], arms: [{ ...arm, holding: 'stone', tok: 9, progress: 2 / 3, angle: (2 * Math.PI) / 3 }], buildings: [] });
    const before = ip.arms(1, [], [])[0]!;
    const hand = heldItemPos(before.cx, before.cz, before.rot, before.reach, before.angle, before.pick);
    // next tick the item is on the south belt and the arm is empty at the drop end
    ip.push({ tick: 2, belts: [{ tok: 9, item: 'stone', uid: 'b2', x: 5.5, z: 6.1, progress: 0 }],
      arms: [{ ...arm, sinceDrop: 0 }], buildings: [] });
    const items = ip.items(0, []);
    expect(items.length).toBe(1);
    expect(items[0]!.x).toBeCloseTo(hand[0], 6);
    expect(items[0]!.z).toBeCloseTo(hand[1], 6);
    expect(items[0]!.h).toBeCloseTo(hand[2], 6);
  });
});

describe('reduce motion', () => {
  it('follows the override and defaults to off without a DOM', () => {
    setReduceMotion(undefined);
    expect(reduceMotion()).toBe(false);
    setReduceMotion(true);
    expect(reduceMotion()).toBe(true);
    setReduceMotion(false);
    expect(reduceMotion()).toBe(false);
    setReduceMotion(undefined);
  });
});
