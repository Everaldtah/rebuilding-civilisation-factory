// Camera: centre in cells, zoom in CSS px per cell (device px = zoom x devicePixelRatio). Smooth wheel zoom about the
// cursor (x1.15 per step, 120 ms ease-out, snapping to 32 / 64 px when a gesture ends within 3%, ART_DIRECTION 11),
// smooth follow of the player, free pan by drag (detaches the follow until the player moves again).

export const ZOOM_MIN = 6;
export const ZOOM_MAX = 128;
/** below this the world is drawn as a map (chart) */
export const CHART_BELOW = 16;
export const ZOOM_DEFAULT = 48;
const SNAPS = [32, 64];

export class Camera {
  x = 0;
  z = 0;
  zoom = ZOOM_DEFAULT;
  target = ZOOM_DEFAULT;
  /** CSS px size of the view and the device pixel ratio */
  vw = 1;
  vh = 1;
  dpr = 1;
  follow = true;
  private anchor: { sx: number; sy: number; wx: number; wz: number } | undefined;
  private zoomFrom = ZOOM_DEFAULT;
  private zoomT = 1;
  private lastWheel = 0;

  /** device px per cell */
  get s(): number {
    return this.zoom * this.dpr;
  }

  /** device px of world (0, 0), rounded so cell edges land on whole pixels at integer zooms */
  origin(): [number, number] {
    const s = this.s;
    return [Math.round((this.vw * this.dpr) / 2 - this.x * s), Math.round((this.vh * this.dpr) / 2 - this.z * s)];
  }

  /** CSS px -> world cells (ground plane) */
  toWorld(sx: number, sy: number): [number, number] {
    const [ox, oy] = this.origin();
    return [(sx * this.dpr - ox) / this.s, (sy * this.dpr - oy) / this.s];
  }

  /** world cells -> CSS px */
  toScreen(x: number, z: number): [number, number] {
    const [ox, oy] = this.origin();
    return [(ox + x * this.s) / this.dpr, (oy + z * this.s) / this.dpr];
  }

  zoomBy(factor: number, sx: number, sy: number, now: number): void {
    const t = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, this.target * factor));
    if (t === this.target) return;
    // while following the player, zoom about the screen centre (the player) instead of the cursor
    if (this.follow) {
      sx = this.vw / 2;
      sy = this.vh / 2;
    }
    const [wx, wz] = this.toWorld(sx, sy);
    this.anchor = { sx, sy, wx, wz };
    this.zoomFrom = this.zoom;
    this.target = t;
    this.zoomT = 0;
    this.lastWheel = now;
  }

  setZoom(z: number): void {
    this.zoom = this.target = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
    this.zoomT = 1;
    this.anchor = undefined;
  }

  pan(dxCss: number, dyCss: number): void {
    this.x -= dxCss / this.zoom;
    this.z -= dyCss / this.zoom;
    this.follow = false;
  }

  centerOn(x: number, z: number): void {
    this.x = x;
    this.z = z;
  }

  update(dt: number, now: number, fx?: number, fz?: number): void {
    // snap to a texel-exact zoom when the wheel gesture ends close to one
    if (this.zoomT >= 1 && now - this.lastWheel > 0.15 && this.lastWheel > 0) {
      this.lastWheel = 0;
      for (const sn of SNAPS) {
        if (this.target !== sn && Math.abs(this.target / sn - 1) < 0.03) {
          this.zoomFrom = this.zoom;
          this.target = sn;
          this.zoomT = 0;
          if (!this.anchor) this.anchor = { sx: this.vw / 2, sy: this.vh / 2, wx: this.x, wz: this.z };
        }
      }
    }
    if (this.zoomT < 1) {
      this.zoomT = Math.min(1, this.zoomT + dt / 0.12);
      const e = 1 - (1 - this.zoomT) ** 3;
      this.zoom = this.zoomFrom + (this.target - this.zoomFrom) * e;
      if (this.zoomT >= 1) this.zoom = this.target;
      if (this.anchor) {
        // keep the world point under the cursor fixed
        const a = this.anchor;
        this.x = a.wx - (a.sx - this.vw / 2) / this.zoom;
        this.z = a.wz - (a.sy - this.vh / 2) / this.zoom;
        if (this.zoomT >= 1) this.anchor = undefined;
      }
    }
    if (this.follow && fx !== undefined && fz !== undefined && !this.anchor) {
      const k = 1 - Math.exp(-dt * 8);
      this.x += (fx - this.x) * k;
      this.z += (fz - this.z) * k;
    }
  }
}
