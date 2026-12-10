// Blueprints shared by the sim (src/sim/ghosts.ts) and the game / UI (stamp previews, the logbook), a port of the
// source's Shared/Blueprint.luau, so a preview matches what the sim stamps. docs/AUTOMATION.md section 7.
//
//   encode(db, bp): string                 share code "DSBP1:<adler32 b36>:<body>" (the source game's format: codes
//                                          are interchangeable with it)
//   decode(db, code): bp | error           parse + checksum + size checks (no game rules)
//   sanitize(db, bp): [bp, skipped]        drop unknown / protected buildings, recompute bounds
//   transform(db, bp, rot, flip?)          placements relative to the stamp anchor (the sim's rule)
//   bom(bp), bounds(db, list), size(bp, rot), cleanText(s, max), copyList(list)
//
// Code body (v1): name "/" W "/" D "/" palette "/" entries
//   name     percent-escaped UTF-8 (anything but ASCII letters, digits and "-" becomes %XX)
//   W, D     base-36 integers
//   palette  ids joined by "," (buildings, recipes, filter and limit items)
//   entries  joined by ";", each "dx.dz.rot.building[.recipe[.filter[.limitN.limitItem]]]" with base-36 numbers and
//            1-based palette indices (0 or empty = none); trailing empty fields are dropped
import type { BuildingDef } from '../data/types';
import { footprint, type GameDb } from './db';
import type { Blueprint, BlueprintEntry } from './types';

export const BP_VERSION = 1;
export const BP_PREFIX = 'DSBP';
/** characters in one share code */
export const MAX_CODE = 24000;
/** buildings in one blueprint */
export const MAX_ENTRIES = 400;
/** cells per side */
export const MAX_DIM = 256;
export const MAX_PALETTE = 512;
export const MAX_NAME = 32;
export const MAX_BOOK = 24;

export interface Placement {
  e: BlueprintEntry;
  def: BuildingDef;
  /** anchor cell offset from the stamp's anchor (min corner) */
  ax: number;
  az: number;
  w: number;
  d: number;
  rot: number;
}

// ------------------------------------------------------------------------------------------------ helpers
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

function b36(n: number): string {
  n = Math.floor(n);
  if (n <= 0) return '0';
  let out = '';
  while (n > 0) {
    const r = n % 36;
    out = DIGITS[r]! + out;
    n = (n - r) / 36;
  }
  return out;
}

function un36(s: string | undefined): number | undefined {
  if (s === undefined || s === '' || s.length > 8 || !/^[0-9a-z]+$/.test(s)) return undefined;
  return parseInt(s, 36);
}

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

function escape(s: string): string {
  let out = '';
  for (const byte of enc.encode(s)) {
    const c = String.fromCharCode(byte);
    out += /[A-Za-z0-9-]/.test(c) ? c : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

function unescape(s: string): string | undefined {
  // every "%" must start a two-digit hex escape
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '%') {
      const hx = s.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(hx)) return undefined;
      bytes.push(parseInt(hx, 16));
      i += 2;
    } else {
      const code = c.charCodeAt(0);
      if (code > 0x7f) return undefined;
      bytes.push(code);
    }
  }
  try {
    return dec.decode(new Uint8Array(bytes));
  } catch {
    return undefined;
  }
}

/** Adler-32 over the UTF-8 bytes (the source sums string.byte). */
function adler(s: string): number {
  let a = 1;
  let b = 0;
  for (const byte of enc.encode(s)) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return b * 65536 + a;
}

function validId(s: string): boolean {
  return s.length >= 1 && s.length <= 48 && /^[A-Za-z0-9_]+$/.test(s);
}

/** Trim, collapse runs of whitespace, strip control characters and cap the length in UTF-8 bytes (never cuts a character). */
export function cleanText(s: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  let t = s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').replace(/^ /, '').replace(/ $/, '');
  if (enc.encode(t).length > max) {
    let out = '';
    let used = 0;
    for (const ch of t) {
      const n = enc.encode(ch).length;
      if (used + n > max) break;
      out += ch;
      used += n;
    }
    t = out.replace(/ $/, '');
  }
  return t;
}

