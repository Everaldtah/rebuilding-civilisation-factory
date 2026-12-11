"""Space expansion buildings, era IV space alloys (ART_DIRECTION 6.7): ceramic panels with flush 1 px seams,
anodised titanium, gold foil, carbon composite, solar cells; emissive status strips in category colours; no rivets;
clean (at most 5% wear).  Lowest arc first: solar_array, colony_platform (9); bot_crate, request_crate, launch_pad,
planet_lab, roboport, planetary_drill, stellar_map_console (10)."""
import math

from mathutils import Vector

from . import geo, kit
from . import mat as M
from .registry import building
from .b_arc4 import (F, LAMP, dark_steel, glow, hazard, set_emit, lights_power, skirt, stain, lamp, railing,
                     circle_pts, lattice, tank)
from .b_arc5 import sphere_tank, drone, frost


def cer(seams=0.25):
    return M.get('ceramic', tone='ceramic', seams=seams)


def cer_shade(seams=0.25):
    return M.get('ceramic', tone='D2CEC5', seams=seams)


def ti():
    return M.get('metal', kind='titanium', rust=0.0, wear=0.15, rough=0.35)


def ti_dark():
    return M.get('metal', kind='titanium', rust=0.0, wear=0.1, rough=0.4, paint='titanium_shade')


def comp():
    return M.get('plain', color='composite', rough=0.45)


def foil():
    return M.get('foil')


def cat_strip(ctx, strength=4.0, kind=None):
    c = kit.cat_color(kind or ctx.spec.get("kind", "machine"))
    return glow(c, strength, 'strip_' + c)


def strip(x, y, z, w, m, facing='S', h=0.035):
    """Flush emissive status strip on a face."""
    if facing == 'U':
        return geo.box((w, h, 0.01), (x, y, z + 0.005), (0, 0, 0), m, 0.0, name="strip")
    if facing in ('E', 'W'):
        return geo.box((0.012, w, h), (x + (0.006 if facing == 'E' else -0.006), y, z), (0, 0, 0), m, 0.0,
                       name="strip")
    return geo.box((w, 0.012, h), (x, y - 0.006, z), (0, 0, 0), m, 0.0, name="strip")


def deck(ctx, h=0.08, inset=0.04, seams=0.5):
    """Era IV foundation: composite slab with a ceramic top and titanium edge. Returns the top z."""
    w, d = ctx.w - 2 * inset, ctx.d - 2 * inset
    geo.box((w, d, h * 0.6), (0, 0, h * 0.3), (0, 0, 0), comp(), 0.01, name="deckbase")
    geo.box((w - 0.04, d - 0.04, h * 0.4), (0, 0, h * 0.8), (0, 0, 0), cer_shade(seams), 0.006, name="decktop")
    return h


# =============================================================================================== solar array (9)
@building("solar_array", frames=1, idle=True, h=0.5)
def solar_array(ctx):
    rng = ctx.rng
    skirt(ctx, color='6E685E')
    panel = M.get('solar', cell=0.08)
    st = cat_strip(ctx)
    for (cx, cy) in ((-0.72, -0.58), (0.72, -0.58), (-0.72, 0.7), (0.72, 0.7)):
        geo.cyl(0.11, 0.05, (cx, cy, 0.025), (0, 0, 0), comp(), segs=16)
        geo.cyl(0.035, 0.36, (cx, cy, 0.2), (0, 0, 0), ti(), segs=12)
        geo.box((0.12, 0.1, 0.08), (cx, cy, 0.4), (0, 0, 0), cer(0.0), 0.01, name="tracker")
        g = geo.group("table", (cx, cy, 0.46), (0.5, 0, 0))
        with geo.under(g):
            geo.box((1.34, 0.64, 0.025), (0, 0, -0.015), (0, 0, 0), ti(), 0.004, name="frame")
            geo.box((1.3, 0.6, 0.012), (0, 0, 0.002), (0, 0, 0), panel, 0.0, name="panel")
            for x in (-0.33, 0.0, 0.33):
                geo.box((0.012, 0.6, 0.004), (x, 0, 0.01), (0, 0, 0), ti(), 0.0)
            geo.box((1.2, 0.04, 0.03), (0, 0, -0.04), (0, 0, 0), ti(), 0.004)
    # combiner cabinet with the era IV mark (front left) + buried conduits
    geo.box((0.4, 0.22, 0.34), (-1.1, -1.28, 0.17), (0, 0, 0), cer(0.0), 0.02, name="cabinet")
    geo.box((0.44, 0.26, 0.03), (-1.1, -1.28, 0.35), (0, 0, 0), ti(), 0.006)
    kit.mark(ctx, -1.14, -1.39, 0.24, size=0.24)
    l_ok = lamp(-0.96, -1.39, 0.12, 'power', 'S', 0.022)
    for (cx, cy) in ((-0.72, -0.58), (0.72, -0.58), (-0.72, 0.7), (0.72, 0.7)):
        geo.pipe([(cx, cy - 0.1, 0.02), (cx, -1.0, 0.02), (-1.1, -1.0, 0.02), (-1.1, -1.17, 0.02)], 0.018, comp(),
                 flanges=False)

    def anim(i, n):
        set_emit([st, l_ok], 1.0)

    def idle():
        set_emit([st, l_ok], 0.1)

    return dict(anim=anim, idle=idle)


