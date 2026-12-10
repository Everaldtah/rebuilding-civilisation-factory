"""Terrain tiles, detail variants and transition masks (ART_DIRECTION 7.1, 7.2, 7.4). System Python + numpy, no Blender.

Writes
  public/sprites/terrain/<type>.png        512 x 512 material texture, seamless (wraps), sampled by world position:
                                           cell (cx, cy) uses the 64 px square at ((cx*64) mod 512, (cy*64) mod 512)
  public/sprites/terrain/<type>_var.png    detail overlays (RGBA, soft alpha edges): row 0 = 8 x (64 x 64),
                                           row 1 = 4 x (128 x 128), row 2 = 2 x (256 x 256)
  public/sprites/terrain/water_normal.png  512 x 512 tileable ripple normal map (shallow + deep water)
  public/sprites/terrain/transitions.png   dual-grid masks, 16 corner cases x 2 variations, 64 x 64, white + alpha
  public/sprites/terrain/transitions_lip.png  same layout: the 1-2 px dark lip where organic ground meets hard ground
and a "terrain" block in public/sprites/sprites.json (key "_terrain").

Usage:  python art/pipeline/terrain_tiles.py [--types meadow,forest] [--force]
Light comes from the top-left (screen), relief is soft and has no cast shadows (tiles may be rotated).
"""
import colorsys
import json
import math
import os
import sys
import time

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
PUB = os.path.join(ROOT, "public", "sprites")
OUT = os.path.join(PUB, "terrain")
N = 512
LIGHT = np.array([-0.75, -0.66])     # light FROM the top-left, screen axes (x right, y down)
SAT_CAP = 0.45

# base / dark / light / accent (ART_DIRECTION 7.2)
PAL = {
    "forest": ("3F4A2E", "2C3522", "5A6A3E", "6B5634"),
    "meadow": ("5E7A3A", "4A6230", "7A9448", "8FA65A"),
    "brush": ("6E7442", "545A33", "8C8F55", "9A8F55"),
    "path": ("6B5A44", "4E4132", "86735A", "3D4A4C"),
    "concrete": ("7D7A72", "58554F", "9C988F", "56693A"),
    "sand": ("CDB991", "A8946B", "E2D3AE", "EDE6D6"),
    "ironsand": ("2E2C30", "1E1D21", "4A4850", "6A6870"),
    "salt": ("E8E6DE", "CFCBBE", "F4F2EC", "BDB7A6"),
    "travertine": ("D8CDB4", "B3A68A", "EAE2CF", "DCC83C"),
    "clay": ("A86F4B", "7D5034", "C48B64", "8E5A3C"),
    "rock": ("4D4C4A", "363533", "6B6965", "8A8884"),
    "shallow_water": ("3D6B73", "2F5860", "5A8C92", "CFE0DA"),
    "deep_water": ("24464F", "1A353C", "335A63", "2B525B"),
}
NAMES = {"forest": "Forest floor", "meadow": "Meadow (grass)", "brush": "Brush (forager ground)",
         "path": "Trampled path / mud (dirt)", "concrete": "Overgrown concrete (ruins)", "sand": "Beach sand",
         "ironsand": "Iron sand (black sand)", "salt": "Salt flat", "travertine": "Travertine (springs)",
         "clay": "Clay bank", "rock": "Basalt / cliff rock", "shallow_water": "Shallow water",
         "deep_water": "Deep water"}
PRIORITY = ["deep_water", "shallow_water", "sand", "salt", "path", "clay", "meadow", "brush", "forest", "travertine",
            "rock", "concrete"]
HARD = {"concrete", "rock"}


def hexrgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float64) / 255.0


# ----------------------------------------------------------------------------------------------- periodic fields
def fbm(n, seed, lo=2, hi=64, beta=1.6, aniso=(1.0, 1.0)):
    """Band-limited 1/f noise on an n x n torus (wraps). lo/hi = band in cycles per tile. Returns ~[-1, 1]."""
    rng = np.random.default_rng(seed)
    w = rng.standard_normal((n, n))
    F = np.fft.fft2(w)
    fy = np.fft.fftfreq(n) * n * aniso[1]
    fx = np.fft.fftfreq(n) * n * aniso[0]
    r = np.sqrt(fx[None, :] ** 2 + fy[:, None] ** 2)
    band = (r >= lo) & (r <= hi)
    filt = np.where(band, 1.0 / np.maximum(r, 1.0) ** beta, 0.0)
    out = np.real(np.fft.ifft2(F * filt))
    out /= (np.abs(out).max() + 1e-9)
    return out


