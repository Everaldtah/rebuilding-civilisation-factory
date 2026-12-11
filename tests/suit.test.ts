// The Starward Suit (suit.ts; the Roblox edition's Services/Suit + Defs/Space/SuitModules): frames, the module grid,
// power in and out, air, the deflector, hazard filters and the EVA kit, cargo pods, flight, the dash, the Recall Beacon,
// the Lifeline Burner, the Bot Cradle and the save.
import { describe, expect, it } from 'vitest';
import {
  apply, createWorld, debug, enterArea, hazardView, loadFromJson, mapOf, saveToJson, stepSeconds, suitCanCross, suitResist, suitView,
  type Result, type SuitState, type World,
} from '../src/sim/index';
import { cs, damagePlayer } from '../src/sim/combat';
import { spawnAt } from '../src/sim/creatures';
import { bagCount, bagSlots, bagUsed } from '../src/sim/inventory';
import { gfac, sunFactor, wingFactor } from '../src/sim/suit';
import { tagsAt } from '../src/sim/world';
import { must, testWorld } from './helpers';

function world(combat = false): World {
  return createWorld({ seed: 5, settings: { story: false, storms: false, combat } });
}

/** A flat 24 x 16 home map, the player in the middle. */
function flatWorld(combat = false): World {
  const w = testWorld({ settings: { combat } });
  w.state.player.x = 12.5;
  w.state.player.z = 8.5;
  return w;
}

/** Wear a frame from the backpack and fit modules [id, x, y, r?] (each given first). */
function suit(w: World, chassis = 'starward_suit', ...mods: [string, number, number, (0 | 1)?][]): SuitState {
  debug.give(w, chassis, 1);
  must(apply(w, { type: 'suitWear', id: chassis }));
  for (const [m, x, y, r] of mods) {
    debug.give(w, m, 1);
    must(apply(w, { type: 'suitPlace', m, x, y, r: r ?? 0 }));
  }
  return w.state.space!.suit!;
}

function err(r: Result<unknown>): string {
  return r.ok ? '' : r.error;
}

function noted(w: World, text: string): boolean {
  return w.events.some((e) => e.type === 'notify' && e.text.includes(text));
}

/** A free, dry block for a building near `from` on the player's area. */
function put(w: World, id: string, from: [number, number]): string {
  const d = w.db.buildings.get(id)!;
  const M = mapOf(w)!;
  for (let r = 0; r < 70; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const cx = Math.floor(from[0] + dx);
        const cz = Math.floor(from[1] + dz);
        let free = true;
        for (let z = cz; z < cz + d.size[1] && free; z++) {
          for (let x = cx; x < cx + d.size[0] && free; x++) {
            if (x < 0 || z < 0 || x >= M.width || z >= M.height) free = false;
            else if ((M.tileTypes[M.tiles[z * M.width + x]!] ?? '').startsWith('water')) free = false;
            else if (w.rt.grid.has(z * M.width + x)) free = false;
          }
        }
        if (free) {
          debug.give(w, id, 1);
          return must(apply(w, { type: 'place', id, cx, cz, rot: 0 })) as string;
        }
      }
    }
  }
  throw new Error(`no spot for ${id}`);
}

const safe = (w: World, id: string) => hazardView(w).find((h) => h.id === id)!.safe;

