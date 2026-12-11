// One fixed simulation tick (1 / Config.SIM_HZ seconds), in the source's order: environment, power, every building in
// placement order, then belts from the end of each line backwards, stats; then the player's crafting queue, node
// regrowth, worker XP and the story.
import { stepCombat } from './combat';
import { stepHazards } from './hazards';
import { stepSuit } from './suit';
import { stepCrafting, stepNodes } from './crafting';
import { stepPerks } from './perks';
import { logisticsSecond } from './drones';
import { rebuildTopo, stepBelt, stepInserter, stepUnloader } from './logistics';
import { stepPower } from './power';
import { stepExtractor, stepLab, stepMachine, stepSpecial } from './production';
import { stepPeople } from './people';
import { stepRobots } from './robots';
import { randInt } from './rng';
import { stepStats } from './stats';
import { storyCheck } from './story';
import { projectsSecond } from './projects';
import { stepSpaceOps } from './spaceops';
import { stepDyson } from './dyson';
import { stepVersus } from './versus';
import { stepSea } from './sea';
import { stepTravel } from './travel';
import { stepVoyage } from './voyage';
import { def, emit, notify, setStatus, type World } from './world';

/** Day clock and thunderstorms (World envLoop): storms every STORM_EVERY s for STORM_LENGTH s. */
function stepEnv(w: World): void {
  const cfg = w.db.data.config;
  const env = w.state.env;
  const before = env.clock;
  env.clock = (env.clock + (w.db.dt * 24) / cfg.DAY_SECONDS) % 24;
  if (env.clock < before) env.day += 1;
  if (!w.state.settings.storms) {
    env.storm = false;
    return;
  }
  if (env.stormAt === 0) env.stormAt = w.state.tick + randInt(w.state, cfg.STORM_EVERY[0], cfg.STORM_EVERY[1]) * w.db.hz;
  if (!env.storm && w.state.tick >= env.stormAt) {
    env.storm = true;
    env.stormAt = w.state.tick + cfg.STORM_LENGTH * w.db.hz;
    notify(w, 'A thunderstorm rolls in. Lightning rods are live!', 'info');
    emit(w, { type: 'storm', on: true });
  } else if (env.storm && w.state.tick >= env.stormAt) {
    env.storm = false;
    env.stormAt = w.state.tick + randInt(w.state, cfg.STORM_EVERY[0], cfg.STORM_EVERY[1]) * w.db.hz;
    emit(w, { type: 'storm', on: false });
  }
}

function tick(w: World): void {
  w.state.tick += 1;
  stepEnv(w);
  if (w.rt.topoDirty) rebuildTopo(w);
  stepPower(w);
  for (const b of w.state.buildings) {
    const k = def(w, b).kind;
    if (k === 'machine') stepMachine(w, b);
    else if (k === 'extractor') stepExtractor(w, b);
    else if (k === 'lab') stepLab(w, b);
    else if (k === 'unloader') stepUnloader(w, b);
    else if (k === 'inserter') stepInserter(w, b);
    else if (k === 'special' || k === 'lamp') stepSpecial(w, b);
    else if (k === 'hub' || k === 'tbay') {
      // Drone Hubs and Roboports draw power (their drones and robots: drones.ts / robots.ts); Terraform Bays too
      // (their bots serve the project sites: projects.ts)
      b.wants = true;
      setStatus(b, b.sat > 0 ? 'working' : 'no_power');
    }
  }
  for (const b of w.rt.beltOrder) stepBelt(w, b);
  stepStats(w);
  // the source's robot loop (0.2 s = one tick): batteries and flights; then its once-a-second logistics loop
  stepRobots(w);
  if (w.state.tick % w.db.hz === 0) logisticsSecond(w);
  stepCrafting(w);
  stepPerks(w);
  stepNodes(w);
  stepPeople(w);
  // the Lodestar at sea, a rocket in flight, deliveries, the project sites (sea.ts, voyage.ts, travel.ts, projects.ts)
  stepSea(w);
  stepVoyage(w);
  stepTravel(w);
  if (w.state.tick % w.db.hz === 0) projectsSecond(w);
  // space part 2: cargo rockets, routes and the Orbital Dispatch, then the Dyson swarm, once a second (spaceops.ts, dyson.ts)
  if (w.state.tick % w.db.hz === 0) {
    stepSpaceOps(w);
    stepDyson(w);
  }
  // survival, creatures, defences, statues and machines (Services/Survival, Defenses, Vehicles): on whatever area the
  // player is in (space part 2: bosses wait at their landmarks on their own areas); not at sea or in flight
  if (!w.state.sea && !w.state.voyage) stepCombat(w);
  // space part 2: the suit every tick; planetary hazards once a second (suit.ts, hazards.ts)
  stepSuit(w);
  if (w.state.tick % w.db.hz === 0) stepHazards(w);
  if (w.state.tick % w.db.hz === 0) storyCheck(w);
  // Versus: tribute while conquered, once a sim second (versus.ts)
  if (w.state.versus && w.state.tick % w.db.hz === 0) stepVersus(w);
}

/** Advances the world by n ticks (default 1). */
export function step(w: World, n = 1): void {
  for (let i = 0; i < n; i++) tick(w);
}

/** Advances the world by whole seconds (rounded down to ticks). */
export function stepSeconds(w: World, seconds: number): void {
  step(w, Math.floor(seconds * w.db.hz + 1e-9));
}
