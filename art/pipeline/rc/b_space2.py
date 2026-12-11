"""Space expansion buildings, round 2 (arcs 10-13), era IV space alloys (ART_DIRECTION 6.7): ceramic panels with
flush seams, anodised titanium, gold foil, carbon composite, solar cells; emissive status strips in category
colours; no rivets; clean, with dust in recesses tinted by the world (Moon, Mars, Venus deck, Ceres).

Frame budgets (6.13): 2 x 2 machines 16 frames at 12 fps, 3 x 3 machines 24 at 12, 4 x 4 16 at 12, 5 x 5 and up
12 at 10.  On 4 x 4 and larger only a compact part moves and the idle frame changes nothing outside it, so pack.py
can ship a static body plus an `overlay`.  Solid masses stay at or under 2.25 cells; thin parts (<= 0.75 cell
wide) may reach the source height."""
import math

from mathutils import Vector

from . import geo, kit
from . import mat as M
from .registry import building
from .b_arc4 import F, LAMP, glow, hazard, set_emit, skirt, lamp, railing, circle_pts, lattice
from .b_arc5 import frost
from .b_space import cer, cer_shade, ti, ti_dark, comp, foil, cat_strip, strip, deck

# skirt / recess dust per world (arc): Moon, Mars, Venus cloud-city deck, Ceres
DUST = {10: '75716A', 11: '84482E', 12: 'A39C86', 13: '2A2825'}
PLASMA = '8FB8FF'


def noglint(ob):
    """Hide a small bright emitter from glossy rays: a flickering weld glinting in far-off bevels would spread
    the frame-to-frame difference (and break pack.py's static body + overlay split)."""
    ob.visible_glossy = False
    return ob


def mli():
    """Smooth satin gold insulation wrap for large surfaces (crinkled foil reads as gravel at game scale)."""
    return M.get('plain', color='C9A03A', rough=0.42, metal=0.75)


def tiplate():
    """Titanium plate stock, satin (a full metal plate mirrors the dark sky and reads as a black slab)."""
    return M.get('plain', color='A7AEB9', rough=0.5, metal=0.35)


# =============================================================================================== local helpers
def wskirt(ctx):
    return skirt(ctx, color=DUST.get(int(ctx.spec.get("arc") or 10), '6E685E'))


def dust(ctx, x, y, rx, ry=None, z=0.085):
    """Dust drift in a recess, tinted by the world."""
    return kit.ground_patch(x, y, rx, ry or rx, color=DUST.get(int(ctx.spec.get("arc") or 10), '6E685E'), z=z,
                            edge=0.5)


def turn(g, axis, ang):
    """Set a group's rotation about one axis relative to its built pose."""
    if "_r0" not in g:
        g["_r0"] = list(g.rotation_euler)
    r = list(g["_r0"])
    r["xyz".index(axis)] += ang
    g.rotation_euler = r


def shift(g, dx=0.0, dy=0.0, dz=0.0):
    """Set a group's offset relative to its built position."""
    if "_l0" not in g:
        g["_l0"] = list(g.location)
    l0 = g["_l0"]
    g.location = (l0[0] + dx, l0[1] + dy, l0[2] + dz)


def rotor(loc, r=0.1, blades=3, mat=None, rot=(0, 0, 0), name="rotor"):
    """Blade set (local Z axis) as a group: spin it with turn(g, 'z', a)."""
    g = geo.group(name, loc, rot)
    with geo.under(g):
        for b in range(blades):
            a = b * 2 * math.pi / blades
            geo.box((r, r * 0.3, 0.008), (r / 2 * math.cos(a), r / 2 * math.sin(a), 0), (0.3, 0, a),
                    mat or ti_dark(), 0.0, name="blade")
        geo.cyl(r * 0.22, 0.03, (0, 0, 0), (0, 0, 0), comp(), segs=10, name="hub")
    return g


def ring_x(x, y, z, R, r, mat, segs=32):
    """Hoop around an X-axis tube."""
    return geo.torus(R, r, (x, y, z), (0, math.pi / 2, 0), mat, segs, 6, name="hoop")


def ring_y(x, y, z, R, r, mat, segs=32):
    """Hoop around a Y-axis tube."""
    return geo.torus(R, r, (x, y, z), (math.pi / 2, 0, 0), mat, segs, 6, name="hoop")


def porthole(x, y, z, r, lit=None, facing='S'):
    """Round window with a titanium bezel on a south (or east) face."""
    if facing == 'S':
        geo.cyl(r, 0.02, (x, y - 0.01, z), (0, 0, 0), lit or M.get('glass', tint='2E4446', trans=0.0), segs=16,
                axis='Y', name="port")
        geo.torus(r + 0.006, 0.012, (x, y - 0.018, z), (math.pi / 2, 0, 0), ti(), 16, 4)
    else:
        geo.cyl(r, 0.02, (x + 0.01, y, z), (0, 0, 0), lit or M.get('glass', tint='2E4446', trans=0.0), segs=16,
                axis='X', name="port")
        geo.torus(r + 0.006, 0.012, (x + 0.018, y, z), (0, math.pi / 2, 0), ti(), 16, 4)


def radiator(x, y, z0, w, h, along='X', mat=None):
    """Heat-rejection panel: thin ceramic fin with dark seams and a titanium edge frame."""
    m = mat or M.get('ceramic', tone='DAD7CF', seams=0.12)
    if along == 'X':
        geo.box((w, 0.035, h), (x, y, z0 + h / 2), (0, 0, 0), m, 0.006, name="radiator")
        geo.box((w + 0.03, 0.05, 0.03), (x, y, z0 + h), (0, 0, 0), ti(), 0.004)
    else:
        geo.box((0.035, w, h), (x, y, z0 + h / 2), (0, 0, 0), m, 0.006, name="radiator")
        geo.box((0.05, w + 0.03, 0.03), (x, y, z0 + h), (0, 0, 0), ti(), 0.004)


def truss(p0, p1, s=0.14, mat=None, w=0.018, bay=None):
    """Square lattice girder between two points (horizontal, along X or Y, or vertical)."""
    m = mat or ti()
    a, b = Vector(p0), Vector(p1)
    L = (b - a).length
    d = (b - a).normalized()
    u = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
    v = d.cross(u).normalized()
    u = v.cross(d).normalized()
    hs = s / 2
    cs = [(sv, su) for sv in (-1, 1) for su in (-1, 1)]
    for (sv, su) in cs:
        o = v * sv * hs + u * su * hs
        kit.beam(tuple(a + o), tuple(b + o), w, w, m, 0.0, name="chord")
    n = max(1, int(round(L / (bay or s * 1.6))))
    faces = [((-1, -1), (-1, 1)), ((1, -1), (1, 1)), ((-1, 1), (1, 1)), ((-1, -1), (1, -1))]
    for k in range(n):
        p = a + d * (L * k / n)
        q = a + d * (L * (k + 1) / n)
        for fi, (c0, c1) in enumerate(faces):
            if k % 2:
                c0, c1 = c1, c0
            o0 = v * c0[0] * hs + u * c0[1] * hs
            o1 = v * c1[0] * hs + u * c1[1] * hs
            kit.beam(tuple(p + o0), tuple(q + o1), w * 0.8, w * 0.8, m, 0.0, name="brace")


def tbot(loc, rot=0.0, cargo=None, name="tbot"):
    """Original terraform bot: squat ceramic hauler, four ducted fans, belly clamps (optional cargo).
    Returns (group, rotor groups, status material)."""
    g = geo.group(name, loc, (0, 0, rot))
    rotors = []
    st = glow(PLASMA, 3.0, 'tbot_strip')
    with geo.under(g):
        geo.box((0.62, 0.46, 0.18), (0, 0, 0.2), (0, 0, 0), cer(0.2), 0.05, name="body")
        geo.box((0.4, 0.3, 0.02), (0, 0.02, 0.3), (0, 0, 0), foil(), 0.006, name="topfoil")
        geo.box((0.2, 0.03, 0.06), (0, -0.235, 0.22), (0, 0, 0), M.get('glass', tint='22333A', trans=0.0), 0.006)
        geo.box((0.34, 0.012, 0.016), (0, -0.236, 0.15), (0, 0, 0), st, 0.0, name="strip")
        for sx in (-1, 1):
            for sy in (-1, 1):
                ex, ey = sx * 0.43, sy * 0.3
                kit.beam((sx * 0.25, sy * 0.15, 0.2), (ex, ey, 0.22), 0.05, 0.035, ti_dark(), 0.004, name="arm")
                geo.torus(0.14, 0.026, (ex, ey, 0.22), (0, 0, 0), cer(0.0), 24, 6, name="duct")
                rotors.append(rotor((ex, ey, 0.225), 0.12, 3, ti_dark()))
            geo.box((0.62, 0.035, 0.03), (0, sx * 0.21, 0.015), (0, 0, 0), ti(), 0.004, name="skid")
            for sy in (-1, 1):
                kit.beam((sy * 0.22, sx * 0.21, 0.02), (sy * 0.18, sx * 0.17, 0.12), 0.02, 0.02, ti(), 0.0)
            geo.box((0.5, 0.03, 0.04), (0, sx * 0.17, 0.09), (0, 0, 0), ti_dark(), 0.004, name="clamp")
        if cargo == 'crate':
            geo.box((0.42, 0.3, 0.12), (0, 0, 0.07), (0, 0, 0), comp(), 0.01, name="cargo")
            geo.box((0.3, 0.2, 0.01), (0, 0, 0.135), (0, 0, 0), foil(), 0.0)
        elif cargo == 'tube':
            geo.cyl(0.11, 0.48, (0, 0, 0.08), (0, 0, 0), cer(0.25), segs=16, axis='X', name="cargo")
    return g, rotors, st


def mech(loc, rot=0.0, s=1.0, name="mech", wreck=False):
    """Original walker: wide armoured pod with a visor, two digitigrade legs, shoulder coil launcher."""
    g = geo.group(name, loc, (0, 0, rot))
    visor = glow('9FD8FF', 3.0, 'visor')
    shell = cer(0.15) if not wreck else M.get('ceramic', tone='8F8B84', seams=0.15, dust=0.4)
    with geo.under(g):
        for sx in (-1, 1):
            hx = sx * 0.2 * s
            geo.box((0.12 * s, 0.2 * s, 0.07 * s), (hx, 0.02 * s, 0.03 * s), (0, 0, 0), ti_dark(), 0.01, name="foot")
            kit.beam((hx, 0.04 * s, 0.06 * s), (hx, 0.14 * s, 0.42 * s), 0.08 * s, 0.07 * s, ti(), 0.008,
                     name="shin")
            kit.beam((hx, 0.14 * s, 0.42 * s), (hx, -0.04 * s, 0.78 * s), 0.1 * s, 0.09 * s, comp(), 0.008,
                     name="thigh")
            geo.cyl(0.06 * s, 0.1 * s, (hx, 0.14 * s, 0.42 * s), (0, 0, 0), ti_dark(), segs=12, axis='X')
        geo.box((0.44 * s, 0.22 * s, 0.12 * s), (0, -0.02 * s, 0.82 * s), (0, 0, 0), ti_dark(), 0.02, name="hip")
        geo.box((0.6 * s, 0.46 * s, 0.38 * s), (0, 0.0, 1.08 * s), (0, 0, 0), shell, 0.06, name="pod",
                taper=(0.85, 0.9))
        geo.box((0.36 * s, 0.03 * s, 0.07 * s), (0, -0.235 * s, 1.14 * s), (0, 0, 0), visor, 0.01, name="visor")
        geo.box((0.3 * s, 0.24 * s, 0.03 * s), (0, 0.02 * s, 1.28 * s), (0, 0, 0), foil(), 0.006)
        # shoulder coil launcher (right) and a sensor mast (left)
        geo.box((0.14 * s, 0.4 * s, 0.14 * s), (0.38 * s, 0.0, 1.16 * s), (0, 0, 0), ti(), 0.02, name="coilgun")
        for k in range(4):
            geo.cyl(0.075 * s, 0.025 * s, (0.38 * s, (-0.16 + k * 0.1) * s, 1.16 * s), (0, 0, 0), comp(), segs=12,
                    axis='Y')
        geo.cyl(0.012 * s, 0.22 * s, (-0.22 * s, 0.12 * s, 1.36 * s), (0, 0, 0), ti(), segs=6)
        geo.box((0.1 * s, 0.4 * s, 0.1 * s), (-0.36 * s, 0.02 * s, 1.06 * s), (0, 0, 0), comp(), 0.02,
                name="arm")
    return g, visor


