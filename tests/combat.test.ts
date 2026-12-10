// Survival and combat (src/sim/combat.ts, creatures.ts, defenses.ts, statues.ts): vitals, eating, armour, blacking
// out, swings and throws, wildlife, raids against walls and towers, defences, bosses with telegraphs / phases /
// shields, statues and revival, the stone pulse, expansion units, the story's combat objectives, determinism.
import { describe, expect, it } from 'vitest';
import {
  apply, bossAlive, combatView, createWorld, damageCreature, debug, deserialize, drainEvents, enemyDef, getBuilding, hangarOf, insert, isStone, mods, repairCost,
  nextStep, serialize, spawnPoint, standingStatues, step, stepSeconds, type CreatureState, type SimEvent, type World,
} from '../src/sim/index';
import { build, flat, must } from './helpers';

/** A flat 40 x 40 world with the storehouse at (2, 2), story and storms off, no wildlife yet. */
function arena(opts: { difficulty?: string; story?: boolean } = {}): World {
  const w = createWorld({
    map: flat(40, 40), storehouse: [2, 2], ...(opts.difficulty ? { difficulty: opts.difficulty } : {}),
    settings: { story: opts.story ?? false, storms: false },
  });
  w.state.combat!.creatures = [];
  return w;
}

function events<T extends SimEvent['type']>(w: World, type: T): Extract<SimEvent, { type: T }>[] {
  return drainEvents(w).filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
}

function spawn(w: World, kind: string, x: number, z: number): CreatureState {
  const id = must(debug.spawn(w, kind, x, z));
  return w.state.combat!.creatures.find((c) => c.id === id)!;
}

function at(w: World, x: number, z: number): void {
  w.state.player.x = x;
  w.state.player.z = z;
}

/** Swings at a creature until it dies (stepping beside it each time), at most `max` swings. */
function kill(w: World, c: CreatureState, max = 200): number {
  let n = 0;
  while (c.hp > 0 && n++ < max) {
    at(w, c.x + 0.6, c.z);
    apply(w, { type: 'attack', id: c.id });
    step(w, 3);
  }
  return n;
}

describe('vitals', () => {
  it('hunger drains 1/9 a second (half on Easy), starving hurts, a full belly heals', () => {
    const w = arena();
    const c = w.state.combat!;
    expect([c.hp, c.hunger]).toEqual([100, 100]);
    stepSeconds(w, 9);
    expect(c.hunger).toBeCloseTo(99, 6);
    debug.vitals(w, 50, 0);
    stepSeconds(w, 3);
    expect(c.hp).toBe(47);
    debug.vitals(w, 80, 90);
    stepSeconds(w, 4);
    expect(c.hp).toBe(82);
    const easy = arena({ difficulty: 'easy' });
    stepSeconds(easy, 18);
    expect(easy.state.combat!.hunger).toBeCloseTo(99, 6);
  });

  it('eating fills hunger (Easy fills 50% more), medicine and meals heal, only food and medicine can be used', () => {
    const w = arena();
    debug.give(w, 'berries', 1);
    debug.give(w, 'cooked_meat', 1);
    debug.give(w, 'herbal_salve', 1);
    debug.vitals(w, 50, 50);
    expect(must(apply(w, { type: 'use', item: 'berries' }) as never)).toEqual({ food: 8, heal: 0 });
    expect(w.state.combat!.hunger).toBe(58);
    must(apply(w, { type: 'use', item: 'cooked_meat' }));
    expect([w.state.combat!.hp, w.state.combat!.hunger]).toEqual([60, 88]);
    must(apply(w, { type: 'use', item: 'herbal_salve' }));
    expect(w.state.combat!.hp).toBe(100);
    expect(apply(w, { type: 'use', item: 'berries' }).ok).toBe(false); // none left
    debug.give(w, 'wood', 1);
    expect(apply(w, { type: 'use', item: 'wood' }).ok).toBe(false);
    const easy = arena({ difficulty: 'easy' });
    debug.give(easy, 'berries', 1);
    debug.vitals(easy, 100, 50);
    must(apply(easy, { type: 'use', item: 'berries' }));
    expect(easy.state.combat!.hunger).toBe(62);
  });

  it('a worn outfit softens kinetic hits only while it is in the backpack; heat goes through', () => {
    const w = arena();
    expect(apply(w, { type: 'wear', item: 'hide_wraps' }).ok).toBe(false); // none carried
    debug.give(w, 'hide_wraps', 1);
    must(apply(w, { type: 'wear', item: 'hide_wraps' }));
    expect(debug.hurt(w, 20)).toBeCloseTo(17, 9);
    expect(debug.hurt(w, 20, 'heat')).toBe(20);
    delete w.state.player.bag['hide_wraps'];
    expect(debug.hurt(w, 20)).toBe(20);
    expect(combatView(w).armor).toBe(0);
  });

  it('blacking out: hunger back to 50, no moving, and after 5 s the player wakes at the clearing with full health', () => {
    const w = arena();
    at(w, 20, 20);
    debug.vitals(w, 5, 10);
    drainEvents(w);
    debug.hurt(w, 10);
    expect(events(w, 'died').length).toBe(1);
    expect(w.state.combat!.hunger).toBe(50);
    expect(apply(w, { type: 'movePlayer', x: 21, z: 21 }).ok).toBe(false);
    expect(apply(w, { type: 'attack', id: 1 }).ok).toBe(false);
    stepSeconds(w, 5);
    expect(w.state.combat!.deadUntil).toBeUndefined();
    expect(w.state.combat!.hp).toBe(100);
    expect([w.state.player.x, w.state.player.z]).toEqual(spawnPoint(w));
  });
});

