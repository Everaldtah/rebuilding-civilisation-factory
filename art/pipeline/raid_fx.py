"""The raid arena's effects (art/REQUESTS.md 17), drawn with numpy + PIL: original designs, supersampled 3x.

  fx_breach       fx/fx_breach.png       a vault breach (24 x 24 studs): the amber core bursts, shards fly out and
                                         fall, sparks, a dust ring rolls out along the ground; 10 frames, one-shot
  fx_sail_strike  fx/fx_sail_strike.png  a defence sail / attack swarm strike (10 x 40 studs): a white-gold beam
                                         straight down from the sky, a flash at its foot, a scorch ring with embers
                                         that outlives it; 6 frames, one-shot
Both: anchor = the ground point under the effect, normal blending, `loops: false`; each entry gets its `lo` copy here
(lo_set.regrid), so a rerun never drops it. Run: python art/pipeline/raid_fx.py
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lo_set  # noqa: E402
import pack  # noqa: E402
from terrain_tiles import hexrgb  # noqa: E402

PUB = pack.PUB
FXD = os.path.join(PUB, "fx")
P = 64                 # px per cell
HK = 35.4              # px per cell of height (rig K * 64)
SS = 3                 # supersampling


class Canvas:
    """Straight-alpha RGBA accumulator at SS x, painted source-over in boxes."""

    def __init__(self, w, h):
        self.w, self.h = w * SS, h * SS
        self.c = np.zeros((self.h, self.w, 3))
        self.a = np.zeros((self.h, self.w))

    def paint(self, x0, y0, color, alpha):
        """alpha: 2D array placed with its top-left at (x0, y0) (SS px); color: rgb or array like alpha + (3,)."""
        h, w = alpha.shape
        ax0, ay0 = max(0, -x0), max(0, -y0)
        bx0, by0 = max(0, x0), max(0, y0)
        bx1, by1 = min(self.w, x0 + w), min(self.h, y0 + h)
        if bx1 <= bx0 or by1 <= by0:
            return
        al = np.clip(alpha[ay0:ay0 + by1 - by0, ax0:ax0 + bx1 - bx0], 0, 1)
        col = np.asarray(color, dtype=np.float64)
        if col.ndim == 3:
            col = col[ay0:ay0 + by1 - by0, ax0:ax0 + bx1 - bx0]
        c = self.c[by0:by1, bx0:bx1]
        a = self.a[by0:by1, bx0:bx1]
        out = al + a * (1 - al)
        num = col * al[..., None] + c * (a * (1 - al))[..., None]
        self.c[by0:by1, bx0:bx1] = np.where(out[..., None] > 1e-6, num / np.maximum(out, 1e-6)[..., None], 0.0)
        self.a[by0:by1, bx0:bx1] = out

    def blob(self, x, y, r, color, alpha, sy=1.0):
        """Soft round blob (gaussian-ish) centred at frame px (x, y), radius r px, squashed by sy vertically."""
        R = int(math.ceil(r * 1.6 * SS)) + 2
        cx, cy = x * SS, y * SS
        x0, y0 = int(cx) - R, int(cy) - R
        yy, xx = np.mgrid[0:2 * R, 0:2 * R].astype(np.float64)
        d = np.sqrt(((xx + x0 + 0.5 - cx) / (r * SS)) ** 2 + ((yy + y0 + 0.5 - cy) / (r * SS * sy)) ** 2)
        self.paint(x0, y0, color, alpha * np.exp(-2.2 * d * d) * (d < 1.6))

    def poly(self, pts, color, alpha):
        """Filled polygon (frame px), hard edged at SS x (the downsample anti-aliases it)."""
        xs = [p[0] * SS for p in pts]
        ys = [p[1] * SS for p in pts]
        x0, y0 = int(math.floor(min(xs))) - 1, int(math.floor(min(ys))) - 1
        x1, y1 = int(math.ceil(max(xs))) + 2, int(math.ceil(max(ys))) + 2
        m = Image.new("L", (x1 - x0, y1 - y0), 0)
        ImageDraw.Draw(m).polygon([(x - x0, y - y0) for x, y in zip(xs, ys)], fill=255)
        self.paint(x0, y0, color, np.asarray(m, dtype=np.float64) / 255.0 * alpha)

    def line(self, x0, y0, x1, y1, width, color, alpha):
        dx, dy = x1 - x0, y1 - y0
        L = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / L * width / 2, dx / L * width / 2
        self.poly([(x0 + nx, y0 + ny), (x1 + nx, y1 + ny), (x1 - nx, y1 - ny), (x0 - nx, y0 - ny)], color, alpha)

    def image(self):
        """Box-downsample (premultiplied) to 1x."""
        h, w = self.h // SS, self.w // SS
        pm = self.c * self.a[..., None]
        pm = pm.reshape(h, SS, w, SS, 3).mean(axis=(1, 3))
        al = self.a.reshape(h, SS, w, SS).mean(axis=(1, 3))
        rgb = np.where(al[..., None] > 1e-6, pm / np.maximum(al, 1e-6)[..., None], 0.0)
        return np.dstack([np.clip(rgb, 0, 1), np.clip(al, 0, 1)])


def mix(a, b, t):
    return hexrgb(a) * (1 - t) + hexrgb(b) * t


def ease_out(t):
    t = min(1.0, max(0.0, t))
    return 1 - (1 - t) ** 3


def save_sheet(name, frames, W, H, **meta):
    sheet = np.zeros((H, W * len(frames), 4))
    for k, f in enumerate(frames):
        sheet[:, k * W:(k + 1) * W] = f
    Image.fromarray((np.clip(sheet, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA").save(
        os.path.join(FXD, f"{name}.png"), optimize=True)
    return dict(file=f"fx/{name}.png", frames=len(frames), frameW=W, frameH=H, cellsW=W / P, cellsH=H / P, **meta)


# ============================================================================================== breach
def breach():
    W, H = 384, 432
    AX, AY = 192, 256                   # the ground point under the vault core
    Z0 = 0.6                            # the core's height (cells)
    N = 10
    FPS = 8
    rng = np.random.default_rng(1703)
    shards = []
    for k in range(30):
        a = rng.uniform(0, 2 * math.pi)
        sp = rng.uniform(2.0, 4.8)
        big = k < 6                     # a few big pieces of the core among the splinters
        shards.append(dict(a=a, sp=sp * (0.7 if big else 1.0), vz=rng.uniform(1.5, 3.6),
                           s=rng.uniform(10.0, 14.0) if big else rng.uniform(5.0, 10.0), rot=rng.uniform(0, 6.3),
                           spin=rng.uniform(-14, 14), n=int(rng.integers(3, 5)), tone=rng.uniform(0, 1)))
    sparks = [dict(a=rng.uniform(0, 2 * math.pi), sp=rng.uniform(4.0, 6.5), up=rng.uniform(0.4, 1.8),
                   L=rng.uniform(0.05, 0.11)) for _ in range(16)]
    dust = [dict(a=2 * math.pi * k / 64 + rng.uniform(-0.05, 0.05), r=rng.uniform(0.85, 1.15), s=rng.uniform(0.8, 1.3),
                 z=rng.uniform(0.0, 1.0)) for k in range(64)]
    G = 7.0                             # cells / s^2

    def scr(x, y, z):
        return AX + x * P, AY + y * P - z * HK

    frames = []
    for f in range(N):
        t = f / FPS
        u = f / (N - 1)
        cv = Canvas(W, H)
        # the dust ring rolling out along the ground (back half first, the front half after the shards)
        R = 0.7 + 1.75 * ease_out(u * 1.15)
        da = 0.62 * (1 - u) ** 1.3 * min(1.0, f / 1.5 + 0.2)

        def dust_half(front):
            for d in sorted(dust, key=lambda q: math.sin(q["a"])):
                if (math.sin(d["a"]) > 0) != front:
                    continue
                r = R * d["r"]
                x, y = math.cos(d["a"]) * r, math.sin(d["a"]) * r
                sx, sy = scr(x, y, 0.12 + 0.3 * u * d["z"])
                rad = (13 + 15 * u) * d["s"]
                cv.blob(sx, sy, rad, mix('5E5446', '8C7F6C', 0.35 + 0.4 * d["z"]), da * 0.8, 0.8)
                cv.blob(sx - rad * 0.25, sy - rad * 0.3, rad * 0.6, hexrgb('A89A84'), da * 0.35, 0.8)
        if f >= 1:
            dust_half(False)
        # the core's flash (the arena adds its own blast ring on top)
        if f <= 2:
            k = (1.0, 0.6, 0.25)[f]
            cx, cy = scr(0, 0, Z0)
            cv.blob(cx, cy, 44 + 24 * f, hexrgb('F5B041'), 0.6 * k, 0.85)
            cv.blob(cx, cy, 20 + 10 * f, hexrgb('FFF2D0'), 0.95 * k, 0.85)
        # sparks: fast thin streaks, the first half second
        for s in sparks:
            if t > 0.5:
                break
            r0, r1 = s["sp"] * max(0.0, t - s["L"] * 0.5), s["sp"] * t
            z0 = Z0 + s["up"] * max(0.0, t - s["L"] * 0.5) - 0.5 * G * max(0.0, t - s["L"] * 0.5) ** 2
            z1 = Z0 + s["up"] * t - 0.5 * G * t * t
            x0, y0 = scr(math.cos(s["a"]) * r0, math.sin(s["a"]) * r0, max(0.0, z0))
            x1, y1 = scr(math.cos(s["a"]) * (r1 + 0.05), math.sin(s["a"]) * (r1 + 0.05), max(0.0, z1))
            cv.line(x0, y0, x1, y1, 1.7, hexrgb('FFF2D0'), 0.95 * (1 - t / 0.5))
        # shards: amber facets thrown out of the core, falling back; the light dies in them as they land
        order = []
        for sh in shards:
            ts = t
            z = Z0 + sh["vz"] * ts - 0.5 * G * ts * ts
            if z <= 0:
                # landed: the time it hit, slid a little further
                tl = (sh["vz"] + math.sqrt(sh["vz"] ** 2 + 2 * G * Z0)) / G
                dist = sh["sp"] * (tl + 0.25 * (1 - math.exp(-(ts - tl) * 6)))
                z = 0.0
                landed = True
            else:
                dist = sh["sp"] * ts
                landed = False
            x, y = math.cos(sh["a"]) * dist, math.sin(sh["a"]) * dist
            order.append((y, sh, x, y, z, landed))
        order.sort(key=lambda q: q[0])
        for _, sh, x, y, z, landed in order:
            sx, sy = scr(x, y, z)
            glow = max(0.0, 1 - t / 0.75)
            fade = 1.0 if u < 0.7 else max(0.0, 1 - (u - 0.7) / 0.3)
            if fade <= 0:
                continue
            ang = sh["rot"] + (0 if landed else sh["spin"] * t)
            s = sh["s"]
            pts = [(sx + math.cos(ang + 2 * math.pi * q / sh["n"]) * s * (1.0 if q % 2 == 0 else 0.55),
                    sy + math.sin(ang + 2 * math.pi * q / sh["n"]) * s * (1.0 if q % 2 == 0 else 0.55) * 0.8)
                   for q in range(sh["n"])]
            if glow > 0.05:
                cv.blob(sx, sy, s * 1.9, hexrgb('F5B041'), 0.35 * glow * fade)
            if not landed and t > 0.04:
                # a short trail behind a flying shard
                tp = t - 0.05
                zp = Z0 + sh["vz"] * tp - 0.5 * G * tp * tp
                px, py = scr(math.cos(sh["a"]) * sh["sp"] * tp, math.sin(sh["a"]) * sh["sp"] * tp, max(0.0, zp))
                cv.line(px, py, sx, sy, max(1.0, s * 0.5), hexrgb('FFD27A'), 0.35 * glow * fade)
            # facets: the lit top-left half, the shaded rest; the colour cools as the light leaves the shard
            lit = mix('FFE2A8', 'B88A4A', 1 - glow)
            mid = mix('F5B041', '8A5A22', 1 - glow) * (0.9 + 0.2 * sh["tone"])
            dk = mix('B0661A', '4A2E14', 1 - glow)
            cv.poly(pts, dk, fade)
            c0 = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
            half = [c0] + [pts[q] for q in range(len(pts)) if (pts[q][0] - c0[0]) + (pts[q][1] - c0[1]) < s * 0.4]
            if len(half) >= 3:
                cv.poly(half, mid, fade)
            cv.poly([(c0[0] + (p[0] - c0[0]) * 0.45 - s * 0.12, c0[1] + (p[1] - c0[1]) * 0.45 - s * 0.12) for p in pts],
                    lit, 0.9 * fade)
        if f >= 1:
            dust_half(True)
        frames.append(cv.image())
    return save_sheet("fx_breach", frames, W, H, fps=FPS, anchorX=AX, anchorY=AY, loops=False,
                      use="a vault breach (one-shot, 10 frames at 8 fps): the amber core bursts at about 0.6 cell "
                          "high, shards fly out and fall, a dust ring rolls out; anchor = the ground under the core")


# ============================================================================================== sail strike
def sail_strike():
    W, H = 160, 448
    AX, AY = 80, 376                    # the beam's foot on the ground
    N = 6
    FPS = 8
    rng = np.random.default_rng(4111)
    sparks = [dict(a=rng.uniform(0, 2 * math.pi), sp=rng.uniform(1.4, 2.6), up=rng.uniform(0.8, 2.4))
              for _ in range(16)]
    yy, xx = np.mgrid[0:H * SS, 0:W * SS].astype(np.float64)
    xx = (xx + 0.5) / SS
    yy = (yy + 0.5) / SS
    frames = []
    core_w = [1.2, 3.6, 3.0, 2.0, 0.9, 0.0]
    halo_w = [5.0, 15.0, 13.5, 10.0, 6.0, 0.0]
    bright = [0.75, 1.0, 0.95, 0.7, 0.4, 0.0]
    for f in range(N):
        cv = Canvas(W, H)
        t = f / FPS
        # the scorch on the ground: a dark disc and a charred rim (a ground circle is a circle on screen)
        if f >= 1:
            R = 26 + 16 * ease_out((f - 1) / 3)
            d = np.sqrt((xx - AX) ** 2 + (yy - AY) ** 2)
            ang = np.arctan2(yy - AY, xx - AX)
            wob = 1 + 0.045 * np.sin(ang * 5 + 1.3) + 0.035 * np.sin(ang * 11 + 0.4) + 0.025 * np.sin(ang * 17 + 2.0)
            dd = d / (R * wob)
            disc = np.clip(1.2 - dd, 0, 1) ** 0.8 * 0.62
            cv.paint(0, 0, hexrgb('2E2620'), disc)
            rim = np.exp(-((dd - 0.92) / 0.09) ** 2)
            cv.paint(0, 0, hexrgb('1E1914'), rim * 0.55)
            ember = max(0.0, 1 - (f - 1) / 4.5)
            if ember > 0:
                noise = 0.5 + 0.5 * np.sin(ang * 23 + f * 0.7) * np.sin(ang * 9 - f)
                cv.paint(0, 0, hexrgb('FF8A2A'), np.exp(-((dd - 0.8) / 0.07) ** 2) * noise * 0.8 * ember)
        # the foot: a white-gold flash spreading over the ground
        if f <= 3:
            k = (1.0, 0.85, 0.5, 0.2)[f]
            cv.blob(AX, AY, 18 + 12 * f, hexrgb('F7D58A'), 0.6 * k, 0.72)
            cv.blob(AX, AY - 6, 9 + 4 * f, hexrgb('FFFFFF'), 0.95 * k, 0.8)
        # the beam: a gold halo and a white core, from the sky (faded in at the top) down to the foot
        if core_w[f] > 0:
            top = np.clip(yy / (AY * 0.45), 0, 1) ** 1.5
            below = np.clip((AY + 4 - yy) / 6.0, 0, 1)
            shimmer = 1 + 0.12 * np.sin(yy * 0.09 + f * 2.1)
            dx = np.abs(xx - AX)
            halo = np.exp(-(dx / (halo_w[f] * shimmer)) ** 2) * 0.6 * bright[f] * top * below
            cv.paint(0, 0, hexrgb('F2C66A'), halo)
            core = np.exp(-(dx / max(0.6, core_w[f])) ** 4) * bright[f] * top * below
            cv.paint(0, 0, mix('FFF6DA', 'FFFFFF', 0.6), core)
        # sparks kicked up at the foot
        if 1 <= f <= 4:
            tt = (f - 0.5) / FPS
            for s in sparks:
                r = s["sp"] * tt
                z = s["up"] * tt - 0.5 * 6.0 * tt * tt
                if z < 0:
                    continue
                x = AX + math.cos(s["a"]) * r * P
                y = AY + math.sin(s["a"]) * r * P - z * HK
                cv.blob(x, y, 1.6, hexrgb('FFE9A8'), 0.9 * (1 - (f - 1) / 4))
        frames.append(cv.image())
    del t
    return save_sheet("fx_sail_strike", frames, W, H, fps=FPS, anchorX=AX, anchorY=AY, loops=False,
                      use="a defence sail / attack swarm strike (one-shot, 6 frames at 8 fps): a white-gold beam "
                          "straight down onto the anchor (the ground point hit), a flash, a scorch ring with embers")


def main():
    os.makedirs(FXD, exist_ok=True)
    ent = {"fx_breach": breach(), "fx_sail_strike": sail_strike()}
    for k, e in ent.items():
        f, w2, h2 = lo_set.regrid(e["file"], e["frameW"], e["frameH"])
        e["lo"] = dict(file=f, frameW=w2, frameH=h2, anchorX=round(e["anchorX"] / 2, 1), anchorY=round(e["anchorY"] / 2, 1),
                       ppc=32)

    def put(J):
        for k, e in ent.items():
            J[k] = e
    pack.with_lock(put)
    print(f"[raid_fx] wrote {', '.join(ent)}")


if __name__ == "__main__":
    main()
