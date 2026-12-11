// Planetary hazards (Services/Survival stepHazards + Defs/Space/Planets hazards): every second on a planet, each
// hazard whose zone holds the player hurts (`dps` x (1 - the `hazard` modifier), damage type "hazard") unless:
//   - the player carries its protect item, has researched its protect tech, or the Starward Suit covers it
//     (suit.ts suitProtects: filters / the EVA kit);
//   - an ability's hazard shield covers the spot (addHazardShield), or the player pilots a machine (mechs.ts);
//   - for "outdoors": the player stands in a shelter building's footprint + 4 cells (Survival sheltered).
// Zones: everywhere | storm (periodic) | outdoors | below_deck (Venus: off the deck over the cloud sea) | day_side /
// night_side (Mercury's terminator: local x > 150 / < -150 studs) | vents (within size / 2 + 30 studs of a plume or a
// geyser deposit). A periodic hazard runs `length` s of every `every` s of the world clock. The player hears about a
// hazard at most once every 30 s (with what keeps it off).
import { areaInfo, studsPerCell } from './areas';
import { combatOn, damagePlayer, isDead } from './combat';
import { bagCount } from './inventory';
import { piloted } from './mechs';
import { mods } from './mods';
import { hazardsOf, planetDef, type PlanetHazard } from './planets';
import { simSeconds, sp } from './space';
import { suitProtects } from './suit';
import { def, emit, notify, planetOf, tagsAt, type World } from './world';

/** Ability hazard shields (Sv.addHazardShield): runtime only, like the source's os.clock list. */
const shields = new WeakMap<World, { x: number; z: number; r: number; until: number; world: string }[]>();

/** An ability's hazard shield: `r` cells round (x, z) on the player's area for `secs` seconds. */
export function addHazardShield(w: World, x: number, z: number, r: number, secs: number): void {
  let l = shields.get(w);
  if (!l) {
    l = [];
    shields.set(w, l);
  }
  l.push({ x, z, r, until: w.state.tick + Math.round(secs * w.db.hz), world: w.state.player.world });
}

/** Survival sheltered: inside a shelter building's footprint + 4 cells on this area. */
export function sheltered(w: World, area: string, x: number, z: number): boolean {
  for (const b of w.state.buildings) {
    if (b.world !== area) continue;
    const d = def(w, b);
    if (!d.shelter) continue;
    const [fw, fd] = b.rot % 2 === 0 ? d.size : [d.size[1], d.size[0]];
    const half = Math.max(fw, fd) / 2 + 4;
    const cx = b.cx + fw / 2;
    const cz = b.cz + fd / 2;
    if (Math.abs(x - cx) <= half && Math.abs(z - cz) <= half) return true;
  }
  return false;
}

/** Local studs of a cell's centre on an area (the square's centre is 0, 0). */
function localX(w: World, area: string, x: number): number {
  const a = areaInfo(w, area);
  if (!a) return 0;
  return x * studsPerCell(w, area) - a.half;
}

function nearVent(w: World, area: string, x: number, z: number): boolean {
  // vent cells already carry the plume's size / 2 + 30 studs (planetmap.ts); geyser deposits add 30 studs round them
  const r = Math.ceil(30 / studsPerCell(w, area));
  const fx = Math.floor(x);
  const fz = Math.floor(z);
  if (tagsAt(w, fx, fz, area).includes('vent')) return true;
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      if (Math.hypot(dx, dz) > r) continue;
      if (tagsAt(w, fx + dx, fz + dz, area).some((t) => t.startsWith('deposit:') && t.includes('geyser'))) return true;
    }
  }
  return false;
}