// ------------------------------------------------------------------------------------------------ geometry
/** Tight size of a list (cells) from each building's rotated footprint; unknown ids count as 1x1. */
export function bounds(db: GameDb, list: readonly BlueprintEntry[]): [number, number] {
  let W = 1;
  let D = 1;
  for (const e of list) {
    const d = db.buildings.get(e.id);
    const [w, dd] = d ? footprint(d, e.rot ?? 0) : [1, 1];
    W = Math.max(W, (e.dx ?? 0) + w);
    D = Math.max(D, (e.dz ?? 0) + dd);
  }
  return [W, D];
}

/**
 * Placements relative to the stamp anchor (min corner) after an optional mirror (left-right, applied first) and `rot`
 * quarter turns (+Z -> +X), exactly as the sim stamps them. Unknown buildings are left out.
 */
export function transform(db: GameDb, bp: Pick<Blueprint, 'w' | 'd' | 'list'>, rot: number, flip = false): Placement[] {
  const out: Placement[] = [];
  const r = ((Math.floor(rot || 0) % 4) + 4) % 4;
  for (const e of bp.list) {
    const def = db.buildings.get(e.id);
    if (!def) continue;
    let er = ((e.rot ?? 0) % 4 + 4) % 4;
    let [w, d] = footprint(def, er);
    let ax = e.dx ?? 0;
    let az = e.dz ?? 0;
    let W = bp.w || 1;
    let D = bp.d || 1;
    if (flip) {
      ax = W - ax - w;
      if (er % 2 === 1) er = (er + 2) % 4;
    }
    for (let i = 0; i < r; i++) {
      [ax, az, w, d] = [az, W - ax - w, d, w];
      [W, D] = [D, W];
    }
    out.push({ e, def, ax, az, w, d, rot: (er + r) % 4 });
  }
  return out;
}

/** Size after `rot` quarter turns. */
export function size(bp: Pick<Blueprint, 'w' | 'd'>, rot: number): [number, number] {
  return Math.floor(rot || 0) % 2 === 1 ? [bp.d || 1, bp.w || 1] : [bp.w || 1, bp.d || 1];
}

/** Buildings needed (id -> count), in first-seen order. */
export function bom(bp: Pick<Blueprint, 'list'>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of bp.list) out[e.id] = (out[e.id] ?? 0) + 1;
  return out;
}

export function copyList(list: readonly BlueprintEntry[]): BlueprintEntry[] {
  return list.map((e) => {
    const c: BlueprintEntry = { id: e.id, dx: e.dx, dz: e.dz, rot: e.rot };
    if (e.recipe !== undefined) c.recipe = e.recipe;
    if (e.filter !== undefined) c.filter = e.filter;
    if (e.limit) c.limit = e.limit.item !== undefined ? { n: e.limit.n, item: e.limit.item } : { n: e.limit.n };
    return c;
  });
}

// ------------------------------------------------------------------------------------------------ codec
export function encode(bp: Pick<Blueprint, 'name' | 'w' | 'd' | 'list'>): string {
  const palette: string[] = [];
  const index = new Map<string, number>();
  const pid = (id: string | undefined): string => {
    if (id === undefined || id === '') return '';
    let i = index.get(id);
    if (i === undefined) {
      palette.push(id);
      i = palette.length;
      index.set(id, i);
    }
    return b36(i);
  };
  const rows: string[] = [];
  for (const e of bp.list) {
    const f = [b36(e.dx ?? 0), b36(e.dz ?? 0), b36(((e.rot ?? 0) % 4 + 4) % 4), pid(e.id), pid(e.recipe), pid(e.filter)];
    if (e.limit && typeof e.limit.n === 'number') {
      f.push(b36(Math.min(Math.max(Math.floor(e.limit.n), 1), 1e6)));
      f.push(pid(e.limit.item));
    }
    while (f.length > 4 && f[f.length - 1] === '') f.pop();
    rows.push(f.join('.'));
  }
  const body = [escape(bp.name ?? ''), b36(bp.w || 1), b36(bp.d || 1), palette.join(','), rows.join(';')].join('/');
  return `${BP_PREFIX}${BP_VERSION}:${b36(adler(body))}:${body}`;
}

export type Decoded = { ok: true; bp: Blueprint } | { ok: false; error: string };

/**
 * Parses a share code. Whitespace (line breaks from pasting) is ignored. Checks the version, checksum and sizes;
 * building ids are only checked for shape here (see sanitize).
 */
