"""Rocket tiers 1-6 (art/REQUESTS.md section 14) on the flat-view rig, the layout of rocket_firstlight (b_voyage):

  rocket_<tier>        side-on, rows pad / ignite / climb (the Warpship adds `warp`: the ring spun up), 4 frames
                       each. Anchor = the feet (where the rocket stands); `bodyPx` = feet to nose tip in sheet px:
                       scale = (rocket height on screen) / bodyPx. All tiers are drawn about 400 px tall (ppu varies).
  rocket_<tier>_rear   from behind, 4-frame glow (the Warpship: 8-frame ring pulse). Anchor = the body axis;
                       `bodyRadiusPx` = the hull radius in sheet px.
Colours: voyages.json ROCKETS shell / trim / glow. Original designs (era IV alloys); Lane objects float LIFT up."""
import math
import random

from . import geo, kit
from . import mat as M
from .registry import building
from .b_arc4 import F, glow, lattice, set_emit
from .b_combat import rod, show
from .b_voyage import LIFT, puff

BODY_PX = 400.0
REAR_TILT = 0.12                         # rear views: the nose leans away and up a little, so the hull and wings read
_STATE = {"rear": False}                 # rear views fly with the landing legs stowed


# =============================================================================================== parts
def shell(c):
    return M.get('ceramic', tone=c, seams=0.35, dust=0.03)


def trim_m(c):
    return M.get('plain', color=c, rough=0.32, metal=0.65)


def ti():
    return M.get('metal', kind='titanium', rust=0.0, wear=0.2, rough=0.4)


def dark():
    return M.get('plain', color='2B2E34', rough=0.5)


def win():
    return M.get('plain', color='24324F', rough=0.12, metal=0.3)


def plume_m(core, mid, tip, strength=1.15):
    return M.get('vy_plume', core=core, mid=mid, tip=tip, strength=strength)


def bell(x, r_exit, top, glow_mat, z_exit=0.12, mat=None, y=0.0, name="bell"):
    """Engine bell (exit at z_exit, throat at `top`) with an inner glow lining."""
    mat = mat or M.get('metal', kind='bronze', rust=0.05, wear=0.3, rough=0.35)
    L = top - z_exit
    prof = [(r_exit * 0.4, top), (r_exit * 0.53, top - 0.2 * L), (r_exit * 0.73, top - 0.48 * L),
            (r_exit * 0.93, top - 0.8 * L), (r_exit, z_exit)]
    ob = kit.lathe(list(reversed(prof)), 32, mat, (x, y, 0), close=False, name=name)
    geo.solidify(ob, 0.018, 1.0)
    kit.lathe([(r * 0.93, z + 0.004) for r, z in reversed(prof)], 32, glow_mat, (x, y, 0), close=False,
              name=name + "_in")
    kit.lathe([(0.0, top - 0.03), (r_exit * 0.42, top - 0.03), (r_exit * 0.42, top + 0.01), (0.0, top + 0.01)], 16,
              dark(), (x, y, 0), name=name + "_throat")


def plume_mesh(x, z_exit, length, rb, mat, name="plume", core=False, y=0.0):
    pts = []
    for k in range(14, -1, -1):
        t = k / 14
        r = rb * (0.92 + 0.5 * t) * (1 - t) ** 0.55 if not core else rb * 0.55 * (1 - t) ** 0.8
        pts.append((max(r, 0.0), z_exit - 0.01 - t * length))
    return kit.lathe(pts, 28, mat, (x, y, 0), name=name)


def ogive(R, z0, L, mat, segs=48):
    pts = [(R * (1 - t) ** 0.62, z0 + L * t) for t in [k / 10 for k in range(11)]]
    kit.lathe([(0.0, z0)] + pts, segs, mat, name="nose")


def band(R, z, mat, h=0.06):
    geo.cyl(R + 0.012, h, (0, 0, z), (0, 0, 0), mat, segs=48, bev=0.004, name="band")


def tube(R, z0, z1, mat, segs=48, name="tank"):
    geo.cyl(R, z1 - z0, (0, 0, (z0 + z1) / 2), (0, 0, 0), mat, segs=segs, name=name)


