// The temporary player marker: walks with WASD / arrows (or towards a clicked target), slides along obstacles
// (water, map edge, any building except belts), and keeps the sim's player position in step.

export const WALK_SPEED = 6; // cells per second
const RADIUS = 0.28;

export interface WalkTarget {
  x: number;
  z: number;
  /** stop this close (cells) */
  near: number;
  onArrive?: () => void;
}

export class Player {
  x: number;
  z: number;
  /** radians clockwise from north (screen up) */
  facing = Math.PI;
  walking = false;
  target: WalkTarget | undefined;
  /** cells per second (a Cola, or the machine being piloted, changes it) */
  speed = WALK_SPEED;
  /** last position sent to the sim */
  sentX: number;
  sentZ: number;

  constructor(x: number, z: number) {
    this.x = this.sentX = x;
    this.z = this.sentZ = z;
  }

  /**
   * Moves by the input axes (-1..1 each) or towards the walk target; `blocked(cx, cz)` says whether a cell is solid.
   * Returns true when the player moved.
   */
  update(dt: number, ax: number, az: number, blocked: (cx: number, cz: number) => boolean): boolean {
    let mx = ax;
    let mz = az;
    if (mx !== 0 || mz !== 0) {
      this.target = undefined;
    } else if (this.target) {
      const dx = this.target.x - this.x;
      const dz = this.target.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d <= this.target.near) {
        const t = this.target;
        this.target = undefined;
        this.walking = false;
        t.onArrive?.();
        return false;
      }
      mx = dx / d;
      mz = dz / d;
    }
    const len = Math.hypot(mx, mz);
    if (len < 1e-6) {
      this.walking = false;
      return false;
    }
    mx /= len;
    mz /= len;
    this.facing = Math.atan2(mx, -mz);
    const step = this.speed * Math.min(dt, 0.1);
    const free = (x: number, z: number) => {
      for (const [ox, oz] of [[-RADIUS, -RADIUS], [RADIUS, -RADIUS], [-RADIUS, RADIUS], [RADIUS, RADIUS]] as const) {
        if (blocked(Math.floor(x + ox), Math.floor(z + oz))) return false;
      }
      return true;
    };
    const x0 = this.x;
    const z0 = this.z;
    // stuck inside something (placed on top of the player): walk out freely
    const inside = !free(this.x, this.z);
    const nx = this.x + mx * step;
    if (inside || free(nx, this.z)) this.x = nx;
    const nz = this.z + mz * step;
    if (inside || free(this.x, nz)) this.z = nz;
    const moved = Math.abs(this.x - x0) + Math.abs(this.z - z0) > 1e-6;
    this.walking = moved;
    if (!moved && this.target) this.target = undefined; // blocked on the way: give up
    return moved;
  }
}
