"""The Versus raid arena (art/REQUESTS.md 17): the raid ring's marker posts, the raiders' drop pod, the vault parts
laid over the defender's storehouses and the defender's Sentry Drones. Original designs.

  raid_ring     fx/     a raiders' boundary post (6 x 6 studs): a tripod stake, a mast with red-brown bands, a caged
                        red lamp (#E05A4A); 8 frames, one slow pulse of the lamp; points.light = the lamp
  drop_pod      fx/     the raiders' landing pod (36 x 36 studs) on its scorch: an octagonal base, four hull petals
                        hinged on its long sides, four landing legs on the corners, crash seats round a beacon mast;
                        one row, anims open 0-7 (one-shot: the petals fold down), steam 8-15 (loop: the vents glow,
                        `emit` = the four vents for runtime steam), idle 16-23 (loop: cooled, the beacon blinks)
  vault_core    fx/     the vault parts over the REAL storehouse sprite: the storehouse is built as a holdout, so the
  vault                 parts come out with exactly the holes where the storehouse hides them and line up with its
                        sheet at the same anchor (draw the storehouse, then this frame at the same point). An iron
                        gate in the doorway, the amber core (#F5B041) on its stand behind it, a seal, iron corner
                        straps; the core vault adds a beacon lantern on the roof. Anims idle 0-7 (loop: the core
                        breathes), hit 8-11 (one-shot: the core flares, the gate shakes), breached 12-15 (one-shot,
                        hold the last frame: the gate blown open, the core shattered and dark); points.core
  sentry_drone  units/  the defender's guard drone (3 x 3 studs): slate hull, defender-blue (#4A8FE0) armour and
                        lights, twin ducted fans, twin guns under the nose; 8 facings, b_combat FULL layout + fly
"""
import math
import os

import bpy

from . import geo
from . import kit
from . import mat as M
from . import registry
from . import specs
from .b_arc4 import glow, set_emit
from .b_combat import FULL, SEQ, _rotor, ball, facing_root, move, pick, piv, reset, rod, show, turn, unit
from .b_orrery import flyer_pose
from .registry import building

TAU = 2 * math.pi
_SELF = os.path.abspath(__file__)     # helpers live here: a hash dep of the builders that use them
RAIDER_RED = 'E05A4A'       # the raiders' team light
TRIM = '8E3B2E'             # red-brown trim
AMBER = 'F5B041'            # the vault core light
DEF_BLUE = '4A8FE0'         # the defenders' team colour


def _trim(wear=0.4):
    return M.get('paint', color=TRIM, wear=wear)


def _ease_out(p):
    p = max(0.0, min(1.0, p))
    return 1 - (1 - p) ** 3


# ================================================================================================ raid ring post
@building("raid_ring", frames=8, fps=4, size=(1.5, 1.5), h=1.9, kind="fx", group="fx", pad=8, samples=64,
          meta={"use": "the raid ring's marker posts (every 40 studs on the ring): loop the frames (one slow pulse); "
                       "points.light = the lamp, for a runtime glow"})