def legs(n, r0, z0, foot_r, mat, az0=math.pi / 4):
    """Landing legs from the hull (radius r0, height z0) to feet on the ground (radius foot_r, z 0)."""
    if _STATE["rear"]:
        return
    for k in range(n):
        a = az0 + 2 * math.pi * k / n
        c, s = math.cos(a), math.sin(a)
        rod((r0 * c, r0 * s, z0), (foot_r * c, foot_r * s, 0.05), 0.028, mat, segs=8)
        rod((r0 * c, r0 * s, z0 * 0.45), (foot_r * 0.8 * c, foot_r * 0.8 * s, 0.1), 0.018, mat, segs=8)
        geo.cyl(0.08, 0.04, (foot_r * c, foot_r * s, 0.02), (0, 0, 0), mat, segs=16, name="foot")


def fins(n, poly, t, mat, tipm=None, az0=0.0):
    for q in range(n):
        az = az0 + q * 2 * math.pi / n
        loc = (-math.sin(az) * t / 2, math.cos(az) * t / 2, 0)
        geo.prism(poly, t, loc, (math.pi / 2, 0, az), mat, 0.008, name="fin")
        if tipm is not None:
            x1, z1 = poly[1]
            x2, z2 = poly[2]
            geo.box((0.035, 0.035, z2 - z1), (math.cos(az) * x1 * 0.99, math.sin(az) * x1 * 0.99, (z1 + z2) / 2),
                    (0, 0, az), tipm, 0.006, name="fin_tip")


def panel(x0, x1, z0, z1, mat, rib, az=0.0, ribs=6, name="panel"):
    """A flat radial panel (radiator / solar wing) in the plane through the axis at azimuth az, ribbed."""
    c, s = math.cos(az), math.sin(az)
    xm = (x0 + x1) / 2
    geo.box((x1 - x0, 0.025, z1 - z0), (c * xm, s * xm, (z0 + z1) / 2), (0, 0, az), mat, 0.006, name=name)
    for k in range(ribs + 1):
        xr = x0 + (x1 - x0) * k / ribs
        geo.box((0.02, 0.04, z1 - z0), (c * xr, s * xr, (z0 + z1) / 2), (0, 0, az), rib, 0.004, name="rib")
    geo.box((x1 - x0, 0.04, 0.025), (c * xm, s * xm, z1), (0, 0, az), rib, 0.004, name="rib")
    geo.box((x1 - x0, 0.04, 0.025), (c * xm, s * xm, z0), (0, 0, az), rib, 0.004, name="rib")


def windows(R, z, n, mat, frame, a0=-math.pi / 2, spread=0.9, r=0.055):
    for k in range(n):
        a = a0 + spread * (k - (n - 1) / 2) / max(1, n - 1)
        geo.cyl(r, 0.03, (R * math.cos(a), R * math.sin(a), z), (math.pi / 2, 0, a + math.pi / 2), mat, segs=16,
                name="window")
        geo.torus(r + 0.008, 0.01, (R * math.cos(a) * 1.005, R * math.sin(a) * 1.005, z),
                  (math.pi / 2, 0, a + math.pi / 2), frame, 20, 6)


# =============================================================================================== the tiers
def pathfinder(c, gl):
    """Tier 1, methalox: white hull, orange bands and a racing stripe, two swept fins, one bell, a hammerhead
    fairing with the crew porthole."""
    R = 0.36
    sh, tr = shell(c["shell"]), trim_m(c["trim"])
    bell(0.0, 0.27, 0.48, gl)
    kit.lathe([(0.0, 0.34), (0.43, 0.34), (0.43, 0.4), (R, 0.64), (0.0, 0.64)], 40, sh, name="skirt")
    tube(R, 0.64, 4.5, sh)
    geo.cyl(R + 0.008, 0.16, (0, 0, 2.55), (0, 0, 0), dark(), segs=48, name="interstage")
    for z in (0.66, 4.48):
        band(R, z, tr)
    geo.box((0.07, 0.008, 1.7), (0, -R - 0.004, 1.55), (0, 0, 0), tr, 0.0, name="stripe")
    kit.lathe([(0.0, 4.5), (R, 4.5), (0.41, 4.72), (0.41, 5.62), (0.0, 5.62)], 48, sh, name="fairing")
    band(0.41, 5.6, tr, 0.05)
    ogive(0.41, 5.62, 0.98, sh)
    windows(0.41, 5.1, 1, win(), tr, r=0.07)
    fins(2, [(0.72, 0.0), (0.86, 0.0), (0.86, 0.48), (R - 0.02, 1.4), (R - 0.02, 0.42)], 0.05,
         M.get('metal', kind='titanium', rust=0.0, wear=0.2, rough=0.4, paint='5A6170'), tr)
    legs(2, R, 0.9, 0.62, ti(), az0=math.pi / 2)
    return dict(H=6.6, R=R, bells=[(0.0, 0.27)])