# =============================================================================================== terraform bay (10)
@building("terraform_bay", frames=F(12), fps=10, idle=True)
def terraform_bay(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # service hall along the north edge: three bot bays, solar roof, mast with beacon
    geo.box((5.6, 1.1, 0.95), (0, 2.3, Z0 + 0.475), (0, 0, 0), cer(0.5), 0.03, name="hall")
    geo.box((5.7, 1.2, 0.06), (0, 2.3, Z0 + 0.98), (0, 0, 0), ti_dark(), 0.01, name="roof")
    for x in (-1.85, 0.0, 1.85):
        geo.box((1.6, 0.95, 0.03), (x, 2.3, Z0 + 1.025), (0, 0, 0), M.get('solar', cell=0.08), 0.004, name="pv")
        geo.box((1.2, 0.06, 0.66), (x, 1.75, Z0 + 0.34), (0, 0, 0), comp(), 0.006, name="baydoor")
        geo.box((1.32, 0.05, 0.05), (x, 1.735, Z0 + 0.7), (0, 0, 0), ti(), 0.006)
        strip(x, 1.72, Z0 + 0.8, 0.9, st, 'S', 0.025)
        dust(ctx, x, 1.55, 0.6, 0.18)
    geo.cyl(0.035, 1.5, (2.55, 2.55, Z0 + 1.0 + 0.75), (0, 0, 0), ti(), segs=8, name="mast")
    geo.cyl(0.12, 0.02, (2.55, 2.55, Z0 + 2.2), (0, 0, 0), ti_dark(), segs=16)
    beacon = lamp(2.55, 2.55, Z0 + 2.26, 'power', 'U', 0.04)
    # six docking cradles, five bots parked, one hovering (the moving part)
    ring = glow(PLASMA, 2.0, 'cradle_ring')
    pads = [(x, y) for y in (0.55, -1.35) for x in (-1.85, 0.0, 1.85)]
    hover = None
    cargos = ['crate', None, 'tube', 'tube', 'crate', None]
    for k, (px, py) in enumerate(pads):
        geo.cyl(0.66, 0.03, (px, py, Z0 + 0.015), (0, 0, 0), ti_dark(), segs=40, name="cradle")
        geo.annulus((px, py), 0.52, 0.56, 0, 2 * math.pi, Z0 + 0.032, 40, ring, "ring")
        for sx in (-1, 1):
            geo.box((0.06, 0.06, 0.32), (px + sx * 0.5, py + 0.58, Z0 + 0.16), (0, 0, 0), ti(), 0.008, name="charger")
            geo.box((0.12, 0.08, 0.06), (px + sx * 0.5, py + 0.58, Z0 + 0.34), (0, 0, 0), cer(0.0), 0.01)
        if k == 5:
            hover = tbot((px, py, Z0 + 0.52), 0.0, None, "tbot_hover")
        else:
            tbot((px, py, Z0 + 0.03), 0.0, cargos[k], "tbot")
    hg, hrot, hst = hover
    # control kiosk with the mark (front left), deck-edge strip
    geo.box((0.6, 0.42, 0.42), (-2.4, -2.45, Z0 + 0.21), (0, 0, 0), cer(0.25), 0.03, name="kiosk")
    geo.box((0.4, 0.02, 0.12), (-2.32, -2.67, Z0 + 0.3), (0, 0, 0), M.get('glass', tint='2E4446', trans=0.0), 0.0)
    kit.mark(ctx, -2.55, -2.67, Z0 + 0.12, size=0.24)
    strip(0.8, -2.97, Z0 - 0.03, 2.6, st, 'S', 0.02)

    def anim(i, n):
        t = i / n
        shift(hg, dz=0.07 * math.sin(2 * math.pi * t))
        for r in hrot:
            turn(r, 'z', t * 4 * math.pi / 3 * 2)

    def idle():
        shift(hg, dz=-0.49)
        for r in hrot:
            turn(r, 'z', 0.0)

    return dict(anim=anim, idle=idle)


# =============================================================================================== heavy fabricator (10)
@building("heavy_fabricator", frames=F(12), fps=10, idle=True)
def heavy_fabricator(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # fabrication hall (back): open bay onto the rolling mill, lit roof light, vents
    geo.box((4.8, 1.45, 1.5), (0, 1.7, Z0 + 0.75), (0, 0, 0), cer(0.5), 0.03, name="hall")
    geo.box((4.9, 1.55, 0.07), (0, 1.7, Z0 + 1.535), (0, 0, 0), ti_dark(), 0.01, name="roof")
    for y in (1.35, 1.7, 2.05):
        geo.box((3.2, 0.1, 0.03), (0, y, Z0 + 1.575), (0, 0, 0), glow('E8EEF4', 1.0, 'rooflight'), 0.004)
    for x in (-1.85, 1.85):
        geo.box((0.4, 0.4, 0.18), (x, 2.0, Z0 + 1.66), (0, 0, 0), cer(0.0), 0.02, name="vent")
        geo.box((0.32, 0.32, 0.01), (x, 2.0, Z0 + 1.755), (0, 0, 0), comp(), 0.0)
    geo.box((2.4, 0.06, 1.12), (0.3, 0.955, Z0 + 0.56), (0, 0, 0), comp(), 0.006, name="bay")
    geo.box((2.52, 0.06, 0.06), (0.3, 0.94, Z0 + 1.15), (0, 0, 0), ti(), 0.006)
    strip(-1.6, 0.93, Z0 + 1.25, 1.0, st, 'S', 0.03)
    # three-roll plate bender in the bay mouth: a hull plate half curled
    for x in (-0.65, 1.25):
        geo.box((0.18, 0.55, 0.8), (x, 0.65, Z0 + 0.4), (0, 0, 0), ti_dark(), 0.02, name="housing")
    geo.cyl(0.15, 1.75, (0.3, 0.65, Z0 + 0.62), (0, 0, 0), ti(), segs=20, axis='X', name="roll")
    for dy in (-0.2, 0.2):
        geo.cyl(0.11, 1.75, (0.3, 0.65 + dy, Z0 + 0.3), (0, 0, 0), ti(), segs=16, axis='X', name="roll")
    R, cy, cz = 0.5, 0.65, Z0 + 0.95
    vs, fs, seg = [], [], 14
    for k in range(seg + 1):
        a = -math.pi / 2 + 0.25 + k * (math.pi * 1.05) / seg
        for x in (-0.45, 1.05):
            vs.append((x, cy + R * math.cos(a), cz + R * math.sin(a)))
    for k in range(seg):
        fs.append((2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2))
    pl = geo.mesh(vs, fs, (0, 0, 0), (0, 0, 0), tiplate(),
                  "plate", smooth=True)
    geo.solidify(pl, 0.025, 0)
    geo.box((1.5, 0.5, 0.025), (0.3, 0.12, Z0 + 0.4), (0, 0, 0), tiplate(), 0.004, name="flatplate")
    # turning rolls + seam welder (front): a tube segment turns while the head welds its seam (the moving part)
    TX, TY, TZ, TR = -0.45, -1.1, Z0 + 0.62, 0.5
    for x in (TX - 0.55, TX + 0.55):
        geo.box((0.3, 0.95, 0.08), (x, TY, Z0 + 0.04), (0, 0, 0), ti_dark(), 0.02, name="rollbase")
    tube_g = geo.group("tube", (TX, TY, TZ))
    with geo.under(tube_g):
        geo.cyl(TR, 1.45, (0, 0, 0), (0, 0, 0), cer(0.2), segs=36, axis='X', caps=False, name="segment")
        geo.cyl(TR - 0.04, 1.44, (0, 0, 0), (0, 0, 0), comp(), segs=36, axis='X', caps=False, name="inner")
        for x in (-0.72, 0.72):
            ring_x(x, 0, 0, TR - 0.02, 0.03, ti(), 36)
        for k in range(4):
            a = k * math.pi / 2 + math.pi / 4
            geo.box((1.42, 0.03, 0.012), (0, (TR + 0.004) * math.cos(a), (TR + 0.004) * math.sin(a)), (a, 0, 0),
                    ti_dark(), 0.0, name="seam")
    rolls = []
    for x in (TX - 0.55, TX + 0.55):
        for sy in (-1, 1):
            rg = geo.group("troll", (x, TY + sy * 0.36, Z0 + 0.15))
            with geo.under(rg):
                geo.cyl(0.1, 0.16, (0, 0, 0), (0, 0, 0), comp(), segs=16, axis='X')
                geo.box((0.17, 0.02, 0.17), (0, 0, 0), (0, 0, 0), hazard(), 0.0)
            rolls.append(rg)
    # welding portal over the segment: thin legs, bridge, head with a plasma glow
    for x in (TX - 1.0, TX + 1.0):
        geo.box((0.07, 0.07, 1.6), (x, TY + 0.62, Z0 + 0.8), (0, 0, 0), ti(), 0.006, name="portal_leg")
    geo.box((2.1, 0.14, 0.12), (TX, TY + 0.62, Z0 + 1.6), (0, 0, 0), cer(0.25), 0.02, name="portal")
    kit.beam((TX + 0.1, TY + 0.62, Z0 + 1.55), (TX + 0.1, TY + 0.2, Z0 + 1.2), 0.06, 0.06, ti_dark(), 0.006)
    geo.box((0.12, 0.12, 0.1), (TX + 0.1, TY + 0.12, Z0 + 1.17), (0, 0, 0), ti_dark(), 0.01, name="head")
    weld = glow('BFE3FF', 10.0, 'weld')
    noglint(geo.uvsphere(0.045, (TX + 0.1, TY + 0.04, TZ + TR + 0.02), weld, 10, 6, name="arc"))
    # finished hull sections stacked (front right), tube segments waiting for bots
    for k in range(3):
        r = 0.62 - k * 0.02
        ob = geo.mesh([(1.25 + 0.5 * dx, -1.2 + r * math.cos(a), Z0 + 0.05 + k * 0.08 + r * (1 - math.sin(a)) * 0.4)
                       for a in [math.pi / 2 - 0.9 + 1.8 * j / 10 for j in range(11)] for dx in (-1, 1)],
                      [(2 * j, 2 * j + 1, 2 * j + 3, 2 * j + 2) for j in range(10)], (0, 0, 0), (0, 0, 0),
                      tiplate(), "hullsection", smooth=True)
        geo.solidify(ob, 0.025, 0)
    for k, x in enumerate((1.6, 2.1)):
        geo.cyl(0.28, 0.5, (x, -0.3, Z0 + 0.28), (0, 0, 0), cer(0.2), segs=24, axis='Y', caps=False, name="seg")
        geo.cyl(0.25, 0.49, (x, -0.3, Z0 + 0.28), (0, 0, 0), comp(), segs=24, axis='Y', caps=False)
        ring_y(x, -0.55, Z0 + 0.28, 0.28, 0.02, foil(), 24)
    # control desk with the mark (front left)
    geo.box((0.6, 0.4, 0.36), (-1.95, -2.05, Z0 + 0.18), (0, 0, 0), cer(0.25), 0.03, name="desk")
    geo.box((0.46, 0.2, 0.02), (-1.95, -2.02, Z0 + 0.37), (0, 0, 0), glow('8FB8FF', 1.5, 'screen'), 0.0)
    kit.mark(ctx, -2.05, -2.26, Z0 + 0.12, size=0.24)

    def anim(i, n):
        t = i / n
        turn(tube_g, 'x', t * math.pi / 2)
        for rg in rolls:
            turn(rg, 'x', -t * math.pi * 2)
        set_emit([weld], 0.75 + 0.25 * math.sin(2 * math.pi * 3 * t))

    def idle():
        turn(tube_g, 'x', 0.0)
        for rg in rolls:
            turn(rg, 'x', 0.0)
        set_emit([weld], 0.0)

    return dict(anim=anim, idle=idle, emit=[(TX + 0.1, TY + 0.04, TZ + TR, "arc_sparks"),
                                            (-1.85, 2.0, Z0 + 1.8, "vent_vapour")])


# =============================================================================================== lunar slipway (10)
def _hull_ship(x0, x1, z, r, plated_to):
    """Original lunar hauler under construction along X: engine bells (west), hex ring frames on a spine,
    plating from the stern to `plated_to`, plated bow with a cockpit band (east)."""
    shell = cer(0.25)
    geo.box((x1 - x0, 0.1, 0.1), ((x0 + x1) / 2, 0, z), (0, 0, 0), ti_dark(), 0.01, name="spine")
    # engine section: three bells and a thrust frame
    for (dy, dz) in ((0.0, 0.14), (-0.2, -0.1), (0.2, -0.1)):
        kit.lathe([(0.04, 0.0), (0.13, 0.2), (0.15, 0.24)], 20, ti_dark(), (x0 + 0.05, dy, z + dz),
                  (0, -math.pi / 2, 0), name="bell", close=False)
    geo.cyl(r * 0.9, 0.2, (x0 + 0.15, 0, z), (0, 0, 0), comp(), segs=6, axis='X', name="thrustframe")
    xs = [x for x in [x0 + 0.3 + k * 0.5 for k in range(int((x1 - x0 - 1.4) / 0.5) + 1)] if x > plated_to + 0.05]
    hexv = [(r * math.cos(k * math.pi / 3), r * math.sin(k * math.pi / 3)) for k in range(6)]
    for x in xs:
        for k in range(6):
            (ya, za), (yb, zb) = hexv[k], hexv[(k + 1) % 6]
            kit.beam((x, ya, z + za), (x, yb, z + zb), 0.04, 0.04, ti(), 0.0, name="frame")
    # plating (stern part), stringers over the open part
    ps = x0 + 0.25
    geo.cyl(r, plated_to - ps, ((ps + plated_to) / 2, 0, z), (math.pi / 6, 0, 0), shell, segs=6, axis='X',
            name="plating")
    geo.box((0.6, 0.5, 0.03), ((ps + plated_to) / 2 - 0.3, 0, z + r * 0.87 + 0.01), (0, 0, 0), foil(), 0.004)
    for (yv, zv) in hexv:
        kit.beam((plated_to, yv, z + zv), (x1 - 1.2, yv, z + zv), 0.035, 0.035, ti(), 0.0, name="stringer")
    # bow: plated, cockpit band, nose cone
    geo.cyl(r, 0.8, (x1 - 0.8, 0, z), (math.pi / 6, 0, 0), shell, segs=6, axis='X', name="bow")
    geo.box((0.3, 0.02, 0.08), (x1 - 0.75, -r * 0.87 - 0.005, z + 0.12), (0, 0, 0),
            M.get('glass', tint='22333A', trans=0.0), 0.0, name="cockpit")
    geo.cyl(r, 0.4, (x1 - 0.2, 0, z), (math.pi / 6, 0, 0), shell, segs=6, r2=r * 0.35, axis='X', name="nose")


@building("lunar_slipway")
def lunar_slipway(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # slip: composite trough with two rails, six cradles
    geo.box((9.4, 1.9, 0.04), (0, 0, Z0 + 0.02), (0, 0, 0), comp(), 0.006, name="trough")
    for y in (-0.72, 0.72):
        geo.box((9.3, 0.08, 0.05), (0, y, Z0 + 0.065), (0, 0, 0), ti(), 0.006, name="rail")
    for x in (-3.3, -2.0, -0.7, 0.6, 1.9, 3.2):
        geo.box((0.24, 1.7, 0.12), (x, 0, Z0 + 0.1), (0, 0, 0), ti_dark(), 0.02, name="cradle")
        for sy in (-1, 1):
            kit.beam((x, sy * 0.78, Z0 + 0.15), (x, sy * 0.36, Z0 + 0.48), 0.1, 0.08, ti_dark(), 0.01)
    _hull_ship(-4.1, 3.9, Z0 + 0.72, 0.46, -0.9)
    # portal gantry over the open frames (thin; reaches the 1.5-cell source height)
    GX = 1.25
    for sy in (-1, 1):
        for dx in (-0.25, 0.25):
            kit.beam((GX + dx, sy * 1.45, Z0 + 0.06), (GX, sy * 1.3, Z0 + 1.42), 0.07, 0.07, ti(), 0.006,
                     name="gleg")
        geo.box((0.7, 0.3, 0.1), (GX, sy * 1.45, Z0 + 0.05), (0, 0, 0), ti_dark(), 0.01, name="bogie")
    geo.box((0.18, 2.9, 0.12), (GX, 0, Z0 + 1.42), (0, 0, 0), cer(0.25), 0.02, name="bridge")
    geo.box((0.3, 0.3, 0.1), (GX, 0.35, Z0 + 1.33), (0, 0, 0), ti_dark(), 0.02, name="trolley")
    geo.box((0.5, 0.36, 0.025), (GX, 0.35, Z0 + 1.25), (0.12, 0, 0), tiplate(), 0.004, name="plate")
    strip(GX, -1.47, Z0 + 1.4, 0.15, st, 'S', 0.05)
    # staging (north): plate stacks, a spare bell, foil tanks; floodlight posts along the south edge
    for k, x in enumerate((-3.6, -2.6)):
        for j in range(4):
            geo.box((0.8, 0.6, 0.025), (x, 2.2, Z0 + 0.02 + j * 0.035), (0, 0, 0.03 * j),
                    tiplate(), 0.004, name="plates")
    geo.box((0.5, 0.5, 0.25), (-1.3, 2.25, Z0 + 0.125), (0, 0, 0), ti_dark(), 0.02)
    kit.lathe([(0.05, 0.0), (0.18, 0.3), (0.22, 0.36)], 24, ti_dark(), (-1.3, 2.25, Z0 + 0.25), (0, 0, 0),
              name="sparebell", close=False)
    for k, x in enumerate((0.2, 0.9, 1.6)):
        geo.cyl(0.24, 0.9, (x, 2.3, Z0 + 0.26), (0, 0, 0), mli(), segs=20, axis='Y', name="tank")
        for y in (1.9, 2.7):
            ring_y(x, y, Z0 + 0.26, 0.245, 0.02, ti(), 20)
    for k in range(3):
        cx, cy = 3.0 + (k % 2) * 0.5, 2.1 + (k // 2) * 0.5
        geo.box((0.42, 0.42, 0.3), (cx, cy, Z0 + 0.15), (0, 0, 0), comp() if k % 2 else cer(0.25), 0.02,
                name="container")
        geo.box((0.3, 0.3, 0.01), (cx, cy, Z0 + 0.305), (0, 0, 0), foil(), 0.0)
    for x in (-3.0, 0.0, 3.0):
        geo.cyl(0.025, 1.3, (x, -1.55, Z0 + 0.65), (0, 0, 0), ti(), segs=8, name="lightpost")
        geo.box((0.2, 0.08, 0.06), (x, -1.52, Z0 + 1.32), (0.5, 0, 0), ti_dark(), 0.01)
        lamp(x, -1.57, Z0 + 1.28, 'cool', 'S', 0.03)
    # control cabin with the mark (front left)
    geo.box((1.0, 0.7, 0.55), (-4.2, -2.35, Z0 + 0.275), (0, 0, 0), cer(0.25), 0.04, name="cabin")
    geo.box((0.6, 0.02, 0.16), (-4.05, -2.71, Z0 + 0.38), (0, 0, 0), glow('CFE2F2', 1.2, 'cabinwin'), 0.0)
    kit.mark(ctx, -4.5, -2.71, Z0 + 0.14, size=0.26)
    strip(2.5, -2.97, Z0 - 0.03, 3.0, st, 'S', 0.02)
    return {}


# =============================================================================================== tube terminal (10)
@building("tube_terminal", frames=1, idle=True)
def tube_terminal(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # station drum with a lit window band and a low dome
    SX, SY, SR = -1.15, 0.55, 1.3
    geo.cyl(SR, 1.25, (SX, SY, Z0 + 0.625), (0, 0, 0), cer(0.3), segs=48, name="station")
    geo.uvsphere(SR, (SX, SY, Z0 + 1.25), cer(0.3), 48, 16, scale=(1, 1, 0.32), cut_below=0.0, name="dome")
    geo.cyl(SR + 0.01, 0.12, (SX, SY, Z0 + 0.95), (0, 0, 0), glow('CFE2F2', 1.4, 'band'), segs=48, name="windows")
    for k in range(16):
        a = k * 2 * math.pi / 16
        geo.box((0.04, 0.05, 0.14), (SX + (SR + 0.015) * math.cos(a), SY + (SR + 0.015) * math.sin(a), Z0 + 0.95),
                (0, 0, a), ti(), 0.0)
    geo.torus(SR + 0.01, 0.02, (SX, SY, Z0 + 0.4), (0, 0, 0), st, 48, 4, name="drumstrip")
    # the transit tube leaves east on pylons, portal ring at the station
    TZ, TR = Z0 + 0.95, 0.42
    geo.cyl(TR, 3.2, (1.45, SY, TZ), (0, 0, 0), cer(0.5), segs=32, axis='X', name="tube")
    cap = glow('CFE2F2', 2.0, 'capsule')
    geo.box((3.1, 0.12, 0.02), (1.5, SY - 0.02, TZ + TR), (0, 0, 0), cap, 0.0)
    for x in (0.4, 1.0, 1.6, 2.2, 2.8):
        ring_x(x, SY, TZ, TR + 0.012, 0.025, ti(), 32)
    for x in (0.95, 2.35):
        for sy in (-1, 1):
            kit.beam((x, SY + sy * 0.5, Z0), (x, SY + sy * 0.18, TZ - 0.3), 0.08, 0.08, ti_dark(), 0.008)
        geo.box((0.16, 0.5, 0.08), (x, SY, TZ - 0.34), (0, 0, 0), ti_dark(), 0.01)
    ring_x(0.1, SY, TZ, TR + 0.12, 0.07, ti(), 40)
    ring_x(0.1, SY, TZ, TR + 0.12, 0.02, glow(PLASMA, 3.0, 'portal'), 40)
    ring_x(2.98, SY, TZ, TR + 0.06, 0.05, ti_dark(), 40)
    # link beacon mast on the dome (thin, to the source height)
    geo.cyl(0.035, 1.4, (SX, SY, Z0 + 2.3), (0, 0, 0), ti(), segs=8, name="linkmast")
    geo.torus(0.16, 0.015, (SX, SY, Z0 + 2.75), (0, 0, 0), ti(), 20, 4)
    geo.torus(0.1, 0.012, (SX, SY, Z0 + 2.88), (0, 0, 0), ti(), 16, 4)
    beacon = lamp(SX, SY, Z0 + 3.0, 'power', 'U', 0.04)
    # loading bay (south of the station): two hoppers, a belt port; segments staged for the bots (front right)
    geo.box((1.4, 0.7, 0.45), (-1.1, -1.05, Z0 + 0.225), (0, 0, 0), cer(0.25), 0.03, name="loadbay")
    for x in (-1.5, -0.7):
        kit.lathe([(0.05, 0.0), (0.22, 0.22), (0.0, 0.22)], 4, ti_dark(), (x, -1.1, Z0 + 0.45), (0, 0, math.pi / 4),
                  name="hopper", smooth=False)
    geo.box((0.5, 0.06, 0.24), (-0.6, -1.42, Z0 + 0.16), (0, 0, 0), comp(), 0.006, name="beltport")
    for k in range(3):
        geo.cyl(0.32, 0.6, (1.3 + (k % 2) * 0.75, -1.4 - (k // 2) * 0.75, Z0 + 0.32), (0, 0, 0), cer(0.5), segs=24,
                axis='Y', caps=False, name="segment")
        geo.cyl(0.29, 0.59, (1.3 + (k % 2) * 0.75, -1.4 - (k // 2) * 0.75, Z0 + 0.32), (0, 0, 0), comp(), segs=24,
                axis='Y', caps=False)
    # vestibule with the mark (front left)
    geo.box((0.7, 0.5, 0.5), (-2.35, -1.95, Z0 + 0.25), (0, 0, 0), cer(0.25), 0.04, name="vestibule")
    geo.box((0.3, 0.02, 0.36), (-2.2, -2.21, Z0 + 0.2), (0, 0, 0), comp(), 0.0)
    kit.mark(ctx, -2.5, -2.21, Z0 + 0.12, size=0.24)
    strip(1.0, -2.97, Z0 - 0.03, 2.6, st, 'S', 0.02)
    return dict(idle=lambda: set_emit([beacon, cap], 0.15))


# =============================================================================================== Mars helpers (11)
def regolith(tone='8E5C48'):
    """Bagged / bermed Martian regolith (stone shader in the Mars ground tone)."""
    return M.get('stone', tone='red', moss=0.0)


def sintered(tone='9A6A52'):
    """Sintered regolith paving tiles."""
    return M.get('ceramic', tone=tone, seams=0.5, dust=0.3)


def clear_pane(tint='CFE3D6', opacity=0.18):
    """Greenhouse glazing that lets sunlight through to the crops: a transparent BSDF (shadow rays pass, unlike
    refractive glass, which leaves everything under a vault in shade) mixed with a tinted gloss that rises
    toward grazing angles."""
    import bpy
    key = "clearpane_%s_%s" % (tint, opacity)
    m = bpy.data.materials.get(key)
    if m is not None:
        return m
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    c = M.col(tint)
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    tr.inputs['Color'].default_value = c
    gl = nt.nodes.new('ShaderNodeBsdfPrincipled')
    gl.inputs['Base Color'].default_value = c
    gl.inputs['Roughness'].default_value = 0.12
    lw = nt.nodes.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.3
    ma = nt.nodes.new('ShaderNodeMath')
    ma.operation = 'MULTIPLY_ADD'
    ma.inputs[1].default_value = 0.45
    ma.inputs[2].default_value = opacity
    ma.use_clamp = True
    nt.links.new(lw.outputs['Fresnel'], ma.inputs[0])
    mix = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(ma.outputs[0], mix.inputs['Fac'])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(gl.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs['Surface'])
    return m


def arc_y(x, y, z, R, r, mat, segs=24, name="rib"):
    """Half hoop (above z) around a Y-axis vault: no part below the deck."""
    pts = [(x + R * math.cos(math.pi * k / segs), y, z + R * math.sin(math.pi * k / segs)) for k in range(segs + 1)]
    return geo.tube(pts, r, mat, name, res=1, bevel_res=2)


def vault(x, y0, y1, r, z, mat, segs=20, name="vault"):
    """Half-cylinder shell along Y (open bottom) from y0 to y1, springing at height z."""
    vs, fs = [], []
    for k in range(segs + 1):
        a = math.pi * k / segs
        for y in (y0, y1):
            vs.append((x + r * math.cos(a), y, z + r * math.sin(a)))
    for k in range(segs):
        fs.append((2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1))
    ob = geo.mesh(vs, fs, (0, 0, 0), (0, 0, 0), mat, name, smooth=True)
    geo.solidify(ob, 0.02, 0)
    return ob


def half_disc(x, y, z, r, t, mat, segs=20, name="endwall"):
    """Semicircular wall facing south (thickness t toward -y) standing at (x, y, z)."""
    pts = [(r * math.cos(math.pi * k / segs), r * math.sin(math.pi * k / segs)) for k in range(segs + 1)]
    return geo.prism(pts, t, (x, y, z), (math.pi / 2, 0, 0), mat, 0.006, name)


def ball_tank(x, y, z, r, mat, legs=4, leg_mat=None):
    """Spherical tank on titanium legs (era IV)."""
    geo.uvsphere(r, (x, y, z), mat, 28, 14, name="balltank")
    geo.torus(r * 1.01, 0.014, (x, y, z), (0, 0, 0), leg_mat or ti(), 28, 4)
    for k in range(legs):
        a = math.pi / 4 + k * 2 * math.pi / legs
        lx, ly = x + r * 0.9 * math.cos(a), y + r * 0.9 * math.sin(a)
        kit.beam((lx * 1.0, ly, 0.08), (lx, ly, z), 0.05, 0.05, leg_mat or ti(), 0.004, name="leg")


def pv(x, y, z, w, d, tilt=0.0, rotz=0.0):
    """Ground solar table on a post."""
    geo.cyl(0.03, z, (x, y, z / 2), (0, 0, 0), ti(), segs=8)
    g = geo.group("pv", (x, y, z), (tilt, 0, rotz))
    with geo.under(g):
        geo.box((w + 0.04, d + 0.04, 0.02), (0, 0, -0.012), (0, 0, 0), ti(), 0.004)
        geo.box((w, d, 0.012), (0, 0, 0.002), (0, 0, 0), M.get('solar', cell=0.08), 0.0, name="panel")
    return g


def kiosk(ctx, x, y, Z0, w=0.55, d=0.4, h=0.42, screen=True):
    """Small ceramic control kiosk carrying the Dawnhold mark on its south face (front left)."""
    geo.box((w, d, h), (x, y, Z0 + h / 2), (0, 0, 0), cer(0.25), 0.03, name="kiosk")
    if screen:
        geo.box((w * 0.6, 0.02, h * 0.28), (x + w * 0.1, y - d / 2 - 0.006, Z0 + h * 0.68), (0, 0, 0),
                M.get('glass', tint='2E4446', trans=0.0), 0.0)
    kit.mark(ctx, x - w * 0.2, y - d / 2 - 0.01, Z0 + h * 0.28, size=min(0.24, w * 0.45))


# =============================================================================================== pressurised habitat (11)
@building("surface_habitat", frames=1, idle=True)
def surface_habitat(ctx):
    wskirt(ctx)
    geo.box((4.9, 4.9, 0.06), (0, 0, 0.03), (0, 0, 0), sintered(), 0.01, name="pad")
    Z0 = 0.06
    st = cat_strip(ctx)
    lit = glow('F2E3C4', 1.6, 'habwin')
    # regolith-covered dome: bagged courses over a pressure shell, a lit oculus
    DX, DY, R, S = 0.0, 0.35, 1.95, 0.74
    geo.uvsphere(R, (DX, DY, Z0), regolith(), 48, 20, scale=(1, 1, S), cut_below=0.0, name="dome")
    bags = M.get('plaster', tone='clay', cracks=0.2)
    for k in range(1, 7):
        zz = R * S * k / 7.4
        rr = R * math.sqrt(max(0.0, 1 - (zz / (R * S)) ** 2))
        geo.torus(rr + 0.015, 0.045, (DX, DY, Z0 + zz), (0, 0, 0), bags, 64, 6, name="bagcourse")
    top = Z0 + R * S
    geo.torus(0.36, 0.05, (DX, DY, top - 0.02), (0, 0, 0), ti(), 32, 6, name="oculus")
    geo.cyl(0.33, 0.03, (DX, DY, top - 0.01), (0, 0, 0), lit, segs=32, name="skylight")
    # airlock tunnels S, E, W with hatches and ports
    for (ax, ay, rot) in ((DX, DY - R - 0.15, 0.0), (DX + R + 0.15, DY, math.pi / 2), (DX - R - 0.15, DY,
                                                                                         -math.pi / 2)):
        g = geo.group("airlock", (ax, ay, Z0), (0, 0, rot))
        with geo.under(g):
            geo.cyl(0.32, 0.8, (0, 0.18, 0.32), (0, 0, 0), cer(0.25), segs=24, axis='Y', name="tunnel")
            for yy in (-0.2, 0.3):
                ring_y(0, yy, 0.32, 0.33, 0.025, ti(), 24)
            geo.cyl(0.25, 0.03, (0, -0.225, 0.3), (0, 0, 0), ti_dark(), segs=24, axis='Y', name="hatch")
            geo.box((0.34, 0.06, 0.08), (0, 0.18, 0.05), (0, 0, 0), ti_dark(), 0.01)
            geo.box((0.3, 0.012, 0.025), (0, -0.25, 0.08), (0, 0, 0), st, 0.0)
    for (px, pz) in ((-1.1, 0.5), (1.1, 0.5), (-0.45, 0.95), (0.45, 0.95)):
        yy = DY - math.sqrt(max(0.0, R * R - px * px - (pz / S) ** 2)) - 0.02
        porthole(px, yy, Z0 + pz, 0.09, lit)
    # comms mast + dish on the dome shoulder, ground solar tables (north east), parked rover (front right)
    geo.cyl(0.03, 0.9, (1.0, 1.1, Z0 + 1.1), (0, 0, 0), ti(), segs=8, name="mast")
    kit.lathe([(0.0, 0.0), (0.12, 0.03), (0.2, 0.08)], 20, cer(0.0), (1.0, 1.1, Z0 + 1.5), (0.7, 0, 0.6),
              name="dish", close=False)
    lamp(1.0, 1.1, Z0 + 1.58, 'ok', 'U', 0.03)
    for (x, y) in ((1.85, 2.0), (1.85, 1.35)):
        pv(x, y, 0.35, 0.9, 0.5, 0.35, 0.0)
    rv = geo.group("rover", (1.6, -1.75, Z0), (0, 0, 0.25))
    with geo.under(rv):
        geo.box((0.7, 0.36, 0.22), (0, 0, 0.24), (0, 0, 0), cer(0.15), 0.06, name="rover")
        geo.box((0.18, 0.3, 0.1), (0.27, 0, 0.32), (0, 0, 0), M.get('glass', tint='22333A', trans=0.0), 0.02)
        for wx in (-0.26, 0.0, 0.26):
            for sy in (-1, 1):
                geo.cyl(0.09, 0.07, (wx, sy * 0.2, 0.09), (0, 0, 0), M.get('rubber'), segs=14, axis='Y')
    # respawn beacon by the south lock, marker plinth with the mark (front left)
    geo.cyl(0.03, 0.5, (-0.55, -1.95, Z0 + 0.25), (0, 0, 0), ti(), segs=8)
    respawn = lamp(-0.55, -1.95, Z0 + 0.53, 'ok', 'U', 0.04)
    geo.box((0.5, 0.2, 0.26), (-1.95, -2.2, Z0 + 0.13), (0, 0, 0), cer(0.25), 0.02, name="plinth")
    kit.mark(ctx, -2.05, -2.31, Z0 + 0.13, size=0.24)
    dust(ctx, 0.0, -1.85, 0.5, 0.3, Z0 + 0.003)

    def idle():
        set_emit([lit, respawn], 0.1)

    return dict(idle=idle)


# =============================================================================================== atmosphere compressor (11)
@building("atmo_compressor", frames=F(16), fps=12, idle=True)
def atmo_compressor(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # intake tower: louvred filter drum, cowl, fan (the moving part)
    IX, IY = -0.3, 0.3
    geo.cyl(0.3, 0.86, (IX, IY, Z0 + 0.43), (0, 0, 0), cer(0.3), segs=32, name="intake")
    for k in range(6):
        geo.torus(0.305, 0.018, (IX, IY, Z0 + 0.16 + k * 0.1), (0, 0, 0), ti_dark(), 32, 4, name="louvre")
    geo.torus(0.3, 0.035, (IX, IY, Z0 + 0.88), (0, 0, 0), ti(), 32, 6, name="cowl")
    geo.cyl(0.27, 0.02, (IX, IY, Z0 + 0.8), (0, 0, 0), comp(), segs=32)
    fan = rotor((IX, IY, Z0 + 0.84), 0.26, 5, ti(), name="fan")
    for a in (0.0, math.pi / 2):
        geo.box((0.58, 0.02, 0.02), (IX, IY, Z0 + 0.9), (0, 0, a), ti_dark(), 0.0, name="grille")
    # extractor A-frame head with a service hoist over the intake
    for x in (IX - 0.55, IX + 0.55):
        kit.beam((x, IY + 0.45, Z0), (IX, IY + 0.42, Z0 + 1.4), 0.05, 0.05, ti(), 0.004, name="aleg")
    kit.beam((IX, IY + 0.42, Z0 + 1.4), (IX, IY, Z0 + 1.36), 0.04, 0.04, ti_dark(), 0.004)
    geo.box((0.08, 0.08, 0.06), (IX, IY, Z0 + 1.32), (0, 0, 0), ti_dark(), 0.01)
    # compressor skid with fins (front right), cryo tank (back right)
    geo.box((0.7, 0.46, 0.42), (0.45, -0.4, Z0 + 0.21), (0, 0, 0), cer(0.25), 0.03, name="compressor")
    for k in range(5):
        geo.box((0.6, 0.012, 0.08), (0.45, -0.52 + k * 0.06, Z0 + 0.46), (0, 0, 0), ti(), 0.0, name="fin")
    strip(0.45, -0.635, Z0 + 0.3, 0.4, st, 'S', 0.02)
    geo.cyl(0.17, 0.74, (0.5, 0.55, Z0 + 0.26), (0, 0, 0), frost(), segs=24, axis='X', name="cryotank")
    for x in (0.25, 0.75):
        ring_x(x, 0.55, Z0 + 0.26, 0.175, 0.015, ti(), 24)
        geo.box((0.06, 0.3, 0.1), (x, 0.55, Z0 + 0.05), (0, 0, 0), ti_dark(), 0.01)
    geo.tube([(IX + 0.3, IY - 0.1, Z0 + 0.25), (0.1, -0.2, Z0 + 0.25)], 0.04, ti(), "duct")
    geo.tube([(0.6, -0.17, Z0 + 0.35), (0.6, 0.2, Z0 + 0.35), (0.6, 0.38, Z0 + 0.3)], 0.025, ti(), "pipe")
    geo.cyl(0.05, 0.5, (0.85, -0.05, Z0 + 0.25), (0, 0, 0), ti_dark(), segs=12, name="exhaust")
    l_ok = lamp(0.15, -0.635, Z0 + 0.32, 'ok', 'S', 0.024)
    geo.box((0.3, 0.12, 0.18), (-0.7, -0.78, Z0 + 0.09), (0, 0, 0), cer(0.25), 0.02, name="plinth")
    kit.mark(ctx, -0.72, -0.845, Z0 + 0.09, size=0.2)

    def anim(i, n):
        turn(fan, 'z', (i / n) * 2 * math.pi / 5 * 2)
        set_emit([st, l_ok], 1.0)

    def idle():
        turn(fan, 'z', 0.0)
        set_emit([st, l_ok], 0.1)

    return dict(anim=anim, idle=idle, emit=[(0.85, -0.05, Z0 + 0.52, "vent_vapour")])


# =============================================================================================== ISRU plant (11)
@building("isru_plant", frames=F(24), fps=12, idle=True)
def isru_plant(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # Sabatier reactor (foil-wrapped, catalyst port glowing) on saddles
    geo.cyl(0.22, 1.0, (-0.45, 0.9, Z0 + 0.4), (0, 0, 0), mli(), segs=24, axis='X', name="sabatier")
    for x in (-0.95, 0.05):
        geo.uvsphere(0.22, (x, 0.9, Z0 + 0.4), ti(), 20, 10, scale=(0.4, 1, 1), name="head")
    for x in (-0.75, -0.15):
        geo.box((0.1, 0.4, 0.2), (x, 0.9, Z0 + 0.1), (0, 0, 0), ti_dark(), 0.01, name="saddle")
    cat = glow('FF9A4A', 5.0, 'catalyst')
    geo.cyl(0.06, 0.02, (-0.45, 0.67, Z0 + 0.42), (0, 0, 0), cat, segs=16, axis='Y', name="catport")
    geo.torus(0.07, 0.012, (-0.45, 0.66, Z0 + 0.42), (math.pi / 2, 0, 0), ti(), 16, 4)
    # electrolysis stack (back right): plate stack with a plasma line
    geo.box((0.6, 0.4, 0.5), (0.8, 0.95, Z0 + 0.25), (0, 0, 0), ti_dark(), 0.02, name="stack")
    for k in range(11):
        geo.box((0.025, 0.42, 0.42), (0.55 + k * 0.05, 0.95, Z0 + 0.25), (0, 0, 0),
                cer(0.0) if k % 2 else comp(), 0.0, name="cell")
    elec = glow(PLASMA, 3.0, 'electrolysis')
    geo.box((0.5, 0.02, 0.03), (0.8, 0.74, Z0 + 0.46), (0, 0, 0), elec, 0.0)
    # perchlorate column (thin, tall), ice melter hopper (west)
    geo.cyl(0.12, 1.95, (-1.15, 0.2, Z0 + 0.975), (0, 0, 0), cer(0.25), segs=20, name="column")
    for z in (0.5, 1.0, 1.5):
        geo.torus(0.125, 0.015, (-1.15, 0.2, Z0 + z), (0, 0, 0), ti(), 20, 4)
    geo.uvsphere(0.12, (-1.15, 0.2, Z0 + 1.95), cer(0.25), 16, 8, scale=(1, 1, 0.6), cut_below=0.0)
    geo.cyl(0.26, 0.36, (-0.95, -0.5, Z0 + 0.18), (0, 0, 0), ti(), segs=24, name="melter")
    kit.lathe([(0.1, 0.0), (0.36, 0.3), (0.0, 0.3)], 4, cer(0.25), (-0.95, -0.5, Z0 + 0.36), (0, 0, math.pi / 4),
              name="hopper", smooth=False)
    ice = M.get('plain', color='CFE6EE', rough=0.15)
    for k in range(7):
        a = k * 0.9
        geo.rock(0.06, (-0.95 + 0.13 * math.cos(a), -0.5 + 0.13 * math.sin(a), Z0 + 0.66), ice, seed=k,
                 squash=0.8, rough=0.3, subdiv=1)
    # oxygen (frosted) and methane spheres (east)
    ball_tank(1.0, -0.2, Z0 + 0.42, 0.3, frost())
    ball_tank(1.05, -0.98, Z0 + 0.36, 0.26, ti())
    # sight-glass column: rising bubbles in lit water (the window onto the process)
    GX, GY = 0.2, -0.55
    geo.cyl(0.085, 0.04, (GX, GY, Z0 + 0.02), (0, 0, 0), ti_dark(), segs=16)
    geo.cyl(0.085, 0.04, (GX, GY, Z0 + 0.74), (0, 0, 0), ti_dark(), segs=16)
    water = glow('8ED0E0', 1.6, 'sightwater')
    geo.cyl(0.06, 0.66, (GX, GY, Z0 + 0.38), (0, 0, 0), water, segs=16, name="water")
    geo.cyl(0.072, 0.68, (GX, GY, Z0 + 0.38), (0, 0, 0), M.get('glass', tint='CFE6E4'), segs=16, name="sightglass")
    bub = M.get('plain', color='F4FBFF', rough=0.1)
    bubbles = []
    rng = ctx.rng
    for k in range(6):
        b = geo.uvsphere(0.016, (GX + rng.uniform(-0.03, 0.03), GY - 0.04, Z0 + 0.1), bub, 8, 4, name="bubble")
        bubbles.append((b, k / 6.0))
    for x in (GX - 0.12, GX + 0.12):
        geo.box((0.02, 0.02, 0.7), (x, GY, Z0 + 0.38), (0, 0, 0), ti(), 0.0)
    # piping
    geo.tube([(-0.95, -0.3, Z0 + 0.3), (-0.95, 0.5, Z0 + 0.3), (-0.6, 0.66, Z0 + 0.3)], 0.03, ti(), "pipe")
    geo.tube([(0.05, 0.9, Z0 + 0.4), (0.45, 0.9, Z0 + 0.6), (0.9, 0.3, Z0 + 0.6), (1.0, -0.2, Z0 + 0.72)], 0.03,
             ti(), "pipe")
    geo.tube([(0.5, 0.75, Z0 + 0.1), (GX, GY + 0.1, Z0 + 0.1)], 0.025, ti_dark(), "pipe")
    geo.cyl(0.04, 0.5, (0.55, 0.3, Z0 + 0.75), (0, 0, 0), ti_dark(), segs=12, name="vent")
    kiosk(ctx, -0.95, -1.15, Z0, 0.5, 0.3, 0.4)
    strip(0.45, -1.47, Z0 - 0.03, 1.4, st, 'S', 0.02)

    def anim(i, n):
        t = i / n
        for (b, ph) in bubbles:
            f = (t * 2 + ph) % 1.0
            b.location.z = Z0 + 0.1 + f * 0.6
            b.location.x = GX + 0.025 * math.sin(2 * math.pi * (f * 2 + ph))
        set_emit([cat, elec, water, st], 1.0)

    def idle():
        for (b, ph) in bubbles:
            b.location.z = Z0 + 0.09
        set_emit([cat, elec, water, st], 0.12)

    return dict(anim=anim, idle=idle, emit=[(0.55, 0.3, Z0 + 1.02, "vent_vapour")])


# =============================================================================================== regolith sinterer (11)
@building("regolith_sinterer", frames=F(24), fps=12, idle=True)
def regolith_sinterer(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # feed hopper heaped with regolith (back left) and chute
    geo.box((0.06, 0.06, 0.5), (-1.2, 0.55, Z0 + 0.25), (0, 0, 0), ti(), 0.0)
    for (x, y) in ((-1.2, 1.15), (-0.6, 0.55), (-0.6, 1.15)):
        geo.box((0.06, 0.06, 0.5), (x, y, Z0 + 0.25), (0, 0, 0), ti(), 0.0)
    kit.lathe([(0.12, 0.0), (0.46, 0.42), (0.0, 0.42)], 4, cer(0.25), (-0.9, 0.85, Z0 + 0.45), (0, 0, math.pi / 4),
              name="hopper", smooth=False)
    geo.uvsphere(0.36, (-0.9, 0.85, Z0 + 0.86), regolith(), 24, 8, scale=(1, 1, 0.35), cut_below=0.0, name="heap")
    kit.beam((-0.9, 0.62, Z0 + 0.45), (-0.75, 0.32, Z0 + 0.5), 0.14, 0.06, ti_dark(), 0.006, name="chute")
    # tunnel kiln along X: foil-insulated, microwave horns, a glowing slot along the south face
    KX0, KX1, KY = -1.15, 0.65, 0.15
    geo.box((KX1 - KX0, 0.62, 0.5), ((KX0 + KX1) / 2, KY, Z0 + 0.25), (0, 0, 0), cer(0.25), 0.03, name="kiln")
    geo.box((KX1 - KX0 - 0.1, 0.52, 0.03), ((KX0 + KX1) / 2, KY, Z0 + 0.515), (0, 0, 0), ti_dark(), 0.006)
    heat = glow('FF7A2A', 7.0, 'sinter')
    geo.box((KX1 - KX0 - 0.3, 0.02, 0.07), ((KX0 + KX1) / 2, KY - 0.315, Z0 + 0.24), (0, 0, 0), heat, 0.0,
            name="slot")
    geo.box((0.24, 0.05, 0.18), (KX1 - 0.02, KY, Z0 + 0.12), (0, 0, 0), heat, 0.0, name="mouth")
    for k in range(3):
        x = KX0 + 0.35 + k * 0.55
        geo.box((0.16, 0.16, 0.1), (x, KY + 0.05, Z0 + 0.58), (0, 0, 0), ti_dark(), 0.01, name="magnetron")
        kit.lathe([(0.03, 0.0), (0.1, 0.12)], 4, ti(), (x, KY + 0.05, Z0 + 0.63), (0, 0, math.pi / 4),
                  name="horn", smooth=False, close=False)
    # out-feed roller table (east): sintered tiles advance one pitch per loop (the moving part)
    geo.box((0.95, 0.4, 0.05), (1.08, KY, Z0 + 0.12), (0, 0, 0), ti_dark(), 0.01, name="table")
    for k in range(9):
        geo.cyl(0.02, 0.36, (0.66 + k * 0.1, KY, Z0 + 0.16), (0, 0, 0), ti(), segs=8, axis='Y')
    for x in (0.7, 1.45):
        for sy in (-1, 1):
            geo.box((0.04, 0.04, 0.1), (x, KY + sy * 0.18, Z0 + 0.05), (0, 0, 0), ti(), 0.0)
    tile_m = M.get('ceramic', tone='6E3A2A', seams=0.0, dust=0.1)
    hot = glow('FF8A3A', 2.0, 'hottile')
    tiles = geo.group("tiles", (0, 0, 0))
    PITCH = 0.25
    with geo.under(tiles):
        for k in range(4):
            x = 0.5 + k * PITCH
            geo.box((0.18, 0.18, 0.035), (x, KY, Z0 + 0.195), (0, 0, 0), hot if k == 0 else tile_m, 0.004,
                    name="tile")
    # finished tiles stacked on pallets (front right), a sack of fines, power cabinet (front)
    for (px, py) in ((0.75, -0.95), (1.2, -0.95), (1.2, -0.45)):
        geo.box((0.4, 0.4, 0.05), (px, py, Z0 + 0.025), (0, 0, 0), ti_dark(), 0.006, name="pallet")
        for j in range(4):
            geo.box((0.36, 0.36, 0.04), (px, py, Z0 + 0.075 + j * 0.045), (0, 0, 0.04 * (j % 2)), tile_m, 0.004)
    geo.box((0.5, 0.3, 0.4), (-0.1, -0.85, Z0 + 0.2), (0, 0, 0), cer(0.25), 0.02, name="psu")
    strip(-0.1, -1.005, Z0 + 0.3, 0.3, st, 'S', 0.02)
    geo.tube([(-0.1, -0.7, Z0 + 0.3), (-0.1, -0.4, Z0 + 0.45), (-0.3, -0.15, Z0 + 0.45)], 0.025, comp(), "cable")
    kiosk(ctx, -1.0, -1.1, Z0, 0.5, 0.3, 0.38)

    def anim(i, n):
        shift(tiles, dx=(i / n) * PITCH)
        set_emit([heat], 0.85 + 0.15 * math.sin(2 * math.pi * 3 * i / n))
        set_emit([st, hot], 1.0)

    def idle():
        shift(tiles, dx=0.0)
        set_emit([heat, hot], 0.05)
        set_emit([st], 0.1)

    return dict(anim=anim, idle=idle, emit=[(-0.9, 0.85, Z0 + 0.95, "process"),
                                            (KX0 + 0.35, KY + 0.05, Z0 + 0.75, "vent_vapour")])


# =============================================================================================== greenhouse (11)
@building("greenhouse", frames=F(16), fps=12, idle=True)
def greenhouse(ctx):
    rng = ctx.rng
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    pane = clear_pane('DDEBE2', 0.1)
    growlight = glow('F4E9FF', 3.0, 'growlight')
    leaf = M.get('foliage', color='leaf')
    leaf2 = M.get('foliage', color='6E9A45')
    Y0, Y1, R = -1.7, 1.55, 0.78
    fans = []
    for vx in (-0.98, 0.98):
        # hydroponic benches with crops under ridge grow lights
        for bx in (vx - 0.34, vx + 0.34):
            geo.box((0.3, Y1 - Y0 - 0.3, 0.16), (bx, (Y0 + Y1) / 2, Z0 + 0.08), (0, 0, 0), ti_dark(), 0.01,
                    name="bench")
            n = 12
            for k in range(n):
                y = Y0 + 0.25 + k * (Y1 - Y0 - 0.5) / (n - 1)
                geo.rock(0.1, (bx + rng.uniform(-0.03, 0.03), y, Z0 + 0.22), leaf if k % 3 else leaf2,
                         seed=int(bx * 100) + k, squash=0.7, rough=0.45, subdiv=1, flat_bottom=False)
        geo.box((0.06, Y1 - Y0 - 0.2, 0.025), (vx, (Y0 + Y1) / 2, Z0 + R - 0.09), (0, 0, 0), growlight, 0.0,
                name="growbar")
        vault(vx, Y0, Y1, R, Z0, pane, 24, "vault")
        y = Y0
        while y <= Y1 + 1e-6:
            arc_y(vx, y, Z0, R + 0.01, 0.02, ti(), 24)
            y += (Y1 - Y0) / 8
        geo.box((0.06, Y1 - Y0, 0.04), (vx, (Y0 + Y1) / 2, Z0 + R + 0.01), (0, 0, 0), ti(), 0.004, name="ridge")
        # south end wall: airlock door + extraction fan (the moving part); plain north wall
        half_disc(vx, Y0, Z0, R + 0.02, 0.08, cer(0.25))
        half_disc(vx, Y1 + 0.08, Z0, R + 0.02, 0.08, cer(0.25))
        geo.box((0.3, 0.05, 0.4), (vx - 0.22, Y0 - 0.09, Z0 + 0.2), (0, 0, 0), comp(), 0.006, name="door")
        geo.cyl(0.17, 0.05, (vx + 0.25, Y0 - 0.095, Z0 + 0.42), (0, 0, 0), ti_dark(), segs=24, axis='Y',
                name="fanring")
        geo.cyl(0.14, 0.02, (vx + 0.25, Y0 - 0.1, Z0 + 0.42), (0, 0, 0), comp(), segs=24, axis='Y')
        fans.append(rotor((vx + 0.25, Y0 - 0.125, Z0 + 0.42), 0.13, 4, ti(), (math.pi / 2, 0, 0), "fan"))
        strip(vx - 0.22, Y0 - 0.12, Z0 + 0.47, 0.26, st, 'S', 0.02)
    # service spine between the vaults: water and nutrient tanks, CO2 feed
    geo.box((0.34, Y1 - Y0 - 0.4, 0.36), (0, (Y0 + Y1) / 2 + 0.1, Z0 + 0.18), (0, 0, 0), cer(0.25), 0.02,
            name="spine")
    geo.cyl(0.24, 0.6, (0.0, 1.72, Z0 + 0.3), (0, 0, 0), cer(0.25), segs=24, name="watertank")
    geo.torus(0.245, 0.015, (0.0, 1.72, Z0 + 0.45), (0, 0, 0), ti(), 24, 4)
    for k in range(2):
        geo.cyl(0.1, 0.32, (-0.06 + k * 0.12, -1.6, Z0 + 0.16), (0, 0, 0), foil(), segs=16, name="nutrient")
    kit.mark(ctx, -1.25, Y0 - 0.13, Z0 + 0.12, size=0.24)

    def anim(i, n):
        for f in fans:
            turn(f, 'z', (i / n) * math.pi / 2 * 2)

    def idle():
        for f in fans:
            turn(f, 'z', 0.0)

    return dict(anim=anim, idle=idle)


# =============================================================================================== compact fission reactor (11)
@building("kilopower_reactor", frames=1, idle=True)
def kilopower_reactor(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    CX, CY = 0.05, 0.12
    geo.cyl(0.62, 0.1, (CX, CY, Z0 + 0.05), (0, 0, 0), comp(), segs=6, name="plinth")
    # core vessel (foil-wrapped) under a shadow shield, ring of Stirling converters, radiator petals
    geo.cyl(0.16, 0.42, (CX, CY, Z0 + 0.31), (0, 0, 0), foil(), segs=24, name="core")
    core = glow(PLASMA, 3.0, 'core')
    geo.torus(0.165, 0.014, (CX, CY, Z0 + 0.5), (0, 0, 0), core, 24, 4, name="coreglow")
    geo.cyl(0.3, 0.16, (CX, CY, Z0 + 0.6), (0, 0, 0), comp(), segs=24, r2=0.2, name="shield")
    for k in range(8):
        a = k * math.pi / 4 + math.pi / 8
        geo.cyl(0.05, 0.22, (CX + 0.27 * math.cos(a), CY + 0.27 * math.sin(a), Z0 + 0.76), (0, math.pi / 2, a),
                ti(), segs=12, name="stirling")
    geo.cyl(0.2, 0.12, (CX, CY, Z0 + 0.76), (0, 0, 0), ti_dark(), segs=16)
    for k in range(8):
        a = k * math.pi / 4
        g = geo.group("petal", (CX + 0.22 * math.cos(a), CY + 0.22 * math.sin(a), Z0 + 0.8), (0, -0.62, a))
        with geo.under(g):
            geo.box((0.62, 0.2, 0.02), (0.31, 0, 0), (0, 0, 0), M.get('ceramic', tone='DAD7CF', seams=0.1), 0.004,
                    name="radiator", taper=None)
            geo.box((0.62, 0.02, 0.03), (0.31, 0, 0.012), (0, 0, 0), ti(), 0.0, name="heatpipe")
    geo.cyl(0.03, 0.35, (CX, CY, Z0 + 1.0), (0, 0, 0), ti(), segs=8)
    # control box with the mark (front left), power conduit
    geo.box((0.4, 0.26, 0.3), (-0.62, -0.72, Z0 + 0.15), (0, 0, 0), cer(0.25), 0.02, name="controlbox")
    kit.mark(ctx, -0.7, -0.855, Z0 + 0.1, size=0.2)
    l_ok = lamp(-0.5, -0.855, Z0 + 0.22, 'ok', 'S', 0.022)
    geo.tube([(-0.45, -0.6, Z0 + 0.05), (CX - 0.2, CY - 0.4, Z0 + 0.05)], 0.025, comp(), "conduit")
    strip(0.45, -0.97, Z0 - 0.03, 0.8, st, 'S', 0.02)

    def idle():
        set_emit([core, l_ok], 0.1)

    return dict(idle=idle)


# =============================================================================================== mech bay (11)
@building("mech_bay", frames=F(12), fps=10, idle=True)
def mech_bay(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # hangar (back) built around an open bay with a walker inside
    HY0, HY1, HZ = 1.25, 2.85, 1.8
    hy = (HY0 + HY1) / 2
    for (x0, x1) in ((-2.75, -2.15), (0.35, 2.75)):
        geo.box((x1 - x0, HY1 - HY0, HZ), ((x0 + x1) / 2, hy, Z0 + HZ / 2), (0, 0, 0), cer(0.5), 0.03, name="hangar")
    geo.box((2.5, HY1 - HY0, 0.32), (-0.9, hy, Z0 + HZ - 0.16), (0, 0, 0), cer(0.5), 0.03, name="lintel")
    geo.box((2.5, 0.06, HZ - 0.32), (-0.9, HY1 - 0.05, Z0 + (HZ - 0.32) / 2), (0, 0, 0), comp(), 0.0, name="back")
    geo.box((2.5, HY1 - HY0, 0.02), (-0.9, hy, Z0 + 0.01), (0, 0, 0), ti_dark(), 0.0)
    geo.box((5.6, HY1 - HY0 + 0.1, 0.06), (0, hy, Z0 + HZ + 0.03), (0, 0, 0), ti_dark(), 0.01, name="roof")
    for x in (1.0, 1.9):
        geo.box((0.7, 1.1, 0.03), (x, hy, Z0 + HZ + 0.075), (0, 0, 0), M.get('solar', cell=0.08), 0.004)
    strip(-0.9, HY0 - 0.02, Z0 + HZ - 0.08, 2.0, st, 'S', 0.04)
    mech((-0.9, 2.05, Z0), 0.0, 1.05, "mech_in")
    # six docking cradles (apron left and front), a wreck under repair on one
    ring = glow(PLASMA, 2.0, 'dock_ring')
    for (px, py) in ((-2.1, 0.35), (-2.1, -0.85), (-2.1, -2.05), (-0.75, -2.15), (2.25, -2.15), (2.25, 0.4)):
        geo.cyl(0.46, 0.03, (px, py, Z0 + 0.015), (0, 0, 0), cer_shade(0.25), segs=32, name="dock")
        geo.torus(0.46, 0.02, (px, py, Z0 + 0.03), (0, 0, 0), ti(), 32, 4, name="dockrim")
        geo.annulus((px, py), 0.36, 0.385, 0, 2 * math.pi, Z0 + 0.032, 32, ring, "ring")
        for k in range(4):
            q = k * math.pi / 2 + math.pi / 4
            geo.box((0.1, 0.05, 0.05), (px + 0.3 * math.cos(q), py + 0.3 * math.sin(q), Z0 + 0.055), (0, 0, q),
                    ti_dark(), 0.006, name="clamp")
    mech((-2.1, -0.85, Z0 + 0.03), 0.3, 0.85, "wreck", wreck=True)
    mech((2.25, 0.4, Z0 + 0.03), -0.4, 0.85, "parked")
    # assembly gantry (thin columns to the source height) with a walker being fitted (centre front)
    GX, GY = 0.75, -0.55
    for sx in (-1, 1):
        for sy in (-1, 1):
            geo.box((0.09, 0.09, 2.6), (GX + sx * 0.8, GY + sy * 0.62, Z0 + 1.3), (0, 0, 0), ti(), 0.006,
                    name="gcol")
        geo.box((0.1, 1.34, 0.1), (GX + sx * 0.8, GY, Z0 + 2.55), (0, 0, 0), ti(), 0.006)
    geo.box((1.7, 0.16, 0.14), (GX, GY + 0.62, Z0 + 2.55), (0, 0, 0), cer(0.25), 0.02, name="gbridge")
    geo.box((1.7, 0.1, 0.1), (GX, GY - 0.62, Z0 + 2.55), (0, 0, 0), ti(), 0.006)
    geo.box((0.24, 0.24, 0.14), (GX + 0.1, GY + 0.1, Z0 + 2.42), (0, 0, 0), ti_dark(), 0.02, name="hoist")
    geo.cyl(0.01, 0.7, (GX + 0.1, GY + 0.1, Z0 + 2.0), (0, 0, 0), comp(), segs=4)
    strip(GX - 0.5, GY - 0.68, Z0 + 2.55, 0.5, st, 'S', 0.04)
    mech((GX, GY, Z0), 0.0, 1.3, "mech")
    # welding arms either side (the moving part)
    weld = glow('BFE3FF', 10.0, 'weld')
    arms = []
    for sx in (-1, 1):
        bx = GX + sx * 1.15
        geo.cyl(0.12, 0.3, (bx, GY - 0.15, Z0 + 0.15), (0, 0, 0), cer(0.25), segs=20, name="armbase")
        a = geo.group("arm", (bx, GY - 0.15, Z0 + 0.3), (0, 0, 0))
        with geo.under(a):
            kit.beam((0, 0, 0), (-sx * 0.15, 0.0, 0.75), 0.09, 0.08, cer(0.0), 0.01, name="upper")
            geo.cyl(0.06, 0.12, (-sx * 0.15, 0, 0.75), (0, 0, 0), ti_dark(), segs=12, axis='Y')
            kit.beam((-sx * 0.15, 0, 0.75), (-sx * 0.55, -0.05, 0.95), 0.07, 0.06, cer(0.0), 0.01, name="fore")
            geo.cyl(0.03, 0.1, (-sx * 0.6, -0.05, 0.93), (0, math.pi / 2, 0), ti_dark(), segs=8)
            noglint(geo.uvsphere(0.035, (-sx * 0.66, -0.05, 0.93), weld, 10, 6, name="arc"))
        arms.append((a, sx))
    # coil-slug racks (front right), kiosk with the mark (front left)
    for k in range(2):
        geo.box((0.5, 0.3, 0.06), (1.95 + k * 0.0, -1.2 - k * 0.38, Z0 + 0.03), (0, 0, 0), ti_dark(), 0.006)
        for j in range(5):
            geo.cyl(0.045, 0.28, (1.75 + j * 0.1, -1.2 - k * 0.38, Z0 + 0.1), (0, 0, 0), ti(), segs=10, axis='Y',
                    name="slug")
    kiosk(ctx, -1.0, -2.65, Z0, 0.6, 0.36, 0.42)

    def anim(i, n):
        t = i / n
        for (a, sx) in arms:
            turn(a, 'z', 0.35 * math.sin(2 * math.pi * t + (0 if sx < 0 else math.pi)))
        set_emit([weld], 0.7 + 0.3 * abs(math.sin(2 * math.pi * 3 * t)))

    def idle():
        for (a, sx) in arms:
            turn(a, 'z', 0.0)
        set_emit([weld], 0.0)

    return dict(anim=anim, idle=idle, emit=[(GX - 0.5, GY - 0.2, Z0 + 1.23, "arc_sparks"),
                                            (GX + 0.5, GY - 0.2, Z0 + 1.23, "arc_sparks")])


# =============================================================================================== Venus helpers (12)
def turn3(g, dx=0.0, dy=0.0, dz=0.0):
    """Set a group's rotation on all three axes relative to its built pose."""
    if "_r0" not in g:
        g["_r0"] = list(g.rotation_euler)
    r = g["_r0"]
    g.rotation_euler = (r[0] + dx, r[1] + dy, r[2] + dz)


def ptfe():
    """Acid-proof PTFE-lined white plastic (Venus process gear)."""
    return M.get('ceramic', tone='EEECE6', seams=0.0, dust=0.02)


def cloud_skirt(ctx):
    """Venus: the 'ground' is the cloud-city deck / cloud tops: a soft pale skirt."""
    return skirt(ctx, color='A39C86')


# =============================================================================================== aerostat platform (12)
@building("aerostat_platform", pad=12)
def aerostat_platform(ctx):
    w = ctx.w
    st = cat_strip(ctx)
    kit.ground_patch(0, 0, w / 2 + 0.05, w / 2 + 0.05, color='C9BC8E', edge=0.8)
    # lifting envelope (breathable air in CO2) bulging out under the deck rim, with gore seams
    env = M.get('cloth', color='EDE3C6', weave=0.5, dirt=0.05)
    ER, ZC, RZ = w / 2 + 0.02, 0.18, 0.16
    geo.uvsphere(ER, (0, 0, ZC), env, 64, 16, scale=(1, 1, RZ / ER), name="envelope")
    seam = M.get('cloth', color='CFC3A2', weave=0.3, dirt=0.05)

    def ez(r):
        return ZC + RZ * math.sqrt(max(0.0, 1 - (r / ER) ** 2))
    for k in range(24):
        a = k * math.pi / 12
        pts = [(r * math.cos(a), r * math.sin(a), ez(r) + 0.004) for r in (2.3, 2.6, 2.8, 2.95, ER * 0.995)]
        geo.tube(pts, 0.012, seam, "gore", res=2, bevel_res=2)
    geo.torus(ER * 0.9, 0.018, (0, 0, ez(ER * 0.9)), (0, 0, 0), seam, 64, 4, name="hoop")
    # octagonal deck on a composite truss rim, Venus deck-tone plates
    c = 0.9
    h2 = w / 2 - 0.25
    oct2 = [(-h2 + c, -h2), (h2 - c, -h2), (h2, -h2 + c), (h2, h2 - c), (h2 - c, h2), (-h2 + c, h2), (-h2, h2 - c),
            (-h2, -h2 + c)]
    DZ = 0.36
    geo.prism(oct2, 0.08, (0, 0, DZ), (0, 0, 0), comp(), 0.01, name="deckframe")
    inner = [(x * 0.985, y * 0.985) for (x, y) in oct2]
    geo.prism(inner, 0.03, (0, 0, DZ + 0.07), (0, 0, 0), M.get('ceramic', tone='D8D2C0', seams=0.5, dust=0.08),
              0.004, name="deckplates")
    top = DZ + 0.1
    for k in range(8):
        (ax, ay), (bx, by) = oct2[k], oct2[(k + 1) % 8]
        kit.beam((ax, ay, DZ + 0.05), (bx, by, DZ + 0.05), 0.07, 0.09, ti(), 0.008, name="rim")
    railing([(x * 0.99, y * 0.99, top) for (x, y) in oct2], 0.12, ti(), 0.4, closed=True)
    # fittings at the rim only (the deck centre stays clear): mooring winches, gas valves, lamps, tie cables
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        mx, my = (h2 - 0.55) * math.cos(a) * 1.15, (h2 - 0.55) * math.sin(a) * 1.15
        geo.box((0.34, 0.26, 0.1), (mx, my, top + 0.05), (0, 0, a), ti_dark(), 0.01, name="winchbase")
        geo.cyl(0.08, 0.22, (mx, my, top + 0.15), (0, 0, a + math.pi / 2), cer(0.0), segs=14, axis='X',
                name="winch")
        ex, ey = ER * 0.98 * math.cos(a), ER * 0.98 * math.sin(a)
        geo.tube([(mx, my, top + 0.12), (ex, ey, ez(ER * 0.98))], 0.008, comp(), "mooring")
    for (vx, vy) in ((0.0, h2 - 0.35), (h2 - 0.35, 0.0), (-h2 + 0.35, 0.0)):
        geo.cyl(0.14, 0.03, (vx, vy, top + 0.015), (0, 0, 0), ti(), segs=20, name="valve")
        geo.cyl(0.09, 0.02, (vx, vy, top + 0.035), (0, 0, 0), cer(0.0), segs=16)
    for (lx, ly) in ((-1.2, -h2 + 0.12), (1.2, -h2 + 0.12)):
        geo.cyl(0.02, 0.28, (lx, ly, top + 0.14), (0, 0, 0), ti(), segs=6)
        lamp(lx, ly, top + 0.3, 'cool', 'U', 0.03)
    strip(0.9, -h2 - 0.04, DZ + 0.04, 1.8, st, 'S', 0.025)
    kit.mark(ctx, -h2 + c + 0.25, -h2 - 0.045, DZ + 0.04, size=0.26)
    return {}


# =============================================================================================== cloud intake (12)
@building("cloud_intake", frames=F(16), fps=12, idle=True)
def cloud_intake(ctx):
    cloud_skirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # bellmouth scoop on a column; impeller inside the throat (the moving part)
    BX, BY, BZ = -0.2, 0.25, Z0 + 0.62
    geo.cyl(0.17, 0.62, (BX, BY, Z0 + 0.31), (0, 0, 0), ptfe(), segs=24, name="column")
    kit.lathe([(0.17, 0.0), (0.18, 0.25), (0.24, 0.5), (0.38, 0.7), (0.5, 0.78)], 32, ptfe(), (BX, BY, BZ),
              (0, 0, 0), name="bellmouth", close=False)
    kit.lathe([(0.15, 0.02), (0.16, 0.25), (0.22, 0.5), (0.35, 0.69), (0.47, 0.77)], 32, ti_dark(), (BX, BY, BZ),
              (0, 0, 0), name="throat", close=False)
    geo.torus(0.5, 0.025, (BX, BY, BZ + 0.78), (0, 0, 0), ti(), 32, 6, name="lip")
    # coarse guard across the mouth (reads as an intake, not a dish)
    for k in range(8):
        a = k * math.pi / 4
        geo.box((0.46, 0.022, 0.02), (BX + 0.25 * math.cos(a), BY + 0.25 * math.sin(a), BZ + 0.785), (0, 0, a),
                ti(), 0.0, name="guard")
    for r in (0.18, 0.34):
        geo.torus(r, 0.012, (BX, BY, BZ + 0.785), (0, 0, 0), ti(), 32, 4, name="guardring")
    geo.cyl(0.06, 0.03, (BX, BY, BZ + 0.785), (0, 0, 0), ti_dark(), segs=12)
    imp = rotor((BX, BY, BZ + 0.36), 0.17, 6, ti(), name="impeller")
    geo.cyl(0.05, 0.08, (BX, BY, BZ + 0.36), (0, 0, 0), cer(0.0), segs=12)
    for a in (0.0, 2 * math.pi / 3, 4 * math.pi / 3):
        geo.box((0.34, 0.015, 0.015), (BX + 0.17 * math.cos(a), BY + 0.17 * math.sin(a), BZ + 0.5), (0, 0, a),
                ti_dark(), 0.0, name="strut")
    # extractor A-frame davit on the north side
    for x in (BX - 0.45, BX + 0.45):
        kit.beam((x, BY + 0.7, Z0), (BX, BY + 0.6, Z0 + 1.65), 0.05, 0.05, ti(), 0.004, name="aleg")
    kit.beam((BX, BY + 0.6, Z0 + 1.65), (BX, BY + 0.2, Z0 + 1.6), 0.04, 0.04, ti_dark(), 0.004)
    # scrubber, compressor and outlet (front right)
    geo.box((0.5, 0.42, 0.5), (0.5, -0.4, Z0 + 0.25), (0, 0, 0), ptfe(), 0.03, name="scrubber")
    strip(0.5, -0.615, Z0 + 0.36, 0.34, st, 'S', 0.02)
    geo.cyl(0.14, 0.5, (0.65, 0.5, Z0 + 0.25), (0, 0, 0), ti(), segs=20, name="receiver")
    geo.uvsphere(0.14, (0.65, 0.5, Z0 + 0.5), ti(), 20, 8, scale=(1, 1, 0.5), cut_below=0.0)
    geo.tube([(BX + 0.15, BY - 0.1, Z0 + 0.3), (0.35, -0.2, Z0 + 0.3)], 0.045, ptfe(), "duct")
    geo.tube([(0.6, -0.2, Z0 + 0.45), (0.65, 0.35, Z0 + 0.45)], 0.03, ti(), "pipe")
    geo.cyl(0.04, 0.4, (0.85, -0.1, Z0 + 0.2), (0, 0, 0), ti_dark(), segs=10, name="vent")
    l_ok = lamp(0.3, -0.615, Z0 + 0.4, 'ok', 'S', 0.024)
    geo.box((0.3, 0.12, 0.18), (-0.7, -0.78, Z0 + 0.09), (0, 0, 0), cer(0.25), 0.02, name="plinth")
    kit.mark(ctx, -0.72, -0.845, Z0 + 0.09, size=0.2)

    def anim(i, n):
        turn(imp, 'z', (i / n) * 2 * math.pi / 6 * 2)
        set_emit([st, l_ok], 1.0)

    def idle():
        turn(imp, 'z', 0.0)
        set_emit([st, l_ok], 0.1)

    return dict(anim=anim, idle=idle, emit=[(0.85, -0.1, Z0 + 0.42, "vent_vapour")])


# =============================================================================================== mist condenser (12)
@building("mist_condenser", frames=F(16), fps=12, idle=True)
def mist_condenser(ctx):
    cloud_skirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # two fog-net screens in a shallow V (slats on titanium frames), gutter beneath
    for (cx, rot) in ((-0.38, 0.3), (0.38, -0.3)):
        g = geo.group("screen", (cx, 0.45, Z0), (0, 0, rot))
        with geo.under(g):
            for x in (-0.38, 0.38):
                geo.box((0.035, 0.035, 1.45), (x, 0, 0.725), (0, 0, 0), ti(), 0.004, name="post")
            for z in (0.3, 1.45):
                geo.box((0.8, 0.035, 0.035), (0, 0, z), (0, 0, 0), ti(), 0.004, name="rail")
            for k in range(13):
                geo.box((0.012, 0.012, 1.12), (-0.33 + k * 0.055, 0, 0.87), (0, 0, 0), ptfe(), 0.0, name="slat")
            geo.box((0.8, 0.1, 0.06), (0, -0.04, 0.26), (0, 0, 0), ptfe(), 0.01, name="gutter")
    # acid sump with a sight window (pale acid), PTFE pipework
    geo.cyl(0.26, 0.5, (0.45, -0.35, Z0 + 0.25), (0, 0, 0), ptfe(), segs=24, name="sump")
    geo.uvsphere(0.26, (0.45, -0.35, Z0 + 0.5), ptfe(), 24, 8, scale=(1, 1, 0.35), cut_below=0.0)
    acid = glow('D8D07A', 1.2, 'acid')
    geo.box((0.14, 0.02, 0.3), (0.45, -0.615, Z0 + 0.25), (0, 0, 0), acid, 0.0, name="sightwindow")
    geo.box((0.18, 0.02, 0.34), (0.45, -0.61, Z0 + 0.25), (0, 0, 0), ti(), 0.0)
    geo.tube([(0.0, 0.42, Z0 + 0.24), (0.2, -0.1, Z0 + 0.3), (0.35, -0.25, Z0 + 0.45)], 0.025, ptfe(), "drain")
    # rotary condenser drum (front left): finned drum on bearings (the moving part)
    DX, DY, DZ = -0.42, -0.4, Z0 + 0.26
    for x in (DX - 0.36, DX + 0.36):
        geo.box((0.06, 0.24, 0.3), (x, DY, Z0 + 0.15), (0, 0, 0), ti_dark(), 0.01, name="bearing")
    drum = geo.group("drum", (DX, DY, DZ))
    with geo.under(drum):
        geo.cyl(0.1, 0.62, (0, 0, 0), (0, 0, 0), ti(), segs=16, axis='X')
        for k in range(8):
            a = k * math.pi / 4
            geo.box((0.6, 0.012, 0.08), (0, 0.13 * math.cos(a), 0.13 * math.sin(a)), (a + math.pi / 2, 0, 0),
                    ptfe(), 0.0, name="fin")
    geo.box((0.3, 0.12, 0.18), (-0.75, -0.8, Z0 + 0.09), (0, 0, 0), cer(0.25), 0.02, name="plinth")
    kit.mark(ctx, -0.8, -0.865, Z0 + 0.09, size=0.18)
    strip(0.45, -0.98, Z0 - 0.03, 0.8, st, 'S', 0.02)
    l_ok = lamp(0.7, -0.6, Z0 + 0.42, 'ok', 'S', 0.022)

    def anim(i, n):
        turn(drum, 'x', (i / n) * math.pi / 4 * 2)
        set_emit([acid, st, l_ok], 1.0)

    def idle():
        turn(drum, 'x', 0.0)
        set_emit([acid, st, l_ok], 0.15)

    return dict(anim=anim, idle=idle, emit=[(0.45, -0.35, Z0 + 0.62, "vent_vapour")])


# =============================================================================================== surface drop-sled (12)
@building("drop_sled", frames=F(24), fps=12, idle=True)
def drop_sled(ctx):
    cloud_skirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # deck well (cloud tops far below) framed with hazard edging
    WX, WY = 0.3, -0.3
    geo.box((1.0, 1.0, 0.012), (WX, WY, Z0 + 0.006), (0, 0, 0), glow('E6D48E', 0.6, 'cloudwell'), 0.0, name="well")
    for (sx, sy, lx, ly) in ((0, -1, 1.1, 0.06), (0, 1, 1.1, 0.06), (-1, 0, 0.06, 1.1), (1, 0, 0.06, 1.1)):
        geo.box((lx, ly, 0.05), (WX + sx * 0.53, WY + sy * 0.53, Z0 + 0.025), (0, 0, 0), hazard(), 0.004,
                name="wellrim")
    # extractor A-frame boom (thin) with a sheave over the well
    AZ = Z0 + 2.55
    for sx in (-1, 1):
        kit.beam((WX + sx * 0.62, WY + 0.75, Z0), (WX + sx * 0.08, WY + 0.05, AZ), 0.07, 0.07, ti(), 0.006,
                 name="boomleg")
    kit.beam((WX - 0.5, WY + 0.65, Z0 + 0.6), (WX + 0.5, WY + 0.65, Z0 + 0.6), 0.05, 0.05, ti(), 0.004)
    geo.cyl(0.11, 0.05, (WX, WY, AZ), (0, 0, 0), ti_dark(), segs=20, axis='X', name="sheave")
    geo.box((0.2, 0.1, 0.06), (WX, WY + 0.03, AZ + 0.1), (0, 0, 0), ti_dark(), 0.01)
    lamp(WX, WY + 0.03, AZ + 0.16, 'warn', 'U', 0.03)
    # winch house + drum (back left)
    geo.box((0.8, 0.6, 0.6), (-0.85, 0.95, Z0 + 0.3), (0, 0, 0), cer(0.25), 0.03, name="winchhouse")
    strip(-0.85, 0.64, Z0 + 0.45, 0.5, st, 'S', 0.02)
    for x in (-1.2, -0.5):
        geo.box((0.06, 0.3, 0.42), (x, 0.4, Z0 + 0.21), (0, 0, 0), ti_dark(), 0.01, name="drumcheek")
    drum = geo.group("drum", (-0.85, 0.4, Z0 + 0.3))
    with geo.under(drum):
        geo.cyl(0.18, 0.62, (0, 0, 0), (0, 0, 0), comp(), segs=24, axis='X')
        for k in range(7):
            ring_x(-0.26 + k * 0.087, 0, 0, 0.185, 0.012, ti(), 20)
        geo.box((0.64, 0.03, 0.03), (0, 0.0, 0.19), (0, 0, 0), hazard(), 0.0, name="marker")
    geo.tube([(-0.6, 0.4, Z0 + 0.48), (WX - 0.03, WY + 0.05, AZ + 0.08)], 0.008, comp(), "cable")
    # hanging sled (silicon carbide, glowing hot underside) swaying under the sheave (the moving part)
    sway = geo.group("sway", (WX, WY, AZ))
    hot = glow('FF6A2A', 3.0, 'hotsled')
    with geo.under(sway):
        geo.cyl(0.008, 1.55, (0, 0, -0.78), (0, 0, 0), comp(), segs=4, name="cable")
        sic = M.get('plain', color='3A3C40', rough=0.35, metal=0.3)
        geo.cyl(0.26, 0.32, (0, 0, -1.72), (0, 0, 0), sic, segs=6, name="sled")
        geo.cyl(0.26, 0.22, (0, 0, -1.99), (0, 0, 0), sic, segs=6, r2=0.08, name="nose")
        geo.cyl(0.09, 0.03, (0, 0, -2.1), (0, 0, 0), hot, segs=12, name="hotspot")
        for k in range(3):
            a = k * 2 * math.pi / 3
            kit.beam((0, 0, -1.56), (0.2 * math.cos(a), 0.2 * math.sin(a), -1.6), 0.02, 0.02, ti(), 0.0)
        geo.box((0.26, 0.18, 0.08), (0, 0, -1.52), (0, 0, 0), ti_dark(), 0.01, name="bin")
    # basalt hauled up: two bins (front right), kiosk with the mark (front left)
    for (bx, by) in ((1.05, -1.0), (1.05, 0.6)):
        geo.box((0.5, 0.5, 0.25), (bx, by, Z0 + 0.125), (0, 0, 0), ti_dark(), 0.02, name="basaltbin")
        kit.rock_pile(bx, by, 0.2, 7, 0.07, seed=int(by * 10) + 3, tone='dark', z=Z0 + 0.25)
    kiosk(ctx, -1.0, -1.1, Z0, 0.5, 0.3, 0.38)

    def anim(i, n):
        t = i / n
        turn3(sway, 0.05 * math.sin(2 * math.pi * t), 0.05 * math.cos(2 * math.pi * t), 0.0)
        turn(drum, 'x', t * 2 * math.pi)
        set_emit([hot, st], 1.0)

    def idle():
        turn3(sway, 0.0, 0.0, 0.0)
        turn(drum, 'x', 0.0)
        set_emit([hot, st], 0.15)

    return dict(anim=anim, idle=idle)


# =============================================================================================== wind kite turbine (12)
@building("wind_kite", frames=F(16), fps=12, idle=True)
def wind_kite(ctx):
    cloud_skirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # ground station: slewing drum housing, tether winch on a yoke
    PX, PY = -0.2, -0.05
    geo.cyl(0.4, 0.4, (PX, PY, Z0 + 0.2), (0, 0, 0), cer(0.25), segs=32, name="station")
    geo.torus(0.405, 0.015, (PX, PY, Z0 + 0.3), (0, 0, 0), st, 32, 4)
    for sx in (-1, 1):
        geo.box((0.06, 0.2, 0.3), (PX + sx * 0.22, PY, Z0 + 0.55), (0, 0, 0), ti(), 0.01, name="yoke")
    geo.cyl(0.13, 0.38, (PX, PY, Z0 + 0.62), (0, 0, 0), comp(), segs=20, axis='X', name="winch")
    for k in range(4):
        ring_x(PX - 0.12 + k * 0.08, PY, Z0 + 0.62, 0.135, 0.01, ti(), 16)
    # converter (front right) and conduit
    geo.box((0.46, 0.36, 0.36), (0.55, -0.55, Z0 + 0.18), (0, 0, 0), cer(0.25), 0.02, name="converter")
    for k in range(4):
        geo.box((0.4, 0.012, 0.03), (0.55, -0.67 + k * 0.08, Z0 + 0.375), (0, 0, 0), ti(), 0.0, name="fin")
    l_ok = lamp(0.4, -0.735, Z0 + 0.26, 'ok', 'S', 0.022)
    geo.tube([(PX + 0.3, PY - 0.2, Z0 + 0.05), (0.4, -0.5, Z0 + 0.05)], 0.025, comp(), "conduit")
    # tether + kite wing with four rotors, flying high to the north east (the moving part)
    fly = geo.group("fly", (PX, PY, Z0 + 0.62))
    KX, KY, KZ = 0.35, 0.95, 2.85
    rot = []
    with geo.under(fly):
        kit.beam((0, 0, 0), (KX, KY, KZ - 0.08), 0.014, 0.014, comp(), 0.0, name="tether")
        for (bx, by) in ((-0.25, 0.0), (0.25, 0.0)):
            kit.beam((KX, KY, KZ - 0.08), (KX + bx, KY + by, KZ), 0.008, 0.008, comp(), 0.0, name="bridle")
        kg = geo.group("wing", (KX, KY, KZ), (0.35, 0, 0.0))
        with geo.under(kg):
            geo.box((0.72, 0.17, 0.035), (0, 0, 0), (0, 0, 0), cer(0.1), 0.012, name="wing",
                    taper=(0.95, 0.8))
            geo.box((0.72, 0.02, 0.02), (0, -0.07, 0.02), (0, 0, 0), ti(), 0.0, name="spar")
            geo.box((0.03, 0.14, 0.12), (0, 0.1, 0.06), (0, 0, 0), cer(0.1), 0.006, name="fin")
            geo.box((0.6, 0.012, 0.012), (0, 0.075, 0.025), (0, 0, 0), st, 0.0)
            for x in (-0.3, -0.1, 0.1, 0.3):
                geo.cyl(0.018, 0.06, (x, -0.1, 0.0), (0, 0, 0), ti_dark(), segs=8, axis='Y')
                rot.append(rotor((x, -0.135, 0.0), 0.075, 3, ti(), (math.pi / 2, 0, 0), "krotor"))

    def anim(i, n):
        t = i / n
        turn3(fly, 0.03 * math.sin(4 * math.pi * t), -0.05 * math.sin(2 * math.pi * t), 0.0)
        for r in rot:
            turn(r, 'z', t * 2 * math.pi / 3 * 3)
        set_emit([l_ok, st], 1.0)

    def idle():
        turn3(fly, 0.0, 0.0, 0.0)
        for r in rot:
            turn(r, 'z', 0.0)
        set_emit([l_ok, st], 0.1)

    return dict(anim=anim, idle=idle)


# =============================================================================================== shield dome generator (12)
@building("shield_dome_generator", frames=F(16), fps=12, idle=True)
def shield_dome_generator(ctx):
    cloud_skirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    geo.cyl(1.25, 0.12, (0, 0.1, Z0 + 0.06), (0, 0, 0), ti(), segs=6, name="plinth")
    geo.cyl(1.18, 0.03, (0, 0.1, Z0 + 0.135), (0, 0, 0), cer_shade(0.25), segs=6)
    P = Z0 + 0.15
    # capacitor banks at four corners
    caps = []
    for (cx, cy) in ((-1.05, 1.05), (1.05, 1.05), (-1.05, -0.85), (1.05, -0.85)):
        geo.cyl(0.17, 0.55, (cx, cy, Z0 + 0.275), (0, 0, 0), cer(0.25), segs=20, name="capacitor")
        geo.cyl(0.175, 0.1, (cx, cy, Z0 + 0.3), (0, 0, 0), foil(), segs=20)
        geo.uvsphere(0.17, (cx, cy, Z0 + 0.55), ti(), 20, 8, scale=(1, 1, 0.3), cut_below=0.0)
        kit.beam((cx * 0.84, cy * 0.84 + 0.02, Z0 + 0.03), (cx * 0.5, cy * 0.5 + 0.06, Z0 + 0.03), 0.09, 0.05,
                 ti(), 0.006, name="busduct")
    # projector: pedestal, glowing orb, two gyro rings with emitter nodes (the moving parts)
    OX, OY, OZ = 0.0, 0.1, P + 0.82
    geo.cyl(0.3, 0.42, (OX, OY, P + 0.21), (0, 0, 0), cer(0.25), segs=24, r2=0.2, name="pedestal")
    orb = M.get('glass', tint='8FB8FF', glow=1.2, glow_color=PLASMA, trans=0.3)
    geo.uvsphere(0.27, (OX, OY, OZ), orb, 32, 16, name="orb")
    node = glow(PLASMA, 5.0, 'node')
    rings = []
    for (R, tilt, spin0) in ((0.5, (0.55, 0.0, 0.0), 0.0), (0.62, (0.0, 0.6, 0.0), 0.7)):
        rg = geo.group("gyro", (OX, OY, OZ), tilt)
        with geo.under(rg):
            geo.torus(R, 0.024, (0, 0, 0), (0, 0, 0), ti(), 48, 6)
            for k in range(4):
                a = k * math.pi / 2 + spin0
                geo.box((0.07, 0.05, 0.05), (R * math.cos(a), R * math.sin(a), 0), (0, 0, a), node, 0.006,
                        name="emitter")
        rings.append(rg)
    for k in range(3):
        a = -math.pi / 2 + k * 2 * math.pi / 3
        px, py = OX + 1.0 * math.cos(a), OY + 1.0 * math.sin(a)
        kit.beam((px, py, P), (px * 0.85, py * 0.85 + 0.015, P + 0.9), 0.05, 0.05, ti(), 0.004, name="pylon")
        geo.uvsphere(0.04, (px * 0.85, py * 0.85 + 0.015, P + 0.93), node, 10, 6)
    kit.mark(ctx, -0.7, -0.98, Z0 + 0.07, size=0.22)
    strip(0.55, -0.98, Z0 + 0.07, 0.6, st, 'S', 0.025)

    def anim(i, n):
        t = i / n
        for k, rg in enumerate(rings):
            turn(rg, 'z', t * math.pi / 2 * (1 if k == 0 else -1))
        set_emit([orb, node], 0.8 + 0.2 * math.sin(2 * math.pi * 2 * t))

    def idle():
        for rg in rings:
            turn(rg, 'z', 0.0)
        set_emit([orb, node], 0.1)

    return dict(anim=anim, idle=idle)


# =============================================================================================== EMP mine (12)
@building("emp_mine", frames=1, idle=True, pad=6, variants=["armed", "spent"],
          meta={"states": "row armed = live (lamp lit), row spent = discharged (scorched, prongs bent, lamp dark)"})
def emp_mine(ctx):
    spent = ctx.variant == "spent"
    cloud_skirt(ctx)
    if spent:   # scorch ring on the deck around the discharged mine
        geo.cyl(0.5, 0.004, (0, 0, 0.004), (0, 0, 0), M.get('decal', color='2A2622', edge=0.55, noise_amt=0.4, ash=0.7),
                segs=32, bev=0, name="scorch")
    geo.cyl(0.36, 0.06, (0, 0, 0.03), (0, 0, 0), comp(), segs=24, name="base")
    shell = M.get('ceramic', tone='5E5852', seams=0.0, dust=0.35) if spent else cer(0.1)
    geo.uvsphere(0.3, (0, 0, 0.06), shell, 32, 10, scale=(1, 1, 0.28), cut_below=0.0, name="shell")
    geo.torus(0.27, 0.022, (0, 0, 0.09), (0, 0, 0), M.get('metal', kind='dark', rust=0.3, wear=0.6) if spent else foil(),
              32, 6, name="coil")
    armed = glow(LAMP['bad'], 6.0, 'armed')
    for k in range(3):
        a = math.pi / 2 + k * 2 * math.pi / 3
        if spent:   # prongs blown outward and down
            tip = (0.27 * math.cos(a + 0.25), 0.27 * math.sin(a + 0.25), 0.11 + 0.03 * k)
        else:
            tip = (0.2 * math.cos(a), 0.2 * math.sin(a), 0.19)
        kit.beam((0.12 * math.cos(a), 0.12 * math.sin(a), 0.12), tip, 0.02, 0.02, ti_dark() if spent else ti(), 0.0,
                 name="prong")
        geo.uvsphere(0.018, (tip[0], tip[1], tip[2] + 0.01), ti_dark(), 8, 4)
    geo.cyl(0.05, 0.03, (0, 0, 0.145), (0, 0, 0), ti_dark(), segs=16)
    if spent:   # the lamp is gone: a cracked dark socket and two burst seams in the shell
        geo.uvsphere(0.03, (0, 0, 0.16), M.get('plain', color='1E1C1A', rough=0.9), 12, 6, name="deadlamp")
        for a in (0.4, 2.6):
            geo.box((0.16, 0.012, 0.03), (0.12 * math.cos(a), 0.12 * math.sin(a), 0.135), (0, 0.25, a),
                    M.get('plain', color='15130F', rough=0.95), 0.0, name="crack")
    else:
        geo.uvsphere(0.035, (0, 0, 0.165), armed, 12, 6, name="armedlamp")
    kit.mark(ctx, -0.12, -0.355, 0.035, size=0.13)
    return dict(idle=lambda: set_emit([armed], 0.08))


# =============================================================================================== sonic emitter (12)
@building("sonic_emitter", frames=1, idle=True)
def sonic_emitter(ctx):
    cloud_skirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    geo.box((1.0, 0.85, 0.38), (0, 0.05, Z0 + 0.19), (0, 0, 0), cer(0.25), 0.03, name="cabinet")
    geo.box((1.04, 0.89, 0.04), (0, 0.05, Z0 + 0.39), (0, 0, 0), ti_dark(), 0.01, name="lid")
    for sx in (-1, 1):
        for k in range(5):
            geo.box((0.03, 0.012, 0.26), (sx * 0.51, -0.2 + k * 0.12, Z0 + 0.19), (0, 0, 0), ti(), 0.0, name="fin")
    for k in range(2):
        geo.cyl(0.12, 0.34, (-0.25 + k * 0.5, 0.62, Z0 + 0.17), (0, 0, 0), foil(), segs=16, name="capacitor")
    geo.cyl(0.11, 0.55, (0, 0.1, Z0 + 0.38 + 0.275), (0, 0, 0), ti(), segs=16, name="column")
    geo.cyl(0.16, 0.1, (0, 0.1, Z0 + 0.95), (0, 0, 0), ti_dark(), segs=20)
    # emitter head: concave dish tilted to the south, concentric emitter rings, a central horn
    head = geo.group("head", (0, 0.05, Z0 + 1.2), (0.62, 0, 0))
    rings = glow(PLASMA, 2.5, 'sonic')
    with geo.under(head):
        kit.lathe([(0.0, -0.08), (0.2, -0.05), (0.42, 0.04), (0.56, 0.16)], 40, cer(0.15), (0, 0, 0), (0, 0, 0),
                  name="dish", close=False)
        geo.cyl(0.56, 0.03, (0, 0, -0.1), (0, 0, 0), comp(), segs=40, r2=0.2, name="dishback")
        for k, r in enumerate((0.16, 0.28, 0.4, 0.51)):
            zz = -0.08 + (r / 0.56) ** 2 * 0.24
            geo.torus(r, 0.014, (0, 0, zz + 0.01), (0, 0, 0), rings, 40, 4, name="emitring")
        kit.lathe([(0.03, -0.05), (0.06, 0.1), (0.1, 0.18)], 16, ti_dark(), (0, 0, 0), (0, 0, 0), name="horn",
                  close=False)
    kit.mark(ctx, -0.3, -0.385, Z0 + 0.12, size=0.22)
    strip(0.3, -0.385, Z0 + 0.25, 0.3, st, 'S', 0.02)
    return dict(idle=lambda: set_emit([rings], 0.1))


# =============================================================================================== Ceres helpers (13)
def nickel_iron():
    """Metallic asteroid rock (nickel-iron), dark steel-brown."""
    return M.get('metal', kind='iron', rust=0.15, wear=0.6, rough=0.55)


def water_jacket():
    """Water-wall shielding tanks: deep blue liquid behind titanium hoops."""
    return M.get('liquid', color='2F6E96')


# =============================================================================================== asteroid tug dock (13)
@building("asteroid_tug", frames=F(16), fps=12, idle=True)
def asteroid_tug(ctx):
    rng = ctx.rng
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # landing pad (back) with a tug holding a nickel-iron boulder in its claws
    LX, LY = -0.35, 0.75
    geo.cyl(1.15, 0.03, (LX, LY, Z0 + 0.015), (0, 0, 0), ti_dark(), segs=48, name="pad")
    geo.annulus((LX, LY), 1.02, 1.07, 0, 2 * math.pi, Z0 + 0.032, 48, glow(PLASMA, 2.0, 'padring'), "ring")
    tug = geo.group("tug", (LX, LY + 0.25, Z0 + 0.03))
    with geo.under(tug):
        for sx in (-1, 1):
            for sy in (-1, 1):
                kit.beam((sx * 0.32, sy * 0.22, 0.38), (sx * 0.55, sy * 0.42, 0.02), 0.04, 0.04, ti(), 0.004,
                         name="leg")
                geo.cyl(0.07, 0.02, (sx * 0.55, sy * 0.42, 0.01), (0, 0, 0), ti_dark(), segs=12)
        geo.box((1.0, 0.7, 0.42), (0, 0, 0.55), (0, 0, 0), cer(0.25), 0.07, name="hull", taper=(0.9, 0.9))
        geo.box((0.6, 0.4, 0.02), (0, 0.05, 0.77), (0, 0, 0), mli(), 0.006)
        geo.box((0.34, 0.03, 0.08), (0, -0.355, 0.62), (0, 0, 0), M.get('glass', tint='22333A', trans=0.0), 0.006)
        geo.box((0.5, 0.012, 0.02), (0, -0.357, 0.5), (0, 0, 0), st, 0.0)
        for sx in (-1, 1):
            geo.cyl(0.13, 0.6, (sx * 0.58, 0.05, 0.6), (0, 0, 0), mli(), segs=16, axis='Y', name="proptank")
            kit.lathe([(0.04, 0.0), (0.1, 0.14), (0.12, 0.18)], 16, ti_dark(), (sx * 0.25, 0.36, 0.5),
                      (-math.pi / 2, 0, 0), name="bell", close=False)
            # claw arm reaching forward around the boulder
            kit.beam((sx * 0.35, -0.3, 0.45), (sx * 0.45, -0.62, 0.42), 0.06, 0.05, ti(), 0.006, name="claw")
            kit.beam((sx * 0.45, -0.62, 0.42), (sx * 0.25, -0.85, 0.3), 0.05, 0.04, ti(), 0.006, name="claw")
    geo.rock(0.42, (LX, LY - 0.62, Z0 + 0.36), nickel_iron(), seed=13, squash=0.85, rough=0.32, subdiv=3,
             name="boulder")
    # crusher (front right): hopper + two counter-rotating toothed rolls (the moving part), belt to the bin
    CX, CY = 1.05, -0.65
    geo.box((0.8, 0.7, 0.36), (CX, CY, Z0 + 0.18), (0, 0, 0), cer(0.25), 0.03, name="crusher")
    geo.box((0.7, 0.6, 0.02), (CX, CY, Z0 + 0.37), (0, 0, 0), comp(), 0.0)
    rolls = []
    for sy in (-1, 1):
        rg = geo.group("roll", (CX, CY + sy * 0.13, Z0 + 0.4))
        with geo.under(rg):
            geo.cyl(0.11, 0.6, (0, 0, 0), (0, 0, 0), ti_dark(), segs=16, axis='X')
            for k in range(6):
                a = k * math.pi / 3
                geo.box((0.58, 0.05, 0.05), (0, 0.11 * math.cos(a), 0.11 * math.sin(a)), (a, 0, 0), ti(), 0.004,
                        name="tooth")
        rolls.append((rg, sy))
    for k in range(4):
        geo.rock(0.07, (CX - 0.2 + k * 0.13, CY + 0.32, Z0 + 0.42), nickel_iron(), seed=40 + k, squash=0.8,
                 subdiv=1)
    # belt to the gravel bin (front centre), metallic gravel lumps ride it
    geo.box((1.0, 0.24, 0.05), (CX - 0.95, CY - 0.05, Z0 + 0.14), (0, 0, 0), M.get('rubber'), 0.006, name="belt")
    for x in (CX - 1.4, CX - 0.5):
        geo.box((0.05, 0.28, 0.12), (x, CY - 0.05, Z0 + 0.06), (0, 0, 0), ti(), 0.0)
    lumps = geo.group("lumps", (0, 0, 0))
    PITCH = 0.2
    with geo.under(lumps):
        for k in range(5):
            geo.rock(0.045, (CX - 0.55 - k * PITCH, CY - 0.05, Z0 + 0.2), nickel_iron(), seed=60 + k, squash=0.7,
                     subdiv=1)
    geo.box((0.6, 0.55, 0.2), (CX - 1.75, CY - 0.1, Z0 + 0.1), (0, 0, 0), ti_dark(), 0.02, name="bin")
    kit.rock_pile(CX - 1.75, CY - 0.1, 0.22, 9, 0.05, seed=77, tone='dark', z=Z0 + 0.2)
    kiosk(ctx, -1.5, -1.55, Z0, 0.55, 0.36, 0.4)
    strip(0.6, -1.97, Z0 - 0.03, 1.8, st, 'S', 0.02)

    def anim(i, n):
        t = i / n
        for (rg, sy) in rolls:
            turn(rg, 'x', sy * t * math.pi / 3 * 2)
        shift(lumps, dx=-t * PITCH)

    def idle():
        for (rg, sy) in rolls:
            turn(rg, 'x', 0.0)
        shift(lumps, dx=0.0)

    return dict(anim=anim, idle=idle, emit=[(CX, CY, Z0 + 0.5, "process")])


# =============================================================================================== orbital shipyard (13)
@building("orbital_shipyard", frames=F(12), fps=10, idle=True)
def orbital_shipyard(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # slip cradles and an original deep-space cargo ship under construction along X
    SY, SZ = 0.25, Z0 + 0.95
    for x in (-2.3, -1.1, 0.1, 1.3, 2.3):
        geo.box((0.22, 1.3, 0.12), (x, SY, Z0 + 0.06), (0, 0, 0), ti_dark(), 0.02, name="cradle")
        for sy in (-1, 1):
            kit.beam((x, SY + sy * 0.55, Z0 + 0.1), (x, SY + sy * 0.2, SZ - 0.3), 0.09, 0.07, ti_dark(), 0.008)
    truss((-2.8, SY, SZ), (1.6, SY, SZ), 0.26, ti(), 0.022)
    # command module (east) with windows and a docking collar
    geo.cyl(0.42, 0.95, (2.05, SY, SZ), (0, 0, 0), cer(0.25), segs=28, axis='X', name="command")
    geo.uvsphere(0.42, (2.52, SY, SZ), cer(0.25), 28, 12, scale=(0.6, 1, 1), name="nose")
    geo.box((0.4, 0.02, 0.07), (2.1, SY - 0.42, SZ + 0.12), (0, 0, 0), glow('CFE2F2', 1.5, 'bridge'), 0.0)
    ring_x(1.6, SY, SZ, 0.43, 0.03, ti(), 28)
    # cargo pods: two installed, two bays still empty (construction)
    for k, (x, sy, done) in enumerate(((-0.2, -1, True), (-0.2, 1, False), (0.8, -1, False), (0.8, 1, True))):
        if done:
            geo.box((0.75, 0.42, 0.5), (x, SY + sy * 0.36, SZ), (0, 0, 0), cer(0.25) if k else mli(), 0.03,
                    name="pod")
        else:
            for dz in (-0.22, 0.22):
                kit.beam((x - 0.36, SY + sy * 0.36, SZ + dz), (x + 0.36, SY + sy * 0.36, SZ + dz), 0.03, 0.03, ti(),
                         0.0, name="podframe")
    # propulsion (west): propellant spheres, thrust block, bell; radiator wings
    for sy in (-1, 1):
        geo.uvsphere(0.34, (-2.0, SY + sy * 0.3, SZ), mli(), 24, 12, name="propsphere")
    geo.box((0.4, 0.6, 0.6), (-2.6, SY, SZ), (0, 0, 0), ti_dark(), 0.04, name="thrust")
    kit.lathe([(0.12, 0.0), (0.3, 0.38), (0.36, 0.45)], 28, ti_dark(), (-2.8, SY, SZ), (0, -math.pi / 2, 0),
              name="bell", close=False)
    for sy in (-1, 1):
        geo.box((0.9, 0.035, 0.7), (-1.1, SY + sy * 0.55, SZ + 0.5), (sy * 0.35, 0, 0),
                M.get('ceramic', tone='DAD7CF', seams=0.12), 0.006, name="radiator")
    weld = glow('BFE3FF', 10.0, 'weld')
    for (x, sy) in ((-0.2, 1), (0.8, -1)):
        noglint(geo.uvsphere(0.04, (x, SY + sy * 0.2, SZ + 0.28), weld, 10, 6, name="arc"))
    # goliath gantry: A-frame truss legs at each end, a girder along the slip above the ship; the trolley with a
    # hull plate on its hoist travels along the girder (the moving part: trolley, plate and their shadow only)
    TZ = Z0 + 3.3
    GXs = 3.12
    for sx in (-1, 1):
        for sy in (-1, 1):
            truss((sx * GXs, SY + sy * 1.3, Z0 + 0.08), (sx * GXs, SY + sy * 0.1, TZ), 0.16, ti(), 0.022)
            geo.box((0.34, 0.34, 0.08), (sx * GXs, SY + sy * 1.3, Z0 + 0.04), (0, 0, 0), ti_dark(), 0.01,
                    name="foot")
        truss((sx * GXs, SY - 0.72, Z0 + 1.55), (sx * GXs, SY + 0.72, Z0 + 1.55), 0.12, ti(), 0.018)
        geo.box((0.3, 0.5, 0.2), (sx * GXs, SY, TZ + 0.02), (0, 0, 0), ti_dark(), 0.02, name="saddle")
    truss((-GXs - 0.15, SY, TZ + 0.2), (GXs + 0.15, SY, TZ + 0.2), 0.26, ti(), 0.024)
    geo.box((1.0, 0.012, 0.035), (-1.9, SY - 0.135, TZ + 0.2), (0, 0, 0), st, 0.0)
    trolley = geo.group("trolley", (0.0, 0, 0))
    with geo.under(trolley):
        geo.box((0.36, 0.42, 0.16), (0, SY, TZ - 0.02), (0, 0, 0), ti_dark(), 0.02, name="trolley")
        geo.box((0.2, 0.02, 0.06), (0, SY - 0.215, TZ - 0.02), (0, 0, 0), hazard(), 0.0)
        for dy in (-0.12, 0.12):
            geo.cyl(0.008, 1.25, (0, SY + dy, TZ - 0.72), (0, 0, 0), comp(), segs=4)
        geo.box((0.5, 0.3, 0.05), (0, SY, TZ - 1.35), (0, 0, 0), ti_dark(), 0.006, name="spreader")
        geo.box((0.7, 0.5, 0.03), (0, SY, TZ - 1.42), (0.12, 0, 0), tiplate(), 0.004, name="plate")
    # parts yard (front right), control building with the mark (front left)
    for j in range(4):
        geo.box((0.9, 0.6, 0.025), (2.2, -2.5, Z0 + 0.02 + j * 0.035), (0, 0, 0.04 * j),
                tiplate(), 0.004, name="plates")
    for k in range(2):
        geo.cyl(0.22, 0.8, (1.1 + k * 0.5, -2.65, Z0 + 0.22), (0, 0, 0), mli(), segs=20, axis='Y', name="tank")
    geo.box((1.2, 0.8, 0.6), (-2.6, -2.75, Z0 + 0.3), (0, 0, 0), cer(0.25), 0.04, name="control")
    geo.box((0.7, 0.02, 0.16), (-2.45, -3.155, Z0 + 0.42), (0, 0, 0), glow('CFE2F2', 1.2, 'ctrlwin'), 0.0)
    kit.mark(ctx, -2.95, -3.16, Z0 + 0.16, size=0.26)
    strip(0.5, -3.47, Z0 - 0.03, 3.0, st, 'S', 0.02)

    def anim(i, n):
        t = i / n
        shift(trolley, dx=1.5 * math.sin(2 * math.pi * t))
        set_emit([weld], 0.7 + 0.3 * abs(math.sin(2 * math.pi * 3 * t)))

    def idle():
        shift(trolley, dx=0.0)
        set_emit([weld], 0.0)

    return dict(anim=anim, idle=idle, emit=[(-0.2, SY + 0.2, SZ + 0.3, "arc_sparks"),
                                            (0.8, SY - 0.2, SZ + 0.3, "arc_sparks")])


# =============================================================================================== belt fission plant (13)
@building("fission_plant", frames=1, idle=True)
def fission_plant(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # containment drum + low dome, viewing port onto the blue core glow (the window on the process)
    CX, CY, CR = -0.95, 0.75, 0.8
    geo.cyl(CR, 1.3, (CX, CY, Z0 + 0.65), (0, 0, 0), cer(0.3), segs=48, name="containment")
    geo.uvsphere(CR, (CX, CY, Z0 + 1.3), cer(0.3), 48, 14, scale=(1, 1, 0.42), cut_below=0.0, name="dome")
    for z in (0.35, 0.9):
        geo.torus(CR + 0.01, 0.02, (CX, CY, Z0 + z), (0, 0, 0), ti(), 48, 4)
    core = glow(PLASMA, 4.0, 'core')
    porthole(CX, CY - CR, Z0 + 0.62, 0.16, core)
    geo.torus(CR + 0.012, 0.015, (CX, CY, Z0 + 1.1), (0, 0, 0), st, 48, 4)
    # turbine hall (back right)
    geo.box((1.6, 1.0, 0.85), (0.95, 1.25, Z0 + 0.425), (0, 0, 0), cer(0.5), 0.03, name="turbinehall")
    geo.box((1.7, 1.1, 0.05), (0.95, 1.25, Z0 + 0.875), (0, 0, 0), ti_dark(), 0.01)
    for x in (0.55, 1.35):
        geo.cyl(0.14, 0.12, (x, 1.25, Z0 + 0.96), (0, 0, 0), ti(), segs=16, name="vent")
    strip(0.95, 0.735, Z0 + 0.6, 1.0, st, 'S', 0.025)
    # radiator banks (front right): two rows of vertical fins on a coolant header
    for row, y in enumerate((-0.35, -1.25)):
        geo.cyl(0.07, 2.0, (0.95, y, Z0 + 0.12), (0, 0, 0), mli(), segs=12, axis='X', name="header")
        for x in (0.45, 1.45):
            radiator(x, y, Z0 + 0.17, 0.92, 0.72, along='X')
            for dx in (-0.3, 0.0, 0.3):
                geo.cyl(0.018, 0.72, (x + dx, y - 0.025, Z0 + 0.53), (0, 0, 0), ti(), segs=6, name="riser")
    geo.tube([(CX + 0.6, CY - 0.4, Z0 + 0.3), (-0.2, -0.35, Z0 + 0.12)], 0.06, mli(), "coolant")
    geo.tube([(-0.2, -0.35, Z0 + 0.12), (-0.2, -1.25, Z0 + 0.12)], 0.06, mli(), "coolant")
    geo.tube([(CX + 0.55, CY + 0.35, Z0 + 0.5), (0.2, 1.1, Z0 + 0.5)], 0.06, ti(), "steam")
    for x in (-0.25, 0.0):
        geo.cyl(0.1, 0.22, (x, 0.2, Z0 + 0.11), (0, 0, 0), ti(), segs=16, name="pump")
    # control kiosk with the mark (front left)
    kiosk(ctx, -1.45, -1.55, Z0, 0.6, 0.4, 0.42)
    l_ok = lamp(-1.2, -1.755, Z0 + 0.12, 'ok', 'S', 0.024)

    def idle():
        set_emit([core, l_ok], 0.1)

    return dict(idle=idle)


# =============================================================================================== shielded habitat (13)
@building("shielded_habitat", frames=1, idle=True)
def shielded_habitat(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    lit = glow('F2E3C4', 1.6, 'habwin')
    jacket = water_jacket()
    # hub drum wrapped in a water wall, ceramic crown with a skylight
    HX, HY = 0.0, 0.35
    geo.cyl(1.0, 1.05, (HX, HY, Z0 + 0.525), (0, 0, 0), jacket, segs=48, name="hubjacket")
    for z in (0.12, 0.45, 0.8, 1.04):
        geo.torus(1.01, 0.022, (HX, HY, Z0 + z), (0, 0, 0), ti(), 48, 4, name="hoop")
    for k in range(12):
        a = k * math.pi / 6
        geo.box((0.04, 0.05, 0.98), (HX + 1.01 * math.cos(a), HY + 1.01 * math.sin(a), Z0 + 0.52), (0, 0, a), ti(),
                0.0, name="stave")
    geo.cyl(0.95, 0.3, (HX, HY, Z0 + 1.2), (0, 0, 0), cer(0.25), segs=48, r2=0.75, name="crown")
    geo.cyl(0.5, 0.03, (HX, HY, Z0 + 1.36), (0, 0, 0), lit, segs=32, name="skylight")
    geo.torus(0.52, 0.03, (HX, HY, Z0 + 1.36), (0, 0, 0), ti(), 32, 4)
    geo.cyl(0.025, 0.7, (HX + 0.5, HY + 0.45, Z0 + 1.6), (0, 0, 0), ti(), segs=6, name="mast")
    lamp(HX + 0.5, HY + 0.45, Z0 + 1.96, 'cool', 'U', 0.03)
    # three jacketed modules (west, east, north) with lit windows through the water wall
    for (dx, dy, axis, L) in ((-1.6, 0.0, 'X', 1.3), (1.6, 0.0, 'X', 1.3), (0.0, 1.55, 'Y', 1.0)):
        mx, my = HX + dx, HY + dy
        geo.cyl(0.5, L, (mx, my, Z0 + 0.5), (0, 0, 0), jacket, segs=32, axis=axis, name="module")
        for f in (-0.4, 0.0, 0.4):
            if axis == 'X':
                ring_x(mx + f * L, my, Z0 + 0.5, 0.51, 0.022, ti(), 32)
            else:
                ring_y(mx, my + f * L, Z0 + 0.5, 0.51, 0.022, ti(), 32)
        cap = (mx + (L / 2) * (1 if dx > 0 else -1), my, Z0 + 0.5) if axis == 'X' else (mx, my + L / 2, Z0 + 0.5)
        geo.uvsphere(0.5, cap, cer(0.25), 28, 12, scale=(0.35, 1, 1) if axis == 'X' else (1, 0.35, 1), name="endcap")
        if axis == 'X':
            for wx in (-0.25, 0.25):
                porthole(mx + wx, my - 0.51, Z0 + 0.55, 0.07, lit)
        geo.box((0.6 if axis == 'X' else 0.3, 0.3 if axis == 'X' else 0.6, 0.06), (mx, my, Z0 + 0.04), (0, 0, 0),
                ti_dark(), 0.01)
    # south airlock and respawn beacon, radiators, plinth with the mark (front left)
    geo.cyl(0.36, 0.7, (HX, HY - 1.3, Z0 + 0.38), (0, 0, 0), cer(0.25), segs=28, axis='Y', name="airlock")
    ring_y(HX, HY - 1.6, Z0 + 0.38, 0.37, 0.025, ti(), 28)
    geo.cyl(0.28, 0.03, (HX, HY - 1.66, Z0 + 0.36), (0, 0, 0), ti_dark(), segs=28, axis='Y', name="hatch")
    geo.box((0.34, 0.012, 0.025), (HX, HY - 1.68, Z0 + 0.1), (0, 0, 0), st, 0.0)
    respawn = lamp(HX + 0.5, HY - 1.6, Z0 + 0.4, 'ok', 'S', 0.035)
    for x in (1.6, 2.0):
        radiator(x, -1.4, Z0, 0.7, 0.7, along='Y')
    geo.box((0.5, 0.2, 0.26), (-1.85, -2.1, Z0 + 0.13), (0, 0, 0), cer(0.25), 0.02, name="plinth")
    kit.mark(ctx, -1.95, -2.21, Z0 + 0.13, size=0.24)

    def idle():
        set_emit([lit, respawn], 0.1)

    return dict(idle=idle)


# =============================================================================================== orbital dispatch (13)
@building("orbital_dispatch", frames=F(16), fps=12, idle=True)
def orbital_dispatch(ctx):
    wskirt(ctx)
    Z0 = deck(ctx, seams=0.5)
    st = cat_strip(ctx)
    # launch pad (east) with a dispatch lander on its legs
    LX, LY = 0.85, 0.45
    geo.cyl(0.85, 0.04, (LX, LY, Z0 + 0.02), (0, 0, 0), ti_dark(), segs=40, name="launchpad")
    geo.annulus((LX, LY), 0.74, 0.78, 0, 2 * math.pi, Z0 + 0.042, 40, glow(PLASMA, 2.0, 'padring'), "ring")
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        kit.beam((LX + 0.18 * math.cos(a), LY + 0.18 * math.sin(a), Z0 + 0.45),
                 (LX + 0.46 * math.cos(a), LY + 0.46 * math.sin(a), Z0 + 0.05), 0.04, 0.04, ti(), 0.004, name="leg")
        geo.cyl(0.06, 0.02, (LX + 0.46 * math.cos(a), LY + 0.46 * math.sin(a), Z0 + 0.05), (0, 0, 0), ti_dark(),
                segs=12)
    geo.cyl(0.3, 0.75, (LX, LY, Z0 + 0.78), (0, 0, 0), cer(0.2), segs=32, name="lander")
    geo.cyl(0.3, 0.45, (LX, LY, Z0 + 1.38), (0, 0, 0), cer(0.2), segs=32, r2=0.08, name="nosecone")
    geo.cyl(0.305, 0.12, (LX, LY, Z0 + 0.95), (0, 0, 0), foil(), segs=32)
    geo.box((0.16, 0.02, 0.05), (LX, LY - 0.305, Z0 + 1.1), (0, 0, 0), st, 0.0)
    kit.lathe([(0.06, 0.0), (0.16, 0.18), (0.2, 0.22)], 20, ti_dark(), (LX, LY, Z0 + 0.42), (math.pi, 0, 0),
              name="bell", close=False)
    # control tower (back left): lit band, tracking dish (the moving part), dispatch board at its foot
    TX, TY = -1.05, 1.05
    geo.cyl(0.36, 1.5, (TX, TY, Z0 + 0.75), (0, 0, 0), cer(0.3), segs=32, name="tower")
    geo.cyl(0.365, 0.14, (TX, TY, Z0 + 1.32), (0, 0, 0), glow('CFE2F2', 1.4, 'towerband'), segs=32)
    geo.cyl(0.4, 0.05, (TX, TY, Z0 + 1.52), (0, 0, 0), ti_dark(), segs=32)
    dish = geo.group("dish", (TX, TY, Z0 + 1.55))
    with geo.under(dish):
        geo.cyl(0.05, 0.2, (0, 0, 0.1), (0, 0, 0), ti(), segs=10)
        kit.lathe([(0.0, 0.0), (0.18, 0.04), (0.32, 0.12)], 28, cer(0.0), (0, -0.04, 0.26), (-0.9, 0, 0),
                  name="dishbowl", close=False)
        geo.cyl(0.012, 0.22, (0, -0.12, 0.33), (-0.9, 0, 0), ti(), segs=6)
    board = glow(PLASMA, 1.8, 'board')
    geo.box((0.8, 0.05, 0.4), (TX, TY - 0.55, Z0 + 0.3), (0, 0, 0), ti_dark(), 0.02, name="boardframe")
    geo.box((0.7, 0.02, 0.3), (TX, TY - 0.585, Z0 + 0.3), (0, 0, 0), board, 0.0, name="board")
    # cargo containers staged for loading + loader arm (front)
    for k, (cx, cy, cz) in enumerate(((-0.2, -0.95, 0), (0.45, -0.95, 0), (-0.2, -0.95, 1), (0.45, -1.55, 0))):
        geo.box((0.6, 0.5, 0.36), (cx, cy, Z0 + 0.18 + cz * 0.37), (0, 0, 0), cer(0.25) if k % 2 else comp(), 0.02,
                name="container")
        geo.box((0.4, 0.3, 0.012), (cx, cy, Z0 + 0.365 + cz * 0.37), (0, 0, 0), foil(), 0.0)
    kit.beam((0.95, -0.6, Z0), (0.95, -0.6, Z0 + 0.9), 0.08, 0.08, ti(), 0.006, name="loaderpost")
    kit.beam((0.95, -0.6, Z0 + 0.9), (LX, LY - 0.3, Z0 + 0.95), 0.06, 0.06, ti(), 0.006, name="loaderarm")
    kiosk(ctx, -1.45, -1.55, Z0, 0.55, 0.36, 0.4)
    strip(0.6, -1.97, Z0 - 0.03, 1.8, st, 'S', 0.02)

    def anim(i, n):
        turn(dish, 'z', 0.6 * math.sin(2 * math.pi * i / n))

    def idle():
        turn(dish, 'z', 0.0)

    return dict(anim=anim, idle=idle)