def voronoi(n, cells, seed, jitter=1.0):
    """Toroidal Voronoi: returns (f1, f2, id) distance fields in px."""
    rng = np.random.default_rng(seed)
    g = int(np.sqrt(cells))
    step = n / g
    pts = []
    for i in range(g):
        for j in range(g):
            pts.append(((i + 0.5 + (rng.random() - 0.5) * jitter) * step, (j + 0.5 + (rng.random() - 0.5) * jitter) * step))
    pts = np.array(pts)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    f1 = np.full((n, n), 1e9)
    f2 = np.full((n, n), 1e9)
    ids = np.zeros((n, n), dtype=np.int32)
    for k, (px, py) in enumerate(pts):
        dx = np.abs(xx - px)
        dx = np.minimum(dx, n - dx)
        dy = np.abs(yy - py)
        dy = np.minimum(dy, n - dy)
        d = np.sqrt(dx * dx + dy * dy)
        closer = d < f1
        f2 = np.where(closer, f1, np.minimum(f2, d))
        ids = np.where(closer, k, ids)
        f1 = np.where(closer, d, f1)
    return f1, f2, ids


def specks(n, count, rmin, rmax, seed, squash=1.0):
    """Toroidal soft blobs: returns coverage [0,1] and a per-blob random tint field."""
    rng = np.random.default_rng(seed)
    cov = np.zeros((n, n))
    tint = np.zeros((n, n))
    for _ in range(count):
        cx, cy = rng.random() * n, rng.random() * n
        r = rng.uniform(rmin, rmax)
        a = rng.uniform(0, np.pi)
        R = int(np.ceil(r * 1.6)) + 1
        ys = (np.arange(int(cy) - R, int(cy) + R + 1)) % n
        xs = (np.arange(int(cx) - R, int(cx) + R + 1)) % n
        oy = np.arange(int(cy) - R, int(cy) + R + 1) - cy
        ox = np.arange(int(cx) - R, int(cx) + R + 1) - cx
        X, Y = np.meshgrid(ox, oy)
        u = (X * np.cos(a) + Y * np.sin(a)) / r
        v = (-X * np.sin(a) + Y * np.cos(a)) / (r * squash)
        d = np.sqrt(u * u + v * v)
        c = np.clip(1.2 - d, 0, 1) ** 0.8
        sub = cov[np.ix_(ys, xs)]
        t = rng.random()
        tint[np.ix_(ys, xs)] = np.where(c > sub, t, tint[np.ix_(ys, xs)])
        cov[np.ix_(ys, xs)] = np.maximum(sub, c)
    return np.clip(cov, 0, 1), tint


def shade(h, k=1.0):
    gy, gx = np.gradient(h)
    # wrap-correct gradient at the borders
    gx[:, 0] = (h[:, 1] - h[:, -1]) / 2
    gx[:, -1] = (h[:, 0] - h[:, -2]) / 2
    gy[0, :] = (h[1, :] - h[-1, :]) / 2
    gy[-1, :] = (h[0, :] - h[-2, :]) / 2
    return 1.0 + k * (gx * (-LIGHT[0]) * -1 + gy * (-LIGHT[1]) * -1)


def ramp(t, stops):
    """t in [0,1] -> colour via list of (pos, rgb)."""
    t = np.clip(t, 0, 1)
    out = np.zeros(t.shape + (3,))
    for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
        m = (t >= p0) & (t <= p1)
        u = ((t - p0) / max(p1 - p0, 1e-6))[..., None]
        out = np.where(m[..., None], c0 * (1 - u) + c1 * u, out)
    out = np.where((t < stops[0][0])[..., None], stops[0][1], out)
    out = np.where((t > stops[-1][0])[..., None], stops[-1][1], out)
    return out


