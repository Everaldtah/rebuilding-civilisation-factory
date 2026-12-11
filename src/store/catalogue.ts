// The store catalogue: the Roblox edition's Defs/Products + Shared/Cosmetics (exported 1:1 to data/products.json and
// data/cosmetics.json by tools/export_data.luau) plus this edition's commerce overlay below: real-money prices, what is
// on sale here, the card art, and the few texts that named Roblox features this edition does not have.
// Shared by the game (src/game/store.ts, the Store window) and the store service (server/store): pure data, no DOM.
//
// Fair, cosmetic-first rules (binding, from the source): no loot boxes or paid random items (every product lists
// exactly what it gives in `contents`); nothing paid works in Versus (campaign-only perks switch off in the sim while
// a save is in Versus or on a raid: src/sim/perks.ts; Versus power, score, cards, snapshots and raid kits never read a
// purchase); no countdowns or fake discounts; names are original to the game.
import productsJson from '../../data/products.json';
import cosmeticsJson from '../../data/cosmetics.json';

// ------------------------------------------------------------------------------------------------ source data
/** What a product gives (Defs/Products Grant). */
export interface Grant {
  /** cosmetic ids (data/cosmetics.json) */
  own?: string[];
  /** seconds of Workshop Boost */
  workshop?: number;
  /** premium track of the current Versus season (never sold in this edition) */
  season?: boolean;
  /** extra kingdom save slots (Roblox edition only: saves are local files here) */
  slots?: number;
  /** personal logbook page cap */
  pages?: number;
  /** extra backpack slots, campaign only */
  bag?: number;
}

export interface SourceProduct {
  key: string;
  kind: 'pass' | 'product';
  /** the Roblox pass / product id (reference only) */
  id: number;
  /** price in Robux (reference only) */
  price: number;
  name: string;
  desc: string;
  contents: string[];
  grant: Grant;
  tab: string;
  order: number;
  campaignOnly?: boolean;
  listed: boolean;
}

export interface SourceProducts {
  list: SourceProduct[];
  WORKSHOP: { secs: number; craftMult: number };
  LOGBOOK: { base: number; plus: number; guild: number; charsPerPage: number };
  HAVERSACK_SLOTS: number;
  GUILD: { key: string; name: string; desc: string; contents: string[]; pages: number; research: number; priceText: string; robux: number };
  PATRON: { name: string; desc: string; own: string[] };
}

export type CosmeticSlot = 'suit' | 'livery' | 'theme' | 'title' | 'trail';

/** A look (Shared/Cosmetics Def); colours are "rrggbb". */
export interface CosmeticDef {
  id: string;
  slot: CosmeticSlot;
  name: string;
  /** store | founder | guild | patron | season | alliance */
  source: string;
  paint?: { shell: string; trim: string; dark: string; glow: string };
  pal?: Record<string, string>;
  theme?: Record<string, { tint: string; amount?: number; mat?: string }>;
  text?: string;
  color?: string;
  c0?: string;
  c1?: string;
  width?: number;
  life?: number;
  light?: number;
}

export interface SourceCosmetics {
  list: CosmeticDef[];
  SLOTS: CosmeticSlot[];
  SLOT_NAMES: Record<CosmeticSlot, string>;
  GUILD_MONTHS: Record<string, string>;
}

export const SOURCE = productsJson as unknown as SourceProducts;
export const COSMETICS = cosmeticsJson as unknown as SourceCosmetics;
export const cosmeticById = new Map<string, CosmeticDef>(COSMETICS.list.map((d) => [d.id, d]));
export const SLOTS: CosmeticSlot[] = [...COSMETICS.SLOTS];
export const SLOT_NAMES = COSMETICS.SLOT_NAMES;

/** Cosmetics.guildPaint: the Starward Guild's paint for a UTC month "YYYY-MM" (months without one: Guild Classic). */
export function guildPaint(month: string): string {
  return COSMETICS.GUILD_MONTHS[month] ?? 'paint_guild_classic';
}

