// Looks in the world (src/render/looks.ts): the mask recolour (suit paints, ship liveries), the theme's material
// classes, the trail ribbon, the title plate, the paint chain over the avatar's sheets, and the shipped masks still
// fitting their sheets (sprites.json `_looks`, art/pipeline/looks_pack.py).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classWeights, lookId, looksFor, lum, maskFits, partTable, plateLayout, recolour, roleOf, shadeTo, suitColours, TEAM_COLOR,
  themeDelta, themeLut, themePixels, titleText, TRAIL_HALF, TRAIL_MIN_LEN, trailColour, trailRibbon, TrailTracker,
  type MaskInfo,
} from '../src/render/looks';
import { type Sheet, type Sprite, type SpriteEntry, SpriteStore } from '../src/render/sprites';
import { COSMETICS, cosmeticById } from '../src/store/catalogue';

const ROOT = path.resolve(__dirname, '..');
const SPRITES = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/sprites/sprites.json'), 'utf8')) as Record<string, SpriteEntry>;
const MASKS = (SPRITES['_looks'] as unknown as { masks: Record<string, MaskInfo> }).masks;
const SUIT_PARTS = MASKS['starward_suit']!.parts;
const SHIP_PARTS = MASKS['ship_lodestar']!.parts;

function px(...rgba: number[]): Uint8ClampedArray {
  return new Uint8ClampedArray(rgba);
}