def torchbearer(c, gl):
    """Tier 2, nuclear thermal: a long bell under the reactor housing, a shadow shield, two ribbed radiator panels
    along the lower body, the hydrogen tank and a crew module with a window row."""
    R = 0.4
    sh, tr = shell(c["shell"]), trim_m(c["trim"])
    bell(0.0, 0.3, 1.25, gl, mat=M.get('metal', kind='steel', rust=0.0, wear=0.25, rough=0.3))
    tube(0.33, 1.25, 2.9, shell('B6BCC4'), name="reactor")
    for z in (1.3, 2.1, 2.85):
        band(0.33, z, tr, 0.05)
    kit.lathe([(0.0, 2.9), (0.47, 2.94), (0.47, 3.04), (0.0, 3.08)], 40, dark(), name="shield")
    tube(R, 3.08, 5.25, sh)
    for z in (3.12, 4.2, 5.2):
        band(R, z, tr)
    tube(0.36, 5.25, 6.15, shell('C9CED4'), name="crew")
    windows(0.36, 5.7, 3, win(), tr)
    ogive(0.36, 6.15, 0.85, sh)
    rad = M.get('plain', color='7E8899', rough=0.45, metal=0.55)
    rib = M.get('plain', color='5A6270', rough=0.5, metal=0.5)
    for az in (0.0, math.pi):
        panel(0.36, 1.0, 1.4, 2.75, rad, rib, az, ribs=5, name="radiator")
    legs(4, 0.33, 1.2, 0.85, ti())
    return dict(H=7.0, R=R, bells=[(0.0, 0.3)])


def longwind(c, gl):
    """Tier 3, solar-electric ion: a slender hull, two tall solar wings on short booms (tips ~4.8 hull radii out, so
    the rear view does not cover the lane), three gridded ion thrusters."""
    R = 0.26
    sh, tr = shell(c["shell"]), trim_m(c["trim"])
    kit.lathe([(0.0, 0.42), (0.34, 0.42), (0.34, 0.5), (0.3, 1.4), (0.0, 1.4)], 40, sh, name="service")
    band(0.3, 1.38, tr, 0.05)
    for x in (-0.17, 0.0, 0.17):
        geo.cyl(0.085, 0.16, (x, 0, 0.36), (0, 0, 0), M.get('metal', kind='steel', rust=0.0, wear=0.2), segs=24,
                name="thruster")
        geo.cyl(0.07, 0.01, (x, 0, 0.275), (0, 0, 0), gl, segs=24, bev=0, name="grid")
    tube(R, 1.4, 6.4, sh)
    for z in (2.2, 3.8, 5.4):
        band(R, z, tr, 0.04)
    windows(R, 5.9, 1, win(), tr, r=0.06)
    ogive(R, 6.4, 0.85, sh)
    cells = M.get('plain', color='1E2A44', rough=0.18, metal=0.4)
    frame = trim_m(c["trim"])
    for az in (0.0, math.pi):
        cc = math.cos(az)
        for z in (3.2, 4.3):
            rod((cc * R, 0, z), (cc * 0.42, 0, z), 0.025, ti(), segs=8)
        panel(0.42, 1.25, 2.7, 4.8, cells, frame, az, ribs=4, name="wing")
    legs(3, 0.3, 1.0, 0.7, ti(), az0=math.pi / 2)
    return dict(H=7.25, R=R, bells=[(-0.17, 0.07), (0.0, 0.07), (0.17, 0.07)], z_exit=0.27)