def raid_ring(ctx):
    steel = M.get('metal', kind='iron', rust=0.3, wear=0.5)
    dark = M.get('metal', kind='dark', rust=0.15, wear=0.3)
    lamp = glow(RAIDER_RED, 1.4, 'ring_lamp')
    kit.ground_patch(0.0, 0.0, 0.62, color='4A423A', edge=0.5, ash=0.6, seed=3)
    hub = (0.0, 0.0, 0.5)
    for k in range(3):
        a = math.pi / 2 + 0.35 + k * TAU / 3
        foot = (0.56 * math.cos(a), 0.56 * math.sin(a), 0.03)
        rod(foot, hub, 0.03, dark, segs=8)
        geo.cyl(0.07, 0.04, (foot[0], foot[1], 0.02), (0, 0, 0), dark, segs=10)
    rod((0, 0, 0.0), (0, 0, 1.44), 0.05, steel, segs=12)
    geo.cyl(0.075, 0.09, (0, 0, 0.5), (0, 0, 0), dark, segs=12, name="collar")
    for z in (0.8, 1.08):
        geo.cyl(0.058, 0.09, (0, 0, z), (0, 0, 0), _trim(), segs=12, name="band")
    # the lamp: a ring, the red lens in a four-bar cage, a cap and a short whip aerial
    geo.cyl(0.1, 0.035, (0, 0, 1.44), (0, 0, 0), dark, segs=14, name="lampbase")
    geo.cyl(0.066, 0.17, (0, 0, 1.545), (0, 0, 0), lamp, segs=16, name="lens")
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        rod((0.088 * math.cos(a), 0.088 * math.sin(a), 1.45), (0.088 * math.cos(a), 0.088 * math.sin(a), 1.65),
            0.009, dark, segs=5)
    geo.cyl(0.1, 0.035, (0, 0, 1.655), (0, 0, 0), dark, segs=14, name="cap")
    rod((0.03, 0, 1.67), (0.05, 0, 1.9), 0.006, dark, segs=5)

    def anim(i, n):
        set_emit([lamp], 0.3 + 0.7 * (0.5 + 0.5 * math.cos(TAU * i / n)))
    return dict(anim=anim, points={"light": (0.0, 0.0, 1.545)})


# ================================================================================================ drop pod
POD_ANIMS = {"open": [0, 7], "steam": [8, 15], "idle": [16, 23]}
R_FLAT, R_HALF = 1.45, 1.16          # base octagon: long flats (petal hinges) at 1.45, half their length 1.16
ZD = 0.42                            # deck height
PET_H = 2.55                         # petal height when closed
PET_T = 0.06                         # petal shell thickness


def _petal_pt(u, v, d0, thick=0.0):
    """Closed petal surface in hinge space (x radial out from the hinge line, y along it, z up from the deck):
    a rounded pyramid face; u -1..1 across, v 0..1 up. thick > 0 = the inner liner surface."""
    d = d0 * (1 - v ** 1.7) * (1 + 0.14 * math.sin(math.pi * v))
    d = max(0.02, d - thick)
    bulge = 1 + 0.16 * (1 - u * u) * math.sin(math.pi * min(1.0, v * 1.15)) ** 0.8
    x = d * bulge - d0
    y = u * 0.8 * max(0.02, d0 * (1 - v ** 1.7) * (1 + 0.14 * math.sin(math.pi * v)) - thick)
    return (x, y, v * PET_H)


def _petal_mesh(name, hull, trim, liner):
    """Closed solid petal: outer grid, inner grid, rims. Faces: outer = hull (bottom band trim), inner = liner,
    rims = trim (the petal's outline reads red-brown when it lies open)."""
    NU, NV = 10, 9
    verts, faces, mi = [], [], []

    def idx(s, i, j):
        return s * (NU + 1) * (NV + 1) + j * (NU + 1) + i
    for s, t in ((0, 0.0), (1, PET_T)):
        for j in range(NV + 1):
            v = min(0.985, j / NV)
            for i in range(NU + 1):
                verts.append(_petal_pt(-1 + 2 * i / NU, v, R_FLAT, t))
    for j in range(NV):
        for i in range(NU):
            faces.append((idx(0, i, j), idx(0, i + 1, j), idx(0, i + 1, j + 1), idx(0, i, j + 1)))
            mi.append(1 if j == 0 else 0)
            faces.append((idx(1, i, j), idx(1, i, j + 1), idx(1, i + 1, j + 1), idx(1, i + 1, j)))
            mi.append(2)
    for j in range(NV):          # side rims
        for i in (0, NU):
            faces.append((idx(0, i, j), idx(0, i, j + 1), idx(1, i, j + 1), idx(1, i, j)))
            mi.append(1)
    for i in range(NU):          # bottom (hinge) and top rims
        for j in (0, NV):
            faces.append((idx(0, i, j), idx(1, i, j), idx(1, i + 1, j), idx(0, i + 1, j)))
            mi.append(1)
    ob = geo.mesh(verts, faces, (0, 0, 0), (0, 0, 0), None, name, smooth=True, mats=[hull, trim, liner], mat_idx=mi)
    return geo.smooth_all(ob, 45)


