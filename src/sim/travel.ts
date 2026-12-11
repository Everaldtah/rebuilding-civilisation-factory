// The Travel picker (Services/Travel): where the player can go from where they stand, and the quick trips.
//
// Earth regions: Japan (the home area) always; a region whose travel needs flags + a vehicle (the Lodestar for the sea
// regions, the Airplane for South America) when they are met, or when a chapter in that region has started. A sea
// region's first trip must be sailed (Sea.mustSail): the picker says so and points at the harbour. After that, fast
// sail ("sail:<region>") is a quick trip. Worlds (the Moon, the planets, the Sun's yard): the first trip is a rocket
// flight from a Launch Pad (voyage.ts; a planet also needs its propulsion researched, the yard the Warpship flown
// home); after that, one Transfer Rocket (backpack first, else the store of the world you leave) flies there from a
// Launch Pad; home to Earth is always open (and uses a Transfer Rocket when there is one, as the source does).
// Quick trips take the source's fade seconds (regions 3 s; worlds 3 + 2 x travel/300 s) as a pause in the UI: the sim
// moves the player at once (deviation: no in-between state to save).
//
// Deliveries (Story: deliver ... to = <landmark>): carrying the item into the landmark's circle in its area counts
// (kept items stay in the backpack, the others are handed over), as the source's prompt and its 1 s loop do.
import { regions as regionsData } from '../data/index';
import { areaInfo, areaLandmarks, areaOfRegion, enterArea, MOON, regionOfArea, visitedAreas } from './areas';
import { bagCount, bagTake, storeCount, storeTake } from './inventory';
import { hasFlag } from './mods';
import { isPlanet, PLANET_IDS, PLANETS, propulsionOf, reachable, storeWorldOf, travelTime, worldName } from './planets';
import { firstTripReason } from './voyage';
import { travelState } from './sea';
import { activeChapters, storyCheck, storyEvent } from './story';
import type { Result } from './types';
import { emit, homeWorld, notify, planetOf, type World } from './world';

export interface TravelOption {
  /** area id to go to; `sail:<region>` = fast sail */
  id: string;
  to: string;
  name: string;
  by: 'sail' | 'air' | 'home' | 'launch' | 'rocket' | 'balloon';
  ok: boolean;
  reason?: string;
  /** the fade, seconds (Travel worldSeconds / the region hop) */
  secs: number;
  /** what the trip uses up (a world trip: one Transfer Rocket, backpack first, then the store) */
  cost?: Record<string, number>;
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
  // balloon hops round the home area (Travel hop:<landmark>, Regions.HOPS), with Hot Air Balloons researched
  if (here === homeWorld(w) && hasFlag(w, 'balloon')) {
    for (const lm of regionsData.HOPS) {
      const o: TravelOption = { id: `hop:${lm}`, to: here, name: `Balloon: ${HOP_NAMES[lm] ?? lm}`, by: 'balloon', ok: false, secs: 3,
        text: 'A hot air balloon ride across the home island.', here: false };
      if (!earthHas(w, BALLOON)) o.reason = `Needs a ${w.db.items.get(BALLOON)?.name ?? 'Hot Air Balloon'}`;
      else o.ok = true;
      out.push(o);
    }
  }
  // worlds (Travel.options: the Moon from arc 9 / once visited; the planets with the Stellar Map / arc 10 / once visited)
  const hereP = planetOf(w, here);
  const visited = (pred: (id: string) => boolean) => Object.keys(T.flown).some((id) => T.flown[id] && pred(id)) || visitedAreas(w).some(pred);
  const worldsVisible = w.state.arc >= 9 || visited((id) => id !== homeWorld(w) && planetOf(w, id) !== homeWorld(w));
  const planetsVisible = hasFlag(w, 'stellar_map') || w.state.arc >= 10 || visited((id) => isPlanet(id));
  const dests = [MOON, ...(planetsVisible ? PLANET_IDS : [])];
  if (worldsVisible || here === MOON) {
    for (const dest of dests) {
      const opt = worldOption(w, here, hereP, dest);
      if (opt) out.push(opt);
    }
  }
  if (!onEarth) {
    const t = worldSeconds(travelTime(hereP, homeWorld(w)));
    const src = takeSource(w, ROCKET, here);
    out.push({ id: homeWorld(w), to: homeWorld(w), name: 'Earth (home)', by: 'rocket', ok: true, secs: t, here: false,
      text: src ? 'Home: a Transfer Rocket flies you there.' : 'Home: always open.', ...(src ? { cost: { [ROCKET]: 1 } } : {}) });
  }
  return out;
}