# =============================================================================================== colony platform (9)
@building("colony_platform", "colony_platform_xl", pad=8)
def colony_platform(ctx):
    """Raised deck on screw-jack legs: perimeter girder, base sheet, ceramic panels 2 x 2 cells laid between flush
    titanium girder caps (heavier on the centre lines of the XL, which is four decks on one frame), coping round
    the edge with category-colour markers, corner nodes with lenses, tie-down rings, flush hatches. The middle
    stays clear for whatever is built on it."""
    w, d = ctx.w, ctx.d
    top, T = 0.2, 0.075
    xl = w > 5
    st = cat_strip(ctx, 3.0, 'special')
    # screw-jack legs every 2 cells round the perimeter, X braces along the south face
    def span(L):
        n = int(round(L / 2))
        return [-L / 2 + 0.3 + k * (L - 0.6) / n for k in range(n + 1)]
    legs = set()
    for x in span(w):
        for y in (-d / 2 + 0.3, d / 2 - 0.3):
            legs.add((round(x, 3), y))
    for y in span(d):
        for x in (-w / 2 + 0.3, w / 2 - 0.3):
            legs.add((x, round(y, 3)))
    for (x, y) in sorted(legs):
        geo.cyl(0.1, 0.025, (x, y, 0.0125), (0, 0, 0), comp(), segs=14, name="footpad")
        geo.cyl(0.035, top - T - 0.02, (x, y, 0.025 + (top - T - 0.02) / 2), (0, 0, 0), ti(), segs=10, name="jack")
        geo.cyl(0.055, 0.03, (x, y, 0.07), (0, 0, 0), ti_dark(), segs=10, name="jacknut")
    xs = span(w)
    for (x0, x1) in zip(xs, xs[1:]):
        for (za, zb) in ((0.03, top - T), (top - T, 0.03)):
            kit.beam((x0, -d / 2 + 0.3, za), (x1, -d / 2 + 0.3, zb), 0.018, 0.018, ti_dark(), 0.0, name="brace")
    # structure: perimeter girder (the visible fascia), base sheet under the panel joints
    for (a, b) in (((-w / 2, -d / 2), (w / 2, -d / 2)), ((w / 2, -d / 2), (w / 2, d / 2)),
                   ((w / 2, d / 2), (-w / 2, d / 2)), ((-w / 2, d / 2), (-w / 2, -d / 2))):
        kit.beam((a[0], a[1], top - T / 2), (b[0], b[1], top - T / 2), 0.07, T, ti_dark(), 0.006, name="girder")
    geo.box((w - 0.1, d - 0.1, 0.03), (0, 0, top - T + 0.015), (0, 0, 0), comp(), 0.0, name="basesheet")
    # ceramic deck panels, 2 x 2 cells (one tone; the joints carry the structure)
    nx, ny = int(round(w / 2)), int(round(d / 2))
    for i in range(nx):
        for j in range(ny):
            cx, cy = -w / 2 + 1 + 2 * i, -d / 2 + 1 + 2 * j
            geo.box((1.97, 1.97, T - 0.03), (cx, cy, top - (T - 0.03) / 2), (0, 0, 0), cer(0.5), 0.004,
                    name="panel")
    # flush girder caps over the panel joints (centre lines heavier on the XL)
    for i in range(1, nx):
        x = -w / 2 + 2 * i
        heavy = xl and abs(x) < 1e-6
        geo.box((0.12 if heavy else 0.07, d - 0.2, 0.012), (x, 0, top + 0.006), (0, 0, 0), ti(), 0.002, name="cap")
    for j in range(1, ny):
        y = -d / 2 + 2 * j
        heavy = xl and abs(y) < 1e-6
        geo.box((w - 0.2, 0.12 if heavy else 0.07, 0.012), (0, y, top + 0.006), (0, 0, 0), ti(), 0.002, name="cap")
    # coping round the edge with a marker dash per cell (category colour)
    E = 0.11
    for (cx, cy, sw, sd) in ((0, -d / 2 + E / 2, w, E), (0, d / 2 - E / 2, w, E), (-w / 2 + E / 2, 0, E, d),
                             (w / 2 - E / 2, 0, E, d)):
        geo.box((sw, sd, 0.016), (cx, cy, top + 0.008), (0, 0, 0), ti(), 0.003, name="coping")
    for k in range(int(w)):
        x = -w / 2 + 0.5 + k
        for y in (-d / 2 + E / 2, d / 2 - E / 2):
            geo.box((0.2, 0.028, 0.008), (x, y, top + 0.018), (0, 0, 0), st, 0.0, name="marker")
    for k in range(int(d)):
        y = -d / 2 + 0.5 + k
        for x in (-w / 2 + E / 2, w / 2 - E / 2):
            geo.box((0.028, 0.2, 0.008), (x, y, top + 0.018), (0, 0, 0), st, 0.0, name="marker")
    # corner nodes (and mid-edge nodes on the XL, where the four decks meet) with a lens
    nodes = [(sx * (w / 2 - 0.13), sy * (d / 2 - 0.13)) for sx in (-1, 1) for sy in (-1, 1)]
    if xl:
        nodes += [(0, -d / 2 + 0.13), (0, d / 2 - 0.13), (-w / 2 + 0.13, 0), (w / 2 - 0.13, 0)]
    lens = glow(kit.cat_color('special'), 3.0, 'nodelens')
    for (x, y) in nodes:
        geo.box((0.26, 0.26, 0.03), (x, y, top + 0.015), (0, 0, 0), ti_dark(), 0.006, name="node")
        geo.cyl(0.045, 0.02, (x, y, top + 0.035), (0, 0, 0), lens, segs=16, name="lens")
    # tie-down rings: flush hoops just inside the coping, every 2 cells
    for k in range(int(w / 2)):
        x = -w / 2 + 1 + 2 * k
        for y in (-d / 2 + 0.24, d / 2 - 0.24):
            geo.torus(0.04, 0.009, (x, y, top + 0.006), (0, 0, 0), ti(), 16, 4, name="tiedown")
    for k in range(int(d / 2)):
        y = -d / 2 + 1 + 2 * k
        for x in (-w / 2 + 0.24, w / 2 - 0.24):
            geo.torus(0.04, 0.009, (x, y, top + 0.006), (0, 0, 0), ti(), 16, 4, name="tiedown")
    # flush service hatches near the outer corners of each 4 x 4 deck
    hatches = [(-w / 2 + 0.7, d / 2 - 0.6), (w / 2 - 0.7, -d / 2 + 0.6)]
    if xl:
        hatches += [(w / 2 - 0.7, d / 2 - 0.6), (-w / 2 + 0.7, -d / 2 + 0.6)]
    for (x, y) in hatches:
        geo.box((0.46, 0.32, 0.01), (x, y, top + 0.005), (0, 0, 0), ti_dark(), 0.003, name="hatch")
        geo.box((0.16, 0.03, 0.006), (x, y - 0.1, top + 0.012), (0, 0, 0), dark_steel(), 0.0, name="handle")
    kit.mark(ctx, -w / 2 + 0.55, -d / 2 - 0.036, top - T / 2, size=0.2)
    return {}