describe('the Starward Suit: frames', () => {
  it('wears a frame from the backpack, swaps frames (modules move across if they fit), takes it all off again', () => {
    const w = world();
    expect(err(apply(w, { type: 'suitPlace', m: 'sun_film', x: 0, y: 0 }))).toBe('Wear the suit first');
    expect(err(apply(w, { type: 'suitWear', id: 'sun_film' }))).toBe("That isn't a suit");
    expect(err(apply(w, { type: 'suitWear', id: 'starward_suit' }))).toBe('You need a Starward Suit in your backpack');
    debug.give(w, 'starward_suit', 1);
    const v = must(apply(w, { type: 'suitWear', id: 'starward_suit' })) as ReturnType<typeof suitView>;
    expect([v.chassis, v.w, v.h, v.cap, v.energy]).toEqual(['starward_suit', 6, 4, 100, 100]); // a new frame comes charged
    expect(bagCount(w, 'starward_suit')).toBe(0);
    expect(noted(w, 'Suit on: Starward Suit')).toBe(true);
    debug.give(w, 'starward_suit', 1);
    expect(err(apply(w, { type: 'suitWear', id: 'starward_suit' }))).toBe("You're already wearing it");
    // swap to the Mk II: the old frame goes back to the backpack, the charge stays
    debug.give(w, 'starward_suit_mk2', 1);
    must(apply(w, { type: 'suitWear', id: 'starward_suit_mk2' }));
    expect(bagCount(w, 'starward_suit')).toBe(2);
    expect(suitView(w).energy).toBe(100);
    debug.give(w, 'stride_servos', 1);
    must(apply(w, { type: 'suitPlace', m: 'stride_servos', x: 6, y: 0 })); // only on the 8-wide frame
    expect(err(apply(w, { type: 'suitWear', id: 'starward_suit' }))).toBe("Some modules don't fit that frame: take them out first");
    // Mk III modules hold the Mk III frame
    debug.give(w, 'starward_suit_mk3', 1);
    must(apply(w, { type: 'suitWear', id: 'starward_suit_mk3' }));
    debug.give(w, 'void_cell', 1);
    must(apply(w, { type: 'suitPlace', m: 'void_cell', x: 0, y: 0 }));
    expect(err(apply(w, { type: 'suitWear', id: 'starward_suit_mk2' }))).toBe('Void Cell needs the Mk III frame: take it out first');
    // off: the frame and every module back to the backpack
    must(apply(w, { type: 'suitUnwear' }));
    expect(bagCount(w, 'starward_suit_mk3')).toBe(1);
    expect(bagCount(w, 'void_cell')).toBe(1);
    expect(bagCount(w, 'stride_servos')).toBe(1);
    expect(suitView(w).chassis).toBeUndefined();
    expect(err(apply(w, { type: 'suitUnwear' }))).toBe("You aren't wearing a suit");
  });
});

describe('the Starward Suit: the module grid', () => {
  it('places, turns, moves and takes modules inside the frame; overlaps, caps and tiers are refused', () => {
    const w = world();
    suit(w);
    debug.give(w, 'thruster_pack', 2);
    debug.give(w, 'stride_servos', 3);
    debug.give(w, 'vector_drive', 1);
    debug.give(w, 'pressure_liner', 2);
    debug.give(w, 'acid_shroud', 1);
    debug.give(w, 'sun_film', 1);
    const place = (m: string, x: number, y: number, r = 0) => apply(w, { type: 'suitPlace', m, x, y, r });
    expect(err(place('thruster_pack', 5, 0))).toBe("It doesn't fit there");
    must(place('thruster_pack', 0, 0)); // 0
    expect(err(place('thruster_pack', 1, 1))).toBe('Another module is in the way');
    expect(err(place('thruster_pack', 3, 0))).toBe('Only one of those per suit');
    expect(err(place('stride_servos', 5, 0))).toBe("It doesn't fit there"); // 2 x 1
    must(place('stride_servos', 5, 0, 1)); // 1: turned, 1 x 2
    must(place('stride_servos', 2, 0)); // 2
    expect(err(place('stride_servos', 2, 1))).toBe('At most 2 of those per suit');
    expect(err(place('vector_drive', 0, 2))).toBe('That module needs the Mk III frame');
    must(place('pressure_liner', 4, 2)); // 3
    expect(err(place('pressure_liner', 5, 2))).toBe('Only one of those per suit'); // one filter per protected suit
    must(place('acid_shroud', 5, 2)); // 4
    expect(err(place('sun_film', -1, 0))).toBe('Bad cell');
    must(place('sun_film', 0, 2.7)); // 5: cells are whole
    expect(err(place('sun_film', 1, 2))).toBe('You need one in your backpack');
    let v = suitView(w);
    expect(v.grid[5]).toEqual({ m: 'sun_film', x: 0, y: 2, r: 0 });
    expect(v.grid[1]).toEqual({ m: 'stride_servos', x: 5, y: 0, r: 1 });
    // move + turn
    must(apply(w, { type: 'suitMove', i: 2, x: 2, y: 2, r: 1 }));
    expect(err(apply(w, { type: 'suitMove', i: 2, x: 0, y: 2 }))).toBe('Another module is in the way');
    must(apply(w, { type: 'suitMove', i: 2, x: 2, y: 3 })); // overlapping only its old place
    expect(suitView(w).grid[2]).toEqual({ m: 'stride_servos', x: 2, y: 3, r: 0 });
    // take
    must(apply(w, { type: 'suitTake', i: 5 }));
    expect(bagCount(w, 'sun_film')).toBe(1);
    expect(err(apply(w, { type: 'suitTake', i: 9 }))).toBe('Nothing there');
    v = suitView(w);
    expect(v.grid.length).toBe(5);
    // switches: everything but cells and pods
    expect(err(apply(w, { type: 'suitToggle', m: 'charge_cell', on: false }))).toBe("That one can't be switched off");
    must(apply(w, { type: 'suitToggle', m: 'thruster_pack', on: false }));
    expect(suitView(w).pack).toBeUndefined();
    must(apply(w, { type: 'suitToggle', m: 'thruster_pack', on: true }));
    expect(suitView(w).pack).toBe('thruster_pack');
  });
});