const ROCKET = 'transfer_rocket';
const BALLOON = 'hot_air_balloon';

/** WorldGen's labels for the hop landmarks. */
const HOP_NAMES: Record<string, string> = {
  ginkgo_camp: "Teo's Camp", halcyon_village: 'Halcyon', oil_seep: 'Black Pool', malachite_hills: 'Green Hills', beach: 'Beach',
  hot_spring: 'Hot Spring', lake: 'Lake',
};

/**
 * Where a balloon hop lands on the home map (port: the home map is this edition's cape, not the source's island, so a
 * hop goes to the matching place on it): the camp, the village site, the nearest oil / malachite / sulfur deposit
 * (Black Pool, Green Hills, Hot Spring), the coast (Beach) or the lake shore farthest from the sea (Lake).
 */
export function hopCell(w: World, lm: string): [number, number] {
  const M = w.state.map;
  const st = w.state.buildings.find((b) => b.world === homeWorld(w) && b.id === 'storehouse');
  const [hx, hz] = st ? [st.cx + 1.5, st.cz + 1.5] : [M.width / 2, M.height / 2];
  const tags = (x: number, z: number) => w.rt.tileTags[M.tiles[z * M.width + x] ?? 0] ?? [];
  const land = (x: number, z: number) => x >= 1 && z >= 1 && x < M.width - 1 && z < M.height - 1 && tags(x, z)[0] !== 'water' && !w.rt.grid.has(z * M.width + x);
  const nearWater = (x: number, z: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => tags(x + dx!, z + dz!)[0] === 'water');
  let pick: (x: number, z: number) => boolean;
  let from: [number, number] = [hx, hz];
  if (lm === 'ginkgo_camp') pick = () => true;
  else if (lm === 'halcyon_village') {
    from = w.state.combat?.sites['halcyon_village'] ?? [hx + Math.cos(2.4) * 26, hz + Math.sin(2.4) * 26];
    pick = () => true;
  } else if (lm === 'oil_seep') pick = (x, z) => tags(x, z).includes('deposit:crude_oil');
  else if (lm === 'malachite_hills') pick = (x, z) => tags(x, z).includes('deposit:malachite');
  else if (lm === 'hot_spring') pick = (x, z) => tags(x, z).includes('deposit:sulfur');
  else if (lm === 'beach') {
    from = [M.width - 1, hz];
    pick = nearWater;
  } else {
    from = [0, hz];
    pick = nearWater;
  }
  let best: [number, number] | undefined;
  let bd = Infinity;
  for (let z = 1; z < M.height - 1; z++) {
    for (let x = 1; x < M.width - 1; x++) {
      if (!land(x, z) || !pick(x, z)) continue;
      const d = Math.hypot(x + 0.5 - from[0], z + 0.5 - from[1]);
      if (d < bd) {
        bd = d;
        best = [x + 0.5, z + 0.5];
      }
    }
  }
  return best ?? [hx, hz + 3];
}

/** Travel takeSource: the backpack first, then the store this area draws on. */
function takeSource(w: World, item: string, area: string): 'bag' | 'store' | undefined {
  if (bagCount(w, item) > 0) return 'bag';
  if (storeCount(w, area, item) > 0) return 'store';
  return undefined;
}

