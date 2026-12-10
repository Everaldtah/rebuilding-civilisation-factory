"""Arcs 5-9 base-game buildings, era III steel and concrete (ART_DIRECTION 6.7) except rocket_assembly (arc 9, era IV
space alloys): dawnwater_plant, machine_shop, aluminium_smelter, chip_fab, air_separator, power_plant, drone_hub,
shipping_dock, math_institute, rocket_assembly.  Construction helpers live in b_arc4."""
import math

from mathutils import Vector

from . import geo, kit
from . import mat as M
from .registry import building
from .b_arc4 import (F, LAMP, steel, dark_steel, galv, enamel, painted, conc, rubber, insulator, hole, ink, glow,
                     hazard, corrugated, set_emit, lights_power, skirt, pad, stain, ibeam, bolts, lamp, win, shutter,
                     railing, circle_pts, ring_platform, caged_ladder, cable_tray, conduit, tank, column, lattice,
                     pipe_support, valve_wheel, gas_bottle, _hull)


@M.material
def x3_frost(tone='E4ECEF'):
    """Rime ice on cryogenic pipes and vaporiser fins: near-white, faint blue, sparkly roughness."""
    g = M.G("frost")
    v = g.coords()
    n = g.noise(g.scale(v, 30.0), 1.0, 4.0)
    c = M.col(tone)
    base = g.mix(n.outputs['Fac'], g.hsv(c, 0.52, 1.1, 0.86), c)
    base = g.vary(base, 0.01, 0.05)
    g.principled(base, 0.55, normal=g.bump(n.outputs['Fac'], 0.4, 0.01), spec=0.6, sheen=0.3)
    return g.done()


def frost():
    return M.get('x3_frost')


def sphere_tank(x, y, r, z, mat=None, legs=4):
    """Spherical pressure vessel on legs with an equator band. Returns the top point."""
    m = mat or painted('D2CEC4', 0.15)
    geo.uvsphere(r, (x, y, z), m, 28, 14)
    geo.torus(r * 1.01, 0.012, (x, y, z), (0, 0, 0), m, 28, 4)
    for k in range(legs):
        a = math.pi / 4 + k * 2 * math.pi / legs
        lx, ly = x + r * 0.92 * math.cos(a), y + r * 0.92 * math.sin(a)
        ibeam((lx, ly, 0.05), (lx, ly, z), 0.06, enamel(0.25))
        geo.box((0.1, 0.1, 0.04), (lx, ly, 0.07), (0, 0, 0), conc('concrete_light'), 0.004)
    return (x, y, z + r)


def transformer(x, y, s=1.0, facing='S'):
    """Oil-filled transformer: finned enamel tank, ceramic bushings, conservator drum."""
    g = geo.group("xfmr", (x, y, 0.05), (0, 0, {'S': 0, 'E': math.pi / 2}[facing]))
    with geo.under(g):
        geo.box((0.42 * s, 0.3 * s, 0.36 * s), (0, 0, 0.18 * s), (0, 0, 0), enamel(0.2), 0.012, name="xtank")
        for k in range(7):
            geo.box((0.012, 0.08 * s, 0.3 * s), (-0.18 * s + k * 0.06 * s, -0.19 * s, 0.17 * s), (0, 0, 0),
                    enamel(0.2), 0.0, name="fin")
        for k in range(3):
            bx = (-0.12 + k * 0.12) * s
            geo.cyl(0.025 * s, 0.03 * s, (bx, 0.02, 0.375 * s), (0, 0, 0), dark_steel(), segs=8)
            for j in range(4):
                geo.cyl((0.04 - 0.004 * (j % 2)) * s, 0.025 * s, (bx, 0.02, (0.4 + j * 0.03) * s), (0, 0, 0),
                        insulator(), segs=12)
        geo.cyl(0.07 * s, 0.34 * s, (0, 0.12 * s, 0.46 * s), (0, 0, 0), enamel(0.2), segs=14, axis='X')
        for sx in (-1, 1):
            geo.box((0.03, 0.03, 0.12 * s), (sx * 0.12 * s, 0.12 * s, 0.4 * s), (0, 0, 0), dark_steel(), 0.0)
    return g


def drone(loc, rot=0.0, body='357F78', name="drone"):
    """Original cargo quad-drone: enamel pod body, four arms with ducted rotors, slung crate."""
    g = geo.group(name, loc, (0, 0, rot))
    rotors = []
    with geo.under(g):
        geo.uvsphere(0.09, (0, 0, 0.0), painted(body, 0.15), 16, 8, scale=(1.25, 1.0, 0.55))
        geo.box((0.08, 0.05, 0.02), (0.06, 0, 0.03), (0, 0, 0), M.get('glass', tint='2E4446'), 0.006)
        for k in range(4):
            a = math.pi / 4 + k * math.pi / 2
            ex, ey = 0.17 * math.cos(a), 0.17 * math.sin(a)
            kit.beam((0, 0, 0.0), (ex, ey, 0.01), 0.022, 0.016, dark_steel(), 0.002, name="arm")
            geo.torus(0.065, 0.012, (ex, ey, 0.02), (0, 0, 0), painted(body, 0.15), 18, 6, name="duct")
            rg = geo.group("rotor", (ex, ey, 0.022))
            with geo.under(rg):
                for b in range(2):
                    geo.box((0.11, 0.016, 0.004), (0, 0, 0), (0.15 if b else -0.15, 0, b * math.pi / 2),
                            dark_steel(), 0.0)
                geo.cyl(0.012, 0.02, (0, 0, 0), (0, 0, 0), dark_steel(), segs=8)
            rotors.append(rg)
        for sx in (-1, 1):
            geo.box((0.012, 0.012, 0.07), (sx * 0.05, 0, -0.06), (0, 0, 0), dark_steel(), 0.0)
        geo.box((0.12, 0.1, 0.08), (0, 0, -0.12), (0, 0, 0), M.get('wood', tone='fresh'), 0.006, name="pod")
    return g, rotors


def trefoil(cx, cy, cz, s=0.3, r=0.035, mat=None, n=96):
    """Trefoil knot sculpture (tube along the parametric curve)."""
    pts = []
    for i in range(n + 1):
        t = 2 * math.pi * i / n
        x = math.sin(t) + 2 * math.sin(2 * t)
        y = math.cos(t) - 2 * math.cos(2 * t)
        z = -math.sin(3 * t)
        pts.append((cx + s * x / 3, cy + s * y / 3, cz + s * z / 3))
    ob = geo.tube(pts, r, mat, "trefoil", res=2, bevel_res=4)
    ob.data.splines[0].use_cyclic_u = True
    return ob


# =============================================================================================== dawnwater plant
@building("dawnwater_plant", frames=F(12), fps=12, idle=True)
def dawnwater_plant(ctx):
    rng = ctx.rng
    skirt(ctx)
    Z0 = pad(ctx, stains=0.6)
    stain(0.1, 0.15, 0.6, 0.45, color='6E6250')
    acid = painted('C9C5BB', 0.15)
    # absorption tower (back right): acid-proof shell, platforms, caged ladder
    TX, TY = 0.9, 0.86
    tw = column(TX, TY, 0.28, Z0, 2.42, acid, rings=5)
    geo.cyl(0.285, 0.08, (TX, TY, 2.3), (0, 0, 0), enamel(0.2), segs=28)
    for z in (1.15, 1.92):
        ring_platform(TX, TY, 0.28, 0.44, z, -math.pi * 0.95, 0.1, steel(), rail_mat=enamel(0.2))
    caged_ladder(TX - 0.34, TY - 0.06, Z0 + 0.3, 1.92, 'W', 0.09)
    # converter (back left): shell on legs, cone head, glowing gauze ports
    CX, CY = -0.7, 0.74
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        ibeam((CX + 0.33 * math.cos(a), CY + 0.33 * math.sin(a), Z0), (CX + 0.33 * math.cos(a),
                                                                       CY + 0.33 * math.sin(a), 0.44), 0.06,
              enamel(0.25))
    shell = painted('B9B5AC', 0.2)
    kit.lathe([(0.0, 0.43), (0.43, 0.43), (0.43, 0.89), (0.13, 1.18), (0.0, 1.18)], 32, shell, (CX, CY, 0),
              name="conehead", smooth=True)
    for z in (0.44, 0.89):
        geo.torus(0.435, 0.016, (CX, CY, z), (0, 0, 0), dark_steel(), 32, 4)
    for k in range(10):
        a = k * 2 * math.pi / 10
        geo.cyl(0.012, 0.03, (CX + 0.45 * math.cos(a), CY + 0.45 * math.sin(a), 0.89), (0, 0, 0), dark_steel(),
                segs=6)
    geo.cyl(0.09, 0.14, (CX, CY, 1.24), (0, 0, 0), steel(), segs=14)
    geo.cyl(0.12, 0.03, (CX, CY, 1.31), (0, 0, 0), dark_steel(), segs=14)
    gauze = glow('FF9A4A', 9.0, 'gauze')
    for a in (-math.pi / 2, -0.35):
        px, py = CX + 0.43 * math.cos(a), CY + 0.43 * math.sin(a)
        g = geo.group("port", (px, py, 0.68), (0, 0, a + math.pi / 2))
        with geo.under(g):
            geo.cyl(0.085, 0.05, (0, -0.01, 0), (0, 0, 0), dark_steel(), segs=18, axis='Y')
            geo.cyl(0.06, 0.02, (0, -0.035, 0), (0, 0, 0), gauze, segs=18, axis='Y', name="gauzeport")
            for k in range(6):
                aa = k * math.pi / 3
                geo.cyl(0.01, 0.02, (0.073 * math.cos(aa), -0.04, 0.073 * math.sin(aa)), (0, 0, 0), dark_steel(),
                        segs=6, axis='Y')
    # gas cooler between converter and tower + pipes
    geo.cyl(0.13, 0.86, (0.08, 1.12, 0.62), (0, 0, 0), enamel(0.2), segs=20, axis='X', bev=0.01, name="cooler")
    for ex in (-0.35, 0.51):
        geo.cyl(0.155, 0.05, (ex, 1.12, 0.62), (0, 0, 0), dark_steel(), segs=20, axis='X')
    for sx in (-0.2, 0.36):
        geo.box((0.08, 0.26, 0.5), (sx, 1.12, Z0 + 0.25), (0, 0, 0), steel(), 0.006)
    geo.pipe([(CX, CY, 1.32), (CX, CY, 1.45), (-0.48, CY, 1.45), (-0.48, 1.12, 1.45), (-0.48, 1.12, 0.62),
              (-0.4, 1.12, 0.62)], 0.05, steel(), flange_mat=dark_steel())
    geo.pipe([(0.56, 1.12, 0.62), (0.7, 1.12, 0.62), (0.7, 0.98, 0.62), (TX - 0.27, 0.95, 0.62)], 0.045, steel(),
             flange_mat=dark_steel())
    # ammonia sphere (front centre) feeding the converter
    st = sphere_tank(-0.3, -0.42, 0.3, 0.68, painted('D2CEC4', 0.12))
    geo.pipe([(-0.3, -0.12, 0.68), (-0.3, 0.2, 0.68), (CX, 0.2, 0.68), (CX, CY - 0.43, 0.55)], 0.03, steel(),
             flange_mat=dark_steel())
    valve_wheel((-0.3, 0.05, 0.75), 0.045, 'X')
    # product tank + sight glass with glowing dawnwater (window onto the process)
    tank(0.98, -0.72, 0.3, 0.62, acid, z0=Z0, roof='dome', bands=1, band_mat=enamel())
    SX, SY, SZ0, SZ1 = 0.55, -0.98, Z0 + 0.14, Z0 + 0.92
    geo.box((0.18, 0.18, 0.06), (SX, SY, Z0 + 0.03), (0, 0, 0), conc('concrete_light'), 0.006)
    for z in (SZ0, SZ1):
        geo.cyl(0.075, 0.05, (SX, SY, z), (0, 0, 0), dark_steel(), segs=16)
    liquid = glow('F5B041', 3.0, 'dawnwater')
    geo.cyl(0.048, SZ1 - SZ0 - 0.04, (SX, SY, (SZ0 + SZ1) / 2), (0, 0, 0), liquid, segs=16, name="dwcolumn")
    for k in range(3):
        a = -math.pi / 2 + (k - 1) * 2.0
        geo.box((0.014, 0.014, SZ1 - SZ0), (SX + 0.068 * math.cos(a), SY + 0.068 * math.sin(a), (SZ0 + SZ1) / 2),
                (0, 0, 0), dark_steel(), 0.0)
    bubbles = []
    for k in range(7):
        b = geo.uvsphere(0.014, (SX + rng.uniform(-0.02, 0.02), SY - 0.046, SZ0 + 0.1), M.get('plain', color='FFF1C9',
                                                                                              rough=0.2, emit=2.0),
                         8, 4)
        bubbles.append(b)
    geo.pipe([(0.72, -0.72, Z0 + 0.12), (SX, -0.72, Z0 + 0.12), (SX, SY + 0.0, SZ0)], 0.025, steel(), flanges=False)
    geo.pipe([(0.72, -0.72, Z0 + 0.55), (SX, -0.72, Z0 + 0.55), (SX, SY, SZ1)], 0.025, steel(), flanges=False)
    geo.pipe([(TX, TY - 0.28, 0.32), (TX, -0.3, 0.32), (0.98, -0.3, 0.32), (0.98, -0.42, 0.32)], 0.035, steel(),
             flange_mat=dark_steel())
    # compressor skid + control cabinet with the mark (front left)
    geo.box((0.72, 0.42, 0.06), (-1.0, -0.62, Z0 + 0.03), (0, 0, 0), dark_steel(), 0.006)
    geo.cyl(0.13, 0.34, (-1.12, -0.62, 0.26), (0, 0, 0), enamel(0.2), segs=18, axis='X', name="compressor")
    geo.cyl(0.1, 0.26, (-0.78, -0.62, 0.21), (0, 0, 0), painted('5DAAA1'), segs=16, axis='X', name="motor")
    geo.box((0.08, 0.16, 0.14), (-0.94, -0.62, 0.21), (0, 0, 0), painted('6C727B'), 0.01, name="couplingguard")
    geo.pipe([(-1.12, -0.62, 0.4), (-1.12, -0.62, 0.55), (-1.12, 0.2, 0.55), (CX - 0.2, 0.2, 0.55),
              (CX - 0.2, CY - 0.36, 0.55)], 0.035, galv(), flange_mat=dark_steel())
    geo.box((0.34, 0.18, 0.46), (-1.2, -1.2, Z0 + 0.23), (0, 0, 0), painted('8C9298'), 0.012, name="cabinet")
    geo.box((0.38, 0.22, 0.03), (-1.2, -1.2, Z0 + 0.475), (0, 0, 0), painted('6C727B'), 0.006)
    kit.mark(ctx, -1.22, -1.29, Z0 + 0.3, size=0.22)
    l_ok = lamp(-1.08, -1.2, Z0 + 0.49, 'ok', 'U', 0.03)
    cable_tray((-1.4, -0.95, 0.62), (0.3, -0.95, 0.62))
    for x in (-1.3, 0.2):
        geo.box((0.03, 0.03, 0.6), (x, -0.95, Z0 + 0.3), (0, 0, 0), galv(), 0.002)

    def anim(i, n):
        t = i / n
        H = SZ1 - SZ0 - 0.2
        for k, b in enumerate(bubbles):
            b.hide_render = False
            b.location.z = SZ0 + 0.08 + ((k / len(bubbles) + t) % 1.0) * H
        set_emit([gauze], 1.0 + 0.12 * math.sin(2 * math.pi * t))
        set_emit([liquid, l_ok], 1.0)

    def idle():
        for b in bubbles:
            b.hide_render = True
        set_emit([gauze], 0.06)
        set_emit([liquid], 0.4)
        set_emit([l_ok], 0.05)

    return dict(anim=anim, idle=idle, emit=[(tw[0], tw[1], tw[2] + 0.04, "process"),
                                            (CX, CY, 1.34, "steam")])