/** "YYYY-MM" of a unix time (UTC). */
export function monthOf(unix: number): string {
  return new Date(unix * 1000).toISOString().slice(0, 7);
}

// ------------------------------------------------------------------------------------------------ this edition
export interface Price {
  /** minor units (cents) */
  cents: number;
  currency: 'USD';
  /** subscriptions */
  interval?: 'month';
}

/** A product as this edition sells it. */
export interface Product {
  key: string;
  /** pass = permanent unlock, product = a look or a consumable, subscription = the Starward Guild */
  kind: 'pass' | 'product' | 'subscription';
  name: string;
  desc: string;
  contents: string[];
  grant: Grant;
  /** Store window tab */
  tab: 'featured' | 'looks' | 'passes';
  order: number;
  /** a perk that switches off while the save is in Versus or on a raid */
  campaignOnly: boolean;
  /** can be bought again (Workshop Boost) */
  consumable: boolean;
  price: Price;
  /** the Roblox edition's price in Robux (reference for pricing; never shown) */
  robux: number;
  /** on sale in this edition; when false, `why` says why (docs/STORE.md "Catalogue") */
  sale: boolean;
  why?: string;
  /** item id whose icon is the card's art (src/render/icons); looks add their colours */
  icon: string;
}

/** The Starward Guild subscription's benefits (Products.GUILD). */
export const GUILD = { key: 'guild', pages: SOURCE.GUILD.pages, research: SOURCE.GUILD.research } as const;
/** Products.WORKSHOP, Products.LOGBOOK, Products.HAVERSACK_SLOTS */
export const WORKSHOP = SOURCE.WORKSHOP;
export const LOGBOOK = SOURCE.LOGBOOK;
export const HAVERSACK_SLOTS = SOURCE.HAVERSACK_SLOTS;

interface Overlay {
  cents: number;
  icon: string;
  sale?: false;
  why?: string;
  tab?: Product['tab'];
  desc?: string;
  /** replaces the source's contents lines */
  contents?: string[];
  /** grant fields this edition does not give */
  drop?: (keyof Grant)[];
  /** grant fields this edition adds (a bundle) */
  add?: Partial<Grant>;
}

/** Workshop Boost time bundled into the Founder's Pack (owner decision 2026-12-11: the boost is not sold alone). */
export const FOUNDER_WORKSHOP_SECS = 3 * SOURCE.WORKSHOP.secs;

/**
 * The edition overlay, one row per source product (tests check the two lists match). Prices are DRAFTS for the owner
 * to confirm (docs/STORE.md "Prices"): the Roblox price at the Robux purchase rate (about $0.0125 a Robux), rounded
 * to a price point, never below $0.99 (the processor's fixed fee makes smaller sales earn next to nothing).
 */
const OVERLAY: Record<string, Overlay> = {
  founders_pack: {
    cents: 499, icon: 'starward_suit_mk3',
    desc: "Thank you for backing the rebuild from day one. A founder's look for you and your ship.",
    contents: [
      'Title: Founder', 'Starward Suit paint: Dawnbreaker (Founder only)', "Ship livery: Founder's Gilt (Founder only)",
      `Workshop Boost: ${FOUNDER_WORKSHOP_SECS / 60} minutes of faster hand-crafting (campaign only)`,
    ],
    drop: ['slots'],
    add: { workshop: FOUNDER_WORKSHOP_SECS },
  },
  logbook_plus: { cents: 199, icon: 'primitive_notes' },
  haversack: { cents: 129, icon: 'satchel' },
  paint_ember: { cents: 99, icon: 'starward_suit' },
  paint_glacier: { cents: 99, icon: 'starward_suit' },
  paint_verdant: { cents: 99, icon: 'starward_suit' },
  paint_nightjar: { cents: 129, icon: 'starward_suit' },
  paint_solar: { cents: 129, icon: 'starward_suit' },
  livery_reef: { cents: 129, icon: 'lodestar' },
  livery_storm: { cents: 129, icon: 'lodestar' },
  livery_lacquer: { cents: 149, icon: 'lodestar' },
  theme_marble: { cents: 199, icon: 'workbench' },
  theme_frontier: { cents: 199, icon: 'workbench' },
  theme_lunar: { cents: 249, icon: 'workbench' },
  titles_wayfarer: { cents: 99, icon: 'compass' },
  trail_spark: { cents: 99, icon: 'firework' },
  trail_aurora: { cents: 99, icon: 'firework' },
  trail_stardust: { cents: 99, icon: 'firework' },
  boost_workshop: {
    cents: 99, icon: 'workbench', sale: false, tab: 'featured',
    why: "bundled: not sold alone (the Roblox edition sold 15 minutes for 19 Robux, about $0.24, below the processor fee floor); 45 minutes come with the Founder's Pack (owner decision 2026-12-11).",
  },
  season_pass: {
    cents: 249, icon: 'telescope', sale: false, tab: 'featured',
    why: 'versus: nothing in Versus is sold in this edition (docs/CONTRACT.md, docs/ZENITH_VERSUS.md).',
  },
};

