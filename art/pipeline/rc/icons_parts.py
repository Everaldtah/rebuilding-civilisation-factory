"""Item icons for parts (ART_DIRECTION 8): components, weapons, tools, story items and vehicles.

Imported by rc/icons.py just before registration; adds families (@family) and assignments (A) the same way icons.py
does. Every family builds one object (or a small stack) around the origin, base near z = 0, roughly 0.3-0.5 units
across; the icon rig turns it 30 deg, looks down 35 deg and frames it to the safe area.

Conventions used here: local -Y is the front (faces the camera), "face" rotations tilt a flat thing toward the camera,
"lean" groups stand long things diagonally in the XZ plane (handle bottom-left, head top-right).
"""
import math
import random

from . import geo, kit
from . import mat as M
from .icons import (A, family, pl, met, paint, band, hexc, shade, liquid_mat)

R = math.radians


# ------------------------------------------------------------------------------------------------ helpers
def glow(c, s=2.5):
    return M.get('emit', color=c, strength=s)


def glass(t='E8F2F4', tr=0.6):
    return M.get('glass', tint=t, trans=tr)


def ti():
    return M.get('metal', kind='titanium', rust=0.0, wear=0.2)


def alu():
    return M.get('metal', kind='alu', rust=0.0, wear=0.2)


def cer(t='ceramic'):
    return M.get('ceramic', tone=t)


def wood(t='mid'):
    return M.get('wood', tone=t)


def dark():
    return pl('23262B', 0.45, 0.3)


def face(t=50):
    """Rotation that turns a local +Z face toward the camera (55 = square on)."""
    return (R(t), 0.0, 0.0)


def lean(name="lean", tilt=0.75, loc=(0, 0, 0)):
    """Group standing in the XZ plane, tilted so local +Z points up-right."""
    return geo.group(name, loc, (0.0, tilt, 0.0))


def box(s, loc, m, bev=0.01, rot=(0, 0, 0)):
    return geo.box(s, loc, rot, m, bev)


def cy(r, h, loc, m, rot=(0, 0, 0), segs=20, r2=None, axis='Z', bev=0.004, cap=None):
    return geo.cyl(r, h, loc, rot, m, cap, segs=segs, r2=r2, axis=axis, bev=bev)


def sph(r, loc, m, scale=(1, 1, 1), sub=2):
    return geo.sphere(r, loc, m, sub, scale=scale)


def arc_pts(r, a0, a1, n=12, c=(0, 0, 0), plane='XZ'):
    pts = []
    for k in range(n + 1):
        a = R(a0 + (a1 - a0) * k / n)
        if plane == 'XZ':
            pts.append((c[0] + r * math.cos(a), c[1], c[2] + r * math.sin(a)))
        else:
            pts.append((c[0] + r * math.cos(a), c[1] + r * math.sin(a), c[2]))
    return pts


def bell(r0, r1, h, loc, m, segs=24, inner=None):
    """Rocket bell: throat r0 at the top, exit r1 at the bottom (open, with a dark inside)."""
    prof = [(r1, 0.0), (r1 * 0.97, h * 0.08)]
    for k in range(1, 7):
        t = k / 6
        prof.append((r0 + (r1 - r0) * (1 - t) ** 1.8, h * t))
    ob = kit.lathe(prof, segs, m, loc, name="bell", close=False)
    kit.lathe([(0, h * 0.35), (r1 * 0.93, h * 0.02), (r1 * 0.94, h * 0.0), (0, h * 0.34)], segs,
              inner or pl('1A1A1C', 0.6), loc, name="bell_in")
    return ob


def pv():
    """Matte blue photovoltaic surface: the glossy 'solar' material mirrors the sky grey when tilted to camera."""
    return pl('2D5BA8', 0.55, 0.0)


def bell_g(loc, rot, r0, r1, h, m, segs=16):
    """A bell in its own group, so the whole bell (shell + dark inside) turns together."""
    g = geo.group("bellg", loc, rot)
    with geo.under(g):
        bell(r0, r1, h, (0, 0, 0), m, segs)
    return g


def rotor(loc, r, m, blade=None):
    """Ducted rotor ring seen from above."""
    geo.torus(r, r * 0.24, loc, (0, 0, 0), m, 24, 6)
    for k in range(2):
        geo.box((r * 1.8, r * 0.22, 0.006), loc, (0, 0, R(90 * k + 20)), blade or pl('2A2D31', 0.5), 0.0)


# ================================================================================================ gears, coils, wire
@family("gearpart")
def gearpart(ctx, it, wood_=False):
    if not wood_:
        m = met('iron', 0.08)
        g = geo.group("gear", (0, 0, 0.22), face(42))
        with geo.under(g):
            kit.gear((0, 0, 0), 0.23, 14, 0.075, m)
            cy(0.06, 0.13, (0, 0, 0), m, segs=16)
            cy(0.03, 0.135, (0, 0, 0), pl('15171A', 0.6), segs=12)
            box((0.012, 0.02, 0.136), (0.0, 0.035, 0), pl('15171A', 0.6), 0.0)
            for k in range(5):
                a = R(72 * k + 18)
                cy(0.022, 0.08, (0.135 * math.cos(a), 0.135 * math.sin(a), 0), pl('2A2C30', 0.6), segs=10)
        return
    m = wood('fresh')
    g = geo.group("wgear", (0, 0, 0.24), face(42))
    with geo.under(g):
        cy(0.17, 0.09, (0, 0, 0), m, segs=28, cap=M.get('endgrain', tone='fresh'))
        for k in range(10):
            a = 2 * math.pi * k / 10
            geo.cyl(0.03, 0.09, (0.2 * math.cos(a), 0.2 * math.sin(a), 0), (0, R(90), a), wood('mid'),
                         M.get('endgrain', tone='mid'), segs=10, bev=0.004)
        box((0.07, 0.07, 0.1), (0, 0, 0), pl('1E1A16', 0.8), 0.004)
        for k in range(4):
            a = 2 * math.pi * k / 4 + 0.4
            cy(0.012, 0.1, (0.1 * math.cos(a), 0.1 * math.sin(a), 0), wood('dark'), segs=8)


@family("spool")
def spool(ctx, it, kind="copper"):
    if kind == "copper":
        fl = wood('mid')
        cy(0.17, 0.035, (0, 0, 0.0175), fl, segs=28)
        cy(0.17, 0.035, (0, 0, 0.3), fl, segs=28)
        cu = M.get('metal', kind='copper', rust=0.0, wear=0.1)
        cy(0.135, 0.25, (0, 0, 0.16), cu, segs=32)
        for k in range(9):
            geo.torus(0.136, 0.008, (0, 0, 0.05 + k * 0.026), (0, 0, 0), cu, 32, 4)
        cy(0.035, 0.34, (0, 0, 0.16), pl('1E1A16', 0.8), segs=12)
        geo.tube([(0.13, -0.05, 0.27), (0.2, -0.12, 0.2), (0.26, -0.1, 0.06), (0.3, -0.16, 0.01)], 0.009, cu, res=6)
    elif kind == "tether":
        g = geo.group("drum", (0, 0, 0.17), (0, 0, 0))
        with geo.under(g):
            for x in (-0.2, 0.2):
                cy(0.17, 0.03, (x, 0, 0), met('steel', 0.0), axis='X', segs=32)
            cab = pl('9AA3AD', 0.3, 0.8)
            cy(0.13, 0.37, (0, 0, 0), cab, axis='X', segs=32)
            for k in range(12):
                geo.torus(0.131, 0.007, (-0.175 + k * 0.032, 0, 0), (0, R(90), 0), cab, 28, 4)
            cy(0.03, 0.46, (0, 0, 0), met('dark'), axis='X', segs=12)
        geo.box((0.5, 0.1, 0.04), (0, 0, 0.02), (0, 0, 0), met('dark'), 0.006)
        geo.tube([(0.0, -0.13, 0.17), (0.08, -0.22, 0.08), (0.24, -0.24, 0.02), (0.36, -0.2, 0.01)], 0.012,
                 pl('B0BEC5', 0.3, 0.8), res=6)
    elif kind == "super":
        g = geo.group("sc", (0, 0, 0.21), face(45))
        with geo.under(g):
            geo.torus(0.17, 0.06, (0, 0, 0), (0, 0, 0), pl('3FA9BC', 0.25, 0.6), 40, 14)
            for k in range(8):
                a = 2 * math.pi * k / 8
                gg = geo.group("jk", (0.17 * math.cos(a), 0.17 * math.sin(a), 0), (0, 0, a))
                with geo.under(gg):
                    geo.torus(0.07, 0.012, (0, 0, 0), (R(90), 0, 0), pl('E8F6FA', 0.4), 16, 5)
            geo.torus(0.17, 0.025, (0, 0, 0.0), (0, 0, 0), glow('7FF3FF', 1.6), 40, 6).scale = (1, 1, 0.4)
        geo.tube([(0.12, -0.05, 0.08), (0.2, -0.14, 0.03), (0.32, -0.12, 0.02)], 0.016, met('steel'), res=6)
    else:  # driver coil: square frame with a round bore and a thick copper winding
        g = geo.group("dc", (0, 0, 0.22), face(40))
        with geo.under(g):
            box((0.42, 0.42, 0.06), (0, 0, -0.03), met('dark', 0.1), 0.02)
            cu = M.get('metal', kind='copper', rust=0.0, wear=0.15)
            geo.torus(0.15, 0.05, (0, 0, 0.03), (0, 0, 0), cu, 40, 4)
            for k in range(5):
                geo.torus(0.115 + k * 0.018, 0.008, (0, 0, 0.082), (0, 0, 0), shade_m('B87333', 0.8 + 0.06 * k), 40, 4)
            cy(0.09, 0.08, (0, 0, 0.0), pl('101214', 0.7), segs=24)
            for (x, y) in ((-0.17, -0.17), (0.17, -0.17), (-0.17, 0.17), (0.17, 0.17)):
                cy(0.018, 0.03, (x, y, 0.01), met('steel'), segs=8)


def shade_m(c, k, rough=0.3, metal=1.0):
    return pl(shade(c.lstrip('#'), k), rough, metal)


# ================================================================================================ electronics
@family("board")
def board(ctx, it, kind="ic"):
    c = hexc(it)
    g = geo.group("board", (0, 0, 0.04), face(28))
    with geo.under(g):
        if kind == "tubes":
            box((0.44, 0.3, 0.025), (0, 0, 0), pl('6B4A2A', 0.6), 0.004)
            cu = met('copper')
            for y in (-0.08, 0.0, 0.08):
                box((0.36, 0.012, 0.004), (0, y, 0.014), cu, 0.0)
            for x in (-0.1, 0.08):
                kit.lathe([(0, 0), (0.045, 0), (0.048, 0.14), (0.03, 0.175), (0, 0.18)], 20, glass('F2E9D8', 0.5),
                          (x, 0.02, 0.012), name="tube")
                box((0.05, 0.02, 0.07), (x, 0.02, 0.07), met('steel'), 0.003)
                cy(0.012, 0.03, (x, 0.02, 0.12), glow('FF9A3C', 4.0), segs=8)
                cy(0.05, 0.025, (x, 0.02, 0.012), pl('1E1C1A', 0.5), segs=20)
            for k, cc in enumerate(['C0392B', '2E86C1', 'D4AC0D']):
                cy(0.016, 0.07, (0.16, -0.08 + k * 0.06, 0.03), pl('D8C49A', 0.5), axis='X', segs=10)
                cy(0.0165, 0.012, (0.16, -0.08 + k * 0.06, 0.03), pl(cc, 0.5), axis='X', segs=10)
        elif kind == "ic":
            box((0.44, 0.32, 0.022), (0, 0, 0), pl(c, 0.45), 0.004)
            gold = pl('D4AF37', 0.25, 1.0)
            for k in range(7):
                box((0.4, 0.008, 0.003), (0, -0.13 + k * 0.043, 0.0125), gold, 0.0)
            for (x, y, s) in ((-0.1, 0.04, 0.12), (0.09, 0.06, 0.09), (0.08, -0.08, 0.07)):
                box((s, s, 0.03), (x, y, 0.025), pl('1E2124', 0.35), 0.004)
                box((s * 0.5, s * 0.5, 0.002), (x, y, 0.041), pl('3A3F44', 0.3), 0.0)
                for j in range(5):
                    for sgn in (-1, 1):
                        box((0.008, 0.018, 0.006), (x - s * 0.4 + j * s * 0.2, y + sgn * (s / 2 + 0.006), 0.014),
                            pl('C8CCD0', 0.3, 1.0), 0.0)
            box((0.44, 0.04, 0.006), (0, -0.14, 0.014), gold, 0.0)
        elif kind == "module":
            box((0.34, 0.26, 0.08), (0, 0, 0.03), pl(c, 0.4, 0.2), 0.012)
            for k in range(7):
                box((0.012, 0.22, 0.06), (-0.135 + k * 0.045, 0.0, 0.1), alu(), 0.003)
            box((0.3, 0.03, 0.012), (0, -0.14, 0.0), pl('D4AF37', 0.25, 1.0), 0.002)
            cy(0.015, 0.01, (0.14, -0.1, 0.075), glow('7FE3C0', 3.0), segs=8)
        elif kind == "radhard":
            box((0.34, 0.34, 0.05), (0, 0, 0.0), pl(c, 0.45), 0.01)
            box((0.26, 0.26, 0.05), (0, 0, 0.045), met('steel', 0.0), 0.012)
            box((0.2, 0.2, 0.01), (0, 0, 0.072), pl('8C939C', 0.35, 1.0), 0.004)
            for (x, y) in ((-0.1, -0.1), (0.1, -0.1), (-0.1, 0.1), (0.1, 0.1)):
                cy(0.015, 0.012, (x, y, 0.075), met('dark'), segs=8)
            for k in range(6):
                for sgn in (-1, 1):
                    box((0.012, 0.05, 0.008), (-0.125 + k * 0.05, sgn * 0.19, -0.01), pl('C8CCD0', 0.3, 1.0), 0.0)
                    box((0.05, 0.012, 0.008), (sgn * 0.19, -0.125 + k * 0.05, -0.01), pl('C8CCD0', 0.3, 1.0), 0.0)
        elif kind == "sic":
            box((0.3, 0.3, 0.04), (0, 0, 0), cer('E9E4DA'), 0.008)
            box((0.14, 0.14, 0.02), (0, 0, 0.03), pl('D4AF37', 0.25, 1.0), 0.004)
            box((0.1, 0.1, 0.004), (0, 0, 0.042), pl(c, 0.4), 0.0)
            for k in range(7):
                for sgn in (-1, 1):
                    box((0.014, 0.07, 0.006), (-0.12 + k * 0.04, sgn * 0.18, -0.012), pl('D4AF37', 0.25, 1.0), 0.0)
                    box((0.07, 0.014, 0.006), (sgn * 0.18, -0.12 + k * 0.04, -0.012), pl('D4AF37', 0.25, 1.0), 0.0)


@family("transistor")
def transistor(ctx, it):
    g = geo.group("tr", (0, 0, 0), (0, 0, 0))
    with geo.under(g):
        for k, x in enumerate((-0.05, 0.0, 0.05)):
            box((0.018, 0.018, 0.2), (x, 0, 0.1), pl('C8CCD0', 0.3, 1.0), 0.002)
        cy(0.1, 0.17, (0, 0, 0.28), pl('1E2124', 0.35), segs=28)
        box((0.2, 0.06, 0.17), (0, 0.05, 0.28), pl('1E2124', 0.35), 0.004)
        box((0.15, 0.003, 0.03), (0, -0.101, 0.31), pl('C8CCD0', 0.6), 0.0)
        cy(0.1, 0.012, (0, 0, 0.37), pl('3A3F44', 0.35), segs=28)


@family("computer")
def computer(ctx, it, kind="desk"):
    c = hexc(it)
    if kind == "desk":
        box((0.42, 0.3, 0.2), (0, 0.04, 0.1), pl('C9C2B0', 0.5), 0.02)
        box((0.32, 0.3, 0.26), (0, 0.08, 0.33), pl('C9C2B0', 0.5), 0.03)
        box((0.24, 0.02, 0.18), (0, -0.075, 0.34), pl('0E1A12', 0.3), 0.01)
        box((0.2, 0.01, 0.14), (0, -0.086, 0.34), glow('5BE08A', 1.2), 0.004)
        box((0.4, 0.16, 0.03), (0, -0.2, 0.03), pl('B5AE9C', 0.5), 0.008)
        for k in range(10):
            for j in range(3):
                box((0.028, 0.03, 0.012), (-0.16 + k * 0.035, -0.24 + j * 0.04, 0.05), pl('3A3A3A', 0.5), 0.003)
        cy(0.012, 0.006, (0.15, -0.084, 0.2), glow('FF6A3C', 3.0), axis='Y', segs=8)
    else:  # navigation computer: dark armoured box, round radar scope, dials and switches
        box((0.4, 0.28, 0.3), (0, 0, 0.15), pl(c, 0.4, 0.3), 0.02)
        g = geo.group("scope", (-0.06, -0.142, 0.18), (R(90), 0, 0))
        with geo.under(g):
            cy(0.09, 0.02, (0, 0, 0), met('steel'), segs=32)
            cy(0.075, 0.022, (0, 0, 0), pl('0E1A14', 0.25), segs=32)
            geo.torus(0.045, 0.003, (0, 0, 0.012), (0, 0, 0), glow('5BE08A', 1.5), 28, 3)
            box((0.07, 0.004, 0.004), (0.035, 0.0, 0.0125), glow('A8FFB8', 2.0), 0.0, rot=(0, 0, R(30)))
        for k in range(3):
            g = geo.group("dial", (0.12, -0.142, 0.08 + k * 0.08), (R(90), 0, 0))
            with geo.under(g):
                cy(0.028, 0.02, (0, 0, 0), pl('E8E1CF', 0.4), segs=20)
                geo.torus(0.028, 0.005, (0, 0, 0.01), (0, 0, 0), met('brass'), 20, 3)
        for k in range(4):
            cy(0.008, 0.04, (-0.15 + k * 0.05, -0.15, 0.05), met('steel'), rot=(R(-70), 0, 0), segs=6)
        box((0.42, 0.3, 0.02), (0, 0, 0.31), met('dark'), 0.006)


@family("valve")
def valve(ctx, it, kind="tube"):
    if kind == "tube":
        cy(0.07, 0.06, (0, 0, 0.03), pl('1E1C1A', 0.5), segs=24)
        for k in range(5):
            a = 2 * math.pi * k / 5
            cy(0.01, 0.05, (0.045 * math.cos(a), 0.045 * math.sin(a), -0.01), met('steel'), segs=6)
        kit.lathe([(0, 0.06), (0.068, 0.06), (0.07, 0.3), (0.05, 0.36), (0.02, 0.39), (0.008, 0.41), (0, 0.41)], 28,
                  glass('F2E9D8', 0.55), (0, 0, 0), name="env")
        box((0.07, 0.03, 0.16), (0, 0, 0.19), pl('6A6E74', 0.4, 0.8), 0.003)
        box((0.012, 0.012, 0.2), (0.0, -0.02, 0.19), glow('FF9A3C', 4.0), 0.0)
        cy(0.05, 0.01, (0, 0, 0.29), met('steel'), segs=16)
    else:  # light bulb: round glass, glowing filament, screw base
        kit.lathe([(0, 0.0), (0.035, 0.0), (0.05, 0.02)] + [(0.05, 0.03 + k * 0.016) for k in range(6)] +
                  [(0.045, 0.13), (0, 0.13)], 20, met('brass'), (0, 0, 0), name="base")
        for k in range(5):
            geo.torus(0.052, 0.006, (0, 0, 0.04 + k * 0.018), (0, 0, 0), met('brass'), 20, 4)
        prof = [(0.045, 0.13), (0.06, 0.17), (0.12, 0.24), (0.135, 0.31), (0.12, 0.38), (0.07, 0.42), (0, 0.435)]
        kit.lathe(prof, 32, glass('FFF6D8', 0.45), (0, 0, 0), name="bulb")
        geo.tube([(-0.03, 0, 0.15), (-0.035, 0, 0.27), (-0.01, 0, 0.3), (0.01, 0, 0.28), (0.035, 0, 0.3), (0.03, 0, 0.15)],
                 0.006, glow('FFD27A', 6.0), res=6)
        sph(0.09, (0, 0, 0.3), glow('FFF3B0', 0.6))


