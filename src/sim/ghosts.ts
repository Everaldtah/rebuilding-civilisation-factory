// Blueprint Logbook, ghosts, deconstruction and construction robots (the Roblox edition's Services/Logistics,
// docs/AUTOMATION.md sections 6 and 7). Flag `blueprints` (tech Blueprint Logbook, Arc 2); Construction Bots (flag
// `construction`) grant it too. Three libraries:
//   kingdom   state.logistics.blueprints[name] = { w, d, list, world, book? }   the Dawnhold library
//   personal  state.player.logbook[name] = { c: share code, b: book?, t }      my logbook (the game layer mirrors it
//             to local storage, as the source keeps it in the player's profile)
//   clip      the clipboard (Ctrl+C / Ctrl+X), this session only (w.rt.clip)
// Ghosts are built by hand at any time (ghostBuild / ghostBuildNear: backpack first, then the storehouse when near
// it) and by construction robots once researched (dispatchConstruction, every second).
import * as BP from './blueprint';
import {
  canPlace, cellsOf, centerOf, getBuilding, place, placeAuto, recipeFits, recipeUnlocked, remove, setFilter, setRecipe,
} from './buildings';
import { available, bagCount, itemName, storeAdd, storeCount, storeTake } from './inventory';
import { lstate, now, sortedIds, vdist, worldPos } from './logstate';
import { hasFlag } from './mods';
import { CHARS_PER_PAGE, logbookPages } from './perks';
import { discover } from './research';
import { isHeavy, markRescan } from './drones';
import { netAt, ready, send, type BotKind } from './robots';
import { stat } from './stats';
import { storyEvent } from './story';
import { WRECK_KIND, WRECK_LOOT } from './areas';
import type {
  Blueprint, BlueprintEntry, BuildingState, GhostState, JobState, Leg, LegAct, Limit, LogbookPage, NodeState, Result, Vec3,
} from './types';
import { def, emit, type World } from './world';
import type { BuildingDef } from '../data/types';

export const MAX_BLUEPRINTS = 40;
export const MAX_BP_SIZE = 400;
export const MAX_PERSONAL = 60;
export const MAX_PERSONAL_CHARS = 300000;
export const MAX_GHOSTS = 4000;
/** ghostBuildNear: studs from the player, ghosts per request */
export const NEAR_RANGE = 40;
const NEAR_MAX = 60;
const NEED_FLAG = 'Research the Blueprint Logbook first';
const NEED_CONSTRUCTION = 'Research Construction Bots first';
/** Request Crates: items a trip, default amount */
const REQUEST_LOAD = 10;
export const REQUEST_DEFAULT = 50;
/** failed launches per network and robot kind per second before its jobs wait a second */
const MAX_TRIES = 40;
/** seconds a ghost waits after a robot found its spot blocked */
const GHOST_RETRY = 30;

export type Lib = 'kingdom' | 'personal' | 'clip';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

export function bpOn(w: World): boolean {
  return hasFlag(w, 'blueprints') || hasFlag(w, 'construction');
}

function libOf(lib: unknown): Lib | undefined {
  if (lib == null) return 'kingdom';
  if (lib === 'kingdom' || lib === 'personal' || lib === 'clip') return lib;
  return undefined;
}