# =============================================================================================== machine shop
def _sawtooth_roof(x0, x1, y0, y1, z0, rise, teeth, roof_mat, glass_mat, end_mat):
    depth = (y1 - y0) / teeth
    for k in range(teeth):
        ya, yb = y0 + k * depth, y0 + (k + 1) * depth
        s = geo.mesh([(x0 - 0.03, ya, z0), (x1 + 0.03, ya, z0), (x1 + 0.03, yb, z0 + rise), (x0 - 0.03, yb, z0 + rise)],
                     [(0, 1, 2, 3)], (0, 0, 0), (0, 0, 0), roof_mat, "sawslope")
        geo.solidify(s, 0.025, 0)
        geo.box((x1 - x0, 0.012, rise - 0.03), ((x0 + x1) / 2, yb + 0.005, z0 + rise / 2), (0, 0, 0), glass_mat, 0.0,
                name="northlight")
        for x in (x0, x1):
            e = geo.mesh([(x, ya, z0), (x, yb, z0), (x, yb, z0 + rise)], [(0, 1, 2)], (0, 0, 0), (0, 0, 0), end_mat,
                         "sawend")
            geo.solidify(e, 0.04, 0)
        geo.box((x1 - x0 + 0.06, 0.05, 0.03), ((x0 + x1) / 2, yb, z0 + rise + 0.01), (0, 0, 0), dark_steel(), 0.004,
                name="ridge")


@building("machine_shop", frames=F(12), fps=12, idle=True, h=1.3)
def machine_shop(ctx):
    rng = ctx.rng
    skirt(ctx)
    Z0 = pad(ctx, stains=0.5)
    stain(0.1, -0.65, 0.7, 0.3, color='4A4540')
    # hall with a north-light sawtooth roof
    X0, X1, Y0, Y1, WZ = -1.44, 1.44, 0.12, 1.44, 0.9
    geo.box((X1 - X0, Y1 - Y0, WZ - Z0), ((X0 + X1) / 2, (Y0 + Y1) / 2, (Z0 + WZ) / 2), (0, 0, 0),
            conc(ties=1.0, stains=0.6), 0.012, name="hall")
    geo.box((X1 - X0 + 0.03, Y1 - Y0 + 0.03, 0.09), ((X0 + X1) / 2, (Y0 + Y1) / 2, Z0 + 0.045), (0, 0, 0),
            conc('concrete_shade'), 0.01)
    geo.box((X1 - X0 + 0.04, Y1 - Y0 + 0.04, 0.05), ((X0 + X1) / 2, (Y0 + Y1) / 2, WZ - 0.02), (0, 0, 0),
            conc('concrete_light', stains=0.2), 0.01)
    _sawtooth_roof(X0, X1, Y0, Y1, WZ, 0.36, 3, corrugated('8E949A', 'X'), M.get('glass', tint='4F6E72'),
                   conc('concrete'))
    inner = glow('F2E3C4', 2.0, 'shop_in')
    bay = glow('6E5A44', 1.0, 'shop_bay')
    shutter(0.78, Y0, Z0, 0.7, 0.66, 'S', color='7E858C', open_frac=0.62, inner=bay)
    geo.box((0.6, 0.008, 0.03), (0.78, Y0 - 0.008, Z0 + 0.36), (0, 0, 0), inner, 0.0, name="baylight")
    for wx in (-1.0, -0.42):
        win(wx, Y0, 0.6, 0.36, 0.34, 'S', lit=inner, cols=3, rows=2)
    cable_tray((-1.4, Y0 - 0.06, 0.8), (0.3, Y0 - 0.06, 0.8))
    geo.box((0.05, 0.12, 0.05), (0.2, Y0 - 0.06, 0.86), (0, 0, 0), dark_steel(), 0.004)
    for bx in (-1.2, -0.1):
        bolts(bx, Y0 - 0.002, 0.8, 'S')
    # roof extract fan
    geo.cyl(0.1, 0.12, (-0.9, 1.25, WZ + 0.36 + 0.06), (0, 0, 0), galv(), segs=16)
    geo.cyl(0.13, 0.04, (-0.9, 1.25, WZ + 0.36 + 0.14), (0, 0, 0), galv(), segs=16, r2=0.08)
    # ------------------------------------------------------------------ lathe in the yard (rotating chuck)
    LX, LY, BZ = 0.05, -0.58, Z0 + 0.36
    for (cx_, w_) in ((-0.42, 0.26), (0.48, 0.22)):
        geo.box((w_, 0.28, 0.32), (LX + cx_, LY, Z0 + 0.16), (0, 0, 0), enamel(0.25), 0.012, name="cabinet")
    geo.box((1.08, 0.36, 0.03), (LX, LY + 0.02, Z0 + 0.33), (0, 0, 0), dark_steel(), 0.004, name="chiptray")
    geo.box((1.0, 0.2, 0.07), (LX + 0.05, LY + 0.04, BZ + 0.02), (0, 0, 0), dark_steel(), 0.006, name="bed")
    for s in (-1, 1):
        geo.box((0.96, 0.025, 0.02), (LX + 0.06, LY + 0.04 + s * 0.07, BZ + 0.065), (0, 0, 0),
                M.get('metal', kind='steel', rust=0.0, rough=0.2), 0.0)
    geo.box((0.28, 0.28, 0.26), (LX - 0.38, LY + 0.04, BZ + 0.17), (0, 0, 0), enamel(0.2), 0.02, name="headstock")
    geo.box((0.12, 0.012, 0.08), (LX - 0.38, LY - 0.105, BZ + 0.2), (0, 0, 0), insulator(), 0.002)
    chuck = geo.group("chuck", (LX - 0.22, LY + 0.04, BZ + 0.18), (0, 0, 0))
    with geo.under(chuck):
        geo.cyl(0.1, 0.07, (0.0, 0, 0), (0, 0, 0), steel(0.0), segs=24, axis='X', bev=0.008)
        for k in range(3):
            a = k * 2 * math.pi / 3
            geo.box((0.05, 0.035, 0.03), (0.04, 0.07 * math.cos(a), 0.07 * math.sin(a)), (a, 0, 0), dark_steel(),
                    0.004, name="jaw")
        geo.cyl(0.035, 0.52, (0.29, 0, 0), (0, 0, 0), M.get('metal', kind='steel', rust=0.0, rough=0.18), segs=16,
                axis='X', name="work")
        geo.box((0.4, 0.012, 0.012), (0.3, 0, 0.036), (0, 0, 0), dark_steel(), 0.0)
    geo.box((0.16, 0.2, 0.18), (LX + 0.48, LY + 0.04, BZ + 0.13), (0, 0, 0), enamel(0.2), 0.015, name="tailstock")
    geo.cyl(0.025, 0.12, (LX + 0.36, LY + 0.04, BZ + 0.18), (0, 0, 0), steel(0.0), segs=10, axis='X')
    valve_wheel((LX + 0.57, LY + 0.04, BZ + 0.18), 0.04, 'X', dark_steel())
    car = geo.group("carriage", (LX + 0.12, LY, BZ + 0.08), (0, 0, 0))
    with geo.under(car):
        geo.box((0.18, 0.26, 0.05), (0, 0.04, 0.0), (0, 0, 0), enamel(0.2), 0.008)
        geo.box((0.16, 0.06, 0.16), (0, -0.12, -0.06), (0, 0, 0), enamel(0.2), 0.008, name="apron")
        geo.box((0.1, 0.12, 0.04), (0, 0.0, 0.045), (0, 0, 0), dark_steel(), 0.006)
        geo.box((0.06, 0.06, 0.05), (0, -0.01, 0.09), (0, 0, 0), dark_steel(), 0.006, name="toolpost")
        geo.box((0.02, 0.08, 0.015), (0, 0.035, 0.1), (0, 0, 0), steel(0.0), 0.0, name="tool")
        valve_wheel((0, -0.16, -0.05), 0.04, 'Y', dark_steel())
    geo.box((1.02, 0.015, 0.22), (LX + 0.06, LY + 0.2, BZ + 0.14), (0, 0, 0), galv(), 0.004, name="splash")
    lathe_lamp = lamp(LX - 0.38, LY - 0.1, BZ + 0.08, 'ok', 'S', 0.024)
    # pillar drill + bench grinder + jib crane
    DX, DY = -1.02, -0.55
    geo.box((0.3, 0.3, 0.04), (DX, DY, Z0 + 0.02), (0, 0, 0), dark_steel(), 0.006)
    geo.cyl(0.035, 0.86, (DX, DY + 0.08, Z0 + 0.45), (0, 0, 0), steel(0.0), segs=12)
    geo.box((0.18, 0.16, 0.04), (DX, DY - 0.02, Z0 + 0.4), (0, 0, 0), dark_steel(), 0.006)
    geo.box((0.16, 0.3, 0.16), (DX, DY - 0.02, Z0 + 0.8), (0, 0, 0), enamel(0.2), 0.015, name="drillhead")
    geo.cyl(0.07, 0.14, (DX, DY + 0.16, Z0 + 0.92), (0, 0, 0), painted('5DAAA1'), segs=14)
    geo.cyl(0.012, 0.14, (DX, DY - 0.1, Z0 + 0.66), (0, 0, 0), steel(0.0), segs=8)
    for k in range(3):
        a = k * 2 * math.pi / 3
        kit.beam((DX + 0.08, DY - 0.02, Z0 + 0.8), (DX + 0.08 + 0.1 * math.cos(a), DY - 0.02 + 0.1 * math.sin(a),
                                                   Z0 + 0.8), 0.012, 0.012, dark_steel(), 0.0)
    JX, JY = 1.25, -0.3
    ibeam((JX, JY, Z0), (JX, JY, 1.15), 0.09, enamel(0.25))
    geo.box((0.18, 0.18, 0.04), (JX, JY, Z0 + 0.02), (0, 0, 0), conc('concrete_light'), 0.004)
    ibeam((JX - 0.8, JY, 1.08), (JX + 0.06, JY, 1.08), 0.08, enamel(0.25))
    kit.beam((JX, JY, 0.75), (JX - 0.5, JY, 1.03), 0.025, 0.025, enamel(0.25), 0.002)
    geo.box((0.06, 0.08, 0.06), (JX - 0.55, JY, 1.0), (0, 0, 0), dark_steel(), 0.006)
    geo.tube([(JX - 0.55, JY, 0.98), (JX - 0.55, JY, 0.66)], 0.006, dark_steel(), "chain", res=1, bevel_res=2)
    geo.box((0.06, 0.06, 0.09), (JX - 0.55, JY, 0.62), (0, 0, 0), hazard(), 0.008, name="hookblock")
    # bar stock rack (front left), gear crate (front right), toolbox with the mark
    for x in (-1.32, -0.72):
        kit.beam((x, -1.02, Z0), (x, -1.02, 0.42), 0.04, 0.04, dark_steel(), 0.003)
        for z in (0.2, 0.36):
            kit.beam((x, -1.02, z), (x, -0.86, z + 0.02), 0.03, 0.03, dark_steel(), 0.003)
    for k in range(6):
        z = 0.22 + 0.035 * (k % 2) + (0.16 if k >= 3 else 0.0)
        geo.cyl(0.018, 0.86, (-1.02, -0.98 + 0.04 * (k % 3), z), (0, 0, 0),
                steel(0.1) if k % 2 else galv(), segs=8, axis='X', name="bar")
    geo.box((0.5, 0.4, 0.05), (1.06, -1.12, Z0 + 0.025), (0, 0, 0), M.get('wood', tone='grey'), 0.006, name="pallet")
    kit.crate(1.06, -1.12, 0.34, Z0 + 0.05, 0.03, seed=91, tone='fresh', h=0.16)
    gm = M.get('metal', kind='steel', rust=0.05, rough=0.35)
    for (gx, gy, gr, gt) in ((0.98, -1.16, 0.1, 14), (1.16, -1.06, 0.075, 11), (1.14, -1.2, 0.06, 9)):
        kit.gear((gx, gy, Z0 + 0.23), gr, gt, 0.03, gm, (0, 0, rng.uniform(0, 1)))
    geo.box((0.34, 0.2, 0.44), (-1.2, -1.24, Z0 + 0.22), (0, 0, 0), painted('8C9298'), 0.012, name="toolbox")
    for k in range(4):
        geo.box((0.3, 0.012, 0.006), (-1.2, -1.345, Z0 + 0.1 + k * 0.1), (0, 0, 0), dark_steel(), 0.0)
    kit.mark(ctx, -1.2, -1.34, Z0 + 0.36, size=0.2)
    lt = kit.point_light((0.78, Y0 - 0.2, 0.35), 1.5, (1.0, 0.8, 0.55), 0.2)
    base_car = car.location.x

    def anim(i, n):
        t = i / n
        chuck.rotation_euler.x = -t * 2 * math.pi / 3
        car.location.x = base_car + 0.07 * math.sin(2 * math.pi * t)
        set_emit([inner, bay, lathe_lamp], 1.0)
        lights_power([lt], 1.0)

    def idle():
        set_emit([inner, bay], 0.35)
        set_emit([lathe_lamp], 0.05)
        lights_power([lt], 0.2)

    return dict(anim=anim, idle=idle, emit=[(LX + 0.12, LY - 0.03, BZ + 0.18, "sparks")])