describe('the Starward Suit: power', () => {
  it('Sun Film makes 1 / AU^2 of its Earth output (x3 at most): Earth, Mars, Pluto, the Sun yard', () => {
    const cases: [string, number][] = [['earth', 1], ['mars', 1 / 1.524 ** 2], ['pluto', 0.02], ['sun', 3]];
    for (const [area, f] of cases) {
      const w = world();
      if (area !== 'earth') enterArea(w, area);
      const s = suit(w, 'starward_suit', ['sun_film', 0, 0]);
      expect(sunFactor(area)).toBeCloseTo(f, 3);
      s.energy = 0;
      stepSeconds(w, 10);
      expect(s.energy).toBeCloseTo(3 * f * 10, 2);
    }
    // the Heliostat Wing has no x3 cap and tracks the sun while you keep still (+25%)
    const w = world();
    enterArea(w, 'sun');
    const s = suit(w, 'starward_suit_mk3', ['heliostat_wing', 0, 0], ['void_cell', 2, 0]);
    expect(wingFactor('sun')).toBeGreaterThan(6);
    s.energy = 0;
    stepSeconds(w, 1);
    expect(s.energy).toBeCloseTo(10 * wingFactor('sun') * 1.25, 1);
  });

  it('reactors feed the buffer, cells add to it (and cannot be switched off); a switched-off reactor makes nothing', () => {
    const w = world();
    const s = suit(w, 'starward_suit', ['fission_cell', 0, 0], ['charge_cell', 2, 0]);
    expect(suitView(w).cap).toBe(350);
    stepSeconds(w, 10);
    expect(s.energy).toBeCloseTo(250, 3);
    stepSeconds(w, 20);
    expect(s.energy).toBe(350);
    expect(err(apply(w, { type: 'suitToggle', m: 'charge_cell', on: false }))).toBe("That one can't be switched off");
    must(apply(w, { type: 'suitToggle', m: 'fission_cell', on: false }));
    s.energy = 50;
    stepSeconds(w, 5);
    expect(s.energy).toBe(50);
    // the cell out: the buffer shrinks back to the frame's
    s.energy = 300;
    must(apply(w, { type: 'suitTake', i: 1 }));
    expect(s.energy).toBe(100);
  });
});

describe('the Starward Suit: air', () => {
  it("Void Life Support seals you on Mars while its air lasts; air out lets thin air in; a habitat refills it, Earth's air slowly", () => {
    const w = world(true);
    enterArea(w, 'mars');
    w.state.tick = 200 * w.db.hz; // outside the dust storm's minute
    const c = cs(w);
    c.hp = 100;
    c.hunger = 100;
    expect(safe(w, 'thin_air')).toBe(false);
    const s = suit(w, 'starward_suit_mk3', ['void_life_support', 0, 0]);
    expect(s.o2).toBe(360); // the first tank comes full (300 + 60 reserve)
    expect(safe(w, 'thin_air')).toBe(true);
    expect(safe(w, 'cold')).toBe(true); // it covers the Pressure Suit
    expect(safe(w, 'radiation')).toBe(false);
    stepSeconds(w, 10);
    expect(s.relied).toBe(true);
    expect(s.o2).toBeCloseTo(350, 1);
    // only the radiation got through (0.5 a second at most; thin air alone is 4)
    expect(100 - c.hp).toBeLessThan(6);
    // out of air: the thin air and the cold come in
    s.o2 = 0;
    expect(safe(w, 'thin_air')).toBe(false);
    c.hp = 100;
    stepSeconds(w, 2);
    expect(100 - c.hp).toBeGreaterThan(10);
    // a habitat refills it fast (20 a second), and no air drains inside
    put(w, 'surface_habitat', [w.state.player.x, w.state.player.z]);
    const hab = w.state.buildings.find((b) => b.id === 'surface_habitat')!;
    w.state.player.x = hab.cx + 2.5;
    w.state.player.z = hab.cz + 2.5;
    stepSeconds(w, 3);
    expect(s.refill).toBe(true);
    expect(s.o2).toBeGreaterThan(35);
    // Earth: slowly (5 a second) wherever there is air
    const e = world();
    const s2 = suit(e, 'starward_suit_mk3', ['void_life_support', 0, 0]);
    s2.o2 = 100;
    stepSeconds(e, 2);
    expect(s2.o2).toBeCloseTo(110, 3);
  });
});

