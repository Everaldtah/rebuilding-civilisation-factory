// Terrain palettes per area (ART_DIRECTION 7.2 layout: base / dark / light / accent). The Dawnhold's cape keeps the
// section 7.2 palette; the Earth regions shift it toward their biome (Regions biome / water colour), within the 45% HSL
// saturation cap; the Moon is bare regolith (Regions.MOON terrain: ground 8a8884, basalt 4d4c4a, rock a6a39e, slate
// 5e5c59) with no grass materials and no water.
//
// Planets (space part 2) are built from the data the way Client/WorldEnv paints them: a material's colour is the
// world's WORLDS colours override, else the planet's terrain pair (ground / accent / extra), else Earth's WorldGen
// colours or the engine default; every `mat:<key>` patch (WORLDS mats) gets its material's colour, deposits their
// Planets colour. Land colours are held under the 45% saturation cap (Mars' b5562f is ~59%, Titan's 5c3b1e ~51%).
// Skies (sky.ts): the clear colour past the map edge, stars on airless worlds, the body in the sky (Planets
// sky.inSky), Venus' cloud sea and the yard's open space under the void, the ambience and the plumes.
import { planets as planetsData, regions as regionsData } from '../data/index';
import { hexRgb, mix, shade } from '../ui/tokens';
import { type SkyBody, type SkyLook, skyHorizon } from './sky';
import { DEFAULT_PALETTE, type Pal4, type TerrainPalette } from './terrain';

const water = (base: string, dark: string, light: string, foam = '#CFE0DA'): readonly [string, string, string, string] => [base, dark, light, foam];

/** ART_DIRECTION 7.2: terrain stays under this HSL saturation (deposits and water excepted). */
export const MAX_SAT = 0.45;

const hx = (c: string) => (c.startsWith('#') ? c.toUpperCase() : `#${c.toUpperCase()}`);

/** HSL saturation of a hex colour (0..1). */
export function satOf(hex: string): number {
  const [r, g, b] = hexRgb(hex).map((v) => v / 255) as [number, number, number];
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx === mn) return 0;
  const l = (mx + mn) / 2;
  return l > 0.5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
}

/** The colour with its HSL saturation held to `max` (hue and lightness kept). */
export function capSat(hex: string, max = MAX_SAT): string {
  const c = hx(hex);
  const [r, g, b] = hexRgb(c).map((v) => v / 255) as [number, number, number];
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d === 0) return c;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  if (s <= max) return c;
  let h: number;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  // back from HSL with the capped saturation; 8-bit rounding may land a hair over (more so for very light or dark
  // colours), so step under until it holds
  let out = c;
  for (let s2 = max - 0.002; s2 > 0; s2 -= 0.004) {
    const C = (1 - Math.abs(2 * l - 1)) * s2;
    const X = C * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - C / 2;
    const [r1, g1, b1] = h < 60 ? [C, X, 0] : h < 120 ? [X, C, 0] : h < 180 ? [0, C, X] : h < 240 ? [0, X, C] : h < 300 ? [X, 0, C] : [C, 0, X];
    const to = (v: number) => Math.max(0, Math.min(255, Math.round((v + m) * 255))).toString(16).padStart(2, '0');
    out = `#${to(r1)}${to(g1)}${to(b1)}`.toUpperCase();
    if (satOf(out) <= max) break;
  }
  return out;
}

const lum = (hex: string) => {
  const [r, g, b] = hexRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};

/** A land Pal4 (base, dark, light, accent) from one colour, under the saturation cap. */
export function landPal(base: string, accent?: string): Pal4 {
  const b = capSat(base);
  const L = lum(b);
  const bright = L > 0.7;
  const dark = L < 0.25;
  // calm tones: the procedural ground tiles every 4 cells, so strong light / dark blobs and accent spots read as a grid
  // over a planet's wide plains; a dark ground brightens by a factor (a step towards white would double it)
  const dk = shade(b, bright ? 0.88 : 0.8);
  const lt = dark ? shade(b, 1.3) : mix(b, '#FFFFFF', bright ? 0.24 : 0.14);
  const ac = accent ? mix(b, hx(accent), dark ? 0.16 : 0.24) : shade(b, 0.92);
  return [b, capSat(dk), capSat(lt), capSat(ac)];
}

