// Inserter arms drawn from rotated parts (art/pipeline README, "Inserters"): sheet rows upper, fore, hand_open,
// hand_closed, each pointing north (up the screen) from its `pivot` to its `end`. The shoulder is the base sprite's
// `points.pivot`; the held item follows interp.ts heldItemPos (the swing path at hand height, rising mid-swing, and
// the item's own spot on the belt at pick-up), and a 2-bone IK puts the hand so the item sits there, the elbow
// always bent to the same side so the pose never flips. Rigid parts cannot reach every point on screen: a target
// down the screen (south, and down to a belt) is further away in 2D than the parts are long, as a 3D arm leaning
// towards the camera would look longer, so the parts stretch along their length (at most MAX_STRETCH) instead of
// stopping short. A hand whose pixels hang below its pivot (a basket on a rope) stays upright; a claw that points
// along the arm turns with the forearm.
import { heldItemPos, type PickPoint } from './interp';
import { HEIGHT_PX, P } from './projection';
import { ctx2d, makeCanvas, type Sprite } from './sprites';

/** the most the upper arm and forearm are stretched along their length to reach a far point */
const MAX_STRETCH = 1.25;

type Part = { row: number; pivot: [number, number]; end: [number, number] };

export interface ArmRig {
  upper: Part;
  fore: Part;
  open?: Part;
  closed?: Part;
  /** part lengths in sheet px */
  l1: number;
  l2: number;
  /** the hand hangs (drawn upright) rather than turning with the forearm */
  hang: boolean;
  /** item centre relative to the hand pivot, sheet px (unrotated) */
  item: [number, number];
  /** shadow offset of each row's part (shadow centroid - body centroid), sheet px */
  shadowOff: Map<number, [number, number]>;
}

export interface ArmPose {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  wx: number;
  wy: number;
  t1: number;
  t2: number;
  /** length scale of the upper arm and forearm (1 = as drawn) */
  st: number;
  /** screen point of the held item's centre */
  ix: number;
  iy: number;
}

const rigs = new WeakMap<Sprite, ArmRig | null>();

function centroid(src: CanvasImageSource, y0: number, w: number, h: number, dark: boolean): [number, number] | undefined {
  const c = makeCanvas(w, h);
  const g = ctx2d(c);
  g.drawImage(src, 0, y0, w, h, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  let sx = 0;
  let sy = 0;
  let sw = 0;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = (j * w + i) * 4;
      const wt = dark ? (255 - d[k]!) * (d[k + 3]! / 255) : d[k + 3]!;
      if (wt > 8) {
        sx += i * wt;
        sy += j * wt;
        sw += wt;
      }
    }
  }
  return sw > 0 ? [sx / sw, sy / sw] : undefined;
}

/** The rig of an arm-parts sprite (cached per loaded sprite), or null when the sheet is not in the parts format. */
export function armRig(arm: Sprite): ArmRig | null {
  const hit = rigs.get(arm);
  if (hit !== undefined) return hit;
  const parts = arm.e.parts;
  let rig: ArmRig | null = null;
  if (parts?.upper && parts.fore && !arm.procedural) {
    const len = (p: Part) => Math.hypot(p.end[0] - p.pivot[0], p.end[1] - p.pivot[1]);
    const fw = arm.e.frameW;
    const fh = arm.e.frameH;
    const hand = parts.hand_closed ?? parts.hand_open;
    const hb = hand ? centroid(arm.sheet.src, hand.row * fh, fw, fh, false) : undefined;
    const shadowOff = new Map<number, [number, number]>();
    if (arm.shadow) {
      for (const p of Object.values(parts)) {
        const b = centroid(arm.sheet.src, p.row * fh, fw, fh, false);
        const sh = centroid(arm.shadow.src, p.row * fh, fw, fh, true);
        if (b && sh) shadowOff.set(p.row, [sh[0] - b[0], sh[1] - b[1]]);
      }
    }
    rig = {
      upper: parts.upper,
      fore: parts.fore,
      open: parts.hand_open,
      closed: parts.hand_closed ?? parts.hand_open,
      l1: len(parts.upper),
      l2: len(parts.fore),
      hang: hand && hb ? hb[1] > hand.pivot[1] : true,
      item: hand && hb ? [hb[0] - hand.pivot[0], hb[1] - hand.pivot[1]] : [0, 0],
      shadowOff,
    };
  }
  rigs.set(arm, rig);
  return rig;
}

/**
 * Pose for an arm whose base anchor (footprint centre on the ground) is at screen (ax, ay), at zoom s.
 * (ox, oy) is the screen position of the world origin.
 */
