// Sailing + space part 1, the parts outside the sim that run headless: per-area terrain palettes (ART_DIRECTION 7.2:
// terrain under 45% HSL saturation), the render views of the player's area only, the per-planet store view, and the
// Handbook entries no longer marked "Later".
import { describe, expect, it } from 'vitest';
import { AREA_PALETTES, paletteOf } from '../src/render/areas';
import { DEFAULT_PALETTE } from '../src/render/terrain';
import { apply, buildingViews, createWorld, debug, enterArea, storeView, type World } from '../src/sim/index';
import { LATER } from '../src/ui/handbook_text';

function sat(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return 0;
  return l > 0.5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
}

function world(): World {
  return createWorld({ seed: 5, settings: { story: false, storms: false, combat: false } });
}

describe('area palettes', () => {
  it('every area has a palette; the cape keeps section 7.2; the Moon is bare procedural regolith', () => {
    expect(paletteOf('earth')).toBe(DEFAULT_PALETTE);
    for (const a of ['cinderkeep', 'america', 'amazon', 'india', 'moon']) expect(AREA_PALETTES[a]).toBeDefined();
    expect(paletteOf('moon').procedural).toBe(true);
    expect(paletteOf('moon').bare).toBe(true);
    expect(paletteOf('nowhere')).toBe(DEFAULT_PALETTE);
  });

  it('land base and dark colours stay under the 45% saturation cap (the light / accent tints are exempt, as in 7.2)', () => {
    for (const [id, p] of Object.entries(AREA_PALETTES)) {
      if (id === 'earth') continue;
      for (const k of ['meadow', 'forest', 'brush', 'beach'] as const) {
        for (const c of p[k].slice(0, 2)) expect(sat(c), `${id}.${k} ${c}`).toBeLessThanOrEqual(0.45);
      }
    }
  });
});

describe('views follow the player area', () => {
  it('the renderer gets the buildings of the area the player is in; the store view is that planet one', () => {
    const w = world();
    debug.give(w, 'wooden_chest', 1);
    const p = w.state.player;
    let placed = false;
    for (let r = 2; r < 20 && !placed; r++) placed = apply(w, { type: 'place', id: 'wooden_chest', cx: Math.floor(p.x) + r, cz: Math.floor(p.z), rot: 0 }).ok;
    expect(placed).toBe(true);
    const home = buildingViews(w).length;
    expect(home).toBeGreaterThan(0);
    debug.addToStore(w, 'stone', 7, 'earth');
    enterArea(w, 'moon');
    expect(buildingViews(w).length).toBe(0);
    expect(storeView(w)['stone'] ?? 0).toBe(0);
    enterArea(w, 'cinderkeep');
    expect(buildingViews(w).length).toBe(0);
    expect(storeView(w)['stone']).toBe(7); // every Earth region shares the Earth store
    enterArea(w, 'earth');
    expect(buildingViews(w).length).toBe(home);
  });
});

describe('Handbook', () => {
  it('travel and the Moon voyage are playable; space part 2 stays Later', () => {
    expect(LATER.has('travel')).toBe(false);
    expect(LATER.has('voyage')).toBe(false);
    for (const id of ['warpship', 'dyson', 'observatory', 'platforms', 'spacesuit']) expect(LATER.has(id)).toBe(true);
  });
});