def stormglass(c, gl):
    """Tier 4, magnetoplasma: an open magnetic nozzle ringed by four field coils on stays, violet trim, a crew
    section with a window row, small radiators."""
    R = 0.4
    sh, tr = shell(c["shell"]), trim_m(c["trim"])
    coil = M.get('metal', kind='copper', rust=0.0, wear=0.15, rough=0.3)
    kit.lathe([(0.26, 0.15), (0.3, 0.15), (0.3, 1.3), (0.26, 1.3)], 40, M.get('metal', kind='steel', rust=0.0),
              close=False, name="nozzle")
    kit.lathe([(0.0, 1.2), (0.25, 1.2), (0.25, 1.26), (0.0, 1.26)], 24, gl, name="plasma_disc")
    for k, z in enumerate((0.3, 0.6, 0.9, 1.2)):
        geo.torus(0.37, 0.065, (0, 0, z), (0, 0, 0), coil, 32, 10)
        geo.torus(0.37, 0.03, (0, 0, z), (0, 0, 0), tr, 32, 6)
    for k in range(3):
        a = math.pi / 2 + 2 * math.pi * k / 3
        rod((R * math.cos(a), R * math.sin(a), 1.4), (0.43 * math.cos(a), 0.43 * math.sin(a), 0.3), 0.025, ti(),
            segs=8)
    kit.lathe([(0.0, 1.3), (0.3, 1.3), (R, 1.55), (0.0, 1.55)], 40, sh, name="aft")
    tube(R, 1.55, 4.8, sh)
    for z in (1.58, 3.2, 4.78):
        band(R, z, tr)
    tube(0.37, 4.8, 5.95, shell('BCC2CC'), name="crew")
    windows(0.37, 5.35, 4, win(), tr, spread=1.2)
    ogive(0.37, 5.95, 0.95, sh)
    rad = M.get('plain', color='5A6170', rough=0.45, metal=0.55)
    for az in (0.0, math.pi):
        panel(0.4, 0.8, 2.1, 3.6, rad, tr, az, ribs=3, name="radiator")
    legs(4, 0.4, 1.5, 0.9, ti())
    return dict(H=6.9, R=R, bells=[(0.0, 0.25)], z_exit=0.15)


def daybreak(c, gl):
    """Tier 5, D-He3 fusion: a broad hull, the gold reactor ring, three bells, two broad gold ribbed radiators."""
    R = 0.5
    sh, tr = shell(c["shell"]), trim_m(c["trim"])
    for x in (-0.31, 0.0, 0.31):
        bell(x, 0.19, 0.52, gl, name=f"bell{x}")
    kit.lathe([(0.0, 0.5), (0.56, 0.5), (0.56, 0.58), (R, 0.85), (0.0, 0.85)], 48, sh, name="thrust")
    geo.torus(0.64, 0.1, (0, 0, 1.15), (0, 0, 0), tr, 48, 12)
    geo.torus(0.64, 0.04, (0, -0.0, 1.15), (0, 0, 0), gl, 48, 6)
    tube(R, 0.85, 5.6, sh)
    for z in (0.88, 2.0, 3.6, 5.58):
        band(R, z, tr)
    tube(0.43, 5.6, 6.45, shell('E6E2D6'), name="crew")
    windows(0.43, 6.0, 4, win(), tr, spread=1.3)
    ogive(0.43, 6.45, 0.95, sh)
    gold = M.get('plain', color='C9A64A', rough=0.3, metal=0.75)
    rib = M.get('plain', color='8E7430', rough=0.4, metal=0.7)
    for az in (0.0, math.pi):
        panel(0.5, 1.75, 1.7, 4.9, gold, rib, az, ribs=6, name="radiator")
    legs(4, 0.5, 1.3, 1.0, ti())
    return dict(H=7.4, R=R, bells=[(-0.31, 0.19), (0.0, 0.19), (0.31, 0.19)])