export function armPose(rig: ArmRig, arm: Sprite, base: Sprite, ax: number, ay: number, ox: number, oy: number, s: number,
  a: { cx: number; cz: number; rot: number; reach: number; angle: number; pick?: PickPoint }): ArmPose {
  const kA = s / (arm.e.ppc ?? P);
  const kB = s / (base.e.ppc ?? P);
  const pv = base.e.points?.pivot;
  const lift = pv ? (base.e.anchorY - pv[1]) * kB : 0.3 * s;
  const sx = ax + (pv ? (pv[0] - base.e.anchorX) * kB : 0);
  const sy = ay - lift;
  // the held item's point (shared with interp.ts), then the wrist that puts the hand's item centre there
  const [hx, hz, hh] = heldItemPos(a.cx, a.cz, a.rot, a.reach, a.angle, a.pick);
  const tx = ox + hx * s;
  const ty = oy + hz * s - hh * HEIGHT_PX * (s / P);
  let wx = tx;
  let wy = ty;
  if (rig.hang) {
    wx -= rig.item[0] * kA;
    wy -= rig.item[1] * kA;
  } else {
    // a claw turns with the forearm: aim the wrist so its item point lands on the target (forearm ~ along the reach)
    const th = Math.atan2(tx - sx, -(ty - sy));
    const c = Math.cos(th);
    const n = Math.sin(th);
    wx -= (rig.item[0] * c - rig.item[1] * n) * kA;
    wy -= (rig.item[0] * n + rig.item[1] * c) * kA;
  }
  const vx = wx - sx;
  const vy = wy - sy;
  const d0 = Math.hypot(vx, vy) || 1e-6;
  // out of reach: stretch both parts along their length (screen foreshortening of an arm leaning down the screen)
  const st = Math.max(1, Math.min(MAX_STRETCH, d0 / ((rig.l1 + rig.l2) * kA)));
  const l1 = rig.l1 * kA * st;
  const l2 = rig.l2 * kA * st;
  const ux = vx / d0;
  const uy = vy / d0;
  const d = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min(d0, l1 + l2 - 1e-3));
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const A = Math.acos(Math.max(-1, Math.min(1, cosA)));
  // elbow bent counter-clockwise of the shoulder -> wrist line
  const ex = sx + l1 * (ux * Math.cos(A) + uy * Math.sin(A));
  const ey = sy + l1 * (-ux * Math.sin(A) + uy * Math.cos(A));
  wx = sx + ux * d;
  wy = sy + uy * d;
  const t1 = Math.atan2(ex - sx, -(ey - sy));
  const t2 = Math.atan2(wx - ex, -(wy - ey));
  // the item is drawn at its own point: the same path the items layer uses before and after the hand holds it
  return { sx, sy, ex, ey, wx, wy, t1, t2, st, ix: tx, iy: ty };
}

/** Draws the arm parts (upper, forearm, hand) in pose `p`. */
export function drawArmParts(g: CanvasRenderingContext2D, rig: ArmRig, arm: Sprite, p: ArmPose, s: number, holding: boolean): void {
  const sh = arm.sheet;
  sh.drawRot(g, 0, rig.upper.row, p.sx, p.sy, rig.upper.pivot[0], rig.upper.pivot[1], s, p.t1, p.st);
  sh.drawRot(g, 0, rig.fore.row, p.ex, p.ey, rig.fore.pivot[0], rig.fore.pivot[1], s, p.t2, p.st);
  const hand = holding ? rig.closed : rig.open;
  if (hand) sh.drawRot(g, 0, hand.row, p.wx, p.wy, hand.pivot[0], hand.pivot[1], s, rig.hang ? 0 : p.t2);
}

/** Draws the parts' shadows (multiplier sheet; the caller sets 'multiply'). */
export function drawArmShadow(g: CanvasRenderingContext2D, rig: ArmRig, arm: Sprite, p: ArmPose, s: number, holding: boolean): void {
  const sh = arm.shadow;
  if (!sh) return;
  const kA = s / (arm.e.ppc ?? P);
  const one = (part: Part | undefined, x: number, y: number, t: number, st: number) => {
    if (!part) return;
    const off = rig.shadowOff.get(part.row);
    if (!off) return;
    sh.drawRot(g, 0, part.row, x + off[0] * kA, y + off[1] * kA, part.pivot[0] + off[0], part.pivot[1] + off[1], s, t, st);
  };
  one(rig.upper, p.sx, p.sy, p.t1, p.st);
  one(rig.fore, p.ex, p.ey, p.t2, p.st);
  one(holding ? rig.closed : rig.open, p.wx, p.wy, rig.hang ? 0 : p.t2, 1);
}