# =============================================================================================== cast shade decals
def _convex_hull(pts):
    """Convex hull (CCW) of 2D points, monotone chain."""
    pts = sorted(set(pts))
    if len(pts) < 3:
        return pts

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0:
            up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]


def _clip_rect(poly, x0, y0, x1, y1):
    """Sutherland-Hodgman clip of a polygon to an axis-aligned rectangle (orientation kept)."""
    def ix(xc):
        return lambda a, b: (xc, a[1] + (b[1] - a[1]) * (xc - a[0]) / (b[0] - a[0]))

    def iy(yc):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (yc - a[1]) / (b[1] - a[1]), yc)
    for inside, inter in ((lambda p: p[0] >= x0, ix(x0)), (lambda p: p[0] <= x1, ix(x1)),
                          (lambda p: p[1] >= y0, iy(y0)), (lambda p: p[1] <= y1, iy(y1))):
        if len(poly) < 3:
            return []
        out = []
        for i in range(len(poly)):
            a, b = poly[i - 1], poly[i]
            if inside(b):
                if not inside(a):
                    out.append(inter(a, b))
                out.append(b)
            elif inside(a):
                out.append(inter(a, b))
        poly = out
    return poly


def _shade_mat(alpha):
    import bpy
    m = bpy.data.materials.new("castshade")
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs['Base Color'].default_value = (0.004, 0.003, 0.008, 1.0)
    p.inputs['Roughness'].default_value = 1.0
    p.inputs['Alpha'].default_value = alpha
    for nm in ('Specular IOR Level', 'Specular'):
        if nm in p.inputs:
            p.inputs[nm].default_value = 0.0
            break
    return m


def cast_shade(prof, cx, cy, zp, rects, amount=0.5, name="castshade"):
    """Shade decal on the plane z = zp in the footprint of the sun shadow of a vertical body of revolution at
    (cx, cy) with silhouette prof = [(z, r), ...]. Three nested hulls (soft rim); clipped to rects (x0, y0, x1, y1).
    Not a caster itself, invisible in the shadow pass (which shows the ground shadow beyond the pad)."""
    from . import rig
    vx, vy = rig.shadow_vec()
    a = 1.0 - (1.0 - amount) ** (1.0 / 3.0)
    for grow in (1.15, 1.0, 0.86):
        pts = []
        for (z, r) in prof:
            t = max(0.0, z - zp)
            rr = r * grow + 0.012 * t    # penumbra widens with distance (3 deg sun)
            for k in range(20):
                q = 2 * math.pi * k / 20
                pts.append((round(cx + vx * t + rr * math.cos(q), 5), round(cy + vy * t + rr * math.sin(q), 5)))
        hull = _convex_hull(pts)
        for (x0, y0, x1, y1) in rects:
            poly = _clip_rect(hull, x0, y0, x1, y1)
            if len(poly) >= 3:
                ob = geo.mesh([(p[0], p[1], zp + 0.004) for p in poly], [tuple(range(len(poly)))], (0, 0, 0),
                              (0, 0, 0), _shade_mat(a), name)
                ob.visible_shadow = False

# =============================================================================================== aluminium smelter
@building("aluminium_smelter", frames=1, idle=True)
def aluminium_smelter(ctx):
    """Open potroom so the reduction pots read: steel-shelled cells with glowing bath at the crust edges,
    anode beams and rods, point feeders, busbar risers off a heavy main busbar, a pot-tending crane on rails."""
    skirt(ctx)
    Z0 = pad(ctx, stains=0.7)
    stain(0.2, -1.2, 1.2, 0.3, color='5A5650')
    bm = M.get('metal', kind='alu', rust=0.0, rough=0.3)
    molten = glow('FF8A3A', 5.0, 'bath')
    PY0, PY1 = -0.5, 0.62
    pyc = (PY0 + PY1) / 2
    PX = [-1.45 + k * 0.725 for k in range(5)]
    geo.box((3.95, PY1 - PY0 + 0.5, 0.12), (0.0, pyc, Z0 + 0.06), (0, 0, 0), conc(ties=1.0), 0.01, name="cellfloor")
    crust = M.get('plain', color='3C3A37', rough=0.9)
    for px in PX:
        geo.box((0.56, PY1 - PY0, 0.26), (px, pyc, Z0 + 0.25), (0, 0, 0), dark_steel(), 0.01, name="potshell")
        for dx in (-0.2, 0.0, 0.2):
            geo.box((0.04, 0.03, 0.26), (px + dx, PY0 - 0.012, Z0 + 0.25), (0, 0, 0), steel(0.3), 0.0, name="cradle")
        geo.box((0.48, PY1 - PY0 - 0.08, 0.02), (px, pyc, Z0 + 0.385), (0, 0, 0), crust, 0.0, name="crust")
        for sx in (-1, 1):
            geo.box((0.025, PY1 - PY0 - 0.14, 0.012), (px + sx * 0.235, pyc, Z0 + 0.392), (0, 0, 0), molten, 0.0,
                    name="bathgap")
        geo.box((0.09, 0.05, 0.012), (px, PY0 + 0.08, Z0 + 0.392), (0, 0, 0), molten, 0.0, name="taphole")
        for y in (PY0 + 0.05, PY1 - 0.05):
            geo.box((0.05, 0.05, 0.32), (px, y, Z0 + 0.55), (0, 0, 0), steel(0.2), 0.004, name="beampost")
        geo.box((0.1, PY1 - PY0 - 0.02, 0.07), (px, pyc, Z0 + 0.73), (0, 0, 0), bm, 0.006, name="anodebeam")
        for k in range(5):
            for sx in (-1, 1):
                geo.cyl(0.017, 0.3, (px + sx * 0.1, PY0 + 0.15 + k * 0.205, Z0 + 0.56), (0, 0, 0), bm, segs=8,
                        name="anoderod")
        for y in (pyc - 0.25, pyc + 0.25):
            kit.lathe([(0.012, 0.0), (0.06, 0.09), (0.0, 0.09)], 8, galv(), (px, y, Z0 + 0.765), name="feeder",
                      smooth=False)
        kit.beam((px - 0.22, PY0 - 0.4, Z0 + 0.36), (px - 0.06, PY0 + 0.02, Z0 + 0.73), 0.06, 0.1, bm, 0.004,
                 name="riser")
    # main busbar along the south side on insulator posts, fed from the rectifier (front left)
    for s in (-1, 1):
        kit.beam((-1.95, PY0 - 0.42 + s * 0.06, Z0 + 0.36), (1.9, PY0 - 0.42 + s * 0.06, Z0 + 0.36), 0.08, 0.12, bm,
                 0.004, name="busbar")
    for x in (-1.8, -1.1, -0.35, 0.4, 1.15, 1.85):
        geo.cyl(0.035, 0.24, (x, PY0 - 0.42, Z0 + 0.12), (0, 0, 0), conc('concrete_light'), segs=8)
        for j in range(3):
            geo.cyl(0.05, 0.02, (x, PY0 - 0.42, Z0 + 0.25 + j * 0.032), (0, 0, 0), insulator(), segs=10)
    # potroom frame: columns, crane rails, pot-tending machine over pot 3, fume duct along the north side
    for x in (-1.92, -0.72, 0.48, 1.68):
        for y in (PY0 - 0.68, PY1 + 0.26):
            ibeam((x, y, Z0), (x, y, Z0 + 1.2), 0.07, enamel(0.25))
    for y in (PY0 - 0.68, PY1 + 0.26):
        kit.beam((-1.97, y, Z0 + 1.24), (1.97, y, Z0 + 1.24), 0.08, 0.08, dark_steel(), 0.006, name="craneRail")
    CX = PX[3] - 0.05
    for dx in (-0.16, 0.16):
        kit.beam((CX + dx, PY0 - 0.72, Z0 + 1.32), (CX + dx, PY1 + 0.3, Z0 + 1.32), 0.08, 0.1, enamel(0.2), 0.006,
                 name="ptmBridge")
    for y in (PY0 - 0.68, PY1 + 0.26):
        geo.box((0.5, 0.16, 0.1), (CX, y, Z0 + 1.3), (0, 0, 0), enamel(0.25), 0.01, name="endtruck")
    geo.box((0.42, 0.34, 0.22), (CX, pyc - 0.15, Z0 + 1.2), (0, 0, 0), enamel(0.2, light=True), 0.02, name="ptmCab")
    geo.box((0.2, 0.02, 0.08), (CX + 0.06, pyc - 0.33, Z0 + 1.2), (0, 0, 0), M.get('glass', tint='2E4446'), 0.0)
    geo.box((0.07, 0.07, 0.42), (CX - 0.1, pyc - 0.1, Z0 + 0.92), (0, 0, 0), hazard(), 0.006, name="crustbreaker")
    geo.box((0.1, 0.1, 0.42), (CX + 0.12, pyc + 0.05, Z0 + 0.92), (0, 0, 0), galv(), 0.006, name="tapper")
    geo.pipe([(-1.8, PY1 + 0.4, Z0 + 0.95), (1.7, PY1 + 0.4, Z0 + 0.95)], 0.1, galv(), flange_mat=dark_steel())
    for px in PX:
        geo.pipe([(px, PY1 - 0.04, Z0 + 0.45), (px, PY1 + 0.15, Z0 + 0.7), (px, PY1 + 0.32, Z0 + 0.92)], 0.04,
                 galv(), flanges=False)
    # rectifier with the mark (front left) + transformer
    geo.box((0.6, 0.46, 0.46), (-1.5, -1.6, Z0 + 0.23), (0, 0, 0), conc(ties=1.0), 0.012, name="rectifier")
    geo.box((0.64, 0.5, 0.04), (-1.5, -1.6, Z0 + 0.48), (0, 0, 0), conc('concrete_light'), 0.006)
    for k in range(3):
        geo.box((0.12, 0.02, 0.16), (-1.66 + k * 0.17, -1.84, Z0 + 0.25), (0, 0, 0), galv(), 0.002, name="louvre")
    kit.mark(ctx, -1.62, -1.835, Z0 + 0.4, size=0.24)
    l_ok = lamp(-1.28, -1.83, Z0 + 0.4, 'ok', 'S', 0.028)
    kit.beam((-1.5, -1.36, Z0 + 0.45), (-1.5, PY0 - 0.48, Z0 + 0.36), 0.08, 0.12, bm, 0.004, name="feeder")
    transformer(-0.75, -1.62, 1.0)
    # fume scrubber + stack (back left), alumina silo with a feed line to the pots (back right)
    geo.box((0.6, 0.4, 0.55), (-1.45, 1.6, Z0 + 0.48), (0, 0, 0), painted('8F9499', 0.2), 0.012, name="scrubber")
    for (lx, ly) in ((-0.25, -0.15), (0.25, -0.15), (-0.25, 0.15), (0.25, 0.15)):
        ibeam((-1.45 + lx, 1.6 + ly, Z0), (-1.45 + lx, 1.6 + ly, Z0 + 0.22), 0.05, enamel(0.25))
    geo.pipe([(-1.8, PY1 + 0.4, Z0 + 0.95), (-1.8, 1.6, Z0 + 0.95), (-1.75, 1.6, Z0 + 0.75)], 0.1, galv(),
             flange_mat=dark_steel())
    stk = kit.round_stack(-0.75, 1.72, Z0, 2.6, 0.14, painted('A9AFB8', 0.15), rings=4)
    geo.cyl(0.145, 0.12, (-0.75, 1.72, Z0 + 2.5), (0, 0, 0), enamel(0.2), segs=16)
    geo.pipe([(-1.15, 1.65, Z0 + 0.6), (-0.89, 1.7, Z0 + 0.6)], 0.08, galv(), flange_mat=dark_steel())
    tank(1.45, 1.55, 0.32, 1.45, galv(), z0=Z0 + 0.3, roof='cone', bands=3, band_mat=enamel())
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        ibeam((1.45 + 0.26 * math.cos(a), 1.55 + 0.26 * math.sin(a), Z0),
              (1.45 + 0.26 * math.cos(a), 1.55 + 0.26 * math.sin(a), Z0 + 0.32), 0.06, enamel(0.25))
    geo.pipe([(1.45, 1.55, Z0 + 1.8), (1.45, PY1 + 0.55, Z0 + 1.3), (-1.4, PY1 + 0.55, Z0 + 1.3)], 0.035, galv(),
             flange_mat=dark_steel())
    # cast yard (front right): crucible of molten metal on a cart, ingot stacks
    ingot = M.get('metal', kind='alu', rust=0.0, rough=0.28)
    for (sx, sy) in ((1.05, -1.5), (1.6, -1.5)):
        for lay in range(4):
            for k in range(3):
                if lay % 2 == 0:
                    geo.box((0.4, 0.11, 0.06), (sx, sy - 0.13 + k * 0.13, Z0 + 0.04 + lay * 0.065), (0, 0, 0), ingot,
                            0.012, taper=(0.9, 0.8), name="ingot")
                else:
                    geo.box((0.11, 0.4, 0.06), (sx - 0.13 + k * 0.13, sy, Z0 + 0.04 + lay * 0.065), (0, 0, 0), ingot,
                            0.012, taper=(0.9, 0.8), name="ingot")
    CXc, CYc = 0.25, -1.5
    geo.box((0.54, 0.4, 0.1), (CXc, CYc, Z0 + 0.12), (0, 0, 0), painted('6C727B', 0.3), 0.01, name="cart")
    for s in (-1, 1):
        for t in (-1, 1):
            geo.cyl(0.06, 0.04, (CXc + s * 0.2, CYc + t * 0.21, Z0 + 0.06), (0, 0, 0), rubber(), segs=14, axis='Y')
    kit.lathe([(0.0, 0.0), (0.18, 0.0), (0.21, 0.34), (0.225, 0.36), (0.19, 0.36), (0.0, 0.33)], 24,
              painted('42464D', 0.35), (CXc, CYc, Z0 + 0.17), name="crucible")
    melt = glow('FFB347', 6.0, 'molten')
    geo.cyl(0.19, 0.02, (CXc, CYc, Z0 + 0.5), (0, 0, 0), melt, segs=24, name="melt")

    def anim(i, n):
        set_emit([molten, melt, l_ok], 1.0)

    def idle():
        set_emit([molten, melt], 0.1)
        set_emit([l_ok], 0.05)

    return dict(anim=anim, idle=idle, emit=[(stk[0], stk[1], stk[2], "process"),
                                            (-0.3, PY1 + 0.4, Z0 + 1.1, "vent_vapour"),
                                            (1.0, PY1 + 0.4, Z0 + 1.1, "vent_vapour")])


