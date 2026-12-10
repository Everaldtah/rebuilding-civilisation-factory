// Terrain palettes per area (ART_DIRECTION 7.2 layout: base / dark / light / accent). The Dawnhold's cape keeps the
// section 7.2 palette; the Earth regions shift it toward their biome (Regions biome / water colour), within the 45% HSL
// saturation cap; the Moon is bare regolith (Regions.MOON terrain: ground 8a8884, basalt 4d4c4a, rock a6a39e, slate
// 5e5c59) with no grass materials and no water.
import { DEFAULT_PALETTE, type TerrainPalette } from './terrain';

const water = (base: string, dark: string, light: string): readonly [string, string, string, string] => [base, dark, light, '#CFE0DA'];

export const AREA_PALETTES: Record<string, TerrainPalette> = {
  earth: DEFAULT_PALETTE,
  // a volcanic island: sun-bleached grass, pale shell beaches, clear turquoise shallows (water 2a8c9c)
  cinderkeep: {
    meadow: ['#6E7E3E', '#556232', '#899A50', '#A2A866'], forest: ['#46502F', '#323A23', '#5E6C3F', '#6B5634'],
    brush: ['#7A7A46', '#5E5E36', '#969458', '#A89A5C'], beach: ['#D8C7A0', '#B3A07A', '#EADCBA', '#F1EADA'],
    shallow: water('#2F7F88', '#236670', '#4C9AA2'), deep: ['#1F4F5A', '#173E47', '#2C6170', '#28565F'],
    chart: { meadow: '#66753E', beach: '#C2B08A', water: '#245E68' },
  },
  // the Pacific coast: dry golden grass, redwood forest, cold green water
  america: {
    meadow: ['#7A7A44', '#5E5E34', '#959458', '#A89A5C'], forest: ['#3A4430', '#283022', '#525E42', '#6E4A32'],
    brush: ['#857C4A', '#685F38', '#A0965E', '#B0A062'], beach: ['#CBB894', '#A6936E', '#E0D0AE', '#ECE4D4'],
    shallow: water('#3B6A6E', '#2D575B', '#58888C'), deep: ['#22444C', '#19343B', '#30575F', '#2A4E56'],
    chart: { meadow: '#6E6E40', forest: '#343D2C', water: '#22444C' },
  },
  // the rainforest: deep green floor, dark canopy, brown river water
  amazon: {
    meadow: ['#4C6A34', '#3A5228', '#648442', '#78964E'], forest: ['#2F3E26', '#212C1B', '#445838', '#5A4A2E'],
    brush: ['#5E6C3A', '#48532C', '#76854A', '#8A8A50'], beach: ['#B9A27A', '#94805C', '#CDBA94', '#E0D4BC'],
    shallow: water('#5A6448', '#465038', '#727C5C'), deep: ['#3A4232', '#2C3326', '#4A5440', '#424A38'],
    chart: { meadow: '#45602F', forest: '#2B3823', water: '#3A4232' },
  },
  // the Coromandel coast: red laterite under dry grass, palm shade, warm sea
  india: {
    meadow: ['#78753E', '#5C5A30', '#928E52', '#A49556'], forest: ['#424A2C', '#2E3420', '#5A643C', '#6E5232'],
    brush: ['#86783F', '#685D31', '#A09254', '#B0985A'], beach: ['#D4BC90', '#AE966C', '#E6D2AC', '#EFE5D2'],
    shallow: water('#357078', '#285C63', '#528D94'), deep: ['#1F4A52', '#173A41', '#2C5C65', '#28545C'],
    chart: { meadow: '#6E6B3A', beach: '#C0AA82', water: '#1F4A52' },
  },
  // the Moon: regolith (no grass, no water)
  moon: {
    meadow: ['#8A8884', '#5E5C59', '#A6A39E', '#4D4C4A'], forest: ['#7A7874', '#5A5855', '#94918C', '#4D4C4A'],
    brush: ['#82807C', '#5E5C59', '#9C9994', '#4D4C4A'], beach: ['#9C9890', '#76736C', '#B2AEA6', '#C4C0B8'],
    shallow: water('#3A3A3E', '#2A2A2E', '#4A4A50'), deep: ['#202024', '#18181B', '#2A2A2F', '#26262A'],
    chart: { meadow: '#7E7C78', forest: '#6E6C68', beach: '#8C8880', water: '#26262A' },
    procedural: true,
    bare: true,
  },
};

export function paletteOf(area: string): TerrainPalette {
  return AREA_PALETTES[area] ?? DEFAULT_PALETTE;
}

/** Sky / backdrop behind the map edge per area (the clear colour). */
export const AREA_BACKDROP: Record<string, string> = { moon: '#0B0B0E' };
