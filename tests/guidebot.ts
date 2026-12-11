// A headless "new player" that does only what the Guide says: each turn it reads nextStep() and does its do-it
// action, or gathers what the step marks, or (for a step with neither) waits for the factory. It uses only the
// commands the UI offers for that step (craft, research, place where the ghost is green, the machine panel's recipe /
// Insert from bag / Take outputs, the bench's Combine, assign, deposit, a statue's Revive, a swing / a bomb at the
// marked enemy). With survival on it also looks after itself the way the HUD asks a player to: it eats when hungry
// (picking berries if it has nothing to eat), heals when hurt, steps out of red rings and hits back at whatever
// attacks it. Used by tests/guide.test.ts and by `npx tsx tests/guidebot.ts` style scripts to find where the Guide
// alone stops carrying a player.
import {
  apply, bestWeapon, buildingCenter, combatView, findTarget, nextStep, previewPlace, reachFor, step, type GuideStep, type World,
} from '../src/sim/index';
import { flyCourse, sailTo } from './sailbot';

export interface BotResult {
  /** chapter reached (the main track's current chapter, or "done") */
  chapter: string;
  /** sim seconds played */
  seconds: number;
  log: string[];
  /** set when the same step made no progress for too long */
  stuck?: { chapter: string; title: string; how: string; why: string };
}

function key(s: GuideStep): string {
  return `${s.chapterId}#${s.index}|${s.title}|${s.act?.label ?? ''}|${s.how.slice(0, 80)}`;
}

/** A cell where the building's ghost is green: a spiral out from `from` (rotation 0 first, then the others). */
export function freeSpot(w: World, id: string, from: [number, number], avoid?: Set<number>): [number, number, number] | undefined {
  const [fx, fz] = [Math.floor(from[0]), Math.floor(from[1])];
  for (let r = 1; r < 40; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const cx = fx + dx;
        const cz = fz + dz;
        if (avoid?.has(cz * w.state.map.width + cx)) continue;
        for (const rot of [0, 1, 2, 3]) if (previewPlace(w, id, cx, cz, rot).ok) return [cx, cz, rot];
      }
    }
  }
  return undefined;
}

function storehouse(w: World): [number, number] {
  const b = w.state.buildings.find((x) => x.id === 'storehouse');
  return b ? (buildingCenter(w, b.uid) ?? [w.state.player.x, w.state.player.z]) : [w.state.player.x, w.state.player.z];
}

const FOODS = ['bread', 'cooked_meat', 'cooked_fish', 'berries', 'grapes'];
const MEDS = ['sulfa_drug', 'herbal_salve'];

/** The nearest free cell centre round a point (statues, enemies: the bot stands beside them). */
function besideFree(w: World, x: number, z: number): [number, number] {
  for (let r = 1; r < 6; r++) {
    for (let k = 0; k < 8 * r; k++) {
      const a = (k / (8 * r)) * Math.PI * 2;
      const cx = x + Math.cos(a) * r * 0.8;
      const cz = z + Math.sin(a) * r * 0.8;
      const ix = Math.floor(cx);
      const iz = Math.floor(cz);
      if (ix < 0 || iz < 0 || ix >= w.state.map.width || iz >= w.state.map.height) continue;
      const tags = w.rt.tileTags[w.state.map.tiles[iz * w.state.map.width + ix]!];
      if (tags?.[0] === 'water' || w.rt.grid.has(iz * w.state.map.width + ix)) continue;
      return [cx, cz];
    }
  }
  return [x, z + 1];
}

/**
 * Survival chores (true = the turn was spent): wait out a black-out or stone, step out of a ring about to land, heal,
 * eat (gathering berries for it), and hit back at a hostile in reach.
 */
