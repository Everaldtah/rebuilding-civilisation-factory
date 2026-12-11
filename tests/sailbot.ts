// Test helpers: an autopilot for the Lodestar (follows the chart's lanes) and for rocket flights (flies at the next gate).
// What a careful player does with the helm; the sim has no autopilot of its own (the source's is a Studio tool).
import { apply, nextWaypoint, step, voyageView, type World } from '../src/sim/index';

/** One helm decision: steer for the next waypoint of the course, slow down for sharp turns. */
export function helmToward(w: World): void {
  const s = w.state.sea;
  if (!s || !s.dest) return;
  const wp = nextWaypoint(w);
  if (!wp) return;
  const want = Math.atan2(wp.x - s.x, -(wp.z - s.z));
  let diff = want - s.heading;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  const rudder = Math.max(-1, Math.min(1, diff * 2.5));
  const order = Math.abs(diff) > 1 ? 2 : Math.abs(diff) > 0.5 ? 3 : 4;
  apply(w, { type: 'helm', rudder, order });
}

/** Sails until landfall (or maxSeconds). Returns the seconds it took, or -1. */
export function sailTo(w: World, dest: string, maxSeconds = 1200): number {
  if (!w.state.sea) return -1;
  apply(w, { type: 'helm', dest });
  const t0 = w.state.tick;
  for (let i = 0; i < maxSeconds * w.db.hz; i++) {
    if (!w.state.sea) return (w.state.tick - t0) / w.db.hz;
    if (i % 2 === 0) helmToward(w);
    step(w, 1);
  }
  return w.state.sea ? -1 : (w.state.tick - t0) / w.db.hz;
}

/** Flies the rocket at the next gate until it lands or turns back. Returns 'land' | 'turned' | 'timeout'. */
export function flyCourse(w: World, maxSeconds = 600): 'land' | 'turned' | 'timeout' {
  const to = voyageView(w)?.to ?? 'moon';
  for (let i = 0; i < maxSeconds * w.db.hz; i++) {
    const v = voyageView(w);
    if (!v) return w.state.travel?.flown[to] && w.state.player.world === to ? 'land' : 'turned';
    if (v.phase === 'flight' && v.next) {
      // aim: yaw / pitch toward the gate, as a fraction of the 70-degree stick
      const yaw = Math.atan2(v.next.dx, Math.max(v.next.dd, 1));
      const pitch = Math.atan2(v.next.dy, Math.max(Math.hypot(v.next.dx, v.next.dd), 1));
      const k = (70 * Math.PI) / 180;
      apply(w, { type: 'steer', x: Math.max(-1, Math.min(1, yaw / k)), y: Math.max(-1, Math.min(1, pitch / k)) });
    }
    step(w, 1);
  }
  return 'timeout';
}
