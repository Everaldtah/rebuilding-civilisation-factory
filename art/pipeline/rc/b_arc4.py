"""Arc 4 buildings, era III steel and concrete (ART_DIRECTION 6.7): bakery, oil_derrick, refinery, shipyard, market,
concrete_block.

Also holds the era III construction kit used by b_arc5 (kept here so the shared rc/kit.py stays untouched):
I-beams, 2 x 2 bolt groups, cable trays, indicator lamps, steel-framed windows, railings, platforms, tanks,
process columns, pipe racks, lattice masts and two local materials (hazard chevrons, corrugated sheet).
"""
import math
import os

from mathutils import Vector

from . import geo, kit
from . import mat as M
from .registry import building

FACE = {'S': 0.0, 'E': math.pi / 2, 'N': math.pi, 'W': -math.pi / 2}
# indicator lamp colours = UI state colours (ART_DIRECTION 6.10)
# 'sodium' = work floodlight, sodium-warm per ART_DIRECTION 6.10
LAMP = {'ok': '52D3C4', 'warn': 'F7E06A', 'bad': 'EC5F73', 'sodium': 'FFB25B', 'cool': 'CFE2F2',
        'power': '7FB2FF'}
PX = 1.0 / 64.0
# RC_QUICKLOOK=1: single work frame for local quick looks (full renders run on Modal without it)
QUICKLOOK = os.environ.get("RC_QUICKLOOK") == "1"


def F(n):
    return 1 if QUICKLOOK else n
BOLT_GAP = 6 * PX


# =============================================================================================== materials
@M.material
def x3_hazard(scale=0.1):
    """Amber / ink 45 degree chevrons (ART_DIRECTION 6.7): moving or dangerous parts only."""
    g = M.G("hazard")
    tc = g.node('ShaderNodeTexCoord')
    sep = g.node('ShaderNodeSeparateXYZ')
    g.L.new(tc.outputs['Object'], sep.inputs[0])
    s = g.math('ADD', g.math('ADD', sep.outputs['X'], sep.outputs['Y']), sep.outputs['Z'])
    f = g.math('FRACT', g.math('DIVIDE', s, scale))
    m = g.math('GREATER_THAN', f, 0.5)
    base = g.mix(m, 'amber', '1A1C20')
    e = g.edges(0.01, 0.03, 0.2)
    base = g.mix(g.math('MULTIPLY', e, 0.35), base, '6C727B')
    base = g.grime(base, 0.1, 0.3)
    g.principled(base, 0.55, spec=0.4)
    return g.done()


@M.material
def x3_corrugated(color='A9AFB8', pitch=0.05, along='X', paint=0.0, wear=0.25):
    """Corrugated steel sheet: sine ribs every `pitch` cells across `along` (bump only), galvanised or painted."""
    g = M.G("corrugated")
    tc = g.node('ShaderNodeTexCoord')
    sep = g.node('ShaderNodeSeparateXYZ')
    g.L.new(tc.outputs['Object'], sep.inputs[0])
    t = g.math('SINE', g.math('MULTIPLY', sep.outputs[along], 2 * math.pi / pitch))
    v = g.coords()
    n = g.noise(g.scale(v, 8.0), 1.0, 4.0)
    c = M.col(color)
    base = g.mix(g.math('MULTIPLY', n.outputs['Fac'], 0.35), c, g.hsv(c, 0.5, 1.0, 0.72))
    base = g.mix(g.math('MULTIPLY', g.fr(t, -1.0, 1.0), 0.25), g.hsv(c, 0.5, 1.0, 0.8), base)
    rn = g.noise(g.scale(v, 5.0), 1.0, 6.0)
    base = g.mix(g.math('MULTIPLY', g.fr(rn.outputs['Fac'], 0.68, 0.8), wear * 0.6), base, '7D776B')
    base = g.vary(base, 0.01, 0.08)
    base = g.grime(base, 0.1, 0.35)
    g.principled(base, 0.5 if not paint else 0.6, metal=0.0 if paint else 0.75,
                 normal=g.bump(t, 0.45, 0.012), spec=0.5)
    return g.done()


def steel(rust=0.06):
    return M.get('metal', kind='steel', rust=rust, wear=0.3)


def dark_steel():
    return M.get('metal', kind='dark', rust=0.04, wear=0.3)


def galv():
    return M.get('metal', kind='alu', rust=0.0, wear=0.2, rough=0.45)


def enamel(wear=0.3, light=False):
    return M.get('metal', kind='steel', rust=0.03, paint='enamel_light' if light else 'enamel', wear=wear)


def painted(color, wear=0.25):
    return M.get('metal', kind='steel', rust=0.03, paint=color, wear=wear)


def conc(tone='concrete', ties=0.0, stains=0.5):
    return M.get('concrete', tone=tone, ties=ties, stains=stains)


def rubber(tone='rubber'):
    return M.get('rubber', tone=tone)


def insulator():
    return M.get('plain', color='insulator', rough=0.3)


def hole():
    return M.get('plain', color='0E0D0C', rough=1.0)


def ink():
    return M.get('paint', color='1A1C20', wear=0.0)


def glow(color='FF8A3A', strength=5.0, label='glow'):
    return M.get('emit', color=color, strength=strength, label=label)


def hazard():
    return M.get('x3_hazard')


def corrugated(color='A9AFB8', along='X', paint=0.0):
    return M.get('x3_corrugated', color=color, along=along, paint=paint)


def set_emit(mats, k):
    """Scale the 'EMIT' node strength of emit materials (remembers the base strength)."""
    for m in mats:
        if m is None or not m.node_tree:
            continue
        nd = m.node_tree.nodes.get('EMIT')
        if nd is None:
            continue
        if '_base' not in m:
            m['_base'] = nd.inputs['Strength'].default_value
        nd.inputs['Strength'].default_value = m['_base'] * k


def lights_power(lights, k):
    for l in lights:
        if '_p0' not in l:
            l['_p0'] = l.data.energy
        l.data.energy = l['_p0'] * k


# =============================================================================================== ground
def skirt(ctx, color='67625A', grow=0.07, edge=0.7, **kw):
    """Integration skirt: worn ground just past the footprint."""
    return kit.ground_patch(0, 0, ctx.w / 2 + grow, ctx.d / 2 + grow, color=color, edge=edge, **kw)


def pad(ctx, h=0.05, inset=0.03, tone='concrete', ties=0.0, stains=0.6, rect=None):
    """Poured concrete foundation slab (era III). rect = (x0, y0, x1, y1) or the whole footprint."""
    x0, y0, x1, y1 = rect or (-ctx.w / 2 + inset, -ctx.d / 2 + inset, ctx.w / 2 - inset, ctx.d / 2 - inset)
    geo.box((x1 - x0, y1 - y0, h), ((x0 + x1) / 2, (y0 + y1) / 2, h / 2), (0, 0, 0), conc(tone, ties, stains), 0.012,
            name="pad")
    return h


def stain(x, y, rx, ry=None, color='2B2724', z=0.052, edge=0.45):
    """Oil / water stain decal on a slab."""
    return kit.ground_patch(x, y, rx, ry or rx, color=color, z=z, edge=edge)


# =============================================================================================== steel
def ibeam(p0, p1, s=0.08, mat=None, depth_axis=None, name="ibeam"):
    """Axis-aligned I-beam from p0 to p1 (section depth s). Horizontal beams stand on their web (depth along Z);
    columns show their flange channel to the south (depth along X)."""
    m = mat or steel()
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    A = max(range(3), key=lambda i: abs(d[i]))
    L = abs(d[A])
    D = depth_axis if depth_axis is not None else (2 if A != 2 else 0)
    F = 3 - A - D
    c = (p0 + p1) / 2
    tf, tw = max(0.012, s * 0.15), max(0.01, s * 0.11)
    out = []
    size = [0.0, 0.0, 0.0]
    size[A], size[D], size[F] = L, s - 2 * tf, tw
    out.append(geo.box(tuple(size), tuple(c), (0, 0, 0), m, 0.002, name=name))
    for sg in (-1, 1):
        size = [0.0, 0.0, 0.0]
        size[A], size[D], size[F] = L, tf, s * 0.8
        loc = Vector(c)
        loc[D] += sg * (s / 2 - tf / 2)
        out.append(geo.box(tuple(size), tuple(loc), (0, 0, 0), m, 0.003, name=name))
    return out


def bolts(x, y, z, facing='S', gap=BOLT_GAP, r=1.25 * PX, mat=None):
    """Era III bolt group: 2 x 2 hex heads, 6 px apart, centred at (x, y, z) on a face ('U' = top face)."""
    m = mat or dark_steel()
    if facing == 'U':
        for dx in (-gap / 2, gap / 2):
            for dy in (-gap / 2, gap / 2):
                geo.cyl(r, 0.012, (x + dx, y + dy, z + 0.006), (0, 0, 0), m, segs=6, bev=0.002, name="bolt")
        return None
    g = geo.group("bolts", (x, y, z), (0, 0, FACE[facing]))
    with geo.under(g):
        for dx in (-gap / 2, gap / 2):
            for dz in (-gap / 2, gap / 2):
                geo.cyl(r, 0.012, (dx, -0.006, dz), (0, 0, 0), m, segs=6, axis='Y', bev=0.002, name="bolt")
    return g


def lamp(x, y, z, state='ok', facing='S', r=0.034, strength=12.0):
    """Indicator lamp (>= 8 px with its bezel). Returns its emit material (drive with set_emit)."""
    m = glow(LAMP[state], strength, 'lamp_' + state)
    if facing == 'U':
        geo.cyl(r * 1.35, 0.03, (x, y, z + 0.015), (0, 0, 0), dark_steel(), segs=12, bev=0.004)
        geo.uvsphere(r, (x, y, z + 0.03), m, 12, 6, cut_below=0.0)
        return m
    g = geo.group("lamp", (x, y, z), (0, 0, FACE[facing]))
    with geo.under(g):
        geo.cyl(r * 1.6, 0.02, (0, -0.01, 0), (0, 0, 0), dark_steel(), segs=14, axis='Y', bev=0.004)
        geo.uvsphere(r, (0, -0.02, 0), m, 12, 6, scale=(1, 0.75, 1))
    return m


def win(x, y, z, w, h, facing='S', lit=None, cols=2, rows=2, mat=None, depth=0.03):
    """Steel-framed window (era III) centred at (x, y, z) on a face. lit = emissive pane material."""
    fm = mat or dark_steel()
    pane = lit if lit is not None else M.get('glass', tint='3E5A5E')
    g = geo.group("win", (x, y, z), (0, 0, FACE[facing]))
    with geo.under(g):
        geo.box((w, 0.006, h), (0, -0.003, 0), (0, 0, 0), pane, 0.0, name="pane")
        t = 0.02
        geo.box((w + 2 * t, 0.03, t), (0, -0.008, h / 2 + t / 2), (0, 0, 0), fm, 0.003)
        geo.box((w + 3 * t, 0.05, t * 1.3), (0, -0.016, -h / 2 - t / 2), (0, 0, 0), conc('concrete_light'), 0.004)
        for xx in (-w / 2 - t / 2, w / 2 + t / 2):
            geo.box((t, 0.03, h + t), (xx, -0.008, 0), (0, 0, 0), fm, 0.003)
        for i in range(1, cols):
            geo.box((t * 0.6, 0.02, h), (-w / 2 + w * i / cols, -0.004, 0), (0, 0, 0), fm, 0.002)
        for j in range(1, rows):
            geo.box((w, 0.02, t * 0.6), (0, -0.004, -h / 2 + h * j / rows), (0, 0, 0), fm, 0.002)
    return g


def shutter(x, y, z0, w, h, facing='S', color='8C9298', open_frac=0.0, inner=None):
    """Roller shutter door: ribbed steel curtain + box housing + guides. open_frac shows the opening below
    (dark, or `inner`, e.g. a dim lit-interior material)."""
    g = geo.group("shutter", (x, y, z0), (0, 0, FACE[facing]))
    with geo.under(g):
        hh = h * (1 - open_frac)
        if open_frac > 0:
            geo.box((w, 0.006, h - hh + 0.01), (0, -0.003, (h - hh) / 2), (0, 0, 0), inner or hole(), 0.0,
                    name="opening")
        geo.box((w, 0.025, hh), (0, -0.014, h - hh / 2), (0, 0, 0), corrugated(color, 'Z', 1.0), 0.002)
        geo.box((w + 0.06, 0.07, 0.07), (0, -0.03, h + 0.035), (0, 0, 0), painted(color), 0.006)
        for xx in (-w / 2 - 0.015, w / 2 + 0.015):
            geo.box((0.03, 0.04, h), (xx, -0.012, h / 2), (0, 0, 0), dark_steel(), 0.003)
    return g