WARP_Z, WARP_R, WARP_TILT = 3.1, 1.35, 0.26


def warpship(c, gl):
    """Tier 6, the Warpship: a lattice hull between a crew pod and the drive bulb, inside a warp ring on four
    spokes with eight glowing nodes (one material each, so they can pulse)."""
    tr = trim_m(c["trim"])
    sh = shell(c["shell"])
    g = geo.group("hull")
    with geo.under(g):
        lattice(0.22, 0.2, 1.0, 5.1, (0.2, 0.4, 0.6, 0.8), ti(), 0.03)
    kit.lathe([(0.0, 0.2), (0.3, 0.3), (0.38, 0.6), (0.34, 0.95), (0.2, 1.05), (0.0, 1.05)], 40, sh, name="drive")
    kit.lathe([(0.0, 0.14), (0.2, 0.14), (0.2, 0.2), (0.0, 0.2)], 24, gl, name="aperture")
    band(0.36, 0.62, tr, 0.05)
    kit.lathe([(0.0, 5.05), (0.3, 5.1), (0.4, 5.4), (0.4, 5.85), (0.0, 5.85)], 40, sh, name="pod")
    windows(0.4, 5.6, 3, win(), tr)
    ogive(0.4, 5.85, 0.75, sh)
    ring = geo.group("ring", (0, 0, WARP_Z), (WARP_TILT, 0, 0))
    nodes = []
    line = M.get('emit', color='AA6EFF', strength=0.6, label='ringline')
    with geo.under(ring):
        geo.torus(WARP_R, 0.075, (0, 0, 0), (0, 0, 0), tr, 64, 12)
        geo.torus(WARP_R, 0.03, (0, 0, 0.0), (0, 0, 0), line, 64, 6)
        for k in range(4):
            a = math.pi / 4 + k * math.pi / 2
            rod((0.25 * math.cos(a), 0.25 * math.sin(a), 0), (WARP_R * math.cos(a), WARP_R * math.sin(a), 0), 0.025,
                ti(), segs=8)
        for k in range(8):
            a = 2 * math.pi * k / 8
            m = glow('C9A8FF', 1.0, f'node{k}')
            geo.uvsphere(0.12, (WARP_R * math.cos(a), WARP_R * math.sin(a), 0), m, 16, 8, name="node")
            nodes.append(m)
    legs(3, 0.36, 0.7, 0.75, ti(), az0=math.pi / 2)
    return dict(H=6.6, R=0.4, bells=[(0.0, 0.2)], z_exit=0.14, nodes=nodes, ring=ring, line=line)


TIERS = {
    "pathfinder": dict(fn=pathfinder, shell="E9EDF1", trim="E07A2F", glow="FFB14A",
                       plume=("FFF3D6", "FFB14A", "E07A2F"), flame=(1.0, 2.7), thin=1.0, puffs=True, scale=1.0),
    "torchbearer": dict(fn=torchbearer, shell="D9DEE4", trim="3F8FD2", glow="8FD3FF",
                        plume=("F2FBFF", "8FD3FF", "3F8FD2"), flame=(1.2, 3.0), thin=0.6, puffs=True, scale=1.15),
    "longwind": dict(fn=longwind, shell="E2E6EA", trim="5BC0BE", glow="7AF7FF",
                     plume=("F0FFFF", "7AF7FF", "5BC0BE"), flame=(1.6, 3.6), thin=0.5, puffs=False, scale=1.3),
    "stormglass": dict(fn=stormglass, shell="C9CED6", trim="9B6BD6", glow="D2A6FF",
                       plume=("F8F0FF", "D2A6FF", "9B6BD6"), flame=(1.3, 3.0), thin=0.75, puffs=True, scale=1.5),
    "daybreak": dict(fn=daybreak, shell="F1EFE6", trim="E8B931", glow="FFE38A",
                     plume=("FFFBEA", "FFE38A", "E8B931"), flame=(1.6, 3.8), thin=0.8, puffs=True, scale=1.7),
    "warpship": dict(fn=warpship, shell="E2E4EE", trim="AA6EFF", glow="AA6EFF",
                     plume=("F4ECFF", "C9A8FF", "AA6EFF"), flame=(0.8, 1.6), thin=0.7, puffs=False, scale=1.0),
}
def _ppu(tid):
    return round(BODY_PX / {"pathfinder": 6.6, "torchbearer": 7.0, "longwind": 7.25, "stormglass": 6.9,
                            "daybreak": 7.4, "warpship": 6.6}[tid], 2)