/** Names: the source also runs them through the platform text filter; here they are only cleaned (see SIM.md). */
function cleanName(s: unknown): Result<string> {
  if (typeof s !== 'string' || s.length > 200) return fail('Name it (1-32 letters)');
  const t = BP.cleanText(s, BP.MAX_NAME);
  if (t === '') return fail('Name it (1-32 letters)');
  if (!/[^#\s]/.test(t)) return fail("That name isn't allowed: pick another");
  return ok(t);
}

function personal(w: World): Record<string, LogbookPage> {
  return (w.state.player.logbook ??= {});
}

function decodeCached(w: World, code: unknown): Blueprint | undefined {
  if (typeof code !== 'string') return undefined;
  const cache = (w.rt.decoded ??= new Map());
  let bp = cache.get(code);
  if (bp === undefined) {
    const raw = BP.decode(w.db, code);
    bp = raw.ok ? BP.sanitize(w.db, raw.bp)[0] : false;
    if (cache.size >= 300) cache.clear();
    cache.set(code, bp);
  }
  return bp || undefined;
}

const codeCache = new WeakMap<Blueprint, { name: string; code: string }>();
function codeOf(bp: Blueprint, name: string): string {
  const c = codeCache.get(bp);
  if (c && c.name === name) return c.code;
  const code = BP.encode({ name, w: bp.w, d: bp.d, list: bp.list });
  codeCache.set(bp, { name, code });
  return code;
}

/** the blueprint `name` in library `lib` */
export function getBp(w: World, lib: unknown, name: unknown): Result<Blueprint> {
  const l = libOf(lib);
  if (l === 'clip') {
    const c = w.rt.clip;
    if (!c) return fail('The clipboard is empty: copy an area first (Ctrl+C)');
    return ok(c);
  }
  if (typeof name !== 'string') return fail('No blueprint called that');
  if (l === 'kingdom') {
    const bp = lstate(w).blueprints[name];
    if (!bp) return fail('No blueprint called that');
    return ok(bp);
  } else if (l === 'personal') {
    const rec = personal(w)[name];
    if (!rec || typeof rec !== 'object') return fail('No blueprint called that in your logbook');
    const bp = decodeCached(w, rec.c);
    if (!bp) return fail('That logbook page is damaged');
    return ok(bp);
  }
  return fail('Unknown library');
}

function uniqueName(taken: (n: string) => boolean, name: string): string {
  if (!taken(name)) return name;
  for (let i = 2; i <= 200; i++) {
    const suffix = ` (${i})`;
    const cand = BP.cleanText(name, BP.MAX_NAME - suffix.length) + suffix;
    if (!taken(cand)) return cand;
  }
  return name;
}

/** Stores bp in a library under `name`. overwrite: replace an entry of that name (else a free name is picked). */
function storeBp(w: World, lib: Lib, name: string, bp: Blueprint, book: string | undefined, overwrite: boolean): Result<string> {
  const list = BP.copyList(bp.list);
  if (lib === 'kingdom') {
    const lib = lstate(w).blueprints;
    if (!overwrite) name = uniqueName((n) => lib[n] !== undefined, name);
    const old = lib[name];
    if (!old && Object.keys(lib).length >= MAX_BLUEPRINTS) {
      return fail(`The Dawnhold library is full (${MAX_BLUEPRINTS}): delete one first`);
    }
    const e: Blueprint = { w: bp.w, d: bp.d, list, world: bp.world ?? w.state.player.world };
    const bk = book ?? old?.book;
    if (bk !== undefined) e.book = bk;
    lib[name] = e;
    return ok(name);
  } else if (lib === 'personal') {
    const lb = personal(w);
    if (!overwrite) name = uniqueName((n) => lb[n] !== undefined, name);
    const code = BP.encode({ name, w: bp.w, d: bp.d, list });
    if (code.length > BP.MAX_CODE) return fail('Too big for one logbook page');
    let n = 0;
    let chars = 0;
    for (const [k, r] of Object.entries(lb)) {
      if (k !== name) {
        n++;
        chars += typeof r?.c === 'string' ? r.c.length : 0;
      }
    }
    // Blueprint Logbook+ and the Starward Guild raise the page count (perks.ts); pages over a lapsed cap are kept
    const pages = logbookPages(w);
    if (n >= pages) return fail(`Your logbook is full (${pages} pages): delete one first`);
    if (chars + code.length > Math.max(MAX_PERSONAL_CHARS, pages * CHARS_PER_PAGE)) return fail('Your logbook is out of pages: delete a big blueprint first');
    const old = lb[name];
    const page: LogbookPage = { c: code, t: w.state.tick };
    const bk = book ?? old?.b;
    if (bk !== undefined) page.b = bk;
    lb[name] = page;
    return ok(name);
  }
  return fail('Unknown library');
}

function badNum(v: unknown): boolean {
  return typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e6;
}

/** the buildings whose anchor lies in the cell rectangle (never the storehouse), as a tight blueprint */
function capture(w: World, cx1: unknown, cz1: unknown, cx2: unknown, cz2: unknown): Result<{ bp: Blueprint; picked: BuildingState[] }> {
  if ([cx1, cz1, cx2, cz2].some(badNum)) return fail('Bad area');
  const [a, b, c, d] = [cx1, cz1, cx2, cz2] as number[];
  const x1 = Math.floor(Math.min(a!, c!));
  const x2 = Math.floor(Math.max(a!, c!));
  const z1 = Math.floor(Math.min(b!, d!));
  const z2 = Math.floor(Math.max(b!, d!));
  if ((x2 - x1 + 1) * (z2 - z1 + 1) > 40000) return fail('That area is too big (40,000 cells max)');
  const world = w.state.player.world;
  const picked: BuildingState[] = [];
  for (const bb of w.state.buildings) {
    const df = def(w, bb);
    if (bb.world === world && !df.protected && df.kind !== 'storehouse' && bb.cx >= x1 && bb.cx <= x2 && bb.cz >= z1 && bb.cz <= z2) {
      picked.push(bb);
    }
  }
  if (picked.length === 0) return fail('No buildings in that area');
  if (picked.length > MAX_BP_SIZE) return fail(`Too big (${picked.length} buildings, max ${MAX_BP_SIZE})`);
  let mx = Infinity;
  let mz = Infinity;
  for (const p of picked) {
    mx = Math.min(mx, p.cx);
    mz = Math.min(mz, p.cz);
  }
  picked.sort((p, q) => (p.cz !== q.cz ? p.cz - q.cz : p.cx - q.cx));
  const list: BlueprintEntry[] = picked.map((p) => {
    const e: BlueprintEntry = { id: p.id, dx: p.cx - mx, dz: p.cz - mz, rot: p.rot };
    if (p.recipe !== undefined) e.recipe = p.recipe;
    if (p.filter !== undefined) e.filter = p.filter;
    if (p.limit && typeof p.limit.n === 'number') e.limit = p.limit.item !== undefined ? { n: p.limit.n, item: p.limit.item } : { n: p.limit.n };
    return e;
  });
  const [W, D] = BP.bounds(w.db, list);
  if (W > BP.MAX_DIM || D > BP.MAX_DIM) return fail('That area is too big');
  return ok({ bp: { w: W, d: D, list, world }, picked });
}

export function bpSave(w: World, name: unknown, cx1: unknown, cz1: unknown, cx2: unknown, cz2: unknown, lib?: unknown): Result<{ name: string; count: number; lib: Lib }> {
  if (!bpOn(w)) return fail(NEED_FLAG);
  const l = libOf(lib);
  if (l !== 'kingdom' && l !== 'personal') return fail('Pick the Dawnhold library or your logbook');
  const cap = capture(w, cx1, cz1, cx2, cz2);
  if (!cap.ok) return cap;
  const nm = cleanName(name);
  if (!nm.ok) return nm;
  const res = storeBp(w, l, nm.value, cap.value.bp, undefined, true);
  if (!res.ok) return res;
  return ok({ name: res.value, count: cap.value.bp.list.length, lib: l });
}

export interface CopyResult {
  count: number;
  w: number;
  d: number;
  code: string;
  cut: number;
  how: 'copy' | 'marked' | 'picked';
}

/**
 * Copy (cut = false): the area goes to the clipboard; nothing in the world changes. Cut: copy, then with Construction
 * Bots mark those buildings for deconstruction, otherwise pick them up into the backpack like the remove tool.
 */
export function bpCopy(w: World, cx1: unknown, cz1: unknown, cx2: unknown, cz2: unknown, cut?: boolean): Result<CopyResult> {
  if (!bpOn(w)) return fail(NEED_FLAG);
  const cap = capture(w, cx1, cz1, cx2, cz2);
  if (!cap.ok) return cap;
  const { bp, picked } = cap.value;
  bp.name = 'Clipboard';
  w.rt.clip = bp;
  const res: CopyResult = { count: bp.list.length, w: bp.w, d: bp.d, code: codeOf(bp, 'Clipboard'), cut: 0, how: 'copy' };
  if (cut === true) {
    let n = 0;
    if (hasFlag(w, 'construction')) {
      const L = lstate(w);
      for (const b of picked) {
        if (getBuilding(w, b.uid)) {
          L.decon[b.uid] = true;
          n++;
        }
      }
      res.how = 'marked';
    } else {
      for (const b of picked) if (getBuilding(w, b.uid) && remove(w, b.uid).ok) n++;
      markRescan(w);
      res.how = 'picked';
    }
    res.cut = n;
  }
  return ok(res);
}

export function bpClip(w: World): Result<{ count: number; w: number; d: number; code: string }> {
  const c = w.rt.clip;
  if (!c) return fail('The clipboard is empty: copy an area first (Ctrl+C)');
  return ok({ count: c.list.length, w: c.w, d: c.d, code: codeOf(c, 'Clipboard') });
}

export function bpClipSave(w: World, name: unknown, lib?: unknown): Result<{ name: string; count: number; lib: Lib }> {
  if (!bpOn(w)) return fail(NEED_FLAG);
  const c = w.rt.clip;
  if (!c) return fail('The clipboard is empty: copy an area first (Ctrl+C)');
  const l = libOf(lib ?? 'personal');
  if (l !== 'kingdom' && l !== 'personal') return fail('Pick the Dawnhold library or your logbook');
  const nm = cleanName(name);
  if (!nm.ok) return nm;
  const res = storeBp(w, l, nm.value, c, undefined, true);
  if (!res.ok) return res;
  return ok({ name: res.value, count: c.list.length, lib: l });
}

// ------------------------------------------------------------------------------------------------ ghost index
function gcells(w: World): Map<string, Map<string, string>> {
  let idx = w.rt.gcells;
  if (!idx) {
    idx = new Map();
    w.rt.gcells = idx;
    const G = w.state.logistics?.ghosts ?? {};
    for (const gid of sortedIds(G)) indexGhost(w, G[gid]!, true);
  }
  return idx;
}

function ghostCells(w: World, g: { id: string; cx: number; cz: number; rot: number }): [number, number][] {
  const d = w.db.buildings.get(g.id);
  return d ? cellsOf(d, g.cx, g.cz, g.rot) : [[g.cx, g.cz]];
}

function indexGhost(w: World, g: GhostState, on: boolean): void {
  const all = gcells(w);
  let idx = all.get(g.world);
  if (!idx) all.set(g.world, (idx = new Map()));
  for (const [x, z] of ghostCells(w, g)) {
    const k = `${x},${z}`;
    if (on) idx.set(k, g.gid);
    else if (idx.get(k) === g.gid) idx.delete(k);
  }
}

function addGhost(w: World, g: GhostState): void {
  lstate(w).ghosts[g.gid] = g;
  indexGhost(w, g, true);
}

function removeGhost(w: World, gid: string): void {
  const L = lstate(w);
  const g = L.ghosts[gid];
  if (g) indexGhost(w, g, false);
  delete L.ghosts[gid];
}

/** does any ghost on `world` cover a cell of this footprint? (every cell, not only the anchor) */
export function ghostAt(w: World, world: string, cx: number, cz: number, id?: string, rot = 0): boolean {
  const idx = gcells(w).get(world);
  if (!idx) return false;
  const d = id !== undefined ? w.db.buildings.get(id) : undefined;
  if (!d) return idx.has(`${cx},${cz}`);
  for (const [x, z] of cellsOf(d, cx, cz, rot)) if (idx.has(`${x},${z}`)) return true;
  return false;
}

/** the ghost covering a cell, if any */
export function ghostIdAt(w: World, world: string, cx: number, cz: number): string | undefined {
  return gcells(w).get(world)?.get(`${cx},${cz}`);
}

// what a stamped ghost keeps: recipes only if researched here and the machine can run them (codes come from other
// Dawnholds), filters only on unloaders / splitters / inserters, limits clamped
function validRecipe(w: World, d: BuildingDef, rid: unknown): string | undefined {
  if (typeof rid !== 'string' || d.kind !== 'machine') return undefined;
  const r = w.db.recipes.get(rid);
  if (!r || !recipeUnlocked(w, r)) return undefined;
  return recipeFits(d, r) ? rid : undefined;
}
function validFilter(w: World, d: BuildingDef, item: unknown): string | undefined {
  if (typeof item !== 'string' || !w.db.items.has(item)) return undefined;
  if (d.kind !== 'unloader' && d.kind !== 'splitter' && d.kind !== 'inserter') return undefined;
  return item;
}
function validLimit(w: World, lim: Limit | undefined): Limit | undefined {
  if (!lim || typeof lim.n !== 'number' || !Number.isFinite(lim.n)) return undefined;
  const out: Limit = { n: Math.min(Math.max(Math.floor(lim.n), 1), 1e6) };
  if (typeof lim.item === 'string' && w.db.items.has(lim.item)) out.item = lim.item;
  return out;
}

/** a ghost's settings onto the building that fulfils it (only what the building doesn't have yet) */
function applySettings(w: World, b: BuildingState, g: GhostState): void {
  if (g.recipe && !b.recipe) setRecipe(w, b.uid, g.recipe);
  if (g.filter && !b.filter) setFilter(w, b.uid, g.filter);
  if (g.limit && !b.limit) {
    const l = validLimit(w, g.limit);
    if (l) b.limit = l;
  }
}

function newGhost(w: World, g: Omit<GhostState, 'gid'>): GhostState {
  const L = lstate(w);
  const out: GhostState = { gid: String(L.nextGhost), ...g };
  L.nextGhost += 1;
  for (const k of ['recipe', 'filter', 'limit'] as const) if (out[k] === undefined) delete out[k];
  return out;
}

export interface PlaceResult {
  placed: number;
  skipped: number;
  capped: number;
  gids: string[];
}

/** Stamp a blueprint as ghosts at anchor (cx, cz) after `rot` quarter turns and an optional mirror. */
export function bpPlace(w: World, name: unknown, cx: unknown, cz: unknown, rot: unknown, lib?: unknown, flip?: boolean): Result<PlaceResult> {
  if (!bpOn(w)) return fail(NEED_FLAG);
  const got = getBp(w, lib, name);
  if (!got.ok) return got;
  const bp = got.value;
  if (badNum(cx) || badNum(cz)) return fail('Bad cell');
  const r = ((Math.floor(Number(rot) || 0) % 4) + 4) % 4;
  const world = w.state.player.world;
  const L = lstate(w);
  let total = Object.keys(L.ghosts).length;
  let placed = 0;
  let capped = 0;
  const gids: string[] = [];
  for (const pl of BP.transform(w.db, bp, r, flip === true)) {
    const d = pl.def;
    const e = pl.e;
    if (d.protected || d.kind === 'storehouse') continue;
    if (total >= MAX_GHOSTS) {
      capped++;
      continue;
    }
    const gx = Math.floor(cx as number) + pl.ax;
    const gz = Math.floor(cz as number) + pl.az;
    if (canPlace(w, world, e.id, gx, gz, pl.rot, false).ok && !ghostAt(w, world, gx, gz, e.id, pl.rot)) {
      const g = newGhost(w, {
        id: e.id, world, cx: gx, cz: gz, rot: pl.rot,
        recipe: validRecipe(w, d, e.recipe), filter: validFilter(w, d, e.filter), limit: validLimit(w, e.limit),
      } as Omit<GhostState, 'gid'>);
      addGhost(w, g);
      gids.push(g.gid);
      placed++;
      total++;
    }
  }
  if (placed === 0) {
    if (capped > 0) return fail(`${total} ghosts are already waiting (max ${MAX_GHOSTS}): build or cancel some first`);
    return fail('Nothing fits there');
  }
  emit(w, { type: 'ghosts' });
  return ok({ placed, skipped: bp.list.length - placed, capped, gids });
}

/** Cancel one ghost, or (no id) every ghost on the player's world. Returns how many went. */
export function bpCancel(w: World, gid?: string | null): Result<number> {
  const L = lstate(w);
  if (gid == null) {
    const world = w.state.player.world;
    let n = 0;
    for (const id of sortedIds(L.ghosts)) {
      if (L.ghosts[id]!.world === world) {
        removeGhost(w, id);
        n++;
      }
    }
    if (n > 0) emit(w, { type: 'ghosts' });
    return ok(n);
  }
  if (typeof gid !== 'string' || !L.ghosts[gid]) return fail('No such ghost');
  removeGhost(w, gid);
  emit(w, { type: 'ghosts' });
  return ok(1);
}

export function bpDelete(w: World, name: unknown, lib?: unknown): Result<null> {
  const l = libOf(lib);
  if (l === 'clip') {
    delete w.rt.clip;
    return ok(null);
  }
  if (typeof name !== 'string') return fail('No blueprint called that');
  if (l === 'kingdom') {
    const B = lstate(w).blueprints;
    if (!B[name]) return fail('No blueprint called that');
    delete B[name];
    return ok(null);
  } else if (l === 'personal') {
    const lb = personal(w);
    if (lb[name] === undefined) return fail('No blueprint called that in your logbook');
    delete lb[name];
    return ok(null);
  }
  return fail('Unknown library');
}

export function bpRename(w: World, lib: unknown, name: unknown, newName: unknown): Result<string> {
  const l = libOf(lib);
  if (l !== 'kingdom' && l !== 'personal') return fail('Only saved blueprints can be renamed');
  const got = getBp(w, l, name);
  if (!got.ok) return got;
  const nm = cleanName(newName);
  if (!nm.ok) return nm;
  const to = nm.value;
  if (to === name) return ok(to);
  if (l === 'kingdom') {
    const B = lstate(w).blueprints;
    if (B[to]) return fail("There's already a blueprint called that");
    B[to] = got.value;
    delete B[name as string];
  } else {
    const lb = personal(w);
    if (lb[to]) return fail("There's already a page called that");
    const rec = lb[name as string]!;
    const bp = got.value;
    const page: LogbookPage = { c: BP.encode({ name: to, w: bp.w, d: bp.d, list: bp.list }), t: rec.t };
    if (rec.b !== undefined) page.b = rec.b;
    lb[to] = page;
    delete lb[name as string];
  }
  return ok(to);
}

/** Duplicate within a library, or copy between them (kingdom <-> personal, clip -> either). */
export function bpDup(w: World, lib: unknown, name: unknown, toLib?: unknown, newName?: unknown): Result<{ name: string; lib: Lib }> {
  if (!bpOn(w)) return fail(NEED_FLAG);
  const from = libOf(lib);
  const to = libOf(toLib ?? lib);
  if (to !== 'kingdom' && to !== 'personal') return fail('Pick the Dawnhold library or your logbook');
  const got = getBp(w, from, name);
  if (!got.ok) return got;
  const base = typeof newName === 'string' && newName !== '' ? newName
    : from === 'clip' || typeof name !== 'string' ? 'Clipboard'
      : from === to ? `${name} copy`
        : name;
  const nm = cleanName(base);
  if (!nm.ok) return nm;
  let book: string | undefined;
  if (from === 'kingdom') book = got.value.book;
  else if (from === 'personal') book = personal(w)[name as string]?.b;
  const res = storeBp(w, to, nm.value, got.value, book, false);
  if (!res.ok) return res;
  return ok({ name: res.value, lib: to });
}

/** Put a blueprint in a book (chapter); "" takes it out. */
export function bpBook(w: World, lib: unknown, name: unknown, book: unknown): Result<string> {
  const l = libOf(lib);
  if (l !== 'kingdom' && l !== 'personal') return fail('Only saved blueprints go in books');
  if (typeof name !== 'string') return fail('No blueprint called that');
  const bk = BP.cleanText(typeof book === 'string' ? book.slice(0, 200) : '', BP.MAX_BOOK);
  if (l === 'kingdom') {
    const bp = lstate(w).blueprints[name];
    if (!bp) return fail('No blueprint called that');
    if (bk === '') delete bp.book;
    else bp.book = bk;
  } else {
    const rec = personal(w)[name];
    if (!rec || typeof rec !== 'object') return fail('No blueprint called that in your logbook');
    if (bk === '') delete rec.b;
    else rec.b = bk;
  }
  return ok(bk);
}

export function bpExport(w: World, lib: unknown, name: unknown): Result<string> {
  const l = libOf(lib);
  if (l === 'personal') {
    const rec = typeof name === 'string' ? personal(w)[name] : undefined;
    if (!rec || typeof rec !== 'object') return fail('No blueprint called that in your logbook');
    return ok(rec.c);
  }
  const got = getBp(w, l, name);
  if (!got.ok) return got;
  return ok(codeOf(got.value, l === 'clip' ? 'Clipboard' : (name as string)));
}

export interface ImportResult {
  lib: Lib;
  name: string;
  count: number;
  skipped: number;
  w?: number;
  d?: number;
  code?: string;
}

/** Import a share code (checksum, version, sizes, known buildings) into my logbook (default), the library or the clipboard. */
export function bpImport(w: World, code: unknown, toLib?: unknown, name?: unknown): Result<ImportResult> {
  if (!bpOn(w)) return fail(NEED_FLAG);
  const to = libOf(toLib ?? 'personal');
  if (!to) return fail('Unknown library');
  if (typeof code !== 'string') return fail('Paste a blueprint code');
  const raw = BP.decode(w.db, code);
  if (!raw.ok) return fail(raw.error);
  const [bp, skipped] = BP.sanitize(w.db, raw.bp);
  if (bp.list.length === 0) return fail('Nothing in that code can be built in this game');
  if (to === 'clip') {
    bp.name = 'Clipboard';
    w.rt.clip = bp;
    return ok({ lib: 'clip', name: 'Clipboard', count: bp.list.length, skipped, w: bp.w, d: bp.d, code: codeOf(bp, 'Clipboard') });
  }
  const want = typeof name === 'string' && name !== '' ? name : raw.bp.name ?? '';
  const nm = want !== '' ? cleanName(want) : undefined;
  const res = storeBp(w, to, nm && nm.ok ? nm.value : 'Imported blueprint', bp, undefined, false);
  if (!res.ok) return res;
  return ok({ lib: to, name: res.value, count: bp.list.length, skipped });
}

export interface BpListEntry {
  lib: Lib;
  name: string;
  book?: string;
  count: number;
  w: number;
  d: number;
  /** the share code (decode with blueprint.ts for a preview); absent on a damaged page */
  code?: string;
  /** logbook pages: tick saved */
  t?: number;
  damaged?: boolean;
}

/** Everything I can stamp: the Dawnhold library, my logbook and my clipboard, by library then name. */
export function bpList(w: World): BpListEntry[] {
  const out: BpListEntry[] = [];
  const B = w.state.logistics?.blueprints ?? {};
  for (const [name, bp] of Object.entries(B)) {
    const e: BpListEntry = { lib: 'kingdom', name, count: bp.list.length, w: bp.w, d: bp.d, code: codeOf(bp, name) };
    if (bp.book !== undefined) e.book = bp.book;
    out.push(e);
  }
  for (const [name, rec] of Object.entries(w.state.player.logbook ?? {})) {
    if (!rec || typeof rec !== 'object') continue;
    const bp = decodeCached(w, rec.c);
    const e: BpListEntry = { lib: 'personal', name, count: bp ? bp.list.length : 0, w: bp?.w ?? 0, d: bp?.d ?? 0, t: rec.t };
    if (bp) e.code = rec.c;
    else e.damaged = true;
    if (rec.b !== undefined) e.book = rec.b;
    out.push(e);
  }
  const c = w.rt.clip;
  if (c) out.push({ lib: 'clip', name: 'Clipboard', count: c.list.length, w: c.w, d: c.d, code: codeOf(c, 'Clipboard') });
  out.sort((a, b) => (a.lib !== b.lib ? (a.lib < b.lib ? -1 : 1) : a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return out;
}

// ------------------------------------------------------------------------------------------------ ghosts by hand
/** a building this player may ghost: one in the store or backpack, or its recipe researched */
function unlockedBuilding(w: World, world: string, id: string): boolean {
  if (storeCount(w, world, id) > 0 || bagCount(w, id) > 0) return true;
  const tech = w.db.recipeTech[id];
  return tech === undefined || w.state.research.done[tech] === true;
}

/** One ghost from the build tool (Construction Bots: placing a building you don't carry, or Shift / ghost mode). */
export function placeGhost(w: World, id: unknown, cx: unknown, cz: unknown, rot: unknown): Result<string> {
  if (!hasFlag(w, 'construction')) return fail(NEED_CONSTRUCTION);
  const d = typeof id === 'string' ? w.db.buildings.get(id) : undefined;
  if (!d) return fail('Unknown building');
  if (typeof cx !== 'number' || typeof cz !== 'number' || !Number.isFinite(cx) || !Number.isFinite(cz)) return fail('Bad cell');
  const x = Math.floor(cx);
  const z = Math.floor(cz);
  const r = ((Math.floor(Number(rot) || 0) % 4) + 4) % 4;
  const world = w.state.player.world;
  if (!unlockedBuilding(w, world, id as string)) return fail("You haven't unlocked that building yet");
  const can = canPlace(w, world, id as string, x, z, r, false);
  if (!can.ok) return fail(can.error || 'Blocked');
  if (ghostAt(w, world, x, z, id as string, r)) return fail('A ghost is already there');
  const g = newGhost(w, { id: id as string, world, cx: x, cz: z, rot: r });
  addGhost(w, g);
  emit(w, { type: 'ghosts' });
  return ok(g.gid);
}

/**
 * Build a ghost by hand: Factory.place rules (reach, backpack first, then the storehouse when near it, the build
 * event), then the ghost's recipe / filter / limit. A robot already flying to it just turns back.
 */
function handBuild(w: World, gid: string): Result<string> {
  const L = lstate(w);
  const g = L.ghosts[gid];
  if (!g) return fail('That ghost is already built');
  if (g.world !== w.state.player.world) return fail('That ghost is on another world');
  if (available(w, g.id) < 1) return fail(`You need a ${itemName(w, g.id)}: in your backpack, or in the storehouse while you stand near it`);
  const res = place(w, g.id, g.cx, g.cz, g.rot);
  if (!res.ok) return res;
  const b = getBuilding(w, res.value);
  if (b) applySettings(w, b, g);
  if (L.ghosts[gid]) removeGhost(w, gid);
  markRescan(w);
  emit(w, { type: 'ghosts' });
  return res;
}

export function ghostBuild(w: World, gid: unknown): Result<string> {
  if (!bpOn(w)) return fail(NEED_FLAG);
  if (typeof gid !== 'string' && typeof gid !== 'number') return fail('Bad ghost');
  return handBuild(w, String(gid));
}

export interface NearResult {
  built: number;
  near: number;
  blocked: number;
  /** id -> ghosts left for lack of that building */
  missing: Record<string, number>;
  uids: string[];
}

/** a ghost's footprint centre in studs */
export function ghostPos(w: World, g: GhostState): Vec3 {
  const d = w.db.buildings.get(g.id);
  const C = w.db.data.config.CELL;
  if (!d) return { x: (g.cx + 0.5) * C, y: 0, z: (g.cz + 0.5) * C };
  const [x, z] = centerOf(d, g.cx, g.cz, g.rot);
  return { x: x * C, y: 0, z: z * C };
}

/** Build every ghost within `radius` studs (max 40, nearest first, at most 60) that the player can pay for. */
export function ghostBuildNear(w: World, radius?: number | null): Result<NearResult> {
  if (!bpOn(w)) return fail(NEED_FLAG);
  const r = Math.min(Math.max(Number(radius ?? NEAR_RANGE) || NEAR_RANGE, 4), NEAR_RANGE);
  const C = w.db.data.config.CELL;
  const px = w.state.player.x * C;
  const pz = w.state.player.z * C;
  const world = w.state.player.world;
  const L = lstate(w);
  const near: { gid: string; d: number }[] = [];
  for (const gid of sortedIds(L.ghosts)) {
    const g = L.ghosts[gid]!;
    if (g.world !== world) continue;
    const gp = ghostPos(w, g);
    const d = Math.hypot(gp.x - px, gp.z - pz);
    if (d <= r) near.push({ gid, d });
  }
  if (near.length === 0) return fail(`No ghosts within ${r} studs`);
  near.sort((a, b) => a.d - b.d);
  let built = 0;
  let blocked = 0;
  const missing: Record<string, number> = {};
  const uids: string[] = [];
  for (const it of near) {
    if (built >= NEAR_MAX) break;
    const g = L.ghosts[it.gid];
    if (!g) continue;
    if (available(w, g.id) < 1) {
      missing[g.id] = (missing[g.id] ?? 0) + 1;
    } else {
      const res = handBuild(w, it.gid);
      if (res.ok) {
        built++;
        uids.push(res.value);
      } else {
        blocked++;
      }
    }
  }
  return ok({ built, near: near.length, blocked, missing, uids });
}

/**
 * A building placed over ghosts replaces them; one that matches a ghost (same building, anchor and turn) takes over
 * its recipe / filter / limit. Only buildings created since the last sweep are checked (every second).
 */
export function sweepCovered(w: World): void {
  const L = lstate(w);
  const nu = w.state.nextUid;
  if (L.swept < 0 || nu < L.swept) {
    L.swept = nu;
    return;
  }
  if (nu === L.swept) return;
  const from = Math.max(L.swept, nu - 5000);
  L.swept = nu;
  if (Object.keys(L.ghosts).length === 0) return;
  let changed = false;
  for (let n = from; n < nu; n++) {
    const b = getBuilding(w, `b${n}`);
    const idx = b && gcells(w).get(b.world);
    if (!b || !idx) continue;
    for (const [x, z] of cellsOf(def(w, b), b.cx, b.cz, b.rot)) {
      const gid = idx.get(`${x},${z}`);
      const g = gid !== undefined ? L.ghosts[gid] : undefined;
      if (g) {
        if (g.id === b.id && g.cx === b.cx && g.cz === b.cz && g.rot === b.rot) applySettings(w, b, g);
        removeGhost(w, gid!);
        changed = true;
      }
    }
  }
  if (changed) emit(w, { type: 'ghosts' });
}

// ------------------------------------------------------------------------------------------------ deconstruction
function rect(x1: unknown, z1: unknown, x2: unknown, z2: unknown): [number, number, number, number] | undefined {
  if ([x1, z1, x2, z2].some((v) => typeof v !== 'number' || !Number.isFinite(v))) return undefined;
  const [a, b, c, d] = [x1, z1, x2, z2] as number[];
  return [Math.min(a!, c!), Math.min(b!, d!), Math.max(a!, c!) + 1, Math.max(b!, d!) + 1];
}
function inRect(x: number, z: number, r: [number, number, number, number]): boolean {
  return x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3];
}
function centreCells(w: World, b: BuildingState): [number, number] {
  return centerOf(def(w, b), b.cx, b.cz, b.rot);
}

export function deconMark(w: World, x1: unknown, z1: unknown, x2: unknown, z2: unknown): Result<{ buildings: number; nodes: number; uids: string[]; nodeIds: number[] }> {
  if (!hasFlag(w, 'construction')) return fail(NEED_CONSTRUCTION);
  const r = rect(x1, z1, x2, z2);
  if (!r) return fail('Bad area');
  if ((r[2] - r[0]) * (r[3] - r[1]) > 40000) return fail('That area is too big');
  const world = w.state.player.world;
  const L = lstate(w);
  const uids: string[] = [];
  const nodeIds: number[] = [];
  for (const b of w.state.buildings) {
    const d = def(w, b);
    if (b.world !== world || d.protected || b.id === 'storehouse' || L.decon[b.uid]) continue;
    const [cx, cz] = centreCells(w, b);
    if (inRect(cx, cz, r)) {
      L.decon[b.uid] = true;
      uids.push(b.uid);
    }
  }
  for (const n of w.state.nodes) {
    if (n.kind === 'water' || n.left <= 0 || L.deconNodes[n.id] !== undefined) continue;
    if (inRect(n.cx + 0.5, n.cz + 0.5, r)) {
      L.deconNodes[n.id] = world;
      nodeIds.push(n.id);
    }
  }
  if (uids.length + nodeIds.length === 0) return fail('Nothing to deconstruct there');
  return ok({ buildings: uids.length, nodes: nodeIds.length, uids, nodeIds });
}

/** Unmark buildings and nodes in the rectangle (no rectangle: everything on the player's world). */
export function deconCancel(w: World, x1?: unknown, z1?: unknown, x2?: unknown, z2?: unknown): Result<number> {
  const world = w.state.player.world;
  const r = rect(x1, z1, x2, z2);
  const L = lstate(w);
  let n = 0;
  for (const uid of sortedIds(L.decon)) {
    const b = getBuilding(w, uid);
    if (b && b.world === world) {
      const [cx, cz] = centreCells(w, b);
      if (!r || inRect(cx, cz, r)) {
        delete L.decon[uid];
        n++;
      }
    }
  }
  for (const id of sortedIds(L.deconNodes)) {
    if (L.deconNodes[id] !== world) continue;
    const node = w.state.nodes.find((x) => x.id === Number(id));
    if (node && (!r || inRect(node.cx + 0.5, node.cz + 0.5, r))) {
      delete L.deconNodes[id];
      n++;
    }
  }
  return ok(n);
}

/** Unmark exact buildings / nodes (undo of a mark). */
export function deconUnmark(w: World, uids: string[], nodes: number[]): number {
  const L = lstate(w);
  let n = 0;
  for (const u of uids) if (L.decon[u]) {
    delete L.decon[u];
    n++;
  }
  for (const id of nodes) if (L.deconNodes[id] !== undefined) {
    delete L.deconNodes[id];
    n++;
  }
  return n;
}

// ------------------------------------------------------------------------------------------------ bot crates
/** every bot crate and the Roboport network whose construction area covers it (refreshed every second) */
export function refreshCrates(w: World): { list: BuildingState[]; covered: Map<string, string> } {
  const list: BuildingState[] = [];
  const covered = new Map<string, string>();
  for (const b of w.state.buildings) if (def(w, b).bot) list.push(b);
  if (w.state.logistics) {
    for (const c of list) {
      const hit = netAt(w, c.world, worldPos(w, c), 'con');
      if (hit) covered.set(c.uid, hit[0]);
    }
  }
  w.rt.crates = { list, covered };
  return w.rt.crates;
}

function crates(w: World): { list: BuildingState[]; covered: Map<string, string> } {
  return w.rt.crates ?? refreshCrates(w);
}

function crateRoom(w: World, c: BuildingState): number {
  let used = w.state.logistics?.reqInbound[c.uid] ?? 0;
  for (const n of Object.values(c.inp)) used += n;
  return Math.max(0, (def(w, c).cap ?? 400) - used);
}

/** the Bot Crate of network `net` nearest `pos` that holds `item` */
function crateWith(w: World, net: string, world: string, pos: Vec3, item: string, skip?: string): BuildingState | undefined {
  const C = crates(w);
  let best: BuildingState | undefined;
  let bd = Infinity;
  for (const c of C.list) {
    if (def(w, c).bot === 'store' && c.world === world && c.uid !== skip && C.covered.get(c.uid) === net && (c.inp[item] ?? 0) > 0) {
      const d = vdist(worldPos(w, c), pos);
      if (d < bd) {
        best = c;
        bd = d;
      }
    }
  }
  return best;
}

/** the Bot Crate of network `net` to drop `item` in: one set to that item first, then the nearest unset one with room */
function crateFor(w: World, net: string, world: string, pos: Vec3, item: string, skip?: string): BuildingState | undefined {
  const C = crates(w);
  let best: BuildingState | undefined;
  let bd = Infinity;
  for (const c of C.list) {
    if (def(w, c).bot === 'store' && c.world === world && c.uid !== skip && C.covered.get(c.uid) === net
      && (c.filter === undefined || c.filter === item) && crateRoom(w, c) > 0) {
      const d = vdist(worldPos(w, c), pos) - (c.filter === item ? 1e6 : 0);
      if (d < bd) {
        best = c;
        bd = d;
      }
    }
  }
  return best;
}

function takeFrom(c: BuildingState, item: string, n: number): number {
  const k = Math.min(n, c.inp[item] ?? 0);
  if (k <= 0) return 0;
  const left = (c.inp[item] ?? 0) - k;
  if (left > 0) c.inp[item] = left;
  else delete c.inp[item];
  return k;
}

/** where a robot's load goes: into the crate while it stands and has room, the rest to the world's store */
function sinkTo(w: World, crateUid: string | undefined, world: string): (item: string, n: number) => void {
  return (item, n) => {
    const crate = crateUid !== undefined ? getBuilding(w, crateUid) : undefined;
    if (crate) {
      const k = Math.min(n, crateRoom(w, crate));
      if (k > 0) {
        crate.inp[item] = (crate.inp[item] ?? 0) + k;
        n -= k;
      }
    }
    if (n > 0) storeAdd(w, world, item, n);
  };
}

/** `item` in the covered Bot Crates of `world` (ghosts are "missing materials" only when neither these nor the store have it) */
export function crateStock(w: World, world: string, item: string): number {
  const C = crates(w);
  let n = 0;
  for (const c of C.list) if (c.world === world && def(w, c).bot === 'store' && C.covered.has(c.uid)) n += c.inp[item] ?? 0;
  return n;
}

export interface CrateInfo {
  covered: boolean;
  inbound: number;
  default: number;
  on: boolean;
  net?: string;
  lbots: number;
}

/** for the crate's panel (Factory.info): its network, items on the way, the default request amount */
export function crateInfo(w: World, uid: string): CrateInfo {
  const net = crates(w).covered.get(uid);
  const out: CrateInfo = {
    covered: net !== undefined, inbound: w.state.logistics?.reqInbound[uid] ?? 0, default: REQUEST_DEFAULT,
    on: hasFlag(w, 'construction'), lbots: net !== undefined ? ready(w, net, 'logistic') : 0,
  };
  if (net !== undefined) out.net = net;
  return out;
}

/** ghosts whose building is neither in the store nor in a covered Bot Crate (the "missing materials" badge) */
export function ghostMissing(w: World, g: GhostState): boolean {
  return storeCount(w, g.world, g.id) < 1 && crateStock(w, g.world, g.id) < 1;
}

// ------------------------------------------------------------------------------------------------ robots' work
/** place ghost `gid` (its building item already in hand); false when the ghost is gone or the spot is blocked */
function placeGhostByBot(w: World, gid: string): boolean {
  const L = lstate(w);
  const cur = L.ghosts[gid];
  if (!cur) return false;
  const opts: { recipe?: string; filter?: string; limit?: Limit } = {};
  if (cur.recipe) opts.recipe = cur.recipe;
  if (cur.filter) opts.filter = cur.filter;
  if (cur.limit) opts.limit = { ...cur.limit };
  const res = placeAuto(w, cur.world, cur.id, cur.cx, cur.cz, cur.rot, opts);
  if (!res.ok) {
    cur.err = res.error;
    cur.failUntil = now(w) + GHOST_RETRY; // blocked: try again later
    return false;
  }
  removeGhost(w, gid);
  markRescan(w);
  emit(w, { type: 'botbuild', id: cur.id, uid: res.value });
  emit(w, { type: 'ghosts' });
  storyEvent(w, 'botbuild', cur.id, 1);
  return true;
}

function nodeById(w: World, id: number): NodeState | undefined {
  const here = w.state.nodes.find((n) => n.id === id);
  if (here || !w.state.areas) return here;
  // a node on another area's map (bots keep working where the player is not)
  for (const k of Object.keys(w.state.areas).sort()) {
    const n = w.state.areas[k]!.nodes.find((x) => x.id === id);
    if (n) return n;
  }
  return undefined;
}

/** World.harvestNode: the whole node at once (it grows back like a gathered-out node) */
function harvestNode(w: World, n: NodeState): [string | undefined, number] {
  if (n.left <= 0 || n.kind === 'water') return [undefined, 0];
  const left = n.left;
  n.left = 0;
  const respawn = w.db.difficulty[w.state.difficulty]?.respawn ?? w.db.data.config.NODE_RESPAWN;
  n.regrowAt = w.state.tick + Math.round(respawn * w.db.hz);
  if (!w.state.disc[n.item]) discover(w, n.item);
  return [n.item, left];
}

/** A robot reached a leg: do its work (Logistics' leg closures, kept as data). false = skip the remaining legs. */
export function runAct(w: World, j: JobState, act: LegAct): boolean | undefined {
  const L = lstate(w);
  switch (act.a) {
    case 'ghost_crate':
      if (!placeGhostByBot(w, act.gid)) sinkTo(w, act.crate, j.world)(act.id, 1);
      return undefined;
    case 'ghost_store':
      if (storeCount(w, j.world, act.id) < 1) return undefined;
      if (placeGhostByBot(w, act.gid)) storeTake(w, j.world, act.id, 1);
      return undefined;
    case 'decon': {
      const cur = getBuilding(w, act.uid);
      if (!cur || !L.decon[act.uid]) return false;
      const id = cur.id;
      delete L.decon[act.uid];
      if (remove(w, act.uid, sinkTo(w, act.crate, cur.world)).ok) {
        markRescan(w);
        emit(w, { type: 'deconstruct', id });
        storyEvent(w, 'deconstruct', id, 1);
      }
      return true;
    }
    case 'decon_node': {
      const n = nodeById(w, act.node);
      if (L.deconNodes[act.node] === undefined || !n) return false;
      delete L.deconNodes[act.node];
      if (n.kind === WRECK_KIND) {
        // the Custodian's relay wreckage: salvage (Services/Projects WRECK_LOOT, in order), never grows back
        if (n.left <= 0) return true;
        n.left = 0;
        const T = (w.state.travel ??= { sailed: {}, flown: {} });
        const loot = WRECK_LOOT[(T.wrecks ?? 0) % WRECK_LOOT.length]!;
        T.wrecks = (T.wrecks ?? 0) + 1;
        for (const [it, k] of Object.entries(loot)) {
          sinkTo(w, act.crate, j.world)(it, k);
          stat(w, 'prod', it, k);
        }
        emit(w, { type: 'deconstruct', id: WRECK_KIND });
        storyEvent(w, 'deconstruct', WRECK_KIND, 1);
        return true;
      }
      const [got, k] = harvestNode(w, n);
      if (got && k > 0) {
        sinkTo(w, act.crate, j.world)(got, k);
        stat(w, 'prod', got, k);
        emit(w, { type: 'deconstruct', id: got });
        storyEvent(w, 'deconstruct', got, 1);
      }
      return true;
    }
    case 'fill':
      sinkTo(w, act.uid, j.world)(act.item, act.n);
      return undefined;
  }
  return undefined;
}

/** per second: how many launches each network may still try (robots ready, failures) */
interface Gate {
  can(net: string | undefined, kind: BotKind): boolean;
  result(net: string, kind: BotKind, ok: boolean): void;
}
function sendGate(w: World): Gate {
  const rdy = new Map<string, number>();
  const tries = new Map<string, number>();
  return {
    can(net, kind) {
      if (net === undefined) return false;
      const key = `${kind}|${net}`;
      if (!rdy.has(key)) rdy.set(key, ready(w, net, kind));
      return rdy.get(key)! > 0 && (tries.get(key) ?? 0) < MAX_TRIES;
    },
    result(net, kind, good) {
      const key = `${kind}|${net}`;
      if (good) rdy.set(key, (rdy.get(key) ?? 1) - 1);
      else tries.set(key, (tries.get(key) ?? 0) + 1);
    },
  };
}

function dispatchConstruction(w: World, gate: Gate): void {
  if (!hasFlag(w, 'construction')) return;
  const L = lstate(w);
  const t = now(w);
  // ghosts: a robot brings the building item from a Bot Crate of its network, else from the storehouse (claimed per
  // robot so two robots don't chase one item)
  for (const gid of sortedIds(L.ghosts)) {
    const g = L.ghosts[gid];
    if (!g) continue;
    const ck = `${g.world}|${g.id}`;
    const have = storeCount(w, g.world, g.id) - (L.claimed[ck] ?? 0);
    if (L.busy[`g${gid}`] || t < (g.failUntil ?? 0)) continue;
    const pos = ghostPos(w, g);
    const hit = netAt(w, g.world, pos, 'con');
    const net = hit?.[0];
    if (net === undefined || !gate.can(net, 'construction')) continue;
    const crate = crateWith(w, net, g.world, pos, g.id);
    if (crate) {
      // roboport -> the Bot Crate (the item is taken now) -> the ghost; it goes back if the spot is blocked
      L.busy[`g${gid}`] = true;
      const legs: Leg[] = [
        { pos: worldPos(w, crate) },
        { pos, carry: true, work: true, act: { a: 'ghost_crate', gid, id: g.id, crate: crate.uid } },
      ];
      const sent = send(w, 'construction', net, legs, { item: g.id, done: { busy: `g${gid}` } });
      gate.result(net, 'construction', sent);
      if (sent) takeFrom(crate, g.id, 1);
      else delete L.busy[`g${gid}`];
    } else if (have >= 1) {
      L.busy[`g${gid}`] = true;
      L.claimed[ck] = (L.claimed[ck] ?? 0) + 1;
      const legs: Leg[] = [{ pos, carry: true, work: true, act: { a: 'ghost_store', gid, id: g.id } }];
      const sent = send(w, 'construction', net, legs, { item: g.id, done: { busy: `g${gid}`, claim: ck } });
      gate.result(net, 'construction', sent);
      if (!sent) {
        delete L.busy[`g${gid}`];
        const left = (L.claimed[ck] ?? 0) - 1;
        if (left > 0) L.claimed[ck] = left;
        else delete L.claimed[ck];
      }
    }
  }
  // buildings marked for deconstruction: the building and its contents go to a Bot Crate of the network (not
  // itself), else the storehouse
  for (const uid of sortedIds(L.decon)) {
    const b = getBuilding(w, uid);
    if (!b) {
      delete L.decon[uid];
      continue;
    }
    if (L.busy[`b${uid}`]) continue;
    const pos = worldPos(w, b);
    const net = netAt(w, b.world, pos, 'con')?.[0];
    if (net === undefined || !gate.can(net, 'construction')) continue;
    const crate = crateFor(w, net, b.world, pos, b.id, uid);
    const act: LegAct = { a: 'decon', uid };
    if (crate) act.crate = crate.uid;
    const legs: Leg[] = [{ pos, work: true, act }];
    if (crate) legs.push({ pos: worldPos(w, crate), carry: true });
    L.busy[`b${uid}`] = true;
    const sent = send(w, 'construction', net, legs, { item: b.id, homeCarry: crate === undefined, done: { busy: `b${uid}` } });
    gate.result(net, 'construction', sent);
    if (!sent) delete L.busy[`b${uid}`];
  }
  // trees, rocks and other nodes marked for deconstruction: the robot harvests the whole node into a Bot Crate of
  // its network, else the storehouse
  const C = w.db.data.config.CELL;
  for (const id of sortedIds(L.deconNodes)) {
    const world = L.deconNodes[id]!;
    const n = nodeById(w, Number(id));
    if (!n || n.left <= 0) {
      delete L.deconNodes[id];
      continue;
    }
    if (L.busy[`n${id}`]) continue;
    const pos: Vec3 = { x: (n.cx + 0.5) * C, y: 0, z: (n.cz + 0.5) * C };
    const net = netAt(w, world, pos, 'con')?.[0];
    if (net === undefined || !gate.can(net, 'construction')) continue;
    const crate = crateFor(w, net, world, pos, n.item);
    const act: LegAct = { a: 'decon_node', node: n.id };
    if (crate) act.crate = crate.uid;
    const legs: Leg[] = [{ pos, work: true, act }];
    if (crate) legs.push({ pos: worldPos(w, crate), carry: true });
    L.busy[`n${id}`] = true;
    const sent = send(w, 'construction', net, legs, { item: n.item, homeCarry: crate === undefined, done: { busy: `n${id}` } });
    gate.result(net, 'construction', sent);
    if (!sent) delete L.busy[`n${id}`];
  }
}

/** Request Crates: logistic robots keep each one's item stocked from Bot Crates of its network, then the storehouse */
function dispatchRequests(w: World, gate: Gate): void {
  if (!hasFlag(w, 'construction')) return;
  const L = lstate(w);
  const C = crates(w);
  for (const rc of C.list) {
    const item = rc.filter;
    const net = C.covered.get(rc.uid);
    if (def(w, rc).bot !== 'request' || !item || net === undefined || isHeavy(w, item) || !gate.can(net, 'logistic')) continue;
    const target = rc.limit?.n ?? REQUEST_DEFAULT;
    const want = Math.min(target - (rc.inp[item] ?? 0) - (L.reqInbound[rc.uid] ?? 0), crateRoom(w, rc), REQUEST_LOAD);
    if (want <= 0) continue;
    const pos = worldPos(w, rc);
    const src = crateWith(w, net, rc.world, pos, item, rc.uid);
    const got = src ? Math.min(want, src.inp[item] ?? 0)
      : Math.min(want, Math.max(0, storeCount(w, rc.world, item) - (L.claimed[`${rc.world}|${item}`] ?? 0)));
    if (got <= 0) continue;
    const legs: Leg[] = [];
    if (src) legs.push({ pos: worldPos(w, src) });
    legs.push({ pos, carry: true, act: { a: 'fill', uid: rc.uid, item, n: got } });
    L.reqInbound[rc.uid] = (L.reqInbound[rc.uid] ?? 0) + got;
    const sent = send(w, 'logistic', net, legs, { item, done: { req: { uid: rc.uid, n: got } } });
    gate.result(net, 'logistic', sent);
    if (!sent) {
      const left = (L.reqInbound[rc.uid] ?? 0) - got;
      if (left > 0) L.reqInbound[rc.uid] = left;
      else delete L.reqInbound[rc.uid];
    } else if (src) {
      takeFrom(src, item, got);
    } else {
      storeTake(w, rc.world, item, got);
    }
  }
}

/** every second, after the Roboports refresh: robots' jobs */
export function dispatchBots(w: World): void {
  refreshCrates(w);
  const gate = sendGate(w);
  dispatchConstruction(w, gate);
  dispatchRequests(w, gate);
}

/** the world's ghosts, for the renderer and the UI */
export function ghostList(w: World, world?: string): GhostState[] {
  const G = w.state.logistics?.ghosts ?? {};
  const out: GhostState[] = [];
  for (const gid of sortedIds(G)) {
    const g = G[gid]!;
    if (world === undefined || g.world === world) out.push(g);
  }
  return out;
}

