// Combat on every world (space part 2): the creature loop runs on whatever area the player is in; bosses wait at their
// landmarks on their own areas (the Moon's Custodian at moon_base, a planet's bosses at its landmarks, Corve and
// Halden at their Earth regions' landmarks); a planet chapter's units come to the player on that planet only; you
// black out and wake on the area you fell on (Travel.respawnPoint); saves keep all of it.
import { describe, expect, it } from 'vitest';
import {
  apply, areaLandmarks, arrivalCell, bossAlive, combatView, countMinions, createWorld, damagePlayer, debug, defeatHere,
  deserialize, drainEvents, enterArea, mapOf, serialize, step, stepSeconds, tracked, type CreatureState, type World,
} from '../src/sim/index';
import { must } from './helpers';

function world(seed = 41): World {
  const w = createWorld({ seed, settings: { storms: false } });
  w.state.combat!.creatures = [];
  return w;
}

function at(w: World, x: number, z: number): void {
  w.state.player.x = x;
  w.state.player.z = z;
}

/** Steps whole seconds with the player kept alive and fed (the planets' hazards hurt outdoors). */
function live(w: World, s: number): void {
  for (let i = 0; i < s; i++) {
    debug.vitals(w, 100, 100);
    stepSeconds(w, 1);
  }
}

function landmark(w: World, area: string, id: string): [number, number] {
  const l = areaLandmarks(w, area).find((x) => x.id === id)!;
  return [l.cx, l.cz];
}

function prog(w: World, ch: string, id: string): number {
  const c = w.db.chapters.get(ch)!;
  const i = c.objectives.findIndex((o) => o.kind === 'defeat' && o.id === id);
  if (w.state.story.done[ch]) return c.objectives[i]!.n ?? 1;
  return w.state.story.tracks[c.track ?? 'main']!.prog[i] ?? 0;
}

/** Swings at a creature until it dies, the player beside it and kept alive; at most `max` swings. */
function kill(w: World, c: CreatureState, max = 400): void {
  debug.give(w, 'steel_sword', 1);
  for (let n = 0; c.hp > 0 && n < max; n++) {
    debug.vitals(w, 100, 100);
    at(w, c.x + 0.6, c.z);
    apply(w, { type: 'attack', id: c.id });
    step(w, 3);
  }
  expect(c.hp).toBeLessThanOrEqual(0);
}

const hostileOn = (w: World, world: string) => w.state.combat!.creatures.filter((c) => c.world === world && (c.hostile || c.boss) && c.hp > 0);

describe('bosses at their landmarks on their own worlds', () => {
  it("9.3: the Custodian waits at moon_base on the Moon (not at home); its defeat counts", () => {
    const w = world();
    must(debug.chapter(w, '9.3'));
    expect(tracked(w, w.db.chapters.get('9.3')!, w.db.chapters.get('9.3')!.objectives.find((o) => o.kind === 'defeat')!)).toBe(true);
    live(w, 12);
    expect(bossAlive(w, 'custodian')).toBeUndefined(); // the player is at home: it waits for them on the Moon
    expect(hostileOn(w, 'earth').filter((c) => c.boss)).toEqual([]);
    enterArea(w, 'moon');
    drainEvents(w);
    live(w, 6);
    const b = bossAlive(w, 'custodian')!;
    expect(b).toBeDefined();
    expect(b.world).toBe('moon');
    expect(b.waiting).toBe(true);
    const [mx, mz] = landmark(w, 'moon', 'moon_base');
    expect(Math.hypot(b.x - mx, b.z - mz)).toBeLessThan(14);
    expect(drainEvents(w).some((e) => e.type === 'boss' && e.id === 'custodian' && e.on)).toBe(true);
    // the boss bar and the creature list show it on the Moon
    at(w, b.x + 3, b.z);
    live(w, 1);
    expect(b.waiting).toBe(false);
    expect(combatView(w).creatures.some((c) => c.id === b.id)).toBe(true);
    b.hp = 30;
    b.shield = null;
    kill(w, b);
    expect(prog(w, '9.3', 'custodian')).toBe(1);
    expect(bossAlive(w, 'custodian')).toBeUndefined();
    live(w, 12);
    expect(bossAlive(w, 'custodian')).toBeUndefined(); // not doubled once beaten
  });

  it('a planet boss appears on its planet only; elsewhere it waits, out of the fight and out of view', () => {
    const w = world();
    must(debug.chapter(w, 'mars.4'));
    live(w, 12);
    expect(bossAlive(w, 'dust_shepherd')).toBeUndefined();
    enterArea(w, 'venus');
    live(w, 12);
    expect(bossAlive(w, 'dust_shepherd')).toBeUndefined();
    expect(hostileOn(w, 'venus')).toEqual([]); // mars.4's wardens come on Mars, not Venus
    enterArea(w, 'mars');
    live(w, 6);
    const b = bossAlive(w, 'dust_shepherd')!;
    expect(b.world).toBe('mars');
    const [lx, lz] = landmark(w, 'mars', 'marineris_rim');
    expect(Math.hypot(b.x - lx, b.z - lz)).toBeLessThan(42);
    // leave: it stays where it is, does nothing, and is not drawn
    const pos = [b.x, b.z, b.hp];
    enterArea(w, 'earth');
    live(w, 20);
    expect([b.x, b.z, b.hp]).toEqual(pos);
    expect(combatView(w).creatures.some((c) => c.id === b.id)).toBe(false);
    expect(combatView(w).boss).toBeUndefined();
  });

  it("Corve waits at the Island Keep in Cinderkeep; an old save's stand-in Corve at home leaves for it", () => {
    const w = world();
    must(debug.chapter(w, '5.2'));
    expect(bossAlive(w, 'corve')).toBeUndefined();
    // a space-part-1 save: Corve at his stand-in site on the home map
    const site = w.state.combat!.sites['island_palace']!;
    must(debug.spawn(w, 'corve', site[0], site[1]));
    expect(bossAlive(w, 'corve')!.world).toBe('earth');
    live(w, 6);
    expect(bossAlive(w, 'corve')).toBeUndefined();
    enterArea(w, 'cinderkeep');
    live(w, 6);
    const b = bossAlive(w, 'corve')!;
    expect(b.world).toBe('cinderkeep');
    const [lx, lz] = landmark(w, 'cinderkeep', 'island_palace');
    expect(Math.hypot(b.x - lx, b.z - lz)).toBeLessThan(42);
  });

  it('a boss with no landmark (Wynn in the air) comes to the player wherever they are', () => {
    const w = world();
    enterArea(w, 'america');
    must(debug.chapter(w, '6.3'));
    live(w, 1);
    const b = bossAlive(w, 'wynn_air')!;
    expect(b.world).toBe('america');
  });
});