def _open_angle():
    """Petal rotation (about its hinge, outward) at which the open petal's lowest point clears the ground by 0.04."""
    best = math.radians(95)
    for k in range(95, 140):
        th = math.radians(k)
        lo = 1e9
        for j in range(10):
            for u in (-1.0, -0.5, 0.0, 0.5, 1.0):
                x, y, z = _petal_pt(u, j / 9, R_FLAT)
                zz = -x * math.sin(th) + z * math.cos(th) + ZD
                lo = min(lo, zz)
        if lo < 0.04:
            break
        best = th
    return best


@building("drop_pod", frames=24, fps=8, size=(9, 9), h=3.1, kind="fx", group="fx", pad=8, shadow=True,
          shadow_frames=True, samples=64, deps=[_SELF],
          meta={"anims": POD_ANIMS, "loops": ["steam", "idle"],
                "use": "the raiders' drop pod on the ring's south edge (the respawn point): open plays once as the "
                       "raid begins (hold its last frame), steam loops while the raiders wait (draw steam puffs at "
                       "`emit`), idle loops during the fight; drawn under the fighters (they stand on its deck)"})
def drop_pod(ctx):
    hull = M.get('metal', kind='iron', rust=0.22, wear=0.45)
    soot = M.get('metal', kind='dark', rust=0.12, wear=0.35)
    liner = M.get('metal', kind='steel', rust=0.05, paint='4E4A46', wear=0.35)
    deck = M.get('metal', kind='steel', rust=0.08, paint='3A3734', wear=0.5)
    trim = _trim()
    steel = M.get('metal', kind='steel', rust=0.0, wear=0.2)
    beacon = glow(RAIDER_RED, 1.6, 'pod_beacon')
    vent = glow('FF7A2A', 1.2, 'pod_vent')
    seat_pad = M.get('leather', tone='5A3A2E')
    kit.ground_patch(0.0, 0.0, 4.5, color='2E2924', edge=0.45, ash=1.0, noise_amt=0.35, seed=7)
    # the base: an octagon (long flats N/E/S/W carry the petals, short corners carry the legs), trim band, deck
    oct_pts = [(R_FLAT, -R_HALF), (R_FLAT, R_HALF), (R_HALF, R_FLAT), (-R_HALF, R_FLAT), (-R_FLAT, R_HALF),
               (-R_FLAT, -R_HALF), (-R_HALF, -R_FLAT), (R_HALF, -R_FLAT)]
    geo.prism(oct_pts, ZD - 0.08, (0, 0, 0), (0, 0, 0), soot, 0.03, name="base")
    geo.prism([(x * 1.008, y * 1.008) for x, y in oct_pts], 0.08, (0, 0, ZD - 0.08), (0, 0, 0), trim, 0.012,
              name="baseband")
    geo.prism([(x * 0.93, y * 0.93) for x, y in oct_pts], 0.025, (0, 0, ZD), (0, 0, 0), deck, 0.005, name="deck")
    for k in range(16):
        a = k * TAU / 16
        geo.box((0.78, 0.035, 0.022), (0.83 * math.cos(a), 0.83 * math.sin(a), ZD + 0.035), (0, 0, a), soot, 0.004,
                name="rib")
    geo.annulus((0, 0), 1.0, 1.1, 0, TAU, ZD + 0.03, segs=48, mat=trim, name="dropring")
    # the beacon mast in the middle: collars, a caged red beacon
    geo.cyl(0.24, 0.95, (0, 0, ZD + 0.475), (0, 0, 0), liner, segs=18, name="mast")
    for z in (ZD + 0.25, ZD + 0.7):
        geo.torus(0.25, 0.03, (0, 0, z), (0, 0, 0), soot, 20, 6, name="collar")
    geo.cyl(0.17, 0.08, (0, 0, ZD + 0.99), (0, 0, 0), soot, segs=16, name="beaconbase")
    ball(0.11, (0, 0, ZD + 1.1), beacon, segs=14, rings=8)
    for k in range(4):
        a = k * math.pi / 2
        rod((0.13 * math.cos(a), 0.13 * math.sin(a), ZD + 1.02), (0.13 * math.cos(a), 0.13 * math.sin(a), ZD + 1.22),
            0.01, soot, segs=5)
    geo.cyl(0.15, 0.03, (0, 0, ZD + 1.23), (0, 0, 0), soot, segs=14, name="beaconcap")
    # crash seats on the diagonals, facing out
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        g = geo.group("seat", (0.7 * math.cos(a), 0.7 * math.sin(a), ZD + 0.02), (0, 0, a))
        with geo.under(g):
            geo.box((0.3, 0.3, 0.1), (0.04, 0, 0.12), (0, 0, 0), soot, 0.015)
            geo.box((0.26, 0.26, 0.05), (0.05, 0, 0.19), (0, 0, 0), seat_pad, 0.015)
            geo.box((0.07, 0.3, 0.5), (-0.12, 0, 0.36), (0, 0.12, 0), soot, 0.015)
            geo.box((0.03, 0.24, 0.42), (-0.08, 0, 0.38), (0, 0.12, 0), seat_pad, 0.01)
            for sy in (-1, 1):
                geo.box((0.02, 0.04, 0.4), (-0.06, sy * 0.08, 0.36), (0, 0.12, 0), trim, 0.004)
            rod((0.02, 0, 0.0), (0.02, 0, 0.08), 0.04, soot, segs=8)
    # corners: vents (runtime steam) and landing legs (struts, piston, foot pad)
    emit = []
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        ca, sa = math.cos(a), math.sin(a)
        rc = (R_FLAT + R_HALF) / 2 * math.sqrt(2)

        def P(r, z):
            return (r * ca, r * sa, z)
        g = geo.group("vent", P(rc - 0.01, 0.2), (0, 0, a))
        with geo.under(g):
            geo.box((0.04, 0.34, 0.2), (0, 0, 0), (0, 0, 0), soot, 0.01)
            for z in (-0.05, 0.0, 0.05):
                geo.box((0.03, 0.28, 0.022), (0.012, 0, z), (0, 0, 0), vent, 0.004, name="slat")
        emit.append((*P(rc + 0.12, 0.28)[:2], 0.3, "steam"))
        rod(P(rc - 0.15, 0.32), P(3.05, 0.78), 0.06, hull, segs=10)
        rod(P(3.05, 0.78), P(3.85, 0.08), 0.055, hull, segs=10)
        geo.sphere(0.085, P(3.05, 0.78), soot, 2)
        rod(P(rc - 0.25, 0.12), P(2.95, 0.55), 0.035, steel, segs=8)
        rod(P(rc - 0.25, 0.12), P(2.3, 0.37), 0.05, soot, segs=8)
        geo.cyl(0.3, 0.08, P(3.88, 0.04), (0, 0, 0), soot, segs=18, name="foot")
        geo.cyl(0.32, 0.025, P(3.88, 0.09), (0, 0, 0), trim, segs=18, name="footband")
    # the petals on the long flats (E, N, W, S), hinged on the deck edge
    petals = []
    for k in range(4):
        a = k * math.pi / 2
        pv = piv("petal", (R_FLAT * math.cos(a), R_FLAT * math.sin(a), ZD), (0, 0, a))
        with geo.under(pv):
            _petal_mesh("petal", hull, trim, liner)
            # inside: two ribs up the liner, a cross brace, a grab bar
            for u in (-0.45, 0.45):
                pts = [_petal_pt(u, v, R_FLAT, PET_T + 0.025) for v in (0.04, 0.25, 0.45, 0.65, 0.8)]
                geo.tube(pts, 0.03, soot, name="rib")
            pts = [_petal_pt(u, 0.42, R_FLAT, PET_T + 0.025) for u in (-0.8, -0.4, 0.0, 0.4, 0.8)]
            geo.tube(pts, 0.025, soot, name="brace")
            pts = [_petal_pt(u, 0.2, R_FLAT, PET_T + 0.04) for u in (-0.25, 0.0, 0.25)]
            geo.tube(pts, 0.018, steel, name="grab")
        petals.append((pv, a))
    th_open = _open_angle()
    open_curve = [0.0, 0.1, 0.28, 0.5, 0.72, 0.9, 0.98, 1.0]

    def anim(i, n):
        if i < 8:
            th = th_open * open_curve[i]
            v, b = 1.0, 1.0
        elif i < 16:
            th = th_open
            j = i - 8
            v = 0.55 + 0.45 * math.sin(TAU * j / 8)
            b = 1.0 if j < 4 else 0.15
        else:
            th = th_open
            j = i - 16
            v = 0.06
            b = (1.0, 0.7)[j] if j < 2 else 0.12
        for pv, a in petals:
            pv.rotation_euler = (0.0, th, a)
        set_emit([vent], v)
        set_emit([beacon], b)
    return dict(anim=anim, emit=emit, points={"beacon": (0.0, 0.0, ZD + 1.1)})