describe('the Starward Suit: the deflector', () => {
  it('recharges from the buffer, soaks hits first, never hazards; waits after a hit; a respawn grace keeps hazards off', () => {
    const w = flatWorld();
    const s = suit(w, 'starward_suit', ['deflector_weave', 0, 0]);
    stepSeconds(w, 10);
    expect(s.shield).toBeCloseTo(60, 5);
    expect(s.energy).toBeCloseTo(10, 3); // 1.5 kJ a point
    const c = cs(w);
    c.hp = 100;
    expect(damagePlayer(w, 20, 'kinetic')).toBe(0);
    expect(s.shield).toBeCloseTo(40, 5);
    expect(damagePlayer(w, 50, 'kinetic')).toBeCloseTo(10, 5);
    expect(c.hp).toBeCloseTo(90, 5);
    expect(s.shield).toBe(0);
    s.shield = 30;
    damagePlayer(w, 5, 'hazard');
    expect(s.shield).toBe(30);
    expect(c.hp).toBeCloseTo(85, 5);
    // no recharge for 3 s after a hit
    s.shield = 0;
    s.energy = 100;
    damagePlayer(w, 1, 'kinetic');
    stepSeconds(w, 2.6);
    expect(s.shield).toBe(0);
    stepSeconds(w, 1);
    expect(s.shield).toBeGreaterThan(0);
    // the respawn grace
    s.spawnGrace = w.state.tick * w.db.dt + 5;
    expect(damagePlayer(w, 5, 'hazard')).toBe(0);
  });
});

describe('the Starward Suit: hazard filters and the EVA kit', () => {
  it('filters stand in for the carried suits while powered (and 5 s after power fails), drawing power only where needed', () => {
    const w = world(true);
    enterArea(w, 'mars');
    w.state.tick = 200 * w.db.hz;
    cs(w).hp = 100;
    expect(safe(w, 'thin_air')).toBe(false);
    const s = suit(w, 'starward_suit', ['pressure_liner', 0, 0], ['radiation_baffle', 1, 0]);
    expect(safe(w, 'thin_air')).toBe(true);
    expect(safe(w, 'cold')).toBe(true);
    expect(safe(w, 'radiation')).toBe(true);
    stepSeconds(w, 2);
    expect(s.energy).toBeCloseTo(100 - 2 * 2.5, 3); // 1 + 1.5 kW on Mars
    // power out: the filters hold GRACE s, then fail
    s.energy = 0.6;
    stepSeconds(w, 1);
    expect(s.filtersOn).toBe(false);
    expect(noted(w, 'Suit power is out: hazard filters fail in 5 s')).toBe(true);
    expect(safe(w, 'thin_air')).toBe(true);
    stepSeconds(w, 5);
    expect(safe(w, 'thin_air')).toBe(false);
    // at home the same filters draw nothing
    const e = world();
    const s2 = suit(e, 'starward_suit', ['pressure_liner', 0, 0], ['heat_sink_array', 1, 0]);
    stepSeconds(e, 5);
    expect(s2.energy).toBe(100);
    // the Heat Sink Array halves heat while powered
    expect(suitResist(e, 'heat')).toBe(0.5);
    const c = cs(e);
    c.hp = 100;
    expect(damagePlayer(e, 10, 'heat')).toBeCloseTo(5, 5);
  });

  it("the Void Shell covers radiation and stops Ceres' micrometeoroids", () => {
    const w = world(true);
    enterArea(w, 'ceres');
    expect(safe(w, 'micrometeoroids')).toBe(false);
    suit(w, 'starward_suit_mk3', ['void_shell', 0, 0]);
    expect(safe(w, 'micrometeoroids')).toBe(true);
    const m = world(true);
    enterArea(m, 'mars');
    suit(m, 'starward_suit_mk3', ['void_shell', 0, 0]);
    expect(safe(m, 'radiation')).toBe(true);
    expect(safe(m, 'thin_air')).toBe(false); // that one is the life support's
  });
});