/** A deposit Pal4 (exempt from the cap: deposits read as resources, ART_DIRECTION 7.2). */
function depositPal(c: string, ground?: string): Pal4 {
  const b = hx(c);
  if (!ground) return [b, shade(b, 0.7), mix(b, '#FFFFFF', 0.28), shade(b, 0.86)];
  // a planet's ore patch: the planet's own ground with the ore's pebbles in it (an olive ore colour, Mars' thorium,
  // would otherwise lay a meadow-green patch on the red sand). The light tone covers half the patch: a pale ore (ice,
  // salt, frost) keeps its own so it reads white; a dark or coloured ore shows only in its pebbles and blots.
  const base = capSat(mix(ground, b, 0.35));
  const [r, g, bl] = hexRgb(b);
  const pale = (0.299 * r + 0.587 * g + 0.114 * bl) / 255 > 0.6;
  return [base, capSat(shade(base, 0.78)), pale ? mix(b, '#FFFFFF', 0.2) : capSat(mix(base, '#FFFFFF', 0.2)), b];
}

/** Earth's WorldGen material colours (a planet's material not set by its terrain or WORLDS colours keeps these). */
const EARTH_MATS: Record<string, string> = { Grass: '6a8c42', LeafyGrass: '567836', Ground: '7a6042', Mud: '6e563e' };
/** The engine's default material colours (the rest). */
const ENGINE_MATS: Record<string, string> = {
  Basalt: '1e1e25', CrackedLava: 'e89c4a', Glacier: '65b0ea', Ice: '81c2e0', Rock: '666c6f', Salt: 'c6bdb5', Sand: '8f7e5f',
  Slate: '3f7f6b', Snow: 'c3c7da', Pavement: '94948c', Concrete: '7f6647', Asphalt: '736b5d', Limestone: 'cebead', Sandstone: '89705a',
};

interface PlanetTerrain {
  ground?: string; groundColor?: string; accent?: string; accentColor?: string; extra?: string; extraColor?: string;
  liquid?: string; liquidColor?: string; deck?: boolean; deckColor?: string; platformColor?: string;
}

const planetList = planetsData.list as unknown as {
  id: string; terrain: PlanetTerrain; deposits?: { item: string; color: string }[];
  sky: { FogColor?: string; stars?: boolean; sunSize?: number; inSky?: Record<string, unknown> | null };
  hazards?: { id: string; zone?: string; periodic?: { every: number; length: number } }[];
}[];
const WORLDS = regionsData.WORLDS as Record<string, {
  half?: number; colors?: Record<string, string> | unknown[]; mats?: Record<string, string> | unknown[]; ambience?: string;
  plumes?: [number, number][]; vents?: { color?: string }; terminator?: { at: number; axis: string; band: number };
}>;

/**
 * A material's colour on a planet, as Client/WorldEnv sets it: the WORLDS colours override, else the planet's terrain
 * pair for that material, else Earth's WorldGen colour or the engine default.
 */
export function materialColor(planet: string, mat: string): string {
  const P = planetList.find((p) => p.id === planet);
  const W = WORLDS[planet];
  const colors = W?.colors && !Array.isArray(W.colors) ? W.colors : {};
  const T = P?.terrain ?? {};
  const c = colors[mat]
    ?? (T.ground === mat ? T.groundColor : T.accent === mat ? T.accentColor : T.extra === mat ? T.extraColor : undefined)
    ?? EARTH_MATS[mat] ?? ENGINE_MATS[mat] ?? '808080';
  return hx(c);
}

/** WORLDS mats keys in draw order: the big regions first (Mercury's halves, Titan's plains, the dunes), the small
 * features last. */
const MAT_ORDER = ['scorched', 'frost', 'plain', 'dune', 'dark', 'crack', 'corona', 'ridge', 'extra', 'accent', 'rock', 'peak', 'salt', 'ice', 'floor', 'high', 'mare'];

const GAS = /_(air|gas|mist)$/;
/** the `mat:<key>` keys src/sim/planetmap.ts lays */
const PLANETMAP_MATS = ['accent', 'extra', 'ice', 'frost', 'dune', 'crack', 'dark', 'scorched', 'salt', 'ridge', 'peak', 'rock', 'corona'];