# ================================================================================================ vault overlays
def _holdout_storehouse(ctx):
    """Build the storehouse exactly as its own sprite does (same seed) and make every part of it a holdout, except
    the black box that fakes its dark interior: the vault parts stand in the doorway in front of that darkness."""
    from .b_logistics import storehouse
    sp = specs.load().get("storehouse", ctx.spec)
    sctx = registry.Ctx("storehouse", ctx.w, ctx.d, ctx.h, sp, "base", ctx.frame)
    before = set(bpy.data.objects)
    storehouse(sctx)
    dark = M.get('plain', color='1C1612', rough=1.0)
    for ob in [o for o in bpy.data.objects if o not in before]:
        if ob.type == 'MESH' and len(ob.data.materials) == 1 and ob.data.materials[0] == dark:
            bpy.data.objects.remove(ob, do_unlink=True)
        elif hasattr(ob, "is_holdout"):
            ob.is_holdout = True


LAMP_W = 4.0


def _vault(ctx, core):
    # the storehouse's numbers (b_logistics.storehouse)
    Y0, eave, ridge, z0 = -0.75, 1.12, 1.82, 0.14
    _holdout_storehouse(ctx)
    iron = M.get('metal', kind='iron', rust=0.25, wear=0.4)
    dark = M.get('metal', kind='dark', rust=0.1, wear=0.3)
    sc = 1.0 if core else 0.75
    core_m = glow(AMBER, 1.25, 'vault_core')
    seal_m = glow(AMBER, 1.1, 'vault_seal')
    beacon_m = glow(AMBER, 1.2, 'vault_beacon')
    dead = M.get('plain', color='4A3418', rough=0.35, metal=0.1)
    # the core on a low stand just behind the gate. The camera sees a point d cells behind the door plane 1.81 d
    # higher, and the eave hides the door above about 0.94: so the core stays low and close to be seen through the bars
    cy = Y0 + 0.13
    hc = 0.165 * sc                                   # the core's half height
    zc = z0 + 0.12 + hc                               # its centre
    geo.cyl(0.1, 0.1, (0, cy, z0 + 0.05), (0, 0, 0), dark, segs=8, name="stand")
    geo.cyl(0.12, 0.03, (0, cy, z0 + 0.105), (0, 0, 0), iron, segs=8, name="cradle")
    for k in range(3):
        a = k * TAU / 3 + 0.3
        rod((0.1 * math.cos(a), cy + 0.1 * math.sin(a), z0 + 0.11), (0.06 * math.cos(a), cy + 0.06 * math.sin(a),
                                                                       zc + 0.02), 0.011, iron, segs=5)
    crystal = piv("crystal", (0, cy, zc))
    with geo.under(crystal):
        geo.uvsphere(0.11 * sc, (0, 0, 0), core_m, segs=6, rings=4, scale=(1.0, 1.0, 1.5), name="core")
    lamp = kit.point_light((0, cy - 0.06, zc + 0.05), power=LAMP_W * sc, color=(1.0, 0.62, 0.2),
                           radius=0.05, name="corelight")
    shards = []
    for k, (sx, sy, sz, rx, ry) in enumerate(((-0.06, 0.02, 0.15, 0.9, 0.3), (0.07, -0.03, 0.14, -0.6, 1.2),
                                              (0.16, -0.12, 0.02, 1.5, 0.2), (-0.2, -0.2, 0.02, 1.4, 2.1))):
        ob = geo.uvsphere(0.05 * sc, (sx, cy + sy, z0 + sz), dead, segs=5, rings=3, scale=(0.7, 0.6, 1.6),
                          rot=(rx, ry, k), name="shard")
        ob.hide_render = True
        shards.append(ob)
    # the gate: two halves of iron bars and bands, hinged on the door posts' inner faces, in the door plane
    gy = Y0 - 0.012
    halves = []
    for sx in (-1, 1):
        h = piv(f"gate{sx}", (sx * 0.405, gy, z0))
        with geo.under(h):
            for k in range(4):
                bx = -sx * (0.05 + k * 0.1)
                rod((bx, 0, 0.02), (bx, 0, 0.92), 0.016, iron, segs=8)
            geo.box((0.035, 0.04, 0.94), (-sx * 0.39, 0, 0.47), (0, 0, 0), dark, 0.008, name="stile")
            geo.box((0.035, 0.04, 0.94), (-sx * 0.015, 0, 0.47), (0, 0, 0), dark, 0.008, name="stile")
            for z in (0.12, 0.5, 0.86):
                geo.box((0.41, 0.03, 0.05), (-sx * 0.2, -0.012, z), (0, 0, 0), dark, 0.008, name="band")
                kit.rivets((-sx * 0.04, -0.03, z), (-sx * 0.37, -0.03, z), 4, 0.009, iron)
            if sx > 0:
                # the seal on the meeting stiles, low (under the core as the camera sees it): an iron disc, an amber
                # ring and a gem
                geo.cyl(0.06 * sc + 0.02, 0.03, (-0.405, -0.04, 0.2), (math.pi / 2, 0, 0), dark, segs=20,
                        name="seal")
                geo.torus(0.04 * sc + 0.01, 0.011, (-0.405, -0.058, 0.2), (math.pi / 2, 0, 0), seal_m, 24, 6,
                          name="sealring")
                ball(0.018 * sc + 0.005, (-0.405, -0.06, 0.2), seal_m, segs=10, rings=6)
        halves.append((h, sx))
    # iron corner straps on the front posts, riveted
    for sx in (-1, 1):
        geo.box((0.07, 0.03, eave - z0 - 0.04), (sx * 1.2, Y0 - 0.06, (eave + z0) / 2), (0, 0, 0), dark, 0.006,
                name="strap")
        kit.rivets((sx * 1.2, Y0 - 0.08, z0 + 0.1), (sx * 1.2, Y0 - 0.08, eave - 0.1), 5, 0.012, iron)
    beacon = None
    if core:
        # the core vault's lantern on the ridge, east of the louvre
        beacon = piv("beacon", (0.34, 0.1, ridge + 0.06))
        with geo.under(beacon):
            rod((0, 0, 0), (0, 0, 0.5), 0.022, dark, segs=8)
            geo.cyl(0.08, 0.03, (0, 0, 0.5), (0, 0, 0), dark, segs=12)
            geo.cyl(0.05, 0.12, (0, 0, 0.58), (0, 0, 0), beacon_m, segs=12, name="lantern")
            for k in range(4):
                a = math.pi / 4 + k * math.pi / 2
                rod((0.07 * math.cos(a), 0.07 * math.sin(a), 0.51), (0.07 * math.cos(a), 0.07 * math.sin(a), 0.66),
                    0.007, dark, segs=4)
            geo.cyl(0.085, 0.03, (0, 0, 0.67), (0, 0, 0), dark, segs=12)

    def light(k):
        set_emit([core_m, seal_m, beacon_m], k)
        lamp.data.energy = LAMP_W * sc * k

    def anim(i, n):
        for h, sx in halves:
            reset(h)
        reset(crystal)
        crystal.hide_render = False
        for ch in crystal.children_recursive:
            ch.hide_render = False
        for ob in shards:
            ob.hide_render = True
        if beacon is not None:
            reset(beacon)
        if i < 8:                                       # idle: the core breathes
            light(0.8 + 0.2 * math.sin(TAU * i / 8))
        elif i < 12:                                    # hit: flare, the gate shakes
            j = i - 8
            light((2.0, 1.55, 1.2, 0.95)[j])
            d = (0.022, -0.016, 0.009, 0.0)[j]
            for h, sx in halves:
                move(h, dx=d, dy=-abs(d) * 0.5)
                turn(h, ry=d * 1.5)
            turn(crystal, ry=d * 2)
        else:                                           # breached: blown open, the core shattered and dark
            p = (i - 11) / 4.0
            e = _ease_out(p)
            light(max(0.0, 1.0 - 1.6 * p) * (0.6 if i == 12 else 1.0))
            for h, sx in halves:
                if sx < 0:
                    turn(h, rz=-1.35 * e, ry=0.18 * e)
                else:
                    turn(h, rx=1.25 * e, rz=0.25 * e)
                    move(h, dy=-0.06 * e)
            crystal.hide_render = True
            for ch in crystal.children_recursive:
                ch.hide_render = True
            for ob in shards:
                ob.hide_render = False
            if beacon is not None:
                turn(beacon, ry=0.55 * e, rx=-0.2 * e)
    return dict(anim=anim, points={"core": (0.0, cy, zc)})