describe('the Starward Suit: cargo pods', () => {
  it('add backpack slots, and stay on while the backpack needs them', () => {
    const w = flatWorld();
    const base = bagSlots(w);
    suit(w, 'starward_suit', ['cargo_pod', 0, 0]);
    expect(bagSlots(w)).toBe(base + 6);
    debug.give(w, 'pressure_suit', base + 1 - bagUsed(w)); // stack 1: one slot each
    expect(err(apply(w, { type: 'suitTake', i: 0 }))).toBe('That pod holds 6 slots: empty your backpack a little first');
    expect(err(apply(w, { type: 'suitUnwear' }))).toBe('Your cargo pods hold 6 slots: empty your backpack a little first');
    w.state.player.bag['pressure_suit']! -= 1;
    must(apply(w, { type: 'suitTake', i: 0 }));
    expect(bagSlots(w)).toBe(base);
  });
});

describe('the Starward Suit: flight and the dash', () => {
  it('thrust climbs to the ceiling at thrustKW x gfac, a glide comes down at glideKW and lands; heavy worlds cost more', () => {
    const w = flatWorld();
    const s = suit(w, 'starward_suit', ['thruster_pack', 0, 0], ['charge_cell', 2, 0]);
    s.energy = 350;
    must(apply(w, { type: 'suitThrust', on: true }));
    expect(s.fly).toBe('thrust');
    expect(suitCanCross(w, 0, 0)).toBe(true);
    stepSeconds(w, 1);
    expect(s.energy).toBeCloseTo(350 - 30 * gfac('earth'), 3);
    expect(s.alt).toBeGreaterThan(20);
    stepSeconds(w, 4);
    expect(s.alt).toBeLessThanOrEqual(60);
    expect(s.alt).toBeGreaterThan(55);
    must(apply(w, { type: 'suitThrust', on: false }));
    expect(s.fly).toBe('glide');
    const e0 = s.energy;
    stepSeconds(w, 1);
    expect(e0 - s.energy).toBeCloseTo(6, 3);
    stepSeconds(w, 7);
    expect(s.fly).toBeUndefined();
    expect(s.alt).toBe(0);
    expect(suitCanCross(w, 0, 0)).toBe(false);
    // not enough energy for a quarter second of thrust
    s.energy = 5;
    expect(err(apply(w, { type: 'suitThrust', on: true }))).toBe('Not enough suit energy');
    // the Moon is cheap: sqrt(g / 9.81), at least 0.35
    expect(gfac('moon')).toBeCloseTo(Math.sqrt(1.62 / 9.81), 3);
    expect(gfac('jupiter')).toBeCloseTo(Math.sqrt(1.315 / 9.81), 3);
    must(apply(w, { type: 'suitTake', i: 0 }));
    expect(err(apply(w, { type: 'suitThrust', on: true }))).toBe('Fit a thruster pack');
  });

  it('Blink Jets: 60 kJ, 36 studs the way you face, 2.5 s to recharge, stopping at the edge', () => {
    const w = flatWorld();
    const s = suit(w, 'starward_suit', ['blink_jets', 0, 0]);
    expect(err(apply(w, { type: 'suitPulse' }))).toBe('Fit an Arc Collar');
    const r = must(apply(w, { type: 'suitDash', dx: 1, dz: 0 })) as { x: number };
    expect(r.x).toBeCloseTo(12.5 + 36 / w.db.data.config.CELL, 5);
    expect(w.state.player.x).toBeCloseTo(21.5, 5);
    expect(s.energy).toBe(40);
    expect(err(apply(w, { type: 'suitDash', dx: 1, dz: 0 }))).toBe('Recharging');
    stepSeconds(w, 3);
    expect(err(apply(w, { type: 'suitDash', dx: 1, dz: 0 }))).toBe('Not enough suit energy');
    s.energy = 100;
    must(apply(w, { type: 'suitDash', dx: 1, dz: 0 }));
    expect(w.state.player.x).toBeLessThan(24);
    expect(w.state.player.x).toBeGreaterThan(23);
  });

  it('the Vector Drive flies 3-axis in open space, holds station cheaply, and lands only over a deck', () => {
    const w = world();
    enterArea(w, 'sun');
    const s = suit(w, 'starward_suit_mk3', ['vector_drive', 0, 0]);
    must(apply(w, { type: 'suitThrust', on: true }));
    expect(s.fly).toBe('void');
    stepSeconds(w, 1);
    expect(s.energy).toBeCloseTo(400 - 6, 3); // holding: 6 kW
    // out over open space, let go: the dampers hold you
    const M = mapOf(w)!;
    let at: [number, number] | undefined;
    for (let z = 0; z < M.height && !at; z++) for (let x = 0; x < M.width && !at; x++) if (tagsAt(w, x, z).includes('void')) at = [x + 0.5, z + 0.5];
    w.state.player.x = at![0];
    w.state.player.z = at![1];
    must(apply(w, { type: 'suitThrust', on: false }));
    stepSeconds(w, 1);
    expect(s.fly).toBe('void');
    expect(suitCanCross(w, 0, 0)).toBe(true);
  });
});