/** Clear sky colours past the map edge (AREA_BACKDROP) and their looks. */
const SKY_COLOR: Record<string, string> = {
  moon: '#0B0B0E', mars: '#5A3826', venus: '#C9AE62', ceres: '#06070A', jupiter: '#05070C', mercury: '#060606', saturn: '#5E4220',
  uranus: '#05080B', neptune: '#0D0B14', pluto: '#090C18', sun: '#05060A',
};

function planetPalette(id: string): TerrainPalette {
  const P = planetList.find((p) => p.id === id)!;
  const W = WORLDS[id] ?? {};
  const T = P.terrain;
  const ground = T.groundColor ? hx(T.groundColor) : hx(T.platformColor ?? 'cfd8dc');
  const accent = T.accentColor ? hx(T.accentColor) : shade(ground, 0.8);
  const extra = T.extraColor ? hx(T.extraColor) : accent;
  const liquid = T.liquidColor ? hx(T.liquidColor) : undefined;
  const mats: Record<string, string> = { ...(W.mats && !Array.isArray(W.mats) ? W.mats : {}) };
  const keys = Object.keys(mats).filter((k) => k !== 'ground');
  // patches the map generator lays where the world names no material (Titan's dunes): the darker extra ground
  const extraMat = mats['extra'] ?? T.extra;
  for (const k of PLANETMAP_MATS) if (!mats[k] && extraMat) keys.push(k);
  const rank = (k: string) => (MAT_ORDER.includes(k) ? MAT_ORDER.indexOf(k) : MAT_ORDER.length);
  keys.sort((a, b) => rank(a) - rank(b));
  const deposits: Record<string, Pal4> = {};
  for (const d of P.deposits ?? []) deposits[d.item] = depositPal(d.color, ground);
  const sky = SKY_COLOR[id] ?? '#05060A';
  const pal: TerrainPalette = {
    meadow: landPal(ground, extra),
    forest: landPal(accent, ground),
    brush: landPal(extra, ground),
    // Titan's lake shores: damp dark tholin; elsewhere unused (no water)
    beach: landPal(liquid ? mix(ground, liquid, 0.35) : shade(ground, 0.92), ground),
    shallow: liquid ? water(mix(liquid, ground, 0.25), liquid, mix(liquid, ground, 0.5), '#6E5C40') : water('#3A3A3E', '#2A2A2E', '#4A4A50'),
    deep: liquid ? [shade(liquid, 0.8), shade(liquid, 0.62), liquid, shade(liquid, 0.9)] : ['#202024', '#18181B', '#2A2A2F', '#26262A'],
    chart: { meadow: capSat(ground), forest: capSat(accent), beach: capSat(mix(ground, liquid ?? ground, 0.35)), water: liquid ?? sky },
    // the planet's own materials (`_terrain.regions[id]`) where shipped, its procedural colours elsewhere
    bare: true,
    mats: keys.map((k) => [k, landPal(mats[k] ? materialColor(id, mats[k]!) : mix(ground, materialColor(id, extraMat!), 0.5), ground)] as const),
    deposits,
    gas: (P.deposits ?? []).map((d) => d.item).filter((i) => GAS.test(i)),
    edge: T.platformColor || T.deck ? 'void' : 'land',
    sky,
  };
  if (T.deck || T.platformColor) {
    const d = hx(T.deckColor ?? T.platformColor ?? 'cfd8dc');
    pal.deck = [d, shade(d, 0.74), mix(d, '#FFFFFF', 0.35), T.deck ? '#5A5348' : '#4C545A'];
  }
  if (W.vents?.color) pal.vent = [hx(W.vents.color), shade(hx(W.vents.color), 0.7), mix(hx(W.vents.color), ground, 0.25), '#3C3636'];
  if (W.terminator) {
    const half = W.half ?? 1312;
    pal.terminator = { at: (W.terminator.at + half) / (2 * half), band: W.terminator.band / (2 * half), night: '#5A6684', day: '#3A2614' };
  }
  if (liquid) pal.sheen = { rgb: [204, 160, 92], speed: 0.35, strength: 0.55 };
  return pal;
}