def railing(pts, h=0.13, mat=None, post=0.28, closed=False):
    """Hand rail along a polyline of floor points: top rail, knee rail, posts."""
    m = mat or galv()
    P = [Vector(p) for p in pts]
    if closed:
        P.append(P[0])
    up, mid = Vector((0, 0, h)), Vector((0, 0, h * 0.5))
    for a, b in zip(P, P[1:]):
        if (b - a).length < 1e-4:
            continue
        kit.beam(a + up, b + up, 0.017, 0.017, m, 0.003, name="rail")
        kit.beam(a + mid, b + mid, 0.012, 0.012, m, 0.002, name="rail")
        n = max(1, round((b - a).length / post))
        for i in range(n):
            q = a.lerp(b, i / n)
            geo.box((0.016, 0.016, h), (q.x, q.y, q.z + h / 2), (0, 0, 0), m, 0.002, name="rpost")
    if not closed:
        q = P[-1]
        geo.box((0.016, 0.016, h), (q.x, q.y, q.z + h / 2), (0, 0, 0), m, 0.002, name="rpost")


def circle_pts(x, y, r, z, a0=0.0, a1=2 * math.pi, n=16):
    return [(x + r * math.cos(a0 + (a1 - a0) * i / n), y + r * math.sin(a0 + (a1 - a0) * i / n), z)
            for i in range(n + 1)]


def ring_platform(x, y, r_in, r_out, z, a0=-math.pi, a1=0.6, mat=None, rail=True, rail_mat=None):
    """Grating platform sector around a column (angles CCW from +X; the default faces the camera)."""
    m = mat or steel()
    ob = geo.annulus((x, y), r_in, r_out, a0, a1, z, 20, m, "grating")
    geo.solidify(ob, 0.022, 0)
    n = 3
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n
        kit.beam((x + r_in * math.cos(a), y + r_in * math.sin(a), z - 0.12),
                 (x + r_out * math.cos(a), y + r_out * math.sin(a), z - 0.012), 0.02, 0.02, m, 0.002)
    if rail:
        railing(circle_pts(x, y, r_out - 0.01, z, a0, a1, 12), 0.12, rail_mat)
    return ob


def caged_ladder(x, y, z0, z1, facing='S', w=0.1, mat=None, cage=True):
    """Vertical steel ladder (with a safety cage) against a face."""
    m = mat or galv()
    a = FACE[facing]
    ox, oy = math.sin(a) * 0.0, 0.0
    dx, dy = math.cos(a) * w / 2, math.sin(a) * w / 2
    nx, ny = -math.sin(a), -math.cos(a)  # outward normal for facing S = (0, -1)
    nx, ny = (0, -1) if facing == 'S' else (1, 0) if facing == 'E' else (0, 1) if facing == 'N' else (-1, 0)
    for s in (-1, 1):
        geo.box((0.014, 0.014, z1 - z0), (x + s * dx + ox, y + s * dy + oy, (z0 + z1) / 2), (0, 0, 0), m, 0.002,
                name="lrail")
    k = max(2, int((z1 - z0) / 0.075))
    for i in range(1, k):
        zz = z0 + (z1 - z0) * i / k
        kit.beam((x - dx, y - dy, zz), (x + dx, y + dy, zz), 0.01, 0.01, m, 0.0, name="rung")
    if cage and z1 - z0 > 0.6:
        r = w * 0.75
        zc = z0 + 0.35
        while zc < z1:
            pts = []
            for i in range(7):
                t = math.pi * i / 6
                px = x + dx * math.cos(t) / (w / 2) * r + nx * r * math.sin(t) * 1.1
                py = y + dy * math.cos(t) / (w / 2) * r + ny * r * math.sin(t) * 1.1
                pts.append((px, py, zc))
            for p, q in zip(pts, pts[1:]):
                kit.beam(p, q, 0.009, 0.009, m, 0.0, name="hoop")
            zc += 0.22
        for t in (math.pi * 0.5,):
            px = x + nx * r * 1.1
            py = y + ny * r * 1.1
            geo.box((0.01, 0.01, z1 - z0 - 0.35), (px, py, (z0 + 0.35 + z1) / 2), (0, 0, 0), m, 0.0)


def cable_tray(p0, p1, w=0.1, mat=None, cables=('rubber', '2E5A57', '3A3B3E')):
    """Horizontal axis-aligned ladder tray with cables."""
    m = mat or galv()
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    L = d.length
    along = 0 if abs(d.x) >= abs(d.y) else 1
    c = (p0 + p1) / 2
    for s in (-1, 1):
        off = Vector((0, s * w / 2, 0)) if along == 0 else Vector((s * w / 2, 0, 0))
        size = (L, 0.012, 0.032) if along == 0 else (0.012, L, 0.032)
        geo.box(size, tuple(c + off), (0, 0, 0), m, 0.002, name="tray")
    n = max(2, int(L / 0.12))
    for i in range(n + 1):
        q = p0.lerp(p1, i / n)
        size = (0.012, w, 0.008) if along == 0 else (w, 0.012, 0.008)
        geo.box(size, (q.x, q.y, q.z - 0.012), (0, 0, 0), m, 0.0, name="trayrung")
    for k, cc in enumerate(cables):
        o = (k - (len(cables) - 1) / 2) * w * 0.28
        off = Vector((0, o, 0.0)) if along == 0 else Vector((o, 0, 0))
        geo.tube([tuple(p0 + off), tuple(p1 + off)], 0.012, rubber(cc), "cable", res=1, bevel_res=2)


def conduit(points, r=0.012, mat=None):
    """Thin steel conduit / cable drop along a polyline."""
    return geo.pipe(points, r, mat or dark_steel(), "conduit", flanges=False)


def tank(x, y, r, h, mat=None, z0=0.0, roof='cone', segs=32, bands=2, band_mat=None, rim=True):
    """Vertical storage tank with a cone or dome roof. Returns the roof apex."""
    m = mat or painted('CFCBC2', 0.15)
    rise = r * (0.2 if roof == 'cone' else 0.42 if roof == 'dome' else 0.0)
    if roof == 'cone':
        prof = [(0, 0), (r, 0), (r, h), (r * 0.06, h + rise), (0, h + rise)]
    elif roof == 'dome':
        prof = [(0, 0), (r, 0), (r, h)] + [(r * math.cos(a), h + rise * math.sin(a)) for a in
                                           (0.3, 0.6, 0.9, 1.2, 1.45)] + [(0, h + rise)]
    else:
        prof = [(0, 0), (r, 0), (r, h), (0, h)]
    kit.lathe(prof, segs, m, (x, y, z0), name="tank")
    bm = band_mat or m
    for k in range(bands):
        geo.torus(r * 1.004, 0.009, (x, y, z0 + h * (k + 1) / (bands + 1)), (0, 0, 0), bm, segs, 4)
    if rim:
        geo.torus(r * 1.01, 0.014, (x, y, z0 + h), (0, 0, 0), bm, segs, 4)
    return (x, y, z0 + h + rise)


def column(x, y, r, z0, z1, mat=None, rings=4, cap=True, skirt_h=0.22):
    """Process column / tower: concrete-footed skirt, clad shell with bands, hemispherical head. Returns the top."""
    m = mat or galv()
    geo.cyl(r * 1.12, 0.08, (x, y, z0 + 0.04), (0, 0, 0), conc('concrete_light'), segs=24)
    geo.cyl(r * 1.0, skirt_h, (x, y, z0 + 0.08 + skirt_h / 2), (0, 0, 0), steel(), segs=24)
    zb = z0 + 0.08 + skirt_h
    geo.cyl(r, z1 - zb, (x, y, (zb + z1) / 2), (0, 0, 0), m, segs=28, bev=0.004)
    for k in range(rings):
        geo.torus(r * 1.006, 0.008, (x, y, zb + (z1 - zb) * (k + 0.5) / rings), (0, 0, 0), m, 28, 4)
    top = z1
    if cap:
        geo.uvsphere(r, (x, y, z1), m, 28, 10, cut_below=0.0, scale=(1, 1, 0.6))
        top = z1 + r * 0.6
    return (x, y, top)


def lattice(base, top, z0, z1, levels, mat=None, w=0.04, braces=True, faces='NESW'):
    """Square lattice mast from (half-width base at z0) to (half-width top at z1) around the origin of the
    current group: legs, girts at `levels` (fractions), X bracing on each face."""
    m = mat or galv()

    def hw(z):
        return base + (top - base) * (z - z0) / (z1 - z0)

    corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    for sx, sy in corners:
        kit.beam((sx * base, sy * base, z0), (sx * top, sy * top, z1), w, w, m, 0.003, name="leg")
    zs = [z0] + [z0 + (z1 - z0) * f for f in levels] + [z1]
    for za, zb in zip(zs, zs[1:]):
        a, b = hw(za), hw(zb)
        for i in range(4):
            (x0, y0), (x1, y1) = corners[i], corners[(i + 1) % 4]
            kit.beam((x0 * b, y0 * b, zb), (x1 * b, y1 * b, zb), w * 0.7, w * 0.7, m, 0.002, name="girt")
            if braces:
                kit.beam((x0 * a, y0 * a, za), (x1 * b, y1 * b, zb), w * 0.5, w * 0.5, m, 0.0, name="brace")
                kit.beam((x1 * a, y1 * a, za), (x0 * b, y0 * b, zb), w * 0.5, w * 0.5, m, 0.0, name="brace")


def pipe_support(x, y, z, w=0.14, mat=None):
    m = mat or steel()
    geo.box((0.035, 0.035, z), (x, y, z / 2), (0, 0, 0), m, 0.003)
    geo.box((w, 0.04, 0.03), (x, y, z - 0.015), (0, 0, 0), m, 0.003)


def valve_wheel(loc, r=0.045, axis='Y', mat=None):
    rot = (math.pi / 2, 0, 0) if axis == 'Y' else (0, math.pi / 2, 0) if axis == 'X' else (0, 0, 0)
    geo.torus(r, 0.008, loc, rot, mat or enamel(0.2), 12, 4)


def gas_bottle(x, y, r=0.035, h=0.28, color='enamel', z=0.0):
    geo.cyl(r, h, (x, y, z + h / 2), (0, 0, 0), painted(color), segs=12, bev=0.008)
    geo.uvsphere(r, (x, y, z + h), painted(color), 12, 6, cut_below=0.0, scale=(1, 1, 0.6))
    geo.cyl(r * 0.35, 0.05, (x, y, z + h + r * 0.6), (0, 0, 0), M.get('metal', kind='brass', rust=0.1), segs=8)


def loaf(loc, rot=0.0, s=1.0, mat=None):
    m = mat or M.get('plain', color='A8692F', rough=0.55)
    ob = geo.uvsphere(0.045 * s, loc, m, 12, 6, scale=(1.55, 0.95, 0.62), rot=(0, 0, rot))
    return ob


# =============================================================================================== concrete block
@building("concrete_block", pad=6)
def concrete_block(ctx):
    # poured block: board-formed faces (seam lines), form-tie dots, a chamfered light cap
    geo.box((1.0, 1.0, 0.9), (0, 0, 0.45), (0, 0, 0), conc('concrete', ties=1.0, stains=0.8), 0.012)
    for z in (0.24, 0.48, 0.72):
        geo.box((1.002, 0.006, 0.012), (0, -0.5, z), (0, 0, 0), conc('concrete_shade', stains=0.2), 0.0)
        geo.box((0.006, 1.002, 0.012), (0.5, 0, z), (0, 0, 0), conc('concrete_shade', stains=0.2), 0.0)
    geo.box((1.0, 1.0, 0.1), (0, 0, 0.95), (0, 0, 0), conc('concrete_light', stains=0.3), 0.03)
    return {}