function survive(w: World, say: (s: string) => void): boolean {
  const v = combatView(w);
  if (!v.on) return false;
  const p = w.state.player;
  if (v.dead !== undefined || v.stone !== undefined) {
    step(w, w.db.hz);
    return true;
  }
  // red rings: step out of any that lands within the next second
  for (const t of v.tele) {
    if (t.left > 1.2) continue;
    const d = Math.hypot(p.x - t.x, p.z - t.z);
    if (d <= t.r + 0.6) {
      const ax = d > 0.01 ? (p.x - t.x) / d : 1;
      const az = d > 0.01 ? (p.z - t.z) / d : 0;
      const [x, z] = besideFree(w, t.x + ax * (t.r + 2), t.z + az * (t.r + 2));
      apply(w, { type: 'movePlayer', x, z });
      say('  dodge');
      return false;
    }
  }
  const bag = w.state.player.bag;
  if (v.hp < v.maxHp * 0.5) {
    const med = MEDS.find((m) => (bag[m] ?? 0) > 0);
    if (med && apply(w, { type: 'use', item: med }).ok) return true;
  }
  if (v.hunger < 45 || (v.hp < v.maxHp * 0.4 && v.hunger < 90)) {
    const food = FOODS.find((f) => (bag[f] ?? 0) > 0 && w.db.items.get(f)?.food);
    if (food) {
      apply(w, { type: 'use', item: food });
      return true;
    }
    // nothing to eat: pick berries (one hold per turn)
    const t = findTarget(w, { node: 'berries' }, [p.x, p.z]);
    if (t?.node !== undefined) {
      apply(w, { type: 'movePlayer', x: t.x + 0.5, z: t.z + 0.5 });
      if (apply(w, { type: 'gather', node: t.node }).ok) {
        step(w, 2);
        say('  hungry: picking berries');
        return true;
      }
    }
  }
  // hit back at a hostile in reach (the closest)
  let best: (typeof v.creatures)[number] | undefined;
  let bd = Infinity;
  for (const c of v.creatures) {
    if (!c.hostile) continue;
    const d = Math.hypot(c.x - p.x, c.z - p.z) * w.db.data.config.CELL;
    const cr = w.state.combat!.creatures.find((x) => x.id === c.id)!;
    if (d <= reachFor(w, cr) && d < bd) {
      bd = d;
      best = c;
    }
  }
  if (best) {
    if (apply(w, { type: 'attack', id: best.id }).ok) {
      step(w, 3);
      return true;
    }
  }
  return false;
}

/** Fight the marked enemy: stand beside it, swing (a bomb first at a boss weak to bombs), and keep at it. */
function fight(w: World, id: number, say: (s: string) => void): void {
  const c = w.state.combat?.creatures.find((x) => x.id === id);
  if (!c) return;
  const p = w.state.player;
  const C = w.db.data.config.CELL;
  const reach = reachFor(w, c) / C;
  if (Math.hypot(c.x - p.x, c.z - p.z) > reach * 0.8) {
    const [x, z] = besideFree(w, c.x, c.z);
    apply(w, { type: 'movePlayer', x, z });
  }
  for (const bomb of ['dynamite', 'bomb']) {
    if (c.boss && (w.state.player.bag[bomb] ?? 0) > 0 && apply(w, { type: 'throw', item: bomb, x: c.x, z: c.z }).ok) {
      say(`  threw a ${bomb}`);
      step(w, 1);
      return;
    }
  }
  const r = apply(w, { type: 'attack', id });
  if (!r.ok && r.error !== 'Too fast') say(`  attack failed: ${r.error}`);
  void bestWeapon;
  step(w, 3);
}

