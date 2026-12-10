"""Item icons (ART_DIRECTION 8): a parametric icon-model library rendered with the icon rig (rig.IconFrame).

Every item in data/items.json + data/space_items.json gets a registry entry `item_<id>` (group "items", rig "icon"):
  - cat building / block: the building's own builder, rendered with the icon rig at its working frame (8.5);
  - everything else: a family model (heap, pile, vessel, ingot, sack, ...) with per-item colour/material/detail.
Resolution order for an item: ASSIGN[id] (explicit family + params) -> RULES (keyword rules) -> CAT_DEFAULT[cat].
rc/icons_parts.py (components, weapons, tools, story, vehicles) adds families and assignments the same way.

A family is fn(ctx, it, **params) that builds the object around the origin (base near z = 0, about 0.4 units
across; the camera frames it automatically). `it` is the item dict (id, name, cat, arc, color, desc).
"""
import inspect
import json
import math
import os
import random

from . import geo, kit
from . import mat as M
from . import registry, specs

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.environ.get("RC_DATA") or os.path.join(specs.PROJECT, "data")
ICON_SAMPLES = 96

FAM = {}          # family name -> fn(ctx, it, **params)
ASSIGN = {}       # item id -> (family, params)
RULES = []        # (predicate(it), family, params) tried in order
CAT_DEFAULT = {}  # cat -> (family, params)
DEPS = [os.path.join(HERE, "icons.py"), os.path.join(HERE, "icons_parts.py")]


def family(name):
    def deco(fn):
        FAM[name] = fn
        return fn
    return deco


def load_items():
    out = {}
    for f in ("items.json", "space_items.json"):
        p = os.path.join(DATA, f)
        if os.path.exists(p):
            for it in json.load(open(p, encoding="utf-8")):
                out.setdefault(it["id"], it)
    return out


# ------------------------------------------------------------------------------------------------ material helpers
def hexc(it, default="8A8070"):
    c = (it or {}).get("color") or default
    return c.lstrip("#")


def shade(c, k):
    r, g, b = (int(c[i:i + 2], 16) for i in (0, 2, 4))
    f = lambda v: max(0, min(255, int(v * k)))
    return f"{f(r):02X}{f(g):02X}{f(b):02X}"


def mixc(a, b, t):
    ra, ga, ba = (int(a[i:i + 2], 16) for i in (0, 2, 4))
    rb, gb, bb = (int(b[i:i + 2], 16) for i in (0, 2, 4))
    return "%02X%02X%02X" % tuple(int(x + (y - x) * t) for x, y in ((ra, rb), (ga, gb), (ba, bb)))


def lum(c):
    r, g, b = (int(c[i:i + 2], 16) / 255 for i in (0, 2, 4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def pl(c, rough=0.6, metal=0.0):
    return M.get('plain', color=c, rough=rough, metal=metal)


def met(kind='steel', rust=0.0):
    return M.get('metal', kind=kind, rust=rust, wear=0.3)


WOOD = {'fresh': 'C49A62', 'mid': '9C7448', 'dark': '6A4A2E', 'grey': '8A8070'}


def W(tone='mid'):
    """Icon wood: the world wood palette as a near-flat material (the world grain aliases into checkers at 64 px)."""
    return M.get('plain', color=WOOD.get(tone, tone), rough=0.7)


def paint(c, wear=0.15):
    return M.get('paint', color=c, rough=0.45, wear=wear)


def era_of(it):
    a = int((it or {}).get("arc") or 1)
    return 1 if a <= 2 else 2 if a <= 4 else 3 if a <= 8 else 4


METAL_KIND = {"copper": "copper", "iron": "iron", "steel": "steel", "tungsten": "dark", "aluminium": "alu",
              "titanium": "titanium", "magnesium": "tin", "nickel": "steel", "rocket_alloy": "alu", "platinum": "tin",
              "gold": "gold", "brass": "brass", "bronze": "bronze"}


def metal_for(it):
    for k, v in METAL_KIND.items():
        if k in it["id"]:
            return M.get('metal', kind=v, rust=0.0, wear=0.25)
    return pl(hexc(it), 0.3, 1.0)


# ------------------------------------------------------------------------------------------------ small parts
def band(z, r, h, c, loc=(0, 0)):
    """A coloured label band around a cylinder of radius r."""
    return geo.cyl(r * 1.015, h, (loc[0], loc[1], z), (0, 0, 0), paint(c, 0.05), segs=24, bev=0.002)


def cork(x, y, z, r):
    return geo.cyl(r, r * 1.2, (x, y, z + r * 0.5), (0, 0, 0), W('fresh'), segs=12, r2=r * 1.15)


def tie(R, z, loc=(0, 0), mat=None, r=0.006):
    return geo.torus(R, r, (loc[0], loc[1], z), (0, 0, 0), mat or M.get('rope'), 20, 5)


def scatter(rng, n, R, z=0.0):
    pts = []
    for k in range(n):
        a = rng.uniform(0, 2 * math.pi)
        d = R * math.sqrt(rng.uniform(0.0, 1.0))
        pts.append((d * math.cos(a), d * math.sin(a), z))
    return pts


HEAP5 = [(-0.075, -0.03, 0), (0.075, -0.035, 0), (0.0, 0.065, 0), (0.0, -0.005, 0.075), (-0.1, 0.06, -0.01)]


# ================================================================================================ raw goods
@family("heap")
def heap(ctx, it, piece="rock", n=4, c=None, fleck=None, size=0.085, squash=0.7, rough=0.35, host=None, dish=None):
    """Raw goods as a small heap of 3-5 pieces (8.3).
    piece: rock | ore (host rock + big coloured nodules) | banded (ore coloured through, lighter bands) | nugget |
    ice (faceted translucent blocks) | cube (salt-like cubic crystals) | chunk | crystal (hex prisms)."""
    rng = random.Random(it["id"])
    c = c or hexc(it)
    if dish:                           # shallow dish under the heap (frosts, needle crystals)
        kit.lathe([(0, 0), (0.17, 0), (0.22, 0.05), (0.21, 0.055), (0.16, 0.015), (0, 0.015)], 32,
                  M.get('ceramic', tone=dish) if dish != "wood" else W('mid'), (0, 0, -0.015))
    if piece == "columns":             # basalt: a cluster of hexagonal columns of different heights
        for k in range(n):
            a = k * 2 * math.pi / max(1, n - 1)
            d = 0.0 if k == 0 else size * 1.1
            h = size * rng.uniform(1.6, 3.0) * (1.25 if k == 0 else 1.0)
            geo.cyl(size * 0.62, h, (d * math.cos(a), d * math.sin(a), h / 2), (0, 0, rng.uniform(0, 1)),
                    M.get('stone', tone=c, moss=0.0, scale=3.0), segs=6, bev=0.006,
                    cap_mat=M.get('stone', tone=mixc(c, 'FFFFFF', 0.15), moss=0.0, scale=3.0))
        return
    if piece == "flake":               # graphite: stacked dark flakes with a metallic sheen
        for k in range(n):
            pts = [(math.cos(t) * size * 1.5 * rng.uniform(0.7, 1.1), math.sin(t) * size * 1.2 * rng.uniform(0.7, 1.1))
                   for t in [j * 2 * math.pi / 7 for j in range(7)]]
            geo.prism(pts, 0.022, (rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05), k * 0.03),
                      (rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), rng.uniform(0, 6.28)),
                      pl(c if k % 2 else shade(c, 1.4), 0.25, 0.7), 0.004)
        return
    if piece == "fragment":            # one big pitted metal fragment with an etched crystal pattern
        geo.rock(size * 2.0, (0, 0, 0), pl(c, 0.3, 0.9), seed=17, squash=0.62, rough=0.32, subdiv=3)
        for j in range(5):
            geo.box((size * 2.2, 0.006, 0.006), (0, -0.05 + j * 0.025, size * 1.18 - abs(j - 2) * 0.012),
                    (0, 0, 0.5 + (j % 2) * 1.1), pl(shade(c, 0.6), 0.5, 0.6), 0.0)
        for j in range(5):
            a = rng.uniform(0, 6.28)
            geo.sphere(size * 0.2, (math.cos(a) * size * 1.4, math.sin(a) * size * 1.2, size * 0.75),
                       pl(shade(c, 0.5), 0.8), 1, scale=(1, 1, 0.4))
        return
    if piece == "beads":               # concretion 'blueberries': a little pile of small spheres
        for k in range(18):
            a = rng.uniform(0, 6.28)
            d = 0.12 * math.sqrt(rng.uniform(0, 1))
            z = 0.035 + (0.12 - d) * 0.5 + rng.uniform(0, 0.01)
            geo.sphere(size * rng.uniform(0.85, 1.15), (d * math.cos(a), d * math.sin(a), z),
                       pl(shade(c, rng.uniform(0.85, 1.15)), 0.4, 0.3), 2)
        return
    if piece == "druse":               # crystals growing out of a dark host rock (sulfur at a vent)
        geo.rock(0.15, (0, 0, 0.0), M.get('stone', tone=host or '4A4440', moss=0.0, scale=2.0), seed=31,
                 squash=0.5, rough=0.3, subdiv=3)
        crystal_cluster(0.02, -0.02, 0.05, 0.1, c, rng, mat=pl(c, 0.3))
        for (x, y) in ((-0.09, 0.03), (0.08, 0.06)):
            crystal_cluster(x, y, 0.035, 0.06, c, rng, mat=pl(c, 0.3))
        return
    if piece == "geode":               # a split geode: rough shell, crystal-lined hollow facing the camera
        g = geo.group("geode", (0, 0, 0.12), (1.15, 0, -0.5))
        with geo.under(g):
            prof = [(0.0, -0.15), (0.1, -0.13), (0.15, -0.06), (0.16, 0.0), (0.12, 0.0), (0.1, -0.05), (0.06, -0.08),
                    (0.0, -0.09)]
            kit.lathe(prof, 28, M.get('stone', tone=host or '6A625A', moss=0.0, scale=2.5), (0, 0, 0))
            kit.lathe([(0.0, -0.085), (0.055, -0.075), (0.095, -0.045), (0.115, -0.004)], 28,
                      pl(shade(c, 0.6), 0.5), (0, 0, 0))     # dark crystal lining
            xm = pl(mixc(c, 'FFFFFF', 0.25), 0.15, 0.2)
            for j in range(30):         # crystals pointing in toward the axis from the lining
                a = j * 2.399
                d = 0.02 + 0.085 * ((j * 0.618) % 1.0)
                zz = -0.085 + (d / 0.115) ** 2 * 0.08
                tilt = math.atan2(d, 0.08) * 0.9
                g2 = geo.group("x", (d * math.cos(a), d * math.sin(a), zz), (0, -tilt, a))
                with geo.under(g2):
                    geo.cyl(0.013, 0.035, (0, 0, 0.017), (0, 0, 0), xm, segs=6, r2=0.0)
        return
    if piece == "spray":               # radiating needle crystals from one point (a sea-urchin spray)
        geo.rock(0.07, (0, 0, 0.0), M.get('stone', tone=host or '5A5560', moss=0.0), seed=7, squash=0.6, rough=0.2)
        for j in range(22):
            a = j * 2.399
            el = 0.25 + 1.1 * ((j * 0.618) % 1.0)
            L = 0.12 + 0.07 * ((j * 0.37) % 1.0)
            d = (math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el))
            g = geo.group("ndl", (0, 0, 0.03), (0, math.pi / 2 - el, a))
            with geo.under(g):
                geo.cyl(0.011, L, (0, 0, L / 2), (0, 0, 0), M.get('glass', tint=c, trans=0.25), segs=5, r2=0.002)
        return
    if piece == "hopper":              # a skeletal 'hopper' salt crystal: stepped hollow cube faces
        m = pl(c, 0.2)
        for j in range(4):
            e = 0.26 - j * 0.055
            t = 0.022
            z = j * 0.035
            for (dx, dy, sx, sy) in ((0, -1, e, t), (0, 1, e, t), (-1, 0, t, e), (1, 0, t, e)):
                geo.box((sx, sy, 0.035), (dx * (e - t) / 2, dy * (e - t) / 2, z + 0.0175), (0, 0, 0.6), m, 0.003)
        geo.box((0.08, 0.08, 0.03), (0, 0, 0.015), (0, 0, 0.6), m, 0.003)
        return
    if piece == "core_ice":            # two drilled ice cores lying side by side, dusty bands inside
        gm = M.get('glass', tint=mixc(c, 'FFFFFF', 0.4), trans=0.4)
        for k, (x, y, L) in enumerate(((-0.06, 0.03, 0.32), (0.07, -0.03, 0.24))):
            g = geo.group("core", (x, y, 0.055), (0, 0, 0.35))
            with geo.under(g):
                geo.cyl(0.055, L, (0, 0, 0), (0, 0, 0), gm, segs=24, axis='Y')
                for j in range(3):
                    geo.cyl(0.056, 0.012, (0, -L / 2 + L * (j + 1) / 4, 0), (0, 0, 0), pl(fleck or c, 0.7), segs=24,
                            axis='Y')
        return
    if piece == "strata":              # one glacier block with layered bands (nitrogen / methane layers)
        cols = [mixc(c, 'FFFFFF', 0.4), shade(c, 0.92), mixc(c, 'F4E0D0', 0.5), shade(c, 0.85), mixc(c, 'FFFFFF', 0.6)]
        for j, cc in enumerate(cols):
            geo.box((0.26 - j * 0.012, 0.2 - j * 0.01, 0.045), (0, 0, 0.0225 + j * 0.045), (0, 0, 0.1 * (j % 2)),
                    pl(cc, 0.35), 0.008, jitter=0.006, rng=rng)
        return
    if piece == "grooved":             # one slab scored by parallel grooves and a chevron
        m = M.get('glass', tint=mixc(c, 'FFFFFF', 0.25), trans=0.25)
        geo.box((0.32, 0.24, 0.08), (0, 0, 0.04), (0, 0, 0.25), m, 0.012, jitter=0.01, rng=rng)
        for j in range(5):
            geo.box((0.3, 0.018, 0.02), (0, -0.09 + j * 0.045, 0.085), (0, 0, 0.25), pl(mixc(c, 'FFFFFF', 0.5), 0.4),
                    0.004)
        return
    if piece == "cone":                # a frost cone (cryovolcano) with a dark plume streak down one flank
        kit.lathe([(0, 0), (0.18, 0), (0.15, 0.04), (0.06, 0.17), (0.03, 0.19), (0, 0.185)], 28, pl(c, 0.6),
                  (0, 0, 0))
        geo.box((0.035, 0.16, 0.004), (0.0, -0.08, 0.1), (0.82, 0, 0), pl('3A2E2A', 0.7), 0.0)
        geo.sphere(0.035, (0, 0, 0.215), pl('DDE4E8', 0.5), 2, scale=(1, 1, 1.4))
        geo.sphere(0.025, (0.01, 0.0, 0.265), pl('E8EEF0', 0.5), 2)
        return
    if piece == "tent":                # two cracked translucent plates leaning on each other like a tent
        m = M.get('glass', tint=mixc(c, 'FFFFFF', 0.3), trans=0.4)
        for sx in (-1, 1):
            g = geo.group("pl", (sx * 0.06, 0, 0.1), (0, sx * 0.55, 0.3))
            with geo.under(g):
                geo.box((0.025, 0.26, 0.22), (0, 0, 0), (0, 0, 0), m, 0.006, jitter=0.01, rng=rng)
        geo.box((0.2, 0.06, 0.03), (0.02, -0.17, 0.015), (0, 0, 0.6), m, 0.006)
        return
    if piece == "chimney":             # a hydrothermal chimney spire, mineral-crusted, with a glinting band
        m = M.get('stone', tone=host or '2E2A28', moss=0.0, scale=3.0)
        for j in range(5):
            r = 0.09 - j * 0.012
            geo.rock(r, (0.01 * (j % 2), 0.0, 0.02 + j * 0.06), m, seed=40 + j, squash=0.7, rough=0.3, subdiv=2)
        for j in range(6):
            a = rng.uniform(0, 6.28)
            zz = rng.uniform(0.03, 0.22)
            geo.rock(0.03, (0.07 * math.cos(a), 0.07 * math.sin(a), zz), pl(fleck or c, 0.3, 0.6), seed=60 + j,
                     squash=0.7, rough=0.2, subdiv=2)
        geo.rock(0.1, (0.13, -0.05, 0.0), m, seed=71, squash=0.45, rough=0.3)
        return
    if piece == "blades":              # dark bladed crystals fanned out of a white quartz block
        geo.rock(0.13, (0, 0, 0.0), pl('E6E2DA', 0.35), seed=12, squash=0.55, rough=0.2, subdiv=3)
        for j in range(6):
            a = 0.5 + 0.15 * (j % 3)
            g = geo.group("bl", (-0.09 + j * 0.036, 0.01 * (j % 2), 0.05), (0, 0.5 * (j - 2.5) / 2.5, a))
            with geo.under(g):
                geo.box((0.022, 0.09, 0.2 - abs(j - 2.5) * 0.025), (0, 0, 0.09), (0, 0, 0), pl(c, 0.25, 0.6), 0.004)
        return
    if piece == "boulder":             # one big boulder with a smaller one beside it
        m = M.get('stone', tone=c, moss=0.0, scale=2.0)
        geo.rock(size * 1.9, (0, 0.02, 0.0), m, seed=5, squash=squash, rough=rough, subdiv=3)
        geo.rock(size * 0.8, (0.15, -0.1, 0.0), m, seed=6, squash=0.7, rough=rough, subdiv=3)
        return
    for k, (x, y, z) in enumerate(HEAP5[:n]):
        s = size * rng.uniform(0.85, 1.12)
        sd = rng.randint(0, 999)
        if piece == "crystal":
            crystal_cluster(x, y, z, s, c, rng)
            continue
        if piece == "shard":           # tall pointed ice shards leaning together
            m = M.get('glass', tint=mixc(c, 'FFFFFF', 0.3), trans=0.35)
            h = s * rng.uniform(2.0, 2.8)
            g = geo.group("shard", (x * 0.6, y * 0.6, 0.0), (rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35),
                                                             rng.uniform(0, 6.28)))
            with geo.under(g):
                geo.cyl(s * 0.45, h, (0, 0, h / 2), (0, 0, 0), m, segs=5, r2=s * 0.05, bev=0.003)
            continue
        if piece == "slab":            # flat cracked plates of crust ice, stacked
            m = M.get('glass', tint=mixc(c, 'FFFFFF', 0.25), trans=0.3)
            g = geo.group("slab", (x * 0.5, y * 0.5, 0.02 + k * 0.035), (0, 0, rng.uniform(0, 6.28)))
            with geo.under(g):
                pts = [(math.cos(t) * s * 1.6 * rng.uniform(0.75, 1.1), math.sin(t) * s * 1.3 * rng.uniform(0.75, 1.1))
                       for t in [j * 2 * math.pi / 6 for j in range(6)]]
                geo.prism(pts, 0.035, (0, 0, 0), (0, 0, 0), m, 0.006)
            continue
        if piece == "snow":            # rounded frost balls with sparkle
            geo.sphere(s * 1.05, (x, y, z + s * 0.8), pl(c, 0.55), 3, scale=(1, 1, 0.9))
            for j in range(4):
                a = rng.uniform(0, 6.28)
                geo.sphere(s * 0.12, (x + s * 0.8 * math.cos(a), y + s * 0.8 * math.sin(a), z + s * 1.2),
                           pl('FFFFFF', 0.1), 1)
            continue
        if piece in ("ice", "cube"):
            m = pl(c, 0.12) if piece == "cube" else M.get('glass', tint=mixc(c, 'FFFFFF', 0.35), trans=0.35)
            g = geo.group("blk", (x, y, z + s * 0.45), (rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35),
                                                         rng.uniform(0, 6.28)))
            with geo.under(g):
                e = s * (1.25 if piece == "ice" else 1.0)
                geo.box((e, e * rng.uniform(0.8, 1.1), e * rng.uniform(0.75, 1.0)), (0, 0, 0), (0, 0, 0), m,
                        0.006 if piece == "cube" else 0.012, jitter=0.0 if piece == "cube" else e * 0.12, rng=rng)
                if piece == "ice":
                    geo.box((e * 0.7, e * 0.05, e * 0.5), (0, -e * 0.3, 0.0), (0.3, 0, 0.4),
                            pl('FFFFFF', 0.3), 0.0)          # frost fracture plane
            continue
        if piece == "nugget":
            m = pl(c, 0.28, 1.0)
        elif piece == "ore":
            m = M.get('stone', tone=host or shade(c, 0.55), moss=0.0, scale=2.0)
        elif piece == "banded":
            m = M.get('stone', tone=c, moss=0.0, scale=1.5)
        elif piece == "chunk":
            m = pl(c, 0.75)
        else:
            m = M.get('stone', tone=c, moss=0.0, scale=2.0)
        ob = geo.rock(s, (x, y, z), m, seed=sd, squash=squash if piece != "nugget" else 0.6,
                      rough=rough, subdiv=2 if piece == "nugget" else 3)
        ob.rotation_euler = (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(0, 6.28))
        if piece == "ore" or fleck:
            fc = fleck or c
            for j in range(3):
                a = rng.uniform(0, 6.28)
                geo.rock(s * 0.42, (x + math.cos(a) * s * 0.42, y + math.sin(a) * s * 0.42,
                                    z + s * 0.38 * squash + rng.uniform(0, s * 0.15)),
                         pl(fc, 0.3, 0.5), seed=sd + j, squash=0.7, rough=0.25, subdiv=2)
        if piece == "banded":
            for j in range(3):
                geo.torus(s * (0.55 + 0.17 * j), s * 0.05, (x, y, z + s * squash * 0.35), (0.25, 0.1, 0),
                          pl(mixc(c, 'D8F2E0', 0.45), 0.35), 24, 4)