# =============================================================================================== crates (10)
def _space_crate(ctx, ring_color, top='hatch'):
    body = cer(0.25)
    geo.box((0.82, 0.82, 0.58), (0, 0, 0.31), (0, 0, 0), body, 0.03, name="crate")
    geo.box((0.88, 0.88, 0.05), (0, 0, 0.03), (0, 0, 0), ti_dark(), 0.01, name="plinth")
    for sx in (-1, 1):
        for sy in (-1, 1):
            geo.box((0.06, 0.06, 0.6), (sx * 0.41, sy * 0.41, 0.32), (0, 0, 0), ti(), 0.01, name="corner")
    geo.box((0.86, 0.86, 0.04), (0, 0, 0.62), (0, 0, 0), ti(), 0.01)
    ring = glow(ring_color, 4.0, 'crate_' + ring_color)
    if top == 'hatch':
        geo.box((0.56, 0.56, 0.03), (0, 0, 0.655), (0, 0, 0), comp(), 0.006, name="hatch")
        geo.box((0.5, 0.012, 0.012), (0, 0.0, 0.672), (0, 0, 0), ti(), 0.0)
        ob = geo.torus(0.22, 0.014, (0, 0, 0.674), (0, 0, 0), ring, 32, 6, name="dockring")
    else:
        kit.lathe([(0.12, 0.64), (0.3, 0.64), (0.3, 0.68), (0.16, 0.78), (0.12, 0.78)], 24, comp(), (0, 0, 0),
                  name="intake")
        geo.cyl(0.12, 0.02, (0, 0, 0.66), (0, 0, 0), M.get('plain', color='0E0D0C', rough=1.0), segs=20)
        geo.torus(0.29, 0.012, (0, 0, 0.69), (0, 0, 0), ring, 32, 6, name="dockring")
    strip(0.0, -0.41, 0.48, 0.4, ring, 'S', 0.03)
    kit.mark(ctx, -0.22, -0.41, 0.2, size=0.18)
    return {}


@building("bot_crate", pad=6)
def bot_crate(ctx):
    return _space_crate(ctx, '52D3C4', 'hatch')


@building("request_crate", pad=6)
def request_crate(ctx):
    return _space_crate(ctx, '7FB2FF', 'intake')


# =============================================================================================== launch pad (10)
@building("launch_pad")
def launch_pad(ctx):
    rng = ctx.rng
    skirt(ctx, color='6A645A')
    W = ctx.w / 2 - 0.06
    # octagonal heavy pad: composite base, ceramic tiles, scorched centre
    oct_pts = [(W * math.cos(math.pi / 8 + k * math.pi / 4) / math.cos(math.pi / 8),
                W * math.sin(math.pi / 8 + k * math.pi / 4) / math.cos(math.pi / 8)) for k in range(8)]
    oct_pts = [(max(-W, min(W, x)), max(-W, min(W, y))) for (x, y) in oct_pts]
    geo.prism(oct_pts, 0.1, (0, 0, 0), (0, 0, 0), comp(), 0.02, name="padbase")
    inner = [(x * 0.97, y * 0.97) for (x, y) in oct_pts]
    geo.prism(inner, 0.04, (0, 0, 0.1), (0, 0, 0), cer_shade(0.5), 0.01, name="padtiles")
    geo.cyl(1.25, 0.012, (0, 0.1, 0.146), (0, 0, 0), M.get('ceramic', tone='5A5650', seams=0.5), segs=48,
            name="blastplate")
    kit.ground_patch(0, 0.1, 1.5, 1.5, color='2E2B28', z=0.153, edge=0.4)
    ring = glow('7FB2FF', 3.0, 'padring')
    geo.annulus((0, 0.1), 1.62, 1.68, 0, 2 * math.pi, 0.146, 64, ring, "ring")
    for k in range(8):
        a = k * math.pi / 4
        geo.box((0.3, 0.05, 0.01), (2.05 * math.cos(a), 0.1 + 2.05 * math.sin(a), 0.146), (0, 0, a), ring, 0.0,
                name="tick")
    # blast deflector berms on the diagonals
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        g = geo.group("berm", (2.55 * math.cos(a), 0.1 + 2.55 * math.sin(a), 0.14), (0, 0, a + math.pi / 2))
        with geo.under(g):
            geo.prism([(-0.55, -0.12), (0.55, -0.12), (0.4, 0.12), (-0.4, 0.12)], 0.22, (0, 0, 0), (0, 0, 0),
                      cer(0.25), 0.02, name="deflector")
    # floodlight masts (thin) + hydrant/umbilical post
    lights = []
    for (mx, my) in ((-2.9, 2.6), (2.9, 2.6)):
        geo.cyl(0.035, 2.0, (mx, my, 1.1), (0, 0, 0), ti(), segs=10)
        geo.box((0.3, 0.08, 0.12), (mx, my - 0.05, 2.1), (-0.5, 0, 0), comp(), 0.01)
        lights.append(lamp(mx, my - 0.1, 2.06, 'cool', 'S', 0.04))
    HX, HY = 2.4, -2.1
    geo.box((0.4, 0.3, 0.3), (HX, HY, 0.29), (0, 0, 0), cer(0.25), 0.02, name="hydrant")
    geo.pipe([(HX, HY + 0.15, 0.3), (HX - 0.4, HY + 0.6, 0.3), (HX - 0.9, HY + 0.9, 0.17)], 0.035, foil(),
             flange_mat=ti())
    tank(HX + 0.6, HY + 0.6, 0.25, 0.6, cer(0.25), z0=0.14, roof='dome', bands=1, band_mat=ti())
    # control post with the era IV mark (front left)
    geo.box((0.6, 0.36, 0.34), (-2.55, -2.75, 0.31), (0, 0, 0), cer(0.25), 0.02, name="post")
    kit.mark(ctx, -2.65, -2.93, 0.3, size=0.3)
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4
        lamp(1.75 * math.cos(a), 0.1 + 1.75 * math.sin(a), 0.15, 'sodium', 'U', 0.03)
    return dict(emit=[(HX + 0.6, HY + 0.6, 0.95, "vent_vapour")])