describe('fighting', () => {
  it('a swing uses the best carried weapon within reach, 0.55 s apart; the hunter takes the drops', () => {
    const w = arena();
    at(w, 20, 20);
    const deer = spawn(w, 'deer', 21, 20);
    expect(apply(w, { type: 'attack', id: deer.id }).ok).toBe(true); // fists: 6
    expect(deer.hp).toBe(24);
    expect(apply(w, { type: 'attack', id: deer.id })).toEqual({ ok: false, error: 'Too fast' });
    debug.give(w, 'stone_spear', 1);
    debug.give(w, 'stone_axe', 1);
    step(w, 3);
    at(w, deer.x + 0.5, deer.z);
    const r = must(apply(w, { type: 'attack', id: deer.id }) as never) as { dmg: number; item: string };
    expect([r.dmg, r.item]).toEqual([22, 'stone_spear']);
    expect(deer.fleeUntil).toBeGreaterThan(w.state.tick); // prey run when hit
    at(w, deer.x + 5, deer.z);
    expect(apply(w, { type: 'attack', id: deer.id })).toEqual({ ok: false, error: 'Too far' });
    drainEvents(w);
    kill(w, deer);
    expect(events(w, 'kill').map((e) => e.kind)).toEqual(['deer']);
    expect(w.state.player.bag['raw_meat']).toBe(2);
    expect(w.state.player.bag['hide']).toBe(1);
  });

  it('a bomb hits everything within 12 studs of where it lands, up to 60 studs away', () => {
    const w = arena();
    at(w, 10, 10);
    const a = spawn(w, 'raider', 16, 10);
    const b = spawn(w, 'raider', 17.5, 11);
    const far = spawn(w, 'raider', 22, 10);
    debug.give(w, 'bomb', 2);
    expect(apply(w, { type: 'throw', item: 'bomb', x: 30, z: 10 }).ok).toBe(false); // 80 studs
    must(apply(w, { type: 'throw', item: 'bomb', x: 16.5, z: 10 }));
    expect([a.hp, b.hp, far.hp]).toEqual([25, 25, 70]);
    expect(w.state.player.bag['bomb']).toBe(1);
    expect(apply(w, { type: 'throw', item: 'stone', x: 12, z: 10 }).ok).toBe(false);
  });

  it('a lion goes for the player and bites; at dawn the lions slip away with nothing to show', () => {
    const w = arena();
    debug.setClock(w, 22);
    at(w, 20, 20);
    const lion = spawn(w, 'lion', 26, 20);
    stepSeconds(w, 4);
    expect(w.state.combat!.hp).toBeLessThan(100);
    lion.hitByPlayer = true;
    debug.setClock(w, 9);
    drainEvents(w);
    stepSeconds(w, 6);
    const k = events(w, 'kill');
    expect(k.find((e) => e.kind === 'lion')?.fled).toBe(true);
    expect(w.state.player.bag['fur']).toBeUndefined();
  });

  it('wildlife: up to 10 deer and boar, one every 6 s, the same for the same seed', () => {
    const run = () => {
      const w = arena();
      stepSeconds(w, 90);
      return w.state.combat!.creatures.map((c) => `${c.kind}@${c.x.toFixed(3)},${c.z.toFixed(3)}`);
    };
    const a = run();
    expect(a.length).toBe(10);
    expect(a.every((s) => s.startsWith('deer') || s.startsWith('boar'))).toBe(true);
    expect(run()).toEqual(a);
  });

  it('a Clinic heals the player near it for real', () => {
    const w = arena();
    build(w, 'clinic', 18, 18);
    at(w, 20, 22);
    debug.vitals(w, 50, 50);
    stepSeconds(w, 4);
    expect(w.state.combat!.hp).toBe(58);
  });

  it('People actives: Spear Wall halves hits, Triage heals fully, a damage active hits enemies near the player', () => {
    const w = arena();
    for (const id of ['tull', 'elodie', 'orlo']) must(debug.recruit(w, id));
    must(apply(w, { type: 'ability', id: 'tull' }));
    expect(debug.hurt(w, 20)).toBe(10);
    must(apply(w, { type: 'ability', id: 'elodie' }));
    expect(w.state.combat!.hp).toBe(combatView(w).maxHp); // max health counts the crew's health perks
    at(w, 20, 20);
    const r = spawn(w, 'raider', 21, 20);
    must(apply(w, { type: 'ability', id: 'orlo' }));
    expect(r.hp).toBeCloseTo(70 - 50 * (1 + (mods(w)['combat'] ?? 0)), 9); // Tonfa Rush 50, + the combat perks
  });
});

