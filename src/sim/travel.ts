// The Travel picker (Services/Travel): where the player can go from where they stand, and the quick trips.
//
// Earth regions: Japan (the home area) always; a region whose travel needs flags + a vehicle (the Lodestar for the sea
// regions, the Airplane for South America) when they are met, or when a chapter in that region has started. A sea
// region's first trip must be sailed (Sea.mustSail): the picker says so and points at the harbour. After that, fast
// sail ("sail:<region>") is a quick trip. The Moon: the first trip is a rocket flight from a Launch Pad (voyage.ts);
// after that, a Transfer Rocket (backpack or store) flies there from any Launch Pad; home to Earth is always open.
// Quick trips take the source's fade seconds (regions 3 s; worlds 3 + 2 x travel/300 s) as a pause in the UI: the sim
// moves the player at once (deviation: no in-between state to save).
//
// Deliveries (Story: deliver ... to = <landmark>): carrying the item into the landmark's circle in its area counts
// (kept items stay in the backpack, the others are handed over), as the source's prompt and its 1 s loop do.
import { regions as regionsData } from '../data/index';
import { areaInfo, areaLandmarks, areaOfRegion, enterArea, MOON, regionOfArea } from './areas';
import { bagCount, bagTake, storeCount } from './inventory';
import { hasFlag } from './mods';
import { travelState } from './sea';
import { activeChapters, storyCheck, storyEvent } from './story';
import type { Result } from './types';
import { emit, homeWorld, notify, planetOf, type World } from './world';

export interface TravelOption {
  /** area id to go to; `sail:<region>` = fast sail */
  id: string;
  to: string;
  name: string;
  by: 'sail' | 'air' | 'home' | 'launch' | 'rocket';
  ok: boolean;
  reason?: string;
  /** the fade, seconds (Travel worldSeconds / the region hop) */
  secs: number;
  text: string;
  here: boolean;
}

function earthHas(w: World, item: string): boolean {
  return bagCount(w, item) > 0 || storeCount(w, homeWorld(w), item) > 0;
}

function chapterIn(w: World, region: string): boolean {
  for (const { ch } of activeChapters(w)) if (ch.region === region) return true;
  return false;
}

/** Travel.evaluate for every destination, from the player's area. */
export function travelOptions(w: World): TravelOption[] {
  const out: TravelOption[] = [];
  const here = w.state.player.world;
  const onEarth = planetOf(w, here) === homeWorld(w);
  const T = travelState(w);
  for (const r of onEarth ? regionsData.list : []) {
    const area = areaOfRegion(w, r.id);
    const opt: TravelOption = { id: area, to: area, name: r.name, by: r.id === 'japan' ? 'home' : r.travel.by === 'plane' ? 'air' : 'sail',
      ok: false, secs: 3, text: r.travel.text, here: area === here };
    if (area === here) {
      opt.reason = 'You are here';
    } else if (r.travel.always || r.id === 'japan') {
      // home: always (Japan's harbour; from abroad the quick trip home is open)
      opt.ok = true;
    } else if (r.travel.by === 'ship') {
      if (!T.sailed[r.id]) opt.reason = `Sail there first: launch the Lodestar at a harbour and steer for ${r.name} (then fast sail opens)`;
      else if (!earthHas(w, 'lodestar')) opt.reason = 'The Lodestar is needed (storehouse or a backpack)';
      else opt.ok = true;
    } else {
      const needs = r.travel.needs;
      const flagsOk = (needs?.flags ?? []).every((f) => hasFlag(w, f));
      const itemsOk = (needs?.items ?? []).every((i) => earthHas(w, i));
      if ((flagsOk && itemsOk) || chapterIn(w, r.id)) opt.ok = true;
      else if (!flagsOk) opt.reason = r.travel.by === 'plane' ? 'Research Aviation first' : 'Not yet';
      else opt.reason = `Needs the ${w.db.items.get(needs?.items?.[0] ?? '')?.name ?? 'vehicle'} (storehouse or a backpack)`;
    }
    out.push(opt);
    // fast sail to a sea region that flies by default (South America): sail:<region>, once sailed
    if (r.travel.sea && r.travel.by !== 'ship' && onEarth && area !== here) {
      const s: TravelOption = { id: `sail:${r.id}`, to: area, name: `${r.name} (by sea)`, by: 'sail', ok: false, secs: 3, text: 'Fast sail on the Lodestar.', here: false };
      if (!T.sailed[r.id]) s.reason = `Sail there first: launch the Lodestar at a harbour and steer for ${r.name} (then fast sail opens)`;
      else if (!earthHas(w, 'lodestar')) s.reason = 'The Lodestar is needed (storehouse or a backpack)';
      else s.ok = true;
      out.push(s);
    }
  }
  // worlds
  const moon: TravelOption = { id: MOON, to: MOON, name: 'The Moon', by: 'rocket', ok: false, secs: worldSeconds(1), text: 'A Transfer Rocket from a Launch Pad.', here: here === MOON };
  if (here === MOON) moon.reason = 'You are here';
  else if (!T.flown[MOON]) moon.reason = 'First trip by voyage: build the Firstlight at a Launch Pad (from the Moon Rocket) and fly the course';
  else if (!w.state.buildings.some((b) => b.world === here && b.id === 'launch_pad')) moon.reason = 'Go to a Launch Pad';
  else if (!earthHas(w, 'transfer_rocket')) moon.reason = 'Needs a Transfer Rocket (backpack or storehouse)';
  else moon.ok = true;
  out.push(moon);
  if (!onEarth) {
    out.push({ id: homeWorld(w), to: homeWorld(w), name: 'Earth (home)', by: 'rocket', ok: true, secs: worldSeconds(1), text: 'Home: always open.', here: false });
  }
  return out;
}