# =============================================================================================== research dome (10)
@building("planet_lab", frames=1, idle=True, h=1.45)
def planet_lab(ctx):
    rng = ctx.rng
    skirt(ctx, color='6E685E')
    Z0 = deck(ctx)
    lit = glow('DDE8F2', 2.4, 'domelit')
    # drum + segmented dome (ceramic ribs, glazed gores lit from inside)
    DX, DY, R = 0.15, 0.35, 1.35
    geo.cyl(R + 0.05, 0.3, (DX, DY, Z0 + 0.15), (0, 0, 0), cer(0.25), segs=48, name="drum")
    geo.torus(R + 0.05, 0.02, (DX, DY, Z0 + 0.3), (0, 0, 0), ti(), 48, 4)
    geo.uvsphere(R, (DX, DY, Z0 + 0.3), M.get('glass', tint='34505A'), 48, 16, scale=(1, 1, 0.78), cut_below=0.0,
                 name="dome")
    n = 12
    for k in range(n):
        a = 2 * math.pi * k / n
        pts = []
        for j in range(9):
            t = (math.pi / 2) * j / 8
            pts.append((DX + R * 1.005 * math.cos(t) * math.cos(a), DY + R * 1.005 * math.cos(t) * math.sin(a),
                        Z0 + 0.3 + R * 0.78 * 1.005 * math.sin(t)))
        geo.tube(pts, 0.03, cer(0.0), "rib", res=3, bevel_res=2)
    for zf in (0.35, 0.7):
        rr = R * math.cos(math.asin(zf))
        geo.torus(rr * 1.005, 0.022, (DX, DY, Z0 + 0.3 + R * 0.78 * zf), (0, 0, 0), cer(0.0), 48, 4)
    geo.cyl(0.25, 0.08, (DX, DY, Z0 + 0.3 + R * 0.78), (0, 0, 0), ti(), segs=24, name="oculus")
    geo.cyl(0.2, 0.02, (DX, DY, Z0 + 0.3 + R * 0.78 + 0.04), (0, 0, 0), lit, segs=24)
    for k in range(10):
        a = -math.pi / 2 + (k - 4.5) * 0.22
        geo.box((0.16, 0.012, 0.1), (DX + (R + 0.055) * math.cos(a), DY + (R + 0.055) * math.sin(a), Z0 + 0.17),
                (0, 0, a + math.pi / 2), lit, 0.0, name="drumwin")
    # airlock module (front left) with the mark, kit intake hatches, antenna mast, rover
    geo.cyl(0.32, 0.9, (-1.25, -1.0, Z0 + 0.32), (0, 0, 0), cer(0.25), segs=24, axis='Y', name="airlock")
    for y in (-1.45, -0.55):
        geo.cyl(0.34, 0.05, (-1.25, y, Z0 + 0.32), (0, 0, 0), ti(), segs=24, axis='Y')
    geo.cyl(0.2, 0.02, (-1.25, -1.47, Z0 + 0.3), (0, 0, 0), comp(), segs=20, axis='Y', name="hatch")
    kit.mark(ctx, -1.25, -1.48, Z0 + 0.55, size=0.24)
    st = cat_strip(ctx)
    for (x, y, f) in ((DX, DY - R - 0.06, 'S'), (DX + R + 0.06, DY, 'E')):
        if f == 'S':
            geo.box((0.4, 0.06, 0.22), (x, y, Z0 + 0.12), (0, 0, 0), comp(), 0.01, name="kithatch")
            strip(x, y - 0.03, Z0 + 0.26, 0.36, st, 'S', 0.025)
        else:
            geo.box((0.06, 0.4, 0.22), (x, y, Z0 + 0.12), (0, 0, 0), comp(), 0.01, name="kithatch")
    mg = geo.group("mast", (1.55, 1.55, Z0), (0, 0, 0))
    with geo.under(mg):
        lattice(0.08, 0.05, 0.0, 1.9, (0.3, 0.6), ti(), 0.025)
        geo.uvsphere(0.16, (-0.1, -0.1, 1.5), cer(0.0), 20, 8, scale=(1, 1, 0.35), rot=(1.1, 0, 0.7), cut_below=0.0)
    beacon = lamp(1.55, 1.55, Z0 + 1.9, 'cool', 'U', 0.028)
    RXv, RYv = 1.2, -1.35
    geo.box((0.5, 0.3, 0.1), (RXv, RYv, Z0 + 0.12), (0, 0, 0.2), cer(0.25), 0.02, name="rover")
    for sx in (-1, 1):
        for sy in (-1, 1):
            geo.cyl(0.06, 0.04, (RXv + sx * 0.2 - sy * 0.03, RYv + sy * 0.17 + sx * 0.04, Z0 + 0.06), (0, 0, 0.2),
                    comp(), segs=12, axis='Y')
    geo.box((0.3, 0.2, 0.012), (RXv, RYv, Z0 + 0.2), (0.0, 0, 0.2), M.get('solar', cell=0.05), 0.0)
    lt = kit.point_light((DX, DY, Z0 + 0.6), 6.0, (0.85, 0.92, 1.0), 0.6)

    def anim(i, n):
        set_emit([lit, st, beacon], 1.0)
        lights_power([lt], 1.0)

    def idle():
        set_emit([lit], 0.2)
        set_emit([st, beacon], 0.1)
        lights_power([lt], 0.1)

    return dict(anim=anim, idle=idle)


