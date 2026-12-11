// Space part 2, the renderer's pure parts: planet palettes built from the data (material colours as Client/WorldEnv
// resolves them, the 45% saturation cap), every tile tag a planet map uses has something to draw, the skies (void
// worlds, plumes and their cycles), the rocket looks per tier and the swarm's glint count.
import { describe, expect, it } from 'vitest';
import { AREA_BACKDROP, AREA_PALETTES, AREA_SKY, capSat, materialColor, MAX_SAT, paletteOf, satOf, skyOf } from '../src/render/areas';
import { rocketLook } from '../src/render/journey';
import { glintCount, skyHorizon } from '../src/render/sky';
import { generatePlanetMap } from '../src/sim/planetmap';

const PLANETS = ['mars', 'venus', 'ceres', 'jupiter', 'mercury', 'saturn', 'uranus', 'neptune', 'pluto', 'sun'];

function hsl(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return [h, l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn), l];
}

describe('planet palettes', () => {
  it('every planet has a bare palette (its own materials only), a sky and a backdrop', () => {
    for (const id of PLANETS) {
      const p = paletteOf(id);
      expect(AREA_PALETTES[id], id).toBeDefined();
      expect(p.procedural, id).toBeFalsy();
      expect(p.area, id).toBe(id);
      expect(p.bare, id).toBe(true);
      expect(skyOf(id), id).toBeDefined();
      expect(AREA_BACKDROP[id], id).toMatch(/^#[0-9A-F]{6}$/i);
      expect(p.look, id).toBe(AREA_SKY[id]);
    }
    expect(AREA_BACKDROP['moon']).toBe('#0B0B0E');
  });

  it('material colours resolve like the source: WORLDS colours, then the terrain pair, then Earth / engine defaults', () => {
    expect(materialColor('mars', 'Ground')).toBe('#C27A4A'); // WORLDS colours override (the dunes)
    expect(materialColor('mars', 'Sand')).toBe('#B5562F'); // the terrain's ground pair
    expect(materialColor('ceres', 'Rock')).toBe('#56524C'); // the extra pair
    expect(materialColor('jupiter', 'Slate')).toBe('#6E5A50'); // WORLDS colours beat Europa's nothing
    expect(materialColor('mercury', 'CrackedLava')).toBe('#6E5444');
    expect(materialColor('saturn', 'Ground')).toBe('#6B4A28');
    expect(materialColor('venus', 'Grass')).toBe('#6A8C42'); // Earth's WorldGen colour
  });

  it('the saturation cap keeps hue and lightness and lands under 45%', () => {
    for (const c of ['#B5562F', '#5C3B1E', '#E07A2F', '#3A5FCD', '#2A8C9C']) {
      const out = capSat(c);
      expect(satOf(out), c).toBeLessThanOrEqual(MAX_SAT);
      const [h0, , l0] = hsl(c);
      const [h1, , l1] = hsl(out);
      expect(Math.abs(h0 - h1), c).toBeLessThan(4);
      expect(Math.abs(l0 - l1), c).toBeLessThan(0.01);
    }
    expect(capSat('#8A8884')).toBe('#8A8884');
    // every planet's land colours (mats included) stay under the cap
    for (const id of PLANETS) {
      const p = paletteOf(id);
      for (const k of ['meadow', 'forest', 'brush', 'beach'] as const) for (const c of p[k]) expect(satOf(c), `${id}.${k} ${c}`).toBeLessThanOrEqual(MAX_SAT);
      for (const [k, pal] of p.mats ?? []) for (const c of pal) expect(satOf(c), `${id}.mat:${k} ${c}`).toBeLessThanOrEqual(MAX_SAT);
    }
  });

  it('every tag a planet map uses has something to draw (mats, deposits, decks, void, lakes, vents)', () => {
    for (const id of PLANETS) {
      const p = paletteOf(id);
      const { spec } = generatePlanetMap(id, 128);
      const tags = new Set<string>();
      for (const c of spec.cells) for (const t of c) tags.add(t);
      for (const t of tags) {
        if (t.startsWith('mat:')) expect((p.mats ?? []).some(([k]) => k === t.slice(4)), `${id} ${t}`).toBe(true);
        else if (t.startsWith('deposit:')) expect(p.deposits?.[t.slice(8)], `${id} ${t}`).toBeDefined();
        else if (t === 'deck') expect(p.deck, `${id} deck`).toBeDefined();
        else if (t === 'vent') expect(p.vent, `${id} vent`).toBeDefined();
        else if (t === 'void') expect(p.edge, `${id} void`).toBe('void');
        else if (t === 'lake') expect(p.sheen, `${id} lake`).toBeDefined();
        else expect(['ground', 'water', 'crater'], `${id} ${t}`).toContain(t);
      }
    }
  });

  it('void worlds show their sky under the void; the rest fade into theirs; Mercury has its terminator', () => {
    expect(paletteOf('venus').edge).toBe('void');
    expect(skyOf('venus')!.void).toBe('clouds');
    expect(paletteOf('sun').edge).toBe('void');
    expect(skyOf('sun')!.void).toBe('space');
    for (const id of ['mars', 'ceres', 'jupiter', 'mercury', 'saturn', 'uranus', 'neptune', 'pluto', 'moon']) {
      expect(paletteOf(id).edge, id).toBe('land');
      // the skirt fades the ground into the sky's horizon colour: no seam where the land meets the sky
      expect(paletteOf(id).sky, id).toBe(skyHorizon(skyOf(id)!));
    }
    expect(paletteOf('mars').sky).not.toBe('#' + skyOf('mars')!.color.replace('#', '')); // Mars' dust haze at the horizon
    const T = paletteOf('mercury').terminator!;
    expect(T.at).toBeCloseTo(0.5, 5);
    expect(T.band).toBeGreaterThan(0);
    expect(paletteOf('saturn').sheen!.speed).toBeLessThan(1);
    // gas deposits are hazes, ores are pebbles
    expect(paletteOf('mars').gas).toContain('mars_air');
    expect(paletteOf('mars').gas).not.toContain('hematite');
  });

  it('plumes: Triton\'s geysers erupt on the vents hazard cycle, Europa\'s vapour always', () => {
    const tri = skyOf('neptune')!;
    expect(tri.plumeLook).toBe('geyser');
    expect(tri.plumeCycle).toEqual({ every: 90, length: 15 });
    expect(tri.plumes!.length).toBe(4);
    for (const p of tri.plumes!) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(1);
      expect(p.z).toBeGreaterThan(0);
      expect(p.z).toBeLessThan(1);
    }
    const eur = skyOf('jupiter')!;
    expect(eur.plumeLook).toBe('vapour');
    expect(eur.plumeCycle).toBeUndefined();
    expect(eur.body?.name).toBe('Jupiter');
    expect(skyOf('mars')!.storm).toEqual({ every: 300, length: 60 });
    expect(skyOf('uranus')!.body?.rings).toBe('vertical');
  });
});

describe('space views', () => {
  it('rocket looks come from ROCKETS by name, or the frame\'s tier', () => {
    expect(rocketLook({ name: 'Warpship' })).toEqual({ tier: 6, scale: 1, warp: true });
    expect(rocketLook({ name: 'Daybreak' })).toEqual({ tier: 5, scale: 1.7, warp: false });
    expect(rocketLook({ name: 'Firstlight' }).tier).toBe(0);
    expect(rocketLook({ name: 'whatever', tier: 3 })).toEqual({ tier: 3, scale: 1.3, warp: false });
  });

  it('the swarm\'s glints follow units / max', () => {
    expect(glintCount(0, 4000)).toBe(0);
    expect(glintCount(1, 4000)).toBeGreaterThanOrEqual(8);
    let last = 0;
    for (const u of [10, 400, 1500, 3000, 4000, 9000]) {
      const n = glintCount(u, 4000);
      expect(n).toBeGreaterThanOrEqual(last);
      last = n;
    }
    expect(glintCount(4000, 4000)).toBe(glintCount(9000, 4000));
  });
});