# =============================================================================================== bakery
@building("bakery", frames=F(12), fps=12, idle=True)
def bakery(ctx):
    rng = ctx.rng
    skirt(ctx)
    Z0 = pad(ctx)
    stain(0.95, -0.55, 0.3, 0.2, color='8A8273')
    # ------------------------------------------------------------------ hall (back): concrete, flat roof
    X0, X1, Y0, Y1, HZ = -0.7, 1.44, 0.2, 1.44, 1.06
    geo.box((X1 - X0, Y1 - Y0, HZ - Z0), ((X0 + X1) / 2, (Y0 + Y1) / 2, (Z0 + HZ) / 2), (0, 0, 0),
            conc(ties=1.0, stains=0.7), 0.012, name="hall")
    geo.box((X1 - X0 + 0.03, Y1 - Y0 + 0.03, 0.09), ((X0 + X1) / 2, (Y0 + Y1) / 2, Z0 + 0.045), (0, 0, 0),
            conc('concrete_shade'), 0.01)
    geo.box((X1 - X0 + 0.04, Y1 - Y0 + 0.04, 0.06), ((X0 + X1) / 2, (Y0 + Y1) / 2, HZ + 0.03), (0, 0, 0),
            conc('concrete_light', stains=0.2), 0.012)
    geo.box((X1 - X0 - 0.1, Y1 - Y0 - 0.1, 0.02), ((X0 + X1) / 2, (Y0 + Y1) / 2, HZ + 0.055), (0, 0, 0),
            conc('8E8A82', stains=0.3), 0.004, name="roofgravel")
    # roof: skylight, hatch, mushroom ventilators, proving-room vent
    sx, sy = 0.35, 0.78
    geo.box((0.78, 0.26, 0.05), (sx, sy, HZ + 0.09), (0, 0, 0), dark_steel(), 0.006)
    geo.box((0.72, 0.2, 0.03), (sx, sy, HZ + 0.12), (0.12, 0, 0), M.get('glass', tint='4F6E72'), 0.0)
    for i in range(1, 4):
        geo.box((0.012, 0.22, 0.012), (sx - 0.36 + 0.18 * i, sy, HZ + 0.135), (0.12, 0, 0), dark_steel(), 0.0)
    geo.box((0.2, 0.2, 0.07), (-0.42, 1.18, HZ + 0.09), (0, 0, 0), galv(), 0.01)
    for (vx, vy) in ((1.1, 1.12), (1.1, 0.5)):
        geo.cyl(0.06, 0.12, (vx, vy, HZ + 0.12), (0, 0, 0), galv(), segs=14)
        geo.cyl(0.1, 0.03, (vx, vy, HZ + 0.2), (0, 0, 0), galv(), segs=16, r2=0.06)
    vent = kit.round_stack(-0.1, 1.2, HZ + 0.06, 0.24, 0.05, galv(), rings=1)
    # south wall: two windows onto the proving room, roller shutter, sodium lamp
    winlit = glow('F2E3C4', 2.0, 'bakery_win')
    for wx in (-0.42, 0.08):
        win(wx, Y0, 0.66, 0.3, 0.3, 'S', lit=winlit, cols=3, rows=2)
    shutter(0.98, Y0, Z0, 0.6, 0.64, 'S', color='7E858C', open_frac=0.25)
    geo.box((0.04, 0.1, 0.04), (0.98, Y0 - 0.05, 0.86), (0, 0, 0), dark_steel(), 0.004)
    geo.cyl(0.04, 0.03, (0.98, Y0 - 0.1, 0.84), (0, 0, 0), glow(LAMP['sodium'], 6.0, 'sodium'), segs=10)
    cable_tray((-0.7, Y0 - 0.06, 0.95), (0.62, Y0 - 0.06, 0.95))
    for bx in (-0.6, 0.0, 0.55):
        bolts(bx, Y0 - 0.002, 0.95, 'S')
    # ------------------------------------------------------------------ flour silo (west): galvanised, on legs
    cx, cy, r = -1.08, 0.86, 0.33
    for lx in (-0.22, 0.22):
        for ly in (-0.22, 0.22):
            ibeam((cx + lx, cy + ly, Z0), (cx + lx, cy + ly, 0.74), 0.06, enamel())
    kit.beam((cx - 0.22, cy - 0.22, Z0 + 0.1), (cx + 0.22, cy - 0.22, 0.6), 0.02, 0.02, enamel(), name="xbrace")
    kit.beam((cx + 0.22, cy - 0.22, Z0 + 0.1), (cx - 0.22, cy - 0.22, 0.6), 0.02, 0.02, enamel(), name="xbrace")
    kit.lathe([(0.0, 0.4), (0.05, 0.4), (0.06, 0.46), (r, 0.74), (0.0, 0.74)], 28, galv(), (cx, cy, 0), name="hopper")
    tank(cx, cy, r, 1.16, galv(), z0=0.74, roof='cone', bands=3, band_mat=enamel())
    railing(circle_pts(cx, cy, r * 0.82, 0.74 + 1.16 + 0.03, -math.pi * 0.95, 0.15, 10), 0.09)
    a = -0.55
    caged_ladder(cx + (r + 0.04) * math.cos(a), cy + (r + 0.04) * math.sin(a), 0.74, 1.96, 'S', 0.09)
    geo.pipe([(cx - 0.2, cy - 0.2, 1.95), (cx - 0.36, cy - 0.2, 1.95), (cx - 0.36, cy - 0.2, 0.3),
              (cx - 0.36, cy - 0.45, 0.3)], 0.025, galv(), flange_mat=dark_steel())
    # screw feeder from the hopper to the dough mixer
    mx, my = -1.14, 0.12
    geo.pipe([(cx, cy, 0.42), (mx, my + 0.12, 0.72)], 0.035, enamel(light=True), flange_mat=dark_steel())
    geo.cyl(0.15, 0.42, (mx, my, 0.56), (0, 0, 0), enamel(light=True), segs=20, axis='X', bev=0.01, name="mixer")
    for ex in (-0.21, 0.21):
        geo.cyl(0.16, 0.025, (mx + ex, my, 0.56), (0, 0, 0), dark_steel(), segs=20, axis='X', bev=0.004)
    for lx in (-0.15, 0.15):
        ibeam((mx + lx, my, Z0), (mx + lx, my, 0.42), 0.05, dark_steel())
    geo.box((0.18, 0.14, 0.14), (mx + 0.3, my, 0.48), (0, 0, 0), painted('5DAAA1'), 0.01, name="mixmotor")
    # ------------------------------------------------------------------ tunnel oven (front), conveyor out east
    OX0, OX1, OY0, OY1, OZ0, OZ1 = -1.02, 0.44, -0.8, -0.26, 0.28, 0.76
    oc = (OY0 + OY1) / 2
    for lx in (-0.92, -0.3, 0.34):
        for ly in (OY0 + 0.05, OY1 - 0.05):
            ibeam((lx, ly, Z0), (lx, ly, OZ0), 0.06, dark_steel())
    geo.box((OX1 - OX0, OY1 - OY0, OZ1 - OZ0), ((OX0 + OX1) / 2, oc, (OZ0 + OZ1) / 2), (0, 0, 0), enamel(0.25),
            0.012, name="oven")
    geo.box((OX1 - OX0 + 0.03, OY1 - OY0 + 0.03, 0.04), ((OX0 + OX1) / 2, oc, OZ1 + 0.01), (0, 0, 0), galv(), 0.008)
    geo.box((OX1 - OX0 + 0.02, OY1 - OY0 + 0.02, 0.04), ((OX0 + OX1) / 2, oc, OZ0 + 0.01), (0, 0, 0), dark_steel(),
            0.006)
    for sx_ in (-0.62, -0.15, 0.3):
        geo.box((0.035, 0.012, OZ1 - OZ0 - 0.04), (sx_, OY0 - 0.006, (OZ0 + OZ1) / 2), (0, 0, 0), dark_steel(), 0.003)
        bolts(sx_, OY0 - 0.012, OZ1 - 0.07, 'S')
        bolts(sx_, OY0 - 0.012, OZ0 + 0.07, 'S')
    ovenglow = glow('FF8A3A', 7.0, 'oven')
    for wx in (-0.84, -0.385, 0.07):
        win(wx, OY0, 0.52, 0.22, 0.12, 'S', lit=ovenglow, cols=2, rows=1, depth=0.02)
    # oven mouth (east end) with the glowing chamber behind a dark curtain
    geo.box((0.03, 0.34, 0.16), (OX1 + 0.005, oc, 0.43), (0, 0, 0), hole(), 0.0)
    geo.box((0.02, 0.3, 0.1), (OX1 - 0.01, oc, 0.41), (0, 0, 0), ovenglow, 0.0)
    for k in range(6):
        geo.box((0.008, 0.045, 0.07), (OX1 + 0.02, oc - 0.13 + k * 0.052, 0.47), (0, 0, 0), rubber(), 0.0)
    # dough depositor hopper on the west end, chute from the mixer
    kit.lathe([(0.03, 0.0), (0.2, 0.2), (0.2, 0.24), (0.0, 0.24)], 4, enamel(light=True),
              (-0.86, oc, OZ1 + 0.02), (0, 0, math.pi / 4), name="depositor", smooth=False)
    geo.pipe([(mx, my - 0.1, 0.45), (-0.86, oc + 0.1, OZ1 + 0.24)], 0.03, enamel(light=True),
             flange_mat=dark_steel())
    # flue + steam stubs
    flue = kit.round_stack(-0.3, OY1 - 0.1, OZ1 + 0.02, 0.86, 0.055, dark_steel(), rings=2)
    stubs = []
    for vx in (-0.62, 0.2):
        geo.cyl(0.025, 0.1, (vx, oc, OZ1 + 0.07), (0, 0, 0), galv(), segs=10)
        geo.cyl(0.04, 0.015, (vx, oc, OZ1 + 0.125), (0, 0, 0), galv(), segs=10)
        stubs.append((vx, oc, OZ1 + 0.14))
    # out-feed conveyor east of the oven
    BX0, BX1, BZ = OX1, 1.2, 0.36
    for s in (-1, 1):
        geo.box((BX1 - BX0, 0.03, 0.06), ((BX0 + BX1) / 2, oc + s * 0.2, BZ - 0.01), (0, 0, 0), dark_steel(), 0.004)
    geo.box((BX1 - BX0, 0.36, 0.02), ((BX0 + BX1) / 2, oc, BZ), (0, 0, 0), rubber('3A3B3E'), 0.003, name="belt")
    for lx in (0.62, 1.1):
        for s in (-1, 1):
            geo.box((0.03, 0.03, BZ - Z0), (lx, oc + s * 0.18, (Z0 + BZ) / 2), (0, 0, 0), dark_steel(), 0.003)
    # cooling rack trolley (end of the line) with a curtain hood
    geo.box((0.1, 0.42, 0.2), (BX1 + 0.01, oc, BZ + 0.1), (0, 0, 0), galv(), 0.008, name="hood")
    for k in range(6):
        geo.box((0.008, 0.05, 0.12), (BX1 - 0.045, oc - 0.14 + k * 0.056, BZ + 0.06), (0, 0, 0), rubber(), 0.0)
    RX = 1.32
    for lx in (-0.1, 0.1):
        for ly in (-0.2, 0.2):
            geo.box((0.02, 0.02, 0.86), (RX + lx, oc + ly, Z0 + 0.43), (0, 0, 0), galv(), 0.002)
    bread = M.get('plain', color='A8692F', rough=0.55)
    for zz in (0.3, 0.52, 0.74):
        geo.box((0.22, 0.42, 0.012), (RX, oc, zz), (0, 0, 0), galv(), 0.0)
        for k in range(4):
            loaf((RX + rng.uniform(-0.03, 0.03), oc - 0.15 + k * 0.1, zz + 0.022), 1.57 + rng.uniform(-0.2, 0.2),
                 0.9, bread)
    moving = []
    SP = 0.16
    for k in range(5):
        moving.append(loaf((BX0 - 0.02 + k * SP, oc, BZ + 0.03), 0.0, 1.0, bread))
    # control pedestal with lamps (front, east of the oven)
    px, py = 0.64, -1.08
    geo.box((0.05, 0.05, 0.34), (px, py + 0.02, Z0 + 0.17), (0, 0, 0), dark_steel(), 0.004)
    geo.box((0.26, 0.12, 0.2), (px, py, 0.46), (-0.3, 0, 0), painted('8C9298'), 0.012, name="panel")
    l_ok = lamp(px - 0.07, py - 0.07, 0.47, 'ok', 'S', 0.026)
    l_w = lamp(px + 0.02, py - 0.07, 0.47, 'warn', 'S', 0.026)
    set_emit([l_w], 0.04)
    geo.cyl(0.03, 0.03, (px + 0.09, py - 0.065, 0.44), (math.pi / 2 - 0.3, 0, 0), painted('EC5F73'), segs=10)
    conduit([(px, py + 0.05, 0.5), (px, py + 0.25, 0.5), (px, OY0 + 0.0, OZ0 + 0.1)])
    # ------------------------------------------------------------------ front dressing
    # utility cabinet + Dawnhold mark (front-left)
    geo.box((0.32, 0.17, 0.46), (-1.2, -1.17, Z0 + 0.23), (0, 0, 0), painted('8C9298'), 0.01, name="cabinet")
    geo.box((0.34, 0.2, 0.03), (-1.2, -1.17, Z0 + 0.475), (0, 0, 0), painted('6C727B'), 0.006)
    geo.box((0.012, 0.012, 0.3), (-1.08, -1.26, Z0 + 0.25), (0, 0, 0), dark_steel(), 0.0)
    kit.mark(ctx, -1.22, -1.255, Z0 + 0.3, size=0.2)
    # flour sacks by the silo, bread crates on a pallet (front right)
    for i, (sx_, sy_, sz_) in enumerate(((-1.33, 0.36, 0), (-1.2, 0.33, 0), (-1.27, 0.35, 0.08))):
        kit.sack(sx_, sy_, 0.12, Z0 + sz_, rng.uniform(-0.4, 0.4), 'canvas', seed=40 + i)
    geo.box((0.52, 0.4, 0.05), (1.06, -1.12, Z0 + 0.025), (0, 0, 0), M.get('wood', tone='grey'), 0.006, name="pallet")
    for i, (bx, by, bz) in enumerate(((0.93, -1.2, 0), (1.18, -1.2, 0), (0.93, -1.03, 0), (1.18, -1.03, 0),
                                      (1.05, -1.12, 0.17))):
        z = Z0 + 0.05 + bz
        kit.crate(bx, by, 0.22, z, rng.uniform(-0.05, 0.05), seed=50 + i, tone='fresh', h=0.15)
        if bz:
            for k in range(3):
                loaf((bx - 0.06 + k * 0.06, by, z + 0.17), 1.57, 0.85, bread)
    for k in range(3):
        loaf((0.93 - 0.06 + k * 0.06, -1.2, Z0 + 0.22), 1.57, 0.85, bread)
    emats = [ovenglow, l_ok, winlit]
    lt = kit.point_light((OX1 + 0.08, oc, 0.43), 2.0, (1.0, 0.55, 0.25), 0.05)

    def anim(i, n):
        t = i / n
        for k, ob in enumerate(moving):
            ob.location.x = BX0 - 0.02 + (k + t) * SP
        set_emit([ovenglow], 1.0 + 0.08 * math.sin(2 * math.pi * t * 2))
        set_emit([l_ok, winlit], 1.0)
        lights_power([lt], 1.0)

    def idle():
        set_emit([ovenglow], 0.12)
        set_emit([l_ok], 0.05)
        set_emit([winlit], 0.25)
        lights_power([lt], 0.1)

    return dict(anim=anim, idle=idle, emit=[(flue[0], flue[1], flue[2], "steam"),
                                            (stubs[0][0], stubs[0][1], stubs[0][2], "steam"),
                                            (vent[0], vent[1], vent[2], "steam")])