# =============================================================================================== roboport (10)
@building("roboport", frames=1, idle=True, h=0.9)
def roboport(ctx):
    rng = ctx.rng
    skirt(ctx, color='6E685E')
    Z0 = deck(ctx)
    # round hangar tower with a ring deck of charging cradles (dovecote), mast + beacon on top
    TX, TY, TR, TH = 0.0, 0.25, 0.72, 1.15
    geo.cyl(TR, TH, (TX, TY, Z0 + TH / 2), (0, 0, 0), cer(0.25), segs=40, name="tower")
    for k in range(8):
        a = -math.pi / 2 + (k - 3.5) * 0.34
        geo.box((0.2, 0.03, 0.3), (TX + TR * math.cos(a), TY + TR * math.sin(a), Z0 + 0.45), (0, 0, a + math.pi / 2),
                comp(), 0.01, name="bay")
    st = cat_strip(ctx)
    geo.torus(TR + 0.01, 0.015, (TX, TY, Z0 + 0.8), (0, 0, 0), st, 48, 4, name="towerstrip")
    DZ = Z0 + TH
    geo.cyl(1.5, 0.08, (TX, TY, DZ), (0, 0, 0), comp(), segs=48, name="ringdeck")
    # dark titanium deck so the light cradles, drones and core read against it (value contrast)
    geo.cyl(1.46, 0.02, (TX, TY, DZ + 0.05), (0, 0, 0), ti_dark(), segs=48)
    geo.torus(1.5, 0.018, (TX, TY, DZ + 0.02), (0, 0, 0), st, 64, 4, name="deckstrip")
    for k in range(6):
        a = math.pi / 6 + k * math.pi / 3
        geo.box((0.12, 0.12, 0.3), (TX + 1.3 * math.cos(a), TY + 1.3 * math.sin(a), DZ - 0.2), (0, 0, a),
                ti(), 0.01, name="strut")
    pads = []
    for k in range(6):
        a = k * math.pi / 3
        px, py = TX + 1.1 * math.cos(a), TY + 1.1 * math.sin(a)
        geo.cyl(0.2, 0.03, (px, py, DZ + 0.07), (0, 0, 0), cer(0.0), segs=20, name="cradle")
        pads.append(geo.annulus((px, py), 0.14, 0.17, 0, 2 * math.pi, DZ + 0.088, 20,
                                glow(LAMP['power'], 2.0, 'charge'), "chargering"))
        if k in (1, 3, 4):
            drone((px, py, DZ + 0.22), a, body='E3E0D8')
    railing(circle_pts(TX, TY, 1.48, DZ + 0.05, 0, 2 * math.pi, 24), 0.09, ti())
    geo.cyl(0.35, 0.3, (TX, TY, DZ + 0.2), (0, 0, 0), cer(0.25), segs=24, name="core")
    geo.cyl(0.355, 0.07, (TX, TY, DZ + 0.14), (0, 0, 0), foil(), segs=24, name="coreband")
    geo.cyl(0.04, 0.9, (TX, TY, DZ + 0.8), (0, 0, 0), ti(), segs=10, name="mast")
    geo.uvsphere(0.14, (TX + 0.12, TY - 0.05, DZ + 0.75), cer(0.0), 20, 8, scale=(1, 1, 0.35), rot=(1.2, 0, 0.5),
                 cut_below=0.0)
    beacon = lamp(TX, TY, DZ + 1.25, 'cool', 'U', 0.035)
    # base: charge cabinets, cable trays, mark (front left)
    for k in range(3):
        geo.box((0.34, 0.24, 0.34), (-1.3 + k * 0.42, -1.45, Z0 + 0.17), (0, 0, 0), cer(0.25), 0.02, name="charger")
        strip(-1.3 + k * 0.42, -1.57, Z0 + 0.28, 0.24, st, 'S', 0.02)
    geo.box((0.5, 0.3, 0.3), (1.35, -1.45, Z0 + 0.15), (0, 0, 0), cer(0.25), 0.02, name="pwr")
    kit.mark(ctx, -1.55, -1.58, Z0 + 0.12, size=0.18)

    def anim(i, n):
        set_emit([st, beacon] + [p.active_material for p in pads[:1]], 1.0)

    def idle():
        set_emit([st, beacon] + [p.active_material for p in pads[:1]], 0.1)

    return dict(anim=anim, idle=idle)


