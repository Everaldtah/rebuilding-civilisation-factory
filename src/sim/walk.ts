// Where the player can walk on the current area (the client's movement asks this): dry land; water or empty space
// only on a Colony Platform's floor, or while the Starward Suit flies (suit.ts suitCanCross: its thrusters carry
// the player over water and open space alike, as the source's do).
import { suitCanCross } from './suit';
import { floorOf, type World } from './world';

export function crossable(w: World, cx: number, cz: number): boolean {
  const M = w.state.map;
  if (cx < 0 || cz < 0 || cx >= M.width || cz >= M.height) return false;
  const k = cz * M.width + cx;
  const tags = w.rt.tileTags[M.tiles[k] ?? 0];
  if (tags?.[0] !== 'water') return true;
  if (floorOf(w, w.state.player.world).has(k)) return true;
  return suitCanCross(w, cx, cz);
}