@family("cell")
def cell(ctx, it):
    """Early battery: a glass jar cell with a copper plate, a zinc rod and two terminals."""
    kit.lathe([(0, 0), (0.12, 0), (0.125, 0.3), (0.118, 0.3), (0.113, 0.012), (0, 0.012)], 28, glass('DDEFF2', 0.5),
              (0, 0, 0), name="jar")
    cy(0.112, 0.2, (0, 0, 0.11), liquid_mat('4A8FB8'), segs=28)
    cy(0.13, 0.03, (0, 0, 0.31), wood('dark'), segs=28)
    box((0.03, 0.12, 0.3), (-0.05, 0, 0.2), met('copper', 0.2), 0.004)
    cy(0.025, 0.3, (0.06, 0, 0.2), pl('9AA0A6', 0.5, 0.6), segs=12)
    for x, cc in ((-0.05, 'C0392B'), (0.06, '1E1C1A')):
        cy(0.02, 0.05, (x, 0, 0.35), met('brass'), segs=12)
        cy(0.026, 0.012, (x, 0, 0.375), pl(cc, 0.4), segs=12)
    geo.tube([(-0.05, 0, 0.38), (-0.1, -0.06, 0.4), (-0.15, -0.12, 0.32), (-0.14, -0.14, 0.24)], 0.012,
             pl('C0392B', 0.5), res=6)


# ================================================================================================ optics, instruments
@family("lens")
def lens(ctx, it):
    g = geo.group("lens", (0, 0, 0.2), (R(-15), 0, 0))
    with geo.under(g):
        sph(0.17, (0, 0, 0), glass('E3F6FF', 0.45), scale=(1, 0.22, 1), sub=3)
        geo.torus(0.17, 0.018, (0, 0, 0), (R(90), 0, 0), met('brass'), 40, 8)
        sph(0.05, (-0.06, -0.035, 0.07), pl('FFFFFF', 0.1), scale=(1, 0.2, 0.6))
    box((0.16, 0.1, 0.05), (0, 0, 0.025), wood('mid'), 0.01)
    box((0.04, 0.04, 0.05), (0, 0, 0.06), met('brass'), 0.004)


@family("glasses")
def glasses(ctx, it):
    g = geo.group("gl", (0, 0, 0.12), (R(-10), 0, 0))
    wire = met('brass')
    with geo.under(g):
        for s in (-1, 1):
            geo.torus(0.1, 0.014, (s * 0.12, 0, 0), (R(90), 0, 0), wire, 36, 6)
            sph(0.1, (s * 0.12, 0, 0), glass('BFE6F5', 0.45), scale=(1, 0.08, 1), sub=3)
            geo.tube([(s * 0.22, 0, 0.02), (s * 0.24, 0.12, 0.02), (s * 0.24, 0.25, -0.02), (s * 0.23, 0.3, -0.08)],
                     0.01, wire, res=6)
        geo.tube([(-0.03, 0, 0.03), (0, 0, 0.055), (0.03, 0, 0.03)], 0.011, wire, res=6)


@family("flask")
def flask(ctx, it):
    prof = [(0, 0), (0.06, 0.004), (0.13, 0.05), (0.16, 0.13), (0.14, 0.22), (0.06, 0.28), (0.045, 0.3),
            (0.045, 0.43), (0.06, 0.44)]
    kit.lathe(prof, 32, glass('D8F2F8', 0.5), (0, 0, 0), name="flask")
    geo.torus(0.05, 0.01, (0, 0, 0.44), (0, 0, 0), glass('C8E6EE', 0.3), 20, 5)
    sph(0.05, (-0.08, -0.1, 0.16), pl('FFFFFF', 0.1), scale=(0.4, 0.2, 1))
    cy(0.13, 0.008, (0, 0, 0.06), liquid_mat('9ED8E8'), segs=28)