# =============================================================================================== heavy planetary drill (10)
@building("planetary_drill", frames=F(8), fps=12, idle=True, h=0.95)
def planetary_drill(ctx):
    rng = ctx.rng
    skirt(ctx, color='665F55')
    Z0 = deck(ctx, seams=0.5)
    kit.ground_patch(0.0, 0.1, 0.6, 0.5, color='4A433A', z=Z0 + 0.003, edge=0.4)
    # twin titanium A-frames (shared extractor head) over the drill string
    for y in (-0.45, 0.65):
        for sx in (-1, 1):
            kit.beam((sx * 0.85, y, Z0), (sx * 0.12, y, 2.35), 0.07, 0.07, ti(), 0.006, name="aleg")
        kit.beam((-0.55, y, 0.9), (0.55, y, 0.9), 0.05, 0.05, ti(), 0.004)
    kit.beam((0.0, -0.5, 2.38), (0.0, 0.7, 2.38), 0.09, 0.09, ti_dark(), 0.008, name="crown")
    geo.cyl(0.1, 0.06, (0.0, 0.1, 2.3), (0, 0, 0), comp(), segs=16, axis='Y')
    # top drive on guide rails + spinning drill string with collars
    for x in (-0.1, 0.1):
        geo.box((0.03, 0.03, 1.9), (x, 0.32, Z0 + 1.1), (0, 0, 0), ti(), 0.003, name="guide")
    geo.box((0.42, 0.34, 0.3), (0.0, 0.1, 1.55), (0, 0, 0), cer(0.25), 0.02, name="topdrive")
    st = cat_strip(ctx)
    strip(0.0, -0.07, 1.6, 0.3, st, 'S', 0.025)
    geo.cyl(0.12, 0.12, (0.0, 0.1, 1.84), (0, 0, 0), comp(), segs=16)
    spin = geo.group("string", (0.0, 0.1, 0.0), (0, 0, 0))
    with geo.under(spin):
        geo.cyl(0.05, 1.3, (0, 0, Z0 + 0.7), (0, 0, 0), ti_dark(), segs=12, name="pipe")
        for z in (0.35, 0.75, 1.15):
            geo.cyl(0.075, 0.06, (0, 0, Z0 + z), (0, 0, 0), ti(), segs=12)
            for k in range(4):
                a = k * math.pi / 2
                geo.box((0.05, 0.02, 0.05), (0.075 * math.cos(a), 0.075 * math.sin(a), Z0 + z), (0, 0, a), hazard(),
                        0.0)
    geo.cyl(0.22, 0.12, (0.0, 0.1, Z0 + 0.06), (0, 0, 0), comp(), segs=24, name="wellhead")
    # spoil conveyor + hopper (east), power unit (west), operator cab (front left) with the mark
    geo.box((0.5, 0.5, 0.4), (1.05, -0.5, Z0 + 0.45), (0, 0, 0), cer(0.25), 0.02, name="hopper")
    kit.lathe([(0.04, 0.0), (0.24, 0.24), (0.0, 0.24)], 4, cer(0.25), (1.05, -0.5, Z0), (0, 0, math.pi / 4),
              name="cone", smooth=False)
    kit.beam((0.25, 0.1, Z0 + 0.12), (1.05, -0.3, Z0 + 0.66), 0.16, 0.05, comp(), 0.01, name="conveyor")
    kit.rock_pile(1.05, -0.5, 0.18, 6, 0.06, seed=7, tone='dark', z=Z0 + 0.65)
    geo.box((0.55, 0.7, 0.5), (-1.05, 0.75, Z0 + 0.25), (0, 0, 0), cer(0.25), 0.02, name="powerunit")
    for k in range(4):
        geo.box((0.45, 0.012, 0.04), (-1.05, 0.39, Z0 + 0.12 + k * 0.09), (0, 0, 0), comp(), 0.0)
    geo.box((0.5, 0.42, 0.42), (-1.0, -1.0, Z0 + 0.21), (0, 0, 0), cer(0.25), 0.03, name="cab")
    geo.box((0.4, 0.02, 0.14), (-0.98, -1.22, Z0 + 0.3), (0, 0, 0), M.get('glass', tint='2E4446'), 0.0)
    kit.mark(ctx, -1.1, -1.22, Z0 + 0.1, size=0.22)
    l_ok = lamp(-0.72, -1.22, Z0 + 0.3, 'ok', 'S', 0.024)

    def anim(i, n):
        spin.rotation_euler.z = (i / n) * (math.pi / 2)
        set_emit([st, l_ok], 1.0)

    def idle():
        set_emit([st, l_ok], 0.1)

    return dict(anim=anim, idle=idle, emit=[(1.05, -0.5, Z0 + 0.8, "process")])


# =============================================================================================== stellar map console (10)
@building("stellar_map_console", frames=F(8), fps=8, idle=True)
def stellar_map_console(ctx):
    rng = ctx.rng
    skirt(ctx, color='6E685E')
    Z0 = deck(ctx)
    # sunken ring console around a projector well; the hologram turns
    geo.cyl(1.1, 0.06, (0, 0.1, Z0 + 0.03), (0, 0, 0), comp(), segs=48)
    kit.lathe([(0.55, 0.0), (1.05, 0.0), (1.05, 0.3), (0.95, 0.38), (0.8, 0.38), (0.72, 0.3), (0.55, 0.3)], 48,
              cer(0.25), (0, 0.1, Z0), name="consolering")
    screens = glow('8FB8FF', 2.0, 'screens')
    for k in range(10):
        a = k * 2 * math.pi / 10
        geo.box((0.18, 0.012, 0.08), (0.88 * math.cos(a), 0.1 + 0.88 * math.sin(a), Z0 + 0.37), (0.6, 0, a + 1.57),
                screens, 0.0, name="screen")
    geo.cyl(0.25, 0.32, (0, 0.1, Z0 + 0.16), (0, 0, 0), ti_dark(), segs=24, name="projector")
    holo_c = glow('9FD8FF', 3.0, 'holo')
    holo_s = glow('FFE3A8', 6.0, 'holostar')
    holo = geo.group("holo", (0, 0.1, Z0 + 0.85), (0, 0, 0))
    with geo.under(holo):
        geo.uvsphere(0.07, (0, 0, 0), holo_s, 16, 8)
        for k, r in enumerate((0.2, 0.33, 0.46)):
            geo.torus(r, 0.005, (0, 0, 0), (0.25, 0.1 * k, 0), holo_c, 48, 3, name="orbit")
            a = 1.3 * k + 0.4
            geo.uvsphere(0.025 + 0.008 * k, (r * math.cos(a), r * math.sin(a), 0.25 * r * math.sin(a)), holo_c, 10, 5)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        geo.box((0.22, 0.2, 0.28), (1.25 * math.cos(a), 0.1 + 1.25 * math.sin(a), Z0 + 0.14), (0, 0, a), comp(), 0.03,
                name="seat")
    mg = geo.group("mast", (1.2, 1.2, Z0), (0, 0, 0))
    with geo.under(mg):
        lattice(0.06, 0.04, 0.0, 1.4, (0.5,), ti(), 0.022)
    kit.mark(ctx, -1.15, -1.37, Z0 + 0.12, size=0.22)
    geo.box((0.5, 0.06, 0.24), (-1.12, -1.33, Z0 + 0.12), (0, 0, 0), cer(0.25), 0.01, name="plinthpanel")

    def anim(i, n):
        holo.hide_render = False
        for ob in holo.children_recursive:
            ob.hide_render = False
        holo.rotation_euler.z = (i / n) * (2 * math.pi / 3)
        set_emit([screens, holo_c, holo_s], 1.0)

    def idle():
        for ob in [holo] + list(holo.children_recursive):
            ob.hide_render = True
        set_emit([screens], 0.15)

    return dict(anim=anim, idle=idle)