describe('the Starward Suit: combat modules', () => {
  it('escort drones shoot the nearest hostile from the buffer; the Arc Collar pulses round you', () => {
    const w = flatWorld(true);
    const s = suit(w, 'starward_suit', ['escort_bay', 0, 0], ['arc_collar', 2, 0], ['charge_cell', 4, 0]);
    s.energy = 350;
    const r = spawnAt(w, 'raider', 15.5, 8.5)!;
    const hp0 = r.hp;
    stepSeconds(w, 1.2);
    expect(r.hp).toBeLessThan(hp0);
    expect(s.engaged).toBe(true);
    const e0 = s.energy;
    const hp1 = r.hp;
    const p = must(apply(w, { type: 'suitPulse' })) as { hit: number };
    expect(p.hit).toBe(1);
    expect(r.hp).toBeLessThan(hp1);
    expect(e0 - s.energy).toBeCloseTo(80, 5);
    expect(err(apply(w, { type: 'suitPulse' }))).toBe('Recharging');
  });
});

describe('the Starward Suit: Recall Beacon and Lifeline Burner', () => {
  it('recall: 300 kJ, stand still 3 s, then home to the landing spot; moving interrupts it', () => {
    const w = flatWorld();
    const s = suit(w, 'starward_suit', ['recall_beacon', 0, 0], ['charge_cell', 1, 0]);
    w.state.player.x = 20.5;
    w.state.player.z = 12.5;
    expect(err(apply(w, { type: 'suitRecall' }))).toBe('Needs 300 kJ of suit energy');
    s.energy = 350;
    must(apply(w, { type: 'suitRecall' }));
    expect(err(apply(w, { type: 'suitRecall' }))).toBe('Already recalling');
    stepSeconds(w, 3.2);
    expect(noted(w, 'Recall Beacon: home')).toBe(true);
    const st = w.state.buildings.find((b) => b.id === 'storehouse')!;
    expect(w.state.player.x).toBeCloseTo(st.cx + 1.5, 5);
    expect(w.state.player.z).toBeCloseTo(st.cz + 4.5, 5);
    expect(s.energy).toBeCloseTo(50, 3);
    expect(err(apply(w, { type: 'suitRecall' }))).toMatch(/^Recharging: \d+ s$/);
    // moving more than 8 studs breaks the channel
    const v = flatWorld();
    const s2 = suit(v, 'starward_suit', ['recall_beacon', 0, 0], ['charge_cell', 1, 0]);
    s2.energy = 350;
    must(apply(v, { type: 'suitRecall' }));
    stepSeconds(v, 1);
    v.state.player.x += 3;
    stepSeconds(v, 3);
    expect(noted(v, 'Recall interrupted')).toBe(true);
    expect(v.state.player.x).toBeCloseTo(15.5, 5);
    expect(s2.energy).toBe(350);
  });

  it('the Lifeline Burner: a manual burn after 1.5 s; an automatic one when you step off a Venus deck or run out of air', () => {
    const w = world();
    enterArea(w, 'venus');
    const s = suit(w, 'starward_suit_mk3', ['lifeline_burner', 0, 0]);
    must(apply(w, { type: 'suitLifeline' }));
    expect(err(apply(w, { type: 'suitLifeline' }))).toBe('Already burning');
    stepSeconds(w, 2);
    expect(noted(w, 'Lifeline Burner (burn): back to')).toBe(true);
    expect(err(apply(w, { type: 'suitLifeline' }))).toMatch(/^Lifeline Burner recharging: \d+ s$/);
    // off the deck with nothing under you: it fires by itself (once charged)
    const v = world();
    enterArea(v, 'venus');
    suit(v, 'starward_suit_mk3', ['lifeline_burner', 0, 0]);
    v.state.player.x = 2.5;
    v.state.player.z = 2.5;
    expect(tagsAt(v, 2, 2)).toContain('void');
    stepSeconds(v, 0.2);
    expect(v.state.space!.suit!.fly).toBe('fall'); // nothing under you
    stepSeconds(v, 1.4);
    expect(noted(v, 'Lifeline Burner (lost footing): back to')).toBe(true);
    const p = v.state.player;
    expect(tagsAt(v, Math.floor(p.x), Math.floor(p.z))).not.toContain('void');
    expect(v.state.space!.suit!.fly).toBeUndefined();
    // no burner: the fall ends in a black-out (the furnace below the deck, then the world's floor)
    const f = world(true);
    enterArea(f, 'venus');
    suit(f, 'starward_suit_mk3');
    f.state.player.x = 2.5;
    f.state.player.z = 2.5;
    stepSeconds(f, 4);
    expect(cs(f).deadUntil).toBeDefined();
    // out of air on Mars
    const m = world(true);
    enterArea(m, 'mars');
    m.state.tick = 200 * m.db.hz;
    cs(m).hp = 100;
    const s3 = suit(m, 'starward_suit_mk3', ['void_life_support', 0, 0], ['lifeline_burner', 2, 0]);
    m.state.player.x += 6;
    s3.o2 = 0;
    stepSeconds(m, 1.2);
    expect(noted(m, 'Lifeline Burner (out of air): back to the landing site')).toBe(true);
    void s;
  });
});

