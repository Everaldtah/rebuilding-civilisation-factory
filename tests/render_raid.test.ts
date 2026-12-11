// The Versus raid arena's sheets (art/REQUESTS.md 17, sprite round 7): every arena id resolves in sprites.json with its
// files (and the 32 px copy) on disk, lazily, in the layout render/versus.ts reads; the drop pod's and the vaults' frame
// choice; the team band's rows.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BAND, bandRows } from '../src/render/combat';
import { lazySheet, type SpriteEntry } from '../src/render/sprites';
import { podFrame, RAID_SHEETS, vaultFrame } from '../src/render/versus';

const PUB = new URL('../public/sprites/', import.meta.url);
const J = JSON.parse(readFileSync(new URL('sprites.json', PUB), 'utf8')) as Record<string, SpriteEntry>;
const entry = (id: string): SpriteEntry => {
  const e = J[id];
  if (!e) throw new Error(`${id} missing from sprites.json`);
  return e;
};
const anims = (e: SpriteEntry) => e.anims as Record<string, [number, number]>;

describe('raid arena sheets', () => {
  it('resolve every arena id, lazily, with its files and 32 px copy on disk', () => {
    for (const id of RAID_SHEETS) {
      const e = entry(id);
      expect(lazySheet(e), id).toBe(true);
      expect(existsSync(new URL(e.file, PUB)), e.file).toBe(true);
      if (e.shadow) expect(existsSync(new URL(e.shadow, PUB)), e.shadow).toBe(true);
      expect(e.lo, `${id} lo`).toBeDefined();
      expect(existsSync(new URL(e.lo!.file, PUB)), e.lo!.file).toBe(true);
      expect(e.frameW).toBeGreaterThan(0);
      expect(e.frameH).toBeGreaterThan(0);
    }
  });

  it('lay out the frames and points versus.ts reads', () => {
    const ring = entry('raid_ring');
    expect(ring.frames).toBe(8);
    expect(ring.points?.light).toBeDefined();
    const pod = entry('drop_pod');
    expect(pod.frames).toBe(24);
    expect(anims(pod)).toEqual({ open: [0, 7], steam: [8, 15], idle: [16, 23] });
    expect(pod.overlay).toBeUndefined();
    expect(pod.shadow).toBeDefined();
    expect(pod.emit?.filter((p) => p.type === 'steam').length).toBe(4);
    for (const id of ['vault_core', 'vault']) {
      const v = entry(id);
      expect(v.frames, id).toBe(16);
      expect(anims(v), id).toEqual({ idle: [0, 7], hit: [8, 11], breached: [12, 15] });
      expect(v.base, id).toBe('storehouse');
      expect(v.points?.core, id).toBeDefined();
      expect(v.shadow, id).toBeUndefined();
    }
    const drone = entry('sentry_drone');
    expect(drone.dirs).toBe(8);
    expect(drone.rows).toEqual(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);
    expect(anims(drone)).toMatchObject({ idle: [0, 1], fly: [2, 9], attack: [10, 15], hit: [16, 17], death: [18, 23] });
    expect(drone.frameH).toBeLessThanOrEqual(256);
    expect(entry('fx_breach').frames).toBe(10);
    expect(entry('fx_sail_strike').frames).toBe(6);
    for (const id of ['fx_breach', 'fx_sail_strike']) expect(entry(id).loops, id).toBe(false);
  });
});

describe('raid arena frames', () => {
  const pod = { frames: 24, fps: 8, anims: { open: [0, 7], steam: [8, 15], idle: [16, 23] } } as unknown as SpriteEntry;
  it('opens the pod once as the arena starts, steams while the raiders wait, idles in the fight', () => {
    expect(podFrame(pod, 0, 'approach', 5)).toBe(0);
    expect(podFrame(pod, 0.5, 'approach', 5)).toBe(4);
    expect(podFrame(pod, 0.99, 'approach', 5)).toBe(7);
    expect(podFrame(pod, 3, 'approach', 0)).toBe(8);
    expect(podFrame(pod, 3, 'lobby', 0.5)).toBe(12);
    expect(podFrame(pod, 30, 'fight', 0)).toBe(16);
    expect(podFrame(pod, 30, 'fight', 1.125)).toBe(17);
    expect(podFrame(pod, 30, 'over', 7)).toBe(16);
  });

  const v = { frames: 16, fps: 8, anims: { idle: [0, 7], hit: [8, 11], breached: [12, 15] } } as unknown as SpriteEntry;
  it('picks a vault frame: breached (held) over a hit over idle', () => {
    expect(vaultFrame(v, { dead: false }, 0.25)).toBe(2);
    expect(vaultFrame(v, { dead: false, hitAgo: 0 }, 0.25)).toBe(8);
    expect(vaultFrame(v, { dead: false, hitAgo: 0.3 }, 0.25)).toBe(10);
    expect(vaultFrame(v, { dead: false, hitAgo: 0.6 }, 0.25)).toBe(2);
    expect(vaultFrame(v, { dead: true, downAgo: 0 }, 0)).toBe(12);
    expect(vaultFrame(v, { dead: true, downAgo: 0.2 }, 0)).toBe(13);
    expect(vaultFrame(v, { dead: true, downAgo: 9 }, 0)).toBe(15);
    expect(vaultFrame(v, { dead: true, hitAgo: 0 }, 0)).toBe(15);
  });
});

describe('team band', () => {
  it('sits across the chest: inside the figure, below the head', () => {
    const [y0, y1] = bandRows(18, 70);
    expect(y0).toBeLessThan(y1);
    expect(y0).toBeGreaterThan(18 + (70 - 18) * 0.2);
    expect(y1).toBeLessThan(70 - (70 - 18) * 0.4);
    expect(BAND.to - BAND.from).toBeGreaterThan(0.05);
  });
});
