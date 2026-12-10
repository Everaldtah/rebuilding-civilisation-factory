// The RC UI icon set (ART_DIRECTION 8.6): original glyphs on a 24 px grid, 2 px strokes, square caps and mitred joins,
// filled variants for active states. icon(name, size) returns an inline <svg> that takes `currentColor`.

const S = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"';
const F = 'fill="currentColor" stroke="none"';

const P: Record<string, string> = {
  check: `<path ${S} d="M5 12.5l4.5 4.5L19 7.5"/>`,
  cross: `<path ${S} d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>`,
  close: `<path ${S} d="M7 7l10 10M17 7L7 17"/>`,
  warn: `<path ${S} d="M12 3.5l9 16H3z"/><path ${S} d="M12 10v4"/><path ${F} d="M11 16h2v2h-2z"/>`,
  bolt: `<path ${F} d="M13.5 2L4.5 13.5h6L9.5 22l9-12h-6z"/>`,
  boltOff: `<path ${S} d="M13 3l-7 9h5l-1 7"/><path ${S} d="M14 9h5l-3 4M4 4l16 16"/>`,
  boltHalf: `<path ${S} d="M13.5 3L5.5 13h6l-1 8 8-10.5h-6z"/><path ${F} d="M5.5 13h6l-1 8 4.5-6H5.5z"/>`,
  flame: `<path ${F} d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-6 1-9z"/>`,
  heart: `<path ${F} d="M12 20.5s-8-4.8-8-10.6A4.4 4.4 0 0 1 12 7.4a4.4 4.4 0 0 1 8 2.5c0 5.8-8 10.6-8 10.6z"/>`,
  food: `<path ${S} d="M5 3v7a2.5 2.5 0 0 0 5 0V3M7.5 3v18M16 3c-2 1.5-2.5 4-2.5 7h3v11h1V3z"/>`,
  sword: `<path ${S} d="M19.5 4.5L9 15M19.5 4.5l-.5 4-9 9-3.5-3.5 9-9zM6 15l3 3M4.5 19.5l2.5-2.5"/>`,
  shield: `<path ${S} d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z"/>`,
  lock: `<path ${S} d="M5.5 11h13v9h-13z"/><path ${S} d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>`,
  pin: `<path ${S} d="M9 3.5h6l-1 6 3.5 3.5h-11L10 9.5z"/><path ${S} d="M12 13.5V21"/>`,
  help: `<path ${S} d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4"/><path ${F} d="M11 16.5h2v2h-2z"/>`,
  chevU: `<path ${S} d="M6 15l6-6 6 6"/>`,
  chevD: `<path ${S} d="M6 9l6 6 6-6"/>`,
  chevL: `<path ${S} d="M15 6l-6 6 6 6"/>`,
  chevR: `<path ${S} d="M9 6l6 6-6 6"/>`,
  arrowR: `<path ${S} d="M4 12h14M13 6.5l5.5 5.5-5.5 5.5"/>`,
  arrowL: `<path ${S} d="M20 12H6M11 6.5L5.5 12l5.5 5.5"/>`,
  arrowU: `<path ${S} d="M12 20V6M6.5 11L12 5.5l5.5 5.5"/>`,
  arrowD: `<path ${S} d="M12 4v14M6.5 13l5.5 5.5 5.5-5.5"/>`,
  rotate: `<path ${S} d="M19 12a7 7 0 1 1-2.1-5"/><path ${S} d="M18 3.5V8h-4.5"/>`,
  search: `<path ${S} d="M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM15 15l5 5"/>`,
  sort: `<path ${S} d="M7 4v15M3.5 15.5L7 19l3.5-3.5M17 20V5M13.5 8.5L17 5l3.5 3.5"/>`,
  filter: `<path ${S} d="M4 5h16l-6 7.5V19l-4 2v-8.5z"/>`,
  map: `<path ${S} d="M3.5 6.5l5.5-2.5 6 2.5 5.5-2.5v13.5L15 20l-6-2.5L3.5 20z"/><path ${S} d="M9 4v13.5M15 6.5V20"/>`,
  zoomIn: `<path ${S} d="M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM15 15l5 5M10.5 8v5M8 10.5h5"/>`,
  zoomOut: `<path ${S} d="M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM15 15l5 5M8 10.5h5"/>`,
  plus: `<path ${S} d="M12 5v14M5 12h14"/>`,
  minus: `<path ${S} d="M5 12h14"/>`,
  gear: `<path ${S} d="M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z"/><path ${S} d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>`,
  flask: `<path ${S} d="M9 3.5h6M10 3.5v6l-5.5 10h15L14 9.5v-6"/><path ${F} d="M7.5 15h9l2 4h-13z"/>`,
  bag: `<path ${S} d="M5 8.5h14l-1.5 12h-11z"/><path ${S} d="M9 8.5V5h6v3.5M9 13h6"/>`,
  store: `<path ${S} d="M3 11l9-7 9 7"/><path ${S} d="M5.5 9.5V20h13V9.5"/><path ${S} d="M10 20v-5.5h4V20"/>`,
  camera: `<path ${S} d="M3.5 7.5h4l1.5-2.5h6l1.5 2.5h4v12h-17z"/><path ${S} d="M12 10a3 3 0 1 1 0 6 3 3 0 0 1 0-6z"/>`,
  menu: `<path ${S} d="M4 6.5h16M4 12h16M4 17.5h16"/>`,
  play: `<path ${F} d="M7 4.5l12.5 7.5L7 19.5z"/>`,
  pause: `<path ${F} d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/>`,
  ff: `<path ${F} d="M3 5.5l9 6.5-9 6.5zM12 5.5l9 6.5-9 6.5z"/>`,
  follow: `<path ${S} d="M12 6.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM12 2v3M12 19v3M2 12h3M19 12h3"/><path ${F} d="M11 11h2v2h-2z"/>`,
  storm: `<path ${S} d="M7 15.5a4 4 0 0 1 .5-8 5.5 5.5 0 0 1 10.5 1.5 3.3 3.3 0 0 1-.5 6.5"/><path ${F} d="M12.5 12l-3.5 5h2.5l-1 4.5 4-6h-2.5z"/>`,
  sun: `<path ${S} d="M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>`,
  moon: `<path ${S} d="M15 4a8 8 0 1 0 5 13 7 7 0 0 1-5-13z"/>`,
  person: `<path ${S} d="M12 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM5 20.5c.5-4 3.3-6.5 7-6.5s6.5 2.5 7 6.5"/>`,
  upgrade: `<path ${S} d="M6 12.5l6-6 6 6M6 18.5l6-6 6 6"/>`,
  deconstruct: `<path ${S} d="M4.5 4.5h15v15h-15zM8.5 8.5l7 7M15.5 8.5l-7 7"/>`,
  trash: `<path ${S} d="M4.5 6.5h15M9 6.5V4h6v2.5M6.5 6.5l1 14h9l1-14M10 10.5v6M14 10.5v6"/>`,
  save: `<path ${S} d="M4.5 4.5h12l3 3v12h-15z"/><path ${S} d="M8 4.5v5h7v-5M7.5 19.5v-6h9v6"/>`,
  download: `<path ${S} d="M12 4v11M7 10.5l5 5 5-5M4.5 19.5h15"/>`,
  upload: `<path ${S} d="M12 16V5M7 9.5l5-5 5 5M4.5 19.5h15"/>`,
  dice: `<path ${S} d="M4.5 4.5h15v15h-15z"/><path ${F} d="M7 7h3v3H7zM14 14h3v3h-3zM10.5 10.5h3v3h-3z"/>`,
  emptyIn: `<path ${S} d="M4.5 7.5h15v12h-15z"/><path ${S} d="M9 4.5l3 3 3-3"/><path ${S} d="M9 13.5h6" stroke-dasharray="2 2"/>`,
  outFull: `<path ${S} d="M4.5 7.5h15v12h-15z"/><path ${F} d="M6.5 9.5h11v8h-11z"/><path ${S} d="M9 4.5l3-3 3 3"/>`,
  gauge: `<path ${S} d="M4 17a8 8 0 1 1 16 0"/><path ${S} d="M12 17l4-5"/>`,
  copy: `<path ${S} d="M8.5 8.5h11v11h-11z"/><path ${S} d="M15.5 4.5h-11v11"/>`,
  haze: `<path ${S} d="M3 9h12M6 13h15M3 17h12" stroke-dasharray="3 2"/>`,
  insert: `<path ${S} d="M12 3.5v10M7.5 9l4.5 4.5L16.5 9"/><path ${S} d="M4.5 15.5v4h15v-4"/>`,
  take: `<path ${S} d="M12 14V4M7.5 8.5L12 4l4.5 4.5"/><path ${S} d="M4.5 15.5v4h15v-4"/>`,
  grid: `<path ${S} d="M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z"/>`,
  list: `<path ${S} d="M8.5 6h11M8.5 12h11M8.5 18h11"/><path ${F} d="M3.5 5h2.5v2.5H3.5zM3.5 11h2.5v2.5H3.5zM3.5 17h2.5v2.5H3.5z"/>`,
  sunrise: `<path ${S} d="M3 17.5h18M7 17.5a5 5 0 0 1 10 0"/><path ${S} d="M12 5v4M4.6 9.6l2.4 2.4M19.4 9.6L17 12"/>`,
  diamond: `<path ${F} d="M12 3l7 9-7 9-7-9z"/>`,
  dot: `<path ${F} d="M9 9h6v6H9z"/>`,
  square: `<path ${S} d="M5.5 5.5h13v13h-13z"/>`,
  squareCheck: `<path ${S} d="M5.5 5.5h13v13h-13z"/><path ${S} d="M8.5 12l2.5 2.5 4.5-5"/>`,
  // building categories (3.5)
  catLogistics: `<path ${S} d="M3 8.5h18v7H3z"/><path ${S} d="M7 10l2 2-2 2M12 10l2 2-2 2"/>`,
  catProduction: `<path ${S} d="M4 20V10l5 3V10l5 3V5h5v15z"/><path ${S} d="M8 17h2M13 17h2"/>`,
  catExtraction: `<path ${S} d="M5 20L15 10"/><path ${S} d="M8.5 5.5c4-2 8.5-1 11 2.5-3-1-6.5-1-9.5.5"/>`,
  catPower: `<path ${F} d="M13.5 2L4.5 13.5h6L9.5 22l9-12h-6z"/>`,
  catResearch: `<path ${S} d="M9 3.5h6M10 3.5v6l-5.5 10h15L14 9.5v-6"/><path ${F} d="M7.5 15h9l2 4h-13z"/>`,
  catSettlement: `<path ${S} d="M3.5 11l8.5-6.5 8.5 6.5"/><path ${S} d="M6 9.5V20h12V9.5"/><path ${F} d="M10.5 14h3v6h-3z"/>`,
  // crafting groups (5.9)
  grpRaw: `<path ${S} d="M4 18l3-6 4 1 2-5 4 2 3 8z"/>`,
  grpParts: `<path ${S} d="M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10z"/><path ${S} d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5M5.3 5.3l2.4 2.4M16.3 16.3l2.4 2.4M5.3 18.7l2.4-2.4M16.3 7.7l2.4-2.4"/><path ${F} d="M11 11h2v2h-2z"/>`,
  grpGear: `<path ${S} d="M5 19L15.5 8.5"/><path ${S} d="M13 4.5h4l2.5 2.5v4l-3.5-1-3-3z"/>`,
  grpStory: `<path ${F} d="M12 3l7 9-7 9-7-9z"/><path fill="none" stroke="#17130B" stroke-width="1.5" d="M12 7l3.5 5-3.5 5-3.5-5z"/>`,
};

const cache = new Map<string, string>();

/** An inline SVG icon (24 px grid) scaled to `size` px. */
export function icon(name: string, size = 16, cls = ''): SVGSVGElement {
  const key = `${name}|${size}|${cls}`;
  let html = cache.get(key);
  if (!html) {
    const body = P[name] ?? P['dot']!;
    html = `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
    cache.set(key, html);
  }
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content.firstElementChild as SVGSVGElement;
}

export function hasIcon(name: string): boolean {
  return name in P;
}