@family("instrument")
def instrument(ctx, it, kind="compass"):
    c = hexc(it)
    if kind == "compass":
        cy(0.18, 0.06, (0, 0, 0.03), met('brass'), segs=40)
        cy(0.16, 0.004, (0, 0, 0.062), pl('EFE7D2', 0.5), segs=40)
        for k in range(8):
            a = 2 * math.pi * k / 8
            L = 0.03 if k % 2 else 0.05
            box((0.006, L, 0.002), (0.13 * math.cos(a), 0.13 * math.sin(a), 0.065), pl('2A2622', 0.5), 0.0,
                rot=(0, 0, a - math.pi / 2))
        geo.prism([(-0.02, 0), (0.0, 0.13), (0.02, 0)], 0.008, (0, 0, 0.066), (0, 0, R(20)), paint('B03A2E', 0.0), 0.0)
        geo.prism([(-0.02, 0), (0.0, -0.13), (0.02, 0)], 0.008, (0, 0, 0.066), (0, 0, R(20)), pl('2A2D31', 0.4), 0.0)
        cy(0.012, 0.02, (0, 0, 0.07), met('brass'), segs=10)
        cy(0.165, 0.008, (0, 0, 0.075), glass('E8F4F8', 0.85), segs=40)
        g = geo.group("lid", (0, 0.18, 0.06), (R(-75), 0, 0))
        with geo.under(g):
            cy(0.18, 0.03, (0, 0.18, 0.0), met('brass'), segs=40)
        geo.torus(0.03, 0.008, (0, -0.2, 0.04), (R(90), 0, 0), met('brass'), 16, 5)
    elif kind == "sextant":
        # frame in the XZ plane: apex at the top, graduated arc at the bottom, index arm, small scope, handle
        g = geo.group("sx", (0, 0, 0.0), (R(-12), 0, 0))
        b = met('brass')
        ap = (0.0, 0.0, 0.44)
        with geo.under(g):
            arc = [(0.36 * math.cos(R(a)), 0.0, 0.44 - 0.36 * math.sin(R(a))) for a in range(58, 124, 6)]
            geo.tube(arc, 0.02, b, res=6)
            geo.tube([(p[0] * 1.06, -0.004, 0.44 - (0.44 - p[2]) * 1.06) for p in arc], 0.008, pl('E8E1CF', 0.5), res=6)
            for p in (arc[0], arc[len(arc) // 2], arc[-1]):
                geo.tube([ap, p], 0.013, b, res=2)
            geo.tube([ap, (0.36 * math.cos(R(80)), -0.02, 0.44 - 0.36 * math.sin(R(80)) - 0.03)], 0.014, met('steel'),
                     res=2)
            box((0.07, 0.014, 0.06), (0.0, -0.02, 0.45), glass('CFE6F0', 0.35), 0.004)
            box((0.08, 0.02, 0.012), (0.0, -0.02, 0.48), b, 0.003)
            cy(0.024, 0.22, (0.02, -0.04, 0.3), b, axis='X', segs=14)
            cy(0.03, 0.03, (-0.1, -0.04, 0.3), b, axis='X', segs=14)
            cy(0.03, 0.03, ap, b, axis='Y', segs=16)
            g2 = geo.group("hd", (0.0, 0.03, 0.22), (0, R(20), 0))
            with geo.under(g2):
                cy(0.028, 0.14, (0, 0, 0), wood('dark'), segs=12)
    elif kind == "telescope":
        g = geo.group("tel", (0, 0, 0.3), (0, R(-28), 0))
        b = met('brass')
        with geo.under(g):
            cy(0.06, 0.2, (0.14, 0, 0), pl(c, 0.4, 0.6), axis='X', segs=24)
            cy(0.05, 0.16, (-0.03, 0, 0), b, axis='X', segs=24)
            cy(0.04, 0.12, (-0.16, 0, 0), b, axis='X', segs=20)
            cy(0.022, 0.05, (-0.24, 0, 0), pl('2A2622', 0.5), axis='X', segs=12)
            for x in (0.24, 0.05, -0.1):
                geo.torus(0.062 if x > 0.1 else 0.052, 0.008, (x, 0, 0), (0, R(90), 0), b, 24, 4)
            cy(0.055, 0.006, (0.245, 0, 0), glass('BFE6F5', 0.4), axis='X', segs=24)
        for a in (90, 210, 330):
            p = (0.2 * math.cos(R(a)), 0.2 * math.sin(R(a)), 0.0)
            geo.tube([(0, 0, 0.27), p], 0.012, wood('mid'), res=2)
    elif kind == "camera":
        box((0.18, 0.24, 0.22), (0.12, 0.02, 0.13), wood('mid'), 0.015)
        for k in range(3):
            s = 0.2 - k * 0.035
            box((0.05, s, s), (-0.0 - k * 0.045, 0.02, 0.13), pl('2A2622', 0.7), 0.01)
        cy(0.05, 0.1, (-0.16, 0.02, 0.13), met('brass'), axis='X', segs=24)
        cy(0.042, 0.004, (-0.211, 0.02, 0.13), glass('9EC8D8', 0.3), axis='X', segs=24)
        box((0.02, 0.24, 0.24), (0.215, 0.02, 0.13), wood('dark'), 0.006)
        box((0.5, 0.14, 0.03), (0.0, 0.02, 0.015), wood('dark'), 0.006)
        cy(0.02, 0.03, (0.1, -0.06, 0.26), met('brass'), segs=10)
    elif kind == "phonograph":
        box((0.3, 0.3, 0.14), (0, 0, 0.07), wood('mid'), 0.015)
        cy(0.14, 0.012, (0, 0, 0.15), pl('16171A', 0.3), segs=36)
        cy(0.04, 0.014, (0, 0, 0.152), paint('B03A2E', 0.0), segs=20)
        geo.tube([(0.12, 0.1, 0.16), (0.1, 0.1, 0.24), (0.05, 0.06, 0.3)], 0.014, met('brass'), res=6)
        hg = geo.group("horn", (0.04, 0.05, 0.3), (R(-55), R(-25), 0))
        with geo.under(hg):
            prof = [(0.02, 0), (0.03, 0.08), (0.06, 0.16), (0.12, 0.24), (0.2, 0.29), (0.21, 0.3)]
            kit.lathe(prof, 32, met('brass'), (0, 0, 0), name="horn", close=False)
            kit.lathe([(0.0, 0.2), (0.19, 0.29), (0.0, 0.28)], 32, pl('3A2A14', 0.5), (0, 0, 0), name="horn_in")
        cy(0.018, 0.08, (0.17, 0.0, 0.08), met('brass'), axis='X', segs=10)
    elif kind == "radio":
        box((0.42, 0.24, 0.26), (0, 0, 0.13), pl(c, 0.45, 0.1), 0.02)
        box((0.2, 0.005, 0.16), (-0.08, -0.121, 0.14), pl('2A2D31', 0.8), 0.004)
        for k in range(6):
            box((0.18, 0.006, 0.008), (-0.08, -0.124, 0.08 + k * 0.024), met('steel'), 0.0)
        for k, z in enumerate((0.19, 0.09)):
            g = geo.group("knob", (0.12, -0.12, z), (R(90), 0, 0))
            with geo.under(g):
                cy(0.035, 0.03, (0, 0, 0.015), pl('1E1C1A', 0.4), segs=20)
                cy(0.042, 0.005, (0, 0, 0.0), pl('E8E1CF', 0.5), segs=24)
        cy(0.008, 0.5, (0.17, 0.08, 0.5), met('steel'), rot=(0, R(-12), 0), segs=6)
        sph(0.014, (0.22, 0.08, 0.75), met('steel'))
        box((0.14, 0.04, 0.03), (0, 0, 0.275), pl('1E1C1A', 0.5), 0.008)
    elif kind == "fieldphone":
        box((0.3, 0.22, 0.28), (0, 0, 0.14), wood('mid'), 0.015)
        for x in (-0.06, 0.06):
            g = geo.group("bell", (x, -0.112, 0.22), (R(90), 0, 0))
            with geo.under(g):
                sph(0.045, (0, 0, 0.0), met('brass'), scale=(1, 1, 0.6))
        cy(0.012, 0.04, (0, -0.13, 0.22), met('dark'), axis='Y', segs=8)
        g = geo.group("crank", (0.16, 0.0, 0.14), (0, 0, 0))
        with geo.under(g):
            cy(0.02, 0.03, (0, 0, 0), met('dark'), axis='X', segs=10)
            box((0.012, 0.012, 0.1), (0.02, 0, -0.05), met('dark'), 0.0)
            cy(0.014, 0.05, (0.04, 0, -0.1), wood('dark'), axis='X', segs=8)
        hs = geo.group("handset", (0, 0.0, 0.31), (0, 0, R(8)))
        with geo.under(hs):
            box((0.26, 0.05, 0.035), (0, 0, 0.02), pl('1E1C1A', 0.4), 0.012)
            for x in (-0.13, 0.13):
                cy(0.045, 0.05, (x, 0, 0.0), pl('1E1C1A', 0.4), segs=16)
        box((0.18, 0.005, 0.07), (0, -0.111, 0.08), pl(c, 0.5), 0.003)
        geo.tube([(-0.15, 0.02, 0.2), (-0.22, -0.05, 0.12), (-0.18, -0.12, 0.04), (-0.08, -0.16, 0.01)], 0.008,
                 pl('2A2622', 0.6), res=6)
    elif kind == "sonar":
        g = geo.group("son", (0, 0, 0.16), face(40))
        with geo.under(g):
            cy(0.17, 0.08, (0, 0, 0), met('brass'), segs=40)
            sph(0.15, (0, 0, 0.04), pl(c, 0.35, 0.3), scale=(1, 1, 0.35), sub=3)
            for k in range(3):
                geo.torus(0.05 + k * 0.035, 0.005, (0, 0, 0.075 - k * 0.012), (0, 0, 0), pl(shade(c, 1.3), 0.3), 32, 4)
            for k in range(8):
                a = 2 * math.pi * k / 8
                cy(0.012, 0.012, (0.16 * math.cos(a), 0.16 * math.sin(a), 0.045), met('steel'), segs=8)
        geo.tube([(0.1, 0.12, 0.12), (0.22, 0.18, 0.06), (0.3, 0.06, 0.02), (0.22, -0.08, 0.01)], 0.014,
                 pl('1E1C1A', 0.6), res=6)


@family("bearing")
def bearing(ctx, it):
    g = geo.group("br", (0, 0, 0.2), face(48))
    s = M.get('metal', kind='steel', rust=0.0, wear=0.05)
    with geo.under(g):
        kit.lathe([(0.17, -0.04), (0.2, -0.04), (0.2, 0.04), (0.17, 0.04)], 48, s, (0, 0, 0), name="outer")
        kit.lathe([(0.06, -0.04), (0.1, -0.04), (0.1, 0.04), (0.06, 0.04)], 40, s, (0, 0, 0), name="inner")
        for k in range(11):
            a = 2 * math.pi * k / 11
            sph(0.033, (0.135 * math.cos(a), 0.135 * math.sin(a), 0), pl('DDE2E6', 0.12, 1.0))
        geo.torus(0.135, 0.008, (0, 0, 0.03), (0, 0, 0), met('brass'), 48, 4)


@family("pulley")
def pulley(ctx, it):
    # a big grooved wooden sheave facing the camera, iron yoke and hook above, rope over it to a hanging weight
    cz = 0.3
    iron = met('iron', 0.2)
    g = geo.group("pu", (0, 0, 0.0), (0, 0, 0))
    with geo.under(g):
        cy(0.16, 0.07, (0, 0, cz), wood('fresh'), axis='Y', segs=32, cap=M.get('endgrain', tone='fresh'))
        geo.torus(0.165, 0.014, (0, 0, cz), (R(90), 0, 0), wood('dark'), 40, 5)
        cy(0.035, 0.1, (0, 0, cz), iron, axis='Y', segs=14)
        for y in (-0.05, 0.05):
            box((0.05, 0.014, 0.25), (0, y, cz + 0.1), iron, 0.006)
        box((0.07, 0.12, 0.03), (0, 0, cz + 0.23), iron, 0.008)
        geo.torus(0.04, 0.012, (0, 0, cz + 0.29), (R(90), 0, 0), iron, 20, 6)
        rp = M.get('rope')
        top = [(0.175 * math.cos(R(a)), -0.0, cz + 0.175 * math.sin(R(a))) for a in range(180, -1, -15)]
        geo.tube(top, 0.016, rp, res=4)
        geo.tube([(-0.175, 0, cz), (-0.175, 0, 0.1)], 0.016, rp, res=2)
        geo.tube([(0.175, 0, cz), (0.175, 0, 0.12), (0.2, -0.04, 0.03), (0.28, -0.08, 0.0)], 0.016, rp, res=4)
        geo.torus(0.03, 0.01, (-0.175, 0, 0.09), (R(90), 0, 0), iron, 16, 5)
        box((0.12, 0.1, 0.08), (-0.175, 0, 0.03), M.get('metal', kind='iron', rust=0.3), 0.012)


@family("magnet")
def magnet(ctx, it):
    c = hexc(it)
    g = geo.group("mag", (0, 0, 0.05), (R(-12), 0, R(0)))
    with geo.under(g):
        pts = arc_pts(0.13, 0, 180, 16, c=(0, 0, 0.26))
        geo.tube([(0.13, 0, 0.06)] + pts + [(-0.13, 0, 0.06)], 0.055, paint(c, 0.15), res=8, bevel_res=2)
        for x in (-0.13, 0.13):
            box((0.11, 0.11, 0.07), (x, 0, 0.035), M.get('metal', kind='steel', rust=0.0, wear=0.1), 0.01)


# ================================================================================================ engines
@family("engine")
def engine(ctx, it, kind="piston"):
    c = hexc(it)
    if kind == "piston":
        g = lean("pis", 0.5)
        with geo.under(g):
            s = met('steel', 0.0)
            cy(0.1, 0.14, (0, 0, 0.36), s, segs=32)
            for z in (0.33, 0.37, 0.41):
                geo.torus(0.1, 0.006, (0, 0, z), (0, 0, 0), pl('3A3E44', 0.4, 0.8), 32, 4)
            cy(0.03, 0.22, (0, 0, 0.32), met('steel'), axis='Y', segs=12)
            kit.beam((0, 0, 0.32), (0, 0, 0.08), 0.06, 0.035, pl(c, 0.35, 0.8))
            geo.torus(0.07, 0.025, (0, 0, 0.06), (R(90), 0, 0), pl(c, 0.35, 0.8), 28, 8)
            cy(0.045, 0.06, (0, 0, 0.06), met('brass'), axis='Y', segs=16)
            for x in (-0.06, 0.06):
                cy(0.012, 0.08, (x, 0, 0.0), met('dark'), segs=8)
    elif kind == "block":
        b = pl(c, 0.45, 0.6)
        box((0.4, 0.24, 0.22), (0, 0, 0.13), b, 0.02)
        box((0.36, 0.2, 0.06), (0, 0, 0.0), pl('2A2D31', 0.5, 0.4), 0.01)
        for k in range(4):
            box((0.08, 0.18, 0.08), (-0.135 + k * 0.09, 0, 0.28), pl(shade(c, 1.25), 0.4, 0.6), 0.015)
            cy(0.012, 0.04, (-0.135 + k * 0.09, -0.05, 0.34), pl('E9E4DA', 0.4), segs=8)
            geo.tube([(-0.135 + k * 0.09, -0.05, 0.36), (-0.1 + k * 0.05, -0.04, 0.42), (0.0, 0.05, 0.4)], 0.006,
                     paint('B03A2E', 0.0), res=4)
        geo.tube([(-0.16, 0.13, 0.26), (-0.0, 0.15, 0.24), (0.16, 0.13, 0.26), (0.24, 0.12, 0.16)], 0.025,
                 M.get('metal', kind='iron', rust=0.6), res=6)
        g = geo.group("pul", (0.215, -0.04, 0.12), (0, R(90), 0))
        with geo.under(g):
            cy(0.09, 0.03, (0, 0, 0), met('steel'), segs=28)
            cy(0.03, 0.04, (0, 0, 0.0), met('dark'), segs=12)
        box((0.1, 0.06, 0.08), (-0.06, -0.14, 0.12), met('dark'), 0.01)
    else:  # steam: riveted boiler, upright cylinder, flywheel, stack
        ir = M.get('metal', kind='iron', rust=0.3, wear=0.4)
        cy(0.12, 0.36, (0.02, 0.04, 0.14), pl(c, 0.45, 0.6), axis='X', segs=28)
        for x in (-0.12, 0.02, 0.16):
            geo.torus(0.122, 0.008, (x, 0.04, 0.14), (0, R(90), 0), met('brass'), 28, 4)
        cy(0.05, 0.22, (0.14, 0.04, 0.36), ir, segs=16)
        cy(0.065, 0.03, (0.14, 0.04, 0.48), ir, segs=16)
        kit.spoked_wheel((-0.12, -0.14, 0.2), 0.17, 0.035, 6, ir, ir)
        cy(0.02, 0.2, (-0.12, -0.06, 0.2), met('steel'), axis='Y', segs=10)
        cy(0.06, 0.1, (-0.06, 0.04, 0.3), met('brass'), segs=16)
        box((0.42, 0.24, 0.03), (0.0, 0.02, 0.015), wood('dark'), 0.006)


@family("nozzle")
def nozzle(ctx, it, style="bell"):
    c = hexc(it)
    if style == "bell":
        bell(0.06, 0.17, 0.28, (0, 0, 0), alu())
        cy(0.08, 0.12, (0, 0, 0.33), pl(c, 0.35, 0.8), segs=24)
        cy(0.11, 0.03, (0, 0, 0.41), met('dark'), segs=24)
        for s in (-1, 1):
            geo.tube([(s * 0.08, -0.02, 0.36), (s * 0.14, -0.06, 0.3), (s * 0.13, -0.08, 0.16), (s * 0.09, -0.06, 0.12)],
                     0.016, met('steel'), res=6)
        geo.torus(0.165, 0.01, (0, 0, 0.02), (0, 0, 0), met('steel'), 36, 4)
    elif style == "methalox":
        bell(0.07, 0.2, 0.3, (0, 0, 0), pl('3A3E44', 0.35, 0.9))
        cy(0.09, 0.12, (0, 0, 0.35), alu(), segs=24)
        for s in (-1, 1):
            cy(0.05, 0.16, (s * 0.14, 0.02, 0.36), pl(c, 0.35, 0.8), segs=20)
            cy(0.055, 0.02, (s * 0.14, 0.02, 0.45), met('dark'), segs=20)
            geo.tube([(s * 0.14, 0.02, 0.3), (s * 0.1, -0.02, 0.26), (s * 0.06, -0.03, 0.3)], 0.016, met('steel'), res=6)
        geo.torus(0.1, 0.014, (0, 0, 0.3), (0, 0, 0), met('brass'), 28, 5)
        box((0.4, 0.12, 0.03), (0, 0.02, 0.43), met('dark'), 0.008)
    elif style == "ntr":
        bell(0.06, 0.15, 0.22, (0, 0, 0), pl('4A4E54', 0.35, 0.9))
        cy(0.11, 0.26, (0, 0, 0.36), pl('B9C0C8', 0.4, 0.6), segs=28)
        cy(0.112, 0.05, (0, 0, 0.34), glow(c, 2.2), segs=28)
        for k in range(8):
            a = 2 * math.pi * k / 8
            box((0.06, 0.012, 0.2), (0.14 * math.cos(a), 0.14 * math.sin(a), 0.38), alu(), 0.003, rot=(0, 0, a))
        cy(0.12, 0.03, (0, 0, 0.5), met('dark'), segs=28)
        # trefoil-free radiation cue: three yellow dots on the band
        for k in range(3):
            a = R(-90 + (k - 1) * 18)
            sph(0.012, (0.114 * math.cos(a), 0.114 * math.sin(a), 0.42), paint('F2C230', 0.0), sub=1)
    elif style == "ion":
        g = geo.group("ion", (0, 0, 0.22), face(48))
        with geo.under(g):
            cy(0.2, 0.08, (0, 0, -0.03), alu(), segs=48)
            cy(0.17, 0.01, (0, 0, 0.012), glow(c, 2.0), segs=48)
            for k in range(-4, 5):
                box((0.34 * math.sqrt(max(0.0, 1 - (k / 4.6) ** 2)), 0.008, 0.012), (0, k * 0.036, 0.02),
                    met('dark'), 0.0)
            geo.torus(0.2, 0.014, (0, 0, 0.012), (0, 0, 0), met('steel'), 48, 5)
            cy(0.06, 0.1, (0, 0, -0.11), met('dark'), segs=16)
    elif style == "plasma":
        cy(0.035, 0.36, (0, 0, 0.2), glow(c, 2.6), segs=16)
        for k in range(3):
            geo.torus(0.1 - k * 0.012, 0.035, (0, 0, 0.1 + k * 0.12), (0, 0, 0), M.get('metal', kind='copper', rust=0.0),
                      32, 8)
        kit.lathe([(0.03, 0.0), (0.12, -0.05), (0.18, -0.06)], 32, alu(), (0, 0, 0.04), name="flare", close=False)
        cy(0.1, 0.04, (0, 0, 0.42), met('dark'), segs=24)
        for s in (-1, 1):
            box((0.03, 0.03, 0.4), (s * 0.13, 0, 0.22), alu(), 0.006)
    else:  # fusion: torus chamber, magnetic nozzle rings, teal glow
        geo.torus(0.15, 0.065, (0, 0, 0.36), (0, 0, 0), pl('C7CDD8', 0.35, 0.8), 40, 14)
        geo.torus(0.15, 0.02, (0, -0.0, 0.36), (0, 0, 0), glow(c, 2.0), 40, 6).scale = (1, 1, 1.0)
        for k in range(3):
            geo.torus(0.08 + k * 0.035, 0.016, (0, 0, 0.22 - k * 0.08), (0, 0, 0), M.get('metal', kind='copper', rust=0.0),
                      32, 6)
        cy(0.04, 0.3, (0, 0, 0.2), glow(c, 1.5), segs=16, r2=0.02)
        for k in range(4):
            a = 2 * math.pi * k / 4 + 0.4
            geo.tube([(0.15 * math.cos(a), 0.15 * math.sin(a), 0.32), (0.12 * math.cos(a), 0.12 * math.sin(a), 0.05)],
                     0.01, alu(), res=2)


# ================================================================================================ structures and tanks
@family("hull")
def hull(ctx, it, kind="tank"):
    c = hexc(it)
    if kind == "tank":
        g = geo.group("tank", (0, 0, 0.15), (0, 0, 0))
        with geo.under(g):
            m = pl(c, 0.3, 0.7)
            cy(0.13, 0.32, (0, 0, 0), m, axis='X', segs=32)
            for s in (-1, 1):
                sph(0.13, (s * 0.16, 0, 0), m, scale=(0.6, 1, 1), sub=3)
            for x in (-0.09, 0.09):
                geo.torus(0.133, 0.01, (x, 0, 0), (0, R(90), 0), met('dark'), 32, 4)
            cy(0.025, 0.05, (0, 0, 0.15), met('brass'), segs=12)
            box((0.2, 0.005, 0.05), (0, -0.131, 0.02), paint('E8A33D', 0.0), 0.002)
        for x in (-0.09, 0.09):
            box((0.04, 0.2, 0.06), (x, 0, 0.03), met('dark'), 0.006)
    elif kind == "lifesup":
        box((0.32, 0.22, 0.26), (0, 0.02, 0.13), pl('D8DEE2', 0.4, 0.3), 0.02)
        for k in range(5):
            box((0.16, 0.004, 0.012), (-0.05, -0.091, 0.08 + k * 0.03), met('dark'), 0.0)
        for (x, cc) in ((0.2, c), (0.28, 'E8EEF2')):
            cy(0.05, 0.3, (x, 0.04, 0.15), pl(cc, 0.3, 0.4), segs=20)
            sph(0.05, (x, 0.04, 0.3), pl(cc, 0.3, 0.4), sub=2)
        cy(0.035, 0.008, (0.08, -0.092, 0.2), glow('7FE3C0', 2.5), axis='Y', segs=12)
        geo.tube([(-0.16, 0.0, 0.2), (-0.26, -0.06, 0.14), (-0.22, -0.16, 0.05), (-0.1, -0.16, 0.02)], 0.018,
                 pl('2A2B2E', 0.6), res=6)
    elif kind == "shield":
        g = geo.group("hs", (0, 0, 0.16), face(52))
        with geo.under(g):
            kit.lathe([(0, 0.06), (0.12, 0.05), (0.2, 0.02), (0.24, -0.02), (0.24, -0.05), (0, -0.05)], 40,
                      pl('2E2A27', 0.75), (0, 0, 0), name="dome")
            for k in range(3):
                geo.torus(0.07 + k * 0.06, 0.004, (0, 0, 0.055 - k * 0.012), (0, 0, 0), pl('15120F', 0.8), 40, 3)
            for k in range(10):
                a = 2 * math.pi * k / 10
                box((0.2, 0.006, 0.006), (0.13 * math.cos(a), 0.13 * math.sin(a), 0.035), pl('15120F', 0.8), 0.0,
                    rot=(0, -0.2, a))
            geo.torus(0.245, 0.018, (0, 0, -0.035), (0, 0, 0), alu(), 48, 5)
    elif kind == "frame":
        a = pl(c, 0.35, 0.8)
        for z in (0.03, 0.4):
            geo.torus(0.17, 0.018, (0, 0, z), (0, 0, 0), a, 36, 5)
        for k in range(8):
            t = 2 * math.pi * k / 8
            p0 = (0.17 * math.cos(t), 0.17 * math.sin(t), 0.03)
            p1 = (0.17 * math.cos(t), 0.17 * math.sin(t), 0.4)
            geo.tube([p0, p1], 0.012, a, res=2)
            t2 = t + 2 * math.pi / 8
            geo.tube([p0, (0.17 * math.cos(t2), 0.17 * math.sin(t2), 0.4)], 0.008, a, res=2)
    elif kind == "rocketpart":
        m = pl('E9ECEF', 0.4, 0.2)
        cy(0.18, 0.34, (0, 0, 0.17), m, segs=36)
        for z in (0.01, 0.33):
            geo.torus(0.182, 0.012, (0, 0, z), (0, 0, 0), alu(), 40, 4)
        band(0.12, 0.18, 0.06, '1E1E20')
        for k in range(6):
            a = 2 * math.pi * k / 6
            box((0.004, 0.006, 0.3), (0.181 * math.cos(a), 0.181 * math.sin(a), 0.17), pl('9AA0A6', 0.5), 0.0,
                rot=(0, 0, a))
        g = geo.group("win", (0.0, -0.18, 0.24), (R(90), 0, 0))
        with geo.under(g):
            cy(0.04, 0.02, (0, 0, 0), alu(), segs=20)
            cy(0.03, 0.022, (0, 0, 0), glass('7FB5D8', 0.3), segs=20)
    elif kind == "ring":
        g = geo.group("hr", (0, 0, 0.2), face(45))
        with geo.under(g):
            kit.lathe([(0.15, -0.05), (0.22, -0.05), (0.22, 0.05), (0.15, 0.05)], 48, pl(c, 0.4, 0.7), (0, 0, 0),
                      name="ring")
            for k in range(12):
                a = 2 * math.pi * k / 12
                box((0.05, 0.03, 0.11), (0.21 * math.cos(a), 0.21 * math.sin(a), 0), met('dark'), 0.006, rot=(0, 0, a))
            for k in range(24):
                a = 2 * math.pi * k / 24
                sph(0.006, (0.185 * math.cos(a), 0.185 * math.sin(a), 0.052), met('steel'), sub=1)
    elif kind == "planks":
        # upright, gently bulging panel of tarred planks with steel ribs on the face
        Rr, cz = 0.55, 0.26
        tar = pl('2E2218', 0.45)
        for k in range(7):
            a = R(-33 + k * 11)
            y, z = Rr - Rr * math.cos(a), cz + Rr * math.sin(a)
            box((0.46, 0.035, 0.1), (0, y, z), wood('mid') if k % 2 else tar, 0.006, rot=(-a, 0, 0))
        rib = M.get('metal', kind='iron', rust=0.35)
        for x in (-0.15, 0.0, 0.15):
            geo.tube([(x, Rr - (Rr + 0.025) * math.cos(R(a2)) - 0.0, cz + (Rr + 0.025) * math.sin(R(a2)))
                      for a2 in range(-36, 40, 8)], 0.016, rib, res=4)
            for a2 in (-24, 0, 24):
                sph(0.01, (x + 0.025, Rr - (Rr + 0.04) * math.cos(R(a2)), cz + (Rr + 0.04) * math.sin(R(a2))), met('steel'),
                    sub=1)
        box((0.5, 0.12, 0.04), (0, 0.06, -0.02), wood('dark'), 0.008)
    elif kind == "deep":
        # a curved hull wall bulging toward the camera; its top edge shows the steel / carbon / steel sandwich
        g = geo.group("dh", (0, 0.36, -0.05), (0, 0, 0))
        with geo.under(g):
            a0, a1 = R(215), R(325)
            h = 0.32
            geo.arc_sweep((0, 0), 0.47, a0, a1, 0.04, h, 0.0, 22, pl(c, 0.3, 0.85))
            geo.arc_sweep((0, 0), 0.425, a0, a1, 0.05, h, 0.0, 22, pl('1C1E22', 0.5, 0.1))
            geo.arc_sweep((0, 0), 0.38, a0, a1, 0.04, h, 0.0, 22, pl(shade(c, 1.15), 0.35, 0.85))
            for k in range(6):
                a = a0 + (a1 - a0) * (k + 0.5) / 6
                for zz in (0.05, 0.27):
                    sph(0.014, (0.492 * math.cos(a), 0.492 * math.sin(a), zz), met('steel'), sub=1)
            a = (a0 + a1) / 2
            g2 = geo.group("port", (0.49 * math.cos(a), 0.49 * math.sin(a), 0.16), (R(90), 0, 0))
            with geo.under(g2):
                cy(0.07, 0.03, (0, 0, 0), met('steel'), segs=24)
                cy(0.052, 0.034, (0, 0, 0), glass('6FA8DC', 0.3), segs=24)
    elif kind == "tube":
        g = geo.group("ts", (0, 0, 0.17), (0, 0, 0))
        with geo.under(g):
            kit.lathe([(0.15, -0.22), (0.17, -0.22), (0.17, 0.22), (0.15, 0.22)], 40, glass('CFF3F6', 0.6), (0, 0, 0),
                      rot=(0, R(90), 0), name="tube")
            for x in (-0.2, 0.0, 0.2):
                geo.torus(0.172, 0.02, (x, 0, 0), (0, R(90), 0), met('steel'), 40, 5)
            for y in (-0.06, 0.06):
                box((0.44, 0.02, 0.02), (0, y, -0.12), alu(), 0.003)
            box((0.44, 0.1, 0.01), (0, 0, -0.135), glow(c, 0.6), 0.0)
        for x in (-0.2, 0.2):
            box((0.05, 0.22, 0.05), (x, 0, 0.025), met('dark'), 0.006)
    elif kind == "watershield":
        g = geo.group("ws", (0, 0, 0.0), (R(-8), 0, 0))
        with geo.under(g):
            for y in (-0.045, 0.045):
                box((0.4, 0.02, 0.36), (0, y, 0.2), pl('9AA1AA', 0.35, 0.8), 0.006)
            box((0.38, 0.07, 0.34), (0, 0, 0.2), liquid_mat(c, 0.15), 0.004)
            box((0.42, 0.12, 0.03), (0, 0, 0.015), met('dark'), 0.006)
            for x in (-0.18, 0.18):
                for z in (0.05, 0.2, 0.35):
                    cy(0.012, 0.012, (x, -0.057, z), met('steel'), axis='Y', segs=8)
            for k in range(4):
                sph(0.012, (-0.1 + k * 0.06, -0.05, 0.28 - (k % 2) * 0.05), glass('DDF4FF', 0.2), sub=1)


@family("dish")
def dish(ctx, it, kind="comms"):
    c = hexc(it)
    g = geo.group("dish", (0, 0, 0.26), (R(50), 0, R(10)))
    with geo.under(g):
        m = pl('E8EBEE', 0.4, 0.2) if kind == "comms" else pl(c, 0.35, 0.6)
        kit.lathe([(0, 0), (0.1, 0.01), (0.18, 0.04), (0.22, 0.07), (0.215, 0.075), (0.17, 0.05), (0.1, 0.022),
                   (0, 0.012)], 40, m, (0, 0, 0), name="dish")
        for k in range(3):
            a = 2 * math.pi * k / 3
            geo.tube([(0.2 * math.cos(a), 0.2 * math.sin(a), 0.07), (0, 0, 0.2)], 0.006, met('steel'), res=2)
        cy(0.025, 0.05, (0, 0, 0.21), glow(c, 2.0) if kind != "comms" else met('dark'), segs=12)
    cy(0.03, 0.22, (0, 0.04, 0.11), met('dark'), segs=12)
    if kind == "comms":
        for a in (90, 210, 330):
            geo.tube([(0, 0.04, 0.05), (0.16 * math.cos(R(a)), 0.04 + 0.16 * math.sin(R(a)), 0.0)], 0.012, met('steel'),
                     res=2)
    else:
        a = pl('3A3E44', 0.4, 0.8)
        for (x, y) in ((-0.1, -0.06), (0.1, -0.06), (0.0, 0.12)):
            geo.tube([(x, y + 0.04, 0.0), (0, 0.04, 0.2)], 0.01, a, res=2)
        geo.torus(0.06, 0.012, (0, 0.04, 0.1), (0, 0, 0), a, 20, 4)
        geo.torus(0.035, 0.01, (0, 0.04, 0.2), (0, 0, 0), pl('E8F8FF', 0.3), 16, 4)


@family("panel")
def panel(ctx, it, kind="solar"):
    c = hexc(it)
    if kind == "solar":
        # one pseudo-square silicon wafer (clipped corners) under a glass sheet, silver bus bars, two tab ribbons
        g = geo.group("sp", (0, 0, 0.06), face(18))
        with geo.under(g):
            a, k = 0.2, 0.05
            wafer = [(-a + k, -a), (a - k, -a), (a, -a + k), (a, a - k), (a - k, a), (-a + k, a), (-a, a - k), (-a, -a + k)]
            geo.prism(wafer, 0.02, (0, 0, -0.01), (0, 0, 0), pv(), 0.004)
            silver = pl('D9DEE3', 0.2, 1.0)
            for x in (-0.09, 0.09):
                box((0.022, 0.42, 0.006), (x, 0, 0.012), silver, 0.0)
            for j in range(7):
                box((0.38, 0.005, 0.003), (0, -0.165 + j * 0.055, 0.011), pl('9AA4AE', 0.3, 0.9), 0.0)
            for (x, y) in ((-0.205, 0.0), (0.205, 0.0)):
                box((0.012, 0.42, 0.03), (x, y, 0.0), alu(), 0.003)
            for x in (-0.09, 0.09):
                box((0.022, 0.08, 0.006), (x, -0.25, 0.012), silver, 0.0)
    elif kind == "film":
        g = geo.group("tf", (0, 0.05, 0.07), (0, 0, 0))
        with geo.under(g):
            cy(0.07, 0.44, (0, 0.0, 0), alu(), axis='X', segs=28, cap=pl('9AA0A6', 0.4, 0.8))
            cy(0.03, 0.47, (0, 0, 0), met('dark'), axis='X', segs=12)
        geo.mesh([(-0.21, -0.02, 0.01), (0.21, -0.02, 0.01), (0.21, -0.36, 0.002), (-0.21, -0.36, 0.002)],
                         [(0, 1, 2, 3)], mat=M.get('solar', cell=0.05), name="sheet")
        for x in (-0.21, 0.21):
            box((0.012, 0.34, 0.006), (x, -0.19, 0.006), alu(), 0.0)
    elif kind == "statite":
        g = geo.group("st", (0, 0, 0.23), face(45))
        cf = pl('2B2E34', 0.4, 0.2)
        with geo.under(g):
            pts = [(0.22 * math.cos(R(60 * k + 30)), 0.22 * math.sin(R(60 * k + 30)), 0) for k in range(6)]
            for k in range(6):
                geo.tube([pts[k], pts[(k + 1) % 6]], 0.016, cf, res=2)
                geo.tube([pts[k], (0, 0, 0)], 0.01, cf, res=2)
                geo.tube([pts[k], pts[(k + 2) % 6]], 0.006, pl(c, 0.35, 0.7), res=2)
            cy(0.05, 0.04, (0, 0, 0), pl(c, 0.35, 0.8), segs=6)
            for p in pts:
                sph(0.022, p, pl(c, 0.35, 0.8), sub=1)
    else:  # dyson collector: hex mirror with a solar heart
        g = geo.group("dc", (0, 0, 0.23), face(45))
        with geo.under(g):
            pts = [(0.23 * math.cos(R(60 * k + 30)), 0.23 * math.sin(R(60 * k + 30))) for k in range(6)]
            geo.prism(pts, 0.015, (0, 0, -0.01), (0, 0, 0), M.get('foil', tone='goldfoil'), 0.003)
            for k in range(6):
                a = R(60 * k)
                tri = [(0.0, 0.0), (0.2 * math.cos(a - 0.45), 0.2 * math.sin(a - 0.45)),
                       (0.2 * math.cos(a + 0.45), 0.2 * math.sin(a + 0.45))]
                geo.prism(tri, 0.008, (0, 0, 0.006), (0, 0, 0), pl('F2F4F6', 0.05, 1.0), 0.0)
            geo.prism([(0.09 * math.cos(R(60 * k)), 0.09 * math.sin(R(60 * k))) for k in range(6)], 0.012, (0, 0, 0.01),
                      (0, 0, 0), pv(), 0.002)
            geo.torus(0.23, 0.01, (0, 0, 0.0), (0, 0, 0), pl(c, 0.3, 0.8), 6, 4)


# ================================================================================================ craft
@family("craft")
def craft(ctx, it, kind="rocket"):
    c = hexc(it)
    w = pl('ECEFF1', 0.4, 0.15)
    if kind in ("rocket", "transfer"):
        fat = kind == "transfer"
        r = 0.09 if not fat else 0.1
        cy(r, 0.4, (0, 0, 0.3), w, segs=32)
        kit.lathe([(r, 0.0), (r * 0.95, 0.06), (r * 0.7, 0.14), (r * 0.35, 0.2), (0, 0.23)], 32,
                  w if fat else paint('B03A2E', 0.05), (0, 0, 0.5), name="nose")
        band(0.38, r, 0.05, '1E1E20')
        if fat:
            g = geo.group("win", (0, -r, 0.55), (R(90), 0, 0))
            with geo.under(g):
                cy(0.025, 0.012, (0, 0, 0), glass('4F8FC0', 0.2), segs=16)
            for s in (-1, 1):
                cy(0.05, 0.3, (s * 0.15, 0, 0.22), w, segs=20)
                kit.lathe([(0.05, 0), (0.03, 0.06), (0, 0.08)], 20, paint(c, 0.05), (s * 0.15, 0, 0.37), name="bn")
                bell(0.025, 0.045, 0.07, (s * 0.15, 0, 0.0), met('dark'))
        for k in range(4):
            a = R(90 * k + 45)
            gg = geo.group("fin", (r * math.cos(a), r * math.sin(a), 0.1), (0, 0, a))
            with geo.under(gg):
                geo.prism([(0, 0), (0.1, -0.02), (0.1, 0.06), (0, 0.18)], 0.016, (0, 0.008, 0), (R(90), 0, 0),
                          paint('1E1E20' if not fat else '90A4AE', 0.05), 0.003)
        bell(0.04, 0.07, 0.1, (0, 0, 0.0), met('dark'))
    elif kind == "cargo":
        g = geo.group("cs", (0, 0, 0.16), (0, 0, 0))
        with geo.under(g):
            box((0.5, 0.14, 0.08), (0, 0, 0), pl(c, 0.4, 0.4), 0.02)
            for k in range(3):
                for j in (-1, 1):
                    box((0.13, 0.1, 0.1), (-0.12 + k * 0.14, j * 0.06, 0.08), paint(('E8A33D', '5DAAA1', 'C26E50')[k], 0.1),
                        0.01)
            box((0.12, 0.14, 0.12), (0.27, 0, 0.03), pl('E8EBEE', 0.4), 0.03)
            box((0.03, 0.1, 0.04), (0.33, 0, 0.06), glass('4F8FC0', 0.2), 0.008)
            for j in (-1, 1):
                bell_g((-0.33, j * 0.04, 0.0), (0, R(90), 0), 0.025, 0.05, 0.08, met('dark'))
            box((0.06, 0.36, 0.01), (-0.18, 0, -0.03), M.get('solar', cell=0.04), 0.002)
    else:  # bulk freighter: long spine, three big pods, radiators
        g = geo.group("bf", (0, 0, 0.14), (0, 0, 0))
        with geo.under(g):
            box((0.62, 0.05, 0.05), (0, 0, 0), alu(), 0.01)
            for k in range(3):
                cy(0.1, 0.15, (-0.16 + k * 0.17, 0, 0.0), pl(c, 0.4, 0.5), axis='X', segs=24)
                for x in (-0.07, 0.07):
                    geo.torus(0.1, 0.008, (-0.16 + k * 0.17 + x, 0, 0), (0, R(90), 0), met('dark'), 24, 4)
            box((0.1, 0.1, 0.1), (0.31, 0, 0.0), pl('E8EBEE', 0.4), 0.02)
            box((0.02, 0.07, 0.04), (0.36, 0, 0.02), glass('4F8FC0', 0.2), 0.006)
            for k in range(3):
                bell_g((-0.38, -0.05 + k * 0.05, 0.0), (0, R(90), 0), 0.025, 0.05, 0.08, met('dark'))
            for s in (-1, 1):
                box((0.18, 0.012, 0.12), (-0.2, s * 0.12, 0.0), pl('E8EBEE', 0.3), 0.003)


@family("bot")
def bot(ctx, it, kind="build"):
    c = hexc(it)
    body = paint(c, 0.15)
    if kind == "build":
        sph(0.12, (0, 0, 0.2), body, scale=(1.2, 1.0, 0.7), sub=3)
        for (x, y) in ((-0.18, -0.14), (0.18, -0.14), (-0.18, 0.14), (0.18, 0.14)):
            rotor((x, y, 0.24), 0.08, met('dark'))
            geo.tube([(x * 0.5, y * 0.5, 0.22), (x, y, 0.24)], 0.012, met('dark'), res=2)
        cy(0.025, 0.012, (0.0, -0.115, 0.22), glow('7FE3FF', 3.0), axis='Y', segs=12)
        geo.tube([(0.0, -0.05, 0.12), (0.03, -0.1, 0.05), (0.02, -0.14, 0.0)], 0.014, met('steel'), res=4)
        for s in (-1, 1):
            geo.tube([(0.02, -0.14, 0.0), (0.02 + s * 0.04, -0.16, -0.03)], 0.01, met('steel'), res=2)
    elif kind == "carry":
        sph(0.12, (0, 0, 0.26), body, scale=(1.1, 1.0, 0.75), sub=3)
        for s in (-1, 1):
            cy(0.05, 0.12, (s * 0.17, 0, 0.26), met('dark'), axis='X', segs=16)
            cy(0.035, 0.01, (s * 0.235, 0, 0.26), glow('B39DDB', 2.5), axis='X', segs=16)
        cy(0.03, 0.012, (0, -0.115, 0.28), glow('FFE08A', 3.0), axis='Y', segs=12)
        for s in (-1, 1):
            geo.tube([(s * 0.06, 0, 0.18), (s * 0.08, 0, 0.12)], 0.01, met('steel'), res=2)
        kit.crate(0, 0, 0.17, 0.0, 0.0, seed=3, tone='fresh', h=0.12)
    elif kind == "heavy":
        box((0.3, 0.2, 0.12), (0, 0, 0.3), body, 0.04)
        for k in range(6):
            a = 2 * math.pi * k / 6
            x, y = 0.26 * math.cos(a), 0.2 * math.sin(a)
            rotor((x, y, 0.36), 0.075, met('dark'))
            geo.tube([(x * 0.4, y * 0.4, 0.34), (x, y, 0.36)], 0.014, met('dark'), res=2)
        geo.tube([(0, 0, 0.24), (0, 0, 0.1)], 0.008, met('steel'), res=2)
        geo.tube([(0, 0, 0.1), (0.0, -0.03, 0.04), (0.04, -0.02, 0.0), (0.05, 0.02, 0.03)], 0.016, met('iron'), res=6)
        box((0.24, 0.005, 0.03), (0, -0.101, 0.3), paint('1E1E20', 0.0), 0.0)
    elif kind == "dysonbuild":
        g = geo.group("pan", (0, 0, 0.4), (R(10), 0, 0))
        with geo.under(g):
            geo.prism([(0.2 * math.cos(R(60 * k + 30)), 0.2 * math.sin(R(60 * k + 30))) for k in range(6)], 0.012,
                      (0, 0, 0), (0, 0, 0), M.get('foil', tone='goldfoil'), 0.002)
            geo.prism([(0.08 * math.cos(R(60 * k + 30)), 0.08 * math.sin(R(60 * k + 30))) for k in range(6)], 0.016,
                      (0, 0, 0.002), (0, 0, 0), M.get('solar', cell=0.03), 0.002)
        box((0.24, 0.16, 0.1), (0, 0, 0.22), body, 0.035)
        for (x, y) in ((-0.15, -0.1), (0.15, -0.1), (-0.15, 0.1), (0.15, 0.1)):
            cy(0.035, 0.06, (x, y, 0.16), met('dark'), segs=12)
            cy(0.025, 0.01, (x, y, 0.13), glow('FFB74D', 3.0), segs=12)
        for s in (-1, 1):
            geo.tube([(s * 0.08, 0, 0.27), (s * 0.08, 0, 0.39)], 0.01, met('steel'), res=2)
    else:  # dyson defence bot: angular red hull, lance emitter, fins
        geo.prism([(-0.2, 0.0), (0.0, -0.12), (0.24, 0.0), (0.0, 0.12)], 0.1, (0, 0, 0.18), (0, 0, 0), body, 0.012)
        cy(0.03, 0.18, (0.3, 0, 0.23), met('dark'), axis='X', segs=12)
        sph(0.03, (0.4, 0, 0.23), glow('FF8A80', 4.0))
        for s in (-1, 1):
            geo.prism([(0, 0), (-0.14, s * 0.0), (-0.18, s * 0.16)], 0.012, (0.0, s * 0.1, 0.23), (0, 0, 0),
                      pl('2A2D31', 0.4, 0.5), 0.003)
        cy(0.04, 0.02, (-0.1, 0, 0.29), glow('FFD54F', 2.0), segs=12)


# ================================================================================================ fuel, ammo, catalyst
@family("fuel")
def fuel(ctx, it, kind="rods"):
    c = hexc(it)
    if kind == "rods":
        g = lean("rods", 0.35)
        with geo.under(g):
            for k, (x, y) in enumerate(((-0.05, 0), (0.05, 0), (0.0, 0.07))):
                cy(0.042, 0.4, (x, y, 0.22), pl('B9C0C8', 0.35, 0.8), segs=20)
                for j in range(5):
                    geo.torus(0.043, 0.004, (x, y, 0.06 + j * 0.075), (0, 0, 0), pl('6A7078', 0.4, 0.8), 20, 3)
                cy(0.044, 0.03, (x, y, 0.43), glow(c, 1.8), segs=20)
            for z in (0.12, 0.32):
                geo.torus(0.1, 0.01, (0, 0.025, z), (0, 0, 0), met('dark'), 28, 4).scale = (1.05, 0.85, 1)
        for k, (x, y) in enumerate(((0.2, -0.1), (0.25, -0.02), (0.16, -0.18))):
            cy(0.035, 0.05, (x, y, 0.025), pl(c, 0.3, 0.3), segs=16)
    elif kind == "capsule":
        g = geo.group("cap", (0, 0, 0.12), (0, 0, 0))
        with geo.under(g):
            cy(0.11, 0.36, (0, 0, 0), pl('C7CDD8', 0.35, 0.8), axis='X', segs=32)
            for s, cc in ((-1, '7FA8FF'), (1, c)):
                cy(0.114, 0.12, (s * 0.09, 0, 0), glow(cc, 1.8), axis='X', segs=32)
            for x in (-0.18, 0.0, 0.18):
                geo.torus(0.112, 0.014, (x, 0, 0), (0, R(90), 0), met('dark'), 32, 5)
        for x in (-0.12, 0.12):
            box((0.04, 0.18, 0.04), (x, 0, 0.02), met('dark'), 0.006)
    elif kind == "slug":
        for k, (x, y) in enumerate(((-0.08, 0.02), (0.06, -0.04), (0.0, 0.1))):
            g = geo.group("slug", (x, y, 0), (0, 0, 0))
            with geo.under(g):
                cy(0.045, 0.22, (0, 0, 0.11), pl(c, 0.3, 0.9), segs=20)
                kit.lathe([(0.045, 0), (0.035, 0.05), (0.015, 0.08), (0, 0.085)], 20, pl(c, 0.3, 0.9), (0, 0, 0.22),
                          name="tip")
                cy(0.048, 0.04, (0, 0, 0.06), M.get('metal', kind='copper', rust=0.0), segs=20)
    elif kind == "ammo":
        box((0.38, 0.22, 0.12), (0, 0, 0.06), met('dark', 0.2), 0.012)
        box((0.36, 0.005, 0.05), (0, -0.111, 0.07), paint('6B7A3A', 0.2), 0.002)
        for i in range(5):
            for j in range(3):
                x, y = -0.14 + i * 0.07, -0.06 + j * 0.06
                cy(0.024, 0.12, (x, y, 0.17), M.get('metal', kind='brass', rust=0.0, wear=0.2), segs=14)
                kit.lathe([(0.02, 0), (0.016, 0.025), (0.006, 0.04), (0, 0.042)], 14, met('copper'), (x, y, 0.23),
                          name="tip")
        g = geo.group("lid", (0, 0.11, 0.12), (R(-70), 0, 0))
        with geo.under(g):
            box((0.38, 0.22, 0.02), (0, 0.11, 0.0), met('dark', 0.2), 0.008)
    else:  # catalyst: platinum gauze disc in a ring
        g = geo.group("cat", (0, 0, 0.2), face(45))
        with geo.under(g):
            cy(0.19, 0.012, (0, 0, 0), pl('E7ECF2', 0.2, 1.0), segs=48)
            for k in range(-6, 7):
                L = 0.38 * math.sqrt(max(0.0, 1 - (k / 6.6) ** 2))
                box((L, 0.006, 0.008), (0, k * 0.028, 0.008), pl('B9C0C8', 0.25, 1.0), 0.0)
                box((0.006, L, 0.008), (k * 0.028, 0, 0.008), pl('B9C0C8', 0.25, 1.0), 0.0)
            geo.torus(0.19, 0.022, (0, 0, 0.005), (0, 0, 0), met('brass'), 48, 6)
            for k in range(3):
                a = 2 * math.pi * k / 3
                box((0.03, 0.06, 0.03), (0.21 * math.cos(a), 0.21 * math.sin(a), 0.0), met('brass'), 0.005, rot=(0, 0, a))


# ================================================================================================ textiles
@family("textile")
def textile(ctx, it, kind="envelope"):
    c = hexc(it)
    if kind == "envelope":
        m = M.get('cloth', color=c, weave=0.6, dirt=0.1)
        geo.rock(0.2, (0, 0, 0.0), m, seed=7, squash=0.8, rough=0.08, subdiv=3, stretch=(1.15, 0.9))
        for k in range(6):
            a = R(k * 30 - 75)
            geo.tube([(0.22 * math.sin(a), -0.17 * math.cos(a), 0.02), (0.18 * math.sin(a), -0.14 * math.cos(a), 0.18),
                      (0.0, 0.0, 0.3)], 0.006, pl(shade(c, 0.7), 0.6), res=6)
        geo.torus(0.07, 0.014, (0, 0, 0.32), (0, 0, 0), met('iron', 0.3), 24, 6)
        for k in range(4):
            a = 2 * math.pi * k / 4 + 0.4
            geo.tube([(0.07 * math.cos(a), 0.07 * math.sin(a), 0.32), (0.2 * math.cos(a), 0.15 * math.sin(a), 0.1)],
                     0.006, M.get('rope'), res=2)
    else:  # sail: triangular canvas on a mast and boom
        mast = wood('mid')
        cy(0.016, 0.5, (-0.12, 0, 0.25), mast, segs=10)
        cy(0.012, 0.34, (0.05, 0, 0.06), mast, axis='X', segs=10)
        m = M.get('cloth', color=c, weave=1.0, dirt=0.15)
        geo.mesh([(-0.11, -0.005, 0.06), (0.21, -0.005, 0.07), (-0.11, -0.005, 0.48)], [(0, 1, 2)], mat=m, name="sail")
        geo.mesh([(-0.11, 0.005, 0.06), (-0.11, 0.005, 0.48), (0.21, 0.005, 0.07)], [(0, 1, 2)], mat=m, name="sail_b")
        for k in range(3):
            z = 0.15 + k * 0.1
            x1 = -0.11 + (0.32 * (0.48 - z) / 0.42)
            geo.tube([(-0.11, -0.008, z), (x1, -0.008, z - 0.01)], 0.004, pl(shade(c, 0.8), 0.7), res=2)
        geo.tube([(0.21, 0, 0.07), (0.26, -0.06, 0.02), (0.3, -0.12, 0.0)], 0.007, M.get('rope'), res=4)
        box((0.14, 0.1, 0.03), (-0.12, 0, 0.015), wood('dark'), 0.006)


# ================================================================================================ warp parts
@family("warp")
def warp(ctx, it, kind="core"):
    c = hexc(it)
    if kind == "canopy":
        cy(0.2, 0.05, (0, 0, 0.025), pl('3A3F48', 0.35, 0.7), segs=40)
        geo.uvsphere(0.19, (0, 0, 0.05), glass('3F6E9A', 0.45), 40, 20, scale=(1, 1, 0.9), cut_below=0.0)
        for k in range(4):
            a = R(45 * k)
            gg = geo.group("rib", (0, 0, 0.05), (0, 0, a))
            with geo.under(gg):
                geo.tube(arc_pts(0.192, 0, 180, 14, plane='XZ'), 0.008, pl('C7CDD8', 0.3, 0.8), res=4)
        sph(0.04, (-0.07, -0.12, 0.15), pl('FFFFFF', 0.05), scale=(0.6, 0.2, 1))
    elif kind == "core":
        g = geo.group("core", (0, 0, 0.22), (R(20), R(25), R(10)))
        with geo.under(g):
            box((0.22, 0.22, 0.22), (0, 0, 0), glass('C9B6FF', 0.35), 0.03)
            sph(0.07, (0, 0, 0), glow(c, 3.0))
            for ax in (0, 1):
                geo.torus(0.16, 0.012, (0, 0, 0), (R(90) * ax, R(90) * (1 - ax), 0), pl('B85A28', 0.35), 40, 5)
        geo.torus(0.2, 0.01, (0, 0, 0.04), (0, 0, 0), glow(c, 1.5), 40, 4)
    elif kind == "heart":
        sph(0.11, (0, 0, 0.22), glow(c, 2.6), sub=3)
        for k, rot in enumerate(((0, 0, 0), (R(90), 0, 0), (0, R(90), R(45)))):
            geo.torus(0.15 + k * 0.022, 0.012, (0, 0, 0.22), rot, pl('D7DCE3', 0.3, 0.9), 40, 5)
        cy(0.06, 0.04, (0, 0, 0.02), pl('3A3F48', 0.4, 0.7), segs=24, r2=0.04)
    elif kind == "keel":
        g = lean("keel", 1.0)
        with geo.under(g):
            geo.prism([(-0.05, 0.0), (0.05, 0.0), (0.03, 0.42), (0.0, 0.52), (-0.03, 0.42)], 0.04, (0, 0.02, 0),
                      (R(90), 0, 0), pl(c, 0.35, 0.8), 0.006)
            geo.prism([(0.05, 0.02), (0.11, 0.14), (0.06, 0.38), (0.03, 0.42)], 0.02, (0, 0.012, 0), (R(90), 0, 0),
                      pl(shade(c, 1.6), 0.25, 0.9), 0.003)
            box((0.14, 0.08, 0.05), (0, 0, 0.0), pl('3A2E22', 0.6), 0.01)
    elif kind == "lattice":
        cy(0.18, 0.05, (0, 0, 0.025), pl('2A2D33', 0.4, 0.6), segs=6)
        rng = random.Random(5)
        m = glass(c, 0.35)
        for k in range(7):
            a = 2 * math.pi * k / 7
            d = 0.0 if k == 0 else rng.uniform(0.06, 0.12)
            h = 0.42 if k == 0 else rng.uniform(0.18, 0.32)
            g = geo.group("sp", (d * math.cos(a), d * math.sin(a), 0.05), (d * 1.6 * math.sin(a), -d * 1.6 * math.cos(a), 0))
            with geo.under(g):
                cy(0.035, h, (0, 0, h / 2), m, segs=6, bev=0.002)
                cy(0.035, 0.06, (0, 0, h + 0.03), m, segs=6, r2=0.0, bev=0.0)
        geo.torus(0.12, 0.008, (0, 0, 0.06), (0, 0, 0), glow(c, 1.4), 30, 4)
    elif kind == "lens":
        g = geo.group("wl", (0, 0, 0.22), (R(-18), 0, 0))
        with geo.under(g):
            sph(0.19, (0, 0, 0), glass(c, 0.4), scale=(1, 0.25, 1), sub=3)
            geo.torus(0.19, 0.022, (0, 0, 0), (R(90), 0, 0), pl('E8EEF2', 0.6), 48, 8)
            rng = random.Random(4)
            for k in range(10):
                a = rng.uniform(0, 6.28)
                sph(0.014, (0.2 * math.cos(a), -0.01, 0.2 * math.sin(a)), pl('F4F6F8', 0.7), sub=1)
        box((0.18, 0.12, 0.04), (0, 0, 0.02), pl('3A3F48', 0.4, 0.7), 0.01)
    elif kind == "plating":
        # three pearl hex plates fanned upright, each with a nacre sheen band
        for k, (x, rz, cc) in enumerate(((-0.12, R(-18), 'D8DCEA'), (0.0, 0.0, c), (0.12, R(18), 'EEE6F2'))):
            g = geo.group("pp", (x, 0.04 * abs(k - 1), 0.0), (R(-10), rz, 0))
            with geo.under(g):
                hexp = [(0.14 * math.cos(R(60 * j + 30)), 0.18 + 0.16 * math.sin(R(60 * j + 30))) for j in range(6)]
                geo.prism(hexp, 0.03, (0, 0.015, 0), (R(90), 0, 0), pl(cc, 0.12, 0.35), 0.008)
                box((0.2, 0.004, 0.03), (0, -0.017, 0.22), pl('F8E8FF', 0.08, 0.6), 0.0, rot=(0, R(-25), 0))
                box((0.16, 0.004, 0.02), (0.01, -0.017, 0.14), pl('E0F4FF', 0.08, 0.6), 0.0, rot=(0, R(-25), 0))
        box((0.42, 0.14, 0.03), (0, 0.02, 0.0), pl('3A3F48', 0.4, 0.7), 0.008)
    elif kind == "ribs":
        m = pl(c, 0.3, 0.2)
        for k, y in enumerate((-0.12, 0.0, 0.12)):
            geo.tube(arc_pts(0.2 - k * 0.02, 10, 170, 14, c=(0, y, 0.04)), 0.022, m, res=6)
        box((0.46, 0.34, 0.04), (0, 0, 0.02), pl('3A2E22', 0.6), 0.01)
    else:  # spine: one long ferrite beam with vertebra blocks
        g = lean("sp", 1.05)
        with geo.under(g):
            box((0.06, 0.06, 0.6), (0, 0, 0.3), pl(c, 0.35, 0.7), 0.01)
            for k in range(6):
                box((0.13, 0.11, 0.05), (0, 0, 0.06 + k * 0.1), pl(shade(c, 1.6), 0.35, 0.7), 0.012)


# ================================================================================================ suits and garments
SUIT = {
    # id: (body colour, helmet kind, visor colour, extras)
    "acid_suit": ("FFF59D", "dome", "4A5A2A", ("smooth",)),
    "deep_cold_suit": ("80DEEA", "visor", "1E3A4A", ("puffy", "heater")),
    "heat_suit": ("DCE0E4", "visor", "C9A03A", ("foil", "fins")),
    "pressure_suit": ("F5F5F5", "bubble", "2A3E5A", ("rings",)),
    "radiation_suit": ("4FA3D1", "visor", "1E2A3A", ("ribs",)),
    "thermal_suit": ("FF8A65", "visor", "2A2A2A", ("puffy",)),
    "space_suit": ("FAFAFA", "visor", "C9A03A", ("pack", "hoses")),
    "starward_suit": ("E0E6EC", "visor", "1E3A5A", ("grid",)),
    "starward_suit_mk2": ("3A3F48", "visor", "E8A33D", ("grid", "big")),
    "starward_suit_mk3": ("B3E5FC", "visor", "1E3A5A", ("grid", "big", "glowgrid")),
}


@family("suit")
def suit(ctx, it):
    c, helm, visor, ex = SUIT[it["id"]]
    if "foil" in ex:
        m = pl(c, 0.15, 1.0)
    elif "smooth" in ex:
        m = pl(c, 0.25, 0.0)
    else:
        m = M.get('cloth', color=c, weave=0.5, dirt=0.05)
    trim = pl('3A3F48', 0.5, 0.3)
    puffy = "puffy" in ex
    # legs
    for s in (-1, 1):
        if puffy:
            for k in range(3):
                sph(0.045, (s * 0.055, 0, 0.04 + k * 0.06), m, scale=(1, 1, 0.75))
        else:
            cy(0.042, 0.18, (s * 0.055, 0, 0.1), m, segs=16)
        box((0.07, 0.1, 0.04), (s * 0.055, -0.015, 0.02), trim, 0.01)
    # torso
    if puffy:
        for k in range(3):
            sph(0.11 - k * 0.005, (0, 0, 0.23 + k * 0.055), m, scale=(1.05, 0.8, 0.5))
    else:
        sph(0.11, (0, 0, 0.29), m, scale=(1.0, 0.75, 1.15), sub=3)
    box((0.2, 0.13, 0.03), (0, 0, 0.2), trim, 0.012)
    # arms
    for s in (-1, 1):
        if puffy:
            for k in range(3):
                sph(0.04, (s * (0.13 + k * 0.01), 0, 0.33 - k * 0.055), m, scale=(1, 1, 0.8))
        else:
            geo.tube([(s * 0.11, 0, 0.36), (s * 0.15, -0.01, 0.28), (s * 0.15, -0.02, 0.2)], 0.035, m, res=6)
        sph(0.035, (s * 0.15, -0.02, 0.17), trim)
    if "rings" in ex:
        for z in (0.2, 0.37):
            geo.torus(0.105, 0.012, (0, 0, z), (0, 0, 0), alu(), 32, 5).scale = (1, 0.8, 1)
    if "ribs" in ex:
        for k in range(4):
            geo.torus(0.112, 0.01, (0, 0, 0.23 + k * 0.045), (0, 0, 0), pl(shade(c, 0.75), 0.4), 32, 4).scale = (1, 0.78, 1)
    # helmet
    hz = 0.47
    if helm == "bubble":
        sph(0.1, (0, 0, hz), glass('DDEFF8', 0.55), sub=3)
        sph(0.06, (0, 0, hz - 0.01), pl('E8D8C0', 0.6), sub=2)
        geo.torus(0.085, 0.016, (0, 0, hz - 0.07), (0, 0, 0), alu(), 32, 6)
    elif helm == "dome":
        sph(0.095, (0, 0, hz), m, scale=(1, 1, 1.05), sub=3)
        sph(0.07, (0, -0.045, hz), pl(visor, 0.1, 0.5), scale=(1, 0.7, 0.8), sub=3)
    else:
        sph(0.09, (0, 0, hz), m if "foil" not in ex else pl('E8EBEE', 0.3), sub=3)
        sph(0.07, (0, -0.04, hz + 0.005), pl(visor, 0.08, 0.8), scale=(1.05, 0.75, 0.75), sub=3)
    # back gear
    if "pack" in ex or "heater" in ex or "grid" in ex or "fins" in ex:
        box((0.18, 0.08, 0.22), (0, 0.1, 0.31), pl('C7CDD8', 0.4, 0.4) if "grid" not in ex else trim, 0.02)
    if "heater" in ex:
        cy(0.04, 0.1, (0.0, 0.15, 0.42), glow('FF9A3C', 2.0), segs=16)
    if "hoses" in ex:
        for s in (-1, 1):
            geo.tube([(s * 0.06, 0.06, 0.36), (s * 0.08, -0.06, 0.32), (s * 0.03, -0.08, 0.27)], 0.012, trim, res=6)
    if "fins" in ex:
        for k in range(5):
            box((0.012, 0.1, 0.26), (-0.12 + k * 0.06, 0.16, 0.34), pl('B9C0C8', 0.2, 1.0), 0.002)
    if "grid" in ex:
        big = "big" in ex
        nx, nz = (4, 5) if big else (3, 4)
        gm = glow(c, 1.4) if "glowgrid" in ex else alu()
        w, h = 0.26 if big else 0.22, 0.32 if big else 0.26
        for i in range(nx + 1):
            box((0.012, 0.012, h), (-w / 2 + i * w / nx, 0.16, 0.34), gm, 0.0)
        for j in range(nz + 1):
            box((w, 0.012, 0.012), (0, 0.16, 0.34 - h / 2 + j * h / nz), gm, 0.0)


@family("garment")
def garment(ctx, it, kind="jacket"):
    c = hexc(it)
    m = M.get('leather', tone=c)
    g = geo.group("gar", (0, 0, 0.0), (R(-12), 0, 0))
    with geo.under(g):
        if kind in ("jacket", "coat"):
            L = 0.46 if kind == "coat" else 0.36
            body = [(-0.13, 0.0), (0.13, 0.0), (0.12, L * 0.75), (0.2, L * 0.62), (0.27, L * 0.68), (0.17, L * 1.0),
                    (0.05, L * 1.02), (0.0, L * 0.94), (-0.05, L * 1.02), (-0.17, L * 1.0), (-0.27, L * 0.68),
                    (-0.2, L * 0.62), (-0.12, L * 0.75)]
            geo.prism(body, 0.05, (0, 0.025, 0.0), (R(90), 0, 0), m, 0.012)
            box((0.012, 0.01, L * 0.9), (0.0, -0.03, L * 0.47), pl(shade(c, 0.6), 0.6), 0.0)
            for k in range(4):
                sph(0.012, (0.03, -0.035, 0.06 + k * L * 0.22), met('brass'), sub=1)
            if kind == "coat":
                rng = random.Random(3)
                for k in range(16):
                    t = k / 15
                    x = -0.17 + 0.34 * t
                    sph(0.045, (x, -0.02, L * (1.0 - 0.1 * math.sin(math.pi * t))), M.get('cloth', color='D6C2A0', weave=0.0),
                        scale=(1, 1, 0.9))
                for s in (-1, 1):
                    for k in range(3):
                        sph(0.035, (s * (0.22 + k * 0.02), -0.02, L * (0.66 - k * 0.0) + 0.0), M.get('cloth', color='D6C2A0'),
                            scale=(1, 1, 0.8))
            else:
                for s in (-1, 1):
                    geo.prism([(0, 0), (0.07, -0.0), (0.0, 0.08)], 0.02, (s * 0.04, -0.03, L * 0.92), (R(90), 0, 0),
                              pl(shade(c, 0.8), 0.6), 0.004)
        elif kind == "wraps":
            # crude hide tunic: ragged hem, laced shoulders, a belt cord
            body = [(-0.16, 0.0), (-0.1, 0.03), (-0.04, -0.01), (0.03, 0.03), (0.1, -0.01), (0.16, 0.02), (0.15, 0.25),
                    (0.2, 0.3), (0.12, 0.36), (0.05, 0.33), (0.0, 0.3), (-0.05, 0.33), (-0.12, 0.36), (-0.2, 0.3),
                    (-0.15, 0.25)]
            geo.prism(body, 0.04, (0, 0.02, 0.02), (R(90), 0, 0), m, 0.01)
            geo.prism([(-0.13, 0.03), (0.13, 0.03), (0.12, 0.2), (-0.12, 0.2)], 0.01, (0, -0.02, 0.02), (R(90), 0, 0),
                      M.get('cloth', color=shade(c, 1.25), weave=0.0, dirt=0.3), 0.004)
            box((0.32, 0.03, 0.024), (0, -0.02, 0.15), M.get('rope'), 0.008)
            for s_ in (-1, 1):
                for k in range(3):
                    sph(0.01, (s_ * (0.1 + k * 0.025), -0.025, 0.33 - k * 0.012), M.get('rope'), sub=1)
            rng = random.Random(2)
            for k in range(9):
                x = -0.14 + k * 0.035
                box((0.02, 0.015, 0.05), (x, -0.005, 0.0 + rng.uniform(-0.01, 0.01)), m, 0.004, rot=(0, rng.uniform(-0.3, 0.3), 0))
        elif kind == "satchel":
            box((0.32, 0.12, 0.24), (0, 0, 0.12), m, 0.04)
            geo.prism([(-0.16, 0.0), (0.16, 0.0), (0.14, -0.12), (0.0, -0.16), (-0.14, -0.12)], 0.02, (0, -0.065, 0.25),
                      (R(90), 0, 0), pl(shade(c, 0.85), 0.55), 0.008)
            box((0.05, 0.012, 0.05), (0, -0.08, 0.1), met('brass'), 0.004)
            geo.tube(arc_pts(0.2, 10, 170, 12, c=(0, 0.0, 0.24), plane='XZ'), 0.014, pl(shade(c, 0.7), 0.6), res=4)
        else:  # wing rig: two fabric wings on ribs from a harness plate, raised in a V
            box((0.12, 0.05, 0.18), (0, 0.02, 0.16), pl('3A3F48', 0.5), 0.02)
            for s_ in (-1, 1):
                geo.tube([(s_ * 0.05, -0.03, 0.24), (s_ * 0.08, -0.05, 0.1), (s_ * 0.06, -0.04, 0.04)], 0.012,
                         pl('2B2E34', 0.5), res=4)
                ribs = [(s_ * 0.05, 0.0, 0.22), (s_ * 0.2, 0.0, 0.5), (s_ * 0.36, 0.0, 0.48), (s_ * 0.42, 0.0, 0.34),
                        (s_ * 0.36, 0.0, 0.2), (s_ * 0.2, 0.0, 0.12)]
                for p in ribs[1:-1]:
                    geo.tube([ribs[0], p], 0.009, pl('2B2E34', 0.4), res=2)
                faces = [(0, k, k + 1) for k in range(1, len(ribs) - 1)]
                cm = M.get('cloth', color=c, weave=0.6, dirt=0.05)
                geo.mesh([(x, y - 0.004, z) for (x, y, z) in ribs], faces, mat=cm, name="wing")
                geo.mesh([(x, y + 0.004, z) for (x, y, z) in ribs], [(f[0], f[2], f[1]) for f in faces], mat=cm,
                         name="wing_b")


# ================================================================================================ tools and weapons
@family("tool")
def tool(ctx, it, head="axe", stone=False):
    g = lean("tool", 0.75)
    hm = M.get('stone', tone='9A8F7A', moss=0.0) if stone else M.get('metal', kind='iron', rust=0.05, wear=0.4)
    with geo.under(g):
        cy(0.022, 0.52, (0, 0, 0.26), wood('fresh' if not stone else 'mid'), segs=12)
        if head == "axe":
            if stone:
                geo.rock(0.075, (0.06, 0, 0.47), hm, seed=12, squash=0.5, rough=0.2, subdiv=2, stretch=(1.4, 0.6),
                         flat_bottom=False).rotation_euler = (R(90), 0, 0)
            else:
                geo.prism([(0.0, -0.035), (0.13, -0.07), (0.15, 0.0), (0.13, 0.07), (0.0, 0.035)], 0.03,
                          (0.0, 0.015, 0.47), (R(90), 0, 0), hm, 0.004)
                box((0.05, 0.05, 0.08), (0.0, 0, 0.47), hm, 0.008)
                geo.prism([(0.12, -0.065), (0.152, 0.0), (0.12, 0.065), (0.135, 0.0)], 0.032, (0.0, 0.016, 0.47),
                          (R(90), 0, 0), pl('D8DDE2', 0.2, 1.0), 0.0)
        else:  # pick: double-pointed head
            if stone:
                for s in (-1, 1):
                    geo.cyl(0.04, 0.16, (s * 0.08, 0, 0.47), (0, R(90) * s, 0), hm, segs=8, r2=0.008, bev=0.004)
            else:
                pts = arc_pts(0.32, 60, 120, 10, c=(0, 0, 0.18))
                geo.tube(pts, 0.022, hm, res=6, taper=(0.4, 0.4))
                for p, tip in ((pts[0], (0.2, 0, 0.42)), (pts[-1], (-0.2, 0, 0.42))):
                    geo.tube([p, tip], 0.02, hm, res=2, taper=(1.0, 0.15))
                box((0.06, 0.05, 0.06), (0, 0, 0.5), hm, 0.008)
        if stone:
            for k in range(3):
                geo.torus(0.03, 0.008, (0, 0, 0.43 + k * 0.025), (0, 0, 0), M.get('rope'), 12, 4)
        else:
            box((0.03, 0.03, 0.12), (0, 0, 0.06), M.get('leather', tone='4A3020'), 0.008)


@family("blade")
def blade(ctx, it, kind="spear"):
    c = hexc(it)
    if kind == "spear":
        g = lean("sp", 0.78)
        with geo.under(g):
            cy(0.026, 0.5, (0, 0, 0.25), wood('fresh'), segs=12)
            geo.prism([(-0.06, 0.0), (0.0, -0.02), (0.06, 0.0), (0.035, 0.1), (0.0, 0.2), (-0.035, 0.1)], 0.03,
                      (0, 0.015, 0.47), (R(90), 0, 0), M.get('stone', tone='5E5A56', moss=0.0), 0.006)
            for k in range(3):
                geo.torus(0.03, 0.01, (0, 0, 0.45 - k * 0.028), (0, 0, 0), M.get('rope'), 12, 4)
            for k in range(2):
                geo.prism([(0, 0), (0.05, 0.07), (0.0, 0.1)], 0.006, (0.02 * k, 0, 0.38), (R(90), 0, R(180 * k)),
                          M.get('cloth', color='B03A2E', weave=0.0), 0.0)
    elif kind == "sword":
        g = lean("sw", 0.8)
        steel = pl(c, 0.15, 1.0)
        with geo.under(g):
            geo.prism([(-0.026, 0.15), (0.026, 0.15), (0.05, 0.38), (0.085, 0.55), (0.09, 0.62), (0.055, 0.565),
                       (0.02, 0.38)], 0.014, (0, 0.007, 0), (R(90), 0, 0), steel, 0.003)
            geo.prism([(0.026, 0.15), (0.04, 0.15), (0.063, 0.38), (0.095, 0.55), (0.09, 0.62), (0.085, 0.55),
                       (0.05, 0.38)], 0.008, (0, 0.004, 0), (R(90), 0, 0), pl('EEF2F5', 0.06, 1.0), 0.0)
            cy(0.065, 0.02, (0, 0, 0.14), met('brass'), segs=20)
            cy(0.03, 0.14, (0, 0, 0.065), M.get('cloth', color='1E1C1A', weave=1.0, dirt=0.0), segs=12)
            for k in range(4):
                box((0.045, 0.045, 0.01), (0, 0, 0.015 + k * 0.035), pl('E8E1CF', 0.6), 0.003, rot=(0, 0, R(45)))
            cy(0.033, 0.02, (0, 0, 0.0), met('brass'), segs=12)
    elif kind == "rifle":
        g = lean("rf", 0.95)
        with geo.under(g):
            geo.prism([(-0.045, 0.0), (0.045, 0.0), (0.045, 0.14), (0.022, 0.22), (0.022, 0.46), (-0.022, 0.46),
                       (-0.022, 0.18), (-0.075, 0.1)], 0.05, (0, 0.025, 0.0), (R(90), 0, 0), wood('mid'), 0.01)
            cy(0.018, 0.26, (0.0, 0, 0.56), met('dark'), segs=12)
            box((0.046, 0.05, 0.16), (0.0, 0, 0.32), met('dark'), 0.008)
            cy(0.012, 0.06, (0.045, -0.04, 0.32), met('steel'), axis='Y', segs=8)
            sph(0.02, (0.045, -0.075, 0.32), met('steel'), sub=1)
            geo.torus(0.035, 0.008, (0.045, 0, 0.24), (R(90), 0, 0), met('dark'), 14, 3)
            box((0.02, 0.016, 0.03), (0.0, 0, 0.68), met('dark'), 0.003)
            box((0.05, 0.054, 0.02), (0, 0, 0.42), met('dark'), 0.004)
    elif kind == "baton":
        g = lean("bt", 0.8)
        with geo.under(g):
            cy(0.03, 0.26, (0, 0, 0.13), pl('1E1C1A', 0.6), segs=14)
            for k in range(5):
                geo.torus(0.031, 0.005, (0, 0, 0.03 + k * 0.04), (0, 0, 0), pl('3A3A3A', 0.7), 14, 3)
            cy(0.04, 0.12, (0, 0, 0.32), pl(c, 0.3, 0.5), segs=16)
            cy(0.045, 0.02, (0, 0, 0.385), met('steel'), segs=16)
            for s in (-1, 1):
                cy(0.006, 0.06, (s * 0.02, 0, 0.42), met('steel'), segs=6)
            geo.tube([(-0.02, 0, 0.45), (-0.005, -0.01, 0.47), (0.005, 0.01, 0.46), (0.02, 0, 0.45)], 0.005,
                     glow('9FE8FF', 6.0), res=4)
            sph(0.03, (0, 0, 0.46), glow('5FC8FF', 0.8))


@family("throwable")
def throwable(ctx, it, kind="bomb"):
    c = hexc(it)
    if kind == "bomb":
        kit.lathe([(0, 0), (0.08, 0), (0.15, 0.08), (0.16, 0.16), (0.12, 0.25), (0.05, 0.28), (0.045, 0.31), (0, 0.31)],
                  28, M.get('terracotta', tone='5C4033'), (0, 0, 0), name="pot")
        geo.torus(0.155, 0.012, (0, 0, 0.16), (0, 0, 0), M.get('rope'), 32, 5)
        geo.tube([(0, 0, 0.3), (0.02, 0, 0.36), (0.07, -0.02, 0.4), (0.1, -0.04, 0.38)], 0.009, pl('3A2E22', 0.8), res=6)
        sph(0.022, (0.1, -0.04, 0.38), glow('FFB04A', 5.0), sub=1)
    elif kind == "dawn":
        # a round glass bomb of glowing Dawnwater: neck, brass cap, wick, one brass band
        kit.lathe([(0, 0), (0.08, 0.005), (0.13, 0.06), (0.14, 0.14), (0.11, 0.23), (0.05, 0.27), (0.04, 0.32),
                   (0.045, 0.33)], 32, glass('FFE2A8', 0.4), (0, 0, 0), name="glass")
        kit.lathe([(0, 0.01), (0.075, 0.015), (0.12, 0.06), (0.13, 0.13), (0.1, 0.2), (0, 0.2)], 28, glow(c, 1.2),
                  (0, 0, 0), name="liq")
        geo.torus(0.138, 0.01, (0, 0, 0.13), (0, 0, 0), met('brass'), 36, 5)
        cy(0.05, 0.05, (0, 0, 0.345), met('brass'), segs=16)
        geo.tube([(0, 0, 0.37), (0.02, 0, 0.42), (0.06, -0.02, 0.45)], 0.008, M.get('rope'), res=4)
        sph(0.02, (0.06, -0.02, 0.45), glow('FFB04A', 5.0), sub=1)
    elif kind == "dynamite":
        for k, (x, y, z) in enumerate(((-0.05, 0, 0.05), (0.05, 0, 0.05), (0.0, 0.0, 0.135))):
            cy(0.045, 0.36, (x, y, z), paint(c, 0.15), axis='X', segs=18, cap=pl('E8D8B8', 0.7))
        for x in (-0.1, 0.1):
            g = geo.group("tp", (x, 0, 0.08), (0, R(90), 0))
            with geo.under(g):
                geo.torus(0.1, 0.012, (0, 0, 0), (0, 0, 0), pl('D8C49A', 0.7), 24, 4).scale = (0.85, 0.6, 1)
        geo.tube([(0.18, 0, 0.135), (0.24, -0.02, 0.18), (0.28, -0.06, 0.16)], 0.007, pl('3A2E22', 0.8), res=6)
        sph(0.018, (0.28, -0.06, 0.16), glow('FFB04A', 5.0), sub=1)
    elif kind == "shell":
        kit.lathe([(0, 0), (0.08, 0), (0.08, 0.24), (0.06, 0.32), (0.03, 0.37), (0, 0.38)], 28, pl(c, 0.5, 0.2),
                  (0, 0, 0), name="shell")
        band(0.05, 0.081, 0.035, 'E8E1CF')
        band(0.2, 0.081, 0.02, '4A4640')
        cy(0.084, 0.02, (0, 0, 0.01), met('brass'), segs=28)
    elif kind == "sonar":
        cy(0.08, 0.28, (0, 0, 0.14), pl(c, 0.35, 0.4), segs=28)
        for k in range(4):
            geo.torus(0.082, 0.01, (0, 0, 0.05 + k * 0.06), (0, 0, 0), met('dark'), 28, 4)
        sph(0.07, (0, 0, 0.29), pl('E8F4F8', 0.15, 0.6), scale=(1, 1, 0.5))
        for k in range(4):
            a = R(90 * k + 45)
            geo.prism([(0, 0), (0.07, 0.0), (0.0, 0.08)], 0.012, (0.07 * math.cos(a), 0.07 * math.sin(a), 0.0),
                      (R(90), 0, a), met('dark'), 0.002)
    else:  # oxygen flare: hand flare with a long flame jet, blue-white core
        g = lean("fl", 0.65)
        with geo.under(g):
            cy(0.045, 0.26, (0, 0, 0.13), paint(c, 0.15), segs=18)
            band(0.05, 0.045, 0.03, '1E1C1A')
            band(0.19, 0.045, 0.02, 'E8E1CF')
            cy(0.05, 0.04, (0, 0, 0.28), met('steel'), segs=18)
            cy(0.025, 0.03, (0, 0, 0.315), met('dark'), segs=12)
            kit.lathe([(0.03, 0.0), (0.06, 0.06), (0.055, 0.15), (0.035, 0.26), (0.0, 0.38)], 24,
                      glow('FF5A14', 1.5), (0, 0, 0.33), name="jet")
            kit.lathe([(0.026, 0.0), (0.04, 0.05), (0.03, 0.14), (0.0, 0.22)], 16, glow('FFE9B0', 3.0), (0, 0, 0.33),
                      name="core")
            for (x, y, z) in ((0.08, -0.02, 0.55), (-0.07, 0.0, 0.6), (0.04, -0.03, 0.7)):
                sph(0.014, (x, y, z), glow('FFC24A', 4.0), sub=1)


@family("device")
def device(ctx, it, kind="beacon"):
    c = hexc(it)
    if kind == "beacon":
        box((0.26, 0.16, 0.22), (0, 0, 0.11), pl('3A3F48', 0.45, 0.3), 0.02)
        box((0.14, 0.005, 0.1), (-0.03, -0.081, 0.12), pl('1E2124', 0.8), 0.004)
        for k in range(4):
            box((0.12, 0.006, 0.008), (-0.03, -0.084, 0.08 + k * 0.025), met('steel'), 0.0)
        cy(0.008, 0.4, (0.09, 0.03, 0.42), met('steel'), segs=6)
        sph(0.035, (0.09, 0.03, 0.63), glow(c, 3.0))
        cy(0.025, 0.012, (0.08, -0.082, 0.18), glow(c, 3.0), axis='Y', segs=12)
    elif kind == "patch":
        g = geo.group("dp", (0, 0, 0.06), face(40))
        with geo.under(g):
            geo.prism([(-0.16, -0.1), (0.12, -0.1), (0.16, -0.06), (0.16, 0.1), (-0.16, 0.1)], 0.025, (0, 0, 0), (0, 0, 0),
                      pl('2A2D33', 0.35, 0.5), 0.006)
            for k in range(6):
                box((0.012, 0.05, 0.004), (-0.12 + k * 0.035, -0.07, 0.027), pl('D4AF37', 0.25, 1.0), 0.0)
            box((0.14, 0.1, 0.006), (0.04, 0.03, 0.028), glow(c, 2.2), 0.002)
            for k in range(3):
                box((0.12, 0.006, 0.004), (0.04, 0.0 + k * 0.025, 0.032), pl('2A2D33', 0.4), 0.0)
    elif kind == "lantern":
        cy(0.11, 0.04, (0, 0, 0.02), met('brass'), segs=24)
        cy(0.09, 0.04, (0, 0, 0.36), met('brass'), segs=24, r2=0.05)
        for k in range(4):
            a = R(90 * k + 45)
            box((0.014, 0.014, 0.3), (0.095 * math.cos(a), 0.095 * math.sin(a), 0.19), met('brass'), 0.003)
        sph(0.07, (0, 0, 0.19), glow(c, 4.0), sub=3)
        geo.torus(0.09, 0.008, (0, 0, 0.19), (R(90), 0, 0), glow('FFFFFF', 2.0), 32, 4)
        cy(0.085, 0.28, (0, 0, 0.19), glass('FFF8E0', 0.8), segs=24)
        geo.torus(0.05, 0.01, (0, 0, 0.42), (R(90), 0, 0), met('brass'), 20, 4)
    elif kind == "mirror":
        g = geo.group("mr", (0, 0, 0.24), (R(-20), 0, 0))
        with geo.under(g):
            cy(0.21, 0.03, (0, 0, 0), pl('F2F8FA', 0.03, 1.0), axis='Y', segs=48)
            geo.torus(0.21, 0.02, (0, 0, 0), (R(90), 0, 0), pl('3A3F48', 0.4, 0.6), 48, 6)
            for k in range(6):
                a = R(60 * k)
                box((0.4, 0.004, 0.006), (0, -0.017, 0), pl('9AC4CC', 0.2, 1.0), 0.0, rot=(0, a, 0))
            box((0.05, 0.04, 0.16), (0, 0.05, 0), pl('3A3F48', 0.5), 0.01)
    elif kind == "net":
        # a square carbon-fibre net, slightly draped, with corner weights and a coiled draw line
        cord = pl('4A4D52', 0.5, 0.2)
        n_, Hs = 4, 0.2

        def zz(u, v):
            return 0.06 + 0.06 * math.cos(u * math.pi / 2 / Hs) * math.cos(v * math.pi / 2 / Hs)
        g = geo.group("net", (0, 0, 0), face(20))
        with geo.under(g):
            for k in range(n_ + 1):
                t = -Hs + 2 * Hs * k / n_
                geo.tube([(t, -Hs + 2 * Hs * j / 8, zz(t, -Hs + 2 * Hs * j / 8)) for j in range(9)], 0.011, cord, res=8)
                geo.tube([(-Hs + 2 * Hs * j / 8, t, zz(-Hs + 2 * Hs * j / 8, t)) for j in range(9)], 0.011, cord, res=8)
            for (x, y) in ((-Hs, -Hs), (Hs, -Hs), (-Hs, Hs), (Hs, Hs)):
                sph(0.035, (x, y, zz(x, y)), met('brass'), sub=2)
            for k in range(3):
                geo.torus(0.06, 0.009, (0.0, 0.0, 0.14 + k * 0.014), (0, 0, 0), pl('D8C49A', 0.6), 24, 4)
    elif kind == "fork":
        g = lean("tf", 0.55)
        with geo.under(g):
            cy(0.025, 0.2, (0, 0, 0.1), pl('3A3F48', 0.5), segs=12)
            box((0.06, 0.04, 0.06), (0, 0, 0.22), pl(c, 0.3, 0.4), 0.01)
            for s in (-1, 1):
                box((0.022, 0.03, 0.28), (s * 0.05, 0, 0.38), pl('DDF6FA', 0.15, 0.9), 0.005)
            box((0.12, 0.03, 0.03), (0, 0, 0.25), pl('DDF6FA', 0.15, 0.9), 0.005)
            for k in range(3):
                geo.torus(0.06 + k * 0.03, 0.004, (0, 0, 0.42), (R(90), 0, 0), glow(c, 1.6), 24, 3)
    elif kind == "wand":
        g = lean("wd", 0.7)
        with geo.under(g):
            cy(0.025, 0.3, (0, 0, 0.15), pl('3A3F48', 0.5), segs=12)
            cy(0.04, 0.06, (0, 0, 0.33), met('dark'), segs=16)
            g2 = geo.group("grid", (0, 0, 0.4), (0, 0, 0))
            with geo.under(g2):
                geo.torus(0.08, 0.012, (0, 0, 0), (R(90), 0, 0), pl(c, 0.3, 0.6), 32, 5)
                for k in range(-2, 3):
                    box((0.15 * math.sqrt(1 - (k / 2.6) ** 2), 0.006, 0.006), (0, 0, k * 0.028), alu(), 0.0)
                cy(0.065, 0.004, (0, 0, 0), glow(c, 1.2), axis='Y', segs=24)
    elif kind == "spike":
        g = lean("sk", 0.85)
        with geo.under(g):
            cy(0.03, 0.18, (0, 0, 0.09), pl('2A2D33', 0.4, 0.5), segs=14)
            cy(0.03, 0.3, (0, 0, 0.33), pl('C7CDD8', 0.25, 0.9), segs=14, r2=0.002)
            for k in range(4):
                geo.torus(0.04 - k * 0.006, 0.007, (0, 0, 0.22 + k * 0.05), (0, 0, 0), glow(c, 2.4), 20, 4)
            box((0.12, 0.03, 0.03), (0, 0, 0.16), pl('2A2D33', 0.4, 0.5), 0.006)
    elif kind == "lance":
        g = lean("ln", 0.8)
        with geo.under(g):
            cy(0.03, 0.42, (0, 0, 0.21), alu(), segs=12)
            box((0.07, 0.07, 0.14), (0, 0, 0.12), pl('3A3F48', 0.5), 0.012)
            for k in range(3):
                geo.torus(0.035, 0.01, (0, 0, 0.26 + k * 0.05), (0, 0, 0), pl(shade(c, 0.8), 0.4, 0.4), 16, 4)
            kit.lathe([(0.03, 0), (0.08, 0.05), (0.11, 0.13), (0.1, 0.14), (0.03, 0.05), (0.0, 0.045)], 28,
                      pl(c, 0.3, 0.6), (0, 0, 0.42), name="cup")
            sph(0.05, (0, 0, 0.52), glow(c, 2.4), sub=2)


# ================================================================================================ suit modules
MODULE = {
    # id: (cols, rows, device, n)
    "acid_shroud": (1, 2, "shell", 1), "blink_jets": (1, 2, "jets", 2), "bot_cradle": (2, 2, "cradle", 2),
    "bot_cradle_mk2": (2, 2, "cradle", 4), "cargo_pod": (2, 2, "pod", 1), "cargo_pod_mk2": (2, 2, "pod", 2),
    "charge_cell": (1, 2, "cell", 1), "charge_cell_mk2": (1, 2, "cell", 2), "charge_cell_mk3": (1, 2, "ring", 1),
    "deflector_weave": (2, 2, "weave", 1), "deflector_weave_mk2": (2, 2, "weave", 2), "deposit_sounder": (1, 1, "sounder", 1),
    "fission_cell": (2, 2, "reactor", 1), "fusion_core": (2, 3, "fusion", 1), "headlamp": (1, 1, "lamp", 1),
    "heat_sink_array": (1, 2, "fins", 1), "heliostat_wing": (2, 3, "wing", 1), "isotope_heater": (1, 2, "heater", 1),
    "lifeline_burner": (1, 2, "burner", 1), "mag_clamps": (2, 1, "clamps", 1), "medic_loop": (1, 2, "medic", 1),
    "pressure_liner": (1, 2, "liner", 1), "radiation_baffle": (1, 2, "baffle", 1), "recall_beacon": (1, 1, "beacon", 1),
    "stride_servos": (2, 1, "servos", 1), "sun_film": (1, 1, "film", 1), "thermal_weave": (1, 2, "quilt", 1),
    "thruster_pack": (2, 2, "thruster", 2), "thruster_pack_mk2": (2, 2, "thruster", 3), "vector_drive": (2, 3, "drive", 1),
    "void_cell": (1, 2, "ring", 2), "void_life_support": (2, 2, "life", 1), "void_scanner": (1, 1, "scanner", 1),
    "void_shell": (2, 2, "shell", 2), "arc_collar": (2, 1, "collar", 1), "debris_screen": (2, 2, "turret", 2),
    "escort_bay": (2, 2, "bay", 2), "escort_bay_mk2": (2, 2, "bay", 3), "lance_projector": (2, 3, "projector", 1),
    "point_defence_lens": (2, 2, "pdlens", 1), "shoulder_coilgun": (2, 3, "coilgun", 1), "swarm_rack": (2, 2, "rack", 1),
}


@family("module")
def module(ctx, it):
    cols, rows, dev, n = MODULE[it["id"]]
    c = hexc(it)
    U = 0.17
    W, H = cols * U + 0.03, rows * U + 0.03
    g = geo.group("mod", (0, 0, 0.05), (R(32), 0, 0))
    with geo.under(g):
        base = pl('5A6170', 0.4, 0.7)
        box((W, H, 0.05), (0, 0, 0), base, 0.012)
        box((W + 0.012, H + 0.012, 0.018), (0, 0, -0.012), paint(c, 0.05), 0.006)
        for (x, y) in ((-W / 2 + 0.025, -H / 2 + 0.025), (W / 2 - 0.025, -H / 2 + 0.025), (-W / 2 + 0.025, H / 2 - 0.025),
                       (W / 2 - 0.025, H / 2 - 0.025)):
            cy(0.01, 0.01, (x, y, 0.028), met('steel'), segs=8)
        z = 0.025
        _module_device(dev, n, c, W, H, z)


def _module_device(dev, n, c, W, H, z):
    hi = pl('C7CDD8', 0.35, 0.8)
    dk = pl('2A2D33', 0.45, 0.4)
    if dev == "jets":
        for s in (-1, 1):
            g = geo.group("j", (s * W * 0.22, -H * 0.15, z + 0.06), (R(-40), 0, 0))
            with geo.under(g):
                cy(0.035, 0.06, (0, 0, 0.03), hi, segs=16)
                bell(0.025, 0.045, 0.07, (0, 0, -0.07), dk, segs=16)
                cy(0.03, 0.006, (0, 0, -0.068), glow(c, 3.0), segs=16)
        box((W * 0.7, H * 0.3, 0.05), (0, H * 0.25, z + 0.025), paint(c, 0.1), 0.012)
    elif dev == "cradle":
        box((W * 0.85, H * 0.85, 0.02), (0, 0, z + 0.01), dk, 0.006)
        k = 0
        for i in range(2):
            for j in range(n // 2):
                x = (-0.5 + (i + 0.5) / 2) * W * 0.8
                y = (-0.5 + (j + 0.5) / max(1, n // 2)) * H * 0.8
                rb = 0.065 if n == 2 else 0.045
                sph(rb, (x, y, z + rb * 0.8), paint(c, 0.1), scale=(1.2, 1, 0.7))
                geo.torus(rb * 0.95, rb * 0.2, (x, y, z + rb * 1.3), (0, 0, 0), dk, 20, 5)
                sph(rb * 0.3, (x, y - rb * 1.1, z + rb * 0.8), glow('7FE3FF', 3.0), sub=1)
                k += 1
    elif dev == "pod":
        for k in range(n):
            s = 0.13 if n == 1 else 0.1
            x = 0 if n == 1 else (-0.5 + k) * W * 0.48
            box((s * 1.6 if n == 1 else s, s * 1.6 if n == 1 else s * 1.8, s * 0.9), (x, 0, z + s * 0.45), paint(c, 0.15),
                0.015)
            for t in (-0.3, 0.3):
                box((0.016, (s * 1.6 if n == 1 else s * 1.8) + 0.01, s * 0.92), (x + t * (s * 1.6 if n == 1 else s), 0, z + s * 0.45),
                    dk, 0.003)
    elif dev == "cell":
        for k in range(n):
            x = 0.0 if n == 1 else (-0.5 + (k + 0.5) / 2) * W * 0.9
            r = 0.07 if n == 1 else 0.05
            cy(r, H * 0.8, (x, 0, z + r), hi, axis='Y', segs=24)
            for y in (-H * 0.4, H * 0.4):
                cy(r * 1.04, 0.02, (x, y, z + r), dk, axis='Y', segs=24)
            for j in range(3):
                box((0.03, H * 0.12, 0.012), (x, -H * 0.25 + j * H * 0.25, z + 2 * r), glow(c, 2.5), 0.004)
    elif dev == "ring":
        geo.torus(min(W, H) * 0.34, 0.035 if n == 1 else 0.045, (0, 0, z + 0.04), (0, 0, 0), hi, 36, 10)
        geo.torus(min(W, H) * 0.34, 0.015, (0, 0, z + 0.08), (0, 0, 0), glow(c, 2.2), 36, 4)
        cy(0.03, 0.04, (0, 0, z + 0.02), dk, segs=12)
    elif dev == "weave":
        if n > 1:
            for (sx, sy) in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
                cy(0.025, 0.12, (sx * W * 0.4, sy * H * 0.4, z + 0.06), hi, segs=12)
                sph(0.025, (sx * W * 0.4, sy * H * 0.4, z + 0.13), glow(c, 3.0), sub=1)
        geo.uvsphere(min(W, H) * (0.4 if n == 1 else 0.33), (0, 0, z), glass(c, 0.45), 24, 12, scale=(1, 1, 0.6),
                     cut_below=0.0)
        for k in range(3 + n):
            a = R(180 * k / (3 + n))
            gg = geo.group("w", (0, 0, z), (0, 0, a))
            with geo.under(gg):
                geo.tube(arc_pts(min(W, H) * 0.4, 0, 180, 10, plane='XZ'), 0.006, glow(c, 1.4), res=4)
                gg.scale = (1, 1, 0.6)
    elif dev == "sounder":
        cy(0.03, 0.06, (0, 0, z + 0.03), dk, segs=12)
        g = geo.group("d", (0, 0, z + 0.07), (R(-30), 0, 0))
        with geo.under(g):
            kit.lathe([(0, 0), (0.05, 0.01), (0.08, 0.035), (0.075, 0.04), (0.0, 0.012)], 24, hi, (0, 0, 0), name="dish")
            cy(0.01, 0.04, (0, 0, 0.03), glow(c, 3.0), segs=8)
        for k in range(2):
            geo.torus(0.06 + k * 0.03, 0.004, (0, 0, z + 0.004), (0, 0, 0), glow(c, 1.8), 28, 3)
    elif dev == "scanner":
        sph(0.07, (0, 0, z), pl('E8EEF2', 0.3, 0.2), scale=(1, 1, 0.8))
        box((0.12, 0.02, 0.03), (0, 0, z + 0.08), hi, 0.004, rot=(0, 0, R(30)))
        cy(0.015, 0.008, (0.0, -0.06, z + 0.04), glow(c, 3.0), axis='Y', segs=10)
    elif dev == "reactor":
        cy(0.07, 0.16, (0, 0, z + 0.08), hi, segs=24)
        cy(0.072, 0.04, (0, 0, z + 0.1), glow(c, 2.4), segs=24)
        for k in range(8):
            a = 2 * math.pi * k / 8
            box((0.05, 0.01, 0.12), (0.1 * math.cos(a), 0.1 * math.sin(a), z + 0.07), dk, 0.002, rot=(0, 0, a))
    elif dev == "fusion":
        geo.torus(0.12, 0.045, (0, 0, z + 0.06), (0, 0, 0), hi, 36, 12)
        sph(0.06, (0, 0, z + 0.07), glow(c, 3.0), sub=3)
        geo.torus(0.12, 0.012, (0, 0, z + 0.105), (0, 0, 0), glow(c, 2.0), 36, 4)
    elif dev == "lamp":
        g = geo.group("l", (0, 0, z + 0.06), (R(-50), 0, 0))
        with geo.under(g):
            cy(0.06, 0.08, (0, 0, 0), dk, segs=20)
            cy(0.052, 0.01, (0, 0, -0.04), glow(c, 6.0), segs=20)
    elif dev == "fins":
        for k in range(6):
            box((0.01, H * 0.8, 0.09), (-W * 0.38 + k * W * 0.15, 0, z + 0.045), pl(c, 0.25, 0.8), 0.002)
    elif dev == "wing":
        for k in range(3):
            g = geo.group("p", (0, -H * 0.3, z + 0.02 + k * 0.015), (R(8 * k), 0, R(-12 + 12 * k)))
            with geo.under(g):
                box((W * 0.85, H * 0.7, 0.012), (0, H * 0.32, 0), M.get('solar', cell=0.04), 0.002)
        box((W * 0.9, 0.04, 0.03), (0, -H * 0.32, z + 0.015), paint(c, 0.1), 0.006)
    elif dev == "film":
        box((W * 0.8, H * 0.8, 0.008), (0, 0, z + 0.004), M.get('solar', cell=0.03), 0.0)
        box((W * 0.8, 0.02, 0.01), (0, H * 0.4, z + 0.01), paint(c, 0.1), 0.002)
    elif dev == "heater":
        cy(0.05, H * 0.7, (0, 0, z + 0.05), hi, axis='Y', segs=20)
        box((0.06, H * 0.3, 0.02), (0, 0, z + 0.1), glow(c, 2.4), 0.004)
        for k in range(5):
            box((W * 0.8, 0.008, 0.05), (0, -H * 0.3 + k * H * 0.15, z + 0.025), dk, 0.002)
    elif dev == "quilt":
        for i in range(2):
            for j in range(3):
                sph(0.045, ((-0.5 + (i + 0.5) / 2) * W * 0.8, (-0.5 + (j + 0.5) / 3) * H * 0.85, z + 0.01), paint(c, 0.1),
                    scale=(1, 1, 0.55))
    elif dev == "burner":
        g = geo.group("b", (0, -H * 0.1, z + 0.06), (R(-35), 0, 0))
        with geo.under(g):
            cy(0.045, 0.08, (0, 0, 0.03), hi, segs=20)
            bell(0.035, 0.07, 0.1, (0, 0, -0.1), dk, segs=20)
            cy(0.06, 0.006, (0, 0, -0.098), glow(c, 3.0), segs=20)
        sph(0.025, (0, H * 0.35, z + 0.02), glow('FF5252', 3.0))
    elif dev == "clamps":
        for s in (-1, 1):
            g = geo.group("c", (s * W * 0.25, 0, z), (0, 0, 0))
            with geo.under(g):
                geo.tube([(-0.04, 0, 0.0), (-0.04, 0, 0.06)] + arc_pts(0.04, 180, 0, 8, c=(0, 0, 0.06)) +
                         [(0.04, 0, 0.0)], 0.016, paint('B03A2E', 0.1), res=6)
                for x in (-0.04, 0.04):
                    box((0.036, 0.036, 0.02), (x, 0, 0.0), hi, 0.004)
    elif dev == "medic":
        box((W * 0.75, H * 0.75, 0.06), (0, 0, z + 0.03), pl('3A3F48', 0.4, 0.3), 0.02)
        geo.torus(min(W, H) * 0.25, 0.016, (0, 0, z + 0.065), (0, 0, 0), glow(c, 2.4), 32, 5)
        box((0.03, 0.08, 0.01), (0, 0, z + 0.065), glow(c, 2.4), 0.002)
        box((0.08, 0.03, 0.01), (0, 0, z + 0.065), glow(c, 2.4), 0.002)
    elif dev == "liner":
        cy(0.06, H * 0.6, (0, 0, z + 0.06), pl('E8EEF2', 0.35), axis='Y', segs=24)
        for s in (-1, 1):
            sph(0.06, (0, s * H * 0.3, z + 0.06), pl('E8EEF2', 0.35), sub=2)
        g = geo.group("gauge", (0.0, -0.0, z + 0.125), (0, 0, 0))
        with geo.under(g):
            cy(0.03, 0.01, (0, 0, 0), met('brass'), segs=16)
            cy(0.024, 0.012, (0, 0, 0), pl('F2EBDD', 0.4), segs=16)
        box((W * 0.85, 0.03, 0.02), (0, H * 0.42, z + 0.01), paint(c, 0.1), 0.004)
    elif dev == "baffle":
        for k in range(5):
            box((W * 0.85, 0.022, 0.12), (0, -H * 0.38 + k * H * 0.19, z + 0.06), paint(c, 0.1) if k % 2 == 0 else hi,
                0.004)
    elif dev == "beacon":
        cy(0.035, 0.05, (0, 0, z + 0.025), dk, segs=12)
        cy(0.008, 0.2, (0, 0, z + 0.15), hi, segs=6)
        sph(0.03, (0, 0, z + 0.26), glow(c, 3.5))
    elif dev == "servos":
        for s in (-1, 1):
            g = geo.group("sv", (s * W * 0.25, 0, z + 0.05), (0, 0, 0))
            with geo.under(g):
                cy(0.07, 0.07, (0, 0, 0.02), hi, axis='Y', segs=24)
                cy(0.03, 0.074, (0, 0, 0.02), glow(c, 2.0), axis='Y', segs=12)
                kit.beam((0.0, 0, 0.02), (0.0, -0.1, 0.1), 0.035, 0.035, dk)
                cy(0.03, 0.05, (0.0, -0.1, 0.1), hi, axis='Y', segs=16)
    elif dev == "thruster":
        box((W * 0.75, H * 0.45, 0.07), (0, H * 0.22, z + 0.035), paint(c, 0.1), 0.02)
        for k in range(n):
            x = (-0.5 + (k + 0.5) / n) * W * 0.8
            cy(0.045, 0.1, (x, -H * 0.05, z + 0.05), hi, axis='Y', segs=20)
            bell_g((x, -H * 0.1 - 0.14, z + 0.05), (R(-90), 0, 0), 0.04, 0.08 if n == 2 else 0.06, 0.14, dk)
            cy(0.07 if n == 2 else 0.052, 0.006, (x, -H * 0.1 - 0.14, z + 0.05), glow(c, 3.0), axis='Y', segs=20)
    elif dev == "drive":
        g = geo.group("vd", (0, -H * 0.05, z + 0.14), (R(60), 0, 0))
        with geo.under(g):
            geo.torus(0.15, 0.022, (0, 0, 0), (0, 0, 0), hi, 36, 6)
            geo.torus(0.11, 0.018, (0, 0, 0), (0, R(90), 0), paint(c, 0.1), 36, 6)
            for k in range(3):
                a = 2 * math.pi * k / 3
                bell_g((0.055 * math.cos(a), 0.055 * math.sin(a), 0.06), (R(180), 0, 0), 0.025, 0.05, 0.11, dk)
                cy(0.046, 0.006, (0.055 * math.cos(a), 0.055 * math.sin(a), 0.058), glow(c, 2.6), segs=16)
        for s in (-1, 1):
            kit.beam((s * W * 0.35, -H * 0.05, z), (s * 0.15, -H * 0.05, z + 0.14), 0.03, 0.03, dk)
    elif dev == "life":
        for s in (-1, 1):
            cy(0.05, H * 0.75, (s * W * 0.22, 0, z + 0.05), pl('E8EEF2', 0.35), axis='Y', segs=20)
            box((0.012, 0.02, 0.012), (s * W * 0.22, -H * 0.3, z + 0.1), glow(c, 2.4), 0.002)
        geo.tube([(-W * 0.22, H * 0.3, z + 0.1), (0, H * 0.4, z + 0.14), (W * 0.22, H * 0.3, z + 0.1)], 0.012, dk, res=6)
    elif dev == "shell":
        for k in range(1 + n):
            g = geo.group("sh", (0, 0, z + 0.03 + k * 0.03), (0, 0, 0))
            with geo.under(g):
                sph(min(W, H) * (0.45 - k * 0.06), (0, 0, 0), paint(c if k % 2 == 0 else shade(c, 0.75), 0.1),
                    scale=(W / min(W, H), H / min(W, H), 0.25))
    elif dev == "collar":
        geo.torus(0.13, 0.03, (0, 0, z + 0.04), (0, 0, 0), hi, 36, 8).scale = (W / 0.3, 1, 1)
        for k in range(6):
            a = 2 * math.pi * k / 6
            sph(0.022, (0.14 * math.cos(a) * W / 0.3, 0.14 * math.sin(a), z + 0.07), glow(c, 3.0), sub=1)
    elif dev == "turret":
        cy(0.08, 0.05, (0, 0, z + 0.025), dk, segs=24)
        sph(0.07, (0, 0, z + 0.06), hi, scale=(1, 1, 0.7))
        for s in (-1, 1):
            cy(0.012, 0.14, (s * 0.025, -0.1, z + 0.08), dk, axis='Y', segs=8)
        cy(0.02, 0.006, (0, -0.06, z + 0.1), glow(c, 3.0), axis='Y', segs=10)
    elif dev == "bay":
        box((W * 0.85, H * 0.85, 0.03), (0, 0, z + 0.015), dk, 0.008)
        for k in range(n):
            x = (-0.5 + (k + 0.5) / n) * W * 0.75
            sph(0.04, (x, 0, z + 0.07), paint(c, 0.1), scale=(1, 1.3, 0.6))
            for s in (-1, 1):
                geo.torus(0.022, 0.005, (x + s * 0.04, 0, z + 0.085), (0, 0, 0), dk, 12, 3)
            cy(0.008, 0.06, (x, -0.06, z + 0.07), dk, axis='Y', segs=6)
    elif dev == "projector":
        g = geo.group("pj", (0, 0, z + 0.08), (R(-25), 0, 0))
        with geo.under(g):
            cy(0.06, H * 0.75, (0, 0, 0), hi, axis='Y', segs=24)
            for k in range(4):
                geo.torus(0.062, 0.01, (0, -H * 0.3 + k * H * 0.18, 0), (R(90), 0, 0), dk, 24, 4)
            cy(0.055, 0.008, (0, -H * 0.38, 0), glow(c, 3.5), axis='Y', segs=24)
    elif dev == "pdlens":
        cy(0.09, 0.04, (0, 0, z + 0.02), dk, segs=24)
        g = geo.group("pl", (0, 0, z + 0.08), (R(-40), 0, 0))
        with geo.under(g):
            cy(0.07, 0.06, (0, 0, 0), hi, segs=24)
            sph(0.06, (0, 0, 0.03), glass(c, 0.4), scale=(1, 1, 0.4))
            cy(0.03, 0.01, (0, 0, 0.045), glow(c, 3.0), segs=16)
    elif dev == "coilgun":
        g = geo.group("cg", (0, 0, z + 0.07), (R(-10), 0, 0))
        with geo.under(g):
            box((0.05, H * 0.95, 0.05), (0, -0.02, 0), dk, 0.008)
            for k in range(5):
                geo.torus(0.045, 0.016, (0, -H * 0.35 + k * H * 0.15, 0), (R(90), 0, 0), M.get('metal', kind='copper', rust=0.0),
                          24, 6)
            cy(0.012, 0.01, (0, -H * 0.5, 0), glow(c, 3.0), axis='Y', segs=10)
    elif dev == "rack":
        for i in range(2):
            for j in range(2):
                x, y = (-0.5 + (i + 0.5) / 2) * W * 0.7, (-0.5 + (j + 0.5) / 2) * H * 0.7
                cy(0.045, 0.12, (x, y, z + 0.06), dk, segs=16)
                kit.lathe([(0.03, 0), (0.02, 0.025), (0, 0.04)], 16, paint(c, 0.1), (x, y, z + 0.12), name="tip")


# ================================================================================================ vehicles
def _leg(x, y, top, knee, foot, m, joint, r=0.04, back=False):
    geo.tube([top, knee], r, m, res=2)
    geo.tube([knee, foot], r * 0.85, m, res=2)
    sph(r * 1.25, knee, joint, sub=2)
    box((r * 3.0, r * 3.6, r * 1.2), (foot[0], foot[1] - r * 0.4, foot[2]), joint, 0.01)


@family("mech")
def mech(ctx, it, kind="biped"):
    c = hexc(it)
    hullm = pl('7D858F', 0.4, 0.8)
    acc = paint(c, 0.15)
    dk = pl('2A2D33', 0.45, 0.4)
    if kind in ("biped", "colossus"):
        big = kind == "colossus"
        k = 1.15 if big else 1.0
        for s in (-1, 1):
            _leg(s * 0.08, 0, (s * 0.08 * k, 0, 0.26 * k), (s * 0.1 * k, -0.04, 0.14 * k), (s * 0.1 * k, 0, 0.02),
                 hullm, dk, 0.04 * k)
        box((0.26 * k, 0.18 * k, 0.18 * k), (0, 0, 0.36 * k), acc if big else hullm, 0.03)
        box((0.14 * k, 0.02, 0.06 * k), (0, -0.09 * k, 0.4 * k), glass('4F8FC0', 0.2), 0.01)
        box((0.18 * k, 0.12 * k, 0.04 * k), (0, 0, 0.47 * k), acc, 0.01)
        # pile-driver fist (left) and coil barrel (right)
        sph(0.06 * k, (-0.17 * k, 0, 0.42 * k), dk)
        box((0.07 * k, 0.07 * k, 0.16 * k), (-0.19 * k, -0.02, 0.32 * k), hullm, 0.012)
        box((0.1 * k, 0.1 * k, 0.08 * k), (-0.19 * k, -0.02, 0.21 * k), acc, 0.015)
        sph(0.06 * k, (0.17 * k, 0, 0.42 * k), dk)
        cy(0.03 * k, 0.26 * k, (0.2 * k, -0.08 * k, 0.36 * k), dk, axis='Y', segs=12)
        for j in range(3):
            geo.torus(0.035 * k, 0.01, (0.2 * k, -0.03 * k - j * 0.06 * k, 0.36 * k), (R(90), 0, 0),
                      M.get('metal', kind='copper', rust=0.0), 16, 4)
        if big:
            for j in range(5):
                a = R(-60 + 30 * j)
                cy(0.015, 0.08, (0.09 * math.sin(a), 0.02, 0.53 * k), acc, segs=6, r2=0.0)
            for s in (-1, 1):
                sph(0.08, (s * 0.17, 0.0, 0.5), acc, scale=(1.1, 1.0, 0.6))
    elif kind == "ward":
        m = pl('E8EEF2', 0.1, 1.0)
        for s in (-1, 1):
            _leg(s * 0.09, 0, (s * 0.09, 0.0, 0.28), (s * 0.1, -0.1, 0.18), (s * 0.1, 0.04, 0.02), hullm, dk, 0.04)
        sph(0.15, (0, 0.02, 0.36), hullm, scale=(1.1, 0.9, 0.8))
        for k2 in range(3):
            box((0.18, 0.02, 0.07), (0.0, -0.12, 0.3 + k2 * 0.06), m, 0.006, rot=(R(-15), 0, 0))
        sph(0.06, (0.0, -0.08, 0.46), acc, scale=(1.4, 1, 0.6))
        cy(0.02, 0.36, (0.2, -0.12, 0.38), alu(), axis='Y', segs=10)
        sph(0.03, (0.2, -0.31, 0.38), glow('FF6EFF', 3.0))
        for s in (-1, 1):
            box((0.1, 0.12, 0.08), (s * 0.18, 0.02, 0.42), m, 0.01)
    elif kind == "tide":
        for s in (-1, 1):
            _leg(s * 0.13, 0, (s * 0.13, 0, 0.2), (s * 0.18, -0.03, 0.11), (s * 0.17, 0, 0.02), hullm, dk, 0.045)
        sph(0.17, (0, 0, 0.34), pl('5A6676', 0.35, 0.8), sub=3)
        geo.torus(0.17, 0.02, (0, 0, 0.3), (0, 0, 0), acc, 40, 6)
        for k2 in range(3):
            g = geo.group("port", (0.09 * (k2 - 1), -0.15, 0.38), (R(90 - 10), 0, R(25 * (k2 - 1))))
            with geo.under(g):
                cy(0.03, 0.02, (0, 0, 0), met('brass'), segs=16)
                cy(0.022, 0.022, (0, 0, 0), glow('7FE3FF', 1.6), segs=16)
    elif kind == "strider":
        sph(0.12, (0, 0, 0.3), pl('2B2E34', 0.35, 0.3), scale=(1.4, 1.0, 0.6))
        box((0.12, 0.08, 0.04), (0, -0.08, 0.34), glass('4F8FC0', 0.2), 0.01)
        for (x, y) in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
            top = (x * 0.12, y * 0.07, 0.3)
            knee = (x * 0.26, y * 0.17, 0.4)
            foot = (x * 0.3, y * 0.22, 0.0)
            geo.tube([top, knee], 0.022, pl('2B2E34', 0.35, 0.3), res=2)
            geo.tube([knee, foot], 0.018, pl('2B2E34', 0.35, 0.3), res=2)
            sph(0.03, knee, acc, sub=1)
        for s in (-1, 1):
            cy(0.04, 0.06, (s * 0.1, 0.06, 0.38), acc, axis='X', segs=16)
    elif kind == "exo":
        m = ti()
        box((0.05, 0.05, 0.36), (0, 0.06, 0.28), m, 0.01)
        for s in (-1, 1):
            _leg(s * 0.08, 0, (s * 0.08, 0.04, 0.24), (s * 0.09, -0.05, 0.14), (s * 0.09, 0.0, 0.02), m, acc, 0.022)
            geo.tube([(0, 0.06, 0.42), (s * 0.14, 0.04, 0.4), (s * 0.16, 0.0, 0.3), (s * 0.16, -0.04, 0.24)], 0.018, m,
                     res=4)
        box((0.07, 0.08, 0.08), (0.16, -0.06, 0.22), acc, 0.012)
        cy(0.02, 0.12, (0.16, -0.1, 0.22), dk, axis='Y', segs=10)
        box((0.18, 0.08, 0.14), (0, 0.1, 0.36), dk, 0.02)
        for s in (-1, 1):
            cy(0.03, 0.04, (s * 0.06, 0.15, 0.3), glow('FFB74D', 2.0), segs=12)
        geo.torus(0.06, 0.012, (0, 0.06, 0.2), (0, 0, 0), m, 24, 4)
    elif kind == "rover":
        box((0.48, 0.24, 0.08), (0, 0, 0.12), hullm, 0.02)
        box((0.18, 0.2, 0.08), (0.1, 0, 0.2), acc, 0.02)
        box((0.1, 0.18, 0.06), (0.17, 0, 0.21), glass('4F8FC0', 0.2), 0.012)
        for x in (-0.17, 0.0, 0.17):
            for s in (-1, 1):
                cy(0.065, 0.05, (x, s * 0.14, 0.065), M.get('rubber'), axis='Y', segs=20)
                cy(0.03, 0.052, (x, s * 0.14, 0.065), alu(), axis='Y', segs=12)
        geo.torus(0.07, 0.015, (-0.1, 0, 0.18), (0, 0, 0), dk, 24, 5)
        cy(0.02, 0.3, (-0.1, -0.1, 0.24), dk, axis='Y', segs=10, rot=(0, 0, R(-20)))
        for j in range(3):
            geo.torus(0.028, 0.008, (-0.1 + 0.03 * j * 0.34, -0.03 - j * 0.07, 0.24), (R(90), 0, R(-20)),
                      M.get('metal', kind='copper', rust=0.0), 14, 4)
    elif kind == "swarm":
        # four striped hornet drones in a tight arrow formation, clear wings, stingers forward
        for k, (x, y, z, sc) in enumerate(((0.1, -0.12, 0.16, 1.25), (-0.12, -0.04, 0.2, 1.0), (0.12, 0.12, 0.24, 1.0),
                                           (-0.1, 0.16, 0.34, 0.9))):
            g = geo.group("h", (x, y, z), (0, 0, R(-20)))
            with geo.under(g):
                r = 0.055 * sc
                sph(r, (0, 0, 0), acc, scale=(1.7, 1.0, 0.8))
                for j in (-1, 1):
                    geo.torus(r * 0.82, r * 0.16, (j * r * 0.55, 0, 0), (0, R(90), 0), dk, 16, 4)
                sph(r * 0.6, (r * 1.7, 0, 0.005), dk, sub=1)
                sph(r * 0.22, (r * 2.1, -r * 0.3, 0.02), glow('FF5A3C', 3.0), sub=1)
                cy(r * 0.12, r * 1.2, (-r * 2.2, 0, 0), dk, axis='X', segs=8, r2=0.001)
                for j in (-1, 1):
                    sph(r * 0.9, (-r * 0.2, j * r * 1.2, r * 0.7), glass('DDEFFF', 0.55), scale=(1.4, 0.9, 0.12))
    else:  # strike squad: three small red walker bots
        for k, (x, y) in enumerate(((-0.17, 0.04), (0.0, -0.06), (0.17, 0.05))):
            g = geo.group("sq", (x, y, 0), (0, 0, R(-10 + 10 * k)))
            with geo.under(g):
                for s in (-1, 1):
                    _leg(s * 0.03, 0, (s * 0.03, 0, 0.13), (s * 0.04, -0.03, 0.07), (s * 0.04, 0, 0.01), dk, dk, 0.016)
                box((0.11, 0.09, 0.08), (0, 0, 0.17), acc, 0.02)
                cy(0.011, 0.1, (0.05, -0.06, 0.17), dk, axis='Y', segs=8)
                cy(0.015, 0.006, (0, -0.046, 0.19), glow('FFE08A', 3.0), axis='Y', segs=10)


# ================================================================================================ story objects
@family("story")
def story(ctx, it, kind="vial"):
    c = hexc(it)
    if kind == "vial":
        kit.lathe([(0, 0), (0.07, 0), (0.08, 0.04), (0.08, 0.22), (0.04, 0.28), (0.03, 0.32), (0.035, 0.33)], 28,
                  glass('FFE2A8', 0.45), (0, 0, 0), name="vial")
        kit.lathe([(0, 0.008), (0.068, 0.008), (0.072, 0.18), (0, 0.18)], 24, glow(c, 1.4), (0, 0, 0), name="liq")
        cy(0.04, 0.05, (0, 0, 0.345), M.get('wood', tone='fresh'), segs=14)
        cy(0.045, 0.012, (0, 0, 0.37), paint('B03A2E', 0.1), segs=14)
        tag = geo.group("tag", (0.08, -0.04, 0.24), (0, 0, R(-20)))
        with geo.under(tag):
            box((0.07, 0.004, 0.05), (0.03, 0, -0.03), pl('E8E1CF', 0.6), 0.003)
        geo.tube([(0.035, 0, 0.3), (0.07, -0.03, 0.27), (0.09, -0.04, 0.22)], 0.004, M.get('rope'), res=4)
    elif kind == "plane":
        g = geo.group("pl", (0, 0, 0.14), (0, 0, 0))
        w = M.get('cloth', color=c, weave=0.4, dirt=0.05)
        with geo.under(g):
            cy(0.05, 0.42, (0, 0, 0), w, axis='X', segs=20, r2=None)
            kit.lathe([(0.05, 0), (0.03, 0.08), (0.0, 0.12)], 16, w, (-0.21, 0, 0), (0, R(-90), 0), name="tail")
            for z in (-0.04, 0.1):
                box((0.12, 0.6, 0.014), (0.05, 0, z), w, 0.006)
            for s in (-1, 1):
                for x in (0.0, 0.1):
                    geo.tube([(x, s * 0.2, -0.04), (x, s * 0.2, 0.1)], 0.006, wood('dark'), res=2)
            cy(0.055, 0.02, (0.22, 0, 0), met('dark'), axis='X', segs=16)
            box((0.012, 0.3, 0.03), (0.235, 0, 0), wood('fresh'), 0.004, rot=(R(20), 0, 0))
            geo.prism([(0, 0), (0.08, 0), (0.0, 0.1)], 0.01, (-0.3, 0.005, 0.0), (R(90), 0, 0), w, 0.003)
            box((0.08, 0.22, 0.01), (-0.29, 0, 0.0), w, 0.003)
            for s in (-1, 1):
                geo.tube([(0.06, s * 0.05, -0.04), (0.06, s * 0.08, -0.12)], 0.006, met('dark'), res=2)
                cy(0.03, 0.02, (0.06, s * 0.08, -0.12), M.get('rubber'), axis='Y', segs=14)
            box((0.06, 0.08, 0.03), (0.0, 0, 0.05), pl('3A2A1E', 0.6), 0.008)
    elif kind == "balloon":
        m = M.get('cloth', color=c, weave=0.4, dirt=0.05)
        kit.lathe([(0, 0.2), (0.06, 0.21), (0.16, 0.3), (0.2, 0.42), (0.19, 0.52), (0.13, 0.6), (0, 0.63)], 32, m,
                  (0, 0, 0), name="env")
        for k in range(8):
            a = 2 * math.pi * k / 8
            geo.tube([(0.06 * math.cos(a), 0.06 * math.sin(a), 0.21), (0.2 * math.cos(a), 0.2 * math.sin(a), 0.43),
                      (0.0, 0.0, 0.63)], 0.004, pl('F2E6D0', 0.6), res=8)
        for k in range(4):
            a = 2 * math.pi * k / 4 + 0.785
            geo.tube([(0.055 * math.cos(a), 0.055 * math.sin(a), 0.205), (0.05 * math.cos(a), 0.05 * math.sin(a), 0.1)],
                     0.004, M.get('rope'), res=2)
        box((0.1, 0.1, 0.08), (0, 0, 0.06), M.get('thatch', tone='reed'), 0.01)
    elif kind == "bell":
        kit.lathe([(0, 0.32), (0.04, 0.32), (0.07, 0.28), (0.09, 0.18), (0.13, 0.06), (0.15, 0.03), (0.15, 0.0),
                   (0.0, 0.02)], 32, pl(c, 0.4, 0.5), (0, 0, 0.0), name="bell")
        band(0.06, 0.135, 0.02, 'E8A33D')
        cy(0.02, 0.08, (0, 0, 0.36), met('dark'), segs=10)
        cy(0.006, 0.18, (0.05, 0, 0.42), met('steel'), segs=6)
        sph(0.018, (0.05, 0, 0.51), glow('FFB74D', 3.0), sub=1)
        for k in range(3):
            geo.torus(0.04 + k * 0.03, 0.004, (0, 0, 0.36), (0, 0, 0), glow('B39DDB', 1.4), 28, 3)
    elif kind == "ox":
        ir = M.get('metal', kind='iron', rust=0.3, wear=0.4)
        cy(0.09, 0.28, (0.02, 0, 0.2), pl(c, 0.45, 0.6), axis='X', segs=24)
        cy(0.03, 0.18, (0.12, 0, 0.36), ir, segs=12)
        cy(0.04, 0.02, (0.12, 0, 0.45), ir, segs=12)
        box((0.12, 0.18, 0.16), (-0.16, 0, 0.22), pl('3A2E22', 0.6), 0.015)
        box((0.14, 0.2, 0.02), (-0.16, 0, 0.31), ir, 0.006)
        for s in (-1, 1):
            kit.spoked_wheel((-0.14, s * 0.13, 0.15), 0.15, 0.04, 8, ir, ir)
            kit.spoked_wheel((0.16, s * 0.11, 0.08), 0.08, 0.03, 6, ir, ir)
        box((0.4, 0.14, 0.03), (0.0, 0, 0.09), ir, 0.006)
        sph(0.04, (0.12, 0, 0.5), pl('B8B3A8', 0.9), sub=2)
    elif kind == "ship":
        g = geo.group("sh", (0, 0, 0.0), (0, 0, 0))
        with geo.under(g):
            kit.lathe([(0.0, 0.0), (0.06, 0.02), (0.1, 0.08), (0.1, 0.1), (0.0, 0.1)], 20, wood('dark'), (0, 0, 0.0),
                      name="hull").scale = (3.0, 0.9, 1.0)
            box((0.56, 0.17, 0.02), (0, 0, 0.1), wood('fresh'), 0.004)
            cy(0.03, 0.14, (-0.02, 0, 0.18), pl('3A3A3A', 0.6), segs=14)
            geo.torus(0.031, 0.008, (-0.02, 0, 0.23), (0, 0, 0), paint('B03A2E', 0.1), 16, 4)
            for x in (-0.18, 0.14):
                cy(0.009, 0.44, (x, 0, 0.32), wood('mid'), segs=8)
                m = M.get('cloth', color='F1EAD8', weave=0.8, dirt=0.15)
                geo.mesh([(x, 0.0, 0.18), (x + 0.0, 0.0, 0.5), (x + 0.13, 0.0, 0.22)], [(0, 1, 2)], mat=m, name="sail")
                geo.mesh([(x, 0.0, 0.18), (x + 0.13, 0.0, 0.22), (x + 0.0, 0.0, 0.5)], [(0, 1, 2)], mat=m, name="sail_b")
            box((0.08, 0.1, 0.06), (0.17, 0, 0.13), wood('mid'), 0.006)
    elif kind == "scroll":
        g = geo.group("sc", (0, 0, 0.06), (R(10), 0, R(5)))
        with geo.under(g):
            geo.mesh([(-0.18, -0.2, 0.0), (0.18, -0.2, 0.0), (0.18, 0.12, 0.0), (-0.18, 0.12, 0.0)],
                             [(0, 1, 2, 3)], mat=pl('E8DCC0', 0.7), name="sheet")
            for y in (-0.2, 0.14):
                cy(0.03, 0.42, (0, y, 0.025), pl('E8DCC0', 0.7), axis='X', segs=16)
                for s in (-1, 1):
                    sph(0.022, (s * 0.22, y, 0.025), wood('dark'), sub=1)
            for k in range(5):
                box((0.24 - (k % 2) * 0.06, 0.012, 0.002), (-0.02, -0.14 + k * 0.05, 0.002), pl('3A2E22', 0.6), 0.0)
            cy(0.035, 0.01, (0.1, -0.02, 0.006), paint(c, 0.0), segs=16)
            for k in range(3):
                geo.torus(0.025 + k * 0.012, 0.003, (0.1, -0.02, 0.012), (0, 0, 0), paint('B03A2E', 0.0), 20, 3)
    elif kind == "book":
        g = geo.group("bk", (0, 0, 0.0), (0, 0, R(5)))
        with geo.under(g):
            box((0.3, 0.38, 0.08), (0, 0, 0.04), pl('F2EBDD', 0.7), 0.004)
            box((0.32, 0.4, 0.014), (0, 0, 0.087), paint('3A2E5A', 0.15), 0.006)
            box((0.32, 0.4, 0.014), (0, 0, 0.0), paint('3A2E5A', 0.15), 0.006)
            box((0.02, 0.4, 0.1), (-0.16, 0, 0.045), paint('3A2E5A', 0.15), 0.008)
            for k in range(6):
                a = R(60 * k)
                box((0.12, 0.012, 0.004), (0.02 + 0.03 * math.cos(a), 0.03 * math.sin(a), 0.095), pl(c, 0.3, 0.9), 0.0,
                    rot=(0, 0, a))
            cy(0.04, 0.006, (0.02, 0, 0.097), glow(c, 1.6), segs=6)
            box((0.3, 0.012, 0.06), (0.0, 0.0, 0.04), pl(c, 0.3, 0.9), 0.0)
    elif kind == "orb":
        sph(0.12, (0, 0, 0.24), pl('2A2D33', 0.25, 0.6), sub=3)
        sph(0.05, (0, -0.1, 0.27), glow(c, 3.0), sub=2)
        for k in range(3):
            geo.torus(0.17 + k * 0.03, 0.01, (0, 0, 0.24), (R(70 + 20 * k), R(15 * k), 0), pl(c, 0.3, 0.9), 40, 4)
        cy(0.08, 0.04, (0, 0, 0.02), pl('2A2D33', 0.4, 0.6), segs=24, r2=0.05)
    elif kind == "unit":
        # one launched collector holding station: a diamond kite sail (not the hex of the collector part),
        # blue cells, a hub with a status light, two station-keeping puffs at the side tips
        g = geo.group("su", (0, 0, 0.26), face(40))
        with geo.under(g):
            dia = [(0.0, 0.28), (0.17, 0.0), (0.0, -0.28), (-0.17, 0.0)]
            geo.prism(dia, 0.01, (0, 0, 0), (0, 0, 0), M.get('foil', tone='goldfoil'), 0.002)
            geo.prism([(x * 0.6, y * 0.6) for (x, y) in dia], 0.014, (0, 0, 0.004), (0, 0, 0), pv(), 0.002)
            box((0.014, 0.56, 0.012), (0, 0, 0.012), pl('D9DEE3', 0.25, 1.0), 0.0)
            box((0.34, 0.014, 0.012), (0, 0, 0.012), pl('D9DEE3', 0.25, 1.0), 0.0)
            cy(0.05, 0.05, (0, 0, -0.03), met('dark'), segs=16)
            sph(0.03, (0, 0, 0.03), glow(c, 2.4), sub=1)
            for x in (-0.19, 0.19):
                sph(0.022, (x, 0, 0.0), glow('9FE8FF', 3.0), sub=1)
    elif kind == "pod":
        box((0.26, 0.2, 0.42), (0, 0, 0.21), pl('E8EEF2', 0.4, 0.2), 0.03)
        box((0.18, 0.012, 0.26), (0, -0.101, 0.24), glass(c, 0.4), 0.01)
        rng = random.Random(3)
        for k in range(10):
            sph(0.014, (rng.uniform(-0.08, 0.08), -0.106, rng.uniform(0.12, 0.36)), pl('F4FBFF', 0.6), sub=1)
        for k in range(3):
            cy(0.02, 0.03, (-0.05 + k * 0.05, -0.105, 0.42 - 0.03), glow('7FE3FF', 2.5) if k == 0 else dark(), axis='Y',
               segs=10)
        box((0.24, 0.04, 0.04), (0, 0.08, 0.44), met('steel'), 0.008)
        for z in (0.06, 0.37):
            box((0.27, 0.21, 0.02), (0, 0, z), met('dark'), 0.006)
    elif kind == "firework":
        g = lean("fw", 0.35)
        with geo.under(g):
            cy(0.006, 0.36, (0, 0, 0.18), wood('fresh'), segs=6)
            cy(0.045, 0.2, (0.05, 0, 0.42), paint(c, 0.1), segs=18)
            band(0.38, 0.046, 0.025, 'F2C230', loc=(0.05, 0))
            band(0.46, 0.046, 0.025, '2E86C1', loc=(0.05, 0))
            kit.lathe([(0.048, 0), (0.035, 0.04), (0.0, 0.1)], 18, paint('F2C230', 0.1), (0.05, 0, 0.52), name="cone")
            geo.tube([(0.05, 0, 0.32), (0.06, -0.02, 0.28), (0.08, -0.03, 0.26)], 0.005, pl('3A2E22', 0.8), res=4)
            sph(0.012, (0.08, -0.03, 0.26), glow('FFB04A', 5.0), sub=1)


# ================================================================================================ assignments
# components
A("gearpart", "iron_gear")
A("gearpart", "wooden_gear", wood_=True)
A("spool", "copper_wire", kind="copper")
A("spool", "tether", kind="tether")
A("spool", "superconductor_coil", kind="super")
A("spool", "driver_coil", kind="driver")
A("board", "electronic_circuit", kind="tubes")
A("board", "integrated_circuit", kind="ic")
A("board", "guidance_chip", kind="module")
A("board", "rad_hard_chip", kind="radhard")
A("board", "sic_chip", kind="sic")
A("transistor", "transistor")
A("computer", "computer", kind="desk")
A("computer", "navigation_computer", kind="nav")
A("valve", "vacuum_tube", kind="tube")
A("valve", "light_bulb", kind="bulb")
A("cell", "battery")
A("lens", "lens")
A("flask", "glass_flask")
A("instrument", "compass", kind="compass")
A("instrument", "sextant", kind="sextant")
A("instrument", "radio_set", kind="radio")
A("instrument", "sonar", kind="sonar")
A("bearing", "bearing")
A("pulley", "pulley")
A("magnet", "magnet")
A("engine", "engine_part", kind="piston")
A("engine", "combustion_engine", kind="block")
A("engine", "ship_engine", kind="steam")
A("nozzle", "rocket_engine", style="bell")
A("nozzle", "methalox_engine", style="methalox")
A("nozzle", "ntr_engine", style="ntr")
A("nozzle", "ion_thruster", style="ion")
A("nozzle", "plasma_thruster", style="plasma")
A("nozzle", "fusion_engine", style="fusion")
A("hull", "fuel_tank", kind="tank")
A("hull", "life_support", kind="lifesup")
A("hull", "heat_shield", kind="shield")
A("hull", "structural_frame", kind="frame")
A("hull", "rocket_part", kind="rocketpart")
A("hull", "hull_ring", kind="ring")
A("hull", "hull_section", kind="planks")
A("hull", "deep_hull", kind="deep")
A("hull", "tube_segment", kind="tube")
A("hull", "water_shield", kind="watershield")
A("dish", "comms_array", kind="comms")
A("dish", "relay_antenna", kind="relay")
A("panel", "solar_cell", kind="solar")
A("panel", "thin_film_pv", kind="film")
A("panel", "statite_frame", kind="statite")
A("panel", "dyson_collector", kind="collector")
A("craft", "cargo_ship", kind="cargo")
A("craft", "bulk_freighter", kind="bulk")
A("bot", "construction_bot", kind="build")
A("bot", "logistic_bot", kind="carry")
A("bot", "terraform_bot", kind="heavy")
A("bot", "dyson_builder_bot", kind="dysonbuild")
A("bot", "dyson_defence_bot", kind="defence")
A("fuel", "nuclear_fuel", kind="rods")
A("fuel", "fusion_fuel", kind="capsule")
A("fuel", "coil_slug", kind="slug")
A("fuel", "platinum_catalyst", kind="catalyst")
A("textile", "balloon_envelope", kind="envelope")
A("textile", "sail", kind="sail")
A("suit", "space_suit")
for _k in ("canopy", "core", "heart", "keel", "lattice", "lens", "plating", "ribs", "spine"):
    A("warp", "warp_" + _k, kind=_k)
for _m in MODULE:
    A("module", _m)
# tools
for _s in SUIT:
    if _s != "space_suit":
        A("suit", _s)
A("garment", "leather_jacket", kind="jacket")
A("garment", "fur_coat", kind="coat")
A("garment", "hide_wraps", kind="wraps")
A("garment", "satchel", kind="satchel")
A("garment", "wing_rig", kind="wings")
A("tool", "stone_axe", head="axe", stone=True)
A("tool", "iron_axe", head="axe")
A("tool", "stone_pickaxe", head="pick", stone=True)
A("tool", "iron_pickaxe", head="pick")
A("instrument", "telescope", kind="telescope")
A("instrument", "camera", kind="camera")
# weapons
A("blade", "stone_spear", kind="spear")
A("blade", "steel_sword", kind="sword")
A("blade", "rifle", kind="rifle")
A("blade", "taser", kind="baton")
A("fuel", "ammo", kind="ammo")
A("throwable", "bomb", kind="bomb")
A("throwable", "dawn_bomb", kind="dawn")
A("throwable", "dynamite", kind="dynamite")
A("throwable", "alkali_shell", kind="shell")
A("throwable", "sonar_charge", kind="sonar")
A("throwable", "oxy_flare", kind="flare")
A("device", "decoy_beacon", kind="beacon")
A("device", "directive_patch", kind="patch")
A("device", "fusion_lantern", kind="lantern")
A("device", "shade_mirror", kind="mirror")
A("device", "grapple_net", kind="net")
A("device", "ice_resonator", kind="fork")
A("device", "dust_ionizer", kind="wand")
A("device", "subcore_isolator", kind="spike")
A("device", "sublimation_lance", kind="lance")
# story
A("story", "dawnwater", kind="vial")
A("story", "airplane", kind="plane")
A("story", "hot_air_balloon", kind="balloon")
A("story", "hush_bell", kind="bell")
A("story", "iron_ox", kind="ox")
A("story", "lodestar", kind="ship")
A("story", "resonance_codes", kind="scroll")
A("story", "stray_lexicon", kind="book")
A("story", "swarm_controller", kind="orb")
A("story", "swarm_unit", kind="unit")
A("story", "cryo_pod", kind="pod")
A("story", "firework", kind="firework")
A("instrument", "cell_phone", kind="fieldphone")
A("instrument", "phonograph", kind="phonograph")
A("glasses", "glasses")
A("craft", "moon_rocket", kind="rocket")
A("craft", "transfer_rocket", kind="transfer")
# vehicles
A("mech", "atlas_frame", kind="biped")
A("mech", "kingdom_colossus", kind="colossus")
A("mech", "titan_ward", kind="ward")
A("mech", "tidebreaker", kind="tide")
A("mech", "grapple_strider", kind="strider")
A("mech", "pathfinder_exo", kind="exo")
A("mech", "lancer_rover", kind="rover")
A("mech", "hornet_swarm", kind="swarm")
A("mech", "strike_squad", kind="squad")