# =============================================================================================== cargo port (10)
@building("cargo_port", frames=1, idle=True)
def cargo_port(ctx):
    rng = ctx.rng
    skirt(ctx, color='6E685E')
    Z0 = deck(ctx)
    st = cat_strip(ctx)
    # landing cradle (back left) with a squat cargo lander on four legs
    LX, LY = -1.15, 1.1
    geo.cyl(0.95, 0.05, (LX, LY, Z0 + 0.025), (0, 0, 0), comp(), segs=40)
    geo.annulus((LX, LY), 0.85, 0.9, 0, 2 * math.pi, Z0 + 0.052, 48, glow('7FB2FF', 2.5, 'padring'), "ring")
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        kit.beam((LX + 0.35 * math.cos(a), LY + 0.35 * math.sin(a), Z0 + 0.75),
                 (LX + 0.72 * math.cos(a), LY + 0.72 * math.sin(a), Z0 + 0.06), 0.05, 0.05, ti(), 0.006, name="leg")
        geo.cyl(0.09, 0.03, (LX + 0.72 * math.cos(a), LY + 0.72 * math.sin(a), Z0 + 0.065), (0, 0, 0), ti(), segs=14)
    kit.lathe([(0.0, 0.5), (0.5, 0.5), (0.58, 0.62), (0.58, 1.25), (0.45, 1.55), (0.22, 1.75), (0.0, 1.78)], 40,
              cer(0.25), (LX, LY, Z0), name="lander")
    geo.cyl(0.585, 0.18, (LX, LY, Z0 + 0.95), (0, 0, 0), foil(), segs=40, name="foilband")
    kit.lathe([(0.0, 0.3), (0.12, 0.3), (0.3, 0.52), (0.0, 0.52)], 24, ti_dark(), (LX, LY, Z0), name="engine")
    strip(LX - 0.2, LY - 0.575, Z0 + 1.3, 0.3, st, 'S', 0.03)
    # container yard (front right) under a gantry crane
    colors = ('E3E0D8', 'C7CDD8', '8D95A4', 'D2CEC5')
    for r_ in range(3):
        for c_ in range(2):
            for lay in range(2 if (r_ + c_) % 2 == 0 else 1):
                x, y = 0.55 + c_ * 1.0, -1.55 + r_ * 0.55
                geo.box((0.92, 0.44, 0.4), (x, y, Z0 + 0.2 + lay * 0.41), (0, 0, 0),
                        M.get('ceramic', tone=colors[(r_ * 2 + c_ + lay) % 4], seams=0.2), 0.012, name="container")
                geo.box((0.94, 0.012, 0.05), (x, y - 0.222, Z0 + 0.33 + lay * 0.41), (0, 0, 0), comp(), 0.0)
    for x in (-0.1, 2.2):
        for y in (-1.95, 0.0):
            geo.box((0.08, 0.08, 1.55), (x, y, Z0 + 0.78), (0, 0, 0), ti(), 0.006, name="gantryleg")
        kit.beam((x, -1.95, Z0 + 1.55), (x, 0.0, Z0 + 1.55), 0.1, 0.12, ti(), 0.008, name="gantrybeam")
    for y in (-1.25, -0.85):
        kit.beam((-0.15, y, Z0 + 1.62), (2.25, y, Z0 + 1.62), 0.08, 0.12, cer(0.0), 0.008, name="bridge")
    geo.box((0.3, 0.5, 0.16), (1.1, -1.05, Z0 + 1.52), (0, 0, 0), comp(), 0.01, name="trolley")
    for s in (-1, 1):
        geo.tube([(1.1 + s * 0.08, -1.05, Z0 + 1.45), (1.1 + s * 0.08, -1.05, Z0 + 1.05)], 0.006, dark_steel(), "hoist",
                 res=1, bevel_res=2)
    geo.box((0.95, 0.46, 0.06), (1.1, -1.05, Z0 + 1.03), (0, 0, 0), hazard(), 0.008, name="spreader")
    # transfer conveyor from the cradle to the yard + control tower (thin) + office with the mark
    kit.beam((LX + 0.6, LY - 0.6, Z0 + 0.2), (0.0, -0.3, Z0 + 0.2), 0.22, 0.06, comp(), 0.01, name="conveyor")
    geo.box((0.4, 0.4, 1.7), (1.9, 1.7, Z0 + 0.85), (0, 0, 0), cer(0.25), 0.02, name="tower")
    geo.box((0.6, 0.6, 0.3), (1.9, 1.7, Z0 + 1.85), (0, 0, 0), M.get('glass', tint='2E4446'), 0.02, name="cab")
    geo.box((0.66, 0.66, 0.05), (1.9, 1.7, Z0 + 2.02), (0, 0, 0), ti(), 0.006)
    strip(1.9, 1.39, Z0 + 1.68, 0.5, st, 'S', 0.03)
    geo.box((0.8, 0.5, 0.4), (-1.75, -1.85, Z0 + 0.2), (0, 0, 0), cer(0.25), 0.02, name="office")
    kit.mark(ctx, -1.9, -2.1, Z0 + 0.25, size=0.28)
    l_ok = lamp(-1.45, -2.1, Z0 + 0.25, 'ok', 'S', 0.026)

    def anim(i, n):
        set_emit([st, l_ok], 1.0)

    def idle():
        set_emit([st, l_ok], 0.1)

    return dict(anim=anim, idle=idle, emit=[(LX + 0.3, LY - 0.3, Z0 + 1.6, "vent_vapour")])


# =============================================================================================== coilgun turret (10)
# Turret heads turn to their target (art/REQUESTS.md section 5): one sheet row per heading, rows N, NE, E, SE, S, SW,
# W, NW (the head / barrel points that way; the base is the same in every row). points.muzzle / points.striker per
# row (sprites.json `points_v`) = where the tracer or the arc leaves.
AIM8 = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
AIM_META = {"aim": "rows = the head's heading (N, NE, E, SE, S, SW, W, NW): pick the row nearest the target bearing"}


def aim_yaw(ctx):
    """Yaw (rad, about +Z) that turns a +Y-facing part to the row's heading (unknown variant: north)."""
    return -AIM8.index(ctx.variant) * math.pi / 4 if ctx.variant in AIM8 else 0.0


