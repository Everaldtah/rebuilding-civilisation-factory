// The home-world specials that need no space (the Roblox edition's Factory.stepSpecial and Requests):
// the Market (sell for Sols), the Clinic's healing (combat.ts healPlayer), the Radio Tower's remote store (inventory.nearStore) and
// lamps (their glow is drawn by the game; the sim only powers them). The Expedition Camp is in production.ts.
import { centerOf, countBuilt } from './buildings';
import { combatOn, healPlayer } from './combat';
import { bagCount, bagTake } from './inventory';
import { hasFlag, mod, workerBonus } from './mods';
import type { BuildingState, Result } from './types';
import { def, emit, planetOf, type World } from './world';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

/** Market reach and Clinic radius, studs */
const MARKET_REACH = 40;
const CLINIC_RADIUS = 40;
const CLINIC_EVERY = 2;

/** Factory.nearKind: a building `id` on `world` whose footprint centre is within `range` studs of the player. */
export function nearKind(w: World, world: string, id: string, range: number): boolean {
  const C = w.db.data.config.CELL;
  const p = w.state.player;
  for (const b of w.state.buildings) {
    if (b.id !== id || b.world !== world) continue;
    const [x, z] = centerOf(def(w, b), b.cx, b.cz, b.rot);
    if (Math.hypot((x - p.x) * C, (z - p.z) * C) <= range) return true;
  }
  return false;
}

/**
 * Requests.sell: n of an item from the backpack at a Market for floor(value x n x (1 + mods.market)) Sols. The source
 * needs the player within 40 studs of a Market; with settings.enforceReach off (the port's default, like every other
 * reach check) a Market anywhere on the player's world will do.
 */
export function sell(w: World, item: string, n: number): Result<number> {
  if (typeof item !== 'string' || typeof n !== 'number' || !Number.isFinite(n) || n < 1) return fail('Bad args');
  const world = w.state.player.world;
  const reach = w.state.settings.enforceReach ? nearKind(w, world, 'market', MARKET_REACH) : countBuilt(w, 'market', world) > 0;
  if (!reach) return fail('Go to a Market');
  const it = w.db.items.get(item);
  if (!it || !(it.value > 0)) return fail('Nobody buys that');
  const k = Math.min(Math.floor(n), bagCount(w, item));
  if (k <= 0 || !bagTake(w, item, k)) return fail('You have none');
  const gain = Math.floor(it.value * k * (1 + mod(w, 'market')));
  w.state.player.sols += gain;
  emit(w, { type: 'sell', item, n: k, sols: gain });
  return ok(gain);
}

/** What selling `n` would pay right now (the Market panel's price column). */
export function sellPrice(w: World, item: string, n = 1): number {
  const it = w.db.items.get(item);
  if (!it || !(it.value > 0)) return 0;
  return Math.floor(it.value * n * (1 + mod(w, 'market')));
}

/** Kingdom.nearStore's Radio Tower rule: flag remote_store (Telephone) and a Radio Tower built on the player's world. */
export function radioReach(w: World): boolean {
  if (!hasFlag(w, 'remote_store')) return false;
  // a Radio Tower anywhere on the player's planet (every Earth region is the one world in the source)
  const planet = planetOf(w, w.state.player.world);
  return w.state.buildings.some((b) => b.id === 'radio_tower' && planetOf(w, b.world) === planet);
}

/**
 * Clinic (Factory.stepSpecial): every 2 s with a worker it heals players within 40 studs by 4 x (1 + worker bonus):
 * the player's health (state.combat) goes up, and a `heal` event lets the game show it.
 */
export function stepClinic(w: World, b: BuildingState, staffed: boolean): void {
  b.acc += w.db.dt;
  if (b.acc < CLINIC_EVERY - 1e-9 || !staffed) return;
  b.acc = 0;
  if (b.world !== w.state.player.world) return;
  const C = w.db.data.config.CELL;
  const [x, z] = centerOf(def(w, b), b.cx, b.cz, b.rot);
  const p = w.state.player;
  if (Math.hypot((x - p.x) * C, (z - p.z) * C) > CLINIC_RADIUS) return;
  const n = 4 * (1 + workerBonus(w, b));
  if (combatOn(w)) healPlayer(w, n);
  emit(w, { type: 'heal', uid: b.uid, n });
}