_LOGI = os.path.join(os.path.dirname(os.path.abspath(__file__)), "b_logistics.py")
_VAULT_META = {"anims": {"idle": [0, 7], "hit": [8, 11], "breached": [12, 15]}, "loops": ["idle"], "base": "storehouse",
               "use": "vault parts over the storehouse sprite: draw the storehouse, then this frame at the same anchor "
                      "(the storehouse was a holdout, so the holes match); idle loops, hit plays once after a blow, "
                      "breached plays once and holds; points.core = the amber core (a runtime glow)"}


@building("vault_core", frames=16, fps=8, size=(3, 3), h=2.5, kind="fx", group="fx", pad=10, shadow=False, samples=64,
          deps=[_LOGI, _SELF], meta=_VAULT_META)
def vault_core(ctx):
    return _vault(ctx, True)


@building("vault", frames=16, fps=8, size=(3, 3), h=2.5, kind="fx", group="fx", pad=10, shadow=False, samples=64,
          deps=[_LOGI, _SELF], meta=_VAULT_META)
def vault(ctx):
    return _vault(ctx, False)


# ================================================================================================ sentry drone
@unit("sentry_drone", FULL, size=(0.75, 0.75), h=1.0, fly=True, pad=8)
def sentry_drone(ctx):
    """The defender's guard drone: slate hull with defender-blue armour, a visor eye, twin ducted fans on pylons,
    twin guns under the nose, a tail fin with a blue blinker."""
    table = SEQ[ctx.id].table
    H = 0.78
    hull = M.get('metal', kind='steel', rust=0.02, paint='3E4C60', wear=0.25)
    armour = M.get('metal', kind='steel', rust=0.0, paint=DEF_BLUE, wear=0.2)
    dark = M.get('metal', kind='dark', rust=0.02, wear=0.2)
    blur = M.get('glass', tint='C8CCD2', trans=0.72)
    eye_m = glow('8FC2FF', 1.3, 'sentry_eye')
    lamp_m = glow(DEF_BLUE, 2.0, 'sentry_lamp')
    flash_m = glow('FFE9A8', 2.4, 'sentry_flash')
    rotors = []
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            body = piv("body")
            with geo.under(body):
                ball(0.13, (0, 0, 0), hull, scale=(0.95, 1.35, 0.55), segs=20, rings=10)
                ball(0.11, (0, -0.02, 0.035), armour, scale=(0.78, 1.15, 0.42), segs=18, rings=8)
                geo.box((0.13, 0.09, 0.075), (0, 0.15, -0.005), (0, 0, 0), dark, 0.025, name="nose")
                ball(0.034, (0, 0.196, 0.012), eye_m, scale=(1.6, 0.55, 0.8), segs=12, rings=6)
                flashes = []
                for sx in (-1, 1):
                    rod((sx * 0.042, 0.11, -0.048), (sx * 0.042, 0.27, -0.048), 0.013, dark, segs=8)
                    geo.box((0.03, 0.05, 0.03), (sx * 0.042, 0.13, -0.045), (0, 0, 0), hull, 0.006)
                    with geo.under(geo.group("flash", (sx * 0.042, 0.285, -0.048))):
                        flashes.append(rod((0, 0, 0), (0, 0.09, 0), 0.03, flash_m, r2=0.004, segs=8, name="flash"))
                for sx in (-1, 1):
                    rod((sx * 0.09, 0, -0.005), (sx * 0.2, 0, 0.012), 0.02, dark, segs=8)
                    geo.torus(0.085, 0.02, (sx * 0.275, 0, 0.02), (0, 0, 0), armour, 24, 6, name="duct")
                    geo.torus(0.085, 0.008, (sx * 0.275, 0, 0.0), (0, 0, 0), dark, 24, 4, name="ductlip")
                    with geo.under(geo.group("rp", (sx * 0.275, 0, 0.022))):
                        rotors.append(_rotor(0.074, dark, blur))
                geo.box((0.014, 0.09, 0.08), (0, -0.16, 0.055), (-0.35, 0, 0), armour, 0.004, name="fin")
                ball(0.017, (0, -0.19, 0.1), lamp_m, segs=10, rings=6)
                rod((0.03, -0.1, 0.05), (0.04, -0.14, 0.16), 0.004, dark, segs=4)

    def anim(i, n):
        name, ph, j, k = table[i]
        flyer_pose(root, body, name, ph, j, H, rest_z=0.09, crash=(1.2, 1.0))
        for rg in rotors:
            turn(rg, 0, 0, 0.9 * i)
        for f in flashes:
            f.hide_render = True
        e, b = 1.0, 1.0
        if name == "attack":
            move(root, dy=pick(j, [0.0, 0.0, -0.025, -0.035, -0.012, 0.0]))
            turn(body, pick(j, [0.0, -0.03, 0.06, 0.04, 0.0, 0.0]))
            e = pick(j, [1.0, 1.3, 1.8, 1.5, 1.1, 1.0])
            for f in flashes:
                f.hide_render = not (2 <= j <= 3)
        elif name == "hit":
            e = pick(j, [0.25, 0.7])
        elif name == "death":
            e = b = max(0.0, 1 - 1.6 * ph)
        set_emit([eye_m], e)
        set_emit([lamp_m], b)
    return dict(anim=anim)