/** Travel.worldSeconds: the fade of a trip between worlds (t = the Planets travel time, s). */
export function worldSeconds(t: number): number {
  return Math.round((3 + 2 * Math.min(Math.max(t / 300, 0), 1)) * 10) / 10;
}

/** A quick trip from the picker. */
export function travel(w: World, id: string): Result<{ to: string; secs: number }> {
  if (w.state.sea) return { ok: false, error: 'At sea: make landfall first' };
  if (w.state.voyage) return { ok: false, error: 'In flight' };
  const opt = travelOptions(w).find((o) => o.id === id);
  if (!opt) return { ok: false, error: 'Unknown destination' };
  if (!opt.ok) return { ok: false, error: opt.reason ?? 'Not yet' };
  const by = opt.by;
  enterArea(w, opt.to, by === 'sail' ? 'sea' : 'land');
  if (by === 'sail') travelState(w).shipAt = opt.to;
  emit(w, { type: 'travel', to: opt.to, by: by === 'home' ? 'sail' : by });
  const info = areaInfo(w, opt.to);
  notify(w, `Arrived: ${info?.name ?? opt.name}.`, 'good');
  if (planetOf(w, opt.to) === homeWorld(w)) storyEvent(w, 'travel', regionOfArea(w, opt.to), 1, by === 'sail' ? 'fast' : by);
  else storyEvent(w, 'land', opt.to, 1);
  return { ok: true, value: { to: opt.to, secs: opt.secs } };
}

/** Once a second: deliveries into landmark circles of the player's area (Story deliver, keep or give). */
export function stepTravel(w: World): void {
  if (w.state.tick % w.db.hz !== 0 || w.state.sea || w.state.voyage) return;
  const area = w.state.player.world;
  const lms = areaLandmarks(w, area);
  if (lms.length === 0) return;
  let changed = false;
  for (const { track, ch } of activeChapters(w)) {
    const tr = w.state.story.tracks[track]!;
    ch.objectives.forEach((o, i) => {
      if (o.kind !== 'deliver' || !o.to || !o.id || (tr.prog[i] ?? 0) >= (o.n ?? 1)) return;
      const lm = lms.find((l) => l.id === o.to);
      if (!lm) return;
      const p = w.state.player;
      if (Math.hypot(p.x - lm.cx, p.z - lm.cz) > lm.r + 1) return;
      if (bagCount(w, o.id) < 1) return;
      if (!o.keep) bagTake(w, o.id, 1);
      tr.prog[i] = (tr.prog[i] ?? 0) + 1;
      notify(w, `${w.db.items.get(o.id)?.name ?? o.id} is at the ${lm.name}`, 'good');
      changed = true;
    });
  }
  if (changed) storyCheck(w);
}

/** The landmark ids that live on area maps (deliver / reach objectives there are tracked). */
export function areaLandmarkIds(w: World): Set<string> {
  const ids = new Set<string>();
  for (const r of regionsData.list) if (r.id !== 'japan') for (const l of r.landmarks) ids.add(l.id);
  for (const l of regionsData.MOON.landmarks) ids.add(l.id);
  void w;
  return ids;
}

/** Back home after blacking out abroad etc.: the home area's camp. */
export function sendHome(w: World): void {
  if (w.state.player.world !== homeWorld(w)) enterArea(w, homeWorld(w));
}