describe('defence', () => {
  it('a palisade wall stops raiders; without it they reach the player and hit', () => {
    const run = (wall: boolean) => {
      const w = arena();
      if (wall) for (let z = 0; z < 40; z++) build(w, 'palisade', 25, z);
      at(w, 20, 20);
      const r = spawn(w, 'raider', 30, 20);
      stepSeconds(w, 10);
      return { x: r.x, hp: w.state.combat!.hp };
    };
    const open = run(false);
    expect(open.hp).toBeLessThan(100);
    const walled = run(true);
    expect(walled.x).toBeGreaterThan(25.5);
    expect(walled.hp).toBe(100);
  });

  it('a Watchtower shoots the nearest hostile every 1.5 s for 25', () => {
    const w = arena();
    build(w, 'watchtower', 10, 10);
    at(w, 2, 30);
    const r = spawn(w, 'raider', 20, 11);
    r.home = [20, 11];
    drainEvents(w);
    stepSeconds(w, 1.6);
    expect(r.hp).toBe(45);
    expect(events(w, 'shot').some((e) => e.style === 'tower')).toBe(true);
    stepSeconds(w, 3.4);
    expect(w.state.combat!.creatures.includes(r)).toBe(false);
  });

  it('an EMP mine needs no power: it blasts robots in reach, stuns them, and re-arms with a battery', () => {
    const w = arena();
    const mine = build(w, 'emp_mine', 20, 20);
    at(w, 2, 38);
    const warden = spawn(w, 'warden', 22, 20.5);
    step(w, 1);
    expect(warden.hp).toBe(180 - 40);
    expect(warden.stunUntil).toBeGreaterThan(w.state.tick);
    expect(combatView(w).creatures.find((c) => c.id === warden.id)!.stunned).toBe(true);
    const s = w.state.combat!.defs[mine]!;
    expect(s.spent).toBe(true);
    stepSeconds(w, 31);
    expect(s.attr).toBe('no_battery');
    debug.give(w, 'battery', 1);
    must(apply(w, { type: 'rearm', uid: mine }));
    expect(s.spent).toBe(false);
  });

  it('a coilgun fires slugs from its own slots first, then the store; out of ammo it says so', () => {
    const w = arena();
    build(w, 'steam_engine', 10, 10);
    const engine = w.state.buildings.find((b) => b.id === 'steam_engine')!;
    debug.give(w, 'wood', 20);
    must(insert(w, engine.uid, 'wood', 20));
    const gun = build(w, 'coilgun_turret', 13, 10);
    debug.give(w, 'coil_slug', 1);
    must(insert(w, gun, 'coil_slug', 1));
    debug.addToStore(w, 'coil_slug', 1);
    at(w, 2, 38);
    const r = spawn(w, 'lithic_sentinel', 30, 11);
    r.home = [30, 11];
    const hit = 90 * (enemyDef(w, 'lithic_sentinel')!.resist?.['kinetic'] ?? 1);
    stepSeconds(w, 0.4);
    expect(getBuilding(w, gun)!.inp['coil_slug']).toBeUndefined();
    expect(r.hp).toBeCloseTo(1800 - hit, 6);
    stepSeconds(w, 3.2);
    expect(w.state.stores['earth']!['coil_slug']).toBeUndefined();
    stepSeconds(w, 3.2);
    expect(w.state.combat!.defs[gun]!.attr).toBe('no_ammo');
    expect(r.hp).toBeCloseTo(1800 - 2 * hit, 6);
  });

  it('a raid objective sends raiders marching on the camp, and every raider down counts', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    must(debug.chapter(w, '3.1'));
    drainEvents(w);
    stepSeconds(w, 6);
    expect(events(w, 'raid').length).toBe(1);
    const raiders = w.state.combat!.creatures.filter((c) => c.raid);
    expect(raiders.length).toBe(3);
    for (const r of raiders) damageCreature(w, r, 1000, 'tower');
    const i = w.db.chapters.get('3.1')!.objectives.findIndex((o) => o.kind === 'defeat');
    expect(w.state.story.tracks['main']!.prog[i]).toBe(3);
  });
});

