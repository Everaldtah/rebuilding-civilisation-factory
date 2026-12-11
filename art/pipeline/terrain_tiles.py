"""Terrain tiles, detail variants and transition masks (ART_DIRECTION 7.1, 7.2, 7.4). System Python + numpy, no Blender.

Writes
  public/sprites/terrain/<type>.png        512 x 512 material texture, seamless (wraps), sampled by world position:
                                           cell (cx, cy) uses the 64 px square at ((cx*64) mod 512, (cy*64) mod 512)
  public/sprites/terrain/<type>_var.png    detail overlays (RGBA, soft alpha edges): row 0 = 8 x (64 x 64),
                                           row 1 = 4 x (128 x 128), row 2 = 2 x (256 x 256)
  public/sprites/terrain/water_normal.png  512 x 512 tileable ripple normal map (shallow + deep water)
  public/sprites/terrain/transitions.png   dual-grid masks, 16 corner cases x 2 variations, 64 x 64, white + alpha
  public/sprites/terrain/transitions_lip.png  same layout: the 1-2 px dark lip where organic ground meets hard ground
  public/sprites/terrain/transitions_shore.png same layout: land coverage for a water / land pair (the shore): one
                                           smooth contour per piece, crisp 2-3 px edge, no specks
  public/sprites/terrain/transitions_foam.png  same layout: shoreline foam cut for the shore masks (water side only)
and a "terrain" block in public/sprites/sprites.json (key "_terrain").

Usage:  python art/pipeline/terrain_tiles.py [--types meadow,forest] [--force] [--transitions-only]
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

# The Moon (Regions.MOON terrain colours: ground 8a8884, basalt 4d4c4a, rock a6a39e, slate 5e5c59) and the four Earth
# regions' material sets (src/render/areas.ts AREA_PALETTES, layer -> base / dark / light / accent). These go to the
# `_terrain.regionTiles` block (loaded per area), not to `tiles` (loaded for every map).
MOON = {
    "regolith": ("8A8884", "5E5C59", "A6A39E", "4D4C4A"),
    "regolith_dark": ("5E5C59", "4D4C4A", "7A7874", "3E3D3B"),
    "mare": ("4D4C4A", "3E3D3B", "626160", "5E5C59"),
}
MOON_NAMES = {"regolith": "Moon regolith", "regolith_dark": "Moon regolith (dark, shadowed)",
              "mare": "Moon mare basalt"}
MOON_AS = {"regolith": "meadow", "regolith_dark": "brush", "mare": "path"}     # priority / transition stand-ins
REGION_PAL = {
    "cinderkeep": dict(meadow=("6E7E3E", "556232", "899A50", "A2A866"), forest=("46502F", "323A23", "5E6C3F", "6B5634"),
                       brush=("7A7A46", "5E5E36", "969458", "A89A5C"), sand=("D8C7A0", "B3A07A", "EADCBA", "F1EADA"),
                       shallow_water=("2F7F88", "236670", "4C9AA2", "CFE0DA"),
                       deep_water=("1F4F5A", "173E47", "2C6170", "28565F")),
    "america": dict(meadow=("7A7A44", "5E5E34", "959458", "A89A5C"), forest=("3A4430", "283022", "525E42", "6E4A32"),
                    brush=("857C4A", "685F38", "A0965E", "B0A062"), sand=("CBB894", "A6936E", "E0D0AE", "ECE4D4"),
                    shallow_water=("3B6A6E", "2D575B", "58888C", "CFE0DA"),
                    deep_water=("22444C", "19343B", "30575F", "2A4E56")),
    "amazon": dict(meadow=("4C6A34", "3A5228", "648442", "78964E"), forest=("2F3E26", "212C1B", "445838", "5A4A2E"),
                   brush=("5E6C3A", "48532C", "76854A", "8A8A50"), sand=("B9A27A", "94805C", "CDBA94", "E0D4BC"),
                   shallow_water=("5A6448", "465038", "727C5C", "CFE0DA"),
                   deep_water=("3A4232", "2C3326", "4A5440", "424A38")),
    "india": dict(meadow=("78753E", "5C5A30", "928E52", "A49556"), forest=("424A2C", "2E3420", "5A643C", "6E5232"),
                  brush=("86783F", "685D31", "A09254", "B0985A"), sand=("D4BC90", "AE966C", "E6D2AC", "EFE5D2"),
                  shallow_water=("357078", "285C63", "528D94", "CFE0DA"),
                  deep_water=("1F4A52", "173A41", "2C5C65", "28545C")),
}
REGION_TITLE = {"cinderkeep": "Cinderkeep (volcanic island)", "america": "Pacific coast",
                "amazon": "Rainforest", "india": "Coromandel coast"}
LAYER_OF = {"meadow": "meadow", "forest": "forest", "brush": "brush", "sand": "beach", "shallow_water": "water",
            "deep_water": "deep"}                       # terrain.ts layer names (useMaterials `by` / material.meadow)
BASE_TYPES = list(PAL)
PAL.update(MOON)
for _r, _sets in REGION_PAL.items():
    for _k, _c in _sets.items():
        PAL[f"{_r}_{_k}"] = _c


# The planets' ground (art/REQUESTS.md section 11): one tile per material a world uses, in that world's colour as
# src/render/areas.ts materialColor gives it (WORLDS colours, else the planet's terrain pair, else Earth / engine
# defaults), under the land saturation cap. Named `<area>_<material>`; `_terrain.regions[area]` maps the palette
# layers (meadow = ground, forest = accent, brush = extra) and every `mat:<key>` tag to them.
_ENGINE = {"Basalt": "1E1E25", "CrackedLava": "E89C4A", "Glacier": "65B0EA", "Ice": "81C2E0", "Rock": "666C6F",
           "Salt": "C6BDB5", "Sand": "8F7E5F", "Slate": "3F7F6B", "Snow": "C3C7DA", "Grass": "6A8C42",
           "Ground": "7A6042", "Mud": "6E563E"}
PLANET_BODY = {"mars": "Mars", "ceres": "Ceres", "jupiter": "Europa", "mercury": "Mercury", "saturn": "Titan",
               "uranus": "Miranda", "neptune": "Triton", "pluto": "Pluto"}
# material -> generator style; (area, material) overrides
_STYLE = {"Sand": "dust", "Ground": "dust", "Rock": "rockfield", "Basalt": "mare", "Snow": "snow", "Glacier": "glacier",
          "Ice": "ice", "Slate": "regolith", "Salt": "salt", "Mud": "tholin", "CrackedLava": "scorched"}
_STYLE_AT = {("mars", "Ground"): "dune", ("mars", "Snow"): "frost", ("mercury", "Snow"): "frost",
             ("saturn", "Sand"): "dune", ("uranus", "Rock"): "grooves", ("neptune", "Rock"): "dimples",
             ("jupiter", "Slate"): "mottle"}


def _rgb(c):
    c = c.lstrip("#")
    return np.array([int(c[k:k + 2], 16) / 255.0 for k in (0, 2, 4)])


def _hx(c):
    return c.lstrip("#").upper()


def _mix(a, b, t):
    ra, rb = _rgb(a), _rgb(b)
    return "".join(f"{int(round(v * 255)):02X}" for v in ra * (1 - t) + rb * t)


def _shade(a, k):
    return "".join(f"{int(round(min(1, v * k) * 255)):02X}" for v in _rgb(a))


def _cap(c, cap=0.45):
    r, g, b = _rgb(c)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    return "".join(f"{int(round(v * 255)):02X}" for v in colorsys.hls_to_rgb(h, l, min(s, cap)))


def _land(c, other):
    """areas.ts landPal: base, dark, light, accent (accent leans to the neighbour colour)."""
    b = _cap(c)
    r, g, bb = _rgb(b)
    bright = 0.2126 * r + 0.7152 * g + 0.0722 * bb > 0.7
    return (b, _cap(_shade(b, 0.84 if bright else 0.74)), _cap(_mix(b, "FFFFFF", 0.4 if bright else 0.2)),
            _cap(_mix(b, other, 0.4)))


def _planet_tables():
    data = os.path.join(ROOT, "data")
    planets = {p["id"]: p for p in json.load(open(os.path.join(data, "planets.json"), encoding="utf-8"))["list"]}
    worlds = json.load(open(os.path.join(data, "regions.json"), encoding="utf-8"))["WORLDS"]
    pal, style, regions, names = {}, {}, {}, {}
    for area, body in PLANET_BODY.items():
        T = planets[area]["terrain"]
        W = worlds.get(area, {})
        colors = W.get("colors") if isinstance(W.get("colors"), dict) else {}
        mats = W.get("mats") if isinstance(W.get("mats"), dict) else {}

        def color(m):
            pair = {T.get("ground"): T.get("groundColor"), T.get("accent"): T.get("accentColor"),
                    T.get("extra"): T.get("extraColor")}
            return _hx(colors.get(m) or pair.get(m) or _ENGINE.get(m, "808080"))
        ground = color(T["ground"])
        reg = {}

        def add(key, mat, c, st, label):
            t = f"{area}_{key}"
            if t not in pal:
                pal[t] = _land(c, ground)
                style[t] = st
                names[t] = f"{body}: {label}"
            return t
        layer_mat = {"meadow": T.get("ground"), "forest": T.get("accent"), "brush": T.get("extra")}
        for layer, m in layer_mat.items():
            if m:
                reg[layer] = add(m.lower(), m, color(m), _STYLE_AT.get((area, m), _STYLE.get(m, "dust")), m)
        for key, m in mats.items():
            if key == "ground":
                continue
            reg[f"mat:{key}"] = add(m.lower(), m, color(m), _STYLE_AT.get((area, m), _STYLE.get(m, "dust")), m)
        if area == "saturn":
            # Titan: the dunes the map lays with no named material (areas.ts: half ground, half the extra material),
            # the damp lake shore, and the methane lakes
            reg["mat:dune"] = add("dune", None, _mix(ground, color(T["extra"]), 0.5), "dune", "tholin dunes")
            reg["beach"] = add("shore", None, _mix(ground, T["liquidColor"], 0.35), "tholin", "damp lake shore")
            t = f"{area}_methane"
            liq = _hx(T["liquidColor"])
            pal[t] = (liq, _shade(liq, 0.7), _mix(liq, ground, 0.5), "D9A441")
            style[t] = "methane"
            names[t] = f"{body}: methane lake"
            reg["water"] = reg["deep"] = t
        regions[area] = reg
    return pal, style, regions, names


PLANET_PAL, PLANET_STYLE, PLANET_REGIONS, PLANET_NAMES = _planet_tables()
PAL.update(PLANET_PAL)

# file stems that differ from the type: terrain/brush.png is the brush bush sprite sheet (b_terrain "brush"), so the
# brush ground material is written beside it
FILE_STEM = {"brush": "brush_ground"}


def split_type(t):
    """(region or None, base kind) of a tile type."""
    if t in PLANET_PAL:
        return t.split("_", 1)[0], t
    for r in REGION_PAL:
        if t.startswith(r + "_"):
            return r, t[len(r) + 1:]
    return None, t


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


def stones(n, count, rmin, rmax, seed):
    """Toroidal angular stones: irregular convex polygons (5-7 sides) with a flat top and bevelled facets lit from
    the upper left. Returns (coverage, tint, shade -1..1, contact shadow, height: planar facets up to a flat top)."""
    rng = np.random.default_rng(seed)
    cov = np.zeros((n, n))
    tint = np.zeros((n, n))
    shade = np.zeros((n, n))
    shad = np.zeros((n, n))
    hgt = np.zeros((n, n))
    la = -0.75 * np.pi                                     # light from the upper left (image y down)
    for _ in range(count):
        cx, cy = rng.random() * n, rng.random() * n
        r = rng.uniform(rmin, rmax)
        m = int(rng.integers(5, 8))
        a0 = rng.uniform(0, 2 * np.pi)
        ths = a0 + 2 * np.pi * (np.arange(m) + rng.uniform(-0.25, 0.25, m)) / m
        rk = rng.uniform(0.75, 1.1, m) * np.where(np.arange(m) % 2 == 0, 1.0, rng.uniform(0.6, 1.0))
        R = int(np.ceil(r * 1.4)) + 4
        ys = (np.arange(int(cy) - R, int(cy) + R + 1)) % n
        xs = (np.arange(int(cx) - R, int(cx) + R + 1)) % n
        X, Y = np.meshgrid(np.arange(int(cx) - R, int(cx) + R + 1) - cx, np.arange(int(cy) - R, int(cy) + R + 1) - cy)

        def poly(X, Y):
            ds = np.stack([(X * np.cos(t) + Y * np.sin(t)) / (r * k) for t, k in zip(ths, rk)])
            return ds.max(0), ds.argmax(0)
        d, kk = poly(X, Y)
        c = np.clip((1 - d) * r / 1.1, 0, 1)
        top = 0.55 + rng.uniform(-0.1, 0.1)
        sh = np.where(d < top, 0.25, np.cos(ths[kk] - la))
        ds_, _ = poly(X - 1.8, Y - 2.2)
        sw = np.clip((1 - ds_) * r / 2.0, 0, 1)
        idx = np.ix_(ys, xs)
        sub = cov[idx]
        t = rng.random()
        newer = c > sub
        tint[idx] = np.where(newer, t, tint[idx])
        shade[idx] = np.where(newer, sh, shade[idx])
        cov[idx] = np.maximum(sub, c)
        shad[idx] = np.maximum(shad[idx], sw)
        hgt[idx] = np.maximum(hgt[idx], np.clip(np.minimum(1 - d, 1 - top), 0, None) * r * 0.22)
    return np.clip(cov, 0, 1), tint, shade, np.clip(shad - cov, 0, 1), hgt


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
    region, t = split_type(t)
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
    elif t in MOON:
        rgb, h = moon_ground(t, n, S, big, mid, fine, stops, base, dark, light, acc, lines)
    elif t in PLANET_PAL:
        rgb, h = planet_ground(PLANET_STYLE[t], n, S, big, mid, fine, stops, base, dark, light, acc, lines)
    else:  # water
        rip = fbm(n, S(4), 8, 48, 1.1, aniso=(1.0, 1.6))
        tone = 0.5 + 0.25 * big + 0.2 * rip
        rgb = ramp(tone, stops)
        if t == "shallow_water":
            ca = np.clip((np.abs(fbm(n, S(5), 10, 40, 1.0)) < 0.05) * 1.0, 0, 1)
            rgb = mixc(rgb, light, ca * 0.35)
        h = rip * 0.3
    if region in REGION_PAL:
        rgb, h = region_fx(region, t, rgb, h, n, S, big, mid, base, dark, light, acc)
    sh = shade(h * 3.0, 0.6 if t not in ("shallow_water", "deep_water") and PLANET_STYLE.get(t) != "methane" else 0.25)
    rgb = rgb * sh[..., None]
    rgb = cap_sat_fast(np.clip(rgb, 0, 1))
    if n == N:
        rgb = flatten_macro(rgb)
    return np.clip(rgb, 0, 1)


MACRO_CAP = 2.0 / 255      # max std of the tile-period luminance (<= 3 cycles per tile)


def flatten_macro(rgb, cap=MACRO_CAP, band=3.0):
    """The tile repeats every 8 cells, so a blob at 1-3 cycles per tile reads as bands across the map (Mars sand,
    round 6). Scale that part of the luminance down to `cap` (a gain, so hues keep); finer detail is untouched and
    the tile still wraps. Tiles already under the cap come out unchanged."""
    n = rgb.shape[0]
    L = rgb @ np.array([0.299, 0.587, 0.114])
    f = np.fft.fftfreq(n) * n
    r = np.sqrt(f[None, :] ** 2 + f[:, None] ** 2)
    low = np.real(np.fft.ifft2(np.fft.fft2(L) * ((r > 0) & (r <= band))))
    sd = low.std()
    if sd <= cap:
        return rgb
    cut = low * (1 - cap / sd)
    return rgb * ((L - cut) / np.maximum(L, 1e-3))[..., None]


def craters_field(n, count, rmin, rmax, seed, fresh=0.15):
    """Toroidal craters: returns (height, albedo offset). Bowl below a raised rim; some fresh ones with bright rims."""
    rng = np.random.default_rng(seed)
    H = np.zeros((n, n))
    A = np.zeros((n, n))
    for _ in range(count):
        cx, cy = rng.random() * n, rng.random() * n
        r = rmin + (rmax - rmin) * rng.random() ** 2.2
        R = int(np.ceil(r * 1.8)) + 1
        ys = np.arange(int(cy) - R, int(cy) + R + 1)
        xs = np.arange(int(cx) - R, int(cx) + R + 1)
        X, Y = np.meshgrid(xs - cx, ys - cy)
        th = np.arctan2(Y, X)
        p0, p1, p2 = rng.uniform(0, 2 * np.pi, 3)
        # not a ring: the outline wanders, the rim is high on one side and slumped on the other, the floor is soft
        d = np.sqrt(X * X + Y * Y) / r * (1 + 0.07 * np.sin(3 * th + p1) + 0.04 * np.sin(5 * th + p2))
        side = np.clip(0.55 + 0.45 * np.cos(th - p0) + 0.15 * np.sin(4 * th + p2), 0.1, 1.2)
        bowl = -0.5 * np.clip(1 - d * d, 0, 1) ** 0.8
        rim = 0.23 * side * np.exp(-((d - 1.02) / 0.34) ** 2)
        young = rng.random() < fresh
        a = (-0.045 * np.clip((0.95 - d) / 0.25, 0, 1)
             + (0.1 if young else 0.02) * side * np.exp(-((d - 1.05) / 0.4) ** 2))
        if young:
            a = a + 0.05 * np.exp(-np.clip(d - 1, 0, None) / 0.6) * (d > 1)
        idx = np.ix_(ys % n, xs % n)
        H[idx] += (bowl + rim) * min(1.0, r / 10.0)
        A[idx] += a
    return H, A


def moon_ground(t, n, S, big, mid, fine, stops, base, dark, light, acc, lines):
    """Regolith: fine dust grain, craters of all sizes, scattered blocks; mare: smoother basalt with wrinkle ridges
    and fewer, softer craters. No saturation (the Moon is grey)."""
    grain = fbm(n, S(4), n // 4, n // 2, 0.3)
    if t == "mare":
        tone = 0.5 + 0.22 * big + 0.15 * mid + 0.08 * grain
        ridge = np.clip(1 - np.abs(fbm(n, S(5), 3, 10, 1.2)) * 14, 0, 1) * (0.5 if lines else 0.2)
        Hc, Ac = craters_field(n, 40, 2.0, 12.0, S(6), 0.08)
        tone = tone + Ac + 0.05 * ridge
        h = 0.25 * mid + 0.08 * ridge + 0.8 * Hc + 0.05 * grain
    else:
        tone = 0.5 + 0.26 * big + 0.2 * mid + 0.08 * grain
        Hc, Ac = craters_field(n, 90 if t == "regolith" else 70, 1.5, 22.0, S(6), 0.18)
        tone = tone + Ac
        h = 0.3 * mid + 1.0 * Hc + 0.06 * grain
    rgb = ramp(tone, stops)
    blocks, bt = specks(n, 140 if t != "mare" else 60, 0.7, 1.8, S(7))
    rgb = mixc(rgb, ramp(0.62 + 0.35 * bt, stops), blocks * 0.8)
    h = h + blocks * 0.4
    if t != "mare":
        dk, _ = specks(n, 60, 0.8, 1.6, S(8))
        rgb = mixc(rgb, acc, dk * 0.6)
    return rgb, h


def planet_ground(style, n, S, big, mid, fine, stops, base, dark, light, acc, lines):
    """The planets' materials (section 11). Each returns (rgb, height); colours come from the tile's own ramp."""
    grain = fbm(n, S(4), n // 4, n // 2, 0.3)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    if style in ("dust", "dune"):
        # wind-blown dust: ripples (dunes: long crests), a scatter of dark stones, a few soft old craters
        warp = fbm(n, S(5), 1, 5, 1.0) * (40 if style == "dune" else 24)
        k = (5, 2) if style == "dune" else (14, 5)
        rip = np.sin(2 * np.pi * (yy * k[0] / n + xx * k[1] / n) + warp / 8)
        crest = np.clip(rip, 0, 1) ** (2.5 if style == "dune" else 1.0)
        tone = 0.5 + 0.28 * big + 0.12 * mid + 0.12 * rip * (0.9 if style == "dune" else 0.4) + 0.06 * grain
        Hc, Ac = craters_field(n, 12 if style == "dust" else 4, 3.0, 26.0, S(6), 0.05)
        rgb = ramp(tone + Ac * 0.6, stops)
        st, stt = specks(n, 160 if style == "dust" else 40, 0.7, 2.2, S(7))
        rgb = mixc(rgb, ramp(0.2 + 0.25 * stt, stops), st * 0.75)
        h = (0.45 if style == "dune" else 0.2) * crest + 0.2 * mid + 0.6 * Hc + st * 0.35 + 0.04 * grain
    elif style == "regolith":
        Hc, Ac = craters_field(n, 70, 1.5, 22.0, S(6), 0.12)
        tone = 0.5 + 0.26 * big + 0.2 * mid + 0.08 * grain + Ac
        rgb = ramp(tone, stops)
        bl, bt = specks(n, 120, 0.7, 1.8, S(7))
        rgb = mixc(rgb, ramp(0.62 + 0.35 * bt, stops), bl * 0.7)
        h = 0.3 * mid + 1.0 * Hc + 0.06 * grain + bl * 0.4
    elif style == "mare":
        Hc, Ac = craters_field(n, 30, 2.0, 12.0, S(6), 0.08)
        ridge = np.clip(1 - np.abs(fbm(n, S(5), 3, 10, 1.2)) * 14, 0, 1) * (0.5 if lines else 0.2)
        tone = 0.5 + 0.22 * big + 0.15 * mid + 0.05 * grain + Ac + 0.05 * ridge
        rgb = ramp(tone, stops)
        h = 0.25 * mid + 0.08 * ridge + 0.8 * Hc + 0.05 * grain
    elif style in ("rockfield", "dimples", "grooves"):
        if style == "grooves":
            # Miranda's coronae: banded ridges and grooves running in sweeping parallel arcs
            warp = fbm(n, S(5), 1, 4, 1.0) * 60
            band = np.sin(2 * np.pi * (yy * 9 / n + xx * 2 / n) + warp / 10)
            tone = 0.5 + 0.2 * big + 0.18 * band + 0.1 * mid + 0.05 * grain
            rgb = ramp(tone, stops)
            h = 0.45 * band + 0.2 * mid
        else:
            f1, f2, ids = voronoi(n, 100, S(4), 0.9)
            cell = (ids * 0.6180339) % 1.0
            if style == "rockfield":
                # rocky ground: broken outcrop under scattered stones and gravel
                vis = np.clip((fbm(n, S(8), 2, 10, 1.0) + 0.05) * 3, 0, 1)
                edge = np.clip(1 - (f2 - f1) / 1.6, 0, 1) * vis * (0.8 if lines else 0.0)
                tone = 0.48 + 0.1 * (cell - 0.5) + 0.25 * big + 0.2 * mid + 0.08 * grain
                rgb = ramp(tone, stops)
                rgb = mixc(rgb, dark * 0.6, edge * 0.7)
                st, stt, sts, stsh, sth = stones(n, 130, 2.5, 7.5, S(11))
                rgb = mixc(rgb, dark * 0.55, stsh * 0.6)
                # stones a shade off the ground (lighter or darker), their facets lit from the upper left
                stone_t = np.where(stt > 0.5, 0.72 + 0.2 * stt, 0.12 + 0.3 * stt) + 0.18 * sts
                rgb = mixc(rgb, ramp(np.clip(stone_t, 0, 1), stops), st)
                gv, gvt = specks(n, 300, 0.7, 1.5, S(12))
                rgb = mixc(rgb, ramp(0.3 + 0.6 * gvt, stops), gv * 0.6)
                h = 0.2 * big + 0.25 * mid - edge * 0.2 + sth + gv * 0.3
            else:
                # Triton's "cantaloupe" ridges: dimpled cells with raised rims
                rim = np.clip(1 - (f2 - f1) / 3.0, 0, 1)
                bowl = np.clip(f1 / 18.0, 0, 1)
                tone = 0.48 + 0.1 * (cell - 0.5) + 0.2 * big + 0.12 * mid + 0.15 * rim
                rgb = ramp(tone, stops)
                h = 0.5 * bowl + 0.35 * rim + 0.15 * mid
        gr, gt = specks(n, 120, 0.8, 1.8, S(7))
        rgb = mixc(rgb, acc, gr * 0.5)
    elif style in ("glacier", "ice"):
        # smooth ice: long fractures (glacier) or a plate crack net (ice), bluish depth in the cracks, few glints
        tone = 0.55 + 0.22 * big + 0.12 * mid + 0.04 * grain
        rgb = ramp(tone, stops)
        if style == "glacier":
            # a few long straight-ish fractures, some segments healed over; wind-polished streaks
            f1, f2, ids = voronoi(n, 12, S(5), 1.0)
            vis = np.clip((fbm(n, S(8), 1, 6, 1.0) + 0.15) * 3, 0, 1)
            crack = np.clip(1 - (f2 - f1) / 1.1, 0, 1) * vis * (0.8 if lines else 0.25)
            pol = fbm(n, S(10), 2, 20, 1.2, aniso=(0.3, 2.0))
            rgb = mixc(rgb, light, np.clip(pol * 1.5, 0, 1) * 0.35)
        else:
            f1, f2, ids = voronoi(n, 36, S(5), 0.8)
            crack = np.clip(1 - (f2 - f1) / 1.3, 0, 1) * (0.7 if lines else 0.25)
            plate = (ids * 0.6180339) % 1.0
            rgb = mixc(rgb, light, (plate > 0.6) * 0.15 + np.zeros_like(plate))
        rgb = mixc(rgb, mixc(np.broadcast_to(dark, rgb.shape), hexrgb("5A8AA8"), np.full(rgb.shape[:2], 0.35)),
                   crack * 0.55)
        gl, _ = specks(n, 30, 0.6, 1.2, S(9))
        rgb = mixc(rgb, np.array([1.0, 1.0, 1.0]), gl * 0.6)
        h = 0.15 * big + 0.1 * mid - crack * 0.25
    elif style in ("snow", "frost"):
        sas = fbm(n, S(5), 3, 24, 1.2, aniso=(0.6, 1.7))            # sastrugi: soft wind-carved drifts
        tone = 0.55 + 0.22 * big + 0.1 * mid + 0.06 * sas + 0.03 * grain
        rgb = ramp(tone, stops)
        h = 0.2 * sas + 0.2 * mid + 0.1 * big
        if style == "frost":
            # thin frost: bare ground showing through in patches and between the grains
            # patches from 3-12 cycles per tile (`big` has a 1-cycle blob that repeats as a motif every 8 cells)
            patch = fbm(n, S(13), 3, 12, 1.2)
            gap = np.clip((-(patch + 0.4 * mid) - 0.05) * 3.5, 0, 1)
            rgb = mixc(rgb, ramp(np.clip(0.15 + 0.2 * mid, 0, 1), stops) * 0.75 + acc * 0.25, gap * 0.75)
            h = h - gap * 0.2
        sp, _ = specks(n, 50, 0.5, 1.0, S(9))
        rgb = mixc(rgb, np.array([1.0, 1.0, 1.0]), sp * 0.5)
    elif style == "salt":
        f1, f2, ids = voronoi(n, 64, S(4), 0.9)
        edge = np.clip(1 - (f2 - f1) / 2.0, 0, 1) * (1.0 if lines else 0.0)
        tone = 0.55 + 0.2 * big + 0.15 * mid + 0.1 * fine
        rgb = ramp(tone, stops)
        rgb = mixc(rgb, light, edge * 0.7)
        h = edge * 0.2 + 0.25 * mid
    elif style == "scorched":
        # Mercury's sun-side: a baked crust broken into polygons, dark cracks, glassy flecks
        f1, f2, ids = voronoi(n, 81, S(4), 0.9)
        crack = np.clip(1 - (f2 - f1) / 1.4, 0, 1) * (1.0 if lines else 0.3)
        cell = (ids * 0.6180339) % 1.0
        tone = 0.5 + 0.12 * (cell - 0.5) + 0.22 * big + 0.15 * mid + 0.05 * grain
        rgb = ramp(tone, stops)
        rgb = mixc(rgb, dark * 0.45, crack * 0.85)
        gl, _ = specks(n, 60, 0.5, 1.0, S(9))
        rgb = mixc(rgb, light, gl * 0.6)
        h = 0.3 * np.clip(f1 / 14, 0, 1) - crack * 0.3 + 0.15 * mid
    elif style in ("tholin", "mottle"):
        # soft organic dust / Europa's dark mottled terrain: blotchy, fine granules, no structure
        blot = fbm(n, S(5), 3, 24, 1.3)
        tone = 0.5 + 0.22 * big + 0.22 * blot + 0.08 * grain
        rgb = ramp(tone, stops)
        gr, gt = specks(n, 260, 0.6, 1.4, S(7))
        rgb = mixc(rgb, ramp(0.3 + 0.5 * gt, stops), gr * 0.5)
        h = 0.25 * blot + 0.15 * mid + gr * 0.15
    else:  # methane lake: dark, still, slow low ripples, amber glints
        rip = fbm(n, S(4), 6, 40, 1.2, aniso=(1.0, 1.5))
        tone = 0.5 + 0.2 * big + 0.12 * rip
        rgb = ramp(tone, stops)
        gl = np.clip((fbm(n, S(5), 20, 80, 0.8) - 0.42) * 6, 0, 1)
        rgb = mixc(rgb, acc, gl * 0.45)
        h = rip * 0.15
    return rgb, h


def region_fx(region, t, rgb, h, n, S, big, mid, base, dark, light, acc):
    """Biome accents on top of the base material (art/REQUESTS.md section 9)."""
    if region == "cinderkeep":
        if t in ("meadow", "brush", "forest"):
            cin, _ = specks(n, 220 if t != "forest" else 320, 0.8, 1.8, S(20))
            rgb = mixc(rgb, hexrgb("2A2826"), cin * 0.75)                       # black cinders
            if t == "forest":
                soil = np.clip((-fbm(n, S(24), 3, 12, 1.2) - 0.15) * 3, 0, 1)
                rgb = mixc(rgb, hexrgb("2E2A26"), soil * 0.5)                   # dark volcanic soil
            if t == "brush":
                pum, _ = specks(n, 80, 0.8, 1.6, S(21))
                rgb = mixc(rgb, hexrgb("CFC8B8"), pum * 0.6)                   # pale pumice
        elif t == "sand":
            sh, st = specks(n, 380, 0.8, 2.0, S(20), squash=0.6)
            rgb = mixc(rgb, mixc(np.broadcast_to(hexrgb("F6F1E8"), rgb.shape), hexrgb("E6C9BC"), st * 0.8), sh * 0.85)
            h = h + sh * 0.3
            cin, _ = specks(n, 90, 0.6, 1.2, S(21))
            rgb = mixc(rgb, hexrgb("3A3634"), cin * 0.6)
        elif t == "shallow_water":
            ca = np.clip(1 - np.abs(fbm(n, S(22), 8, 40, 1.0)) / 0.07, 0, 1)
            rgb = mixc(rgb, hexrgb("8FD0CC"), ca * 0.4)                       # bright caustic net over pale sand
            sandy = np.clip((fbm(n, S(25), 3, 12, 1.2) + 0.1) * 1.5, 0, 1)
            rgb = mixc(rgb, hexrgb("5FA8A4"), sandy * 0.35)
    elif region == "america":
        if t == "meadow":
            bl = fbm(n, S(20), 30, n // 2, 0.5, aniso=(3.0, 0.6))
            rgb = mixc(rgb, hexrgb("C2A862"), np.clip(bl * 1.4 + 0.25, 0, 1) * 0.45)   # dry golden grass
            sd, _ = specks(n, 70, 1.0, 1.6, S(21))
            rgb = mixc(rgb, hexrgb("D8C690"), sd * 0.7)
        elif t == "forest":
            duff = np.clip(0.55 + 0.4 * mid, 0, 1)
            rgb = mixc(rgb, hexrgb("5A3A28"), duff * 0.5)                      # redwood duff under the needles
            nd, nt = specks(n, 1500, 1.2, 3.0, S(20), squash=0.25)
            rgb = mixc(rgb, mixc(np.broadcast_to(hexrgb("7A4A32"), rgb.shape), hexrgb("9A6440"), nt), nd * 0.8)
            fern, _ = specks(n, 50, 3.0, 6.0, S(21), squash=0.35)
            rgb = mixc(rgb, hexrgb("4E6A34"), fern * 0.6)                      # redwood litter + sorrel / fern
            h = h + nd * 0.25 + fern * 0.4
        elif t == "brush":
            sage, _ = specks(n, 120, 2.0, 5.0, S(20), squash=0.6)
            rgb = mixc(rgb, hexrgb("7C8466"), sage * 0.55)
        elif t == "shallow_water":
            kelp = np.clip((fbm(n, S(20), 4, 20, 1.2) - 0.35) * 3, 0, 1)
            rgb = mixc(rgb, hexrgb("2E4A3A"), kelp * 0.5)
    elif region == "amazon":
        if t == "forest":
            lf, lt = specks(n, 700, 2.5, 5.5, S(20), squash=0.5)
            leaves = mixc(np.broadcast_to(hexrgb("5A4A2E"), rgb.shape), hexrgb("6E7A3A"), lt * 0.7)
            rgb = mixc(rgb, leaves, lf * 0.75)
            hum = np.clip((-mid - 0.1) * 3, 0, 1)
            rgb = mixc(rgb, hexrgb("1E1A12"), hum * 0.45)                      # dark humus
            h = h + lf * 0.5
        elif t in ("meadow", "brush"):
            cl, _ = specks(n, 160, 3.0, 6.0, S(20))
            rgb = mixc(rgb, dark * 0.85, cl * 0.5)
        elif t == "sand":
            wet = np.clip((fbm(n, S(20), 2, 10, 1.2, aniso=(0.3, 1.0)) - 0.1) * 2.5, 0, 1)
            rgb = mixc(rgb, hexrgb("6E5E44"), wet * 0.5)                       # muddy bank
        elif t in ("shallow_water", "deep_water"):
            sw = fbm(n, S(20), 2, 18, 1.2, aniso=(0.35, 1.0))
            rgb = mixc(rgb, hexrgb("8A7A58" if t == "shallow_water" else "5E5640"), np.clip(sw * 1.5, 0, 1) * 0.45)
    elif region == "india":
        if t in ("meadow", "brush"):
            lat = np.clip((fbm(n, S(20), 2, 12, 1.3) - (0.05 if t == "meadow" else -0.1)) * 3.5, 0, 1)
            rgb = mixc(rgb, mixc(np.broadcast_to(hexrgb("A85A3A"), rgb.shape), hexrgb("8A4630"),
                                 np.clip(mid + 0.5, 0, 1)), lat * 0.7)         # red laterite through dry grass
            h = h - lat * 0.1
        elif t == "forest":
            soil = np.clip((fbm(n, S(23), 3, 12, 1.2) + 0.2) * 2, 0, 1)
            rgb = mixc(rgb, hexrgb("9A6A48"), soil * 0.45)
            fr, ft = specks(n, 220, 4.0, 9.0, S(20), squash=0.16)
            rgb = mixc(rgb, mixc(np.broadcast_to(hexrgb("9A8450"), rgb.shape), hexrgb("6E7A3E"), ft * 0.6), fr * 0.7)
            h = h + fr * 0.35                                                  # palm-frond litter in the shade
        elif t == "sand":
            gr, _ = specks(n, 120, 0.6, 1.2, S(20))
            rgb = mixc(rgb, hexrgb("A85A3A"), gr * 0.6)
    return rgb, h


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


def water_anim(n=256, frames=16, seed=3, waves=48, kmin=2, kmax=7, slope=0.035, speed=0.9):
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
            if kmin <= k <= kmax:
                break
        a = 1.0 / k ** 1.3                                    # longer waves stronger
        # deep-water dispersion feel: speed ~ sqrt(k); integer cycles per loop keeps it seamless
        m = max(1, int(round(math.sqrt(k) * speed))) * int(rng.choice([-1, 1]))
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
        s_ = slope                                           # slope scale -> gentle ripples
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


def _grad_max(a):
    """Largest gradient of a 64 px periodic field, in field units per piece width (64 px)."""
    gy, gx = np.gradient(np.pad(a, 1, mode="wrap"))
    return float(np.sqrt(gx ** 2 + gy ** 2)[1:-1, 1:-1].max() * a.shape[0])


def shore_transitions():
    """Shore pieces (water / land pairs), same index layout as transitions(): land coverage + the foam cut for it.

    The generic masks bend their contour with strong 2-10 cycle noise (up to ~14 px), which breaks a water / sand
    edge into specks and a ragged line. Here the contour is the bilinear corner field's 0.5 line moved by noise whose
    gradient stays below the field's own (|grad f| >= 1 piece-width units along the contour of every non-saddle piece),
    so f + noise crosses 0.5 exactly once along any line across the shore: one contour per piece, no islands. The
    edge is a 2-3 px smoothstep. Saddles (two opposite land corners) get a centre bump so the land joins in a neck.
    Edge matching: the common noise is 64 px periodic, the per-variation noise is windowed to zero at the border and
    f on a border depends only on that border's two corners, so every piece meets every other piece.
    Foam lies on the water side only: a bright band hugging the sand and a broken wave line ~10 px out, both cut by the
    water coverage (1 - land), in f units so they meet across piece borders too."""
    n = 64
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    u, v = (xx + 0.5) / n, (yy + 0.5) / n
    common = fbm(n, 211, 1, 3, 1.4) * 0.075 + fbm(n, 212, 3, 5, 1.0) * 0.018
    brk_common = fbm(n, 261, 2, 7, 1.0)
    shore_img = Image.new("RGBA", (n * 16, n * 2), (255, 255, 255, 0))
    foam_img = Image.new("RGBA", (n * 16, n * 2), (0, 0, 0, 0))
    W = 0.045                                     # smoothstep width in f units (~2.9 px across a straight shore)
    report = []
    for var in range(2):
        noise = common + fbm(n, 231 + var, 2, 5, 1.2) * 0.035 * window(n, 18)
        g = _grad_max(noise)
        if g > 0.7:
            noise *= 0.7 / g
        brk = brk_common * 0.7 + fbm(n, 271 + var, 3, 9, 1.0) * 0.5 * window(n, 12)
        brk = np.clip((brk + 0.15) * 3.0, 0, 1)
        for idx in range(16):
            tl, tr, br, bl = (idx >> 0) & 1, (idx >> 1) & 1, (idx >> 2) & 1, (idx >> 3) & 1
            f = (tl * (1 - u) * (1 - v) + tr * u * (1 - v) + br * u * v + bl * (1 - u) * v)
            if idx in (5, 10):
                f = f + 0.2 * (16 * u * (1 - u) * v * (1 - v))
            sd = f + noise - 0.5
            m = np.clip(sd / W + 0.5, 0, 1)
            m = m * m * (3 - 2 * m)
            if idx == 0:
                m = np.zeros_like(m)
            if idx == 15:
                m = np.ones_like(m)
            shore_img.paste(to_img(np.ones((n, n, 3)), m), (idx * n, var * n))
            inner = np.clip(1 - np.abs(sd + 0.026) / 0.03, 0, 1) ** 0.8
            outer = np.clip(1 - np.abs(sd + 0.16) / 0.02, 0, 1)
            foam = (inner * (0.7 + 0.3 * brk) * 0.92 + outer * brk * 0.5) * (1 - m) * (0 < idx < 15)
            foam_img.paste(to_img(np.ones((n, n, 3)) * np.array([0xCF, 0xE0, 0xDA]) / 255.0, np.clip(foam, 0, 1)),
                           (idx * n, var * n))
            report.append((var, idx, m))
    return shore_img, foam_img, report


def main():
    a = sys.argv[1:]
    types = list(PAL)
    if "--types" in a:
        types = a[a.index("--types") + 1].split(",")
    os.makedirs(OUT, exist_ok=True)
    if "--transitions-only" in a:
        types = []
    info = {}
    t0 = time.time()
    for k, t in enumerate(PAL):
        fn = f"terrain/{FILE_STEM.get(t, t)}.png"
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
        region, kind = split_type(t)
        stand = MOON_AS.get(kind, kind)
        name = (NAMES.get(t) or MOON_NAMES.get(t) or PLANET_NAMES.get(t)
                or f"{REGION_TITLE.get(region, region)}: {NAMES[kind]}")
        info[t] = dict(name=name, file=fn, size=N, variants=dict(file=vfn, **rects), base="#" + PAL[t][0],
                       map="#" + PAL[t][0], hard=stand in HARD, water=kind.endswith("water"),
                       priority=PRIORITY.index(stand) if stand in PRIORITY else PRIORITY.index("sand"))
        if t in PLANET_PAL:
            info[t].update(area=region, water=PLANET_STYLE[t] == "methane",
                           layers=sorted(k for k, v in PLANET_REGIONS[region].items() if v == t))
            if PLANET_STYLE[t] == "methane":
                info[t]["waterAnim"] = dict(
                    file="terrain/methane_anim.png", height="terrain/methane_height.png", size=256, frames=16, cols=4,
                    fps=4, tiles=True, loops=True, strength=0.4,
                    use="as _terrain.waterAnim but for this liquid: slow, low swells (play at fps 4, light at "
                        "strength 0.4); amber glints from the height on the crests")
        elif region or t in MOON:
            info[t].update(area=region or "moon", layer=LAYER_OF.get(kind, kind))
    if "--transitions-only" not in a:
        water_normal().save(os.path.join(OUT, "water_normal.png"), optimize=True)
        wa, wh = water_anim()
        wa.save(os.path.join(OUT, "water_anim.png"), optimize=True)
        wh.save(os.path.join(OUT, "water_height.png"), optimize=True)
        # Titan's methane lakes: long, low swells (wave numbers 1-3 per tile, 1 cycle per loop, half the slope)
        ma, mh = water_anim(seed=11, waves=20, kmin=1, kmax=3.2, slope=0.016, speed=0.5)
        ma.save(os.path.join(OUT, "methane_anim.png"), optimize=True)
        mh.save(os.path.join(OUT, "methane_height.png"), optimize=True)
    m, lip, _old_foam = transitions()
    m.save(os.path.join(OUT, "transitions.png"), optimize=True)
    lip.save(os.path.join(OUT, "transitions_lip.png"), optimize=True)
    shore, foam, _ = shore_transitions()
    shore.save(os.path.join(OUT, "transitions_shore.png"), optimize=True)
    foam.save(os.path.join(OUT, "transitions_foam.png"), optimize=True)
    regions = {r: {LAYER_OF[k]: f"{r}_{k}" for k in sets} for r, sets in REGION_PAL.items()}
    regions["moon"] = {"meadow": "regolith", "dark": "regolith_dark", "mare": "mare"}
    regions.update(PLANET_REGIONS)
    block = dict(
        cell=64, tiles={t: info[t] for t in BASE_TYPES}, waterNormal="terrain/water_normal.png",
        regionTiles={t: info[t] for t in info if t not in BASE_TYPES}, regions=regions,
        regionUse="per-area material sets: regions[area][layer] names a regionTiles entry (same shape as tiles); "
                  "load only the active area's set. Layers as terrain.ts useMaterials (meadow, forest, brush, beach, "
                  "water, deep); the Moon's 'dark' and 'mare' are patches for the sim map to place; the planets "
                  "map meadow / forest / brush (their palette's ground / accent / extra) and every 'mat:<key>' tile "
                  "tag (src/sim/planetmap.ts) to a tile",
        waterAnim=dict(file="terrain/water_anim.png", height="terrain/water_height.png", size=256, frames=16, cols=4,
                       fps=8, tiles=True, loops=True,
                       use="tangent-space normals (+Z up) for shallow_water and deep_water; sample by world position "
                           "(cell (cx, cy) -> ((cx*64) mod 256, (cy*64) mod 256)) in frame floor(t*fps) mod 16, "
                           "cross-fade to the next frame; light the water tile with it (strength 0.6 shallow, "
                           "0.35 deep); height (0-1) can brighten crests for foam glints in shallow water"),
        transitions=dict(file="terrain/transitions.png", lip="terrain/transitions_lip.png",
                         foam="terrain/transitions_foam.png", shore="terrain/transitions_shore.png", size=64, pieces=16,
                         variations=2, index="TL*1 + TR*2 + BR*4 + BL*8 (bit = higher-priority tile at that corner)",
                         priority=PRIORITY, lipFor=sorted(HARD), shoreline="drawn on the water side",
                         foamFor=["shallow_water", "deep_water"],
                         foamUse="draw the foam piece over the water side of any water/land pair (same index)",
                         shoreUse="water / land pairs: the water layer covers 1 - shore piece (same index as the land "
                                  "piece); the foam pieces are cut for these masks"),
        sampling="material texture sampled by world position: cell (cx, cy) -> square ((cx*64) mod 512, (cy*64) mod 512)")
    sys.path.insert(0, HERE)
    import pack
    pack.with_lock(lambda J: J.__setitem__("_terrain", block))
    print(f"[terrain] done in {time.time() - t0:.1f}s -> {OUT}")


if __name__ == "__main__":
    main()