# =============================================================================================== oil derrick
@building("oil_derrick", frames=F(32), fps=15, shadow_frames=True, h=2.25)
def oil_derrick(ctx):
    rng = ctx.rng
    skirt(ctx, color='5E5850')
    Z0 = pad(ctx, ties=0.0, stains=0.9)
    YB = -0.42
    stain(-0.85, YB, 0.36, 0.3)
    stain(-0.78, 0.72, 0.26, 0.22)
    stain(0.85, YB + 0.05, 0.3, 0.22, color='3A3530')
    # ------------------------------------------------------------------ geometry of the pump jack
    P = Vector((0.15, 1.4))        # samson-post pivot (x, z)
    R = 1.0                        # horsehead radius about the pivot
    B = 0.68                       # pivot -> equaliser
    EQ = Vector((B, -0.1))         # equaliser bearing in beam coordinates
    O = Vector((0.84, 0.52))       # crank shaft (x, z)
    RC = 0.24                      # crank radius
    L = (P + EQ - O).length        # pitman length (beam level when the crank pin points at the beam)
    TH0 = 0.0

    def rot2(v, a):
        return Vector((v.x * math.cos(a) - v.y * math.sin(a), v.x * math.sin(a) + v.y * math.cos(a)))

    def pose(theta):
        C = O + RC * Vector((math.cos(theta), math.sin(theta)))
        lo, hi = -0.8, 0.8
        for _ in range(50):
            ph = (lo + hi) / 2
            E = P + rot2(EQ, ph)
            if (E - C).length > L:
                hi = ph
            else:
                lo = ph
        ph = (lo + hi) / 2
        return ph, P + rot2(EQ, ph), C

    # base skid: two I-beams + plinths
    for s in (-1, 1):
        ibeam((-0.5, YB + s * 0.26, Z0 + 0.045), (1.3, YB + s * 0.26, Z0 + 0.045), 0.09, enamel())
    for k in range(4):
        geo.box((0.12, 0.62, 0.025), (-0.4 + k * 0.55, YB, Z0 + 0.1), (0, 0, 0), dark_steel(), 0.004)
    geo.box((0.5, 0.7, 0.12), (0.84, YB, Z0 + 0.06), (0, 0, 0), conc('concrete_light'), 0.01)
    # samson post: A-frame of four legs (shared extractor head language)
    top = (P.x, YB, P.y - 0.08)
    for s in (-1, 1):
        kit.beam((P.x - 0.18, YB + s * 0.3, Z0 + 0.09), (top[0] - 0.02, YB + s * 0.06, top[2]), 0.055, 0.055,
                 enamel(), 0.004, name="samson")
        kit.beam((P.x + 0.46, YB + s * 0.28, Z0 + 0.09), (top[0] + 0.02, YB + s * 0.06, top[2]), 0.045, 0.045,
                 enamel(), 0.004, name="samson")
        kit.beam((P.x - 0.12, YB + s * 0.26, 0.6), (P.x + 0.33, YB + s * 0.24, 0.6), 0.03, 0.03, enamel(), 0.003)
        bolts(P.x - 0.17, YB + s * 0.3 - 0.03, Z0 + 0.16, 'S')
    kit.beam((P.x - 0.12, YB - 0.26, 0.6), (P.x - 0.12, YB + 0.26, 0.6), 0.03, 0.03, enamel(), 0.003)
    geo.box((0.14, 0.2, 0.08), (P.x, YB, P.y - 0.06), (0, 0, 0), dark_steel(), 0.01, name="saddle")
    # walking beam assembly (pivot group)
    wb = geo.group("walkbeam", (P.x, YB, P.y), (0, 0, 0))
    with geo.under(wb):
        ibeam((-0.72, 0, 0), (B + 0.08, 0, 0), 0.13, enamel(0.2))
        geo.cyl(0.05, 0.22, (0, 0, 0), (0, 0, 0), dark_steel(), segs=14, axis='Y')
        # horsehead: thick curved plate about the pivot, facing west
        a0, a1 = math.radians(150), math.radians(208)
        outer = [(R * math.cos(a0 + (a1 - a0) * i / 12), R * math.sin(a0 + (a1 - a0) * i / 12)) for i in range(13)]
        inner = [(-0.66, -0.12), (-0.62, 0.0), (-0.66, 0.26)]
        poly = outer + inner
        geo.prism(poly, 0.15, (0, 0.075, 0), (math.pi / 2, 0, 0), enamel(0.2), 0.01, name="horsehead")
        geo.arc_sweep((0, 0), R + 0.008, a0, a1, 0.02, 0.17, -0.085, 12, dark_steel(), "headface")
        geo.cyl(0.04, 0.46, (EQ.x, 0, EQ.y), (0, 0, 0), dark_steel(), segs=12, axis='Y', name="equaliser")
        geo.box((0.12, 0.12, 0.08), (EQ.x, 0, EQ.y + 0.04), (0, 0, 0), enamel(0.2), 0.01)
        bolts(EQ.x - 0.2, -0.066, 0.0, 'S')
        bolts(-0.45, -0.066, 0.0, 'S')
    # the arc sweep lies in XY: tip it into the beam plane (XZ)
    for ob in wb.children:
        if ob.name.startswith("headface"):
            ob.rotation_euler = (math.pi / 2, 0, 0)
    # pitman arms
    pitmen = []
    for s in (-1, 1):
        g = geo.group("pitman", (0, YB + s * 0.23, 0))
        with geo.under(g):
            geo.box((0.04, 0.035, L), (0, 0, -L / 2), (0, 0, 0), enamel(0.25), 0.006)
            geo.cyl(0.03, 0.06, (0, 0, -L), (0, 0, 0), dark_steel(), segs=10, axis='Y')
        pitmen.append(g)
    # cranks with counterweights (hazard chevrons: dangerous moving parts)
    cr = geo.group("crank", (O.x, YB, O.y), (0, 0, 0))
    with geo.under(cr):
        for s in (-1, 1):
            y = s * 0.215
            geo.box((RC + 0.1, 0.045, 0.09), ((RC - 0.1) / 2 + 0.05, y, 0), (0, 0, 0), enamel(0.25), 0.01)
            sector = [(0.0, 0.0)] + [(0.4 * math.cos(math.radians(a)), 0.4 * math.sin(math.radians(a)))
                                     for a in range(140, 221, 10)]
            geo.prism(sector, 0.07, (-0.02, y + 0.035, 0), (math.pi / 2, 0, 0), hazard(), 0.01, name="cweight")
            geo.cyl(0.025, 0.07, (RC, y + s * 0.03, 0), (0, 0, 0), dark_steel(), segs=10, axis='Y', name="pin")
    geo.cyl(0.045, 0.56, (O.x, YB, O.y), (0, 0, 0), dark_steel(), segs=14, axis='Y', name="shaft")
    # gear reducer + stand, motor + belt guard
    geo.box((0.32, 0.3, 0.36), (O.x + 0.02, YB, O.y - 0.04), (0, 0, 0), enamel(0.2), 0.03, name="gearbox")
    geo.box((0.34, 0.32, 0.05), (O.x + 0.02, YB, O.y + 0.13), (0, 0, 0), dark_steel(), 0.01)
    ibeam((O.x - 0.12, YB, Z0 + 0.12), (O.x - 0.12, YB, O.y - 0.22), 0.07, enamel())
    ibeam((O.x + 0.16, YB, Z0 + 0.12), (O.x + 0.16, YB, O.y - 0.22), 0.07, enamel())
    bolts(O.x + 0.02, YB - 0.152, O.y + 0.06, 'S')
    mx, my = 1.27, YB + 0.33
    geo.box((0.32, 0.3, 0.05), (mx, my, Z0 + 0.15), (0, 0, 0), dark_steel(), 0.006)
    geo.cyl(0.1, 0.3, (mx, my, Z0 + 0.28), (0, 0, 0), painted('5DAAA1'), segs=18, axis='X', bev=0.01, name="motor")
    for k in range(5):
        geo.cyl(0.108, 0.012, (mx - 0.11 + k * 0.055, my, Z0 + 0.28), (0, 0, 0), painted('5DAAA1'), segs=18,
                axis='X')
    kit.beam((mx - 0.1, my - 0.02, Z0 + 0.32), (O.x + 0.05, YB + 0.21, O.y + 0.02), 0.05, 0.14, painted('6C727B'),
             0.02, name="beltguard")
    # wellhead + polished rod + carrier bar + bridle
    wx = P.x - R
    geo.cyl(0.2, 0.04, (wx, YB, Z0 + 0.02), (0, 0, 0), conc('concrete_light'), segs=20)
    geo.cyl(0.08, 0.16, (wx, YB, Z0 + 0.12), (0, 0, 0), dark_steel(), segs=14)
    geo.cyl(0.1, 0.03, (wx, YB, Z0 + 0.2), (0, 0, 0), steel(), segs=14)
    geo.cyl(0.055, 0.24, (wx, YB, Z0 + 0.33), (0, 0, 0), enamel(0.2), segs=14)
    geo.cyl(0.035, 0.2, (wx, YB, Z0 + 0.32), (0, 0, 0), enamel(0.2), segs=12, axis='Y', name="tee")
    valve_wheel((wx, YB - 0.12, Z0 + 0.32), 0.05, 'Y')
    geo.cyl(0.04, 0.08, (wx, YB, Z0 + 0.49), (0, 0, 0), dark_steel(), segs=12, name="stuffingbox")
    rod = geo.group("rod", (wx, YB, 0.9))
    with geo.under(rod):
        geo.cyl(0.016, 0.7, (0, 0, -0.35), (0, 0, 0), M.get('metal', kind='steel', rust=0.0, rough=0.2), segs=8)
        geo.cyl(0.022, 0.22, (0, 0, 0), (0, 0, 0), dark_steel(), segs=10, axis='Y', name="carrier")
        geo.cyl(0.026, 0.04, (0, 0, 0.03), (0, 0, 0), dark_steel(), segs=8, name="clamp")
    bridles = []
    for s in (-1, 1):
        bridles.append(geo.tube([(wx, YB + s * 0.07, P.y), (wx, YB + s * 0.07, 0.9)], 0.008, dark_steel(), "bridle",
                                res=1, bevel_res=2))
    # flowline from the wellhead to the tank, on supports
    fl = [(wx, YB + 0.1, Z0 + 0.32), (wx, 0.2, Z0 + 0.32), (0.55, 0.2, Z0 + 0.32), (0.55, 0.62, Z0 + 0.32)]
    geo.pipe(fl, 0.03, dark_steel(), flange_mat=steel())
    for (px_, py_) in ((wx, 0.0), (-0.2, 0.2), (0.3, 0.2)):
        pipe_support(px_, py_, Z0 + 0.29, 0.1)
    # crude tank (back right): painted shell, enamel bands, ladder
    tank(0.95, 0.85, 0.42, 0.82, painted('9A968D', 0.2), z0=Z0, roof='cone', bands=2, band_mat=enamel())
    railing(circle_pts(0.95, 0.85, 0.36, Z0 + 0.82 + 0.05, -math.pi * 0.9, -0.1, 8), 0.09)
    caged_ladder(0.95 + 0.44 * math.cos(-2.1), 0.85 + 0.44 * math.sin(-2.1), Z0, Z0 + 0.9, 'S', 0.09, cage=False)
    geo.cyl(0.05, 0.06, (0.95, 0.85, Z0 + 0.82 + 0.11), (0, 0, 0), dark_steel(), segs=10)
    # drilling derrick (back left): thin galvanised lattice mast, crown block, monkey board, ladder
    dx_, dy_ = -0.78, 0.72
    stain(dx_, dy_, 0.34, 0.3, color='3A3530')
    dg = geo.group("derrick", (dx_, dy_, Z0), (0, 0, 0))
    with geo.under(dg):
        geo.box((0.84, 0.84, 0.08), (0, 0, 0.04), (0, 0, 0), conc('concrete_light'), 0.01)
        lattice(0.36, 0.11, 0.08, 3.3, (0.16, 0.34, 0.52, 0.7, 0.86), galv(), 0.045)
        geo.box((0.3, 0.3, 0.06), (0, 0, 3.33), (0, 0, 0), enamel(0.2), 0.008, name="crown")
        geo.cyl(0.07, 0.04, (0, 0, 3.41), (0, 0, 0), dark_steel(), segs=14, axis='X')
        zb = 0.08 + 3.22 * 0.7
        hw = 0.36 + (0.11 - 0.36) * 0.7
        geo.box((hw * 2 + 0.16, 0.2, 0.025), (0, -hw - 0.08, zb), (0, 0, 0), steel(), 0.003, name="monkeyboard")
        railing([(-hw - 0.08, -hw - 0.17, zb), (hw + 0.08, -hw - 0.17, zb)], 0.09)
        kit.ladder((0.0, -0.37, 0.08), (0.0, -0.17, 2.0), 0.1, galv())
        geo.cyl(0.06, 0.22, (0, 0, 0.19), (0, 0, 0), dark_steel(), segs=12, name="wellcap")
        geo.cyl(0.09, 0.03, (0, 0, 0.3), (0, 0, 0), enamel(0.2), segs=12)
        valve_wheel((0, -0.1, 0.24), 0.04, 'Y')
        # travelling block on a line from the crown
        geo.tube([(0, 0, 3.38), (0, 0, 1.25)], 0.006, dark_steel(), "drillline", res=1, bevel_res=2)
        geo.box((0.08, 0.06, 0.14), (0, 0, 1.2), (0, 0, 0), hazard(), 0.01, name="tblock")
    # pump control cabinet (front-left) with mark and status lamp
    geo.box((0.34, 0.18, 0.48), (-1.18, -1.2, Z0 + 0.24), (0, 0, 0), painted('8C9298'), 0.012, name="cabinet")
    geo.box((0.38, 0.22, 0.03), (-1.18, -1.2, Z0 + 0.495), (0, 0, 0), painted('6C727B'), 0.006)
    kit.mark(ctx, -1.2, -1.29, Z0 + 0.3, size=0.22)
    l_ok = lamp(-1.07, -1.2, Z0 + 0.51, 'ok', 'U', 0.03)
    conduit([(-1.05, -1.1, Z0 + 0.4), (-1.05, -1.0, Z0 + 0.06), (0.9, -1.0, Z0 + 0.06), (1.2, my - 0.1, Z0 + 0.2)])
    for (bx, by) in ((-0.4, -1.25), (0.2, -1.22)):
        geo.cyl(0.04, 0.22, (bx, by, Z0 + 0.11), (0, 0, 0), enamel(0.3, light=True), segs=10, name="bollard")
    # drums (front right)
    for i, (bx, by) in enumerate(((1.12, -1.15), (1.3, -1.05), (1.25, -1.28))):
        geo.cyl(0.075, 0.2, (bx, by, Z0 + 0.1), (0, 0, 0), painted('357F78' if i != 1 else '6C727B', 0.3), segs=14)
        geo.torus(0.076, 0.006, (bx, by, Z0 + 0.07), (0, 0, 0), dark_steel(), 14, 4)
        geo.torus(0.076, 0.006, (bx, by, Z0 + 0.14), (0, 0, 0), dark_steel(), 14, 4)

    def place(theta):
        ph, E, C = pose(theta)
        wb.rotation_euler = (0, -ph, 0)
        d = C - E
        a = math.atan2(-d.x, -d.y)
        for g in pitmen:
            g.location.x, g.location.z = E.x, E.y
            g.rotation_euler = (0, a, 0)
        cr.rotation_euler = (0, -theta, 0)
        zc = 0.9 - R * ph
        rod.location.z = zc
        for b in bridles:
            sp = b.data.splines[0]
            sp.points[1].co = (sp.points[1].co[0], sp.points[1].co[1], zc, 1.0)

    def anim(i, n):
        place(TH0 + 2 * math.pi * i / n)
        set_emit([l_ok], 1.0)

    def idle():
        place(TH0)
        set_emit([l_ok], 0.05)

    place(TH0)
    return dict(anim=anim, idle=idle)


