// Sailing (Services/Sea + Client/Sailing + Defs/Voyage + Defs/Geo): the Lodestar at sea on the real-globe chart.
//
// The sea is in world studs (Geo: K = 120 studs per degree of longitude, Mercator, the Dawnhold at 0, 0, +X east,
// -Z north). Every Earth region is a square there (Regions offset +- half). Land is the exported mask (sea.json: Natural
// Earth at 0.5 degrees after the lane carving, Voyage.gameLand) outside the squares and each square's chart land inside.
//
// The ship: one per kingdom (the Lodestar item is never used up). `sail` launches it at a harbour of the area the
// player is in (the home harbour, a region's dock or port, any Shipping Dock or Shipyard); `helm` sets the telegraph
// order and the rudder; every tick the speed eases toward orders[order] x maxSpeed at accel studs/s^2 and the heading
// turns at turn deg/s x (0.3 + 0.7 x speed fraction) (Client/Sailing). Entering a region's square (+ LANDFALL studs) is
// landfall: the crew goes ashore there (Travel.arrive), and the first landfall at a region charts its route: fast sail
// opens (Sea: space.sailed).
//
// Port: the helm is a sim command and the ship is stepped by the sim at the tick rate (the source moves it on the
// helmsman's client and the server checks it); there is no wind in the source, so none here.
import { regions as regionsData, sea as seaData } from '../data/index';
import type { RegionDef, ShipSpec } from '../data/types';
import { areaOfRegion, enterArea, regionOfArea } from './areas';
import { bagCount, storeCount } from './inventory';
import { hasFlag } from './mods';
import { storyEvent } from './story';
import type { Result, SeaState } from './types';
import { def, emit, homeWorld, notify, planetOf, type World } from './world';

/** landfall margin round a region square (Sea: +64) */
export const LANDFALL = 64;
const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

// ------------------------------------------------------------------------------------------------ geo
const G = regionsData.Geo;
const merc = (lat: number): number => Math.log(Math.tan(Math.PI / 4 + (Math.min(Math.max(lat, -85), 85) * RAD) / 2)) * DEG;
const invMerc = (m: number): number => (2 * Math.atan(Math.exp(m * RAD)) - Math.PI / 2) * DEG;
const M0 = merc(G.LAT0);

/** Geo.toWorld: world studs of a latitude / longitude. */
export function toWorld(lat: number, lon: number): [number, number] {
  let d = (((lon - G.LON0) % 360) + 360) % 360;
  if (d > 180) d -= 360;
  return [G.K * d, -G.K * (merc(lat) - M0)];
}

/** Geo.toLatLon (lon in -180..180). */
export function toLatLon(x: number, z: number): [number, number] {
  const lat = invMerc(M0 - z / G.K);
  let lon = G.LON0 + x / G.K;
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  return [lat, lon];
}