describe('bosses', () => {
  it('Orrin waits at his trial ground, wakes when the player comes, telegraphs, and his defeat ends the objective', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    drainEvents(w);
    must(debug.chapter(w, '2.8'));
    expect(events(w, 'boss').map((e) => [e.id, e.on])).toEqual([['orrin', true]]);
    const o = bossAlive(w, 'orrin')!;
    expect(o.waiting).toBe(true);
    expect(nextStep(w)).toBeDefined();
    const site = w.state.combat!.sites['arena']!;
    expect(Math.hypot(o.x - site[0], o.z - site[1])).toBeLessThan(3);
    stepSeconds(w, 5);
    expect(o.waiting).toBe(true); // the player is at the camp
    at(w, o.x + 3, o.z);
    stepSeconds(w, 1);
    expect(o.waiting).toBe(false);
    stepSeconds(w, 4);
    const tel = events(w, 'telegraph');
    expect(tel.length).toBeGreaterThan(0);
    // a clay bomb staggers him (x2 while another is carried)
    debug.give(w, 'bomb', 2);
    const before = o.hp;
    at(w, o.x + 2, o.z);
    must(apply(w, { type: 'throw', item: 'bomb', x: o.x, z: o.z }));
    expect(before - o.hp).toBe(90);
    debug.give(w, 'steel_sword', 1);
    for (let i = 0; i < 400 && o.hp > 0; i++) {
      debug.vitals(w, 100, 100);
      at(w, o.x + 1.5, o.z);
      apply(w, { type: 'attack', id: o.id });
      step(w, 3);
    }
    expect(o.hp).toBeLessThanOrEqual(0);
    expect(o.phase).toBe(2);
    const i = w.db.chapters.get('2.8')!.objectives.findIndex((x) => x.kind === 'defeat');
    expect(w.state.story.tracks['main']!.prog[i]).toBe(1);
    expect(bossAlive(w, 'orrin')).toBeUndefined();
  });

  it("Søren's guard soaks 85% until a taser carried into the swing breaks it (and is used up)", () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    must(debug.chapter(w, '3.6'));
    const s = bossAlive(w, 'soren')!;
    s.hp = s.max * 0.5 - 1;
    at(w, s.x + 1.5, s.z);
    step(w);
    expect(s.shield?.breakWith).toBe('taser');
    debug.give(w, 'stone_spear', 1);
    const h0 = s.hp;
    at(w, s.x + 1.5, s.z);
    must(apply(w, { type: 'attack', id: s.id }));
    expect(h0 - s.hp).toBeCloseTo(22 * 0.15, 6);
    debug.give(w, 'taser', 1);
    step(w, 3);
    at(w, s.x + 1.5, s.z);
    must(apply(w, { type: 'attack', id: s.id }));
    expect(s.shield).toBeNull();
    expect(w.state.player.bag['taser']).toBeUndefined();
  });
});