describe('paint and livery tables', () => {
  it('maps suit parts to shell / trim / dark / glow and keeps the visor, tools and modules', () => {
    expect(roleOf('shell:cloth')).toBe('shell');
    expect(roleOf('shell:plate')).toBe('shell');
    expect(roleOf('trim:band')).toBe('trim');
    expect(roleOf('dark:boot')).toBe('dark');
    expect(roleOf('glow:coil')).toBe('glow');
    for (const p of ['keep:visor', 'keep:tool', 'keep:module', 'keep:other']) expect(roleOf(p)).toBeUndefined();
  });

  it('maps the Lodestar parts to livery roles; the lifeboat, rope and spars keep their look', () => {
    expect(roleOf('hull:side')).toBe('hull');
    expect(roleOf('trim:inner')).toBe('hull');
    expect(roleOf('hull:rail')).toBe('hull');
    expect(roleOf('sail:canvas')).toBe('sail');
    expect(roleOf('accent:ensign')).toBe('accent');
    for (const p of ['hull:boat', 'keep:wood', 'keep:rope', 'keep:other']) expect(roleOf(p)).toBeUndefined();
    // every livery colour the store sells lands somewhere (boot / bottom are the waterline and below: not seen from above)
    const roles = new Set(SHIP_PARTS.map(roleOf).filter(Boolean));
    for (const d of COSMETICS.list.filter((c) => c.slot === 'livery')) {
      const shown = Object.keys(d.pal ?? {}).filter((k) => roles.has(k));
      expect(shown.length, d.id).toBeGreaterThanOrEqual(3);
    }
  });

  it('builds a part table: colour + reference per mask value, -1 for kept parts', () => {
    const t = partTable(['shell:cloth', 'keep:visor', 'trim:band'], [0.8, 0.4, 0.5], { shell: 'ff0000', trim: '00ff00' });
    expect([...t.slice(4, 8)].map((v) => +v.toFixed(3))).toEqual([255, 0, 0, 0.8]);
    expect(t[8]).toBe(-1);
    expect([...t.slice(12, 16)].map((v) => +v.toFixed(3))).toEqual([0, 255, 0, 0.5]);
    expect(t[0]).toBe(-1); // value 0 = no part
    // a role the look has no colour for keeps its colours
    expect(partTable(['dark:boot'], [0.5], { shell: 'ff0000' })[4]).toBe(-1);
  });

  it('shades: the reference luminance gives the colour, darker pixels darker, highlights toward white', () => {
    expect(shadeTo(200, 1)).toBeCloseTo(200);
    expect(shadeTo(200, 0.5)).toBeCloseTo(100);
    expect(shadeTo(200, 0)).toBe(0);
    expect(shadeTo(200, 1.3)).toBeGreaterThan(200);
    expect(shadeTo(200, 5)).toBeLessThanOrEqual(255);
    let last = -1;
    for (let s = 0; s <= 2; s += 0.05) {
      const v = shadeTo(120, s);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });

  it('recolours by mask: shading kept, kept parts / empty mask / transparent pixels untouched', () => {
    // a pixel at the part's reference luminance becomes the paint colour exactly
    const grey = 128;
    const table = partTable(['shell:cloth', 'keep:visor'], [lum(grey, grey, grey), 0.5], { shell: 'C83C32' });
    const p = px(grey, grey, grey, 255, 10, 20, 30, 255, 90, 90, 90, 255, 200, 200, 200, 0);
    recolour(p, new Uint8Array([1, 2, 0, 1]), 0, table);
    expect([p[0], p[1], p[2]]).toEqual([0xc8, 0x3c, 0x32]);
    expect([...p.slice(4, 8)]).toEqual([10, 20, 30, 255]); // visor
    expect([...p.slice(8, 12)]).toEqual([90, 90, 90, 255]); // no part
    expect([...p.slice(12, 16)]).toEqual([200, 200, 200, 0]); // transparent
    // a darker pixel of the same part gets a darker shade of the same colour
    const d = px(40, 40, 40, 255);
    recolour(d, new Uint8Array([1]), 0, table);
    expect(d[0]).toBeLessThan(0xc8);
    expect(Math.abs(d[0]! / d[1]! - 0xc8 / 0x3c)).toBeLessThan(0.15); // same hue (8-bit rounding aside)
  });

  it('reads the mask at the strip offset', () => {
    const table = partTable(['shell:cloth'], [0.5], { shell: 'ffffff' });
    const p = px(64, 64, 64, 255, 64, 64, 64, 255);
    recolour(p, new Uint8Array([0, 0, 0, 1, 0]), 2, table); // pixel 0 -> mask[2] = 0, pixel 1 -> mask[3] = 1
    expect(p[0]).toBe(64);
    expect(p[4]).toBeGreaterThan(64);
  });

  it('in a raid trim and glow take the team colour whatever the paint (no camouflage)', () => {
    const ember = cosmeticById.get('paint_ember')!.paint!;
    const c = suitColours(ember, TEAM_COLOR.raid);
    expect(c['shell']).toBe(ember.shell);
    expect(c['dark']).toBe(ember.dark);
    expect(c['trim']).toBe(TEAM_COLOR.raid);
    expect(c['glow']).toBe(TEAM_COLOR.raid);
    expect(suitColours(ember)).toEqual({ ...ember });
    expect(lookId('starward_suit', 'paint_ember')).toBe('starward_suit~paint_ember');
  });
});

describe('shipped masks', () => {
  it('cover every suit tier, the EVA suit and the Lodestar, and still fit their sheets', () => {
    for (const src of ['starward_suit', 'starward_suit_mk2', 'starward_suit_mk3', 'player_eva', 'ship_lodestar']) {
      const m = MASKS[src];
      const e = SPRITES[src]!;
      expect(m, src).toBeDefined();
      expect(maskFits(m, e), `${src}: re-run art/pipeline/looks_pack.py after re-packing the sheet`).toBe(true);
      const size = (rel: string) => {
        const b = fs.readFileSync(path.join(ROOT, 'public/sprites', rel));
        return [b.readUInt32BE(16), b.readUInt32BE(20)];
      };
      expect(size(m!.file), src).toEqual(size(e.file));
      if (m!.lo && e.lo) expect(size(m!.lo), src).toEqual(size(e.lo.file));
      expect(m!.refs.length).toBe(m!.parts.length);
    }
    expect(SUIT_PARTS).toContain('glow:coil');
  });

  it('every paint names all four roles', () => {
    for (const d of COSMETICS.list.filter((c) => c.slot === 'suit')) {
      expect(Object.keys(d.paint ?? {}).sort(), d.id).toEqual(['dark', 'glow', 'shell', 'trim']);
    }
  });

  it('a stale mask (the sheet re-packed) is not used', () => {
    const m = MASKS['starward_suit']!;
    const e = SPRITES['starward_suit']!;
    expect(maskFits(m, { ...e, frameW: e.frameW + 2 })).toBe(false);
    expect(maskFits(m, { ...e, anchorY: e.anchorY + 1 })).toBe(false);
    expect(maskFits(undefined, e)).toBe(false);
  });
});

describe('themes', () => {
  it('reads material classes from colour', () => {
    const top = (r: number, g: number, b: number) => {
      const w = classWeights(r, g, b);
      return Object.entries(w).sort((a, c) => c[1] - a[1])[0]![0];
    };
    expect(top(0x7a, 0x56, 0x36)).toBe('wood'); // raw timber
    expect(top(0x8d, 0x95, 0xa4)).toBe('metal'); // cool grey
    expect(top(0x8b, 0x86, 0x7c)).toBe('stone'); // warm grey
    expect(top(0x35, 0x7f, 0x78)).toBe('fabric'); // verdigris paint
    const lamp = classWeights(255, 236, 90);
    expect(Object.values(lamp).reduce((a, b) => a + b, 0)).toBeLessThan(0.1); // glow keeps its look
  });

  const marble = cosmeticById.get('theme_marble')!.theme!;

  it('moves a colour toward the class tint by the amount, more amount = further', () => {
    const wood = [0x7a, 0x56, 0x36] as const;
    const [dr, dg, db] = themeDelta(...wood, marble);
    expect(dr).toBeGreaterThan(0);
    expect(db).toBeGreaterThan(0); // toward the pale marble
    const half = themeDelta(...wood, { wood: { tint: marble['wood']!.tint, amount: 0.25 } });
    const full = themeDelta(...wood, { wood: { tint: marble['wood']!.tint, amount: 0.5 } });
    expect(full[2]).toBeCloseTo(half[2] * 2, 0);
    expect(themeDelta(...wood, {})).toEqual([0, 0, 0]);
  });

  it('a theme table themes pixels by colour; transparent untouched, faded skirts less', () => {
    const lut = themeLut(marble);
    expect(lut.length).toBe(32768 * 3);
    const p = px(0x7a, 0x56, 0x36, 255, 0x7a, 0x56, 0x36, 120, 0x7a, 0x56, 0x36, 0);
    themePixels(p, lut);
    const solid = p[2]! - 0x36;
    const faded = p[6]! - 0x36;
    expect(solid).toBeGreaterThan(20);
    expect(faded).toBeGreaterThan(0);
    expect(faded).toBeLessThan(solid);
    expect([...p.slice(8, 12)]).toEqual([0x7a, 0x56, 0x36, 0]);
  });
});

describe('trails', () => {
  const spark = cosmeticById.get('trail_spark')!;
  const look = { c0: spark.c0!, c1: spark.c1, width: spark.width, life: spark.life, light: spark.light };

  it('keeps points at least MinLength apart and only for `life` seconds', () => {
    const t = new TrailTracker();
    t.push(0, 0, 0, 0.35);
    t.push(TRAIL_MIN_LEN / 2, 0, 0.01, 0.35); // too close
    expect(t.pts.length).toBe(1);
    t.push(0.1, 0, 0.1, 0.35);
    t.push(0.2, 0, 0.2, 0.35);
    expect(t.pts.length).toBe(3);
    t.push(0.2, 0, 0.5, 0.35); // standing: the old points age out
    expect(t.pts.map((p) => p.t)).toEqual([0.2]);
    t.push(8, 8, 0.55, 0.35); // a jump starts over
    expect(t.pts).toEqual([{ x: 8, z: 8, t: 0.55 }]);
  });

  it('builds the ribbon from the oldest live point to the player, thinning and fading with age', () => {
    const pts = [{ x: 0, z: 0, t: 0.8 }, { x: 0.2, z: 0, t: 0.9 }, { x: 0.4, z: 0, t: 0.95 }];
    const rib = trailRibbon(pts, 0.5, 0, 1.0, look);
    expect(rib.length).toBe(4);
    expect(rib[rib.length - 1]).toEqual({ x: 0.5, z: 0, u: 0, w: TRAIL_HALF });
    expect(rib[0]!.u).toBeCloseTo(0.2 / 0.35);
    expect(rib[0]!.w).toBeCloseTo(TRAIL_HALF * (1 - 0.8 * (0.2 / 0.35)));
    for (let i = 1; i < rib.length; i++) expect(rib[i]!.w).toBeGreaterThan(rib[i - 1]!.w);
    // standing still: nothing
    expect(trailRibbon([], 0.5, 0, 1.0, look)).toEqual([]);
    expect(trailRibbon([{ x: 0.5, z: 0, t: 0.99 }], 0.5, 0, 1.0, look)).toEqual([]);
    // dead points are left out
    expect(trailRibbon([{ x: 0, z: 0, t: 0 }], 0.5, 0, 1.0, look)).toEqual([]);
  });

  it('colours: c0 at the head, c1 at the tail, transparency 0.3 -> 1', () => {
    const head = trailColour(look, 0);
    const tail = trailColour(look, 1);
    expect([head.r, head.g, head.b]).toEqual([0xff, 0xd2, 0x5a]);
    expect([tail.r, tail.g, tail.b]).toEqual([0xff, 0x5a, 0x1e]);
    expect(head.a).toBeCloseTo(0.7);
    expect(tail.a).toBeCloseTo(0);
    expect(trailColour({ c0: '102030' }, 0.5)).toMatchObject({ r: 0x10, g: 0x20, b: 0x30 });
  });
});

describe('titles', () => {
  it('shows the title between guillemets on a plate sized to the text', () => {
    expect(titleText({ text: 'Founder', color: 'f0c43c' })).toBe('« Founder »');
    const a = plateLayout(80, 1);
    const b = plateLayout(80, 2);
    expect(a.w).toBe(80 + a.pad * 2);
    expect(b.h).toBe(a.h * 2);
    expect(a.cut).toBeGreaterThanOrEqual(2);
  });
});

describe('the paint chain', () => {
  function fakeStore(loaded: string[]): SpriteStore {
    const store = new SpriteStore('./');
    store.entries = SPRITES;
    for (const id of loaded) {
      const sp: Sprite = { id, e: SPRITES[id]!, sheet: { src: {} } as unknown as Sheet, rowOf: new Map(), procedural: false };
      store.derive(id, sp);
    }
    return store;
  }

  it('puts the painted copy before the first loaded masked sheet', () => {
    const store = fakeStore(['starward_suit_mk2', 'starward_suit']);
    const looks = looksFor(store);
    const colours = suitColours(cosmeticById.get('paint_ember')!.paint);
    expect(looks.paintChain(['starward_suit_mk2', 'starward_suit', 'villager'], 'paint_ember', colours))
      .toEqual(['starward_suit_mk2~paint_ember', 'starward_suit_mk2', 'starward_suit', 'villager']);
    // the tier not loaded yet: the loaded fallback is painted meanwhile
    const store2 = fakeStore(['starward_suit']);
    expect(looksFor(store2).paintChain(['starward_suit_mk3', 'starward_suit'], 'paint_ember', colours))
      .toEqual(['starward_suit_mk3', 'starward_suit~paint_ember', 'starward_suit']);
  });

  it('leaves sheets without a mask, and an empty paint, alone', () => {
    const store = fakeStore(['villager']);
    const looks = looksFor(store);
    const colours = suitColours(cosmeticById.get('paint_ember')!.paint);
    expect(looks.paintChain(['villager'], 'paint_ember', colours)).toEqual(['villager']);
    expect(looks.paintChain(['villager'], undefined, colours)).toEqual(['villager']);
    expect(looks.paintChain(['villager'], 'x', {})).toEqual(['villager']);
    expect(looks.paint('villager', 'paint_ember', colours)).toBeUndefined();
  });
});