def _light(c):
    r, g, b = (int(c[k:k + 2], 16) / 255.0 for k in (0, 2, 4))
    return (r, g, b)


def side_builder(tid):
    T = TIERS[tid]

    def build(ctx):
        row = ctx.variant
        rng = random.Random({"pad": 1, "ignite": 2, "climb": 3, "warp": 4}[row])
        gl = glow(T["glow"], 1.1, f'{tid}_bell')
        info = T["fn"](T, gl)
        z_exit = info.get("z_exit", 0.12)
        pm = plume_m(*T["plume"])
        core = plume_m(T["plume"][0], T["plume"][0], T["plume"][1], 1.2)
        sets, lights = [], []
        for i in range(4):
            g = geo.group(f"fx{i}")
            ph = i / 4.0
            with geo.under(g):
                if row == "pad":
                    for k in range(6):
                        s = (k + ph) / 6.0
                        side = 1 if k % 2 else -1
                        _puffs([(side * (0.4 + 0.7 * s), -0.15, 0.08 + 0.03 * s, 0.11 + 0.11 * s)],
                               puff('EEEDEA', 'A9A69F', 0.5 * (1 - s)))
                else:
                    fl = T["flame"][0 if row == "ignite" else 1] * (1.0 + 0.07 * math.sin(2 * math.pi * ph * 2 + 0.6))
                    if row == "warp":
                        fl *= 0.6
                    for bx, rb in info["bells"]:
                        plume_mesh(bx, z_exit, fl, rb * T["thin"] * (1.0 if row == "ignite" else 0.9), pm)
                        plume_mesh(bx, z_exit, fl * 0.4, rb * T["thin"], core, "core", core=True)
                    if row == "ignite" and T["puffs"]:
                        grow = 0.75 + 0.25 * ph
                        for k in range(7):
                            for side in (-1, 1):
                                x = side * (0.4 + 0.3 * k) * grow
                                _puffs([(x + rng.uniform(-0.05, 0.05), rng.uniform(-0.35, 0.1),
                                         0.12 + 0.05 * k + rng.uniform(0, 0.06), (0.2 + 0.06 * k) * grow)],
                                       puff('E4E1DA', '8E8A84', 0.9 - 0.07 * k))
                    elif row == "climb" and T["puffs"]:
                        for k in range(6):
                            s = (k + ph) / 6.0
                            _puffs([(rng.uniform(-0.08, 0.08), rng.uniform(-0.05, 0.05), -fl * 0.88 - 1.1 * s,
                                     0.18 + 0.2 * s)], puff('D6D2CA', '8E8A84', 0.6 * (1 - s)))
            sets.append(g)
            if row != "pad":
                lights.append(kit.point_light((0, -0.8, -0.35), 6.0 + 1.5 * math.sin(i * 1.9), _light(T["glow"]), 0.3,
                                              f"flame{i}"))
        nodes = info.get("nodes", [])
        hm = None
        if row == "warp":
            hm = M.get('vy_halo', color='B98AFF', strength=1.0, power=1.1)
            with geo.under(info["ring"]):
                geo.torus(WARP_R, 0.3, (0, 0, 0), (0, 0, 0), hm, 64, 12)

        def anim(i, n):
            for k, g in enumerate(sets):
                show(g, k == i)
            for k, lt in enumerate(lights):
                lt.hide_render = k != i
            if nodes:
                base = {"pad": 0.35, "ignite": 0.6, "climb": 0.7, "warp": 1.15}[row]
                for k, m in enumerate(nodes):
                    # a pulse running round the ring: two nodes per frame lit brightest
                    d = (k - 2 * i) % 8
                    set_emit([m], base * (1.0 if d in (0, 1) else 0.5))
                set_emit([info["line"]], {"pad": 0.6, "ignite": 1.0, "climb": 1.2, "warp": 2.0}[row])
            if hm is not None:
                set_emit([hm], 0.8 + 0.2 * math.sin(2 * math.pi * i / n))
        return dict(anim=anim)
    return build