/** Survival hazardActive: is this hazard's zone on the player right now? */
export function hazardActive(w: World, h: PlanetHazard, area: string, x: number, z: number): boolean {
  if (h.periodic) {
    const e = h.periodic.every || 300;
    const l = h.periodic.length || 60;
    if (simSeconds(w) % e >= l) return false;
  }
  const zone = h.zone ?? 'outdoors';
  if (zone === 'everywhere' || zone === 'storm') return true;
  if (zone === 'outdoors') return !sheltered(w, area, x, z);
  if (zone === 'below_deck') {
    // off the deck: over the cloud sea with no Colony Platform under the player
    const t = tagsAt(w, Math.floor(x), Math.floor(z), area);
    return t.includes('void') && !floorAt(w, area, Math.floor(x), Math.floor(z));
  }
  if (zone === 'day_side') return localX(w, area, x) > 150;
  if (zone === 'night_side') return localX(w, area, x) < -150;
  if (zone === 'vents') return nearVent(w, area, x, z);
  return false;
}

/** A Colony Platform under this cell (platforms.ts keeps the floor layer in rt.floors). */
export function floorAt(w: World, area: string, cx: number, cz: number): boolean {
  const M = area === w.state.player.world ? w.state.map : w.state.areas?.[area]?.map;
  if (!M) return false;
  return w.rt.floors?.get(area)?.has(cz * M.width + cx) === true;
}

/** Is the player kept safe from this hazard (item, tech, suit)? */
export function hazardSafe(w: World, h: PlanetHazard): boolean {
  const pr = Array.isArray(h.protect) ? {} : h.protect;
  if (pr.item && bagCount(w, pr.item) > 0) return true;
  if (pr.tech && w.state.research.done[pr.tech]) return true;
  return suitProtects(w, pr.item, h);
}

function shielded(w: World): boolean {
  const l = shields.get(w);
  if (!l || l.length === 0) return false;
  const t = w.state.tick;
  const p = w.state.player;
  for (let i = l.length - 1; i >= 0; i--) if (t > l[i]!.until) l.splice(i, 1);
  return l.some((s) => s.world === p.world && Math.hypot(s.x - p.x, s.z - p.z) <= s.r);
}

/** Survival stepHazards, once a second (dt = 1 s) on the player's area. */
export function stepHazards(w: World): void {
  if (!combatOn(w) || w.state.sea || w.state.voyage || isDead(w)) return;
  const area = w.state.player.world;
  const planet = planetOf(w, area);
  const list = hazardsOf(planet);
  if (list.length === 0 || piloted(w) || shielded(w)) return;
  const p = w.state.player;
  const now = simSeconds(w);
  const off = Math.max(0, 1 - (mods(w)['hazard'] ?? 0));
  for (const h of list) {
    if ((h.dps ?? 0) <= 0 || !hazardActive(w, h, area, p.x, p.z) || hazardSafe(w, h)) continue;
    const dmg = h.dps * off;
    if (dmg <= 0) continue;
    damagePlayer(w, dmg, 'hazard');
    const note = sp(w).note;
    if (now - (note[h.id] ?? -1e9) > 30) {
      note[h.id] = now;
      const pr = Array.isArray(h.protect) ? {} : h.protect;
      const need = pr.item && w.db.items.has(pr.item) ? `carry a ${w.db.items.get(pr.item)!.name}` : pr.tech ? 'research the protection' : 'get away from it';
      notify(w, `${h.name || h.id}: ${h.text || 'it hurts'} (${need})`, 'bad');
      emit(w, { type: 'hazard', id: h.id, dps: dmg });
    }
  }
}

/** The HUD's hazard list for the player's world: active now, kept off, and what keeps it off. */
export function hazardView(w: World): { id: string; name: string; dps: number; active: boolean; safe: boolean; protect?: string; text: string }[] {
  const area = w.state.player.world;
  const planet = planetOf(w, area);
  if (!planetDef(planet)) return [];
  const p = w.state.player;
  return hazardsOf(planet).filter((h) => (h.dps ?? 0) > 0).map((h) => {
    const pr = Array.isArray(h.protect) ? {} : h.protect;
    const protect = pr.item ? w.db.items.get(pr.item)?.name ?? pr.item : pr.tech ? w.db.techs.get(pr.tech)?.name ?? pr.tech : undefined;
    return {
      id: h.id, name: h.name, dps: h.dps, active: hazardActive(w, h, area, p.x, p.z), safe: hazardSafe(w, h), text: h.text,
      ...(protect ? { protect } : {}),
    };
  });
}
