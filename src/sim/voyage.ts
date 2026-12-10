// Rocket flights (Services/Voyage + Defs/Space/Voyages): a ship flies a course of gates from a Launch Pad to another
// world. Part 1 flies the story's first leg, Earth -> Moon in the Firstlight (tier 0, built from the Moon Rocket, which
// is not used up); the other legs are typed here for part 2 (LEGS, ROCKETS) and refused with a reason.
//
// The course (Voyages.lane): length 9000 + 1500 (tier - 1) studs, 6 + tier gates at even distances, each offset from
// the last by up to +-220 right / +-140 up (clamped +-420 / +-260), the last dead ahead; 2 + tier asteroid clusters of
// 16 + 2 tier rocks (r 4-11) between gates, never in a gate's opening. Pass the gates in order (within GATE_R + 4);
// a rock costs 8 + 1.5 r hull; hull 0 turns the ship back to the pad. The last gate: landing.
//
// Port: lane coordinates (x right, y up, d along the course) instead of the source's world frame; the helm is a sim
// command (steer -1..1 on both axes) and yaw / pitch turn at the ship's turn rate toward it; the source's Random(7919 x
// leg + 17) can't be reproduced, so the course comes from the sim's own seeded generator (same shape, other numbers).
// Crew roles (Navigator, Engineer, Gunner) need other players: one player flies as the Helm.
import { voyages as voyagesData } from '../data/index';
import { enterArea, MOON } from './areas';
import { bagCount, storeCount } from './inventory';
import { hasFlag } from './mods';
import { rand, seedRng } from './rng';
import { storyEvent } from './story';
import type { Result, VoyageState } from './types';
import { emit, homeWorld, notify, planetOf, type World } from './world';

export interface RocketSpec {
  id: string;
  name: string;
  tier: number;
  speed: number;
  turn: number;
  hull: number;
  /** hex colour (Voyage looks) */
  shell: string;
  /** hex colour (Voyage looks) */
  glow: string;
  /** hex colour (Voyage looks) */
  trim: string;
}

export interface LegSpec {
  index: number;
  from: string;
  to: string;
  tier: number;
  needs?: Record<string, number>;
  cost?: Record<string, number>;
  tech?: string;
  story?: boolean;
}

export interface Lane {
  length: number;
  gates: { x: number; y: number; d: number; r: number }[];
  rocks: { x: number; y: number; d: number; r: number }[];
}

const V = voyagesData as unknown as {
  GATE_R: number; SHIP_R: number; MOONSHIP: RocketSpec; ROCKETS: RocketSpec[]; LEGS: LegSpec[];
};

export function rocketOf(tier: number): RocketSpec {
  if (tier === 0) return V.MOONSHIP;
  return V.ROCKETS.find((r) => r.tier === tier) ?? V.ROCKETS[0]!;
}

export function legOf(from: string, to: string): LegSpec | undefined {
  return V.LEGS.find((l) => l.from === from && l.to === to);
}

const laneCache = new Map<number, Lane>();

/** Voyages.lane, with the sim's generator (seeded by the leg's index like the source's 7919 x index + 17). */
export function laneOf(leg: LegSpec): Lane {
  const hit = laneCache.get(leg.index);
  if (hit) return hit;
  const st = { rng: seedRng(7919 * leg.index + 17) };
  const num = (a: number, b: number) => a + (b - a) * rand(st);
  const tier = leg.tier;
  const length = 9000 + 1500 * (tier - 1);
  const nGates = 6 + tier;
  const gates: Lane['gates'] = [];
  let px = 0;
  let py = 0;
  for (let i = 1; i <= nGates; i++) {
    const d = (length * i) / nGates;
    if (i < nGates) {
      px = Math.min(Math.max(px + num(-220, 220), -420), 420);
      py = Math.min(Math.max(py + num(-140, 140), -260), 260);
    } else {
      px = 0;
      py = 0;
    }
    gates.push({ x: Math.round(px), y: Math.round(py), d: Math.round(d), r: V.GATE_R });
  }
  const rocks: Lane['rocks'] = [];
  const clusters = 2 + tier;
  for (let c = 1; c <= clusters; c++) {
    const gi = Math.min(Math.max(Math.floor((nGates * c) / (clusters + 1)), 1), nGates - 1);
    const a = gates[gi - 1]!;
    const b = gates[gi]!;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: (a.d + b.d) / 2 };
    for (let k = 0; k < 16 + 2 * tier; k++) {
      const pos = { x: mid.x + num(-170, 170), y: mid.y + num(-110, 110), d: mid.d + num(-260, 260) };
      const r = num(4, 11);
      const clear = gates.every((g) => Math.hypot(g.x - pos.x, g.y - pos.y, g.d - pos.d) >= g.r + r + 14);
      if (clear) rocks.push({ ...pos, r });
    }
  }
  const lane = { length, gates, rocks };
  laneCache.set(leg.index, lane);
  return lane;
}