# =============================================================================================== refinery
@building("refinery", frames=1, idle=True, h=2.5)
def refinery(ctx):
    rng = ctx.rng
    skirt(ctx)
    Z0 = pad(ctx, ties=0.0, stains=0.7)
    stain(-1.25, -1.25, 0.6, 0.5, color='3A3530')
    stain(1.0, -1.1, 0.7, 0.6, color='4A4540')
    # ------------------------------------------------------------------ pipe rack (enamel steel) along X
    RY0, RY1, RZ1, RZ2 = 0.26, 0.64, 0.72, 1.16
    bents = (-1.78, -0.92, -0.05, 0.85, 1.75)
    for bx in bents:
        for by in (RY0, RY1):
            ibeam((bx, by, Z0), (bx, by, RZ2 + 0.04), 0.075, enamel(0.25))
            geo.box((0.14, 0.14, 0.04), (bx, by, Z0 + 0.02), (0, 0, 0), conc('concrete_light'), 0.006)
        for z in (RZ1, RZ2):
            ibeam((bx, RY0 - 0.04, z), (bx, RY1 + 0.04, z), 0.07, enamel(0.25))
        bolts(bx, RY0 - 0.04, RZ1 - 0.07, 'S')
    for by in (RY0, RY1):
        ibeam((bents[0] - 0.08, by, RZ2 + 0.05), (bents[-1] + 0.08, by, RZ2 + 0.05), 0.06, enamel(0.25))
    pipes1 = [(0.32, 0.05, dark_steel()), (0.43, 0.035, enamel(0.2, light=True)), (0.52, 0.06, galv()),
              (0.6, 0.03, steel())]
    for (py, pr, pm) in pipes1:
        geo.pipe([(-1.95, py, RZ1 + 0.04 + pr), (1.95, py, RZ1 + 0.04 + pr)], pr, pm, flange_mat=dark_steel())
    pipes2 = [(0.35, 0.04, steel()), (0.58, 0.045, painted('8E8A80'))]
    for (py, pr, pm) in pipes2:
        geo.pipe([(-1.95, py, RZ2 + 0.08 + pr), (-1.3, py, RZ2 + 0.08 + pr), (0.4, py, RZ2 + 0.08 + pr),
                  (1.95, py, RZ2 + 0.08 + pr)], pr, pm, flange_mat=dark_steel())
    # fin-fan air cooler on the rack top
    fx0, fx1, fz = -1.15, 0.35, RZ2 + 0.2
    geo.box((fx1 - fx0, RY1 - RY0 + 0.1, 0.08), ((fx0 + fx1) / 2, (RY0 + RY1) / 2, fz), (0, 0, 0), galv(), 0.008,
            name="cooler")
    for k in range(3):
        cxf = fx0 + (fx1 - fx0) * (k + 0.5) / 3
        geo.cyl(0.19, 0.05, (cxf, (RY0 + RY1) / 2, fz + 0.06), (0, 0, 0), dark_steel(), segs=24, name="fanring")
        geo.cyl(0.17, 0.02, (cxf, (RY0 + RY1) / 2, fz + 0.07), (0, 0, 0), hole(), segs=24)
        for b in range(4):
            a = b * math.pi / 2 + k * 0.4
            geo.box((0.15, 0.04, 0.01), (cxf + 0.08 * math.cos(a), (RY0 + RY1) / 2 + 0.08 * math.sin(a), fz + 0.085),
                    (0.2, 0, a), steel(), 0.003)
        geo.cyl(0.03, 0.03, (cxf, (RY0 + RY1) / 2, fz + 0.09), (0, 0, 0), dark_steel(), segs=10)
    for s in (-1, 1):
        geo.box((fx1 - fx0, 0.05, 0.1), ((fx0 + fx1) / 2, (RY0 + RY1) / 2 + s * 0.26, fz - 0.06), (0, 0, 0),
                dark_steel(), 0.006, name="header")
    # ------------------------------------------------------------------ process columns (back)
    ca = column(-1.2, 1.25, 0.31, Z0, 3.12, galv(), rings=6)
    cb = column(-0.32, 1.45, 0.23, Z0, 2.42, galv(), rings=4)
    for (x, y, r, levels) in ((-1.2, 1.25, 0.31, (1.05, 1.95, 2.8)), (-0.32, 1.45, 0.23, (1.25, 2.1))):
        for z in levels:
            ring_platform(x, y, r, r + 0.17, z, -math.pi * 0.98, 0.25, steel(), rail_mat=enamel(0.2))
        caged_ladder(x + r + 0.06, y - 0.05, Z0 + 0.3, levels[-1], 'E', 0.09)
        for z in (0.6, 1.5):
            geo.cyl(0.045, 0.14, (x, y - r - 0.05, z), (0, 0, 0), steel(), segs=10, axis='Y', name="nozzle")
            geo.cyl(0.065, 0.02, (x, y - r - 0.12, z), (0, 0, 0), dark_steel(), segs=12, axis='Y')
    # vapour line from column A head to the cooler; reflux drop from column B
    geo.pipe([(ca[0], ca[1], ca[2] - 0.04), (ca[0], ca[1], ca[2] + 0.1), (-0.72, ca[1], ca[2] + 0.1),
              (-0.72, ca[1], fz + 0.02), (-0.72, RY1 + 0.08, fz + 0.02)], 0.055, galv(), flange_mat=dark_steel())
    geo.pipe([(cb[0] + 0.2, cb[1], 1.9), (0.1, cb[1], 1.9), (0.1, RY1, RZ2 + 0.12)], 0.035, steel(),
             flange_mat=dark_steel())
    relief = (ca[0] + 0.12, ca[1] + 0.05, ca[2] + 0.22)
    geo.cyl(0.025, 0.24, (relief[0], relief[1], ca[2] + 0.08), (0, 0, 0), dark_steel(), segs=8)
    # ------------------------------------------------------------------ fired heater (front left) + stack
    HX0, HX1, HY0, HY1 = -1.9, -0.72, -1.78, -0.74
    hcx, hcy = (HX0 + HX1) / 2, (HY0 + HY1) / 2
    for lx in (HX0 + 0.08, HX1 - 0.08):
        for ly in (HY0 + 0.08, HY1 - 0.08):
            ibeam((lx, ly, Z0), (lx, ly, 0.24), 0.08, dark_steel())
    geo.box((HX1 - HX0, HY1 - HY0, 0.04), (hcx, hcy, 0.24), (0, 0, 0), dark_steel(), 0.005)
    geo.box((HX1 - HX0 - 0.04, HY1 - HY0 - 0.04, 0.78), (hcx, hcy, 0.26 + 0.39), (0, 0, 0), painted('8F9499', 0.2),
            0.01, name="radiant")
    for lx in (HX0 + 0.02, hcx, HX1 - 0.02):
        ibeam((lx, HY0 + 0.0, 0.26), (lx, HY0 + 0.0, 1.04), 0.07, enamel(0.25))
    geo.box((HX1 - HX0, 0.04, 0.05), (hcx, HY0 - 0.01, 0.66), (0, 0, 0), enamel(0.25), 0.005)
    for lx in (HX0 + 0.3, hcx + 0.3):
        bolts(lx, HY0 - 0.03, 0.66, 'S')
    peep = glow('FF7A2A', 9.0, 'heater')
    for lx in (HX0 + 0.2, hcx - 0.22, hcx + 0.22, HX1 - 0.2):
        geo.cyl(0.04, 0.03, (lx, HY0 - 0.012, 0.42), (0, 0, 0), dark_steel(), segs=12, axis='Y')
        geo.cyl(0.026, 0.03, (lx, HY0 - 0.02, 0.42), (0, 0, 0), peep, segs=12, axis='Y', name="peep")
    burner = glow('FF8A3A', 5.0, 'burner')
    for k in range(3):
        bx = HX0 + 0.25 + k * 0.34
        geo.cyl(0.06, 0.05, (bx, hcy, 0.2), (0, 0, 0), dark_steel(), segs=12)
        geo.cyl(0.04, 0.02, (bx, hcy, 0.22), (0, 0, 0), burner, segs=12)
    geo.box((0.7, 0.55, 0.32), (hcx, hcy + 0.1, 1.04 + 0.16), (0, 0, 0), painted('8F9499', 0.2), 0.01,
            name="convection")
    geo.box((0.74, 0.59, 0.04), (hcx, hcy + 0.1, 1.38), (0, 0, 0), enamel(0.25), 0.005)
    stack = kit.round_stack(hcx, hcy + 0.1, 1.4, 1.55, 0.15, painted('6C727B', 0.2), rings=3)
    ring_platform(hcx, hcy + 0.1, 0.15, 0.3, 2.45, -math.pi, 0.0, steel(), rail_mat=enamel(0.2))
    caged_ladder(HX0 - 0.03, hcy - 0.2, Z0, 1.38, 'W', 0.09)
    railing([(HX0 + 0.02, HY0 + 0.05, 1.06), (HX0 + 0.02, HY1 - 0.05, 1.06), (HX1 - 0.02, HY1 - 0.05, 1.06)], 0.1,
            enamel(0.2))
    kit.mark(ctx, HX0 + 0.25, HY0 - 0.03, 0.88, size=0.26)
    l_ok = lamp(HX1 - 0.15, HY0 - 0.03, 0.88, 'ok', 'S')
    geo.pipe([(HX1 - 0.1, hcy + 0.3, 0.9), (HX1 + 0.2, hcy + 0.3, 0.9), (HX1 + 0.2, RY0 - 0.1, 0.9),
              (HX1 + 0.2, RY0 - 0.1, RZ1 + 0.1)], 0.04, steel(), flange_mat=dark_steel())
    # ------------------------------------------------------------------ tank farm (front right) inside a bund
    BX0, BY0, BX1, BY1 = -0.45, -1.94, 1.94, -0.32
    for (a, b) in (((BX0, BY0), (BX1, BY0)), ((BX1, BY0), (BX1, BY1)), ((BX1, BY1), (BX0, BY1)),
                   ((BX0, BY1), (BX0, BY0))):
        kit.beam((a[0], a[1], Z0 + 0.05), (b[0], b[1], Z0 + 0.05), 0.06, 0.1, conc('concrete_light', stains=0.3),
                 0.01, name="bund")
    t1 = tank(1.12, -1.1, 0.64, 0.95, painted('CFCBC2', 0.15), z0=Z0, roof='cone', bands=2, band_mat=enamel())
    t2 = tank(0.08, -1.32, 0.38, 0.72, painted('CFCBC2', 0.15), z0=Z0, roof='dome', bands=1, band_mat=enamel())
    # roof edge: a clean kick rim and a gauging hatch at the stair head (a post railing on the cone read as noise)
    geo.torus(0.645, 0.016, (1.12, -1.1, Z0 + 0.955), (0, 0, 0), galv(), 48, 6, name="roofrim")
    geo.box((0.12, 0.1, 0.05), (1.12 + 0.5 * math.cos(-1.5), -1.1 + 0.5 * math.sin(-1.5), Z0 + 1.01), (0, 0, -1.5),
            dark_steel(), 0.006, name="gaugehatch")
    for k in range(7):
        a = -2.55 + k * 0.17
        z = Z0 + 0.1 + k * 0.13
        geo.box((0.12, 0.05, 0.015), (1.12 + 0.68 * math.cos(a), -1.1 + 0.68 * math.sin(a), z), (0, 0, a + 1.57),
                steel(), 0.002, name="stair")
    geo.pipe([(0.08, -0.94, Z0 + 0.6), (0.08, -0.55, Z0 + 0.6), (0.08, RY0 - 0.06, RZ1 + 0.04)], 0.035, steel(),
             flange_mat=dark_steel())
    geo.pipe([(1.12, -0.46, Z0 + 0.3), (1.12, -0.2, Z0 + 0.3), (1.12, RY0 - 0.05, RZ1 + 0.05)], 0.04, steel(),
             flange_mat=dark_steel())
    # ------------------------------------------------------------------ exchangers + pumps (back right)
    for z in (Z0 + 0.25, Z0 + 0.62):
        geo.cyl(0.16, 1.05, (1.05, 1.4, z), (0, 0, 0), enamel(0.2), segs=20, axis='X', bev=0.01, name="exch")
        for ex in (0.52, 1.58):
            geo.cyl(0.19, 0.06, (ex, 1.4, z), (0, 0, 0), dark_steel(), segs=20, axis='X')
        geo.uvsphere(0.16, (1.6, 1.4, z), galv(), 16, 8, scale=(0.5, 1, 1))
    for sxp in (0.7, 1.4):
        geo.box((0.12, 0.3, 0.5), (sxp, 1.4, Z0 + 0.25), (0, 0, 0), steel(), 0.006)
    for (px_, py_) in ((0.55, 0.95), (1.25, 0.95)):
        geo.box((0.42, 0.2, 0.05), (px_, py_, Z0 + 0.025), (0, 0, 0), conc('concrete_light'), 0.005)
        geo.cyl(0.07, 0.18, (px_ - 0.08, py_, Z0 + 0.13), (0, 0, 0), painted('5DAAA1'), segs=14, axis='X')
        geo.cyl(0.08, 0.1, (px_ + 0.1, py_, Z0 + 0.13), (0, 0, 0), enamel(0.2), segs=14, axis='X')
        geo.pipe([(px_ + 0.1, py_, Z0 + 0.22), (px_ + 0.1, py_, RZ1 + 0.04)], 0.025, steel(), flange_mat=dark_steel())
    cable_tray((-0.6, 0.12, 0.5), (1.9, 0.12, 0.5))
    for (lx, lz) in ((0.85, 0.62),):
        lamp(lx, RY0 - 0.06, lz, 'ok', 'S')
    lt = kit.point_light((hcx, hcy, 0.1), 3.0, (1.0, 0.5, 0.2), 0.2)

    def anim(i, n):
        set_emit([peep, burner, l_ok], 1.0)
        lights_power([lt], 1.0)

    def idle():
        set_emit([peep, burner], 0.08)
        set_emit([l_ok], 0.05)
        lights_power([lt], 0.05)

    return dict(anim=anim, idle=idle, emit=[(stack[0], stack[1], stack[2], "process"),
                                            (relief[0], relief[1], relief[2], "steam"),
                                            (cb[0], cb[1], cb[2] + 0.05, "steam")])