def crystal_cluster(x, y, z, s, c, rng, mat=None):
    m = mat or M.get('glass', tint=c, trans=0.35)
    for j in range(rng.randint(3, 5)):
        h = s * rng.uniform(1.1, 2.0)
        r = s * rng.uniform(0.22, 0.32)
        tx, ty = rng.uniform(-0.45, 0.45), rng.uniform(-0.45, 0.45)
        g = geo.group("xtal", (x + rng.uniform(-s, s) * 0.4, y + rng.uniform(-s, s) * 0.4, z), (tx, ty, rng.uniform(0, 6.28)))
        with geo.under(g):
            geo.cyl(r, h, (0, 0, h / 2), (0, 0, 0), m, segs=6, bev=0.002)
            geo.cyl(r, r * 1.6, (0, 0, h + r * 0.8), (0, 0, 0), m, segs=6, r2=0.0, bev=0.0)


@family("pile")
def pile(ctx, it, c=None, grains=True, dish=None, R=0.17, H=0.11, tex="soil", sparkle=None):
    """Fine material (sand, dust, powder) as a mound, optionally in a dish."""
    rng = random.Random(it["id"])
    c = c or hexc(it)
    z0 = 0.0
    if dish == "wood":
        kit.lathe([(0, 0), (R * 1.2, 0), (R * 1.35, 0.05), (R * 1.25, 0.055), (R * 1.1, 0.02), (0, 0.02)], 24,
                  W('mid'), (0, 0, 0), name="dish")
        z0 = 0.02
    elif dish == "ceramic":
        kit.lathe([(0, 0), (R * 1.0, 0), (R * 1.3, 0.06), (R * 1.25, 0.065), (R * 0.95, 0.02), (0, 0.02)], 28,
                  M.get('ceramic', tone='ceramic'), (0, 0, 0), name="dish")
        z0 = 0.02
    m = M.get('soil', tone=c) if tex == "soil" else (pl(c, 0.85) if tex == "plain" else M.get('stone', tone=c, moss=0.0, scale=3.0))
    prof = [(0, 0), (R, 0), (R * 0.92, H * 0.18), (R * 0.7, H * 0.55), (R * 0.4, H * 0.86), (R * 0.12, H), (0, H * 1.01)]
    ob = kit.lathe(prof, 28, m, (0, 0, z0), name="mound")
    ob.scale = (1.0, 0.92, 1.0)
    if grains:
        for (x, y, _) in scatter(rng, 9, R * 1.45):
            if math.hypot(x, y) < R * 0.95:
                continue
            geo.sphere(0.009 * rng.uniform(0.7, 1.4), (x, y, z0 + 0.006), pl(shade(c, rng.uniform(0.7, 1.1)), 0.8), 1)
    if sparkle:
        for (x, y, _) in scatter(rng, 7, R * 0.6):
            d = math.hypot(x, y) / R
            geo.cyl(0.008, 0.016, (x, y, z0 + H * (1 - d) * 0.95), (0.4, 0.2, 0), pl(sparkle, 0.2, 0.7), segs=6)


@family("dust")
def dust(ctx, it, form, c=None, bands=None):
    """Dusts, regoliths and sands in distinct holders so they do not all read as the same mound."""
    c = c or hexc(it)
    dm = M.get('soil', tone=c)
    rng = random.Random(it["id"])
    if form == "tray":                # sample tray with a raked mound
        geo.box((0.4, 0.28, 0.025), (0, 0, 0.0125), (0, 0, 0), met('steel', 0.0), 0.004)
        for sx in (-1, 1):
            geo.box((0.012, 0.28, 0.05), (sx * 0.194, 0, 0.035), (0, 0, 0), met('steel', 0.0), 0.003)
            geo.box((0.4, 0.012, 0.05), (0, sx * 0.134, 0.035), (0, 0, 0), met('steel', 0.0), 0.003)
        ob = kit.lathe([(0, 0), (0.16, 0), (0.12, 0.04), (0.06, 0.07), (0, 0.075)], 24, dm, (0, 0, 0.025))
        ob.scale = (1.15, 0.75, 1)
        for k in range(4):
            geo.box((0.18, 0.006, 0.006), (-0.02, -0.06 + k * 0.035, 0.07 - abs(k - 1.5) * 0.012), (0, 0, 0),
                    pl(shade(c, 0.7), 0.9), 0.0)
    elif form == "jar":               # sealed sample jar, dust to two thirds, lid + label
        kit.lathe([(0, 0), (0.1, 0), (0.105, 0.015), (0.105, 0.26), (0, 0.26)], 28, glass(0.92), (0, 0, 0))
        kit.lathe([(0, 0.01), (0.098, 0.01), (0.098, 0.15), (0.06, 0.17), (0, 0.175)], 24, dm, (0, 0, 0))
        geo.cyl(0.108, 0.04, (0, 0, 0.28), (0, 0, 0), met('alu'), segs=28)
        band(0.07, 0.106, 0.05, 'F4F1E8')
        band(0.07, 0.107, 0.012, 'E8A33D')
    elif form == "core":              # core sample: open half-tube on two stands showing layered bands
        cols = bands or [c, shade(c, 0.75), mixc(c, 'FFFFFF', 0.25), shade(c, 0.6)]
        L = 0.46
        for k, cc in enumerate(cols):
            geo.cyl(0.06, L / len(cols), (-L / 2 + (k + 0.5) * L / len(cols), 0, 0.09), (0, 0, 0),
                    M.get('soil', tone=cc), segs=16, axis='X', bev=0)
        geo.cyl(0.068, L + 0.02, (0, 0.03, 0.09), (0, 0, 0), glass(0.8), segs=20, axis='X')
        for x in (-0.15, 0.15):
            geo.box((0.03, 0.16, 0.05), (x, 0, 0.025), (0, 0, 0), met('dark'), 0.005)
        for x in (-L / 2 - 0.01, L / 2 + 0.01):
            geo.cyl(0.072, 0.02, (x, 0, 0.09), (0, 0, 0), paint('E8A33D', 0.05), segs=20, axis='X')
    elif form == "hourglass":         # sand glass: wooden ends, three posts, two glass bulbs, sand in both
        wd = W('dark')
        for zz in (0.0, 0.33):
            geo.cyl(0.13, 0.03, (0, 0, zz + 0.015), (0, 0, 0), wd, segs=6, bev=0.004)
        for k in range(3):
            a = k * 2 * math.pi / 3 + 0.3
            geo.cyl(0.012, 0.3, (0.105 * math.cos(a), 0.105 * math.sin(a), 0.18), (0, 0, 0), wd, segs=8)
        gl = M.get('glass', tint='E8F0F0', trans=0.85)
        kit.lathe([(0.0, 0.03), (0.08, 0.04), (0.085, 0.1), (0.02, 0.175), (0.085, 0.25), (0.08, 0.32), (0, 0.33)], 28,
                  gl, (0, 0, 0), name="bulbs")
        kit.lathe([(0, 0.035), (0.075, 0.04), (0.07, 0.08), (0.03, 0.11), (0, 0.12)], 24, dm, (0, 0, 0))
        kit.lathe([(0, 0.2), (0.045, 0.21), (0.075, 0.25), (0.07, 0.27), (0, 0.27)], 24, dm, (0, 0, 0))
        geo.cyl(0.004, 0.08, (0, 0, 0.16), (0, 0, 0), pl(c, 0.8), segs=6)
    elif form == "scoop":             # trough scoop heaped with grains, short handle
        geo.cyl(0.08, 0.3, (0, 0, 0.08), (0, 0, 0), met('steel', 0.05), segs=24, axis='X', caps=False)
        geo.cyl(0.08, 0.006, (0.15, 0, 0.08), (0, 0, 0), met('steel', 0.05), segs=24, axis='X')
        geo.uvsphere(1.0, (0.0, 0, 0.1), dm, 20, 10, scale=(0.15, 0.075, 0.06))
        geo.cyl(0.02, 0.16, (-0.22, 0, 0.09), (0, 0, 0), W('mid'), segs=10, axis='X')
        for (x, y, _) in scatter(rng, 8, 0.07):
            geo.sphere(0.009, (x + 0.12, y - 0.12, 0.004), pl(c, 0.8), 1)
    elif form == "bucket":            # wooden bucket heaped with damp soil
        kit.lathe([(0, 0), (0.12, 0), (0.15, 0.2), (0.155, 0.205), (0.142, 0.205), (0.112, 0.012), (0, 0.012)], 28,
                  W('mid'), (0, 0, 0))
        for z in (0.05, 0.16):
            geo.torus(0.128 + z * 0.13, 0.007, (0, 0, z), (0, 0, 0), met('iron', 0.4), 28, 4)
        kit.lathe([(0, 0), (0.145, 0), (0.1, 0.05), (0.04, 0.08), (0, 0.085)], 24, dm, (0, 0, 0.19))
        geo.tube([(-0.15, 0, 0.2), (-0.1, 0, 0.32), (0.1, 0, 0.32), (0.15, 0, 0.2)], 0.007, met('dark'), res=6)
    elif form == "sieve":             # round sieve: wooden rim, mesh, dark dust heaped in it
        geo.torus(0.17, 0.025, (0, 0, 0.05), (0, 0, 0), W('mid'), 40, 8)
        geo.cyl(0.17, 0.006, (0, 0, 0.03), (0, 0, 0), met('dark'), segs=40)
        kit.lathe([(0, 0), (0.15, 0), (0.11, 0.06), (0.05, 0.11), (0, 0.12)], 24, dm, (0, 0, 0.03))
        for (x, y, _) in scatter(rng, 7, 0.06):
            geo.sphere(0.012, (x, y - 0.2, 0.006), pl(c, 0.8), 1)
    elif form == "basket":            # woven basket of lumps
        kit.lathe([(0, 0), (0.12, 0), (0.16, 0.11), (0.165, 0.12), (0.15, 0.12), (0.11, 0.02), (0, 0.02)], 24,
                  M.get('thatch', tone='reed'), (0, 0, 0))
        for k in range(4):
            geo.torus(0.13 + k * 0.009, 0.006, (0, 0, 0.02 + k * 0.03), (0, 0, 0), M.get('thatch', tone='old'), 32, 4)
        for (x, y, _) in scatter(rng, 9, 0.1):
            geo.rock(0.035, (x, y, 0.1), M.get('soil', tone=c), seed=rng.randint(0, 99), squash=0.7, subdiv=2)
    elif form == "crust":             # broken cracked crust plates
        for k in range(3):
            g = geo.group("crust", ((k - 1) * 0.12, (k % 2) * 0.06 - 0.03, 0.0), (0.0, 0.08 * (k - 1), k * 1.1))
            with geo.under(g):
                pts = [(math.cos(t) * 0.1 * rng.uniform(0.7, 1.15), math.sin(t) * 0.08 * rng.uniform(0.7, 1.15))
                       for t in [j * 2 * math.pi / 7 for j in range(7)]]
                geo.prism(pts, 0.04, (0, 0, 0), (0, 0, 0), M.get('stone', tone=c, moss=0.0, scale=3.0), 0.008)
                geo.box((0.12, 0.004, 0.006), (0, 0, 0.041), (0, 0, rng.uniform(0, 3)), pl(shade(c, 0.5), 0.9), 0.0)
    else:
        pile(ctx, it, c=c)


@family("logs")
def logs(ctx, it):
    """Logs as a bundle of 3, tied (8.3)."""
    L = 0.5
    for k, (y, z) in enumerate([(-0.065, 0.06), (0.065, 0.06), (0.0, 0.165)]):
        kit.log((-L / 2, y, z), (L / 2, y, z), 0.062, bark='mid', end='fresh', seed=k * 7 + 3, wobble=0.04)
    for x in (-0.14, 0.14):
        g = geo.group("tie", (x, 0, 0.1), (0, math.pi / 2, 0))
        with geo.under(g):
            geo.torus(0.135, 0.008, (0, 0, 0), (0, 0, 0), M.get('rope'), 24, 5).scale = (0.95, 1.05, 1)


@family("planks")
def planks(ctx, it):
    for k in range(3):
        geo.box((0.48, 0.12, 0.03), (k * 0.015, (k - 1) * 0.03, 0.015 + k * 0.032), (0, 0, k * 0.08),
                W(('fresh', 'mid', 'fresh')[k]), 0.004)


@family("fiber")
def fiber(ctx, it, c=None, n=26, L=0.42, tied=True):
    """A bundle of fibre strands (vines, grass, cotton fibre), tied in the middle."""
    rng = random.Random(it["id"])
    c = c or hexc(it)
    for k in range(n):
        y = rng.uniform(-0.05, 0.05)
        z = 0.03 + rng.uniform(0, 0.07)
        bend = rng.uniform(-0.04, 0.04)
        geo.tube([(-L / 2, y + bend, z + rng.uniform(-0.01, 0.01)), (0, y * 0.4, z), (L / 2, y - bend, z + rng.uniform(-0.01, 0.01))],
                 0.006, M.get('foliage', color=shade(c, rng.uniform(0.75, 1.15)), dry=0.2), res=4, bevel_res=2)
    if tied:
        g = geo.group("tie", (0, 0, 0.065), (0, math.pi / 2, 0))
        with geo.under(g):
            geo.torus(0.06, 0.01, (0, 0, 0), (0, 0, 0), M.get('rope'), 20, 5)


@family("cotton")
def cotton(ctx, it):
    rng = random.Random(3)
    stem = W('dark')
    geo.tube([(0, -0.2, 0.02), (0, 0, 0.05), (0.02, 0.18, 0.06)], 0.008, stem, res=4)
    for k, (x, y) in enumerate([(-0.02, -0.12), (0.05, 0.0), (-0.05, 0.12)]):
        geo.cyl(0.035, 0.03, (x, y, 0.06), (0, 0, 0), M.get('foliage', color='6B4A2A', dry=0.8), segs=5, r2=0.05)
        for j in range(5):
            a = j * 2 * math.pi / 5
            geo.sphere(0.045, (x + 0.03 * math.cos(a), y + 0.03 * math.sin(a), 0.1 + rng.uniform(0, 0.015)),
                       M.get('cloth', color='F4F1E8', dirt=0.05), 2)


@family("berries")
def berries(ctx, it, c=None, n=9, r=0.04, leaf='4E7A2E'):
    rng = random.Random(it["id"])
    c = c or hexc(it)
    for k in range(n):
        a = rng.uniform(0, 6.28)
        d = rng.uniform(0, 0.09)
        z = r + (0.045 if d < 0.04 else 0) + rng.uniform(0, 0.01)
        geo.sphere(r * rng.uniform(0.85, 1.1), (d * math.cos(a), d * math.sin(a), z), pl(shade(c, rng.uniform(0.85, 1.15)), 0.3), 2)
    lf = geo.sphere(0.09, (0.1, 0.08, 0.03), M.get('foliage', color=leaf), 2, scale=(1.0, 0.45, 0.08))
    lf.rotation_euler = (0, 0, 0.7)


@family("grapes")
def grapes(ctx, it, c=None):
    rng = random.Random(4)
    c = c or hexc(it)
    for (y, z, n) in [(0.0, 0.3, 1), (0.0, 0.26, 3), (0.0, 0.21, 5), (0.0, 0.16, 6), (0.0, 0.11, 6), (0.0, 0.06, 4)]:
        R = 0.012 * n + 0.012
        for k in range(n):
            a = k * 2 * math.pi / n + z * 7
            geo.sphere(0.036, (R * math.cos(a), R * math.sin(a), z), pl(shade(c, rng.uniform(0.85, 1.2)), 0.25), 2)
    geo.tube([(0, 0, 0.3), (0.01, 0, 0.36), (0.04, 0.0, 0.38)], 0.008, W('dark'), res=4)
    lf = geo.sphere(0.08, (0.08, 0.0, 0.36), M.get('foliage', color='5E8C34'), 2, scale=(1.0, 0.7, 0.1))
    lf.rotation_euler = (0.3, -0.4, 0)