const PLANETS = ['mars', 'venus', 'ceres', 'jupiter', 'mercury', 'saturn', 'uranus', 'neptune', 'pluto', 'sun'] as const;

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
  // the Moon: regolith (no grass, no water); past the map edge the black sky with the Earth in it
  moon: {
    meadow: ['#8A8884', '#5E5C59', '#A6A39E', '#4D4C4A'], forest: ['#7A7874', '#5A5855', '#94918C', '#4D4C4A'],
    brush: ['#82807C', '#5E5C59', '#9C9994', '#4D4C4A'], beach: ['#9C9890', '#76736C', '#B2AEA6', '#C4C0B8'],
    shallow: water('#3A3A3E', '#2A2A2E', '#4A4A50'), deep: ['#202024', '#18181B', '#2A2A2F', '#26262A'],
    chart: { meadow: '#7E7C78', forest: '#6E6C68', beach: '#8C8880', water: '#26262A' },
    // regolith from `_terrain.regions.moon` once loaded (no grass materials: a bare world takes only its own set)
    bare: true,
    edge: 'land',
    sky: SKY_COLOR['moon'],
  },
};
for (const id of PLANETS) AREA_PALETTES[id] = planetPalette(id);
for (const [id, pal] of Object.entries(AREA_PALETTES)) pal.area = id;

export function paletteOf(area: string): TerrainPalette {
  return AREA_PALETTES[area] ?? DEFAULT_PALETTE;
}

/** Sky / backdrop behind the map edge per area (the clear colour). */
export const AREA_BACKDROP: Record<string, string> = { ...SKY_COLOR };

/** The body in a world's sky (Planets sky.inSky / Regions.MOON sky.inSky). */
function skyBody(inSky: Record<string, unknown> | null | undefined): SkyBody | undefined {
  if (!inSky || typeof inSky['name'] !== 'string') return undefined;
  const b: SkyBody = { name: inSky['name'] as string, color: String(inSky['color'] ?? '888888'), size: Number(inSky['angleDeg'] ?? 2) };
  if (Array.isArray(inSky['bands'])) b.bands = inSky['bands'] as string[];
  if (typeof inSky['spot'] === 'string') b.spot = inSky['spot'] as string;
  if (inSky['ringsVertical']) b.rings = 'vertical';
  else if (b.name === 'Saturn') b.rings = 'flat';
  if (inSky['hiddenByHaze']) b.hidden = true;
  if (inSky['clouds']) b.clouds = true;
  return b;
}

/** Each area's sky (sky.ts); areas without one (Earth's regions) keep the open sea past the map edge. */
export const AREA_SKY: Record<string, SkyLook> = {
  moon: { color: SKY_COLOR['moon']!, stars: true, body: skyBody((regionsData.MOON as unknown as { sky?: { inSky?: Record<string, unknown> } }).sky?.inSky) },
};
for (const id of PLANETS) {
  const P = planetList.find((p) => p.id === id)!;
  const W = WORLDS[id] ?? {};
  const half = W.half ?? 1312;
  const look: SkyLook = { color: SKY_COLOR[id]!, stars: P.sky.stars === true, body: skyBody(P.sky.inSky), ambience: W.ambience };
  if (P.sky.FogColor && P.sky.FogColor !== '000000') look.haze = hx(P.sky.FogColor);
  if (id === 'venus') {
    look.void = 'clouds';
    look.clouds = ['#B39652', '#DCC47E', '#F5E9BE'];
  }
  if (id === 'sun') look.void = 'space';
  const storm = P.hazards?.find((h) => h.id === 'dust_storm')?.periodic;
  if (storm) look.storm = storm;
  if (W.plumes?.length) {
    look.plumes = W.plumes.map(([x, z]) => ({ x: (x + half) / (2 * half), z: (z + half) / (2 * half) }));
    const geyser = P.hazards?.find((h) => h.zone === 'vents')?.periodic;
    look.plumeLook = geyser ? 'geyser' : 'vapour';
    if (geyser) look.plumeCycle = geyser;
    if (look.ambience === 'plumes' || look.ambience === 'geysers') look.ambience = undefined;
  }
  if (look.ambience === 'terminator' || look.ambience === 'none') look.ambience = undefined;
  AREA_SKY[id] = look;
}

for (const [id, look] of Object.entries(AREA_SKY)) {
  const pal = AREA_PALETTES[id];
  if (!pal) continue;
  pal.look = look;
  // a land edge fades into the sky at the horizon (the haze mixed in), so the skirt and the backdrop meet
  if (pal.edge === 'land') pal.sky = skyHorizon(look);
}

export function skyOf(area: string): SkyLook | undefined {
  return AREA_SKY[area];
}