# =============================================================================================== chip fab
@building("chip_fab", frames=F(16), fps=12, idle=True)
def chip_fab(ctx):
    """Reads as a chip fab: the cleanroom roof is a chip in plan (dark package, a raised die of filter units,
    verdigris traces, exhaust stacks as the pins); a glazed lithography gallery in yellow light along the south
    face with a wafer-handling robot at work (the moving part); bulk gas yard east."""
    skirt(ctx)
    Z0 = pad(ctx, tone='concrete_light', stains=0.3)
    clad = painted('D8D5CC', 0.1)
    X0, X1, Y0, Y1, TZ = -1.78, 1.08, -0.3, 1.88, 0.86
    xc, yc, W, D = (X0 + X1) / 2, (Y0 + Y1) / 2, X1 - X0, Y1 - Y0
    geo.box((W, D, TZ - Z0), (xc, yc, (Z0 + TZ) / 2), (0, 0, 0), clad, 0.01, name="fab")
    for k in range(1, 12):
        geo.box((0.008, 0.006, TZ - Z0 - 0.1), (X0 + k * W / 12, Y0 - 0.003, (Z0 + TZ) / 2 + 0.02), (0, 0, 0),
                painted('A9A59C', 0.0), 0.0, name="seam")
    geo.box((W + 0.03, D + 0.03, 0.08), (xc, yc, Z0 + 0.04), (0, 0, 0), conc('concrete_shade'), 0.008)
    geo.box((W + 0.04, D + 0.04, 0.05), (xc, yc, TZ + 0.02), (0, 0, 0), painted('A9AFB8', 0.1), 0.008)
    # chip-plan roof: dark package, raised die of filter units, traces, exhaust-stack pins round the edge
    geo.box((W - 0.08, D - 0.08, 0.02), (xc, yc, TZ + 0.045), (0, 0, 0), painted('383D44', 0.05), 0.004,
            name="package")
    DW, DD = 1.3, 1.0
    geo.box((DW, DD, 0.1), (xc, yc, TZ + 0.1), (0, 0, 0), painted('B7BCC2', 0.05), 0.008, name="die")
    for i in range(5):
        for j in range(4):
            geo.box((0.2, 0.18, 0.02), (xc - DW / 2 + 0.15 + i * 0.25, yc - DD / 2 + 0.14 + j * 0.24, TZ + 0.16),
                    (0, 0, 0), painted('8F959C', 0.05), 0.003, name="ffu")
    trace = enamel(0.05, light=True)
    pins = []
    nx, ny = 9, 7
    for k in range(nx):
        x = X0 + 0.22 + k * (W - 0.44) / (nx - 1)
        pins += [(x, Y0 + 0.13), (x, Y1 - 0.13)]
    for k in range(1, ny - 1):
        y = Y0 + 0.13 + k * (D - 0.26) / (ny - 1)
        pins += [(X0 + 0.13, y), (X1 - 0.13, y)]
    for (px, py) in pins:
        geo.cyl(0.045, 0.18, (px, py, TZ + 0.14), (0, 0, 0), galv(), segs=12, name="pin")
        geo.cyl(0.05, 0.025, (px, py, TZ + 0.24), (0, 0, 0), dark_steel(), segs=12)
        # trace from the pin toward the die edge
        tx = min(max(px, xc - DW / 2 + 0.05), xc + DW / 2 - 0.05)
        ty = min(max(py, yc - DD / 2 + 0.05), yc + DD / 2 - 0.05)
        if abs(px - tx) > abs(py - ty):
            kit.beam((px, py, TZ + 0.058), (xc - DW / 2 if px < xc else xc + DW / 2, py, TZ + 0.058), 0.025, 0.006,
                     trace, 0.0, name="trace")
        else:
            kit.beam((px, py, TZ + 0.058), (px, yc - DD / 2 if py < yc else yc + DD / 2, TZ + 0.058), 0.025, 0.006,
                     trace, 0.0, name="trace")
    # glazed lithography gallery (south): yellow light, steppers, wafer robot (the moving part)
    GX0, GX1, GD, GH = -1.15, 0.5, 0.42, 0.42
    gy = Y0 - GD / 2
    litho = glow('F3E27A', 1.6, 'litho')
    geo.box((GX1 - GX0, GD, 0.02), ((GX0 + GX1) / 2, gy, Z0 + 0.01), (0, 0, 0), painted('E2DED4', 0.0), 0.0)
    geo.box((GX1 - GX0, 0.02, GH), ((GX0 + GX1) / 2, Y0 - 0.012, Z0 + GH / 2), (0, 0, 0), litho, 0.0, name="backlight")
    for x in (GX0, GX1):
        geo.box((0.04, GD, GH), (x, gy, Z0 + GH / 2), (0, 0, 0), clad, 0.004)
    pane = M.get('glass', tint='E8E4C8', trans=0.85)
    geo.box((GX1 - GX0, GD, 0.015), ((GX0 + GX1) / 2, gy, Z0 + GH), (0, 0, 0), pane, 0.0, name="glassroof")
    geo.box((GX1 - GX0, 0.015, GH), ((GX0 + GX1) / 2, Y0 - GD, Z0 + GH / 2), (0, 0, 0), pane, 0.0, name="glassfront")
    for k in range(6):
        x = GX0 + k * (GX1 - GX0) / 5
        geo.box((0.02, 0.025, GH), (x, Y0 - GD - 0.005, Z0 + GH / 2), (0, 0, 0), dark_steel(), 0.0)
        geo.box((0.02, GD, 0.02), (x, gy, Z0 + GH + 0.005), (0, 0, 0), dark_steel(), 0.0)
    geo.box((GX1 - GX0 + 0.04, 0.03, 0.03), ((GX0 + GX1) / 2, Y0 - GD - 0.005, Z0 + GH), (0, 0, 0), dark_steel(), 0.0)
    tool = painted('E9E4DA', 0.05)
    for (tx, tw) in ((GX0 + 0.3, 0.42), (GX1 - 0.3, 0.38)):
        geo.box((tw, 0.24, 0.24), (tx, Y0 - 0.15, Z0 + 0.13), (0, 0, 0), tool, 0.01, name="stepper")
        geo.cyl(0.045, 0.1, (tx, Y0 - 0.15, Z0 + 0.3), (0, 0, 0), steel(0.0), segs=12)
        geo.box((tw * 0.6, 0.012, 0.04), (tx, Y0 - 0.275, Z0 + 0.18), (0, 0, 0), glow('8FB8FF', 1.2, 'toolscreen'),
                0.0)
    RX, RY = (GX0 + GX1) / 2, Y0 - 0.22
    geo.cyl(0.05, 0.08, (RX, RY, Z0 + 0.04), (0, 0, 0), steel(0.0), segs=14, name="robotbase")
    robot = geo.group("robot", (RX, RY, Z0 + 0.09))
    with geo.under(robot):
        geo.box((0.16, 0.04, 0.03), (0.07, 0, 0.02), (0, 0, 0), tool, 0.004, name="link1")
        geo.cyl(0.025, 0.04, (0.15, 0, 0.03), (0, 0, 0), steel(0.0), segs=10)
        geo.box((0.13, 0.035, 0.025), (0.21, 0.0, 0.055), (0, 0, 0), tool, 0.004, name="link2")
        geo.cyl(0.06, 0.006, (0.3, 0.0, 0.07), (0, 0, 0), M.get('metal', kind='steel', rust=0.0, rough=0.12),
                segs=24, name="wafer")
    for k in range(3):
        geo.box((0.07, 0.07, 0.08), (RX - 0.25 + k * 0.1, Y0 - 0.36, Z0 + 0.04), (0, 0, 0), enamel(0.05), 0.006,
                name="cassette")
    # lobby with the mark (front left)
    LX0, LX1, LY0, LY1 = -1.92, -1.25, -1.3, -0.3
    cool = glow(LAMP['cool'], 2.2, 'lobbylight')
    geo.box((LX1 - LX0, LY1 - LY0, 0.5), ((LX0 + LX1) / 2, (LY0 + LY1) / 2, Z0 + 0.25), (0, 0, 0), cool, 0.004,
            name="lobby")
    geo.box((LX1 - LX0 + 0.06, LY1 - LY0 + 0.06, 0.05), ((LX0 + LX1) / 2, (LY0 + LY1) / 2, Z0 + 0.525), (0, 0, 0),
            painted('A9AFB8', 0.1), 0.006)
    for k in range(4):
        geo.box((0.02, 0.02, 0.5), (LX0 + 0.01 + k * (LX1 - LX0 - 0.02) / 3, LY0 - 0.01, Z0 + 0.25), (0, 0, 0),
                dark_steel(), 0.0)
    kit.mark(ctx, LX0 + 0.25, LY0 - 0.012, Z0 + 0.12, size=0.22)
    # bulk gas yard (east strip): nitrogen tank, frosted vaporisers, bottle bundle, scrubber
    tank(1.58, 1.35, 0.25, 1.35, painted('E9E4DA', 0.08), z0=Z0 + 0.12, roof='dome', bands=2, band_mat=enamel())
    for k in range(3):
        a = math.pi / 6 + k * 2 * math.pi / 3
        ibeam((1.58 + 0.2 * math.cos(a), 1.35 + 0.2 * math.sin(a), Z0),
              (1.58 + 0.2 * math.cos(a), 1.35 + 0.2 * math.sin(a), Z0 + 0.14), 0.05, enamel(0.25))
    for (vx, vy) in ((1.42, 0.62), (1.72, 0.62)):
        geo.box((0.18, 0.18, 0.04), (vx, vy, Z0 + 0.02), (0, 0, 0), conc('concrete_light'), 0.004)
        for k in range(4):
            geo.box((0.16, 0.012, 0.9), (vx, vy, Z0 + 0.49), (0, 0, k * math.pi / 4), frost(), 0.0, name="fin")
        geo.cyl(0.035, 0.94, (vx, vy, Z0 + 0.5), (0, 0, 0), frost(), segs=10)
    geo.pipe([(1.58, 1.1, Z0 + 0.3), (1.58, 0.62, Z0 + 0.3), (1.42, 0.62, Z0 + 0.3)], 0.025, frost(), flanges=False)
    geo.pipe([(1.42, 0.62, Z0 + 0.95), (1.25, 0.62, Z0 + 0.95), (X1 + 0.01, 0.62, Z0 + 0.6)], 0.025, steel(),
             flange_mat=dark_steel())
    for k in range(6):
        gas_bottle(1.38 + (k % 3) * 0.08, -0.05 + (k // 3) * 0.08, 0.032, 0.3, ('6C727B', '357F78')[k % 2], Z0)
    geo.box((0.5, 0.32, 0.36), (1.55, -0.55, Z0 + 0.18), (0, 0, 0), painted('8F9499', 0.15), 0.01, name="scrubber")
    # loading dock (front right) with a shutter and wafer cases
    shutter(0.82, Y0, Z0, 0.36, 0.46, 'S', color='8C9298')
    for k in range(3):
        geo.box((0.16, 0.16, 0.12), (0.75 + (k % 2) * 0.2, -1.05 - (k // 2) * 0.22, Z0 + 0.06), (0, 0, 0),
                painted('357F78', 0.15), 0.01, name="wafercase")
    l_ok = lamp(1.0, Y0 - 0.005, 0.62, 'ok', 'S', 0.026)

    def anim(i, n):
        t = i / n
        turn_z = 1.1 * math.sin(2 * math.pi * t)
        robot.rotation_euler.z = turn_z
        set_emit([litho], 1.0)

    def idle():
        robot.rotation_euler.z = 0.0
        set_emit([litho], 0.35)

    return dict(anim=anim, idle=idle, emit=[(pins[0][0], pins[0][1], TZ + 0.28, "process"),
                                            (pins[-1][0], pins[-1][1], TZ + 0.28, "process"),
                                            (1.57, 0.62, Z0 + 0.95, "vent_vapour")])


# =============================================================================================== air separator
@building("air_separator", frames=1, idle=True)
def air_separator(ctx):
    rng = ctx.rng
    skirt(ctx)
    Z0 = pad(ctx, stains=0.5)
    stain(0.6, -0.8, 0.5, 0.35, color='8E9294')
    cold = painted('D9D5CC', 0.1)
    # cold box (tall rectangular casing) + rectification column beside it
    BX, BY = -0.5, 0.78
    geo.box((0.72, 0.72, 2.12), (BX, BY, Z0 + 1.06), (0, 0, 0), cold, 0.012, name="coldbox")
    for z in (0.55, 1.1, 1.65):
        geo.box((0.74, 0.74, 0.04), (BX, BY, Z0 + z), (0, 0, 0), enamel(0.2), 0.004)
    for x in (BX - 0.36, BX + 0.36):
        ibeam((x, BY - 0.37, Z0), (x, BY - 0.37, Z0 + 2.12), 0.06, enamel(0.25))
    bolts(BX - 0.36, BY - 0.41, Z0 + 1.1, 'S')
    bolts(BX + 0.36, BY - 0.41, Z0 + 1.1, 'S')
    geo.box((0.74, 0.74, 0.05), (BX, BY, Z0 + 2.14), (0, 0, 0), painted('A9AFB8'), 0.006)
    railing([(BX - 0.35, BY - 0.35, Z0 + 2.165), (BX + 0.35, BY - 0.35, Z0 + 2.165), (BX + 0.35, BY + 0.35,
                                                                                      Z0 + 2.165)], 0.1,
            enamel(0.2))
    col = column(0.18, 1.05, 0.17, Z0, 2.9, cold, rings=6)
    ring_platform(0.18, 1.05, 0.17, 0.32, 2.2, -math.pi * 0.9, 0.3, steel(), rail_mat=enamel(0.2))
    caged_ladder(0.18 + 0.22, 0.98, Z0 + 0.4, 2.2, 'E', 0.08)
    for z in (0.7, 1.4, 2.0):
        geo.pipe([(BX + 0.36, BY, z), (0.18 - 0.17, BY + 0.05, z)], 0.035, frost(), flanges=False)
    # main air compressor (front left) + intake filter house on a stand
    geo.box((0.9, 0.5, 0.08), (-0.9, -0.6, Z0 + 0.04), (0, 0, 0), conc('concrete_light'), 0.006)
    geo.box((0.48, 0.42, 0.36), (-1.08, -0.6, Z0 + 0.26), (0, 0, 0), enamel(0.2), 0.03, name="mac")
    geo.cyl(0.2, 0.42, (-1.08, -0.6, Z0 + 0.44), (0, 0, 0), enamel(0.2), segs=20, axis='X')
    geo.cyl(0.14, 0.36, (-0.62, -0.6, Z0 + 0.24), (0, 0, 0), painted('5DAAA1'), segs=18, axis='X', name="motor")
    for k in range(5):
        geo.cyl(0.15, 0.012, (-0.76 + k * 0.07, -0.6, Z0 + 0.24), (0, 0, 0), painted('5DAAA1'), segs=18, axis='X')
    geo.box((0.1, 0.24, 0.18), (-0.84, -0.6, Z0 + 0.22), (0, 0, 0), painted('6C727B'), 0.01)
    FX, FY, FZ = -1.1, 0.12, 0.9
    for (lx, ly) in ((-0.22, -0.18), (0.22, -0.18), (-0.22, 0.18), (0.22, 0.18)):
        ibeam((FX + lx, FY + ly, Z0), (FX + lx, FY + ly, FZ - 0.25), 0.05, enamel(0.25))
    geo.box((0.6, 0.46, 0.5), (FX, FY, FZ), (0, 0, 0), painted('8F9499', 0.15), 0.01, name="filterhouse")
    for k in range(6):
        geo.box((0.54, 0.05, 0.02), (FX, FY - 0.25, FZ - 0.18 + k * 0.07), (0.5, 0, 0), galv(), 0.0, name="louvre")
    geo.pipe([(FX, FY - 0.1, FZ - 0.26), (FX, FY - 0.1, FZ - 0.4), (-1.08, -0.5, FZ - 0.4), (-1.08, -0.5,
                                                                                             Z0 + 0.62)],
             0.09, galv(), flange_mat=dark_steel())
    geo.pipe([(-1.08, -0.38, Z0 + 0.4), (-1.08, 0.5, Z0 + 0.4), (BX - 0.37, 0.5, Z0 + 0.4)], 0.06, steel(),
             flange_mat=dark_steel())
    # liquid oxygen / nitrogen tanks (east), frosted bottoms
    for (tx, ty, th) in ((1.02, 0.95, 1.6), (1.02, 0.18, 1.2)):
        tank(tx, ty, 0.3, th, painted('E9E4DA', 0.08), z0=Z0 + 0.16, roof='dome', bands=2, band_mat=enamel())
        geo.cyl(0.305, 0.2, (tx, ty, Z0 + 0.27), (0, 0, 0), frost(), segs=28)
        for k in range(3):
            a = math.pi / 6 + k * 2 * math.pi / 3
            ibeam((tx + 0.24 * math.cos(a), ty + 0.24 * math.sin(a), Z0), (tx + 0.24 * math.cos(a),
                                                                          ty + 0.24 * math.sin(a), Z0 + 0.18),
                  0.05, enamel(0.25))
    geo.pipe([(BX + 0.36, BY - 0.2, 0.4), (0.7, BY - 0.2, 0.4), (0.72, 0.95, 0.4)], 0.03, frost(), flanges=False)
    geo.pipe([(0.72, 0.95, 0.4), (0.72, 0.18, 0.4)], 0.03, frost(), flanges=False)
    # ambient vaporiser bank (front right): finned frosted columns
    vap = []
    for r_ in range(2):
        for c_ in range(3):
            vx, vy = 0.32 + c_ * 0.34, -0.72 - r_ * 0.36
            geo.box((0.2, 0.2, 0.04), (vx, vy, Z0 + 0.02), (0, 0, 0), conc('concrete_light'), 0.004)
            for k in range(4):
                geo.box((0.2, 0.014, 0.95), (vx, vy, Z0 + 0.52), (0, 0, k * math.pi / 4), frost(), 0.0, name="vfin")
            geo.cyl(0.04, 1.0, (vx, vy, Z0 + 0.52), (0, 0, 0), frost(), segs=10)
            vap.append((vx, vy, Z0 + 1.04))
    geo.pipe([(0.32, -0.55, Z0 + 1.0), (1.0, -0.55, Z0 + 1.0)], 0.03, frost(), flanges=False)
    geo.pipe([(1.02, -0.12, Z0 + 0.3), (1.02, -0.4, Z0 + 0.3), (0.66, -0.4, Z0 + 0.3)], 0.03, frost(), flanges=False)
    # control cabinet with the mark (front left)
    geo.box((0.32, 0.17, 0.44), (-1.22, -1.22, Z0 + 0.22), (0, 0, 0), painted('8C9298'), 0.012, name="cabinet")
    geo.box((0.36, 0.21, 0.03), (-1.22, -1.22, Z0 + 0.455), (0, 0, 0), painted('6C727B'), 0.006)
    kit.mark(ctx, -1.24, -1.305, Z0 + 0.28, size=0.2)
    l_ok = lamp(-1.1, -1.22, Z0 + 0.47, 'ok', 'U', 0.028)
    cable_tray((-1.4, -1.0, 0.58), (-0.3, -1.0, 0.58))
    for x in (-1.32, -0.4):
        geo.box((0.03, 0.03, 0.55), (x, -1.0, Z0 + 0.27), (0, 0, 0), galv(), 0.002)
    vent = (col[0] + 0.1, col[1], col[2] + 0.05)
    geo.cyl(0.02, 0.18, (vent[0], vent[1], col[2] - 0.08), (0, 0, 0), dark_steel(), segs=8)

    def anim(i, n):
        set_emit([l_ok], 1.0)

    def idle():
        set_emit([l_ok], 0.05)

    return dict(anim=anim, idle=idle, emit=[(vap[0][0], vap[0][1], vap[0][2], "vent_vapour"),
                                            (vap[2][0], vap[2][1], vap[2][2], "vent_vapour"),
                                            (vent[0], vent[1], vent[2], "steam")])


# =============================================================================================== power plant
@building("power_plant", frames=1, idle=True)
def power_plant(ctx):
    rng = ctx.rng
    skirt(ctx)
    Z0 = pad(ctx, stains=0.8)
    stain(-1.3, -1.3, 0.6, 0.5, color='2E2B28')
    # boiler house (tall concrete block) + turbine hall
    BX0, BX1, BY0, BY1, BZ = -1.92, -0.3, 0.3, 1.92, 2.0
    geo.box((BX1 - BX0, BY1 - BY0, BZ - Z0), ((BX0 + BX1) / 2, (BY0 + BY1) / 2, (Z0 + BZ) / 2), (0, 0, 0),
            conc(ties=1.0, stains=0.8), 0.012, name="boilerhouse")
    geo.box((BX1 - BX0 + 0.04, BY1 - BY0 + 0.04, 0.06), ((BX0 + BX1) / 2, (BY0 + BY1) / 2, BZ + 0.03), (0, 0, 0),
            conc('concrete_light', stains=0.3), 0.01)
    geo.box((BX1 - BX0 - 0.1, BY1 - BY0 - 0.1, 0.02), ((BX0 + BX1) / 2, (BY0 + BY1) / 2, BZ + 0.055), (0, 0, 0),
            conc('5E5B55', stains=0.3), 0.004)
    lit = glow('F2E3C4', 1.8, 'plantwin')
    for x in (-1.6, -1.1, -0.6):
        win(x, BY0, 1.2, 0.18, 1.3, 'S', lit=lit, cols=1, rows=5)
    fire = glow('FF7A2A', 8.0, 'firebox')
    geo.box((0.6, 0.04, 0.32), (-1.1, BY0 - 0.01, Z0 + 0.18), (0, 0, 0), hole(), 0.0)
    geo.box((0.5, 0.03, 0.12), (-1.1, BY0 - 0.012, Z0 + 0.1), (0, 0, 0), fire, 0.0, name="firedoor")
    geo.box((0.68, 0.06, 0.05), (-1.1, BY0 - 0.03, Z0 + 0.36), (0, 0, 0), dark_steel(), 0.004)
    TX0, TX1, TY0, TY1, TZ = -0.3, 1.92, 0.62, 1.92, 1.15
    geo.box((TX1 - TX0, TY1 - TY0, TZ - Z0), ((TX0 + TX1) / 2, (TY0 + TY1) / 2, (Z0 + TZ) / 2), (0, 0, 0),
            conc(ties=1.0, stains=0.6), 0.012, name="turbinehall")
    rc = (TY0 + TY1) / 2
    for (ya, za, zb) in ((TY0 - 0.06, TZ, TZ + 0.3), (TY1 + 0.06, TZ, TZ + 0.3)):
        r_ = geo.mesh([(TX0, ya, za), (TX1 + 0.05, ya, za), (TX1 + 0.05, rc, zb), (TX0, rc, zb)], [(0, 1, 2, 3)],
                      (0, 0, 0), (0, 0, 0), corrugated('7E858C', 'X'), "roof")
        geo.solidify(r_, 0.025, 0)
    geo.mesh([(TX1, TY0, TZ), (TX1, TY1, TZ), (TX1, rc, TZ + 0.3)], [(0, 1, 2)], (0, 0, 0), (0, 0, 0), conc(), "gable")
    geo.box((TX1 - TX0 - 0.2, 0.02, 0.16), ((TX0 + TX1) / 2 + 0.05, TY0 - 0.006, TZ - 0.18), (0, 0, 0), lit, 0.0,
            name="clerestory")
    for k in range(8):
        geo.box((0.02, 0.03, 0.18), (TX0 + 0.2 + k * 0.26, TY0 - 0.014, TZ - 0.18), (0, 0, 0), dark_steel(), 0.0)
    shutter(1.4, TY0, Z0, 0.55, 0.62, 'S', color='7E858C')
    # two concrete stacks (thin) behind the boiler house
    stacks = []
    for (sx, sy) in ((-1.58, 1.62), (-0.82, 1.62)):
        stacks.append(kit.round_stack(sx, sy, BZ, 1.45, 0.2, conc('concrete', stains=0.9), rings=3))
        geo.cyl(0.205, 0.14, (sx, sy, BZ + 1.33), (0, 0, 0), conc('concrete_shade'), segs=20)
    # coal yard + inclined conveyor gallery to the bunker bay (front left)
    coal = M.get('stone', tone='basalt', moss=0.0)
    for k in range(9):
        geo.rock(0.13 + 0.05 * rng.random(), (-1.5 + rng.uniform(-0.3, 0.3), -1.25 + rng.uniform(-0.3, 0.25),
                                              Z0), coal, seed=100 + k, squash=0.5, rough=0.4)
    geo.uvsphere(0.42, (-1.5, -1.25, Z0), coal, 20, 10, scale=(1.1, 0.9, 0.42), cut_below=0.0)
    gz0, gz1 = 0.25, 1.7
    gx = -1.0
    gal = geo.mesh([(gx - 0.12, -1.05, gz0), (gx + 0.12, -1.05, gz0), (gx + 0.12, BY0, gz1), (gx - 0.12, BY0, gz1)],
                   [(0, 1, 2, 3)], (0, 0, 0), (0, 0, 0), corrugated('8C9298', 'Y', 1.0), "gallery")
    geo.solidify(gal, 0.18, -1)
    for k in range(3):
        y = -0.75 + k * 0.4
        z = gz0 + (gz1 - gz0) * (y + 1.05) / (BY0 + 1.05) - 0.18
        for s in (-1, 1):
            kit.beam((gx + s * 0.14, y, Z0), (gx + s * 0.1, y, z), 0.035, 0.035, enamel(0.25), 0.003)
        kit.beam((gx - 0.14, y, z * 0.5), (gx + 0.14, y, z * 0.5), 0.025, 0.025, enamel(0.25), 0.002)
    geo.box((0.4, 0.3, 0.3), (gx, -1.12, Z0 + 0.15), (0, 0, 0), painted('6C727B', 0.3), 0.01, name="hopper")
    # cooling tower (front right): hyperbolic concrete shell on raking legs
    CX, CY, CR = 1.05, -0.92, 0.78
    prof = [(CR, 0.22), (CR * 0.86, 0.6), (CR * 0.72, 1.1), (CR * 0.69, 1.4), (CR * 0.72, 1.62), (CR * 0.69, 1.62),
            (CR * 0.65, 1.4), (CR * 0.68, 1.1), (CR * 0.82, 0.6), (CR * 0.95, 0.22)]
    kit.lathe(prof, 48, conc('concrete', stains=0.9), (CX, CY, Z0), name="coolingtower", close=False)
    geo.cyl(CR * 0.66, 0.02, (CX, CY, Z0 + 1.3), (0, 0, 0), hole(), segs=40)
    for k in range(20):
        a = k * 2 * math.pi / 20
        a2 = a + 0.16
        kit.beam((CX + CR * 1.02 * math.cos(a), CY + CR * 1.02 * math.sin(a), Z0),
                 (CX + CR * 0.98 * math.cos(a2), CY + CR * 0.98 * math.sin(a2), Z0 + 0.24), 0.03, 0.03,
                 conc('concrete_light'), 0.003, name="rakeleg")
    geo.cyl(CR * 0.9, 0.04, (CX, CY, Z0 + 0.02), (0, 0, 0), M.get('water', foam=0.1), segs=40)
    geo.pipe([(CX - 0.5, CY + 0.55, 0.35), (CX - 0.5, TY0 - 0.08, 0.35), (CX - 0.5, TY0 - 0.08, 0.6)], 0.06,
             painted('357F78', 0.2), flange_mat=dark_steel())
    # transformer yard + gantry (between)
    transformer(0.2, -0.35, 1.0)
    transformer(-0.35, -0.35, 1.0)
    for x in (-0.6, 0.45):
        kit.beam((x, -0.05, Z0), (x, -0.05, 1.25), 0.05, 0.05, galv(), 0.003)
    kit.beam((-0.62, -0.05, 1.25), (0.47, -0.05, 1.25), 0.05, 0.05, galv(), 0.003)
    for x in (-0.35, 0.2):
        for j in range(4):
            geo.cyl(0.03, 0.025, (x, -0.05, 1.2 - j * 0.03), (0, 0, 0), insulator(), segs=10)
        geo.tube([(x, -0.32, 0.52), (x, -0.18, 0.9), (x, -0.05, 1.08)], 0.006, dark_steel(), "lead", res=3)
    # gatehouse kiosk with the mark (front left)
    geo.box((0.42, 0.3, 0.42), (-0.5, -1.5, Z0 + 0.21), (0, 0, 0), conc(ties=1.0), 0.01, name="kiosk")
    geo.box((0.48, 0.36, 0.04), (-0.5, -1.5, Z0 + 0.44), (0, 0, 0), conc('concrete_light'), 0.006)
    win(-0.42, -1.65, Z0 + 0.25, 0.16, 0.14, 'S', lit=lit, cols=2, rows=1)
    kit.mark(ctx, -0.6, -1.65, Z0 + 0.3, size=0.16)
    l_ok = lamp(-0.3, -1.65, Z0 + 0.34, 'ok', 'S', 0.024)
    lt = kit.point_light((-1.1, BY0 - 0.15, 0.2), 2.5, (1.0, 0.5, 0.2), 0.1)

    def anim(i, n):
        set_emit([fire, lit, l_ok], 1.0)
        lights_power([lt], 1.0)

    def idle():
        set_emit([fire], 0.06)
        set_emit([lit], 0.3)
        set_emit([l_ok], 0.05)
        lights_power([lt], 0.03)

    return dict(anim=anim, idle=idle, emit=[(s[0], s[1], s[2], "coalsmoke") for s in stacks] +
                [(CX, CY, Z0 + 1.66, "steam")])


# =============================================================================================== drone hub
@building("drone_hub", frames=F(8), fps=12, idle=True)
def drone_hub(ctx):
    rng = ctx.rng
    skirt(ctx)
    Z0 = pad(ctx, stains=0.4)
    # landing deck on I-beam legs
    DZ = 0.42
    for lx in (-1.15, 0.0, 1.15):
        for ly in (-1.05, 0.0, 1.05):
            ibeam((lx, ly, Z0), (lx, ly, DZ - 0.04), 0.07, enamel(0.25))
    for ly in (-1.05, 0.0, 1.05):
        ibeam((-1.25, ly, DZ - 0.07), (1.25, ly, DZ - 0.07), 0.07, enamel(0.25))
    geo.box((2.6, 2.4, 0.05), (0, 0.02, DZ), (0, 0, 0), painted('6C727B', 0.25), 0.008, name="deck")
    paint_w = M.get('paint', color='insulator', wear=0.25, rough=0.7)
    ob = geo.annulus((0, 0.02), 0.62, 0.7, 0, 2 * math.pi, DZ + 0.027, 40, paint_w, "ring")
    for a in (0.0, math.pi / 2):
        geo.box((0.7, 0.07, 0.004), (0, 0.02, DZ + 0.027), (0, 0, a + math.pi / 4), paint_w, 0.0, name="cross")
    railing([(-1.28, -1.16, DZ + 0.025), (-1.28, 1.2, DZ + 0.025), (1.28, 1.2, DZ + 0.025), (1.28, -1.16, DZ + 0.025)],
            0.1, enamel(0.2))
    edge = []
    for (ex, ey) in ((-1.2, -1.1), (1.2, -1.1), (-1.2, 1.14), (1.2, 1.14), (0, -1.1), (0, 1.14)):
        edge.append(lamp(ex, ey, DZ + 0.025, 'sodium', 'U', 0.024))
    # charging cradles + parked drones
    parked = [(-0.9, 0.78, 0.6), (0.9, 0.78, -0.6), (-0.9, -0.72, 0.3)]
    for (px, py, rz) in parked:
        geo.box((0.34, 0.34, 0.04), (px, py, DZ + 0.045), (0, 0, 0), dark_steel(), 0.006, name="cradle")
        geo.box((0.3, 0.3, 0.006), (px, py, DZ + 0.068), (0, 0, 0), glow(LAMP['power'], 1.5, 'charge'), 0.0)
        drone((px, py, DZ + 0.25), rz)
    # hovering drone over the pad (work only)
    hov, rotors = drone((0.0, 0.02, DZ + 0.55), 0.4, body='5DAAA1', name="hover")
    # comms mast (back right): thin lattice, dish, whip antennas, beacon
    mg = geo.group("mast", (1.25, 1.25, DZ), (0, 0, 0))
    with geo.under(mg):
        lattice(0.09, 0.06, 0.02, 1.9, (0.25, 0.5, 0.75), galv(), 0.025)
        geo.uvsphere(0.13, (-0.08, -0.08, 1.45), painted('D8D5CC', 0.1), 18, 8, scale=(1, 1, 0.35),
                     rot=(1.2, 0, 0.6), cut_below=0.0)
        geo.cyl(0.008, 0.5, (0.05, 0.05, 2.15), (0, 0, 0), dark_steel(), segs=6)
        geo.cyl(0.006, 0.35, (-0.05, 0.05, 2.07), (0, 0, 0), dark_steel(), segs=6)
    beacon = lamp(1.25, 1.25, DZ + 1.92, 'cool', 'U', 0.03)
    # under-deck battery racks + stair to the deck
    for k in range(3):
        geo.box((0.34, 0.2, 0.3), (-0.55 + k * 0.42, 0.55, Z0 + 0.15), (0, 0, 0), painted('8C9298', 0.2), 0.01,
                name="battery")
    stair_x = -1.36
    for k in range(6):
        geo.box((0.22, 0.08, 0.02), (stair_x - 0.04, -0.72 + k * 0.075, Z0 + 0.05 + k * 0.065), (0, 0, 0),
                steel(), 0.002, name="step")
    kit.beam((stair_x - 0.15, -0.76, Z0), (stair_x - 0.15, -0.3, DZ), 0.02, 0.05, steel(), 0.002)
    # control kiosk with the mark (front left, under the deck edge)
    geo.box((0.34, 0.2, 0.32), (-0.98, -1.28, Z0 + 0.16), (0, 0, 0), painted('8C9298'), 0.01, name="kiosk")
    kit.mark(ctx, -1.0, -1.38, Z0 + 0.2, size=0.2)
    l_ok = lamp(-0.86, -1.38, Z0 + 0.25, 'ok', 'S', 0.022)
    hz0 = hov.location.z

    def anim(i, n):
        t = i / n
        hov.hide_render = False
        for ob in hov.children_recursive:
            ob.hide_render = False
        hov.location.z = hz0 + 0.05 * math.sin(2 * math.pi * t)
        for k, r in enumerate(rotors):
            r.rotation_euler.z = (t * math.pi) * (1 if k % 2 else -1)
        set_emit([l_ok] + edge, 1.0)
        set_emit([beacon], 1.0 if i < n // 2 else 0.1)

    def idle():
        for ob in [hov] + list(hov.children_recursive):
            ob.hide_render = True
        set_emit([l_ok], 0.05)
        set_emit([beacon], 0.1)

    return dict(anim=anim, idle=idle)


# =============================================================================================== shipping dock
@building("shipping_dock", h=1.2)
def shipping_dock(ctx):
    rng = ctx.rng
    skirt(ctx, color='6A665E')
    QY, QZ = -0.62, 0.2
    # basin: floor + water surface (south part), quay wall with fenders
    geo.box((3.94, 2.0 + QY - 0.02 + 0.0, 0.04), (0, (-1.97 + QY) / 2, -0.12), (0, 0, 0), conc('concrete_shade'), 0.0)
    geo.box((3.96, 1.98 + QY, 0.02), (0, (-1.98 + QY) / 2, -0.01), (0, 0, 0), M.get('water', foam=0.05), 0.0,
            name="water")
    for s in (-1, 1):
        geo.box((0.12, 1.98 + QY, QZ + 0.14), (s * 1.92, (-1.98 + QY) / 2, (QZ - 0.14) / 2), (0, 0, 0),
                conc(ties=1.0, stains=0.9), 0.008, name="pier")
    geo.box((3.96, 1.96 - QY, QZ + 0.14), (0, (1.98 + QY) / 2, (QZ - 0.14) / 2), (0, 0, 0), conc(ties=0.0, stains=0.8),
            0.01, name="quay")
    geo.box((3.98, 0.1, 0.05), (0, QY + 0.04, QZ + 0.02), (0, 0, 0), conc('concrete_light', stains=0.3), 0.008)
    for k in range(6):
        x = -1.6 + k * 0.64
        geo.torus(0.07, 0.03, (x, QY - 0.04, QZ - 0.12), (math.pi / 2, 0, 0), rubber(), 16, 6, name="fender")
        geo.tube([(x, QY - 0.01, QZ + 0.01), (x, QY - 0.04, QZ - 0.06)], 0.006, M.get('rope'), "fenderrope",
                 res=1, bevel_res=2)
    bollards = []
    for k in range(4):
        x = -1.45 + k * 0.95
        geo.cyl(0.045, 0.1, (x, QY + 0.16, QZ + 0.05), (0, 0, 0), dark_steel(), segs=12)
        geo.cyl(0.06, 0.02, (x, QY + 0.16, QZ + 0.11), (0, 0, 0), dark_steel(), segs=12)
        bollards.append((x, QY + 0.16, QZ + 0.08))
    # moored coaster in the basin
    st = _hull(-1.55, 1.25, -1.32, -0.24, 0.34, 0.5, open_u=0.0, open_z=1.1,
               mat_low=painted('357F78', 0.2), mat_top=painted('42464D', 0.2), rib_mat=steel())
    dk = []
    for (x, ring, u, zkk, dep) in st:
        dk.append((x, ring[-1][0], zkk + dep))
    dv, df = [], []
    for (x, y, z) in dk:
        dv += [(x, -1.32 - y + 0.01, z - 0.015), (x, -1.32 + y - 0.01, z - 0.015)]
    for i in range(len(dk) - 1):
        df.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
    deck = geo.mesh(dv, df, (0, 0, 0), (0, 0, 0), M.get('wood', tone='grey'), "deck")
    geo.solidify(deck, 0.015, 0)
    dz = dk[len(dk) // 2][2]
    geo.box((1.1, 0.4, 0.08), (-0.35, -1.32, dz + 0.04), (0, 0, 0), painted('6C727B', 0.3), 0.01, name="hatch")
    for k in range(5):
        geo.box((0.012, 0.4, 0.01), (-0.8 + k * 0.22, -1.32, dz + 0.085), (0, 0, 0), dark_steel(), 0.0)
    geo.box((0.4, 0.46, 0.32), (0.88, -1.32, dz + 0.16), (0, 0, 0), painted('D8D5CC', 0.15), 0.012, name="wheelhouse")
    geo.box((0.46, 0.5, 0.03), (0.88, -1.32, dz + 0.33), (0, 0, 0), painted('6C727B'), 0.004)
    for k in range(3):
        geo.box((0.08, 0.02, 0.07), (0.76 + k * 0.12, -1.56, dz + 0.22), (0, 0, 0), M.get('glass', tint='2E4446'),
                0.0)
    fun = kit.round_stack(1.02, -1.32, dz + 0.34, 0.2, 0.06, painted('357F78', 0.2), rings=1)
    geo.cyl(0.012, 0.75, (-1.1, -1.32, dz + 0.37), (0, 0, 0), dark_steel(), segs=6, name="mast")
    for (bx, by, bz) in bollards[:1] + bollards[-1:]:
        geo.rope((bx, by, bz), (bx * 0.8, -1.1, dz + 0.02), 0.007, 0.08, M.get('rope'))
    # level-luffing quay crane on rails
    for s in (-1, 1):
        geo.box((3.9, 0.04, 0.02), (0, -0.05 + s * 0.3, QZ + 0.01), (0, 0, 0), dark_steel(), 0.002, name="rail")
    CX, CY = 0.35, -0.05
    cg = geo.group("crane", (CX, CY, QZ), (0, 0, 0))
    with geo.under(cg):
        for sx in (-1, 1):
            for sy in (-1, 1):
                kit.beam((sx * 0.26, sy * 0.3, 0.02), (sx * 0.12, sy * 0.12, 0.55), 0.05, 0.05, enamel(0.25), 0.004)
                geo.box((0.12, 0.08, 0.06), (sx * 0.26, sy * 0.3, 0.03), (0, 0, 0), dark_steel(), 0.006)
        geo.box((0.34, 0.34, 0.06), (0, 0, 0.58), (0, 0, 0), enamel(0.25), 0.008)
        geo.cyl(0.14, 0.06, (0, 0, 0.64), (0, 0, 0), dark_steel(), segs=18)
        geo.box((0.3, 0.26, 0.24), (0.04, 0.04, 0.8), (0, 0, 0), painted('D8D5CC', 0.15), 0.015, name="cab")
        geo.box((0.12, 0.02, 0.1), (-0.04, -0.095, 0.84), (0, 0, 0), M.get('glass', tint='2E4446'), 0.0)
        geo.box((0.18, 0.2, 0.18), (0.22, 0.04, 0.78), (0, 0, 0), conc('concrete_light'), 0.01, name="cweight")
        jib_end = (-0.55, -1.15, 1.55)
        kit.beam((0.0, 0.0, 0.9), jib_end, 0.06, 0.05, enamel(0.25), 0.004, name="jib")
        kit.beam((0.0, 0.05, 1.25), (jib_end[0] * 0.6, jib_end[1] * 0.6, jib_end[2] + 0.05), 0.03, 0.03, enamel(0.25),
                 0.003)
        kit.beam((0.0, 0.02, 0.92), (0.0, 0.05, 1.27), 0.05, 0.05, enamel(0.25), 0.004)
        geo.tube([(jib_end[0], jib_end[1], jib_end[2] - 0.03), (jib_end[0], jib_end[1], 0.55)], 0.005, dark_steel(),
                 "hoist", res=1, bevel_res=2)
        geo.box((0.06, 0.06, 0.08), (jib_end[0], jib_end[1], 0.52), (0, 0, 0), hazard(), 0.008, name="hook")
        for s in (-1, 1):
            geo.tube([(jib_end[0], jib_end[1], 0.48), (jib_end[0] + s * 0.1, jib_end[1], 0.36)], 0.004, dark_steel(),
                     "sling", res=1, bevel_res=2)
        kit.crate(jib_end[0], jib_end[1], 0.24, 0.2, 0.0, seed=120, tone='fresh', h=0.16)
    # transit shed (back) with open doors, crates and sacks on the quay
    SX0, SX1, SY0, SY1, SZ = -1.92, 1.92, 0.78, 1.92, QZ + 0.72
    geo.box((SX1 - SX0, SY1 - SY0, SZ - QZ), (0, (SY0 + SY1) / 2, (QZ + SZ) / 2), (0, 0, 0),
            corrugated('8F9499', 'X', 1.0), 0.008, name="shed")
    geo.box((SX1 - SX0, 0.1, 0.12), (0, SY0 + 0.02, QZ + 0.06), (0, 0, 0), conc('concrete_shade'), 0.006)
    sc = (SY0 + SY1) / 2
    for (ya, za, zb) in ((SY0 - 0.08, SZ, SZ + 0.26), (SY1 + 0.06, SZ, SZ + 0.26)):
        r_ = geo.mesh([(SX0 - 0.04, ya, za), (SX1 + 0.04, ya, za), (SX1 + 0.04, sc, zb), (SX0 - 0.04, sc, zb)],
                      [(0, 1, 2, 3)], (0, 0, 0), (0, 0, 0), corrugated('6C727B', 'X', 1.0), "roof")
        geo.solidify(r_, 0.025, 0)
    for x in (-1.1, 0.0, 1.1):
        geo.box((0.6, 0.03, 0.52), (x, SY0 - 0.01, QZ + 0.27), (0, 0, 0), hole(), 0.0)
        geo.box((0.32, 0.04, 0.54), (x + 0.42, SY0 - 0.03, QZ + 0.28), (0, 0, 0), corrugated('357F78', 'Z', 1.0),
                0.004, name="slidingdoor")
        geo.box((0.72, 0.04, 0.03), (x + 0.15, SY0 - 0.04, QZ + 0.56), (0, 0, 0), dark_steel(), 0.003)
    for k in range(7):
        x = -1.55 + k * 0.5 + rng.uniform(-0.05, 0.05)
        y = 0.35 + rng.uniform(-0.08, 0.08)
        kit.crate(x, y, 0.22, QZ, rng.uniform(-0.1, 0.1), seed=130 + k, tone='fresh' if k % 2 else 'mid', h=0.2)
        if k % 3 == 0:
            kit.crate(x, y, 0.2, QZ + 0.2, rng.uniform(-0.2, 0.2), seed=140 + k, tone='mid', h=0.18)
    for k in range(4):
        kit.sack(1.3 + (k % 2) * 0.14, 0.0 + (k // 2) * 0.12, 0.11, QZ + (0.0 if k < 2 else 0.0), rng.uniform(-0.4, 0.4),
                 'canvas', seed=150 + k)
    # harbour office with the mark (front left of the quay)
    geo.box((0.5, 0.34, 0.42), (-1.6, -0.2, QZ + 0.21), (0, 0, 0), conc(ties=1.0), 0.01, name="office")
    geo.box((0.56, 0.4, 0.04), (-1.6, -0.2, QZ + 0.44), (0, 0, 0), conc('concrete_light'), 0.006)
    win(-1.45, -0.37, QZ + 0.26, 0.14, 0.12, 'S', cols=2, rows=1)
    kit.mark(ctx, -1.7, -0.37, QZ + 0.26, size=0.18)
    lamp(-1.36, -0.03, QZ + 0.46, 'sodium', 'U', 0.026)
    return dict(emit=[(fun[0], fun[1], fun[2], "coalsmoke")])


# =============================================================================================== mathematics institute
@building("math_institute", frames=1, idle=True, h=1.4)
def math_institute(ctx):
    rng = ctx.rng
    skirt(ctx, color='716B62')
    Z0 = pad(ctx, tone='concrete_light', stains=0.4)
    lit = glow('F2E3C4', 1.8, 'instwin')
    # back wing: two storeys, vertical fins, ribbon of tall windows
    X0, X1, Y0, Y1, HZ = -1.92, 1.92, 0.55, 1.92, 1.3
    geo.box((X1 - X0, Y1 - Y0, HZ - Z0), (0, (Y0 + Y1) / 2, (Z0 + HZ) / 2), (0, 0, 0), conc(ties=1.0, stains=0.5),
            0.012, name="backwing")
    geo.box((X1 - X0 + 0.06, Y1 - Y0 + 0.06, 0.07), (0, (Y0 + Y1) / 2, HZ + 0.035), (0, 0, 0),
            conc('concrete_light', stains=0.2), 0.012)
    geo.box((X1 - X0 - 0.1, Y1 - Y0 - 0.1, 0.02), (0, (Y0 + Y1) / 2, HZ + 0.07), (0, 0, 0), conc('5E5B55'), 0.004)
    for row, z in enumerate((0.42, 0.95)):
        for k in range(11):
            x = X0 + 0.25 + k * 0.33
            if -0.32 < x < 0.32 and row == 0:
                continue
            geo.box((0.2, 0.012, 0.34), (x, Y0 - 0.004, z), (0, 0, 0), lit, 0.0, name="pane")
    for k in range(12):
        x = X0 + 0.085 + k * 0.33
        geo.box((0.045, 0.1, HZ - Z0 - 0.1), (x, Y0 - 0.05, (Z0 + HZ) / 2), (0, 0, 0), conc('concrete_light'), 0.006,
                name="fin")
    geo.box((X1 - X0, 0.08, 0.05), (0, Y0 - 0.04, 0.68), (0, 0, 0), conc('concrete_light'), 0.006)
    # entrance portico (centre of the back wing) with steps
    geo.box((0.9, 0.5, 0.04), (0.0, Y0 - 0.25, 0.86), (0, 0, 0), conc('concrete_light'), 0.01, name="canopy")
    for x in (-0.38, 0.38):
        geo.cyl(0.03, 0.82, (x, Y0 - 0.46, Z0 + 0.41), (0, 0, 0), conc('concrete_light'), segs=12)
    for k in range(3):
        geo.box((0.8 - k * 0.08, 0.12, 0.03), (0.0, Y0 - 0.5 + k * 0.1, Z0 + 0.015 + k * 0.03), (0, 0, 0),
                conc('concrete_light'), 0.004)
    geo.box((0.5, 0.02, 0.42), (0.0, Y0 - 0.004, Z0 + 0.25), (0, 0, 0), lit, 0.0, name="doors")
    for k in range(4):
        geo.box((0.02, 0.03, 0.42), (-0.24 + k * 0.16, Y0 - 0.012, Z0 + 0.25), (0, 0, 0), dark_steel(), 0.0)
    # lecture drum + dome on the roof (back right)
    DX, DY = 0.95, 1.3
    geo.cyl(0.5, 0.2, (DX, DY, HZ + 0.1), (0, 0, 0), conc('concrete_light'), segs=40)
    geo.uvsphere(0.48, (DX, DY, HZ + 0.2), M.get('metal', kind='copper', rust=0.75, wear=0.3), 36, 14,
                 scale=(1, 1, 0.7), cut_below=0.0)
    geo.cyl(0.06, 0.08, (DX, DY, HZ + 0.2 + 0.34), (0, 0, 0), conc('concrete_light'), segs=12)
    for k in range(8):
        a = k * math.pi / 4
        geo.box((0.03, 0.012, 0.1), (DX + 0.5 * math.cos(a), DY + 0.5 * math.sin(a), HZ + 0.1), (0, 0, a + 1.57),
                lit, 0.0)
    # west wing (single storey, forms the courtyard)
    WX0, WX1, WY0, WY1, WZ = -1.92, -0.95, -1.3, 0.55, 0.82
    geo.box((WX1 - WX0, WY1 - WY0, WZ - Z0), ((WX0 + WX1) / 2, (WY0 + WY1) / 2, (Z0 + WZ) / 2), (0, 0, 0),
            conc(ties=1.0, stains=0.5), 0.012, name="westwing")
    geo.box((WX1 - WX0 + 0.06, WY1 - WY0 + 0.04, 0.06), ((WX0 + WX1) / 2, (WY0 + WY1) / 2, WZ + 0.03), (0, 0, 0),
            conc('concrete_light'), 0.01)
    for k in range(4):
        y = WY0 + 0.3 + k * 0.42
        geo.box((0.012, 0.24, 0.3), (WX1 + 0.004, y, 0.45), (0, 0, 0), lit, 0.0, name="pane")
    win(-1.22, WY0, 0.45, 0.4, 0.26, 'S', lit=lit, cols=3, rows=1)
    # clock tower (thin) at the west-wing corner
    TXc, TYc = -1.62, 0.3
    geo.box((0.34, 0.34, 2.6), (TXc, TYc, Z0 + 1.3), (0, 0, 0), conc(ties=1.0, stains=0.6), 0.01, name="tower")
    geo.box((0.4, 0.4, 0.06), (TXc, TYc, Z0 + 2.63), (0, 0, 0), conc('concrete_light'), 0.008)
    for k in range(5):
        geo.box((0.03, 0.02, 1.4), (TXc - 0.12 + k * 0.06, TYc - 0.175, Z0 + 1.55), (0, 0, 0), conc('concrete_shade'),
                0.0)
    geo.cyl(0.13, 0.03, (TXc, TYc - 0.18, Z0 + 2.35), (0, 0, 0), insulator(), segs=24, axis='Y', name="clockface")
    geo.torus(0.13, 0.012, (TXc, TYc - 0.19, Z0 + 2.35), (math.pi / 2, 0, 0), dark_steel(), 24, 4)
    geo.box((0.012, 0.01, 0.09), (TXc, TYc - 0.198, Z0 + 2.38), (0, 0, 0), ink(), 0.0)
    geo.box((0.07, 0.01, 0.012), (TXc + 0.03, TYc - 0.198, Z0 + 2.35), (0, 0, 0), ink(), 0.0)
    # courtyard: trefoil knot sculpture, chalkboards, benches, tree
    geo.box((0.4, 0.4, 0.2), (0.55, -0.6, Z0 + 0.1), (0, 0, 0), conc('concrete_shade'), 0.01, name="plinth")
    trefoil(0.55, -0.6, Z0 + 0.52, 0.42, 0.04, M.get('metal', kind='bronze', rust=0.2, wear=0.3))
    board = M.get('plain', color='26322C', rough=0.85)
    chalk = M.get('plain', color='E9E4DA', rough=0.9)
    for (bx, by, rz) in ((-0.42, -0.95, 0.15), (1.35, -0.2, -0.35)):
        g = geo.group("board", (bx, by, Z0), (0, 0, rz))
        with geo.under(g):
            geo.box((0.56, 0.03, 0.34), (0, 0, 0.5), (0.15, 0, 0), board, 0.004, name="chalkboard")
            geo.box((0.6, 0.04, 0.03), (0, -0.01, 0.32), (0.15, 0, 0), M.get('wood', tone='mid'), 0.004)
            for s in (-1, 1):
                kit.beam((s * 0.27, 0.06, 0.0), (s * 0.27, -0.02, 0.68), 0.025, 0.025, M.get('wood', tone='mid'),
                         0.003)
            for k in range(9):
                x = -0.22 + (k % 3) * 0.17 + rng.uniform(-0.02, 0.02)
                z = 0.58 - (k // 3) * 0.09
                geo.box((rng.uniform(0.06, 0.13), 0.004, 0.012), (x, -0.024, z), (0.15, rng.uniform(-0.2, 0.2), 0),
                        chalk, 0.0, name="chalk")
            geo.torus(0.04, 0.006, (0.18, -0.024, 0.42), (math.pi / 2 + 0.15, 0, 0), chalk, 14, 3)
    for (bx, by) in ((0.0, -1.45), (1.25, -1.0)):
        geo.box((0.4, 0.12, 0.03), (bx, by, Z0 + 0.15), (0, 0, 0), M.get('wood', tone='mid'), 0.004, name="bench")
        for s in (-1, 1):
            geo.box((0.04, 0.1, 0.14), (bx + s * 0.16, by, Z0 + 0.07), (0, 0, 0), conc('concrete'), 0.004)
    geo.cyl(0.24, 0.16, (1.5, -1.45, Z0 + 0.08), (0, 0, 0), conc('concrete'), segs=24)
    geo.cyl(0.035, 0.4, (1.5, -1.45, Z0 + 0.3), (0, 0, 0), M.get('bark'), segs=8)
    for k in range(4):
        geo.rock(0.2, (1.5 + rng.uniform(-0.12, 0.12), -1.45 + rng.uniform(-0.12, 0.12), Z0 + 0.55 + k * 0.06),
                 M.get('foliage', color='leaf'), seed=160 + k, squash=0.8, rough=0.5, flat_bottom=False)
    kit.mark(ctx, -1.7, WY0 - 0.004, 0.4, size=0.22)
    l_ok = lamp(-1.22, WY0 - 0.01, 0.68, 'sodium', 'S', 0.026)

    def anim(i, n):
        set_emit([lit, l_ok], 1.0)

    def idle():
        set_emit([lit], 0.25)
        set_emit([l_ok], 0.3)

    return dict(anim=anim, idle=idle)


# =============================================================================================== rocket assembly (era IV)
@building("rocket_assembly", frames=1, idle=True, h=3.5)
def rocket_assembly(ctx):
    rng = ctx.rng
    skirt(ctx, color='6F6A62')
    Z0 = pad(ctx, tone='concrete_light', stains=0.5)
    cer = M.get('ceramic', tone='ceramic', seams=0.25)
    cer_big = M.get('ceramic', tone='ceramic', seams=0.5)
    ti = M.get('metal', kind='titanium', rust=0.0, wear=0.2, rough=0.35)
    comp = M.get('plain', color='composite', rough=0.45)
    foil = M.get('foil')
    strip = glow('7FB2FF', 4.0, 'strip')
    # crawlerway from the hall door to the launch mount
    for s in (-1, 1):
        geo.box((0.5, 2.2, 0.012), (0.3 + s * 0.55, 0.6, Z0 + 0.006), (0, 0, 0), M.get('stone', tone='grey', moss=0.0,
                                                                                       scale=3.0), 0.0, name="crawler")
    # assembly hall (back): low wide ceramic-clad hall with a tall door slot
    HX0, HX1, HY0, HY1, HZ = -3.42, 3.42, 1.7, 3.42, 2.2
    geo.box((HX1 - HX0, HY1 - HY0, HZ - Z0), (0, (HY0 + HY1) / 2, (Z0 + HZ) / 2), (0, 0, 0), cer_big, 0.012,
            name="hall")
    geo.box((HX1 - HX0 + 0.04, HY1 - HY0 + 0.04, 0.06), (0, (HY0 + HY1) / 2, HZ + 0.03), (0, 0, 0), ti, 0.01)
    geo.box((HX1 - HX0 - 0.2, HY1 - HY0 - 0.2, 0.02), (0, (HY0 + HY1) / 2, HZ + 0.065), (0, 0, 0), comp, 0.004)
    geo.box((1.3, 0.04, 2.0), (0.3, HY0 - 0.01, Z0 + 1.0), (0, 0, 0), hole(), 0.0, name="doorslot")
    for x in (-0.22, 0.82):
        geo.box((0.26, 0.06, 2.0), (x, HY0 - 0.04, Z0 + 1.0), (0, 0, 0), cer, 0.004, name="doorleaf")
    for x in (-0.38, 0.98):
        geo.box((0.08, 0.1, HZ - Z0), (x, HY0 - 0.05, (Z0 + HZ) / 2), (0, 0, 0), ti, 0.006)
    geo.box((1.46, 0.1, 0.08), (0.3, HY0 - 0.05, HZ - 0.04), (0, 0, 0), ti, 0.006)
    for x in (-2.8, -2.0, -1.2, 1.8, 2.6):
        geo.box((0.5, 0.012, 0.05), (x, HY0 - 0.006, 1.6), (0, 0, 0), strip, 0.0, name="hallstrip")
    for x in (-2.4, 2.2):
        geo.box((0.7, 0.03, 0.9), (x, HY0 - 0.01, Z0 + 0.5), (0, 0, 0), M.get('glass', tint='2E4446'), 0.0)
        geo.box((0.74, 0.04, 0.03), (x, HY0 - 0.02, Z0 + 0.96), (0, 0, 0), ti, 0.003)
    # launch mount: pedestal with a flame trench and hold-down clamps (hazard)
    MX, MY = 0.3, -0.75
    geo.box((2.3, 2.3, 0.5), (MX, MY, Z0 + 0.25), (0, 0, 0), conc('concrete', ties=1.0, stains=0.9), 0.02,
            name="mount")
    # flame trench: a grated slot in the mount top, open mouth to the south, steel blast apron in front
    geo.box((0.9, 1.0, 0.06), (MX, MY - 0.65, Z0 + 0.48), (0, 0, 0), hole(), 0.0, name="trench")
    for k in range(9):
        geo.box((0.94, 0.03, 0.025), (MX, MY - 1.11 + k * 0.115, Z0 + 0.515), (0, 0, 0), dark_steel(), 0.0,
                name="grate")
    for sx in (-1, 1):
        geo.box((0.04, 1.04, 0.04), (MX + sx * 0.47, MY - 0.65, Z0 + 0.51), (0, 0, 0), ti, 0.004, name="graterail")
    geo.box((0.92, 0.03, 0.4), (MX, MY - 1.165, Z0 + 0.25), (0, 0, 0), hole(), 0.0, name="trenchmouth")
    for sx in (-1, 1):
        geo.box((0.07, 0.07, 0.46), (MX + sx * 0.5, MY - 1.17, Z0 + 0.25), (0, 0, 0), ti, 0.006, name="mouthjamb")
    geo.box((1.07, 0.07, 0.07), (MX, MY - 1.17, Z0 + 0.48), (0, 0, 0), ti, 0.006)
    scorch = M.get('metal', kind='steel', rust=0.25, wear=0.8, rough=0.7)
    for k in range(3):
        geo.box((0.34, 0.62, 0.02), (MX - 0.35 + k * 0.35, MY - 1.53, Z0 + 0.01), (0, 0, 0), scorch, 0.004,
                name="apron")
    geo.box((1.0, 1.0, 0.06), (MX, MY + 0.05, Z0 + 0.53), (0, 0, 0), ti, 0.01, name="ring")
    geo.cyl(0.42, 0.04, (MX, MY + 0.05, Z0 + 0.57), (0, 0, 0), hole(), segs=32)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        cx_, cy_ = MX + 0.44 * math.cos(a), MY + 0.05 + 0.44 * math.sin(a)
        geo.box((0.12, 0.12, 0.2), (cx_, cy_, Z0 + 0.66), (0, 0, a), hazard(), 0.012, name="clamp")
    # the rocket: two stages + fairing (thin, full height)
    RX, RY, R = MX, MY + 0.05, 0.36
    z = Z0 + 0.58
    geo.cyl(R * 0.9, 0.16, (RX, RY, z + 0.06), (0, 0, 0), comp, segs=32, r2=R, name="skirt")
    z += 0.14
    s1 = 3.6
    geo.cyl(R, s1, (RX, RY, z + s1 / 2), (0, 0, 0), cer, segs=40, bev=0.004, name="stage1")
    for zz in (z + 0.5, z + 2.4):
        geo.cyl(R * 1.004, 0.22, (RX, RY, zz), (0, 0, 0), comp, segs=40, name="band")
    geo.box((0.05, 0.02, 0.9), (RX - 0.22, RY - R + 0.03, z + 1.4), (0, 0, 0.0), strip, 0.0, name="rstrip")
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        verts = [(0, 0, 0), (0.28, 0, 0), (0.0, 0, 0.55)]
        f = geo.mesh(verts, [(0, 1, 2)], (RX + R * 0.95 * math.cos(a), RY + R * 0.95 * math.sin(a), z), (0, 0, a),
                     comp, "fin")
        geo.solidify(f, 0.03, 0)
    z += s1
    geo.cyl(R, 0.3, (RX, RY, z + 0.15), (0, 0, 0), foil, segs=40, name="interstage")
    z += 0.3
    s2 = 1.7
    geo.cyl(R * 0.96, s2, (RX, RY, z + s2 / 2), (0, 0, 0), cer, segs=40, name="stage2")
    geo.cyl(R * 0.965, 0.12, (RX, RY, z + 0.3), (0, 0, 0), comp, segs=40)
    z += s2
    prof = [(R * 0.97, 0.0), (R * 0.97, 0.35), (R * 0.85, 0.75), (R * 0.6, 1.05), (R * 0.3, 1.25), (0.02, 1.36),
            (0.0, 1.36)]
    kit.lathe([(0.0, 0.0)] + prof, 40, cer, (RX, RY, z), name="fairing")
    top = z + 1.36
    # service tower with swing arms + lightning mast (thin)
    TXs, TYs = RX - 0.95, RY + 0.28
    tg = geo.group("tower", (TXs, TYs, Z0 + 0.5), (0, 0, 0))
    with geo.under(tg):
        lattice(0.32, 0.32, 0.0, top - Z0 - 0.3, tuple(k / 14 for k in range(1, 14)), ti, 0.045)
        for zl in (1.4, 3.0, 4.6, 5.7):
            geo.box((0.72, 0.72, 0.03), (0, 0, zl), (0, 0, 0), comp, 0.004, name="deck")
        geo.box((0.5, 0.5, 0.25), (0, 0, top - Z0 - 0.3 + 0.13), (0, 0, 0), cer, 0.01, name="cab")
        geo.cyl(0.02, 1.2, (0, 0, top - Z0 - 0.3 + 0.8), (0, 0, 0), ti, segs=8, name="lightningmast")
    for zl in (1.4, 3.0, 4.6, 5.7):
        zz = Z0 + 0.5 + zl
        kit.beam((TXs + 0.3, TYs, zz + 0.1), (RX - R - 0.02, RY + 0.05, zz + 0.12), 0.09, 0.12, ti, 0.008,
                 name="swingarm")
        geo.tube([(TXs + 0.3, TYs - 0.04, zz + 0.06), (RX - R + 0.02, RY - 0.02, zz + 0.04)], 0.018, foil, "umbilical",
                 res=1, bevel_res=2)
        tl = lamp(TXs + 0.32, TYs - 0.33, zz + 0.04, 'ok', 'U', 0.02)
    # propellant spheres (east) + piping to the mount
    for (sx, sy) in ((2.55, -0.25), (2.55, -1.75)):
        sphere_tank(sx, sy, 0.55, 0.9, cer)
        geo.box((0.06, 0.012, 0.3), (sx - 0.2, sy - 0.56, 0.95), (0, 0, 0), strip, 0.0)
    geo.pipe([(2.0, -0.25, 0.5), (1.6, -0.25, 0.5), (1.6, MY + 0.05, 0.5), (MX + 1.15, MY + 0.05, 0.5)], 0.06, foil,
             flange_mat=ti)
    geo.pipe([(2.0, -1.75, 0.4), (1.7, -1.75, 0.4), (1.7, MY - 0.3, 0.4), (MX + 1.15, MY - 0.3, 0.4)], 0.06, ti,
             flange_mat=ti)
    # water tower for sound suppression (back left, thin)
    tank(-2.6, 0.6, 0.36, 0.5, cer, z0=Z0 + 1.6, roof='dome', bands=0)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        kit.beam((-2.6 + 0.5 * math.cos(a), 0.6 + 0.5 * math.sin(a), Z0), (-2.6 + 0.28 * math.cos(a),
                                                                          0.6 + 0.28 * math.sin(a), Z0 + 1.62),
                 0.05, 0.05, ti, 0.004)
    geo.pipe([(-2.6, 0.6, Z0 + 1.6), (-2.6, 0.6, Z0 + 0.2), (MX - 1.15, 0.6, Z0 + 0.2), (MX - 1.15, MY + 0.3,
                                                                                         Z0 + 0.2)],
             0.05, ti, flange_mat=ti)
    # control bunker with the era IV mark strip (front left)
    geo.box((1.0, 0.7, 0.4), (-2.6, -2.7, Z0 + 0.2), (0, 0, 0), conc('concrete', ties=1.0), 0.03, name="bunker")
    geo.uvsphere(0.5, (-2.6, -2.7, Z0 + 0.38), conc('concrete'), 24, 8, scale=(1.0, 0.7, 0.35), cut_below=0.0)
    geo.box((0.5, 0.03, 0.1), (-2.5, -3.06, Z0 + 0.22), (0, 0, 0), M.get('glass', tint='2E4446'), 0.0)
    kit.mark(ctx, -2.85, -3.06, Z0 + 0.1, size=0.3)
    dish = geo.group("dish", (-1.8, -2.9, Z0), (0, 0, 0))
    with geo.under(dish):
        geo.cyl(0.03, 0.4, (0, 0, 0.2), (0, 0, 0), ti, segs=10)
        geo.uvsphere(0.22, (0, 0, 0.45), cer, 24, 8, scale=(1, 1, 0.3), rot=(0.9, 0, 0.5), cut_below=0.0)
    vent = (RX + R * 0.7, RY - R * 0.5, Z0 + 0.72 + s1 + 0.2)
    # the rig's key sun only grazes the pad from this height: deepen the rocket's and tower's cast shade on the
    # mount top and the pad (decals in the true shadow footprint, so it reads at game scale)
    zb, zf = Z0 + 0.58, z
    rprof = [(zb, R), (zf, R * 0.97), (zf + 0.35, R * 0.97), (zf + 0.75, R * 0.85), (zf + 1.05, R * 0.6),
             (zf + 1.25, R * 0.3), (top, 0.03)]
    tprof = [(Z0 + 0.5, 0.2), (top - 0.3, 0.2), (top - 0.17, 0.26)]
    mount_r = (MX - 1.15, MY - 1.15, MX + 1.15, MY + 1.15)
    pad_r = [(MX + 1.15, -3.45, 3.45, 3.45), (-3.45, -3.45, MX + 1.15, MY - 1.15)]
    for prof, cx, cy, amt in ((rprof, RX, RY, 0.5), (tprof, TXs, TYs, 0.28)):
        cast_shade(prof, cx, cy, Z0 + 0.5, [mount_r], amt)
        cast_shade(prof, cx, cy, Z0, pad_r, amt)

    def anim(i, n):
        set_emit([strip, tl], 1.0)

    def idle():
        set_emit([strip], 0.15)
        set_emit([tl], 0.05)

    return dict(anim=anim, idle=idle, emit=[(vent[0], vent[1], vent[2], "vent_vapour"),
                                            (RX, RY - R, Z0 + 0.72 + s1 + s2 * 0.5, "vent_vapour"),
                                            (MX, MY - 1.25, Z0 + 0.3, "steam")])