@family("shells")
def shells(ctx, it, c=None):
    c = c or hexc(it)
    for k, (x, y, rot) in enumerate([(-0.08, -0.02, 0.3), (0.08, -0.04, -0.5), (0.0, 0.08, 1.6)]):
        g = geo.group("shell", (x, y, 0.0), (0, 0, rot))
        with geo.under(g):
            geo.sphere(0.085, (0, 0, 0.02), M.get('ceramic', tone=c), 3, scale=(1.0, 0.85, 0.35))
            for j in range(7):
                a = -0.9 + j * 0.3
                geo.box((0.006, 0.08, 0.006), (math.sin(a) * 0.04, math.cos(a) * 0.03, 0.045), (0, 0, -a),
                        pl(shade(c, 0.78), 0.6), 0.0)


@family("meat")
def meat(ctx, it, cooked=False):
    c = hexc(it)
    if cooked:
        # drumstick: browned body + bone
        geo.sphere(0.12, (0.0, 0.0, 0.1), pl(c, 0.55), 3, scale=(1.0, 0.8, 0.75))
        geo.cyl(0.022, 0.18, (0.19, 0.0, 0.11), (0, math.pi / 2 - 0.15, 0), pl('EFE7D6', 0.5), segs=10)
        for s in (-1, 1):
            geo.sphere(0.03, (0.28, s * 0.022, 0.13), pl('F2EBDD', 0.5), 2)
        for k in range(5):
            geo.box((0.005, 0.12, 0.006), (-0.06 + k * 0.03, 0, 0.19), (0, 0, 0.3), pl(shade(c, 0.6), 0.6), 0.0)
        return
    ob = geo.rock(0.16, (0, 0, 0.0), pl(c, 0.45), seed=11, squash=0.32, rough=0.18, subdiv=3, stretch=(1.0, 0.75))
    for k in range(3):
        geo.tube([(-0.1, -0.06 + k * 0.05, 0.055), (0.0, -0.05 + k * 0.05, 0.062), (0.1, -0.06 + k * 0.05, 0.055)],
                 0.006, pl('F1E4DA', 0.5), res=4)
    geo.cyl(0.03, 0.06, (0.13, 0.03, 0.03), (0, math.pi / 2, 0.3), pl('EFE7D6', 0.5), segs=10)


@family("hide")
def hide(ctx, it, fur=False, folded=False):
    """hide: stretched on a lashed stick frame; fur: a rolled pelt tied with cord; leather: folded tanned sheets."""
    c = hexc(it)
    if folded:
        m = M.get('leather', tone=c)
        for k in range(3):
            geo.box((0.32, 0.22, 0.03), (k * 0.012, -k * 0.01, 0.015 + k * 0.033), (0, 0, k * 0.05), m, 0.012)
        geo.cyl(0.03, 0.32, (0.0, 0.11, 0.085), (0, 0, 0), m, segs=12, axis='X')
        return
    if fur:
        m = M.get('cloth', color=c, weave=0.0, dirt=0.2)
        g = geo.group("roll", (0, 0, 0.1), (0, 0, 0))
        with geo.under(g):
            geo.cyl(0.1, 0.42, (0, 0, 0), (0, 0, 0), m, segs=24, axis='X', cap_mat=M.get('leather', tone='8A5A35'))
            for x in (-0.12, 0.12):
                gg = geo.group("cord", (x, 0, 0), (0, math.pi / 2, 0))
                with geo.under(gg):
                    geo.torus(0.104, 0.01, (0, 0, 0), (0, 0, 0), M.get('rope'), 24, 5)
        rng = random.Random(5)
        for k in range(40):
            x = rng.uniform(-0.2, 0.2)
            a = rng.uniform(0.2, 2.9)
            geo.cyl(0.012, 0.04, (x, -0.1 * math.cos(a), 0.1 + 0.1 * math.sin(a)), (a - math.pi / 2, 0, 0),
                    pl(shade(c, rng.uniform(0.8, 1.15)), 0.9), segs=5, r2=0.002)
        geo.prism([(0, 0), (0.12, -0.03), (0.14, 0.05)], 0.012, (0.2, -0.02, 0.005), (0, 0, 0), m, 0.004)   # tail flap
        return
    m = M.get('leather', tone=c)
    for x in (-0.22, 0.22):
        kit.beam((x, 0.0, 0.0), (x, 0.06, 0.4), 0.025, 0.025, W('dark'))
    kit.beam((-0.25, 0.03, 0.2), (0.25, 0.03, 0.2), 0.022, 0.022, W('dark'))
    kit.beam((-0.25, 0.055, 0.37), (0.25, 0.055, 0.37), 0.022, 0.022, W('dark'))
    pts = [(-0.18, 0.0), (-0.12, -0.06), (0.0, -0.03), (0.12, -0.06), (0.18, 0.0), (0.16, 0.14), (0.19, 0.3),
           (0.08, 0.27), (0.0, 0.32), (-0.08, 0.27), (-0.19, 0.3), (-0.16, 0.14)]
    geo.prism(pts, 0.012, (0, 0.05, 0.04), (math.pi / 2 - 0.15, 0, 0), m, 0.004)
    for (x, z) in ((-0.18, 0.06), (0.18, 0.06), (-0.19, 0.33), (0.19, 0.33)):
        geo.tube([(x, 0.04, z), (x * 1.2, 0.04, z + 0.01)], 0.006, M.get('rope'), res=3)


@family("fish")
def fish(ctx, it, roasted=False):
    c = hexc(it)
    m = pl(c, 0.35, 0.2) if not roasted else pl(c, 0.6)
    g = geo.group("fish", (0, 0, 0.07), (0, 0, 0.15))
    with geo.under(g):
        geo.sphere(0.12, (0, 0, 0), m, 3, scale=(2.0, 0.55, 0.8))
        geo.prism([(0, 0), (0.12, 0.08), (0.1, 0.0), (0.12, -0.08)], 0.012, (0.2, 0, 0), (math.pi / 2, 0, 0), m, 0.003)
        geo.prism([(-0.06, 0), (0.06, 0), (0.0, 0.06)], 0.008, (0.0, 0.004, 0.06), (math.pi / 2, 0, 0), m, 0.002)
        geo.sphere(0.018, (-0.17, -0.045, 0.025), pl('101214', 0.2), 2)
        if roasted:
            for k in range(4):
                geo.box((0.008, 0.14, 0.01), (-0.1 + k * 0.06, 0, 0.09), (0, 0, 0.5), pl(shade(c, 0.45), 0.7), 0.0)
    if roasted:
        geo.cyl(0.012, 0.72, (0.0, 0.0, 0.07), (0, math.pi / 2, 0.15), W('mid'), segs=8, axis='Z')


@family("sheaf")
def sheaf(ctx, it):
    c = hexc(it)
    rng = random.Random(6)
    for k in range(18):
        a = rng.uniform(0, 6.28)
        d = rng.uniform(0, 0.04)
        x0, y0 = d * math.cos(a), d * math.sin(a)
        tilt = 0.25
        top = (x0 * 3 + math.cos(a) * tilt * 0.3, y0 * 3 + math.sin(a) * tilt * 0.3, 0.42)
        geo.tube([(x0 * 2, y0 * 2, 0.0), (x0, y0, 0.18), top], 0.004, M.get('thatch', tone='straw'), res=3, bevel_res=1)
        geo.sphere(0.022, (top[0], top[1], top[2] + 0.03), pl(c, 0.7), 1, scale=(0.6, 0.6, 1.8))
    tie(0.045, 0.16, mat=M.get('rope'))


@family("corn")
def corn(ctx, it):
    c = hexc(it)
    g = geo.group("cob", (0, 0, 0.07), (0, math.pi / 2, 0.3))
    with geo.under(g):
        kit.lathe([(0, -0.2), (0.05, -0.18), (0.065, -0.05), (0.06, 0.1), (0.035, 0.19), (0, 0.21)], 20, pl(c, 0.4), (0, 0, 0))
        for k in range(14):
            for j in range(10):
                a = j * 2 * math.pi / 10 + (k % 2) * 0.3
                r = 0.062 * (1 - abs(k - 6) / 20)
                geo.sphere(0.012, (r * math.cos(a), r * math.sin(a), -0.16 + k * 0.024), pl(shade(c, 1.08), 0.3), 1)
        for s in (-1, 1):
            h = geo.sphere(0.11, (0.0, s * 0.03, -0.08), M.get('foliage', color='8DA24A', dry=0.4), 2, scale=(0.4, 0.2, 1.6))
            h.rotation_euler = (s * 0.35, 0, 0)


@family("lump")
def lump(ctx, it, c=None, gloss=0.35, n=1, form="lump"):
    """Plastic material. form: lump | wedge (a wedged block with a wire-cut slice and thumb prints, on a board) |
    coils (rolled coils on a slate)."""
    c = c or hexc(it)
    if form == "wedge":
        geo.box((0.36, 0.26, 0.025), (0, 0, 0.0125), (0, 0, 0.1), W('mid'), 0.006)
        geo.box((0.2, 0.15, 0.12), (-0.03, 0.02, 0.085), (0, 0, 0.1), pl(c, gloss), 0.03, jitter=0.01,
                rng=random.Random(3))
        geo.box((0.2, 0.05, 0.1), (0.05, -0.1, 0.075), (0, 0.0, 0.3), pl(shade(c, 1.08), gloss), 0.025)
        for (x, y) in ((-0.06, 0.04), (0.0, 0.0)):
            geo.sphere(0.022, (x, y, 0.147), pl(shade(c, 0.78), gloss), 2, scale=(1.3, 1.0, 0.3))
        geo.rope((0.16, -0.12, 0.03), (0.17, 0.12, 0.03), 0.004, 0.01)
        return
    if form == "coils":
        geo.box((0.36, 0.26, 0.02), (0, 0, 0.01), (0, 0, -0.1), M.get('stone', tone='5A5A60', moss=0.0), 0.006)
        for k in range(3):
            geo.torus(0.07 - k * 0.012, 0.024, (0.0, 0.0, 0.044 + k * 0.042), (0, 0, k), pl(c, gloss), 28, 10)
        geo.cyl(0.024, 0.2, (0.1, -0.07, 0.044), (0, 0, 0), pl(c, gloss), segs=14, axis='X')
        return
    for k in range(n):
        geo.rock(0.15 - k * 0.04, (k * 0.13, k * 0.04, 0), pl(c, gloss), seed=21 + k, squash=0.55, rough=0.12, subdiv=3)


@family("latex")
def latex(ctx, it):
    kit.lathe([(0, 0), (0.09, 0), (0.11, 0.16), (0.105, 0.165), (0.085, 0.01), (0, 0.01)], 28,
              W('mid'), (0, 0, 0), name="cup")
    geo.cyl(0.1, 0.01, (0, 0, 0.13), (0, 0, 0), pl(hexc(it), 0.15), segs=28)
    geo.tube([(0.1, 0, 0.16), (0.09, 0, 0.2), (0.07, 0, 0.22)], 0.01, pl(hexc(it), 0.15), res=4)
    geo.box((0.06, 0.03, 0.3), (0.17, 0.0, 0.15), (0, 0, 0), M.get('bark', tone='mid'), 0.01)


# ================================================================================================ fluids / gases
def liquid_mat(c, glow=0.0):
    return M.get('liquid', color=c, glow=glow)


@family("vessel")
def vessel(ctx, it, kind=None, c=None, label=None):
    """Fluids in an era-appropriate vessel with the liquid colour visible at the opening (8.3)."""
    c = c or hexc(it)
    era = era_of(it)
    kind = kind or ("pot" if era == 1 else "flask" if era == 2 else "can" if era == 3 else "canister")
    if kind == "pot":
        kit.pot(0, 0, 0.13, 0.3, 0.0, kind='jar', tone='terracotta')
        geo.cyl(0.058, 0.004, (0, 0, 0.29), (0, 0, 0), liquid_mat(c), segs=20)
        geo.torus(0.135, 0.006, (0, 0, 0.16), (0, 0, 0), M.get('rope'), 28, 4)
        if label:
            geo.box((0.08, 0.004, 0.06), (0.0, -0.128, 0.12), (0.15, 0, 0), paint(label), 0.002)
    elif kind == "flask":
        prof = [(0, 0), (0.09, 0.005), (0.14, 0.07), (0.12, 0.16), (0.045, 0.22), (0.04, 0.32), (0.048, 0.33)]
        kit.lathe(prof, 28, M.get('glass', tint='E8F2F4', trans=0.9), (0, 0, 0), name="flask")
        kit.lathe([(0, 0.008), (0.085, 0.012), (0.128, 0.07), (0.115, 0.14), (0, 0.14)], 24, liquid_mat(c), (0, 0, 0),
                  name="liq")
        cork(0, 0, 0.32, 0.038)
        if label:
            band(0.1, 0.132, 0.04, label)
    elif kind == "bottle":
        prof = [(0, 0), (0.08, 0.0), (0.085, 0.2), (0.04, 0.27), (0.03, 0.34), (0.034, 0.35)]
        kit.lathe(prof, 24, M.get('glass', tint='D8E6DE', trans=0.85), (0, 0, 0), name="bottle")
        kit.lathe([(0, 0.01), (0.075, 0.01), (0.078, 0.19), (0, 0.19)], 20, liquid_mat(c), (0, 0, 0), name="liq")
        cork(0, 0, 0.34, 0.026)
        band(0.1, 0.086, 0.06, label or shade(c, 0.8))
    elif kind == "can":
        # open-top steel can with a bail handle: the liquid shows at the opening
        kit.lathe([(0, 0), (0.12, 0), (0.12, 0.27), (0.125, 0.28), (0.112, 0.28), (0.112, 0.012), (0, 0.012)], 28,
                  met('steel', 0.1), (0, 0, 0), name="can")
        geo.cyl(0.111, 0.004, (0, 0, 0.25), (0, 0, 0), liquid_mat(c), segs=28)
        for z in (0.06, 0.2):
            geo.torus(0.121, 0.006, (0, 0, z), (0, 0, 0), met('dark'), 32, 4)
        band(0.13, 0.121, 0.07, label or c)
        geo.tube([(-0.12, 0, 0.26), (-0.08, 0, 0.36), (0.08, 0, 0.36), (0.12, 0, 0.26)], 0.006, met('dark'), res=6)
    elif kind == "canister":
        # era IV: a pressurised canister, sight window shows the fluid colour
        kit.lathe([(0, 0), (0.1, 0), (0.11, 0.02), (0.11, 0.28), (0.07, 0.33), (0.03, 0.34), (0, 0.34)], 28,
                  M.get('ceramic', tone='ceramic'), (0, 0, 0), name="can")
        geo.box((0.05, 0.02, 0.16), (0.0, -0.105, 0.15), (0, 0, 0), M.get('glass', tint='E8F2F4', trans=0.3), 0.006)
        geo.box((0.042, 0.02, 0.12), (0.0, -0.1, 0.13), (0, 0, 0), liquid_mat(c, 0.4), 0.004)
        band(0.27, 0.111, 0.025, label or c)
        geo.cyl(0.022, 0.05, (0, 0, 0.36), (0, 0, 0), met('steel'), segs=12)
        geo.box((0.07, 0.02, 0.015), (0, 0, 0.385), (0, 0, 0.4), paint('E8A33D'), 0.004)
    elif kind == "dewar":
        kit.lathe([(0, 0), (0.11, 0), (0.12, 0.03), (0.12, 0.25), (0.09, 0.3), (0.05, 0.31), (0, 0.31)], 28,
                  met('steel', 0.0), (0, 0, 0), name="dewar")
        geo.cyl(0.05, 0.05, (0, 0, 0.33), (0, 0, 0), met('dark'), segs=16)
        for (x, y, _) in scatter(random.Random(2), 9, 0.08):
            geo.sphere(0.012, (x * 0.2, -0.118, 0.06 + abs(y) * 2.2), pl('F2F8FF', 0.3), 1)
        band(0.17, 0.121, 0.05, label or c)
        geo.tube([(0.0, 0, 0.36), (0.0, 0.0, 0.4), (0.06, 0.0, 0.43)], 0.008, met('steel'), res=4)
        geo.sphere(0.03, (0.08, 0, 0.44), pl(c, 0.2), 2)


GLASS = 'E8F2F4'


def glass(t=0.88, tint=GLASS):
    return M.get('glass', tint=tint, trans=t)