/** Travel.evaluate for a world (the Moon, a planet, the Sun's yard). */
function worldOption(w: World, here: string, hereP: string, dest: string): TravelOption | undefined {
  const T = travelState(w);
  const name = dest === MOON ? 'The Moon' : worldName(w, dest);
  const opt: TravelOption = {
    id: dest, to: dest, name, by: 'rocket', ok: false, secs: worldSeconds(travelTime(hereP, dest)),
    text: 'A Transfer Rocket from a Launch Pad.', here: here === dest,
  };
  if (here === dest) {
    opt.reason = 'You are here';
    return opt;
  }
  if (dest === MOON) {
    if (!T.flown[MOON]) {
      opt.reason = 'First trip by voyage: build the Firstlight at a Launch Pad (from the Moon Rocket) and fly the course';
      return opt;
    }
  } else if (!reachable(w, dest)) {
    const pr = propulsionOf(dest);
    opt.reason = pr ? `Research ${w.db.techs.get(pr.tech)?.name ?? pr.tech} (${pr.name})` : 'Out of reach';
    return opt;
  } else {
    const why = firstTripReason(w, dest);
    if (why) {
      opt.reason = why;
      return opt;
    }
  }
  if (!w.state.buildings.some((b) => b.world === here && b.id === 'launch_pad')) {
    opt.reason = planetOf(w, here) === homeWorld(w) ? 'Go to a Launch Pad' : `Build a Launch Pad on ${worldName(w, hereP)}`;
    return opt;
  }
  if (!takeSource(w, ROCKET, here)) {
    opt.reason = `Needs a Transfer Rocket in ${worldName(w, storeWorldOf(hereP))}'s storehouse or your backpack`;
    return opt;
  }
  opt.ok = true;
  opt.cost = { [ROCKET]: 1 };
  return opt;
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
  if (id.startsWith('hop:')) {
    const [x, z] = hopCell(w, id.slice(4));
    w.state.player.x = x;
    w.state.player.z = z;
    emit(w, { type: 'travel', to: opt.to, by: 'balloon' });
    notify(w, `${opt.name.replace('Balloon: ', '')}: the balloon sets you down.`, 'good');
    return { ok: true, value: { to: opt.to, secs: opt.secs } };
  }
  for (const [item, n] of Object.entries(opt.cost ?? {})) {
    // Travel pay: the backpack first, else the store of the world you leave
    const src = takeSource(w, item, w.state.player.world);
    if (src === 'bag') bagTake(w, item, n);
    else if (src === 'store') storeTake(w, w.state.player.world, item, n);
  }
  enterArea(w, opt.to, by === 'sail' ? 'sea' : 'land');
  if (by === 'sail') travelState(w).shipAt = opt.to;
  emit(w, { type: 'travel', to: opt.to, by: by === 'home' ? 'sail' : by });
  const info = areaInfo(w, opt.to);
  notify(w, `Arrived: ${info?.name ?? opt.name}.`, 'good');
  if (planetOf(w, opt.to) === homeWorld(w)) storyEvent(w, 'travel', regionOfArea(w, opt.to), 1, by === 'sail' ? 'fast' : by);
  else storyEvent(w, 'land', opt.to, 1);
  return { ok: true, value: { to: opt.to, secs: opt.secs } };
}

/** Once a second: deliveries into landmark circles of the player's area (Story deliver, keep or give) and reach. */
export function stepTravel(w: World): void {
  if (w.state.tick % w.db.hz !== 0 || w.state.sea || w.state.voyage) return;
  const area = w.state.player.world;
  const lms = areaLandmarks(w, area);
  if (lms.length === 0) return;
  let changed = false;
  for (const { track, ch } of activeChapters(w)) {
    const tr = w.state.story.tracks[track]!;
    ch.objectives.forEach((o, i) => {
      if (o.kind === 'reach' && o.id && (tr.prog[i] ?? 0) < (o.n ?? 1)) {
        // Story reach: within the landmark's circle on its area
        const lm = lms.find((l) => l.id === o.id);
        const p = w.state.player;
        if (lm && Math.hypot(p.x - lm.cx, p.z - lm.cz) <= lm.r + 1) {
          tr.prog[i] = o.n ?? 1;
          notify(w, `Reached the ${lm.name}`, 'good');
          changed = true;
        }
        return;
      }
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
  for (const p of PLANETS) for (const l of p.landmarks) ids.add(l.id);
  void w;
  return ids;
}

/** Back home after blacking out abroad etc.: the home area's camp. */
export function sendHome(w: World): void {
  if (w.state.player.world !== homeWorld(w)) enterArea(w, homeWorld(w));
}