describe('statues and the stone pulse', () => {
  it('reviving Dario: the story names him, the Formula and Dawnwater are needed, then he joins', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    must(debug.chapter(w, '1.7'));
    expect(w.state.chars['dario']?.recruited).toBeUndefined(); // not completed by itself any more
    const st = standingStatues(w).find((s) => s.char === 'dario')!;
    const nadia = standingStatues(w).find((s) => s.char === 'nadia')!;
    at(w, st.x + 1, st.z);
    expect(apply(w, { type: 'revive', statue: st.id })).toEqual({ ok: false, error: 'You need the Dawnwater Formula first' });
    debug.research(w, 'dawnwater_formula');
    w.state.stores['earth']!['dawnwater'] = 0;
    expect(apply(w, { type: 'revive', statue: st.id })).toEqual({ ok: false, error: 'You need Dawnwater' });
    debug.give(w, 'dawnwater', 2);
    at(w, nadia.x + 1, nadia.z);
    expect(apply(w, { type: 'revive', statue: nadia.id }).ok).toBe(false); // her chapter is later
    at(w, st.x + 10, st.z);
    expect(apply(w, { type: 'revive', statue: st.id })).toEqual({ ok: false, error: 'Get closer' });
    at(w, st.x + 1, st.z);
    drainEvents(w);
    must(apply(w, { type: 'revive', statue: st.id }));
    expect(w.state.chars['dario']?.recruited).toBe(true);
    expect(events(w, 'revive').map((e) => e.who)).toEqual(['dario']);
    expect(w.state.story.tracks['main']!.prog[0]).toBe(1);
    // an anonymous statue: a villager and 25 Sols
    const anon = standingStatues(w).find((s) => !s.char)!;
    at(w, anon.x + 1, anon.z);
    const v0 = w.state.villagers;
    must(apply(w, { type: 'revive', statue: anon.id }));
    expect(w.state.villagers).toBe(v0 + 1);
    expect(w.state.player.sols).toBeGreaterThanOrEqual(25);
  });

  it('with survival off the story completes revive and defeat objectives by itself (wave-1 behaviour)', () => {
    const w = createWorld({ seed: 41, settings: { storms: false, combat: false } });
    must(debug.chapter(w, '1.7'));
    expect(w.state.chars['dario']?.recruited).toBe(true);
    expect(w.state.combat).toBeUndefined();
  });

  it('Wake the Vault: Teo is turned back to stone near the camp, away from work, until Dawnwater frees him', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    must(debug.recruit(w, 'teo'));
    must(debug.chapter(w, '7.4'));
    expect(w.state.story.restone?.['teo']).toBe(true);
    const st = standingStatues(w).find((s) => s.char === 'teo')!;
    debug.research(w, 'dawnwater_formula');
    debug.give(w, 'dawnwater', 1);
    at(w, st.x + 1, st.z);
    must(apply(w, { type: 'revive', statue: st.id }));
    expect(w.state.story.restone?.['teo']).toBeUndefined();
    expect(w.state.story.tracks['main']!.prog[2]).toBe(1);
  });

  it('Grey Rain: eight stilled villagers stand round Halcyon village and each one woken counts', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    must(debug.chapter(w, '8.3'));
    stepSeconds(w, 1);
    const wave = standingStatues(w).filter((s) => s.id.startsWith('w8_3_'));
    expect(wave.length).toBe(8);
    debug.research(w, 'dawnwater_formula');
    debug.give(w, 'dawnwater', 2);
    for (const s of wave.slice(0, 2)) {
      at(w, s.x + 1, s.z);
      must(apply(w, { type: 'revive', statue: s.id }));
    }
    const i = w.db.chapters.get('8.3')!.objectives.findIndex((o) => o.kind === 'wake');
    expect(w.state.story.tracks['main']!.prog[i]).toBe(2);
  });

  it('a stone pulse turns the player to stone for a while (no moving); a powered shield dome breaks it', () => {
    const w = arena();
    at(w, 20, 20);
    const g = spawn(w, 'gorgon_walker', 26, 20);
    g.home = [26, 20];
    stepSeconds(w, 1.4);
    expect(isStone(w)).toBe(true);
    expect(combatView(w).stone).toBeGreaterThan(0);
    expect(apply(w, { type: 'movePlayer', x: 10, z: 10 }).ok).toBe(false);
    stepSeconds(w, 5);
    expect(isStone(w)).toBe(false);

    const d = arena();
    build(d, 'steam_engine', 14, 18);
    const engine = d.state.buildings.find((b) => b.id === 'steam_engine')!;
    debug.give(d, 'wood', 20);
    must(insert(d, engine.uid, 'wood', 20));
    build(d, 'shield_dome_generator', 17, 18);
    at(d, 20, 20);
    stepSeconds(d, 1);
    const g2 = spawn(d, 'gorgon_walker', 26, 20);
    g2.home = [26, 20];
    stepSeconds(d, 1.4);
    expect(isStone(d)).toBe(false);
  });
});