/** Voyage.build + Story.launchGate, for the legs part 1 flies (why not, or undefined). */
export function launchGate(w: World, to: string): string | undefined {
  if (w.state.sea) return 'At sea';
  if (w.state.voyage) return 'Already in flight';
  const area = w.state.player.world;
  const from = planetOf(w, area);
  const leg = legOf(from, to);
  if (!leg) return 'No course charted there';
  if (to !== MOON) return 'Later: that course opens in a later update'; // part 2
  if (!w.state.buildings.some((b) => b.world === area && b.id === 'launch_pad')) return 'Build a Launch Pad here first';
  if (leg.tech && !w.state.research.done[leg.tech]) return `Research ${w.db.techs.get(leg.tech)?.name ?? leg.tech} first`;
  if (!hasFlag(w, 'launch')) return 'Research Moon Landing first';
  for (const [id, n] of Object.entries(leg.needs ?? {})) {
    if (bagCount(w, id) + storeCount(w, area, id) < n) return `Needs ${n} ${w.db.items.get(id)?.name ?? id} (backpack or storehouse)`;
  }
  // the story's first Moon launch leaves from its chapter's pad (Story.launchGate: 9.2 at Cinderkeep)
  if (leg.story && !w.state.travel?.flown[to]) {
    const ch = launchChapter(w);
    if (ch && ch.at && ch.at !== regionOf(w, area)) return `The first launch leaves from the ${w.db.chapters.get(ch.ch)?.region === 'cinderkeep' ? 'Cinderkeep' : ch.at} pad`;
  }
  return undefined;
}

function regionOf(w: World, area: string): string {
  return area === homeWorld(w) ? 'japan' : area;
}

function launchChapter(w: World): { ch: string; at?: string } | undefined {
  for (const tr of Object.values(w.state.story.tracks)) {
    const ch = tr.ch ? w.db.chapters.get(tr.ch) : undefined;
    const o = ch?.objectives.find((x) => x.kind === 'launch');
    if (ch && o) return { ch: ch.id, ...(o.at ? { at: o.at } : {}) };
  }
  return undefined;
}

/** Launch: countdown, then the flight (the Moon Rocket stays in the backpack / store: it is not used up). */
export function launch(w: World, to: string): Result<VoyageState> {
  const why = launchGate(w, to);
  if (why) return { ok: false, error: why };
  const from = w.state.player.world;
  const leg = legOf(planetOf(w, from), to)!;
  const R = rocketOf(leg.tier);
  const v: VoyageState = {
    from, to, tier: leg.tier, x: 0, y: 0, d: 0, yaw: 0, pitch: 0, steerX: 0, steerY: 0, hull: R.hull, hullMax: R.hull,
    gate: 0, hit: [], t: 0, phase: 'countdown', wait: 5,
  };
  w.state.voyage = v;
  emit(w, { type: 'voyage', what: 'countdown', to });
  storyEvent(w, 'launch', to, 1, undefined, regionOf(w, from));
  notify(w, `${R.name}: launch in 5 seconds. Steer (W A S D) through the course gates.`, 'quest');
  return { ok: true, value: v };
}

export function steer(w: World, x: number, y: number): Result<null> {
  const v = w.state.voyage;
  if (!v) return { ok: false, error: 'Not in flight' };
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, error: 'Bad steer' };
  v.steerX = Math.min(Math.max(x, -1), 1);
  v.steerY = Math.min(Math.max(y, -1), 1);
  return { ok: true, value: null };
}

/** The Helm's abort: back to the pad. */
export function abortFlight(w: World): Result<null> {
  const v = w.state.voyage;
  if (!v) return { ok: false, error: 'Not in flight' };
  end(w, false, 'the Helm turned back');
  return { ok: true, value: null };
}

const MAX_YAW = (70 * Math.PI) / 180;