@family("fluid")
def fluid(ctx, it, kind, c=None, label=None):
    """Distinct vessel forms per fluid so fluids of one era do not share a silhouette (8.3 + 8.3 'change the form')."""
    c = c or hexc(it)
    lab = label or shade(c, 0.85)
    rng = random.Random(it["id"])
    if kind == "jug_clay":            # water: round clay jug with a strap handle and a wet dark rim
        kit.lathe([(0, 0), (0.09, 0), (0.14, 0.09), (0.13, 0.19), (0.07, 0.26), (0.055, 0.3), (0.065, 0.31),
                   (0.05, 0.31), (0.045, 0.28), (0, 0.28)], 28, M.get('terracotta', tone='B0643C'), (0, 0, 0))
        geo.cyl(0.047, 0.004, (0, 0, 0.295), (0, 0, 0), liquid_mat(c), segs=18)
        geo.tube([(0.06, 0, 0.27), (0.17, 0, 0.27), (0.17, 0, 0.14), (0.13, 0, 0.12)], 0.014,
                 M.get('terracotta', tone='B0643C'), res=6)
        for k in range(3):
            geo.sphere(0.01, (0.02 + k * 0.03, -0.13 + k * 0.005, 0.13 - k * 0.03), liquid_mat(c), 1, scale=(1, 1, 1.6))
    elif kind == "amphora":           # wine: amphora with a stopper and a dribble of wine
        kit.lathe([(0, 0), (0.025, 0), (0.1, 0.08), (0.135, 0.17), (0.1, 0.27), (0.045, 0.31), (0.05, 0.36),
                   (0.035, 0.36), (0, 0.35)], 28, M.get('terracotta', tone='A85A38'), (0, 0, 0))
        geo.cyl(0.04, 0.02, (0, 0, 0.365), (0, 0, 0), liquid_mat(c), segs=16)
        for sx in (-1, 1):
            geo.tube([(sx * 0.04, 0, 0.33), (sx * 0.11, 0, 0.33), (sx * 0.11, 0, 0.25), (sx * 0.1, 0, 0.24)], 0.012,
                     M.get('terracotta', tone='A85A38'), res=6)
        band(0.17, 0.136, 0.03, lab)
        geo.cyl(0.03, 0.05, (0, 0, 0.012), (0, 0, 0), M.get('rope'), segs=12)     # stand ring
        geo.torus(0.06, 0.012, (0, 0, 0.012), (0, 0, 0), M.get('rope'), 20, 4)
    elif kind == "gourd":             # alcohol (arc 1): corked bottle-gourd with a cord
        geo.sphere(0.13, (0, 0, 0.12), W('fresh'), 3, scale=(1, 1, 0.95))
        geo.sphere(0.08, (0, 0, 0.29), W('fresh'), 3)
        geo.cyl(0.03, 0.06, (0, 0, 0.38), (0, 0, 0), W('fresh'), segs=12)
        cork(0, 0, 0.405, 0.028)
        geo.torus(0.05, 0.01, (0, 0, 0.215), (0, 0, 0), M.get('rope'), 20, 4)
        geo.cyl(0.0395, 0.04, (0, 0, 0.395), (0, 0, 0), liquid_mat(c), segs=12, bev=0)
        geo.box((0.07, 0.004, 0.08), (0, -0.128, 0.11), (0.2, 0, 0), paint(lab, 0.05), 0.003)
    elif kind == "sealed_pot":        # nitric acid: squat pot, cloth cover tied down, yellow wax seal, warning tag
        kit.lathe([(0, 0), (0.1, 0), (0.15, 0.1), (0.13, 0.2), (0.09, 0.23), (0, 0.23)], 28,
                  M.get('ceramic', tone='8A7A66'), (0, 0, 0))
        kit.lathe([(0, 0.235), (0.1, 0.225), (0.12, 0.19), (0.11, 0.18), (0, 0.2)], 24,
                  M.get('cloth', color='E6DCC0', weave=0.8), (0, 0, 0))
        geo.torus(0.1, 0.01, (0, 0, 0.2), (0, 0, 0), M.get('rope'), 24, 4)
        geo.cyl(0.04, 0.012, (0, 0, 0.24), (0, 0, 0), pl(c, 0.35), segs=16)
        geo.box((0.07, 0.006, 0.05), (0.12, -0.08, 0.14), (0.0, 0.2, 0.6), paint(c, 0.05), 0.002)
    elif kind == "reagent":           # sulfuric acid: stoppered reagent bottle, ground-glass stopper, label
        kit.lathe([(0, 0), (0.1, 0), (0.105, 0.01), (0.105, 0.2), (0.06, 0.25), (0.04, 0.27), (0.045, 0.29)], 28,
                  glass(0.85), (0, 0, 0))
        kit.lathe([(0, 0.008), (0.098, 0.008), (0.098, 0.17), (0, 0.17)], 24, liquid_mat(c), (0, 0, 0))
        kit.lathe([(0, 0.27), (0.04, 0.27), (0.05, 0.31), (0.06, 0.33), (0.0, 0.345)], 20, glass(0.6), (0, 0, 0))
        band(0.1, 0.106, 0.08, 'F4F1E8')
        band(0.1, 0.107, 0.02, label or 'C0392B')
    elif kind == "pellet_jar":        # sodium hydroxide: white lye pellets in a wide jar with a screw lid
        kit.lathe([(0, 0), (0.11, 0), (0.115, 0.01), (0.115, 0.17), (0.09, 0.19), (0, 0.19)], 28, glass(0.92),
                  (0, 0, 0))
        geo.cyl(0.095, 0.04, (0, 0, 0.21), (0, 0, 0), paint(label or '3F6FB0', 0.1), segs=24)
        for k in range(26):
            a = rng.uniform(0, 6.28)
            d = 0.09 * math.sqrt(rng.uniform(0, 1))
            geo.sphere(0.022, (d * math.cos(a), d * math.sin(a), 0.03 + (k // 9) * 0.03 + rng.uniform(0, 0.01)),
                       pl(c, 0.35), 1, scale=(1, 1, 0.55))
        band(0.08, 0.116, 0.06, 'F4F1E8')
    elif kind == "erlenmeyer":        # hydrochloric acid: conical flask with a wisp of fume
        kit.lathe([(0, 0), (0.14, 0.0), (0.145, 0.015), (0.05, 0.23), (0.045, 0.3), (0.055, 0.31)], 28, glass(0.88),
                  (0, 0, 0))
        kit.lathe([(0, 0.008), (0.135, 0.008), (0.09, 0.1), (0, 0.1)], 24, liquid_mat(c), (0, 0, 0))
        for k in range(3):
            geo.sphere(0.035 - k * 0.006, (0.01 * k, 0.0, 0.35 + k * 0.05), pl(mixc(c, 'FFFFFF', 0.5), 0.9), 2,
                       scale=(1.3, 1, 0.7))
        geo.box((0.08, 0.004, 0.05), (0, -0.105, 0.08), (0.65, 0, 0), paint(label or '2E8B57', 0.05), 0.002)
    elif kind == "round":             # glycerin: round-bottom flask on a cork ring, syrupy liquid
        geo.torus(0.08, 0.025, (0, 0, 0.025), (0, 0, 0), W('fresh'), 24, 8)
        geo.sphere(0.13, (0, 0, 0.14), glass(0.9), 3)
        geo.sphere(0.12, (0, 0, 0.13), liquid_mat(c), 3, scale=(1, 1, 0.75))
        geo.cyl(0.04, 0.16, (0, 0, 0.32), (0, 0, 0), glass(0.88), segs=16)
        cork(0, 0, 0.4, 0.04)
    elif kind == "vial_crate":        # nitroglycerin: padded crate of straw with one stoppered vial, danger stripes
        geo.box((0.32, 0.22, 0.12), (0, 0, 0.06), (0, 0, 0), W('fresh'), 0.008)
        geo.box((0.322, 0.222, 0.025), (0, 0, 0.09), (0, 0, 0), paint('E8A33D', 0.05), 0.002)
        for k in range(14):
            geo.cyl(0.005, 0.12, (rng.uniform(-0.13, 0.13), rng.uniform(-0.08, 0.08), 0.13),
                    (rng.uniform(-1.2, 1.2), rng.uniform(-1.2, 1.2), 0), M.get('thatch', tone='straw'), segs=4)
        g = geo.group("vial", (0.02, 0.0, 0.12), (0.25, -0.2, 0))
        with geo.under(g):
            geo.cyl(0.035, 0.2, (0, 0, 0.1), (0, 0, 0), glass(0.9), segs=16)
            geo.cyl(0.03, 0.13, (0, 0, 0.07), (0, 0, 0), liquid_mat(c, 0.3), segs=16)
            geo.cyl(0.038, 0.04, (0, 0, 0.21), (0, 0, 0), paint('C0392B', 0.05), segs=16)
    elif kind == "barrel":            # crude oil: open wooden barrel, black oil to the brim, a drip down the side
        kit.lathe([(0, 0), (0.12, 0), (0.14, 0.15), (0.122, 0.3), (0.112, 0.3), (0.112, 0.02), (0, 0.02)], 28,
                  W('dark'), (0, 0, 0))
        for zz, rr in ((0.04, 0.125), (0.11, 0.137), (0.2, 0.137), (0.27, 0.126)):
            geo.torus(rr, 0.008, (0, 0, zz), (0, 0, 0), met('iron', 0.4), 32, 4)
        geo.cyl(0.113, 0.006, (0, 0, 0.285), (0, 0, 0), M.get('liquid', color=c), segs=28)
        geo.tube([(0.1, -0.08, 0.29), (0.13, -0.09, 0.22), (0.14, -0.085, 0.14)], 0.012, M.get('liquid', color=c), res=4)
    elif kind == "oilcan":            # kerosene: spouted oil can with a thumb pump
        kit.lathe([(0, 0), (0.12, 0), (0.12, 0.08), (0.09, 0.15), (0.03, 0.17), (0, 0.17)], 28, met('tin', 0.05),
                  (0, 0, 0))
        band(0.04, 0.121, 0.05, lab)
        geo.tube([(0.0, 0, 0.16), (0.08, 0, 0.26), (0.2, 0, 0.36)], 0.014, met("tin", 0.05), res=6, taper=(1.6, 0.6))
        geo.sphere(0.012, (0.205, 0, 0.365), liquid_mat(c), 1)
        geo.tube([(-0.08, 0, 0.1), (-0.17, 0, 0.12), (-0.17, 0, 0.04), (-0.11, 0, 0.03)], 0.012, met('dark'), res=6)
    elif kind == "jerry":             # gasoline: flat jerry-style can with a triple handle and an embossed X
        geo.box((0.28, 0.12, 0.34), (0, 0, 0.17), (0, 0, 0), paint(label or 'B03A2E', 0.2), 0.02)
        for s_ in (-1, 1):
            geo.box((0.2, 0.004, 0.012), (0, s_ * 0.062, 0.17), (0, 0.9, 0), paint(shade(label or 'B03A2E', 0.75)), 0.003)
            geo.box((0.2, 0.004, 0.012), (0, s_ * 0.062, 0.17), (0, -0.9, 0), paint(shade(label or 'B03A2E', 0.75)), 0.003)
        for x in (-0.07, 0.0, 0.07):
            geo.box((0.018, 0.03, 0.06), (x, 0, 0.36), (0, 0, 0), paint(label or 'B03A2E', 0.2), 0.004)
        geo.box((0.16, 0.03, 0.018), (0, 0, 0.39), (0, 0, 0), paint(label or 'B03A2E', 0.2), 0.006)
        geo.cyl(0.03, 0.05, (0.1, 0, 0.36), (0.0, 0.5, 0), met('steel'), segs=12)
        geo.sphere(0.022, (0.118, 0, 0.392), liquid_mat(c), 1)
    elif kind == "bucket":            # heavy oil / tar: tar bucket with a brush stick and drips
        kit.lathe([(0, 0), (0.11, 0), (0.135, 0.2), (0.14, 0.205), (0.128, 0.205), (0.1, 0.012), (0, 0.012)], 28,
                  W('dark'), (0, 0, 0))
        for z in (0.05, 0.16):
            geo.torus(0.118 + z * 0.12, 0.007, (0, 0, z), (0, 0, 0), met('iron', 0.4), 28, 4)
        geo.cyl(0.126, 0.006, (0, 0, 0.185), (0, 0, 0), M.get('liquid', color=c), segs=28)
        geo.cyl(0.012, 0.3, (0.03, 0.02, 0.28), (0.0, 0.45, 0.4), W('fresh'), segs=8)
        for k in range(3):
            a = 0.6 + k * 0.9
            geo.tube([(0.13 * math.cos(a), 0.13 * math.sin(a) - 0.01, 0.2),
                      (0.135 * math.cos(a), 0.135 * math.sin(a) - 0.01, 0.15 - k * 0.02)], 0.01,
                     M.get('liquid', color=c), res=4)
    elif kind == "demijohn":          # ethanol: wicker-wrapped glass demijohn
        kit.lathe([(0, 0), (0.12, 0), (0.15, 0.1), (0.12, 0.2), (0.05, 0.25), (0.04, 0.32), (0.048, 0.33)], 28,
                  glass(0.85, 'DDEBD5'), (0, 0, 0))
        kit.lathe([(0, 0.008), (0.115, 0.008), (0.143, 0.1), (0.12, 0.17), (0, 0.17)], 24, liquid_mat(c), (0, 0, 0))
        kit.lathe([(0.122, 0.0), (0.152, 0.1), (0.15, 0.11)], 28, M.get('thatch', tone='reed'), (0, 0, 0))
        for k in range(10):
            a = k * 2 * math.pi / 10
            geo.tube([(0.12 * math.cos(a), 0.12 * math.sin(a), 0.0), (0.152 * math.cos(a), 0.152 * math.sin(a), 0.1)],
                     0.006, M.get('thatch', tone='reed'), res=3)
        cork(0, 0, 0.33, 0.035)
        geo.box((0.08, 0.004, 0.05), (0, -0.135, 0.15), (-0.35, 0, 0), paint(lab, 0.05), 0.002)
    elif kind == "twin":              # methalox: two tanks (blue LOX, green methane) joined by a manifold
        for sx, cc in ((-0.075, '7EC8E3'), (0.075, 'B8E0D2')):
            kit.lathe([(0, 0), (0.07, 0), (0.075, 0.02), (0.075, 0.28), (0.05, 0.33), (0, 0.34)], 24,
                      M.get('ceramic', tone='ceramic'), (sx, 0, 0))
            band(0.2, 0.076, 0.06, cc, (sx, 0))
        geo.tube([(-0.075, 0, 0.34), (-0.075, 0, 0.38), (0.075, 0, 0.38), (0.075, 0, 0.34)], 0.014, met('steel'), res=6)
        geo.cyl(0.02, 0.05, (0, 0, 0.4), (0, 0, 0), met('brass'), segs=10)
        geo.box((0.2, 0.02, 0.03), (0, -0.06, 0.08), (0, 0, 0), met('dark'), 0.004)
    elif kind == "carboy":            # heavy water: squat heavy glass carboy with a blue tint and a lead-grey cap
        kit.lathe([(0, 0), (0.15, 0), (0.16, 0.03), (0.16, 0.17), (0.08, 0.24), (0.05, 0.26), (0.05, 0.29)], 32,
                  glass(0.8, 'D5E8F5'), (0, 0, 0))
        kit.lathe([(0, 0.01), (0.15, 0.01), (0.152, 0.17), (0, 0.17)], 28, liquid_mat(c, 0.15), (0, 0, 0))
        geo.cyl(0.058, 0.05, (0, 0, 0.3), (0, 0, 0), met('dark'), segs=20)
        band(0.09, 0.161, 0.035, 'F4F1E8')
    elif kind == "ptfe":              # acid mist / HF: white PTFE bottle with a wide cap and a hazard diamond
        kit.lathe([(0, 0), (0.09, 0), (0.1, 0.02), (0.1, 0.22), (0.06, 0.27), (0.045, 0.28)], 24,
                  pl('F2F2EE', 0.35), (0, 0, 0))
        geo.cyl(0.05, 0.05, (0, 0, 0.3), (0, 0, 0), paint(c if lum(c) < 0.75 else '3A7A5A', 0.05), segs=16)
        g = geo.group("diamond", (0, -0.1, 0.13), (math.pi / 2, 0, 0))
        with geo.under(g):
            geo.box((0.08, 0.08, 0.006), (0, 0, 0), (0, 0, math.pi / 4), paint(label or 'E8A33D', 0.0), 0.002)
    elif kind == "powder_jar":        # perchlorate: sealed lab jar of white crystals
        kit.lathe([(0, 0), (0.1, 0), (0.105, 0.015), (0.105, 0.22), (0, 0.22)], 28, glass(0.9), (0, 0, 0))
        kit.lathe([(0, 0.01), (0.098, 0.01), (0.098, 0.12), (0.06, 0.15), (0, 0.155)], 24, pl(c, 0.6), (0, 0, 0))
        geo.cyl(0.11, 0.05, (0, 0, 0.245), (0, 0, 0), paint(label or 'C0392B', 0.05), segs=28)
        band(0.07, 0.106, 0.05, 'F4F1E8')
    else:
        vessel(ctx, it, kind=kind, c=c, label=label)


@family("gasform")
def gasform(ctx, it, kind, c=None, label=None):
    """Gases in distinct pressure-vessel forms."""
    c = c or hexc(it)
    lab = label or c
    if kind == "sphere":              # deuterium: spherical pressure tank on three legs
        for k in range(3):
            a = k * 2 * math.pi / 3
            kit.beam((0.13 * math.cos(a), 0.13 * math.sin(a), 0.0), (0.08 * math.cos(a), 0.08 * math.sin(a), 0.16),
                     0.02, 0.02, met('dark'))
        geo.sphere(0.15, (0, 0, 0.25), met('steel', 0.0), 3)
        geo.torus(0.151, 0.012, (0, 0, 0.25), (0, 0, 0), paint(lab, 0.05), 40, 5)
        geo.cyl(0.02, 0.06, (0, 0, 0.42), (0, 0, 0), met('brass'), segs=10)
    elif kind == "bulb":              # argon: discharge bulb glowing lavender in a brass cap
        kit.lathe([(0, 0.06), (0.07, 0.06), (0.12, 0.16), (0.12, 0.26), (0.07, 0.35), (0.02, 0.38), (0, 0.385)], 28,
                  glass(0.9, 'EDE6FF'), (0, 0, 0))
        geo.sphere(0.09, (0, 0, 0.22), M.get('emit', color=c, strength=1.6), 2, scale=(1, 1, 1.25))
        geo.cyl(0.075, 0.07, (0, 0, 0.035), (0, 0, 0), met('brass'), segs=24)
        for k in range(3):
            geo.torus(0.076, 0.006, (0, 0, 0.015 + k * 0.02), (0, 0, 0), met('brass'), 24, 4)
        geo.cyl(0.006, 0.14, (0, 0, 0.14), (0, 0, 0), met('dark'), segs=6)
    elif kind == "drum":              # ammonia: horizontal drum tank on a cradle with hazard band
        geo.cyl(0.12, 0.36, (0, 0, 0.14), (0, 0, 0), paint('E8E4DA', 0.2), segs=28, axis='X')
        for x in (-0.18, 0.18):
            geo.sphere(0.12, (x, 0, 0.14), paint('E8E4DA', 0.2), 3, scale=(0.35, 1, 1))
        geo.cyl(0.1215, 0.06, (0, 0, 0.14), (0, 0, 0), paint(lab, 0.05), segs=28, axis='X')
        for x in (-0.11, 0.11):
            geo.box((0.03, 0.2, 0.06), (x, 0, 0.03), (0, 0, 0), met('dark'), 0.005)
        geo.cyl(0.018, 0.06, (0.08, 0, 0.27), (0, 0, 0), met('brass'), segs=10)
    elif kind == "cryo":              # helium-3: small cryo canister in a protective cage, cyan sight glow
        geo.cyl(0.09, 0.28, (0, 0, 0.16), (0, 0, 0), M.get('metal', kind='titanium', rust=0.0, wear=0.1), segs=28)
        geo.box((0.03, 0.02, 0.16), (0, -0.088, 0.16), (0, 0, 0), M.get('emit', color=c, strength=2.0), 0.004)
        for k in range(6):
            a = k * math.pi / 3
            geo.cyl(0.008, 0.32, (0.115 * math.cos(a), 0.115 * math.sin(a), 0.16), (0, 0, 0), met('dark'), segs=6)
        for z in (0.01, 0.31):
            geo.torus(0.115, 0.012, (0, 0, z), (0, 0, 0), met('dark'), 32, 5)
        geo.cyl(0.03, 0.04, (0, 0, 0.33), (0, 0, 0), paint(lab, 0.0), segs=12)
    elif kind == "squat":             # methane: squat green tank on skids, biogas dome valve
        kit.lathe([(0, 0.04), (0.14, 0.04), (0.16, 0.08), (0.16, 0.2), (0.1, 0.27), (0, 0.28)], 28,
                  paint(lab, 0.25), (0, 0, 0))
        for y in (-0.08, 0.08):
            geo.box((0.36, 0.03, 0.04), (0, y, 0.02), (0, 0, 0), met('dark'), 0.005)
        geo.cyl(0.02, 0.06, (0, 0, 0.3), (0, 0, 0), met('brass'), segs=10)
        geo.cyl(0.04, 0.012, (0, 0, 0.33), (0, 0, 0), paint('C0392B'), segs=14)
        band(0.13, 0.161, 0.03, 'F4F1E8')
    elif kind == "twin_cyl":          # nitrogen: two slim cylinders strapped together
        for sx in (-0.055, 0.055):
            kit.lathe([(0, 0), (0.055, 0), (0.058, 0.015), (0.058, 0.32), (0.04, 0.37), (0, 0.38)], 24,
                      met('steel', 0.05), (sx, 0, 0))
            band(0.3, 0.058, 0.05, lab, (sx, 0))
            geo.cyl(0.014, 0.04, (sx, 0, 0.39), (0, 0, 0), met('brass'), segs=10)
        for z in (0.08, 0.24):
            geo.box((0.24, 0.125, 0.025), (0, 0, z), (0, 0, 0), M.get('leather', tone='3A2A1E'), 0.01)
    elif kind == "globe":             # planet air sample: glass globe of tinted gas on a stand, stopcock
        geo.cyl(0.1, 0.03, (0, 0, 0.015), (0, 0, 0), met('dark'), segs=24)
        geo.cyl(0.02, 0.08, (0, 0, 0.06), (0, 0, 0), met('dark'), segs=10)
        geo.sphere(0.14, (0, 0, 0.23), glass(0.85), 3)
        geo.sphere(0.12, (0, 0, 0.23), pl(c, 0.6), 3)
        geo.cyl(0.025, 0.08, (0, 0, 0.39), (0, 0, 0), glass(0.8), segs=12)
        geo.cyl(0.012, 0.09, (0, 0, 0.41), (0, 0, 0), met('brass'), segs=8, axis='X')
        geo.box((0.05, 0.004, 0.035), (0, -0.1, 0.028), (0, 0, 0), paint(label or 'E8A33D'), 0.002)
    elif kind == "bladder":           # venus air: PTFE sample bladder with a valve
        geo.sphere(0.16, (0, 0, 0.1), pl(mixc(c, 'E8C060', 0.5), 0.35), 3, scale=(1.25, 0.95, 0.62))
        for k in range(5):           # cord net over the bladder
            a = k * math.pi / 5
            g = geo.group("net", (0, 0, 0.1), (math.pi / 2, 0, a))
            with geo.under(g):
                ob = geo.torus(0.16, 0.006, (0, 0, 0), (0, 0, 0), M.get('rope'), 40, 4)
                ob.scale = (1.25 * abs(math.cos(a)) + 0.95 * abs(math.sin(a)), 0.62, 1.0)
        geo.cyl(0.03, 0.06, (0.17, 0, 0.12), (0, 1.2, 0), met('steel'), segs=12)
        geo.cyl(0.04, 0.012, (0.2, 0, 0.14), (0, 1.2, 0), paint(c, 0.0), segs=14)
        geo.box((0.1, 0.07, 0.004), (-0.05, -0.02, 0.177), (0, 0, 0.2), paint(c, 0.05), 0.002)
    elif kind == "lying":             # titan air: frosted tank lying on a cradle
        geo.cyl(0.1, 0.34, (0, 0, 0.13), (0, 0, 0), met('steel', 0.0), segs=28, axis='X')
        for x in (-0.17, 0.17):
            geo.sphere(0.1, (x, 0, 0.13), met('steel', 0.0), 3, scale=(0.4, 1, 1))
        rng = random.Random(7)
        for k in range(16):
            a = rng.uniform(0.3, 2.8)
            geo.sphere(0.014, (rng.uniform(-0.16, 0.16), -0.1 * math.cos(a), 0.13 + 0.1 * math.sin(a)),
                       pl('F4F8FF', 0.4), 1)
        geo.cyl(0.1015, 0.05, (0, 0, 0.13), (0, 0, 0), paint(lab, 0.05), segs=28, axis='X')
        for x in (-0.1, 0.1):
            geo.box((0.03, 0.18, 0.05), (x, 0, 0.025), (0, 0, 0), met('dark'), 0.005)
    elif kind == "pod":               # uranus gas: teardrop scoop pod with fins
        kit.lathe([(0, 0.0), (0.06, 0.02), (0.11, 0.1), (0.12, 0.2), (0.09, 0.3), (0.04, 0.36), (0, 0.38)], 28,
                  M.get('ceramic', tone='ceramic'), (0, 0, 0))
        band(0.2, 0.121, 0.05, lab)
        for k in range(3):
            a = k * 2 * math.pi / 3
            g = geo.group("fin", (0.1 * math.cos(a), 0.1 * math.sin(a), 0.06), (0, 0, a))
            with geo.under(g):
                geo.prism([(0, 0), (0.07, -0.04), (0.07, 0.04)], 0.012, (0, 0.006, 0), (math.pi / 2, 0, 0),
                          paint(shade(lab, 0.7)), 0.003)
        geo.cyl(0.012, 0.06, (0, 0, 0.4), (0, 0, 0), met('steel'), segs=8)
    else:
        gas(ctx, it, c=c, label=label)


@family("gas")
def gas(ctx, it, c=None, era=None, label=None):
    """Gases: a tall pressure cylinder (dome top, valve, colour band) - shape differs from liquid canisters."""
    c = c or hexc(it)
    era = era or era_of(it)
    body = met('steel', 0.05) if era < 4 else M.get('metal', kind='titanium', rust=0.0, wear=0.2)
    kit.lathe([(0, 0), (0.085, 0), (0.09, 0.015), (0.09, 0.34), (0.07, 0.4), (0.03, 0.42), (0, 0.42)], 28, body, (0, 0, 0))
    band(0.3, 0.09, 0.09, label or c)
    band(0.1, 0.09, 0.02, label or c)
    geo.cyl(0.02, 0.05, (0, 0, 0.44), (0, 0, 0), met('brass'), segs=12)
    geo.torus(0.035, 0.008, (0, 0, 0.47), (0, 0, 0), paint('C0392B' if lum(c) > 0.4 else 'E8A33D'), 16, 4)
    geo.cyl(0.012, 0.06, (0.04, 0, 0.45), (0, math.pi / 2, 0), met('brass'), segs=8)


# ================================================================================================ materials
@family("ingot")
def ingot(ctx, it, mat=None, n=3, style="pig", tint=None):
    """Ingots as 3 stacked bars (8.3); the bar section changes with the metal so ingots do not share a silhouette:
    pig (cast trapezoid), billet (square, crisp), rod (round bars), extrusion (I-profile), tube (square tube)."""
    c = hexc(it)
    m = mat or pl(c, 0.32 if style != "pig" else 0.45, 0.85)
    L, W_, H = 0.3, 0.11, 0.06
    if style == "tube":                # a tied bundle of round hollow tubes, all parallel (bore visible)
        R = 0.05
        for (x, z) in ((-0.052, R), (0.052, R), (0.0, R + 0.088)):
            geo.cyl(R, L, (x, 0, z), (0, 0, 0.35), m, segs=20, axis='Y')
            geo.cyl(R * 0.62, L + 0.004, (x, 0, z), (0, 0, 0.35), pl('1C1E22', 0.6), segs=20, axis='Y')
        for yy in (-0.08, 0.08):
            g = geo.group("band", (-yy * math.sin(0.35), yy * math.cos(0.35), 0.085), (math.pi / 2, 0, 0.35))
            with geo.under(g):
                geo.torus(0.11, 0.009, (0, 0, 0), (0, 0, 0), pl(tint or 'C9A03A', 0.3, 0.8), 28, 5)
        return
    pos = [(-0.065, 0.0, 0, 0.0), (0.065, 0.0, 0, 0.0), (0.0, 0.0, 1, math.pi / 2)][:n]
    for (x, y, lvl, rot) in pos:
        if style == "rod":
            z = 0.04 + lvl * 0.07
            g = geo.group("bar", (x * 0.85, y, z), (0, 0, rot))
            with geo.under(g):
                geo.cyl(0.04, L * 0.85, (0, 0, 0), (0, 0, 0), m, segs=16, axis='Y',
                        cap_mat=pl(shade(c, 1.25), 0.25, 0.9))
            continue
        z = H / 2 + lvl * H
        g = geo.group("bar", (x, y, z), (0, 0, rot))
        with geo.under(g):
            if style == "pig":
                geo.box((W_, L, H), (0, 0, 0), (0, 0, 0), m, 0.01, taper=(0.78, 0.9))
                geo.box((W_ * 0.45, L * 0.3, 0.004), (0, 0, H / 2 + 0.001), (0, 0, 0), pl(shade(c, 0.75), 0.4, 0.8), 0.0)
            elif style == "billet":
                geo.box((W_ * 0.92, L, H * 1.05), (0, 0, 0), (0, 0, 0), m, 0.004)
                geo.box((W_ * 0.6, 0.004, H * 0.7), (0, -L / 2 - 0.001, 0), (0, 0, 0),
                        pl(tint or shade(c, 0.7), 0.3, 0.8), 0.0)
                if tint:   # heat tint band along the top
                    geo.box((W_ * 0.93, L * 0.4, 0.004), (0, L * 0.2, H * 0.53), (0, 0, 0), pl(tint, 0.25, 0.9), 0.0)
            elif style == "extrusion":
                for zz in (-H * 0.42, H * 0.42):
                    geo.box((W_, L, H * 0.16), (0, 0, zz), (0, 0, 0), m, 0.003)
                geo.box((W_ * 0.22, L, H), (0, 0, 0), (0, 0, 0), m, 0.003)
                if tint:
                    geo.box((W_ * 1.01, 0.03, H * 0.18), (0, L * 0.3, H * 0.42), (0, 0, 0), pl(tint, 0.3, 0.8), 0.0)
            elif style == "tube":
                pass
            if style == "pig" and tint:   # etched cross-hatch (nickel steel)
                for j in range(3):
                    geo.box((W_ * 0.8, 0.004, 0.003), (0, -0.06 + j * 0.06, H / 2 + 0.002), (0, 0, 0.6),
                            pl(tint, 0.5, 0.6), 0.0)


@family("boule")
def boule(ctx, it):
    """Silicon: a grown crystal boule lying on its side with a cut wafer leaning against it."""
    c = hexc(it)
    m = pl(c, 0.18, 0.6)
    kit.lathe([(0, 0), (0.085, 0), (0.09, 0.02), (0.09, 0.3), (0.06, 0.35), (0.02, 0.38), (0, 0.385)], 32, m, (0, 0.03, 0))
    for z in (0.1, 0.2):
        geo.torus(0.091, 0.004, (0, 0.03, z), (0, 0, 0), pl(shade(c, 0.8), 0.3, 0.6), 32, 4)
    for k in range(3):                 # wafers fanned flat in front like coins
        wf = geo.group("wafer", (0.1 - k * 0.075, -0.13 + k * 0.03, 0.012 + k * 0.016), (0.18, 0.1, 0.35 - k * 0.3))
        with geo.under(wf):
            geo.cyl(0.08, 0.008, (0, 0, 0), (0, 0, 0), pl('A9B6DA', 0.08, 0.55), segs=40)
            geo.box((0.05, 0.004, 0.004), (0, -0.075, 0.005), (0, 0, 0), pl('5A6078', 0.3), 0.0)


@family("plate")
def plate(ctx, it, mat=None):
    """Plates as 2 offset sheets (8.3)."""
    m = mat or metal_for(it)
    geo.box((0.36, 0.26, 0.02), (0.0, 0.0, 0.01), (0, 0, 0.05), m, 0.006)
    geo.box((0.36, 0.26, 0.02), (0.04, 0.04, 0.035), (0, 0, -0.12), m, 0.006)
    for (x, y) in [(-0.14, -0.09), (0.16, 0.13)]:
        geo.cyl(0.01, 0.004, (x + 0.04, y + 0.04, 0.046), (0, 0, 0), pl(shade(hexc(it), 0.7), 0.4, 0.8), segs=8)


@family("coil")
def coil(ctx, it, mat=None, R=0.15, r=0.012, turns=5, spool=False, c=None):
    """Wire / rope / cable as a coil."""
    m = mat or (pl(c or hexc(it), 0.35, 0.9))
    if spool:
        geo.cyl(R * 1.25, 0.03, (0, 0, 0.015), (0, 0, 0), W('mid'), segs=24)
        geo.cyl(R * 1.25, 0.03, (0, 0, 0.015 + turns * 2 * r + 0.03), (0, 0, 0), W('mid'), segs=24)
    for k in range(turns):
        geo.torus(R - (k % 2) * r * 0.6, r, (0, 0, 0.03 + r + k * 2 * r * 0.95), (0, 0, 0), m, 40, 6)
    geo.tube([(R, 0, 0.03 + r), (R + 0.06, -0.04, 0.03), (R + 0.12, -0.02, 0.02)], r, m, res=5)


@family("rope")
def rope(ctx, it):
    """A coiled hank of rope with a whipped end."""
    m = M.get('rope')
    for k in range(4):
        geo.torus(0.16 - k * 0.002, 0.022, (0, 0, 0.022 + k * 0.034), (0.05 * (k % 2), 0, 0), m, 40, 8)
    g = geo.group("wrap", (0.16, 0, 0.07), (0, math.pi / 2, 0))
    with geo.under(g):
        geo.torus(0.07, 0.012, (0, 0, 0), (0, 0, 0), m, 20, 5)
    geo.tube([(0.16, 0.0, 0.12), (0.22, -0.06, 0.06), (0.28, -0.04, 0.02)], 0.02, m, res=5)


@family("bricks")
def bricks(ctx, it, c=None, n=3):
    c = c or hexc(it)
    m = M.get('terracotta', tone=c)
    for k, (x, y, z, r) in enumerate([(-0.065, 0, 0.04, 0), (0.065, 0, 0.04, 0), (0.0, 0.0, 0.12, math.pi / 2)][:n]):
        geo.box((0.12, 0.26, 0.08), (x, y, z), (0, 0, r), m, 0.01)
        geo.box((0.06, 0.12, 0.003), (x, y, z + 0.04), (0, 0, r), pl(shade(c, 0.75), 0.9), 0.0)


@family("sack")
def sack(ctx, it, c=None, mark=None, spill=None, open_top=False):
    """A slumped cloth sack: soft lumpy body, gathered neck tied with cord, a flared tuft above the tie, a printed
    stripe round the belly and a little spill of the contents."""
    c = c or 'C8B08A'
    m = M.get('cloth', color=c, weave=1.0, dirt=0.15)
    rng = random.Random(it["id"])
    geo.rock(0.17, (0, 0, 0.0), m, seed=rng.randint(0, 999), squash=0.85, rough=0.09, subdiv=3, stretch=(1.12, 0.84))
    for sx in (-1, 1):                 # the two bottom corners poke out: the sack read
        geo.sphere(0.055, (sx * 0.17, 0.0, 0.05), m, 2, scale=(1.3, 0.9, 0.8))
    kit.lathe([(0.0, 0.2), (0.1, 0.2), (0.075, 0.26), (0.05, 0.3), (0.0, 0.3)], 20, m, (0, 0, 0))
    geo.torus(0.05, 0.011, (0, 0, 0.29), (0, 0, 0), M.get('rope'), 20, 5)
    if open_top:
        kit.lathe([(0.0, 0.29), (0.05, 0.29), (0.09, 0.33), (0.1, 0.35), (0.08, 0.35), (0.05, 0.32), (0, 0.32)], 20, m,
                  (0, 0, 0))
        geo.cyl(0.07, 0.02, (0, 0, 0.335), (0, 0, 0), M.get('soil', tone=spill or c), segs=16)
    else:
        for k in range(7):
            a = k * 2 * math.pi / 7 + rng.uniform(-0.15, 0.15)
            geo.cyl(0.024, 0.08, (0.035 * math.cos(a), 0.035 * math.sin(a), 0.33),
                    (0.55 * math.sin(a), -0.55 * math.cos(a), 0), m, segs=6, r2=0.01)
    if mark:                           # a printed patch on the front (a band of the mark colour + two bars)
        g = geo.group("patch", (0.0, -0.138, 0.11), (1.38, 0, 0))
        with geo.under(g):
            geo.box((0.14, 0.1, 0.004), (0, 0, 0), (0, 0, 0), paint(mark, 0.1), 0.002)
            for yy in (-0.02, 0.02):
                geo.box((0.1, 0.012, 0.004), (0, yy, 0.002), (0, 0, 0), paint(mixc(c, 'FFFFFF', 0.4), 0.1), 0.0)
    if spill:
        kit.lathe([(0, 0), (0.08, 0), (0.06, 0.02), (0.02, 0.035), (0, 0.036)], 20, M.get('soil', tone=spill),
                  (0.15, -0.15, 0))
        for (x, y, _) in scatter(rng, 6, 0.05):
            geo.sphere(0.008, (0.15 + x, -0.15 + y, 0.004), pl(spill, 0.8), 1)


@family("bagged")
def bagged(ctx, it, form, c=None, mark=None):
    """Other bulk-powder holders: keg (gunpowder), paper bag (cement), lidded tub (quicklime), crucible (alumina),
    drum (perchlorate)."""
    c = c or hexc(it)
    rng = random.Random(it["id"])
    if form == "keg":
        prof = [(0, 0), (0.11, 0), (0.135, 0.12), (0.11, 0.24), (0, 0.24)]
        kit.lathe(prof, 24, W('mid'), (0, 0, 0))
        for zz, rr in ((0.03, 0.115), (0.08, 0.13), (0.16, 0.13), (0.21, 0.115)):
            geo.torus(rr, 0.008, (0, 0, zz), (0, 0, 0), met('iron', 0.3), 28, 4)
        geo.cyl(0.03, 0.02, (0.06, 0, 0.245), (0, 0, 0), M.get('soil', tone=c), segs=12)
        geo.box((0.08, 0.004, 0.06), (0, -0.133, 0.12), (0, 0, 0), paint(mark or 'C0392B', 0.05), 0.002)
        kit.lathe([(0, 0), (0.08, 0), (0.06, 0.02), (0.02, 0.03), (0, 0.032)], 20, M.get('soil', tone=c),
                  (0.16, -0.12, 0))
        geo.tube([(0.05, 0.0, 0.25), (0.12, -0.05, 0.27), (0.2, -0.04, 0.24)], 0.006, M.get('rope'), res=4)   # fuse
    elif form == "paper":             # cement: paper bag, square bottom, folded top, printed panel
        mp = pl(mixc(c, 'C8B08A', 0.45), 0.85)
        geo.box((0.3, 0.2, 0.3), (0, 0, 0.15), (0, 0, 0), mp, 0.025)
        geo.box((0.3, 0.06, 0.06), (0, 0.0, 0.32), (0.25, 0, 0), mp, 0.012)
        geo.box((0.2, 0.004, 0.13), (0, -0.101, 0.15), (0, 0, 0), paint(mark or '5A5A58', 0.1), 0.002)
        geo.box((0.12, 0.005, 0.03), (0, -0.103, 0.18), (0, 0, 0), paint('F4F1E8', 0.1), 0.0)
        kit.lathe([(0, 0), (0.08, 0), (0.06, 0.02), (0.02, 0.035), (0, 0.036)], 20, M.get('soil', tone=c),
                  (0.18, -0.12, 0))
    elif form == "tub":               # quicklime: wooden tub, lid ajar, white lumps
        kit.lathe([(0, 0), (0.13, 0), (0.15, 0.16), (0.155, 0.165), (0.14, 0.165), (0.122, 0.012), (0, 0.012)], 28,
                  W('fresh'), (0, 0, 0))
        geo.torus(0.145, 0.008, (0, 0, 0.12), (0, 0, 0), met('iron', 0.3), 28, 4)
        kit.lathe([(0, 0), (0.135, 0), (0.09, 0.04), (0, 0.06)], 24, M.get('soil', tone=c), (0, 0, 0.15))
        for (x, y, _) in scatter(rng, 6, 0.08):
            geo.rock(0.03, (x, y, 0.19), pl(c, 0.9), seed=rng.randint(0, 99), squash=0.7, subdiv=1)
        g = geo.group("lid", (0.1, 0.02, 0.2), (0.0, 0.5, 0.4))
        with geo.under(g):
            geo.cyl(0.155, 0.025, (0, 0, 0), (0, 0, 0), W('mid'), segs=28)
            geo.box((0.12, 0.03, 0.03), (0, 0, 0.025), (0, 0, 0), W('dark'), 0.006)
        geo.box((0.08, 0.004, 0.05), (-0.03, -0.152, 0.08), (0, 0, 0), paint(mark or 'E8A33D', 0.05), 0.002)
    elif form == "crucible":          # alumina: white powder heaped in a dark crucible with tongs
        kit.lathe([(0, 0), (0.1, 0), (0.15, 0.17), (0.16, 0.175), (0.148, 0.18), (0.09, 0.02), (0, 0.02)], 28,
                  M.get('terracotta', tone='4A4440'), (0, 0, 0))
        kit.lathe([(0, 0), (0.145, 0), (0.1, 0.05), (0.04, 0.09), (0, 0.095)], 24, pl(c, 0.85), (0, 0, 0.16))
        for s_ in (-1, 1):
            geo.tube([(0.14, s_ * 0.02, 0.17), (0.24, s_ * 0.03, 0.12), (0.34, s_ * 0.05, 0.08)], 0.008,
                     met('dark'), res=4)
    elif form == "drum":              # perchlorate: small steel drum, oxidiser stripe + diamond
        geo.cyl(0.13, 0.3, (0, 0, 0.15), (0, 0, 0), met('steel', 0.05), segs=32)
        for z in (0.08, 0.22):
            geo.torus(0.132, 0.008, (0, 0, z), (0, 0, 0), met('dark'), 32, 4)
        geo.cyl(0.1315, 0.05, (0, 0, 0.15), (0, 0, 0), paint(mark or 'E8A33D', 0.05), segs=32)
        geo.cyl(0.03, 0.015, (0.07, 0, 0.305), (0, 0, 0), met('dark'), segs=12)
        g = geo.group("diamond", (0, -0.128, 0.15), (math.pi / 2, 0, 0))
        with geo.under(g):
            geo.box((0.07, 0.07, 0.006), (0, 0, 0), (0, 0, math.pi / 4), paint('F4F1E8', 0.0), 0.002)
        kit.lathe([(0, 0), (0.07, 0), (0.05, 0.015), (0, 0.025)], 16, pl(c, 0.6), (0.17, -0.12, 0))


@family("rods")
def rods(ctx, it, c=None):
    """Carbon: a bundle of graphite rods tied with copper wire."""
    c = c or hexc(it)
    m = pl(c, 0.55, 0.25)
    for k, (y, z) in enumerate([(-0.045, 0.04), (0.0, 0.04), (0.045, 0.04), (-0.022, 0.08), (0.022, 0.08), (0.0, 0.12)]):
        geo.cyl(0.024, 0.42 - (k % 3) * 0.02, ((k % 2) * 0.02, y, z), (0, 0, 0), m, segs=12, axis='X',
                cap_mat=pl(shade(c, 1.6), 0.4, 0.4))
    for x in (-0.12, 0.12):
        g = geo.group("wire", (x, 0, 0.075), (0, math.pi / 2, 0))
        with geo.under(g):
            geo.torus(0.075, 0.007, (0, 0, 0), (0, 0, 0), met('copper'), 24, 4).scale = (1.0, 0.85, 1)


@family("pavers")
def pavers(ctx, it, c=None):
    """Regolith brick: interlocking hexagonal sintered pavers, three in a stack."""
    c = c or hexc(it)
    m = M.get('terracotta', tone=c)
    for k, (x, y, z) in enumerate([(-0.09, -0.02, 0.0), (0.09, 0.02, 0.0), (0.0, 0.0, 0.07)]):
        geo.cyl(0.11, 0.07, (x, y, z + 0.035), (0, 0, 0.3 * k), m, segs=6, bev=0.008,
                cap_mat=pl(mixc(c, '2A1A12', 0.2), 0.85))


@family("rings")
def rings(ctx, it, c=None):
    """Rubber: a stack of thick seal rings with one standing on edge."""
    c = c or hexc(it)
    m = M.get('rubber', tone=c)
    for k in range(3):
        geo.torus(0.12, 0.035, (k * 0.01, -k * 0.01, 0.035 + k * 0.06), (0, 0, 0), m, 40, 10)
    geo.torus(0.1, 0.03, (0.16, -0.1, 0.13), (1.4, 0, 0.5), m, 40, 10)


@family("fan")
def fan(ctx, it, c=None):
    """Mirror foil: three foil sheets fanned out, bright and reflective."""
    c = c or hexc(it)
    for k in range(3):
        g = geo.group("sheet", (0, 0, 0.01 + k * 0.012), (0, 0, -0.45 + k * 0.45))
        with geo.under(g):
            geo.box((0.34, 0.24, 0.008), (0.1, 0, 0), (0, 0.08, 0), pl(c if k != 1 else shade(c, 0.92), 0.08, 1.0),
                    0.002)
            geo.box((0.34, 0.006, 0.01), (0.1, -0.12, 0.004), (0, 0.08, 0), pl('C9A03A', 0.2, 1.0), 0.0)


@family("bolt")
def bolt(ctx, it, c=None, pattern=None):
    """Cloth as a rolled bolt with a loose flap."""
    c = c or hexc(it)
    m = M.get('cloth', color=c, weave=1.0, dirt=0.1)
    geo.cyl(0.1, 0.38, (0, 0, 0.1), (0, 0, 0), m, segs=28, axis='X', cap_mat=pl(shade(c, 0.8), 0.9))
    geo.cyl(0.022, 0.42, (0, 0, 0.1), (0, 0, 0), W('mid'), segs=10, axis='X')
    geo.box((0.36, 0.2, 0.01), (0.0, -0.17, 0.006), (0, 0, 0.0), m, 0.004)
    if pattern:
        for k in range(3):
            geo.cyl(0.1015, 0.03, (-0.12 + k * 0.12, 0, 0.1), (0, 0, 0), paint(pattern, 0.05), segs=28, axis='X')


@family("film")
def film(ctx, it, c=None, metal=False):
    """Films and foils: a roll with a sheet pulled out."""
    c = c or hexc(it)
    m = pl(c, 0.12 if metal else 0.3, 1.0 if metal else 0.0)
    geo.cyl(0.075, 0.38, (0, 0.04, 0.075), (0, 0, 0), m, segs=28, axis='X', cap_mat=pl(shade(c, 0.85), 0.5))
    geo.cyl(0.03, 0.4, (0, 0.04, 0.075), (0, 0, 0), M.get('cloth', color='8A7A5A'), segs=12, axis='X')
    geo.mesh([(-0.18, -0.03, 0.01), (0.18, -0.03, 0.01), (0.18, -0.24, 0.002), (-0.18, -0.24, 0.002)], [(0, 1, 2, 3)],
             mat=m, name="sheet")


@family("folded")
def folded(ctx, it, c=None, metal=False, tie_c=None, n=3, crinkle=False):
    """Folded sheets stacked and tied (cloth) or a crinkled folded pack (foil)."""
    c = c or hexc(it)
    m = pl(c, 0.15, 1.0) if metal else M.get('cloth', color=c, weave=1.0, dirt=0.08)
    rng = random.Random(it["id"])
    for k in range(n):
        z = 0.025 + k * 0.05
        g = geo.group("fold", (k * 0.012, -k * 0.01, z), (0, 0, k * 0.06 - 0.06))
        with geo.under(g):
            geo.box((0.34, 0.24, 0.045), (0, 0, 0), (0, 0, 0), m, 0.02,
                    jitter=0.01 if crinkle else 0.0, rng=rng)
            geo.cyl(0.0225, 0.24, (0.17, 0, 0), (0, 0, 0), m, segs=10, axis='Y')    # folded edge
    if tie_c:
        g = geo.group("tie", (0.0, 0.0, 0.025 + n * 0.025), (0, math.pi / 2, 0))
        with geo.under(g):
            geo.torus(0.085, 0.008, (0, 0, 0), (0, 0, 0), paint(tie_c, 0.05) if tie_c != 'rope' else M.get('rope'),
                      24, 4).scale = (0.95 * n * 0.33 + 0.1, 1.5, 1)


@family("ironsand")
def ironsand(ctx, it):
    """Iron sand: a black-sand mound with a red horseshoe magnet resting in it, bristling with sand on its poles."""
    rng = random.Random(5)
    c = hexc(it)
    pile(ctx, it, c=c, grains=True, tex="stone", R=0.18, H=0.1, sparkle='9AA0AA')
    g = geo.group("magnet", (0.02, -0.02, 0.06), (0.0, -0.35, 0.25))
    with geo.under(g):
        red = paint('C0392B', 0.1)
        for sx in (-1, 1):
            geo.box((0.05, 0.05, 0.16), (sx * 0.085, 0, 0.1), (0, 0, 0), red, 0.008)
            geo.box((0.052, 0.052, 0.04), (sx * 0.085, 0, 0.0), (0, 0, 0), met('steel', 0.0), 0.006)
            for k in range(7):
                geo.cyl(0.006, 0.03, (sx * 0.085 + rng.uniform(-0.02, 0.02), rng.uniform(-0.02, 0.02), -0.03),
                        (rng.uniform(-0.6, 0.6), rng.uniform(-0.6, 0.6), 0), pl('2E2C30', 0.6, 0.4), segs=5, r2=0.002)
        arc = geo.group("bow", (0, 0.025, 0.18), (math.pi / 2, 0, 0))
        with geo.under(arc):
            geo.arc_sweep((0, 0), 0.085, 0.0, math.pi, 0.05, 0.05, 0.0, 16, red)


@family("panes")
def panes(ctx, it, c=None):
    """Glass: two panes leaning on a wooden block."""
    c = c or hexc(it)
    g = M.get('glass', tint=c, trans=0.75)
    geo.box((0.06, 0.3, 0.05), (0.0, 0.0, 0.025), (0, 0, 0), W('mid'), 0.008)
    for k in range(2):
        geo.box((0.3, 0.014, 0.3), (0.0, -0.06 - k * 0.05, 0.15), (-0.25, 0, 0.12 * k), g, 0.004)


@family("block")
def block(ctx, it, c=None, stamp=True, wrapped=False, gloss=0.5, size=(0.26, 0.18, 0.12)):
    c = c or hexc(it)
    m = pl(c, gloss)
    geo.box(size, (0, 0, size[2] / 2), (0, 0, 0.1), m, 0.03)
    if stamp:
        geo.box((size[0] * 0.5, size[1] * 0.5, 0.004), (0, 0, size[2] + 0.001), (0, 0, 0.1), pl(shade(c, 0.85), gloss), 0.002)
    if wrapped:
        geo.box((size[0] * 1.02, 0.03, size[2] * 1.02), (0, 0, size[2] / 2), (0, 0, 0.1), M.get('cloth', color='C8B08A'), 0.004)


@family("pellets")
def pellets(ctx, it, c=None, bag=True):
    rng = random.Random(it["id"])
    c = c or hexc(it)
    if bag:
        kit.lathe([(0, 0), (0.13, 0), (0.15, 0.06), (0.14, 0.15), (0.13, 0.16), (0.12, 0.05), (0, 0.04)], 24,
                  M.get('cloth', color='8A8F96', weave=0.4), (0, 0, 0), name="bag")
    for k in range(40):
        a = rng.uniform(0, 6.28)
        d = 0.11 * math.sqrt(rng.uniform(0, 1))
        geo.sphere(0.018, (d * math.cos(a), d * math.sin(a), 0.15 + (0.11 - d) * 0.35 + rng.uniform(0, 0.01)),
                   pl(shade(c, rng.uniform(0.9, 1.05)), 0.25), 1, scale=(1, 1, 0.75))


@family("resin")
def resin(ctx, it, c=None):
    rng = random.Random(8)
    c = c or hexc(it)
    for k, (x, y, z) in enumerate(HEAP5[:4]):
        geo.rock(0.08, (x, y, z), M.get('glass', tint=c, trans=0.4), seed=40 + k, squash=0.6, rough=0.15, subdiv=2)


@family("charcoal")
def charcoal(ctx, it):
    rng = random.Random(12)
    for k, (x, y, z) in enumerate(HEAP5):
        g = geo.group("char", (x, y, z), (rng.uniform(-0.3, 0.3), 0, rng.uniform(0, 6.28)))
        with geo.under(g):
            geo.box((0.15, 0.07, 0.06), (0, 0, 0.03), (0, 0, 0), pl('26292E', 0.35, 0.35), 0.012, jitter=0.008, rng=rng)
            for j in range(3):   # split grain + cracked end
                geo.box((0.152, 0.005, 0.006), (0, -0.022 + j * 0.022, 0.061), (0, 0, 0), pl('0F1012', 0.9), 0.0)
            geo.box((0.006, 0.066, 0.056), (0.076, 0, 0.03), (0, 0, 0), pl('3A3E44', 0.5, 0.2), 0.0)


@family("claypot")
def claypot(ctx, it):
    kit.pot(0, 0, 0.14, 0.3, 0.0, kind='amphora', tone='terracotta')


# ================================================================================================ food / medicine
@family("bottle")
def bottle(ctx, it):
    vessel(ctx, it, kind="bottle", c=hexc(it), label='C0392B')


@family("bowl")
def bowl(ctx, it):
    kit.lathe([(0, 0), (0.08, 0), (0.17, 0.1), (0.18, 0.13), (0.165, 0.13), (0.07, 0.02), (0, 0.02)], 32,
              M.get('ceramic', tone='E8E2D4'), (0, 0, 0), name="bowl")
    band(0.1, 0.162, 0.02, 'B03A2E')
    geo.cyl(0.155, 0.01, (0, 0, 0.11), (0, 0, 0), liquid_mat('C98A3E'), segs=32)
    rng = random.Random(4)
    for k in range(10):
        y = rng.uniform(-0.1, 0.1)
        geo.tube([(-0.12, y, 0.118), (-0.03, y + 0.02, 0.124), (0.05, y - 0.02, 0.12), (0.12, y, 0.118)], 0.006,
                 pl('F1D08A', 0.4), res=4)
    geo.sphere(0.04, (0.06, -0.05, 0.12), pl('F6F0E2', 0.3), 2, scale=(1, 1, 0.5))
    geo.sphere(0.022, (0.06, -0.05, 0.135), pl('F2B233', 0.3), 2, scale=(1, 1, 0.4))
    for s in (-1, 1):
        geo.cyl(0.007, 0.42, (0.02 + s * 0.02, 0.06, 0.16), (0, math.pi / 2 - 0.25, 0.2), W('fresh'), segs=6)


@family("loaf")
def loaf(ctx, it):
    c = hexc(it)
    geo.sphere(0.16, (0, 0, 0.07), pl(c, 0.55), 3, scale=(1.5, 0.9, 0.65))
    for k in range(3):   # pale diagonal score marks lying in the crust
        geo.sphere(0.06, (-0.1 + k * 0.1, 0, 0.165 - abs(k - 1) * 0.012), pl(mixc(c, 'F3DDB0', 0.65), 0.75), 2,
                   scale=(0.28, 1.25, 0.12), rot=(0, 0, 0.55))


@family("potato")
def potato(ctx, it):
    c = hexc(it)
    for k, (x, y, z) in enumerate([(-0.07, 0, 0), (0.08, -0.02, 0), (0.0, 0.07, 0.07)]):
        geo.rock(0.09, (x, y, z), pl(c, 0.7), seed=60 + k, squash=0.7, rough=0.12, subdiv=3, stretch=(1.3, 0.9))


@family("tin")
def tin(ctx, it, c=None, cloth=None):
    c = c or hexc(it)
    geo.cyl(0.14, 0.07, (0, 0, 0.035), (0, 0, 0), met('tin'), segs=32)
    geo.cyl(0.125, 0.004, (0, 0, 0.07), (0, 0, 0), pl(c, 0.35), segs=32)
    geo.cyl(0.145, 0.03, (0.1, 0.12, 0.08), (0.9, 0, 0.6), met('tin'), segs=32)
    if cloth:
        geo.box((0.34, 0.08, 0.01), (0, 0.0, 0.02), (0, 0, 0.6), M.get('cloth', color=cloth, weave=0.6), 0.004)


@family("mortar")
def mortar(ctx, it):
    """Herbal salve: stone mortar of green paste, pestle resting in it, two fresh leaves."""
    c = hexc(it)
    kit.lathe([(0, 0), (0.1, 0), (0.15, 0.09), (0.16, 0.13), (0.145, 0.13), (0.1, 0.04), (0, 0.04)], 32,
              M.get('stone', tone='grey', moss=0.0, scale=2.0), (0, 0, 0))
    kit.lathe([(0, 0.04), (0.1, 0.04), (0.13, 0.1), (0.09, 0.11), (0, 0.115)], 24, pl(c, 0.45), (0, 0, 0))
    geo.cyl(0.025, 0.24, (0.05, 0.0, 0.17), (0, 0.75, 0.3), M.get('stone', tone='warm', moss=0.0), segs=12, r2=0.03)
    for k, (x, y, r) in enumerate([(-0.17, -0.1, 0.4), (-0.12, -0.17, -0.6)]):
        lf = geo.sphere(0.07, (x, y, 0.01), M.get('foliage', color='5E8C3A'), 2, scale=(1.0, 0.45, 0.1))
        lf.rotation_euler = (0, 0, r)


@family("pills")
def pills(ctx, it):
    c = hexc(it)
    kit.lathe([(0, 0), (0.07, 0), (0.075, 0.02), (0.075, 0.18), (0.06, 0.2), (0, 0.2)], 24,
              M.get('glass', tint='B9763A', trans=0.6), (0, 0, 0), name="jar")
    geo.cyl(0.07, 0.04, (0, 0, 0.22), (0, 0, 0), pl('F2F2EE', 0.4), segs=24)
    band(0.09, 0.076, 0.07, 'F4F1E8')
    for k, (x, y) in enumerate([(0.13, -0.04), (0.16, 0.03), (0.1, 0.06)]):
        geo.sphere(0.022, (x, y, 0.012), pl(c, 0.3), 2, scale=(1.4, 0.8, 0.6))


@family("soap")
def soap(ctx, it):
    c = hexc(it)
    geo.box((0.26, 0.17, 0.09), (0, 0, 0.045), (0, 0, 0.1), pl(c, 0.3), 0.035)
    for k in range(5):
        geo.sphere(0.02 + 0.006 * (k % 2), (0.06 + k * 0.025, 0.03 * math.sin(k * 2), 0.1 + k * 0.012),
                   M.get('glass', tint='EAF6FF', trans=0.8), 2)


# ================================================================================================ science packs & kits
@family("pack")
def pack(ctx, it, which=None):
    """Discipline packs (8.4): a distinct object each, discipline colour as a label on 25-40% of the area."""
    c = hexc(it)
    w = which or it["id"].replace("pack_", "")
    if w == "fieldcraft":
        for k in range(5):
            geo.cyl(0.018, 0.36, (0.0, -0.05 + k * 0.025, 0.03 + (k % 2) * 0.02), (0, 0, 0.05 * k),
                    W('fresh'), segs=8, axis='X')
        geo.cyl(0.02, 0.3, (0.02, 0.0, 0.08), (0, 0, -0.25), pl('1E1C1A', 0.9), segs=8, axis='X')
        for x in (-0.09, 0.09):
            g = geo.group("tie", (x, 0.0, 0.05), (0, math.pi / 2, 0))
            with geo.under(g):
                geo.torus(0.075, 0.016, (0, 0, 0), (0, 0, 0), paint(c, 0.05), 20, 6)
    elif w == "harvest":
        kit.lathe([(0, 0), (0.13, 0), (0.17, 0.12), (0.175, 0.13), (0.16, 0.13), (0.12, 0.02), (0, 0.02)], 24,
                  M.get('thatch', tone='reed'), (0, 0, 0), name="basket")
        geo.torus(0.17, 0.014, (0, 0, 0.125), (0, 0, 0), paint(c, 0.05), 32, 6)
        rng = random.Random(3)
        for (x, y, _) in scatter(rng, 9, 0.11):
            geo.sphere(0.032, (x, y, 0.13), pl(rng.choice(['B2264B', '5B2A86', '7CB342']), 0.3), 2)
        geo.box((0.07, 0.004, 0.05), (0.0, -0.165, 0.07), (0.2, 0, 0), paint(c), 0.002)
    elif w == "reagent":
        kit.pot(0, 0, 0.12, 0.24, 0.0, kind='jar', tone='terracotta')
        geo.cyl(0.07, 0.03, (0, 0, 0.245), (0, 0, 0), paint(c, 0.0), segs=20)
        geo.cyl(0.04, 0.02, (0.0, -0.06, 0.255), (1.0, 0, 0), paint(shade(c, 0.8), 0.0), segs=12)
        rng = random.Random(5)
        for k in range(16):            # salt crust crystals round the lid seal
            a = k * 2 * math.pi / 16 + rng.uniform(-0.1, 0.1)
            geo.box((0.022, 0.022, 0.02), (0.072 * math.cos(a), 0.072 * math.sin(a), 0.235), (0.3, 0.2, a),
                    pl('F4F4F0', 0.6), 0.003)
        band(0.08, 0.121, 0.05, c)
    elif w == "remedy":
        tin(ctx, it, c='6FAE5A', cloth=c)
        g = geo.group("wrap", (0, 0, 0.04), (0, math.pi / 2, 0.3))
        with geo.under(g):
            geo.torus(0.1, 0.022, (0, 0, 0), (0, 0, 0), M.get('cloth', color=c, weave=0.6), 24, 6)
    elif w == "foundry":
        geo.box((0.32, 0.16, 0.08), (0, 0, 0.04), (0, 0, 0), M.get('terracotta', tone='C9A27A'), 0.01)
        g = geo.group("bar", (0.0, 0.0, 0.11), (0, 0, 0.3))
        with geo.under(g):
            geo.box((0.1, 0.24, 0.06), (0, 0, 0), (0, 0, 0), met('iron', 0.1), 0.01, taper=(0.78, 0.9))
        geo.cyl(0.03, 0.006, (0.12, -0.085, 0.08), (math.pi / 2, 0, 0), paint(c), segs=16)
        geo.box((0.15, 0.004, 0.035), (-0.05, -0.081, 0.04), (0, 0, 0), paint(c), 0.002)
    elif w == "mechanics":
        geo.cyl(0.1, 0.025, (0, 0.04, 0.0125), (0, 0, 0), W('dark'), segs=28)
        geo.cyl(0.065, 0.16, (0, 0.04, 0.105), (0, 0, 0), paint(c, 0.05), segs=28)
        geo.cyl(0.1, 0.025, (0, 0.04, 0.1975), (0, 0, 0), W('dark'), segs=28)
        for k in range(5):
            geo.torus(0.066, 0.006, (0, 0.04, 0.04 + k * 0.03), (0, 0, 0), M.get('rope'), 28, 4)
        kit.gear((-0.06, -0.12, 0.12), 0.115, 12, 0.035, W('fresh'), rot=(1.25, 0, 0.25), spokes=4)
        kit.gear((0.13, -0.08, 0.085), 0.08, 9, 0.035, W('mid'), rot=(1.35, 0, -0.35), spokes=3)
    elif w == "current":
        g = geo.group("mag", (0, 0, 0.0), (0, 0, 0))
        with geo.under(g):
            geo.box((0.06, 0.06, 0.2), (-0.08, 0, 0.1), (0, 0, 0), paint('C0392B', 0.1), 0.008)
            geo.box((0.06, 0.06, 0.2), (0.08, 0, 0.1), (0, 0, 0), paint('C0392B', 0.1), 0.008)
            geo.box((0.22, 0.06, 0.06), (0, 0, 0.03), (0, 0, 0), paint('C0392B', 0.1), 0.008)
            geo.box((0.062, 0.062, 0.04), (-0.08, 0, 0.18), (0, 0, 0), met('steel'), 0.006)
            geo.box((0.062, 0.062, 0.04), (0.08, 0, 0.18), (0, 0, 0), met('steel'), 0.006)
        for k in range(8):
            geo.torus(0.06, 0.011, (0.0, 0.0, 0.06 + k * 0.022), (0, 0, 0), met('copper'), 24, 5)
        geo.cyl(0.035, 0.22, (0, 0, 0.13), (0, 0, 0), paint(c, 0.0), segs=16)
    elif w == "haulage":
        geo.box((0.4, 0.14, 0.03), (0, 0, 0.03), (0, 0, 0), M.get('rubber'), 0.008)
        for x in (-0.2, 0.2):
            geo.cyl(0.045, 0.15, (x, 0, 0.03), (0, 0, 0), W('mid'), segs=16, axis='Y')
        for k in range(6):
            geo.box((0.012, 0.14, 0.008), (-0.15 + k * 0.06, 0, 0.048), (0, 0, 0), paint(c, 0.1), 0.0)
        geo.box((0.4, 0.02, 0.05), (0, -0.08, 0.03), (0, 0, 0), paint(c, 0.15), 0.006)
        kit.gear((0.05, 0.12, 0.12), 0.09, 10, 0.03, met('iron', 0.1), rot=(1.3, 0, 0))
    elif w == "industry":
        geo.box((0.32, 0.16, 0.07), (0, 0, 0.035), (0, 0, 0), M.get('terracotta', tone='A8432F'), 0.008)
        geo.box((0.3, 0.12, 0.06), (0, 0, 0.1), (0, 0, 0), pl('8D949C', 0.45, 0.85), 0.008, taper=(0.85, 0.9))
        geo.box((0.28, 0.15, 0.02), (0, 0, 0.14), (0, 0, 0), M.get('glass', tint='BFE6EF', trans=0.55), 0.004)
        for x in (-0.09, 0.09):
            geo.box((0.035, 0.172, 0.165), (x, 0, 0.075), (0, 0, 0), paint(c, 0.0), 0.004)
        geo.box((0.06, 0.06, 0.03), (0.09, 0, 0.16), (0, 0, 0.785), paint(c, 0.0), 0.006)
    elif w == "theory":
        vessel(ctx, it, kind="flask", c='F5D78E', label=c)
        g = geo.group("lens", (0.15, -0.02, 0.11), (0.0, -0.45, 0.4))
        with geo.under(g):
            geo.sphere(0.09, (0, 0, 0), M.get('glass', tint='E8F4F8', trans=0.9), 3, scale=(1, 1, 0.22))
            geo.torus(0.09, 0.012, (0, 0, 0), (0, 0, 0), met('brass'), 32, 6)
    elif w == "signal":
        geo.box((0.22, 0.22, 0.06), (0, 0, 0.03), (0, 0, 0), paint(c, 0.15), 0.01)
        kit.lathe([(0, 0.06), (0.06, 0.06), (0.07, 0.2), (0.06, 0.28), (0.03, 0.31), (0, 0.32)], 24,
                  M.get('glass', tint='E8F2F4', trans=0.85), (0, 0, 0), name="valve")
        geo.cyl(0.035, 0.1, (0, 0, 0.14), (0, 0, 0), met('steel'), segs=12)
        geo.cyl(0.01, 0.06, (0, 0, 0.22), (0, 0, 0), M.get('emit', color='FF9A3C', strength=6.0), segs=8)
        for s in (-1, 1):
            geo.tube([(s * 0.1, -0.08, 0.06), (s * 0.18, -0.14, 0.03), (s * 0.22, -0.2, 0.01)], 0.008, met('copper'), res=4)
    elif w == "logic":
        geo.cyl(0.17, 0.04, (0, 0, 0.02), (0, 0, 0), W('dark'), segs=32)
        geo.box((0.24, 0.18, 0.014), (0, 0, 0.05), (0, 0, 0.2), paint(c, 0.0), 0.003)
        for (x, y) in [(-0.05, -0.02), (0.05, 0.03)]:
            geo.box((0.065, 0.065, 0.02), (x, y, 0.065), (0, 0, 0.2), pl('1E2124', 0.4), 0.003)
        kit.lathe([(0.155, 0.04), (0.155, 0.1), (0.12, 0.19), (0.05, 0.23), (0, 0.235)], 32,
                  M.get('glass', tint='F4FAFA', trans=0.97), (0, 0, 0), name="dome")
        for (x, y) in [(-0.06, 0.05), (0.07, -0.04)]:
            geo.box((0.05, 0.006, 0.004), (x, y, 0.058), (0, 0, 0.2), pl('E8C25A', 0.3, 0.9), 0.0)
        geo.sphere(0.015, (0, 0, 0.29), met('brass'), 2)
    elif w == "flight":
        foil = [(-0.11, 0.0), (-0.07, 0.035), (0.0, 0.045), (0.08, 0.03), (0.14, 0.004), (0.14, -0.004), (0.0, 0.0),
                (-0.11, -0.006)]
        g = geo.group("wing", (0, 0.02, 0.06), (math.pi / 2, 0, 0.0))
        with geo.under(g):
            geo.prism(foil, 0.34, (0, 0, -0.17), (0, 0, 0), M.get('cloth', color=c, weave=1.0, dirt=0.03), 0.004)
            for zz in (-0.12, 0.0, 0.12):
                geo.prism(foil, 0.008, (0, 0.002, zz), (0, 0, 0), W('fresh'), 0.002)
        geo.torus(0.06, 0.02, (0.1, -0.16, 0.022), (0, 0, 0), met('steel'), 32, 8)
        geo.torus(0.032, 0.012, (0.1, -0.16, 0.022), (0, 0, 0), met('steel'), 24, 6)
        for k in range(8):
            a = k * math.pi / 4
            geo.sphere(0.011, (0.1 + 0.046 * math.cos(a), -0.16 + 0.046 * math.sin(a), 0.03), met('steel'), 1)


CASE = {  # tier kits (8.4): containers escalating in material by era
    "primitive_notes": None, "chemistry_set": None, "electric_kit": None, "steam_kit": None,
    "precision_kit": None, "computing_kit": None, "aerospace_kit": None}


@family("kit")
def kitfam(ctx, it):
    c = hexc(it)
    i = it["id"]
    if i == "primitive_notes":
        for k in range(3):
            geo.cyl(0.05, 0.34, (0.0, -0.08 + k * 0.08, 0.05 + (k == 1) * 0.07), (0, 0, 0.1 * k - 0.1),
                    M.get('cloth', color='D8C49A', weave=0.2), segs=20, axis='X', cap_mat=pl('BFA77A', 0.9))
        for x in (-0.08, 0.08):
            g = geo.group("cord", (x, 0, 0.09), (0, math.pi / 2, 0))
            with geo.under(g):
                geo.torus(0.12, 0.012, (0, 0, 0), (0, 0, 0), paint(c, 0.1), 24, 5).scale = (0.8, 1.15, 1)
    elif i == "chemistry_set":
        geo.box((0.36, 0.22, 0.1), (0, 0, 0.05), (0, 0, 0), W('mid'), 0.01)
        geo.box((0.36, 0.02, 0.2), (0, 0.11, 0.18), (0.25, 0, 0), W('dark'), 0.008)
        for k, col in enumerate(['5CB85C', 'E8D43A', '4AA3DF']):
            g = geo.group("tube", (-0.11 + k * 0.11, -0.02, 0.1))
            with geo.under(g):
                geo.cyl(0.03, 0.14, (0, 0, 0.07), (0, 0, 0), M.get('glass', tint='E8F2F4', trans=0.85), segs=16)
                geo.cyl(0.026, 0.08, (0, 0, 0.045), (0, 0, 0), liquid_mat(col), segs=16)
                cork(0, 0, 0.14, 0.026)
        geo.box((0.36, 0.005, 0.04), (0, -0.111, 0.05), (0, 0, 0), paint(c), 0.002)
    elif i == "electric_kit":
        geo.box((0.34, 0.22, 0.12), (0, 0, 0.06), (0, 0, 0), met('tin', 0.1), 0.012)
        geo.box((0.34, 0.005, 0.05), (0, -0.111, 0.06), (0, 0, 0), paint(c), 0.002)
        for k in range(6):
            geo.torus(0.05, 0.01, (0.06, 0.0, 0.13 + k * 0.018), (0, 0, 0), met('copper'), 24, 5)
        geo.cyl(0.04, 0.12, (-0.08, 0.02, 0.18), (0, 0, 0), paint('2B2B2B'), segs=16)
        geo.cyl(0.015, 0.02, (-0.08, 0.02, 0.25), (0, 0, 0), met('brass'), segs=8)
    elif i == "steam_kit":
        geo.box((0.36, 0.24, 0.16), (0, 0, 0.08), (0, 0, 0), M.get('leather', tone='3A2A1E'), 0.014)
        for x in (-0.17, 0.17):
            for y in (-0.11, 0.11):
                geo.box((0.04, 0.04, 0.17), (x, y, 0.085), (0, 0, 0), met('brass'), 0.006)
        geo.cyl(0.06, 0.03, (0.0, -0.122, 0.09), (math.pi / 2, 0, 0), met('brass'), segs=24)
        geo.cyl(0.05, 0.004, (0.0, -0.138, 0.09), (math.pi / 2, 0, 0), pl('F2EBDD', 0.4), segs=24)
        geo.box((0.004, 0.003, 0.04), (0.01, -0.141, 0.1), (0, 0.6, 0), pl('1E1C1A', 0.5), 0.0)
        geo.box((0.36, 0.005, 0.03), (0, -0.121, 0.03), (0, 0, 0), paint(c), 0.002)
        geo.tube([(-0.08, 0, 0.16), (-0.08, 0, 0.21), (0.08, 0, 0.21), (0.08, 0, 0.16)], 0.012, met('brass'), res=4)
    elif i == "precision_kit":
        geo.box((0.36, 0.24, 0.11), (0, 0, 0.055), (0, 0, 0), met('alu'), 0.02)
        geo.box((0.34, 0.22, 0.01), (0, 0, 0.112), (0, 0, 0), paint(c, 0.05), 0.004)
        for k in range(3):
            geo.torus(0.035, 0.012, (-0.1 + k * 0.1, 0.0, 0.13), (0, 0, 0), met('steel'), 24, 6)
        geo.box((0.06, 0.02, 0.02), (0, -0.125, 0.08), (0, 0, 0), met('dark'), 0.004)
    elif i == "computing_kit":
        geo.box((0.36, 0.26, 0.14), (0, 0, 0.07), (0, 0, 0), paint('2E3236', 0.1), 0.03)
        for x in (-0.17, 0.17):
            geo.box((0.03, 0.27, 0.15), (x, 0, 0.075), (0, 0, 0), M.get('rubber'), 0.012)
        geo.box((0.2, 0.004, 0.08), (0, -0.131, 0.08), (0, 0, 0), M.get('emit', color='7FE3C0', strength=2.0), 0.002)
        geo.box((0.36, 0.005, 0.02), (0, -0.131, 0.02), (0, 0, 0), paint(c), 0.002)
    elif i == "aerospace_kit":
        geo.box((0.36, 0.24, 0.13), (0, 0, 0.065), (0, 0, 0), M.get('ceramic', tone='ceramic'), 0.03)
        geo.box((0.37, 0.25, 0.04), (0, 0, 0.11), (0, 0, 0), M.get('foil', tone='goldfoil'), 0.01)
        geo.box((0.1, 0.004, 0.04), (0.1, -0.12, 0.05), (0, 0, 0), paint('E8A33D'), 0.002)
    else:
        space_kit(ctx, it)


PLANET = {  # planet kits: case shape (each kit its own), globe feature, ring
    "orbital_kit": ("cyl", "earth", "orbit"),
    "mars_kit": ("hex", "polar", None),
    "venus_kit": ("pod", "bands", None),
    "ceres_kit": ("box", "spot", None),
    "jupiter_kit": ("oct", "storm", None),
    "mercury_kit": ("tri", "craters", None),
    "saturn_kit": ("wide", "bands", "ring"),
    "uranus_kit": ("pod", "plain", "tilt"),
    "neptune_kit": ("tall", "darkspot", None),
    "pluto_kit": ("pent", "heart", None),
    "dyson_kit": ("box", "sun", "dyson"),
}
FRONT = (0.41, -0.71, 0.57)   # object-space direction that faces the icon camera (yaw -30, pitch 35)


def _norm(v):
    l = math.sqrt(sum(x * x for x in v))
    return tuple(x / l for x in v)


def planet_globe(z, r, c, feature):
    """Sample globe of the kit's planet with one readable feature (bands, polar cap, storm, spot, craters...)."""
    c2 = shade(c, 0.78)
    c3 = mixc(c, 'FFFFFF', 0.45)
    prof = [(r * math.sin(t), -r * math.cos(t)) for t in [k * math.pi / 16 for k in range(17)]]
    if feature in ("bands", "storm"):
        cols = [c, c2, c3, c2, c, c3, c2]
        mats = [pl(x, 0.55) for x in cols]
        kit.lathe(prof, 40, None, (0, 0, z), mats=mats,
                  mat_idx=lambda p: min(len(mats) - 1, max(0, int((p.z + r) / (2 * r) * len(mats)))))
    elif feature == "polar":
        mats = [pl(c, 0.6), pl('F4F4F0', 0.4)]
        kit.lathe(prof, 40, None, (0, 0, z), mats=mats, mat_idx=lambda p: 1 if p.z > r * 0.72 else 0)
    elif feature == "earth":
        mats = [pl('2E6FB0', 0.35), pl('5E8C3A', 0.7), pl('F4F4F0', 0.5)]
        kit.lathe(prof, 40, None, (0, 0, z), mats=mats,
                  mat_idx=lambda p: 2 if abs(p.z) > r * 0.8 else (1 if (math.atan2(p.y, p.x) % 2.1) < 0.8 and abs(p.z) < r * 0.5 else 0))
    elif feature == "sun":
        geo.uvsphere(r, (0, 0, z), M.get('emit', color=c, strength=1.2), 32, 16)
    else:
        geo.uvsphere(r, (0, 0, z), pl(c, 0.6), 32, 16)
    f = _norm((0.3, -0.85, 0.45))
    on = lambda d, k=1.0: (d[0] * r * k, d[1] * r * k, z + d[2] * r * k)
    if feature == "storm":
        geo.sphere(r * 0.22, on(_norm((0.35, -0.85, 0.05)), 0.93), pl('B03A2E', 0.5), 2, scale=(1.4, 1.0, 0.7))
    elif feature == "spot":
        geo.sphere(r * 0.13, on(f, 0.97), M.get('emit', color='FFFFFF', strength=0.6), 2)
        for d in ((0.6, -0.6, 0.5), (-0.1, -0.9, 0.3), (0.2, -0.6, 0.75)):
            geo.torus(r * 0.16, r * 0.035, on(_norm(d), 0.99), (math.acos(_norm(d)[2]), 0,
                                                                  math.atan2(_norm(d)[1], _norm(d)[0]) + math.pi / 2),
                      pl(c2, 0.7), 16, 4)
    elif feature == "craters":
        for d in ((0.55, -0.65, 0.5), (0.05, -0.95, 0.25), (0.3, -0.55, 0.78), (-0.25, -0.85, 0.45)):
            n = _norm(d)
            geo.torus(r * 0.18, r * 0.045, on(n, 0.99), (math.acos(n[2]), 0, math.atan2(n[1], n[0]) + math.pi / 2),
                      pl(c3, 0.7), 16, 4)
    elif feature == "darkspot":
        geo.sphere(r * 0.24, on(f, 0.92), pl(shade(c, 0.45), 0.5), 2, scale=(1.5, 1.0, 0.8))
        geo.sphere(r * 0.12, on(_norm((0.45, -0.7, 0.6)), 0.97), pl('F4F4F0', 0.5), 2, scale=(1.8, 1.0, 0.5))
    elif feature == "heart":
        for d in ((0.15, -0.9, 0.3), (0.45, -0.8, 0.35)):
            geo.sphere(r * 0.28, on(_norm(d), 0.84), pl('F4EEE2', 0.6), 2, scale=(1.0, 1.0, 0.9))
        geo.sphere(r * 0.25, on(_norm((0.3, -0.9, 0.08)), 0.84), pl('F4EEE2', 0.6), 2)


def space_kit(ctx, it):
    c = hexc(it)
    shape, feature, ring = PLANET.get(it["id"], ("box", "plain", None))
    shell = M.get('metal', kind='titanium', rust=0.0, wear=0.2)
    h = 0.13
    if shape in ("cyl", "wide", "tall"):
        rr, h = {"cyl": (0.16, 0.13), "wide": (0.2, 0.09), "tall": (0.12, 0.22)}[shape]
        geo.cyl(rr, h, (0, 0, h / 2), (0, 0, 0), shell, segs=32)
        band(h / 2, rr, 0.05, c)
    elif shape in ("hex", "oct", "tri", "pent"):
        sg = {"hex": 6, "oct": 8, "tri": 3, "pent": 5}[shape]
        rr = 0.2 if shape == "tri" else 0.17
        geo.cyl(rr, h, (0, 0, h / 2), (0, 0, 0), shell, segs=sg, bev=0.01)
        geo.cyl(rr * 1.01, 0.04, (0, 0, h / 2), (0, 0, 0), paint(c, 0.05), segs=sg, bev=0.003)
    elif shape == "pod":
        kit.lathe([(0, 0), (0.15, 0), (0.18, 0.06), (0.15, 0.13), (0, 0.13)], 32, shell, (0, 0, 0))
        geo.torus(0.18, 0.012, (0, 0, 0.06), (0, 0, 0), paint(c, 0.0), 40, 5)
    else:
        geo.box((0.34, 0.26, 0.12), (0, 0, 0.06), (0, 0, 0), shell, 0.02)
        geo.box((0.345, 0.265, 0.035), (0, 0, 0.06), (0, 0, 0), paint(c, 0.05), 0.006)
        h = 0.12
    r = 0.105
    z = h + 0.02 + r
    geo.cyl(0.07, 0.03, (0, 0, h + 0.015), (0, 0, 0), met('dark'), segs=24)
    planet_globe(z, r, 'A07E62' if feature == "heart" else c, feature)
    if ring == "ring":
        g = geo.group("ring", (0, 0, z), (0.4, 0.15, 0))
        with geo.under(g):
            geo.annulus((0, 0), r * 1.3, r * 1.85, 0, 2 * math.pi, 0.0, 48, pl(mixc(c, 'FFFFFF', 0.3), 0.5))
    elif ring == "tilt":
        geo.torus(r * 1.45, 0.006, (0, 0, z), (0.25, 1.3, 0), pl('E8F8FA', 0.4), 40, 4)
    elif ring == "orbit":
        geo.torus(r * 1.55, 0.006, (0, 0, z), (0.5, 0.3, 0), met('steel'), 48, 4)
        geo.box((0.06, 0.02, 0.02), (r * 1.5, 0, z + 0.05), (0, 0, 0), M.get('solar'), 0.002)
    elif ring == "dyson":
        for k in range(10):
            a = k * 2 * math.pi / 10
            geo.box((0.05, 0.004, 0.04), (r * 1.55 * math.cos(a), r * 1.55 * math.sin(a), z + 0.02 * math.sin(3 * a)),
                    (0, 0, a + math.pi / 2), M.get('foil', tone='goldfoil'), 0.002)


# ================================================================================================ assignments
def A(fam, ids, **p):
    for i in ids.split():
        ASSIGN[i] = (fam, p)


# raw
A("logs", "wood")
A("heap", "stone", piece="rock", n=5)
A("fiber", "fiber")
A("lump", "clay", gloss=0.25, form="wedge")
A("pile", "sand", tex="soil")
A("shells", "shells")
A("berries", "berries")
A("grapes", "grapes")
A("dust", "bat_guano", form="basket")
A("heap", "sulfur", piece="druse")
A("fluid", "water", kind="jug_clay")
A("meat", "raw_meat")
A("hide", "hide")
A("hide", "fur", fur=True)
A("fish", "fish")
A("sheaf", "grain")
A("heap", "malachite", piece="banded", n=4, size=0.095)
A("ironsand", "iron_sand")
A("heap", "salt", piece="cube", n=5, size=0.075, c="F4F4F4")
A("heap", "wolframite", piece="blades", c="34302E")
A("cotton", "cotton")
A("fluid", "crude_oil", kind="barrel")
A("heap", "platinum", piece="nugget", n=4)
A("corn", "corn")
A("latex", "latex")
A("heap", "bauxite", piece="rock", n=3, size=0.1, squash=0.95, rough=0.12)
A("heap", "quartz", piece="crystal", n=4)
A("heap", "titanium_ore", piece="ore", host="3E4248", fleck="B8C0CC", n=3, size=0.105, squash=0.55)
A("dust", "lunar_regolith", form="jar")
A("dust", "mars_regolith", form="tray")
A("dust", "mercury_regolith", form="core")
A("dust", "tholin_sand", form="hourglass")
A("dust", "geyser_dust", form="sieve")
A("lump", "carbon_clay", gloss=0.45, form="coils")
A("dust", "red_tholin", form="crust")
A("heap", "mars_ice", piece="core_ice", fleck="B5562F")
A("heap", "ceres_ice", piece="slab", n=3, size=0.09)
A("heap", "europa_ice", piece="shard", n=4, size=0.07)
A("heap", "polar_ice", piece="ice", n=5, size=0.075)
A("heap", "titan_ice", piece="rock", n=4, size=0.095, squash=0.45, rough=0.2, fleck="E8C890")
A("heap", "miranda_ice", piece="grooved")
A("heap", "triton_ice", piece="cone")
A("heap", "pluto_ice", piece="strata")
A("heap", "nitrogen_ice", piece="tent")
A("heap", "methane_frost", piece="snow", n=4, size=0.07)
A("heap", "oxidant_frost", piece="snow", n=5, size=0.06, dish="9FB4C0")
A("gasform", "mars_air", kind="globe")
A("gasform", "venus_air", kind="bladder")
A("gasform", "titan_air", kind="lying")
A("gasform", "uranus_gas", kind="pod")
A("fluid", "acid_mist", kind="ptfe")
A("vessel", "titan_methane", kind="dewar")
A("heap", "hematite", piece="beads", size=0.03)
A("heap", "thorium_ore", piece="ore", host="3A4030", fleck="A8E07A", n=4)
A("heap", "venus_basalt", piece="columns", n=5, size=0.07)
A("heap", "miranda_rock", piece="boulder", size=0.09, squash=0.75, rough=0.4)
A("dust", "carbonate_salt", form="crust")
A("heap", "europa_salt", piece="hopper")
A("heap", "nickel_iron", piece="fragment", size=0.1)
A("heap", "vent_sulfide", piece="chimney", host="2E2A28", fleck="C8B060")
A("heap", "mercury_sulfide", piece="geode")
A("heap", "mercury_graphite", piece="chunk", n=4, size=0.075, dish="5A5A60")
# materials
A("rope", "rope")
A("charcoal", "charcoal")
A("claypot", "clay_pot")
A("bricks", "brick")
A("pavers", "regolith_brick")
A("hide", "leather", folded=True)
A("bolt", "cloth")
A("bagged", "quicklime", form="tub")
A("ingot", "copper_ingot iron_ingot", style="pig")
A("ingot", "steel", style="billet")
A("ingot", "titanium", style="billet", tint="7A6AB8")
A("ingot", "tungsten", style="rod")
A("ingot", "aluminium", style="extrusion")
A("ingot", "rocket_alloy", style="tube", tint="C9A03A")
A("ingot", "nickel_steel", style="pig", tint="5E646C")
A("coil", "magnesium", R=0.13, r=0.016, turns=4)
A("panes", "glass")
A("plate", "steel_plate")
A("block", "tallow", c="F3E6C4", wrapped=True, gloss=0.6)
A("sack", "flour", c="EFE6D2", mark="D9B45A", spill="F6EFE0")
A("bagged", "concrete_mix", form="paper", mark="5A5A58")
A("rings", "rubber")
A("boule", "silicon")
A("dust", "washed_regolith", form="bucket")
A("sack", "fertilizer", c="7A8F5A", mark="6B4A2A", spill="6B4A2A", open_top=True)
A("rods", "carbon")
A("film", "ptfe_film")
A("folded", "envelope_film", c="FFF3E0", tie_c="E8A33D", n=2)
A("fan", "mirror_foil")
A("coil", "carbon_fiber", spool=True, R=0.11, r=0.014, turns=6, c="2A2A2E")
A("pellets", "polymer")
A("resin", "tholin_resin")
# intermediates
A("fluid", "wine", kind="amphora")
A("fluid", "alcohol", kind="gourd")
A("fluid", "nitric_acid", kind="sealed_pot")
A("heap", "saltpeter", piece="crystal", n=4, c="EEEEEE", dish="wood")
A("bagged", "gunpowder", form="keg", mark="C0392B")
A("fluid", "sulfuric_acid", kind="reagent")
A("fluid", "sodium_hydroxide", kind="pellet_jar")
A("fluid", "hydrochloric_acid", kind="erlenmeyer")
A("fluid", "glycerin", kind="round")
A("fluid", "nitroglycerin", kind="vial_crate")
A("fluid", "kerosene", kind="oilcan")
A("fluid", "heavy_oil", kind="bucket")
A("fluid", "gasoline", kind="jerry")
A("fluid", "ethanol", kind="demijohn")
A("bagged", "alumina", form="crucible")
A("vessel", "liquid_oxygen", kind="dewar")
A("vessel", "rocket_fuel", kind="canister")
A("fluid", "methalox", kind="twin")
A("fluid", "heavy_water", kind="carboy")
A("gas", "hydrogen")
A("gasform", "methane", kind="squat")
A("gasform", "argon", kind="bulb")
A("gasform", "nitrogen", kind="twin_cyl")
A("fluid", "hydrogen_fluoride", kind="ptfe", label="5A9A6A")
A("gasform", "deuterium", kind="sphere")
A("gasform", "ammonia", kind="drum")
A("gasform", "helium3", kind="cryo")
A("bagged", "perchlorate", form="drum")
A("heap", "rare_earths", piece="spray")
# food / medicine
A("meat", "cooked_meat", cooked=True)
A("fish", "roasted_fish", roasted=True)
A("bottle", "cola")
A("bowl", "ramen")
A("loaf", "bread")
A("potato", "potato")
A("mortar", "herbal_salve")
A("pills", "sulfa_drug")
A("soap", "soap")
# science
for _i in ("fieldcraft harvest reagent remedy foundry mechanics current haulage industry theory signal logic "
           "flight").split():
    ASSIGN["pack_" + _i] = ("pack", {})
for _i in ("primitive_notes chemistry_set electric_kit steam_kit precision_kit computing_kit aerospace_kit "
           "orbital_kit mars_kit venus_kit ceres_kit jupiter_kit mercury_kit saturn_kit uranus_kit neptune_kit "
           "pluto_kit dyson_kit").split():
    ASSIGN[_i] = ("kit", {})

CAT_DEFAULT.update({"raw": ("heap", {"piece": "rock"}), "material": ("ingot", {}), "intermediate": ("vessel", {}),
                    "food": ("lump", {}), "medicine": ("tin", {}), "science": ("kit", {})})

try:
    from . import icons_parts  # noqa: F401  (components, weapons, tools, story, vehicles)
except ImportError as _e:
    if "icons_parts" not in str(_e):
        raise


# ================================================================================================ registration
def resolve(it):
    if it["id"] in ASSIGN:
        return ASSIGN[it["id"]]
    for pred, fam, p in RULES:
        if pred(it):
            return fam, p
    return CAT_DEFAULT.get(it.get("cat"), ("heap", {"piece": "chunk"}))


def make(fam, p, it):
    fn = FAM[fam]

    def build(ctx):
        fn(ctx, it, **p)
        return {}
    build.__name__ = f"icon_{fam}"
    return build


def make_building_icon(src):
    def build(ctx):
        ctx.id = src.id                      # builders key their tables on the building id
        res = src.fn(ctx) or {}
        if res.get("anim") and src.frames > 1:
            res["anim"](0, src.frames)       # working frame (8.5)
        arm = (src.meta or {}).get("arm")
        if arm and arm in registry.REG:
            inserter_arm_pose(ctx, src, registry.REG[arm])
        return {"fit": {"safe": 58, "long_safe": 60}}
    return build


def inserter_arm_pose(ctx, base, arm, a1=140.0, a2=-105.0):
    """Inserter icons: the base plus its arm parts (upper, fore, closed hand) posed mid-swing, each part built by
    the arm builder in a group at its pivot (parts lie along +Y from their pivot)."""
    from . import b_logistics as BL
    style, reach, ph = BL.INSERTERS[base.id]
    lens = {"upper": reach * 0.5, "fore": reach * 0.46}
    root = geo.ROOT
    x = y = 0.0
    ang = 0.0
    for part, da in (("upper", a1), ("fore", a2), ("hand_closed", 0.0)):
        ang += math.radians(da)
        g = geo.group("arm_" + part, (x, y, 0.0), (0, 0, ang), parent=root)
        geo.set_root(g)
        ctx.id, ctx.variant = arm.id, part
        try:
            arm.fn(ctx)
        finally:
            geo.set_root(root)
        L = lens.get(part, 0.0)
        x, y = x - L * math.sin(ang), y + L * math.cos(ang)
    ctx.id, ctx.variant = base.id, base.variants[0]


ITEMS = load_items()


def _register_items():
    for i, it in ITEMS.items():
        if it.get("cat") in ("building", "block"):
            continue
        fam, p = resolve(it)
        if fam not in FAM:
            continue
        src = os.path.abspath(inspect.getsourcefile(FAM[fam]))
        deps = [DEPS[0]] + ([src] if src != os.path.abspath(DEPS[0]) else [])   # icons.py + the family's own file
        registry.REG["item_" + i] = registry.Entry(
            "item_" + i, make(fam, p, it), group="items", rig="icon", out_id=i, size=(1, 1), h=1.0, shadow=False,
            samples=ICON_SAMPLES, kind="icon", deps=deps, variants=["icon"], pad=0,
            meta={"icon": {"family": fam, "params": p, "item": i, "color": it.get("color"), "arc": it.get("arc")}})


def _register_building_icons():
    for i, it in ITEMS.items():
        if it.get("cat") not in ("building", "block"):
            continue
        src = registry.REG.get(i)
        if src is None or src.rig == "icon":
            continue
        var = "E" if "E" in src.variants and "belt" in i else src.variants[0]
        registry.REG["item_" + i] = registry.Entry(
            "item_" + i, make_building_icon(src), group="items", rig="icon", out_id=i, size=src.size, h=src.h,
            shadow=False, samples=ICON_SAMPLES, kind="icon", spec_id=i, src=src.fn, deps=DEPS[:1], variants=[var],
            pad=0, meta={"icon": {"family": "building", "item": i, "variant": var}})


_register_items()
registry.FINALIZERS.append(_register_building_icons)