/** The Starward Guild (Products.GUILD) as a product: Roblox-only benefits and wording replaced. */
const GUILD_PRODUCT: Product = {
  key: 'guild', kind: 'subscription', name: SOURCE.GUILD.name,
  desc: 'A monthly membership for builders who want a little more. It renews every month until you cancel; cancel any time and the benefits run to the end of the month you paid for.',
  contents: SOURCE.GUILD.contents.filter((c) => !/^Priority hosting/.test(c)).map((c) => c.replace(' while a Guild member is in the Dawnhold', '')),
  grant: {}, tab: 'featured', order: 2, campaignOnly: false, consumable: false,
  price: { cents: 499, currency: 'USD', interval: 'month' }, robux: SOURCE.GUILD.robux, sale: true, icon: 'telescope',
};

function build(): Product[] {
  const out: Product[] = [];
  for (const p of SOURCE.list) {
    const o = OVERLAY[p.key];
    if (!o) throw new Error(`store catalogue: no edition overlay for ${p.key}`);
    const grant: Grant = { ...p.grant, ...(p.grant.own ? { own: [...p.grant.own] } : {}) };
    for (const k of o.drop ?? []) delete grant[k];
    Object.assign(grant, o.add);
    const tab: Product['tab'] = o.tab ?? (p.tab === 'looks' || p.tab === 'passes' || p.tab === 'featured' ? p.tab : 'featured');
    out.push({
      key: p.key, kind: p.kind, name: p.name, desc: o.desc ?? p.desc, contents: o.contents ?? [...p.contents], grant, tab, order: p.order,
      campaignOnly: p.campaignOnly === true, consumable: p.grant.workshop !== undefined, price: { cents: o.cents, currency: 'USD' },
      robux: p.price, sale: o.sale !== false, ...(o.why ? { why: o.why } : {}), icon: o.icon,
    });
  }
  out.push(GUILD_PRODUCT);
  return out;
}

export const PRODUCTS: readonly Product[] = build();
export const productByKey = new Map<string, Product>(PRODUCTS.map((p) => [p.key, p]));

/** Products on sale, by tab, in the source's order. */
export function productsIn(tab: Product['tab']): Product[] {
  return PRODUCTS.filter((p) => p.sale && p.tab === tab).sort((a, b) => a.order - b.order);
}

/** "$4.99" or "$4.99 / month". */
export function fmtPrice(p: Price): string {
  const v = (p.cents / 100).toFixed(2);
  const s = p.currency === 'USD' ? `$${v}` : `${v} ${p.currency}`;
  return p.interval ? `${s} / ${p.interval}` : s;
}

/** The cosmetic ids a product sells (empty for passes without looks, the boost and the Guild). */
export function looksOf(p: Product): string[] {
  return p.grant.own ?? [];
}

/** Cosmetics the store can ever give in this edition (store, founder, guild); the rest are earned elsewhere or Roblox-only. */
export function storeLook(id: string): boolean {
  const s = cosmeticById.get(id)?.source;
  return s === 'store' || s === 'founder' || s === 'guild';
}