# =============================================================================================== shipyard
def _hull(x0, x1, yc, zk, Bm, D0, open_u=0.42, open_z=0.45, mat_low=None, mat_top=None, rib_mat=None):
    """Lofted hull along X (bow at x0, stern at x1): plated stern, bow plated only below open_z with ribs above."""
    sec = [(0.0, 0.0), (0.38, 0.0), (0.64, 0.03), (0.83, 0.1), (0.94, 0.22), (0.99, 0.38), (1.0, 0.6), (1.0, 0.8),
           (1.0, 1.0)]
    N = 22
    verts, faces, idx = [], [], []
    stations = []
    for i in range(N + 1):
        u = i / N
        b = Bm * (math.sin(math.pi / 2 * min(1.0, u / 0.42)) ** 0.75)
        if u > 0.86:
            b *= 1 - 0.18 * ((u - 0.86) / 0.14) ** 2
        b = max(b, 0.03)
        k = min(1.0, u / 0.32)
        zkk = zk + 0.3 * max(0.0, (0.14 - u) / 0.14) ** 1.5
        dep = D0 + 0.14 * (1 - u) ** 2 + (zk - zkk)
        x = x0 + (x1 - x0) * u - 0.12 * max(0.0, (0.1 - u) / 0.1)
        ring = []
        for (yf, zf) in sec:
            yv = zf ** 0.85
            yy = (yv + (yf - yv) * k) * b
            ring.append((yy, zkk + zf * dep))
        stations.append((x, ring, u, zkk, dep))
    # full section loop: port side reversed + starboard (centre shared)
    M_ = len(sec)
    for (x, ring, u, zkk, dep) in stations:
        loop = [(-y, z) for (y, z) in reversed(ring[1:])] + [(0.0, ring[0][1])] + [(y, z) for (y, z) in ring[1:]]
        for (y, z) in loop:
            verts.append((x, yc + y, z))
    W = 2 * M_ - 1
    zf_loop = [s[1] for s in reversed(sec[1:])] + [0.0] + [s[1] for s in sec[1:]]
    for i in range(N):
        u = (i + 0.5) / N
        for j in range(W - 1):
            zf = (zf_loop[j] + zf_loop[j + 1]) / 2
            if u < open_u and zf > open_z:
                continue
            faces.append((i * W + j, i * W + j + 1, (i + 1) * W + j + 1, (i + 1) * W + j))
            idx.append(0 if zf < 0.42 else 1)
    faces.append(tuple(N * W + j for j in range(W)))
    idx.append(1)
    ob = geo.mesh(verts, faces, (0, 0, 0), (0, 0, 0), None, "hull", True, mats=[mat_low, mat_top], mat_idx=idx)
    geo.solidify(ob, 0.022, 0)
    geo.smooth_all(ob, 35)
    # ribs (frames) above the plating in the open bow, a sheer stringer and the stem post
    for i in range(1, N):
        x, ring, u, zkk, dep = stations[i]
        if u >= open_u:
            continue
        for s in (-1, 1):
            pts = [(x, yc + s * y, z) for (y, z) in ring if (z - zkk) / dep >= open_z - 0.08]
            if len(pts) >= 2:
                geo.tube(pts, 0.016, rib_mat, "rib", res=2, bevel_res=2)
    for s in (-1, 1):
        for zf in (1.0, 0.72):
            pts = []
            for (x, ring, u, zkk, dep) in stations:
                if u > open_u + 0.05:
                    break
                y = [yy for (yy, zz) in ring][sec.index(min(sec, key=lambda q: abs(q[1] - zf)))]
                pts.append((x, yc + s * y, zkk + zf * dep))
            geo.tube(pts, 0.014, rib_mat, "stringer", res=3, bevel_res=2)
    x, ring, u, zkk, dep = stations[0]
    geo.tube([(x + 0.1, yc, zk), (x + 0.02, yc, zkk), (x, yc, zkk + dep)], 0.02, rib_mat, "stem", res=3)
    return stations