@building("coilgun_turret", frames=1, idle=True, h=1.3, variants=AIM8, meta=AIM_META)
def coilgun_turret(ctx):
    skirt(ctx, color='6E685E')
    Z0 = deck(ctx, seams=0.5)
    coil = glow('8FB8FF', 3.5, 'coil')
    geo.cyl(0.78, 0.16, (0, 0.05, Z0 + 0.08), (0, 0, 0), comp(), segs=40, name="ring")
    geo.cyl(0.62, 0.12, (0, 0.05, Z0 + 0.22), (0, 0, 0), cer(0.25), segs=40, name="turntable")
    # the barrel runs along the turret's -Y: turn it by pi so row N aims north; held level, a touch elevated
    yaw, pitch = math.pi + aim_yaw(ctx), -0.08
    tg = geo.group("turret", (0, 0.05, Z0 + 0.28), (0, 0, yaw))
    with geo.under(tg):
        for s in (-1, 1):
            geo.box((0.12, 0.3, 0.55), (s * 0.3, 0, 0.28), (0, 0, 0), cer(0.25), 0.03, name="yoke")
        gg = geo.group("gun", (0, 0, 0.5), (pitch, 0, 0))
        with geo.under(gg):
            geo.box((0.42, 0.5, 0.36), (0, 0.05, 0), (0, 0, 0), ti_dark(), 0.04, name="breech")
            geo.cyl(0.09, 1.55, (0, -0.85, 0), (0, 0, 0), comp(), segs=16, axis='Y', name="barrel")
            for k in range(9):
                geo.torus(0.12, 0.03, (0, -0.25 - k * 0.15, 0), (math.pi / 2, 0, 0), ti() if k % 2 else cer(0.0),
                          20, 6, name="coil")
                if k % 2 == 0:
                    geo.torus(0.105, 0.012, (0, -0.25 - k * 0.15, 0), (math.pi / 2, 0, 0), coil, 20, 4)
            geo.cyl(0.13, 0.12, (0, -1.62, 0), (0, 0, 0), hazard(), segs=16, axis='Y', name="muzzle")
            for s in (-1, 1):
                geo.cyl(0.08, 0.32, (s * 0.28, 0.12, 0.05), (0, 0, 0), cer(0.0), segs=14, axis='Y', name="capacitor")
    kit.mark(ctx, -0.55, -0.97, Z0 + 0.08, size=0.2)
    geo.box((0.5, 0.06, 0.18), (-0.55, -0.93, Z0 + 0.09), (0, 0, 0), cer(0.25), 0.01)
    # muzzle in world space: turret (0, 0.05, Z0 + 0.28) yaw, gun +0.5 up, pitch, muzzle at local -Y 1.68
    my, mz = -1.68 * math.cos(pitch), -1.68 * math.sin(pitch)
    muzzle = (-math.sin(yaw) * my, 0.05 + math.cos(yaw) * my, Z0 + 0.28 + 0.5 + mz)

    def anim(i, n):
        set_emit([coil], 1.0)

    def idle():
        set_emit([coil], 0.1)

    return dict(anim=anim, idle=idle, points={"muzzle": muzzle})


# =============================================================================================== tesla coil tower (10)
@building("tesla_coil_tower", frames=1, idle=True, h=2.55, variants=AIM8, meta=AIM_META)
def tesla_coil_tower(ctx):
    skirt(ctx, color='6E685E')
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    geo.box((0.9, 0.9, 0.4), (0, 0.05, Z0 + 0.2), (0, 0, 0), cer(0.25), 0.03, name="base")
    strip(0.0, -0.4, Z0 + 0.3, 0.5, st, 'S', 0.03)
    # ribbed ceramic insulator column (thin) + primary coil + toroid
    H0, H1 = Z0 + 0.4, 3.1
    geo.cyl(0.11, H1 - H0, (0, 0.05, (H0 + H1) / 2), (0, 0, 0), comp(), segs=16, name="core")
    n = int((H1 - H0) / 0.09)
    for k in range(n):
        geo.torus(0.13, 0.03, (0, 0.05, H0 + 0.05 + k * 0.09), (0, 0, 0), M.get('plain', color='insulator', rough=0.25),
                  24, 6, name="shed")
    geo.cyl(0.3, 0.24, (0, 0.05, Z0 + 0.55), (0, 0, 0), M.get('metal', kind='copper', rust=0.0, wear=0.2), segs=28,
            name="primary")
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        kit.beam((0.42 * math.cos(a), 0.05 + 0.42 * math.sin(a), Z0 + 0.4), (0.1 * math.cos(a),
                                                                            0.05 + 0.1 * math.sin(a), Z0 + 1.6),
                 0.04, 0.04, ti(), 0.004, name="stay")
    tor = glow('9FD8FF', 2.5, 'toroid')
    geo.torus(0.36, 0.1, (0, 0.05, H1 + 0.08), (0, 0, 0), M.get('metal', kind='alu', rust=0.0, rough=0.2), 40, 12,
              name="toroid")
    geo.uvsphere(0.07, (0, 0.05, H1 + 0.2), tor, 16, 8)
    # striker: a swivelling arm on the toroid with a ball electrode, turned to the target heading
    yaw = aim_yaw(ctx)
    with geo.under(geo.group("striker", (0, 0.05, H1 + 0.08), (0, 0, yaw))):
        geo.cyl(0.12, 0.1, (0, 0, 0.13), (0, 0, 0), ti_dark(), segs=16, name="swivel")
        kit.beam((0, 0.0, 0.16), (0, 0.52, 0.24), 0.09, 0.07, ti_dark(), 0.01, name="arm")
        geo.uvsphere(0.11, (0, 0.6, 0.25), M.get('metal', kind='alu', rust=0.0, rough=0.2), 18, 9, name="electrode")
        geo.uvsphere(0.06, (0, 0.69, 0.25), tor, 12, 6, name="tip")
    tip = (-math.sin(yaw) * 0.72, 0.05 + math.cos(yaw) * 0.72, H1 + 0.33)
    kit.mark(ctx, -0.42, -0.41, Z0 + 0.12, size=0.16)

    def anim(i, n):
        set_emit([st, tor], 1.0)

    def idle():
        set_emit([st, tor], 0.05)

    return dict(anim=anim, idle=idle, emit=[(0.0, 0.05, H1 + 0.25, "arc_sparks")], points={"striker": tip})