describe('expansion units on the home world', () => {
  it('Return to Safety: Wardens come to the player, call for help, chase decoy beacons and stun under EMP', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    must(debug.chapter(w, '9.9'));
    stepSeconds(w, 6);
    const wardens = () => w.state.combat!.creatures.filter((c) => c.kind === 'warden');
    expect(wardens().length).toBe(1);
    stepSeconds(w, 30);
    expect(wardens().length).toBeGreaterThan(1);
    const one = wardens()[0]!;
    debug.give(w, 'decoy_beacon', 1);
    const p = w.state.player;
    const dx = one.x + 4;
    at(w, one.x + 6, one.z);
    must(apply(w, { type: 'throw', item: 'decoy_beacon', x: dx, z: one.z }));
    step(w);
    expect(one.goal).toEqual([dx, one.z]);
    debug.give(w, 'dust_ionizer', 1);
    at(w, one.x + 1, one.z);
    must(apply(w, { type: 'attack', id: one.id }));
    expect(one.stunUntil).toBeGreaterThan(w.state.tick);
    void p;
  });
});

describe('machines', () => {
  /** A 60 x 60 world with a Mech Bay at (10, 10) and the player beside it. */
  function hangar(): { w: World; bay: string } {
    const w = createWorld({ map: flat(60, 60), storehouse: [2, 2], settings: { story: false, storms: false } });
    w.state.combat!.creatures = [];
    const bay = build(w, 'mech_bay', 10, 10);
    at(w, 14, 20);
    return { w, bay };
  }

  it('an Atlas Frame deploys from the store with a full magazine, warms up, fires, stomps and shields its pilot', () => {
    const { w, bay } = hangar();
    expect(apply(w, { type: 'deploy', bay, vehicle: 'atlas_frame' })).toEqual({ ok: false, error: 'No Atlas Frame here: build one in the Mech Bay' });
    debug.addToStore(w, 'atlas_frame', 1);
    debug.addToStore(w, 'coil_slug', 500);
    at(w, 55, 55);
    expect(apply(w, { type: 'deploy', bay, vehicle: 'atlas_frame' })).toEqual({ ok: false, error: 'Go to the Mech Bay' });
    at(w, 14, 20);
    const vid = must(apply(w, { type: 'deploy', bay, vehicle: 'atlas_frame' }) as never) as string;
    const v = w.state.combat!.vehicles.find((x) => x.vid === vid)!;
    expect([v.ammo, v.hp, w.state.stores['earth']!['coil_slug']]).toEqual([400, 3000, 100]);
    expect(hangarOf(w, bay)[0]!.out).toBe(vid);
    at(w, v.x + 12, v.z);
    expect(apply(w, { type: 'board', vid })).toEqual({ ok: false, error: 'Get closer' });
    at(w, v.x + 2, v.z);
    must(apply(w, { type: 'board', vid }));
    expect([w.state.player.x, w.state.player.z]).toEqual([v.x, v.z]);
    expect(apply(w, { type: 'fire', weapon: 'chain_coilgun', x: v.x + 10, z: v.z })).toEqual({ ok: false, error: 'Systems warming up' });
    expect(apply(w, { type: 'movePlayer', x: v.x + 1, z: v.z }).ok).toBe(false);
    stepSeconds(w, 3);
    const r = spawn(w, 'raider', v.x + 10, v.z);
    must(apply(w, { type: 'fire', weapon: 'chain_coilgun', x: r.x + 0.5, z: r.z }));
    expect(r.hp).toBe(70 - 9);
    expect(v.ammo).toBe(399);
    expect(apply(w, { type: 'fire', weapon: 'chain_coilgun', x: r.x, z: r.z })).toEqual({ ok: false, error: 'Cooling down' });
    // drive up to it (the machine follows its pilot) and stomp: 120 within 22 studs
    must(apply(w, { type: 'movePlayer', x: r.x - 4, z: r.z }));
    step(w);
    expect([v.x, v.z]).toEqual([w.state.player.x, w.state.player.z]);
    must(apply(w, { type: 'mechAbility', id: 'stomp' }));
    expect(w.state.combat!.creatures.includes(r)).toBe(false);
    // a crewed mech takes the whole hit (armour 35%); cladding dissolves a stone pulse
    expect(debug.hurt(w, 50)).toBe(0);
    expect(v.hp).toBeCloseTo(3000 - 50 * 0.65, 9);
    expect(debug.petrify(w, 5)).toBe(false); // the player is not stone
    expect([isStone(w), v.stoneUntil]).toEqual([false, 0]);
    must(apply(w, { type: 'unboard' }));
    must(apply(w, { type: 'recall', vid }));
    expect(w.state.combat!.vehicles.length).toBe(0);
    expect(hangarOf(w, bay)[0]!.hp).toBeCloseTo((3000 - 32.5) / 3000, 9);
    expect(w.state.stores['earth']!['coil_slug']).toBe(499);
  });

  it('a rover without cladding is stone-disabled until Dawnwater; a wreck is recovered damaged, repaired and stowed', () => {
    const { w, bay } = hangar();
    debug.addToStore(w, 'lancer_rover', 1);
    const vid = must(apply(w, { type: 'deploy', bay, vehicle: 'lancer_rover' }) as never) as string;
    const v = w.state.combat!.vehicles[0]!;
    at(w, v.x + 1, v.z);
    must(apply(w, { type: 'board', vid }));
    stepSeconds(w, 3);
    expect(debug.petrify(w, 5)).toBe(false); // the player is not stone
    expect(isStone(w)).toBe(false);
    expect(apply(w, { type: 'fire', weapon: 'arc_bumper', x: v.x + 2, z: v.z })).toEqual({ ok: false, error: 'STONE-DISABLED' });
    expect(apply(w, { type: 'cureMech' })).toEqual({ ok: false, error: 'You need Dawnwater' });
    debug.give(w, 'dawnwater', 1);
    must(apply(w, { type: 'cureMech' }));
    expect(apply(w, { type: 'fire', weapon: 'arc_bumper', x: v.x + 2, z: v.z })).toEqual({ ok: true, value: null });
    // open seats: 15% of a hit reaches the crew
    expect(debug.hurt(w, 100)).toBeCloseTo(15, 9);
    v.hp = 1;
    debug.hurt(w, 10);
    expect(v.wreck).toBe(true);
    expect(apply(w, { type: 'recall', vid })).toEqual({ ok: false, error: 'Wrecks are recovered by crews (or towed)' });
    stepSeconds(w, 90);
    expect(w.state.combat!.vehicles.length).toBe(0);
    const e = hangarOf(w, bay)[0]!;
    expect([e.damaged, e.hp]).toEqual([true, 0]);
    expect(apply(w, { type: 'deploy', bay, vehicle: 'lancer_rover' })).toEqual({ ok: false, error: 'Lancer Rover needs repair first' });
    expect(apply(w, { type: 'repairMech', bay, index: 0 })).toEqual({ ok: false, error: 'The Mech Bay has no power' });
    getBuilding(w, bay)!.sat = 1;
    expect(apply(w, { type: 'repairMech', bay, index: 0 }).ok).toBe(false); // no parts
    const cost = repairCost(w, 'lancer_rover');
    expect(cost['steel_plate']).toBe(10);
    expect(cost['mars_kit']).toBeUndefined(); // research kits are not repair parts
    for (const [item, n] of Object.entries(cost)) debug.addToStore(w, item, n);
    must(apply(w, { type: 'repairMech', bay, index: 0 }));
    expect(e.damaged).toBeUndefined();
    must(apply(w, { type: 'stowMech', bay, index: 0 }));
    expect(w.state.stores['earth']!['lancer_rover']).toBe(1);
    expect(hangarOf(w, bay).length).toBe(0);
  });

  it('the Pathfinder Exo is worn at once: 30% of a hit gets through, its wearer is not protected from stone', () => {
    const { w, bay } = hangar();
    debug.give(w, 'pathfinder_exo', 1);
    must(apply(w, { type: 'deploy', bay, vehicle: 'pathfinder_exo' }));
    const v = w.state.combat!.vehicles[0]!;
    expect([v.exo, v.piloted]).toEqual([true, true]);
    expect(debug.hurt(w, 10)).toBeCloseTo(3, 9);
    expect(v.hp).toBeCloseTo(600 - 7 * 0.75, 9);
    expect(apply(w, { type: 'deploy', bay, vehicle: 'pathfinder_exo' }).ok).toBe(false);
    must(apply(w, { type: 'unboard' }));
    expect(w.state.combat!.vehicles.length).toBe(0);
    expect(hangarOf(w, bay)[0]!.out).toBeUndefined();
    expect(apply(w, { type: 'deploy', bay, vehicle: 'hornet_swarm' }).ok).toBe(false); // a later wave
  });
});

describe('determinism and saves', () => {
  it('the same seed plays the same fights; a save carries health, creatures and statues', () => {
    const run = () => {
      const w = createWorld({ seed: 41, settings: { storms: false } });
      debug.setClock(w, 21);
      at(w, 2, 2);
      stepSeconds(w, 120);
      return w;
    };
    const a = run();
    const b = run();
    expect(JSON.stringify(a.state.combat)).toBe(JSON.stringify(b.state.combat));
    const c = deserialize(serialize(a));
    stepSeconds(a, 30);
    stepSeconds(c, 30);
    expect(JSON.stringify(c.state.combat)).toBe(JSON.stringify(a.state.combat));
  });
});
