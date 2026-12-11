// Design tokens: every colour and font the renderer and the temporary game shell use, in one place.
// Source: docs/ART_DIRECTION.md (sections 2, 3, 6.4, 6.9, 6.10, 7.2, 7.3, 10, 11). Change a value here, not at the
// call site. The DOM UI pass can read the same values as CSS variables (injectCssVariables).

export const FONT = {
  head: '"Bitter", "Noto Serif", Georgia, serif',
  ui: '"Atkinson Hyperlegible Next", "Noto Sans", "Segoe UI", system-ui, sans-serif',
  num: '"Atkinson Hyperlegible Mono", "Noto Sans Mono", Consolas, monospace',
} as const;

export const SLATE = {
  950: '#0E1014', 900: '#14171C', 850: '#191D23', 800: '#1F242B', 750: '#262C34',
  700: '#2E353F', 650: '#38404C', 600: '#46505E', 500: '#5B6575', 400: '#7A8494',
} as const;

export const TEXT = {
  strong: '#F4EFE6', body: '#DDD7CC', muted: '#A9A397', faint: '#7D786F', inverse: '#17130B', link: '#B2A0DC',
} as const;

export const AMBER = { 300: '#F4C57A', 400: '#EFB458', 500: '#E8A33D', 600: '#C7852A', 700: '#9C6519', a20: 'rgba(232,163,61,0.20)' } as const;
export const VIOLET = { 300: '#B2A0DC', 400: '#9586BA', 500: '#7A6C9C', 600: '#5F5480', 700: '#463E60' } as const;
export const DAWNWATER = '#F5B041';

/** State colours (never used for anything else). Always paired with a shape. */
export const STATE = {
  ok: '#52D3C4', bad: '#EC5F73', badText: '#F48A98', warn: '#F7E06A', power: '#7FB2FF', info: '#B2A0DC',
} as const;

/** Building categories by kind (ART_DIRECTION 3.5). */
export const CATEGORY = {
  logistics: '#CDBA8A', production: '#D9825B', extraction: '#93B05E', power: '#7FB2FF', research: '#D39BD8',
  settlement: '#B9AFA2',
} as const;
export type Category = keyof typeof CATEGORY;

export function categoryOf(kind: string): Category {
  switch (kind) {
    case 'belt': case 'splitter': case 'underground': case 'inserter': case 'unloader': case 'chest':
    case 'storehouse': case 'hub': case 'tbay': case 'platform':
      return 'logistics';
    case 'machine': return 'production';
    case 'extractor': return 'extraction';
    case 'generator': case 'pole': case 'lamp': return 'power';
    case 'lab': return 'research';
    default: return 'settlement';
  }
}

/** Material palettes per era (base / shade / light), ART_DIRECTION 6.7. Used by the procedural fallback sprites. */
export const ERA = [
  { name: 'I', body: ['#7A5636', '#4E3522', '#B08458'], base: ['#8B867C', '#57534C', '#B8B3A8'], roof: ['#B39552', '#6F5A30', '#D8C07E'], stripe: '#B08458' },
  { name: 'II', body: ['#9A4E36', '#64301F', '#C26E50'], base: ['#4B4E54', '#2C2E33', '#8A8F98'], roof: ['#4B4E54', '#2C2E33', '#8A8F98'], stripe: '#C26E50' },
  { name: 'III', body: ['#9A968D', '#66635D', '#C2BEB4'], base: ['#6C727B', '#42464D', '#A9AFB8'], roof: ['#357F78', '#24564F', '#5DAAA1'], stripe: '#5DAAA1' },
  { name: 'IV', body: ['#E3E0D8', '#A9A59C', '#F2F0EA'], base: ['#8D95A4', '#5A6170', '#C7CDD8'], roof: ['#8D95A4', '#5A6170', '#C7CDD8'], stripe: '#C7CDD8' },
] as const;

export function eraOf(arc: number): number {
  if (arc <= 2) return 0;
  if (arc <= 4) return 1;
  if (arc <= 8) return 2;
  return 3;
}

/** Logistics tier paint (belts, inserters, chests, poles): T1 raw wood, T2 red-oxide, T3 verdigris, T4 ceramic. */
export const TIER_PAINT = ['#7A5636', '#8E4433', '#357F78', '#E3E0D8'] as const;

/** World rendering (ART_DIRECTION 6.4, 6.9, 6.10, 10, 11). */
export const WORLD = {
  /** shadow buffer composite: MAX of densities, then this colour at this opacity */
  shadowColor: '#141A28',
  shadowOpacity: 0.45,
  /** status icon disc */
  statusDisc: 'rgba(20,23,28,0.85)',
  /** build mode */
  gridLine: 'rgba(255,255,255,0.06)',
  gridLineMajor: 'rgba(255,255,255,0.12)',
  validFill: 'rgba(82,211,196,0.18)',
  invalidFill: 'rgba(236,95,115,0.22)',
  invalidHatch: 'rgba(236,95,115,0.35)',
  powerFill: 'rgba(127,178,255,0.10)',
  powerEdge: 'rgba(127,178,255,0.60)',
  /** hover / selection corner brackets */
  bracket: '#F4C57A',
  /** items on belts sit on this disc */
  itemDisc: 'rgba(20,23,28,0.70)',
  itemRing: 'rgba(14,16,20,0.9)',
  wire: '#5A4632',
  wireHi: 'rgba(214,160,104,0.55)',
  labelHalo: 'rgba(14,16,20,0.92)',
  floatGood: '#F4EFE6',
  floatBad: '#F48A98',
  chartBackground: '#14171C',
  player: { cloak: '#E8A33D', cloakDark: '#9C6519', skin: '#D9A77E', hair: '#3A2A1E', boots: '#2A2622' },
} as const;