@building("shipyard", frames=1, idle=True)
def shipyard(ctx):
    rng = ctx.rng
    skirt(ctx)
    Z0 = pad(ctx, ties=0.0, stains=0.8)
    # building berth: slightly raised slab with keel-block rails
    YC = -0.12
    geo.box((4.3, 1.5, 0.04), (-0.2, YC, Z0 + 0.02), (0, 0, 0), conc('concrete_light', stains=0.9), 0.008)
    stain(-0.4, YC, 1.6, 0.6, color='6E6A63')
    for s in (-1, 1):
        geo.box((4.2, 0.05, 0.03), (-0.2, YC + s * 0.62, Z0 + 0.055), (0, 0, 0), dark_steel(), 0.004, name="rail")
    X0, X1, ZK = -2.12, 1.62, Z0 + 0.3
    hull_low = enamel(0.2)
    hull_top = painted('8A8F94', 0.25)
    ribm = steel(0.1)
    stations = _hull(X0, X1, YC, ZK, 0.56, 0.84, 0.42, 0.45, hull_low, hull_top, ribm)
    # keel blocks + timber caps, bilge shores
    for k in range(9):
        x = X0 + 0.35 + k * 0.4
        geo.box((0.2, 0.34, 0.2), (x, YC, Z0 + 0.14), (0, 0, 0), conc('concrete_shade'), 0.01)
        geo.box((0.22, 0.3, 0.06), (x, YC, ZK - 0.03), (0, 0, 0), M.get('wood', tone='dark'), 0.006)
    for x in (-1.35, -0.55, 0.25, 1.05):
        for s in (-1, 1):
            kit.beam((x, YC + s * 0.95, Z0 + 0.04), (x, YC + s * 0.52, ZK + 0.22), 0.04, 0.04, enamel(0.3),
                     0.004, name="shore")
            geo.box((0.1, 0.1, 0.03), (x, YC + s * 0.95, Z0 + 0.055), (0, 0, 0), dark_steel(), 0.004)
    # stern deck (plated part) with hatches and a deckhouse frame
    deck_pts = []
    for (x, ring, u, zkk, dep) in stations:
        if u >= 0.42:
            deck_pts.append((x, ring[-1][0], zkk + dep))
    dv, dfz = [], []
    for (x, y, z) in deck_pts:
        dv += [(x, YC - y + 0.01, z - 0.02), (x, YC + y - 0.01, z - 0.02)]
    for i in range(len(deck_pts) - 1):
        dfz.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
    deck = geo.mesh(dv, dfz, (0, 0, 0), (0, 0, 0), painted('7E8389', 0.3), "deck")
    geo.solidify(deck, 0.02, 0)
    dz = deck_pts[0][2]
    for hx in (-0.35, 0.25):
        geo.box((0.4, 0.5, 0.06), (hx, YC, dz + 0.01), (0, 0, 0), hole(), 0.0)
        geo.box((0.44, 0.54, 0.05), (hx, YC, dz + 0.02), (0, 0, 0), painted('6C727B'), 0.004)
        geo.box((0.38, 0.48, 0.06), (hx, YC, dz + 0.02), (0, 0, 0), hole(), 0.0)
    dh_x0, dh_x1 = 0.82, 1.4
    geo.box((dh_x1 - dh_x0, 0.82, 0.32), ((dh_x0 + dh_x1) / 2, YC, dz + 0.16), (0, 0, 0), painted('9A9EA2', 0.2), 0.012,
            name="deckhouse")
    for k in range(4):
        geo.box((0.08, 0.02, 0.08), (dh_x0 + 0.1 + k * 0.13, YC - 0.415, dz + 0.22), (0, 0, 0), hole(), 0.0)
    for (cx_, cy_) in ((dh_x0 + 0.05, YC - 0.36), (dh_x0 + 0.05, YC + 0.36)):
        geo.box((0.03, 0.03, 0.3), (cx_, cy_, dz + 0.47), (0, 0, 0), ribm, 0.002)
    geo.box((0.5, 0.75, 0.025), ((dh_x0 + dh_x1) / 2, YC, dz + 0.33), (0, 0, 0), painted('7E8389', 0.3), 0.004)
    # scaffold along the north side
    for k in range(8):
        x = X0 + 0.5 + k * 0.42
        for yy in (YC + 0.72, YC + 0.92):
            geo.cyl(0.012, 1.3, (x, yy, Z0 + 0.65), (0, 0, 0), galv(), segs=6, bev=0)
    for z in (0.5, 0.92, 1.3):
        for yy in (YC + 0.72, YC + 0.92):
            geo.cyl(0.01, 3.1, (X0 + 0.5 + 1.47, yy, Z0 + z), (0, 0, 0), galv(), segs=6, axis='X', bev=0)
        kit.plank_deck(X0 + 0.48, X0 + 0.5 + 7 * 0.42, YC + 0.7, YC + 0.94, Z0 + z + 0.012, w=0.12, t=0.018,
                       along='X', seed=int(z * 10), tones=['grey', 'mid'])
    # tower crane (back right): galvanised lattice mast, slewed jib over the open bow
    mxc, myc, mz = 2.02, 1.92, 2.78
    mg = geo.group("crane", (mxc, myc, Z0), (0, 0, 0))
    with geo.under(mg):
        geo.box((0.6, 0.6, 0.14), (0, 0, 0.07), (0, 0, 0), conc('concrete_light'), 0.01)
        lattice(0.17, 0.17, 0.14, mz - Z0, (0.12, 0.25, 0.38, 0.51, 0.64, 0.77, 0.9), enamel(0.2), 0.035)
    tx, ty = -1.15, -0.05
    ang = math.atan2(ty - myc, tx - mxc)
    jl = math.hypot(tx - mxc, ty - myc) + 0.25
    jg = geo.group("jib", (mxc, myc, mz), (0, 0, ang))
    with geo.under(jg):
        geo.cyl(0.2, 0.1, (0, 0, 0.05), (0, 0, 0), dark_steel(), segs=20)
        geo.box((0.34, 0.26, 0.24), (0.1, -0.25, 0.2), (0, 0, 0), painted('5DAAA1', 0.15), 0.02, name="cab")
        geo.box((0.12, 0.22, 0.14), (0.25, -0.25, 0.22), (0, 0, 0), M.get('glass', tint='4F6E72'), 0.0)
        for s in (-1, 1):
            kit.beam((0.0, s * 0.1, 0.14), (jl, s * 0.06, 0.14), 0.03, 0.03, enamel(0.2), 0.003, name="chord")
        kit.beam((0.0, 0.0, 0.36), (jl - 0.1, 0.0, 0.22), 0.03, 0.03, enamel(0.2), 0.003, name="chord")
        nseg = int(jl / 0.22)
        for k in range(nseg):
            xa, xb = jl * k / nseg, jl * (k + 1) / nseg
            ztop = lambda x: 0.36 - 0.14 * x / jl
            for s in (-1, 1):
                kit.beam((xa, s * 0.08, 0.14), (xb, 0.0, ztop(xb)), 0.014, 0.014, enamel(0.2), 0.0, name="diag")
            kit.beam((xb, -0.08, 0.14), (xb, 0.08, 0.14), 0.014, 0.014, enamel(0.2), 0.0)
        # counter-jib with concrete counterweights + tower head and pendants
        for s in (-1, 1):
            kit.beam((0.0, s * 0.09, 0.14), (-0.62, s * 0.09, 0.14), 0.035, 0.035, enamel(0.2), 0.003)
        geo.box((0.55, 0.22, 0.02), (-0.33, 0, 0.16), (0, 0, 0), steel(), 0.002)
        for k in range(3):
            geo.box((0.09, 0.26, 0.2), (-0.48 + k * 0.1, 0, 0.27), (0, 0, 0), conc('concrete_light'), 0.01,
                    name="cweight")
        for s in (-1, 1):
            kit.beam((0.0, s * 0.08, 0.14), (0.0, 0.0, 0.7), 0.03, 0.03, enamel(0.2), 0.003)
        geo.tube([(0, 0, 0.7), (jl * 0.6, 0, 0.3)], 0.006, dark_steel(), "pendant", res=1, bevel_res=2)
        geo.tube([(0, 0, 0.7), (-0.55, 0, 0.18)], 0.006, dark_steel(), "pendant", res=1, bevel_res=2)
        # trolley + hook block (hazard) + hanging hull plate
        tr = jl - 0.55
        geo.box((0.16, 0.2, 0.06), (tr, 0, 0.1), (0, 0, 0), dark_steel(), 0.006)
        hz = 1.95 - mz
        for s in (-1, 1):
            geo.tube([(tr, s * 0.04, 0.08), (tr, s * 0.03, hz + 0.08)], 0.005, dark_steel(), "hoist", res=1,
                     bevel_res=2)
        geo.box((0.08, 0.09, 0.12), (tr, 0, hz + 0.02), (0, 0, 0), hazard(), 0.012, name="hookblock")
        for s in (-1, 1):
            geo.tube([(tr, 0, hz - 0.04), (tr + s * 0.25, 0.0, hz - 0.3)], 0.004, dark_steel(), "sling", res=1,
                     bevel_res=2)
        plate = geo.box((0.6, 0.28, 0.02), (tr, 0, hz - 0.31), (0.12, 0, 0), hull_top, 0.004, name="plate")
    # fabrication shed (back left): concrete half walls, corrugated monopitch roof, plate roll inside
    SX0, SX1, SY0, SY1 = -2.42, -0.95, 1.08, 2.42
    geo.box((SX1 - SX0, 0.1, 0.92), ((SX0 + SX1) / 2, SY1 - 0.05, Z0 + 0.46), (0, 0, 0), conc(ties=1.0), 0.01)
    geo.box((0.1, SY1 - SY0, 0.62), (SX0 + 0.05, (SY0 + SY1) / 2, Z0 + 0.31), (0, 0, 0), conc(ties=1.0), 0.01)
    for cx_ in (SX0 + 0.05, (SX0 + SX1) / 2, SX1 - 0.05):
        ibeam((cx_, SY0 + 0.05, Z0), (cx_, SY0 + 0.05, 0.86), 0.07, enamel(0.25))
    roof = geo.mesh([(SX0 - 0.06, SY0 - 0.12, 0.9), (SX1 + 0.06, SY0 - 0.12, 0.9), (SX1 + 0.06, SY1 + 0.04, 1.12),
                     (SX0 - 0.06, SY1 + 0.04, 1.12)], [(0, 1, 2, 3)], (0, 0, 0), (0, 0, 0),
                    corrugated('9AA0A6', 'X'), "shedroof")
    geo.solidify(roof, 0.025, 0)
    weld = glow('BFE3FF', 14.0, 'weld')
    geo.cyl(0.14, 0.5, (-1.95, SY0 + 0.35, Z0 + 0.3), (0, 0, 0), dark_steel(), segs=16, axis='X', name="rolls")
    geo.box((0.12, 0.3, 0.4), (-2.25, SY0 + 0.35, Z0 + 0.2), (0, 0, 0), enamel(0.2), 0.01)
    geo.box((0.12, 0.3, 0.4), (-1.65, SY0 + 0.35, Z0 + 0.2), (0, 0, 0), enamel(0.2), 0.01)
    for k in range(5):
        geo.box((0.7, 0.36, 0.022), (-1.35, SY0 + 0.6, Z0 + 0.012 + k * 0.024), (0, 0, rng.uniform(-0.05, 0.05)),
                steel(0.25), 0.003, name="plate")
    # welding spots on the hull (spark emitters) with glow
    w1 = (-1.25, YC - 0.5, ZK + 0.55)
    w2 = (0.55, YC - 0.58, ZK + 0.35)
    for (x, y, z) in (w1, w2):
        geo.uvsphere(0.022, (x, y, z), weld, 8, 4)
    lt1 = kit.point_light((w1[0], w1[1] - 0.06, w1[2]), 1.2, (0.75, 0.88, 1.0), 0.02)
    lt2 = kit.point_light((w2[0], w2[1] - 0.06, w2[2]), 1.2, (0.75, 0.88, 1.0), 0.02)
    # welder carts, gas bottles, plate stack, beams (front)
    for (cx_, cy_) in ((-1.1, YC - 1.05), (0.7, YC - 1.12)):
        geo.box((0.26, 0.16, 0.16), (cx_, cy_, Z0 + 0.14), (0, 0, 0), painted('5DAAA1', 0.25), 0.01, name="welder")
        for s in (-1, 1):
            geo.cyl(0.05, 0.025, (cx_ + s * 0.08, cy_ - 0.09, Z0 + 0.05), (0, 0, 0), rubber(), segs=12, axis='Y')
        geo.tube([(cx_ + 0.1, cy_ + 0.05, Z0 + 0.2), (cx_ + 0.3, cy_ + 0.35, Z0 + 0.1), (cx_ + 0.2, cy_ + 0.62,
                                                                                         Z0 + 0.25)],
                 0.008, rubber(), "lead", res=4)
    for k in range(5):
        gas_bottle(-0.55 + k * 0.08, -2.2, 0.034, 0.3, ('357F78', '6C727B', '357F78', '42464D', '6C727B')[k], Z0)
    geo.box((0.48, 0.12, 0.03), (-0.39, -2.2, Z0 + 0.22), (0, 0, 0), dark_steel(), 0.003)
    for k in range(7):
        geo.box((0.86, 0.5, 0.022), (1.6 + rng.uniform(-0.03, 0.03), -1.95, Z0 + 0.012 + k * 0.024),
                (0, 0, rng.uniform(-0.04, 0.04)), steel(0.2), 0.003, name="plate")
    for k in range(4):
        ibeam((0.15, -2.28 + k * 0.1, Z0 + 0.045), (1.05, -2.28 + k * 0.1, Z0 + 0.045), 0.08, painted('8E4433', 0.5))
    # site office (front left) with the Dawnhold mark
    ox, oy = -1.92, -1.96
    geo.box((0.84, 0.5, 0.5), (ox, oy, Z0 + 0.27), (0, 0, 0), corrugated('8C9298', 'X', 1.0), 0.01, name="office")
    geo.box((0.88, 0.54, 0.04), (ox, oy, Z0 + 0.54), (0, 0, 0), painted('6C727B'), 0.006)
    win(ox + 0.18, oy - 0.25, Z0 + 0.32, 0.2, 0.14, 'S', cols=2, rows=1)
    geo.box((0.14, 0.02, 0.32), (ox + 0.36, oy - 0.255, Z0 + 0.2), (0, 0, 0), painted('357F78'), 0.004)
    kit.mark(ctx, ox - 0.2, oy - 0.255, Z0 + 0.32, size=0.24)
    l_ok = lamp(ox - 0.36, oy - 0.25, Z0 + 0.45, 'ok', 'S', 0.026)

    def anim(i, n):
        set_emit([weld, l_ok], 1.0)
        lights_power([lt1, lt2], 1.0)

    def idle():
        set_emit([weld], 0.0)
        set_emit([l_ok], 0.05)
        lights_power([lt1, lt2], 0.0)

    return dict(anim=anim, idle=idle, emit=[(w1[0], w1[1], w1[2], "arc_sparks"), (w2[0], w2[1], w2[2], "arc_sparks")])