def mixc(a, b, m):
    return a * (1 - m[..., None]) + b * m[..., None]


def cap_sat(rgb):
    flat = rgb.reshape(-1, 3)
    out = np.empty_like(flat)
    for i, (r, g, b) in enumerate(flat):
        h, l, s = colorsys.rgb_to_hls(r, g, b)
        out[i] = colorsys.hls_to_rgb(h, l, min(s, SAT_CAP))
    return out.reshape(rgb.shape)


def cap_sat_fast(rgb):
    mx = rgb.max(-1)
    mn = rgb.min(-1)
    l = (mx + mn) / 2
    d = mx - mn
    s = np.where(l < 0.5, d / np.maximum(mx + mn, 1e-6), d / np.maximum(2 - mx - mn, 1e-6))
    k = np.where(s > SAT_CAP, SAT_CAP / np.maximum(s, 1e-6), 1.0)
    # scale chroma around lightness: keeps hue and lightness, reduces HSL saturation proportionally
    return l[..., None] + (rgb - l[..., None]) * k[..., None]


# ----------------------------------------------------------------------------------------------- tile generators
def gen(t, seed, n=N, lines=True):
    base, dark, light, acc = (hexrgb(c) for c in PAL[t])
    S = lambda k: seed * 101 + k  # noqa: E731
    big = fbm(n, S(1), 1, 6, 1.2)
    mid = fbm(n, S(2), 6, 40, 1.4)
    fine = fbm(n, S(3), 40, n // 2, 0.6)
    h = 0.5 * big + 0.35 * mid + 0.15 * fine
    stops = [(0.0, dark), (0.5, base), (1.0, light)]
    if t == "meadow" or t == "brush" or t == "forest":
        blades = fbm(n, S(4), 30, n // 2, 0.5, aniso=(3.0, 0.6))
        tone = 0.5 + 0.28 * big + 0.22 * mid + 0.14 * blades
        rgb = ramp(tone, stops)
        h = 0.45 * mid + 0.3 * blades
        if t == "meadow":
            cov, tint = specks(n, 220, 1.5, 3.0, S(5))
            rgb = mixc(rgb, acc, cov * (tint > 0.4) * 0.85)
            fl, ft = specks(n, 40, 1.0, 1.6, S(6))
            rgb = mixc(rgb, np.array([0.9, 0.88, 0.78]), fl * (ft > 0.6) * 0.8)
        elif t == "brush":
            cov, tint = specks(n, 160, 3.0, 7.0, S(5), squash=0.45)
            rgb = mixc(rgb, acc * (0.85 + 0.3 * tint[..., None]), cov * 0.8)
            h = h + cov * 0.6
        else:
            cov, tint = specks(n, 520, 1.8, 4.2, S(5), squash=0.6)
            leaf = mixc(np.broadcast_to(acc, rgb.shape), hexrgb("8A6A3A"), tint * 0.6)
            rgb = mixc(rgb, leaf, cov * 0.75 * (0.5 + 0.5 * (mid > -0.2)))
            moss = np.clip((big - 0.25) * 3, 0, 1)
            rgb = mixc(rgb, light, moss * 0.35)
            h = h + cov * 0.4
    elif t == "path":
        tone = 0.5 + 0.35 * big + 0.25 * mid + 0.15 * fine
        rgb = ramp(tone, stops)
        ruts = fbm(n, S(4), 3, 12, 1.0, aniso=(0.25, 1.0))
        puddle = np.clip((-(big + 0.35 * ruts) - 0.55) * 6, 0, 1)
        rgb = mixc(rgb, acc, puddle * 0.85)
        peb, pt = specks(n, 420, 1.2, 3.2, S(5))
        rgb = mixc(rgb, ramp(0.55 + 0.45 * pt, stops), peb * 0.9)
        h = 0.5 * mid + 0.25 * peb - puddle * 0.3
    elif t == "concrete":
        # slabs on a 128 px grid with jittered seams, cracks, moss in seams and cracks, rust stains
        yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
        jit = fbm(n, S(4), 2, 8, 1.0) * 6
        sx = np.abs(((xx + jit) % 128) - 64)
        sy = np.abs(((yy - jit) % 128) - 64)
        seam = np.clip((np.maximum(sx, sy) - 61) / 2.0, 0, 1)
        f1, f2, ids = voronoi(n, 36, S(5), 1.0)
        crack = np.clip(1 - (f2 - f1) / 1.3, 0, 1) * np.clip((fbm(n, S(6), 1, 4, 1.0) - 0.1) * 4, 0, 1)
        if not lines:
            seam = seam * 0
            crack = crack * 0
        slab_t = (ids * 0.6180339) % 1.0
        tone = 0.48 + 0.12 * (slab_t - 0.5) + 0.25 * mid + 0.15 * fine
        rgb = ramp(tone, stops)
        lines = np.maximum(seam, crack)
        moss = np.clip(lines * 1.4 + np.clip((big - 0.1) * 2.2, 0, 1) * 0.6, 0, 1)
        rgb = mixc(rgb, hexrgb("2E2B26"), lines * 0.7)
        rgb = mixc(rgb, acc, np.clip(moss - 0.25, 0, 1) * 0.85)
        rust = np.clip((fbm(n, S(7), 6, 30, 1.2) - 0.45) * 4, 0, 1)
        rgb = mixc(rgb, hexrgb("7A4A30"), rust * 0.5)
        h = 0.3 * mid - lines * 0.15
    elif t in ("sand", "ironsand"):
        yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
        warp = fbm(n, S(4), 1, 5, 1.0) * 30
        rip = np.sin(2 * np.pi * (yy * 12 / n + xx * 4 / n) + warp / 8)
        tone = 0.5 + 0.3 * big + 0.15 * rip * 0.5 + 0.25 * fine
        rgb = ramp(tone, stops)
        h = 0.25 * rip + 0.3 * mid + 0.4 * fine
        if t == "sand":
            sh, st = specks(n, 90, 1.0, 2.2, S(5))
            rgb = mixc(rgb, acc, sh * 0.9)
        else:
            gl = (fbm(n, S(5), 120, n // 2, 0.2) > 0.55).astype(float)
            rgb = mixc(rgb, acc, gl * 0.8)
    elif t == "salt":
        f1, f2, ids = voronoi(n, 64, S(4), 0.9)
        edge = np.clip(1 - (f2 - f1) / 2.0, 0, 1) * (1.0 if lines else 0.0)
        tone = 0.55 + 0.2 * big + 0.15 * mid + 0.1 * fine
        rgb = ramp(tone, stops)
        rgb = mixc(rgb, acc, edge * 0.7)
        h = edge * 0.15 + 0.25 * mid
    elif t == "travertine":
        terr = (np.sin((big * 3.0 + mid * 0.6) * np.pi * 3) + 1) / 2
        rim = np.clip((terr - 0.9) * 8, 0, 1) * (1.0 if lines else 0.3)
        tone = 0.45 + 0.25 * big + 0.2 * mid + 0.1 * fine
        rgb = ramp(tone, stops)
        rgb = mixc(rgb, hexrgb("F2ECDD"), rim * 0.45)
        sul = np.clip((fbm(n, S(5), 6, 30, 1.2) - 0.55) * 4, 0, 1)
        rgb = mixc(rgb, acc, sul * 0.55)
        h = rim * 0.15 + 0.15 * terr + 0.2 * mid
    elif t == "clay":
        f1, f2, ids = voronoi(n, 49, S(4), 1.0)
        crack = np.clip(1 - (f2 - f1) / 1.5, 0, 1) * (1.0 if lines else 0.0)
        tone = 0.5 + 0.25 * big + 0.2 * mid + 0.15 * fine
        rgb = ramp(tone, stops)
        rgb = mixc(rgb, dark * 0.75, crack * 0.75)
        h = 0.4 * mid - crack * 0.15 + 0.05 * (f1 / 30)
    elif t == "rock":
        f1, f2, ids = voronoi(n, 49, S(4), 0.55)
        edge = np.clip(1 - (f2 - f1) / 2.2, 0, 1) * (1.0 if lines else 0.0)
        cell = (ids * 0.6180339) % 1.0
        tone = 0.45 + 0.18 * (cell - 0.5) + 0.25 * mid + 0.2 * fine
        rgb = ramp(tone, stops)
        rgb = mixc(rgb, hexrgb("232220"), edge * 0.8)
        gr, gt = specks(n, 240, 0.8, 1.8, S(5))
        rgb = mixc(rgb, acc, gr * 0.6)
        lich = np.clip((big - 0.35) * 3, 0, 1) * (mid > 0)
        rgb = mixc(rgb, hexrgb("6E7442"), lich * 0.35)
        h = (f1 / 25) * 0.25 - edge * 0.2 + 0.25 * mid + 0.2 * fine
    else:  # water
        rip = fbm(n, S(4), 8, 48, 1.1, aniso=(1.0, 1.6))
        tone = 0.5 + 0.25 * big + 0.2 * rip
        rgb = ramp(tone, stops)
        if t == "shallow_water":
            ca = np.clip((np.abs(fbm(n, S(5), 10, 40, 1.0)) < 0.05) * 1.0, 0, 1)
            rgb = mixc(rgb, light, ca * 0.35)
        h = rip * 0.3
    sh = shade(h * 3.0, 0.6 if t not in ("shallow_water", "deep_water") else 0.25)
    rgb = rgb * sh[..., None]
    rgb = cap_sat_fast(np.clip(rgb, 0, 1))
    return np.clip(rgb, 0, 1)


def to_img(rgb, alpha=None):
    a = (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)
    if alpha is None:
        return Image.fromarray(a, "RGB")
    al = (np.clip(alpha, 0, 1) * 255 + 0.5).astype(np.uint8)
    return Image.fromarray(np.dstack([a, al]), "RGBA")


def window(n, edge):
    """Soft rounded window: 0 at the border, 1 inside (edge = falloff width in px)."""
    u = np.arange(n) + 0.5
    d = np.minimum(u, n - u)
    w1 = np.clip(d / edge, 0, 1)
    w1 = w1 * w1 * (3 - 2 * w1)
    return w1[None, :] * w1[:, None]


def variants(t, seed):
    """Detail overlays: the type's own texture at another seed, with an irregular soft blotch alpha."""
    sheet = Image.new("RGBA", (512, 448), (0, 0, 0, 0))
    rects = {"v1": [], "v2": [], "v4": []}
    y = 0
    for key, size, count in (("v1", 64, 8), ("v2", 128, 4), ("v4", 256, 2)):
        for k in range(count):
            s = seed * 1000 + size * 10 + k
            tex = gen(t, s, n=size if size >= 128 else 128, lines=False)[:size, :size]
            blot = fbm(size if size >= 64 else 64, s + 7, 1, 6, 1.0)[:size, :size]
            alpha = np.clip((blot + 0.25) * 2.2, 0, 1) * window(size, size * 0.3)
            # darker or lighter patch so the overlay reads as variation, not a copy
            tex = tex * (0.9 if k % 2 else 1.07)
            sheet.paste(to_img(np.clip(tex, 0, 1), alpha * 0.85), (k * size, y))
            rects[key].append([k * size, y, size, size])
        y += size
    return sheet, rects


def water_normal(seed=7):
    h = fbm(N, seed, 8, 64, 1.2, aniso=(1.0, 1.4)) * 0.6 + fbm(N, seed + 1, 3, 10, 1.0) * 0.4
    gy, gx = np.gradient(h * 40)
    nx, ny = -gx, -gy
    nz = np.ones_like(h)
    L = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.dstack([nx / L * 0.5 + 0.5, ny / L * 0.5 + 0.5, nz / L * 0.5 + 0.5])
    return to_img(rgb)


def water_anim(n=256, frames=16, seed=3, waves=48):
    """Animated water ripple normals that tile in space AND loop in time: a sum of travelling cosine waves whose
    wave vectors are integer cycles per tile and whose phase speeds are integer cycles per loop, so frame `frames`
    equals frame 0 and every frame tiles seamlessly. Gradients are analytic (no finite-difference seams).
    Returns (atlas image 4 x 4 frames, height atlas) - normals in RGB (tangent space, +Z up), plus a 0-1 height."""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    u, v = xx / n, yy / n
    ks = []
    for _ in range(waves):
        while True:
            kx, ky = int(rng.integers(-9, 10)), int(rng.integers(-9, 10))
            k = math.hypot(kx, ky)
            if 2 <= k <= 7:
                break
        a = 1.0 / k ** 1.3                                    # longer waves stronger
        # deep-water dispersion feel: speed ~ sqrt(k); integer cycles per loop keeps it seamless
        m = max(1, int(round(math.sqrt(k) * 0.9))) * int(rng.choice([-1, 1]))
        ks.append((kx, ky, a, m, rng.uniform(0, 2 * math.pi)))
    cols = 4
    atlas = Image.new("RGB", (n * cols, n * ((frames + cols - 1) // cols)))
    hatlas = Image.new("L", atlas.size)
    for f in range(frames):
        t = f / frames
        h = np.zeros((n, n))
        gx = np.zeros((n, n))
        gy = np.zeros((n, n))
        for (kx, ky, a, m, ph) in ks:
            arg = 2 * math.pi * (kx * u + ky * v - m * t) + ph
            h += a * np.cos(arg)
            sn = -a * np.sin(arg) * 2 * math.pi
            gx += sn * kx
            gy += sn * ky
        s_ = 0.035                                           # slope scale -> gentle ripples
        nx, ny, nz = -gx * s_, -gy * s_, np.ones_like(h)
        L = np.sqrt(nx * nx + ny * ny + nz * nz)
        rgb = np.dstack([nx / L * 0.5 + 0.5, ny / L * 0.5 + 0.5, nz / L * 0.5 + 0.5])
        hh = (h - h.min()) / max(1e-6, h.max() - h.min())
        ox, oy = (f % cols) * n, (f // cols) * n
        atlas.paste(Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB"), (ox, oy))
        hatlas.paste(Image.fromarray((hh * 255 + 0.5).astype(np.uint8), "L"), (ox, oy))
    return atlas, hatlas


def transitions():
    """Dual-grid masks: piece index = TL*1 + TR*2 + BR*4 + BL*8 (bit set = higher-priority tile at that corner).
    Two variations per index. Edges of every piece match every other piece (shared noise is 64-px periodic; the
    per-variation noise is windowed to zero at the borders)."""
    n = 64
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    u, v = (xx + 0.5) / n, (yy + 0.5) / n
    common = fbm(n, 11, 2, 10, 1.2) * 0.22
    mask_img = Image.new("RGBA", (n * 16, n * 2), (255, 255, 255, 0))
    lip_img = Image.new("RGBA", (n * 16, n * 2), (0, 0, 0, 0))
    foam_img = Image.new("RGBA", (n * 16, n * 2), (0, 0, 0, 0))
    for var in range(2):
        extra = fbm(n, 40 + var, 2, 12, 1.1) * 0.18 * window(n, 14)
        for idx in range(16):
            tl, tr, br, bl = (idx >> 0) & 1, (idx >> 1) & 1, (idx >> 2) & 1, (idx >> 3) & 1
            f = (tl * (1 - u) * (1 - v) + tr * u * (1 - v) + br * u * v + bl * (1 - u) * v)
            g = f + common + extra
            # 12-20 px soft blend around the 0.5 contour
            m = np.clip((g - 0.5) / 0.22 + 0.5, 0, 1)
            m = m * m * (3 - 2 * m)
            if idx == 0:
                m = np.zeros_like(m)
            if idx == 15:
                m = np.ones_like(m)
            lip = np.clip(1 - np.abs(g - 0.36) / 0.05, 0, 1) * (0 < idx < 15)
            mask_img.paste(to_img(np.ones((n, n, 3)), m), (idx * n, var * n))
            lip_img.paste(to_img(np.zeros((n, n, 3)) + 0.12, lip * 0.55), (idx * n, var * n))
            # shoreline foam: a broken band just on the water (lower-priority) side of the contour
            # (an inner crisp line hugging the sand, a fainter broken wave line further out)
            inner = np.clip(1 - np.abs(g - 0.435) / 0.035, 0, 1) ** 0.7
            outer = np.clip(1 - np.abs(g - 0.33) / 0.025, 0, 1)
            brk = np.clip((fbm(n, 60 + var * 16 + idx, 3, 16, 1.0) - 0.4) * 5.0, 0, 1)
            foam = (inner * (0.55 + 0.45 * brk) * 0.95 + outer * brk * 0.45) * (0 < idx < 15)
            foam_img.paste(to_img(np.ones((n, n, 3)) * np.array([0xCF, 0xE0, 0xDA]) / 255.0, np.clip(foam, 0, 1)),
                           (idx * n, var * n))
    return mask_img, lip_img, foam_img


def main():
    a = sys.argv[1:]
    types = list(PAL)
    if "--types" in a:
        types = a[a.index("--types") + 1].split(",")
    os.makedirs(OUT, exist_ok=True)
    info = {}
    t0 = time.time()
    for k, t in enumerate(PAL):
        fn = f"terrain/{t}.png"
        vfn = f"terrain/{t}_var.png"
        if t in types:
            gen_t = time.time()
            to_img(gen(t, k + 1)).save(os.path.join(PUB, fn), optimize=True)
            sheet, rects = variants(t, k + 1)
            sheet.save(os.path.join(PUB, vfn), optimize=True)
            print(f"[terrain] {t}: {time.time() - gen_t:.1f}s")
        else:
            rects = {"v1": [[i * 64, 0, 64, 64] for i in range(8)], "v2": [[i * 128, 64, 128, 128] for i in range(4)],
                     "v4": [[i * 256, 192, 256, 256] for i in range(2)]}
        info[t] = dict(name=NAMES[t], file=fn, size=N, variants=dict(file=vfn, **rects), base="#" + PAL[t][0],
                       map="#" + PAL[t][0], hard=t in HARD, water=t.endswith("water"),
                       priority=PRIORITY.index(t) if t in PRIORITY else PRIORITY.index("sand"))
    water_normal().save(os.path.join(OUT, "water_normal.png"), optimize=True)
    wa, wh = water_anim()
    wa.save(os.path.join(OUT, "water_anim.png"), optimize=True)
    wh.save(os.path.join(OUT, "water_height.png"), optimize=True)
    m, lip, foam = transitions()
    m.save(os.path.join(OUT, "transitions.png"), optimize=True)
    lip.save(os.path.join(OUT, "transitions_lip.png"), optimize=True)
    foam.save(os.path.join(OUT, "transitions_foam.png"), optimize=True)
    block = dict(
        cell=64, tiles=info, waterNormal="terrain/water_normal.png",
        waterAnim=dict(file="terrain/water_anim.png", height="terrain/water_height.png", size=256, frames=16, cols=4,
                       fps=8, tiles=True, loops=True,
                       use="tangent-space normals (+Z up) for shallow_water and deep_water; sample by world position "
                           "(cell (cx, cy) -> ((cx*64) mod 256, (cy*64) mod 256)) in frame floor(t*fps) mod 16, "
                           "cross-fade to the next frame; light the water tile with it (strength 0.6 shallow, "
                           "0.35 deep); height (0-1) can brighten crests for foam glints in shallow water"),
        transitions=dict(file="terrain/transitions.png", lip="terrain/transitions_lip.png",
                         foam="terrain/transitions_foam.png", size=64, pieces=16,
                         variations=2, index="TL*1 + TR*2 + BR*4 + BL*8 (bit = higher-priority tile at that corner)",
                         priority=PRIORITY, lipFor=sorted(HARD), shoreline="drawn on the water side",
                         foamFor=["shallow_water", "deep_water"],
                         foamUse="draw the foam piece over the water side of any water/land pair (same index)"),
        sampling="material texture sampled by world position: cell (cx, cy) -> square ((cx*64) mod 512, (cy*64) mod 512)")
    sys.path.insert(0, HERE)
    import pack
    pack.with_lock(lambda J: J.__setitem__("_terrain", block))
    print(f"[terrain] done in {time.time() - t0:.1f}s -> {OUT}")


if __name__ == "__main__":
    main()