def _puffs(specs, mat):
    for (x, y, z, r) in specs:
        geo.uvsphere(r, (x, y, z), mat, 16, 8, scale=(1.0, 1.0, 0.85), name="puff")


def rear_builder(tid):
    T = TIERS[tid]

    def build(ctx):
        n = 8 if tid == "warpship" else 4
        outer = geo.group("rear", (0, 0, LIFT), (-math.pi / 2 + REAR_TILT, 0, 0))
        plumes = []
        with geo.under(outer):
            inner = geo.group("roll", (0, 0, 0), (0, 0, 0.0))      # panels / wings / fins level
            with geo.under(inner):
                gl = glow(T["glow"], 1.1, f'{tid}_rear_bell')
                _STATE["rear"] = True
                try:
                    info = T["fn"](T, gl)
                finally:
                    _STATE["rear"] = False
                z_exit = info.get("z_exit", 0.12)
                for k in range(4):
                    g = geo.group(f"glow{k}")
                    with geo.under(g):
                        for bx, rb in info["bells"]:
                            plume_mesh(bx, z_exit, 0.35 + 0.06 * math.sin(k * 1.7), rb * 0.9 * T["thin"],
                                       plume_m(*T["plume"]))
                            geo.cyl(rb * (1.12 + 0.08 * math.sin(k * 2.3)), 0.002, (bx, 0, z_exit - 0.06), (0, 0, 0),
                                    M.get('vy_halo', color=T["glow"], strength=round(0.9 + 0.1 * math.sin(k * 2.3), 2),
                                          power=2.6), segs=32, bev=0, name="halo")
                    plumes.append(g)
        nodes = info.get("nodes", [])

        def anim(i, nn):
            for k, g in enumerate(plumes):
                show(g, k == i % 4)
            set_emit([gl], 0.85 + 0.15 * math.sin(2 * math.pi * i / nn))
            for k, m in enumerate(nodes):
                d = (k - i) % 8
                set_emit([m], 1.2 if d == 0 else 0.8 if d in (1, 7) else 0.4)
            if "line" in info:
                set_emit([info["line"]], 1.6 + 0.4 * math.sin(2 * math.pi * i / nn))
        return dict(anim=anim, anchor=(0, 0, LIFT))
    return build


for _tid, _T in TIERS.items():
    _rows = ["pad", "ignite", "climb"] + (["warp"] if _tid == "warpship" else [])
    _p = _ppu(_tid)
    building(f"rocket_{_tid}", frames=F(4), fps=8, variants=_rows, size=(1, 1), h=1.0, kind="vessel", group="voyage",
             pad=8, shadow=False, rig="view",
             meta={"view": "side", "ppu": _p, "bodyPx": BODY_PX, "tierScale": _T["scale"],
                   "use": "anchor = the feet; scale = (rocket height on screen) / bodyPx"})(side_builder(_tid))
    _rp = {"pathfinder": 120, "torchbearer": 100, "longwind": 110, "stormglass": 100, "daybreak": 70,
           "warpship": 64}[_tid]
    building(f"rocket_{_tid}_rear", frames=8 if _tid == "warpship" else F(4), fps=10, size=(1, 1), h=1.0,
             kind="vessel", group="voyage", pad=8, shadow=False, rig="view",
             meta={"view": "side", "world": "space", "ppu": _rp,
                   "bodyRadiusPx": round({"pathfinder": 0.36, "torchbearer": 0.4, "longwind": 0.26, "stormglass": 0.4,
                                          "daybreak": 0.5, "warpship": 0.4}[_tid] * _rp, 1),
                   "noseTilt": REAR_TILT,
                   "use": "anchor = the engine end of the body axis (the nose leans away and up by noseTilt rad); "
                          "scale so bodyRadiusPx matches the hull radius on screen"})(
        rear_builder(_tid))