describe('units of a planet chapter', () => {
  it('mars.2: Harvester Crawlers come to the player on Mars while the objective is open, and every kill counts', () => {
    const w = world();
    must(debug.chapter(w, 'mars.2'));
    expect(defeatHere(w, 'mars', 'harvester_crawler')).toBe(true);
    live(w, 30);
    // nothing hostile from a planet chapter at home
    expect(hostileOn(w, 'earth').filter((c) => c.minion)).toEqual([]);
    enterArea(w, 'mars');
    live(w, 6);
    expect(countMinions(w, 'harvester_crawler', 'mars')).toBe(1);
    live(w, 30);
    // one player: at most min(left, 2 + 1) at a time
    expect(countMinions(w, 'harvester_crawler', 'mars')).toBe(3);
    for (const c of hostileOn(w, 'mars')) expect(c.world).toBe('mars');
    let n = 0;
    while (prog(w, 'mars.2', 'harvester_crawler') < 3 && n++ < 10) {
      const c = hostileOn(w, 'mars').find((x) => x.kind === 'harvester_crawler');
      if (c) kill(w, c);
      else live(w, 6);
    }
    expect(prog(w, 'mars.2', 'harvester_crawler')).toBe(3);
    for (const c of hostileOn(w, 'mars')) if (c.kind === 'harvester_crawler') kill(w, c);
    live(w, 30);
    expect(countMinions(w, 'harvester_crawler', 'mars')).toBe(0); // the objective is done: no more come
  });

  it('a planet chapter sends nothing to the home area, nor lions or prey to the planets', () => {
    const w = world(7);
    must(debug.chapter(w, 'neptune.3'));
    debug.setClock(w, 22);
    at(w, 2, 2);
    live(w, 60);
    expect(hostileOn(w, 'earth').filter((c) => c.minion || c.boss)).toEqual([]);
    enterArea(w, 'neptune');
    w.state.combat!.creatures = w.state.combat!.creatures.filter((c) => c.world === 'neptune');
    live(w, 60);
    const kinds = new Set(w.state.combat!.creatures.map((c) => c.kind));
    expect(kinds.has('lion') || kinds.has('deer') || kinds.has('boar') || kinds.has('raider')).toBe(false);
    expect(countMinions(w, undefined, 'neptune')).toBeGreaterThan(0);
  });

  it('lions come out at night on the other Earth regions too, and slip away at dawn', () => {
    const w = world(9);
    enterArea(w, 'amazon');
    debug.setClock(w, 22);
    live(w, 30);
    const lions = w.state.combat!.creatures.filter((c) => c.kind === 'lion');
    expect(lions.length).toBeGreaterThan(0);
    for (const l of lions) expect(l.world).toBe('amazon');
    debug.setClock(w, 8);
    live(w, 7);
    expect(w.state.combat!.creatures.filter((c) => c.kind === 'lion')).toEqual([]);
  });
});