describe('the Starward Suit: the Bot Cradle and the sounder', () => {
  it('personal bots build a ghost near you from the backpack', () => {
    const w = flatWorld();
    w.state.story.flags['construction'] = true;
    const s = suit(w, 'starward_suit', ['bot_cradle', 0, 0]);
    debug.give(w, 'wooden_chest', 1);
    must(apply(w, { type: 'ghost', id: 'wooden_chest', cx: 15, cz: 8, rot: 0 }));
    stepSeconds(w, 3);
    expect(w.state.buildings.some((b) => b.id === 'wooden_chest' && b.cx === 15 && b.cz === 8)).toBe(true);
    expect(bagCount(w, 'wooden_chest')).toBe(0);
    expect(s.energy).toBeLessThanOrEqual(85);
  });

  it('the Deposit Sounder pings what is near (60 kJ, 12 s)', () => {
    const w = world();
    const s = suit(w, 'starward_suit', ['deposit_sounder', 0, 0]);
    const r = must(apply(w, { type: 'suitPing' })) as { found: number; cd: number };
    expect(r.cd).toBe(12);
    expect(r.found).toBe(suitView(w).marks.length);
    expect(s.energy).toBe(40);
    expect(err(apply(w, { type: 'suitPing' }))).toBe('Recharging');
  });
});

describe('the Starward Suit: the save', () => {
  it('round-trips the suit and runs on tick for tick; a save without one loads with no suit', () => {
    const w = world();
    const s = suit(w, 'starward_suit_mk2', ['thruster_pack', 0, 0], ['sun_film', 2, 0], ['deflector_weave', 3, 0], ['escort_bay', 5, 0]);
    must(apply(w, { type: 'suitThrust', on: true }));
    stepSeconds(w, 2);
    const back = loadFromJson(saveToJson(w));
    expect(back.state.space!.suit).toEqual(s);
    stepSeconds(w, 5);
    stepSeconds(back, 5);
    expect(back.state.space!.suit).toEqual(w.state.space!.suit);
    expect(suitView(back).cap).toBe(suitView(w).cap);
    const old = world();
    const o = loadFromJson(saveToJson(old));
    expect(o.state.space?.suit).toBeUndefined();
    expect(suitView(o).chassis).toBeUndefined();
    expect(suitResist(o, 'heat')).toBe(1);
    stepSeconds(o, 1);
  });
});