export function stepVoyage(w: World): void {
  const v = w.state.voyage;
  if (!v) return;
  const dt = w.db.dt;
  if (v.phase === 'countdown') {
    v.wait -= dt;
    if (v.wait <= 0) {
      v.phase = 'flight';
      emit(w, { type: 'voyage', what: 'launch', to: v.to });
    }
    return;
  }
  if (v.phase !== 'flight') return;
  v.t += dt;
  const R = rocketOf(v.tier);
  const turn = (R.turn * Math.PI) / 180;
  // yaw / pitch ease toward the stick (full stick = 70 degrees off the course)
  const ty = v.steerX * MAX_YAW;
  const tp = v.steerY * MAX_YAW;
  const step = turn * dt;
  v.yaw += Math.min(Math.max(ty - v.yaw, -step), step);
  v.pitch += Math.min(Math.max(tp - v.pitch, -step), step);
  const sp = R.speed;
  v.x += Math.sin(v.yaw) * Math.cos(v.pitch) * sp * dt;
  v.y += Math.sin(v.pitch) * sp * dt;
  v.d += Math.cos(v.yaw) * Math.cos(v.pitch) * sp * dt;
  // too far off course: the autopilot brings you back (Voyage step)
  if (Math.abs(v.x) > 1600 || Math.abs(v.y) > 1600) {
    v.x = Math.min(Math.max(v.x, -1600), 1600);
    v.y = Math.min(Math.max(v.y, -1600), 1600);
    notify(w, 'Too far off course: the autopilot brought you back', 'info');
  }
  const leg = legOf(planetOf(w, v.from), v.to)!;
  const lane = laneOf(leg);
  const g = lane.gates[v.gate];
  if (g && Math.hypot(g.x - v.x, g.y - v.y, g.d - v.d) <= g.r + 4) {
    v.gate += 1;
    emit(w, { type: 'voyage', what: 'gate', to: v.to, n: v.gate });
    if (v.gate >= lane.gates.length) {
      end(w, true);
      return;
    }
  } else if (g && v.d > g.d + 300) {
    // a missed gate: the course turns you round to it (the source's ship flies free; the gate must still be passed)
    notify(w, `Missed gate ${v.gate + 1}: come about and fly through it`, 'bad');
    v.d = g.d - 400;
    v.yaw = 0;
    v.pitch = 0;
  }
  for (let i = 0; i < lane.rocks.length; i++) {
    if (v.hit.includes(i)) continue;
    const rk = lane.rocks[i]!;
    if (Math.hypot(rk.x - v.x, rk.y - v.y, rk.d - v.d) < rk.r + 11) {
      v.hit.push(i);
      v.hull -= 8 + rk.r * 1.5;
      emit(w, { type: 'voyage', what: 'hit', to: v.to });
      if (v.hull <= 0) {
        end(w, false, 'the hull gave out');
        return;
      }
    }
  }
}

function end(w: World, arrived: boolean, reason?: string): void {
  const v = w.state.voyage!;
  delete w.state.voyage;
  if (!arrived) {
    notify(w, `Turned back: ${reason ?? 'the flight was called off'}. The crew is back beside the pad.`, 'bad');
    emit(w, { type: 'voyage', what: 'turned', to: v.to });
    return;
  }
  land(w, v.to, true);
}

/** Arrival on a world (Travel.land): the crew steps out at its landing site; the first landing is a discovery. */
export function land(w: World, to: string, byFlight: boolean): void {
  w.state.travel ??= { sailed: {}, flown: {} };
  const first = !w.state.travel.flown[to];
  w.state.travel.flown[to] = true;
  enterArea(w, to);
  emit(w, { type: 'voyage', what: 'land', to });
  emit(w, { type: 'travel', to, by: byFlight ? 'launch' : 'air' });
  notify(w, `Touchdown: ${to === MOON ? 'the Moon' : to}.`, 'good');
  storyEvent(w, 'land', to, 1);
  if (first && to === MOON) onFirstMoonLanding(w);
}

/** Services/Projects: the first player on the Moon finds lunar regolith (Construction Bots can be researched). */
function onFirstMoonLanding(w: World): void {
  if (!w.state.disc['lunar_regolith']) {
    w.state.disc['lunar_regolith'] = true;
    emit(w, { type: 'discover', id: 'lunar_regolith' });
    notify(w, 'Lunar regolith underfoot: Construction Bots can be researched now.', 'discovery');
    storyEvent(w, 'discover', 'lunar_regolith', 1);
  }
}

/** Flight HUD: the next gate relative to the ship, hull, progress. */
export function voyageView(w: World): {
  phase: VoyageState['phase']; to: string; name: string; hull: number; hullMax: number; gate: number; gates: number; d: number; length: number;
  next?: { dx: number; dy: number; dd: number }; wait: number; x: number; y: number; yaw: number; pitch: number;
} | undefined {
  const v = w.state.voyage;
  if (!v) return undefined;
  const leg = legOf(planetOf(w, v.from), v.to);
  const lane = leg ? laneOf(leg) : undefined;
  const g = lane?.gates[v.gate];
  const out: NonNullable<ReturnType<typeof voyageView>> = {
    phase: v.phase, to: v.to, name: rocketOf(v.tier).name, hull: v.hull, hullMax: v.hullMax, gate: v.gate, gates: lane?.gates.length ?? 0,
    d: v.d, length: lane?.length ?? 0, wait: v.wait, x: v.x, y: v.y, yaw: v.yaw, pitch: v.pitch,
  };
  if (g) out.next = { dx: g.x - v.x, dy: g.y - v.y, dd: g.d - v.d };
  return out;
}