/** Runs the bot until the main track reaches `untilChapter` (or finishes), it gets stuck, or `maxSeconds` pass. */
export function runGuideBot(w: World, opts: { untilChapter: string; maxSeconds: number; stuckSeconds?: number }): BotResult {
  const log: string[] = [];
  const hz = w.db.hz;
  const stuckAfter = (opts.stuckSeconds ?? 900) * hz;
  let lastKey = '';
  let lastProgressTick = w.state.tick;
  let lastMile = '';
  const seen = new Set<string>();
  let lastSaid = '';
  const say = (s: string) => {
    if (lastSaid !== s) log.push(`[${Math.round(w.state.tick / hz)}s] ${s}`);
    lastSaid = s;
  };
  // actions that take no game time (take, store, travel by debug) could loop forever: let time pass now and then
  let spinTick = -1;
  let spins = 0;
  const chapterNow = () => w.state.story.tracks['main']?.ch ?? 'done';
  const reached = () => {
    const c = chapterNow();
    if (c === 'done') return true;
    return w.state.story.done[opts.untilChapter] === true || c === opts.untilChapter;
  };
  const wait = (sec: number) => step(w, Math.max(1, Math.round(sec * hz)));
  while (!reached() && w.state.tick < opts.maxSeconds * hz) {
    if (w.state.tick === spinTick) {
      if (++spins > 40) {
        wait(1);
        spins = 0;
      }
    } else {
      spinTick = w.state.tick;
      spins = 0;
    }
    const s = nextStep(w);
    if (!s) {
      say('no open objective: waiting');
      wait(5);
      continue;
    }
    const k = key(s);
    // progress = anything the player can see change: objective progress, bag, store, buildings, research
    const sig = JSON.stringify([s.chapterId, s.index, s.title, Object.values(w.state.story.tracks).map((t) => t.prog),
      Object.keys(w.state.research.done).length, Math.floor(Object.values(w.state.research.progress).reduce((a, b) => a + b, 0)),
      w.state.buildings.length, s.plan?.filter((p) => p.done).length ?? 0, s.plan?.find((p) => !p.done)?.text ?? '',
      Object.keys(w.state.combat?.killed ?? {}).length, w.state.combat?.creatures.filter((c) => c.boss).map((c) => Math.ceil(c.hp / 50)),
      // what the factory has made so far (stores and backpack): a long make-and-use cycle that fills them moves on
      Object.values(w.state.stores).reduce((t, c) => t + Object.values(c).reduce((a, b) => a + b, 0), 0)
        + Object.values(w.state.player.bag).reduce((a, b) => a + b, 0)]);
    // a state seen before since the last milestone is no progress (a Guide flipping between two steps is stuck)
    const mile = JSON.stringify([s.chapterId, s.index, Object.values(w.state.story.tracks).map((t) => t.prog),
      Object.keys(w.state.research.done).length, w.state.buildings.length]);
    if (mile !== lastMile) {
      lastMile = mile;
      seen.clear();
    }
    if (!seen.has(sig)) {
      seen.add(sig);
      lastProgressTick = w.state.tick;
    }
    if (k !== lastKey) {
      say(`${s.chapterId} ${s.title}  >>  ${s.act ? `[${s.act.label}] ` : ''}${s.how}`);
      lastKey = k;
    }
    if (w.state.tick - lastProgressTick > stuckAfter) {
      return { chapter: chapterNow(), seconds: w.state.tick / hz, log,
        stuck: { chapter: s.chapter, title: s.title, how: s.how, why: `no progress for ${opts.stuckSeconds ?? 900} s` } };
    }
    if (survive(w, say)) continue;
    const from: [number, number] = [w.state.player.x, w.state.player.z];
    const a = s.act;
    // follow the arrows: walk up to the building the step marks before using it
    const mark = findTarget(w, s.find, from);
    if (s.find && 'building' in s.find && mark) apply(w, { type: 'movePlayer', x: mark.x + mark.w / 2, z: mark.z + mark.d + 0.6 });
    if (a) {
      if (a.kind === 'craft') {
        const r = apply(w, { type: 'craft', recipe: a.recipe, n: a.n });
        if (!r.ok) say(`  craft failed: ${r.error}`);
        // the queue runs by itself
        let guard = 0;
        while (w.state.player.craft.length > 0 && guard++ < 2000) step(w);
        continue;
      }
      if (a.kind === 'research') {
        const r = apply(w, { type: 'startResearch', tech: a.tech });
        if (!r.ok) {
          say(`  research failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'place') {
        // "click the ground" / "beside 3 or more trees" ...: where the ghost turns green, near the storehouse
        const spot = freeSpot(w, a.building, a.near ?? (w.state.player.world === 'earth' ? storehouse(w) : [Math.floor(w.state.player.x), Math.floor(w.state.player.z)]));
        if (!spot) {
          say(`  no green spot for ${a.building}`);
          wait(10);
          continue;
        }
        const r = apply(w, { type: 'place', id: a.building, cx: spot[0], cz: spot[1], rot: spot[2] });
        if (!r.ok) {
          say(`  place failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'experiment') {
        const r = apply(w, { type: 'experiment', a: a.a, b: a.b });
        if (!r.ok) {
          say(`  experiment failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'assign') {
        const r = apply(w, { type: 'assign', who: a.who, uid: a.uid });
        if (!r.ok) {
          say(`  assign failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'storeTake') {
        const r = apply(w, { type: 'storeTake', item: a.item, n: a.n });
        if (!r.ok) {
          say(`  take failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'sail') {
        // launch (or re-set the course) and sail the lanes to landfall, as a careful player at the helm does
        const r = w.state.sea ? apply(w, { type: 'helm', dest: a.dest }) : apply(w, { type: 'sail', dest: a.dest });
        if (!r.ok) {
          say(`  sail failed: ${r.error}`);
          wait(5);
          continue;
        }
        const secs = sailTo(w, a.dest, 1500);
        say(secs > 0 ? `  landfall after ${secs.toFixed(0)} s at sea` : '  still at sea');
        continue;
      }
      if (a.kind === 'travel') {
        const r = apply(w, { type: 'travel', to: a.to });
        if (!r.ok) {
          say(`  travel failed: ${r.error}`);
          wait(5);
        } else wait(2); // the trip's fade (a trip is instant in the sim: without it a back-and-forth never ages)
        continue;
      }
      if (a.kind === 'launch') {
        const r = apply(w, { type: 'launch', to: a.to });
        if (!r.ok) {
          say(`  launch failed: ${r.error}`);
          wait(5);
          continue;
        }
        say(`  flight: ${flyCourse(w, 900)}`);
        continue;
      }
      if (a.kind === 'route') {
        const r = apply(w, { type: 'routeCreate', from: a.from, to: a.to, item: a.item });
        if (!r.ok) {
          say(`  route failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'storePut') {
        const r = apply(w, { type: 'storePut', item: a.item, n: a.n });
        if (!r.ok) {
          say(`  store failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'rocket' || a.kind === 'warp') {
        const r = apply(w, a.kind === 'rocket' ? { type: 'buildRocket', uid: a.uid } : { type: 'warpInstall', uid: a.uid });
        if (!r.ok) {
          say(`  ${a.kind} failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'design') {
        const r = apply(w, { type: 'setDesign', uid: a.uid, design: a.design });
        if (!r.ok) say(`  design failed: ${r.error}`);
        continue;
      }
      if (a.kind === 'insert') {
        const r = apply(w, { type: 'insert', uid: a.uid, item: a.item });
        if (!r.ok) {
          say(`  insert failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'take') {
        apply(w, { type: 'take', uid: a.uid });
        continue;
      }
      if (a.kind === 'machine') {
        // the do-it: set the recipe, Insert from the backpack; then the player waits and takes
        const b = w.state.buildings.find((x) => x.uid === a.uid);
        if (b && b.recipe !== a.recipe) apply(w, { type: 'setRecipe', uid: a.uid, recipe: a.recipe });
        apply(w, { type: 'insert', uid: a.uid });
        wait(5);
        apply(w, { type: 'take', uid: a.uid });
        continue;
      }
      if (a.kind === 'open') {
        // "It has the ingredients: wait, then click it and press Take all"
        wait(5);
        apply(w, { type: 'take', uid: a.uid });
        continue;
      }
    }
    const t = findTarget(w, s.find, [w.state.player.x, w.state.player.z]);
    if (s.find && 'statue' in s.find && t?.statue) {
      // walk up to the statue and use its Revive prompt
      const [x, z] = besideFree(w, t.x + 0.5, t.z + 0.5);
      apply(w, { type: 'movePlayer', x, z });
      const r = apply(w, { type: 'revive', statue: t.statue });
      if (!r.ok) {
        say(`  revive failed: ${r.error}`);
        wait(5);
      }
      continue;
    }
    if (s.find && 'enemy' in s.find && t?.creature !== undefined) {
      fight(w, t.creature, say);
      continue;
    }
    if (s.find && 'landmark' in s.find && t) {
      // go where the enemy waits (it wakes when the player comes near)
      const [x, z] = besideFree(w, t.x + t.w / 2, t.z + t.d / 2);
      apply(w, { type: 'movePlayer', x, z });
      wait(1);
      continue;
    }
    if (s.find && 'node' in s.find && t) {
      apply(w, { type: 'movePlayer', x: t.x + 0.5, z: t.z + 0.5 });
      if (s.find.node === 'water') {
        const r = apply(w, { type: 'fillWater', cx: t.x, cz: t.z });
        if (!r.ok) say(`  fill failed: ${r.error}`);
      } else if (t.node !== undefined) {
        const r = apply(w, { type: 'gather', node: t.node });
        if (!r.ok) {
          say(`  gather failed: ${r.error}`);
          wait(5);
        }
      }
      step(w, 2); // one gather per prompt hold
      continue;
    }
    const cur = s.plan?.find((p) => !p.done);
    if (s.find && 'building' in s.find && s.find.building === 'storehouse' && t?.uid && cur?.text.startsWith('Put ')) {
      // "click the Storehouse and press Store all"
      const r = apply(w, { type: 'insert', uid: t.uid });
      if (!r.ok) say(`  deposit failed: ${r.error}`);
      continue;
    }
    if (s.find && 'node' in s.find && !t) say(`  nothing marked: no ${s.find.node} on the map`);
    wait(5);
  }
  return { chapter: chapterNow(), seconds: w.state.tick / hz, log };
}