export function decode(db: GameDb, code: unknown): Decoded {
  const bad = (error: string): Decoded => ({ ok: false, error });
  if (typeof code !== 'string') return bad('Paste a blueprint code');
  if (code.length > MAX_CODE * 2) return bad('That code is too long');
  const s = code.replace(/\s/g, '');
  if (s === '') return bad('Paste a blueprint code');
  if (s.length > MAX_CODE) return bad('That code is too long');
  const m = /^DSBP(\d+):([0-9a-z]+):(.+)$/s.exec(s);
  if (!m) return bad("That isn't a blueprint code (it should start with DSBP1:)");
  if (Number(m[1]) !== BP_VERSION) return bad('That code comes from a newer version of the game');
  const body = m[3]!;
  if (un36(m[2]) !== adler(body)) return bad('That code is damaged or incomplete (checksum mismatch)');
  const parts = body.split('/');
  if (parts.length !== 5) return bad('That code is damaged (bad layout)');
  const name = unescape(parts[0]!);
  if (name === undefined) return bad('That code is damaged (bad name)');
  const W = un36(parts[1]);
  const D = un36(parts[2]);
  if (!W || !D || W < 1 || D < 1 || W > MAX_DIM || D > MAX_DIM) return bad('That blueprint is too large');
  const palette = parts[3] === '' ? [] : parts[3]!.split(',');
  if (palette.length > MAX_PALETTE) return bad('That code is damaged (palette)');
  for (const id of palette) if (!validId(id)) return bad('That code is damaged (bad id)');
  if (parts[4] === '') return bad('That blueprint is empty');
  const rows = parts[4]!.split(';');
  if (rows.length > MAX_ENTRIES) return bad(`Too many buildings (max ${MAX_ENTRIES})`);
  const pal = (f: string | undefined): [boolean, string | undefined] => {
    if (f === undefined || f === '' || f === '0') return [true, undefined];
    const i = un36(f);
    if (i === undefined || i < 1 || i > palette.length) return [false, undefined];
    return [true, palette[i - 1]];
  };
  const list: BlueprintEntry[] = [];
  for (const row of rows) {
    const f = row.split('.');
    if (f.length < 4 || f.length > 8) return bad('That code is damaged (entry)');
    const dx = un36(f[0]);
    const dz = un36(f[1]);
    const rot = un36(f[2]);
    const [okB, id] = pal(f[3]);
    const [okR, recipe] = pal(f[4]);
    const [okF, filter] = pal(f[5]);
    if (dx === undefined || dz === undefined || rot === undefined || !okB || !id || !okR || !okF || rot > 3 || dx >= W || dz >= D) {
      return bad('That code is damaged (entry)');
    }
    const e: BlueprintEntry = { id, dx, dz, rot };
    if (recipe !== undefined) e.recipe = recipe;
    if (filter !== undefined) e.filter = filter;
    if (f[6] !== undefined && f[6] !== '') {
      const n = un36(f[6]);
      const [okL, item] = pal(f[7]);
      if (n === undefined || !okL || n < 1) return bad('That code is damaged (limit)');
      e.limit = item !== undefined ? { n: Math.min(n, 1e6), item } : { n: Math.min(n, 1e6) };
    }
    list.push(e);
  }
  // the stored size must hold every footprint (both sides rotate around the same W x D)
  const [bw, bd] = bounds(db, list);
  if (bw > MAX_DIM || bd > MAX_DIM) return bad('That blueprint is too large');
  return { ok: true, bp: { name, w: Math.max(W, bw), d: Math.max(D, bd), list } };
}

/**
 * Keeps only buildings this game knows and may stamp (no storehouse, nothing protected). Returns a new bp and how many
 * entries were dropped. The size is kept (rotation pivots on it) unless the list shrank to nothing.
 */
export function sanitize(db: GameDb, bp: Blueprint): [Blueprint, number] {
  const list: BlueprintEntry[] = [];
  let skipped = 0;
  for (const e of bp.list) {
    const d = db.buildings.get(e.id);
    if (d && !d.protected && d.kind !== 'storehouse') list.push(e);
    else skipped++;
  }
  let { w, d } = bp;
  if (list.length > 0) {
    const [bw, bd] = bounds(db, list);
    w = Math.max(w, bw);
    d = Math.max(d, bd);
  }
  const out: Blueprint = { w, d, list };
  if (bp.name !== undefined) out.name = bp.name;
  return [out, skipped];
}