/** Emitters (ART_DIRECTION 6.10). Sizes and speeds in texture px at 64 px per cell. */
export const EMITTER = {
  woodsmoke: { color: '#7D756B', rate: 3, life: 2.5, rise: 14, size0: 6, size1: 22, alpha: 0.5 },
  coalsmoke: { color: '#4E4B48', rate: 4, life: 3.0, rise: 12, size0: 8, size1: 28, alpha: 0.6 },
  steam: { color: '#E8ECEF', rate: 6, life: 1.2, rise: 24, size0: 6, size1: 18, alpha: 0.7 },
  embers: { color: '#FF9A3C', rate: 4, life: 0.8, rise: 30, size0: 3, size1: 2, alpha: 0.9 },
  process: { color: '#9A968E', rate: 3, life: 2.0, rise: 16, size0: 6, size1: 20, alpha: 0.5 },
  vapour: { color: '#DCE3EA', rate: 2, life: 1.0, rise: 10, size0: 4, size1: 12, alpha: 0.5 },
  windPxPerS: 4,
  budget: 600,
} as const;

/** Terrain palettes (ART_DIRECTION 7.2, 7.3): base / dark / light / accent. */
export const TERRAIN = {
  meadow: ['#5E7A3A', '#4A6230', '#7A9448', '#8FA65A'],
  forest: ['#3F4A2E', '#2C3522', '#5A6A3E', '#6B5634'],
  brush: ['#6E7442', '#545A33', '#8C8F55', '#9A8F55'],
  beach: ['#CDB991', '#A8946B', '#E2D3AE', '#EDE6D6'],
  shallow: ['#3D6B73', '#2F5860', '#5A8C92', '#CFE0DA'],
  deep: ['#24464F', '#1A353C', '#335A63', '#2B5059'],
  deposit: {
    stone: ['#82807A', '#5E5C57', '#A8A6A0', '#C2C0BA'],
    iron_sand: ['#2E2C30', '#1E1D21', '#4A4850', '#6A6870'],
    salt: ['#E8E6DE', '#CFCBBE', '#F4F2EC', '#BDB7A6'],
    malachite: ['#288C60', '#1C6446', '#5FBF8E', '#8FE0B4'],
    sulfur: ['#DCC83C', '#B3A030', '#EEDD70', '#D8CDB4'],
    crude_oil: ['#100E0C', '#060504', '#2A2622', '#3C3630'],
  } as Record<string, readonly [string, string, string, string]>,
  depositDefault: ['#8A7A6A', '#5E5246', '#B0A090', '#C8B8A8'],
  /** tree canopy colours by species (7.5) */
  trees: ['#9DB04A', '#2F4A33', '#6F8C3A', '#3B5236', '#7C9A4A'],
  trunk: ['#5A3F2A', '#3A281B'],
} as const;

/** Map / chart palette (7.6). */
export const CHART = {
  meadow: '#55693A', forest: '#38412A', brush: '#626640', beach: '#B5A381', water: '#24464F', deep: '#1D3940',
  belt: '#CDBA8A', edge: '#0E1014',
} as const;

/** Writes the tokens as CSS custom properties on :root (for the DOM UI). */
export function injectCssVariables(doc: Document = document): void {
  const vars: string[] = [];
  for (const [k, v] of Object.entries(SLATE)) vars.push(`--slate-${k}:${v}`);
  vars.push(`--text-strong:${TEXT.strong}`, `--text:${TEXT.body}`, `--text-muted:${TEXT.muted}`,
    `--text-faint:${TEXT.faint}`, `--text-inverse:${TEXT.inverse}`, `--text-link:${TEXT.link}`);
  for (const [k, v] of Object.entries(AMBER)) vars.push(`--amber-${k}:${v}`);
  for (const [k, v] of Object.entries(VIOLET)) vars.push(`--violet-${k}:${v}`);
  vars.push(`--dawnwater:${DAWNWATER}`);
  vars.push(`--ok:${STATE.ok}`, `--bad:${STATE.bad}`, `--bad-text:${STATE.badText}`, `--warn:${STATE.warn}`,
    `--power:${STATE.power}`, `--info:${STATE.info}`);
  for (const [k, v] of Object.entries(CATEGORY)) vars.push(`--cat-${k}:${v}`);
  vars.push('--edge-hi:rgba(255,255,255,0.06)', '--edge-lo:rgba(0,0,0,0.50)', '--well-shadow:rgba(0,0,0,0.55)', '--u:4px');
  vars.push(`--font-head:${FONT.head}`, `--font-ui:${FONT.ui}`, `--font-num:${FONT.num}`);
  const style = doc.createElement('style');
  style.id = 'rc-tokens';
  style.textContent = `:root{${vars.join(';')}}`;
  doc.getElementById('rc-tokens')?.remove();
  doc.head.appendChild(style);
}

/** '#rrggbb' -> [r, g, b] 0..255 */
export function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** Mix two hex colours (t = 0 -> a, 1 -> b). */
export function mix(a: string, b: string, t: number): string {
  const x = hexRgb(a);
  const y = hexRgb(b);
  const c = x.map((v, i) => Math.round(v + (y[i]! - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Multiply a hex colour's value by k (k < 1 darker, > 1 lighter, clamped). */
export function shade(hex: string, k: number): string {
  const c = hexRgb(hex).map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