/** Geo.bearing: degrees clockwise from north. */
export function bearing(x0: number, z0: number, x1: number, z1: number): number {
  return (Math.atan2(x1 - x0, -(z1 - z0)) * DEG + 360) % 360;
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export function point16(deg: number): string {
  return POINTS[Math.floor((((deg + 11.25) % 360) + 360) % 360 / 22.5)]!;
}

export function fmtLatLon(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(1)} ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)} ${lon >= 0 ? 'E' : 'W'}`;
}

// ------------------------------------------------------------------------------------------------ land
export function lodestar(): ShipSpec {
  return seaData.ship['lodestar']!;
}

export function regionList(): RegionDef[] {
  return regionsData.list;
}

/** The region whose square (+ margin, Chebyshev) holds a point (Voyage.regionNear). */
export function regionNear(x: number, z: number, margin: number): RegionDef | undefined {
  for (const r of regionsData.list) {
    const m = r.half + margin;
    if (Math.abs(x - r.offset[0]) <= m && Math.abs(z - r.offset[2]) <= m) return r;
  }
  return undefined;
}

/** Mask land (after the lane carving and the region zones): false outside the mask. */
export function maskLand(x: number, z: number): boolean {
  const M = seaData.mask;
  if (!M) return false;
  const [lat, lon] = toLatLon(x, z);
  const e = (((lon - M.LON_W) % 360) + 360) % 360;
  const col = Math.floor(e / M.RES);
  const row = Math.floor((M.LAT_N - lat) / M.RES);
  if (col < 0 || col >= M.W || row < 0 || row >= M.H) return false;
  return M.rows[row]!.charCodeAt(col) === 35;
}

/** A region square's own land (its chart: land rects and isles, local studs). */
export function chartLand(r: RegionDef, x: number, z: number): boolean {
  const lx = x - r.offset[0];
  const lz = z - r.offset[2];
  if (Math.abs(lx) > r.half || Math.abs(lz) > r.half) return false;
  for (const [x0, z0, x1, z1] of r.chart?.land ?? []) if (lx >= x0 && lx <= x1 && lz >= z0 && lz <= z1) return true;
  for (const [ix, iz, ir] of r.chart?.isles ?? []) if (Math.hypot(lx - ix, lz - iz) <= ir) return true;
  return false;
}

/** Land or off the chart: the ship may not go there. */
export function noGo(x: number, z: number): boolean {
  const B = seaData.BOUNDS;
  if (x <= B.x0 || x >= B.x1 || z <= B.z0 || z >= B.z1) return true;
  const r = regionNear(x, z, 0);
  if (r) return chartLand(r, x, z);
  return maskLand(x, z);
}

// ------------------------------------------------------------------------------------------------ chart: lanes and routes
export interface Waypoint {
  x: number;
  z: number;
  name?: string;
  port?: string;
}

/** The harbour of a region (Voyage.PORTS: Regions.portOf, world studs). */
export function portOf(region: string): Waypoint | undefined {
  const p = seaData.PORTS[region];
  return p ? { x: p.x, z: p.z, name: p.name, port: p.id } : undefined;
}

/**
 * Voyage.route, simplified: the shortest way along the charted lanes (Dijkstra over the lane points, merged where lanes
 * share a point), entered at the lane point nearest the ship (off-lane water costs 1.5x). Waypoints to the port.
 */
export function route(x: number, z: number, toRegion: string): Waypoint[] {
  const key = (p: Waypoint) => (p.port ? `port:${p.port}` : `${Math.round(p.x)},${Math.round(p.z)}`);
  const pts = new Map<string, Waypoint>();
  const adj = new Map<string, { to: string; d: number }[]>();
  const link = (a: string, b: string, d: number) => {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a)!.push({ to: b, d });
  };
  for (const l of seaData.LANES) {
    for (let i = 0; i < l.pts.length; i++) {
      const p = l.pts[i]!;
      const k = key(p);
      if (!pts.has(k)) pts.set(k, p);
      if (i > 0) {
        const q = l.pts[i - 1]!;
        const d = Math.hypot(p.x - q.x, p.z - q.z);
        link(k, key(q), d);
        link(key(q), k, d);
      }
    }
  }
  const goal = `port:${toRegion}`;
  if (!pts.has(goal)) {
    const p = portOf(toRegion);
    return p ? [p] : [];
  }
  // the ship joins the lanes at the nearest points it can reach in a straight line over water (Voyage.legClear;
  // 1.5x off-lane cost); Dijkstra from the ship
  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  const open = new Set<string>();
  const near = [...pts].map(([k, p]) => [k, Math.hypot(p.x - x, p.z - z)] as const).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
  let joined = 0;
  for (const [k, d] of near) {
    open.add(k);
    if (joined < 3 && legClear(x, z, pts.get(k)!.x, pts.get(k)!.z)) {
      dist.set(k, d * 1.5);
      joined++;
    } else {
      dist.set(k, Infinity);
    }
  }
  while (open.size > 0) {
    let u: string | undefined;
    let best = Infinity;
    for (const k of [...open].sort()) {
      const d = dist.get(k)!;
      if (d < best) {
        best = d;
        u = k;
      }
    }
    if (!u) break;
    open.delete(u);
    if (u === goal) break;
    for (const e of adj.get(u) ?? []) {
      const nd = best + e.d;
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd);
        prev.set(e.to, u);
      }
    }
  }
  const out: Waypoint[] = [];
  let k: string | undefined = goal;
  while (k) {
    out.unshift(pts.get(k)!);
    k = prev.get(k);
  }
  // drop the points already behind the ship (the nearest one it heads for first stays)
  return out;
}

/** A straight leg over water (Voyage.legClear): samples every 30 studs. */
export function legClear(x0: number, z0: number, x1: number, z1: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 30));
  for (let i = 1; i < n; i++) if (noGo(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n)) return false;
  return true;
}

/** Plots the course to the ship's destination (the route's waypoints) and starts at its first leg. */
export function plotCourse(s: SeaState): void {
  if (!s.dest) {
    delete s.course;
    delete s.leg;
    return;
  }
  s.course = route(s.x, s.z, s.dest).map((p) => ({ x: p.x, z: p.z, ...(p.name ? { name: p.name } : {}), ...(p.port ? { port: p.port } : {}) }));
  s.leg = 0;
  advance(s);
}

/** Next leg when the waypoint is close (260 studs) or already behind (the ship is nearer the point after it). */
function advance(s: SeaState): void {
  const c = s.course;
  if (!c) return;
  while ((s.leg ?? 0) < c.length - 1) {
    const p = c[s.leg ?? 0]!;
    const q = c[(s.leg ?? 0) + 1]!;
    const d = Math.hypot(p.x - s.x, p.z - s.z);
    if (d < 260 || Math.hypot(q.x - s.x, q.z - s.z) < Math.hypot(q.x - p.x, q.z - p.z) - 40) s.leg = (s.leg ?? 0) + 1;
    else break;
  }
}

/** The waypoint the course steers for now. */
export function nextWaypoint(w: World): Waypoint | undefined {
  const s = w.state.sea;
  if (!s?.course) return undefined;
  return s.course[Math.min(s.leg ?? 0, s.course.length - 1)];
}

// ------------------------------------------------------------------------------------------------ launching
/** World studs of an area's harbour (where the Lodestar is launched / laid up). */
export function harbourOf(w: World, area: string): Waypoint | undefined {
  return portOf(regionOfArea(w, area));
}

/** The harbours the player can launch the Lodestar from where they stand (Sea launch sites). */
export function launchSite(w: World): Waypoint | undefined {
  const area = w.state.player.world;
  if (planetOf(w, area) !== homeWorld(w)) return undefined;
  const p = harbourOf(w, area);
  if (p) return p;
  // a Shipping Dock or Shipyard in an area without a charted harbour
  const site = w.state.buildings.find((b) => b.world === area && (b.id === 'shipping_dock' || b.id === 'shipyard'));
  return site ? harbourOf(w, homeWorld(w)) : undefined;
}

/** Sea.launchGate: why the Lodestar can't sail (undefined = it can). */
export function sailGate(w: World): string | undefined {
  if (w.state.sea) return 'Already at sea';
  if (w.state.voyage) return 'In flight';
  if (planetOf(w, w.state.player.world) !== homeWorld(w)) return 'The Lodestar sails on Earth';
  if (!hasFlag(w, 'sea_travel')) return 'Research Shipbuilding first';
  if (bagCount(w, 'lodestar') < 1 && storeCount(w, homeWorld(w), 'lodestar') < 1) return 'Build the Lodestar first (storehouse or a backpack)';
  if (!launchSite(w)) return 'No harbour here: build a Shipping Dock';
  return undefined;
}

/** Launch the Lodestar at the harbour of the player's area, bow to open water (toward the first lane point). */
export function sail(w: World, dest?: string): Result<SeaState> {
  const why = sailGate(w);
  if (why) return { ok: false, error: why };
  const from = w.state.player.world;
  const site = launchSite(w)!;
  const region = regionNear(site.x, site.z, 0);
  let x = site.x;
  let z = site.z;
  // a dock on the region's own land: out along the ray from the square's centre to water
  if (region && chartLand(region, x, z)) {
    const ang = Math.atan2(z - region.offset[2], x - region.offset[0]);
    for (let k = 0; k < 200 && noGo(x, z); k++) {
      x += Math.cos(ang) * 10;
      z += Math.sin(ang) * 10;
    }
  }
  // bow toward the course's first point (or open sea)
  const to = dest ?? defaultDest(w, from);
  const S = lodestar();
  const st: SeaState = { from, x, z, heading: Math.PI / 2, speed: 0, order: S.stopOrder - 1, rudder: 0, t: 0, away: false };
  if (to) st.dest = to;
  plotCourse(st);
  const wp = st.course?.[st.leg ?? 0];
  if (wp) st.heading = Math.atan2(wp.x - x, -(wp.z - z));
  w.state.sea = st;
  emit(w, { type: 'sea', what: 'launch', area: from });
  notify(w, 'The Lodestar slips her moorings. Telegraph: ahead (W / S), rudder (A / D); the chart shows the lanes.', 'info');
  return { ok: true, value: st };
}

/** The region the story is waiting on by sea, else the nearest uncharted one. */
function defaultDest(w: World, from: string): string | undefined {
  const here = regionOfArea(w, from);
  for (const tr of Object.values(w.state.story.tracks)) {
    const ch = tr.ch ? w.db.chapters.get(tr.ch) : undefined;
    for (const o of ch?.objectives ?? []) if (o.kind === 'travel' && o.id && o.id !== here) return o.id;
  }
  return here === 'japan' ? 'cinderkeep' : 'japan';
}

/** Sea helm: telegraph order (0-based), rudder -1..1, the course on the chart. */
export function helm(w: World, order?: number, rudder?: number, dest?: string | null): Result<SeaState> {
  const s = w.state.sea;
  if (!s) return { ok: false, error: 'Not at sea' };
  const S = lodestar();
  if (order !== undefined) {
    if (!Number.isInteger(order) || order < 0 || order >= S.orders.length) return { ok: false, error: 'Bad order' };
    s.order = order;
  }
  if (rudder !== undefined) {
    if (!Number.isFinite(rudder)) return { ok: false, error: 'Bad rudder' };
    s.rudder = Math.min(Math.max(rudder, -1), 1);
  }
  if (dest === null) {
    delete s.dest;
    plotCourse(s);
  } else if (dest !== undefined && dest !== s.dest) {
    if (!portOf(dest)) return { ok: false, error: 'No harbour there' };
    s.dest = dest;
    plotCourse(s);
  }
  return { ok: true, value: s };
}

/** Turn back: the Lodestar puts back into the harbour she left (Sea: layup). */
export function putBack(w: World): Result<null> {
  const s = w.state.sea;
  if (!s) return { ok: false, error: 'Not at sea' };
  delete w.state.sea;
  enterArea(w, s.from, 'sea');
  emit(w, { type: 'sea', what: 'back', area: s.from });
  return { ok: true, value: null };
}

// ------------------------------------------------------------------------------------------------ the tick
let groundedAt = -1e9;

export function stepSea(w: World): void {
  const s = w.state.sea;
  if (!s) return;
  const S = lodestar();
  const dt = w.db.dt;
  s.t += dt;
  const target = (S.orders[s.order] ?? 0) * S.maxSpeed;
  const dv = S.accel * dt;
  s.speed = s.speed < target ? Math.min(target, s.speed + dv) : Math.max(target, s.speed - dv);
  const frac = Math.min(1, Math.abs(s.speed) / S.maxSpeed);
  if (s.rudder !== 0 && s.speed !== 0) {
    s.heading += s.rudder * S.turn * RAD * (0.3 + 0.7 * frac) * dt * Math.sign(s.speed);
    s.heading = ((s.heading % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  }
  const nx = s.x + Math.sin(s.heading) * s.speed * dt;
  const nz = s.z - Math.cos(s.heading) * s.speed * dt;
  if (noGo(nx, nz)) {
    s.speed = 0;
    if (w.state.tick - groundedAt > w.db.hz * 5) {
      notify(w, 'Shoal water: the Lodestar stops. Put the rudder over and steer for open sea.', 'bad');
      groundedAt = w.state.tick;
    }
    return;
  }
  s.x = nx;
  s.z = nz;
  advance(s);
  // the crew's position on the map follows the ship (the factory keeps running ashore)
  const fromRegion = regionOfArea(w, s.from);
  const home = regionsData.list.find((r) => r.id === fromRegion);
  if (!s.away && (!home || Math.max(Math.abs(s.x - home.offset[0]), Math.abs(s.z - home.offset[2])) > home.half + LANDFALL + 60)) s.away = true;
  const r = regionNear(s.x, s.z, LANDFALL);
  if (r && (r.id !== fromRegion || s.away)) landfall(w, r);
}

/** Landfall: everyone goes ashore at the region's dock (Travel.arrive); the first one charts the route. */
function landfall(w: World, r: RegionDef): void {
  const s = w.state.sea!;
  delete w.state.sea;
  const T = travelState(w);
  const area = areaOfRegion(w, r.id);
  const first = r.id !== 'japan' && !T.sailed[r.id];
  T.sailed[r.id] = true;
  T.shipAt = area;
  enterArea(w, area, 'sea');
  emit(w, { type: 'sea', what: 'landfall', area });
  emit(w, { type: 'travel', to: area, by: 'sail' });
  notify(w, `Landfall: ${r.name}.`, 'good');
  if (first) notify(w, `The sea route to ${r.name} is charted: fast sail opens in the Travel picker.`, 'quest');
  storyEvent(w, 'travel', r.id, 1, 'sea');
  void s;
  void def;
}

export function travelState(w: World): NonNullable<typeof w.state.travel> {
  w.state.travel ??= { sailed: {}, flown: {} };
  return w.state.travel;
}

/** HUD numbers for the helm (Client/Sailing): knots-like speed, compass heading, position, the course. */
export function seaView(w: World): {
  x: number; z: number; heading: number; speed: number; order: number; orderName: string; rudder: number; lat: number; lon: number;
  latLon: string; dest?: string; next?: Waypoint; bearing?: number; point?: string; dist?: number; from: string; t: number;
} | undefined {
  const s = w.state.sea;
  if (!s) return undefined;
  const S = lodestar();
  const [lat, lon] = toLatLon(s.x, s.z);
  const v: NonNullable<ReturnType<typeof seaView>> = {
    x: s.x, z: s.z, heading: (s.heading * DEG + 360) % 360, speed: s.speed, order: s.order, orderName: S.orderNames[s.order] ?? '',
    rudder: s.rudder, lat, lon, latLon: fmtLatLon(lat, lon), from: s.from, t: s.t,
  };
  if (s.dest) {
    v.dest = s.dest;
    const wp = nextWaypoint(w);
    if (wp && s.course) {
      v.next = wp;
      v.bearing = bearing(s.x, s.z, wp.x, wp.z);
      v.point = point16(v.bearing);
      let d = Math.hypot(wp.x - s.x, wp.z - s.z);
      for (let i = (s.leg ?? 0) + 1; i < s.course.length; i++) d += Math.hypot(s.course[i]!.x - s.course[i - 1]!.x, s.course[i]!.z - s.course[i - 1]!.z);
      v.dist = d;
    }
  }
  return v;
}