# =============================================================================================== market
@building("market")
def market(ctx):
    rng = ctx.rng
    skirt(ctx, color='7A7468')
    # paving: concrete flags in two tones
    n = 6
    for i in range(n):
        for j in range(n):
            x = -1.5 + (i + 0.5) * 3.0 / n
            y = -1.5 + (j + 0.5) * 3.0 / n
            tone = 'concrete_light' if (i + j) % 2 else 'concrete'
            geo.box((3.0 / n - 0.012, 3.0 / n - 0.012, 0.04), (x, y, 0.02), (0, 0, rng.uniform(-0.004, 0.004)),
                    conc(tone, stains=0.4), 0.006, name="flag")
    Z0 = 0.04
    # two umbrella shells (inverted pyramids on single columns) over the back stalls
    for (ux, uy) in ((-0.74, 0.62), (0.74, 0.62)):
        a, zr, zc = 0.64, 1.34, 1.14
        v = [(0, 0, zc), (-a, -a, zr), (a, -a, zr), (a, a, zr), (-a, a, zr)]
        f = [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 1)]
        sh = geo.mesh(v, f, (ux, uy, 0), (0, 0, 0), conc('concrete', ties=0.7, stains=0.9), "umbrella")
        geo.solidify(sh, 0.04, 0)
        for (p, q) in (((-a, -a), (a, -a)), ((a, -a), (a, a)), ((a, a), (-a, a)), ((-a, a), (-a, -a))):
            kit.beam((ux + p[0], uy + p[1], zr + 0.01), (ux + q[0], uy + q[1], zr + 0.01), 0.05, 0.06,
                     conc('concrete', stains=0.8), 0.006, name="edge")
        geo.cyl(0.08, zc, (ux, uy, zc / 2), (0, 0, 0), conc('concrete'), segs=16, r2=0.055, name="col")
        geo.cyl(0.05, 0.05, (ux, uy, zc + 0.03), (0, 0, 0), dark_steel(), segs=10, name="drain")
        # stall counters under the shell
        for (dx, dy) in ((-0.32, 0.0), (0.32, 0.0)):
            geo.box((0.48, 0.3, 0.32), (ux + dx, uy + dy - 0.18, Z0 + 0.16), (0, 0, 0), M.get('wood', tone='mid'),
                    0.01, name="counter")
            for k in range(3):
                kit.crate(ux + dx - 0.15 + k * 0.15, uy + dy - 0.2, 0.13, Z0 + 0.32, 0.0, seed=k + int(ux * 10),
                          tone='fresh', h=0.06)
        geo.box((2 * a - 0.04, 0.03, 0.1), (ux, uy - a - 0.025, zr - 0.04), (0, 0, 0), painted('357F78', 0.2), 0.004,
                name="fascia")
    # front open-air stalls: trestles + striped awnings + produce
    produce = [('A33A2B', 0.028, 'apples'), ('6E9A45', 0.045, 'greens'), ('A08458', 0.032, 'roots'),
               ('C9C5BA', 0.03, 'eggs'), ('7A3E22', 0.03, 'nuts')]
    stripes = [('D9CBA6', '5E8C86'), ('D9CBA6', '8A5A3B'), ('D9CBA6', '6F7F55')]
    for s_i, sx in enumerate((-0.98, 0.0, 0.98)):
        sy = -0.92
        wm = M.get('wood', tone='grey')
        geo.box((0.74, 0.36, 0.03), (sx, sy, Z0 + 0.36), (0, 0, 0), M.get('wood', tone='mid'), 0.006, name="table")
        for (lx, ly) in ((-0.33, -0.15), (0.33, -0.15), (-0.33, 0.15), (0.33, 0.15)):
            geo.box((0.025, 0.025, 0.36), (sx + lx, sy + ly, Z0 + 0.18), (0, 0, 0), dark_steel(), 0.003)
        # awning: alternating cloth strips on two poles, sloping to the front
        c1, c2 = stripes[s_i]
        # awning set back so the produce crates read in front of it from the oblique camera
        z_back, z_front, yb_, yf_ = 0.92, 0.76, sy + 0.34, sy - 0.01
        for k in range(8):
            x = sx - 0.4 + (k + 0.5) * 0.1
            cm = M.get('cloth', color=c1 if k % 2 == 0 else c2, dirt=0.25)
            ob = geo.mesh([(x - 0.05, yb_, z_back), (x + 0.05, yb_, z_back), (x + 0.05, yf_, z_front),
                           (x - 0.05, yf_, z_front)], [(0, 1, 2, 3)], (0, 0, 0), (0, 0, 0), cm, "awning")
            geo.solidify(ob, 0.008, 0)
            geo.box((0.1, 0.008, 0.06), (x, yf_ - 0.002, z_front - 0.03), (0, 0, 0), cm, 0.0, name="valance")
        for lx in (-0.4, 0.4):
            geo.cyl(0.014, z_back, (sx + lx, yb_, z_back / 2), (0, 0, 0), dark_steel(), segs=8)
            geo.cyl(0.012, z_front, (sx + lx, yf_, z_front / 2), (0, 0, 0), dark_steel(), segs=8)
        # produce in shallow crates
        for k in range(3):
            col_, r_, _ = produce[(s_i * 2 + k) % len(produce)]
            cx_ = sx - 0.22 + k * 0.22
            kit.crate(cx_, sy - 0.09, 0.18, Z0 + 0.375, rng.uniform(-0.06, 0.06), seed=60 + s_i * 3 + k, tone='fresh',
                      h=0.06)
            pm = M.get('plain', color=col_, rough=0.5)
            for q in range(7):
                geo.uvsphere(r_, (cx_ + rng.uniform(-0.06, 0.06), sy - 0.09 + rng.uniform(-0.06, 0.06),
                                  Z0 + 0.44 + rng.uniform(0, 0.02)), pm, 10, 5)
        for q in range(2):
            kit.sack(sx + rng.uniform(-0.3, 0.3), sy + 0.3, 0.1, Z0, rng.uniform(-0.4, 0.4), 'canvas', seed=70 + q)
    # clock post (centre) + scale
    geo.cyl(0.045, 1.0, (0.0, -0.2, Z0 + 0.5), (0, 0, 0), conc('concrete'), segs=12)
    geo.cyl(0.13, 0.05, (0.0, -0.24, Z0 + 1.08), (0, 0, 0), dark_steel(), segs=24, axis='Y', name="clock")
    geo.cyl(0.11, 0.02, (0.0, -0.27, Z0 + 1.08), (0, 0, 0), insulator(), segs=24, axis='Y')
    geo.box((0.012, 0.01, 0.08), (0.0, -0.282, Z0 + 1.11), (0, 0, 0), ink(), 0.0)
    geo.box((0.06, 0.01, 0.012), (0.025, -0.282, Z0 + 1.08), (0, 0, 0), ink(), 0.0)
    geo.box((0.2, 0.2, 0.04), (0.0, -0.2, Z0 + 0.02), (0, 0, 0), conc('concrete_shade'), 0.006)
    # planter with the Dawnhold mark (front-left)
    geo.box((0.46, 0.24, 0.22), (-1.18, -1.32, Z0 + 0.11), (0, 0, 0), conc('concrete', ties=1.0), 0.012, name="planter")
    geo.box((0.4, 0.18, 0.02), (-1.18, -1.32, Z0 + 0.215), (0, 0, 0), M.get('soil', tone='soil'), 0.0)
    for k in range(3):
        geo.rock(0.09, (-1.32 + k * 0.13, -1.32, Z0 + 0.25), M.get('foliage', color='leaf'), seed=80 + k, squash=0.8,
                 rough=0.5, flat_bottom=False)
    kit.mark(ctx, -1.18, -1.44, Z0 + 0.12, size=0.2)
    # handcart + barrels (front right corner)
    geo.box((0.3, 0.2, 0.12), (1.2, -1.36, Z0 + 0.16), (0, 0, 0), M.get('wood', tone='grey'), 0.008, name="cart")
    for s in (-1, 1):
        geo.cyl(0.08, 0.02, (1.2, -1.36 + s * 0.11, Z0 + 0.08), (0, 0, 0), rubber(), segs=14, axis='Y')
    kit.barrel(1.35, -1.1, 0.06, 0.16, Z0, seed=81, tone='mid')
    return {}