describe('fighting off Earth', () => {
  it('on Mars: a swing hits a Warden there; you black out and wake at the landing site, then beside a shelter', () => {
    const w = world();
    enterArea(w, 'mars');
    const p = w.state.player;
    const id = must(debug.spawn(w, 'warden', p.x + 2, p.z));
    const c = w.state.combat!.creatures.find((x) => x.id === id)!;
    expect(c.world).toBe('mars');
    debug.give(w, 'steel_sword', 1);
    at(w, c.x + 0.6, c.z);
    drainEvents(w);
    must(apply(w, { type: 'attack', id: c.id }));
    expect(drainEvents(w).some((e) => e.type === 'hit' && e.id === c.id)).toBe(true);
    // it hits back on Mars
    debug.vitals(w, 100, 100);
    const hp0 = w.state.combat!.hp;
    for (let i = 0; i < 40 && w.state.combat!.hp >= hp0; i++) {
      at(w, c.x + 0.6, c.z);
      step(w);
    }
    expect(w.state.combat!.hp).toBeLessThan(hp0);
    w.state.combat!.creatures = [];
    damagePlayer(w, 1000);
    expect(w.state.combat!.deadUntil).toBeDefined();
    stepSeconds(w, 6);
    expect(w.state.combat!.deadUntil).toBeUndefined();
    expect(p.world).toBe('mars');
    const land = arrivalCell(w, 'mars', 'land');
    expect([p.x, p.z]).toEqual(land);
    // a habitat is a respawn point: (its depth x 2 + 6) studs in front of its centre
    w.state.settings.enforceReach = false;
    debug.give(w, 'surface_habitat', 1);
    const M = mapOf(w)!;
    let placed = false;
    for (let r = 2; r < 40 && !placed; r++) {
      for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]] as const) {
        const res = apply(w, { type: 'place', id: 'surface_habitat', cx: Math.floor(land[0]) + dx, cz: Math.floor(land[1]) + dz, rot: 0 });
        if (res.ok) {
          placed = true;
          break;
        }
      }
    }
    expect(placed).toBe(true);
    const hab = w.state.buildings.find((b) => b.id === 'surface_habitat')!;
    damagePlayer(w, 1000);
    stepSeconds(w, 6);
    const d = w.db.buildings.get('surface_habitat')!;
    expect(p.world).toBe('mars');
    expect(p.x).toBeCloseTo(hab.cx + d.size[0] / 2, 5);
    expect(p.z).toBeCloseTo(Math.min(hab.cz + d.size[1] / 2 + (d.size[1] * 2 + 6) / w.db.data.config.CELL, M.height - 0.5), 5);
  });

  it('on a region of Earth you wake at that region\'s spawn, not at home', () => {
    const w = world();
    enterArea(w, 'india');
    damagePlayer(w, 1000);
    stepSeconds(w, 6);
    expect(w.state.player.world).toBe('india');
    expect([w.state.player.x, w.state.player.z]).toEqual(arrivalCell(w, 'india', 'land'));
  });

  it('a decoy beacon thrown on Mars pulls robots on Mars only, and is gone when the player leaves', () => {
    const w = world();
    enterArea(w, 'mars');
    const p = w.state.player;
    const id = must(debug.spawn(w, 'warden', p.x + 4, p.z));
    const c = w.state.combat!.creatures.find((x) => x.id === id)!;
    debug.give(w, 'decoy_beacon', 1);
    const [dx, dz] = [c.x + 3, c.z];
    must(apply(w, { type: 'throw', item: 'decoy_beacon', x: dx, z: dz }));
    expect(w.state.combat!.decoys[0]!.world).toBe('mars');
    step(w);
    expect(c.goal).toEqual([dx, dz]);
    enterArea(w, 'earth');
    step(w);
    expect(w.state.combat!.decoys).toEqual([]);
  });
});

describe('saves', () => {
  it('a fight on Mars saves and loads: the boss, its units and the player play on the same', () => {
    const w = world();
    must(debug.chapter(w, 'mars.4'));
    enterArea(w, 'mars');
    live(w, 18);
    expect(bossAlive(w, 'dust_shepherd')).toBeDefined();
    expect(countMinions(w, 'warden', 'mars')).toBeGreaterThan(0);
    const b = deserialize(serialize(w));
    expect(JSON.stringify(b.state.combat)).toBe(JSON.stringify(w.state.combat));
    live(w, 20);
    live(b, 20);
    expect(JSON.stringify(b.state.combat)).toBe(JSON.stringify(w.state.combat));
    expect(b.state.player.world).toBe('mars');
  });

  it('the same seed plays the same fight on another world', () => {
    const run = () => {
      const w = world(13);
      must(debug.chapter(w, 'ceres.3'));
      enterArea(w, 'ceres');
      live(w, 60);
      return JSON.stringify(w.state.combat);
    };
    expect(run()).toBe(run());
  });
});
